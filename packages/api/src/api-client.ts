import type { DonationAlertsApiCallOptions } from '@donation-alerts/api-call'
import type { AccessTokenWithUserId, AuthProvider } from '@donation-alerts/auth'
import type { UserIdResolvable } from '@donation-alerts/common'
import type { Logger } from '@stimulcross/logger'
import type { RateLimiter } from '@stimulcross/rate-limiter'
import type { ApiClientOptions } from './interfaces/api-client-options.js'
import type { DonationAlertsApiRequestOptions } from './interfaces/donation-alerts-api-request-options.js'
import { callDonationAlertsApi, callDonationAlertsApiRaw } from '@donation-alerts/api-call'
import { handleDonationAlertsApiResponseError, transformDonationAlertsResponse } from '@donation-alerts/api-call/internal'
import { extractUserId, Memoize, ReadDocumentation } from '@donation-alerts/common/internal'
import { createLogger } from '@stimulcross/logger'
import { RateLimitError, RateLimitErrorCode } from '@stimulcross/rate-limiter'
import { TokenBucketLimiter } from '@stimulcross/rate-limiter/token-bucket'
import { DonationAlertsCentrifugoApi } from './api/centrifugo/donation-alerts-centrifugo-api.js'
import { DonationAlertsCustomAlertsApi } from './api/custom-alerts/donation-alerts-custom-alerts-api.js'
import { DonationAlertsDonationsApi } from './api/donations/donation-alerts-donations-api.js'
import { DonationAlertsMerchandiseApi } from './api/merchandise/donation-alerts-merchandise-api.js'
import { DonationAlertsUsersApi } from './api/users/donation-alerts-users-api.js'

/**
 * The client for interacting with the Donation Alerts API.
 */
@ReadDocumentation('api')
export class ApiClient {
	private readonly _options: ApiClientOptions
	private readonly _logger: Logger
	private readonly _rateLimiter: RateLimiter

	/**
	 * Creates a new instance of the API client.
	 *
	 * @param options The configuration options for the API client.
	 * @throws Error if the `authProvider` is not supplied in the configuration.
	 */
	constructor(options: ApiClientOptions) {
		// eslint-disable-next-line ts/no-unnecessary-condition
		if (!options.authProvider)
			throw new Error('No auth provider given. Please supply the `authProvider` option.')

		this._options = options
		this._logger = createLogger({ context: 'da:api', ...options.loggerOptions })

		this._rateLimiter =
			options.rateLimiter
			?? new TokenBucketLimiter({
				limitOptions: {
					capacity: 1,
					refillRate: 0.95,
				},
				queue: {
					capacity: 20,
					maxWaitMs: 25_000,
				},
				limitBehavior: 'enqueue',
				loggerOptions: { ...options.loggerOptions, context: 'da:api:limiter' },
			})
	}

	/**
	 * The authentication provider used by the client.
	 */
	public get authProvider(): AuthProvider {
		return this._options.authProvider
	}

	/**
	 * Users API namespace.
	 *
	 * This namespace allows you to fetch user details, such as information about the authenticated user.
	 */
	@Memoize()
	public get users(): DonationAlertsUsersApi {
		return new DonationAlertsUsersApi(this)
	}

	/**
	 * Donations API namespace.
	 *
	 * This namespace provides methods for retrieving donation data.
	 */
	@Memoize()
	public get donations(): DonationAlertsDonationsApi {
		return new DonationAlertsDonationsApi(this)
	}

	/**
	 * Custom Alerts API namespace.
	 *
	 * This namespace provides methods for sending custom alerts.
	 */
	@Memoize()
	public get customAlerts(): DonationAlertsCustomAlertsApi {
		return new DonationAlertsCustomAlertsApi(this)
	}

	/**
	 *
	 * Centrifugo API namespace.
	 *
	 * This namespace provides methods for subscribing to Centrifugo channels.
	 */
	@Memoize()
	public get centrifugo(): DonationAlertsCentrifugoApi {
		return new DonationAlertsCentrifugoApi(this)
	}

	/**
	 * Merchandise API namespace.
	 *
	 * This namespace allows managing merchandise-related data.
	 */
	@Memoize()
	public get merchandise(): DonationAlertsMerchandiseApi {
		return new DonationAlertsMerchandiseApi(this)
	}

	/**
	 * Sends a request to the Donation Alerts API.
	 *
	 * @param user The ID of the user making the request.
	 * @param callOptions Options for the API call, including method, URL, and other details.
	 * @param requestOptions Fetch options and, for `api` and `auth` calls, rate limiter options.
	 *
	 * @throws {@link api-call!HttpError | HttpError} If the response status code is outside the 200-299 range (excluding 429).
	 * @throws {@link auth!UnregisteredUserError | UnregisteredUserError} If the specified user is not registered in the authentication provider.
	 * @throws {@link auth!MissingScopeError | MissingScopeError} If the access token lacks the required scope to complete the request.
	 * @throws {@link RateLimitError} If the limiter rejects the request or the Donation Alerts API returns 429.
	 */
	public async callApi<T = unknown>(
		user: UserIdResolvable,
		callOptions: DonationAlertsApiCallOptions,
		requestOptions?: DonationAlertsApiRequestOptions,
	): Promise<T> {
		const userId = extractUserId(user)

		const { authProvider } = this._options
		const shouldAuth = callOptions.auth ?? true
		const token: AccessTokenWithUserId | null = shouldAuth
			? await authProvider.getAccessTokenForUser(userId, callOptions.scope
					? [callOptions.scope]
					: undefined)
			: null

		if (!shouldAuth && callOptions.type === 'custom') {
			return await callDonationAlertsApi<T>(callOptions, undefined, {
				...this._options.fetchOptions,
				...requestOptions?.fetchOptions,
			})
		}

		let response = await this._callApiInternal(callOptions, token?.accessToken, requestOptions)

		if (response.status === 401 && token && authProvider.refreshAccessTokenForUser) {
			void response.body?.cancel().catch(err => this._logger.debug(err))
			const refreshed = await authProvider.refreshAccessTokenForUser(userId, token.accessToken)
			response = await this._callApiInternal(callOptions, refreshed.accessToken, requestOptions)
		}

		if (response.status === 429) {
			void response.body?.cancel().catch(err => this._logger.debug(err))
			throw new RateLimitError(RateLimitErrorCode.LimitExceeded)
		}

		await handleDonationAlertsApiResponseError(response, callOptions)

		return await transformDonationAlertsResponse<T>(response)
	}

	private async _callApiInternal(
		callOptions: DonationAlertsApiCallOptions,
		accessToken?: string,
		requestOptions?: DonationAlertsApiRequestOptions,
	): Promise<Response> {
		const fetchOptions = {
			...this._options.fetchOptions,
			...requestOptions?.fetchOptions,
		}
		const type = callOptions.type ?? 'api'

		this._logger.debug(`Calling ${type}: ${callOptions.method ?? 'GET'} ${callOptions.url}`)

		const response =
			type === 'api' || type === 'auth'
				? await this._rateLimiter.run(
						async () => await callDonationAlertsApiRaw(callOptions, accessToken, fetchOptions),
						requestOptions?.rateLimiterOptions,
					)
				: await callDonationAlertsApiRaw(callOptions, accessToken, fetchOptions)

		this._logger.debug(
			`Called API: ${callOptions.method ?? 'GET'} ${callOptions.url} - result: ${response.status}`,
		)

		return response
	}
}

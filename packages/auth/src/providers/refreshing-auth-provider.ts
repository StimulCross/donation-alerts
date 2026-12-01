import type { UserIdResolvable } from '@donation-alerts/common'
import type { DefineEvents } from '@donation-alerts/common/internal'
import type { Logger } from '@stimulcross/logger'
import type { RateLimiter } from '@stimulcross/rate-limiter'
import type { AccessToken, AccessTokenWithUserId } from '../interfaces/access-token.js'
import type { AuthProvider } from '../interfaces/auth-provider.js'
import type { AuthStorage } from '../interfaces/auth-storage.js'
import { callDonationAlertsApi } from '@donation-alerts/api-call'
import { EventSource, extractUserId, ReadDocumentation } from '@donation-alerts/common/internal'
import { createLogger } from '@stimulcross/logger'
import { TokenBucketLimiter } from '@stimulcross/rate-limiter/token-bucket'
import { InvalidTokenError } from '../errors/invalid-token.error.js'
import { UnregisteredUserError } from '../errors/unregistered-user.error.js'
import { MemoryAuthStorageAdapter } from '../storages/memory-auth-storage.adapter.js'
import { getAccessToken, isAccessTokenExpired, refreshAccessToken } from '../utils/access-token-utils.js'
import { compareScopes } from '../utils/scope-utils.js'

/**
 * Local events emitted by {@link RefreshingAuthProvider}.
 */
export type RefreshingAuthProviderEvents = DefineEvents<{
	/**
	 * A refreshed token or a token obtained by exchanging an authorization code
	 * has been stored. The user lock has been released before dispatch.
	 */
	refresh: [userId: number, token: AccessToken]
}>

/**
 * Configuration options for {@link RefreshingAuthProvider}.
 */
export interface RefreshingAuthProviderOptions {
	/**
	 * The Donation Alerts client ID.
	 */
	clientId: string

	/**
	 * The Donation Alerts client secret.
	 *
	 * @remarks
	 * This is required to refresh expired tokens for any user. If you do not need token refreshing,
	 * you may opt for {@link StaticAuthProvider}.
	 */
	clientSecret: string

	/**
	 * A redirect URI configured in your application settings.
	 *
	 * @remarks
	 * This is required only if you intend to use the {@link RefreshingAuthProvider#addUserForCode} method.
	 */
	redirectUri?: string

	/**
	 * The list of scopes that all registering tokens must include.
	 *
	 * If scopes are specified for the token being registered, it will be compared against the scopes from this option.
	 * If the token misses any scope from this list then {@link MissingScopeError} exception will be thrown.
	 */
	scopes?: string[]

	/**
	 * The storage adapter to use for storing tokens.
	 *
	 * By default, an in-memory storage adapter is used.
	 *
	 * To serialize token updates across processes, use a shared adapter such as Redis that implements
	 * both {@link AuthStorage.acquireLock} and {@link AuthStorage.releaseLock} with a shared per-user lock.
	 */
	storage?: AuthStorage

	/**
	 * Schedules the provider's token exchanges, refresh requests and user profile lookups.
	 *
	 * By default, the provider creates its own token bucket with a capacity of one and a refill rate
	 * of 0.95 tokens per second. It queues up to 20 requests for up to 25 seconds.
	 * Pass the same limiter to {@link api!ApiClientOptions.rateLimiter | ApiClientOptions.rateLimiter}
	 * to share the request budget with the API client.
	 */
	rateLimiter?: RateLimiter
}

/**
 * An authentication provider that automatically refreshes user access tokens when they expire.
 */
@ReadDocumentation('auth')
export class RefreshingAuthProvider extends EventSource<RefreshingAuthProviderEvents> implements AuthProvider {
	private readonly _logger: Logger = createLogger('RefreshingAuthProvider')
	private readonly _options: RefreshingAuthProviderOptions
	private readonly _storage: AuthStorage
	private readonly _rateLimiter: RateLimiter
	private readonly _pendingUserOperations = new Map<number, Promise<void>>()

	/**
	 * Creates a new instance of the `RefreshingAuthProvider`.
	 *
	 * @param options The options object that defines client credentials and settings.
	 */
	constructor(options: RefreshingAuthProviderOptions) {
		super({ onError: error => this._logger.error(error) })

		if (!options.clientId || !options.clientSecret)
			throw new Error('Donation Alerts client ID and secret are required to create a RefreshingAuthProvider')

		this._options = options
		this._storage = options.storage ?? new MemoryAuthStorageAdapter()

		const hasAcquireLock = typeof this._storage.acquireLock === 'function'
		const hasReleaseLock = typeof this._storage.releaseLock === 'function'

		if (hasAcquireLock !== hasReleaseLock)
			throw new Error('Auth storage must implement acquireLock and releaseLock together')

		this._rateLimiter = options.rateLimiter ?? new TokenBucketLimiter({
			limitOptions: { capacity: 1, refillRate: 0.95 },
			queue: { capacity: 20, maxWaitMs: 25_000 },
			limitBehavior: 'enqueue',
			loggerOptions: { context: 'da:auth:limiter' },
		})
	}

	/**
	 * The application's Donation Alerts client ID.
	 */
	public get clientId(): string {
		return this._options.clientId
	}

	/**
	 * The application's Donation Alerts client secret.
	 */
	public get clientSecret(): string {
		return this._options.clientSecret
	}

	/**
	 * Checks whether the specified user is registered in this provider.
	 *
	 * @param user The ID of the user to check.
	 */
	public async hasUser(user: UserIdResolvable): Promise<boolean> {
		return Boolean(await this._storage.get(extractUserId(user)))
	}

	/**
	 * Adds a user to this provider, associating them with the provided token data.
	 *
	 * @param user The ID of the user to add.
	 * @param token The token data, including refresh and access tokens.
	 *
	 * @throws {@link InvalidTokenError} if the access or refresh tokens are invalid.
	 * @throws {@link MissingScopeError} if the token does not match the required scopes.
	 */
	public async addUser(user: UserIdResolvable, token: AccessToken): Promise<AccessTokenWithUserId> {
		const userId = extractUserId(user)

		this._validateToken(token, userId)

		if (token.scopes)
			compareScopes(token.scopes, this._options.scopes, userId)

		await this._withUserLock(userId, async () => await this._storeToken(userId, token))

		return { ...token, userId }
	}

	/**
	 * Determines the user ID from an access token and registers that user.
	 *
	 * If you already know the user's ID, using {@link addUser} might be preferable.
	 *
	 * @param token The token data, including refresh and access tokens.
	 */
	public async addUserForToken(token: AccessToken): Promise<AccessTokenWithUserId> {
		this._validateToken(token)

		let accessToken = token
		let isTokenRefreshed = false

		if (isAccessTokenExpired(accessToken)) {
			accessToken = await this._refreshToken(token.refreshToken, token.scopes ?? this._options.scopes)

			accessToken.scopes = token.scopes
			isTokenRefreshed = true
		}

		const userId = await this._fetchUserId(accessToken.accessToken)

		await this.addUser(userId, accessToken)

		if (isTokenRefreshed)
			this._emitter.emit('refresh', userId, accessToken)

		return { ...accessToken, userId }
	}

	/**
	 * Exchanges a grant authorization code for an access token and registers the user in this auth provider.
	 *
	 * @remarks
	 * The `redirectUri` option must be specified in {@link RefreshingAuthProviderOptions} to complete
	 * this flow successfully.
	 *
	 * @param code The authorization code.
	 * @param scopes Optional scopes that the user granted when retrieving the code. These scopes will be compared
	 * against the scopes specified in the constructor.
	 */
	public async addUserForCode(code: string, scopes?: string[]): Promise<AccessTokenWithUserId> {
		const { clientId, clientSecret, redirectUri } = this._options

		if (!redirectUri)
			throw new Error('Exchanging authorization code requires "redirectUri" option to be specified')

		const token = await this._rateLimiter.run(async () => await getAccessToken(clientId, clientSecret, redirectUri, code))
		const userId = await this._fetchUserId(token.accessToken)

		token.scopes = scopes

		await this.addUser(userId, token)
		this._emitter.emit('refresh', userId, token)

		return { ...token, userId }
	}

	/**
	 * Removes a user from this provider.
	 *
	 * An in-progress token refresh for this user completes before the token is removed.
	 *
	 * @param user The ID of the user to remove.
	 */
	public async removeUser(user: UserIdResolvable): Promise<void> {
		const userId = extractUserId(user)
		await this._withUserLock(userId, async () => await this._storage.delete(userId))
	}

	/**
	 * Returns the stored scopes for a registered user, or an empty array if none were recorded.
	 *
	 * @throws {@link UnregisteredUserError} If the user is missing from storage.
	 */
	public async getScopesForUser(user: UserIdResolvable): Promise<string[]> {
		const userId = extractUserId(user)
		const token = await this._storage.get(userId)

		if (!token) {
			throw new UnregisteredUserError(
				userId,
				`User "${userId}" could not be located in the authentication provider registry. Please add the user first by using one of the following methods: addUser, addUserForToken, or addUserForCode`,
			)
		}

		return token.scopes ?? []
	}

	/**
	 * Returns the user's access token and refreshes it if expired.
	 *
	 * When the stored scopes are known, missing required scopes cause a {@link MissingScopeError} before refresh.
	 *
	 * @param user The ID of the registered user.
	 * @param scopes The scopes required for the operation.
	 */
	public async getAccessTokenForUser(user: UserIdResolvable, scopes?: string[]): Promise<AccessTokenWithUserId> {
		const userId = extractUserId(user)
		const currentToken = await this._storage.get(userId)

		if (!currentToken) {
			throw new UnregisteredUserError(
				userId,
				`User "${userId}" was not found in the authentication provider. Please add the user first by using one of the following methods: "addUser", "addUserForToken", or "addUserForCode".`,
			)
		}

		if (currentToken.accessToken && !isAccessTokenExpired(currentToken)) {
			if (currentToken.scopes)
				compareScopes(currentToken.scopes, scopes, userId)

			return { ...currentToken, userId }
		}

		return await this._refreshUserToken(userId, scopes)
	}

	/**
	 * Refreshes the specified user's token and stores the result.
	 *
	 * @param user The ID of the user to refresh the token for.
	 * @param rejectedAccessToken The token rejected by the API. When given, reuses a different,
	 * still valid token already in storage. Omit this parameter to force a refresh.
	 *
	 * @throws {@link UnregisteredUserError} if the user is not registered in this provider.
	 * @throws {@link InvalidTokenError} if the refresh token is missing or invalid.
	 */
	public async refreshAccessTokenForUser(
		user: UserIdResolvable,
		rejectedAccessToken?: string,
	): Promise<AccessTokenWithUserId> {
		const userId = extractUserId(user)

		return await this._refreshUserToken(userId, undefined, { rejectedAccessToken })
	}

	private async _withUserLock<T>(userId: number, operation: () => Promise<T>): Promise<T> {
		const storage = this._storage

		if (typeof storage.acquireLock === 'function' && typeof storage.releaseLock === 'function') {
			await storage.acquireLock(userId)

			try {
				return await operation()
			}
			finally {
				await storage.releaseLock(userId)
			}
		}

		const previous = this._pendingUserOperations.get(userId)
		const { promise, resolve } = Promise.withResolvers<void>()
		this._pendingUserOperations.set(userId, promise)
		await previous

		try {
			return await operation()
		}
		finally {
			if (this._pendingUserOperations.get(userId) === promise)
				this._pendingUserOperations.delete(userId)

			resolve()
		}
	}

	private async _refreshUserToken(
		userId: number,
		scopes?: string[],
		refresh?: { rejectedAccessToken?: string },
	): Promise<AccessTokenWithUserId> {
		const { token, isRefreshed } = await this._withUserLock(userId, async () => {
			const currentToken = await this._storage.get(userId)

			if (!currentToken) {
				throw new UnregisteredUserError(
					userId,
					`User "${userId}" was not found in the authentication provider. Please add the user first by using one of the following methods: "addUser", "addUserForToken", or "addUserForCode".`,
				)
			}

			if (currentToken.scopes)
				compareScopes(currentToken.scopes, scopes, userId)

			const canReuseToken = refresh === undefined
				|| (refresh.rejectedAccessToken !== undefined && refresh.rejectedAccessToken !== currentToken.accessToken)

			if (canReuseToken && currentToken.accessToken && !isAccessTokenExpired(currentToken))
				return { token: currentToken, isRefreshed: false }

			if (!currentToken.refreshToken) {
				throw new InvalidTokenError(
					userId,
					`Unable to refresh access token for user "${userId}". Refresh token is not specified.`,
				)
			}

			const newToken = await this._refreshToken(currentToken.refreshToken, currentToken.scopes)

			const refreshedToken: AccessToken = { ...newToken, scopes: currentToken.scopes }
			await this._storeToken(userId, refreshedToken)

			return { token: refreshedToken, isRefreshed: true }
		})

		if (isRefreshed)
			this._emitter.emit('refresh', userId, token)

		return { ...token, userId }
	}

	private async _refreshToken(refreshToken: string, scopes?: string[]): Promise<AccessToken> {
		return await this._rateLimiter.run(
			async () => await refreshAccessToken(
				this._options.clientId,
				this._options.clientSecret,
				refreshToken,
				scopes,
			),
		)
	}

	private async _fetchUserId(accessToken: string): Promise<number> {
		const user = await this._rateLimiter.run(
			async () => await callDonationAlertsApi<{ data: { id: number } }>({ url: 'user/oauth' }, accessToken),
		)

		return user.data.id
	}

	private async _storeToken(userId: number, token: AccessToken): Promise<void> {
		if (!await this._storage.set(userId, token))
			throw new Error(`Auth storage did not save the token for user "${userId}"`)
	}

	private _validateToken(token: AccessToken, userId?: number): void {
		const owner = userId === undefined ? '' : ` of user "${userId}"`

		if (!token.accessToken) {
			throw new InvalidTokenError(
				userId ?? null,
				`The access token${owner} is invalid. Make sure it's a non-empty string.`,
			)
		}

		if (!token.refreshToken) {
			throw new InvalidTokenError(
				userId ?? null,
				`The refresh token${owner} is invalid. Make sure it's a non-empty string.`,
			)
		}
	}
}

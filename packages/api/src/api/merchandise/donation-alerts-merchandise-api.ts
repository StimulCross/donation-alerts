import type { DonationAlertsInputCurrency, DonationAlertsLocaleCode, UserIdResolvable } from '@donation-alerts/common'
import type { DonationAlertsApiRequestOptions } from '../../interfaces/donation-alerts-api-request-options.js'
import type { DonationAlertsResponseSingleData } from '../../interfaces/donation-alerts-response-data.js'
import type { DonationAlertsMerchandiseSaleData } from './donation-alerts-merchandise-sale.js'
import type { DonationAlertsMerchandiseUserData } from './donation-alerts-merchandise-user.js'
import type { DonationAlertsMerchandiseData } from './donation-alerts-merchandise.js'
import { extractUserId, mapOptional, ReadDocumentation } from '@donation-alerts/common/internal'
import { createSha256SignatureFromParams } from '../../utils/create-sha256-signature-from-params.js'
import { BaseApi } from '../base-api.js'
import { DonationAlertsMerchandiseSale } from './donation-alerts-merchandise-sale.js'
import { DonationAlertsMerchandiseUser } from './donation-alerts-merchandise-user.js'
import { DonationAlertsMerchandise } from './donation-alerts-merchandise.js'

/**
 * Title of the merchandise in different locales.
 *
 * @remarks
 * At minimum, a title for the `en_US` locale is required.
 */
export interface DonationAlertsCreateMerchandiseTitleData extends Partial<Record<DonationAlertsLocaleCode, string>> {
	en_US: string
}

/**
 * Data required to create a merchandise item.
 */
export interface DonationAlertsCreateMerchandiseData {
	/**
	 * Merchant's ID on DonationAlerts.
	 */
	merchantIdentifier: string

	/**
	 * A unique, merchant-defined merchandise ID (maximum length: 16 characters).
	 */
	merchandiseIdentifier: string

	/**
	 * Localized titles for merchandise.
	 *
	 * @remarks
	 * At least `en_US` is required
	 */
	title: DonationAlertsCreateMerchandiseTitleData

	/**
	 * Whether the merchandise is available for purchase. Defaults to `false`.
	 */
	isActive?: boolean

	/**
	 * Determines if `priceService` and `priceUser` represent
	 * percentages (`true`) or absolute values (`false`).
	 */
	isPercentage?: boolean

	/**
	 * The ISO 4217 currency code for the merchandise.
	 *
	 * All revenue values are calculated based on this currency.
	 */
	currency: DonationAlertsInputCurrency

	/**
	 * Revenue amount received by the streamer per sale.
	 */
	priceUser: number

	/**
	 * Revenue amount received by DonationAlerts per sale.
	 */
	priceService: number

	/**
	 * URL to the merchandise web page.
	 *
	 * @remarks
	 * This supports placeholders like `{user_id}` and `{merchandise_promocode}`,
	 * which are replaced dynamically in the UI.
	 */
	url?: string

	/**
	 * URL to the merchandise's image (maximum length: 128 characters).
	 */
	imageUrl?: string

	/**
	 * Unix timestamp indicating when the merchandise becomes inactive.
	 */
	endTimestamp?: number
}

/**
 * Data required to update existing merchandise.
 */
export type DonationAlertsUpdateMerchandiseData = Partial<DonationAlertsCreateMerchandiseData>

/**
 * Data structure for sending a merchandise sale alert.
 */
export interface DonationAlertsSendMerchandiseSaleAlertData {
	/**
	 * A unique developer-generated ID for the sale (maximum length: 32 characters).
	 */
	externalId: string

	/**
	 * Merchant's ID on DonationAlerts.
	 */
	merchantIdentifier: string

	/**
	 * The ID of the merchandise item sold.
	 */
	merchandiseIdentifier: string

	/**
	 * The total value of the sale.
	 */
	amount: number

	/**
	 * ISO 4217 currency code corresponding to the `amount`.
	 */
	currency: string

	/**
	 * Number of items purchased. Defaults to `1`.
	 */
	boughtAmount?: number

	/**
	 * The customer's name.
	 */
	username?: string

	/**
	 * A message from the customer related to their purchase.
	 */
	message?: string
}

/**
 * API for managing DonationAlerts' merchandise sales and items.
 *
 * @remarks
 * The `DonationAlertsMerchandiseApi` provides methods to create, update, and manage merchandise items,
 * as well as to notify DonationAlerts of new sales.
 * Merchants can use this API to integrate sales systems with DonationAlerts' platform, enabling
 * streamers to sell merchandise with flexible revenue sharing. Access is granted upon request.
 * For details, refer to the official documentation.
 *
 * @see https://www.donationalerts.com/apidoc#advertisement__merchandises
 */
@ReadDocumentation('api')
export class DonationAlertsMerchandiseApi extends BaseApi {
	/**
	 * Retrieves the user data associated with a promocode.
	 *
	 * @param user The ID of the user to use the access token of.
	 *             This user must be registered in the {@link auth!AuthProvider | AuthProvider}
	 * @param promocode The promocode to look up.
	 * @param requestOptions Additional request options, such as fetch options and rate limiting,
	 * that can be used to control the request rate.
	 *
	 * @returns An instance of {@link DonationAlertsMerchandiseUser} associated with the promocode,
	 *          or `null` if the response is empty.
	 *
	 * @throws {@link api-call!HttpError | HttpError} If the HTTP status code is outside the range of 200–299.
	 * @throws {@link auth!UnregisteredUserError | UnregisteredUserError} If the user provided is not registered in the auth provider.
	 * @throws {@link RateLimitError} If the Donation Alerts API rate limit is exceeded.
	 */
	public async getUserDataFromPromocode(
		user: UserIdResolvable,
		promocode: string,
		requestOptions?: DonationAlertsApiRequestOptions,
	): Promise<DonationAlertsMerchandiseUser | null> {
		const clientSecret = this._getClientSecret()
		const params = { promocode }
		const signature = await createSha256SignatureFromParams(params, clientSecret)

		const response = await this._apiClient.callApi<
			DonationAlertsResponseSingleData<DonationAlertsMerchandiseUserData | undefined> | undefined
		>(
			user,
			{
				type: 'api',
				url: 'merchandise/user',
				method: 'GET',
				query: { ...params, signature },
			},
			requestOptions,
		)

		return response?.data
			? new DonationAlertsMerchandiseUser(response.data)
			: null
	}

	/**
	 * Creates a new merchandise item.
	 *
	 * @param user The ID of the authorized user.
	 * @param data The details of the merchandise item to create.
	 * @param requestOptions Additional request options, such as fetch options and rate limiting,
	 * that can be used to control the request rate.
	 *
	 * @returns An instance of {@link DonationAlertsMerchandise} representing the created item.
	 *
	 * @throws {@link api-call!HttpError | HttpError} If the HTTP status code is outside the range of 200–299.
	 * @throws {@link auth!UnregisteredUserError | UnregisteredUserError} If the user provided is not registered in the auth provider.
	 * @throws {@link RateLimitError} If the Donation Alerts API rate limit is exceeded.
	 */
	public async createMerchandise(
		user: UserIdResolvable,
		data: DonationAlertsCreateMerchandiseData,
		requestOptions?: DonationAlertsApiRequestOptions,
	): Promise<DonationAlertsMerchandise> {
		const clientSecret = this._getClientSecret()
		const formData = {
			merchant_identifier: data.merchantIdentifier,
			merchandise_identifier: data.merchandiseIdentifier,
			title: data.title,
			is_active: mapOptional(data.isActive, (v: boolean) => v ? '1' : '0'),
			is_percentage: mapOptional(data.isPercentage, (v: boolean) => v ? '1' : '0'),
			currency: data.currency,
			price_user: data.priceUser,
			price_service: data.priceService,
			url: data.url,
			img_url: data.imageUrl,
			end_at_ts: data.endTimestamp,
		}

		const signature = await createSha256SignatureFromParams(formData, clientSecret)

		const response = await this._apiClient.callApi<DonationAlertsResponseSingleData<DonationAlertsMerchandiseData>>(
			user,
			{
				type: 'api',
				url: 'merchandise',
				method: 'POST',
				formBody: { ...formData, signature },
			},
			requestOptions,
		)

		return new DonationAlertsMerchandise(response.data)
	}

	/**
	 * Updates an existing merchandise item.
	 *
	 * @param user The ID of the authorized user.
	 * @param merchandiseId The ID of the merchandise to update.
	 * @param data The modified data for the merchandise item.
	 * @param requestOptions Additional request options, such as fetch options and rate limiting,
	 * that can be used to control the request rate.
	 *
	 * @returns An updated instance of `DonationAlertsMerchandise`.
	 *
	 * @throws {@link api-call!HttpError | HttpError} if the response status code is not in the 200-299 range.
	 * @throws {@link auth!UnregisteredUserError | UnregisteredUserError} if the user is not registered in the authentication provider.
	 * @throws {@link RateLimitError} If the Donation Alerts API rate limit is exceeded.
	 */
	public async updateMerchandise(
		user: UserIdResolvable,
		merchandiseId: number | string,
		data: DonationAlertsUpdateMerchandiseData,
		requestOptions?: DonationAlertsApiRequestOptions,
	): Promise<DonationAlertsMerchandise> {
		const clientSecret = this._getClientSecret()
		const formData = {
			merchant_identifier: data.merchantIdentifier,
			merchandise_identifier: data.merchandiseIdentifier,
			title: data.title,
			is_active: mapOptional(data.isActive, (v: boolean) => v ? '1' : '0'),
			is_percentage: mapOptional(data.isPercentage, (v: boolean) => v ? '1' : '0'),
			currency: data.currency,
			price_user: data.priceUser,
			price_service: data.priceService,
			url: data.url,
			img_url: data.imageUrl,
			end_at_ts: data.endTimestamp,
		}

		const signature = await createSha256SignatureFromParams(formData, clientSecret)

		const response = await this._apiClient.callApi<DonationAlertsResponseSingleData<DonationAlertsMerchandiseData>>(
			user,
			{
				type: 'api',
				url: `merchandise/${merchandiseId}`,
				method: 'PUT',
				formBody: { ...formData, signature },
			},
			requestOptions,
		)

		return new DonationAlertsMerchandise(response.data)
	}

	/**
	 * Creates or updates a merchandise item.
	 *
	 * @remarks
	 * A versatile method that either updates an existing merchandise item or creates a new one if it doesn't
	 * already exist.
	 *
	 * @param user The ID of the user to use the access token of.
	 * This secret must correspond to the application that the user authenticated.
	 * @param data The merchandise data to create or update.
	 * @param requestOptions Additional request options, such as fetch options and rate limiting,
	 * that can be used to control the request rate.
	 *
	 * @returns An instance of {@link DonationAlertsMerchandise} representing the created or updated merchandise item.
	 *
	 * @throws {@link api-call!HttpError | HttpError} if the response status code falls outside the 200–299 range.
	 * @throws {@link auth!UnregisteredUserError | UnregisteredUserError} if the specified user is not registered with the authentication provider.
	 * @throws {@link RateLimitError} If the Donation Alerts API rate limit is exceeded.
	 */
	public async createOrUpdateMerchandise(
		user: UserIdResolvable,
		data: DonationAlertsCreateMerchandiseData,
		requestOptions?: DonationAlertsApiRequestOptions,
	): Promise<DonationAlertsMerchandise> {
		const clientSecret = this._getClientSecret()
		const formData = {
			title: data.title,
			is_active: mapOptional(data.isActive, (v: boolean) => v ? '1' : '0'),
			is_percentage: mapOptional(data.isPercentage, (v: boolean) => v ? '1' : '0'),
			currency: data.currency,
			price_user: data.priceUser,
			price_service: data.priceService,
			url: data.url,
			img_url: data.imageUrl,
			end_at_ts: data.endTimestamp,
		}

		const signature = await createSha256SignatureFromParams(formData, clientSecret)

		const response = await this._apiClient.callApi<DonationAlertsResponseSingleData<DonationAlertsMerchandiseData>>(
			user,
			{
				type: 'api',
				url: `merchandise/${data.merchantIdentifier}/${data.merchandiseIdentifier}`,
				method: 'POST',
				formBody: { ...formData, signature },
			},
			requestOptions,
		)

		return new DonationAlertsMerchandise(response.data)
	}

	/**
	 * Sends a sale alert to DonationAlerts.
	 *
	 * @param user The ID of the authorized user.
	 * @param data The sale alert data to send.
	 * @param requestOptions Additional request options, such as fetch options and rate limiting,
	 * that can be used to control the request rate.
	 *
	 * @returns An instance of {@link DonationAlertsMerchandiseSale} representing the sale alert.
	 *
	 * @throws {@link api-call!HttpError | HttpError} if the response status code is not in the 200-299 range.
	 * @throws {@link auth!UnregisteredUserError | UnregisteredUserError} if the user is not registered in the authentication provider.
	 * @throws {@link RateLimitError} If the Donation Alerts API rate limit is exceeded.
	 */
	public async sendSaleAlert(
		user: UserIdResolvable,
		data: DonationAlertsSendMerchandiseSaleAlertData,
		requestOptions?: DonationAlertsApiRequestOptions,
	): Promise<DonationAlertsMerchandiseSale> {
		const clientSecret = this._getClientSecret()
		const formData = {
			user_id: extractUserId(user),
			external_id: data.externalId,
			merchant_identifier: data.merchantIdentifier,
			merchandise_identifier: data.merchandiseIdentifier,
			amount: data.amount,
			currency: data.currency,
			bought_amount: data.boughtAmount,
			username: data.username,
			message: data.message,
		}

		const signature = await createSha256SignatureFromParams(formData, clientSecret)

		const response = await this._apiClient.callApi<
			DonationAlertsResponseSingleData<DonationAlertsMerchandiseSaleData>
		>(
			user,
			{
				type: 'api',
				url: 'merchandise_sale',
				method: 'POST',
				formBody: { ...formData, signature },
			},
			requestOptions,
		)

		return new DonationAlertsMerchandiseSale(response.data)
	}

	private _getClientSecret(): string {
		const { clientSecret } = this._apiClient.authProvider

		if (!clientSecret) {
			throw new Error(
				'The used authentication provider does not have a client secret. Use RefreshingAuthProvider instead.',
			)
		}

		return clientSecret
	}
}

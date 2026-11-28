import type { DonationAlertsApiCallOptions } from '../interfaces/donation-alerts-api-call-options.js'
import { HttpError } from '../errors/http.error.js'
import { getDonationAlertsRequestUrl } from './get-donation-alerts-api-url.js'

/** @internal */
export async function handleDonationAlertsApiResponseError(
	response: Response,
	options: DonationAlertsApiCallOptions,
): Promise<void> {
	if (!response.ok) {
		const contentType = response.headers.get('Content-Type')?.split(';', 1)[0]?.trim().toLowerCase()
		let text = await response.text()
		let isJson = false

		if (text && (contentType === 'application/json' || contentType?.endsWith('+json'))) {
			try {
				text = JSON.stringify(JSON.parse(text), null, 2)
				isJson = true
			}
			catch {
				// Keep the original response body if it cannot be parsed as JSON.
			}
		}

		throw new HttpError(
			response.status,
			response.statusText,
			getDonationAlertsRequestUrl(options),
			options.method ?? 'GET',
			text,
			isJson,
		)
	}
}

/** @internal */
export async function transformDonationAlertsResponse<T>(response: Response): Promise<T> {
	if (response.status === 204)
		return undefined as unknown as T

	const text = await response.text()

	if (!text)
		return undefined as unknown as T

	return JSON.parse(text) as T
}

import type { DonationAlertsApiCallOptions, DonationAlertsCallType } from '../interfaces/donation-alerts-api-call-options.js'
import { qsStringify } from '@donation-alerts/common/internal'

const SLASH_REGEX = /^\//u

/** @internal */
export function getDonationAlertsRequestUrl(options: DonationAlertsApiCallOptions): string {
	const url = getDonationAlertsApiUrl(options.url, options.type ?? 'api')
	const query = qsStringify(options.query)

	if (!query)
		return url

	const requestUrl = new URL(url)
	requestUrl.search = requestUrl.search ? `${requestUrl.search}&${query}` : query

	return requestUrl.href
}

/** @internal */
export function getDonationAlertsApiUrl(url: string, type: DonationAlertsCallType): string {
	switch (type) {
		case 'api':
			return `https://www.donationalerts.com/api/v1/${url.replace(SLASH_REGEX, '')}`

		case 'auth':
			return `https://www.donationalerts.com/oauth/${url.replace(SLASH_REGEX, '')}`

		case 'custom':
			return url

		default:
			return url
	}
}

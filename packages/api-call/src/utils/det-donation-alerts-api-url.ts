import type { DonationAlertsCallType } from '../interfaces/donation-alerts-api-call-options.js'

const SLASH_REGEX = /^\//u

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

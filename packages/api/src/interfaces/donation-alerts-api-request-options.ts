import type { DonationAlertsCallFetchOptions } from '@donation-alerts/api-call'
import type { RateLimiterRunOptions } from '@stimulcross/rate-limiter'

/**
 * Per-request fetch and rate limiter options for {@link ApiClient}.
 */
export interface DonationAlertsApiRequestOptions {
	/**
	 * Custom options to pass to the fetch method used for this request.
	 *
	 * @remarks
	 * `body`, `headers`, and `method` are not allowed to be set here.
	 */
	fetchOptions?: DonationAlertsCallFetchOptions

	/**
	 * Options for the limiter that schedules the request before it starts.
	 *
	 * Applies to calls of type `api` and `auth` made by the client. Support for individual options
	 * depends on the configured limiter.
	 */
	rateLimiterOptions?: RateLimiterRunOptions
}

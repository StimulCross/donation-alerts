import { EventsClientError } from './events-client.error.js'

/**
 * Thrown when a channel subscription fails or times out.
 */
export class SubscriptionError extends EventsClientError {
	public override readonly name: string = 'SubscriptionError'

	/**
	 * The user ID of the user that the subscription belongs to.
	 */
	public readonly userId: number

	/**
	 * The channel that the subscription belongs to.
	 */
	public readonly channel: string

	/** @internal */
	constructor(userId: number, channel: string, message: string, options?: ErrorOptions) {
		super(`[USER:${userId}] Subscription to "${channel}" failed: ${message}`, options)

		this.userId = userId
		this.channel = channel
	}
}

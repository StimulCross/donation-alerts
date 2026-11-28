import { EventsClientError } from './events-client.error.js'

/**
 * Thrown when a connection cannot be established or is cancelled.
 */
export class ConnectionError extends EventsClientError {
	public override readonly name: string = 'ConnectionError'

	/**
	 * ID of the user whose connection failed or was cancelled.
	 */
	public readonly userId: number

	/** @internal */
	constructor(userId: number, message: string, options?: ErrorOptions) {
		super(`[USER:${userId}] ${message}`, options)
		this.userId = userId
	}
}

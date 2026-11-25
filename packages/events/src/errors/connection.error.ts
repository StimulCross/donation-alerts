import { EventsClientError } from './events-client.error.js'

/**
 * Thrown when a connection cannot be established or is cancelled.
 */
export class ConnectionError extends EventsClientError {
	public override readonly name: string = 'ConnectionError'

	constructor(public readonly userId: number, message: string, options?: ErrorOptions) {
		super(`[USER:${userId}] ${message}`, options)
	}
}

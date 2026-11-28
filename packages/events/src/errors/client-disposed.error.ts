import { EventsClientError } from './events-client.error.js'

/**
 * Thrown when an operation is attempted on a disposed client.
 */
export class ClientDisposedError extends EventsClientError {
	public override readonly name: string = 'ClientDisposedError'

	/**
	 * ID of the user whose client was disposed.
	 */
	public readonly userId: number

	/** @internal */
	constructor(userId: number) {
		super(`User events client for user "${userId}" has been disposed`)
		this.userId = userId
	}
}

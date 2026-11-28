import { EventsClientError } from './events-client.error.js'

/**
 * Thrown when attempting to register a user that is already registered.
 */
export class UserAlreadyRegisteredError extends EventsClientError {
	public override readonly name: string = 'UserAlreadyRegisteredError'

	/**
	 * ID that was already registered when registration was attempted.
	 */
	public readonly userId: number

	/** @internal */
	constructor(userId: number) {
		super(`User "${userId}" is already registered`)
		this.userId = userId
	}
}

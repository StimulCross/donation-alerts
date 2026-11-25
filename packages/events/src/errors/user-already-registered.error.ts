import { EventsClientError } from './events-client.error.js'

/**
 * Thrown when attempting to register a user that is already registered.
 */
export class UserAlreadyRegisteredError extends EventsClientError {
	public override readonly name: string = 'UserAlreadyRegisteredError'

	constructor(public readonly userId: number) {
		super(`User "${userId}" is already registered`)
	}
}

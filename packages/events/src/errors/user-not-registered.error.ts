import { EventsClientError } from './events-client.error.js'

/**
 * Thrown when an operation requires a registered user, but the user is not registered.
 */
export class UserNotRegisteredError extends EventsClientError {
	public override readonly name: string = 'UserNotRegisteredError'

	constructor(public readonly userId: number) {
		super(`User "${userId}" is not registered`)
	}
}

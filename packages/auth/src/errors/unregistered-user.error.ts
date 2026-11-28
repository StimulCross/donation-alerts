import { CustomError } from '@donation-alerts/common/internal'

/**
 * An error indicating that a managed user is not registered in the authentication provider.
 */
export class UnregisteredUserError extends CustomError {
	public override readonly name = 'UnregisteredUserError'

	/**
	 * The ID of the unregistered user.
	 */
	public readonly userId: number

	/** @internal */
	constructor(userId: number, message: string) {
		super(message)
		this.userId = userId
	}
}

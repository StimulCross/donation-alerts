import { CustomError } from '@donation-alerts/common/internal'

/**
 * An error indicating the token is invalid.
 *
 * This may relate to access tokens, refresh tokens, or other token-related data.
 */
export class InvalidTokenError extends CustomError {
	public override readonly name = 'InvalidTokenError'

	/**
	 * The ID of the user associated with the token.
	 *
	 * Is `null` if the user is unknown.
	 */
	public readonly userId: number | null

	/** @internal */
	constructor(userId: number | null, message: string) {
		super(message)
		this.userId = userId
	}
}

import { CustomError } from '@donation-alerts/common/internal'

/**
 * An error indicating that a token does not include the requested scope.
 */
export class MissingScopeError extends CustomError {
	public override readonly name = 'MissingScopeError'

	/**
	 * The ID of the user associated with the token, or `null` if user is not known.
	 */
	public readonly userId: number | null

	/**
	 * The list of missing scopes.
	 */
	public readonly scopes: string[]

	/** @internal */
	constructor(userId: number | null, scopes: string[], message: string) {
		super(message)
		this.userId = userId
		this.scopes = scopes
	}
}

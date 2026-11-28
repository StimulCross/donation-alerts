/** @internal */
export abstract class CustomError extends Error {
	/**
	 * The name of the error.
	 */
	public abstract readonly name: string

	constructor(message: string, options?: ErrorOptions) {
		super(message, options)

		// restore prototype chain
		Reflect.setPrototypeOf(this, new.target.prototype)
		// eslint-disable-next-line ts/no-unnecessary-condition
		Error.captureStackTrace?.(this, new.target)
	}
}

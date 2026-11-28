import { CustomError } from '@donation-alerts/common/internal'

/**
 * Base error for operations on an events client.
 */
export abstract class EventsClientError extends CustomError {
	public override readonly name: string = 'EventsClientError'

	/** @internal */
	constructor(message: string, options?: ErrorOptions) {
		super(message, options)
	}
}

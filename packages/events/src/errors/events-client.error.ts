/**
 * Base error for operations on an events client.
 */
export abstract class EventsClientError extends Error {
	public override readonly name: string = 'EventsClientError'
}

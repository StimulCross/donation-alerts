import type { EmitterOptions, EventMap, Listener, ListenerHandle } from './emitter.js'
import { Emitter } from './emitter.js'

/** @internal */
export abstract class EventSource<TEvents extends EventMap<TEvents>> {
	protected readonly _emitter: Emitter<TEvents>

	protected constructor(options: EmitterOptions) {
		this._emitter = new Emitter<TEvents>(options)
	}

	/**
	 * Registers a local listener. Multiple registrations of the same callback can be removed independently.
	 *
	 * @param event The event to listen for.
	 * @param listener The callback to invoke when the event is emitted.
	 * @returns A handle whose `remove()` method removes this registration synchronously.
	 */
	public on<K extends keyof TEvents>(event: K, listener: Listener<TEvents[K]>): ListenerHandle {
		this._assertCanSubscribe()

		return this._emitter.on(event, listener)
	}

	/**
	 * Removes the most recent registration of the given callback for the event.
	 *
	 * @param event The event the callback was registered for.
	 * @param listener The registered callback.
	 */
	public off<K extends keyof TEvents>(event: K, listener: Listener<TEvents[K]>): void {
		this._emitter.off(event, listener)
	}

	protected _assertCanSubscribe(): void {
		// Event sources without lifecycle restrictions always accept registrations.
	}
}

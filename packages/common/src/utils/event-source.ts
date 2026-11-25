import type { EmitterOptions, EventMap, Listener, Unsubscribe } from './emitter.js'
import { Emitter } from './emitter.js'

/** @internal */
export abstract class EventSource<TEvents extends EventMap<TEvents>> {
	protected readonly _emitter: Emitter<TEvents>

	protected constructor(options: EmitterOptions) {
		this._emitter = new Emitter<TEvents>(options)
	}

	public on<K extends keyof TEvents>(event: K, listener: Listener<TEvents[K]>): Unsubscribe {
		this._assertCanSubscribe()

		return this._emitter.on(event, listener)
	}

	public off<K extends keyof TEvents>(event: K, listener: Listener<TEvents[K]>): void {
		this._emitter.off(event, listener)
	}

	protected _assertCanSubscribe(): void {
		// Event sources without lifecycle restrictions always accept registrations.
	}
}

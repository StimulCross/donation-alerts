/**
 * A callback invoked when an event is emitted.
 *
 * Listeners may complete synchronously or return a promise. The emitter does
 * not wait for asynchronous listeners to complete.
 *
 * @typeParam TArgs - Tuple of arguments supplied to the listener.
 */
export type Listener<TArgs extends unknown[]> = (...args: TArgs) => void | Promise<void>

/**
 * A handle to an individual local listener registration made with `on()`.
 */
export interface ListenerHandle {
	/**
	 * Removes this registration synchronously.
	 *
	 * Repeated calls have no effect. Listener executions that have already
	 * started continue running.
	 */
	remove: () => void
}

/** @internal */
export type EventMap<T> = {
	[K in keyof T]-?: unknown[]
}

/** @internal */
export type DefineEvents<TEvents extends EventMap<TEvents>> = TEvents

/** @internal */
export type EventArgs<TEvents extends EventMap<TEvents>, K extends keyof TEvents = keyof TEvents> = {
	[P in K]: [event: P, ...args: TEvents[P]]
}[K]

/** @internal */
export interface EmitterOptions {
	onError: (error: unknown) => void
}

interface ListenerEntry<TArgs extends unknown[]> {
	listener: Listener<TArgs>
}

type ListenerRegistry<TEvents extends EventMap<TEvents>> = {
	[K in keyof TEvents]?: Set<ListenerEntry<TEvents[K]>>
}

/** @internal */
export class Emitter<TEvents extends EventMap<TEvents>> {
	private readonly _listeners: ListenerRegistry<TEvents> = Object.create(null) as ListenerRegistry<TEvents>
	private readonly _onError: (error: unknown) => void
	private readonly _report = (error: unknown): void => {
		try {
			this._onError(error)
		}
		catch (err) {
			queueMicrotask(() => {
				throw err
			})
		}
	}

	constructor(options: EmitterOptions) {
		this._onError = options.onError
	}

	public on<K extends keyof TEvents>(event: K, listener: Listener<TEvents[K]>): ListenerHandle {
		if (typeof listener !== 'function')
			throw new TypeError('Listener must be a function')

		const entries = this._listeners[event] ??= new Set<ListenerEntry<TEvents[K]>>()
		const entry = { listener }
		entries.add(entry)

		return {
			remove: () => {
				if (!entries.delete(entry))
					return

				if (entries.size === 0)
					// eslint-disable-next-line ts/no-dynamic-delete
					delete this._listeners[event]
			},
		}
	}

	public off<K extends keyof TEvents>(event: K, listener: Listener<TEvents[K]>): void {
		const entries = this._listeners[event]

		if (!entries)
			return

		let match: ListenerEntry<TEvents[K]> | undefined

		for (const entry of entries) {
			if (entry.listener === listener)
				match = entry
		}

		if (match)
			entries.delete(match)

		if (entries.size === 0)
			// eslint-disable-next-line ts/no-dynamic-delete
			delete this._listeners[event]
	}

	public emit<K extends keyof TEvents>(...eventArgs: EventArgs<TEvents, K>): void
	public emit<K extends keyof TEvents>(event: K, ...args: TEvents[K]): void {
		const entries = this._listeners[event]

		if (!entries)
			return

		const snapshot = [...entries]

		for (const entry of snapshot) {
			if (!entries.has(entry))
				continue

			try {
				const { listener } = entry
				const result = listener(...args)

				if (result !== undefined)
					void Promise.resolve(result).catch(this._report)
			}
			catch (err) {
				this._report(err)
			}
		}
	}

	public clear(event?: keyof TEvents): void {
		if (event !== undefined) {
			this._listeners[event]?.clear()
			// eslint-disable-next-line ts/no-dynamic-delete
			delete this._listeners[event]

			return
		}

		// Reflect.ownKeys also includes symbol event names.
		for (const key of Reflect.ownKeys(this._listeners) as (keyof TEvents)[]) {
			this._listeners[key]?.clear()
			// eslint-disable-next-line ts/no-dynamic-delete
			delete this._listeners[key]
		}
	}

	public listenerCount(event: keyof TEvents): number {
		return this._listeners[event]?.size ?? 0
	}
}

import type { UserChannelEvents } from './types/client-events.js'

/**
 * A handle to an active remote event subscription.
 */
export interface EventSubscription<K extends keyof UserChannelEvents = keyof UserChannelEvents> {
	/**
	 * ID of the user that owns the subscription.
	 */
	readonly userId: number

	/**
	 * Name of the remote event.
	 */
	readonly event: K

	/**
	 * Full transport channel name. Intended for diagnostics.
	 */
	readonly channel: string

	/**
	 * Whether the server currently confirms the subscription and the connection is alive.
	 *
	 * `false` while the connection is being restored.
	 */
	readonly isSubscribed: boolean

	/**
	 * Whether the subscription has been permanently closed.
	 *
	 * Becomes `true` after {@link unsubscribe}, after an unconfirmed subscription is dropped
	 * by a disconnect, or when the client is disposed.
	 */
	readonly isClosed: boolean

	/**
	 * Closes the subscription. Idempotent and never throws; cleanup failures are logged.
	 */
	unsubscribe: () => Promise<void>
}

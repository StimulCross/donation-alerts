import type { CentrifugoChannel } from '@donation-alerts/common'
import type { UserEventsClient } from './user-events-client.js'
import { ReadDocumentation } from '@donation-alerts/common'

/**
 * Listener for subscription-based events in Centrifugo channels.
 *
 * @remarks
 * This class represents a connection to a specific Centrifugo channel associated with a user.
 * It handles event subscriptions and provides information about the connected channel and user.
 * You can use it to manage events and to remove the associated listener when it's no longer needed.
 *
 * @example
 * ```ts
 * console.log(listener.channel); // Full channel name
 * console.log(listener.userId); // User's ID
 *
 * await listener.remove(); // Removes the listener
 * ```
 */
@ReadDocumentation('events')
export class EventsListener {
	private readonly _channelName: CentrifugoChannel
	private readonly _userId: number
	private readonly _channel: string
	private readonly _client: UserEventsClient

	/** @internal */
	constructor(channelName: CentrifugoChannel, userId: number, channel: string, client: UserEventsClient) {
		this._channelName = channelName
		this._userId = userId
		this._channel = channel
		this._client = client
	}

	/**
	 * ID of the user associated with this listener.
	 */
	public get userId(): number {
		return this._userId
	}

	/**
	 * Name of the Centrifugo channel associated with this listener.
	 */
	public get channelName(): string {
		return this._channelName
	}

	/**
	 * Full name of the Centrifugo channel.
	 *
	 * @remarks
	 * Combines the base channel name and the user ID to construct the complete channel string.
	 */
	public get channel(): string {
		return this._channel
	}

	/**
	 * Removes this listener from the client.
	 */
	public async remove(): Promise<void> {
		await this._client.removeEventsListener(this)
	}
}

import type { ApiClient } from '@donation-alerts/api'
import type { CentrifugoChannel, UserIdResolvable } from '@donation-alerts/common'
import type { Logger, LoggerOptions } from '@stimulcross/logger'
import type { JoinLeaveContext, PublicationContext, SubscribeErrorContext, SubscribePrivateContext, SubscribePrivateResponse, SubscribeSuccessContext, Subscription, SubscriptionEvents, UnsubscribeContext } from 'centrifuge'
import type { DonationAlertsDonationEventData } from './events/donations/donation-alerts-donation-event.js'
import type { DonationAlertsGoalUpdateEventData } from './events/goals/donation-alerts-goal-update-event.js'
import type { DonationAlertsPollUpdateEventData } from './events/polls/donation-alerts-poll-update-event.js'
import { EventEmitter } from '@d-fischer/typed-event-emitter'
import { extractUserId, ReadDocumentation } from '@donation-alerts/common'
import { createLogger } from '@stimulcross/logger'
import Centrifuge from 'centrifuge'
import { EventsListener } from './events-listener.js'
import { DonationAlertsDonationEvent } from './events/donations/donation-alerts-donation-event.js'
import { DonationAlertsGoalUpdateEvent } from './events/goals/donation-alerts-goal-update-event.js'
import { DonationAlertsPollUpdateEvent } from './events/polls/donation-alerts-poll-update-event.js'
import { createTrackedWebSocket } from './utils/create-tracked-web-socket.js'
import { transformChannel } from './utils/transform-channel.js'

/** @internal */
interface ConnectContext {
	client: string
	transport: string
	latency: number
}

/** @internal */
interface DisconnectContext {
	reason: string
	reconnect: boolean
}

interface PublicationHandler {
	publish: (context: PublicationContext) => void
	isConfirmed: boolean
}

interface ChannelListeners {
	subscription: Subscription
	callbacks: Map<EventsListener, PublicationHandler>
	pending?: Promise<void>
}

const SOCKET_TIMEOUT_MS = 10_000
const SUBSCRIPTION_TIMEOUT_MS = 40_000

/**
 * Configuration for {@link UserEventsClient}.
 *
 * @remarks
 * Defines the settings required to initialize an instance of `UserEventsClient`.
 * Includes user identification, an API client for server interaction, and optional logger options.
 */
export interface UserEventsClientConfig {
	user: UserIdResolvable
	apiClient: ApiClient
	loggerOptions?: Partial<LoggerOptions>
}

/**
 * Client for managing and subscribing to Donation Alerts events.
 *
 * This class provides a WebSocket-based interface for real-time interaction with the Donation Alerts platform.
 * It connects to its Centrifugo WebSocket server, enabling receiving notifications
 * about donations, goal updates, and poll updates.
 *
 * Designed for single-user use cases, it supports managing connection states (connect, disconnect, reconnect)
 * and subscribing to or unsubscribing from specific event types.
 */
@ReadDocumentation('events')
export class UserEventsClient extends EventEmitter {
	private readonly _logger: Logger
	private readonly _userId: number
	private readonly _apiClient: ApiClient
	private readonly _channels = new Map<string, ChannelListeners>()
	private readonly _centrifuge: Centrifuge
	private _client: string | null = null
	private _socket?: WebSocket
	private _connectionLifetime = new AbortController()
	private _pendingConnection?: Promise<void>

	private readonly _subscriptionListeners: SubscriptionEvents = {
		subscribe: (ctx: SubscribeSuccessContext) => {
			this._logger.debug(`[USER:${this._userId}] [SUBSCRIBE]`, ctx)

			this._logger.info(
				`[USER:${this._userId}] ${ctx.isResubscribe ? 'Resubscribed' : 'Subscribed'} to ${ctx.channel}`,
			)
		},
		error: (ctx: SubscribeErrorContext) => {
			this._logger.debug(`[USER:${this._userId}] [SUBSCRIBE ERROR]`, ctx)
		},
		unsubscribe: (ctx: UnsubscribeContext) => {
			this._logger.debug(`[UNSUBSCRIBE] [USER:${this._userId}]`, ctx)
			this._logger.info(`[USER:${this._userId}] Unsubscribed from ${ctx.channel}`)
		},
		join: (ctx: JoinLeaveContext) => {
			this._logger.debug(`[USER:${this._userId}] [JOIN]`, ctx)
		},
		leave: (ctx: JoinLeaveContext) => {
			this._logger.debug(`[USER:${this._userId}] [LEAVE]`, ctx)
		},
	}

	/**
	 * Fires when the client establishes a connection with Centrifugo server.
	 */
	public readonly onConnect = this.registerEvent()

	/**
	 * Fires when the client disconnects from the Centrifugo server.
	 */
	public readonly onDisconnect = this.registerEvent<[reason: string, reconnect: boolean]>()

	/**
	 * Initializes a client for listening to various Donation Alerts events.
	 *
	 * @remarks This client is designed for single-user scenarios, with event subscriptions managed
	 *         through Centrifugo WebSocket connections.
	 *
	 * @param config Configuration required for setting up the client, including user information,
	 *               an API client for server communication, and optional logger options.
	 *
	 */
	constructor(config: UserEventsClientConfig) {
		super()

		this._logger = createLogger({ context: 'da:events', ...config.loggerOptions })
		this._userId = extractUserId(config.user)
		this._apiClient = config.apiClient

		this._centrifuge = new Centrifuge('wss://centrifugo.donationalerts.com/connection/websocket', {
			websocket: createTrackedWebSocket(socket => {
				this._socket = socket
			}),
			pingInterval: 15_000,
			ping: true,
			minRetry: 0,
			maxRetry: 30_000,
			onPrivateSubscribe: (
				ctx: SubscribePrivateContext,
				callback: (response: SubscribePrivateResponse) => void,
			): void => {
				const { signal } = this._connectionLifetime

				this._apiClient.centrifugo
					.subscribeUserToPrivateChannels(
						this._userId,
						ctx.data.client,
						ctx.data.channels as CentrifugoChannel[],
						{ transformChannel: false },
						{
							fetchOptions: { signal },
							rateLimiterOptions: {
								limitBehavior: 'enqueue',
								priority: 5,
								signal,
							},
						},
					)
					.then(
						channels => {
							if (signal.aborted)
								return

							callback({
								status: 200,
								data: {
									channels: channels.map(channel => ({ channel: channel.channel, token: channel.token })),
								},
							})
						},
						(err: unknown) => {
							if (signal.aborted)
								return

							this._logger.error(err)
							callback({ status: 500, data: { channels: [] } })
						},
					)
					.catch(err => this._logger.error(err))
			},
		})

		this._centrifuge.on('connect', (ctx: ConnectContext) => {
			this._client = ctx.client
			this._logger.debug(`[USER:${this._userId}] [CONNECT]`, ctx)
			this._logger.info(`[USER:${this._userId}] Connection established to Centrifugo server`)
			this.emit(this.onConnect)
		})

		this._centrifuge.on('disconnect', (ctx: DisconnectContext) => {
			this._client = null
			this._logger.debug(`[USER:${this._userId}] [DISCONNECT]`, ctx)
			this.emit(this.onDisconnect, ctx.reason, ctx.reconnect)
		})
	}

	/**
	 * Unique identifier of the user associated with this client.
	 */
	public get userId(): number {
		return this._userId
	}

	/**
	 * Client ID assigned by the Centrifugo server.
	 *
	 * Returns `null` if the client is not connected.
	 */
	public get clientId(): string | null {
		return this._client
	}

	/**
	 * Indicates whether the client is connected to the Centrifugo server.
	 *
	 * @returns `true` if the client is connected; otherwise `false`.
	 */
	public get isConnected(): boolean {
		return this._centrifuge.isConnected()
	}

	/**
	 * Establishes a connection to the Centrifugo server.
	 *
	 * @param restoreExistingListeners Specifies whether existing listeners should be restored after connection.
	 *                                 Defaults to `true`.
	 */
	public async connect(restoreExistingListeners: boolean = true): Promise<void> {
		if (!restoreExistingListeners && this._channels.size > 0)
			await this.disconnect(true)

		await this._connect()
	}

	/**
	 * Closes the connection to the Centrifugo server.
	 *
	 * Cancels any connection attempt and subscriptions that are still awaiting confirmation.
	 * When Centrifuge emits a disconnect event, {@link onDisconnect} fires before this method resolves.
	 *
	 * @param removeListeners Indicates whether all active listeners should be removed on disconnect.
	 *                        If set to `false`, the listeners will be restored on the next connection.
	 *                        Default to `false`.
	 */
	public async disconnect(removeListeners: boolean = false): Promise<void> {
		for (const [channel, { subscription, callbacks }] of this._channels) {
			if (removeListeners) {
				callbacks.clear()
			}
			else {
				for (const [listener, handler] of callbacks) {
					if (!handler.isConfirmed)
						callbacks.delete(listener)
				}
			}

			if (callbacks.size === 0) {
				this._channels.delete(channel)
				this._unsubscribe(subscription)
			}
		}

		this._disconnect()
	}

	/**
	 * Re-establishes the connection to the Centrifugo server.
	 *
	 * @param removeListeners Indicates whether all listeners should be removed during reconnection.
	 *                        If `false`, all listeners will be restored automatically after reconnection.
	 *                        Defaults to `false`.
	 */
	public async reconnect(removeListeners: boolean = false): Promise<void> {
		await this.disconnect(removeListeners)
		await this.connect(!removeListeners)
	}

	/**
	 * Subscribes to donation events from Donation Alerts.
	 *
	 * @param callback A function invoked whenever a donation event is received.
	 *                 The callback receives an instance of {@link DonationAlertsDonationEvent}.
	 * @returns The {@link EventsListener} once the channel subscription is confirmed.
	 * @throws If the connection or subscription cannot be established.
	 */
	public async onDonation(callback: (event: DonationAlertsDonationEvent) => void): Promise<EventsListener> {
		return await this._createListener<DonationAlertsDonationEventData, DonationAlertsDonationEvent>(
			'$alerts:donation',
			DonationAlertsDonationEvent,
			callback,
		)
	}

	/**
	 * Subscribes to goal update events from Donation Alerts.
	 *
	 * @param callback A function invoked whenever a goal update event is received.
	 *                 The callback receives an instance of {@link DonationAlertsGoalUpdateEvent}.
	 * @returns The {@link EventsListener} once the channel subscription is confirmed.
	 * @throws If the connection or subscription cannot be established.
	 */
	public async onGoalUpdate(callback: (event: DonationAlertsGoalUpdateEvent) => void): Promise<EventsListener> {
		return await this._createListener<DonationAlertsGoalUpdateEventData, DonationAlertsGoalUpdateEvent>(
			'$goals:goal',
			DonationAlertsGoalUpdateEvent,
			callback,
		)
	}

	/**
	 * Subscribes to poll update events from Donation Alerts.
	 *
	 * @param callback A function invoked whenever a poll update event is received.
	 *                 The callback receives an instance of {@link DonationAlertsPollUpdateEvent}.
	 * @returns The {@link EventsListener} once the channel subscription is confirmed.
	 * @throws If the connection or subscription cannot be established.
	 */
	public async onPollUpdate(callback: (event: DonationAlertsPollUpdateEvent) => void): Promise<EventsListener> {
		return await this._createListener<DonationAlertsPollUpdateEventData, DonationAlertsPollUpdateEvent>(
			'$polls:poll',
			DonationAlertsPollUpdateEvent,
			callback,
		)
	}

	/**
	 * Removes a listener and unsubscribes from its channel when no listeners remain on it.
	 *
	 * @remarks
	 * If this is the last listener, the WebSocket connection is also closed.
	 * A concurrent registration that is still waiting for that connection is cancelled as well.
	 *
	 * @param listener The {@link EventsListener} instance to be removed.
	 */
	public async removeEventsListener(listener: EventsListener): Promise<void> {
		const channel = this._channels.get(listener.channelName)

		if (!channel?.callbacks.delete(listener) || channel.callbacks.size > 0)
			return

		this._channels.delete(listener.channelName)
		this._unsubscribe(channel.subscription)

		if (this._channels.size === 0)
			this._disconnect()
	}

	private async _connect(): Promise<void> {
		if (this._pendingConnection)
			return await this._pendingConnection

		if (this.isConnected)
			return

		const { signal } = this._connectionLifetime

		this._pendingConnection = this._openConnection(signal).finally(() => {
			if (!signal.aborted)
				this._pendingConnection = undefined
		})

		return await this._pendingConnection
	}

	private async _openConnection(signal: AbortSignal): Promise<void> {
		const token = await this._apiClient.users.getSocketConnectionToken(this._userId, {
			fetchOptions: { signal },
			rateLimiterOptions: { limitBehavior: 'enqueue', priority: 5, signal },
		})

		signal.throwIfAborted()

		// Centrifuge can reconnect on its own while the token request is pending.
		if (this.isConnected)
			return

		const { promise, resolve, reject } = Promise.withResolvers<undefined>()
		const connected = (): void => resolve(undefined)
		const abort = (): void => reject(signal.reason)
		const timeout = setTimeout(
			() => reject(new Error(`[USER:${this._userId}] Could not connect to Centrifugo server`)),
			SOCKET_TIMEOUT_MS,
		)

		signal.addEventListener('abort', abort, { once: true })
		this._centrifuge.once('connect', connected)

		try {
			this._centrifuge.setToken(token)

			// A manual disconnect clears Centrifuge's subscription registry.
			for (const { subscription } of this._channels.values())
				subscription.subscribe()

			this._centrifuge.connect()
			await promise
		}
		catch (err) {
			if (!signal.aborted)
				this._closeTransport()

			throw err
		}
		finally {
			clearTimeout(timeout)
			signal.removeEventListener('abort', abort)
			this._centrifuge.removeListener('connect', connected)
		}
	}

	private _disconnect(): void {
		this._connectionLifetime.abort()
		this._connectionLifetime = new AbortController()
		this._pendingConnection = undefined
		this._client = null
		this._closeTransport()
	}

	private _closeTransport(): void {
		const socket = this._socket
		this._socket = undefined

		try {
			this._centrifuge.disconnect()
		}
		finally {
			if (socket) {
				Object.assign(socket, { onopen: null, onmessage: null, onclose: null, onerror: null })

				// Centrifuge only closes the transport after the WebSocket has opened.
				if (socket.readyState === globalThis.WebSocket.CONNECTING)
					socket.close()
			}
		}
	}

	private async _createListener<D, T>(
		channel: CentrifugoChannel,
		evt: new (data: D) => T,
		callback: (event: T) => void,
	): Promise<EventsListener> {
		const { signal } = this._connectionLifetime
		await this._connect()
		signal.throwIfAborted()

		let entry = this._channels.get(channel)

		if (!entry) {
			const callbacks = new Map<EventsListener, PublicationHandler>()
			const fullChannel = transformChannel(channel, this._userId)

			const subscription = this._centrifuge.subscribe(
				fullChannel,
				{
					...this._subscriptionListeners,
					publish: (ctx: PublicationContext) => {
						this._logger.debug(`[USER:${this._userId}] [PUBLISH] (${fullChannel})`, ctx)

						for (const { publish } of callbacks.values())
							publish(ctx)
					},
				},
			)
			entry = { subscription, callbacks }
			this._channels.set(channel, entry)
		}

		const listener = new EventsListener(channel, this._userId, entry.subscription.channel, this)

		const handler: PublicationHandler = {
			publish: ctx => {
				try {
					Promise.resolve(callback(new evt(ctx.data as D))).catch(err => this._logger.error(err))
				}
				catch (err) {
					this._logger.error(err)
				}
			},
			isConfirmed: false,
		}

		// Centrifuge can deliver publications before the registration promise resolves.
		entry.callbacks.set(listener, handler)

		try {
			await this._waitForSubscription(entry, signal)
			signal.throwIfAborted()
			handler.isConfirmed = true

			return listener
		}
		catch (err) {
			await this.removeEventsListener(listener)
			throw err
		}
	}

	private async _waitForSubscription(entry: ChannelListeners, signal: AbortSignal): Promise<void> {
		if (entry.pending)
			return await entry.pending

		const { subscription } = entry
		const { promise, resolve, reject } = Promise.withResolvers<undefined>()
		const succeed = (): void => resolve(undefined)

		const fail = (ctx: SubscribeErrorContext): void => {
			reject(new Error(`Could not subscribe to ${ctx.channel}: ${ctx.message}`))
		}

		const abort = (): void => reject(signal.reason)
		const timeout = setTimeout(
			() => reject(new Error(`Could not subscribe to ${subscription.channel}: timed out`)),
			SUBSCRIPTION_TIMEOUT_MS,
		)

		entry.pending = promise.finally(() => {
			clearTimeout(timeout)
			signal.removeEventListener('abort', abort)
			subscription.removeListener('subscribe', succeed)
			subscription.removeListener('error', fail)
			entry.pending = undefined
		})

		signal.addEventListener('abort', abort, { once: true })
		subscription.once('subscribe', succeed)
		subscription.once('error', fail)

		try {
			subscription.ready(succeed, fail)
		}
		catch (err) {
			reject(err)
		}

		return await entry.pending
	}

	private _unsubscribe(subscription: Subscription): void {
		subscription.unsubscribe()
		subscription.removeAllListeners()
	}
}

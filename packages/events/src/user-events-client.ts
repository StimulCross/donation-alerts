import type { ApiClient } from '@donation-alerts/api'
import type { CentrifugoChannel, Listener, UserIdResolvable } from '@donation-alerts/common'
import type { Logger } from '@stimulcross/logger'
import type {
	JoinLeaveContext,
	PublicationContext,
	SubscribeErrorContext,
	SubscribePrivateContext,
	SubscribePrivateResponse,
	Subscription,
} from 'centrifuge'
import type { ChannelSubscription } from './channel-subscription.js'
import type { DonationAlertsDonationEventData } from './events/donations/donation-alerts-donation-event.js'
import type { DonationAlertsGoalUpdateEventData } from './events/goals/donation-alerts-goal-update-event.js'
import type { DonationAlertsPollUpdateEventData } from './events/polls/donation-alerts-poll-update-event.js'
import type { UserChannelEvents, UserEventsClientEvents } from './types/client-events.js'
import { Priority } from '@donation-alerts/api'
import { EventSource, extractUserId, ReadDocumentation } from '@donation-alerts/common/internal'
import Centrifuge from 'centrifuge'
import { ClientDisposedError, ConnectionError, SubscriptionError } from './errors/index.js'
import { DonationAlertsDonationEvent } from './events/donations/donation-alerts-donation-event.js'
import { DonationAlertsGoalUpdateEvent } from './events/goals/donation-alerts-goal-update-event.js'
import { DonationAlertsPollUpdateEvent } from './events/polls/donation-alerts-poll-update-event.js'
import { createTrackedWebSocket } from './utils/create-tracked-web-socket.js'
import { transformChannel } from './utils/transform-channel.js'

interface ConnectContext {
	client: string
	transport: string
	latency: number
}

interface DisconnectContext {
	reason: string
	reconnect: boolean
}

interface SubscriptionEntry {
	handlePublication: (ctx: PublicationContext) => void
	isConfirmed: boolean
}

interface ChannelEntry {
	transportSubscription: Subscription
	subscriptions: Map<ChannelSubscription, SubscriptionEntry>
	isSubscribed: boolean
	pendingConfirmation?: Promise<void>
}

const SOCKET_TIMEOUT_MS = 10_000
const SUBSCRIPTION_TIMEOUT_MS = 40_000

interface UserEventsClientOptions {
	user: UserIdResolvable
	apiClient: ApiClient
	logger: Logger
	onDispose: (client: UserEventsClient) => void
}

type ChannelDefinitions = {
	[K in keyof UserChannelEvents]: {
		channel: CentrifugoChannel
		mapEvent: (data: unknown) => UserChannelEvents[K]
	}
}

const CHANNEL_DEFINITIONS: ChannelDefinitions = {
	'donation': {
		channel: '$alerts:donation',
		mapEvent: data => new DonationAlertsDonationEvent(data as DonationAlertsDonationEventData),
	},
	'goal-update': {
		channel: '$goals:goal',
		mapEvent: data => new DonationAlertsGoalUpdateEvent(data as DonationAlertsGoalUpdateEventData),
	},
	'poll-update': {
		channel: '$polls:poll',
		mapEvent: data => new DonationAlertsPollUpdateEvent(data as DonationAlertsPollUpdateEventData),
	},
}

/**
 * Options for {@link UserEventsClient.disconnect} and {@link UserEventsClient.reconnect}.
 */
export interface DisconnectOptions {
	/**
	 * Whether to remove all channel subscriptions.
	 *
	 * If `false`, confirmed subscriptions are restored on the next connection.
	 *
	 * @default false
	 */
	removeSubscriptions?: boolean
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
export class UserEventsClient extends EventSource<UserEventsClientEvents> {
	private readonly _logger: Logger
	private readonly _userId: number
	private readonly _apiClient: ApiClient
	private readonly _onDispose: (client: UserEventsClient) => void

	private readonly _channels = new Map<CentrifugoChannel, ChannelEntry>()
	private readonly _centrifuge: Centrifuge
	private _clientId: string | null = null
	private _socket?: WebSocket
	private _connectionLifetime = new AbortController()
	private _channelAuthorizationLifetime = new AbortController()
	private _pendingConnection?: Promise<void>
	private _isDisposed = false

	/** @internal */
	constructor(config: UserEventsClientOptions) {
		super({ onError: error => config.logger.error(error) })

		this._logger = config.logger
		this._userId = extractUserId(config.user)
		this._apiClient = config.apiClient
		this._onDispose = config.onDispose

		this._centrifuge = new Centrifuge('wss://centrifugo.donationalerts.com/connection/websocket', {
			websocket: createTrackedWebSocket(socket => {
				this._socket = socket
			}),
			pingInterval: 15_000,
			ping: true,
			minRetry: 0,
			maxRetry: 30_000,
			onPrivateSubscribe: (ctx, callback) => {
				void this._authorizeChannels(ctx, callback).catch(err => this._logger.error(err))
			},
		})

		this._centrifuge.on('connect', (ctx: ConnectContext) => {
			this._clientId = ctx.client
			this._logger.debug(`[USER:${this._userId}] [CONNECT]`, ctx)
			this._logger.info(`[USER:${this._userId}] Connection established to Centrifugo server`)
			this._emitter.emit('connect')
		})

		this._centrifuge.on('disconnect', (ctx: DisconnectContext) => {
			this._clientId = null
			this._channelAuthorizationLifetime.abort()
			this._channelAuthorizationLifetime = new AbortController()

			for (const channel of this._channels.values())
				channel.isSubscribed = false

			this._logger.debug(`[USER:${this._userId}] [DISCONNECT]`, ctx)
			this._emitter.emit('disconnect', ctx.reason, ctx.reconnect)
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
		return this._clientId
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
	 * Indicates whether the client has been disposed.
	 *
	 * @returns `true` if the client has been disposed, otherwise `false`.
	 */
	public get isDisposed(): boolean {
		return this._isDisposed
	}

	/**
	 * Establishes a connection to the Centrifugo server.
	 *
	 * Existing confirmed subscriptions are restored. To drop them first, call
	 * {@link disconnect} with `removeSubscriptions: true`.
	 *
	 * @throws {ClientDisposedError} If the client is disposed.
	 * @throws {ConnectionError} If the connection fails, times out, or is cancelled by {@link disconnect}.
	 */
	public async connect(): Promise<void> {
		this._assertNotDisposed()

		await this._connect()
	}

	/**
	 * Closes the connection to the Centrifugo server.
	 *
	 * Cancels pending connection attempts and unconfirmed subscriptions.
	 * Never throws. Cleanup failures are logged.
	 *
	 * @param options Options for disconnecting.
	 */
	public async disconnect(options?: DisconnectOptions): Promise<void> {
		if (this._isDisposed)
			return

		this._disconnectWithSubscriptions(options?.removeSubscriptions ?? false)
	}

	/**
	 * Re-establishes the connection to the Centrifugo server.
	 *
	 * @throws {ClientDisposedError} If the client is disposed.
	 * @throws {ConnectionError} If the new connection fails.
	 */
	public async reconnect(options?: DisconnectOptions): Promise<void> {
		this._assertNotDisposed()

		await this.disconnect(options)
		await this.connect()
	}

	/**
	 * Permanently disposes of this client and releases its resources.
	 *
	 * Cancels pending connection and subscription attempts, removes all channel subscriptions
	 * and connection listeners, and initiates
	 * transport closure.
	 *
	 * Once disposed, activation methods throw {@link ClientDisposedError}.
	 *
	 * This method does not wait for server acknowledgement, physical transport closure,
	 * or completion of previously invoked listeners.
	 *
	 * Never throws. Cleanup failures are logged.
	 */
	public async dispose(): Promise<void> {
		if (this._isDisposed)
			return

		this._isDisposed = true

		try {
			this._onDispose(this)
		}
		catch (err) {
			this._logger.error(err)
		}

		this._disconnectWithSubscriptions(true)
		this._emitter.clear()
	}

	/**
	 * Subscribes to a remote Donation Alerts event.
	 *
	 * The connection and channel subscription are established as needed.
	 * Publications may arrive before the subscription promise resolves.
	 * This method is separate from {@link on}, which registers local listeners.
	 *
	 * @param event Name of the remote event.
	 * @param listener Callback invoked for each received event.
	 *
	 * @returns The {@link ChannelSubscription} once the channel is confirmed.
	 *
	 * @throws {ClientDisposedError} If the client is disposed.
	 * @throws {ConnectionError} If the connection cannot be established.
	 * @throws {SubscriptionError} If the subscription cannot be confirmed.
	 */
	public async subscribe<K extends keyof UserChannelEvents>(
		event: K,
		listener: Listener<[event: UserChannelEvents[K]]>,
	): Promise<ChannelSubscription<K>> {
		this._assertNotDisposed()

		if (typeof listener !== 'function')
			throw new TypeError('Listener must be a function')

		if (!Object.hasOwn(CHANNEL_DEFINITIONS, event))
			throw new TypeError(`Unknown remote event: ${event}`)

		const { channel, mapEvent } = CHANNEL_DEFINITIONS[event]

		return await this._createSubscription(event, channel, mapEvent, listener)
	}

	protected override _assertCanSubscribe(): void {
		this._assertNotDisposed()
	}

	private _assertNotDisposed(): void {
		if (this._isDisposed)
			throw new ClientDisposedError(this._userId)
	}

	private async _authorizeChannels(
		{ data: { client, channels } }: SubscribePrivateContext,
		callback: (response: SubscribePrivateResponse) => void,
	): Promise<void> {
		const signal = AbortSignal.any([this._connectionLifetime.signal, this._channelAuthorizationLifetime.signal])
		const subscriptions = channels.map(channel => this._centrifuge.getSub(channel))
		let response: SubscribePrivateResponse

		try {
			const authorized = await this._apiClient.centrifugo.subscribeUserToPrivateChannels(
				this._userId,
				client,
				channels,
				{ transformChannel: false },
				{
					fetchOptions: { signal },
					rateLimiterOptions: { limitBehavior: 'enqueue', priority: Priority.Highest, signal },
				},
			)

			response = {
				status: 200,
				data: { channels: authorized.map(({ channel, token }) => ({ channel, token })) },
			}
		}
		catch (err) {
			if (signal.aborted)
				return

			this._logger.error(err)
			response = { status: 500, data: { channels: [] } }
		}

		if (signal.aborted)
			return

		// Centrifuge 2.8.5 shares this array with the authorization callback.
		// Remove obsolete entries before it looks up subscriptions by channel name.
		for (let index = channels.length - 1; index >= 0; index--) {
			if (this._centrifuge.getSub(channels[index]) !== subscriptions[index])
				channels.splice(index, 1)
		}

		if (channels.length > 0)
			callback(response)
	}

	private _disconnectWithSubscriptions(removeSubscriptions: boolean): void {
		const errors: unknown[] = []

		for (const [channel, { transportSubscription, subscriptions }] of this._channels) {
			if (removeSubscriptions) {
				subscriptions.clear()
			}
			else {
				for (const [subscription, entry] of subscriptions) {
					if (!entry.isConfirmed)
						subscriptions.delete(subscription)
				}
			}

			if (subscriptions.size === 0) {
				this._channels.delete(channel)

				try {
					this._unsubscribeChannel(transportSubscription)
				}
				catch (err) {
					errors.push(err)
				}
			}
		}

		try {
			this._disconnect()
		}
		catch (err) {
			errors.push(err)
		}

		for (const err of errors)
			this._logger.error(err)
	}

	private async _connect(): Promise<void> {
		this._assertNotDisposed()

		const { signal } = this._connectionLifetime

		if (this._pendingConnection) {
			await this._pendingConnection
			signal.throwIfAborted()

			return
		}

		if (this.isConnected)
			return

		this._pendingConnection = this._openConnection(signal)
			.catch((err: unknown) => {
				signal.throwIfAborted()

				if (err instanceof ConnectionError)
					throw err

				throw new ConnectionError(this._userId, 'Could not connect to Centrifugo server', { cause: err })
			})
			.finally(() => {
				if (!signal.aborted)
					this._pendingConnection = undefined
			})

		await this._pendingConnection
		signal.throwIfAborted()
	}

	private async _openConnection(signal: AbortSignal): Promise<void> {
		const { promise: cancelled, reject } = Promise.withResolvers<never>()
		const abort = (): void => reject(signal.reason)
		signal.addEventListener('abort', abort, { once: true })

		try {
			const token = await Promise.race([
				cancelled,
				this._apiClient.users.getSocketConnectionToken(this._userId, {
					fetchOptions: { signal },
					rateLimiterOptions: { limitBehavior: 'enqueue', priority: Priority.Highest, signal },
				}),
			])
			signal.throwIfAborted()

			if (!this.isConnected)
				await this._connectTransport(token, cancelled, signal)
		}
		finally {
			signal.removeEventListener('abort', abort)
		}
	}

	private async _connectTransport(token: string, cancelled: Promise<never>, signal: AbortSignal): Promise<void> {
		const { promise, resolve, reject } = Promise.withResolvers<undefined>()
		const connected = (): void => resolve(undefined)
		const timeout = setTimeout(
			() => reject(new ConnectionError(this._userId, 'Could not connect to Centrifugo server: timed out')),
			SOCKET_TIMEOUT_MS,
		)

		this._centrifuge.once('connect', connected)

		try {
			this._centrifuge.setToken(token)

			// A manual disconnect clears Centrifuge's subscription registry.
			for (const { transportSubscription } of this._channels.values())
				transportSubscription.subscribe()

			this._centrifuge.connect()
			await Promise.race([promise, cancelled])
		}
		catch (err) {
			if (!signal.aborted) {
				try {
					this._closeTransport()
				}
				catch (err_) {
					this._logger.error(err_)
				}
			}

			throw err
		}
		finally {
			clearTimeout(timeout)
			this._centrifuge.removeListener('connect', connected)
		}
	}

	private _disconnect(): void {
		this._connectionLifetime.abort(new ConnectionError(this._userId, 'Connection cancelled by disconnect'))

		if (!this._isDisposed)
			this._connectionLifetime = new AbortController()

		this._pendingConnection = undefined
		this._clientId = null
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

				if (
					socket.readyState === socket.CONNECTING
					|| socket.readyState === socket.OPEN
				)
					socket.close()
			}
		}
	}

	private _hasSubscription(channel: CentrifugoChannel, subscription: ChannelSubscription): boolean {
		return this._channels.get(channel)?.subscriptions.has(subscription) ?? false
	}

	private _isSubscribed(channel: CentrifugoChannel, subscription: ChannelSubscription): boolean {
		const entry = this._channels.get(channel)

		return this.isConnected
			&& entry !== undefined
			&& entry.isSubscribed
			&& entry.subscriptions.has(subscription)
	}

	private async _removeSubscription(channel: CentrifugoChannel, subscription: ChannelSubscription): Promise<void> {
		const entry = this._channels.get(channel)

		if (!entry?.subscriptions.delete(subscription) || entry.subscriptions.size > 0)
			return

		this._channels.delete(channel)

		const errors: unknown[] = []

		try {
			this._unsubscribeChannel(entry.transportSubscription)
		}
		catch (err) {
			errors.push(err)
		}

		if (this._channels.size === 0) {
			try {
				this._disconnect()
			}
			catch (err) {
				errors.push(err)
			}
		}

		for (const err of errors)
			this._logger.error(err)
	}

	private async _createSubscription<K extends keyof UserChannelEvents, T>(
		event: K,
		channel: CentrifugoChannel,
		createEvent: (data: unknown) => T,
		listener: Listener<[event: T]>,
	): Promise<ChannelSubscription<K>> {
		const { signal } = this._connectionLifetime
		await this._connect()
		signal.throwIfAborted()

		let entry = this._channels.get(channel)

		if (!entry) {
			const channelState: Pick<ChannelEntry, 'subscriptions' | 'isSubscribed'> = {
				subscriptions: new Map<ChannelSubscription, SubscriptionEntry>(),
				isSubscribed: false,
			}

			const fullChannel = transformChannel(channel, this._userId)

			const transportSubscription = this._centrifuge.subscribe(
				fullChannel,
				{
					subscribe: ctx => {
						this._logger.debug(`[USER:${this._userId}] [SUBSCRIBE]`, ctx)
						channelState.isSubscribed = true
						this._logger.info(`[USER:${this._userId}] ${ctx.isResubscribe ? 'Resubscribed' : 'Subscribed'} to ${ctx.channel}`)
					},
					unsubscribe: ctx => {
						this._logger.debug(`[UNSUBSCRIBE] [USER:${this._userId}]`, ctx)
						channelState.isSubscribed = false
						this._logger.info(`[USER:${this._userId}] Unsubscribed from ${ctx.channel}`)
					},
					error: (ctx: SubscribeErrorContext) => {
						this._logger.debug(`[USER:${this._userId}] [SUBSCRIBE ERROR]`, ctx)
						channelState.isSubscribed = false
					},
					publish: ctx => {
						this._logger.debug(`[USER:${this._userId}] [PUBLISH] (${fullChannel})`, ctx)

						for (const { handlePublication } of channelState.subscriptions.values())
							handlePublication(ctx)
					},
					join: (ctx: JoinLeaveContext) => {
						this._logger.debug(`[USER:${this._userId}] [JOIN]`, ctx)
					},
					leave: (ctx: JoinLeaveContext) => {
						this._logger.debug(`[USER:${this._userId}] [LEAVE]`, ctx)
					},
				},
			)

			entry = Object.assign(
				channelState,
				{ transportSubscription } satisfies Omit<ChannelEntry, keyof typeof channelState>,
			)

			this._channels.set(channel, entry)
		}

		// eslint-disable-next-line ts/no-this-alias,unicorn/no-this-assignment
		const self = this

		const subscription: ChannelSubscription<K> = Object.freeze({
			userId: this._userId,
			event,
			channel: entry.transportSubscription.channel,

			get isClosed(): boolean {
				return !self._hasSubscription(channel, subscription)
			},

			get isSubscribed(): boolean {
				return self._isSubscribed(channel, subscription)
			},

			unsubscribe: async () => {
				await this._removeSubscription(channel, subscription)
			},
		})

		const subscriptionEntry: SubscriptionEntry = {
			handlePublication: ctx => {
				try {
					const result = listener(createEvent(ctx.data))

					if (result !== undefined)
						void Promise.resolve(result).catch(err => this._logger.error(err))
				}
				catch (err) {
					this._logger.error(err)
				}
			},
			isConfirmed: false,
		}

		// Centrifuge can deliver publications before the registration promise resolves.
		entry.subscriptions.set(subscription, subscriptionEntry)

		try {
			await this._waitForChannelSubscription(entry, signal)
			signal.throwIfAborted()
			subscriptionEntry.isConfirmed = true

			return subscription
		}
		catch (err) {
			await this._removeSubscription(channel, subscription)
			throw err
		}
	}

	private async _waitForChannelSubscription(entry: ChannelEntry, signal: AbortSignal): Promise<void> {
		if (entry.pendingConfirmation)
			return await entry.pendingConfirmation

		const { transportSubscription } = entry
		const { promise, resolve, reject } = Promise.withResolvers<undefined>()
		const succeed = (): void => resolve(undefined)

		const fail = (ctx: SubscribeErrorContext): void => {
			reject(new SubscriptionError(this._userId, ctx.channel, ctx.message))
		}

		const abort = (): void => reject(signal.reason)
		const timeout = setTimeout(
			() => reject(new SubscriptionError(this._userId, transportSubscription.channel, 'timed out')),
			SUBSCRIPTION_TIMEOUT_MS,
		)

		entry.pendingConfirmation = promise.finally(() => {
			clearTimeout(timeout)
			signal.removeEventListener('abort', abort)
			transportSubscription.removeListener('subscribe', succeed)
			transportSubscription.removeListener('error', fail)
			entry.pendingConfirmation = undefined
		})

		signal.addEventListener('abort', abort, { once: true })
		transportSubscription.once('subscribe', succeed)
		transportSubscription.once('error', fail)

		try {
			transportSubscription.ready(succeed, fail)
		}
		catch (err) {
			reject(err)
		}

		return await entry.pendingConfirmation
	}

	private _unsubscribeChannel(transportSubscription: Subscription): void {
		try {
			transportSubscription.unsubscribe()
		}
		finally {
			transportSubscription.removeAllListeners()
		}
	}
}

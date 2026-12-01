import type { ApiClient } from '@donation-alerts/api'
import type { Listener, UserIdResolvable } from '@donation-alerts/common'
import type { Logger, LoggerOptions } from '@stimulcross/logger'
import type { ChannelSubscription } from './channel-subscription.js'
import type { EventsClientEvents, UserChannelEvents } from './types/client-events.js'
import { EventSource, extractUserId, ReadDocumentation } from '@donation-alerts/common/internal'
import { createLogger } from '@stimulcross/logger'
import { UserAlreadyRegisteredError, UserNotRegisteredError } from './errors/index.js'
import { UserEventsClient } from './user-events-client.js'

/**
 * Configuration for {@link EventsClient}.
 *
 * @remarks
 * Defines the settings required to initialize the `EventsClient`, including the API client
 * for communication and optional logger configuration.
 */
export interface EventsClientOptions {
	/**
	 * The API client used to authorize connections and subscriptions.
	 */
	apiClient: ApiClient

	/**
	 * Optional configuration for event logging.
	 */
	loggerOptions?: Partial<LoggerOptions>
}

/**
 * Donation Alerts events client that manages multiple users and allows listening to
 * various events such as donations, goal updates, and poll updates.
 *
 * The `EventsClient` acts as a central manager for event subscriptions. Each user tracked
 * by the client operates within its own {@link UserEventsClient} instance. This class
 * simplifies handling multiple users while maintaining individual event subscription control.
 */
@ReadDocumentation('events')
export class EventsClient extends EventSource<EventsClientEvents> {
	private readonly _apiClient: ApiClient
	private readonly _logger: Logger
	private readonly _userClients = new Map<number, UserEventsClient>()

	/**
	 * Initializes the Donation Alerts events client.
	 *
	 * @param options Options for creating the `EventsClient`.
	 */
	constructor(options: EventsClientOptions) {
		const logger = createLogger({ context: 'da:events', ...options.loggerOptions })

		super({ onError: error => logger.error(error) })

		this._apiClient = options.apiClient
		this._logger = logger
	}

	/**
	 * Returns an instance of {@link UserEventsClient} for a specific user.
	 *
	 * @param user The ID of the user to retrieve the client instance for.
	 * @returns The {@link UserEventsClient} or `undefined` if the user is not registered.
	 */
	public getUserClient(user: UserIdResolvable): UserEventsClient | undefined {
		return this._userClients.get(extractUserId(user))
	}

	/**
	 * Returns the {@link UserEventsClient} for a user, which must be registered.
	 *
	 * @param user The user to look up.
	 * @throws {UserNotRegisteredError} If the user is not registered.
	 */
	public requireUserClient(user: UserIdResolvable): UserEventsClient {
		const userId = extractUserId(user)
		const client = this._userClients.get(userId)

		if (!client)
			throw new UserNotRegisteredError(userId)

		return client
	}

	/**
	 * Checks if a user is registered in the client.
	 *
	 * @param user The user ID to check for registration.
	 * @returns `true` if the user is registered, `false` otherwise.
	 */
	public hasUser(user: UserIdResolvable): boolean {
		return this._userClients.has(extractUserId(user))
	}

	/**
	 * Registers a user with the client and creates a new {@link UserEventsClient} for them.
	 *
	 * @param user The ID of the user to register.
	 * @returns A {@link UserEventsClient} instance for the registered user.
	 * @throws {UserAlreadyRegisteredError} If the user is already registered.
	 */
	public addUser(user: UserIdResolvable): UserEventsClient {
		const userId = extractUserId(user)

		if (this._userClients.has(userId))
			throw new UserAlreadyRegisteredError(userId)

		const client = new UserEventsClient(
			{
				user: userId,
				apiClient: this._apiClient,
				logger: this._logger,
				onDispose: disposedClient => {
					if (this._userClients.get(userId) === disposedClient)
						this._userClients.delete(userId)
				},
			},
		)

		client.on('connect', () => this._emitter.emit('connect', userId))
		client.on('disconnect', (reason, reconnect) => this._emitter.emit('disconnect', userId, reason, reconnect))

		this._userClients.set(userId, client)

		return client
	}

	/**
	 * Unregisters a user and removes their listeners and event subscriptions.
	 *
	 * Any pending connection is cancelled and active WebSocket connections are closed.
	 *
	 * @param user The ID of the user to remove.
	 * @returns `true` if the user was registered and removed, `false` otherwise.
	 */
	public async removeUser(user: UserIdResolvable): Promise<boolean> {
		const client = this._userClients.get(extractUserId(user))

		if (!client)
			return false

		await client.dispose()

		return true
	}

	/**
	 * Unregisters the users registered at the start of the call and releases their clients' resources.
	 *
	 * Failures of individual clients are logged and do not prevent the others from being disposed.
	 */
	public async removeAllUsers(): Promise<void> {
		const clients = [...this._userClients.values()]
		const results = await Promise.allSettled(
			clients.map(async client => await client.dispose()),
		)

		for (const result of results) {
			if (result.status === 'rejected')
				this._logger.error(result.reason)
		}
	}

	/**
	 * Subscribes to a remote Donation Alerts event, registering the user with this client if needed.
	 *
	 * The user must already have credentials in the authentication provider. The corresponding
	 * {@link UserEventsClient} remains registered even if the subscription fails. Publications
	 * may arrive before the returned promise resolves.
	 *
	 * @param user The user whose events are being monitored.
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
		user: UserIdResolvable,
		event: K,
		listener: Listener<[event: UserChannelEvents[K]]>,
	): Promise<ChannelSubscription<K>> {
		const userId = extractUserId(user)
		const client = this._userClients.get(userId) ?? this.addUser(userId)

		return await client.subscribe(event, listener)
	}

	/**
	 * Returns an iterator over all registered {@link UserEventsClient} instances.
	 */
	public* clients(): IterableIterator<UserEventsClient> {
		yield* this._userClients.values()
	}
}

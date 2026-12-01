# Donation Alerts - Events

Receive donations, goal updates, and poll updates from Donation Alerts in real time over WebSocket.

## Installation

The events client uses `@donation-alerts/api`, which in turn uses `@donation-alerts/auth`. Install all three packages.

Using `npm`:

```
npm i @donation-alerts/events @donation-alerts/api @donation-alerts/auth
```

Using `yarn`:

```
yarn add @donation-alerts/events @donation-alerts/api @donation-alerts/auth
```

Using `pnpm`:

```
pnpm add @donation-alerts/events @donation-alerts/api @donation-alerts/auth
```

## Which client should I use?

`EventsClient` manages the users your app listens to. Each registered user has a separate `UserEventsClient` with its own connection and subscriptions. Call `eventsClient.addUser(userId)` to register a user explicitly, or let `eventsClient.subscribe()` register them on demand.

Use `EventsClient` when you have a user ID and want to subscribe or monitor connections across users. Use the returned `UserEventsClient` when your code works with one user's events or needs to control that user's connection directly.

## Quick start

On your server, use `RefreshingAuthProvider` to register the user from the authorization code received in your OAuth callback. Request `oauth-user-show` for the connection and a subscription scope for each event you want to receive. The provider refreshes expired access tokens automatically.

```ts
import { ApiClient } from '@donation-alerts/api'
import { RefreshingAuthProvider } from '@donation-alerts/auth'
import { EventsClient } from '@donation-alerts/events'

const authProvider = new RefreshingAuthProvider({
	clientId: '<CLIENT_ID>',
	clientSecret: '<CLIENT_SECRET>',
	redirectUri: '<REDIRECT_URI>',
})

// Exchange the OAuth code for tokens and get the user's Donation Alerts ID.
const scopes = ['oauth-user-show', 'oauth-donation-subscribe']
const { userId } = await authProvider.addUserForCode('<AUTH_CODE>', scopes)

// Give the events client access to the API for WebSocket and channel authorization.
const apiClient = new ApiClient({ authProvider })
const eventsClient = new EventsClient({ apiClient })

// Register the user for events and keep their connection and subscription client.
const userClient = eventsClient.addUser(userId)

// Open the connection on demand and wait for the donation channel to be confirmed.
const donations = await userClient.subscribe('donation', event => {
	console.log(`Received ${event.amount} ${event.currency} from ${event.username}`)
})
```

For OAuth setup and token storage, see the [RefreshingAuthProvider reference](https://stimulcross.github.io/donation-alerts/classes/auth.RefreshingAuthProvider.html).

### Subscribe to donations, goals, and polls

| Event         | Required subscription scope | Callback payload                                                                                                                 |
| ------------- | --------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `donation`    | `oauth-donation-subscribe`  | [DonationAlertsDonationEvent](https://stimulcross.github.io/donation-alerts/classes/events.DonationAlertsDonationEvent.html)     |
| `goal-update` | `oauth-goal-subscribe`      | [DonationAlertsGoalUpdateEvent](https://stimulcross.github.io/donation-alerts/classes/events.DonationAlertsGoalUpdateEvent.html) |
| `poll-update` | `oauth-poll-subscribe`      | [DonationAlertsPollUpdateEvent](https://stimulcross.github.io/donation-alerts/classes/events.DonationAlertsPollUpdateEvent.html) |

To try all three subscriptions, request the scopes in the table plus `oauth-user-show`, then pass the granted scopes to `addUserForCode()`. Use the quick start through `eventsClient.addUser(userId)` to set up the clients.

```ts
import type {
	DonationAlertsDonationEvent,
	DonationAlertsGoalUpdateEvent,
	DonationAlertsPollUpdateEvent,
} from '@donation-alerts/events'

// UserEventsClient is already bound to one user, so pass the event name first.
const donations = await userClient.subscribe('donation', (event: DonationAlertsDonationEvent) => {
	console.log(`Received ${event.amount} ${event.currency} from ${event.username}`)
})

const polls = await userClient.subscribe('poll-update', (event: DonationAlertsPollUpdateEvent) => {
	console.log(`${event.title} has ${event.options.length} options`)
})

// EventsClient looks up the user client by ID and creates it if needed.
const goals = await eventsClient.subscribe(userId, 'goal-update', (event: DonationAlertsGoalUpdateEvent) => {
	console.log(`User ${userId}: ${event.title} has raised ${event.raisedAmount} of ${event.goalAmount} ${event.currency}`)
})
```

Both clients support all three events. TypeScript infers each callback's payload type from the event name using [UserChannelEvents](https://stimulcross.github.io/donation-alerts/interfaces/events.UserChannelEvents.html).

## Managing subscriptions for multiple users

Use one `EventsClient` to manage subscriptions for multiple users. Subscribe by user ID, and the first subscription creates that user's `UserEventsClient`.

```ts
import { ApiClient } from '@donation-alerts/api'
import type { RefreshingAuthProvider } from '@donation-alerts/auth'
import { EventsClient } from '@donation-alerts/events'

// The auth provider already has these users with oauth-user-show and oauth-donation-subscribe.
async function subscribeUsers(authProvider: RefreshingAuthProvider, userIds: number[]): Promise<EventsClient> {
	const eventsClient = new EventsClient({ apiClient: new ApiClient({ authProvider }) })

	for (const userId of userIds) {
		await eventsClient.subscribe(userId, 'donation', event => {
			console.log(`User ${userId} received ${event.amount} ${event.currency}`)
		})
	}

	return eventsClient
}
```

On the returned `EventsClient`, call `requireUserClient(userId)` to get a specific user's client. Call `disconnect()` on it to pause that user's subscriptions, then `connect()` to restore them. The other users' connections stay active.

## API reference

### EventsClient

Create one with `new EventsClient({ apiClient, loggerOptions })`. The API client authorizes connections and channels. `loggerOptions` is optional. See [EventsClient](https://stimulcross.github.io/donation-alerts/classes/events.EventsClient.html) and [EventsClientOptions](https://stimulcross.github.io/donation-alerts/interfaces/events.EventsClientOptions.html).

| Method                             | Behavior                                                                                                               |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `addUser(user)`                    | Registers a user for events and returns their `UserEventsClient`. Throws `UserAlreadyRegisteredError` for a duplicate. |
| `hasUser(user)`                    | Checks whether the user is registered for events.                                                                      |
| `getUserClient(user)`              | Returns the registered client or `undefined`.                                                                          |
| `requireUserClient(user)`          | Returns the registered client or throws `UserNotRegisteredError`.                                                      |
| `clients()`                        | Returns an iterator over registered user clients.                                                                      |
| `subscribe(user, event, listener)` | Reuses the user's client or registers one on demand, then delegates to its `subscribe()` method.                       |
| `removeUser(user)`                 | Disposes the user's client and unregisters them. Resolves to `true` if the user was registered, or `false` otherwise.  |
| `removeAllUsers()`                 | Disposes all user clients registered when the call begins.                                                             |

Pass the user ID as a number, a string of digits, or an object whose `id` is either form. User registration here controls event connections. The auth provider manages credentials separately. See [UserIdResolvable](https://stimulcross.github.io/donation-alerts/types/events.UserIdResolvable.html).

Register credentials with the auth provider before subscribing. When `EventsClient.subscribe()` creates a user client, the client stays registered even if the subscription fails. Retry the subscription or call `removeUser(user)` to release that client.

### UserEventsClient

`EventsClient` provides four ways to obtain a `UserEventsClient`.

- `eventsClient.addUser(user)` registers the user and returns a new client.
- `eventsClient.getUserClient(user)` returns the existing client or `undefined`.
- `eventsClient.requireUserClient(user)` returns the existing client or throws `UserNotRegisteredError`.
- `eventsClient.clients()` yields each registered user client for iteration.

```ts
// Show connection status for a user who may not have enabled events yet.
const client = eventsClient.getUserClient(userId)
console.log(client?.isConnected ?? 'Events are disabled')

// Reconnect a user who must already be registered for events.
await eventsClient.requireUserClient(userId).reconnect()

// List the connection status of every registered user.
for (const registeredClient of eventsClient.clients()) {
	console.log(registeredClient.userId, registeredClient.isConnected)
}
```

See the [UserEventsClient reference](https://stimulcross.github.io/donation-alerts/classes/events.UserEventsClient.html).

| Method or property           | Behavior                                                                                                                                  |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `subscribe(event, listener)` | Registers a callback for this user and opens the connection as needed.                                                                    |
| `connect()`                  | Opens the WebSocket connection explicitly and restores confirmed subscriptions.                                                           |
| `disconnect(options?)`       | Closes the connection and cancels pending connection attempts and unconfirmed subscriptions. Confirmed subscriptions are kept by default. |
| `reconnect(options?)`        | Disconnects, then connects again.                                                                                                         |
| `dispose()`                  | Permanently closes the client, removes its subscriptions and listeners, and unregisters it from `EventsClient`.                           |
| `userId`                     | The user's Donation Alerts ID.                                                                                                            |
| `clientId`                   | The connection ID assigned by Centrifugo, or `null` while disconnected.                                                                   |
| `isConnected`                | Whether the WebSocket connection is currently established.                                                                                |
| `isDisposed`                 | Whether the client has been permanently disposed.                                                                                         |

Pass `{ removeSubscriptions: true }` to `disconnect()` or `reconnect()` to permanently close the existing subscriptions. See [DisconnectOptions](https://stimulcross.github.io/donation-alerts/interfaces/events.DisconnectOptions.html).

### ChannelSubscription

Both `subscribe()` methods resolve to a subscription handle once the server confirms the channel. Your callback may receive events before the promise resolves. See [ChannelSubscription](https://stimulcross.github.io/donation-alerts/interfaces/events.ChannelSubscription.html).

| Method or property | Behavior                                                                                                                                     |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `userId`           | The ID of the user who owns the subscription.                                                                                                |
| `event`            | The event name passed to `subscribe()`.                                                                                                      |
| `channel`          | The full transport channel name, useful for diagnostics.                                                                                     |
| `isSubscribed`     | Whether the connection is live and the server currently confirms the channel.                                                                |
| `isClosed`         | Whether the subscription has been permanently removed.                                                                                       |
| `unsubscribe()`    | Removes this callback. Removing the last subscription for a user closes their connection. The user stays registered and can subscribe again. |

### Connection listeners

Both clients expose `on(event, listener)` for local connection events. It returns a `ListenerHandle` whose `remove()` method removes that registration synchronously. `off(event, listener)` removes the most recent registration of that callback for the event. See [ListenerHandle](https://stimulcross.github.io/donation-alerts/interfaces/events.ListenerHandle.html).

Register these listeners before calling `subscribe()` or `connect()` to observe the initial connection.

```ts
const connectListener = eventsClient.on('connect', (userId: number) => {
	console.log(`User ${userId} connected`)
})

eventsClient.on('disconnect', (userId: number, reason: string, willReconnect: boolean) => {
	console.log(`User ${userId} disconnected`, { reason, willReconnect })
})

userClient.on('connect', () => {
	console.log('The user connected')
})

userClient.on('disconnect', (reason: string, willReconnect: boolean) => {
	console.log('The user disconnected', { reason, willReconnect })
})

// During cleanup:
connectListener.remove()
```

| Event map                                                                                                        | `connect` callback arguments | `disconnect` callback arguments |
| ---------------------------------------------------------------------------------------------------------------- | ---------------------------- | ------------------------------- |
| [EventsClientEvents](https://stimulcross.github.io/donation-alerts/types/events.EventsClientEvents.html)         | `userId`                     | `userId, reason, willReconnect` |
| [UserEventsClientEvents](https://stimulcross.github.io/donation-alerts/types/events.UserEventsClientEvents.html) | None                         | `reason, willReconnect`         |

Handlers can be synchronous or return a promise. The client logs thrown errors and rejected promises and continues dispatching.

### Errors

Package-specific errors extend [EventsClientError](https://stimulcross.github.io/donation-alerts/classes/events.EventsClientError.html).

- A failed connection or channel confirmation can reject with [ConnectionError](https://stimulcross.github.io/donation-alerts/classes/events.ConnectionError.html) or [SubscriptionError](https://stimulcross.github.io/donation-alerts/classes/events.SubscriptionError.html).
- Duplicate registrations and required lookups for missing users report [UserAlreadyRegisteredError](https://stimulcross.github.io/donation-alerts/classes/events.UserAlreadyRegisteredError.html) and [UserNotRegisteredError](https://stimulcross.github.io/donation-alerts/classes/events.UserNotRegisteredError.html), respectively.
- Calling `connect()`, `reconnect()`, `subscribe()`, or `on()` on a disposed user client reports [ClientDisposedError](https://stimulcross.github.io/donation-alerts/classes/events.ClientDisposedError.html).

## Event payloads

Read event fields directly, as in `event.amount` above. Each poll entry in `event.options` is a [DonationAlertsPollOption](https://stimulcross.github.io/donation-alerts/classes/events.DonationAlertsPollOption.html).

Use `event.toJSON()` for a plain object or `JSON.stringify(event)` for a JSON string. Import [getRawData](https://stimulcross.github.io/donation-alerts/functions/events.getRawData.html) from `@donation-alerts/events` to get a deep copy of the original payload.

See the [full API reference](https://stimulcross.github.io/donation-alerts/modules/events.html) for all methods and event fields.

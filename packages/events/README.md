# Donation Alerts - Events

A simple and efficient client for subscribing to various Donation Alerts events.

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

## Usage

Create an [ApiClient](https://stimulcross.github.io/donation-alerts/classes/api.ApiClient.html) and pass it to an [EventsClient](https://stimulcross.github.io/donation-alerts/classes/events.EventsClient.html). Register the user with the authentication provider before subscribing. Request `oauth-user-show` for the connection token and `oauth-donation-subscribe`, `oauth-goal-subscribe`, or `oauth-poll-subscribe` for the channels you use.

```ts
import { ApiClient } from '@donation-alerts/api'
import { StaticAuthProvider } from '@donation-alerts/auth'
import { EventsClient } from '@donation-alerts/events'

const userId = 123456789
const authProvider = new StaticAuthProvider('<CLIENT_ID>')
authProvider.addUser(userId, '<ACCESS_TOKEN>', [
	'oauth-user-show',
	'oauth-donation-subscribe',
	'oauth-goal-subscribe',
	'oauth-poll-subscribe',
])

const apiClient = new ApiClient({ authProvider })
const eventsClient = new EventsClient({ apiClient })
const userEventsClient = eventsClient.addUser(userId)
```

### Channel subscriptions

On `EventsClient`, `subscribe(userId, event, listener)` creates and registers a `UserEventsClient` on demand. The user must already have credentials in the auth provider. The user client stays registered even if the subscription fails.

Use `subscribe` with `donation`, `goal-update`, or `poll-update`. The client connects as needed. The promise resolves to a `ChannelSubscription` when the server confirms the channel. Publications may arrive before the promise resolves.

```ts
import type {
	DonationAlertsDonationEvent,
	DonationAlertsGoalUpdateEvent,
	DonationAlertsPollUpdateEvent,
} from '@donation-alerts/events'

const donations = await userEventsClient.subscribe('donation', (event: DonationAlertsDonationEvent) => {
	console.log('New donation received', event)
})

const goals = await eventsClient.subscribe(userId, 'goal-update', (event: DonationAlertsGoalUpdateEvent) => {
	console.log('Goal updated', event)
})

const polls = await eventsClient.subscribe(userId, 'poll-update', (event: DonationAlertsPollUpdateEvent) => {
	console.log('Poll updated', event)
})

await donations.unsubscribe()
```

Call `unsubscribe()` on each subscription to remove its callback. When the last subscription for a user is removed, their connection closes. The user remains registered and can subscribe again.

### Connection management

Call `userEventsClient.connect()` to establish the WebSocket connection explicitly. Call `disconnect()` to close it and cancel unconfirmed subscriptions. A subsequent `connect()` restores confirmed subscriptions. `reconnect()` performs both operations in sequence. To close subscriptions permanently, pass `{ removeSubscriptions: true }` to `disconnect()` or `reconnect()`.

The client requests connection tokens and private channel authorization through its `ApiClient` with `Priority.Highest`. If the transport reconnects automatically, pending authorization for the previous connection is cancelled and channels are authorized for the new connection.

`subscription.isSubscribed` reports whether the connection and channel are active. `subscription.isClosed` reports whether the subscription has been removed permanently.

Use `getUserClient(userId)` for an optional lookup or `requireUserClient(userId)` when the user must be registered. Await `removeUser(userId)` to dispose the user's client and unregister them from `EventsClient`. Await `removeAllUsers()` to dispose all registered event clients. Manage stored tokens separately through the authentication provider.

### Connection events

Register local connection listeners with `on()`. It returns a `ListenerHandle` whose `remove()` method removes that registration synchronously. You can also remove the most recent registration of a callback with `off(event, callback)`.

```ts
const connectListener = eventsClient.on('connect', (userId: number) => {
	console.log(`User ${userId} connected`)
})

userEventsClient.on('disconnect', (reason: string, willReconnect: boolean) => {
	console.log('Disconnected', reason, willReconnect)
})

connectListener.remove()
```

The multi-user `disconnect` event includes the user ID before the reason and reconnect flag. The single-user `connect` event takes no arguments. The client logs listener exceptions and rejected promises and continues dispatching.

### Serialization

Event models expose fields through getters. Their `toJSON()` methods return a plain object suitable for serialization.

This method is automatically invoked when the instance is passed to `JSON.stringify()`. In Node.js, it is also used when the instance is logged via `console.log()`, utilizing the `util.inspect` mechanism.

> [!TIP]
> If you wish to explore the structure of the data instance, it is always preferable to refer to the [official documentation](https://stimulcross.github.io/donation-alerts) rather than relying on logging. A data instance may include additional utility methods that are not serialized by `toJSON()`. The documentation also provides detailed descriptions of all available properties and methods.

Use [`getRawData`](https://stimulcross.github.io/donation-alerts/functions/events.getRawData.html) from `@donation-alerts/events` to get a deep copy of an event's original payload.

```ts
import { getRawData } from '@donation-alerts/events'

await userEventsClient.subscribe('donation', event => {
	console.log(getRawData(event))
})
```

The payload can include fields that Donation Alerts may change outside its documented API.

---

For more detailed information, refer to the [documentation](https://stimulcross.github.io/donation-alerts/modules/events.html).

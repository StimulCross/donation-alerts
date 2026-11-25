# Donation Alerts - Events

A simple and efficient client for subscribing to various Donation Alerts events.

## Installation

Using `npm`:

```
npm i @donation-alerts/events @donation-alerts/api
```

Using `yarn`:

```
yarn add @donation-alerts/events @donation-alerts/api
```

Using `pnpm`:

```
pnpm add @donation-alerts/events @donation-alerts/api
```

## Usage

Create an [ApiClient](https://stimulcross.github.io/donation-alerts/classes/api.ApiClient.html) and pass it to an [EventsClient](https://stimulcross.github.io/donation-alerts/classes/events.EventsClient.html). Register each user with the API client's authentication provider and grant the scopes required by their channels.

```ts
import { EventsClient } from '@donation-alerts/events'

const eventsClient = new EventsClient({ apiClient })
const userId = 123456789
const userEventsClient = eventsClient.addUser(userId)
```

### Channel subscriptions

Use `subscribe` with `donation`, `goalUpdate`, or `pollUpdate`. The client connects as needed. The promise resolves to an `EventSubscription` when the server confirms the channel. Publications may arrive before the promise resolves.

```ts
const donations = await userEventsClient.subscribe('donation', event => {
	console.log('New donation received', event)
})

const goals = await eventsClient.subscribe(userId, 'goalUpdate', event => {
	console.log('Goal updated', event)
})

const polls = await eventsClient.subscribe(userId, 'pollUpdate', event => {
	console.log('Poll updated', event)
})

await donations.unsubscribe()
```

Call `unsubscribe()` on each subscription to remove its callback. When the last subscription for a user is removed, their connection closes. The user remains registered and can subscribe again.

### Connection management

Call `userEventsClient.connect()` to establish the WebSocket connection explicitly. Call `disconnect()` to close it and cancel unconfirmed subscriptions. A subsequent `connect()` restores confirmed subscriptions. `reconnect()` performs both operations in sequence. To close subscriptions permanently, pass `{ removeSubscriptions: true }` to `disconnect()` or `reconnect()`.

`subscription.isSubscribed` reports whether the connection and channel are active. `subscription.isClosed` reports whether the subscription has been removed permanently.

Use `getUserClient(userId)` for an optional lookup or `requireUserClient(userId)` when the user must be registered. `removeUser(userId)` disposes the user's client, removes their subscriptions and listeners, and unregisters the user. Call `removeAllUsers()` to dispose all registered clients.

### Connection events

Register local connection listeners with `on`. Call the returned function to remove that registration. You can also remove the most recent registration of a callback with `off(event, callback)`.

```ts
const stopListening = eventsClient.on('connect', userId => {
	console.log(`User ${userId} connected`)
})

userEventsClient.on('disconnect', (reason, willReconnect) => {
	console.log('Disconnected', reason, willReconnect)
})

stopListening()
```

The multi-user `disconnect` event includes the user ID before the reason and reconnect flag. The single-user `connect` event takes no arguments. The client logs listener exceptions and rejected promises and continues dispatching.

### Serialization

Each data instance (event) returned by the library is immutable and exposes its data through getters, ensuring that properties cannot be reassigned. For convenience, every data instance implements a `toJSON()` method, which serializes the instance into a plain JavaScript object representation of the data.

This method is automatically invoked when the instance is passed to `JSON.stringify()`. In Node.js, it is also used when the instance is logged via `console.log()`, utilizing the `util.inspect` mechanism.

> [!TIP]
> If you wish to explore the structure of the data instance, it is always preferable to refer to the [official documentation](https://stimulcross.github.io/donation-alerts) rather than relying on logging. A data instance may include additional utility methods that are not serialized by `toJSON()`. The documentation also provides detailed descriptions of all available properties and methods.

Also, each data instance retains the original event data received from the Donation Alerts Centrifugo API. This raw data is hidden and immutable but can be accessed via the [`getRawData`](https://stimulcross.github.io/donation-alerts/functions/common.getRawData.html) function provided by the [`@donation-alerts/common`](https://stimulcross.github.io/donation-alerts/modules/common.html) package:

```ts
import { getRawData } from '@donation-alerts/common';

await userEventsClient.subscribe('donation', event => {
	console.log(getRawData(event))
})
```

At the time of writing, the output resembles the following structure:

```ts
interface DonationEventRawData {
	id: number;
	name: 'Donations';
	username: string;
	message: string;
	message_type: string;
	payin_system: { title: string } | null;
	amount: number;
	currency: string;
	is_shown: 0 | 1;
	amount_in_user_currency: number;
	recipient_name: string;
	recipient: {
		user_id: number;
		code: string;
		name: string;
		avatar: string;
	};
	created_at: string;
	shown_at: string | null;
	reason: string;
}
```

As you may notice, the raw response includes some fields that are neither directly exposed by the library nor mentioned in Donation Alerts' official [documentation](https://www.donationalerts.com/apidoc).

> [!WARNING]
> For best practices, avoid depending on undocumented fields, as their structure or availability may change over time.

---

For more detailed information, refer to the [documentation](https://stimulcross.github.io/donation-alerts/modules/events.html).

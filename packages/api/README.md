# Donation Alerts - API

A client for the Donation Alerts REST API with typed methods for users, donations, custom alerts, Centrifugo channel authorization, and merchandise.

## Installation

#### Using `npm`:

```bash
npm i @donation-alerts/api @donation-alerts/auth
```

#### Using `yarn`:

```bash
yarn add @donation-alerts/api @donation-alerts/auth
```

#### Using `pnpm`:

```bash
pnpm add @donation-alerts/api @donation-alerts/auth
```

## Usage

Create an [ApiClient](https://stimulcross.github.io/donation-alerts/classes/api.ApiClient.html) with an [AuthProvider](https://stimulcross.github.io/donation-alerts/interfaces/auth.AuthProvider.html). Import providers, the `AuthProvider` interface, and authentication errors such as `UnregisteredUserError` from `@donation-alerts/auth`.

```ts
import { ApiClient } from '@donation-alerts/api';
import { StaticAuthProvider } from '@donation-alerts/auth';

const authProvider = new StaticAuthProvider('<CLIENT_ID>');
authProvider.addUser(123456789, '<ACCESS_TOKEN>', ['oauth-user-show', 'oauth-donation-index']);

const apiClient = new ApiClient({ authProvider });
```

For a complete list of available configuration options, see the documentation for [ApiClientOptions](https://stimulcross.github.io/donation-alerts/interfaces/api.ApiClientOptions.html).

### Getting data

After creating the `ApiClient`, fetching data from the API becomes very straightforward. The client is organized into five namespaces:

- [users](https://stimulcross.github.io/donation-alerts/classes/api.DonationAlertsUsersApi.html)
- [donations](https://stimulcross.github.io/donation-alerts/classes/api.DonationAlertsDonationsApi.html)
- [customAlerts](https://stimulcross.github.io/donation-alerts/classes/api.DonationAlertsCustomAlertsApi.html)
- [centrifugo](https://stimulcross.github.io/donation-alerts/classes/api.DonationAlertsCentrifugoApi.html)
- [merchandise](https://stimulcross.github.io/donation-alerts/classes/api.DonationAlertsMerchandiseApi.html)

> [!IMPORTANT]
> Ensure that the user is registered with the authentication provider instance specified in the [ApiClientOptions](https://stimulcross.github.io/donation-alerts/interfaces/api.ApiClientOptions.html). Otherwise, the library will not be able to retrieve the user's access token required for requests, and it will throw an [UnregisteredUserError](https://stimulcross.github.io/donation-alerts/classes/auth.UnregisteredUserError.html).

---

#### [Users API](https://stimulcross.github.io/donation-alerts/classes/api.DonationAlertsUsersApi.html)

**Required scope:** `oauth-user-show`

Currently, the Donation Alerts API only supports fetching the user associated with the access token used in the request.

```ts
const user = await apiClient.users.getUser(123456789);
```

This returns an instance of [DonationAlertsUser](https://stimulcross.github.io/donation-alerts/classes/api.DonationAlertsUser.html).

Additionally, you can directly fetch the socket connection token:

```ts
const connectionToken = await apiClient.users.getSocketConnectionToken(123456789);
```

---

#### [Donations API](https://stimulcross.github.io/donation-alerts/classes/api.DonationAlertsDonationsApi.html)

**Required scope:** `oauth-donation-index`

There are multiple ways to retrieve a user's donations.

##### getDonations

The [getDonations](https://stimulcross.github.io/donation-alerts/classes/api.DonationAlertsDonationsApi.html#getdonations) method accepts a user ID as its first argument:

```ts
const userId = 123456789;
const donations = await apiClient.donations.getDonations(userId);
```

The result contains an array of [DonationAlertsDonation](https://stimulcross.github.io/donation-alerts/classes/api.DonationAlertsDonation.html) objects in `data` and page metadata in `pagination`. To request a specific page, pass pagination options as the second argument.

```ts
const userId = 123456789;
const donations = await apiClient.donations.getDonations(userId, { page: 2 });
```

##### createDonationsPaginator

For more flexible pagination, the [DonationAlertsApiPaginator](https://stimulcross.github.io/donation-alerts/classes/api.DonationAlertsApiPaginator.html) class is available. This paginator allows you to navigate pages in both directions while keeping track of the current state.

```ts
const userId = 123456789;
const paginator = apiClient.donations.createDonationsPaginator(userId);
```

Once you have a paginator instance, you can navigate between pages using its methods:

- [getNext](https://stimulcross.github.io/donation-alerts/classes/api.DonationAlertsApiPaginator.html#getnext) – Retrieves the next page. Returns an empty array if there are no further pages.
- [getPrev](https://stimulcross.github.io/donation-alerts/classes/api.DonationAlertsApiPaginator.html#getprev) – Retrieves the previous page. If already on the first page, it returns that same page.
- [getPage](https://stimulcross.github.io/donation-alerts/classes/api.DonationAlertsApiPaginator.html#getpage) – Retrieves a specific page. If the page does not exist, it returns an empty array.
- [getAll](https://stimulcross.github.io/donation-alerts/classes/api.DonationAlertsApiPaginator.html#getall) – Retrieves all available donations. Use with caution due to potential performance drawbacks.

```ts
const nextPage = await paginator.getNext();
const prevPage = await paginator.getPrev();
const page5 = await paginator.getPage(5);
const donations = await paginator.getAll();
```

The paginator also supports asynchronous iteration, yielding an array of donations for each page:

```ts
const userId = 123456789;
const paginator = apiClient.donations.createDonationsPaginator(userId);

for await (const page of paginator) {
	console.log(page);
}
```

In addition, the paginator provides useful properties to inspect the current state, such as [currentPage](https://stimulcross.github.io/donation-alerts/classes/api.DonationAlertsApiPaginator.html#currentpage), [totalPages](https://stimulcross.github.io/donation-alerts/classes/api.DonationAlertsApiPaginator.html#totalpages), [perPage](https://stimulcross.github.io/donation-alerts/classes/api.DonationAlertsApiPaginator.html#perpage), and others. For a complete list of available properties and methods, refer to the paginator [documentation](https://stimulcross.github.io/donation-alerts/classes/api.DonationAlertsApiPaginator.html).

You can reset the paginator’s state at any time using the [reset](https://stimulcross.github.io/donation-alerts/classes/api.DonationAlertsApiPaginator.html#reset) method:

```ts
paginator.reset();
```

---

#### [Custom Alerts API](https://stimulcross.github.io/donation-alerts/classes/api.DonationAlertsCustomAlertsApi.html)

**Required scope:** `oauth-custom_alert-store`

Donation Alerts supports custom alerts. When a broadcaster creates a widget with the `Custom alert` variation type, you can send alerts to that widget using this API.

```ts
await apiClient.customAlerts.sendCustomAlert(123456789, {
	header: 'Custom Alert',
	message: 'Hello!',
});
```

That's it — the widget triggers the alert immediately. For a complete list of configuration options when sending custom alerts, please refer to the [DonationAlertsSendCustomAlertData](https://stimulcross.github.io/donation-alerts/interfaces/api.DonationAlertsSendCustomAlertData.html) documentation.

---

#### [Centrifugo API](https://stimulcross.github.io/donation-alerts/classes/api.DonationAlertsCentrifugoApi.html)

Donation Alerts supports real-time notifications over the WebSocket protocol. To receive these notifications, you must subscribe to the private channels you’re interested in. This API simplifies that process.

> [!IMPORTANT]
> You must obtain a UUIDv4 client ID to subscribe users. This client ID is **NOT** the same as your Donation Alerts application client ID. For more details, consult the official Donation Alerts [documentation](https://www.donationalerts.com/apidoc).

> [!TIP]
> If you need to listen to real-time Donation Alerts notifications, consider using the [@donation-alerts/events](https://stimulcross.github.io/donation-alerts/modules/events.html) package. It offers a straightforward way to subscribe to Donation Alerts channels without additional configuration.

To subscribe to private channels, use the [subscribeUserToPrivateChannels](https://stimulcross.github.io/donation-alerts/classes/api.DonationAlertsCentrifugoApi.html#subscribeusertoprivatechannels) method:

```ts
const userId = 123456789;
const clientId = '<OBTAINED_UUIDV4_CLIENT_ID>';

const channels = await apiClient.centrifugo.subscribeUserToPrivateChannels(userId, clientId, [
	'$alerts:donation',
	'$goals:goal',
	'$polls:poll',
]);
```

This method returns an array of [DonationAlertsCentrifugoChannel](https://stimulcross.github.io/donation-alerts/classes/api.DonationAlertsCentrifugoChannel.html) objects, each containing a channel name and a subscription token.

To subscribe to a private channel, DonationAlerts requires the channel name to follow the format `<channel>_<userId>`, but you don't need to create the complete name manually. For instance, if you wish to subscribe to donation notifications (`$alerts:donation`) for a user with the ID `123456789`, simply provide the base channel name. The library will automatically append the user ID to form the full channel name: `$alerts:donation_123456789`.

If you prefer to pass an already fully formed channel name and disable the automatic transformation, provide [DonationAlertsCentrifugoSubscribeOptions](https://stimulcross.github.io/donation-alerts/interfaces/api.DonationAlertsCentrifugoSubscribeOptions.html) as the fourth argument with the property `transformChannel` set to `false`:

```ts
const userId = 123456789;
const clientId = '<OBTAINED_UUIDV4_CLIENT_ID>';

const channels = await apiClient.centrifugo.subscribeUserToPrivateChannels(
	userId,
	clientId,
	// You are passing a valid channel here
	['$alerts:donation_123456789'],
	// Here you can pass options object and disable transformation
	{ transformChannel: false },
);
```

In this case, the library won't transform the channel.

In addition to this generic method, there are specialized methods to subscribe to specific notification channels:

- [subscribeUserToDonationAlertEvents](https://stimulcross.github.io/donation-alerts/classes/api.DonationAlertsCentrifugoApi.html#subscribeusertodonationalertevents)
- [subscribeUserToGoalUpdateEvents](https://stimulcross.github.io/donation-alerts/classes/api.DonationAlertsCentrifugoApi.html#subscribeusertogoalupdateevents)
- [subscribeUserToPollUpdateEvents](https://stimulcross.github.io/donation-alerts/classes/api.DonationAlertsCentrifugoApi.html#subscribeusertopollupdateevents)

For example:

```ts
const userId = 123456789;
const clientId = '<OBTAINED_UUIDV4_CLIENT_ID>';

const donationChannel = await apiClient.centrifugo.subscribeUserToDonationAlertEvents(userId, clientId);
const goalUpdateChannel = await apiClient.centrifugo.subscribeUserToGoalUpdateEvents(userId, clientId);
const pollUpdateChannel = await apiClient.centrifugo.subscribeUserToPollUpdateEvents(userId, clientId);
```

These methods also accept [DonationAlertsCentrifugoSubscribeOptions](https://stimulcross.github.io/donation-alerts/interfaces/api.DonationAlertsCentrifugoSubscribeOptions.html) as an optional parameter, allowing you to disable channel transformation if needed.

---

#### [Merchandise API](https://stimulcross.github.io/donation-alerts/classes/api.DonationAlertsMerchandiseApi.html)

> [!WARNING]
> Merchandise API hasn't been tested because access to these endpoints is provided upon request. Please refer to the official [documentation](https://www.donationalerts.com/apidoc#advertisement__merchandises) for more details.

DonationAlerts enables merchants to sell their merchandise by providing API methods to create or update products and to send sale notifications.

Signed merchandise operations use the client secret from `apiClient.authProvider`. Configure a `RefreshingAuthProvider` with your application's client secret before running these examples.

Run signed operations on your backend to keep the client secret private.

#### Creating merchandise

To create merchandise, use the [createMerchandise](https://stimulcross.github.io/donation-alerts/classes/api.DonationAlertsMerchandiseApi.html#createmerchandise) method:

```ts
import type { DonationAlertsCreateMerchandiseData } from '@donation-alerts/api';

const userId = 123456789;

const merchandiseData: DonationAlertsCreateMerchandiseData = {
	merchantIdentifier: '<MERCHANT_ID>',
	merchandiseIdentifier: '<MERCHANDISE_ID>',
	title: {
		en_US: 'English Title',
		ru_RU: 'Русский заголовок',
	},
	isActive: true,
	isPercentage: true,
	currency: 'EUR',
	priceUser: 5,
	priceService: 2,
	url: '<MERCHANDISE_WEB_PAGE_URL>',
	imageUrl: '<IMAGE_URL>',
	endTimestamp: 1660632051919,
};

const createdMerchandise = await apiClient.merchandise.createMerchandise(userId, merchandiseData);
```

For details on all available merchandise options, see the [DonationAlertsCreateMerchandiseData](https://stimulcross.github.io/donation-alerts/interfaces/api.DonationAlertsCreateMerchandiseData.html) documentation.

> [!NOTE]
> The `en_US` title is mandatory, while other language titles are optional.

#### Updating merchandise

Updating merchandise is straightforward with the [updateMerchandise](https://stimulcross.github.io/donation-alerts/classes/api.DonationAlertsMerchandiseApi.html#updatemerchandise) method:

```ts
import type { DonationAlertsUpdateMerchandiseData } from '@donation-alerts/api';

const userId = 123456789;
const merchandiseId = '987654321';

const merchandiseData: DonationAlertsUpdateMerchandiseData = {
	title: {
		en_US: 'Updated English Title',
		ru_RU: 'Обновленный русский заголовок',
	},
	isActive: false,
};

const updatedMerchandise = await apiClient.merchandise.updateMerchandise(
	userId,
	merchandiseId,
	merchandiseData,
);
```

Unlike [DonationAlertsCreateMerchandiseData](https://stimulcross.github.io/donation-alerts/interfaces/api.DonationAlertsCreateMerchandiseData.html), all fields in [DonationAlertsUpdateMerchandiseData](https://stimulcross.github.io/donation-alerts/types/api.DonationAlertsUpdateMerchandiseData.html) are optional, allowing you to update only the desired values.

#### Creating or updating merchandise

A combined [createOrUpdateMerchandise](https://stimulcross.github.io/donation-alerts/classes/api.DonationAlertsMerchandiseApi.html#createorupdatemerchandise) method which allows updating merchandise, or create if it doesn't exist yet:

```ts
import type { DonationAlertsCreateMerchandiseData } from '@donation-alerts/api';

const userId = 123456789;

const merchandiseData: DonationAlertsCreateMerchandiseData = {
	merchantIdentifier: '<MERCHANT_ID>',
	merchandiseIdentifier: '<MERCHANDISE_ID>',
	title: {
		en_US: 'English Title',
		ru_RU: 'Русский заголовок',
	},
	isActive: true,
	isPercentage: true,
	currency: 'EUR',
	priceUser: 5,
	priceService: 2,
	url: '<MERCHANDISE_WEB_PAGE_URL>',
	imageUrl: '<IMAGE_URL>',
	endTimestamp: 1660632051919,
};

const merchandise = await apiClient.merchandise.createOrUpdateMerchandise(userId, merchandiseData);
```

#### Sending sale notifications

To send a merchandise sale notification, use the [sendSaleAlert](https://stimulcross.github.io/donation-alerts/classes/api.DonationAlertsMerchandiseApi.html#sendsalealert) method:

```ts
import type { DonationAlertsSendMerchandiseSaleAlertData } from '@donation-alerts/api';

const userId = 123456789;

const alertData: DonationAlertsSendMerchandiseSaleAlertData = {
	externalId: '<UNIQUE_ID_GENERATED_BY_DEVELOPER>',
	merchantIdentifier: '<MERCHANT_ID>',
	merchandiseIdentifier: '<MERCHANDISE_ID>',
	amount: 10,
	currency: 'EUR',
	username: '<USERNAME>',
};

await apiClient.merchandise.sendSaleAlert(userId, alertData);
```

#### Getting user data from a promocode

Gets user ID from an advertising promocode. This API is a part of the [Merchandise Advertisement API](https://stimulcross.github.io/donation-alerts/classes/api.DonationAlertsMerchandiseApi.html). Can be used to get a user ID and then pass it to the [Send Sale Alerts API](#sending-sale-notifications).

```ts
// The ID of a user to use the access token of
const userId = 123456789;
const promocode = '<PROMOCODE>';

const userData = await apiClient.merchandise.getUserDataFromPromocode(userId, promocode);
```

For a complete list of available alert data fields, refer to the [DonationAlertsSendMerchandiseSaleAlertData](https://stimulcross.github.io/donation-alerts/interfaces/api.DonationAlertsSendMerchandiseSaleAlertData.html) documentation.

### Rate Limits

The Donation Alerts API allows up to 60 requests per minute per application. [Donation Alerts request limits](https://www.donationalerts.com/apidoc#introduction__http_api_requests__limitations)

`ApiClient` schedules calls of type `api` and `auth` through its limiter. Requests of type `custom` go directly to `fetch`. By default, the limiter starts requests at a sustained rate of 0.95 per second. Requests that cannot start immediately wait in a bounded queue.

The library uses a token bucket rate limiter implementation from the [`@stimulcross/rate-limiter`](https://github.com/StimulCross/rate-limiter) package with the following default settings:

```ts
new TokenBucketLimiter({
	limitOptions: {
		capacity: 1,
		refillRate: 0.95,
	},
	limitBehavior: 'enqueue',
	loggerOptions: { ...options.loggerOptions, context: 'da:api:limiter' },
	queue: {
		capacity: 20,
		maxWaitMs: 25_000,
	},
});
```

- A maximum of 20 requests can be enqueued at a time. If more requests are submitted, a [RateLimitError](https://stimulcross.github.io/donation-alerts/classes/api.RateLimitError.html) with [QUEUE_OVERFLOW](https://stimulcross.github.io/donation-alerts/enums/api.RateLimitErrorCode.html#queueoverflow) code will be thrown
- Each request expires after 25 seconds of waiting in the queue. When a request expires, a [RateLimitError](https://stimulcross.github.io/donation-alerts/classes/api.RateLimitError.html) with [EXPIRED](https://stimulcross.github.io/donation-alerts/enums/api.RateLimitErrorCode.html#expired) code is thrown

The default scheduler uses weighted priorities. The events client uses `Priority.Highest` when fetching connection tokens and authorizing private channels. To always start the highest-priority eligible request first, install `@stimulcross/rate-limiter@~0.2.0` and pass a limiter with `priorityMode: 'strict'`.

```ts
import { ApiClient } from '@donation-alerts/api'
import { TokenBucketLimiter } from '@stimulcross/rate-limiter/token-bucket'

const apiClient = new ApiClient({
	authProvider,
	rateLimiter: new TokenBucketLimiter({
		limitOptions: { capacity: 1, refillRate: 0.95 },
		queue: { capacity: 20, maxWaitMs: 25_000 },
		limitBehavior: 'enqueue',
		priorityMode: 'strict',
	}),
})
```

Strict priority changes the order of queued starts. The request rate, queue capacity and wait deadlines still apply. During a stream of higher-priority requests, lower-priority calls can expire in the queue.

Import the `RateLimiter` and `RateLimiterRunOptions` types from `@donation-alerts/api` when implementing a custom limiter. [RateLimiterRunOptions reference](https://stimulcross.github.io/donation-alerts/interfaces/api.RateLimiterRunOptions.html)

#### Sharing a rate limiter

`ApiClient` and `RefreshingAuthProvider` each create their own limiter by default. For one request budget per Donation Alerts application, pass the same `rateLimiter` instance to both. The shared budget covers API requests, OAuth code exchanges, token refreshes and the profile lookups used during registration. When a `401` triggers a refresh, the token request and the retry each consume a separate slot.

```ts
import { ApiClient } from '@donation-alerts/api'
import { RefreshingAuthProvider } from '@donation-alerts/auth'
import { TokenBucketLimiter } from '@stimulcross/rate-limiter/token-bucket'

const rateLimiter = new TokenBucketLimiter({
	limitOptions: { capacity: 1, refillRate: 0.95 },
	queue: { capacity: 20, maxWaitMs: 25_000 },
	limitBehavior: 'enqueue',
})

const authProvider = new RefreshingAuthProvider({
	clientId: '<CLIENT_ID>',
	clientSecret: '<CLIENT_SECRET>',
	redirectUri: '<REDIRECT_URI>',
	rateLimiter,
})
const apiClient = new ApiClient({ authProvider, rateLimiter })
```

Provider requests use the limiter's default key. Leave `rateLimiterOptions.key` unset on client requests that should share that budget. The same instance can also be passed to multiple clients or providers for the same application in one process. To share a budget across processes, use a distributed [RateLimiter](https://stimulcross.github.io/donation-alerts/interfaces/api.RateLimiter.html) that coordinates the application quota across them.

### Request Options

Methods that make requests accept additional options as their last argument.

##### Fetch options

You can pass additional options to the underlying [fetch](https://developer.mozilla.org/en-US/docs/Web/API/WindowOrWorkerGlobalScope/fetch) call via `fetchOptions`. Pass the same signal through `rateLimiterOptions` to cancel the request while it is queued as well.

```ts
const abortController = new AbortController();
const { signal } = abortController;
const donations = apiClient.donations.getDonations(123456789, {}, {
	fetchOptions: { signal },
	rateLimiterOptions: { signal },
});

// Call abortController.abort() from another handler while the request is pending.
await donations;
```

Combine the manual signal with a timeout to apply a deadline to both queueing and fetching.

```ts
const abortController = new AbortController();
const signal = AbortSignal.any([AbortSignal.timeout(10_000), abortController.signal]);
const donations = await apiClient.donations.getDonations(123456789, {}, {
	fetchOptions: { signal },
	rateLimiterOptions: { signal },
});
```

If the abort signal fires while the request is queued, the default limiter rejects with `RateLimitErrorCode.Cancelled`. Once the fetch starts, it rejects with the abort reason.

#### Rate limiter options

The default rate limiter supports the following options on `api` and `auth` requests made by `ApiClient`. The auth provider uses its own limiter settings for any refresh performed on behalf of a client request.

- `id` assigns a diagnostic identifier to the request.
- `key` selects a quota bucket. Use the same key for requests that share one application quota.
- `limitBehavior` - overrides the default limit behavior. Can be set to `enqueue` (default) or `reject`. If set to `reject`, the rate limiter will throw a [RateLimitError](https://stimulcross.github.io/donation-alerts/classes/api.RateLimitError.html) with [LimitExceeded](https://stimulcross.github.io/donation-alerts/enums/api.RateLimitErrorCode.html#limitexceeded) code when the limit is reached.
- `priority` - sets the priority of the request. Can be set to:
  - `Priority.Highest` or `5`
  - `Priority.High` or `4`
  - `Priority.Normal` or `3` (default)
  - `Priority.Low` or `2`
  - `Priority.Lowest` or `1`
- `signal` cancels a queued request with a [Cancelled](https://stimulcross.github.io/donation-alerts/enums/api.RateLimitErrorCode.html#cancelled) error code. Pass the signal in [fetch options](#fetch-options) as well to cancel the HTTP request after it starts.
- `maxWaitMs` overrides the default 25-second queue deadline. A request that reaches this deadline before starting fails with an [Expired](https://stimulcross.github.io/donation-alerts/enums/api.RateLimitErrorCode.html#expired) error code.

##### Example

```ts
import { Priority, RateLimitError, RateLimitErrorCode } from '@donation-alerts/api';

const abortController = new AbortController();
const userId = 123456789;

try {
	// Rate limiter options as the last argument
	const connectionToken = await apiClient.users.getSocketConnectionToken(userId, {
		rateLimiterOptions: {
			priority: Priority.Highest,
			signal: abortController.signal,
			maxWaitMs: 5000,
		},
	});
} catch (e) {
	if (e instanceof RateLimitError) {
		switch (e.code) {
			case RateLimitErrorCode.LimitExceeded:
				// Handle rate limit exceeded
				break;

			case RateLimitErrorCode.QueueOverflow:
				// Handle queue overflow
				break;

			case RateLimitErrorCode.Expired:
				// Handle request expired
				break;

			case RateLimitErrorCode.Cancelled:
				// Handle request cancellation
				break;

			default:
		}
	}
}
```

### Serialization

Models such as `DonationAlertsDonation` expose fields through getters. Their `toJSON()` methods return a plain object suitable for serialization.

This method is automatically invoked when the instance is passed to `JSON.stringify()`. In Node.js, it is also used when the instance is logged via `console.log()`, utilizing the `util.inspect` mechanism.

> [!TIP]
> If you wish to explore the structure of the data instance, it is always preferable to refer to the [official documentation](https://stimulcross.github.io/donation-alerts) rather than relying on logging. A data instance may include additional utility methods that are not serialized by `toJSON()`. The documentation also provides detailed descriptions of all available properties and methods.

Use [`getRawData`](https://stimulcross.github.io/donation-alerts/functions/api.getRawData.html) from `@donation-alerts/api` to get a deep copy of a model's original API payload.

```ts
import { getRawData } from '@donation-alerts/api';

const donations = await apiClient.donations.getDonations(123456789);
const [donation] = donations.data;

if (donation) {
	console.log(getRawData(donation));
}
```

The payload can include fields that Donation Alerts may change outside its documented API.

---

For additional information, please refer to the [documentation](https://stimulcross.github.io/donation-alerts/modules/api.html).

# Donation Alerts - Authentication

A robust authentication provider that can automatically refresh user tokens.

## Installation

#### Using `npm`:

```
npm i @donation-alerts/auth
```

#### Using `yarn`:

```
yarn add @donation-alerts/auth
```

#### Using `pnpm`:

```
pnpm add @donation-alerts/auth
```

## Usage

### Overview

The authentication provider is a class that implements the [AuthProvider](https://stimulcross.github.io/donation-alerts/interfaces/auth.AuthProvider.html) interface, allowing you to register and manage users along with their authentication data (access tokens, refresh tokens, etc.).

Two built-in providers are available:

- [StaticAuthProvider](https://stimulcross.github.io/donation-alerts/classes/auth.StaticAuthProvider.html)
- [RefreshingAuthProvider](https://stimulcross.github.io/donation-alerts/classes/auth.RefreshingAuthProvider.html)

To share token data across processes, configure `RefreshingAuthProvider` with a shared storage adapter. You can also implement the [AuthProvider](https://stimulcross.github.io/donation-alerts/interfaces/auth.AuthProvider.html) interface for custom authentication behavior.

> [!IMPORTANT]
> Before using the provider, you must register your application in [Donation Alerts OAuth server](https://www.donationalerts.com/application/clients) and obtain a client ID and a client secret. Learn more in the [Authorization section](https://www.donationalerts.com/apidoc#authorization__authorization_code).

### Static Authentication Provider

The [StaticAuthProvider](https://stimulcross.github.io/donation-alerts/classes/auth.StaticAuthProvider.html) lets you register users and store their credentials in an internal registry, enabling you to retrieve their access tokens when needed. Note that this provider does not support automatic token refresh upon expiration.

To create an instance of `StaticAuthProvider`, provide your application’s client ID:

```ts
import { StaticAuthProvider } from '@donation-alerts/auth';

const authProvider = new StaticAuthProvider('<CLIENT_ID>');
```

You can also specify an array of required scopes for the registering tokens:

```ts
const authProvider = new StaticAuthProvider('<CLIENT_ID>', ['oauth-user-show', 'oauth-donation-index']);
```

Pass the scopes granted to each token when registering it. If the supplied list lacks a scope required by the provider, registration throws [MissingScopeError](https://stimulcross.github.io/donation-alerts/classes/auth.MissingScopeError.html). Omitting the token's scope list skips local scope validation.

#### Managing Users

The `StaticAuthProvider` offers several methods to manage users:

- **hasUser:** Checks if a user is registered.

  ```ts
  const exists = authProvider.hasUser(123456789);
  // returns a boolean
  ```

- **addUser:** Registers a user with their authentication data.

  ```ts
  authProvider.addUser(123456789, '<ACCESS_TOKEN>', [
    'oauth-user-show',
    'oauth-donation-index',
    'oauth-custom_alert-store',
  ]);
  ```

- **removeUser:** Unregisters a user.

  ```ts
  authProvider.removeUser(123456789);
  ```

#### Retrieving Access Tokens

After a user is registered, you can retrieve their access token by using the [getAccessTokenForUser](https://stimulcross.github.io/donation-alerts/interfaces/auth.AuthProvider.html#getaccesstokenforuser) method:

```ts
const token = await authProvider.getAccessTokenForUser(123456789);
```

Pass required scopes as the second argument. If the registered token has a known scope list and any required scope is missing, the provider throws [MissingScopeError](https://stimulcross.github.io/donation-alerts/classes/auth.MissingScopeError.html).

For example:

```ts
// Register token with 'oauth-user-show' and 'oauth-donation-index' scopes
authProvider.addUser(123456789, '<ACCESS_TOKEN>', ['oauth-user-show', 'oauth-donation-index']);

// Attempting to retrieve the token with an additional required scope
// will throw a 'MissingScopeError' if the token lacks 'oauth-custom_alert-store'
const token = await authProvider.getAccessTokenForUser(123456789, ['oauth-custom_alert-store']);
```

The method returns an [AccessTokenWithUserId](https://stimulcross.github.io/donation-alerts/interfaces/auth.AccessTokenWithUserId.html) object.

### Refreshing authentication provider

Unlike the [StaticAuthProvider](https://stimulcross.github.io/donation-alerts/classes/auth.StaticAuthProvider.html), the [RefreshingAuthProvider](https://stimulcross.github.io/donation-alerts/classes/auth.RefreshingAuthProvider.html) can automatically refresh user tokens when needed.

To instantiate a `RefreshingAuthProvider`, configure it with a [RefreshingAuthProviderOptions](https://stimulcross.github.io/donation-alerts/interfaces/auth.RefreshingAuthProviderOptions.html):

- **clientId** – Your Donation Alerts application's client ID.
- **clientSecret** – Your Donation Alerts application's client secret.
- **redirectUri** (optional) – Your application's redirect URI, used in the `addUserForCode` method to exchange an authorization code for an access token.
- **scopes** (optional) – Scopes required at registration when the token's scopes are supplied.
- **storage** (optional) – An adapter that stores user tokens. Defaults to in-memory storage. When multiple processes share an adapter backed by Redis or a similar service, implement both `acquireLock` and `releaseLock` to serialize token updates for each user across processes. See [AuthStorage](https://stimulcross.github.io/donation-alerts/interfaces/auth.AuthStorage.html).
- **rateLimiter** (optional) – Schedules the provider's HTTP requests. The default token bucket starts up to 0.95 requests per second, with a queue of up to 20 requests and a 25-second wait deadline.

```ts
import { RefreshingAuthProvider } from '@donation-alerts/auth';

const authProvider = new RefreshingAuthProvider({
	clientId: '<CLIENT_ID>',
	clientSecret: '<CLIENT_SECRET>',
	redirectUri: '<REDIRECT_URI>',
	scopes: ['oauth-user-show', 'oauth-donation-index', 'oauth-custom_alert-store'],
});
```

The provider schedules OAuth code exchanges, token refreshes and user profile lookups. Its limiter's rejections propagate to the caller, and non-success HTTP responses from the provider's requests are reported as `HttpError`. To put provider and client requests on one budget, see [Sharing a rate limiter](https://github.com/StimulCross/donation-alerts/tree/main/packages/api#sharing-a-rate-limiter).

#### Managing Users

- **hasUser:** Checks whether a user is already added to the provider.

  ```ts
  const hasUser = await authProvider.hasUser(123456789);
  ```

  Returns a `boolean`.

- **addUser:** Registers a user with their token data:

  ```ts
  const userId = 123456789;
  await authProvider.addUser(userId, {
    accessToken: '<ACCESS_TOKEN>',
    refreshToken: '<REFRESH_TOKEN>',
    expiresIn: 0,
    obtainmentTimestamp: 0,
    scopes: ['oauth-user-show', 'oauth-donation-index', 'oauth-custom_alert-store'],
  });
  ```

  `expiresIn` is in seconds. `obtainmentTimestamp` is milliseconds since the Unix epoch. If both are unknown, set them to `0` to trigger a token refresh on first access.

  Since there is no dynamic way to verify token scopes, if you require scope validation, ensure valid scopes are provided when adding the token. It is recommended to store the token along with its valid scopes and obtainment timestamp in persistent storage (e.g., a database) after the authentication process.

  This method returns an [AccessTokenWithUserId](https://stimulcross.github.io/donation-alerts/interfaces/auth.AccessTokenWithUserId.html) object.

> [!WARNING]
> Both `accessToken` and `refreshToken` must be non-empty strings; otherwise, an [InvalidTokenError](https://stimulcross.github.io/donation-alerts/classes/auth.InvalidTokenError.html) will be thrown.

- **addUserForToken:** You can also add a user using only token data:

  ```ts
  const tokenWithUserId = await authProvider.addUserForToken({
    accessToken: '<ACCESS_TOKEN>',
    refreshToken: '<REFRESH_TOKEN>',
    expiresIn: 0,
    obtainmentTimestamp: 0,
    scopes: ['oauth-user-show', 'oauth-donation-index', 'oauth-custom_alert-store'],
  });
  ```

  The provider refreshes an expired access token before using it to look up the user and store their credentials.

  This method returns an [AccessTokenWithUserId](https://stimulcross.github.io/donation-alerts/interfaces/auth.AccessTokenWithUserId.html) object.

> [!WARNING]
> The profile lookup requires the `oauth-user-show` scope. If Donation Alerts rejects the request, the provider propagates [HttpError](https://stimulcross.github.io/donation-alerts/classes/api-call.HttpError.html), available from `@donation-alerts/auth`.

- **addUserForCode**

  Alternatively, you can add a user using an authorization code obtained during the OAuth2 flow:

  ```ts
  const tokenWithUserId = await authProvider.addUserForCode('<AUTH_CODE>', [
    'oauth-user-show',
    'oauth-donation-index',
    'oauth-custom_alert-store',
  ]);
  ```

  Pass the scopes granted during authorization as the optional second argument. When provided, the list is checked against the provider's configured scopes during registration.

  This method exchanges the code for an access token, retrieves the user associated with the token, and adds them to the auth provider.

  This method returns an [AccessTokenWithUserId](https://stimulcross.github.io/donation-alerts/interfaces/auth.AccessTokenWithUserId.html) object.

> [!WARNING]
> Include `oauth-user-show` in the authorization request so the provider can look up the user after exchanging the code.

- **removeUser**

  Removes a user from the provider by their user ID:

  ```ts
  await authProvider.removeUser(123456789);
  ```

#### Managing Tokens

- **getAccessTokenForUser**

  Retrieves the user's access token. If the token has expired, it will be automatically refreshed, and the new token will be returned:

  ```ts
  const token = await authProvider.getAccessTokenForUser(12345678);
  ```

  Returns an [AccessTokenWithUserId](https://stimulcross.github.io/donation-alerts/interfaces/auth.AccessTokenWithUserId.html) object.

  When the stored scopes are known and a required scope is missing, the call throws `MissingScopeError` before contacting the token endpoint or changing the stored token.

- **refreshAccessTokenForUser**

  For cases when you need to force a token refresh, call the `refreshAccessTokenForUser` method:

  ```ts
  const token = await authProvider.refreshAccessTokenForUser(12345678);
  ```

  Returns a [AccessTokenWithUserId](https://stimulcross.github.io/donation-alerts/interfaces/auth.AccessTokenWithUserId.html) object.

  When retrying a request after a rejected token, pass that token as the second argument. The provider reuses a different, still valid token if another operation has already refreshed it.

#### Events

The provider emits `refresh` after storing a refreshed access token or a token obtained by exchanging an authorization code.

```ts
const refreshListener = authProvider.on('refresh', (userId, token) => {
	console.log(`Stored token for user ${userId} at ${token.obtainmentTimestamp}`)
})

// During cleanup
refreshListener.remove()
```

`on()` returns a `ListenerHandle`. Call its `remove()` method to remove that registration synchronously. You can also remove the most recent registration of a callback with `off('refresh', callback)`. The provider releases the user lock before invoking listeners. It logs listener exceptions and rejected promises.

For a complete list of available methods and properties, please refer to the [StaticAuthProvider](https://stimulcross.github.io/donation-alerts/classes/auth.StaticAuthProvider.html) and [RefreshingAuthProvider](https://stimulcross.github.io/donation-alerts/classes/auth.RefreshingAuthProvider.html) documentation.

---

### Utility Functions

This package also provides some utility functions you may find useful if you handle some tasks outside the library:

- **[getExpiryMilliseconds](https://stimulcross.github.io/donation-alerts/functions/auth.getExpiryMilliseconds.html)** – Calculates the expiration time of the access token in milliseconds since UNIX epoch.
- **[getTokenExpiryDate](https://stimulcross.github.io/donation-alerts/functions/auth.getTokenExpiryDate.html)** – Calculates the expiration date of the access token as a `Date` object.
- **[isAccessTokenExpired](https://stimulcross.github.io/donation-alerts/functions/auth.isAccessTokenExpired.html)** – Checks whether the given access token is expired.
- **[getAccessToken](https://stimulcross.github.io/donation-alerts/functions/auth.getAccessToken.html)** – Obtains an access token using client credentials and an authorization code.
- **[refreshAccessToken](https://stimulcross.github.io/donation-alerts/functions/auth.refreshAccessToken.html)** – Exchanges a refresh token for a new access token.
- **[compareScopes](https://stimulcross.github.io/donation-alerts/functions/auth.compareScopes.html)** – Compares and verifies the token's scopes against requested scopes.

---

For more detailed information, please refer to the [documentation](https://stimulcross.github.io/donation-alerts/modules/auth.html).

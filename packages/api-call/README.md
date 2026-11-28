# Donation Alerts - API Call

A lightweight wrapper for making API calls to Donation Alerts.

This package provides simple utilities for sending requests to various Donation Alerts API endpoints using provided credentials. Although it is mainly intended for internal use, some of its utilities may prove useful in your own code. For a more flexible and feature-rich experience with the Donation Alerts API, consider using the [@donation-alerts/api](https://stimulcross.github.io/donation-alerts/modules/api.html) package.

## Installation

#### Using `npm`:

```
npm i @donation-alerts/api-call
```

#### Using `yarn`:

```
yarn add @donation-alerts/api-call
```

#### Using `pnpm`:

```
pnpm add @donation-alerts/api-call
```

## Usage

You can call the Donation Alerts API in two ways:

1. **`callDonationAlertsApiRaw()`** returns the Fetch API's `Response`. Check `response.ok` or `response.status` to handle HTTP errors.

2. **`callDonationAlertsApi<T>()`** parses the complete JSON response, including any top-level `data` or pagination fields. It throws `HttpError` for unsuccessful HTTP responses and returns `undefined` for a 204 response or an empty body. Include `undefined` in `T` when an empty body is possible.

Both functions accept the following arguments:

- **`options`**: [DonationAlertsApiCallOptions](https://stimulcross.github.io/donation-alerts/interfaces/api-call.DonationAlertsApiCallOptions.html)
- **`accessToken`** (optional): string
- **`fetchOptions`** (optional): [DonationAlertsCallFetchOptions](https://stimulcross.github.io/donation-alerts/types/api-call.DonationAlertsCallFetchOptions.html)

### Example: Fetching Raw Data

To fetch raw data from the `alerts/donations` endpoint:

```ts
import { callDonationAlertsApiRaw } from '@donation-alerts/api-call';

// Within an async function or when using top-level await:
const response = await callDonationAlertsApiRaw(
	{
		url: 'alerts/donations',
	},
	'<YOUR_ACCESS_TOKEN>',
);

// 'response' is the native Response object from the Fetch API.
```

### Example: Parsing a JSON response

The user profile endpoint returns a JSON object with a top-level `data` field.

```ts
import { callDonationAlertsApi } from '@donation-alerts/api-call';

interface UserResponse {
	data: { id: number; name: string };
}

const response = await callDonationAlertsApi<UserResponse>(
	{ url: 'user/oauth' },
	'<YOUR_ACCESS_TOKEN>',
);

console.log(response.data.id);
```

> [!NOTE]
> The type argument describes the JSON shape for TypeScript. Use runtime validation when you need to verify the response. [HttpError](https://stimulcross.github.io/donation-alerts/classes/api-call.HttpError.html) is available from `@donation-alerts/api-call`.

---

For more detailed information, please refer to the [documentation](https://stimulcross.github.io/donation-alerts/modules/api-call.html).

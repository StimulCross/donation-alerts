import { createHash } from 'node:crypto'
import { MissingScopeError, RefreshingAuthProvider, StaticAuthProvider } from '@donation-alerts/auth'
import { TokenBucketLimiter } from '@stimulcross/rate-limiter/token-bucket'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiClient, Priority, RateLimitError, RateLimitErrorCode } from '../src/index.js'

const USER_ID = 123

describe('ApiClient requests', () => {
	let api: ApiClient

	beforeEach(async () => {
		const authProvider = new RefreshingAuthProvider({ clientId: 'id', clientSecret: 'secret' })

		await authProvider.addUser(USER_ID, {
			accessToken: 'access',
			refreshToken: 'refresh',
			expiresIn: 3600,
			obtainmentTimestamp: Date.now(),
		})

		api = new ApiClient({
			authProvider,
			rateLimiter: { run: async task => await task(), clear: async () => {} },
		})
	})

	afterEach(() => vi.unstubAllGlobals())

	it('should send the signed promocode in the GET query', async () => {
		vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
			const request = new Request(input, init)
			const url = new URL(request.url)
			expect(request.method).toBe('GET')
			expect(request.body).toBeNull()
			expect(request.headers.get('Authorization')).toBe('Bearer access')
			expect(url.pathname).toBe('/api/v1/merchandise/user')
			expect(url.searchParams.get('promocode')).toBe('summer + 25')
			expect(url.searchParams.get('signature')).toBe(createHash('sha256').update('summer + 25secret').digest('hex'))

			return Response.json({ data: { user_id: 456 } })
		})

		await expect(api.merchandise.getUserDataFromPromocode(USER_ID, 'summer + 25')).resolves.toMatchObject({ userId: 456 })
	})

	it('should return null when the promocode lookup has no response body', async () => {
		vi.stubGlobal('fetch', () => new Response(null, { status: 204 }))

		await expect(api.merchandise.getUserDataFromPromocode(USER_ID, 'missing')).resolves.toBeNull()
	})

	it('should pass per-request cancellation to fetch when authentication is disabled', async () => {
		vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
			const request = new Request(input, init)
			request.signal.throwIfAborted()

			return Response.json({ data: {} })
		})

		const signal = AbortSignal.abort(new Error('request cancelled'))

		await expect(api.callApi(USER_ID, { url: 'user/oauth', auth: false }, { fetchOptions: { signal } }))
			.rejects
			.toThrow('request cancelled')
	})

	it('should schedule the refresh and retry after a 401 through the same limiter as the original request', async () => {
		vi.useFakeTimers()
		const rateLimiter = new TokenBucketLimiter({
			limitOptions: { capacity: 1, refillRate: 1 },
			queue: { capacity: 5, concurrency: 1 },
			limitBehavior: 'enqueue',
		})
		const authProvider = new RefreshingAuthProvider({ clientId: 'id', clientSecret: 'secret', rateLimiter })
		const client = new ApiClient({ authProvider, rateLimiter })
		const starts: Array<{ path: string, authorization: string | null }> = []

		vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
			const request = new Request(input, init)
			const path = new URL(request.url).pathname
			const authorization = request.headers.get('Authorization')
			starts.push({ path, authorization })

			if (path === '/oauth/token')
				return Response.json({ access_token: 'fresh', expires_in: 3600 })

			return authorization === 'Bearer fresh'
				? Response.json({ data: { id: USER_ID } })
				: new Response(null, { status: 401 })
		})

		try {
			await authProvider.addUser(USER_ID, {
				accessToken: 'access',
				refreshToken: 'refresh',
				expiresIn: 3600,
				obtainmentTimestamp: Date.now(),
			})

			const request = client.callApi(USER_ID, { url: 'user/oauth' })

			await vi.advanceTimersByTimeAsync(0)
			expect(starts).toEqual([{ path: '/api/v1/user/oauth', authorization: 'Bearer access' }])

			await vi.advanceTimersByTimeAsync(1100)
			expect(starts.slice(1)).toEqual([{ path: '/oauth/token', authorization: null }])

			await vi.advanceTimersByTimeAsync(1100)
			await expect(request).resolves.toEqual({ data: { id: USER_ID } })
			expect(starts.slice(2)).toEqual([{ path: '/api/v1/user/oauth', authorization: 'Bearer fresh' }])
		}
		finally {
			await rateLimiter.destroy()
			vi.useRealTimers()
		}
	})

	it('should share a refreshed token across concurrent requests rejected with HTTP 401', async () => {
		const paths: string[] = []
		const mockFetch = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
			const request = new Request(input, init)
			const { pathname } = new URL(request.url)
			paths.push(pathname)

			if (pathname === '/oauth/token')
				return Response.json({ access_token: 'rotated', refresh_token: 'rotated-refresh', expires_in: 3600 })

			return request.headers.get('Authorization') === 'Bearer rotated'
				? Response.json({ data: { id: USER_ID } })
				: new Response(null, { status: 401 })
		})
		vi.stubGlobal('fetch', mockFetch)

		const first = api.callApi(USER_ID, { url: 'user/oauth' })
		const second = api.callApi(USER_ID, { url: 'user/oauth' })
		await expect(Promise.all([first, second])).resolves.toEqual([{ data: { id: USER_ID } }, { data: { id: USER_ID } }])
		expect(paths.filter(path => path === '/oauth/token')).toHaveLength(1)
	})

	it.each([
		{ type: 'api', url: 'user/oauth', auth: true },
		{ type: 'api', url: 'user/oauth', auth: false },
		{ type: 'auth', url: 'token', auth: false },
	] as const)('should expose RateLimitError on HTTP 429 for $type calls with auth set to $auth', async callOptions => {
		vi.stubGlobal('fetch', () => new Response(null, { status: 429 }))

		const request = api.callApi(USER_ID, callOptions)
		await expect(request).rejects.toBeInstanceOf(RateLimitError)
		await expect(request).rejects.toMatchObject({ code: RateLimitErrorCode.LimitExceeded })
	})

	it('should retrieve the authenticated profile and expose its socket token', async () => {
		vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
			const request = new Request(input, init)
			expect(new URL(request.url).pathname).toBe('/api/v1/user/oauth')
			expect(request.method).toBe('GET')
			expect(request.headers.get('Authorization')).toBe('Bearer access')

			return Response.json({ data: {
				id: USER_ID,
				code: 'channel',
				name: 'Streamer',
				avatar: 'https://example.test/avatar.png',
				email: 'streamer@example.test',
				socket_connection_token: 'socket-token',
			} })
		})

		const user = await api.users.getUser({ id: String(USER_ID) })

		expect(user.toJSON()).toEqual({
			id: USER_ID,
			code: 'channel',
			name: 'Streamer',
			avatar: 'https://example.test/avatar.png',
			email: 'streamer@example.test',
			socketConnectionToken: 'socket-token',
		})

		await expect(api.users.getSocketConnectionToken(user)).resolves.toBe('socket-token')
	})

	it.each([
		{ type: 'api', url: 'user/oauth', auth: false },
		{ type: 'auth', url: 'token', auth: true },
		{ type: 'auth', url: 'token', auth: false },
	] as const)('should apply the same quota to $type calls with auth set to $auth', async callOptions => {
		vi.useFakeTimers({ toFake: ['performance'] })
		const client = new ApiClient({ authProvider: api.authProvider })
		const fetch = vi.fn(() => Response.json({ data: { id: USER_ID } }))
		vi.stubGlobal('fetch', fetch)

		try {
			await expect(client.callApi(USER_ID, { url: 'user/oauth' })).resolves.toEqual({ data: { id: USER_ID } })

			await expect(client.callApi(USER_ID, callOptions, {
				rateLimiterOptions: { limitBehavior: 'reject' },
			})).rejects.toMatchObject({ code: RateLimitErrorCode.LimitExceeded })

			expect(fetch).toHaveBeenCalledTimes(1)
		}
		finally {
			vi.useRealTimers()
		}
	})

	it('should send a custom URL without entering the Donation Alerts limiter', async () => {
		const rateLimiter = {
			run: vi.fn(async () => { throw new Error('unexpected rate limiter call') }),
			clear: async () => {},
		}
		const client = new ApiClient({ authProvider: api.authProvider, rateLimiter })
		const fetch = vi.fn(() => Response.json({ ok: true }))
		vi.stubGlobal('fetch', fetch)

		await expect(client.callApi(USER_ID, { type: 'custom', url: 'https://example.test/', auth: false }))
			.resolves
			.toEqual({ ok: true })

		expect(fetch).toHaveBeenCalledTimes(1)
		expect(rateLimiter.run).not.toHaveBeenCalled()
	})

	it('should start a queued high-priority request first with a strict limiter', async () => {
		vi.useFakeTimers()
		const rateLimiter = new TokenBucketLimiter({
			limitOptions: { capacity: 1, refillRate: 1 },
			queue: { capacity: 5 },
			limitBehavior: 'enqueue',
			priorityMode: 'strict',
		})
		const client = new ApiClient({ authProvider: api.authProvider, rateLimiter })
		const starts: string[] = []

		vi.stubGlobal('fetch', (url: string) => {
			starts.push(new URL(url).pathname)

			return Response.json({})
		})

		try {
			await client.callApi(USER_ID, { url: 'first' })
			const low = client.callApi(USER_ID, { url: 'low', auth: false }, { rateLimiterOptions: { priority: Priority.Low } })
			const high = client.callApi(USER_ID, { url: 'high', auth: false }, { rateLimiterOptions: { priority: Priority.Highest } })

			await vi.advanceTimersByTimeAsync(1100)
			expect(starts).toEqual(['/api/v1/first', '/api/v1/high'])

			await vi.advanceTimersByTimeAsync(1100)
			await Promise.all([low, high])
			expect(starts).toEqual(['/api/v1/first', '/api/v1/high', '/api/v1/low'])
		}
		finally {
			await rateLimiter.destroy()
			vi.useRealTimers()
		}
	})

	it('should allow advancing again after stepping back from the last donation page', async () => {
		const requestedPages: number[] = []

		vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
			const page = Number(new URL(new Request(input, init).url).searchParams.get('page'))
			requestedPages.push(page)

			return Response.json({
				data: [{ id: page }],
				meta: { current_page: page, last_page: 2, per_page: 1, from: page, to: page, total: 2 },
			})
		})

		const paginator = api.donations.createDonationsPaginator(USER_ID)
		await expect(paginator.getPage(2)).resolves.toMatchObject([{ id: 2 }])
		expect(paginator.isFinished).toBe(true)
		await expect(paginator.getPage(3)).resolves.toEqual([])
		expect(paginator.currentPage).toBe(2)
		await expect(paginator.getPrev()).resolves.toMatchObject([{ id: 1 }])
		expect(paginator.isFinished).toBe(false)
		await expect(paginator.getNext()).resolves.toMatchObject([{ id: 2 }])
		await expect(paginator.getNext()).resolves.toEqual([])
		expect(requestedPages).toEqual([2, 1, 2])

		paginator.reset()
		expect(paginator.isFinished).toBe(false)
		expect(paginator.currentPage).toBeUndefined()
		expect(paginator.rawData).toBeUndefined()
	})

	it('should enforce the alert scope before sending a request', async () => {
		const authProvider = new StaticAuthProvider('id')
		authProvider.addUser(USER_ID, 'access', ['oauth-user-show'])
		const client = new ApiClient({ authProvider })
		const fetch = vi.fn()
		vi.stubGlobal('fetch', fetch)

		await expect(client.customAlerts.sendCustomAlert(USER_ID, { header: 'Hello' })).rejects.toBeInstanceOf(MissingScopeError)
		expect(fetch).not.toHaveBeenCalled()
	})

	it('should send an encoded custom alert and map a response with nullable fields', async () => {
		vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
			const request = new Request(input, init)
			expect(new URL(request.url).pathname).toBe('/api/v1/custom_alert')
			expect(request.method).toBe('POST')
			expect(request.headers.get('Content-Type')).toBe('application/x-www-form-urlencoded')

			expect(Object.fromEntries(new URLSearchParams(await request.text()))).toEqual({
				external_id: 'alert-1',
				header: 'A + B & C',
				is_shown: '1',
			})

			return Response.json({ data: {
				id: 8,
				external_id: 'alert-1',
				header: 'A + B & C',
				message: null,
				image_url: null,
				sound_url: null,
				is_shown: 1,
				created_at: '2025-01-02T03:04:05Z',
				shown_at: null,
			} }, { status: 201 })
		})

		const alert = await api.customAlerts.sendCustomAlert(USER_ID, {
			externalId: 'alert-1',
			header: 'A + B & C',
			shouldShow: false,
		})

		expect(alert.toJSON()).toEqual({
			id: 8,
			externalId: 'alert-1',
			header: 'A + B & C',
			message: null,
			imageUrl: null,
			soundUrl: null,
			isShown: true,
			creationDate: new Date('2025-01-02T03:04:05Z'),
			showDate: null,
		})
	})

	it.each([
		{ method: 'createMerchandise', verb: 'POST', path: '/merchandise', includeIdentifiers: true },
		{ method: 'createOrUpdateMerchandise', verb: 'POST', path: '/merchandise/store/sku', includeIdentifiers: false },
		{ method: 'updateMerchandise', verb: 'PUT', path: '/merchandise/3', includeIdentifiers: true },
	] as const)('should encode localized titles and sign the fields sent by $method', async ({ method, verb, path, includeIdentifiers }) => {
		const title = { en_US: 'Bundle', ru_RU: 'Набор' }
		const signedValues = includeIdentifiers ? '0125BundleUSDskustoreНабор' : '0125BundleUSDНабор'

		vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
			const request = new Request(input, init)
			expect(new URL(request.url).pathname).toBe(`/api/v1${path}`)
			expect(request.method).toBe(verb)

			expect(Object.fromEntries(new URLSearchParams(await request.text()))).toEqual({
				...(includeIdentifiers ? { merchant_identifier: 'store', merchandise_identifier: 'sku' } : {}),
				'title[en_US]': 'Bundle',
				'title[ru_RU]': 'Набор',
				'is_active': '0',
				'is_percentage': '1',
				'currency': 'USD',
				'price_user': '2',
				'price_service': '5',
				'signature': createHash('sha256').update(`${signedValues}secret`).digest('hex'),
			})

			return Response.json({ data: {
				id: 3,
				merchant: { identifier: 'store', name: 'Merchant' },
				identifier: 'sku',
				title,
				is_active: 0,
				is_percentage: 1,
				currency: 'USD',
				price_user: 2,
				price_service: 5,
				url: null,
				img_url: null,
				end_at: null,
			} })
		})

		const data = {
			merchantIdentifier: 'store',
			merchandiseIdentifier: 'sku',
			title,
			isActive: false,
			isPercentage: true,
			currency: 'USD' as const,
			priceUser: 2,
			priceService: 5,
		}
		const item = method === 'updateMerchandise'
			? await api.merchandise.updateMerchandise(USER_ID, 3, data)
			: await api.merchandise[method](USER_ID, data)

		expect(item.toJSON()).toEqual({
			id: 3,
			merchant: { identifier: 'store', name: 'Merchant' },
			identifier: 'sku',
			title,
			isActive: false,
			isPercentage: true,
			currency: 'USD',
			priceUser: 2,
			priceService: 5,
			url: null,
			imageUrl: null,
			endDate: null,
		})
	})

	it('should include the target user and quantity in a signed sale alert', async () => {
		vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
			const request = new Request(input, init)
			expect(new URL(request.url).pathname).toBe('/api/v1/merchandise_sale')
			expect(request.method).toBe('POST')

			expect(Object.fromEntries(new URLSearchParams(await request.text()))).toEqual({
				user_id: '123',
				external_id: 'sale-1',
				merchant_identifier: 'store',
				merchandise_identifier: 'sku',
				amount: '15',
				currency: 'USD',
				bought_amount: '2',
				signature: createHash('sha256').update('123152USDsale-1skustoresecret').digest('hex'),
			})

			return Response.json({ data: {
				id: 7,
				name: 'merchandise-sale',
				external_id: 'sale-1',
				username: null,
				message: null,
				amount: 15,
				currency: 'USD',
				bought_amount: 2,
				created_at: '2025-01-02T03:04:05Z',
				is_shown: 0,
				shown_at: null,
			} })
		})

		const sale = await api.merchandise.sendSaleAlert(USER_ID, {
			externalId: 'sale-1',
			merchantIdentifier: 'store',
			merchandiseIdentifier: 'sku',
			amount: 15,
			currency: 'USD',
			boughtAmount: 2,
		})

		expect(sale.toJSON()).toEqual({
			id: 7,
			name: 'merchandise-sale',
			externalId: 'sale-1',
			username: null,
			message: null,
			amount: 15,
			currency: 'USD',
			boughtAmount: 2,
			creationDate: new Date('2025-01-02T03:04:05Z'),
			isShown: false,
			showDate: null,
		})
	})

	it.each([
		['subscribeUserToDonationAlertEvents', '$alerts:donation'],
		['subscribeUserToGoalUpdateEvents', '$goals:goal'],
		['subscribeUserToPollUpdateEvents', '$polls:poll'],
	] as const)('should authorize the user channel through %s', async (method, channel) => {
		const fullChannel = `${channel}_123`

		vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
			const request = new Request(input, init)
			expect(new URL(request.url).pathname).toBe('/api/v1/centrifuge/subscribe')
			expect(request.method).toBe('POST')
			expect(await request.json()).toEqual({ client: 'socket-client', channels: [fullChannel] })

			return Response.json({ channels: [{ channel: fullChannel, token: 'channel-token' }] })
		})

		const subscription = await api.centrifugo[method](USER_ID, 'socket-client')

		expect(subscription.toJSON()).toEqual({ channel: fullChannel, token: 'channel-token' })
	})

	it('should reject a single-channel authorization when it receives no token', async () => {
		vi.stubGlobal('fetch', () => Response.json({ channels: [] }))

		await expect(api.centrifugo.subscribeUserToPollUpdateEvents(USER_ID, 'socket-client'))
			.rejects
			.toThrow('Could not subscribe to the private channel')
	})

	it('should format requested private channels and return only the channels authorized by the server', async () => {
		vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
			const request = new Request(input, init)
			expect(new URL(request.url).pathname).toBe('/api/v1/centrifuge/subscribe')
			expect(request.method).toBe('POST')

			expect(await request.json()).toEqual({
				client: 'socket-client',
				channels: ['$alerts:donation_123', '$goals:goal_123'],
			})

			return Response.json({ channels: [{ channel: '$goals:goal_123', token: 'goal-token' }] })
		})

		const authorized = await api.centrifugo.subscribeUserToPrivateChannels({ id: '123' }, 'socket-client', [
			'$alerts:donation',
			'$goals:goal',
		])

		expect(authorized.map(channel => channel.toJSON())).toEqual([{ channel: '$goals:goal_123', token: 'goal-token' }])
	})

	it('should iterate over donation pages in order and finish without requesting a page beyond the last one', async () => {
		const pages: number[] = []

		vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
			const url = new URL(new Request(input, init).url)
			expect(url.pathname).toBe('/api/v1/alerts/donations')
			const page = Number(url.searchParams.get('page'))
			expect(page).toBeLessThanOrEqual(2)
			pages.push(page)

			return Response.json({
				data: [{ id: page, is_shown: 0, shown_at: null, created_at: '2025-01-02T03:04:05Z' }],
				meta: { current_page: page, last_page: 2, per_page: 1, from: page, to: page, total: 2 },
			})
		})

		const paginator = api.donations.createDonationsPaginator(USER_ID)
		const received: number[][] = []

		for await (const page of paginator)
			received.push(page.map(donation => donation.id))

		expect(received).toEqual([[1], [2]])
		expect(pages).toEqual([1, 2])
		expect(paginator.isFinished).toBe(true)

		await expect(paginator.getAll()).resolves.toMatchObject([{ id: 1 }, { id: 2 }])
		expect(pages).toEqual([1, 2, 1, 2])
		expect(paginator.rawData).toBeUndefined()

		const result = await api.donations.getDonations(USER_ID, { page: 2 })
		expect(result.pagination).toEqual({ currentPage: 2, lastPage: 2, perPage: 1, from: 2, to: 2, total: 2 })
		expect(result.data[0].toJSON()).toMatchObject({ id: 2, isShown: false, showDate: null })
	})

	it('should preserve metadata for an empty donation history and stop after the first page', async () => {
		const path = 'https://example.test/api/v1/alerts/donations'
		const fetch = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
			const url = new URL(new Request(input, init).url)
			expect(url.searchParams.get('page')).toBe('1')

			return Response.json({
				data: [],
				meta: { path, current_page: 1, last_page: 1, per_page: 30, from: null, to: null, total: 0 },
			})
		})
		vi.stubGlobal('fetch', fetch)

		const paginator = api.donations.createDonationsPaginator(USER_ID)
		await expect(paginator.getNext()).resolves.toEqual([])

		expect(paginator).toMatchObject({
			path,
			currentPage: 1,
			totalPages: 1,
			perPage: 30,
			from: null,
			to: null,
			total: 0,
			isFinished: true,
		})

		await expect(paginator.getNext()).resolves.toEqual([])
		expect(fetch).toHaveBeenCalledTimes(1)

		const pages = []

		for await (const page of paginator)
			pages.push(page)

		expect(pages).toEqual([])
		await expect(api.donations.getAllDonations(USER_ID)).resolves.toEqual([])
		expect(fetch).toHaveBeenCalledTimes(3)
	})
})

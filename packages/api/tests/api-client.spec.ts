import { createHash } from 'node:crypto'
import { RefreshingAuthProvider } from '@donation-alerts/auth'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiClient } from '../src/index.js'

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
})

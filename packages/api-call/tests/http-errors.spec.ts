import { afterEach, describe, expect, it, vi } from 'vitest'
import { callDonationAlertsApi, HttpError } from '../src/index.js'

describe('callDonationAlertsApi error responses', () => {
	afterEach(() => vi.unstubAllGlobals())

	it.each(['', '<html>Bad Gateway</html>'])('should retain the HTTP status and raw body for invalid JSON (%j)', async body => {
		vi.stubGlobal('fetch', () => new Response(body, {
			status: 502,
			headers: { 'Content-Type': 'application/json' },
		}))

		const request = callDonationAlertsApi({ url: 'user/oauth', query: { fields: 'id,name' } })
		await expect(request).rejects.toBeInstanceOf(HttpError)

		await expect(request).rejects.toMatchObject({
			status: 502,
			url: 'https://www.donationalerts.com/api/v1/user/oauth?fields=id%2Cname',
			method: 'GET',
			body,
		})
	})

	it('should format valid JSON with a charset parameter', async () => {
		vi.stubGlobal('fetch', () => new Response('{"error":"denied"}', {
			status: 403,
			headers: { 'Content-Type': 'application/json; charset=UTF-8' },
		}))

		await expect(callDonationAlertsApi({ url: 'user/oauth' })).rejects.toMatchObject({
			status: 403,
			body: JSON.stringify({ error: 'denied' }, null, 2),
		})
	})

	it('should preserve stack frames for an HTTP error', async () => {
		vi.stubGlobal('fetch', () => new Response(null, { status: 403 }))

		await expect(callDonationAlertsApi({ url: 'user/oauth' })).rejects.toMatchObject({
			stack: expect.stringContaining('at handleDonationAlertsApiResponseError'),
		})
	})
})

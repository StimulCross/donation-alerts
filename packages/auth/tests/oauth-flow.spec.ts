import type { LoggerOptions } from '@stimulcross/logger'
import type { AccessToken, AuthStorage, ListenerHandle, RefreshingAuthProviderOptions } from '../src/index.js'
import { RateLimitError, RateLimitErrorCode } from '@stimulcross/rate-limiter'
import { TokenBucketLimiter } from '@stimulcross/rate-limiter/token-bucket'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { InvalidTokenError, MissingScopeError, RefreshingAuthProvider, UnregisteredUserError } from '../src/index.js'

const loggerMock = vi.hoisted(() => ({
	error: vi.fn(),
}))

vi.mock('@stimulcross/logger', async importOriginal => {
	const actual = await importOriginal<typeof import('@stimulcross/logger')>()

	return {
		...actual,
		createLogger: vi.fn((options: string | LoggerOptions) => typeof options === 'string'
			? loggerMock
			: actual.createLogger(options)),
	}
})

const USER_ID = 123
const SCOPES = ['oauth-user-show', 'oauth-donation-index']
const OPTIONS = {
	clientId: 'client-id',
	clientSecret: 'client-secret',
	redirectUri: 'https://example.test/oauth',
	rateLimiter: { run: async task => await task(), clear: async () => {} },
} satisfies RefreshingAuthProviderOptions
const EXPIRED_TOKEN: AccessToken = {
	accessToken: 'expired',
	refreshToken: 'original-refresh',
	expiresIn: 0,
	obtainmentTimestamp: 0,
	scopes: SCOPES,
}

function createStorageWithoutLocks(): AuthStorage {
	const tokens = new Map<number, AccessToken>()

	return {
		get: async userId => tokens.get(userId) ?? null,
		set: async (userId, token) => Boolean(tokens.set(userId, token)),
		delete: async userId => tokens.delete(userId),
		clear: async () => tokens.clear(),
	}
}

describe('OAuth token flows', () => {
	beforeEach(() => {
		loggerMock.error.mockClear()
	})

	afterEach(() => {
		vi.useRealTimers()
		vi.unstubAllGlobals()
	})

	it('should exchange the authorization code using an encoded POST body and rate-limit the profile lookup', async () => {
		vi.useFakeTimers()
		const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
			const request = new Request(input, init)

			if (request.url === 'https://www.donationalerts.com/oauth/token') {
				expect(request.method).toBe('POST')
				expect(request.headers.get('Content-Type')).toBe('application/x-www-form-urlencoded')
				expect(request.headers.has('Authorization')).toBe(false)

				expect(Object.fromEntries(new URLSearchParams(await request.text()))).toEqual({
					grant_type: 'authorization_code',
					client_id: OPTIONS.clientId,
					client_secret: OPTIONS.clientSecret,
					redirect_uri: OPTIONS.redirectUri,
					code: 'code + &',
				})

				return Response.json({ access_token: 'access', refresh_token: 'refresh', expires_in: 3600 })
			}

			expect(request.url).toBe('https://www.donationalerts.com/api/v1/user/oauth')
			expect(request.headers.get('Authorization')).toBe('Bearer access')

			return Response.json({ data: { id: USER_ID } })
		})
		vi.stubGlobal('fetch', fetch)

		const provider = new RefreshingAuthProvider({ ...OPTIONS, rateLimiter: undefined })
		const registration = provider.addUserForCode('code + &', SCOPES)
		await vi.advanceTimersByTimeAsync(0)
		expect(fetch).toHaveBeenCalledTimes(1)
		await vi.advanceTimersByTimeAsync(1100)
		const token = await registration

		expect(token).toMatchObject({ userId: USER_ID, accessToken: 'access', refreshToken: 'refresh' })
		expect(await provider.getAccessTokenForUser(USER_ID, SCOPES)).toEqual(token)
		await expect(provider.getScopesForUser(USER_ID)).resolves.toEqual(SCOPES)
		expect(fetch).toHaveBeenCalledTimes(2)
	})

	it('should propagate a limiter rejection when a token refresh exhausts the quota for profile lookup', async () => {
		vi.useFakeTimers({ toFake: ['performance'] })
		const rateLimiter = new TokenBucketLimiter({ limitOptions: { capacity: 1, refillRate: 1 } })
		const fetch = vi.fn((url: string) => {
			expect(new URL(url).pathname).toBe('/oauth/token')

			return Response.json({ access_token: 'fresh-access', expires_in: 3600 })
		})
		vi.stubGlobal('fetch', fetch)
		const provider = new RefreshingAuthProvider({ ...OPTIONS, rateLimiter })

		try {
			const registration = provider.addUserForToken(EXPIRED_TOKEN)
			await expect(registration).rejects.toBeInstanceOf(RateLimitError)
			await expect(registration).rejects.toMatchObject({ code: RateLimitErrorCode.LimitExceeded })
			expect(fetch).toHaveBeenCalledTimes(1)
			await expect(provider.hasUser(USER_ID)).resolves.toBe(false)
		}
		finally {
			await rateLimiter.destroy()
		}
	})

	it('should reject a code exchange without a refresh token before requesting the user profile', async () => {
		const fetch = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
			expect(new URL(new Request(input, init).url).pathname).toBe('/oauth/token')

			return Response.json({ access_token: 'access', expires_in: 3600 })
		})
		vi.stubGlobal('fetch', fetch)
		const provider = new RefreshingAuthProvider(OPTIONS)
		const onRefresh = vi.fn()
		provider.on('refresh', onRefresh)

		await expect(provider.addUserForCode('code', SCOPES)).rejects.toBeInstanceOf(InvalidTokenError)
		expect(fetch).toHaveBeenCalledTimes(1)
		expect(onRefresh).not.toHaveBeenCalled()
	})

	it('should require a redirect URI before starting the code exchange', async () => {
		const fetch = vi.fn()
		vi.stubGlobal('fetch', fetch)
		const provider = new RefreshingAuthProvider({ clientId: OPTIONS.clientId, clientSecret: OPTIONS.clientSecret })

		await expect(provider.addUserForCode('code', SCOPES)).rejects.toThrow('redirectUri')
		expect(fetch).not.toHaveBeenCalled()
	})

	it('should send a space-delimited scope and retain the old refresh token until the server rotates it', async () => {
		const usedRefreshTokens: Array<string | null> = []

		vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
			const request = new Request(input, init)
			const form = new URLSearchParams(await request.text())
			expect(request.method).toBe('POST')
			expect(form.getAll('scope')).toEqual(['oauth-user-show oauth-donation-index'])

			usedRefreshTokens.push(form.get('refresh_token'))

			return Response.json({
				access_token: 'fresh-access',
				expires_in: 3600,
				...(usedRefreshTokens.length > 1 ? { refresh_token: 'rotated-refresh' } : {}),
			})
		})

		const provider = new RefreshingAuthProvider(OPTIONS)
		await provider.addUser(USER_ID, EXPIRED_TOKEN)

		await expect(provider.getAccessTokenForUser(USER_ID)).resolves.toMatchObject({ refreshToken: 'original-refresh' })
		await expect(provider.refreshAccessTokenForUser(USER_ID)).resolves.toMatchObject({ refreshToken: 'rotated-refresh' })
		await provider.refreshAccessTokenForUser(USER_ID)
		expect(usedRefreshTokens).toEqual(['original-refresh', 'original-refresh', 'rotated-refresh'])
	})

	it.each([
		{ name: 'default storage', storage: undefined },
		{ name: 'storage without lock hooks', storage: createStorageWithoutLocks() },
	])('should keep a user removed after an in-flight refresh with $name', async ({ storage }) => {
		const started = Promise.withResolvers<void>()
		const response = Promise.withResolvers<Response>()

		vi.stubGlobal('fetch', async () => {
			started.resolve()

			return await response.promise
		})

		const provider = new RefreshingAuthProvider({ ...OPTIONS, storage })
		await provider.addUser(USER_ID, EXPIRED_TOKEN)

		const refresh = provider.getAccessTokenForUser(USER_ID)
		await started.promise
		const removal = provider.removeUser(USER_ID)
		response.resolve(Response.json({ access_token: 'fresh-access', refresh_token: 'new-refresh', expires_in: 3600 }))

		await Promise.all([refresh, removal])
		expect(await provider.hasUser(USER_ID)).toBe(false)
		await expect(provider.getAccessTokenForUser(USER_ID)).rejects.toBeInstanceOf(UnregisteredUserError)
	})

	it('should refresh an expired imported token before requesting the user profile', async () => {
		const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
			const request = new Request(input, init)

			if (request.url === 'https://www.donationalerts.com/oauth/token') {
				expect(new URLSearchParams(await request.text()).get('scope')).toBe(SCOPES.join(' '))

				return Response.json({ access_token: 'imported-access', expires_in: 3600 })
			}

			expect(request.url).toBe('https://www.donationalerts.com/api/v1/user/oauth')
			expect(request.headers.get('Authorization')).toBe('Bearer imported-access')

			return Response.json({ data: { id: USER_ID } })
		})
		vi.stubGlobal('fetch', fetch)
		const provider = new RefreshingAuthProvider({ ...OPTIONS, scopes: [SCOPES[0]] })
		const onRefresh = vi.fn()
		provider.on('refresh', onRefresh)

		const imported = await provider.addUserForToken(EXPIRED_TOKEN)

		expect(imported).toMatchObject({ userId: USER_ID, refreshToken: 'original-refresh', scopes: SCOPES })
		expect(await provider.getAccessTokenForUser(USER_ID, SCOPES)).toEqual(imported)
		expect(onRefresh).toHaveBeenCalledExactlyOnceWith(USER_ID, expect.objectContaining({ accessToken: 'imported-access' }))
		expect(fetch).toHaveBeenCalledTimes(2)
	})

	it('should let a queued read retry with the stored refresh token after a failed refresh', async () => {
		const failure = Promise.withResolvers<Response>()
		const started = Promise.withResolvers<void>()
		const fetch = vi.fn()
			.mockImplementationOnce(async () => {
				started.resolve()

				return await failure.promise
			})
			.mockImplementationOnce(async (input: RequestInfo | URL, init?: RequestInit) => {
				const request = new Request(input, init)
				expect(new URLSearchParams(await request.text()).get('refresh_token')).toBe('original-refresh')

				return Response.json({ access_token: 'recovered', refresh_token: 'rotated', expires_in: 3600 })
			})
		vi.stubGlobal('fetch', fetch)
		const provider = new RefreshingAuthProvider({ ...OPTIONS, storage: createStorageWithoutLocks() })
		const onRefresh = vi.fn()
		provider.on('refresh', onRefresh)
		await provider.addUser(USER_ID, EXPIRED_TOKEN)

		const failed = expect(provider.getAccessTokenForUser(USER_ID)).rejects.toMatchObject({ status: 503 })
		await started.promise
		const retry = provider.getAccessTokenForUser(USER_ID)
		failure.resolve(new Response(null, { status: 503 }))
		await failed

		await expect(retry).resolves.toMatchObject({
			accessToken: 'recovered',
			refreshToken: 'rotated',
		})

		expect(onRefresh).toHaveBeenCalledTimes(1)
	})

	it('should share a single refresh across concurrent reads with storage without locks', async () => {
		const response = Promise.withResolvers<Response>()
		const started = Promise.withResolvers<void>()
		const fetch = vi.fn(async () => {
			started.resolve()

			return await response.promise
		})
		vi.stubGlobal('fetch', fetch)
		const provider = new RefreshingAuthProvider({ ...OPTIONS, storage: createStorageWithoutLocks() })
		const onRefresh = vi.fn()
		provider.on('refresh', onRefresh)
		await provider.addUser(USER_ID, EXPIRED_TOKEN)

		const reads = Promise.all([
			provider.getAccessTokenForUser(USER_ID, SCOPES),
			provider.getAccessTokenForUser(USER_ID, SCOPES),
			provider.getAccessTokenForUser(USER_ID, SCOPES),
		])
		await started.promise
		response.resolve(Response.json({ access_token: 'fresh-access', refresh_token: 'rotated', expires_in: 3600 }))

		const tokens = await reads
		expect(tokens[0]).toMatchObject({ accessToken: 'fresh-access', refreshToken: 'rotated', scopes: SCOPES })
		expect(tokens).toEqual([tokens[0], tokens[0], tokens[0]])
		expect(fetch).toHaveBeenCalledTimes(1)
		expect(onRefresh).toHaveBeenCalledTimes(1)
	})

	it('should reject missing scopes before using or rotating the refresh token', async () => {
		const fetch = vi.fn(() => Response.json({ access_token: 'fresh-access', expires_in: 3600 }))
		vi.stubGlobal('fetch', fetch)
		const storage = createStorageWithoutLocks()
		const provider = new RefreshingAuthProvider({ ...OPTIONS, storage })
		await provider.addUser(USER_ID, EXPIRED_TOKEN)

		await expect(provider.getAccessTokenForUser(USER_ID, ['missing-scope'])).rejects.toBeInstanceOf(MissingScopeError)
		expect(fetch).not.toHaveBeenCalled()
		await expect(storage.get(USER_ID)).resolves.toEqual(EXPIRED_TOKEN)
	})

	it.each(['acquireLock', 'releaseLock'] as const)('should reject storage with only %s', hook => {
		const storage = { ...createStorageWithoutLocks(), [hook]: async () => {} }

		expect(() => new RefreshingAuthProvider({ ...OPTIONS, storage })).toThrow('acquireLock and releaseLock')
	})

	it('should release the storage lock on failure and before notifying refresh listeners', async () => {
		const acquireLock = vi.fn(async () => {})
		const releaseLock = vi.fn(async () => {})
		const storage = { ...createStorageWithoutLocks(), acquireLock, releaseLock }
		const provider = new RefreshingAuthProvider({ ...OPTIONS, storage })
		const fetch = vi.fn()
			.mockResolvedValueOnce(new Response(null, { status: 503 }))
			.mockResolvedValueOnce(Response.json({ access_token: 'fresh-access', expires_in: 3600 }))
		vi.stubGlobal('fetch', fetch)
		const releasesAtNotification = vi.fn()

		provider.on('refresh', () => {
			releasesAtNotification(releaseLock.mock.calls.length)
		})

		await provider.addUser(USER_ID, EXPIRED_TOKEN)
		acquireLock.mockClear()
		releaseLock.mockClear()

		await expect(provider.refreshAccessTokenForUser(USER_ID)).rejects.toMatchObject({ status: 503 })
		expect(releaseLock).toHaveBeenCalledExactlyOnceWith(USER_ID)
		expect(releasesAtNotification).not.toHaveBeenCalled()

		await expect(provider.refreshAccessTokenForUser(USER_ID)).resolves.toMatchObject({ accessToken: 'fresh-access' })
		expect(acquireLock.mock.calls).toEqual([[USER_ID], [USER_ID]])
		expect(releaseLock.mock.calls).toEqual([[USER_ID], [USER_ID]])
		expect(releasesAtNotification).toHaveBeenCalledExactlyOnceWith(2)
	})

	it('should complete a refresh and notify other subscribers when refresh listeners fail', async () => {
		vi.stubGlobal('fetch', () => Response.json({ access_token: 'fresh-access', expires_in: 3600 }))
		const provider = new RefreshingAuthProvider(OPTIONS)
		await provider.addUser(USER_ID, EXPIRED_TOKEN)
		const syncError = new Error('synchronous listener failed')
		const asyncError = new Error('asynchronous listener failed')
		const notified = vi.fn()

		provider.on('refresh', () => {
			throw syncError
		})

		provider.on('refresh', async () => {
			throw asyncError
		})

		const refreshHandle: ListenerHandle = provider.on('refresh', notified)

		await expect(provider.refreshAccessTokenForUser(USER_ID)).resolves.toMatchObject({ accessToken: 'fresh-access' })
		expect(notified).toHaveBeenCalledExactlyOnceWith(USER_ID, expect.objectContaining({ accessToken: 'fresh-access' }))
		expect(loggerMock.error.mock.calls.map(([error]) => error)).toEqual([syncError, asyncError])

		refreshHandle.remove()
		await provider.refreshAccessTokenForUser(USER_ID)
		expect(notified).toHaveBeenCalledTimes(1)
	})

	it('should report an invalid imported token without a user ID in the message', async () => {
		const provider = new RefreshingAuthProvider(OPTIONS)

		await expect(provider.addUserForToken({ ...EXPIRED_TOKEN, accessToken: '' })).rejects.toMatchObject({
			message: 'The access token is invalid. Make sure it\'s a non-empty string.',
		})
	})
})

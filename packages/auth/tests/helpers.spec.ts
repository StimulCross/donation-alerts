import type { AccessToken } from '../src/index.js'
import { callDonationAlertsApi } from '@donation-alerts/api-call'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {

	compareScopes,
	getAccessToken,
	MissingScopeError,
	refreshAccessToken,
} from '../src/index.js'

vi.mock('@donation-alerts/api-call', () => ({
	callDonationAlertsApi: vi.fn(),
}))

beforeEach(() => {
	vi.clearAllMocks()
})

describe('getAccessToken', () => {
	it('should return AccessToken with correct values', async () => {
		const apiResponse = {
			access_token: 'dummy-access',
			refresh_token: 'dummy-refresh',
			expires_in: 3600,
		}

		vi.mocked(callDonationAlertsApi).mockResolvedValue(apiResponse)

		const clientId = 'client-id'
		const clientSecret = 'client-secret'
		const redirectUri = 'http://localhost'
		const code = 'auth-code'

		const token: AccessToken = await getAccessToken(clientId, clientSecret, redirectUri, code)

		expect(token.accessToken).toBe(apiResponse.access_token)
		expect(token.refreshToken).toBe(apiResponse.refresh_token)
		expect(token.expiresIn).toBe(apiResponse.expires_in)
		expect(token.obtainmentTimestamp).toBeTypeOf('number')
	})
})

describe('refreshAccessToken', () => {
	it('should return AccessToken with correct values on refresh', async () => {
		const apiResponse = {
			access_token: 'refreshed-access',
			refresh_token: 'refreshed-refresh',
			expires_in: 7200,
		}

		vi.mocked(callDonationAlertsApi).mockResolvedValue(apiResponse)

		const clientId = 'client-id'
		const clientSecret = 'client-secret'
		const refreshTokenValue = 'old-refresh-token'
		const scopes = ['scope1', 'scope2']

		const token: AccessToken = await refreshAccessToken(clientId, clientSecret, refreshTokenValue, scopes)

		expect(token.accessToken).toBe(apiResponse.access_token)
		expect(token.refreshToken).toBe(apiResponse.refresh_token)
		expect(token.expiresIn).toBe(apiResponse.expires_in)
		expect(token.obtainmentTimestamp).toBeTypeOf('number')
	})
})

describe('compareScopes', () => {
	it('should not throw when all requested scopes are present', () => {
		const tokenScopes = ['scope1', 'scope2', 'scope3']
		const requestedScopes = ['scope1', 'scope3']

		expect(() => compareScopes(tokenScopes, requestedScopes, 123)).not.toThrow()
	})

	it('should throw MissingScopeError when requested scope is missing', () => {
		const userId = 123
		const tokenScopes = ['scope1', 'scope2']
		const requestedScopes = ['scope1', 'scope3']

		try {
			compareScopes(tokenScopes, requestedScopes, userId)
		}
		catch (err) {
			expect(err).toBeInstanceOf(MissingScopeError)
			expect((err as MissingScopeError).userId).toBe(userId)
			expect((err as MissingScopeError).scopes).toEqual(['scope3'])

			return
		}

		throw new Error('Error should have been thrown')
	})

	it('should throw MissingScopeError with null userId when userId is not provided', () => {
		const tokenScopes = ['scope1', 'scope2']
		const requestedScopes = ['scope1', 'scope3']

		try {
			compareScopes(tokenScopes, requestedScopes)
		}
		catch (err) {
			expect(err).toBeInstanceOf(MissingScopeError)
			expect((err as MissingScopeError).userId).toBe(null)
			expect((err as MissingScopeError).scopes).toEqual(['scope3'])

			return
		}

		throw new Error('Error should have been thrown')
	})

	it('should not throw when requestedScopes is undefined', () => {
		const tokenScopes = ['scope1', 'scope2']

		expect(() => compareScopes(tokenScopes, undefined, 123)).not.toThrow()
	})
})

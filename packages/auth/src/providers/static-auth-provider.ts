import type { UserIdResolvable } from '@donation-alerts/common'
import type { AccessToken, AccessTokenWithUserId } from '../interfaces/access-token.js'
import type { AuthProvider } from '../interfaces/auth-provider.js'
import { extractUserId, ReadDocumentation } from '@donation-alerts/common/internal'
import { InvalidTokenError } from '../errors/invalid-token.error.js'
import { UnregisteredUserError } from '../errors/unregistered-user.error.js'
import { compareScopes } from '../utils/scope-utils.js'

/**
 * A non-refreshable (static) authentication provider that always returns
 * the initially provided credentials.
 */
@ReadDocumentation('auth')
export class StaticAuthProvider implements AuthProvider {
	private readonly _clientId: string
	private readonly _scopes?: string[]
	private readonly _registry = new Map<number, AccessToken>()

	/**
	 * Creates a new instance of StaticAuthProvider.
	 *
	 * @param clientId The client ID associated with your application.
	 * @param scopes An optional list of required scopes to validate the token against.
	 */
	constructor(clientId: string, scopes?: string[]) {
		this._clientId = clientId
		this._scopes = scopes
	}

	/**
	 * The application's Donation Alerts client ID.
	 */
	public get clientId(): string {
		return this._clientId
	}

	/**
	 * Always `null`. This provider only stores access tokens.
	 */
	public get clientSecret(): null {
		return null
	}

	/**
	 * Checks if the specified user is already registered in this auth provider.
	 *
	 * @param user The ID of the user to look for.
	 * @returns A boolean indicating whether the user is registered.
	 */
	public hasUser(user: UserIdResolvable): boolean {
		return this._registry.has(extractUserId(user))
	}

	/**
	 * Adds a user and their related token data to this auth provider.
	 *
	 * @param user The ID of the user.
	 * @param accessToken The access token.
	 * @param scopes An optional list of scopes associated with the access token.
	 * These scopes will be compared against any scopes specified in the constructor.
	 *
	 * @throws {@link InvalidTokenError} if the access token is empty or undefined.
	 * @throws {@link MissingScopeError} if the token scopes miss required scopes.
	 */
	public addUser(user: UserIdResolvable, accessToken: string, scopes?: string[]): void {
		const userId = extractUserId(user)

		if (!accessToken) {
			throw new InvalidTokenError(
				userId,
				`The access token of user "${userId}" is invalid. Make sure it's a non-empty string.`,
			)
		}

		if (scopes)
			compareScopes(scopes, this._scopes, userId)

		this._registry.set(userId, {
			accessToken,
			refreshToken: '',
			expiresIn: 0,
			obtainmentTimestamp: Date.now(),
			scopes,
		})
	}

	/**
	 * Removes an existing user from this auth provider.
	 *
	 * @param user The ID of the user to remove.
	 */
	public removeUser(user: UserIdResolvable): void {
		this._registry.delete(extractUserId(user))
	}

	/**
	 * Returns the stored scopes for a registered user, or an empty array if none were recorded.
	 *
	 * @throws {@link UnregisteredUserError} If the user is missing from the registry.
	 */
	public async getScopesForUser(user: UserIdResolvable): Promise<string[]> {
		const userId = extractUserId(user)

		if (!this._registry.has(userId)) {
			throw new UnregisteredUserError(
				userId,
				`User "${userId}" was not found in the authentication provider. Please add the user first by using the "addUser" method.`,
			)
		}

		return this._registry.get(userId)!.scopes ?? []
	}

	/**
	 * Returns the registered access token and checks required scopes when the stored scopes are known.
	 *
	 * @throws {@link UnregisteredUserError} If the user is missing from the registry.
	 * @throws {@link MissingScopeError} If the registered token lacks a required scope.
	 */
	public async getAccessTokenForUser(user: UserIdResolvable, scopes?: string[]): Promise<AccessTokenWithUserId> {
		const userId = extractUserId(user)

		if (!this._registry.has(userId)) {
			throw new UnregisteredUserError(
				userId,
				`User "${userId}" was not found in the authentication provider. Please add the user first by using the "addUser" method.`,
			)
		}

		const token = this._registry.get(userId)!

		if (!token.accessToken) {
			throw new InvalidTokenError(
				userId,
				`The access token of user "${userId}" is invalid. Make sure it's a non-empty string.`,
			)
		}

		if (token.scopes)
			compareScopes(token.scopes, scopes, userId)

		return { ...token, userId }
	}
}

export { InvalidTokenError } from './errors/invalid-token.error.js'
export { MissingScopeError } from './errors/missing-scope.error.js'
export { UnregisteredUserError } from './errors/unregistered-user.error.js'
export { type AccessToken, type AccessTokenWithUserId } from './interfaces/access-token.js'
export { type AuthProvider } from './interfaces/auth-provider.js'
export { type AuthStorage } from './interfaces/auth-storage.js'
export { RefreshingAuthProvider, type RefreshingAuthProviderEvents, type RefreshingAuthProviderOptions } from './providers/refreshing-auth-provider.js'
export { StaticAuthProvider } from './providers/static-auth-provider.js'
export {
	getAccessToken,
	getExpiryMilliseconds,
	getTokenExpiryDate,
	isAccessTokenExpired,
	refreshAccessToken,
} from './utils/access-token-utils.js'
export { compareScopes } from './utils/scope-utils.js'

export { HttpError } from '@donation-alerts/api-call'
export type { ListenerHandle, UserIdResolvable, UserIdResolvableType } from '@donation-alerts/common'

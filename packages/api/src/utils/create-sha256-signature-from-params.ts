import { flattenValues } from './flatten-values.js'

/** @internal */
export async function createSha256SignatureFromParams(params: Record<PropertyKey, unknown>, secret: string): Promise<string> {
	const sortedValuesString = Object.values(flattenValues(params))
		.filter(v => v !== undefined)
		.map(String)
		.toSorted()
		.join('')

	const input = new TextEncoder().encode(sortedValuesString + secret)
	const digest = await globalThis.crypto.subtle.digest('SHA-256', input)

	return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}

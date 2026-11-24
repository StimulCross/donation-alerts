/** @internal */
export function createTrackedWebSocket(
	track: (socket: WebSocket) => void,
): new (url: string, protocols?: string | string[]) => WebSocket {
	const WebSocket = globalThis.WebSocket

	if (typeof WebSocket !== 'function')
		throw new TypeError('UserEventsClient requires a global WebSocket implementation. Use Node.js 22.13 or newer.')

	return class extends WebSocket {
		constructor(url: string, protocols?: string | string[]) {
			super(url, protocols)
			track(this)
		}
	}
}

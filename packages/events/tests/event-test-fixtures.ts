import { ApiClient } from '@donation-alerts/api'

export const USER_ID = 123
export const DONATION_CHANNEL = '$alerts:donation_123'
export const GOAL_CHANNEL = '$goals:goal_123'
export const POLL_CHANNEL = '$polls:poll_123'
export const SOCKET_TOKEN = 'socket-token'
export const SUBSCRIBE = 1
export const UNSUBSCRIBE = 2

interface SocketCommand {
	id: number
	method?: number
	params?: { channel?: string, token?: string }
}

export class TestSocket {
	public static readonly connections: TestSocket[] = []
	public static readonly CONNECTING = 0
	public static shouldOpen = true
	public readonly clientId: string
	public readonly commands: SocketCommand[] = []
	public readonly CONNECTING = TestSocket.CONNECTING
	public readonly OPEN = 1
	public onopen: (() => void) | null = null
	public onclose: ((event: { reason: string }) => void) | null = null
	public onerror: ((error: unknown) => void) | null = null
	public onmessage: ((event: { data: string }) => void) | null = null
	public readyState = TestSocket.CONNECTING
	public shouldConfirmSubscriptions = true

	constructor() {
		this.clientId = TestSocket.connections.length === 0
			? 'socket-client'
			: `socket-client-${TestSocket.connections.length + 1}`

		TestSocket.connections.push(this)

		queueMicrotask(() => {
			if (TestSocket.shouldOpen && !this.isClosed) {
				this.readyState = this.OPEN
				this.onopen?.()
			}
		})
	}

	public get isClosed(): boolean {
		return this.readyState === 3
	}

	public send(commands: string): void {
		for (const line of commands.split('\n')) {
			const command: SocketCommand = JSON.parse(line)
			this.commands.push(command)

			if (command.method !== SUBSCRIBE || this.shouldConfirmSubscriptions) {
				const result = command.method ? {} : { client: this.clientId }
				this.reply(command, { result })
			}
		}
	}

	public reply(command: SocketCommand, response: { result: object } | { error: { code: number, message: string } }): void {
		queueMicrotask(() => this._receive({ id: command.id, ...response }))
	}

	public publishDonation(id: number): void {
		this.publish(DONATION_CHANNEL, { id })
	}

	public publish(channel: string, data: object): void {
		this._receive({ result: { channel, data: { data } } })
	}

	public close(): void {
		this.disconnectFromServer('test socket closed', false)
	}

	public disconnectFromServer(reason: string, reconnect: boolean): void {
		if (this.isClosed)
			return

		this.readyState = 3
		queueMicrotask(() => this.onclose?.({ reason: JSON.stringify({ reason, reconnect }) }))
	}

	private _receive(frame: object): void {
		if (!this.isClosed)
			this.onmessage?.({ data: JSON.stringify(frame) })
	}
}

export function getSocketTokenResponse(): Response {
	return Response.json({ data: { socket_connection_token: SOCKET_TOKEN } })
}

export function getChannelTokenResponse(channels: string[] = [DONATION_CHANNEL]): Response {
	return Response.json({ channels: channels.map(channel => ({ channel, token: 'channel-token' })) })
}

export function createTestApiClient(): ApiClient {
	return new ApiClient({
		authProvider: {
			clientId: 'id',
			clientSecret: null,
			getScopesForUser: async () => [],
			getAccessTokenForUser: async () => ({
				userId: USER_ID,
				accessToken: 'access',
				refreshToken: '',
				expiresIn: 3600,
				obtainmentTimestamp: Date.now(),
			}),
		},
		rateLimiter: { run: async task => await task(), clear: async () => {} },
	})
}

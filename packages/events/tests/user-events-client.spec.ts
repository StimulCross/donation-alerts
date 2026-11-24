import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { UserEventsClient } from '../src/index.js'
import {
	createTestApiClient,
	DONATION_CHANNEL,
	getChannelTokenResponse,
	getSocketTokenResponse,
	GOAL_CHANNEL,
	SOCKET_TOKEN,
	SUBSCRIBE,
	TestSocket,
	UNSUBSCRIBE,
	USER_ID,
} from './event-test-fixtures.js'

interface ChannelAuthorization {
	client: string
	channels: string[]
}

function stubFetch(authorize: (data: ChannelAuthorization, signal: AbortSignal) => Response | Promise<Response>) {
	const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
		const request = new Request(input, init)
		const { pathname } = new URL(request.url)
		expect(request.headers.get('Authorization')).toBe('Bearer access')

		if (pathname === '/api/v1/user/oauth')
			return getSocketTokenResponse()

		expect(pathname).toBe('/api/v1/centrifuge/subscribe')
		const data: ChannelAuthorization = await request.json()

		return await authorize(data, request.signal)
	})

	vi.stubGlobal('fetch', fetch)

	return fetch
}

describe('UserEventsClient', () => {
	let client: UserEventsClient

	beforeEach(() => {
		vi.useFakeTimers()
		TestSocket.connections.length = 0
		TestSocket.shouldOpen = true
		vi.stubGlobal('WebSocket', TestSocket)
		stubFetch(({ channels }) => getChannelTokenResponse(channels))

		client = new UserEventsClient({
			user: { id: String(USER_ID) },
			apiClient: createTestApiClient(),
			loggerOptions: { minLevel: 'fatal' },
		})
	})

	afterEach(async () => {
		try {
			await client.disconnect(true)
		}
		finally {
			vi.unstubAllGlobals()
			vi.useRealTimers()
		}
	})

	it('should share concurrent connections and emit the updated state on connect and manual disconnect', async () => {
		const fetch = stubFetch(({ channels }) => getChannelTokenResponse(channels))
		const connected = vi.fn()
		const disconnected = vi.fn()
		client.onConnect(() => connected(client.clientId, client.isConnected))
		client.onDisconnect((reason, reconnect) => disconnected(reason, reconnect, client.clientId, client.isConnected))

		expect(client.userId).toBe(USER_ID)
		expect(client.clientId).toBeNull()
		expect(client.isConnected).toBe(false)

		await Promise.all([client.connect(), client.connect()])
		await client.connect()

		expect(fetch).toHaveBeenCalledTimes(1)
		expect(TestSocket.connections).toHaveLength(1)
		const [socket] = TestSocket.connections
		expect(socket.commands[0]?.params?.token).toBe(SOCKET_TOKEN)
		expect(connected).toHaveBeenCalledExactlyOnceWith(socket.clientId, true)

		await client.disconnect()
		expect(disconnected).toHaveBeenCalledExactlyOnceWith(expect.any(String), false, null, false)
		await client.disconnect()
		await vi.advanceTimersByTimeAsync(30_000)

		expect(socket.isClosed).toBe(true)
		expect(disconnected).toHaveBeenCalledExactlyOnceWith(expect.any(String), false, null, false)
		expect(TestSocket.connections).toHaveLength(1)
	})

	it('should propagate a socket token request failure and recover on the next connection attempt', async () => {
		const fetch = stubFetch(({ channels }) => getChannelTokenResponse(channels))
		fetch.mockResolvedValueOnce(new Response(null, { status: 503 }))
		const connected = vi.fn()
		client.onConnect(connected)

		await expect(client.connect()).rejects.toMatchObject({ status: 503 })
		expect(client.clientId).toBeNull()
		expect(client.isConnected).toBe(false)
		expect(TestSocket.connections).toHaveLength(0)
		expect(connected).not.toHaveBeenCalled()

		await client.connect()
		expect(client.isConnected).toBe(true)
		expect(fetch).toHaveBeenCalledTimes(2)
		expect(TestSocket.connections).toHaveLength(1)
		expect(connected).toHaveBeenCalledTimes(1)
	})

	it('should restore confirmed listeners and cancel pending authorization after a manual disconnect', async () => {
		const response = Promise.withResolvers<Response>()
		const authorizations = vi.fn(async ({ channels }: ChannelAuthorization, signal: AbortSignal) => {
			if (channels.includes(GOAL_CHANNEL))
				return await response.promise

			return getChannelTokenResponse(channels)
		})
		stubFetch(authorizations)
		const donation = vi.fn()
		const goal = vi.fn()
		const listener = await client.onDonation(donation)
		const pending = expect(client.onGoalUpdate(goal)).rejects.toMatchObject({ name: 'AbortError' })
		await vi.advanceTimersByTimeAsync(0)
		expect(authorizations).toHaveBeenCalledTimes(2)
		const [, signal] = authorizations.mock.calls[1]

		await client.disconnect()

		await pending
		expect(signal.aborted).toBe(true)
		expect(TestSocket.connections[0].isClosed).toBe(true)
		expect(client.clientId).toBeNull()

		await client.connect()
		const restored = TestSocket.connections[1]
		response.resolve(getChannelTokenResponse([GOAL_CHANNEL]))
		await vi.advanceTimersByTimeAsync(0)

		const requests = authorizations.mock.calls.map(([data]) => data)

		expect(requests).toEqual([
			{ client: TestSocket.connections[0].clientId, channels: [DONATION_CHANNEL] },
			{ client: TestSocket.connections[0].clientId, channels: [GOAL_CHANNEL] },
			{ client: restored.clientId, channels: [DONATION_CHANNEL] },
		])

		expect(restored.commands.filter(command => command.method === SUBSCRIBE))
			.toMatchObject([{ params: { channel: DONATION_CHANNEL } }])

		restored.publish(GOAL_CHANNEL, { id: 1 })
		restored.publishDonation(2)
		await vi.advanceTimersByTimeAsync(0)
		expect(goal).not.toHaveBeenCalled()
		expect(donation).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 2 }))

		await listener.remove()
		expect(restored.isClosed).toBe(true)
	})

	it.each([
		['connect(false)', async (events: UserEventsClient) => {
			await events.disconnect()
			await events.connect(false)
		}],
		['disconnect(true)', async (events: UserEventsClient) => {
			await events.disconnect(true)
			await events.connect()
		}],
		['reconnect(true)', async (events: UserEventsClient) => await events.reconnect(true)],
	] as const)('should discard previous listeners through %s and allow a new listener on the same channel', async (_, restart) => {
		const authorize = vi.fn(({ channels }: ChannelAuthorization) => getChannelTokenResponse(channels))
		stubFetch(authorize)
		const oldCallback = vi.fn()
		const oldListener = await client.onDonation(oldCallback)

		await restart(client)
		await vi.advanceTimersByTimeAsync(0)
		const socket = TestSocket.connections[1]

		expect(TestSocket.connections[0].isClosed).toBe(true)
		expect(client.clientId).toBe(socket.clientId)
		expect(authorize).toHaveBeenCalledTimes(1)

		const newCallback = vi.fn()
		const newListener = await client.onDonation(newCallback)
		await client.removeEventsListener(oldListener)
		socket.publishDonation(3)
		await vi.advanceTimersByTimeAsync(0)

		expect(newCallback).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 3 }))
		expect(oldCallback).not.toHaveBeenCalled()
		expect(newListener).toMatchObject({ userId: USER_ID, channelName: '$alerts:donation', channel: DONATION_CHANNEL })

		await client.removeEventsListener(newListener)

		expect(socket.commands).toContainEqual(expect.objectContaining({
			method: UNSUBSCRIBE,
			params: { channel: DONATION_CHANNEL },
		}))

		expect(socket.isClosed).toBe(true)
	})

	it('should reconnect automatically when instructed by the server and restore subscriptions on the new client ID', async () => {
		const authorize = vi.fn(({ channels }: ChannelAuthorization) => getChannelTokenResponse(channels))
		stubFetch(authorize)
		const connected = vi.fn()
		const disconnected = vi.fn()
		const donation = vi.fn()
		client.onConnect(() => connected(client.clientId))
		client.onDisconnect((reason, reconnect) => disconnected(reason, reconnect, client.clientId))
		await client.onDonation(donation)
		const [socket] = TestSocket.connections

		socket.disconnectFromServer('transport interrupted', true)
		await vi.advanceTimersByTimeAsync(1000)

		expect(disconnected).toHaveBeenCalledExactlyOnceWith('transport interrupted', true, null)
		expect(TestSocket.connections).toHaveLength(2)
		const restored = TestSocket.connections[1]
		expect(connected.mock.calls).toEqual([[socket.clientId], [restored.clientId]])

		expect(authorize.mock.calls.map(([data]) => data)).toEqual([
			{ client: socket.clientId, channels: [DONATION_CHANNEL] },
			{ client: restored.clientId, channels: [DONATION_CHANNEL] },
		])

		restored.publishDonation(4)
		await vi.advanceTimersByTimeAsync(0)
		expect(donation).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 4 }))
	})

	it('should keep the automatic connection when it reconnects during a socket token request', async () => {
		const fetch = stubFetch(({ channels }) => getChannelTokenResponse(channels))
		await client.connect()
		const token = Promise.withResolvers<Response>()
		fetch.mockImplementationOnce(async () => await token.promise)
		const [original] = TestSocket.connections
		let connecting: Promise<void> | undefined

		client.onDisconnect((_, reconnect) => {
			if (reconnect)
				connecting = client.connect()
		})

		original.disconnectFromServer('transport interrupted', true)
		await vi.advanceTimersByTimeAsync(1000)
		expect.assert(connecting)
		const [, restored] = TestSocket.connections
		expect(client.clientId).toBe(restored.clientId)

		const connected = vi.fn()
		const failed = vi.fn()
		const completed = connecting.then(connected, failed)
		token.resolve(getSocketTokenResponse())
		await vi.advanceTimersByTimeAsync(10_000)
		await completed

		expect(connected).toHaveBeenCalledTimes(1)
		expect(failed).not.toHaveBeenCalled()
		expect(restored.isClosed).toBe(false)
		expect(client.clientId).toBe(restored.clientId)
	})

	it('should restore a retained channel and confirm a new listener through onDonation after disconnect', async () => {
		const authorization = Promise.withResolvers<Response>()
		const original = vi.fn()
		await client.onDonation(original)
		await client.disconnect()
		stubFetch(async () => await authorization.promise)

		const donation = vi.fn()
		const registering = client.onDonation(donation)
		const confirmed = vi.fn()
		void registering.then(confirmed, () => {})
		await vi.advanceTimersByTimeAsync(0)
		const [, restored] = TestSocket.connections
		restored.shouldConfirmSubscriptions = false
		authorization.resolve(getChannelTokenResponse())
		await vi.advanceTimersByTimeAsync(0)

		const subscriptions = restored.commands.filter(command => command.method === SUBSCRIBE)
		expect(subscriptions).toMatchObject([{ params: { channel: DONATION_CHANNEL } }])
		expect(confirmed).not.toHaveBeenCalled()
		restored.reply(subscriptions[0], { result: {} })
		await registering
		restored.publishDonation(10)
		await vi.advanceTimersByTimeAsync(0)
		expect(original).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 10 }))
		expect(donation).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 10 }))
	})

	it('should report an authorization error for a retained channel even after the error event has fired', async () => {
		await client.onDonation(vi.fn())
		await client.disconnect()
		stubFetch(() => new Response(null, { status: 503 }))
		await client.connect()
		await vi.advanceTimersByTimeAsync(0)

		await expect(client.onDonation(vi.fn())).rejects.toThrow(
			`Could not subscribe to ${DONATION_CHANNEL}: authorization request failed`,
		)

		expect(client.isConnected).toBe(true)
	})

	it('should keep the new subscription when an old registration is cancelled by reconnect', async () => {
		const authorization = Promise.withResolvers<Response>()
		const authorize = vi.fn(async ({ channels }: ChannelAuthorization) => getChannelTokenResponse(channels))
			.mockImplementationOnce(async () => await authorization.promise)
		stubFetch(authorize)
		const cancelledCallback = vi.fn()
		const cancelled = expect(client.onDonation(cancelledCallback)).rejects.toMatchObject({ name: 'AbortError' })
		await vi.advanceTimersByTimeAsync(0)
		expect(authorize).toHaveBeenCalledTimes(1)

		await client.reconnect()
		const donation = vi.fn()
		await client.onDonation(donation)
		await cancelled
		authorization.resolve(getChannelTokenResponse())
		const [original, restored] = TestSocket.connections
		restored.publishDonation(11)
		await vi.advanceTimersByTimeAsync(0)

		expect(original.isClosed).toBe(true)
		expect(client.clientId).toBe(restored.clientId)
		expect(cancelledCallback).not.toHaveBeenCalled()
		expect(donation).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 11 }))
	})

	it('should stay disconnected when the server declines reconnection', async () => {
		const disconnected = vi.fn()
		client.onDisconnect(disconnected)
		await client.connect()

		TestSocket.connections[0].disconnectFromServer('session ended', false)
		await vi.advanceTimersByTimeAsync(30_000)

		expect(disconnected).toHaveBeenCalledExactlyOnceWith('session ended', false)
		expect(client.clientId).toBeNull()
		expect(client.isConnected).toBe(false)
		expect(TestSocket.connections).toHaveLength(1)
	})

	it('should await the WebSocket subscription acknowledgement and map donations for each listener', async () => {
		await client.connect()
		const [socket] = TestSocket.connections
		socket.shouldConfirmSubscriptions = false
		const confirmed = vi.fn()
		const donation = vi.fn()
		const throwing = vi.fn(async () => {
			throw new Error('consumer failed')
		})
		// eslint-disable-next-line ts/no-misused-promises -- Exercise a JavaScript listener that returns a rejected promise.
		const first = client.onDonation(throwing)
		const second = client.onDonation(event => donation(event.toJSON()))
		const listeners = Promise.all([first, second])
		void listeners.then(confirmed, () => {})

		await vi.advanceTimersByTimeAsync(0)

		const subscriptions = socket.commands.filter(command => command.method === SUBSCRIBE)
		expect(subscriptions).toMatchObject([{ params: { channel: DONATION_CHANNEL, token: 'channel-token' } }])
		expect(confirmed).not.toHaveBeenCalled()

		socket.reply(subscriptions[0], { result: {} })
		const [firstListener, secondListener] = await listeners
		expect(confirmed).toHaveBeenCalledTimes(1)

		socket.publish(DONATION_CHANNEL, {
			id: 5,
			name: 'Donations',
			username: 'Donor',
			message_type: 'text',
			message: 'Thanks!',
			amount: 15,
			currency: 'USD',
			is_shown: 1,
			created_at: '2025-01-02T03:04:05Z',
			shown_at: '2025-01-02T03:05:06Z',
		})

		await vi.advanceTimersByTimeAsync(0)

		expect(throwing).toHaveBeenCalledTimes(1)

		expect(donation).toHaveBeenCalledExactlyOnceWith({
			id: 5,
			name: 'Donations',
			username: 'Donor',
			messageType: 'text',
			message: 'Thanks!',
			amount: 15,
			currency: 'USD',
			isShown: true,
			creationDate: new Date('2025-01-02T03:04:05Z'),
			showDate: new Date('2025-01-02T03:05:06Z'),
		})

		await firstListener.remove()
		expect(socket.commands.some(command => command.method === UNSUBSCRIBE)).toBe(false)
		await secondListener.remove()

		expect(socket.commands.filter(command => command.method === UNSUBSCRIBE))
			.toMatchObject([{ params: { channel: DONATION_CHANNEL } }])

		expect(socket.isClosed).toBe(true)
	})

	it('should reject failed channel authorization without waiting for the subscription timeout', async () => {
		stubFetch(() => new Response(null, { status: 503 }))
		const rejected = expect(client.onDonation(vi.fn())).rejects.toThrow(
			`Could not subscribe to ${DONATION_CHANNEL}: authorization request failed`,
		)
		await vi.advanceTimersByTimeAsync(0)
		await rejected
		expect(client.isConnected).toBe(false)
		expect(vi.getTimerCount()).toBe(0)
	})

	it('should not report authorization failure when the successful Centrifuge callback throws', async () => {
		await client.connect()
		const [socket] = TestSocket.connections
		const send = socket.send.bind(socket)

		vi.spyOn(socket, 'send').mockImplementationOnce(commands => {
			send(commands)
			throw new Error('Centrifuge transport callback failed')
		})

		await expect(client.onDonation(vi.fn())).resolves.toMatchObject({ channel: DONATION_CHANNEL })
	})

	it('should close an unopened socket and cancel connection timers on disconnect or timeout', async () => {
		TestSocket.shouldOpen = false
		const abandoned = expect(client.onDonation(vi.fn())).rejects.toMatchObject({ name: 'AbortError' })
		await vi.advanceTimersByTimeAsync(0)
		const [first] = TestSocket.connections
		expect(first.readyState).toBe(TestSocket.CONNECTING)

		await client.disconnect()
		await abandoned
		expect(first.isClosed).toBe(true)
		expect(first.onerror).toBeNull()
		expect(vi.getTimerCount()).toBe(0)

		const timedOut = expect(client.connect()).rejects.toThrow('Could not connect to Centrifugo server')
		await vi.advanceTimersByTimeAsync(10_000)
		await timedOut
		const [, second] = TestSocket.connections
		expect(second.isClosed).toBe(true)
		expect(second.onerror).toBeNull()
		expect(vi.getTimerCount()).toBe(0)
	})

	it('should report a missing global WebSocket when constructing the client', () => {
		vi.stubGlobal('WebSocket', undefined)

		expect(() => new UserEventsClient({ user: USER_ID, apiClient: createTestApiClient() }))
			.toThrow('UserEventsClient requires a global WebSocket implementation')
	})

	it('should reject a WebSocket subscription error and allow a retry without removing other listeners', async () => {
		const goal = vi.fn()
		await client.onGoalUpdate(goal)
		const [socket] = TestSocket.connections
		socket.shouldConfirmSubscriptions = false
		const rejected = expect(client.onDonation(vi.fn())).rejects.toThrow('channel rejected')
		await vi.advanceTimersByTimeAsync(0)
		const subscribe = socket.commands.find(command => command.method === SUBSCRIBE && command.params?.channel === DONATION_CHANNEL)
		expect.assert(subscribe)

		socket.reply(subscribe, { error: { code: 103, message: 'channel rejected' } })

		await rejected
		expect(client.isConnected).toBe(true)
		expect(socket.isClosed).toBe(false)
		socket.shouldConfirmSubscriptions = true
		const donation = vi.fn()
		await client.onDonation(donation)
		socket.publish(GOAL_CHANNEL, { id: 6 })
		socket.publishDonation(7)
		await vi.advanceTimersByTimeAsync(0)

		expect(goal).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 6 }))
		expect(donation).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 7 }))
		expect(TestSocket.connections).toHaveLength(1)
	})

	it('should time out stalled authorization without disrupting another active channel', async () => {
		const response = Promise.withResolvers<Response>()

		stubFetch(async ({ channels }) => {
			return channels.includes(DONATION_CHANNEL) ? await response.promise : getChannelTokenResponse(channels)
		})

		const goal = vi.fn()
		const donation = vi.fn()
		await client.onGoalUpdate(goal)
		const [socket] = TestSocket.connections

		const pending = expect(client.onDonation(donation)).rejects.toThrow(`Could not subscribe to ${DONATION_CHANNEL}: timed out`)
		await vi.advanceTimersByTimeAsync(40_000)
		await pending
		response.resolve(getChannelTokenResponse())
		await vi.advanceTimersByTimeAsync(0)

		expect(client.isConnected).toBe(true)

		expect(socket.commands.filter(command => command.method === SUBSCRIBE))
			.toMatchObject([{ params: { channel: GOAL_CHANNEL } }])

		socket.publishDonation(8)
		socket.publish(GOAL_CHANNEL, { id: 9 })
		await vi.advanceTimersByTimeAsync(0)
		expect(donation).not.toHaveBeenCalled()
		expect(goal).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 9 }))
	})
})

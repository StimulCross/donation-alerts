import type { ChannelSubscription, ListenerHandle } from '../src/index.js'
import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from 'vitest'
import { ClientDisposedError, EventsClient, UserAlreadyRegisteredError, UserNotRegisteredError } from '../src/index.js'
import {
	createTestApiClient,
	DONATION_CHANNEL,
	getChannelTokenResponse,
	getSocketTokenResponse,
	GOAL_CHANNEL,
	POLL_CHANNEL,
	TestSocket,
	USER_ID,
} from './event-test-fixtures.js'

describe('EventsClient subscriptions', () => {
	let events: EventsClient

	beforeEach(() => {
		TestSocket.connections.length = 0
		TestSocket.shouldOpen = true
		vi.stubGlobal('WebSocket', TestSocket)

		vi.stubGlobal('fetch', () => {
			throw new Error('Unexpected HTTP request')
		})

		events = new EventsClient({
			loggerOptions: { minLevel: 'fatal' },
			apiClient: createTestApiClient(),
		})
	})

	afterEach(async () => {
		await events.removeAllUsers()
		vi.unstubAllGlobals()
		vi.useRealTimers()
	})

	it('should reject duplicate registrations and require registration again after removal', async () => {
		const original = events.addUser(USER_ID)
		const user = { id: String(USER_ID) }

		expect(() => events.addUser(user)).toThrow(UserAlreadyRegisteredError)
		expect(events.getUserClient(user)).toBe(original)

		await events.removeUser(user)

		expect(events.hasUser(user)).toBe(false)
		expect(events.getUserClient(user)).toBeUndefined()
		expect(() => events.requireUserClient(user)).toThrow(UserNotRegisteredError)
		expect(events.addUser(user)).not.toBe(original)
		expect(TestSocket.connections).toHaveLength(0)
	})

	it('should register a user on first subscription and forward their connection event', async () => {
		vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
			const request = new Request(input, init)

			return request.url.endsWith('/user/oauth') ? getSocketTokenResponse() : getChannelTokenResponse()
		})

		const connected = vi.fn()
		events.on('connect', connected)
		const user = { id: String(USER_ID) }
		expect(events.hasUser(user)).toBe(false)

		const subscription = await events.subscribe(user, 'donation', vi.fn())

		expect(subscription.userId).toBe(USER_ID)
		expect(subscription.isSubscribed).toBe(true)
		expect(events.requireUserClient(USER_ID).isConnected).toBe(true)
		expect(connected).toHaveBeenCalledExactlyOnceWith(USER_ID)

		await subscription.unsubscribe()
		expect(events.hasUser(user)).toBe(true)
	})

	it('should forward connection events and clear the removed user client listeners', async () => {
		vi.stubGlobal('fetch', () => getSocketTokenResponse())
		const client = events.addUser(USER_ID)
		const connected = vi.fn()
		const disconnected = vi.fn()
		const userConnected = vi.fn()
		const userDisconnected = vi.fn()
		const removedUserListener = vi.fn()

		events.on('connect', () => {
			throw new Error('connection listener failed')
		})

		const connectHandle: ListenerHandle = events.on('connect', connected)
		events.on('disconnect', disconnected)
		client.on('connect', userConnected)
		client.on('disconnect', userDisconnected)
		const userRegistration: ListenerHandle = client.on('disconnect', removedUserListener)

		try {
			await client.connect()
			expect(connected).toHaveBeenCalledExactlyOnceWith(USER_ID)
			expect(userConnected).toHaveBeenCalledExactlyOnceWith()

			userRegistration.remove()
			await events.removeUser(USER_ID)
			expect(disconnected).toHaveBeenCalledExactlyOnceWith(USER_ID, expect.any(String), false)
			expect(userDisconnected).toHaveBeenCalledExactlyOnceWith(expect.any(String), false)
			expect(removedUserListener).not.toHaveBeenCalled()

			expect(client.isDisposed).toBe(true)
			await expect(client.connect()).rejects.toThrow(ClientDisposedError)
			await expect(client.reconnect()).rejects.toThrow(ClientDisposedError)
			await expect(client.subscribe('donation', vi.fn())).rejects.toThrow(ClientDisposedError)
			expect(() => client.on('connect', vi.fn())).toThrow(ClientDisposedError)
			await client.disconnect()
			expect(connected).toHaveBeenCalledTimes(1)
			expect(disconnected).toHaveBeenCalledTimes(1)
			expect(userConnected).toHaveBeenCalledTimes(1)
			expect(userDisconnected).toHaveBeenCalledTimes(1)

			connectHandle.remove()
			await events.addUser(USER_ID).connect()
			expect(connected).toHaveBeenCalledTimes(1)
		}
		finally {
			await client.dispose()
		}
	})

	it('should unregister directly disposed clients and dispose all remaining users', async () => {
		vi.stubGlobal('fetch', () => getSocketTokenResponse())
		const original = events.addUser(USER_ID)
		await original.dispose()
		expect(events.hasUser(USER_ID)).toBe(false)
		expect(await events.removeUser(USER_ID)).toBe(false)

		const replacement = events.addUser(USER_ID)
		const other = events.addUser(USER_ID + 1)
		await Promise.all([replacement.connect(), other.connect()])
		await original.dispose()
		expect([...events.clients()]).toEqual([replacement, other])

		await events.removeAllUsers()
		expect([...events.clients()]).toEqual([])
		expect(replacement.isDisposed).toBe(true)
		expect(other.isDisposed).toBe(true)
		expect(TestSocket.connections.every(socket => socket.isClosed)).toBe(true)
	})

	it('should cancel a subscription when the user is removed while the socket token request is pending', async () => {
		const requestStarted = Promise.withResolvers<undefined>()
		const response = Promise.withResolvers<Response>()

		vi.stubGlobal('fetch', async () => {
			requestStarted.resolve(undefined)

			return await response.promise
		})

		const listener = events.subscribe(USER_ID, 'donation', vi.fn())
		const result = expect(listener).rejects.toMatchObject({ name: 'ConnectionError' })
		await requestStarted.promise
		await events.removeUser(USER_ID)

		await result
		response.resolve(getSocketTokenResponse())
		expect(events.hasUser(USER_ID)).toBe(false)
		expect(TestSocket.connections).toHaveLength(0)
	})

	it('should close a socket that is still connecting when the user is removed', async () => {
		TestSocket.shouldOpen = false
		vi.stubGlobal('fetch', () => getSocketTokenResponse())
		const listener = events.subscribe(USER_ID, 'donation', vi.fn())
		const result = expect(listener).rejects.toMatchObject({ name: 'ConnectionError' })

		await vi.waitFor(() => expect(TestSocket.connections).toHaveLength(1))
		await events.removeUser(USER_ID)

		await result
		expect(TestSocket.connections[0].isClosed).toBe(true)
	})

	it('should close the pending socket when the connection times out', async () => {
		vi.useFakeTimers()
		TestSocket.shouldOpen = false
		vi.stubGlobal('fetch', () => getSocketTokenResponse())
		const listener = events.subscribe(USER_ID, 'donation', vi.fn())
		const result = expect(listener).rejects.toThrow('Could not connect')

		await vi.advanceTimersByTimeAsync(10_000)

		await result
		expect(TestSocket.connections).toHaveLength(1)
		expect(TestSocket.connections[0].isClosed).toBe(true)
	})

	it('should cancel channel authorization and close the connection when a user is removed', async () => {
		const requestStarted = Promise.withResolvers<AbortSignal>()
		const response = Promise.withResolvers<Response>()

		vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
			const request = new Request(input, init)

			if (request.url.endsWith('/user/oauth'))
				return getSocketTokenResponse()

			requestStarted.resolve(request.signal)

			return await response.promise
		})

		const listener = events.subscribe(USER_ID, 'donation', vi.fn())
		const result = expect(listener).rejects.toMatchObject({ name: 'ConnectionError' })
		const signal = await requestStarted.promise

		await events.removeUser(USER_ID)
		response.resolve(getChannelTokenResponse())

		await result
		expect(signal.aborted).toBe(true)
		expect(TestSocket.connections[0].isClosed).toBe(true)
	})

	it('should reject a denied subscription and allow the caller to try again', async () => {
		let isAuthorized = false

		vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
			const request = new Request(input, init)

			if (request.url.endsWith('/user/oauth'))
				return getSocketTokenResponse()

			expect(request.url).toMatch(/\/centrifuge\/subscribe$/u)

			return isAuthorized ? getChannelTokenResponse() : new Response(null, { status: 403 })
		})

		await expect(events.subscribe(USER_ID, 'donation', vi.fn())).rejects.toThrow('authorization request failed')
		const client = events.requireUserClient(USER_ID)
		expect(client.isConnected).toBe(false)
		expect(TestSocket.connections[0].isClosed).toBe(true)

		isAuthorized = true
		const listener = await events.subscribe(USER_ID, 'donation', vi.fn())
		expectTypeOf(listener).toEqualTypeOf<ChannelSubscription<'donation'>>()
		expect(listener.channel).toBe(DONATION_CHANNEL)
		expect(events.requireUserClient(USER_ID)).toBe(client)
		expect(client.isConnected).toBe(true)
	})

	it('should share a connection and remove handlers independently, including across reconnection', async () => {
		const authorize = vi.fn(() => getChannelTokenResponse())

		vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
			const request = new Request(input, init)

			return request.url.endsWith('/user/oauth') ? getSocketTokenResponse() : authorize()
		})

		const firstCallback = vi.fn()
		const secondCallback = vi.fn()

		const [first, second] = await Promise.all([
			events.subscribe(USER_ID, 'donation', firstCallback),
			events.subscribe(USER_ID, 'donation', secondCallback),
		])

		expect(TestSocket.connections).toHaveLength(1)
		expect(authorize).toHaveBeenCalledTimes(1)
		const [socket] = TestSocket.connections
		socket.publishDonation(100)

		await vi.waitFor(() => {
			expect(firstCallback).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 100 }))
			expect(secondCallback).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 100 }))
		})

		await first.unsubscribe()
		await first.unsubscribe()
		expect(socket.isClosed).toBe(false)
		socket.publishDonation(101)
		await vi.waitFor(() => expect(secondCallback).toHaveBeenLastCalledWith(expect.objectContaining({ id: 101 })))
		expect(firstCallback).toHaveBeenCalledTimes(1)

		const client = events.requireUserClient(USER_ID)
		await client.reconnect()
		await vi.waitFor(() => expect(authorize).toHaveBeenCalledTimes(2))
		const restored = TestSocket.connections[1]
		restored.publishDonation(102)
		await vi.waitFor(() => expect(secondCallback).toHaveBeenLastCalledWith(expect.objectContaining({ id: 102 })))
		expect(firstCallback).toHaveBeenCalledTimes(1)

		await second.unsubscribe()
		expect(restored.isClosed).toBe(true)
		expect(client.isConnected).toBe(false)
	})

	it('should dispatch goal and poll updates only to their listeners and map the event payloads', async () => {
		vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
			const request = new Request(input, init)

			if (request.url.endsWith('/user/oauth'))
				return getSocketTokenResponse()

			expect(request.url).toMatch(/\/centrifuge\/subscribe$/u)
			const body: { client: string, channels: string[] } = await request.json()
			expect(body.client).toBe('socket-client')
			expect(body.channels.every(channel => channel === GOAL_CHANNEL || channel === POLL_CHANNEL)).toBe(true)

			return Response.json({ channels: body.channels.map(channel => ({ channel, token: 'channel-token' })) })
		})

		const goal = vi.fn()
		const poll = vi.fn()
		const [goalListener, pollListener] = await Promise.all([
			events.subscribe(USER_ID, 'goal-update', event => goal(event.toJSON())),
			events.subscribe(USER_ID, 'poll-update', event => poll(event.toJSON())),
		])
		const [socket] = TestSocket.connections
		expect(goalListener.event).toBe('goal-update')
		expect(goalListener.channel).toBe(GOAL_CHANNEL)
		expect(pollListener.event).toBe('poll-update')
		expect(pollListener.channel).toBe(POLL_CHANNEL)

		socket.publish(GOAL_CHANNEL, {
			id: 6,
			is_active: 1,
			title: 'Goal',
			currency: 'USD',
			start_amount: 10,
			raised_amount: 20,
			goal_amount: 50,
			started_at: '2025-01-02T03:04:05Z',
			expires_at: null,
		})

		socket.publish(POLL_CHANNEL, {
			id: 7,
			is_active: 0,
			title: 'Poll',
			allow_user_options: 1,
			type: 'sum',
			options: [{ id: 8, title: 'First', amount_value: 12, amount_percent: 100, is_winner: 1 }],
		})

		await vi.waitFor(() => {
			expect(goal).toHaveBeenCalledExactlyOnceWith({
				id: 6,
				isActive: true,
				title: 'Goal',
				currency: 'USD',
				startAmount: 10,
				raisedAmount: 20,
				goalAmount: 50,
				startDate: new Date('2025-01-02T03:04:05Z'),
				expiryDate: null,
			})

			expect(poll).toHaveBeenCalledExactlyOnceWith({
				id: 7,
				isActive: false,
				title: 'Poll',
				allowUserOptions: true,
				type: 'sum',
				options: [{ id: 8, title: 'First', amountValue: 12, amountPercent: 100, isWinner: true }],
			})
		})

		await goalListener.unsubscribe()
		expect(socket.isClosed).toBe(false)
		await pollListener.unsubscribe()
		expect(socket.isClosed).toBe(true)
	})
})

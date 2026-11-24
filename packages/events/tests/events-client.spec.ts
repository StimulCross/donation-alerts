import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EventsClient } from '../src/index.js'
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
			logger: { minLevel: 'fatal' },
			apiClient: createTestApiClient(),
		})

		events.addUser(USER_ID)
	})

	afterEach(async () => {
		await events.removeUser(USER_ID)
		vi.unstubAllGlobals()
		vi.useRealTimers()
	})

	it('should reject duplicate registrations and require registration again after removal', async () => {
		const original = events.getUserClient(USER_ID)
		const user = { id: String(USER_ID) }

		expect(() => events.addUser(user)).toThrow('already registered')
		expect(events.getUserClient(user)).toBe(original)

		await events.removeUser(user)

		expect(events.hasUser(user)).toBe(false)
		await expect(events.onDonation(user, vi.fn())).rejects.toThrow('is not registered')
		expect(events.addUser(user)).not.toBe(original)
		expect(TestSocket.connections).toHaveLength(0)
	})

	it('should cancel a subscription when the user is removed while the socket token request is pending', async () => {
		const requestStarted = Promise.withResolvers<undefined>()
		const response = Promise.withResolvers<Response>()

		vi.stubGlobal('fetch', async () => {
			requestStarted.resolve(undefined)

			return await response.promise
		})

		const listener = events.onDonation(USER_ID, vi.fn())
		const result = expect(listener).rejects.toMatchObject({ name: 'AbortError' })
		await requestStarted.promise
		await events.removeUser(USER_ID)
		response.resolve(getSocketTokenResponse())

		await result
		expect(events.hasUser(USER_ID)).toBe(false)
		expect(TestSocket.connections).toHaveLength(0)
	})

	it('should close a socket that is still connecting when the user is removed', async () => {
		TestSocket.shouldOpen = false
		vi.stubGlobal('fetch', () => getSocketTokenResponse())
		const listener = events.onDonation(USER_ID, vi.fn())
		const result = expect(listener).rejects.toMatchObject({ name: 'AbortError' })

		await vi.waitFor(() => expect(TestSocket.connections).toHaveLength(1))
		await events.removeUser(USER_ID)

		await result
		expect(TestSocket.connections[0].isClosed).toBe(true)
	})

	it('should close the pending socket when the connection times out', async () => {
		vi.useFakeTimers()
		TestSocket.shouldOpen = false
		vi.stubGlobal('fetch', () => getSocketTokenResponse())
		const listener = events.onDonation(USER_ID, vi.fn())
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

		const listener = events.onDonation(USER_ID, vi.fn())
		const result = expect(listener).rejects.toMatchObject({ name: 'AbortError' })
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

		await expect(events.onDonation(USER_ID, vi.fn())).rejects.toThrow('authorization request failed')
		expect(events.getUserClient(USER_ID).isConnected).toBe(false)
		expect(TestSocket.connections[0].isClosed).toBe(true)

		isAuthorized = true
		const listener = await events.onDonation(USER_ID, vi.fn())
		expect(listener.channel).toBe(DONATION_CHANNEL)
		expect(events.getUserClient(USER_ID).isConnected).toBe(true)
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
			events.onDonation(USER_ID, firstCallback),
			events.onDonation(USER_ID, secondCallback),
		])

		expect(TestSocket.connections).toHaveLength(1)
		expect(authorize).toHaveBeenCalledTimes(1)
		const [socket] = TestSocket.connections
		socket.publishDonation(100)

		await vi.waitFor(() => {
			expect(firstCallback).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 100 }))
			expect(secondCallback).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 100 }))
		})

		await first.remove()
		await first.remove()
		expect(socket.isClosed).toBe(false)
		socket.publishDonation(101)
		await vi.waitFor(() => expect(secondCallback).toHaveBeenLastCalledWith(expect.objectContaining({ id: 101 })))
		expect(firstCallback).toHaveBeenCalledTimes(1)

		const client = events.getUserClient(USER_ID)
		await client.reconnect()
		await vi.waitFor(() => expect(authorize).toHaveBeenCalledTimes(2))
		const restored = TestSocket.connections[1]
		restored.publishDonation(102)
		await vi.waitFor(() => expect(secondCallback).toHaveBeenLastCalledWith(expect.objectContaining({ id: 102 })))
		expect(firstCallback).toHaveBeenCalledTimes(1)

		await second.remove()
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
			events.onGoalUpdate(USER_ID, event => goal(event.toJSON())),
			events.onPollUpdate(USER_ID, event => poll(event.toJSON())),
		])
		const [socket] = TestSocket.connections
		expect(goalListener.channel).toBe(GOAL_CHANNEL)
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

		await goalListener.remove()
		expect(socket.isClosed).toBe(false)
		await pollListener.remove()
		expect(socket.isClosed).toBe(true)
	})
})

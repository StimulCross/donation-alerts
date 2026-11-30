import type { Listener, ListenerHandle } from '../src/index.js'
import type { EventMap } from '../src/utils/emitter.js'
import { describe, expect, expectTypeOf, it, vi } from 'vitest'
import { Emitter } from '../src/utils/emitter.js'

function createEmitter<TEvents extends EventMap<TEvents> = { event: [] }>() {
	const onError = vi.fn<(error: unknown) => void>()
	const emitter = new Emitter<TEvents>({ onError })

	return { emitter, onError }
}

describe('Emitter', () => {
	describe('registrations', () => {
		it('should start without listeners and emit safely', () => {
			const { emitter, onError } = createEmitter()

			expect(emitter.listenerCount('event')).toBe(0)
			expect(() => emitter.emit('event')).not.toThrow()
			expect(onError).not.toHaveBeenCalled()
		})

		it('should register and remove listeners independently', () => {
			const { emitter } = createEmitter()
			const first = vi.fn()
			const second = vi.fn()
			const firstRegistration = emitter.on('event', first)
			const secondRegistration = emitter.on('event', second)

			expect(firstRegistration).toBeTypeOf('object')
			expect(emitter.listenerCount('event')).toBe(2)
			firstRegistration.remove()
			expect(emitter.listenerCount('event')).toBe(1)
			emitter.emit('event')
			expect(first).not.toHaveBeenCalled()
			expect(second).toHaveBeenCalledTimes(1)
			secondRegistration.remove()
			expect(emitter.listenerCount('event')).toBe(0)
		})

		it('should treat repeated registrations of the same callback independently', () => {
			const { emitter } = createEmitter()
			const listener = vi.fn()
			const first = emitter.on('event', listener)
			const second = emitter.on('event', listener)

			expect(emitter.listenerCount('event')).toBe(2)
			emitter.emit('event')
			expect(listener).toHaveBeenCalledTimes(2)
			first.remove()
			expect(emitter.listenerCount('event')).toBe(1)
			emitter.emit('event')
			expect(listener).toHaveBeenCalledTimes(3)
			second.remove()
			expect(emitter.listenerCount('event')).toBe(0)
		})

		it('should not let a removed registration affect a later registration', () => {
			const { emitter } = createEmitter()
			const listener = vi.fn()
			const previous = emitter.on('event', listener)
			previous.remove()
			const current = emitter.on('event', listener)

			previous.remove()
			expect(emitter.listenerCount('event')).toBe(1)
			emitter.emit('event')
			expect(listener).toHaveBeenCalledTimes(1)
			current.remove()
			expect(emitter.listenerCount('event')).toBe(0)
		})

		it('should allow repeated removal without affecting other listeners', () => {
			const { emitter } = createEmitter()
			const listener = vi.fn()
			const registration = emitter.on('event', vi.fn())
			emitter.on('event', listener)

			registration.remove()
			registration.remove()
			expect(emitter.listenerCount('event')).toBe(1)
			emitter.emit('event')
			expect(listener).toHaveBeenCalledTimes(1)
		})

		it.each([null, undefined, 42, 'listener', {}])('should reject non-function listeners (%s)', value => {
			const { emitter, onError } = createEmitter()

			// Deliberately bypass the static contract to exercise runtime validation.
			expect(() => Reflect.apply(emitter.on, emitter, ['event', value])).toThrow(TypeError)
			expect(emitter.listenerCount('event')).toBe(0)
			expect(onError).not.toHaveBeenCalled()
		})

		it('should keep registrations isolated between emitters', () => {
			const { emitter: first } = createEmitter()
			const { emitter: second } = createEmitter()
			const listener = vi.fn()
			const registration = first.on('event', listener)
			second.on('event', listener)

			registration.remove()
			first.clear()
			first.emit('event')
			expect(listener).not.toHaveBeenCalled()
			second.emit('event')
			expect(listener).toHaveBeenCalledTimes(1)
			expect(second.listenerCount('event')).toBe(1)
		})
	})

	describe('off', () => {
		it('should remove only the most recent matching registration', () => {
			const { emitter } = createEmitter()
			const calls: string[] = []
			const listener = vi.fn(() => {
				calls.push('listener')
			})

			const first = emitter.on('event', listener)

			emitter.on('event', () => {
				calls.push('other')
			})

			const last = emitter.on('event', listener)

			expect(emitter.off('event', listener)).toBeUndefined()
			expect(emitter.listenerCount('event')).toBe(2)
			last.remove()
			emitter.emit('event')
			expect(calls).toEqual(['listener', 'other'])
			first.remove()
			emitter.emit('event')
			expect(calls).toEqual(['listener', 'other', 'other'])
			expect(emitter.listenerCount('event')).toBe(1)
		})

		it('should ignore absent callbacks and events', () => {
			const { emitter } = createEmitter<{ event: [], other: [] }>()
			const listener = vi.fn()

			emitter.on('event', listener)
			emitter.off('event', vi.fn())
			emitter.off('other', listener)
			emitter.emit('event')
			emitter.emit('other')

			expect(listener).toHaveBeenCalledTimes(1)
			expect(emitter.listenerCount('event')).toBe(1)
			expect(emitter.listenerCount('other')).toBe(0)
		})

		it('should not let an old registration remove a new registration after off', () => {
			const { emitter } = createEmitter()
			const listener = vi.fn()
			const previous = emitter.on('event', listener)

			emitter.off('event', listener)
			const current = emitter.on('event', listener)
			previous.remove()

			expect(emitter.listenerCount('event')).toBe(1)
			emitter.emit('event')
			expect(listener).toHaveBeenCalledTimes(1)
			current.remove()
			expect(emitter.listenerCount('event')).toBe(0)
		})
	})

	describe('named events', () => {
		it('should deliver events only to their own listeners', () => {
			const { emitter, onError } = createEmitter<{ connect: [], message: [value: string] }>()
			const connect = vi.fn()
			const message = vi.fn()

			emitter.on('connect', connect)
			emitter.on('message', message)
			emitter.emit('message', 'hello')

			expect(connect).not.toHaveBeenCalled()
			expect(message.mock.calls).toEqual([['hello']])
			emitter.emit('connect')
			expect(connect.mock.calls).toEqual([[]])
			expect(message).toHaveBeenCalledTimes(1)
			expect(onError).not.toHaveBeenCalled()
		})

		it('should keep registrations of the same callback isolated between events', () => {
			const { emitter } = createEmitter<{ first: [], second: [] }>()
			const listener = vi.fn()
			const registration = emitter.on('first', listener)
			emitter.on('first', listener)
			emitter.on('second', listener)

			registration.remove()
			emitter.off('first', listener)
			emitter.emit('first')
			expect(listener).not.toHaveBeenCalled()
			emitter.emit('second')
			expect(listener).toHaveBeenCalledTimes(1)
			expect(emitter.listenerCount('first')).toBe(0)
			expect(emitter.listenerCount('second')).toBe(1)
		})

		it.each(['constructor', '__proto__', 'toString', 'hasOwnProperty', 'error'] as const)(
			'should treat %s as an ordinary event name',
			event => {
				const { emitter, onError } = createEmitter<Record<string, []>>()
				const listener = vi.fn()

				expect(() => emitter.emit(event)).not.toThrow()
				const registration = emitter.on(event, listener)
				emitter.emit(event)
				registration.remove()
				emitter.emit(event)

				expect(listener).toHaveBeenCalledTimes(1)
				expect(emitter.listenerCount(event)).toBe(0)
				expect(onError).not.toHaveBeenCalled()
			},
		)

		it('should distinguish symbol events with the same description', () => {
			const first = Symbol('event')
			const second = Symbol('event')
			const { emitter } = createEmitter<{ [first]: [], [second]: [] }>()
			const firstListener = vi.fn()
			const secondListener = vi.fn()

			emitter.on(first, firstListener)
			emitter.on(second, secondListener)
			emitter.emit(first)
			expect(firstListener).toHaveBeenCalledTimes(1)
			expect(secondListener).not.toHaveBeenCalled()
			emitter.off(first, firstListener)
			emitter.emit(first)
			emitter.emit(second)

			expect(firstListener).toHaveBeenCalledTimes(1)
			expect(secondListener).toHaveBeenCalledTimes(1)
		})
	})

	describe('clear', () => {
		it('should remove all listeners and allow new registrations', () => {
			const { emitter } = createEmitter()
			const first = vi.fn()
			const second = vi.fn()
			emitter.on('event', first)
			emitter.on('event', second)

			emitter.clear()
			emitter.clear()
			expect(emitter.listenerCount('event')).toBe(0)
			emitter.emit('event')
			expect(first).not.toHaveBeenCalled()
			expect(second).not.toHaveBeenCalled()
			emitter.on('event', first)
			emitter.emit('event')
			expect(first).toHaveBeenCalledTimes(1)
			expect(second).not.toHaveBeenCalled()
		})

		it('should invalidate old registration handles after clearing', () => {
			const { emitter } = createEmitter()
			const listener = vi.fn()
			const previous = emitter.on('event', listener)
			emitter.clear()
			emitter.on('event', listener)

			previous.remove()
			expect(emitter.listenerCount('event')).toBe(1)
			emitter.emit('event')
			expect(listener).toHaveBeenCalledTimes(1)
		})

		it('should clear only the specified event and allow new registrations', () => {
			const { emitter } = createEmitter<{ first: [], second: [] }>()
			const listener = vi.fn()
			const other = vi.fn()
			const previous = emitter.on('first', listener)
			emitter.on('second', other)

			emitter.clear('first')
			emitter.clear('first')
			emitter.emit('first')
			expect(listener).not.toHaveBeenCalled()
			emitter.on('first', listener)
			previous.remove()
			emitter.emit('first')
			emitter.emit('second')

			expect(listener).toHaveBeenCalledTimes(1)
			expect(other).toHaveBeenCalledTimes(1)
			expect(emitter.listenerCount('first')).toBe(1)
			expect(emitter.listenerCount('second')).toBe(1)
		})

		it('should clear every event including symbol events', () => {
			const symbol = Symbol('event')
			const { emitter } = createEmitter<{ first: [], second: [], [symbol]: [] }>()
			const first = vi.fn()
			const second = vi.fn()
			const third = vi.fn()
			emitter.on('first', first)
			emitter.on('second', second)
			const previous = emitter.on(symbol, third)

			emitter.clear()
			emitter.emit('first')
			emitter.emit('second')
			emitter.emit(symbol)

			expect(first).not.toHaveBeenCalled()
			expect(second).not.toHaveBeenCalled()
			expect(third).not.toHaveBeenCalled()
			expect(emitter.listenerCount('first')).toBe(0)
			expect(emitter.listenerCount('second')).toBe(0)
			expect(emitter.listenerCount(symbol)).toBe(0)

			emitter.on(symbol, third)
			previous.remove()
			emitter.emit(symbol)
			expect(third).toHaveBeenCalledTimes(1)
		})
	})

	describe('dispatch', () => {
		it('should deliver all arguments synchronously in registration order', () => {
			const { emitter, onError } = createEmitter<{ event: [id: number, payload: object, enabled: boolean] }>()
			const calls: string[] = []
			const payload = { value: 'test' }
			const first = vi.fn((..._args: [number, object, boolean]) => {
				calls.push('first')
			})
			const second = vi.fn((..._args: [number, object, boolean]) => {
				calls.push('second')
			})
			emitter.on('event', first)
			emitter.on('event', second)

			expect(emitter.emit('event', 7, payload, true)).toBeUndefined()
			expect(calls).toEqual(['first', 'second'])
			expect(first.mock.calls).toEqual([[7, payload, true]])
			expect(second.mock.calls).toEqual([[7, payload, true]])
			expect(first.mock.calls[0]?.[1]).toBe(payload)
			expect(second.mock.calls[0]?.[1]).toBe(payload)
			expect(onError).not.toHaveBeenCalled()
		})

		it('should deliver each emission without removing registrations', () => {
			const { emitter } = createEmitter<{ event: [value: number] }>()
			const listener = vi.fn()
			emitter.on('event', listener)

			emitter.emit('event', 1)
			emitter.emit('event', 2)

			expect(listener.mock.calls).toEqual([[1], [2]])
			expect(emitter.listenerCount('event')).toBe(1)
		})

		it('should pass no arguments to a zero-argument listener', () => {
			const { emitter } = createEmitter()
			const listener = vi.fn()
			emitter.on('event', listener)

			emitter.emit('event')

			expect(listener.mock.calls).toEqual([[]])
		})

		it('should accept optional and variadic arguments', () => {
			const { emitter } = createEmitter<{ optional: [value?: string], variadic: [first: number, ...rest: string[]] }>()
			const optional = vi.fn<Listener<[value?: string]>>()
			const variadic = vi.fn<Listener<[first: number, ...rest: string[]]>>()

			emitter.on('optional', optional)
			emitter.on('variadic', variadic)
			emitter.emit('optional')
			emitter.emit('optional', 'value')
			emitter.emit('variadic', 1)
			emitter.emit('variadic', 2, 'a', 'b')

			expect(optional.mock.calls).toEqual([[], ['value']])
			expect(variadic.mock.calls).toEqual([[1], [2, 'a', 'b']])
		})
	})

	describe('registration changes during dispatch', () => {
		it('should skip a listener removed before its turn', () => {
			const { emitter } = createEmitter()
			const removed = vi.fn()
			const remaining = vi.fn()
			let registration: ListenerHandle
			emitter.on('event', () => registration.remove())
			registration = emitter.on('event', removed)
			emitter.on('event', remaining)

			emitter.emit('event')

			expect(removed).not.toHaveBeenCalled()
			expect(remaining).toHaveBeenCalledTimes(1)
		})

		it('should allow a listener to remove its own registration', () => {
			const { emitter } = createEmitter()
			let registration: ListenerHandle
			const listener = vi.fn(() => registration.remove())
			registration = emitter.on('event', listener)
			const remaining = vi.fn()
			emitter.on('event', remaining)

			emitter.emit('event')
			emitter.emit('event')

			expect(listener).toHaveBeenCalledTimes(1)
			expect(remaining).toHaveBeenCalledTimes(2)
			expect(emitter.listenerCount('event')).toBe(1)
		})

		it('should defer new registrations until the next emission', () => {
			const { emitter } = createEmitter()
			const added = vi.fn()
			const first = emitter.on('event', () => {
				first.remove()
				emitter.on('event', added)
			})

			emitter.emit('event')
			expect(added).not.toHaveBeenCalled()
			emitter.emit('event')
			expect(added).toHaveBeenCalledTimes(1)
		})

		it('should defer a listener that removes its registration and registers again', () => {
			const { emitter } = createEmitter()
			let count = 0
			let registration: ListenerHandle

			const listener = () => {
				count++

				if (count === 1) {
					registration.remove()
					registration = emitter.on('event', listener)
				}
			}

			registration = emitter.on('event', listener)

			emitter.emit('event')
			expect(count).toBe(1)
			emitter.emit('event')
			expect(count).toBe(2)
		})

		it('should skip a removed registration even if its callback is registered again', () => {
			const { emitter } = createEmitter()
			const listener = vi.fn()
			let previous: ListenerHandle
			const first = emitter.on('event', () => {
				first.remove()
				previous.remove()
				emitter.on('event', listener)
			})
			previous = emitter.on('event', listener)

			emitter.emit('event')
			expect(listener).not.toHaveBeenCalled()
			emitter.emit('event')
			expect(listener).toHaveBeenCalledTimes(1)
		})

		it('should skip pending listeners after clear during dispatch', () => {
			const { emitter } = createEmitter()
			const pending = vi.fn()
			emitter.on('event', () => emitter.clear())
			emitter.on('event', pending)

			emitter.emit('event')

			expect(pending).not.toHaveBeenCalled()
			expect(emitter.listenerCount('event')).toBe(0)
		})

		it('should defer registrations made after clear during dispatch', () => {
			const { emitter } = createEmitter()
			const pending = vi.fn()
			const added = vi.fn()

			emitter.on('event', () => {
				emitter.clear()
				emitter.on('event', added)
			})

			emitter.on('event', pending)

			emitter.emit('event')
			expect(pending).not.toHaveBeenCalled()
			expect(added).not.toHaveBeenCalled()
			emitter.emit('event')
			expect(added).toHaveBeenCalledTimes(1)
		})

		it('should dispatch nested emissions using the currently active registrations', () => {
			const { emitter } = createEmitter<{ event: [value: string] }>()
			const calls: string[] = []

			emitter.on('event', value => {
				calls.push(`first:${value}`)

				if (value === 'outer') {
					emitter.on('event', inner => {
						calls.push(`added:${inner}`)
					})

					emitter.emit('event', 'inner')
				}
			})

			emitter.on('event', value => {
				calls.push(`second:${value}`)
			})

			emitter.emit('event', 'outer')

			expect(calls).toEqual([
				'first:outer',
				'first:inner',
				'second:inner',
				'added:inner',
				'second:outer',
			])
		})

		it('should skip a pending listener removed with off', () => {
			const { emitter } = createEmitter()
			const removed = vi.fn()
			const remaining = vi.fn()

			emitter.on('event', () => emitter.off('event', removed))
			emitter.on('event', removed)
			emitter.on('event', remaining)
			emitter.emit('event')

			expect(removed).not.toHaveBeenCalled()
			expect(remaining).toHaveBeenCalledTimes(1)
			expect(emitter.listenerCount('event')).toBe(2)
		})

		it('should skip only pending listeners of the cleared event during nested dispatch', () => {
			const { emitter } = createEmitter<{ outer: [], inner: [] }>()
			const outerPending = vi.fn()
			const innerPending = vi.fn()

			emitter.on('outer', () => emitter.emit('inner'))
			emitter.on('outer', outerPending)
			emitter.on('inner', () => emitter.clear('inner'))
			emitter.on('inner', innerPending)

			emitter.emit('outer')

			expect(outerPending).toHaveBeenCalledTimes(1)
			expect(innerPending).not.toHaveBeenCalled()
			expect(emitter.listenerCount('outer')).toBe(2)
			expect(emitter.listenerCount('inner')).toBe(0)
		})

		it('should skip pending listeners across nested emissions after clearing all events', () => {
			const { emitter } = createEmitter<{ outer: [], inner: [] }>()
			const outerPending = vi.fn()
			const innerPending = vi.fn()
			const added = vi.fn()

			emitter.on('outer', () => emitter.emit('inner'))
			emitter.on('outer', outerPending)

			emitter.on('inner', () => {
				emitter.clear()
				emitter.on('outer', added)
			})

			emitter.on('inner', innerPending)

			emitter.emit('outer')

			expect(outerPending).not.toHaveBeenCalled()
			expect(innerPending).not.toHaveBeenCalled()
			expect(added).not.toHaveBeenCalled()
			expect(emitter.listenerCount('inner')).toBe(0)
			expect(emitter.listenerCount('outer')).toBe(1)
			emitter.emit('outer')
			expect(added).toHaveBeenCalledTimes(1)
		})
	})

	describe('asynchronous listeners', () => {
		it('should start listeners synchronously without waiting for their completion', async () => {
			const { emitter, onError } = createEmitter()
			const calls: string[] = []

			let release = () => {}

			const gate = new Promise<void>(resolve => {
				release = resolve
			})
			const completed = gate.then(() => {
				calls.push('completed')
			})

			emitter.on('event', async () => {
				calls.push('started')

				return await completed
			})

			emitter.on('event', () => {
				calls.push('second')
			})

			expect(emitter.emit('event')).toBeUndefined()
			expect(calls).toEqual(['started', 'second'])
			release()
			await completed
			expect(calls).toEqual(['started', 'second', 'completed'])
			expect(onError).not.toHaveBeenCalled()
		})

		it('should not cancel work already started when a registration is removed', async () => {
			const { emitter, onError } = createEmitter()

			let release = () => {}

			const gate = new Promise<void>(resolve => {
				release = resolve
			})
			const completed = vi.fn()
			const work = gate.then(() => {
				completed()
			})
			const listener = vi.fn(async () => await work)
			const registration = emitter.on('event', listener)

			emitter.emit('event')
			registration.remove()
			emitter.emit('event')
			release()
			await work

			expect(listener).toHaveBeenCalledTimes(1)
			expect(completed).toHaveBeenCalledTimes(1)
			expect(onError).not.toHaveBeenCalled()
		})
	})

	describe('error handling', () => {
		it('should report synchronous exceptions and continue dispatch', () => {
			const { emitter, onError } = createEmitter()
			const error = new Error('listener failed')
			const remaining = vi.fn()

			emitter.on('event', () => {
				throw error
			})

			emitter.on('event', remaining)

			expect(() => emitter.emit('event')).not.toThrow()
			expect(onError.mock.calls).toEqual([[error]])
			expect(onError.mock.calls[0]?.[0]).toBe(error)
			expect(remaining).toHaveBeenCalledTimes(1)
		})

		it('should preserve non-Error thrown values', () => {
			const { emitter, onError } = createEmitter()

			emitter.on('event', () => {
				// eslint-disable-next-line no-throw-literal,ts/only-throw-error
				throw 'failure'
			})

			emitter.emit('event')

			expect(onError.mock.calls).toEqual([['failure']])
		})

		it('should report rejected promises without blocking other listeners', async () => {
			const { emitter, onError } = createEmitter()
			const error = new Error('async failure')
			const remaining = vi.fn()

			emitter.on('event', async () => {
				throw error
			})

			emitter.on('event', remaining)

			emitter.emit('event')
			expect(remaining).toHaveBeenCalledTimes(1)
			expect(onError).not.toHaveBeenCalled()
			await new Promise<void>(resolve => setTimeout(resolve, 0))
			expect(onError).toHaveBeenCalledTimes(1)
			expect(onError.mock.calls[0]?.[0]).toBe(error)
		})

		it('should report all independent listener failures', async () => {
			const { emitter, onError } = createEmitter()
			const syncError = new Error('sync')
			const asyncError = new Error('async')

			emitter.on('event', () => {
				throw syncError
			})

			emitter.on('event', async () => {
				throw asyncError
			})

			emitter.on('event', () => {
				// eslint-disable-next-line no-throw-literal,ts/only-throw-error
				throw null
			})

			emitter.emit('event')
			await new Promise<void>(resolve => setTimeout(resolve, 0))

			expect(onError).toHaveBeenCalledTimes(3)
			expect(onError).toHaveBeenCalledWith(syncError)
			expect(onError).toHaveBeenCalledWith(asyncError)
			expect(onError).toHaveBeenCalledWith(null)
		})

		it('should report a pending rejection even after all listeners are cleared', async () => {
			const { emitter, onError } = createEmitter()
			const error = new Error('late failure')

			let rejectWork = (_reason: unknown) => {}

			const work = new Promise<void>((_resolve, reject) => {
				rejectWork = reject
			})
			emitter.on('event', async () => await work)

			emitter.emit('event')
			emitter.clear()
			rejectWork(error)
			await new Promise<void>(resolve => setTimeout(resolve, 0))

			expect(emitter.listenerCount('event')).toBe(0)
			expect(onError.mock.calls).toEqual([[error]])
		})

		it('should keep a failing listener subscribed until explicitly removed', () => {
			const { emitter, onError } = createEmitter()
			const error = new Error('failure')

			emitter.on('event', () => {
				throw error
			})

			emitter.emit('event')
			emitter.emit('event')

			expect(onError.mock.calls).toEqual([[error], [error]])
			expect(emitter.listenerCount('event')).toBe(1)
		})

		it.each(['sync', 'async'] as const)('should surface error-handler failures outside dispatch (%s)', async mode => {
			const listenerError = new Error('listener failure')
			const reporterError = new Error('reporter failure')
			const onError = vi.fn((_error: unknown) => {
				throw reporterError
			})
			const emitter = new Emitter<{ event: [] }>({ onError })
			const remaining = vi.fn()
			const scheduled: Array<() => void> = []
			const microtask = vi.spyOn(globalThis, 'queueMicrotask').mockImplementation(callback => {
				scheduled.push(callback)
			})

			try {
				const fail = () => {
					throw listenerError
				}

				emitter.on('event', mode === 'sync' ? fail : async () => fail())

				emitter.on('event', remaining)

				expect(() => emitter.emit('event')).not.toThrow()
				expect(remaining).toHaveBeenCalledTimes(1)

				if (mode === 'sync') {
					expect(onError.mock.calls).toEqual([[listenerError]])
					expect(scheduled).toHaveLength(1)
				}
				else {
					expect(onError).not.toHaveBeenCalled()
					expect(scheduled).toHaveLength(0)
				}

				await new Promise<void>(resolve => setTimeout(resolve, 0))
				expect(onError.mock.calls).toEqual([[listenerError]])
				expect(scheduled).toHaveLength(1)
				expect(scheduled[0]).toThrow(reporterError)
			}
			finally {
				microtask.mockRestore()
			}
		})
	})

	describe('public types', () => {
		interface Events {
			connect: []
			message: [id: number, reason: string, reconnect: boolean]
			optional: [value?: string]
			variadic: [first: number, ...rest: string[]]
		}

		it('should expose event-specific argument tuples and the listener registration contract', () => {
			const { emitter } = createEmitter<Events>()

			type Args = Events['message']
			type Emission = ['connect']
				| ['message', ...Args]
				| ['optional', value?: string]
				| ['variadic', first: number, ...rest: string[]]

			expectTypeOf<Parameters<typeof emitter.emit>>().toEqualTypeOf<Emission>()
			expectTypeOf<Parameters<typeof emitter.on<'message'>>>().toEqualTypeOf<[event: 'message', listener: Listener<Args>]>()
			expectTypeOf<Parameters<typeof emitter.off<'message'>>>().toEqualTypeOf<[event: 'message', listener: Listener<Args>]>()
			expectTypeOf<ReturnType<typeof emitter.on>>().toEqualTypeOf<ListenerHandle>()
			expectTypeOf<ListenerHandle>().toEqualTypeOf<{ remove: () => void }>()
			expectTypeOf<ReturnType<typeof emitter.off>>().toEqualTypeOf<void>()
			expectTypeOf<ReturnType<typeof emitter.emit>>().toEqualTypeOf<void>()
			expectTypeOf<ReturnType<Listener<Args>>>().toEqualTypeOf<void | Promise<void>>()

			const registration = emitter.on('message', (id, reason, reconnect) => {
				expectTypeOf(id).toEqualTypeOf<number>()
				expectTypeOf(reason).toEqualTypeOf<string>()
				expectTypeOf(reconnect).toEqualTypeOf<boolean>()
			})

			emitter.emit('message', 1, 'timeout', true)
			registration.remove()
		})

		it('should reject invalid event names, argument tuples and listeners at compile time', () => {
			// This function is deliberately not invoked. Its body is checked by TypeScript.
			const check = (emitter: Emitter<Events>, event: 'connect' | 'message'): void => {
				// @ts-expect-error - unknown event
				emitter.on('unknown', () => {})
				// @ts-expect-error - incompatible listener
				emitter.on('message', (_id: string) => {})
				// @ts-expect-error - incompatible listener
				emitter.off('message', (_id: string) => {})
				// @ts-expect-error - unknown event
				emitter.emit('unknown')
				// @ts-expect-error - extra argument
				emitter.emit('connect', 1)
				// @ts-expect-error - missing argument
				emitter.emit('message', 1, 'timeout')
				// @ts-expect-error - incorrect argument type
				emitter.emit('message', '1', 'timeout', true)
				// @ts-expect-error - the event name must match the argument tuple
				emitter.emit(event, 1, 'timeout', true)
				// @ts-expect-error - unknown event
				emitter.clear('unknown')
				// @ts-expect-error - unknown event
				emitter.listenerCount('unknown')
			}

			expectTypeOf(check).returns.toEqualTypeOf<void>()
		})
	})
})

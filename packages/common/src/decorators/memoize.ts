/** @internal */
export function Memoize(): <T>(value: () => T, context: ClassGetterDecoratorContext) => (this: object) => T {
	return function <T>(value: () => T, context: ClassGetterDecoratorContext): (this: object) => T {
		// eslint-disable-next-line ts/no-unnecessary-condition
		if (context.kind !== 'getter')
			throw new TypeError('Memoize can only be used on getters')

		const cache = new WeakMap<object, { value: T }>()

		return function (this: object): T {
			const cached = cache.get(this)

			if (cached)
				return cached.value

			const result = value.call(this)
			cache.set(this, { value: result })

			return result
		}
	}
}

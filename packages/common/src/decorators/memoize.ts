export function Memoize() {
	return function <T>(value: () => T, context: ClassGetterDecoratorContext) {
		// eslint-disable-next-line ts/no-unnecessary-condition
		if (context.kind !== 'getter')
			throw new TypeError('Memoize can only be used on getters')

		const cache = new WeakMap<object, T>()

		return function (this: object): T {
			const cached = cache.get(this)

			if (cached)
				return cached

			const result = value.call(this)
			cache.set(this, result)

			return result
		}
	}
}

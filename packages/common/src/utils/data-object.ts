/** @internal */
export const rawDataSymbol: unique symbol = Symbol('donationAlertsRawData')

/**
 * Retrieves a deep clone of the raw data of the given `DataObject` instance.
 *
 * @remarks
 * The raw API or event payload must be compatible with `structuredClone()`.
 *
 * @param data The `DataObject` instance from which to obtain the raw data.
 *
 * @returns A deep-cloned copy of the raw data stored within the given data object.
 *
 * @example
 * ```ts
 * const rawData = getRawData(myDataObject);
 * console.log(rawData); // Logs the raw data
 * ```
 */
export function getRawData<T>(data: DataObject<T>): T {
	return structuredClone(data[rawDataSymbol])
}

/** @internal */
export abstract class DataObject<T, J extends object = object> {
	/** @internal */
	declare public readonly [rawDataSymbol]: T

	/** @internal */
	constructor(data: T) {
		Reflect.defineProperty(this, rawDataSymbol, {
			value: data,
			enumerable: false,
			writable: true,
			configurable: true,
		})
	}

	/**
	 * Serializes the instance into a plain JavaScript object.
	 *
	 * This method is automatically invoked when the instance is passed to `JSON.stringify()`.
	 *
	 * In Node.js, it's also used when the instance is logged via `console.log()` (via the `util.inspect` mechanism).
	 */
	public abstract toJSON(): J
}

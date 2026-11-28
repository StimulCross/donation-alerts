import type { DonationAlertsApiCallOptions } from '@donation-alerts/api-call'
import type { UserIdResolvable } from '@donation-alerts/common'
import type { ApiClient } from '../api-client.js'
import type { DonationAlertsApiRequestOptions } from '../interfaces/donation-alerts-api-request-options.js'
import type { DonationAlertsResponseWithMeta } from '../interfaces/donation-alerts-response-data.js'
import { ReadDocumentation } from '@donation-alerts/common/internal'

/**
 * Donation Alerts API paginator.
 *
 * @remarks
 * A utility class for managing paginated responses from the Donation Alerts API.
 * This paginator supports navigating through paginated data by individual pages or fetching all data at once. It internally keeps track of the current page, total pages, and other metadata to simplify navigation.
 */
@ReadDocumentation('api')
export class DonationAlertsApiPaginator<D, T> {
	private _path?: string
	private _currentPage?: number
	private _totalPages?: number
	private _from?: number | null
	private _to?: number | null
	private _perPage?: number
	private _total?: number

	private _currentData?: DonationAlertsResponseWithMeta<D>
	private _isFinished: boolean = false

	/** @internal */
	constructor(
		private readonly _api: ApiClient,
		private readonly _user: UserIdResolvable,
		private readonly _callOptions: DonationAlertsApiCallOptions,
		private readonly _mapper: (data: D) => T | T[],
		private readonly _requestOptions?: DonationAlertsApiRequestOptions,
	) {}

	/**
	 * The current API endpoint path.
	 *
	 * @remarks
	 * This represents the path currently associated with the pagination request.
	 */
	public get path(): string | undefined {
		return this._path
	}

	/**
	 * The index of the first element in the currently fetched page, or `null` for an empty page.
	 */
	public get from(): number | null {
		return this._from ?? null
	}

	/**
	 * The index of the last element in the currently fetched page, or `null` for an empty page.
	 */
	public get to(): number | null {
		return this._to ?? null
	}

	/**
	 * The current page number.
	 *
	 * @remarks
	 * This value is updated after each retrieval of a specific page.
	 */
	public get currentPage(): number | undefined {
		return this._currentPage
	}

	/**
	 * The total number of pages.
	 */
	public get totalPages(): number | undefined {
		return this._totalPages
	}

	/**
	 * Number of items per page.
	 */
	public get perPage(): number | undefined {
		return this._perPage
	}

	/**
	 * The total number of items in the dataset.
	 */
	public get total(): number | undefined {
		return this._total
	}

	/**
	 * Indicates whether the paginator has reached the last page.
	 *
	 * @remarks
	 * When this flag is `true`, calling `getNext()` will return an empty array without making additional API requests.
	 */
	public get isFinished(): boolean {
		return this._isFinished
	}

	/**
	 * The raw data of the last retrieved page, including metadata.
	 *
	 * @returns The full API response for the most recently fetched page, or `undefined` if no request has been made yet.
	 */
	public get rawData(): DonationAlertsResponseWithMeta<D> | undefined {
		return this._currentData
	}

	/**
	 * Resets the paginator's internal state.
	 *
	 * @remarks
	 * After calling this method, the paginator will appear as if it has not yet fetched any data.
	 */
	public reset(): void {
		this._isFinished = false
		this._path = undefined
		this._currentPage = undefined
		this._totalPages = undefined
		this._from = undefined
		this._to = undefined
		this._perPage = undefined
		this._total = undefined
		this._currentData = undefined
	}

	/**
	 * Fetches and returns data from a specific page.
	 *
	 * @remarks
	 * If the requested page number exceeds the total number of pages, the method returns an empty array.
	 *
	 * @param page The page number to fetch. Defaults to `1`.
	 *
	 * @returns An array of mapped data objects for the requested page.
	 *
	 * @throws {@link api-call!HttpError | HttpError} if the response status code is not within the `200-299` range.
	 * @throws {@link auth!UnregisteredUserError | UnregisteredUserError} if the user is not registered in the authentication provider.
	 * @throws {@link auth!MissingScopeError | MissingScopeError} if the access token does not include the required scope.
	 * @throws {@link RateLimitError} if the rate limit is exceeded.
	 *
	 * @example
	 * ```ts
	 * const data = await paginator.getPage(42);
	 * ```
	 */
	public async getPage(page: number = 1): Promise<T[]> {
		if (this._totalPages && page > this._totalPages)
			return []

		const response = await this._fetchData(page)

		return this._processData(response)
	}

	/**
	 * Fetches the next page of data, or the first page if no pages have been loaded yet.
	 *
	 * @remarks
	 * This method automatically increments the page counter and checks the total number of pages to stop requests
	 * when the end is reached.
	 *
	 * @returns An array of mapped data objects for the next page, or an empty array if the last page is reached.
	 *
	 * @throws {@link api-call!HttpError | HttpError} if the response status code is not within the `200-299` range.
	 * @throws {@link auth!UnregisteredUserError | UnregisteredUserError} if the user is not registered in the authentication provider.
	 * @throws {@link auth!MissingScopeError | MissingScopeError} if the access token does not include the required scope.
	 * @throws {@link RateLimitError} if the rate limit is exceeded.
	 */
	public async getNext(): Promise<T[]> {
		if (this._isFinished)
			return []

		let page = 1

		if (this._currentPage && this._totalPages) {
			if (this._currentPage >= this._totalPages) {
				this._isFinished = true

				return []
			}

			page = this._currentPage + 1
		}

		const response = await this._fetchData(page)

		return this._processData(response)
	}

	/**
	 * Fetches the previous page of data.
	 *
	 * @remarks
	 * If the current page is `1`, this method will return data for the first page.
	 *
	 * @returns An array of mapped data objects for the previous page.
	 *
	 * @throws {@link api-call!HttpError | HttpError} if the response status code is not within the `200-299` range.
	 * @throws {@link auth!UnregisteredUserError | UnregisteredUserError} if the user is not registered in the authentication provider.
	 * @throws {@link auth!MissingScopeError | MissingScopeError} if the access token does not include the required scope.
	 * @throws {@link RateLimitError} if the rate limit is exceeded.
	 */
	public async getPrev(): Promise<T[]> {
		let page = 1

		if (this._currentPage && this._currentPage > 1)
			page = this._currentPage - 1

		const response = await this._fetchData(page)

		return this._processData(response)
	}

	/**
	 * Fetches all pages and aggregates the results into a single array.
	 *
	 * @remarks
	 * This method resets the paginator at the start and end of the operation. It sequentially requests each page
	 * and concatenates the results.
	 *
	 * This method may take longer to execute, especially for users with a large volume of donations.
	 * For better performance with large datasets, consider using the {@link getNext} method to fetch data in chunks.
	 *
	 * @returns A combined array of all mapped data objects from all pages.
	 *
	 * @throws {@link api-call!HttpError | HttpError} if the response status code is not within the `200-299` range.
	 * @throws {@link auth!UnregisteredUserError | UnregisteredUserError} if the user is not registered in the authentication provider.
	 * @throws {@link auth!MissingScopeError | MissingScopeError} if the access token does not include the required scope.
	 * @throws {@link RateLimitError} if the rate limit is exceeded.
	 */
	public async getAll(): Promise<T[]> {
		this.reset()
		const result: T[] = []

		do {
			const data = await this.getNext()

			if (data.length === 0)
				break

			result.push(...data)
		} while (!this._isFinished)

		this.reset()

		return result
	}

	/**
	 * Enables asynchronous iteration over all available pages.
	 *
	 * @throws {@link api-call!HttpError | HttpError} if the response status code is not within the `200-299` range.
	 * @throws {@link auth!UnregisteredUserError | UnregisteredUserError} if the user is not registered in the authentication provider.
	 * @throws {@link auth!MissingScopeError | MissingScopeError} if the access token does not include the required scope.
	 * @throws {@link RateLimitError} if the rate limit is exceeded.
	 *
	 * @example
	 * ```ts
	 * const paginator = apiClient.donations.createDonationsPaginator(userId);
	 *
	 * for await (const pageData of paginator) {
	 *   console.log(pageData);
	 * }
	 * ```
	 */
	public async* [Symbol.asyncIterator](): AsyncGenerator<T[], void, undefined> {
		this.reset()

		while (!this._isFinished) {
			const data = await this.getNext()

			if (data.length === 0)
				break

			yield data
		}
	}

	private async _fetchData(page: number): Promise<DonationAlertsResponseWithMeta<D>> {
		return await this._api.callApi<DonationAlertsResponseWithMeta<D>>(
			this._user,
			{
				query: { page },
				...this._callOptions,
			},
			this._requestOptions,
		)
	}

	private _processData(data: DonationAlertsResponseWithMeta<D>): T[] {
		this._isFinished = data.meta.current_page >= data.meta.last_page

		this._currentPage = data.meta.current_page
		this._currentData = data
		this._path = data.meta.path
		this._from = data.meta.from
		this._to = data.meta.to
		this._totalPages = data.meta.last_page
		this._perPage = data.meta.per_page
		this._total = data.meta.total

		if (this._currentPage > this._totalPages)
			return []

		const result: T[] = []

		for (const elem of data.data) {
			const mapped = this._mapper(elem)

			if (Array.isArray(mapped))
				result.push(...mapped)
			else
				result.push(mapped)
		}

		return result
	}
}

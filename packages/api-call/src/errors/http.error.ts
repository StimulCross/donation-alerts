import { CustomError } from '@donation-alerts/common/internal'

/**
 * Represents an HTTP-related error.
 *
 * @remarks
 * This error is thrown whenever an HTTP request encounters a non-successful HTTP status code.
 * It includes detailed information about the request, including the status code, status text,
 * URL, HTTP method, and response body.
 *
 * The `HttpError` class masks lengthy non-JSON response bodies for readability
 * in the error message.
 */
export class HttpError extends CustomError {
	public override readonly name = 'HttpError'

	/**
	 * The HTTP status code of the error.
	 */
	public readonly status: number

	/**
	 * The HTTP status text associated with the error.
	 */
	public readonly statusText: string

	/**
	 * The URL of the request that caused the error.
	 */
	public readonly url: string

	/**
	 * The HTTP method used in the request.
	 */
	public readonly method: string

	/**
	 * The response body of the request.
	 *
	 * @remarks
	 * If the response body was excessively long (and not JSON), it might be truncated
	 * in the error message for readability. Use this property to access the full
	 * response body if needed.
	 */
	public readonly body: string

	/** @internal */
	// eslint-disable-next-line max-params
	constructor(
		status: number,
		statusText: string,
		url: string,
		method: string,
		body: string,
		isJson: boolean,
	) {
		super(
			`Encountered HTTP status code ${status}: ${statusText}\n\nURL: ${url}\nMethod: ${method}\nBody:\n${
				!isJson && body.length > 150
					? `${body.slice(0, 147)}...`
					: body
			}`,
		)

		this.status = status
		this.statusText = statusText
		this.url = url
		this.method = method
		this.body = body
	}
}

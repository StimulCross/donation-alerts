import { DataObject, rawDataSymbol, ReadDocumentation } from '@donation-alerts/common/internal'

/** @internal */
export interface DonationAlertsCentrifugoChannelsResponseData {
	channels: DonationAlertsCentrifugoChannelData[]
}

/** @internal */
export interface DonationAlertsCentrifugoChannelData {
	channel: string
	token: string
}

/**
 * Represents a Donation Alerts Centrifugo private channel as a plain JavaScript object.
 */
export interface DonationAlertsCentrifugoChannelJson {
	/** {@inheritDoc DonationAlertsCentrifugoChannel.channel} */
	channel: string

	/** {@inheritDoc DonationAlertsCentrifugoChannel.token} */
	token: string
}

/**
 * Represents a Donation Alerts Centrifugo private channel.
 *
 * @remarks
 * This class provides access to a private channel's data, including its name (`channel`)
 * and the token required to connect to this channel (`token`).
 */
@ReadDocumentation('api')
export class DonationAlertsCentrifugoChannel extends DataObject<
	DonationAlertsCentrifugoChannelData,
	DonationAlertsCentrifugoChannelJson
> {
	/**
	 * The private channel name.
	 *
	 * @example
	 * `$alerts:donation_12345`.
	 */
	public get channel(): string {
		return this[rawDataSymbol].channel
	}

	/**
	 * The Centrifugo connection token.
	 *
	 * @remarks
	 * This token is required to establish a connection to the respective private channel.
	 */
	public get token(): string {
		return this[rawDataSymbol].token
	}

	public override toJSON(): DonationAlertsCentrifugoChannelJson {
		return {
			channel: this.channel,
			token: this.token,
		}
	}
}

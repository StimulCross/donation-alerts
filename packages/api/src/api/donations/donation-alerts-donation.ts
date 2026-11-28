import type { DonationAlertsOutputCurrency } from '@donation-alerts/common'
import { DataObject, mapNullable, rawDataSymbol, ReadDocumentation } from '@donation-alerts/common/internal'

/**
 * Type of the alert. Always `Donations` in this case.
 */
export type DonationNameType = 'Donations'

/**
 * The message type for donations.
 *
 * @remarks
 * The message can either be a plain text message (`text`) or a message containing audio (`audio`).
 */
export type DonationMessageType = 'text' | 'audio'

/** @internal */
export interface DonationAlertsDonationData {
	id: number
	name: DonationNameType
	username: string
	message_type: DonationMessageType
	message: string
	amount: number
	currency: DonationAlertsOutputCurrency
	is_shown: 0 | 1
	created_at: string
	shown_at: string | null
}

/**
 * Represents a donation received through Donation Alerts as a plain JavaScript object.
 */
export interface DonationAlertsDonationJson {
	/** {@inheritDoc DonationAlertsDonation.id} */
	id: number

	/** {@inheritDoc DonationAlertsDonation.name} */
	name: DonationNameType

	/** {@inheritDoc DonationAlertsDonation.username} */
	username: string

	/** {@inheritDoc DonationAlertsDonation.messageType} */
	messageType: DonationMessageType

	/** {@inheritDoc DonationAlertsDonation.message} */
	message: string

	/** {@inheritDoc DonationAlertsDonation.amount} */
	amount: number

	/** {@inheritDoc DonationAlertsDonation.currency} */
	currency: DonationAlertsOutputCurrency

	/** {@inheritDoc DonationAlertsDonation.isShown} */
	isShown: boolean

	/** {@inheritDoc DonationAlertsDonation.creationDate} */
	creationDate: Date

	/** {@inheritDoc DonationAlertsDonation.showDate} */
	showDate: Date | null
}

/**
 * Represents a donation received through Donation Alerts.
 *
 * @remarks
 * This class provides detailed information about a donation, including user details, donation amount, message,
 * currency, and timestamps for creation and display.
 */
@ReadDocumentation('api')
export class DonationAlertsDonation extends DataObject<DonationAlertsDonationData, DonationAlertsDonationJson> {
	/**
	 * The unique identifier for the donation alert.
	 */
	public get id(): number {
		return this[rawDataSymbol].id
	}

	/**
	 * The type of the alert.
	 *
	 * @remarks
	 * Always returns `Donations` in this context.
	 */
	public get name(): DonationNameType {
		return this[rawDataSymbol].name
	}

	/**
	 * The username of the donor.
	 *
	 * @remarks
	 * This is the name that the user who sent the donation chose to display publicly.
	 */
	public get username(): string {
		return this[rawDataSymbol].username
	}

	/**
	 * The type of the message accompanying the donation.
	 *
	 * @remarks
	 * Possible values:
	 * - `text` — A plain text message sent with the donation.
	 * - `audio` — A message that includes an audio component.
	 */
	public get messageType(): DonationMessageType {
		return this[rawDataSymbol].message_type
	}

	/**
	 * The message sent by the donor along with the donation.
	 */
	public get message(): string {
		return this[rawDataSymbol].message
	}

	/**
	 * The donated amount.
	 */
	public get amount(): number {
		return this[rawDataSymbol].amount
	}

	/**
	 * The currency of the donated amount.
	 *
	 * @remarks
	 * This value represents the currency code in ISO 4217 format (e.g., `USD`, `EUR`, `RUB`).
	 */
	public get currency(): DonationAlertsOutputCurrency {
		return this[rawDataSymbol].currency
	}

	/**
	 * Indicates whether the alert was shown in the streamer's widget.
	 *
	 * @returns `true` if the donation alert has been displayed; otherwise, `false`.
	 */
	public get isShown(): boolean {
		return this[rawDataSymbol].is_shown === 1
	}

	/**
	 * The date and time when the donation was received.
	 *
	 * @returns A `Date` object representing the donation creation time.
	 */
	public get creationDate(): Date {
		return new Date(this[rawDataSymbol].created_at)
	}

	/**
	 * The date and time when the alert was shown on the streamer's widget.
	 *
	 * @returns A `Date` object if the alert was shown; `null` otherwise.
	 */
	public get showDate(): Date | null {
		return mapNullable(this[rawDataSymbol].shown_at, (v: string) => new Date(v))
	}

	public override toJSON(): DonationAlertsDonationJson {
		return {
			id: this.id,
			name: this.name,
			username: this.username,
			messageType: this.messageType,
			message: this.message,
			amount: this.amount,
			currency: this.currency,
			isShown: this.isShown,
			creationDate: this.creationDate,
			showDate: this.showDate,
		}
	}
}

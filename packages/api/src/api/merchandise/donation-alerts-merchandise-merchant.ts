import { DataObject, rawDataSymbol, ReadDocumentation } from '@donation-alerts/common/internal'

/** @internal */
export interface DonationAlertsMerchandiseMerchantData {
	identifier: string
	name: string
}

/**
 * Represents merchant information as a plain JavaScriptObject.
 */
export interface DonationAlertsMerchandiseMerchantJson {
	/** {@inheritDoc DonationAlertsMerchandiseMerchant.identifier} */
	identifier: string

	/** {@inheritDoc DonationAlertsMerchandiseMerchant.name} */
	name: string
}

/**
 * Represents merchant information.
 *
 * @remarks
 * This class provides details about a merchant associated with Donation Alerts merchandise.
 * It includes the merchant's unique identifier and display name.
 */
@ReadDocumentation('api')
export class DonationAlertsMerchandiseMerchant extends DataObject<
	DonationAlertsMerchandiseMerchantData,
	DonationAlertsMerchandiseMerchantJson
> {
	/**
	 * Unique merchant ID on Donation Alerts.
	 *
	 * @remarks
	 * A unique identifier assigned to the merchant by the Donation Alerts platform.
	 *
	 * @returns The merchant's unique identifier as a string.
	 */
	public get identifier(): string {
		return this[rawDataSymbol].identifier
	}

	/**
	 * Merchant name.
	 *
	 * @remarks
	 * The human-readable name of the merchant as displayed on Donation Alerts.
	 *
	 * @returns The merchant's name as a string.
	 */
	public get name(): string {
		return this[rawDataSymbol].name
	}

	public override toJSON(): DonationAlertsMerchandiseMerchantJson {
		return {
			identifier: this.identifier,
			name: this.name,
		}
	}
}

import type { DonationAlertsLocaleCode, DonationAlertsOutputCurrency } from '@donation-alerts/common'
import type { DonationAlertsMerchandiseMerchantData, DonationAlertsMerchandiseMerchantJson } from './donation-alerts-merchandise-merchant.js'
import { DataObject, mapNullable, Memoize, rawDataSymbol, ReadDocumentation } from '@donation-alerts/common/internal'
import { DonationAlertsMerchandiseMerchant } from './donation-alerts-merchandise-merchant.js'

/**
 * Object carrying merchandise's titles in different locales.
 */
export interface DonationAlertsMerchandiseTitleData extends Partial<Record<DonationAlertsLocaleCode, string>> {
	/**
	 * English (United States) title returned by Donation Alerts.
	 */
	en_US: string
}

/** @internal */
export interface DonationAlertsMerchandiseData {
	id: number
	merchant: DonationAlertsMerchandiseMerchantData
	identifier: string
	title: DonationAlertsMerchandiseTitleData
	is_active: 0 | 1
	is_percentage: 0 | 1
	currency: DonationAlertsOutputCurrency
	price_user: number
	price_service: number
	url: string | null
	img_url: string | null
	end_at: string | null
}

/**
 * Represents Donation Alerts merchandise as a plain JavaScript object.
 */
export interface DonationAlertsMerchandiseJson {
	/** {@inheritDoc DonationAlertsMerchandise.id} */
	id: number

	/** Merchant details as a plain JavaScript object. */
	merchant: DonationAlertsMerchandiseMerchantJson

	/** {@inheritDoc DonationAlertsMerchandise.identifier} */
	identifier: string

	/** {@inheritDoc DonationAlertsMerchandise.title} */
	title: DonationAlertsMerchandiseTitleData

	/** {@inheritDoc DonationAlertsMerchandise.isActive} */
	isActive: boolean

	/** {@inheritDoc DonationAlertsMerchandise.isPercentage} */
	isPercentage: boolean

	/** {@inheritDoc DonationAlertsMerchandise.currency} */
	currency: DonationAlertsOutputCurrency

	/** {@inheritDoc DonationAlertsMerchandise.priceUser} */
	priceUser: number

	/** {@inheritDoc DonationAlertsMerchandise.priceService} */
	priceService: number

	/** {@inheritDoc DonationAlertsMerchandise.url} */
	url: string | null

	/** {@inheritDoc DonationAlertsMerchandise.imageUrl} */
	imageUrl: string | null

	/** {@inheritDoc DonationAlertsMerchandise.endDate} */
	endDate: Date | null
}

/**
 * Represents Donation Alerts merchandise.
 *
 * @remarks
 * This class provides detailed information about Donation Alerts merchandise items, such as
 * the associated merchant, pricing details, availability status, and localized titles.
 * It parses and exposes raw data provided by the Donation Alerts API for ease of use.
 */
@ReadDocumentation('api')
export class DonationAlertsMerchandise extends DataObject<
	DonationAlertsMerchandiseData,
	DonationAlertsMerchandiseJson
> {
	/**
	 * Unique merchandise ID on Donation Alerts.
	 */
	public get id(): number {
		return this[rawDataSymbol].id
	}

	/**
	 * Information about the merchant associated with the merchandise.
	 *
	 * @returns An instance of {@link DonationAlertsMerchandiseMerchant} containing merchant details.
	 */
	@Memoize()
	public get merchant(): DonationAlertsMerchandiseMerchant {
		return new DonationAlertsMerchandiseMerchant(this[rawDataSymbol].merchant)
	}

	/**
	 * Unique ID of the merchandise on the merchant's platform.
	 *
	 * @remarks
	 * This identifier is set by the merchant and is unique to their platform or online store.
	 *
	 * @returns The merchant's unique merchandise ID as a string.
	 */
	public get identifier(): string {
		return this[rawDataSymbol].identifier
	}

	/**
	 * Merchandise titles in different locales.
	 *
	 * @remarks
	 * Provides titles for the merchandise across supported locales, including a mandatory
	 * `en_US` title field.
	 *
	 * @returns A {@link DonationAlertsMerchandiseTitleData} object containing localized titles for the merchandise
	 * as values.
	 */
	public get title(): DonationAlertsMerchandiseTitleData {
		return this[rawDataSymbol].title
	}

	/**
	 * Availability status of the merchandise.
	 *
	 * @remarks
	 * Indicates whether the merchandise is active and available for purchase.
	 *
	 * @returns `true` if the merchandise is active; otherwise `false`.
	 */
	public get isActive(): boolean {
		return this[rawDataSymbol].is_active === 1
	}

	/**
	 * Pricing mode for the merchandise.
	 *
	 * @remarks
	 * Indicates whether the revenue (`priceUser` and `priceService`)
	 * is calculated as an absolute amount or a percentage of the total.
	 *
	 * @returns `true` if pricing is percentage-based; otherwise `false`.
	 */
	public get isPercentage(): boolean {
		return this[rawDataSymbol].is_percentage === 1
	}

	/**
	 * The currency used for merchandise prices.
	 *
	 * @remarks
	 * Provides the ISO 4217-formatted currency code for the merchandise prices.
	 *
	 * @returns The currency code as a string.
	 */
	public get currency(): DonationAlertsOutputCurrency {
		return this[rawDataSymbol].currency
	}

	/**
	 * Revenue added to the streamer for each sale of the merchandise.
	 *
	 * @remarks
	 * Shows the amount of money the streamer earns from each sale of the merchandise.
	 *
	 * @returns The revenue amount as a number.
	 */
	public get priceUser(): number {
		return this[rawDataSymbol].price_user
	}

	/**
	 * Revenue added to Donation Alerts for each sale of the merchandise.
	 *
	 * @remarks
	 * Reflects the commission or revenue that Donation Alerts earns per sale.
	 *
	 * @returns The revenue amount as a number.
	 */
	public get priceService(): number {
		return this[rawDataSymbol].price_service
	}

	/**
	 * URL to the merchandise's web page.
	 *
	 * @remarks
	 * If the merchandise does not have a web page, `null` is returned.
	 *
	 * @returns The URL as a string, or `null` if not set.
	 */
	public get url(): string | null {
		return this[rawDataSymbol].url
	}

	/**
	 * URL to the merchandise's image.
	 *
	 * @remarks
	 * If no image is set, `null` is returned.
	 *
	 * @returns The URL to the image as a string, or `null` if not set.
	 */
	public get imageUrl(): string | null {
		return this[rawDataSymbol].img_url
	}

	/**
	 * Merchandising end date.
	 *
	 * @remarks
	 * The date and time at which the merchandise becomes inactive and
	 * unavailable for purchase.
	 *
	 * If no end date is set, `null` is returned.
	 *
	 * @returns A `Date` object indicating the end date, or `null` if not set.
	 */
	public get endDate(): Date | null {
		return mapNullable(this[rawDataSymbol].end_at, (v: string) => new Date(v))
	}

	public override toJSON(): DonationAlertsMerchandiseJson {
		return {
			id: this.id,
			merchant: this.merchant.toJSON(),
			identifier: this.identifier,
			title: this.title,
			isActive: this.isActive,
			isPercentage: this.isPercentage,
			currency: this.currency,
			priceUser: this.priceUser,
			priceService: this.priceService,
			url: this.url,
			imageUrl: this.imageUrl,
			endDate: this.endDate,
		}
	}
}

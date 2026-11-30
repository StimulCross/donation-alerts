import type { DefineEvents } from '@donation-alerts/common/internal'
import type { DonationAlertsDonationEvent } from '../events/donations/donation-alerts-donation-event.js'
import type { DonationAlertsGoalUpdateEvent } from '../events/goals/donation-alerts-goal-update-event.js'
import type { DonationAlertsPollUpdateEvent } from '../events/polls/donation-alerts-poll-update-event.js'

/**
 * Local lifecycle events emitted by {@link EventsClient} for registered users.
 */
export type EventsClientEvents = DefineEvents<{
	/**
	 * A user has connected to the Centrifugo server.
	 */
	connect: [userId: number]

	/**
	 * A user's connection has been closed, with the reason and reconnect intention.
	 */
	disconnect: [userId: number, reason: string, willReconnect: boolean]
}>

/**
 * Local lifecycle events emitted by {@link UserEventsClient}.
 */
export type UserEventsClientEvents = DefineEvents<{
	/**
	 * A connection to the Centrifugo server has been established.
	 */
	connect: []

	/**
	 * The connection has been closed, with the reason and reconnect intention.
	 */
	disconnect: [reason: string, willReconnect: boolean]
}>

/**
 * Remote event payloads supported by channel subscriptions.
 */
export interface UserChannelEvents {
	/**
	 * A donation has been received.
	 */
	'donation': DonationAlertsDonationEvent

	/**
	 * A donation goal has been updated.
	 */
	'goal-update': DonationAlertsGoalUpdateEvent

	/**
	 * A poll has been updated.
	 */
	'poll-update': DonationAlertsPollUpdateEvent
}

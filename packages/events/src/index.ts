export { type ChannelSubscription } from './channel-subscription.js'
export * from './errors/index.js'
export { EventsClient, type EventsClientOptions } from './events-client.js'
export {
	DonationAlertsDonationEvent,
	type DonationAlertsDonationEventJson,
	type DonationEventMessageType,
	type DonationEventNameType,
} from './events/donations/donation-alerts-donation-event.js'

export {
	DonationAlertsGoalUpdateEvent,
	type DonationAlertsGoalUpdateEventJson,
} from './events/goals/donation-alerts-goal-update-event.js'

export {
	DonationAlertsPollOption,
	type DonationAlertsPollOptionJson,
} from './events/polls/donation-alerts-poll-option.js'

export {
	type DonationAlertsPollType,
	DonationAlertsPollUpdateEvent,
	type DonationAlertsPollUpdateEventJson,
} from './events/polls/donation-alerts-poll-update-event.js'
export * from './types/client-events.js'
export { type DisconnectOptions, UserEventsClient } from './user-events-client.js'

export {
	getRawData,
	type Listener,
	type ListenerHandle,
	type UserIdResolvable,
	type UserIdResolvableType,
} from '@donation-alerts/common'

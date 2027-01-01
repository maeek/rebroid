/** Values of the alerts contracts that the browser uses, kept apart from zod. */

/** What Rebroid watches. The part before the dot says what an alert is about. */
export const alertKinds = [
  "host.cpu",
  "host.memory",
  "host.disk",
  "host.temperature",
  "host.away",
  "container.failed",
  "container.unhealthy",
] as const;
export type AlertKind = (typeof alertKinds)[number];

interface RuleNumber {
  readonly default: number;
  readonly min: number;
  readonly max: number;
}

/** What can be set of one kind. A number that is missing here does not apply to it. */
interface AlertRuleDefinition {
  /** In percent, or °C for the temperature. */
  readonly limit?: RuleNumber;
  /** How long it has to last before it is an alert. */
  readonly minutes?: RuleNumber;
}

const percent = { default: 90, min: 1, max: 100 };
/** The history of a host is read for these, one hour back. */
const lasting = { default: 10, min: 1, max: 30 };

export const alertRuleDefinitions: Readonly<
  Record<AlertKind, AlertRuleDefinition>
> = {
  "host.cpu": { limit: percent, minutes: lasting },
  "host.memory": { limit: percent, minutes: lasting },
  // A disk fills slowly and does not empty by itself.
  "host.disk": { limit: percent },
  "host.temperature": {
    limit: { default: 85, min: 30, max: 120 },
    minutes: { ...lasting, default: 5 },
  },
  "host.away": { minutes: { default: 5, min: 1, max: 1_440 } },
  "container.failed": {},
  "container.unhealthy": { minutes: { default: 2, min: 1, max: 1_440 } },
};

/** How a container failed. */
export const alertReasons = ["exited", "restarting"] as const;
export type AlertReason = (typeof alertReasons)[number];

export const alertDestinationTypes = [
  "ntfy",
  "discord",
  "slack",
  "telegram",
  "webhook",
] as const;
export type AlertDestinationType = (typeof alertDestinationTypes)[number];

/** Why a message did not arrive. */
export const alertDeliveryProblems = [
  "unreachable",
  "refused",
  "locked",
] as const;
export type AlertDeliveryProblem = (typeof alertDeliveryProblems)[number];

export const alertLimits = {
  destinations: 20,
  /** Ended alerts that a list shows, and how long they are kept. */
  history: 200,
  historyDays: 90,
  url: 2_048,
  token: 512,
  topic: 64,
  chatId: 64,
  messageTitle: 200,
  /** Longer than any service takes, so that a long error still arrives in part. */
  message: 10_000,
} as const;

/** How many messages workflows and tokens can send to one destination. The alerts of Rebroid itself do not count. */
export const messageLimits = {
  minutes: 10,
  perAccount: 30,
  /** For one step of a workflow or one token. */
  perSource: 20,
} as const;

/** An address that messages can be sent to: HTTP or HTTPS, without a sign-in in it. */
export const isAlertUrl = (value: string): boolean => {
  const url = URL.parse(value);
  return (
    url !== null &&
    (url.protocol === "https:" || url.protocol === "http:") &&
    url.username === "" &&
    url.password === ""
  );
};

export const alertTopicPattern = /^[-_A-Za-z0-9]{1,64}$/;
export const telegramTokenPattern = /^\d{1,20}:[-_A-Za-z0-9]{10,100}$/;
/** The number of a chat, or the public name of a channel. */
export const telegramChatPattern = /^(?:-?\d{1,20}|@[A-Za-z0-9_]{1,63})$/;

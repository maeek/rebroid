import type { Alert } from '@rebroid/core/contracts/alerts';
import type { AlertEvent } from '../persistence/alert.entities';

export interface AlertNews {
  event: AlertEvent;
  alert: Alert;
}

/** What a destination is told at once. */
export interface AlertMessage {
  title: string;
  /** One line for each alert. Empty when the title says it all. */
  lines: string[];
  /** Whether something new is wrong. */
  urgent: boolean;
  news: AlertNews[];
}

const maxLines = 20;

const minutesText = (minutes: number | null) => {
  if (minutes === null) return '';
  return minutes === 1 ? ' for 1 minute' : ` for ${minutes} minutes`;
};

const updateProblem = ({ target, reason }: Alert) => {
  switch (reason) {
    case 'rolled-back':
      return `Container ${target} did not work after its automatic update, so the old one is back`;
    case 'uncertain':
      return `Nobody knows how the automatic update of container ${target} ended`;
    default:
      return `The automatic update of container ${target} failed`;
  }
};

const problemText = (alert: Alert): string => {
  const { kind, target, reason, minutes } = alert;
  const value = alert.value === null ? '' : Math.round(alert.value);
  switch (kind) {
    case 'host.cpu':
      return `CPU at ${value} %, over ${alert.limit} %${minutesText(minutes)}`;
    case 'host.memory':
      return `Memory ${value} % full, over ${alert.limit} %${minutesText(minutes)}`;
    case 'host.disk':
      return `Disk ${target} is ${value} % full`;
    case 'host.temperature':
      return `CPU at ${value} °C, over ${alert.limit} °C${minutesText(minutes)}`;
    case 'host.away':
      return `Not connected${minutesText(minutes)}`;
    case 'container.failed':
      return reason === 'restarting'
        ? `Container ${target} keeps restarting`
        : `Container ${target} stopped with exit code ${value}`;
    case 'container.unhealthy':
      return `Container ${target} is unhealthy`;
    case 'container.update':
      return updateProblem(alert);
  }
};

const recoveryText = ({ kind, target }: Alert): string => {
  switch (kind) {
    case 'host.cpu':
      return 'CPU use is back to normal';
    case 'host.memory':
      return 'Memory use is back to normal';
    case 'host.disk':
      return `Disk ${target} has room again`;
    case 'host.temperature':
      return 'CPU temperature is back to normal';
    case 'host.away':
      return 'Connected again';
    case 'container.failed':
      return `Container ${target} is running again`;
    case 'container.unhealthy':
      return `Container ${target} is healthy again`;
    case 'container.update':
      return `Container ${target} is up to date again`;
  }
};

const lineOf = ({ event, alert }: AlertNews) => {
  const text = event === 'started' ? problemText(alert) : recoveryText(alert);
  return `${alert.hostName ?? 'Rebroid’s server'}: ${text}`;
};

/** Several at once are one message, or a host that fails would send one for each container. */
export const alertMessage = (news: AlertNews[]): AlertMessage => {
  const urgent = news.some(({ event }) => event === 'started');
  const lines = news.map(lineOf);
  if (lines.length === 1) return { title: lines[0], lines: [], urgent, news };
  const more = lines.length - maxLines;
  return {
    title: `${lines.length} changes in Rebroid`,
    lines: [
      ...lines.slice(0, maxLines),
      ...(more > 0 ? [`and ${more} more`] : []),
    ],
    urgent,
    news,
  };
};

export const testMessage = (): AlertMessage => ({
  title: 'Test message from Rebroid',
  lines: ['Alerts will arrive here.'],
  urgent: false,
  news: [],
});

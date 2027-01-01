import type { Alert } from '@rebroid/core/contracts/alerts';
import type { AlertEvent } from '../persistence/alert.entities';

export interface AlertNews {
  event: AlertEvent;
  alert: Alert;
}

/** What a destination is told at once. */
export interface AlertMessage {
  kind: 'alerts' | 'test' | 'message';
  /** Empty when the message has none. */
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
  if (lines.length === 1)
    return { kind: 'alerts', title: lines[0], lines: [], urgent, news };
  const more = lines.length - maxLines;
  return {
    kind: 'alerts',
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
  kind: 'test',
  title: 'Test message from Rebroid',
  lines: ['Alerts will arrive here.'],
  urgent: false,
  news: [],
});

/** What a person or a workflow sends. */
export const plainMessage = (text: string, title = ''): AlertMessage => ({
  kind: 'message',
  title,
  lines: [text],
  urgent: false,
  news: [],
});

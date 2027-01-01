import type { AlertDeliveryProblem } from '@rebroid/core/contracts/alert-values';
import type { AlertTarget } from '@rebroid/core/contracts/alerts';
import type { AlertMessage } from './alert-text';
import { addressOf } from './destination-target';

export interface DeliveryFailure {
  problem: AlertDeliveryProblem;
  status: number | null;
}

const timeoutMs = 10_000;
/** Discord takes 2,000 characters and Telegram 4,096. */
const maxText = 1_900;

const plainText = ({ title, lines }: AlertMessage) =>
  [title, ...lines].filter(Boolean).join('\n').slice(0, maxText);

const ntfyTags = ({ kind, urgent }: AlertMessage) => {
  if (kind === 'message') return [];
  return [urgent ? 'warning' : 'white_check_mark'];
};

/** The characters that Slack reads as markup. */
const escapeForSlack = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

const bodyFor = (target: AlertTarget, message: AlertMessage): object => {
  switch (target.type) {
    case 'ntfy':
      return {
        topic: target.topic,
        ...(message.title && { title: message.title }),
        message: message.lines.join('\n').slice(0, maxText) || message.title,
        priority: message.urgent ? 4 : 3,
        tags: ntfyTags(message),
      };
    case 'discord':
      // A name in it must not call anybody.
      return { content: plainText(message), allowed_mentions: { parse: [] } };
    case 'slack':
      return { text: escapeForSlack(plainText(message)) };
    case 'telegram':
      return { chat_id: target.chatId, text: plainText(message) };
    case 'webhook':
      return {
        event: message.kind,
        text: plainText(message),
        alerts: message.news,
      };
  }
};

const authorizationFor = (target: AlertTarget): string => {
  if (target.type === 'webhook') return target.authorization;
  return target.type === 'ntfy' && target.token ? `Bearer ${target.token}` : '';
};

/**
 * Posts a message. Null when it arrived. The answer is not read, and the
 * address is in no failure, because it is a secret.
 */
export const sendMessage = async (
  target: AlertTarget,
  message: AlertMessage,
): Promise<DeliveryFailure | null> => {
  const authorization = authorizationFor(target);
  try {
    const response = await fetch(addressOf(target), {
      method: 'POST',
      // A redirect could lead the message and its token anywhere.
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        'content-type': 'application/json',
        ...(authorization && { authorization }),
      },
      body: JSON.stringify(bodyFor(target, message)),
    });
    await response.body?.cancel().catch(() => undefined);
    return response.ok ? null : { problem: 'refused', status: response.status };
  } catch {
    return { problem: 'unreachable', status: null };
  }
};

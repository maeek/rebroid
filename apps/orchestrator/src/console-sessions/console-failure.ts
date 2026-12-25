import type { ConsoleCloseReason } from './console-close-reasons';

/** Why a session cannot open or go on, as the browser is told. It carries nothing else, so it is safe to log. */
export class ConsoleFailure extends Error {
  constructor(readonly closeReason: ConsoleCloseReason) {
    super(`The console session failed: ${closeReason}.`);
    this.name = 'ConsoleFailure';
  }
}

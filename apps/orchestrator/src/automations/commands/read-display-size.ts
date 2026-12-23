import type { AutomationCommandContext } from './automation-command.types';
import type { PortsFor } from './target-ports';

/**
 * The display size normalized coordinates refer to. An AI action chose its
 * point on the observation it is bound to, so that observation's size is used;
 * other callers measure the screen now.
 */
export const readDisplaySize = ({
  pointer,
  abortSignal,
  visionSnapshot,
}: AutomationCommandContext & PortsFor<'pointer'>) => {
  const observed = visionSnapshot?.aiImage;
  return observed?.width && observed.height
    ? { width: observed.width, height: observed.height }
    : pointer.size(abortSignal);
};

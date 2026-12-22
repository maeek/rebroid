import type { AgentSession } from '@rebroid/agent-protocol';
import type { HostInfo } from '../contracts/libvirt-host';
import { INVENTORY_FEED, readInventoryFrame } from './inventory-frames';

const TIMEOUT_MS = 15_000;

/** What the daemon behind an agent says of its host. Null when the agent does not reach it in time. */
export const agentHostInfo = (
  session: AgentSession,
): Promise<HostInfo | null> =>
  new Promise((resolve) => {
    let end = () => undefined as void;
    const settle = (info: HostInfo | null) => {
      clearTimeout(timer);
      end();
      resolve(info);
    };
    const timer = setTimeout(() => settle(null), TIMEOUT_MS);
    end = session.watch(INVENTORY_FEED, {
      frame: (line) => {
        try {
          const frame = readInventoryFrame(line);
          if (frame?.type === 'host' && frame.state === 'connected') {
            settle(frame.info);
          }
        } catch {
          settle(null);
        }
      },
      closed: () => settle(null),
    });
  });

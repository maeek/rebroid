import { z } from "zod";
import {
  isRemoteDesktopHost,
  remoteDesktopProblems,
} from "../contracts/remote-desktop-values";
import { targetErrorCodes } from "./target-error";

/** The service of a host agent that connects to the computers on its network that people name. */
export const REMOTE_SERVICE = "remote";

const hostId = z.string();

/** The operations of the service. Each takes the id of the host first. */
export const remoteServiceOperations = {
  /**
   * Bytes to and from a port of a host name or an address. The agent looks the
   * name up and refuses what the stream relay refuses, for each connection.
   */
  "remote.connect": {
    kind: "duplex",
    args: [
      hostId,
      z.string().refine(isRemoteDesktopHost),
      z.int().min(1).max(65_535),
    ],
    /** Longer than the agent takes: 3 s to look a name up and 12 s to connect. */
    deadlineMs: 20_000,
  },
} as const;
export type RemoteServiceOperation = keyof typeof remoteServiceOperations;

export const REMOTE_TARGET_ERROR = "RemoteTargetError";

/** How the service tells why it did not connect. It names no address. */
export const remoteTargetErrorSchema = z.object({
  type: z.literal(REMOTE_TARGET_ERROR),
  code: z.enum([
    ...targetErrorCodes,
    /** The agent is in a network of containers, so it cannot tell what is its host's own. */
    "not_on_host_network",
  ]),
  problem: z.enum(remoteDesktopProblems).nullable().catch(null),
});
export type RemoteTargetFailure = z.output<typeof remoteTargetErrorSchema>;

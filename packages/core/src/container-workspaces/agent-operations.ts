import { z } from "zod";
import { isPrivateNetworkCidr, normalizeIpv4Cidr } from "../firewall/policy";
import { isWorkspaceSubnet } from "./network";

/** The service of a host agent that runs container workspaces on its host, each behind rules of its own firewall service. */
export const WORKSPACES_SERVICE = "workspaces";

const hostId = z.string();
const id = z.uuid();
/** The name of an image with a registry, a tag or a digest. */
const image = z
  .string()
  .regex(/^(?!.*\.\.)[A-Za-z0-9][A-Za-z0-9_./:@-]{0,511}$/);
const nothing = z.null();

/** Why the host runs no workspaces now. Null when it does. */
export const workspaceHostProblems = [
  /** The agent is in a network of containers, so it reaches no workspace. */
  "not_on_host_network",
  /** No firewall service shares a volume with the agent. */
  "no_firewall",
  /** The firewall service does not answer, or has no working firewall. */
  "firewall_unavailable",
  "engine_unavailable",
] as const;
export type WorkspaceHostProblem = (typeof workspaceHostProblems)[number];

const status = z.object({
  /** An agent may be newer than this Rebroid. */
  problem: z
    .enum(workspaceHostProblems)
    .nullable()
    .catch("firewall_unavailable"),
  memory: z.object({
    totalMb: z.number().nullable(),
    freeMb: z.number().nullable(),
  }),
  timeZone: z.string().max(64),
});
export type WorkspaceHostStatus = z.output<typeof status>;

/** What a workspace may connect to. Rebroid, the host and its other containers are never open. */
const policy = z.strictObject({
  allowInternet: z.boolean(),
  allowCidrs: z
    .array(
      z
        .string()
        .refine(
          (cidr) =>
            normalizeIpv4Cidr(cidr) === cidr && isPrivateNetworkCidr(cidr),
        ),
    )
    .max(256),
});
export type WorkspaceHostPolicy = z.output<typeof policy>;

/**
 * All that Rebroid says about a container. What limits it is not among it: the
 * agent adds that itself, and the names of its network and its volume.
 */
const container = z.strictObject({
  id,
  image,
  command: z.array(z.string().max(4_096)).max(64),
  env: z
    .array(
      z
        .string()
        .max(32_768)
        .regex(/^[A-Za-z_][A-Za-z0-9_.-]*=/),
    )
    .max(512),
  subnet: z.string().refine(isWorkspaceSubnet),
  keepsHome: z.boolean(),
  memoryMb: z.int().min(64).max(4_194_304),
  cpus: z.number().min(0.1).max(1_024),
  locksMemory: z.boolean(),
  publicDns: z.boolean(),
  policy,
});
export type WorkspaceHostContainer = z.output<typeof container>;

const listing = z.object({
  ownerId: z.string().max(64),
  containerId: z.string().max(128),
  name: z.string().max(255),
  running: z.boolean(),
});

/** The environment holds secrets of the workspace, so never log it. */
const state = z.object({
  containerId: z.string().max(128),
  startedAt: z.string().max(64).nullable(),
  running: z.boolean(),
  env: z.array(z.string()),
});
export type WorkspaceHostState = z.output<typeof state>;

const pull = z.object({
  phase: z
    .enum([
      "queued",
      "contacting-registry",
      "transferring-layers",
      "pulled",
      "failed",
    ])
    .catch("queued"),
});

const read = <
  const Args extends readonly z.ZodType[],
  Result extends z.ZodType,
>(
  args: Args,
  result: Result,
) => ({ kind: "read" as const, args, result, deadlineMs: 30_000 });
const change = <
  const Args extends readonly z.ZodType[],
  Result extends z.ZodType,
>(
  args: Args,
  result: Result,
) => ({ kind: "change" as const, args, result, deadlineMs: 60_000 });

/** The operations of the service. Each takes the id of the host first. */
export const workspaceServiceOperations = {
  "workspaces.status": read([hostId], status),
  /** The containers of this agent's workspaces, also those that do not run. */
  "workspaces.list": read([hostId], z.array(listing).max(10_000)),
  /** Null when the workspace has no container. */
  "workspaces.inspect": read([hostId, id], state.nullable()),
  /** Downloads the image and answers at once. Null when the engine has it. */
  "workspaces.startPull": change(
    [hostId, image],
    z.object({ id: z.string() }).nullable(),
  ),
  "workspaces.pullProgress": read([hostId, z.uuid()], pull),
  /** What an image on the host has inside, as far as it says so. */
  "workspaces.describeImage": read(
    [hostId, image],
    z.object({
      digest: z.string().nullable(),
      selkiesVersion: z.string().max(64).nullable(),
    }),
  ),
  /** False when something else on the host uses the addresses. */
  "workspaces.createNetwork": change(
    [hostId, id, z.string().refine(isWorkspaceSubnet)],
    z.boolean(),
  ),
  /** Creates the container without starting it, and its home unless it is there. Its network must exist. Answers its id. */
  "workspaces.create": change([hostId, container], z.string().max(128)),
  /** Installs the rules of the workspace, and only then starts its container. */
  "workspaces.start": change([hostId, id], nothing),
  /** Stops the container and keeps it with its rules. */
  "workspaces.stop": change([hostId, id], nothing),
  /** Stops and removes the container, then its network and its rules. Its home stays. */
  "workspaces.clear": change([hostId, id], nothing),
  "workspaces.removeHome": change(
    [hostId, id, z.enum(["kept", "temporary"])],
    nothing,
  ),
  /** Bytes to and from the screen's server of a running workspace, and of nothing else. */
  "workspaces.connect": {
    kind: "duplex",
    args: [hostId, id],
    deadlineMs: 15_000,
  },
} as const;
export type WorkspaceServiceOperation = keyof typeof workspaceServiceOperations;

export const WORKSPACE_HOST_ERROR = "WorkspaceHostError";

export const workspaceHostErrorCodes = [
  ...workspaceHostProblems,
  "not_found",
  "conflict",
  "refused",
  "timeout",
  "failed",
] as const;
export type WorkspaceHostErrorCode = (typeof workspaceHostErrorCodes)[number];

/** How the service tells why it did not do something. The message is one line that is safe to show. */
export const workspaceHostErrorSchema = z.object({
  type: z.literal(WORKSPACE_HOST_ERROR),
  code: z.enum(workspaceHostErrorCodes).catch("failed"),
  message: z.string().max(500),
});

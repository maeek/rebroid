import { z } from "zod";
import { agentCompatibilitySchema } from "../contracts/host-agents";
import { named, request } from "../contracts/schema";
import { placeInZonesSchema } from "../contracts/zones";
import { machineColorKeys } from "../machines/colors";
import { hostKinds, hostStates } from "./common";
import { authorizedKeyAddressPattern, sshUserPattern } from "./limits";

// ---------- requests ----------

const hostName = z
  .string()
  .trim()
  .min(1)
  .max(80)
  // No line breaks.
  .regex(/^.*$/);

/** A host name, an IPv4 address or an IPv6 address in brackets, without a port. */
const reachableHost = /^(?:[a-z\d](?:[a-z\d._-]*[a-z\d])?|\[[\da-f:.]+\])$/i;

/** An origin as a browser shows it, whose scheme may be left out. */
const isAgentAddress = (value: string): boolean => {
  const [, scheme = "https://", authority] =
    /^(https?:\/\/)?([^/]*)\/?$/i.exec(value) ?? [];
  if (!authority || !URL.canParse(`${scheme}${authority}`)) return false;
  // Not a scheme with a default port, which the parser would leave out.
  const { hostname, port } = new URL(`tcp://${authority}`);
  return (
    reachableHost.test(hostname) &&
    port !== "0" &&
    // The URL parser drops or rewrites what does not belong to an address.
    authority.toLowerCase() === `${hostname}${port && `:${port}`}`.toLowerCase()
  );
};

const agentAddress = z
  .string()
  .trim()
  .min(1)
  .max(255)
  .refine(isAgentAddress)
  .meta({
    example: "https://rebroid.example.com",
    description:
      "Where the agent reaches Rebroid: the origin a browser on the host would open, directly or through a reverse proxy. Without a scheme it is https.",
  });

const dockerMeta = {
  description:
    "Whether the command also gives the agent the Docker engine of the host.",
};
const servesDocker = z.boolean().default(false).meta(dockerMeta);

const containerWorkspacesMeta = {
  description:
    "Whether the command also starts the firewall that container workspaces need on the host. It gives the agent Docker too.",
};
const servesContainerWorkspaces = z
  .boolean()
  .default(false)
  .meta(containerWorkspacesMeta);

const virtualMachinesMeta = {
  description:
    "Whether the command gives the agent the libvirt of the host. Without it the host is there for its Docker alone.",
};

const sshAddress = z
  .string()
  .trim()
  .min(1)
  .max(253)
  .regex(/^[A-Za-z0-9._:%-]+$/);
const sshPort = z.int().min(1).max(65_535);
const sshUser = z.string().trim().min(1).max(64).regex(sshUserPattern);
/** An OpenSSH `SHA256:` host key fingerprint, as `ssh-keygen -lf` prints it. */
const hostKeyFingerprint = z
  .string()
  .trim()
  .regex(/^SHA256:[A-Za-z0-9+/]{43}$/);

const zoneIds = placeInZonesSchema.shape.zoneIds.optional().meta({
  description:
    "The zones whose accounts may run machines on it. Without them it goes into the default zone.",
});

export const createAgentHostSchema = request("CreateAgentHostDto", {
  kind: z.literal("agent"),
  name: hostName,
  address: agentAddress,
  virtualMachines: z.boolean().default(true).meta(virtualMachinesMeta),
  docker: servesDocker,
  containerWorkspaces: servesContainerWorkspaces,
  zoneIds,
});

export const createSshHostSchema = request("CreateSshHostDto", {
  kind: z.literal("ssh"),
  name: hostName,
  address: sshAddress.meta({
    example: "kvm1.example.com",
    description: "Where Rebroid reaches the host.",
  }),
  port: sshPort.optional().meta({ default: 22 }),
  username: sshUser.meta({ example: "root" }),
  hostKeyFingerprint: hostKeyFingerprint.optional().meta({
    description:
      "The host key fingerprint, when known. Without it the first connect pins the key the host presents.",
    example: "SHA256:...",
  }),
  zoneIds,
});

export const createHostSchema = z
  .discriminatedUnion("kind", [createAgentHostSchema, createSshHostSchema])
  .meta({
    discriminator: {
      propertyName: "kind",
      mapping: {
        agent: "#/components/schemas/CreateAgentHostDto",
        ssh: "#/components/schemas/CreateSshHostDto",
      },
    },
  });
export type CreateHost = z.output<typeof createHostSchema>;

export const enrolHostSchema = request("EnrolHostDto", {
  address: agentAddress,
  docker: servesDocker,
  containerWorkspaces: servesContainerWorkspaces,
});
export type EnrolHost = z.output<typeof enrolHostSchema>;

/** Without an id, as every query: see `publicKeyQuerySchema`. */
export const agentCommandQuerySchema = z.strictObject({
  virtualMachines: z
    .enum(["true", "false"])
    .default("true")
    .transform((value) => value === "true")
    .meta(virtualMachinesMeta),
  docker: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true")
    .meta(dockerMeta),
  containerWorkspaces: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true")
    .meta(containerWorkspacesMeta),
});
export type AgentCommandQuery = z.output<typeof agentCommandQuerySchema>;

/** The caller refuses a change without a field. The address and what follows it belong to an SSH host. */
export const updateHostSchema = request("UpdateHostDto", {
  name: hostName.optional(),
  color: z.enum(machineColorKeys).optional(),
  enabled: z.boolean().optional(),
  virtualMachines: z.boolean().optional().meta({
    description:
      "Agent hosts only. Whether Rebroid shows and controls its virtual machines.",
  }),
  docker: z.boolean().optional().meta({
    description:
      "Agent hosts only. Whether Rebroid shows and controls its Docker.",
  }),
  remoteDesktops: z.boolean().optional().meta({
    description:
      "Agent hosts only. Whether remote desktops may connect from it, which opens its network to whoever may add one and has a zone with the agent.",
  }),
  address: sshAddress.optional().meta({ description: "SSH hosts only." }),
  port: sshPort.optional().meta({ description: "SSH hosts only." }),
  username: sshUser.optional().meta({ description: "SSH hosts only." }),
  hostKeyFingerprint: hostKeyFingerprint.optional().meta({
    description: "SSH hosts only. Pins this host key fingerprint.",
  }),
});
export type UpdateHost = z.output<typeof updateHostSchema>;

export const acceptHostKeySchema = request("AcceptHostKeyDto", {
  fingerprint: hostKeyFingerprint.meta({
    description: "The fingerprint the admin confirmed.",
    example: "SHA256:...",
  }),
});
export type AcceptHostKey = z.output<typeof acceptHostKeySchema>;

/**
 * `from` comes as one comma-separated text or as a repeated parameter. A query
 * has no id: behind a reference, the document would not list its parameters.
 */
export const publicKeyQuerySchema = z.strictObject({
  from: z
    .preprocess(
      (value) =>
        typeof value === "string"
          ? value.split(",").map((part) => part.trim())
          : value,
      z.array(z.string().regex(authorizedKeyAddressPattern)).max(32),
    )
    .optional()
    .meta({
      description:
        "Comma-separated addresses for from= in the suggested line. Never detected.",
      example: "192.0.2.10,198.51.100.0/24",
    }),
});
export type PublicKeyQuery = z.output<typeof publicKeyQuerySchema>;

// ---------- answers ----------

const dateTime = z.string().meta({ format: "date-time" });

const hostStateSchema = named("HostStateDto", {
  state: z.enum(hostStates),
  since: dateTime.optional(),
  reason: named("HostReasonDto", {
    code: z.string().meta({ example: "connection-refused" }),
    message: z.string(),
  }).optional(),
  info: named("HostInfoDto", {
    hostname: z.string(),
    libvirtVersion: z.string().meta({ example: "10.2.0" }),
    qemuVersion: z.string().meta({ example: "8.2.0" }),
    kvm: z.boolean(),
  }).optional(),
});

const hostAgentSchema = named("HostAgentDto", {
  version: z.string(),
  address: z.string().meta({
    description: "Where the connection of the agent comes from.",
  }),
  duplicate: named("HostAgentDuplicateDto", {
    at: dateTime,
    address: z.string(),
  })
    .nullable()
    .meta({
      description:
        "The last other agent refused because this one is connected.",
    }),
  services: z
    .array(z.string())
    .optional()
    .meta({
      description:
        "What the agent serves: libvirt, and engine when it has the Docker engine of the host.",
      example: ["libvirt", "engine"],
    }),
  compatibility: agentCompatibilitySchema.optional(),
});

const hostOpenEnrolmentSchema = named("HostOpenEnrolmentDto", {
  refusal: named("HostEnrolmentRefusalDto", {
    reason: z.enum(["incompatible", "not-ready", "other-host"]).meta({
      description:
        "incompatible: it speaks a protocol this version does not. not-ready: it did not reach libvirt. other-host: it runs on another machine than the SSH host.",
    }),
    at: dateTime,
    address: z.string(),
  })
    .nullable()
    .meta({
      description:
        "The last agent that used the command and did not get the host.",
    }),
});

const hostSshSchema = named("HostSshDto", {
  address: z.string(),
  port: z.number(),
  username: z.string(),
  pinnedFingerprint: z.string().nullable().meta({
    description: "Null until the first connect pins the key of the host.",
  }),
  presentedFingerprint: z.string().nullable().meta({
    description:
      "The key the host presents while its state is host-key-changed.",
  }),
  keyAuthorized: z.boolean().meta({
    description:
      "True once the host has connected with its key. The key is then never returned again; generate a new one instead.",
  }),
});

export const hostSchema = named("HostDto", {
  id: z.string(),
  name: z.string(),
  color: z.enum(machineColorKeys).meta({
    description: "The color that tells the host apart in lists.",
  }),
  kind: z.enum(hostKinds),
  enabled: z.boolean(),
  virtualMachines: z.boolean().meta({
    description:
      "Whether Rebroid uses its virtual machines. Always true for a host that is not an agent.",
  }),
  docker: z.boolean().meta({
    description:
      "Whether Rebroid uses the Docker engine that its agent may serve. Always true for a host that is not an agent.",
  }),
  remoteDesktops: z.boolean().meta({
    description:
      "Whether remote desktops may connect from it. Always false for a host that is not an agent: Rebroid's own needs no switch, and SSH cannot.",
  }),
  agent: hostAgentSchema.nullable().meta({
    description:
      "Null while no agent is connected, and always for a host of another kind.",
  }),
  openEnrolment: hostOpenEnrolmentSchema.nullable().meta({
    description:
      "Set while no agent has taken the host over with its newest enrolment command.",
  }),
  ssh: hostSshSchema
    .nullable()
    .meta({ description: "Null for a host of another kind." }),
  state: hostStateSchema,
});
export type Host = z.output<typeof hostSchema>;

export const hostListSchema = z.array(hostSchema);

export const hostPublicKeySchema = named("HostPublicKeyDto", {
  publicKey: z.string().meta({ example: "ssh-ed25519 AAAA..." }),
  authorizedKey: z.string().meta({
    description:
      "A suggested authorized_keys line: restrict,port-forwarding, an optional from= list and the forced virt-ssh-helper command.",
  }),
  suggestedSshdConfig: z.string().meta({
    description:
      "Optional hardening: a suggested sshd_config Match block for the host’s SSH user. It closes reverse forwards, X11 and the tty. Local TCP forwarding stays open, because OpenSSH refuses the Unix-socket channels consoles use when it is closed.",
  }),
  pending: z.boolean().meta({
    description:
      "True for a re-keyed key that has not connected yet; the old key stays in use until it does.",
  }),
});
export type HostPublicKey = z.output<typeof hostPublicKeySchema>;

export const hostAgentCommandSchema = named("HostAgentCommandDto", {
  command: z.string().meta({
    description:
      "The docker run command that starts an agent. <token> stands for the token until there is one.",
  }),
  compose: z
    .string()
    .meta({ description: "A Compose file that does the same." }),
});
export type HostAgentCommand = z.output<typeof hostAgentCommandSchema>;

/** Holds a secret and works once. */
export const hostEnrolmentSchema = named("HostEnrolmentDto", {
  ...hostAgentCommandSchema.shape,
  expiresAt: dateTime,
});
export type HostEnrolment = z.output<typeof hostEnrolmentSchema>;

export const createdHostSchema = named("CreatedHostDto", {
  host: hostSchema,
  enrolment: hostEnrolmentSchema
    .nullable()
    .meta({ description: "Null for an SSH host." }),
  publicKey: hostPublicKeySchema.nullable().meta({
    description: "The key to authorize on an SSH host. Null for an agent host.",
  }),
});
export type CreatedHost = z.output<typeof createdHostSchema>;

const cpuTime = (kind: string) =>
  z
    .number()
    .meta({ description: `Cumulative ${kind} CPU time in nanoseconds.` });
const kibibytes = z.number().meta({ description: "Kibibytes." });

/** A host's live CPU and memory. The CPU times are counters: subtract two samples for a load. */
export const hostResourcesSchema = named("HostResourcesDto", {
  collectedAt: dateTime,
  cpuCount: z.number().meta({ description: "Logical CPUs." }),
  cpu: named("HostCpuDto", {
    userNs: cpuTime("user"),
    kernelNs: cpuTime("kernel"),
    idleNs: cpuTime("idle"),
    iowaitNs: cpuTime("I/O wait"),
  }),
  memory: named("HostMemoryDto", {
    totalKib: kibibytes,
    freeKib: kibibytes,
    buffersKib: kibibytes,
    cachedKib: kibibytes,
  }),
});
export type HostResources = z.output<typeof hostResourcesSchema>;

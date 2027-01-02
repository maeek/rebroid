import { workspaceKind } from "./naming";

/** The port of Selkies' web server, which only the stream relay or the agent of the host connects to. */
export const workspaceStreamPort = 3_000;

export const workspaceHomeFolder = "/config";

/**
 * A container with a gateway may ask for names only through it, which the DNS
 * servers of the host and its network are not behind. One that may connect to
 * nothing gets them too, and cannot reach them: the engine would ask a server
 * on the host's loopback address by itself, past the firewall, and lookups can
 * carry data out.
 */
const publicDnsServers = ["1.1.1.1", "9.9.9.9"];

export interface WorkspaceContainer {
  id: string;
  /** Of its container and its network. */
  name: string;
  image: string;
  /** Empty for that of the image. */
  command: string[];
  env: string[];
  address: string;
  homeVolume: string;
  memoryMb: number;
  cpus: number;
  /** Whether its app keeps secrets out of the swap. */
  locksMemory: boolean;
  publicDns: boolean;
  labels?: Record<string, string>;
}

/**
 * The container of a workspace as every engine gets it. Its user can become
 * root inside, so everything that limits it is here and enforced by the
 * engine, and nobody can ask for less.
 */
export const workspaceContainerSpec = ({
  id,
  name,
  image,
  command,
  env,
  address,
  homeVolume,
  memoryMb,
  cpus,
  locksMemory,
  publicDns,
  labels,
}: WorkspaceContainer) => ({
  owner: { kind: workspaceKind, id },
  name,
  image,
  ...(command.length > 0 && { command }),
  env,
  ...(labels && { labels }),
  exposedTcpPorts: [workspaceStreamPort],
  network: { name, ipv4: address },
  ...(publicDns && { dnsServers: publicDnsServers }),
  volumes: [{ name: homeVolume, target: workspaceHomeFolder }],
  memoryBytes: memoryMb * 1024 ** 2,
  cpus,
  disableIpv6: true,
  requiredDevices: [],
  optionalDevices: [],
  securityOptions: ["no-new-privileges"],
  shmBytes: 1024 ** 3,
  pidsLimit: 2_048,
  capDrop: ["ALL"],
  // What the image's start-up needs to prepare the home folder and drop to its user.
  capAdd: [
    "CHOWN",
    "DAC_OVERRIDE",
    "FOWNER",
    "FSETID",
    "SETUID",
    "SETGID",
    "KILL",
    ...(locksMemory ? ["IPC_LOCK"] : []),
  ],
  logLimit: { maxSize: "10m", maxFiles: 3 },
});

import { isReservedWorkspaceVariable } from '@rebroid/core/contracts/container-workspace-values';
import type { WorkspaceTemplateSettings } from '@rebroid/core/contracts/container-workspaces';
import { parseAllowCidrs } from '@rebroid/core/firewall/policy';
import type { ManagedContainerSpec } from '../../docker/contracts/managed-containers.port';
import type { StartImage } from '../catalog/workspace-images';
import type { ContainerWorkspace } from '../persistence/container-workspace.entity';
import { workspaceOwner } from '../workspace-kind';
import type { WorkspaceNetwork } from './workspace-policy';

const masterTokenVariable = 'SELKIES_MASTER_TOKEN';

/** Turns on the interface of Selkies through which a program uses the screen, for the holder of this token alone. */
const inputTokenVariable = 'SELKIES_COMPUTER_USE_TOKEN';

const homeFolder = '/config';

/** Names the folder that Selkies reads files from and writes them to. Its paths are relative to it. */
const sharedFolderVariable = 'SELKIES_FILE_MANAGER_PATH';

/**
 * What an image of linuxserver.io reads to take the terminal, the file manager
 * or the menus from its desktop.
 */
const lockdownVariable =
  /^(?:HARDEN_\w+|DISABLE_(?:MOUSE_BUTTONS|OPEN_TOOLS|TERMINALS))=(?!false$)./i;

const fileTransfersOf = ({
  uploads,
  downloads,
}: Pick<ContainerWorkspace, 'downloads' | 'uploads'>) =>
  [uploads && 'upload', downloads && 'download'].filter(Boolean).join() ||
  'none';

/** The port of Selkies' web server, which only the stream relay connects to. */
const streamPort = 3_000;

/**
 * A container with a gateway may ask for names only through it, which the DNS
 * servers of the host and its network are not behind. One that may connect to
 * nothing gets them too, and cannot reach them: the engine would ask a server
 * on the host's loopback address by itself, past the firewall, and lookups can
 * carry data out.
 */
const publicDnsServers = ['1.1.1.1', '9.9.9.9'];

/**
 * What the template adds to one start. It may hold secrets, so it goes into
 * the container and nowhere else: not on the row, in a view, an event or a log.
 */
export type WorkspaceStartup = Pick<
  WorkspaceTemplateSettings,
  'appArguments' | 'command' | 'environment'
>;

export interface WorkspaceContainerInput {
  workspace: Pick<
    ContainerWorkspace,
    | 'address'
    | 'clipboard'
    | 'cpus'
    | 'downloads'
    | 'homeVolume'
    | 'id'
    | 'memoryMb'
    | 'networkName'
    | 'uploads'
  > &
    WorkspaceNetwork;
  image: StartImage;
  startup: WorkspaceStartup;
  /** Lets its holder admit viewers. It lives in the container's environment and nowhere else. */
  masterToken: string;
  /** Lets its holder use the screen for a workflow. The master token does not. */
  inputToken: string;
  /** For a template that sets no TZ. */
  timeZone: string;
}

const asksPublicDns = ({
  allowCidrs,
  allowInternet,
  egressGatewayId,
}: WorkspaceNetwork) =>
  egressGatewayId !== null ||
  (!allowInternet && parseAllowCidrs(allowCidrs).length === 0);

const startupVariables = (
  { argumentsVariable }: StartImage,
  { appArguments, environment }: WorkspaceStartup,
  timeZone: string,
) => {
  // A request with one is refused. This is for whatever else may write a template.
  const reserved = environment.find(({ name }) =>
    isReservedWorkspaceVariable(name),
  );
  if (reserved)
    throw new Error(`A template cannot set the variable ${reserved.name}.`);
  return [
    ...(environment.some(({ name }) => name === 'TZ')
      ? []
      : [`TZ=${timeZone}`]),
    ...(argumentsVariable && appArguments
      ? [`${argumentsVariable}=${appArguments}`]
      : []),
    ...environment.map(({ name, value }) => `${name}=${value}`),
  ];
};

/**
 * The container of a workspace. Its user can become root inside, so everything
 * here that limits it is enforced by the engine; the Selkies settings only
 * switch off what Rebroid does not offer.
 */
export const workspaceContainerSpec = ({
  workspace,
  image,
  startup,
  masterToken,
  inputToken,
  timeZone,
}: WorkspaceContainerInput): ManagedContainerSpec => ({
  owner: workspaceOwner(workspace.id),
  name: workspace.networkName,
  image: image.reference,
  ...(startup.command.length > 0 && { command: startup.command }),
  env: [
    `${masterTokenVariable}=${masterToken}`,
    `${inputTokenVariable}=${inputToken}`,
    // The image of calibre sets another one.
    `CUSTOM_PORT=${streamPort}`,
    // The relay sends this origin. No page has it.
    'SELKIES_ALLOWED_ORIGINS=https://stream.rebroid.internal',
    // WebRTC would use a TURN server on the internet.
    'SELKIES_MODE=websockets',
    'SELKIES_ENABLE_DUAL_MODE=false',
    'SELKIES_ENABLE_BASIC_AUTH=false',
    // The first is the default. A browser that cannot decode it asks for the second.
    'SELKIES_ENCODER=h264enc,jpeg',
    // Constant quality, the default of the images, follows the speed of the link
    // only with some encoders.
    'SELKIES_RATE_CONTROL_MODE=cbr',
    // Rebroid refuses files by itself too. Only the container can refuse the clipboard.
    `SELKIES_FILE_TRANSFERS=${fileTransfersOf(workspace)}`,
    // Who may open more of it than Downloads is up to the orchestrator.
    `${sharedFolderVariable}=${homeFolder}`,
    `SELKIES_ENABLE_CLIPBOARD=${workspace.clipboard}`,
    'SELKIES_COMMAND_ENABLED=false|locked',
    'SELKIES_MICROPHONE_ENABLED=false|locked',
    'SELKIES_SECOND_SCREEN=false|locked',
    // No page can change this one, and the image's start-up knows only a plain `false`.
    'SELKIES_PRINTING_ENABLED=false',
    'START_DOCKER=false',
    'DISABLE_SUDO=true',
    'NO_GAMEPAD=true',
    'NO_WEBCAM=true',
    ...startupVariables(image, startup, timeZone),
  ],
  exposedTcpPorts: [streamPort],
  network: { name: workspace.networkName, ipv4: workspace.address },
  ...(asksPublicDns(workspace) && { dnsServers: publicDnsServers }),
  volumes: [{ name: workspace.homeVolume, target: homeFolder }],
  memoryBytes: workspace.memoryMb * 1024 ** 2,
  cpus: workspace.cpus,
  disableIpv6: true,
  requiredDevices: [],
  optionalDevices: [],
  securityOptions: ['no-new-privileges'],
  shmBytes: 1024 ** 3,
  pidsLimit: 2_048,
  capDrop: ['ALL'],
  // What the image's start-up needs to prepare the home folder and drop to its user.
  capAdd: [
    'CHOWN',
    'DAC_OVERRIDE',
    'FOWNER',
    'FSETID',
    'SETUID',
    'SETGID',
    'KILL',
    ...(image.locksMemory ? ['IPC_LOCK'] : []),
  ],
  logLimit: { maxSize: '10m', maxFiles: 3 },
});

const variableOf = (env: readonly string[], name: string) =>
  env.find((entry) => entry.startsWith(`${name}=`))?.slice(name.length + 1) ||
  null;

/** The master token of a running container, from the environment that an inspect returns. */
export const masterTokenOf = (env: readonly string[]) =>
  variableOf(env, masterTokenVariable);

/** Null for a container that an earlier release started, which takes no input from programs. */
export const inputTokenOf = (env: readonly string[]) =>
  variableOf(env, inputTokenVariable);

export const timeZoneOf = (env: readonly string[]) =>
  variableOf(env, 'TZ') ?? 'Etc/UTC';

/** Whether a running container serves files from the home folder. One of an earlier release serves Downloads alone. */
export const servesHomeFolder = (env: readonly string[]) =>
  variableOf(env, sharedFolderVariable) === homeFolder;

/** Whether the template or the image keeps the user of the desktop away from its files. */
export const isLockedDown = (env: readonly string[]) =>
  env.some((entry) => lockdownVariable.test(entry));

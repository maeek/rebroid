import type {
  AgentCommand,
  AgentCommandOptions,
} from '../contracts/libvirt-hosts.port';

const dockerSocket = '/var/run/docker.sock:/var/run/docker.sock';

const libvirtMounts = [
  '/var/run/libvirt:/var/run/libvirt',
  '/var/lib/libvirt/qemu:/var/lib/libvirt/qemu:ro',
];

/**
 * The GPUs that encode consoles. As a mount with a rule and not as a device,
 * because an agent with a device does not start on a host without a GPU.
 */
const gpuMount = '/dev/dri:/dev/dri';
const gpuRule = 'c 226:* rw';

const firewallName = 'rebroid-host-firewall';
/** The agent and the firewall beside it meet here and nowhere else. */
const firewallMount = `${firewallName}:/run/rebroid-firewall`;

/** What a container may do and use. Everything else of it is read-only. */
interface Limits {
  capabilities: readonly string[];
  /** Folders in memory, for what it writes outside its volumes. */
  tmpfs: readonly string[];
  memory: string;
  processes: number;
}

/**
 * The agent is root, because the sockets of the host belong to root or to
 * groups with other numbers on each host, but keeps few rights of root:
 * - files and sockets that belong to somebody else, such as the consoles of
 *   QEMU and a state directory that a person made;
 * - with virtual machines, to start the encoders of consoles as nobody, and to
 *   stop them.
 * An encoder takes about 60 MB for a screen of 1920×1080 and 130 MB for 4K, and
 * up to one for each processor runs.
 */
const agentLimits = (virtualMachines: boolean): Limits => ({
  capabilities: [
    'DAC_OVERRIDE',
    'FOWNER',
    ...(virtualMachines ? ['SETUID', 'SETGID', 'KILL'] : []),
  ],
  tmpfs: ['/tmp:size=64m'],
  memory: '2g',
  processes: 4096,
});

const firewallLimits: Limits = {
  capabilities: ['NET_ADMIN', 'NET_RAW'],
  // The lock of iptables is in /run.
  tmpfs: ['/run:size=1m', '/tmp:size=1m'],
  memory: '256m',
  processes: 256,
};

const logSize = '10m';
const logFiles = 3;

const limitOptions = (limits: Limits) =>
  [
    '--read-only',
    ...limits.tmpfs.map((folder) => `--tmpfs ${folder}`),
    '--cap-drop ALL',
    ...limits.capabilities.map((name) => `--cap-add ${name}`),
    '--security-opt no-new-privileges:true',
    // The same for both, so that it does not go on in the swap.
    `--memory ${limits.memory} --memory-swap ${limits.memory}`,
    `--pids-limit ${limits.processes}`,
    `--log-driver json-file --log-opt max-size=${logSize} --log-opt max-file=${logFiles}`,
  ]
    .map((option) => `  ${option} \\\n`)
    .join('');

const limitKeys = (limits: Limits) => `    read_only: true
    tmpfs: [${limits.tmpfs.map((folder) => `'${folder}'`).join(', ')}]
    cap_drop: [ALL]
    cap_add: [${limits.capabilities.join(', ')}]
    security_opt: ['no-new-privileges:true']
    mem_limit: ${limits.memory}
    memswap_limit: ${limits.memory}
    pids_limit: ${limits.processes}
    logging:
      driver: json-file
      options: { max-size: ${logSize}, max-file: '${logFiles}' }
`;

const firewallCommand = (image: string) =>
  `docker run -d --name ${firewallName} --restart unless-stopped \\
  --network host \\
${limitOptions(firewallLimits)}  -v ${firewallMount} \\
  ${image} host-firewall`;

const firewallService = (image: string) => `  ${firewallName}:
    image: ${image}
    container_name: ${firewallName}
    command: [host-firewall]
    restart: unless-stopped
    network_mode: host
${limitKeys(firewallLimits)}    volumes:
      - ${firewallMount}
`;

/**
 * The least that runs an agent for what it serves, for `docker run` and for
 * Compose. It needs the host's network to reach the guests of a libvirt NAT
 * network, and listens on nothing there. Container workspaces need a firewall,
 * which is a container of its own: the agent has no right to change the rules
 * of its host.
 */
export const enrolmentCommand = (
  images: { agent: string; app: string },
  token: string,
  options: AgentCommandOptions,
): AgentCommand => {
  const { virtualMachines, containerWorkspaces } = options;
  const mounts = [
    'rebroid-host-agent:/var/lib/rebroid-agent',
    ...(virtualMachines ? [...libvirtMounts, gpuMount] : []),
    ...(options.docker || containerWorkspaces ? [dockerSocket] : []),
    ...(containerWorkspaces ? [firewallMount] : []),
  ];
  const limits = agentLimits(virtualMachines);
  const agentCommand = `docker run -d --name rebroid-host-agent --restart unless-stopped --stop-timeout 90 \\
  --network host \\
${limitOptions(limits)}${mounts.map((mount) => `  -v ${mount} \\\n`).join('')}${virtualMachines ? `  --device-cgroup-rule '${gpuRule}' \\\n` : ''}  -e REBROID_AGENT_TOKEN=${token} \\
  ${images.agent}`;
  return {
    command: containerWorkspaces
      ? `${agentCommand}\n${firewallCommand(images.app)}`
      : agentCommand,
    compose: `services:
  rebroid-host-agent:
    image: ${images.agent}
    container_name: rebroid-host-agent
    restart: unless-stopped
    stop_grace_period: 90s
    network_mode: host
${limitKeys(limits)}    environment:
      REBROID_AGENT_TOKEN: ${token}
    volumes:
${mounts.map((mount) => `      - ${mount}\n`).join('')}${virtualMachines ? `    device_cgroup_rules: ['${gpuRule}']\n` : ''}${containerWorkspaces ? firewallService(images.app) : ''}volumes:
  rebroid-host-agent:
${containerWorkspaces ? `  ${firewallName}:\n` : ''}`,
  };
};

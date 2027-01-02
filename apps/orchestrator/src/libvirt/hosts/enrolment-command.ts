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
const firewallCapabilities = ['NET_ADMIN', 'NET_RAW'];

const firewallCommand = (image: string) =>
  `docker run -d --name ${firewallName} --restart unless-stopped \\
  --network host \\
  --cap-drop ALL \\
${firewallCapabilities.map((name) => `  --cap-add ${name} \\\n`).join('')}  --security-opt no-new-privileges \\
  -v ${firewallMount} \\
  ${image} host-firewall`;

const firewallService = (image: string) => `  ${firewallName}:
    image: ${image}
    container_name: ${firewallName}
    command: [host-firewall]
    restart: unless-stopped
    network_mode: host
    cap_drop: [ALL]
    cap_add: [${firewallCapabilities.join(', ')}]
    security_opt: ['no-new-privileges:true']
    volumes:
      - ${firewallMount}
`;

/**
 * The least that runs an agent for what it serves, for `docker run` and for
 * Compose. It needs the host's network to reach the guests of a libvirt NAT
 * network, and listens on nothing there. It has no `--cap-drop` or
 * `--read-only`, because nobody has tried an agent with them on a real host.
 * Container workspaces need a firewall, which is a container of its own: the
 * agent has no right to change the rules of its host.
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
  const agentCommand = `docker run -d --name rebroid-host-agent --restart unless-stopped --stop-timeout 90 \\
  --network host \\
${mounts.map((mount) => `  -v ${mount} \\\n`).join('')}${virtualMachines ? `  --device-cgroup-rule '${gpuRule}' \\\n` : ''}  -e REBROID_AGENT_TOKEN=${token} \\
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
    environment:
      REBROID_AGENT_TOKEN: ${token}
    volumes:
${mounts.map((mount) => `      - ${mount}\n`).join('')}${virtualMachines ? `    device_cgroup_rules: ['${gpuRule}']\n` : ''}${containerWorkspaces ? firewallService(images.app) : ''}volumes:
  rebroid-host-agent:
${containerWorkspaces ? `  ${firewallName}:\n` : ''}`,
  };
};

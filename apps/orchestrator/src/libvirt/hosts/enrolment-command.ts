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

/**
 * The least that runs an agent for what it serves, for `docker run` and for
 * Compose. It needs the host's network to reach the guests of a libvirt NAT
 * network, and listens on nothing there. It has no `--cap-drop` or
 * `--read-only`, because nobody has tried an agent with them on a real host.
 */
export const enrolmentCommand = (
  image: string,
  token: string,
  { virtualMachines, docker }: AgentCommandOptions,
): AgentCommand => {
  const mounts = [
    'rebroid-host-agent:/var/lib/rebroid-agent',
    ...(virtualMachines ? [...libvirtMounts, gpuMount] : []),
    ...(docker ? [dockerSocket] : []),
  ];
  return {
    command: `docker run -d --name rebroid-host-agent --restart unless-stopped --stop-timeout 90 \\
  --network host \\
${mounts.map((mount) => `  -v ${mount} \\\n`).join('')}${virtualMachines ? `  --device-cgroup-rule '${gpuRule}' \\\n` : ''}  -e REBROID_AGENT_TOKEN=${token} \\
  ${image}`,
    compose: `services:
  rebroid-host-agent:
    image: ${image}
    container_name: rebroid-host-agent
    restart: unless-stopped
    stop_grace_period: 90s
    network_mode: host
    environment:
      REBROID_AGENT_TOKEN: ${token}
    volumes:
${mounts.map((mount) => `      - ${mount}\n`).join('')}${virtualMachines ? `    device_cgroup_rules: ['${gpuRule}']\n` : ''}volumes:
  rebroid-host-agent:
`,
  };
};

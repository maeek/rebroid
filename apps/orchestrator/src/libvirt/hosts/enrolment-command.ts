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
    ...(virtualMachines ? libvirtMounts : []),
    ...(docker ? [dockerSocket] : []),
  ];
  return {
    command: `docker run -d --name rebroid-host-agent --restart unless-stopped --stop-timeout 90 \\
  --network host \\
${mounts.map((mount) => `  -v ${mount} \\\n`).join('')}  -e REBROID_AGENT_TOKEN=${token} \\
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
${mounts.map((mount) => `      - ${mount}\n`).join('')}volumes:
  rebroid-host-agent:
`,
  };
};

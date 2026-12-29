import type {
  AgentCommand,
  AgentCommandOptions,
} from '../contracts/libvirt-hosts.port';

const dockerSocket = '/var/run/docker.sock:/var/run/docker.sock';

/**
 * The least that runs an agent on a libvirt host, for `docker run` and for
 * Compose. It needs the host's network to reach the guests of a libvirt NAT
 * network, and listens on nothing there. It has no `--cap-drop` or
 * `--read-only`, because nobody has tried an agent with them on a real host.
 */
export const enrolmentCommand = (
  image: string,
  token: string,
  { docker }: AgentCommandOptions,
): AgentCommand => ({
  command: `docker run -d --name rebroid-host-agent --restart unless-stopped --stop-timeout 90 \\
  --network host \\
  -v rebroid-host-agent:/var/lib/rebroid-agent \\
  -v /var/run/libvirt:/var/run/libvirt \\
  -v /var/lib/libvirt/qemu:/var/lib/libvirt/qemu:ro \\
${docker ? `  -v ${dockerSocket} \\\n` : ''}  -e REBROID_AGENT_TOKEN=${token} \\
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
      - rebroid-host-agent:/var/lib/rebroid-agent
      - /var/run/libvirt:/var/run/libvirt
      - /var/lib/libvirt/qemu:/var/lib/libvirt/qemu:ro
${docker ? `      - ${dockerSocket}\n` : ''}volumes:
  rebroid-host-agent:
`,
});

import type { AgentCommand } from '../contracts/libvirt-hosts.port';

/** The least that runs an agent on a libvirt host, for `docker run` and for Compose. */
export const enrolmentCommand = (
  image: string,
  token: string,
): AgentCommand => ({
  command: `docker run -d --name rebroid-host-agent --restart unless-stopped \\
  -v rebroid-host-agent:/var/lib/rebroid-agent \\
  -v /var/run/libvirt:/var/run/libvirt \\
  -v /var/lib/libvirt/qemu:/var/lib/libvirt/qemu:ro \\
  -e REBROID_AGENT_TOKEN=${token} \\
  ${image}`,
  compose: `services:
  rebroid-host-agent:
    image: ${image}
    container_name: rebroid-host-agent
    restart: unless-stopped
    environment:
      REBROID_AGENT_TOKEN: ${token}
    volumes:
      - rebroid-host-agent:/var/lib/rebroid-agent
      - /var/run/libvirt:/var/run/libvirt
      - /var/lib/libvirt/qemu:/var/lib/libvirt/qemu:ro
volumes:
  rebroid-host-agent:
`,
});

import { enrolmentCommand } from './enrolment-command';

const image = 'registry.example/host-agent:v1.2.3';

describe('enrolmentCommand', () => {
  it('runs the agent in the network of the host', () => {
    expect(enrolmentCommand(image, 'rbh1_x', { docker: false })).toEqual({
      command: String.raw`docker run -d --name rebroid-host-agent --restart unless-stopped --stop-timeout 90 \
  --network host \
  -v rebroid-host-agent:/var/lib/rebroid-agent \
  -v /var/run/libvirt:/var/run/libvirt \
  -v /var/lib/libvirt/qemu:/var/lib/libvirt/qemu:ro \
  -e REBROID_AGENT_TOKEN=rbh1_x \
  registry.example/host-agent:v1.2.3`,
      compose: `services:
  rebroid-host-agent:
    image: registry.example/host-agent:v1.2.3
    container_name: rebroid-host-agent
    restart: unless-stopped
    stop_grace_period: 90s
    network_mode: host
    environment:
      REBROID_AGENT_TOKEN: rbh1_x
    volumes:
      - rebroid-host-agent:/var/lib/rebroid-agent
      - /var/run/libvirt:/var/run/libvirt
      - /var/lib/libvirt/qemu:/var/lib/libvirt/qemu:ro
volumes:
  rebroid-host-agent:
`,
    });
  });

  it('adds the Docker socket when the agent serves Docker too', () => {
    expect(enrolmentCommand(image, 'rbh1_x', { docker: true })).toEqual({
      command: String.raw`docker run -d --name rebroid-host-agent --restart unless-stopped --stop-timeout 90 \
  --network host \
  -v rebroid-host-agent:/var/lib/rebroid-agent \
  -v /var/run/libvirt:/var/run/libvirt \
  -v /var/lib/libvirt/qemu:/var/lib/libvirt/qemu:ro \
  -v /var/run/docker.sock:/var/run/docker.sock \
  -e REBROID_AGENT_TOKEN=rbh1_x \
  registry.example/host-agent:v1.2.3`,
      compose: `services:
  rebroid-host-agent:
    image: registry.example/host-agent:v1.2.3
    container_name: rebroid-host-agent
    restart: unless-stopped
    stop_grace_period: 90s
    network_mode: host
    environment:
      REBROID_AGENT_TOKEN: rbh1_x
    volumes:
      - rebroid-host-agent:/var/lib/rebroid-agent
      - /var/run/libvirt:/var/run/libvirt
      - /var/lib/libvirt/qemu:/var/lib/libvirt/qemu:ro
      - /var/run/docker.sock:/var/run/docker.sock
volumes:
  rebroid-host-agent:
`,
    });
  });
});

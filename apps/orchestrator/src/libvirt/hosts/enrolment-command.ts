/**
 * Starts the agent on a libvirt host with Docker, in place of one that runs
 * there. It pulls first, so a failed pull leaves the running agent alone, and
 * stops that agent instead of killing it, so its running changes can finish.
 */
export const enrolmentCommand = (image: string, token: string) =>
  `docker pull ${image} && {
  { docker stop rebroid-host-agent; docker rm rebroid-host-agent; } >/dev/null 2>&1
  docker run -d --name rebroid-host-agent --restart unless-stopped --stop-timeout 30 \\
    --read-only --tmpfs /tmp --security-opt no-new-privileges \\
    -v rebroid-host-agent:/var/lib/rebroid-agent \\
    -v /var/run/libvirt:/var/run/libvirt \\
    -v /var/lib/libvirt/qemu:/var/lib/libvirt/qemu:ro \\
    -e REBROID_AGENT_TOKEN=${token} \\
    ${image}
}`;

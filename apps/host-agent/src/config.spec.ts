import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { hostAgentConfig } from "./config";

describe("hostAgentConfig", () => {
  it("needs no variable", () => {
    assert.deepEqual(hostAgentConfig({}), {
      version: "dev",
      token: undefined,
      stateDir: "/var/lib/rebroid-agent",
      socketDir: "/var/run/libvirt",
      consoleSocketDirs: ["/var/lib/libvirt/qemu"],
      consoleVideo: "auto",
      dockerSocketPath: "/var/run/docker.sock",
      metricsRetentionDays: 7,
      logLevel: "info",
    });
  });

  it("keeps metrics for 90 days at most", () => {
    const daysOf = (days: string) =>
      hostAgentConfig({ METRICS_RETENTION_DAYS: days }).metricsRetentionDays;
    assert.equal(daysOf("90"), 90);
    for (const days of ["0", "91", "1.5", "week"])
      assert.throws(() => daysOf(days));
  });

  it("takes an empty token for none", () => {
    assert.equal(
      hostAgentConfig({ REBROID_AGENT_TOKEN: " " }).token,
      undefined,
    );
  });

  it("takes a device for the video of consoles, and nothing else that is a path", () => {
    const videoOf = (video: string) =>
      hostAgentConfig({ VM_CONSOLE_VIDEO: video }).consoleVideo;
    assert.equal(videoOf(" /dev/dri/renderD129 "), "/dev/dri/renderD129");
    assert.equal(videoOf("off"), "off");
    assert.equal(videoOf(""), "auto");
    for (const video of ["yes", "/dev/dri/../sda", "/etc/passwd"])
      assert.throws(() => videoOf(video));
  });

  it("refuses the root as a console directory", () => {
    assert.throws(() => hostAgentConfig({ LIBVIRT_CONSOLE_SOCKET_DIRS: "/" }));
  });
});

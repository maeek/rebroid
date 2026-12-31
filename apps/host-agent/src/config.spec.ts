import { describe, it } from "vitest";
import { strict as assert } from "node:assert";
import { hostAgentConfig } from "./config";

describe("hostAgentConfig", () => {
  it("takes a device for the video of consoles, and nothing else that is a path", () => {
    const videoOf = (video: string) =>
      hostAgentConfig({ VM_CONSOLE_VIDEO: video }).consoleVideo;
    assert.equal(videoOf(" /dev/dri/renderD129 "), "/dev/dri/renderD129");
    assert.equal(videoOf("off"), "off");
    assert.equal(videoOf(""), "auto");
    for (const video of ["yes", "/dev/dri/../sda", "/etc/passwd"])
      assert.throws(() => videoOf(video));
  });
});

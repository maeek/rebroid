import { describe, it } from "vitest";
import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import {
  deviceLinkIssue,
  startDeviceActivity,
  type DeviceActivityRequest,
} from "./device-activity";

/** The arguments that `am` gets from a real shell. */
const argumentsOf = async (request: DeviceActivityRequest) => {
  let args: string[] = [];
  await startDeviceActivity(async (command) => {
    const stdout = execFileSync(
      "sh",
      ["-c", `am() { printf '%s\\0' "$@"; }; ${command}`],
      { encoding: "utf8" },
    );
    args = stdout.split("\0").slice(0, -1);
    return { stdout: "", stderr: "", exitCode: 0 };
  }, request);
  return args;
};

const answer = (stdout: string, exitCode = 0, stderr = "") =>
  startDeviceActivity(async () => ({ stdout, stderr, exitCode }), {
    kind: "link",
    url: "myapp://page",
    packageName: "",
  });

describe("starting an activity", () => {
  it("keeps what a link and the extras hold out of the shell", async () => {
    const nasty = `x';reboot;$(id)\`id\`"&\\`;
    assert.deepEqual(
      await argumentsOf({
        kind: "link",
        url: `myapp://${nasty}`,
        packageName: "com.example.app",
      }),
      [
        ...["start", "-a", "android.intent.action.VIEW"],
        ...["-d", `myapp://${nasty}`, "-p", "com.example.app"],
      ],
    );
    assert.deepEqual(
      await argumentsOf({
        kind: "activity",
        packageName: "com.example.app",
        activity: "Main$Inner",
        extras: { token: nasty, empty: "" },
      }),
      [
        ...["start", "-n", "com.example.app/.Main$Inner"],
        ...["--es", "token", nasty, "--es", "empty", ""],
      ],
    );
  });

  it("refuses links to files and code, however they are written", () => {
    for (const link of [
      "file:///sdcard/a.html",
      "content://settings/secure",
      "JavaScript:alert(1)",
      " javascript:alert(1)",
      "java\nscript:alert(1)",
      "data:text/html,hi",
      "intent://scan/#Intent;scheme=zxing;end",
      "android-app://com.example.app",
      "example.com",
      "https://example.com/a b",
    ])
      assert.ok(deviceLinkIssue(link), link);
    for (const link of [
      "https://example.com/?q=a&b=c'd",
      "myapp:page",
      "market://details?id=com.example.app",
    ])
      assert.equal(deviceLinkIssue(link), undefined, link);
  });

  it("finds the error that Android reports with exit code 0", async () => {
    assert.deepEqual(
      await answer(
        "Starting: Intent { act=android.intent.action.VIEW dat=myapp://page }\nError: Activity not started, unable to resolve Intent { act=android.intent.action.VIEW dat=myapp://page }",
      ),
      {
        started: false,
        reason: "Error: Activity not started, unable to resolve",
      },
    );
    assert.deepEqual(
      await answer(
        "Starting: Intent { dat=myapp://page }\nWarning: Activity not started, its current task has been brought to the front",
      ),
      { started: true, reason: null },
    );
    assert.deepEqual(await answer("", 255, "sh: am: not found"), {
      started: false,
      reason: null,
    });
  });
});

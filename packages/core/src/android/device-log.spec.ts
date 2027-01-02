import { describe, it } from "vitest";
import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import { deviceLogMaxBytes, readDeviceLog } from "./device-log";

const crash = [
  "06-01 10:00:01.000 10123: 1234  1234 E AndroidRuntime: FATAL EXCEPTION: main",
  "06-01 10:00:01.001 10123: 1234  1234 E AndroidRuntime: java.lang.IllegalStateException: boom",
];
const ended =
  "06-01 10:00:02.000  1000:  400   420 I ActivityManager: Process com.example.app (pid 1234) has died: fg TOP";
const sandbox = "06-01 10:00:03.000 u0_a123:1300  1300 W Web: of the same app";
const others = [
  "06-01 10:00:04.000 10124: 1400  1400 I Beta: com.example.app.beta started",
  "06-01 10:00:05.000  1000:  400   420 I ActivityManager: com1example1app is another name",
  "06-01 10:00:06.000 10999:10123 10123 I Other: a process with that number",
];

/** Runs the commands in a real shell, with the programs of Android replaced. */
const device = (
  log: string[],
  { packages = "", running = "", stderr = "" } = {},
) => {
  const commands: string[] = [];
  const programs = `
    pm() { printf '%s\\n' "$PACKAGES"; }
    pidof() { printf '%s\\n' "$RUNNING"; }
    logcat() { cat; }
  `;
  return {
    commands,
    run: async (command: string) => {
      commands.push(command);
      const stdout = execFileSync("sh", ["-c", programs + command], {
        encoding: "utf8",
        // Only logcat reads its input. Writing to another command fails when that ends first.
        input: command.includes("logcat") ? `${log.join("\n")}\n` : "",
        env: {
          PATH: process.env.PATH,
          PACKAGES: packages,
          RUNNING: running,
        },
      });
      return { stdout, stderr, exitCode: 0 };
    },
  };
};

const request = {
  packageName: "com.example.app",
  level: "info",
  lines: 200,
  sinceMinutes: 0,
} as const;

describe("the log of a device", () => {
  it("keeps the crash of a process that has ended, and nothing of other apps", async () => {
    const { run } = device([...crash, ended, sandbox, ...others], {
      packages:
        "package:com.example.app.beta uid:10124\npackage:com.example.app uid:10123",
    });
    assert.deepEqual(await readDeviceLog(run, request), {
      log: [...crash, ended, sandbox].join("\n"),
      lineCount: 4,
      packageFound: true,
      reason: null,
    });
  });

  it("finds the processes of an app that shares its user id with Android", async () => {
    const start =
      "06-01 10:00:00.000  1000:  400   420 I ActivityManager: Start proc 2000:com.android.settings/1000 for top-activity";
    const gone =
      "06-01 10:00:01.000  1000: 2000  2000 E AndroidRuntime: java.lang.IllegalStateException: boom";
    const running = "06-01 10:00:02.000  1000: 2100  2100 I Settings: hello";
    const { run } = device([start, gone, running, ended], {
      packages: "package:com.android.settings uid:1000",
      running: "2100",
    });
    const { log } = await readDeviceLog(run, {
      ...request,
      packageName: "com.android.settings",
    });
    assert.equal(log, [start, gone, running].join("\n"));
  });

  it("says when no installed app has the name", async () => {
    const { run } = device([ended, ...others]);
    const answer = await readDeviceLog(run, request);
    assert.equal(answer.packageFound, false);
    assert.equal(answer.log, ended);
  });

  it("reads the newest lines of everything, from a time of the device", async () => {
    const { run, commands } = device([
      "--------- beginning of main",
      ...crash,
      "--------- beginning of crash",
      ended,
    ]);
    const answer = await readDeviceLog(run, {
      packageName: "",
      level: "error",
      lines: 2,
      sinceMinutes: 10,
    });
    assert.equal(answer.log, [crash[1], ended].join("\n"));
    assert.match(
      commands[0],
      / -T "\$\(\(\$\(date \+%s\) - 600\)\)\.0" '\*:E' /,
    );
  });

  it("drops a line that the size limit cut", async () => {
    const long = `06-01 10:00:00.000 10123: 1234  1234 I Long: ${"x".repeat(1_000)}`;
    const { run } = device(Array.from({ length: 300 }, () => long));
    const { log, lineCount } = await readDeviceLog(run, {
      ...request,
      packageName: "",
      lines: 2_000,
    });
    assert.ok(log && log.length <= deviceLogMaxBytes);
    assert.ok(log.split("\n").every((line) => line === long));
    assert.equal(lineCount, log.split("\n").length);
  });

  it("tells a log that could not be read from an empty one", async () => {
    const failing = device([], { stderr: "logcat: no permission" });
    assert.deepEqual(
      await readDeviceLog(failing.run, { ...request, packageName: "" }),
      {
        log: null,
        lineCount: 0,
        packageFound: null,
        reason: "logcat: no permission",
      },
    );
    const empty = await readDeviceLog(device([]).run, {
      ...request,
      packageName: "",
    });
    assert.equal(empty.log, "");
  });
});

import { describe, it } from "vitest";
import { strict as assert } from "node:assert";
import { changeDevicePackage } from "./device-packages";

const packageName = "com.example.app";

const device = (
  answer: { exitCode?: number; stdout?: string; stderr?: string },
  installed = true,
) => {
  const commands: string[] = [];
  const run = async (command: string) => {
    commands.push(command);
    return /force-stop|pm clear|pm uninstall/.test(command)
      ? { exitCode: 0, stdout: "", stderr: "", ...answer }
      : {
          exitCode: installed ? 0 : 1,
          stdout: installed ? "package:/data/app/base.apk\n" : "",
          stderr: "",
        };
  };
  return { commands, run };
};

describe("changeDevicePackage", () => {
  it.each([
    ["stop", "", `am force-stop ${packageName}`],
    ["clearData", "Success\n", `pm clear ${packageName}`],
    ["uninstall", "Success\n", `pm uninstall ${packageName}`],
  ] as const)("runs %s", async (change, stdout, command) => {
    const { commands, run } = device({ stdout });
    assert.deepEqual(await changeDevicePackage(run, change, packageName), {
      installed: true,
      done: true,
      reason: null,
    });
    assert.equal(commands.at(-1), command);
  });

  it("does not take exit code 0 for success", async () => {
    const { run } = device({
      stdout: "Failure [DELETE_FAILED_INTERNAL_ERROR]",
    });
    assert.deepEqual(await changeDevicePackage(run, "uninstall", packageName), {
      installed: true,
      done: false,
      reason: "Failure [DELETE_FAILED_INTERNAL_ERROR]",
    });
  });

  it("changes nothing without the app", async () => {
    const { commands, run } = device({}, false);
    const { installed, done } = await changeDevicePackage(
      run,
      "clearData",
      packageName,
    );
    assert.deepEqual({ installed, done }, { installed: false, done: false });
    assert.ok(!commands.join().includes("pm clear"));
  });
});

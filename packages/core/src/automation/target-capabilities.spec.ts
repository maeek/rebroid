import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import type {
  AutomationDefinition,
  AutomationDefinitionStep,
} from "./definition";
import {
  administratorOnlyTargets,
  externalDefinitionIssue,
  offersAll,
  permissionsFor,
  targetCapabilities,
  unsupportedSteps,
  workflowTargetKinds,
  type TargetCapability,
  type WorkflowTargetKind,
} from "./target-capabilities";

const needs: Record<string, readonly TargetCapability[]> = {
  "machine.start": ["start"],
  "machine.waitForState": ["state"],
  "debug.log": [],
  "screen.capture": ["screen"],
  "android.tap": ["android"],
  "ai.run": ["screen", "ai"],
  "android.viewerCommand": ["android"],
  "android.launchPackage": ["android"],
};
const needsOf = (uses: string) => needs[uses] ?? ["android-system"];

const workflow = (steps: AutomationDefinitionStep[]) =>
  ({
    metadata: { name: "Test" },
    spec: { steps },
  }) as AutomationDefinition;

describe("target capabilities", () => {
  it("names the steps a kind cannot run, in every branch", () => {
    const definition = workflow([
      {
        id: "start",
        uses: "machine.start",
        with: {},
        onFailure: { steps: [{ id: "tap", uses: "android.tap", with: {} }] },
      },
      {
        id: "loop",
        type: "repeat",
        count: 1,
        maxIterations: 1,
        steps: [{ id: "log", uses: "debug.log", with: {} }],
      },
    ]);
    assert.deepEqual(unsupportedSteps(definition, needsOf, "virtual-machine"), [
      { id: "tap", uses: "android.tap" },
    ]);
    assert.deepEqual(unsupportedSteps(definition, needsOf, "device"), [
      { id: "start", uses: "machine.start" },
    ]);
  });

  it("names a step that waits for a state the kind never has", () => {
    const wait = (id: string, state?: unknown) => ({
      id,
      uses: "machine.waitForState",
      with: state === undefined ? {} : { state },
    });
    const definition = workflow([
      wait("default"),
      wait("off", "shut-off"),
      wait("typo", "sleeping"),
      wait("bound", { $ref: { source: "stepOutput" } }),
    ]);
    assert.deepEqual(unsupportedSteps(definition, needsOf, "virtual-machine"), [
      { id: "typo", uses: "machine.waitForState", state: "sleeping" },
    ]);
    assert.equal(unsupportedSteps(definition, needsOf, "device").length, 4);
  });

  it("keeps the states of a kind to that kind", () => {
    const wait = (state: string) =>
      workflow([{ id: state, uses: "machine.waitForState", with: { state } }]);
    const refuses = (kind: WorkflowTargetKind, state: string) =>
      unsupportedSteps(wait(state), needsOf, kind).length === 1;
    assert.equal(refuses("container", "guest-agent"), true);
    assert.equal(refuses("virtual-machine", "healthy"), true);
    assert.equal(refuses("container", "healthy"), false);
    assert.equal(refuses("virtual-machine", "guest-agent"), false);
  });

  it("leaves containers to administrators, as no permission stands for them", () => {
    assert.deepEqual(administratorOnlyTargets, ["container"]);
    assert.deepEqual(
      permissionsFor("container", [
        "state",
        "start",
        "stop",
        "restart",
        "exec",
      ]),
      [],
    );
  });

  it("asks for a permission for everything a machine with an owner offers", () => {
    for (const kind of [
      "device",
      "external-device",
      "virtual-machine",
      "container-workspace",
    ] as const)
      assert.deepEqual(
        targetCapabilities.filter(
          (one) =>
            offersAll(kind, [one]) && permissionsFor(kind, [one]).length === 0,
        ),
        // The screen that the agent and the models look at has its own.
        kind.endsWith("device") ? ["ai"] : [],
      );
  });

  it("lets nobody operate the screen of a container workspace without opening it", () => {
    for (const capability of ["pointer", "text", "desktop-input"] as const)
      assert.deepEqual(permissionsFor("container-workspace", [capability]), [
        "container-workspaces:open",
        "container-workspaces:control",
      ]);
  });

  it("lets nobody operate the console of a virtual machine without opening it", () => {
    for (const capability of [
      "screen",
      "pointer",
      "text",
      "desktop-input",
      "clipboard",
    ] as const)
      assert.ok(
        permissionsFor("virtual-machine", [capability]).includes(
          "virtual-machines:open-console",
        ),
      );
    assert.deepEqual(permissionsFor("virtual-machine", ["pointer"]), [
      "virtual-machines:open-console",
      "virtual-machines:control-console",
    ]);
  });

  it("keeps the device agent to Android and desktop input to desktops", () => {
    const kindsWith = (capability: TargetCapability) =>
      workflowTargetKinds.filter((kind) => offersAll(kind, [capability]));
    assert.deepEqual(kindsWith("ai"), ["device"]);
    assert.ok(offersAll("external-device", ["ai"]));
    assert.deepEqual(kindsWith("desktop-input"), [
      "virtual-machine",
      "container-workspace",
    ]);
    assert.equal(offersAll("external-device", ["desktop-input"]), false);
  });

  it("offers snapshots of virtual machines only", () => {
    const kinds = workflowTargetKinds.filter((kind) =>
      offersAll(kind, ["snapshots"]),
    );
    assert.deepEqual(kinds, ["virtual-machine"]);
    assert.deepEqual(permissionsFor("virtual-machine", ["snapshots"]), [
      "virtual-machines:manage-snapshots",
    ]);
  });

  it("lets nobody change files without the right to reach them", () => {
    assert.deepEqual(permissionsFor("device", ["manage-files"]), [
      "applications:transfer-files",
      "applications:manage-files",
    ]);
  });

  it("asks for the viewer's permissions on every device", () => {
    const everything = ["screen", "pointer", "text", "clipboard", "android"];
    const all = everything as TargetCapability[];
    for (const device of ["device", "external-device"] as const) {
      assert.ok(offersAll(device, all));
      assert.deepEqual(permissionsFor(device, all), [
        "applications:capture-screenshot",
        "applications:control-viewer",
        "applications:sync-clipboard",
      ]);
    }
  });

  it("keeps the files, shell, network and system of Android to managed devices", () => {
    for (const managedOnly of [
      "shell",
      "files",
      "manage-files",
      "network",
      "android-apps",
      "android-install",
      "android-ui",
      "android-system",
    ] as const) {
      assert.ok(offersAll("device", [managedOnly]));
      assert.equal(offersAll("external-device", [managedOnly]), false);
    }
  });
});

describe("a workflow for a connected device", () => {
  const issue = (uses: string, input: Record<string, unknown> = {}) =>
    externalDefinitionIssue(
      workflow([
        { id: "log", uses: "debug.log", with: {} },
        {
          id: "loop",
          type: "repeat",
          count: 1,
          maxIterations: 1,
          steps: [{ id: "step", uses, with: input }],
        },
      ]),
      needsOf,
    );

  it("names the first step the device does not support", () => {
    assert.equal(issue("screen.capture"), undefined);
    assert.equal(
      issue("android.adbShell"),
      'Step "step" uses "android.adbShell", which this external device does not support.',
    );
  });

  it("refuses the values that need more than the device gives", () => {
    assert.match(issue("android.launchPackage") ?? "", /explicit Android/);
    assert.equal(
      issue("android.launchPackage", { packageName: "com.example" }),
      undefined,
    );
    assert.match(
      issue("android.viewerCommand", { command: "rotate" }) ?? "",
      /display rotation/,
    );
    assert.match(
      issue("ai.run", { rawShellPolicy: "allowlisted" }) ?? "",
      /ADB shell access/,
    );
    assert.match(
      issue("ai.run", { capabilities: ["screen.capture", "machine.start"] }) ??
        "",
      /AI capability/,
    );
    assert.equal(
      issue("ai.run", { capabilities: ["screen.capture"] }),
      undefined,
    );
  });
});

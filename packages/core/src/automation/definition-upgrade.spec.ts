import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { aiCapabilities } from "./ai-run";
import { acceptsWorkflowInput } from "./command-registry";
import { AUTOMATION_API_VERSION, AUTOMATION_KIND } from "./definition";
import {
  automationDefinitionFormat,
  automationDefinitionKinds,
  currentStepName,
  renamedSteps,
  stableStepId,
  upgradeAutomationDefinition,
  upgradeDefinitionV2,
} from "./definition-upgrade";
import { externalDeviceSteps } from "./device-capabilities";

type Step = Record<string, unknown>;
type Upgraded = {
  apiVersion: string;
  kind: string;
  metadata: unknown;
  spec: { inputs: unknown[]; steps: Step[] };
};

const v2 = (spec: unknown) => ({
  apiVersion: "rebroid.io/automation/v2",
  kind: "AndroidAutomation",
  metadata: { name: "Old", tags: [{ name: "a", color: "#000000" }] },
  spec,
});
const upgrade = (spec: unknown) =>
  upgradeDefinitionV2(v2(spec)) as unknown as Upgraded;
const upgradeSteps = (steps: unknown[]) => upgrade({ steps }).spec.steps;
const machine = { key: "machine", type: "android", required: true };

describe("upgradeDefinitionV2", () => {
  it("writes the envelope of format v3 and keeps the metadata", () => {
    const { spec, ...envelope } = upgrade({ steps: [] });
    assert.deepEqual(envelope, {
      apiVersion: "rebroid.io/automation/v3",
      kind: "Workflow",
      metadata: { name: "Old", tags: [{ name: "a", color: "#000000" }] },
    });
    assert.deepEqual(spec, { inputs: [machine], steps: [] });
  });

  it("gives every renamed step its new name and keeps its settings", () => {
    const old = [...renamedSteps.keys()];
    assert.equal(old.length, 16);
    assert.deepEqual(
      upgradeSteps(
        old.map((uses, index) => ({ id: `s${index}`, uses, with: { index } })),
      ),
      old.map((uses, index) => ({
        id: `s${index}`,
        uses: renamedSteps.get(uses),
        with: { index },
      })),
    );
  });

  it("leaves other steps alone, also ones named after object members", () => {
    for (const uses of [
      "android.tap",
      "android.swipe",
      "android.key",
      "assert.fileExists",
      "constructor",
      "__proto__",
    ])
      assert.deepEqual(upgradeSteps([{ id: "a", uses }]), [{ id: "a", uses }]);
    assert.equal(currentStepName("toString"), "toString");
  });

  it("never uses an old name for something new", () => {
    for (const name of renamedSteps.values())
      assert.equal(currentStepName(name), name);
  });

  it("fills in missing ids from the old names in every nested list", () => {
    const wait = { uses: "android.wait", with: { durationMs: 1 } };
    const waited = (index: number) => ({
      id: `android-wait-${index}`,
      uses: "flow.wait",
      with: { durationMs: 1 },
    });
    const named = { ...wait, id: "named" };
    const kept = { ...waited(1), id: "named" };
    assert.deepEqual(
      upgradeSteps([
        { ...wait, id: "  " },
        { type: "condition", then: [named, wait], else: [wait] },
        {
          type: "switch",
          cases: [{ value: 1, steps: [wait] }],
          default: [wait],
        },
        { type: "repeat", count: 2, steps: [wait] },
        { ...named, onSuccess: { steps: [wait] }, onFailure: [wait] },
        { ...named, onFailure: "stop", onTimeout: { steps: [wait] } },
        { type: "ref", target: "android-wait-1", maxJumps: 1 },
        { uses: " android.wait " },
        { uses: 7 },
      ]),
      [
        waited(1),
        {
          id: "condition-2",
          type: "condition",
          then: [kept, waited(2)],
          else: [waited(1)],
        },
        {
          id: "switch-3",
          type: "switch",
          cases: [{ value: 1, steps: [waited(1)] }],
          default: [waited(1)],
        },
        { id: "repeat-4", type: "repeat", count: 2, steps: [waited(1)] },
        { ...kept, onSuccess: { steps: [waited(1)] }, onFailure: [waited(1)] },
        { ...kept, onFailure: "stop", onTimeout: { steps: [waited(1)] } },
        { id: "ref-7", type: "ref", target: "android-wait-1", maxJumps: 1 },
        { id: "android-wait-8", uses: "flow.wait" },
        { id: "step-9", uses: 7 },
      ],
    );
  });

  it("keeps references to a step whose id was filled in", () => {
    const source = {
      source: "stepOutput",
      stepId: "android-getClipboard-1",
      outputKey: "text",
    };
    const condition = {
      groups: [{ conditions: [{ value: source, operator: "isNotEmpty" }] }],
    };
    const [read, type, check, again] = upgradeSteps([
      { uses: "android.getClipboard" },
      {
        id: "type",
        uses: "android.inputText",
        with: { text: { $ref: source } },
      },
      { id: "check", type: "condition", condition, then: [] },
      {
        id: "again",
        type: "ref",
        target: "android-getClipboard-1",
        maxJumps: 2,
      },
    ]);
    assert.equal(read.id, "android-getClipboard-1");
    assert.deepEqual(type.with, { text: { $ref: source } });
    assert.deepEqual(check.condition, condition);
    assert.equal(again.target, "android-getClipboard-1");
  });

  it("renames the capabilities of an AI step without repeating one", () => {
    const capabilities = (value: unknown) =>
      upgradeSteps([
        {
          id: "ai",
          uses: "ai.run",
          with: { prompt: "p", capabilities: value },
        },
      ])[0].with;
    assert.deepEqual(
      capabilities([
        " android.setClipboard ",
        "vision.locate",
        "clipboard.write",
        "container.network.allowCidr",
      ]),
      {
        prompt: "p",
        capabilities: [
          "clipboard.write",
          "vision.locate",
          "android.network.allowCidr",
        ],
      },
    );
    for (const odd of ["android.wait", ["android.wait", 1], null])
      assert.deepEqual(capabilities(odd), { prompt: "p", capabilities: odd });
    assert.deepEqual(
      upgradeSteps([
        {
          id: "log",
          uses: "debug.log",
          with: { capabilities: ["android.wait"] },
        },
      ])[0].with,
      { capabilities: ["android.wait"] },
    );
  });

  it("puts the machine in front of the declared inputs under a free key", () => {
    const text = (key: string) => ({ key, type: "text" });
    assert.deepEqual(upgrade({ inputs: [text("a")], steps: [] }).spec.inputs, [
      machine,
      text("a"),
    ]);
    const taken = [text("machine"), { key: "machine_2", type: "secret" }];
    assert.deepEqual(upgrade({ inputs: taken, steps: [] }).spec.inputs, [
      { ...machine, key: "machine_3" },
      ...taken,
    ]);
    const full = Array.from({ length: 32 }, (_, index) => text(`k${index}`));
    assert.equal(upgrade({ inputs: full, steps: [] }).spec.inputs.length, 33);
  });

  it("adds no second machine and leaves a list it cannot read", () => {
    const declared = [{ key: "phone", type: "docker" }];
    assert.deepEqual(
      upgrade({ inputs: declared, steps: [] }).spec.inputs,
      declared,
    );
    for (const inputs of [null, "machine", { key: "machine" }])
      assert.deepEqual(upgrade({ inputs, steps: [] }).spec.inputs, inputs);
  });

  it("reads power steps of a development build as a virtual machine's", () => {
    const start = { id: "start", uses: "machine.start" };
    for (const step of [
      start,
      { id: "if", type: "condition", then: [], else: [start] },
      { id: "if", type: "switch", cases: [{ value: 1, steps: [start] }] },
      { id: "log", uses: "debug.log", onFailure: { steps: [start] } },
    ])
      assert.deepEqual(upgrade({ steps: [step] }).spec.inputs, [
        { ...machine, type: "virtual-machine" },
      ]);
    assert.deepEqual(
      upgrade({ steps: [{ id: "log", uses: "debug.log" }] }).spec.inputs,
      [machine],
    );
  });

  it("keeps odd values for the normalizer to refuse", () => {
    const steps = [
      null,
      "wait",
      [],
      { id: "a", type: "switch", cases: "x", default: 1 },
      { id: "b", type: "switch", cases: [null, {}, { steps: 1 }] },
      { id: "c", uses: "x", onSuccess: null, onFailure: 5, onTimeout: {} },
      { id: "d", uses: "ai.run", with: "x" },
      { id: "e", uses: "ai.run" },
    ];
    assert.deepEqual(upgradeSteps(steps), steps);
    assert.deepEqual(upgrade({ inputs: [null, 1], steps: 1 }).spec, {
      inputs: [machine, null, 1],
      steps: 1,
    });
    for (const spec of [undefined, null, [], "x"])
      assert.deepEqual(upgrade(spec).spec, spec);
  });

  it("upgrades a repeated list once and ends on one that contains itself", () => {
    const steps: Step[] = [{ uses: "android.wait" }];
    steps.push({ type: "repeat", count: 1, steps });
    const [wait, repeat] = upgradeSteps(steps);
    assert.deepEqual(wait, { id: "android-wait-1", uses: "flow.wait" });
    assert.deepEqual((repeat.steps as Step[])[0], wait);

    const cases: Step[] = [];
    cases.push({ value: 1, steps: [{ type: "switch", cases }] });
    const [nested] = upgradeSteps([{ type: "switch", cases }]);
    assert.equal((nested.cases as Step[]).length, 1);

    const shared = [{ uses: "android.wait" }];
    const [both] = upgradeSteps([
      { type: "condition", then: shared, else: shared },
    ]);
    assert.deepEqual(both.then, [wait]);
    assert.equal(both.then, both.else);
  });

  it("does not change its argument", () => {
    const freeze = <T>(value: T): T => {
      if (typeof value === "object" && value !== null)
        Object.values(value).forEach(freeze);
      return Object.freeze(value);
    };
    const raw = v2({
      inputs: [{ key: "machine", type: "text" }],
      steps: [
        { uses: "ai.run", with: { capabilities: ["android.wait"] } },
        { type: "repeat", count: 1, steps: [{ uses: "android.wait" }] },
      ],
    });
    const before = structuredClone(raw);
    upgradeDefinitionV2(freeze(raw));
    assert.deepEqual(raw, before);
  });
});

describe("upgradeAutomationDefinition", () => {
  it("upgrades v2 and returns everything else as it came", () => {
    const upgraded = upgradeAutomationDefinition(v2({ steps: [] }));
    assert.equal((upgraded as Upgraded).kind, "Workflow");
    for (const raw of [
      upgraded,
      { ...v2({ steps: [] }), apiVersion: "rebroid.io/automation/v4" },
      { ...v2({ steps: [] }), apiVersion: "rebroid.io/automation/v1" },
      { kind: "AndroidAutomation" },
      null,
      [],
      "apiVersion: rebroid.io/automation/v2",
    ])
      assert.equal(upgradeAutomationDefinition(raw), raw);
  });
});

describe("definition formats and step ids", () => {
  it("numbers formats by their apiVersion", () => {
    assert.equal(automationDefinitionFormat("rebroid.io/automation/v12"), 12);
    for (const value of [
      "rebroid.io/automation/latest",
      "rebroid.io/automation/v02",
      "rebroid.io/automation/v0",
      2,
      undefined,
    ])
      assert.equal(automationDefinitionFormat(value), null);
  });

  it("creates stable readable step ids", () => {
    assert.equal(stableStepId("android.tap", 1), "android-tap-2");
    assert.equal(stableStepId("***", 0), "step-1");
  });
});

describe("the current format", () => {
  it("is the one the upgrade writes", () => {
    const { apiVersion, kind } = upgrade({ steps: [] });
    assert.equal(AUTOMATION_API_VERSION, apiVersion);
    assert.equal(AUTOMATION_KIND, kind);
    assert.equal(automationDefinitionKinds[3], kind);
  });

  it("has no old step name in the lists both apps share", () => {
    for (const old of renamedSteps.keys()) {
      assert.ok(!aiCapabilities.includes(old), old);
      assert.ok(!externalDeviceSteps.includes(old), old);
      assert.ok(!acceptsWorkflowInput(old, "text", "secret"), old);
    }
  });
});

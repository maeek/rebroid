import { describe, it } from "vitest";
import { strict as assert } from "node:assert";
import { aiCapabilities } from "./ai-run";
import { acceptsWorkflowInput } from "./command-registry";
import {
  renamedSteps,
  upgradeAutomationDefinition,
  upgradeDefinitionV2,
} from "./definition-upgrade";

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

describe("the current format", () => {
  it("has no old step name in the lists both apps share", () => {
    for (const old of renamedSteps.keys()) {
      assert.ok(!aiCapabilities.includes(old), old);
      assert.ok(!acceptsWorkflowInput(old, "text", "secret"), old);
    }
  });
});

import { test } from "vitest";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { workspaceServiceOperations } from "@rebroid/core/container-workspaces/agent-operations";
import { hostServiceOperations } from "@rebroid/core/host-metrics/agent-operations";
import { remoteServiceOperations } from "@rebroid/core/relay/agent-operations";
import { ENGINE_FEED, engineOperations } from "@rebroid/engine-adapter";
import { INVENTORY_FEED, libvirtOperations } from "@rebroid/libvirt-adapter";

// What the orchestrator and the release notes know of agents of each release.
const { oldest, operations } = JSON.parse(
  readFileSync(
    resolve(
      __dirname,
      "../../orchestrator/src/host-agents/compatibility/agent-support.json",
    ),
    "utf8",
  ),
) as { oldest: string; operations: Record<string, string[]> };

type Spec = { kind: string; revision?: number };

const entry = (name: string, { revision = 1 }: Spec) =>
  revision === 1 ? name : `${name}@${revision}`;

const entriesOf = (
  service: string,
  ports: Record<string, Record<string, Spec>>,
) =>
  Object.entries(ports).flatMap(([port, methods]) =>
    Object.entries(methods).map(([method, spec]) =>
      entry(`${service}.${port}.${method}`, spec),
    ),
  );

const served = [
  INVENTORY_FEED,
  ...entriesOf("libvirt", libvirtOperations),
  ENGINE_FEED,
  ...entriesOf("engine", engineOperations),
  ...Object.entries<Spec>(hostServiceOperations).map(([name, spec]) =>
    entry(name, spec),
  ),
  ...Object.entries<Spec>(remoteServiceOperations).map(([name, spec]) =>
    entry(name, spec),
  ),
  ...Object.entries<Spec>(workspaceServiceOperations).map(([name, spec]) =>
    entry(name, spec),
  ),
];
const listed = Object.values(operations).flat();
const nameOf = (each: string) => each.split("@")[0];

test("agent-support.json has every operation an agent serves", () => {
  assert.deepEqual(
    served.filter((each) => !listed.includes(each)),
    [],
    'List these under "next" in agent-support.json, and say under Agents in CHANGELOG.md what needs a newer agent.',
  );
});

test("no operation is gone that an older agent or orchestrator uses", () => {
  const names = new Set(served.map(nameOf));
  assert.deepEqual(
    listed.filter((each) => !names.has(nameOf(each) ?? "")),
    [],
  );
  assert.equal(new Set(listed).size, listed.length);
});

test("agent-support.json is by release and knows the oldest supported one", () => {
  const releases = Object.keys(operations);
  for (const release of releases) {
    assert.match(release, /^(?:next|v\d+\.\d+\.\d+)$/);
  }
  assert.ok(releases.includes(oldest));
});

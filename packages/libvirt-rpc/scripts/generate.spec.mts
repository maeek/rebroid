import { strict as assert } from "node:assert";
import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { regenerate } from "./generate.mts";

const inputs = {
  libvirtVersion: "12.10.0",
  envelopes: [],
  programs: [
    {
      file: "remote_protocol.x",
      text: `
const REMOTE_PROGRAM = 0x20008086;
const REMOTE_PROTOCOL_VERSION = 1;
struct remote_domain_suspend_args { int id; };
struct remote_domain_resume_args { int id; };
enum remote_procedure {
    REMOTE_PROC_DOMAIN_SUSPEND = 34,
    REMOTE_PROC_DOMAIN_RESUME = 28
};`,
    },
  ],
  apiXml: `<api name='libvirt'><symbols>
<function name='virDomainSuspend' file='libvirt-domain' version='0.0.3'></function>
<function name='virDomainResume' file='libvirt-domain' version='0.0.3'></function>
</symbols></api>`,
};

describe("regenerate", () => {
  let root: string;

  before(() => {
    root = mkdtempSync(join(tmpdir(), "libvirt-rpc-generate-"));
    mkdirSync(join(root, "scripts"));
    writeFileSync(
      join(root, "scripts", "allowlist.txt"),
      "REMOTE_PROC_DOMAIN_RESUME\n",
    );
  });

  after(() => rmSync(root, { recursive: true, force: true }));

  it("reports every file as drifted before anything is generated", async () => {
    assert.deepEqual(await regenerate({ root, inputs, check: true }), [
      "src/generated/constants.ts",
      "src/generated/protocol.ts",
    ]);
  });

  it("writes output that the check then accepts", async () => {
    await regenerate({ root, inputs, check: false });

    assert.deepEqual(await regenerate({ root, inputs, check: true }), []);
  });

  it("produces the same bytes on every run", async () => {
    const before = readFileSync(join(root, "src/generated/protocol.ts"));
    await regenerate({ root, inputs, check: false });

    assert.deepEqual(
      readFileSync(join(root, "src/generated/protocol.ts")),
      before,
    );
  });

  it("reports a hand edit to generated output", async () => {
    appendFileSync(join(root, "src/generated/protocol.ts"), "// edited\n");

    assert.deepEqual(await regenerate({ root, inputs, check: true }), [
      "src/generated/protocol.ts",
    ]);
    await regenerate({ root, inputs, check: false });
  });

  it("reports a stale file in the generated directory", async () => {
    writeFileSync(join(root, "src/generated/old.ts"), "export {};\n");

    assert.deepEqual(await regenerate({ root, inputs, check: true }), [
      "src/generated/old.ts",
    ]);
    rmSync(join(root, "src/generated/old.ts"));
  });

  it("reports drift when the allowlist changes", async () => {
    appendFileSync(
      join(root, "scripts", "allowlist.txt"),
      "REMOTE_PROC_DOMAIN_SUSPEND\n",
    );

    assert.deepEqual(await regenerate({ root, inputs, check: true }), [
      "src/generated/protocol.ts",
    ]);
  });
});

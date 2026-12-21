import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { generate, type GeneratedFile } from "./generate.mts";

const API_XML = `<?xml version="1.0" encoding="UTF-8"?>
<api name='libvirt'>
  <symbols>
    <macro name='VIR_UUID_BUFLEN' file='libvirt-host' raw='(16)' version='0.2.0'>
    </macro>
    <enum name='VIR_TYPED_PARAM_INT' file='libvirt-common' value='1' type='virTypedParameterType' version='0.9.2'/>
    <function name='virDomainGetXMLDesc' file='libvirt-domain' module='libvirt-domain' version='0.3.0'>
    </function>
  </symbols>
</api>
`;

/** Wraps declarations in a program whose procedure 1 is TEST_THING. */
const program = (declarations: string, procedureComment = ""): string => `
const REMOTE_PROGRAM = 0x20008086;
const REMOTE_PROTOCOL_VERSION = 1;
${declarations}
enum remote_procedure {
    ${procedureComment}
    REMOTE_PROC_TEST_THING = 1
};
`;

const run = (
  source: string,
  options: { allowlist?: string; apiXml?: string } = {},
): Promise<GeneratedFile[]> =>
  generate({
    libvirtVersion: "12.5.0",
    envelopes: [],
    programs: [{ file: "remote_protocol.x", text: source }],
    apiXml: options.apiXml ?? API_XML,
    allowlist: options.allowlist ?? "REMOTE_PROC_TEST_THING since=none\n",
  });

const protocolOf = async (
  source: string,
  options?: { allowlist?: string; apiXml?: string },
): Promise<string> => {
  const files = await run(source, options);
  const file = files.find((candidate) => candidate.path === "protocol.ts");
  assert.ok(file, "protocol.ts is generated");
  return file.text;
};

/** Returns the blank-line separated block that starts with `start`. */
const block = (text: string, start: string): string => {
  const index = text.indexOf(`\n${start}`);
  assert.notEqual(index, -1, `no block starting with ${start}`);
  const end = text.indexOf("\n\n", index + 1);
  return text.slice(index + 1, end === -1 ? undefined : end + 1);
};

describe("generate", () => {
  it("emits a type, encoder and decoder for a struct", async () => {
    const output = await protocolOf(
      program(`
struct remote_test_thing_args {
    int count;
    unsigned hyper need_results;
    string name<64>;
};`),
    );

    assert.equal(
      block(output, "export interface TestThingArgs"),
      `export interface TestThingArgs {
  count: number;
  needResults: bigint;
  name: string;
}
`,
    );
    assert.equal(
      block(output, "export function encodeTestThingArgs"),
      `export function encodeTestThingArgs(
  writer: XdrWriter,
  value: TestThingArgs,
): void {
  writer.int(value.count);
  writer.uhyper(value.needResults);
  writer.string(value.name, 64);
}
`,
    );
    assert.equal(
      block(output, "export function decodeTestThingArgs"),
      `export function decodeTestThingArgs(reader: XdrReader): TestThingArgs {
  return {
    count: reader.int(),
    needResults: reader.uhyper(),
    name: reader.string(64),
  };
}
`,
    );
  });

  it("decodes fixed char arrays to strings and keeps the four-byte wire encoding", async () => {
    const output = await protocolOf(
      program(`
struct remote_test_thing_ret {
    char model[32];
    unsigned char flags[2];
    opaque uuid[VIR_UUID_BUFLEN];
};`),
    );

    assert.equal(
      block(output, "export interface TestThingRet"),
      `export interface TestThingRet {
  model: string;
  flags: number[];
  uuid: Uint8Array;
}
`,
    );
    assert.equal(
      block(output, "export function encodeTestThingRet"),
      `export function encodeTestThingRet(
  writer: XdrWriter,
  value: TestThingRet,
): void {
  encodeChars(writer, value.model, 32, "model");
  if (value.flags.length !== 2) {
    throw new XdrEncodeError(
      \`flags needs 2 elements, got \${value.flags.length}\`,
    );
  }
  for (const item of value.flags) writer.uint(item);
  writer.fixedOpaque(value.uuid, 16);
}
`,
    );
    assert.equal(
      block(output, "export function decodeTestThingRet"),
      `export function decodeTestThingRet(reader: XdrReader): TestThingRet {
  return {
    model: decodeChars(reader, 32),
    flags: Array.from({ length: 2 }, () => reader.uint()),
    uuid: reader.fixedOpaque(16),
  };
}
`,
    );
  });

  it("follows typedef chains through optional and array types", async () => {
    const output = await protocolOf(
      program(`
const REMOTE_STRING_MAX = 4194304;
const REMOTE_NAME_LIST_MAX = 16;
typedef string remote_nonnull_string<REMOTE_STRING_MAX>;
typedef remote_nonnull_string *remote_string;
struct remote_test_thing_args {
    remote_string label;
    remote_nonnull_string names<REMOTE_NAME_LIST_MAX>;
    opaque blob<>;
};`),
    );

    assert.equal(
      block(output, "export type NonnullString"),
      `export type NonnullString = string;
`,
    );
    assert.equal(
      block(output, "export function encodeRemoteString"),
      `export function encodeRemoteString(
  writer: XdrWriter,
  value: RemoteString,
): void {
  if (value === null) {
    writer.bool(false);
  } else {
    writer.bool(true);
    encodeNonnullString(writer, value);
  }
}
`,
    );
    assert.equal(
      block(output, "export function decodeRemoteString"),
      `export function decodeRemoteString(reader: XdrReader): RemoteString {
  return reader.bool() ? decodeNonnullString(reader) : null;
}
`,
    );
    assert.equal(
      block(output, "export function encodeTestThingArgs"),
      `export function encodeTestThingArgs(
  writer: XdrWriter,
  value: TestThingArgs,
): void {
  encodeRemoteString(writer, value.label);
  writer.arrayLength(value.names.length, 16);
  for (const item of value.names) encodeNonnullString(writer, item);
  writer.opaque(value.blob, 4294967295);
}
`,
    );
    assert.equal(
      block(output, "export function decodeTestThingArgs"),
      `export function decodeTestThingArgs(reader: XdrReader): TestThingArgs {
  return {
    label: decodeRemoteString(reader),
    names: Array.from({ length: reader.arrayLength(16) }, () =>
      decodeNonnullString(reader),
    ),
    blob: reader.opaque(4294967295),
  };
}
`,
    );
  });

  it("emits discriminated unions, including a default arm", async () => {
    const output = await protocolOf(
      program(`
union remote_test_value switch (int type) {
 case VIR_TYPED_PARAM_INT:
     int i;
 case 2:
 case 3:
     hyper l;
 case 4:
     void;
 default:
     string s<8>;
};
struct remote_test_thing_ret {
    remote_test_value value;
};`),
    );

    assert.equal(
      block(output, "export type TestValue"),
      `export type TestValue =
  | { type: 1; value: number }
  | { type: 2 | 3; value: bigint }
  | { type: 4 }
  | { type: number; value: string };
`,
    );
    assert.equal(
      block(output, "export function encodeTestValue"),
      `export function encodeTestValue(writer: XdrWriter, value: TestValue): void {
  writer.int(value.type);
  switch (value.type) {
    case 1:
      writer.int((value as { value: number }).value);
      return;
    case 2:
    case 3:
      writer.hyper((value as { value: bigint }).value);
      return;
    case 4:
      return;
    default:
      writer.string((value as { value: string }).value, 8);
      return;
  }
}
`,
    );
    assert.equal(
      block(output, "export function decodeTestValue"),
      `export function decodeTestValue(reader: XdrReader): TestValue {
  const type = reader.int();
  switch (type) {
    case 1:
      return { type, value: reader.int() };
    case 2:
    case 3:
      return { type, value: reader.hyper() };
    case 4:
      return { type };
    default:
      return { type, value: reader.string(8) };
  }
}
`,
    );
  });

  it("rejects an unknown discriminant when a union has no default arm", async () => {
    const output = await protocolOf(
      program(`
union remote_test_value switch (unsigned int kind) {
 case 1:
     int i;
};
struct remote_test_thing_ret {
    remote_test_value value;
};`),
    );

    assert.equal(
      block(output, "export function encodeTestValue"),
      `export function encodeTestValue(writer: XdrWriter, value: TestValue): void {
  writer.uint(value.kind);
  switch (value.kind) {
    case 1:
      writer.int(value.value);
      return;
    default:
      throw new XdrEncodeError(
        \`remote_test_value: unknown kind \${(value as { kind: number }).kind}\`,
      );
  }
}
`,
    );
    assert.equal(
      block(output, "export function decodeTestValue"),
      `export function decodeTestValue(reader: XdrReader): TestValue {
  const kind = reader.uint();
  switch (kind) {
    case 1:
      return { kind, value: reader.int() };
    default:
      throw new XdrDecodeError(\`remote_test_value: unknown kind \${kind}\`);
  }
}
`,
    );
  });

  it("emits only the types allowlisted procedures reach", async () => {
    const output = await protocolOf(
      program(`
struct remote_unused { int x; };
enum remote_mode { REMOTE_MODE_OFF = 0, REMOTE_MODE_ON = 1 };
struct remote_test_thing_args { remote_mode mode; };`),
    );

    assert.ok(!output.includes("Unused"));
    assert.equal(
      block(output, "export const Mode"),
      `export const Mode = {
  OFF: 0,
  ON: 1,
} as const;
`,
    );
    assert.match(output, /mode: number;/);
    assert.match(output, /writer\.int\(value\.mode\);/);
  });

  it("emits a procedure table entry and a method per procedure", async () => {
    const output = await protocolOf(
      program(
        `
struct remote_domain_get_xml_desc_args { unsigned int flags; };
struct remote_domain_get_xml_desc_ret { string xml<16>; };
struct remote_test_thing_args { int x; };`,
        "/** @writestream: 1 */ REMOTE_PROC_DOMAIN_GET_XML_DESC = 14,",
      ),
      {
        allowlist:
          "REMOTE_PROC_DOMAIN_GET_XML_DESC\nREMOTE_PROC_TEST_THING since=none\n",
      },
    );

    assert.equal(
      block(output, "export const remoteProcedures"),
      `export const remoteProcedures = {
  testThing: {
    program: REMOTE_PROGRAM,
    version: REMOTE_PROTOCOL_VERSION,
    number: 1,
    name: "REMOTE_PROC_TEST_THING",
    stream: "none",
    since: null,
  },
  domainGetXmlDesc: {
    program: REMOTE_PROGRAM,
    version: REMOTE_PROTOCOL_VERSION,
    number: 14,
    name: "REMOTE_PROC_DOMAIN_GET_XML_DESC",
    stream: "write",
    since: "0.3.0",
  },
} as const satisfies Record<string, ProcedureInfo>;
`,
    );
    assert.equal(
      block(output, "  testThing("),
      `  testThing(args: TestThingArgs, options?: CallOptions): Promise<void> {
    return this.#transport.call(
      remoteProcedures.testThing,
      (writer) => encodeTestThingArgs(writer, args),
      decodeNothing,
      options,
    );
  }
`,
    );
    assert.match(
      output,
      /REMOTE_PROC_DOMAIN_GET_XML_DESC \(virDomainGetXMLDesc\), since libvirt 0\.3\.0\./,
    );
    assert.equal(
      block(output, "  domainGetXmlDesc("),
      `  domainGetXmlDesc(
    args: DomainGetXmlDescArgs,
    options?: StreamCallOptions,
  ): Promise<{ ret: DomainGetXmlDescRet; stream: Writable }> {
    return this.#transport.callStream(
      remoteProcedures.domainGetXmlDesc,
      (writer) => encodeDomainGetXmlDescArgs(writer, args),
      decodeDomainGetXmlDescRet,
      options,
    );
  }
}
`,
    );
  });

  it("puts procedures with a message struct in the event table", async () => {
    const apiXml = API_XML.replace(
      "</symbols>",
      "<enum name='VIR_DOMAIN_EVENT_ID_REBOOT' file='libvirt-domain' value='1' type='virDomainEventID' version='0.8.0'/>\n</symbols>",
    );
    const output = await protocolOf(
      program(
        `
struct remote_domain_event_callback_reboot_msg { int callbackID; };
struct remote_test_thing_args { int x; };`,
        "REMOTE_PROC_DOMAIN_EVENT_CALLBACK_REBOOT = 319,",
      ),
      {
        apiXml,
        allowlist:
          "REMOTE_PROC_DOMAIN_EVENT_CALLBACK_REBOOT\nREMOTE_PROC_TEST_THING since=none\n",
      },
    );

    assert.equal(
      block(output, "export const remoteEvents"),
      `export const remoteEvents = {
  domainEventCallbackReboot: {
    program: REMOTE_PROGRAM,
    version: REMOTE_PROTOCOL_VERSION,
    number: 319,
    name: "REMOTE_PROC_DOMAIN_EVENT_CALLBACK_REBOOT",
    since: "0.8.0",
    decode: decodeDomainEventCallbackRebootMsg,
  },
} as const satisfies Record<string, EventInfo<unknown>>;
`,
    );
    assert.match(output, /callbackID: number;/);
    assert.ok(!output.includes("domainEventCallbackReboot("));
  });

  it("emits libvirt's enum values as named constant groups", async () => {
    const apiXml = API_XML.replace(
      "</symbols>",
      `<enum name='VIR_ERR_OK' file='virterror' value='0' type='virErrorNumber' version='0.1.0'/>
<enum name='VIR_ERR_NO_DOMAIN' file='virterror' value='42' type='virErrorNumber' version='0.1.0'/>
<enum name='VIR_WAR_NO_NETWORK' file='virterror' value='41' type='virErrorNumber' version='0.1.0'/>
<enum name='VIR_ERR_NUMBER_LAST' file='virterror' value='115' type='virErrorNumber' version='5.0.0'/>
<enum name='VIR_DOMAIN_NONE' file='libvirt-domain' value='0' type='virDomainModificationImpact' version='0.9.2'/>
<enum name='VIR_DOMAIN_AFFECT_CONFIG' file='libvirt-domain' value='VIR_TYPED_PARAM_INT' type='virDomainModificationImpact' version='0.9.2'/>
<enum name='VIR_NETWORK_UPDATE_COMMAND_MODIFY' file='libvirt-network' value='1' type='virNetworkUpdateCommand' version='0.10.2'/>
<enum name='VIR_NETWORK_UPDATE_COMMAND_ADD_LAST' file='libvirt-network' value='3' type='virNetworkUpdateCommand' version='0.10.2'/>
<enum name='VIR_NETWORK_UPDATE_COMMAND_ADD_FIRST' file='libvirt-network' value='4' type='virNetworkUpdateCommand' version='0.10.2'/>
<enum name='VIR_NETWORK_UPDATE_COMMAND_LAST' file='libvirt-network' value='5' type='virNetworkUpdateCommand' version='0.10.2'/>
</symbols>`,
    );
    const files = await run(
      program("struct remote_test_thing_args { int x; };"),
      {
        apiXml,
      },
    );
    const constants = files.find((file) => file.path === "constants.ts")!.text;

    assert.equal(
      block(constants, "/** virErrorNumber */"),
      `/** virErrorNumber */
export const ErrorNumber = {
  ERR_OK: 0,
  WAR_NO_NETWORK: 41,
  ERR_NO_DOMAIN: 42,
} as const;
`,
    );
    assert.equal(
      block(constants, "/** virDomainModificationImpact */"),
      `/** virDomainModificationImpact */
export const DomainModificationImpact = {
  NONE: 0,
  AFFECT_CONFIG: 1,
} as const;
`,
    );
    assert.equal(
      block(constants, "/** virNetworkUpdateCommand */"),
      `/** virNetworkUpdateCommand */
export const NetworkUpdateCommand = {
  MODIFY: 1,
  ADD_LAST: 3,
  ADD_FIRST: 4,
} as const;
`,
    );
  });

  it("marks the output as generated", async () => {
    const files = await run(
      program("struct remote_test_thing_args { int x; };"),
    );

    for (const file of files) {
      assert.match(
        file.text,
        /^\/\/ Generated by scripts\/generate\.mts from libvirt 12\.5\.0\. Do not edit\.\n/,
      );
    }
  });

  describe("fails", () => {
    const fails = async (
      source: string,
      message: RegExp,
      options?: { allowlist?: string; apiXml?: string },
    ): Promise<void> => {
      await assert.rejects(run(source, options), message);
    };

    it("on an allowlisted name the protocol does not define", () =>
      fails(
        program("struct remote_test_thing_args { int x; };"),
        /unknown procedures in allowlist: REMOTE_PROC_TEST_THNG/,
        {
          allowlist: "REMOTE_PROC_TEST_THNG\n",
        },
      ));

    it("on a procedure whose libvirt version cannot be found", () =>
      fails(
        program("struct remote_test_thing_args { int x; };"),
        /no libvirt API version found for REMOTE_PROC_TEST_THING/,
        {
          allowlist: "REMOTE_PROC_TEST_THING\n",
        },
      ));

    it("on an unknown allowlist option", () =>
      fails(
        program("struct remote_test_thing_args { int x; };"),
        /allowlist line 1: unknown option stream=read/,
        {
          allowlist: "REMOTE_PROC_TEST_THING stream=read\n",
        },
      ));

    it("on an unsupported definition", () =>
      fails(
        program("program REMOTE { version V1 { int F(int) = 1; } = 1; } = 2;"),
        /remote_protocol\.x:4: unsupported definition program/,
      ));

    it("on an unsupported type", () =>
      fails(
        program("struct remote_test_thing_args { quadruple x; };"),
        /unsupported type quadruple/,
      ));

    it("on an unexpected character", () =>
      fails(
        program("struct remote_test_thing_args { int x; } @;"),
        /unexpected character "@"/,
      ));

    it("on an undefined type", () =>
      fails(
        program("struct remote_test_thing_args { remote_missing x; };"),
        /unknown type remote_missing/,
      ));

    it("on an undefined constant", () =>
      fails(
        program(
          "struct remote_test_thing_args { int x<REMOTE_MISSING_MAX>; };",
        ),
        /unknown constant REMOTE_MISSING_MAX/,
      ));

    it("on a union over a non-integer discriminant", () =>
      fails(
        program(
          "union remote_u switch (hyper h) { case 1: int i; };\nstruct remote_test_thing_args { remote_u u; };",
        ),
        /remote_u: unsupported union discriminant/,
      ));
  });
});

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

describe("generate", () => {
  describe("fails", () => {
    const fails = async (
      source: string,
      message: RegExp,
      options?: { allowlist?: string; apiXml?: string },
    ): Promise<void> => {
      await assert.rejects(run(source, options), message);
    };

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
  });
});

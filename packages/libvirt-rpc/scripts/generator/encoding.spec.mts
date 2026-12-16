import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { encodingChanges, type GeneratorInput } from "./generate.mts";

const API_XML = `<?xml version="1.0" encoding="UTF-8"?>
<api name='libvirt'>
  <symbols>
    <function name='virDomainGetXMLDesc' file='libvirt-domain' module='libvirt-domain' version='0.3.0'>
    </function>
    <function name='virDomainGetName' file='libvirt-domain' module='libvirt-domain' version='0.3.0'>
    </function>
  </symbols>
</api>
`;

const ENVELOPE = `
struct virNetMessageHeader {
    unsigned prog;
    unsigned vers;
    int proc;
};
`;

const PROGRAM = `
const REMOTE_PROGRAM = 0x20008086;
const REMOTE_PROTOCOL_VERSION = 1;
const REMOTE_STRING_MAX = 4194304;
typedef string remote_nonnull_string<REMOTE_STRING_MAX>;
struct remote_nonnull_domain {
    remote_nonnull_string name;
    opaque uuid[16];
    int id;
};
struct remote_domain_get_xml_desc_args {
    remote_nonnull_domain dom;
    unsigned int flags;
};
struct remote_domain_get_xml_desc_ret {
    remote_nonnull_string xml;
};
struct remote_domain_get_name_args {
    hyper id;
};
enum remote_procedure {
    REMOTE_PROC_DOMAIN_GET_XML_DESC = 14,
    REMOTE_PROC_DOMAIN_GET_NAME = 15
};
`;

const input = (
  program: string,
  envelope = ENVELOPE,
): Omit<GeneratorInput, "prettier"> => ({
  libvirtVersion: "12.10.0",
  envelopes: [{ file: "virnetprotocol.x", text: envelope }],
  programs: [{ file: "remote_protocol.x", text: program }],
  apiXml: API_XML,
  allowlist: "REMOTE_PROC_DOMAIN_GET_XML_DESC\n",
});

const changes = (after: string, envelope?: string): string[] =>
  encodingChanges(input(PROGRAM), input(after, envelope));

describe("encodingChanges", () => {
  it("finds nothing when the protocol is unchanged", () => {
    assert.deepEqual(changes(PROGRAM), []);
  });

  it("ignores additions and changes outside the allowlisted procedures", () => {
    const after = PROGRAM.replace("hyper id;", "hyper id;\n    int extra;")
      .replace(
        "REMOTE_PROC_DOMAIN_GET_NAME = 15",
        "REMOTE_PROC_DOMAIN_GET_NAME = 15,\n    REMOTE_PROC_DOMAIN_NEW = 16",
      )
      .replace(
        "struct remote_domain_get_name_args",
        "struct remote_domain_new_args { int x; };\nstruct remote_domain_get_name_args",
      );
    assert.deepEqual(changes(after), []);
  });

  it("ignores renamed fields that encode the same way", () => {
    assert.deepEqual(
      changes(PROGRAM.replace("unsigned int flags;", "unsigned int mode;")),
      [],
    );
  });

  it("reports a field added to an allowlisted procedure's arguments", () => {
    const after = PROGRAM.replace(
      "unsigned int flags;\n};",
      "unsigned int flags;\n    int extra;\n};",
    );
    assert.deepEqual(changes(after), ["REMOTE_PROC_DOMAIN_GET_XML_DESC"]);
  });

  it("reports a change in a type the procedure reaches through others", () => {
    const after = PROGRAM.replace("opaque uuid[16];", "opaque uuid[32];");
    assert.deepEqual(changes(after), ["REMOTE_PROC_DOMAIN_GET_XML_DESC"]);
  });

  it("reports a changed bound constant", () => {
    const after = PROGRAM.replace(
      "REMOTE_STRING_MAX = 4194304",
      "REMOTE_STRING_MAX = 1024",
    );
    assert.deepEqual(changes(after), ["REMOTE_PROC_DOMAIN_GET_XML_DESC"]);
  });

  it("reports a renumbered procedure", () => {
    const after = PROGRAM.replace("GET_XML_DESC = 14", "GET_XML_DESC = 114");
    assert.deepEqual(changes(after), ["REMOTE_PROC_DOMAIN_GET_XML_DESC"]);
  });

  it("reports a change to the message envelope", () => {
    const envelope = ENVELOPE.replace(
      "int proc;",
      "int proc;\n    unsigned serial;",
    );
    assert.deepEqual(changes(PROGRAM, envelope), ["virnetprotocol.x"]);
  });

  it("treats a fixed char array as the same wire encoding as int elements", () => {
    const withChars = PROGRAM.replace(
      "unsigned int flags;\n};",
      "unsigned int flags;\n    char model[32];\n};",
    );
    const withInts = withChars.replace("char model[32]", "int model[32]");
    assert.deepEqual(encodingChanges(input(withInts), input(withChars)), []);
  });

  it("reports a char array that changes length", () => {
    const before = PROGRAM.replace(
      "unsigned int flags;\n};",
      "unsigned int flags;\n    char model[32];\n};",
    );
    assert.deepEqual(
      encodingChanges(input(before), input(before.replace("[32]", "[64]"))),
      ["REMOTE_PROC_DOMAIN_GET_XML_DESC"],
    );
  });
});

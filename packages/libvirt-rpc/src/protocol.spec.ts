import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import {
  decodeNodeGetInfoRet,
  decodeTypedParam,
  encodeNetMessageHeader,
  encodeTypedParam,
  REMOTE_PROGRAM,
} from "./generated/protocol";
import { XdrReader, XdrWriter } from "./xdr";

const encode = (write: (writer: XdrWriter) => void): Buffer => {
  const writer = new XdrWriter();
  write(writer);
  return Buffer.from(writer.bytes());
};

describe("generated protocol codecs", () => {
  it("encode the RPC header as six big-endian words", () => {
    const bytes = encode((writer) =>
      encodeNetMessageHeader(writer, {
        prog: REMOTE_PROGRAM,
        vers: 1,
        proc: 1,
        type: 0,
        serial: 7,
        status: 0,
      }),
    );

    assert.equal(
      bytes.toString("hex"),
      "20008086" +
        "00000001" +
        "00000001" +
        "00000000" +
        "00000007" +
        "00000000",
    );
  });

  it("decode NODE_GET_INFO's char model[32] as 32 four-byte integers", () => {
    const model = Buffer.alloc(32 * 4);
    [..."x86_64"].forEach((character, index) =>
      model.writeInt32BE(character.charCodeAt(0), index * 4),
    );
    const memory = Buffer.alloc(8);
    memory.writeBigUInt64BE(16_777_216n);
    const counts = Buffer.alloc(4 * 6);
    [8, 2400, 1, 1, 4, 2].forEach((value, index) =>
      counts.writeInt32BE(value, index * 4),
    );
    const input = Buffer.concat([model, memory, counts]);

    const reader = new XdrReader(input);
    const info = decodeNodeGetInfoRet(reader);
    reader.done();

    assert.equal(String.fromCharCode(...info.model.filter(Boolean)), "x86_64");
    assert.equal(info.memory, 16_777_216n);
    assert.deepEqual(
      [info.cpus, info.mhz, info.nodes, info.sockets, info.cores, info.threads],
      [8, 2400, 1, 1, 4, 2],
    );
  });

  it("round-trip a typed parameter through its union arm", () => {
    const parameter = {
      field: "state.state",
      value: { type: 7 as const, value: "running" },
    };
    const bytes = encode((writer) => encodeTypedParam(writer, parameter));

    assert.deepEqual(decodeTypedParam(new XdrReader(bytes)), parameter);
    assert.equal(bytes.readInt32BE(4 + 12), 7);
  });
});

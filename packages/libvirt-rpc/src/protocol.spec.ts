import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import {
  remoteProcedures,
  encodeDomainAttachDeviceFlagsArgs,
  decodeConnectListAllNodeDevicesRet,
  decodeDomainGetBlockIoTuneRet,
  decodeDomainInterfaceAddressesRet,
  encodeDomainGetBlockIoTuneArgs,
  encodeDomainMigratePerform3ParamsArgs,
  decodeNodeGetInfoRet,
  encodeNodeGetInfoRet,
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
  it("encodes device XML followed by the impact flags and decodes node handles", () => {
    assert.equal(remoteProcedures.domainAttachDeviceFlags.number, 160);
    const bytes = encode((writer) =>
      encodeDomainAttachDeviceFlagsArgs(writer, {
        dom: { name: "vm", uuid: Buffer.alloc(16), id: -1 },
        xml: "<rng/>",
        flags: 2,
      }),
    );
    assert.equal(
      bytes.toString("hex"),
      "00000002766d0000" +
        "00".repeat(16) +
        "ffffffff000000063c726e672f3e000000000002",
    );
    const reader = new XdrReader(
      Buffer.from("00000001000000037063690000000001", "hex"),
    );
    assert.deepEqual(decodeConnectListAllNodeDevicesRet(reader), {
      devices: [{ name: "pci" }],
      ret: 1,
    });
    reader.done();
  });

  it("encodes a parameter count query for every disk and decodes its count-only reply", () => {
    assert.equal(remoteProcedures.domainGetBlockIoTune.number, 253);
    const bytes = encode((writer) =>
      encodeDomainGetBlockIoTuneArgs(writer, {
        dom: { name: "vm", uuid: Buffer.alloc(16), id: 3 },
        disk: null,
        nparams: 0,
        flags: 1,
      }),
    );
    assert.equal(
      bytes.toString("hex"),
      "00000002766d0000" +
        "00".repeat(16) +
        "00000003" +
        "000000000000000000000001",
    );
    const reader = new XdrReader(Buffer.from("0000000000000014", "hex"));
    assert.deepEqual(decodeDomainGetBlockIoTuneRet(reader), {
      params: [],
      nparams: 20,
    });
    reader.done();
  });

  it("encodes a peer-to-peer migration with typed parameters and an empty cookie", () => {
    assert.equal(remoteProcedures.domainMigratePerform3Params.number, 305);
    const bytes = encode((writer) =>
      encodeDomainMigratePerform3ParamsArgs(writer, {
        dom: { name: "vm", uuid: Buffer.alloc(16), id: 3 },
        dconnuri: "qemu+ssh://b/system",
        params: [{ field: "bandwidth", value: { type: 4, value: 64n } }],
        cookieIn: new Uint8Array(0),
        flags: 3,
      }),
    );
    assert.equal(
      bytes.toString("hex"),
      "00000002766d0000" +
        "00".repeat(16) +
        "00000003" +
        // dconnuri: present, 19 bytes, padded to 20
        "0000000100000013" +
        Buffer.from("qemu+ssh://b/system").toString("hex") +
        "00" +
        // one parameter: "bandwidth" (9 bytes, padded), ULLONG 64
        "0000000100000009" +
        Buffer.from("bandwidth").toString("hex") +
        "000000" +
        "000000040000000000000040" +
        // empty cookie, flags
        "0000000000000003",
    );
  });

  it("decodes guest interface addresses, with a missing hardware address as null", () => {
    const reader = new XdrReader(
      Buffer.from(
        "00000001" +
          // name "lo", no hwaddr
          "000000026c6f0000" +
          "00000000" +
          // one address: IPv4 127.0.0.1/8
          "00000001" +
          "00000000" +
          "00000009" +
          Buffer.from("127.0.0.1").toString("hex") +
          "000000" +
          "00000008",
        "hex",
      ),
    );
    assert.deepEqual(decodeDomainInterfaceAddressesRet(reader), {
      ifaces: [
        {
          name: "lo",
          hwaddr: null,
          addrs: [{ type: 0, addr: "127.0.0.1", prefix: 8 }],
        },
      ],
    });
    reader.done();
  });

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

  it("decode NODE_GET_INFO's char model[32] as a string from 32 four-byte integers", () => {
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

    assert.equal(info.model, "x86_64");
    assert.equal(info.memory, 16_777_216n);
    assert.deepEqual(
      [info.cpus, info.mhz, info.nodes, info.sockets, info.cores, info.threads],
      [8, 2400, 1, 1, 4, 2],
    );
  });

  it("encode a char array as NUL-padded four-byte integers and refuse one that is too long", () => {
    const info = {
      model: "h\u00e9llo",
      memory: 1n,
      cpus: 1,
      mhz: 1,
      nodes: 1,
      sockets: 1,
      cores: 1,
      threads: 1,
    };
    const bytes = encode((writer) => encodeNodeGetInfoRet(writer, info));
    assert.equal(bytes.length, 32 * 4 + 8 + 6 * 4);
    assert.deepEqual(
      [...Array(7).keys()].map((index) => bytes.readInt32BE(index * 4)),
      [0x68, -61, -87, 0x6c, 0x6c, 0x6f, 0],
    );
    assert.deepEqual(decodeNodeGetInfoRet(new XdrReader(bytes)), info);
    assert.throws(
      () =>
        encode((writer) =>
          encodeNodeGetInfoRet(writer, { ...info, model: "x".repeat(33) }),
        ),
      /model/,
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

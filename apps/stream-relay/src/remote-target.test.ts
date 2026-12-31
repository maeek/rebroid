import { test, vi } from "vitest";
import assert from "node:assert/strict";
import type { Socket } from "node:net";
import { RelayError, type RelayErrorCode } from "./relay-error";
import { dialRemote } from "./remote-target";
import { RelayTargets } from "./targets";
import { interfacesOf } from "./testing/relay";

const targets = new RelayTargets([], () => ({}));
const socket = {} as Socket;
const { signal } = new AbortController();
const ssh = (host: string) => ({ host, port: 22, serverPort: null });

/** Dials with the outcome each address has; any other connects. */
const dialling = (outcomes: Record<string, RelayErrorCode> = {}) => {
  const dialled: string[] = [];
  return {
    dialled,
    dial: async (address: string) => {
      dialled.push(address);
      if (address in outcomes) throw new RelayError(outcomes[address]);
      return socket;
    },
  };
};

const answering = (count: number) => async () =>
  Array.from({ length: count }, (_, index) => `192.0.2.${index + 1}`);

test("tries three addresses at most", async () => {
  const { dial, dialled } = dialling({
    "192.0.2.1": "target_unreachable",
    "192.0.2.2": "target_unreachable",
    "192.0.2.3": "target_unreachable",
  });
  const lookUp = answering(4);
  await assert.rejects(
    dialRemote(ssh("pc"), signal, { targets, lookUp, dial }),
    { code: "target_unreachable" },
  );
  assert.equal(dialled.length, 3);
});

test("reads eight answers at most", async () => {
  const { dial, dialled } = dialling();
  const lookUp = async () => [
    ...Array.from({ length: 8 }, () => "127.0.0.1"),
    "192.0.2.1",
  ];
  await assert.rejects(
    dialRemote(ssh("pc"), signal, { targets, lookUp, dial }),
    { code: "target_refused", problem: "own_address" },
  );
  assert.deepEqual(dialled, []);
});

test("refuses when every address turns out to be the host's own", async () => {
  const { dial } = dialling({ "192.0.2.1": "target_refused" });
  await assert.rejects(
    dialRemote(ssh("192.0.2.1"), signal, {
      targets,
      lookUp: answering(0),
      dial,
    }),
    { code: "target_refused" },
  );
});

test("gives up on a name after three seconds", async () => {
  const { dial } = dialling();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const dialled = dialRemote(ssh("pc"), signal, {
    targets,
    lookUp: () => new Promise(() => undefined),
    dial,
  });
  vi.advanceTimersByTime(3_000);
  await assert.rejects(dialled, {
    code: "target_refused",
    problem: "name_unknown",
  });
});

test("connects to nothing for a caller that has left", async () => {
  const { dial, dialled } = dialling();
  await assert.rejects(
    dialRemote(ssh("192.0.2.1"), AbortSignal.abort(), {
      targets,
      lookUp: answering(0),
      dial,
    }),
  );
  assert.deepEqual(dialled, []);
});

test("tells dialling which address is the server's own", async () => {
  const own = new RelayTargets([], () =>
    interfacesOf({ eth0: ["192.168.1.2/24"] }),
  );
  const dialled: [string, boolean | undefined][] = [];
  const connect = (host: string) =>
    dialRemote({ host, port: 22, serverPort: 22 }, signal, {
      targets: own,
      lookUp: answering(0),
      dial: async (address, _port, _signal, isServer) => {
        dialled.push([address, isServer]);
        return socket;
      },
    });
  await connect("192.168.1.2");
  // It may still turn out to be the host's: a bridge without a carrier is not in the list.
  await connect("192.168.1.3");
  assert.deepEqual(dialled, [
    ["192.168.1.2", true],
    ["192.168.1.3", false],
  ]);
});

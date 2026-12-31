import { test, vi } from "vitest";
import assert from "node:assert/strict";
import type { Socket } from "node:net";
import { RelayError, type RelayErrorCode } from "./relay-error";
import { dialRemote } from "./remote-target";
import { RelayTargets } from "./targets";

const targets = new RelayTargets([], () => ({}));
const socket = {} as Socket;
const { signal } = new AbortController();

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

test("tries the next address when one does not answer", async () => {
  const { dial, dialled } = dialling({
    "192.0.2.1": "timeout",
    "192.0.2.2": "target_refused",
  });
  const lookUp = answering(4);
  assert.deepEqual(
    await dialRemote("pc", 22, signal, { targets, lookUp, dial }),
    { address: "192.0.2.3", socket },
  );
  assert.deepEqual(dialled, ["192.0.2.1", "192.0.2.2", "192.0.2.3"]);
});

test("tries three addresses at most", async () => {
  const { dial, dialled } = dialling({
    "192.0.2.1": "target_unreachable",
    "192.0.2.2": "target_unreachable",
    "192.0.2.3": "target_unreachable",
  });
  const lookUp = answering(4);
  await assert.rejects(
    dialRemote("pc", 22, signal, { targets, lookUp, dial }),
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
    dialRemote("pc", 22, signal, { targets, lookUp, dial }),
    { code: "target_refused" },
  );
  assert.deepEqual(dialled, []);
});

test("refuses when every address turns out to be the host's own", async () => {
  const { dial } = dialling({ "192.0.2.1": "target_refused" });
  await assert.rejects(
    dialRemote("192.0.2.1", 22, signal, {
      targets,
      lookUp: answering(0),
      dial,
    }),
    { code: "target_refused" },
  );
});

test("gives up on a name after three seconds", async (t) => {
  const { dial } = dialling();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const dialled = dialRemote("pc", 22, signal, {
    targets,
    lookUp: () => new Promise(() => undefined),
    dial,
  });
  vi.advanceTimersByTime(3_000);
  await assert.rejects(dialled, { code: "target_refused" });
});

test("connects to nothing for a caller that has left", async () => {
  const { dial, dialled } = dialling();
  await assert.rejects(
    dialRemote("192.0.2.1", 22, AbortSignal.abort(), {
      targets,
      lookUp: answering(0),
      dial,
    }),
  );
  assert.deepEqual(dialled, []);
});

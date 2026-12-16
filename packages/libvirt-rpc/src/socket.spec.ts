import { strict as assert } from "node:assert";
import { Socket } from "node:net";
import { describe, it } from "node:test";
import { waitForConnect } from "./socket";

const never = new AbortController().signal;

describe("waitForConnect", () => {
  it("resolves once the socket emits the connect event", async () => {
    const socket = new Socket();
    const connected = waitForConnect(socket, "connect", never);
    socket.emit("connect");
    await connected;
    assert.equal(socket.destroyed, false);
    socket.destroy();
  });

  it("destroys the socket when connecting fails", async () => {
    const socket = new Socket();
    const connected = waitForConnect(socket, "connect", never);
    socket.emit("error", new Error("refused"));
    await assert.rejects(connected, /refused/);
    assert.equal(socket.destroyed, true);
  });

  it("destroys the socket when the step after connecting fails", async () => {
    const socket = new Socket();
    const connected = waitForConnect(socket, "secureConnect", never, () =>
      Promise.reject(new Error("certificate refused")),
    );
    socket.emit("secureConnect");
    await assert.rejects(connected, /certificate refused/);
    assert.equal(socket.destroyed, true);
  });

  it("destroys the socket and rejects with the reason when aborted", async () => {
    const socket = new Socket();
    const controller = new AbortController();
    const connected = waitForConnect(socket, "connect", controller.signal);
    const reason = new Error("stop");
    controller.abort(reason);
    await assert.rejects(connected, (error) => error === reason);
    assert.equal(socket.destroyed, true);
  });
});

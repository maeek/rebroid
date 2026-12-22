import { strict as assert } from "node:assert";
import { it } from "node:test";
import { CONNECTION_WINDOW, MAX_STREAMS, STREAM_WINDOW } from "./limits";

it("gives the connection room for a full window of every stream", () => {
  assert.equal(CONNECTION_WINDOW, MAX_STREAMS * STREAM_WINDOW);
});

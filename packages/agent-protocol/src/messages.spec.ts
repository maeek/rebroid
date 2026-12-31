import { expect, it } from "vitest";
import { MAX_JSON_VALUES } from "./limits";
import { encodeMessage, parseMessage } from "./messages";
import { AgentLinkError } from "./types";

it("neither reads nor sends a message with too many values", () => {
  const list = (length: number) => Array<number>(length).fill(1);
  const bytes = (length: number) => Buffer.from(JSON.stringify(list(length)));
  expect(parseMessage(bytes(MAX_JSON_VALUES))).toHaveLength(MAX_JSON_VALUES);
  expect(() => parseMessage(bytes(MAX_JSON_VALUES + 1))).toThrow(
    AgentLinkError,
  );
  expect(encodeMessage(list(MAX_JSON_VALUES + 1), Infinity)).toBeNull();
});

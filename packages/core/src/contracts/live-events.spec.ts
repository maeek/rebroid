import assert from "node:assert/strict";
import { test } from "node:test";
import { featureFlagKeys } from "../capabilities/index";
import {
  createLiveEventsTokenSchema,
  revokeLiveEventsSchema,
} from "./live-events";

const [feed] = featureFlagKeys;
const token = { userId: "alice", scope: "owner", feeds: [feed] };

test("a token is for one account, one scope and any set of feeds", () => {
  for (const change of [
    { feeds: [] },
    { feeds: [...featureFlagKeys] },
    { scope: "all" },
  ]) {
    const body = { ...token, ...change };
    assert.deepEqual(createLiveEventsTokenSchema.parse(body), body);
  }
  for (const [field, change] of [
    ["userId", { userId: "" }],
    ["userId", { userId: " alice" }],
    ["userId", { userId: "x".repeat(201) }],
    ["scope", { scope: "none" }],
    ["feeds", { feeds: [feed, feed] }],
    ["feeds", { feeds: ["unknown"] }],
    ["feeds", { feeds: undefined }],
    [undefined, { more: 1 }],
  ] as const) {
    const { error } = createLiveEventsTokenSchema.safeParse({
      ...token,
      ...change,
    });
    assert.equal(error?.issues[0].path[0], field, JSON.stringify(change));
  }
});

test("a revocation names 1 to 256 accounts", () => {
  const accepts = (ownerUserIds: string[]) =>
    revokeLiveEventsSchema.safeParse({ ownerUserIds }).success;
  assert.ok(accepts(["alice"]) && accepts(Array(256).fill("alice")));
  for (const refused of [[], Array(257).fill("alice"), ["alice "]])
    assert.equal(accepts(refused), false);
});

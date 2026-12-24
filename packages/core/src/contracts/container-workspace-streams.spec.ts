import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type CreateWorkspaceStream,
  createWorkspaceStreamSchema,
  revokeWorkspaceStreamsSchema,
  workspaceStreamAccessSchema,
} from "./container-workspace-streams";

const accountSessionId = "11111111-1111-4111-8111-111111111111";

const body: CreateWorkspaceStream = {
  streamOrigin: "https://rebroid.example.com:3444",
  accountSessionId,
  rights: { control: true },
};
const accepts = (changed: object) =>
  createWorkspaceStreamSchema.safeParse({ ...body, ...changed }).success;

test("a stream is asked for one origin, sign-in and set of rights", () => {
  assert.deepEqual(createWorkspaceStreamSchema.parse(body), body);
  assert.equal(accepts({ streamOrigin: "https://stream.example.com" }), true);
});

test("what is not exactly an https origin is refused", () => {
  for (const streamOrigin of [
    "",
    "null",
    "*",
    "rebroid.example.com",
    "http://rebroid.example.com",
    "https://rebroid.example.com/",
    "https://rebroid.example.com:443",
    "https://Rebroid.example.com",
    "https://rebroid.example.com/w/",
    "https://user@rebroid.example.com",
    "https://rebroid.example.com https://evil.example",
  ])
    assert.equal(accepts({ streamOrigin }), false, streamOrigin);
});

test("a request without a sign-in or rights, or with more, is refused", () => {
  for (const changed of [
    { accountSessionId: undefined },
    { accountSessionId: "alice" },
    { rights: undefined },
    { rights: {} },
    { rights: { control: "true" } },
    { rights: { control: true, clipboard: true } },
    { userId: "alice" },
  ])
    assert.equal(accepts(changed), false, JSON.stringify(changed));
});

test("a revocation names at least one account", () => {
  const accepts = (value: unknown) =>
    revokeWorkspaceStreamsSchema.safeParse(value).success;
  assert.equal(accepts({ ownerUserIds: ["alice"] }), true);
  assert.equal(accepts({ ownerUserIds: [] }), false);
  assert.equal(accepts({}), false);
});

test("web says who an account is and what it may do", () => {
  const access = {
    userId: "alice",
    accountSessionId,
    rights: { control: false },
  };
  assert.deepEqual(
    workspaceStreamAccessSchema.parse({ ...access, email: "a@example.com" }),
    access,
  );
  assert.equal(
    workspaceStreamAccessSchema.safeParse({ ...access, rights: undefined })
      .success,
    false,
  );
});

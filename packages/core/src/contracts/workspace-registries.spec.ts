import { test } from "vitest";
import assert from "node:assert/strict";
import { isWorkspaceRegistryUrl } from "./container-workspace-values";
import { workspaceRegistryFileSchema } from "./workspace-registries";

const image = { id: "editor", name: "Editor", image: "ghcr.io/example/a:1" };
const read = (changes: object) =>
  workspaceRegistryFileSchema.safeParse({
    version: 1,
    name: "Example",
    images: [{ ...image, ...changes }],
  }).success;

test("a registry is read over HTTPS, without a sign-in in its link", () => {
  assert.ok(isWorkspaceRegistryUrl("https://example.com/a.json?v=1"));
  for (const url of [
    "http://example.com/a.json",
    "https://user:password@example.com/a.json",
    "file:///etc/passwd",
    "example.com/a.json",
  ])
    assert.equal(isWorkspaceRegistryUrl(url), false, url);
});

test("a registry file needs little, and may hold what a later release adds", () => {
  assert.ok(read({}));
  assert.ok(read({ icon: "https://example.com/a.svg" }));
});

test("a registry file cannot name what would not reach the engine as an image", () => {
  assert.equal(read({ image: "../containers/json" }), false);
  assert.equal(read({ id: "a:b" }), false);
  assert.equal(read({ name: "a\nb" }), false);
  assert.equal(read({ memoryMb: 1 }), false);
});

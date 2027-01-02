import { expect, test } from "vitest";
import {
  isWithinRanges,
  isWorkspaceSubnet,
  workspaceNetworkOf,
  workspaceSubnetsOf,
} from "./network";

test("gives the bridge the first address of a block and the container the second", () => {
  expect(workspaceNetworkOf("10.213.0.16/28")).toEqual({
    subnet: "10.213.0.16/28",
    gateway: "10.213.0.17",
    address: "10.213.0.18",
  });
});

test("walks the blocks of every range in order", () => {
  expect([...workspaceSubnetsOf(["10.0.0.0/27", "10.1.0.0/28"])]).toEqual([
    "10.0.0.0/28",
    "10.0.0.16/28",
    "10.1.0.0/28",
  ]);
  expect(isWithinRanges(["10.0.0.0/27"], "10.0.0.16/28")).toBe(true);
  expect(isWithinRanges(["10.0.0.0/27"], "10.0.0.32/28")).toBe(false);
});

test.each([
  ["10.213.0.16/28", true],
  ["10.213.0.17/28", false],
  ["10.213.0.0/24", false],
  ["8.8.8.0/28", false],
  ["127.0.0.0/28", false],
  ["10.213.0.16", false],
  ["", false],
])("whether a workspace may have %s: %s", (subnet, allowed) => {
  expect(isWorkspaceSubnet(subnet)).toBe(allowed);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { alertKinds, alertRuleDefinitions } from "./alert-values";
import { saveAlertDestinationSchema, saveAlertRulesSchema } from "./alerts";

const accepts = (rule: object) =>
  saveAlertRulesSchema.safeParse({ rules: [{ enabled: true, ...rule }] })
    .success;

test("a rule holds the numbers of its kind, in their bounds, and no other", () => {
  for (const kind of alertKinds) {
    const { limit, minutes } = alertRuleDefinitions[kind];
    assert.ok(
      accepts({
        kind,
        limit: limit?.default ?? null,
        minutes: minutes?.default ?? null,
      }),
      kind,
    );
  }
  assert.ok(!accepts({ kind: "host.cpu", limit: null, minutes: 5 }));
  assert.ok(!accepts({ kind: "host.cpu", limit: 101, minutes: 5 }));
  assert.ok(!accepts({ kind: "host.disk", limit: 90, minutes: 5 }));
  assert.ok(!accepts({ kind: "container.failed", limit: 1, minutes: null }));
});

test("a kind is there once", () => {
  const rule = { kind: "host.disk", enabled: true, limit: 90, minutes: null };
  assert.ok(!saveAlertRulesSchema.safeParse({ rules: [rule, rule] }).success);
});

const target = (value: object) =>
  saveAlertDestinationSchema.safeParse({ name: "Phone", target: value })
    .success;

test("an address is http or https and holds no sign-in", () => {
  assert.ok(target({ type: "webhook", url: "http://192.168.1.4:8080/hook" }));
  assert.ok(!target({ type: "webhook", url: "file:///etc/passwd" }));
  assert.ok(!target({ type: "webhook", url: "https://me:secret@host/" }));
  assert.ok(!target({ type: "discord", url: "http://discord.com/api" }));
});

test("a header, a topic and a chat cannot smuggle anything else", () => {
  const url = "https://example.test";
  assert.ok(!target({ type: "webhook", url, authorization: "a\r\nx-b: c" }));
  assert.ok(!target({ type: "ntfy", server: url, topic: "../admin" }));
  const botToken = "123456:abcdefghijklmnop";
  assert.ok(target({ type: "telegram", botToken, chatId: "-100123" }));
  assert.ok(!target({ type: "telegram", botToken: "1/../2", chatId: "1" }));
});

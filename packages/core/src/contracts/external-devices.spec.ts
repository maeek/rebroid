import assert from "node:assert/strict";
import { test } from "node:test";
import type { z } from "zod";
import {
  checkExternalTcpEndpointSchema,
  externalDeviceSchema,
  externalTcpPolicySchema,
  externalViewerSessionSchema,
  forgetExternalDeviceTrustsSchema,
  pairWirelessExternalDeviceSchema,
  registerExternalDeviceSchema,
  updateExternalDeviceTrustPolicySchema,
  updateExternalTcpPolicySchema,
  verifyExternalDeviceSchema,
} from "./external-devices";

const id = "6f1c2f43-2a5c-4f0e-9a4f-0d3c6b1e2a11";
const endpoint = "192.168.1.20:5555";

const refuses = (schema: z.ZodType, values: unknown[]) => {
  for (const value of values)
    assert.ok(!schema.safeParse(value).success, JSON.stringify(value));
};

const usb = { name: "Pixel", transport: "usb", candidateId: id };
const tcp = { name: "Pixel", transport: "tcp", endpoint };

test("a registration names a USB candidate or a TCP address", () => {
  for (const registration of [usb, tcp]) {
    assert.deepEqual(
      registerExternalDeviceSchema.parse({ ...registration, name: " Pixel " }),
      registration,
    );
    for (const name of ["ab", "x".repeat(100)])
      assert.ok(
        registerExternalDeviceSchema.safeParse({ ...registration, name })
          .success,
        name,
      );
    refuses(registerExternalDeviceSchema, [
      { ...registration, name: " x " },
      { ...registration, name: "x".repeat(101) },
      { ...registration, name: undefined },
      { ...registration, more: 1 },
    ]);
  }
  refuses(registerExternalDeviceSchema, [
    { ...usb, candidateId: "candidate" },
    { ...usb, transport: "tcp" },
    { ...tcp, transport: "usb" },
    { ...tcp, endpoint: "1".repeat(22) },
    { name: "Pixel" },
  ]);
  assert.equal(
    registerExternalDeviceSchema.meta()?.id,
    "RegisterExternalAndroidDeviceDto",
  );
});

test("a checked address may be one that is not allowed", () => {
  assert.ok(
    checkExternalTcpEndpointSchema.safeParse({ endpoint: "127.0.0.1:5555" })
      .success,
  );
  refuses(checkExternalTcpEndpointSchema, [{ endpoint: "1".repeat(22) }]);
});

test("wireless pairing takes the details of its method only", () => {
  const code = { method: "code", endpoint, password: "123456" };
  const qr = {
    method: "qr",
    service: `studio-${"a".repeat(24)}`,
    password: "0".repeat(32),
  };
  for (const pairing of [code, qr])
    assert.deepEqual(pairWirelessExternalDeviceSchema.parse(pairing), pairing);
  refuses(pairWirelessExternalDeviceSchema, [
    { ...code, password: "12345" },
    { ...code, endpoint: "127.0.0.1:5555" },
    { ...code, service: qr.service },
    { ...qr, password: "123456" },
    { ...qr, service: "studio-1" },
    { ...qr, method: "code" },
  ]);
});

test("the policies keep their limits in a request", () => {
  const policy = { revision: 0, endpoints: [endpoint, "10.0.0.0/24"] };
  assert.deepEqual(updateExternalTcpPolicySchema.parse(policy), policy);
  refuses(updateExternalTcpPolicySchema, [
    { ...policy, revision: -1 },
    { ...policy, revision: Number.MAX_SAFE_INTEGER },
    { ...policy, endpoints: ["10.0.0.1/24"] },
    { ...policy, endpoints: Array(129).fill(endpoint) },
  ]);
  // Deployment settings may allow more addresses than a request.
  assert.ok(
    externalTcpPolicySchema.safeParse({
      ...policy,
      endpoints: Array(129).fill(endpoint),
    }).success,
  );

  for (const days of [7, 30, 90, 365, null])
    assert.ok(
      updateExternalDeviceTrustPolicySchema.safeParse({ enabled: true, days })
        .success,
      String(days),
    );
  refuses(updateExternalDeviceTrustPolicySchema, [
    { enabled: true, days: 8 },
    { enabled: true },
    { enabled: true, days: 7, more: 1 },
  ]);
});

test("one request forgets a limited number of devices", () => {
  const ids = (count: number) => ({ ids: Array(count).fill(id) as string[] });
  for (const count of [1, 500])
    assert.ok(forgetExternalDeviceTrustsSchema.safeParse(ids(count)).success);
  refuses(forgetExternalDeviceTrustsSchema, [
    ids(0),
    ids(501),
    { ids: ["device"] },
  ]);
});

test("a verification code has six digits", () => {
  const verification = { attemptId: id, proof: "phone_code", code: "123456" };
  assert.deepEqual(
    verifyExternalDeviceSchema.parse(verification),
    verification,
  );
  refuses(verifyExternalDeviceSchema, [
    { ...verification, code: "12345" },
    { ...verification, proof: "trusted" },
  ]);
});

test("a device keeps its whole connection, also with a state added later", () => {
  const device = {
    kind: "external",
    id,
    name: "Pixel",
    ownerUserId: "user-1",
    transport: "tcp",
    connection: {
      displaySize: { width: 1080, height: 2340 },
      profile: {
        manufacturer: "samsung",
        model: "SM-S931B",
        androidRelease: "16",
        sdk: "36",
        oneUi: "80500",
        extraDisplay: "samsung-dex",
      },
      desktopMode: "samsung-dex",
      virtualDisplays: true,
      state: "ready",
      failure: null,
      attemptId: id,
      attachmentId: id,
      observedAt: "2026-12-01T10:00:00.000Z",
    },
    createdAt: "2026-12-01T10:00:00.000Z",
    remembered: false,
    rememberedUntil: null,
    unattendedConnect: false,
  };
  assert.deepEqual(externalDeviceSchema.parse(device), device);
  const later = {
    ...device,
    connection: { ...device.connection, state: "pairing" },
  };
  assert.deepEqual(externalDeviceSchema.parse(later), later);
  refuses(externalDeviceSchema, [
    { ...device, connection: {} },
    { ...device, connection: { ...device.connection, displaySize: {} } },
  ]);
});

test("a viewer session has a size only for an extra display", () => {
  const session = {
    id,
    viewerPath: "/external-display/viewer/display",
    audioSupported: true,
    display: "phone",
  };
  const extra = {
    ...session,
    display: "dex",
    displaySize: { width: 1920, height: 1080, dpi: 160 },
  };
  for (const answer of [session, extra])
    assert.deepEqual(externalViewerSessionSchema.parse(answer), answer);
  refuses(externalViewerSessionSchema, [
    { ...extra, displaySize: { width: 1920, height: 1080 } },
  ]);
});

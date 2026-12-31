import { test, vi, type TestContext } from "vitest";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { IncomingHttpHeaders } from "node:http";
import { SidecarFeatureService } from "../shared/sidecar-feature.service";
import { DisplaySessionService } from "./display-session.service";
import { DisplayViewerAccessService } from "./display-viewer-access.service";

const setup = (sessionMaxLifetimeSeconds?: number) => {
  const sessions = new DisplaySessionService(
    {
      sessionTtlSeconds: 900,
      sessionMaxLifetimeSeconds,
      sessionMaxActive: 10,
    } as never,
    new SidecarFeatureService(),
  );
  const grant = sessions.create({
    appId: randomUUID(),
    runtimeId: "a".repeat(64),
    ownerUserId: "alice",
    udid: "fixture:5555",
    capabilities: ["video", "clipboard"],
  });
  const access = new DisplayViewerAccessService(
    {
      webInternalUrl: "http://web:3101",
      sharedSecret: "internal-fixture",
    } as never,
    sessions,
  );
  return { access, grant, sessions };
};

const headersFor = (user: string): IncomingHttpHeaders => ({
  host: "rebroid.test",
  origin: "https://rebroid.test",
  "x-forwarded-proto": "https",
  cookie: `__Secure-next-auth.session-token=${user}; preference=hidden`,
});

test("a copied viewer URL is denied to an anonymous browser or another owner", async () => {
  const { access, grant, sessions } = setup();
  const authorize = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(
      async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
        assert.equal(
          String(input),
          "http://web:3101/api/internal/viewer/authorize",
        );
        const headers = new Headers(init?.headers);
        assert.equal(headers.get("x-orchestrator-secret"), "internal-fixture");
        assert.equal(headers.get("x-rebroid-viewer-owner"), "alice");
        assert.equal(headers.get("x-rebroid-viewer-runtime"), "a".repeat(64));
        const cookie = headers.get("cookie");
        assert.ok(!cookie?.includes("preference"));
        return Response.json({
          ownerUserId: cookie?.endsWith("=alice") ? "alice" : "bob",
          capabilities: { control: false, clipboard: true, screenshot: false },
        });
      },
    );
  const url = new URL(grant.viewerPath, "https://rebroid.test");
  assert.deepEqual([...url.searchParams.keys()], ["sessionId", "surfaceKind"]);
  assert.equal(url.searchParams.get("surfaceKind"), "main");
  const id = url.searchParams.get("sessionId")!;
  await assert.rejects(
    access.admit(id, { ...headersFor("alice"), cookie: undefined }),
    /Unauthorized/,
  );
  await assert.rejects(
    access.admit(id, { ...headersFor("alice"), origin: "https://other.test" }),
    /Unauthorized/,
  );
  assert.equal(authorize.mock.calls.length, 0);
  await assert.rejects(
    access.admit(id, headersFor("bob")),
    /Display session not found/,
  );
  assert.equal(sessions.get(id).status, "created");
  const admission = await access.admit(id, headersFor("alice"));
  assert.equal(admission.session.status, "active");
  assert.equal(admission.session.id, id);
});

test("owner revocation closes admissions immediately and fences delayed authorization", async (t) => {
  const { access, grant, sessions } = setup();
  const allowed = () =>
    Response.json({
      ownerUserId: "alice",
      capabilities: { control: false, clipboard: true, screenshot: false },
    });
  const authorize = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async () => allowed());
  const admission = await access.admit(grant.id, headersFor("alice"));
  const closed = vi.fn();
  t.onTestFinished(admission.watch(closed));
  let allowPending!: (response: Response) => void;
  authorize.mockImplementationOnce(
    () =>
      new Promise<Response>((resolve) => {
        allowPending = resolve;
      }),
  );
  const pending = access.admit(grant.id, headersFor("alice"));
  sessions.releaseForOwners(["alice"]);
  assert.equal(closed.mock.calls.length, 1);
  allowPending(allowed());
  await assert.rejects(pending, /Display session not found/);
});

test("authorization abandoned during the account lookup does not activate its grant", async () => {
  const { access, grant, sessions } = setup();
  const abandoned = new AbortController();
  let accountSignal: AbortSignal | null | undefined;
  let finish!: (response: Response) => void;
  vi.spyOn(globalThis, "fetch").mockImplementation(
    async (_input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      accountSignal = init?.signal;
      return new Promise<Response>((resolve) => {
        finish = resolve;
      });
    },
  );
  const pending = assert.rejects(
    access.admit(grant.id, headersFor("alice"), abandoned.signal),
    { name: "AbortError" },
  );
  abandoned.abort();
  assert.equal(accountSignal?.aborted, true);
  finish(
    Response.json({
      ownerUserId: "alice",
      capabilities: { control: false, clipboard: true, screenshot: false },
    }),
  );
  await pending;
  assert.equal(sessions.get(grant.id).status, "created");
});

test("peer replacement scope survives cookie rotation and separates account sessions", async () => {
  const { access, grant } = setup();
  vi.spyOn(globalThis, "fetch").mockImplementation(
    async (_input: Parameters<typeof fetch>[0], init?: RequestInit) =>
      Response.json({
        ownerUserId: "alice",
        accountSessionId: new Headers(init?.headers)
          .get("cookie")
          ?.endsWith("=second-browser")
          ? "account-session-2"
          : "account-session-1",
        capabilities: { control: false, clipboard: true, screenshot: false },
      }),
  );
  const first = await access.admit(grant.id, headersFor("first-browser"));
  const rotated = await access.admit(
    grant.id,
    headersFor("first-browser-renewed"),
  );
  const second = await access.admit(grant.id, headersFor("second-browser"));
  assert.equal(first.accountSessionKey, rotated.accountSessionKey);
  assert.notEqual(first.accountSessionKey, second.accountSessionKey);
  assert.notEqual(first.accountSessionKey, "account-session-1");
});

test("an active viewer closes when current permissions no longer allow its grant", async (t) => {
  const { access, grant } = setup();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  let clipboard = true;
  vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
    Response.json({
      ownerUserId: "alice",
      capabilities: { control: false, clipboard, screenshot: false },
    }),
  );
  const admission = await access.admit(grant.id, headersFor("alice"));
  let notifyRevoked!: () => void;
  const revoked = new Promise<void>((resolve) => {
    notifyRevoked = resolve;
  });
  t.onTestFinished(admission.watch(notifyRevoked));
  clipboard = false;
  vi.advanceTimersByTime(10_000);
  await revoked;
});

test("revoking one browser closes only its connection to a shared display session", async (t) => {
  const { access, grant, sessions } = setup();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  let revoked = false;
  let otherRechecked = false;
  vi.spyOn(globalThis, "fetch").mockImplementation(
    async (_input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      const cookie = new Headers(init?.headers).get("cookie");
      if (revoked && cookie?.endsWith("=first-browser")) {
        return new Response(null, { status: 403 });
      }
      if (revoked && cookie?.endsWith("=second-browser")) {
        otherRechecked = true;
      }
      return Response.json({
        ownerUserId: "alice",
        capabilities: { control: false, clipboard: true, screenshot: false },
      });
    },
  );
  const first = await access.admit(grant.id, headersFor("first-browser"));
  const second = await access.admit(grant.id, headersFor("second-browser"));
  let notifyFirstClosed!: () => void;
  const firstClosed = new Promise<void>((resolve) => {
    notifyFirstClosed = resolve;
  });
  const secondClosed = vi.fn();
  t.onTestFinished(first.watch(notifyFirstClosed));
  t.onTestFinished(second.watch(secondClosed));

  revoked = true;
  vi.advanceTimersByTime(10_000);
  await firstClosed;
  assert.equal(otherRechecked, true);
  assert.equal(secondClosed.mock.calls.length, 0);
  assert.equal(sessions.get(grant.id).status, "active");
});

test("paired consumers admit independently, share rechecks, and detach independently", async (t) => {
  const { access, grant } = setup();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  let allowed = true;
  const authorize = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async () =>
      allowed
        ? Response.json({
            ownerUserId: "alice",
            capabilities: {
              control: false,
              clipboard: true,
              screenshot: false,
            },
          })
        : new Response(null, { status: 403 }),
    );
  const media = await access.admit(grant.id, headersFor("same-browser"));
  const control = await access.admit(grant.id, headersFor("same-browser"));
  assert.equal(authorize.mock.calls.length, 2);

  const mediaClosed = vi.fn();
  const controlClosed = vi.fn();
  const detachMedia = media.watch(mediaClosed);
  t.onTestFinished(detachMedia);
  t.onTestFinished(control.watch(controlClosed));
  vi.advanceTimersByTime(10_000);
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(authorize.mock.calls.length, 3);

  detachMedia();
  allowed = false;
  vi.advanceTimersByTime(10_000);
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(authorize.mock.calls.length, 4);
  assert.equal(mediaClosed.mock.calls.length, 0);
  assert.equal(controlClosed.mock.calls.length, 1);
  vi.advanceTimersByTime(10_000);
  assert.equal(authorize.mock.calls.length, 4);
});

/** Streams for `seconds`: activity throughout, and a recheck every ten seconds. */
const streamFor = async (
  t: TestContext,
  { grant, sessions }: ReturnType<typeof setup>,
  seconds: number,
) => {
  for (let elapsed = 0; elapsed < seconds; elapsed += 10) {
    vi.advanceTimersByTime(10_000);
    await new Promise<void>((resolve) => setImmediate(resolve));
    sessions.touch(grant.id);
  }
};

test("a session in use outlives one hour while its access is confirmed", async (t) => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"], now: 0 });
  const viewer = setup();
  let revoked = false;
  vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
    revoked
      ? new Response(null, { status: 403 })
      : Response.json({
          ownerUserId: "alice",
          capabilities: { control: false, clipboard: true, screenshot: false },
        }),
  );
  const admission = await viewer.access.admit(
    viewer.grant.id,
    headersFor("alice"),
  );
  const closed = vi.fn();
  t.onTestFinished(admission.watch(closed));

  await streamFor(t, viewer, 2 * 3600);
  assert.equal(closed.mock.calls.length, 0);
  assert.equal(viewer.sessions.get(viewer.grant.id).status, "active");

  // A refused account closes at the next recheck and no longer moves the cap.
  const { maxExpiresAt } = viewer.sessions.get(viewer.grant.id);
  revoked = true;
  await streamFor(t, viewer, 10);
  assert.equal(closed.mock.calls.length, 1);
  assert.equal(viewer.sessions.get(viewer.grant.id).maxExpiresAt, maxExpiresAt);
  await streamFor(t, viewer, 3600);
  assert.throws(() => viewer.sessions.get(viewer.grant.id), /not found/);
});

test("a configured lifetime ends a session in use", async (t) => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"], now: 0 });
  const viewer = setup(600);
  vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
    Response.json({
      ownerUserId: "alice",
      capabilities: { control: false, clipboard: true, screenshot: false },
    }),
  );
  const admission = await viewer.access.admit(
    viewer.grant.id,
    headersFor("alice"),
  );
  const closed = vi.fn();
  t.onTestFinished(admission.watch(closed));
  await streamFor(t, viewer, 590);
  assert.equal(closed.mock.calls.length, 0);
  await streamFor(t, viewer, 10);
  assert.equal(closed.mock.calls.length, 1);
});

const granted = () =>
  Response.json({
    ownerUserId: "alice",
    capabilities: { control: false, clipboard: true, screenshot: false },
  });

for (const [name, fail] of [
  [
    "does not answer",
    async () => {
      throw new TypeError("fetch failed");
    },
  ],
  ["answers with an error", async () => new Response(null, { status: 503 })],
] as [string, () => Promise<Response>][]) {
  test(`a viewer stays open while the web app ${name}, for a minute`, async (t) => {
    vi.useFakeTimers({
      toFake: ["setTimeout", "clearTimeout", "Date"],
      now: 0,
    });
    const viewer = setup();
    let away = false;
    vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      away ? fail() : granted(),
    );
    const admission = await viewer.access.admit(
      viewer.grant.id,
      headersFor("alice"),
    );
    const closed = vi.fn();
    t.onTestFinished(admission.watch(closed));

    away = true;
    await streamFor(t, viewer, 40);
    away = false;
    await streamFor(t, viewer, 10);
    away = true;
    await streamFor(t, viewer, 50);
    assert.equal(closed.mock.calls.length, 0);
    await streamFor(t, viewer, 10);
    assert.equal(closed.mock.calls.length, 1);
  });

  test(`no viewer opens while the web app ${name}`, async () => {
    const { access, grant, sessions } = setup();
    vi.spyOn(globalThis, "fetch").mockImplementation(fail);
    await assert.rejects(
      access.admit(grant.id, headersFor("alice")),
      /Display session not found/,
    );
    assert.equal(sessions.get(grant.id).status, "created");
  });
}

test("a browser that signed out loses its viewer at the next check", async (t) => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"], now: 0 });
  const viewer = setup();
  let signedOut = false;
  vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
    signedOut
      ? new Response(null, { status: 307, headers: { location: "/login" } })
      : granted(),
  );
  const admission = await viewer.access.admit(
    viewer.grant.id,
    headersFor("alice"),
  );
  const closed = vi.fn();
  t.onTestFinished(admission.watch(closed));
  signedOut = true;
  await streamFor(t, viewer, 10);
  assert.equal(closed.mock.calls.length, 1);
});

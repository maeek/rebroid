import { NestFactory } from "@nestjs/core";
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from "@nestjs/platform-fastify";
import { ConflictException, Module } from "@nestjs/common";
import { sidecarSecretHeader } from "@rebroid/core/access/headers";
import type { ExternalAutomationOperation } from "@rebroid/core/android/android-device";
import { readFile } from "node:fs/promises";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { acceptFiles } from "../../request-bodies";
import { AdbService } from "../adb/adb.service";
import { DeviceClipboard } from "../adb/device-clipboard";
import { ExternalAdbAttachments } from "../external-adb/external-adb-attachments";
import { SidecarConfigService } from "../shared/sidecar-config.service";
import { ExternalAutomationController } from "./external-automation.controller";

const device = "11111111-1111-4111-8111-111111111111";
const attachment = "22222222-2222-4222-8222-222222222222";
const base = `/rebroid/external-adb/devices/${device}/attachments`;

const adb = {
  shellCommand: vi.fn(),
  installApk: vi.fn(),
  pushFileContent: vi.fn(),
  deleteFile: vi.fn(),
};
const attachments = {
  requireVerified: (id: string) => {
    if (id !== attachment)
      throw new ConflictException("Verified device attachment is unavailable.");
    return { signal: new AbortController().signal };
  },
};

@Module({
  controllers: [ExternalAutomationController],
  providers: [
    { provide: ExternalAdbAttachments, useValue: attachments },
    { provide: AdbService, useValue: adb },
    { provide: DeviceClipboard, useValue: {} },
    {
      provide: SidecarConfigService,
      useValue: {
        externalAdbEnabled: true,
        hasSharedSecret: true,
        sharedSecret: "secret",
      },
    },
  ],
})
class BrokerModule {}

let app: NestFastifyApplication;
beforeAll(async () => {
  const adapter = new FastifyAdapter();
  acceptFiles(adapter.getInstance());
  app = await NestFactory.create<NestFastifyApplication>(
    BrokerModule,
    adapter,
    { logger: false },
  );
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
});
afterAll(() => app.close());
beforeEach(() => {
  vi.resetAllMocks();
});

const post = async (
  path: string,
  payload: object | Buffer,
  headers: Record<string, string> = {},
) => {
  const response = await app.inject({
    method: "POST",
    url: `${base}/${path}`,
    headers: { [sidecarSecretHeader]: "secret", ...headers },
    payload,
  });
  return {
    status: response.statusCode,
    body: response.json<Record<string, unknown>>(),
  };
};
const execute = (operation: ExternalAutomationOperation, id = attachment) =>
  post(`${id}/automation`, operation);
const sendApk = (id = attachment) =>
  post(`${id}/automation/apk?timeoutMs=5000`, Buffer.from("an apk"), {
    "content-type": "application/vnd.android.package-archive",
  });

const log = {
  operation: "readLog",
  packageName: "",
  level: "info",
  lines: 200,
  sinceMinutes: 0,
} as const;
const link = (url: string) =>
  ({
    operation: "startActivity",
    request: { kind: "link", url, packageName: "" },
  }) as const;
const shell = {
  operation: "shell",
  command: "id",
  timeoutMs: 1_000,
} as const;

describe("the operations of a connected device", () => {
  it("run what they name", async () => {
    adb.shellCommand.mockResolvedValue({
      stdout: "line\n",
      stderr: "",
      exitCode: 0,
    });
    await expect(execute(log)).resolves.toMatchObject({
      status: 200,
      body: { log: "line" },
    });
    await expect(execute(link("myapp://page"))).resolves.toMatchObject({
      body: { started: true, reason: null },
    });
    await expect(execute(shell)).resolves.toMatchObject({
      body: { stdout: "line\n", exitCode: 0 },
    });
    expect(adb.shellCommand).toHaveBeenLastCalledWith(
      attachment,
      "id",
      expect.any(Number),
      expect.any(AbortSignal),
    );
  });

  it("check what they put in a command, whoever asks", async () => {
    const packages = {
      operation: "changePackage",
      change: "uninstall",
      timeoutMs: 1_000,
    } as const;
    for (const operation of [
      { ...log, packageName: "com.example'; reboot; '" },
      link("file:///sdcard/a.html"),
      {
        operation: "startActivity",
        request: {
          kind: "activity",
          packageName: "com.example",
          activity: "Main; reboot",
          extras: {},
        },
      } as const,
      { ...packages, packageName: "com.example; reboot" },
      { ...shell, command: "id\0" },
      { ...shell, timeoutMs: 600_000 },
      {
        operation: "deleteFile",
        path: "/data/local/tmp/rebroid-trust",
      } as const,
      { operation: "deleteFile", path: "/sdcard/../data" } as const,
    ])
      await expect(execute(operation)).resolves.toMatchObject({
        status: 400,
        body: { code: "external_operation_invalid" },
      });
    expect(adb.shellCommand).not.toHaveBeenCalled();
    expect(adb.deleteFile).not.toHaveBeenCalled();
  });

  it("are refused on a connection that was replaced", async () => {
    const earlier = "33333333-3333-4333-8333-333333333333";
    await expect(execute(shell, earlier)).resolves.toMatchObject({
      status: 409,
    });
    await expect(sendApk(earlier)).resolves.toMatchObject({ status: 409 });
    expect(adb.shellCommand).not.toHaveBeenCalled();
    expect(adb.installApk).not.toHaveBeenCalled();
  });

  it("take a file larger than other requests", async () => {
    const contentBase64 = "A".repeat(4 * 1024 * 1024);
    const path = "/sdcard/Download/a.bin";
    await expect(
      execute({ operation: "pushFile", path, contentBase64 }),
    ).resolves.toEqual({ status: 200, body: { pushed: true } });
    expect(adb.pushFileContent).toHaveBeenCalledWith(
      attachment,
      path,
      contentBase64,
    );
  });
});

describe("an APK for a connected device", () => {
  it("is installed from the whole file, which does not stay", async () => {
    let staged = "";
    adb.installApk.mockImplementation(async (_id: string, file: string) => {
      staged = file;
      expect(await readFile(file, "utf8")).toBe("an apk");
      return { stdout: "Success\n", stderr: "", exitCode: 0 };
    });
    await expect(sendApk()).resolves.toEqual({
      status: 200,
      body: { installed: true, reason: null },
    });
    await expect(readFile(staged)).rejects.toThrow("ENOENT");
  });

  it.each([
    [
      "adb: failed to install app.apk: Failure [INSTALL_FAILED_NO_MATCHING_ABIS: res=-113]",
      {
        status: 200,
        body: { installed: false, reason: "INSTALL_FAILED_NO_MATCHING_ABIS" },
      },
    ],
    [
      "adb: failed to read command: Success",
      { status: 500, body: { code: "adb_interrupted" } },
    ],
  ])("tells a refusal from a lost answer: %s", async (stderr, answer) => {
    adb.installApk.mockResolvedValue({ stdout: "", stderr, exitCode: 1 });
    await expect(sendApk()).resolves.toMatchObject(answer);
  });
});

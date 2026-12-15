import assert from "node:assert/strict";
import { test } from "node:test";
import {
  describeDesktopMode,
  desktopModeProbeCommand,
  parseDeviceProfile,
  parseDisplayCapabilities,
  reportDesktopMode,
} from "./desktop-mode";

const dexPackages =
  "package:com.sec.android.desktopmode.uiservice package:com.samsung.desktopsystemui ";
const probe = ({
  manufacturer = "samsung",
  oneUi = "80000",
  sdk = "36",
  dex = dexPackages,
}: {
  manufacturer?: string;
  oneUi?: string;
  sdk?: string;
  dex?: string;
} = {}) =>
  [
    "Display id 0: DisplayInfo{real 1080 x 2340}",
    "Physical size: 1080x2340",
    "REBROID_DESKTOP_PROBE",
    `manufacturer=${manufacturer}`,
    "model=SM-S931B",
    "androidRelease=16",
    `sdk=${sdk}`,
    `oneUi=${oneUi}`,
    `dex=${dex}`,
    "REBROID_DESKTOP_PROBE_END",
    "",
  ].join("\n");

test("the probe asks for every reported property", () => {
  for (const property of [
    "ro.product.manufacturer",
    "ro.product.model",
    "ro.build.version.release",
    "ro.build.version.sdk",
    "ro.build.version.oneui",
    "pm list packages",
  ])
    assert.ok(desktopModeProbeCommand.includes(property), property);
});

test("Samsung phones on Android 16 or later with DeX installed offer DeX", () => {
  const desktopMode = (output: string) =>
    reportDesktopMode(output)?.desktopMode;
  assert.equal(
    desktopMode(
      probe({ manufacturer: "Samsung", sdk: "37" }).replaceAll("\n", "\r\n"),
    ),
    "samsung-dex",
  );
  assert.equal(desktopMode(probe({ oneUi: "" })), "samsung-dex");
  assert.deepEqual(reportDesktopMode(probe()), {
    manufacturer: "samsung",
    model: "SM-S931B",
    androidRelease: "16",
    sdk: "36",
    oneUi: "80000",
    dexPackages: [
      "com.sec.android.desktopmode.uiservice",
      "com.samsung.desktopsystemui",
    ],
    virtualDisplays: true,
    desktopMode: "samsung-dex",
    reason: null,
  });
});

test("DeX components are reported but do not decide availability", () => {
  assert.deepEqual(
    reportDesktopMode(probe({ dex: "package:com.evil;rm package:" }))
      ?.dexPackages,
    ["com.evilrm"],
  );
});

test("other phones and older Android releases explain why DeX is missing", () => {
  const reason = (output: string) => reportDesktopMode(output)?.reason;
  assert.equal(
    reason(probe({ manufacturer: "Google", oneUi: "" })),
    "Samsung DeX needs a Samsung device.",
  );
  assert.equal(
    reason(probe({ sdk: "35" })),
    "DeX without a monitor needs Android 16 (One UI 8) or later.",
  );
  assert.equal(reason(probe({ dex: "" })), null);
  assert.equal(reason(probe({ sdk: "37", oneUi: "90000", dex: "" })), null);
  assert.equal(reportDesktopMode(probe({ sdk: "" }))?.desktopMode, null);
});

test("incomplete probe output does not offer DeX", () => {
  assert.equal(reportDesktopMode(""), undefined);
  assert.equal(
    reportDesktopMode(probe().replace("REBROID_DESKTOP_PROBE_END", "")),
    undefined,
  );
  assert.equal(
    reportDesktopMode(
      "REBROID_DESKTOP_PROBE\nmanufacturer=samsung\nREBROID_DESKTOP_PROBE_END",
    ),
    undefined,
  );
});

test("the log line explains why DeX is or is not offered", () => {
  assert.equal(
    describeDesktopMode(probe()),
    "desktop mode samsung-dex available (manufacturer=samsung model=SM-S931B sdk=36 oneui=80000 dex=com.sec.android.desktopmode.uiservice,com.samsung.desktopsystemui second-display=yes)",
  );
  assert.equal(
    describeDesktopMode(
      probe({ manufacturer: "samsung\u001b[2J", oneUi: "", dex: "" }),
    ),
    "desktop mode unavailable: Samsung DeX needs a Samsung device. (manufacturer=samsung2J model=SM-S931B sdk=36 oneui=none dex=none second-display=yes)",
  );
  assert.equal(
    describeDesktopMode(""),
    "desktop mode probe returned no result",
  );
});

test("Android 10 or later offers a second display on any phone", () => {
  assert.deepEqual(
    parseDisplayCapabilities(probe({ manufacturer: "Google", oneUi: "" })),
    { virtualDisplays: true },
  );
  assert.deepEqual(
    parseDisplayCapabilities(
      probe({ manufacturer: "Google", sdk: "29", oneUi: "" }),
    ),
    { virtualDisplays: true },
  );
  assert.deepEqual(
    parseDisplayCapabilities(
      probe({ manufacturer: "samsung", sdk: "28", oneUi: "" }),
    ),
    {},
  );
  assert.deepEqual(parseDisplayCapabilities(probe()), {
    desktopMode: "samsung-dex",
    virtualDisplays: true,
  });
  assert.deepEqual(parseDisplayCapabilities(""), {});
});

test("the device profile keeps the reported facts and its extra display", () => {
  assert.deepEqual(parseDeviceProfile(probe()), {
    manufacturer: "samsung",
    model: "SM-S931B",
    androidRelease: "16",
    sdk: "36",
    oneUi: "80000",
    extraDisplay: "samsung-dex",
  });
  assert.deepEqual(
    parseDeviceProfile(probe({ manufacturer: "Google", oneUi: "" })),
    {
      manufacturer: "Google",
      model: "SM-S931B",
      androidRelease: "16",
      sdk: "36",
      extraDisplay: "second",
    },
  );
  assert.equal(
    parseDeviceProfile(probe({ sdk: "28", oneUi: "" }))?.extraDisplay,
    undefined,
  );
  assert.equal(parseDeviceProfile(""), undefined);
});

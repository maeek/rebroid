import { test } from "vitest";
import assert from "node:assert/strict";
import {
  describeDesktopMode,
  parseDeviceProfile,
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

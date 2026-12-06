interface CompatibleH264Offer {
  payloadType: string;
  profileLevelId: string;
}

type H264ProfileClass =
  | "constrained-baseline"
  | "baseline"
  | "main"
  | "extended"
  | "constrained-high"
  | "high";

function h264ProfileClass(profileLevelId: string): H264ProfileClass | null {
  if (!/^[0-9a-f]{6}$/i.test(profileLevelId)) {
    return null;
  }
  const profileIdc = Number.parseInt(profileLevelId.slice(0, 2), 16);
  const constraints = Number.parseInt(profileLevelId.slice(2, 4), 16);
  // RFC 6184 table 5. Reserved constraint bits must match before we can
  // negotiate an equivalent representation of the encoder's sub-profile.
  if ((constraints & 0x0f) === 0) {
    if (profileIdc === 0x42) {
      return constraints & 0x40 ? "constrained-baseline" : "baseline";
    }
    if (profileIdc === 0x4d) {
      if (constraints & 0x80) return "constrained-baseline";
      if (!(constraints & 0x20)) return "main";
    }
    if (profileIdc === 0x58) {
      if ((constraints & 0xc0) === 0xc0) return "constrained-baseline";
      if ((constraints & 0xc0) === 0x80) return "baseline";
      if ((constraints & 0xc0) === 0) return "extended";
    }
  }
  if (profileIdc === 0x64) {
    if (constraints === 0x0c) return "constrained-high";
    if (constraints === 0) return "high";
  }
  return null;
}

function fmtpParameter(fmtp: string, name: string): string | undefined {
  for (const parameter of fmtp.split(";")) {
    const [key, value] = parameter.trim().split("=", 2);
    if (key?.toLowerCase() === name) {
      return value?.trim().toLowerCase();
    }
  }
  return undefined;
}

export function findCompatibleH264Offer(
  offerSdp: string,
  sourceProfileLevelId: string,
): CompatibleH264Offer | null {
  const sourceProfile = h264ProfileClass(sourceProfileLevelId);
  if (!sourceProfile) {
    return null;
  }
  const payloadTypes = new Set<string>();
  const fmtpByPayload = new Map<string, string>();
  for (const line of offerSdp.split(/\r?\n/)) {
    const rtpMap = line.match(/^a=rtpmap:(\d+)\s+H264\/90000/i);
    if (rtpMap?.[1]) {
      payloadTypes.add(rtpMap[1]);
      continue;
    }
    const fmtp = line.match(/^a=fmtp:(\d+)\s+(.+)$/i);
    if (fmtp?.[1] && fmtp[2]) {
      fmtpByPayload.set(fmtp[1], fmtp[2]);
    }
  }
  for (const payloadType of payloadTypes) {
    const fmtp = fmtpByPayload.get(payloadType) ?? "";
    if (fmtpParameter(fmtp, "packetization-mode") !== "1") {
      continue;
    }
    const profileLevelId = fmtpParameter(fmtp, "profile-level-id") ?? "42e01f";
    if (h264ProfileClass(profileLevelId) !== sourceProfile) {
      continue;
    }
    const levelAsymmetryAllowed =
      fmtpParameter(fmtp, "level-asymmetry-allowed") === "1";
    const offeredLevel = Number.parseInt(profileLevelId.slice(4), 16);
    const sourceLevel = Number.parseInt(sourceProfileLevelId.slice(4), 16);
    // For Baseline, Main and Extended at level_idc 11, constraint_set3
    // distinguishes level 1b from 1.1. Retain that bit in the answer.
    if (
      sourceLevel === 11 &&
      Number.parseInt(sourceProfileLevelId.slice(0, 2), 16) !== 0x64 &&
      ((Number.parseInt(sourceProfileLevelId.slice(2, 4), 16) ^
        Number.parseInt(profileLevelId.slice(2, 4), 16)) &
        0x10) !==
        0
    ) {
      continue;
    }
    if (!levelAsymmetryAllowed && offeredLevel < sourceLevel) {
      continue;
    }
    return { payloadType, profileLevelId };
  }
  return null;
}

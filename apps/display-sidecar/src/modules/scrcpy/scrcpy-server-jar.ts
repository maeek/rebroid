import { createHmac, randomUUID } from "node:crypto";

const prefix = "/data/local/tmp/rebroid-scrcpy-";
const uuid =
  "[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}";
const signedName = new RegExp(`^(${uuid})\\.(${uuid})\\.([a-f0-9]{32})\\.jar$`);

function signature(secret: string, attachmentId: string, uploadId: string) {
  return createHmac("sha256", secret)
    .update(`scrcpy-upload:${attachmentId}:${uploadId}`)
    .digest("hex")
    .slice(0, 32);
}

export function scrcpyServerJar(attachmentId: string, brokerSecret?: string) {
  const uploadId = randomUUID();
  if (!brokerSecret) return `${prefix}${uploadId}.jar`;
  return `${prefix}${attachmentId}.${uploadId}.${signature(brokerSecret, attachmentId, uploadId)}.jar`;
}

export const listExternalScrcpyJars = `printf '%s\\n' ${prefix}*.*.*.jar`;

export function isRetiredScrcpyJar(
  path: string,
  secret: string,
  isAttached: (id: string) => boolean,
) {
  if (!path.startsWith(prefix)) return false;
  const match = signedName.exec(path.slice(prefix.length));
  if (!match) return false;
  const [, attachmentId, uploadId, tag] = match;
  return (
    !isAttached(attachmentId) &&
    tag === signature(secret, attachmentId, uploadId)
  );
}

import { chmod, mkdir, open, readFile, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import type { AgentIdentity } from "@rebroid/agent-protocol";
import { z } from "zod";

const IDENTITY = "identity.json";
const PENDING_KEY = "enrolment.json";

const identitySchema = z.object({
  certificate: z.string().min(1),
  ca: z.string().min(1),
  privateKey: z.string().min(1),
  address: z.string().min(1),
  tokenHash: z.string().min(1),
}) satisfies z.ZodType<AgentIdentity>;

/** The key of an enrolment that has begun. The orchestrator binds the token to it. */
const pendingKeySchema = z.object({
  tokenHash: z.string().min(1),
  privateKey: z.string().min(1),
});
export type PendingKey = z.infer<typeof pendingKeySchema>;

const read = async <Schema extends z.ZodType>(
  path: string,
  schema: Schema,
): Promise<z.infer<Schema> | null> => {
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
  try {
    return schema.parse(JSON.parse(text));
  } catch {
    // The parser's own message can quote the file, which holds the key.
    throw new Error(`${path} is not what this agent stored.`);
  }
};

/** The stored identity, or null before the first enrolment. */
export const readIdentity = (stateDir: string): Promise<AgentIdentity | null> =>
  read(join(stateDir, IDENTITY), identitySchema);

export const readPendingKey = (stateDir: string): Promise<PendingKey | null> =>
  read(join(stateDir, PENDING_KEY), pendingKeySchema);

const sync = async (path: string) => {
  const handle = await open(path, "r");
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
};

/** Replaces a file. After a crash it holds the old or the new content. */
const write = async (
  stateDir: string,
  name: string,
  content: object,
): Promise<void> => {
  await mkdir(stateDir, { recursive: true, mode: 0o700 });
  // A mounted volume exists already, with the mode its creator chose.
  await chmod(stateDir, 0o700);
  const temporary = join(stateDir, `${name}.new`);
  const file = await open(temporary, "w", 0o600);
  try {
    // A leftover file keeps its own mode when it is opened again.
    await file.chmod(0o600);
    await file.writeFile(JSON.stringify(content));
    await file.sync();
  } finally {
    await file.close();
  }
  await rename(temporary, join(stateDir, name));
  await sync(stateDir);
};

export const writePendingKey = (
  stateDir: string,
  key: PendingKey,
): Promise<void> => write(stateDir, PENDING_KEY, key);

/** Replaces the stored identity and ends the enrolment that made it. */
export const writeIdentity = async (
  stateDir: string,
  identity: AgentIdentity,
): Promise<void> => {
  await write(stateDir, IDENTITY, identity);
  await rm(join(stateDir, PENDING_KEY), { force: true });
};

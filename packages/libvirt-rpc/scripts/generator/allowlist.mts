import { GeneratorError } from "./model.mts";

export type AllowlistEntry = { name: string; since?: string | null };

export function parseAllowlist(text: string): AllowlistEntry[] {
  const entries: AllowlistEntry[] = [];
  const seen = new Set<string>();
  text.split("\n").forEach((rawLine, index) => {
    const line = rawLine.replace(/#.*/, "").trim();
    if (!line) return;
    const [name, ...options] = line.split(/\s+/);
    const fail = (message: string): never => {
      throw new GeneratorError(`allowlist line ${index + 1}: ${message}`);
    };
    if (!/^[A-Z][A-Z0-9_]*$/.test(name!)) fail(`invalid name ${name}`);
    if (seen.has(name!)) fail(`duplicate ${name}`);
    seen.add(name!);
    const entry: AllowlistEntry = { name: name! };
    for (const option of options) {
      const match = /^since=(none|\d+\.\d+\.\d+)$/.exec(option);
      if (!match) fail(`unknown option ${option}`);
      entry.since = match![1] === "none" ? null : match![1]!;
    }
    entries.push(entry);
  });
  return entries;
}

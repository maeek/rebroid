// Keep phase boundaries in the existing plain-text tail so polling can skip
// multiple phases without losing their output. Reserve the prefix for the host.
const prefix = "[Rebroid step: ";
const boundary = /^\[Rebroid step: ([a-z_]+)\]$/gm;

export function appendGappsBuildLog(
  tail: string,
  phase: string,
  message: string,
  limit: number,
) {
  const marker = prefix + phase + "]";
  const last = tail.lastIndexOf(prefix);
  const start = !tail || (last >= 0 && !tail.startsWith(marker, last));
  const output = message.trim().replaceAll(prefix, "[Rebroid output: ");
  const previousTail = last < 0 && tail ? marker + "\n" + tail : tail;
  const next = [previousTail, start ? marker : "", output]
    .filter(Boolean)
    .join("\n");
  if (next.length <= limit) return next;

  // Preserve the phase of a partially retained block, even for one huge line.
  const cut = next.length - limit;
  const previous = next.lastIndexOf(prefix, cut);
  if (previous < 0) return next.slice(cut);
  const end = next.indexOf("]", previous) + 1;
  const header = next.slice(previous, end) + "\n";
  const offset = cut + header.length;
  const following = next.indexOf(prefix, end);
  if (following >= 0 && following <= offset) return next.slice(following);
  return header + next.slice(offset);
}

export function splitGappsBuildLog(tail: string) {
  const phases = new Map<string, string>();
  let phase: string | undefined;
  let offset = 0;
  for (const match of tail.matchAll(boundary)) {
    if (phase) phases.set(phase, tail.slice(offset, match.index).trim());
    phase = match[1];
    offset = match.index + match[0].length;
  }
  if (phase) phases.set(phase, tail.slice(offset).trim());
  return phases;
}

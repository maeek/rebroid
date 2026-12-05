export function parsePrimaryDisplaySize(output: string) {
  const match =
    /^\s*Display id 0:[^\r\n]*?\breal (\d+) x (\d+)\b/m.exec(output) ??
    /^Override size: (\d+)x(\d+)\s*$/m.exec(output) ??
    /^Physical size: (\d+)x(\d+)\s*$/m.exec(output);
  if (!match) return undefined;
  const width = Number(match[1]);
  const height = Number(match[2]);
  if (width < 1 || height < 1 || width > 65535 || height > 65535)
    return undefined;
  return { width, height };
}

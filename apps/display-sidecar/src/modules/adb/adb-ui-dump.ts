import { hasCompleteUiHierarchy } from "@rebroid/core/android/ui-text";
import type { AdbCommandResult } from "./adb-command-runner";
import { quoteAdbShellArgument } from "./adb-input";
import type { AdbShell } from "./adb-shell";

export interface UiDumpDiagnostics {
  command: string;
  compressed: boolean;
  durationMs: number;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  xmlBytes: number;
  rawNodeCount: number;
}

/** Dumps the UI hierarchy, retrying once with `--compressed` after a truncated dump. */
export async function dumpUiHierarchy(
  adb: AdbShell,
  udid: string,
  signal?: AbortSignal,
) {
  signal?.throwIfAborted();
  const dumpPath = `/data/local/tmp/rebroid-window-${Date.now()}-${Math.random().toString(36).slice(2)}.xml`;
  const attempts: UiDumpDiagnostics[] = [];
  try {
    for (const compressed of [false, true]) {
      const attempt = await runUiDumpAttempt(
        adb,
        udid,
        dumpPath,
        compressed,
        signal,
      );
      attempts.push(attempt.diagnostics);
      if (attempt.xml) {
        return {
          status: "available" as const,
          xml: attempt.xml,
          diagnostics: attempt.diagnostics,
          attempts,
        };
      }
    }
    return {
      status: "failed" as const,
      error: summarizeUiDumpFailure(attempts),
      diagnostics: attempts.at(-1),
      attempts,
    };
  } catch (error) {
    signal?.throwIfAborted();
    return {
      status: "failed" as const,
      error: `UI hierarchy dump failed: ${error instanceof Error ? error.message : String(error)}`,
      attempts,
    };
  } finally {
    const cleanup = adb.shell(udid, ["rm", "-f", dumpPath], 5_000).catch(() => {
      // Best effort: the result is already decided and the device may be gone.
    });
    if (!signal) await cleanup;
  }
}

async function runUiDumpAttempt(
  adb: AdbShell,
  udid: string,
  dumpPath: string,
  compressed: boolean,
  signal?: AbortSignal,
): Promise<{ xml?: string; diagnostics: UiDumpDiagnostics }> {
  const dumpArgs = [
    "uiautomator",
    "dump",
    ...(compressed ? ["--compressed"] : []),
    dumpPath,
  ];
  const started = Date.now();
  await adb.shellResult(udid, ["rm", "-f", dumpPath], 5_000, signal);
  const dump = await adb.shellResult(udid, dumpArgs, 10_000, signal);
  let xml = "";
  let catResult: AdbCommandResult | null = null;
  if (dump.exitCode === 0) {
    catResult = await adb.shellResult(udid, ["cat", dumpPath], 10_000, signal);
    if (catResult.exitCode === 0) {
      xml = catResult.stdout.trim();
    }
  }
  const complete = hasCompleteUiHierarchy(xml);
  const diagnostics = describeUiDumpAttempt({
    command: dumpArgs.map(quoteAdbShellArgument).join(" "),
    compressed,
    durationMs: Date.now() - started,
    dump,
    catResult,
    xml,
    complete,
  });
  if (!complete) {
    return { diagnostics };
  }
  return { xml, diagnostics };
}

function describeUiDumpAttempt(input: {
  command: string;
  compressed: boolean;
  durationMs: number;
  dump: AdbCommandResult;
  catResult: AdbCommandResult | null;
  xml: string;
  complete: boolean;
}): UiDumpDiagnostics {
  const { dump, catResult, xml } = input;
  const stderr = [
    dump.stderr,
    catResult?.stderr,
    xml && !input.complete
      ? "Android returned an incomplete UI hierarchy."
      : "",
  ]
    .filter(Boolean)
    .join("\n");
  const stdout = [
    dump.stdout,
    catResult?.stdout && !xml ? catResult.stdout : "",
  ]
    .filter(Boolean)
    .join("\n");
  return {
    command: input.command,
    compressed: input.compressed,
    durationMs: input.durationMs,
    exitCode: dump.exitCode !== 0 ? dump.exitCode : (catResult?.exitCode ?? 0),
    stdout: boundedExcerpt(stdout),
    stderr: boundedExcerpt(stderr),
    xmlBytes: Buffer.byteLength(xml),
    rawNodeCount: [...xml.matchAll(/<node\b/g)].length,
  };
}

function summarizeUiDumpFailure(attempts: UiDumpDiagnostics[]) {
  const parts = attempts.map((attempt) => {
    const mode = attempt.compressed ? "compressed" : "normal";
    const detail =
      attempt.stderr || attempt.stdout || `exit code ${attempt.exitCode}`;
    return `${mode}: ${detail}`;
  });
  return `UI hierarchy dump failed. ${parts.join("; ")}`;
}

function boundedExcerpt(value: string, maxLength = 1_000) {
  const normalized = value.replace(/\s+$/g, "");
  if (normalized.length <= maxLength) {
    return normalized;
  }
  return `${normalized.slice(0, maxLength)}...[truncated ${normalized.length - maxLength} chars]`;
}

import { expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { builtFrom } from "../../../test/built";

it("exits with code 78 without an identity and a token, so that nothing restarts it", async () => {
  const { status, stdout } = spawnSync(
    process.execPath,
    [await builtFrom("apps/host-agent/src/index.ts")],
    {
      env: {
        REBROID_AGENT_STATE_DIR: await mkdtemp(
          join(tmpdir(), "rebroid-agent-"),
        ),
      },
      encoding: "utf8",
    },
  );
  expect(stdout).toMatch(/not enrolled/);
  expect(status).toBe(78);
});

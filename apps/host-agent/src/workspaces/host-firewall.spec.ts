import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { firewallAgentSecretHeader } from "@rebroid/core/access/headers";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { HostFirewall } from "./host-firewall";

describe("HostFirewall", () => {
  let directory: string;
  let service: Server;
  let secrets: unknown[];

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "host-firewall-"));
    secrets = [];
    service = createServer((request, response) => {
      secrets.push(request.headers[firewallAgentSecretHeader]);
      response.setHeader("content-type", "application/json");
      response.end(JSON.stringify({ status: "applied" }));
    });
    await new Promise<void>((resolve) => {
      service.listen(join(directory, "agent.sock"), resolve);
    });
  });

  afterEach(async () => {
    await new Promise((resolve) => {
      service.close(resolve);
    });
    await rm(directory, { recursive: true });
  });

  it("makes one secret for requests that start together", async () => {
    const firewall = new HostFirewall(directory);

    await Promise.all([firewall.reconcile([], 1), firewall.remove("one")]);

    const secret = await readFile(join(directory, "secret"), "utf8");
    expect(secret).toMatch(/^[0-9a-f]{64}$/);
    expect(secrets).toEqual([secret, secret]);
  });

  it("does not keep the empty secret of a file that is being written", async () => {
    const firewall = new HostFirewall(directory);
    const path = join(directory, "secret");
    await writeFile(path, "");

    await expect(firewall.remove("one")).rejects.toThrow("is empty");
    await writeFile(path, "written\n");
    await firewall.remove("one");

    expect(secrets).toEqual(["written"]);
  });
});

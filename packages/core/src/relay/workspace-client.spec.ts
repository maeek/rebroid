import { afterEach, expect, test } from "vitest";
import { createServer, type RequestListener } from "node:http";
import { duplexPair } from "node:stream";
import { WorkspaceClient } from "./workspace-client";

const servers: ReturnType<typeof createServer>[] = [];
afterEach(() => {
  for (const server of servers.splice(0)) server.close();
});

/** A workspace at the other end of a link that is no socket, as an agent's is. */
const clientOf = (answer: RequestListener) => {
  const server = createServer(answer);
  servers.push(server);
  return new WorkspaceClient(
    async () => {
      const [near, far] = duplexPair();
      server.emit("connection", far);
      return near;
    },
    () => {
      throw new Error("No stream is opened here.");
    },
  );
};
const { signal } = new AbortController();

test("asks a workspace over a link that is no socket", async () => {
  const asked: string[] = [];
  const client = clientOf((request, response) => {
    asked.push(`${request.method} ${request.url}`);
    request.resume();
    response.end("picture");
  });
  await client.setTokens("10.213.0.18", "master", {}, signal);
  const body = await client.screenshot("10.213.0.18", "master", signal);
  const chunks = await Array.fromAsync(body as AsyncIterable<Buffer>);
  expect(Buffer.concat(chunks).toString()).toBe("picture");
  expect(asked).toEqual(["POST /api/tokens", "GET /api/screenshot"]);
});

test("says that a file is missing", async () => {
  const client = clientOf((_request, response) => {
    response.writeHead(404).end();
  });
  await expect(
    client.file("10.213.0.18", "master", "a/b", signal),
  ).rejects.toMatchObject({ code: "not_found" });
});

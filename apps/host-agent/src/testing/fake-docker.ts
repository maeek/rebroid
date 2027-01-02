import { once } from "node:events";
import { createServer } from "node:http";

export const containerId = (digit: string) => digit.repeat(64);

const labelled = { "com.rebroid.managed": "true" };

/** What each path of the engine answers a read with. */
const answers: Record<string, unknown> = {
  "/info": { Name: "docker-host", ServerVersion: "29.1.0" },
  "/networks/lab": { Id: "lab", Name: "lab", Containers: {} },
  "/networks/spare": { Id: "spare", Name: "spare", Containers: {} },
  "/networks/devices": { Id: "devices", Name: "devices", Labels: labelled },
  "/volumes/data": { Name: "data", Driver: "local", Labels: null },
};
for (const [name, digit, labels] of [
  ["agent", "a", {}],
  ["db", "b", {}],
  ["managed", "c", labelled],
] as const) {
  const Id = containerId(digit);
  answers[`/containers/${name}/json`] = answers[`/containers/${Id}/json`] = {
    Id,
    Name: `/${name}`,
    Created: "2026-01-01T00:00:00Z",
    Image: "sha256:1",
    Config: { Image: "app:1", Labels: labels, Env: ["PASSWORD=hunter2"] },
    NetworkSettings: { Networks: { lab: { NetworkID: "lab" } } },
  };
}

/** A container engine on `socketPath` that records the changes it is asked for. */
export const startFakeDocker = async (socketPath: string) => {
  const changes: string[] = [];
  const server = createServer((request, response) => {
    const { pathname } = new URL(request.url ?? "/", "http://docker");
    request.resume();
    if (request.method !== "GET") {
      changes.push(`${request.method} ${pathname}`);
      response.writeHead(204).end();
      return;
    }
    if (pathname === "/_ping") {
      response.end("OK");
      return;
    }
    if (pathname === "/events") {
      response.flushHeaders();
      return;
    }
    const answer = answers[pathname];
    response.writeHead(answer ? 200 : 404, {
      "content-type": "application/json",
    });
    response.end(JSON.stringify(answer ?? { message: "No such thing" }));
  });
  server.listen(socketPath);
  await once(server, "listening");
  return {
    changes,
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
};

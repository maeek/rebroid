import { once } from "node:events";
import { createServer, type IncomingMessage } from "node:http";
import { join } from "node:path";

interface FakeContainer {
  Id: string;
  Name: string;
  running: boolean;
  /** Left out of a container that gets another address than it asked for. */
  address: string;
  request: Record<string, unknown> & {
    Labels: Record<string, string>;
    Env: string[];
    HostConfig: { NetworkMode: string };
  };
}

const readBody = async (request: IncomingMessage) => {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  const text = Buffer.concat(chunks).toString();
  return (text ? JSON.parse(text) : {}) as Record<string, unknown>;
};

/**
 * A container engine and the firewall service beside the agent, each on a
 * Unix socket in `directory`. `events` has what both were asked to change, in order.
 */
export const startFakeWorkspaceHost = async (directory: string) => {
  const events: string[] = [];
  const containers = new Map<string, FakeContainer>();
  const networks = new Map<string, Record<string, unknown>>();
  const volumes = new Map<string, Record<string, unknown>>();
  const policies = new Map<string, unknown>();
  const state = {
    images: new Set(["app@sha256:1"]),
    firewallWorks: true,
    takenSubnets: new Set<string>(),
    /** What the engine gives a container in place of the address that it asked for. */
    otherAddress: null as string | null,
    policies,
    containers,
    volumes,
  };

  const engineAnswer = (
    method: string,
    path: string,
    query: URLSearchParams,
    body: Record<string, unknown>,
  ): [number, unknown] => {
    const gone: [number, unknown] = [404, { message: "no such thing" }];
    const [, kind, key = "", action] = path.split("/").map(decodeURIComponent);
    if (kind === "_ping") return [200, "OK"];
    if (kind === "info") return [200, { MemTotal: 16 * 1024 ** 3 }];
    if (kind === "images") {
      const name = path
        .slice("/images/".length)
        .replace(/\/(json|history)$/, "");
      if (!state.images.has(decodeURIComponent(name))) return gone;
      return path.endsWith("/history")
        ? [200, [{ CreatedBy: "curl selkies/v2.3.1" }]]
        : [200, { Id: "sha256:image", RepoDigests: [] }];
    }
    if (kind === "volumes") {
      if (method === "POST") {
        events.push(`volume ${String(body.Name)}`);
        volumes.set(String(body.Name), body);
        return [201, body];
      }
      if (!volumes.has(key)) return gone;
      if (method === "DELETE") {
        events.push(`remove volume ${key}`);
        volumes.delete(key);
        return [204, null];
      }
      return [200, volumes.get(key)];
    }
    if (kind === "networks") {
      if (method === "POST") {
        const [{ Subnet } = { Subnet: "" }] = (
          body.IPAM as { Config: { Subnet: string }[] }
        ).Config;
        if (state.takenSubnets.has(Subnet))
          return [
            403,
            { message: "Pool overlaps with other one on this address space" },
          ];
        events.push(`network ${Subnet}`);
        networks.set(String(body.Name), { Id: body.Name, ...body });
        return [201, { Id: body.Name }];
      }
      if (method === "DELETE") {
        events.push("remove network");
        networks.delete(key);
        return [204, null];
      }
      return key
        ? [200, networks.get(key) ?? {}]
        : [200, [...networks.values()]];
    }
    if (kind !== "containers") return gone;
    if (key === "create") {
      const Id = "c".repeat(64);
      const request = body as FakeContainer["request"];
      const [endpoint] = Object.values(
        (
          body.NetworkingConfig as {
            EndpointsConfig: Record<
              string,
              { IPAMConfig: { IPv4Address: string } }
            >;
          }
        ).EndpointsConfig,
      );
      containers.set(Id, {
        Id,
        Name: query.get("name") ?? "",
        running: false,
        address: endpoint?.IPAMConfig.IPv4Address ?? "",
        request,
      });
      events.push("create");
      return [201, { Id }];
    }
    if (key === "json")
      return [
        200,
        [...containers.values()].map(({ Id, Name, running, request }) => ({
          Id,
          Names: [`/${Name}`],
          State: running ? "running" : "exited",
          Labels: request.Labels,
        })),
      ];
    const container = containers.get(key);
    if (!container) return gone;
    const { request, Id, Name } = container;
    if (method === "GET" && action === "json")
      return [
        200,
        {
          Id,
          Name: `/${Name}`,
          State: {
            Running: container.running,
            StartedAt: "2027-01-01T00:00:00Z",
          },
          Config: {
            Image: request.Image,
            Labels: request.Labels,
            Env: request.Env,
          },
          HostConfig: request.HostConfig,
          NetworkSettings: {
            Networks: {
              [request.HostConfig.NetworkMode]: {
                IPAddress: container.running
                  ? (state.otherAddress ?? container.address)
                  : "",
              },
            },
          },
        },
      ];
    events.push(method === "DELETE" ? "remove" : action);
    if (method === "DELETE") containers.delete(key);
    else container.running = action === "start";
    return [204, null];
  };

  const engine = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://engine");
    readBody(request).then((body) => {
      const [status, answer] = engineAnswer(
        request.method ?? "GET",
        // Dockerode may put the version of the API first.
        url.pathname.replace(/^\/v\d[\d.]*/, ""),
        url.searchParams,
        body,
      );
      response.writeHead(status, { "content-type": "application/json" });
      response.end(status === 204 ? undefined : JSON.stringify(answer));
    }, request.destroy.bind(request));
  });
  const firewall = createServer((request, response) => {
    readBody(request).then((body) => {
      const { method, url = "" } = request;
      const isHealth = url === "/v1/health";
      if (!isHealth && state.firewallWorks) {
        const id = url.split("/").at(-1) ?? "";
        if (url === "/v1/reconcile") {
          policies.clear();
          for (const policy of body.policies as { applicationId: string }[])
            policies.set(policy.applicationId, policy);
          events.push("reconcile rules");
        } else if (method === "DELETE") {
          policies.delete(id);
          events.push("remove rules");
        } else {
          policies.set(id, body);
          events.push("rules");
        }
      }
      response.writeHead(state.firewallWorks ? 200 : 503, {
        "content-type": "application/json",
      });
      response.end(
        JSON.stringify({ ok: state.firewallWorks, status: "applied" }),
      );
    }, request.destroy.bind(request));
  });
  const engineSocket = join(directory, "docker.sock");
  engine.listen(engineSocket);
  firewall.listen(join(directory, "agent.sock"));
  await Promise.all([once(engine, "listening"), once(firewall, "listening")]);
  return {
    engineSocket,
    events,
    state,
    close: () => {
      for (const server of [engine, firewall]) {
        server.closeAllConnections();
        server.close();
      }
    },
  };
};

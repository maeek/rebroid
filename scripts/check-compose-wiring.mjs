import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parse, parseDocument, stringify } from "yaml";
import {
  composePartIds,
  composeSnippet,
} from "../apps/web/src/shared/model/deployment/compose-parts.ts";
import { enrolmentCommand } from "../apps/orchestrator/src/libvirt/hosts/enrolment-command.ts";
import { resolveContainerEngine } from "./container-engine.mjs";

const engine = resolveContainerEngine();
const defaultEnvironment = { ...process.env };
for (const name of [
  "REBROID_IMAGE_TAG",
  "REBROID_HTTPS_PORT",
  "REBROID_PORT",
  "REBROID_PROXY_BIND_ADDRESS",
  "REBROID_TRUSTED_PROXIES",
  "REBROID_WEBRTC_BIND_ADDRESS",
  "DISPLAY_WEBRTC_UDP_PORT",
  "TEST_DISPLAY_WEBRTC_UDP_PORT",
  "EXTERNAL_ADB_BROKER_SECRET",
  "EXTERNAL_ADB_TCP_ENDPOINTS",
  "EXTERNAL_ADB_USB_SOURCE",
  "EXTERNAL_ADB_USB_PORTS",
  "EXTERNAL_ADB_USB_GID",
  "EXTERNAL_DISPLAY_WEBRTC_UDP_PORT",
  "TEST_EXTERNAL_DISPLAY_WEBRTC_UDP_PORT",
  "CONTAINER_ENGINE_SOCKET",
  "CONTAINER_WORKSPACE_SUBNETS",
  "TEST_LIBVIRT_DIR",
  "TEST_LIBVIRT_QEMU_DIR",
]) {
  delete defaultEnvironment[name];
}

const deployDirectory = fileURLToPath(new URL("../deploy/", import.meta.url));

// A file named "-" is read from input, resolved against the deploy directory.
function loadCompose(files, overrides = {}, input) {
  const args = files.flatMap((file) => [
    "-f",
    file === "-" ? file : resolve(deployDirectory, file),
  ]);
  const result = spawnSync(
    engine,
    [
      ...(engine.endsWith("docker-compose") ? [] : ["compose"]),
      "--env-file",
      "/dev/null",
      "--project-directory",
      deployDirectory,
      ...args,
      "config",
      "--format",
      "json",
    ],
    {
      env: { ...defaultEnvironment, ...overrides },
      encoding: "utf8",
      input,
      stdio: [input === undefined ? "ignore" : "pipe", "pipe", "inherit"],
    },
  );
  if (result.error) {
    throw new Error(
      `Could not invoke ${engine} Compose. Check CONTAINER_ENGINE.`,
      { cause: result.error },
    );
  }
  assert.equal(result.status, 0, `Could not resolve ${files.join(" + ")}`);
  return JSON.parse(result.stdout);
}

// The display image runs as the node user and reads only group-readable secrets.
function assertUnprivileged(service, user = "1000:1000") {
  assert.equal(service.user, user);
  assert.deepEqual(service.cap_drop, ["ALL"]);
  assert.deepEqual(service.security_opt, ["no-new-privileges:true"]);
  assert(!service.privileged);
  assert(!service.cap_add?.length);
}

function checkStack(
  { services },
  httpsPort,
  mediaPort,
  engineSocket,
) {
  const { rebroid } = services;
  const display = services["display-sidecar"];
  const firewall = services["firewall-agent"];
  const relay = services["stream-relay"];
  // adb daemonizes its server; an init process reaps it instead of Node as PID 1.
  assert.equal(display.init, true);
  assertUnprivileged(display);
  // Both join every device network and must not route between them.
  for (const service of [rebroid, display]) {
    assert.deepEqual(service.sysctls, { "net.ipv4.ip_forward": "0" });
  }
  // A fault in the sidecar stays within its limits. `cpus` is absent because
  // engines refuse a value above the CPU count of the host.
  assert.equal(Number(display.mem_limit), 4 * 1024 ** 3);
  assert.equal(Number(display.cpu_quota) / Number(display.cpu_period), 4);
  assert.equal(display.cpus, undefined);
  assert.equal(display.pids_limit, 4096);
  // The sidecars read their secret when it appears, so they wait for nothing.
  // The services rebroid uses are optional; its nginx resolves them per request.
  assert.equal(display.depends_on, undefined);
  assert.equal(rebroid.depends_on, undefined);
  // The edge resolves this alias; a single-label name could be answered by the
  // LAN's DNS while the sidecar is removed or stopped.
  assert.deepEqual(display.networks.platform.aliases, [
    "display-sidecar.rebroid.internal",
  ]);
  assert.equal(
    rebroid.environment.DISPLAY_SIDECAR_EDGE_HOST,
    "display-sidecar.rebroid.internal",
  );
  assert.equal(
    rebroid.environment.OCR_SIDECAR_BASE_URL,
    "http://ocr-sidecar:8100",
  );
  // The supervisor sets these for the three processes in the container.
  for (const name of [
    "WEB_INTERNAL_URL",
    "ORCHESTRATOR_API_URL",
    "DISPLAY_SIDECAR_AUTO_START",
  ]) {
    assert.equal(rebroid.environment[name], undefined);
  }
  for (const service of [rebroid, display, services["ocr-sidecar"]]) {
    assert(
      Object.hasOwn(service.networks ?? {}, "platform"),
      `${service.image} needs the platform network`,
    );
  }
  assert.deepEqual(
    rebroid.ports.map(({ published, target }) => [String(published), target]),
    [[httpsPort, 3443]],
    "rebroid publishes only the console",
  );

  // The image starts as root and runs `all` with its own health check.
  assert(rebroid.user == null && rebroid.command == null);
  assert.equal(rebroid.healthcheck, undefined);
  assert(Object.values(services).every((service) => !service.privileged));
  assert(!rebroid.cap_add?.length);
  assert.equal(firewall.network_mode, "host");
  assert.deepEqual(firewall.cap_drop, ["ALL"]);
  assert.deepEqual([...firewall.cap_add].sort(), ["NET_ADMIN", "NET_RAW"]);
  assert.deepEqual(firewall.security_opt, ["no-new-privileges:true"]);
  const ocr = services["ocr-sidecar"];
  assert.deepEqual(ocr.cap_drop, ["ALL"]);
  assert.deepEqual(ocr.security_opt, ["no-new-privileges:true"]);
  assert(!ocr.cap_add?.length);

  assert(!firewall.networks);
  assert.equal(firewall.image, rebroid.image);
  assert.deepEqual(firewall.build, rebroid.build);
  assert.deepEqual(firewall.command, ["firewall-agent"]);
  assert(firewall.user == null);
  assert.equal(firewall.healthcheck, undefined);
  const firewallRun = firewall.volumes.find(
    ({ target }) => target === "/run/rebroid-firewall",
  );
  assert.equal(
    rebroid.volumes.find(({ target }) => target === "/run/rebroid-firewall")
      ?.source,
    firewallRun?.source,
  );
  assert.equal(
    rebroid.environment.FIREWALL_AGENT_SOCKET,
    "/run/rebroid-firewall/agent.sock",
  );

  // The relay reaches virtual machines and workspaces from the host's network,
  // without a privilege there.
  assertUnprivileged(relay, "10001:10001");
  assert.equal(relay.read_only, true);
  assert.deepEqual(relay.tmpfs, ["/tmp:size=1m"]);
  assert.equal(relay.network_mode, "host");
  assert(!relay.networks);
  assert(!relay.ports?.length);
  assert.equal(Number(relay.mem_limit), 1024 ** 3);
  assert.equal(relay.pids_limit, 256);
  assert.equal(relay.image, rebroid.image);
  assert.deepEqual(relay.build, rebroid.build);
  assert.deepEqual(relay.command, ["stream-relay"]);
  assert.equal(relay.healthcheck, undefined);
  assert.equal(relay.depends_on, undefined);
  assert.equal(
    rebroid.environment.STREAM_RELAY_SOCKET,
    "/run/rebroid-stream/relay.sock",
  );
  // Both must agree on which addresses are workspaces.
  assert(relay.environment.WORKSPACE_SUBNETS);
  assert.equal(
    rebroid.environment.CONTAINER_WORKSPACE_SUBNETS,
    relay.environment.WORKSPACE_SUBNETS,
  );
  const sourceAt = (service, path) =>
    service.volumes.find(({ target }) => target === path)?.source;
  assert.deepEqual(
    relay.volumes
      .map(({ type, target, read_only = false }) => ({ type, target, read_only }))
      .sort((left, right) => left.target.localeCompare(right.target)),
    [
      { type: "volume", target: "/app/secrets", read_only: true },
      { type: "volume", target: "/run/rebroid-stream", read_only: false },
    ],
    "The stream relay mounts only its socket and its secret",
  );
  assert.equal(
    sourceAt(relay, "/run/rebroid-stream"),
    sourceAt(rebroid, "/run/rebroid-stream"),
  );
  assert.equal(
    sourceAt(relay, "/app/secrets"),
    sourceAt(rebroid, "/app/stream-relay-secrets"),
  );
  assert(
    !rebroid.volumes.find(({ target }) => target === "/app/stream-relay-secrets")
      .read_only,
  );
  // A volume of its own, so the relay reads no other service's secret.
  for (const [name, service] of Object.entries(services)) {
    if (name === "stream-relay" || name === "rebroid") continue;
    assert(
      !service.volumes?.some(
        ({ source }) => source === sourceAt(relay, "/app/secrets"),
      ),
      `${name} must not mount the stream relay's secret`,
    );
  }
  assert.notEqual(
    sourceAt(relay, "/app/secrets"),
    sourceAt(rebroid, "/app/secrets"),
  );

  const socketMounts = Object.entries(services).flatMap(([name, service]) =>
    (service.volumes ?? [])
      .filter(({ target }) => target === "/var/run/docker.sock")
      .map(({ source, type }) => ({ name, source, type })),
  );
  assert.deepEqual(socketMounts, [
    { name: "rebroid", source: engineSocket, type: "bind" },
  ]);

  const secretMounts = [rebroid, display].map((service) =>
    service.volumes?.find((mount) => mount.target === "/app/secrets"),
  );
  const [firstMount, displaySecrets] = secretMounts;
  assert(firstMount?.source && displaySecrets?.source === firstMount.source);
  assert(!firstMount.read_only);
  assert(displaySecrets.read_only);
  // The firewall agent gets a published copy of the shared secret only.
  const firewallSecrets = firewall.volumes.find(
    (mount) => mount.target === "/app/secrets",
  );
  const publishedFirewallSecrets = rebroid.volumes.find(
    (mount) => mount.target === "/app/firewall-agent-secrets",
  );
  assert(firewallSecrets?.read_only);
  assert.equal(firewallSecrets.type, "volume");
  assert.equal(firewallSecrets.volume?.subpath, undefined);
  assert.equal(firewallSecrets.source, publishedFirewallSecrets?.source);
  assert(!publishedFirewallSecrets.read_only);
  assert.notEqual(firewallSecrets.source, firstMount.source);
  assert(
    !firewall.volumes.some((mount) => mount.source === firstMount.source),
    "The firewall agent must not mount the broker secret",
  );
  for (const service of [display, services["external-adb"]]) {
    assert(
      !service.volumes?.some(
        (mount) => mount.source === firewallSecrets.source,
      ),
    );
  }
  assert(
    [rebroid, display, firewall, relay].every((service) =>
      Object.keys(service.environment ?? {}).every(
        (name) =>
          !/^(ORCHESTRATOR|DISPLAY_SIDECAR|FIREWALL_AGENT|STREAM_RELAY)_SHARED_SECRET/.test(
            name,
          ),
      ),
    ),
  );
  // The orchestrator and web keep their state on separate volumes and paths.
  const mountAt = (target) =>
    rebroid.volumes.find((mount) => mount.target === target)?.source;
  assert(mountAt("/app/data") && mountAt("/app/web-data"));
  assert.notEqual(mountAt("/app/data"), mountAt("/app/web-data"));
  // Backups go to their own volume, where the entrypoint and the supervisor
  // look for them by default.
  const backups = rebroid.volumes.find(
    ({ target }) => target === "/app/backups",
  );
  assert.equal(backups?.type, "volume");
  assert(!backups.read_only);
  assert(
    rebroid.volumes.every(
      (mount) => mount === backups || mount.source !== backups.source,
    ),
    "The backups volume holds nothing else",
  );
  assert.equal(rebroid.environment.BACKUPS_DIR, undefined);

  assert.equal(
    display.container_name,
    rebroid.environment.DISPLAY_SIDECAR_CONTAINER_NAME ??
      "rebroid-display-sidecar",
  );
  assert.equal(display.environment.DISPLAY_WEBRTC_UDP_PORT, mediaPort);
  assert.equal(rebroid.environment.DISPLAY_WEBRTC_UDP_PORT, undefined);
  const udp = display.ports?.filter(({ protocol }) => protocol === "udp") ?? [];
  assert.equal(udp.length, 1);
  assert.equal(String(udp[0].target), mediaPort);
  assert.equal(String(udp[0].published), mediaPort);
  return firstMount.source;
}

const productionFiles = ["compose.yaml"];
const testFiles = ["compose.yaml", "compose.test.yaml"];
const proxyFiles = [...productionFiles, "compose.proxy.yaml"];
const production = loadCompose(productionFiles);
const test = loadCompose(testFiles);
const dockerSocket = "/var/run/docker.sock";
assert.equal(
  checkStack(production, "3443", "40000", dockerSocket),
  "shared-secrets",
);
assert.equal(
  checkStack(test, "3001", "40101", dockerSocket),
  "shared-test-secrets",
);
// The libvirt override is test-stack only: it mounts the libvirt directory and
// turns the local host on, and nothing else does.
const testLibvirt = loadCompose([...testFiles, "compose.test-libvirt.yaml"], {
  TEST_LIBVIRT_DIR: "/run/libvirt",
  TEST_LIBVIRT_QEMU_DIR: "/srv/libvirt/qemu",
});
const libvirtMount = testLibvirt.services.rebroid.volumes.find(
  ({ target }) => target === "/var/run/libvirt",
);
assert.equal(libvirtMount.type, "bind");
assert.equal(libvirtMount.source, "/run/libvirt");
assert(!libvirtMount.bind?.create_host_path);
assert.equal(
  testLibvirt.services.rebroid.environment.LIBVIRT_LOCAL_HOST_ENABLED,
  "true",
);
// The VNC sockets of the machines: libvirt's QEMU state directory, read-only,
// at the path LIBVIRT_CONSOLE_SOCKET_DIRS allows (the default without the variable).
const qemuMount = testLibvirt.services.rebroid.volumes.find(
  ({ target }) => target === "/srv/libvirt/qemu",
);
assert.equal(qemuMount.type, "bind");
assert.equal(qemuMount.source, "/srv/libvirt/qemu");
assert.equal(qemuMount.read_only, true);
assert(!qemuMount.bind?.create_host_path);
assert.equal(
  testLibvirt.services.rebroid.environment.LIBVIRT_CONSOLE_SOCKET_DIRS,
  "/srv/libvirt/qemu",
);
const defaultTestLibvirt = loadCompose([...testFiles, "compose.test-libvirt.yaml"]);
const defaultQemuMount = defaultTestLibvirt.services.rebroid.volumes.find(
  ({ target }) => target === "/var/lib/libvirt/qemu",
);
assert.equal(defaultQemuMount.source, "/var/lib/libvirt/qemu");
assert.equal(defaultQemuMount.read_only, true);
assert.equal(
  defaultTestLibvirt.services.rebroid.environment.LIBVIRT_CONSOLE_SOCKET_DIRS,
  "/var/lib/libvirt/qemu",
);
for (const stack of [production, test]) {
  assert(!stack.services.rebroid.volumes.some(({ target }) => target.includes("libvirt")));
  assert.equal(stack.services.rebroid.environment.LIBVIRT_LOCAL_HOST_ENABLED, undefined);
  assert.equal(stack.services.rebroid.environment.LIBVIRT_CONSOLE_SOCKET_DIRS, undefined);
}
const imageOf = {
  rebroid: "app",
  "firewall-agent": "app",
  "stream-relay": "app",
  "display-sidecar": "display-sidecar",
  "external-adb": "display-sidecar",
  "ocr-sidecar": "ocr-sidecar",
};
assert.deepEqual(
  Object.keys(production.services).sort(),
  Object.keys(imageOf).sort(),
);
// egress-adapter only names the image the orchestrator pulls for each egress
// gateway; its profile keeps `up` from starting it.
const withAdapter = loadCompose(productionFiles, { COMPOSE_PROFILES: "egress-adapter" });
const adapterService = withAdapter.services["egress-adapter"];
assert(adapterService, "compose.yaml needs the egress-adapter image entry");
assert.deepEqual(adapterService.profiles, ["egress-adapter"]);
assert.equal(adapterService.image, "ghcr.io/maeek/rebroid/egress-adapter:latest");
assert(adapterService.build, "egress-adapter needs a build");
assert.equal(adapterService.platform, "linux/amd64");
assert(!adapterService.ports?.length && !adapterService.volumes?.length);
assert.deepEqual(
  Object.keys(withAdapter.services).sort(),
  [...Object.keys(imageOf), "egress-adapter"].sort(),
);
// host-agent names the image libvirt hosts run; its profile keeps `up` from
// starting it here.
const withAgent = loadCompose(productionFiles, { COMPOSE_PROFILES: "host-agent" });
const agentService = withAgent.services["host-agent"];
assert(agentService, "compose.yaml needs the host-agent image entry");
assert.deepEqual(agentService.profiles, ["host-agent"]);
assert.equal(agentService.image, "ghcr.io/maeek/rebroid/host-agent:latest");
assert(agentService.build, "host-agent needs a build");
assert.equal(agentService.platform, "linux/amd64");
assert(!agentService.ports?.length && agentService.network_mode == null);
// Directories, not sockets, so a libvirt restart does not break the agent.
assert.deepEqual(
  agentService.volumes.map(({ type, source, target, read_only = false }) => ({
    type,
    source,
    target,
    read_only,
  })),
  [
    {
      type: "volume",
      source: "host-agent",
      target: "/var/lib/rebroid-agent",
      read_only: false,
    },
    {
      type: "bind",
      source: "/var/run/libvirt",
      target: "/var/run/libvirt",
      read_only: false,
    },
    {
      type: "bind",
      source: "/var/lib/libvirt/qemu",
      target: "/var/lib/libvirt/qemu",
      read_only: true,
    },
    {
      type: "bind",
      source: "/dev/dri",
      target: "/dev/dri",
      read_only: false,
    },
  ],
);
// Plain published names: `up --build` builds them, `pull` fetches a release.
for (const [serviceName, service] of Object.entries(production.services)) {
  assert.equal(
    service.image,
    `ghcr.io/maeek/rebroid/${imageOf[serviceName]}:latest`,
  );
  assert(service.build, `${serviceName} needs a build`);
  assert.equal(service.platform, "linux/amd64");
}
// Every image takes its tag from REBROID_IMAGE_TAG, so operators pin a release
// in .env; no other part of an image name takes a variable.
{
  const composeSource = readFileSync(
    new URL("../deploy/compose.yaml", import.meta.url),
    "utf8",
  );
  const imageLines = [...composeSource.matchAll(/^\s*image:\s*(.*)$/gm)].map(
    ([, image]) => image,
  );
  assert(imageLines.length > 0);
  for (const image of imageLines) {
    assert.match(
      image,
      /^ghcr\.io\/maeek\/rebroid\/[a-z-]+:\$\{REBROID_IMAGE_TAG:-latest\}$/,
      `${image} must be tagged \${REBROID_IMAGE_TAG:-latest}`,
    );
  }
  const pinned = loadCompose(productionFiles, { REBROID_IMAGE_TAG: "v9.9.9" });
  for (const [serviceName, service] of Object.entries(pinned.services)) {
    assert.equal(
      service.image,
      `ghcr.io/maeek/rebroid/${imageOf[serviceName]}:v9.9.9`,
    );
  }
}
// The orchestrator builds the patch worker itself; releases do not name it.
assert.equal(
  production.services.rebroid.environment.GAPPS_PATCHER_IMAGE,
  undefined,
);
// docker-bake.hcl holds the one image list for releases and offline archives.
const bakeImages = readFileSync(
  new URL("../deploy/docker-bake.hcl", import.meta.url),
  "utf8",
)
  .match(/^\s*image\s*=\s*\[([^\]]*)\]/m)?.[1]
  .match(/"[^"]+"/g)
  ?.map((name) => JSON.parse(name));
assert(bakeImages?.length, "docker-bake.hcl needs an image matrix");
// Bake reads the builds from compose.yaml, so each target it inherits must be
// a service there.
const bakeSource = readFileSync(
  new URL("../deploy/docker-bake.hcl", import.meta.url),
  "utf8",
);
for (const [, list] of bakeSource.matchAll(/^\s*inherits\s*=\s*\[([^\]]*)\]/gm)) {
  for (const name of list.match(/"[^"]+"/g)?.map((value) => JSON.parse(value)) ?? []) {
    assert(
      Object.hasOwn(production.services, name) || name === "${image}",
      `docker-bake.hcl inherits ${name}, which compose.yaml does not define`,
    );
  }
}
const localImages = Object.values({
  ...withAdapter.services,
  ...withAgent.services,
}).map(({ image }) => {
  const name = /^ghcr\.io\/maeek\/rebroid\/([a-z-]+):latest$/.exec(image)?.[1];
  assert(name, `${image} needs a ghcr.io/maeek/rebroid/<name>:latest name`);
  return name;
});
assert.deepEqual([...new Set(localImages)].sort(), [...bakeImages].sort());
// A build takes another base image from the environment only when compose.yaml
// passes the argument on; otherwise it uses the default without a word.
for (const [name, { build }] of Object.entries(
  parse(readFileSync(new URL("../deploy/compose.yaml", import.meta.url), "utf8"))
    .services,
)) {
  const dockerfile = readFileSync(
    resolve(deployDirectory, build.context, build.dockerfile ?? "Dockerfile"),
    "utf8",
  );
  assert.deepEqual(
    [...(build.args ?? [])].sort(),
    [...dockerfile.matchAll(/^ARG ([A-Z_]+_IMAGE)=/gm)].map(([, arg]) => arg).sort(),
    `${name} passes on every base image of its Dockerfile`,
  );
}
assert.match(
  readFileSync(
    new URL(
      "../apps/orchestrator/src/config/app-config-sections.ts",
      import.meta.url,
    ),
    "utf8",
  ),
  /'localhost\/rebroid\/gapps-patcher:local'/,
);
// Releases run the adapter and agent images published with their own tag.
const appConfigSections = readFileSync(
  new URL(
    "../apps/orchestrator/src/config/app-config-sections.ts",
    import.meta.url,
  ),
  "utf8",
);
assert.match(
  appConfigSections,
  /`ghcr\.io\/maeek\/rebroid\/\$\{name\}:\$\{tag\}`/,
);
for (const name of ["egress-adapter", "host-agent"]) {
  assert(appConfigSections.includes(`publishedImage(env, '${name}')`));
}
assert.equal(production.networks.platform.name, "rebroid-platform");
assert.equal(test.networks.platform.name, "rebroid-test-platform");
assert.equal(
  test.services.rebroid.environment.DISPLAY_SIDECAR_INTERNAL_BASE_URL,
  `http://${test.services["display-sidecar"].container_name}:8000`,
);
for (const volume of Object.keys(test.volumes)) {
  assert(!Object.hasOwn(production.volumes, volume));
}
// The test stack keeps its state, backups included, apart from a deployment.
for (const service of Object.values(test.services)) {
  for (const { type, source } of service.volumes ?? []) {
    if (type !== "volume") continue;
    assert(
      !Object.hasOwn(production.volumes, source),
      `The test stack must not mount ${source}`,
    );
  }
}
checkStack(
  loadCompose(productionFiles, {
    REBROID_HTTPS_PORT: "4443",
    DISPLAY_WEBRTC_UDP_PORT: "42000",
  }),
  "4443",
  "42000",
  dockerSocket,
);
checkStack(
  loadCompose(testFiles, {
    REBROID_PORT: "4444",
    TEST_DISPLAY_WEBRTC_UDP_PORT: "42001",
    DISPLAY_WEBRTC_UDP_PORT: "42000",
    CONTAINER_ENGINE_SOCKET: "/run/podman/podman.sock",
  }),
  "4444",
  "42001",
  "/run/podman/podman.sock",
);
function checkBroker({ services }, port, keyVolume) {
  const broker = services["external-adb"];
  assertUnprivileged(broker);
  assert.equal(broker.environment.EXTERNAL_ADB_ENABLED, "true");
  assert.equal(broker.image, services["display-sidecar"].image);
  assert.deepEqual(broker.build, services["display-sidecar"].build);
  assert.equal(broker.init, true);
  assert.equal(broker.healthcheck, undefined);
  assert.equal(services["display-sidecar"].healthcheck, undefined);
  assert.equal(broker.ports.length, 1);
  assert.equal(broker.ports[0].protocol, "udp");
  assert.equal(broker.ports[0].target, port);
  assert.deepEqual(Object.keys(broker.networks), ["external-adb"]);
  // The edge resolves this alias per request; a single-label name could be
  // answered by the LAN's DNS while the broker is removed or stopped.
  assert.deepEqual(broker.networks["external-adb"].aliases, [
    "external-adb.rebroid.internal",
  ]);
  // The broker mounts a folder of shared-secrets that rebroid creates.
  assert.deepEqual(Object.keys(broker.depends_on), ["rebroid"]);
  assert.equal(broker.depends_on.rebroid.condition, "service_healthy");
  assert(Object.hasOwn(services.rebroid.networks, "external-adb"));
  assert.equal(services.rebroid.environment.EXTERNAL_ADB_BROKER_SECRET, undefined);
  assert.equal(services.rebroid.environment.EXTERNAL_ADB_BROKER_SECRET_FILE, undefined);
  assert.equal(
    services.rebroid.environment.EXTERNAL_ADB_BROKER_URL,
    "http://external-adb:8000",
  );
  assert.equal(services.rebroid.environment.EXTERNAL_ADB_TCP_ENDPOINTS, undefined);
  assert.equal(broker.environment.DISPLAY_SIDECAR_SHARED_SECRET, undefined);
  assert.equal(broker.environment.DISPLAY_SIDECAR_SHARED_SECRET_FILE, undefined);
  assert.equal(
    broker.volumes.find(({ target }) => target === "/app/adb-keys")?.source,
    keyVolume,
  );
  // Backups include the broker's ADB key, and a restore writes it back.
  const keys = services.rebroid.volumes.find(
    ({ target }) => target === "/app/external-adb-keys",
  );
  assert.equal(keys?.source, keyVolume);
  assert.equal(keys.type, "volume");
  assert(!keys.read_only);
  assert.equal(services.rebroid.environment.EXTERNAL_ADB_KEYS_DIR, undefined);
  const secrets = services.rebroid.volumes.find(
    ({ target }) => target === "/app/secrets",
  );
  const brokerMount = broker.volumes.find(
    ({ source }) => source === secrets.source,
  );
  assert(brokerMount?.read_only);
  assert.equal(brokerMount.volume.subpath, "external-adb");
  assert.equal(brokerMount.volume.nocopy, true);
  assert.equal(brokerMount.target, "/run/rebroid-external-adb");
  assert(
    !services["display-sidecar"].volumes.some(
      ({ target }) => target === "/dev/bus/usb",
    ),
  );
}
checkBroker(production, 40002, "external-adb-keys");
checkBroker(test, 40102, "external-adb-test-keys");

// The proxy overlay needs no settings; it only narrows the published ports.
const behindProxy = loadCompose(proxyFiles);
checkStack(behindProxy, "3443", "40000", dockerSocket);
checkBroker(behindProxy, 40002, "external-adb-keys");
for (const name of ["rebroid", "display-sidecar", "external-adb"]) {
  for (const port of behindProxy.services[name].ports) {
    assert.equal(port.host_ip, "127.0.0.1");
  }
}

const proxiedRelease = loadCompose(proxyFiles, {
  REBROID_PROXY_BIND_ADDRESS: "192.0.2.10",
  REBROID_HTTPS_PORT: "4443",
  REBROID_TRUSTED_PROXIES: "192.0.2.20,2001:db8:1::/64",
  REBROID_WEBRTC_BIND_ADDRESS: "192.0.2.11",
  DISPLAY_WEBRTC_UDP_PORT: "42000",
  EXTERNAL_DISPLAY_WEBRTC_UDP_PORT: "42002",
});
checkStack(proxiedRelease, "4443", "42000", dockerSocket);
checkBroker(proxiedRelease, 42002, "external-adb-keys");
for (const port of proxiedRelease.services.rebroid.ports) {
  assert.equal(port.host_ip, "192.0.2.10");
}
// Settings reach containers only through .env, not the shell.
assert.equal(
  proxiedRelease.services.rebroid.environment.REBROID_TRUSTED_PROXIES,
  undefined,
);
for (const name of ["display-sidecar", "external-adb"]) {
  assert.equal(proxiedRelease.services[name].ports[0].host_ip, "192.0.2.11");
}

const usbSettings = {
  EXTERNAL_ADB_USB_GID: "1002",
  EXTERNAL_ADB_USB_PORTS: "1-2",
};
for (const files of [productionFiles, testFiles]) {
  const { services } = loadCompose(files, {
    ...usbSettings,
    EXTERNAL_ADB_USB_SOURCE: "/dev/bus/usb",
  });
  const broker = services["external-adb"];
  assert.equal(broker.volumes.length, 2);
  assert(!broker.volumes.some(({ target }) => target === "/dev/bus/usb"));
  // The port list passes through, but without compose.usb.yaml there are no USB devices to reach.
  assert(!broker.group_add?.length);
  assert(!broker.device_cgroup_rules?.length);
  assert(!broker.devices?.length);
}

const customMediaPort = loadCompose(productionFiles, {
  EXTERNAL_ADB_BROKER_SECRET: "compose-test-external-device-secret",
  EXTERNAL_ADB_TCP_ENDPOINTS: "192.168.1.20:5555",
  EXTERNAL_DISPLAY_WEBRTC_UDP_PORT: "42002",
});
checkBroker(customMediaPort, 42002, "external-adb-keys");
// Listed settings pass through to the broker; secrets do not.
assert.equal(
  customMediaPort.services["external-adb"].environment.EXTERNAL_ADB_TCP_ENDPOINTS,
  "192.168.1.20:5555",
);
assert.equal(
  customMediaPort.services["external-adb"].environment.EXTERNAL_ADB_BROKER_SECRET,
  undefined,
);

const usb = loadCompose([...productionFiles, "compose.usb.yaml"], usbSettings);
checkBroker(usb, 40002, "external-adb-keys");
const usbMount = usb.services["external-adb"].volumes.find(
  ({ target }) => target === "/dev/bus/usb",
);
assert.equal(usbMount.type, "bind");
assert.equal(usbMount.source, "/dev/bus/usb");
assert(usbMount.read_only);
assert(!usbMount.bind?.create_host_path);
assert.deepEqual(usb.services["external-adb"].group_add, ["1002"]);
assert.deepEqual(usb.services["external-adb"].device_cgroup_rules, [
  "c 189:* rw",
]);
assert.equal(
  usb.services["external-adb"].environment.EXTERNAL_ADB_USB_PORTS,
  "1-2",
);

// Only rebroid reads deploy/.env, when it exists, and needs none of it. The
// others get only the variables listed under their environment, so secrets in
// .env stay out of the sidecars and the host-network agent. The egress-adapter
// and host-agent entries never run from Compose.
const composeDocument = parseDocument(
  readFileSync(new URL("../deploy/compose.yaml", import.meta.url), "utf8"),
).toJS();
for (const [name, service] of Object.entries(composeDocument.services)) {
  if (name === "egress-adapter" || name === "host-agent") continue;
  assert.deepEqual(
    service.env_file,
    name === "rebroid" ? [{ path: ".env", required: false }] : undefined,
    name === "rebroid" ? "rebroid needs the optional .env file" : `${name} must not read all of .env`,
  );
}
// Without settings, rebroid needs only its default log level, the workspace
// ranges and the optional services' wiring.
assert.deepEqual(Object.keys(composeDocument.services.rebroid.environment).sort(), [
  "CONTAINER_WORKSPACE_SUBNETS",
  "DISPLAY_SIDECAR_EDGE_HOST",
  "EXTERNAL_ADB_BROKER_URL",
  "FIREWALL_AGENT_SOCKET",
  "OCR_SIDECAR_BASE_URL",
  "REBROID_LOG_LEVEL",
  "STREAM_RELAY_SOCKET",
]);
// One setting names the workspace ranges for the orchestrator and the relay.
{
  const { services } = loadCompose(productionFiles, {
    CONTAINER_WORKSPACE_SUBNETS: "10.99.0.0/16",
  });
  assert.equal(
    services.rebroid.environment.CONTAINER_WORKSPACE_SUBNETS,
    "10.99.0.0/16",
  );
  assert.equal(
    services["stream-relay"].environment.WORKSPACE_SUBNETS,
    "10.99.0.0/16",
  );
}

// Optional services: deleting each service and the rebroid environment line
// that names it must leave a stack that resolves, with nothing depending on them.
const optionalServices = {
  "firewall-agent": "FIREWALL_AGENT_SOCKET",
  "stream-relay": "STREAM_RELAY_SOCKET",
  "ocr-sidecar": "OCR_SIDECAR_BASE_URL",
  "external-adb": "EXTERNAL_ADB_BROKER_URL",
  "display-sidecar": "DISPLAY_SIDECAR_EDGE_HOST",
};
const composeSource = readFileSync(
  new URL("../deploy/compose.yaml", import.meta.url),
  "utf8",
);
for (const [name, line] of Object.entries(optionalServices)) {
  assert.match(
    composeSource,
    new RegExp(`# OPTIONAL:[^\\n]*\\n(?:  #[^\\n]*\\n)*  ${name}:\\n`),
    `${name} needs an OPTIONAL comment`,
  );
  assert.match(
    composeSource,
    new RegExp(`delete this service and ${line} above`),
  );
}
const minimalDocument = parseDocument(composeSource);
for (const [name, line] of Object.entries(optionalServices)) {
  minimalDocument.deleteIn(["services", name]);
  minimalDocument.deleteIn(["services", "rebroid", "environment", line]);
}
const minimal = loadCompose(["-"], {}, minimalDocument.toString());
assert.deepEqual(Object.keys(minimal.services), ["rebroid"]);
for (const line of Object.values(optionalServices)) {
  assert.equal(minimal.services.rebroid.environment?.[line], undefined);
}
assert.equal(
  minimal.services.rebroid.ports[0].published,
  production.services.rebroid.ports[0].published,
);
assert.match(
  readFileSync(
    new URL("../apps/orchestrator/src/config/app-config-sections.ts", import.meta.url),
    "utf8",
  ),
  /socketPath: env\.FIREWALL_AGENT_SOCKET\?\.trim\(\) \|\| ''/,
  "The firewall agent socket has no default, so a removed agent is not installed",
);

const edgeFile = (name) =>
  readFileSync(new URL(`../deploy/edge/${name}`, import.meta.url), "utf8");
const appDockerfile = readFileSync(
  new URL("../deploy/app/Dockerfile", import.meta.url),
  "utf8",
);
const sidecarDockerfile = readFileSync(
  new URL("../apps/display-sidecar/Dockerfile", import.meta.url),
  "utf8",
);
assert.match(sidecarDockerfile, /^HEALTHCHECK .*\/health\/ready/m);
assert.match(sidecarDockerfile, /^USER node$/m);
// The orchestrator pulls the published adapter image; the app image does not
// carry its source.
assert.doesNotMatch(appDockerfile, /egress-adapter/);
const egressAdapterDockerfile = readFileSync(
  new URL("../apps/egress-adapter/Dockerfile", import.meta.url),
  "utf8",
);
assert.match(
  egressAdapterDockerfile,
  /^HEALTHCHECK [^\n]*\\\n\s+CMD \["egress-adapter", "health"\]$/m,
);
assert.match(egressAdapterDockerfile, /^ENTRYPOINT \["egress-adapter"\]$/m);
const hostAgentDockerfile = readFileSync(
  new URL("../apps/host-agent/Dockerfile", import.meta.url),
  "utf8",
);
assert.match(
  hostAgentDockerfile,
  /^ENTRYPOINT \["\/sbin\/tini", "--", "\.\/docker-entrypoint\.sh"\]$/m,
);
assert.doesNotMatch(hostAgentDockerfile, /^(EXPOSE|HEALTHCHECK) /m);
// The firewall in that image loads the packages of the agent.
const dependenciesOf = (app) =>
  Object.keys(
    JSON.parse(
      readFileSync(new URL(`../apps/${app}/package.json`, import.meta.url), "utf8"),
    ).dependencies,
  );
for (const name of dependenciesOf("firewall-agent"))
  assert(
    dependenciesOf("host-agent").includes(name),
    `The host-agent image has no ${name} for its firewall`,
  );
assert.match(appDockerfile, /^EXPOSE 3102 3443$/m);
const orchestratorEntrypoint = readFileSync(
  new URL("../apps/orchestrator/docker-entrypoint.sh", import.meta.url),
  "utf8",
);
assert.match(
  orchestratorEntrypoint,
  /display_secret_copy=\/app\/secrets\/display-sidecar-secret\n/,
);
assert.match(
  orchestratorEntrypoint,
  /publish_group_readable_copy "\$secret_file" "\$display_secret_copy" 1000/,
);
assert.match(
  orchestratorEntrypoint,
  /firewall_secret_dir="\$\{FIREWALL_AGENT_SECRET_DIR:-\/app\/firewall-agent-secrets\}"/,
);
assert.match(
  orchestratorEntrypoint,
  /publish_group_readable_copy "\$secret_file" "\$firewall_secret_dir\/rebroid-shared-secret" 0/,
);
const firewallConfig = readFileSync(
  new URL("../apps/firewall-agent/src/config.ts", import.meta.url),
  "utf8",
);
assert.match(firewallConfig, /"\/app\/secrets\/rebroid-shared-secret"/);
// The relay runs as user and group 10001, owns its socket's directory and
// reads the copy of the secret published for that group.
assert.match(
  orchestratorEntrypoint,
  /publish_group_readable_copy "\$secret_file" "[^"]*\/rebroid-shared-secret" 10001/,
);
assert.match(orchestratorEntrypoint, /\/app\/stream-relay-secrets/);
const relayConfig = readFileSync(
  new URL("../apps/stream-relay/src/config.ts", import.meta.url),
  "utf8",
);
assert.match(relayConfig, /"\/app\/secrets\/rebroid-shared-secret"/);
assert.match(relayConfig, /"\/run\/rebroid-stream\/relay\.sock"/);
assert.match(appDockerfile, /adduser [^\n]* -u 10001 -G rebroid rebroid/);
assert.match(
  appDockerfile,
  /chown rebroid:rebroid [^\n]*\/run\/rebroid-stream /,
);
assert.match(
  appDockerfile,
  /^COPY deploy\/edge\/nginx\.conf\.template deploy\/edge\/external-display\.conf .* \/opt\/rebroid-edge\/$/m,
);
// Root by default for the orchestrator; the supervisor drops web and nginx.
assert.doesNotMatch(appDockerfile, /^USER /m);
assert.match(
  appDockerfile,
  /^HEALTHCHECK .*CMD \["rebroid-app", "health"\]$/m,
);
assert.match(appDockerfile, /^ENTRYPOINT \["\/sbin\/tini", "--", "rebroid-app"\]$/m);
assert.match(appDockerfile, /^CMD \["all"\]$/m);
const supervisor = readFileSync(
  new URL("../deploy/app/supervisor.mjs", import.meta.url),
  "utf8",
);
assert.match(
  supervisor,
  /for \(const role of \['orchestrator', 'web', 'edge'\]\)/,
);
assert.match(supervisor, /process\.env\.BACKUPS_DIR \|\| '\/app\/backups'/);
assert.match(
  orchestratorEntrypoint,
  /^export BACKUPS_DIR="\$\{BACKUPS_DIR:-\/app\/backups\}"$/m,
);
assert.match(
  orchestratorEntrypoint,
  /\[ -d \/app\/external-adb-keys \]; then\n  export EXTERNAL_ADB_KEYS_DIR=\/app\/external-adb-keys\n/,
);
assert.match(edgeFile("nginx.conf.template"), /^user rebroid rebroid;$/m);
assert.match(
  readFileSync(new URL("../apps/web/docker-entrypoint.sh", import.meta.url), "utf8"),
  /^web_user=rebroid$/m,
);
assert.match(
  orchestratorEntrypoint,
  /for state_dir in \/app\/data \/app\/uploads \/app\/workflow-secrets; do/,
);
assert.match(edgeFile("nginx.conf.template"), /server 127\.0\.0\.1:3101;/);
// nginx serves the console's built files from where the image puts them.
assert.match(
  appDockerfile,
  /^WORKDIR \/opt\/rebroid$[\s\S]*^COPY --from=web-build \/workspace\/apps\/web\/\.next\/static \.\/web\/apps\/web\/\.next\/static$/m,
);
assert.match(
  edgeFile("nginx.conf.template"),
  /location \^~ \/_next\/static\/ \{\n\s+alias \/opt\/rebroid\/web\/apps\/web\/\.next\/static\/;/,
);
// Without the browser's Accept-Encoding, Rebroid would answer uncompressed.
assert.match(
  readFileSync(
    new URL("../deploy/examples/nginx-reverse-proxy.conf", import.meta.url),
    "utf8",
  ),
  /\n  location \/ \{\n    proxy_pass (?:(?!Accept-Encoding)[\s\S])*$/,
);
// Web and the orchestrator listen on loopback only; other containers reach
// web through nginx's internal listener, which forwards viewer authorization.
assert.match(supervisor, /ORCHESTRATOR_BIND_HOST \|\|= '127\.0\.0\.1'/);
assert.match(
  readFileSync(new URL("../deploy/app/rebroid-app.sh", import.meta.url), "utf8"),
  /export NEXT_TELEMETRY_DISABLED=1 HOSTNAME=127\.0\.0\.1 /,
);
assert.match(
  edgeFile("nginx.conf.template"),
  /server \{\n    listen 3102;\n\n    location = \/api\/internal\/viewer\/authorize \{\n      limit_except GET \{\n        deny all;\n      \}\n      proxy_pass http:\/\/rebroid_web;[\s\S]*?\n    location \/ \{\n      return 404;\n    \}\n  \}/,
);
assert.match(
  readFileSync(
    new URL(
      "../apps/display-sidecar/src/modules/shared/sidecar-config.service.ts",
      import.meta.url,
    ),
    "utf8",
  ),
  /environment\.WEB_INTERNAL_URL \?\? "http:\/\/rebroid:3102"/,
);
assert.match(edgeFile("nginx.conf.template"), /server 127\.0\.0\.1:4100;/);
assert.match(edgeFile("nginx.conf.template"), /resolver \$\{REBROID_NGINX_RESOLVERS\}/);
assert.match(
  edgeFile("nginx.conf.template"),
  /include \/opt\/rebroid-edge\/external-display\.conf;/,
);
assert.match(
  edgeFile("external-display.conf"),
  /set \$rebroid_external_adb external-adb\.rebroid\.internal:8000;\n.*\n  proxy_pass http:\/\/\$rebroid_external_adb;/,
);
// Older Compose files set no name for the display sidecar.
assert.match(
  edgeFile("docker-entrypoint.sh"),
  /display_host="\$\{DISPLAY_SIDECAR_EDGE_HOST:-display-sidecar\}"/,
);
assert.match(
  edgeFile("docker-entrypoint.sh"),
  /^envsubst '[^']*\$\{REBROID_NGINX_DISPLAY_HOST\}/m,
);
assert.doesNotMatch(edgeFile("nginx.conf.template"), /upstream rebroid_display/);
for (const path of ["/viewer/display", "/rebroid/display"]) {
  assert(
    edgeFile("nginx.conf.template").includes(
      `location ^~ ${path} {\n      set $rebroid_display \${REBROID_NGINX_DISPLAY_HOST}:8000;\n      proxy_pass http://$rebroid_display;\n`,
    ),
    `${path} must resolve the display sidecar per request`,
  );
}
// Agents reach the orchestrator under every host name, also behind proxies.
assert.equal(
  edgeFile("nginx.conf.template").split(
    "include /opt/rebroid-edge/host-agents.conf;",
  ).length,
  3,
);
assert.match(
  edgeFile("host-agents.conf"),
  /location = \/host-agents\/connect \{\n  proxy_pass http:\/\/rebroid_orchestrator;/,
);

// The screens of containers: the client comes from the Selkies release that the
// workspace images contain, checked by its checksum, and only the listed files
// are copied and served.
const workspaceImages = readFileSync(
  new URL(
    "../apps/orchestrator/src/container-workspaces/catalog/workspace-images.ts",
    import.meta.url,
  ),
  "utf8",
);
// Every file that an image downloads has a version and a checksum with defaults
// in the Dockerfile. Returns the versions by the name of their arguments.
function pinnedDownloads(path) {
  const dockerfile = readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
  const versions = {};
  for (const [line] of dockerfile.matchAll(
    /^ADD (?:[^\n]*\\\n)*[^\n]*https?:\/\/[^\n]*$/gm,
  )) {
    const [, name] =
      /^ADD --checksum=sha256:\$\{([A-Z_]+)_SHA256\} (?:\\\n\s*)?https:/.exec(line) ?? [];
    assert(name, `${path} downloads without a checksum argument: ${line}`);
    assert(
      line.includes(`\${${name}_VERSION}`),
      `${path} downloads another version than ${name}_VERSION`,
    );
    const defaults = (suffix) =>
      [...dockerfile.matchAll(new RegExp(`^ARG ${name}_${suffix}=(.*)$`, "gm"))].map(
        ([, value]) => value,
      );
    const [version, ...otherVersions] = defaults("VERSION");
    const [sha256, ...otherSums] = defaults("SHA256");
    assert(version, `${path} needs a default for ${name}_VERSION`);
    assert.match(sha256 ?? "", /^[0-9a-f]{64}$/, `${path}: ${name}_SHA256`);
    assert.deepEqual([...otherVersions, ...otherSums], [], `${path} sets ${name} once`);
    versions[name] = `${version} ${sha256}`;
  }
  return versions;
}
const appDownloads = pinnedDownloads("deploy/app/Dockerfile");
assert.deepEqual(Object.keys(appDownloads).sort(), ["FFMPEG", "SELKIES"]);
assert.deepEqual(
  Object.keys(pinnedDownloads("apps/display-sidecar/Dockerfile")).sort(),
  ["ANDROID_BUILD_TOOLS", "ANDROID_PLATFORM", "SCRCPY"],
);
// The screen encoder is the same wherever it is built.
for (const path of [
  "apps/host-agent/Dockerfile",
  "packages/libvirt-adapter/integration/console/runner.Dockerfile",
]) {
  assert.deepEqual(pinnedDownloads(path), { FFMPEG: appDownloads.FFMPEG });
}
const [selkiesVersion] = appDownloads.SELKIES.split(" ");
const imageVersions = [
  ...workspaceImages.matchAll(/selkiesVersion: '([^']+)'/g),
].map(([, version]) => version);
assert(imageVersions.length > 0);
assert(
  imageVersions.every((version) => version === selkiesVersion),
  "The Selkies client and the workspace images must have the same version",
);
for (const name of [
  "client-files.txt",
  "shell.html",
  "shell.js",
  "shell.css",
]) {
  assert.match(
    appDockerfile,
    new RegExp(
      `^COPY [^\\n]*deploy/stream-client/${name.replace(".", "\\.")} [^\\n]*/opt/rebroid-stream-client/$`,
      "m",
    ),
  );
}
assert.match(
  appDockerfile,
  /^COPY [^\n]*deploy\/edge\/stream-headers\.conf deploy\/edge\/stream-proxy\.conf /m,
);

// Runs the edge's entrypoint with its paths in a scratch directory and an
// `nginx` that does nothing, and returns what it generated.
function generateEdge(settings, certificateHosts) {
  const scratch = mkdtempSync(join(tmpdir(), "rebroid-edge-"));
  try {
    for (const name of ["bin", "certificates", "tmp"]) {
      mkdirSync(join(scratch, name));
    }
    writeFileSync(join(scratch, "bin/nginx"), "#!/bin/sh\n");
    chmodSync(join(scratch, "bin/nginx"), 0o755);
    if (certificateHosts) {
      writeFileSync(
        join(scratch, "certificates/hosts.txt"),
        certificateHosts.join("\n"),
      );
    }
    const script = edgeFile("docker-entrypoint.sh")
      .replaceAll(" /tmp/", ` ${scratch}/tmp/`)
      .replaceAll("/app/web-data/certificates/", `${scratch}/certificates/`)
      .replaceAll("/etc/resolv.conf", `${scratch}/resolv.conf`)
      .replaceAll("/opt/rebroid-edge/", `${deployDirectory}edge/`)
      .replaceAll(
        "/opt/rebroid-stream-client/",
        `${deployDirectory}stream-client/`,
      );
    writeFileSync(join(scratch, "resolv.conf"), "nameserver 127.0.0.11\n");
    const result = spawnSync("sh", ["-c", script], {
      env: { PATH: `${join(scratch, "bin")}:${process.env.PATH}`, ...settings },
      encoding: "utf8",
    });
    if (result.error) throw result.error;
    if (result.status !== 0) return { error: result.stderr };
    return {
      config: readFileSync(join(scratch, "tmp/rebroid-nginx.conf"), "utf8"),
    };
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

// Splits a generated configuration into its servers.
function edgeServers(config) {
  assert.doesNotMatch(config, /\$\{/, "Every placeholder must be replaced");
  return config
    .split(/^  server \{$/m)
    .slice(1)
    .map((source) => ({
      source,
      listen: /^    listen (.*);$/m.exec(source)[1],
      names: /^    server_name (.*);$/m.exec(source)?.[1].split(" ") ?? [],
      locations: [...source.matchAll(/^    location (.*) \{$/gm)].map(
        ([, location]) => location,
      ),
    }));
}

const workspacePath = "/w/5f0c1d2e-0000-4000-8000-000000000001/";
const streamHeaders = "include /opt/rebroid-edge/stream-headers.conf;";
function checkStreamLocations(server) {
  // Each location below /w/, with its body.
  const locations = [
    ...server.source.matchAll(/^    location (.*) \{\n([\s\S]*?)^    \}$/gm),
  ]
    .map(([, location, body]) => ({ location, body }))
    .filter(({ location }) => location.includes("/w/"));
  // Whatever the patterns do not match is a 404. Without `^~`, so that nginx
  // tries them first.
  const patterns = locations.filter(({ location }) => location !== "/w/");
  assert.equal(locations.length, patterns.length + 1);
  assert.equal(
    locations.find(({ location }) => location === "/w/").body,
    "      return 404;\n",
  );
  const served = patterns.map(
    ({ location }) =>
      new RegExp(JSON.parse(location.slice(2).replaceAll("\\", "\\\\"))),
  );
  const isServed = (path) => served.some((pattern) => pattern.test(path));
  for (const file of [
    "",
    "shell.js",
    "shell.css",
    "selkies-core.js",
    "codecs/libopus-wasm/index.js",
    "codecs/libopus-wasm/libopus.generated.js",
    "api/websockets",
    "api/session",
    "api/upload",
  ]) {
    assert(isServed(`${workspacePath}${file}`), `/${file} must be served`);
  }
  for (const path of [
    "/",
    "/w/",
    "/w/other/",
    "/login",
    "/api/bff/session",
    "/container-workspaces/streams/5f0c1d2e-0000-4000-8000-000000000001/socket",
    workspacePath.slice(0, -1),
    `${workspacePath}shell.html`,
    `${workspacePath}shellxjs`,
    `${workspacePath}client-files.txt`,
    `${workspacePath}LICENSE`,
    `${workspacePath}index.html`,
    `${workspacePath}api/tokens`,
    `${workspacePath}api/switch`,
    `${workspacePath}api/websockets/`,
    `${workspacePath}x/shell.js`,
    `/x${workspacePath}`,
  ]) {
    assert(!isServed(path), `${path} must not be served`);
  }
  for (const { location, body } of patterns) {
    // Before anything else, so that no answer leaves without the sandbox.
    assert(body.startsWith(`      ${streamHeaders}\n`), location);
    // An add_header here would replace all of the file's, and every request
    // that is handed on goes through the one file that removes cookies.
    assert.doesNotMatch(body, /add_header|proxy_pass/);
  }
  const stream = patterns.map(({ body }) => body).join("");
  assert.deepEqual(
    [
      ...stream.matchAll(
        /rewrite \^ (\/container-workspaces\/\S+) break;\n      include (\S+);/g,
      ),
    ].map(([, route, include]) => [route, include]),
    ["socket", "session", "upload"].map((route) => [
      `/container-workspaces/streams/$stream_workspace/${route}?`,
      "/opt/rebroid-edge/stream-proxy.conf",
    ]),
  );
  assert.equal(
    stream.match(
      /if \(\$request_method != (?:GET|POST)\) \{\n        return 404;/g,
    ).length,
    3,
  );
  assert.match(stream, /client_max_body_size 64m;/);
}

// The sandbox is what keeps a container out of the console, which has the same
// address.
{
  const headers = new Map(
    [
      ...edgeFile("stream-headers.conf").matchAll(
        /^add_header (\S+) (?:"([^"]*)"|(\S+)) always;$/gm,
      ),
    ].map(([, name, quoted, plain]) => [name, quoted ?? plain]),
  );
  assert.deepEqual(Object.fromEntries(headers), {
    "Content-Security-Policy":
      "sandbox allow-scripts allow-pointer-lock; default-src 'none'; script-src 'self' 'wasm-unsafe-eval' data:; worker-src 'self' blob:; connect-src $rebroid_stream_connect; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; font-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'self'",
    "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
    "Cross-Origin-Resource-Policy": "same-origin",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Permissions-Policy":
      "camera=(), microphone=(), geolocation=(), clipboard-read=(), clipboard-write=()",
    "Cache-Control": "$rebroid_stream_cache",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers":
      "authorization, content-type, x-upload-path",
    "Access-Control-Max-Age": "600",
  });
  const frame = readFileSync(
    new URL(
      "../apps/web/src/shared/ui/stream-frame/stream-frame.tsx",
      import.meta.url,
    ),
    "utf8",
  );
  assert.match(frame, /sandbox='allow-scripts allow-pointer-lock'/);
}

const streamProxy = edgeFile("stream-proxy.conf");
for (const line of [
  "access_log off;",
  "proxy_pass http://rebroid_orchestrator;",
  'proxy_set_header Cookie "";',
  "proxy_hide_header Set-Cookie;",
  "proxy_hide_header Access-Control-Allow-Origin;",
  "proxy_buffering off;",
  "proxy_request_buffering off;",
]) {
  assert(
    streamProxy.includes(`\n${line}\n`),
    `stream-proxy.conf needs ${line}`,
  );
}

{
  const names = [
    "Rebroid.example.com",
    "192.168.1.10",
    "localhost",
    "127.0.0.1",
  ];
  const { config } = generateEdge(
    { REBROID_TLS_HOSTS: "Rebroid.example.com, 192.168.1.10" },
    names,
  );
  const servers = edgeServers(config);
  const consoleServer = servers.find(({ source }) =>
    source.includes("location = /edge-health"),
  );
  assert.equal(consoleServer.listen, "3443 ssl");
  assert.deepEqual(consoleServer.names, [...names, "rebroid-web"]);
  checkStreamLocations(consoleServer);
  // No other server has a path of the screens, and none answers names that are
  // not configured.
  for (const { source } of servers.filter(
    (server) => server !== consoleServer,
  )) {
    assert.doesNotMatch(
      source,
      /container-workspaces|stream-proxy|\/w\/|rebroid-stream/,
    );
  }
  assert.deepEqual(
    servers.map(({ listen }) => listen),
    ["3443 ssl default_server", "3443 ssl", "3102"],
  );
  assert(servers[0].source.includes("return 421;"));
}

// Web's certificate covers the configured names and the local ones.
{
  const [normalizeTlsHosts] = /^normalize_tls_hosts\(\) \{\n[\s\S]*?^\}$/m.exec(
    readFileSync(
      new URL("../apps/web/docker-entrypoint.sh", import.meta.url),
      "utf8",
    ),
  );
  const certificateNames = (settings) =>
    spawnSync("sh", ["-euc", `${normalizeTlsHosts}\nnormalize_tls_hosts`], {
      env: { PATH: process.env.PATH, ...settings },
      encoding: "utf8",
    })
      .stdout.trim()
      .split("\n");
  assert.deepEqual(certificateNames({}), ["localhost", "127.0.0.1"]);
  assert.deepEqual(
    certificateNames({ REBROID_TLS_HOSTS: "rebroid.example.com" }),
    ["rebroid.example.com", "localhost", "127.0.0.1"],
  );
}

// The Compose files people copy from the README are smaller, but each service in
// them is wired as in compose.yaml.
{
  const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
  const samples = [
    ...readme.matchAll(/^```yaml\n(services:\n[\s\S]*?)^```$/gm),
  ];
  assert.equal(samples.length, 2, "Compose files in README.md");
  const [[, quickStart], [, agentSample]] = samples;
  // The comments that turn an option on: `# NAME: value` and `# - /host:/path`.
  const withOptions = (sample) =>
    sample.replace(/^( +)# (?=[A-Z_]+: "|- \/)/gm, "$1");
  assert.notEqual(withOptions(quickStart), quickStart);
  assert.notEqual(withOptions(agentSample), agentSample);
  // GPUs come as a mount with a rule: `devices` stops the start without a GPU.
  const gpuMount = "bind /dev/dri /dev/dri false";
  const checkGpus = (service, name) => {
    assert(mountsOf(service).includes(gpuMount), `${name}: no /dev/dri`);
    assert.deepEqual(service.device_cgroup_rules, ["c 226:* rw"], name);
    assert.equal(service.devices, undefined, name);
  };
  const mountsOf = ({ volumes = [] }) =>
    volumes.map(({ type, source, target, read_only: readOnly = false }) =>
      [type, source, target, readOnly].join(" "),
    );
  // Only the host's libvirt is not part of compose.yaml.
  const libvirtMounts = [
    "bind /var/run/libvirt /var/run/libvirt false",
    "bind /var/lib/libvirt/qemu /var/lib/libvirt/qemu true",
  ];
  // Each service of a smaller file is set up as in compose.yaml.
  const checkServices = (services, file) => {
    for (const [name, service] of Object.entries(services)) {
      const full = production.services[name];
      assert(full, `${file} names an unknown service: ${name}`);
      for (const key of [
        "image",
        "command",
        "container_name",
        "init",
        "restart",
        "stop_grace_period",
        "network_mode",
        "cap_drop",
        "cap_add",
        "sysctls",
      ]) {
        assert.deepEqual(service[key], full[key], `${file}: ${name}.${key}`);
      }
      // The display image already runs as the user compose.yaml names.
      if (full.image !== production.services["display-sidecar"].image)
        assert.equal(service.user, full.user);
      const knownMounts = [...mountsOf(full), ...libvirtMounts];
      for (const mount of mountsOf(service)) {
        assert(knownMounts.includes(mount), `${file}: ${name} ${mount}`);
      }
      for (const { target, published, protocol } of service.ports ?? []) {
        assert(
          full.ports.some(
            (port) =>
              port.target === target &&
              port.published === published &&
              port.protocol === protocol,
          ),
          `${file}: ${name} port ${published}`,
        );
      }
    }
  };
  for (const sample of [quickStart, withOptions(quickStart)]) {
    const { services } = loadCompose(["-"], {}, sample);
    checkServices(services, "README.md");
    const { rebroid } = services;
    // Every volume of the console's state is there, or an update loses data.
    for (const target of [
      "/app/data",
      "/app/workflow-secrets",
      "/app/uploads",
      "/app/web-data",
      "/app/secrets",
      "/app/backups",
    ]) {
      assert(
        rebroid.volumes.some((mount) => mount.target === target),
        `README.md: ${target} has no volume`,
      );
    }
    // A socket is named exactly when its service is there.
    for (const [service, variable] of [
      ["firewall-agent", "FIREWALL_AGENT_SOCKET"],
      ["stream-relay", "STREAM_RELAY_SOCKET"],
    ]) {
      assert.equal(
        rebroid.environment?.[variable],
        services[service] && production.services.rebroid.environment[variable],
      );
    }
    assert.equal(
      rebroid.environment?.LIBVIRT_LOCAL_HOST_ENABLED === "true",
      mountsOf(rebroid).includes(libvirtMounts[0]),
    );
    checkGpus(rebroid, "README.md");
  }

  // The agent of another server, as "Add host" shows it (enrolment-command.ts).
  const agentImage = "ghcr.io/maeek/rebroid/host-agent:latest";
  const limitKeys = [
    "read_only",
    "tmpfs",
    "cap_drop",
    "cap_add",
    "security_opt",
    "mem_limit",
    "memswap_limit",
    "pids_limit",
    "logging",
  ];
  for (const [sample, docker] of [
    [agentSample, false],
    [withOptions(agentSample), true],
  ]) {
    const { services } = loadCompose(["-"], {}, sample);
    assert.deepEqual(Object.keys(services), ["rebroid-host-agent"]);
    const agent = services["rebroid-host-agent"];
    assert.equal(agent.image, agentImage);
    assert.equal(agent.container_name, "rebroid-host-agent");
    assert.equal(agent.restart, "unless-stopped");
    assert.equal(agent.stop_grace_period, "1m30s");
    assert.equal(agent.network_mode, "host");
    assert.deepEqual(Object.keys(agent.environment), ["REBROID_AGENT_TOKEN"]);
    const { compose } = enrolmentCommand(agentImage, "<token>", {
      virtualMachines: true,
      docker,
      containerWorkspaces: false,
    });
    const shown = loadCompose(["-"], {}, compose).services["rebroid-host-agent"];
    for (const key of limitKeys) {
      assert(shown[key], `enrolment-command.ts: no ${key}`);
      assert.deepEqual(agent[key], shown[key], `README.md: agent ${key}`);
    }
    checkGpus(agent, "README.md: agent");
    assert.deepEqual(mountsOf(agent), [
      "volume rebroid-host-agent /var/lib/rebroid-agent false",
      ...libvirtMounts,
      gpuMount,
      ...(docker
        ? ["bind /var/run/docker.sock /var/run/docker.sock false"]
        : []),
    ]);
  }

  // With containers, a firewall set up as in compose.yaml runs beside the agent
  // and shares nothing with it but the volume where they meet.
  {
    const { compose } = enrolmentCommand(agentImage, "<token>", {
      virtualMachines: true,
      docker: false,
      containerWorkspaces: true,
    });
    const { services } = loadCompose(["-"], {}, compose);
    const agent = services["rebroid-host-agent"];
    const firewall = services["rebroid-host-firewall"];
    const meeting = "volume rebroid-host-firewall /run/rebroid-firewall false";
    assert.deepEqual(mountsOf(agent), [
      "volume rebroid-host-agent /var/lib/rebroid-agent false",
      ...libvirtMounts,
      gpuMount,
      "bind /var/run/docker.sock /var/run/docker.sock false",
      meeting,
    ]);
    checkGpus(agent, "enrolment-command.ts");
    assert.deepEqual(mountsOf(firewall), [meeting]);
    assert.equal(firewall.image, agentImage);
    assert.deepEqual(firewall.command, ["host-firewall"]);
    for (const key of [
      "restart",
      "network_mode",
      "security_opt",
      "cap_drop",
      "cap_add",
    ])
      assert.deepEqual(firewall[key], production.services["firewall-agent"][key]);
  }

  // The parts that the console shows for compose.override.yaml. Each is merged
  // into a file that has the part already, and into one that lacks it.
  const directory = mkdtempSync(join(tmpdir(), "rebroid-compose-parts-"));
  try {
    const baseFile = join(directory, "compose.yaml");
    const override = join(directory, "compose.override.yaml");
    // The variable of each service on `rebroid`; the display has none it needs.
    const variables = {
      "firewall-agent": "FIREWALL_AGENT_SOCKET",
      "stream-relay": "STREAM_RELAY_SOCKET",
      "external-adb": "EXTERNAL_ADB_BROKER_URL",
      "ocr-sidecar": "OCR_SIDECAR_BASE_URL",
      "display-sidecar": "DISPLAY_SIDECAR_EDGE_HOST",
      "local-libvirt": "LIBVIRT_LOCAL_HOST_ENABLED",
    };
    const without = (sample, part) => {
      const file = parse(sample, { merge: true });
      const { rebroid } = file.services;
      delete file.services[part];
      delete rebroid.environment[variables[part]];
      if (part === "local-libvirt") {
        rebroid.volumes = rebroid.volumes.filter(
          (mount) => mount !== "/dev/dri:/dev/dri",
        );
        delete rebroid.device_cgroup_rules;
      }
      if (part === "docker-socket")
        rebroid.volumes = rebroid.volumes.filter(
          (mount) => !mount.endsWith(":/var/run/docker.sock"),
        );
      return stringify(file);
    };
    const complete = readFileSync(
      new URL("../deploy/compose.yaml", import.meta.url),
      "utf8",
    );
    const checkPart = (base, part, file) => {
      writeFileSync(baseFile, base);
      const { services } = loadCompose([baseFile, override]);
      checkServices(services, file);
      const { rebroid } = services;
      if (part === "docker-socket" || part === "local-libvirt") {
        const wanted =
          part === "local-libvirt"
            ? libvirtMounts
            : ["bind /var/run/docker.sock /var/run/docker.sock false"];
        for (const mount of wanted) assert(mountsOf(rebroid).includes(mount), file);
        if (part === "local-libvirt") {
          assert.equal(rebroid.environment.LIBVIRT_LOCAL_HOST_ENABLED, "true");
          checkGpus(rebroid, file);
        }
        return;
      }
      const service = services[part];
      const full = production.services[part];
      assert(service, `${file} adds no service`);
      // Merging into a file that has the service repeats nothing.
      assert.deepEqual(service.ports, full.ports, file);
      assert.deepEqual(mountsOf(service).sort(), mountsOf(full).sort(), file);
      assert.deepEqual(service.depends_on, full.depends_on, file);
      if (part !== "display-sidecar")
        assert.equal(
          rebroid.environment[variables[part]],
          production.services.rebroid.environment[variables[part]],
          file,
        );
      for (const mount of mountsOf(production.services.rebroid))
        if (mount.includes(part)) assert(mountsOf(rebroid).includes(mount), file);
      if (service.network_mode === "host") return;
      const shared = Object.keys(service.networks).filter(
        (network) => network in rebroid.networks,
      );
      assert(shared.length, `${file}: rebroid does not reach ${part}`);
      // nginx knows the broker by this name only.
      if (part === "external-adb")
        assert(
          shared.some((network) =>
            service.networks[network]?.aliases?.includes(
              "external-adb.rebroid.internal",
            ),
          ),
          file,
        );
    };
    const bases = Object.entries({ "README.md": quickStart, "compose.yaml": complete });
    for (const part of composePartIds) {
      writeFileSync(override, composeSnippet([part]));
      for (const [name, base] of bases) {
        checkPart(base, part, `${name} + ${part}`);
        checkPart(without(base, part), part, `${name} without ${part} + ${part}`);
      }
    }
    writeFileSync(override, composeSnippet(composePartIds));
    for (const [name, base] of bases)
      for (const part of composePartIds) checkPart(base, part, `${name} + every part`);
  } finally {
    rmSync(directory, { recursive: true });
  }
}
console.log("Compose wiring checks passed.");

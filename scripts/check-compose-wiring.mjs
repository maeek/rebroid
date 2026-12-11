import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolveContainerEngine } from "./container-engine.mjs";

const engine = resolveContainerEngine();
const defaultEnvironment = { ...process.env };
for (const name of [
  "REBROID_HTTPS_PORT",
  "REBROID_PORT",
  "REBROID_PUBLIC_HOSTS",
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
  "REBROID_IMAGE_PREFIX",
  "REBROID_IMAGE_TAG",
]) {
  delete defaultEnvironment[name];
}

function loadCompose(files, overrides = {}) {
  const args = files.flatMap((file) => [
    "-f",
    fileURLToPath(new URL(`../deploy/${file}`, import.meta.url)),
  ]);
  const result = spawnSync(
    engine,
    [
      ...(engine.endsWith("docker-compose") ? [] : ["compose"]),
      "--env-file",
      "/dev/null",
      ...args,
      "config",
      "--format",
      "json",
    ],
    {
      env: { ...defaultEnvironment, ...overrides },
      encoding: "utf8",
      stdio: ["ignore", "pipe", "inherit"],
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
function assertUnprivileged(service) {
  assert.equal(service.user, "1000:1000");
  assert.deepEqual(service.cap_drop, ["ALL"]);
  assert.deepEqual(service.security_opt, ["no-new-privileges:true"]);
  assert(!service.privileged);
  assert(!service.cap_add?.length);
}

function checkStack({ services }, httpsPort, mediaPort, engineSocket) {
  const { orchestrator, web, edge } = services;
  const display = services["display-sidecar"];
  const firewall = services["firewall-agent"];
  // adb daemonizes its server; an init process reaps it instead of Node as PID 1.
  assert.equal(display.init, true);
  assertUnprivileged(display);
  assert.equal(display.depends_on.orchestrator.condition, "service_healthy");
  assert.equal(orchestrator.environment.WEB_INTERNAL_URL, "http://web:3101");
  assert.equal(
    orchestrator.environment.OCR_SIDECAR_BASE_URL,
    "http://ocr-sidecar:8100",
  );
  assert.equal(orchestrator.environment.DISPLAY_SIDECAR_AUTO_START, "false");
  assert.equal(
    web.environment?.ORCHESTRATOR_API_URL ?? "http://orchestrator:4100",
    "http://orchestrator:4100",
  );
  for (const service of [
    orchestrator,
    web,
    edge,
    display,
    services["ocr-sidecar"],
  ]) {
    assert(
      Object.hasOwn(service.networks ?? {}, "platform"),
      `${service.image} needs the platform network`,
    );
  }
  assert(
    !web.ports?.length && !orchestrator.ports?.length,
    "Only the edge publishes web and API traffic",
  );
  assert.equal(edge.ports.length, 1);
  assert.equal(String(edge.ports[0].published), httpsPort);
  assert.equal(edge.ports[0].target, 3443);
  assert.equal(edge.depends_on.web.condition, "service_healthy");
  assert.equal(edge.depends_on.web.restart, true);
  assert.equal(edge.depends_on["display-sidecar"].condition, "service_started");

  assert.equal(orchestrator.user, "0:0");
  assert(Object.values(services).every((service) => !service.privileged));
  assert.equal(firewall.network_mode, "host");
  assert.deepEqual(firewall.cap_add, ["NET_ADMIN"]);
  assert(!firewall.networks);
  const socketMounts = Object.entries(services).flatMap(([name, service]) =>
    (service.volumes ?? [])
      .filter(({ target }) => target === "/var/run/docker.sock")
      .map(({ source, type }) => ({ name, source, type })),
  );
  assert.deepEqual(socketMounts, [
    { name: "orchestrator", source: engineSocket, type: "bind" },
  ]);

  const secretServices = [orchestrator, web, display];
  const secretMounts = secretServices.map((service) =>
    service.volumes?.find((mount) => mount.target === "/app/secrets"),
  );
  const [firstMount] = secretMounts;
  assert(
    firstMount?.source &&
      secretMounts.every((mount) => mount?.source === firstMount.source),
  );
  assert(!firstMount.read_only);
  assert(secretMounts.slice(1).every((mount) => mount.read_only));
  // The firewall agent gets a published copy of the shared secret only.
  const firewallSecrets = firewall.volumes.find(
    (mount) => mount.target === "/app/secrets",
  );
  const publishedFirewallSecrets = orchestrator.volumes.find(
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
  for (const service of [web, display, services["external-adb"]]) {
    assert(
      !service.volumes?.some(
        (mount) => mount.source === firewallSecrets.source,
      ),
    );
  }
  assert(
    [...secretServices, firewall].every((service) =>
      Object.keys(service.environment ?? {}).every(
        (name) =>
          !/^(ORCHESTRATOR|DISPLAY_SIDECAR|FIREWALL_AGENT)_SHARED_SECRET/.test(
            name,
          ),
      ),
    ),
  );
  const webData = web.volumes.find((mount) => mount.target === "/app/data");
  assert.equal(edge.volumes.length, 1);
  const [edgeData] = edge.volumes;
  assert.equal(edgeData.source, webData.source);
  assert.equal(edgeData.target, "/app/data/certificates");
  assert.equal(edgeData.volume.subpath, "certificates");
  assert.equal(edgeData.volume.nocopy, true);
  assert(edgeData.read_only);

  assert.equal(
    display.container_name,
    orchestrator.environment.DISPLAY_SIDECAR_CONTAINER_NAME ??
      "rebroid-display-sidecar",
  );
  assert.equal(display.environment.DISPLAY_WEBRTC_UDP_PORT, mediaPort);
  assert.equal(orchestrator.environment.DISPLAY_WEBRTC_UDP_PORT, undefined);
  const udp = display.ports?.filter(({ protocol }) => protocol === "udp") ?? [];
  assert.equal(udp.length, 1);
  assert.equal(String(udp[0].target), mediaPort);
  assert.equal(String(udp[0].published), mediaPort);
  return firstMount.source;
}

const productionFiles = ["compose.yaml"];
const testFiles = ["compose.yaml", "compose.test.yaml"];
const releaseFiles = ["compose.yaml", "compose.release.yaml"];
const proxyFiles = [...productionFiles, "compose.proxy.yaml"];
const production = loadCompose(productionFiles);
const test = loadCompose(testFiles);
const releaseTag = "v0.1.0-rc.1";
const releasePrefix = "ghcr.io/maeek/rebroid";
const releaseEnvironment = { REBROID_IMAGE_TAG: releaseTag };
const release = loadCompose(releaseFiles, releaseEnvironment);
const dockerSocket = "/var/run/docker.sock";
assert.equal(
  checkStack(production, "3443", "40000", dockerSocket),
  "shared-secrets",
);
assert.equal(
  checkStack(test, "3001", "40101", dockerSocket),
  "shared-test-secrets",
);
assert.equal(
  checkStack(release, "3443", "40000", dockerSocket),
  "shared-secrets",
);
assert.deepEqual(release.volumes, production.volumes);
assert.deepEqual(release.networks, production.networks);
assert.deepEqual(
  Object.keys(release.services).sort(),
  Object.keys(production.services).sort(),
);
for (const [serviceName, service] of Object.entries(release.services)) {
  const imageName = serviceName === "external-adb" ? "display-sidecar" : serviceName;
  assert.equal(service.image, `${releasePrefix}/${imageName}:${releaseTag}`);
  assert.equal(service.platform, "linux/amd64");
  assert.equal(service.build, undefined);
}
assert.equal(
  release.services.orchestrator.environment.GAPPS_PATCHER_IMAGE,
  `${releasePrefix}/gapps-patcher:${releaseTag}`,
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
const localImages = Object.values(production.services).map(({ image }) => {
  const name = /^localhost\/rebroid\/([a-z-]+):local$/.exec(image)?.[1];
  assert(name, `${image} needs a localhost/rebroid/<name>:local tag`);
  return name;
});
assert.deepEqual(
  [...new Set([...localImages, "gapps-patcher"])].sort(),
  [...bakeImages].sort(),
);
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
assert.equal(production.networks.platform.name, "rebroid-platform");
assert.equal(test.networks.platform.name, "rebroid-test-platform");
assert.equal(
  test.services.web.environment.DISPLAY_SIDECAR_INTERNAL_BASE_URL,
  `http://${test.services["display-sidecar"].container_name}:8000`,
);
for (const volume of Object.keys(test.volumes)) {
  assert(!Object.hasOwn(production.volumes, volume));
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
  assert.equal(
    services.edge.depends_on["external-adb"].condition,
    "service_started",
  );
  for (const service of [services.edge, services.orchestrator, services.web]) {
    assert(Object.hasOwn(service.networks, "external-adb"));
  }
  for (const service of [services.orchestrator, services.web]) {
    assert.equal(service.environment?.EXTERNAL_ADB_BROKER_SECRET, undefined);
    assert.equal(service.environment?.EXTERNAL_ADB_BROKER_SECRET_FILE, undefined);
  }
  assert.equal(services.orchestrator.environment.EXTERNAL_ADB_BROKER_URL, undefined);
  assert.equal(services.orchestrator.environment.EXTERNAL_ADB_TCP_ENDPOINTS, undefined);
  assert.equal(broker.environment.EXTERNAL_ADB_TCP_ENDPOINTS, undefined);
  assert.equal(broker.environment.DISPLAY_SIDECAR_SHARED_SECRET, undefined);
  assert.equal(broker.environment.DISPLAY_SIDECAR_SHARED_SECRET_FILE, undefined);
  assert.equal(
    broker.volumes.find(({ target }) => target === "/app/adb-keys")?.source,
    keyVolume,
  );
  const secrets = services.orchestrator.volumes.find(
    ({ target }) => target === "/app/secrets",
  );
  const brokerMount = broker.volumes.find(
    ({ source }) => source === secrets.source,
  );
  assert(brokerMount?.read_only);
  assert.equal(brokerMount.volume.subpath, "external-adb");
  assert.equal(brokerMount.volume.nocopy, true);
  assert.equal(broker.depends_on.orchestrator.condition, "service_healthy");
  assert.equal(brokerMount.target, "/run/rebroid-external-adb");
  assert(
    !services["display-sidecar"].volumes.some(
      ({ target }) => target === "/dev/bus/usb",
    ),
  );
}
checkBroker(production, 40002, "external-adb-keys");
checkBroker(test, 40102, "external-adb-test-keys");
checkBroker(release, 40002, "external-adb-keys");

const proxyEnvironment = { REBROID_PUBLIC_HOSTS: "rebroid.example.com" };
const behindProxy = loadCompose(proxyFiles, proxyEnvironment);
checkStack(behindProxy, "3443", "40000", dockerSocket);
checkBroker(behindProxy, 40002, "external-adb-keys");
for (const name of ["edge", "display-sidecar", "external-adb"]) {
  assert.equal(behindProxy.services[name].ports.length, 1);
  assert.equal(behindProxy.services[name].ports[0].host_ip, "127.0.0.1");
}
assert.equal(
  behindProxy.services.edge.environment.REBROID_PUBLIC_HOSTS,
  proxyEnvironment.REBROID_PUBLIC_HOSTS,
);
assert(!behindProxy.services.edge.environment.REBROID_TRUSTED_PROXIES);

const proxiedRelease = loadCompose([...releaseFiles, "compose.proxy.yaml"], {
  ...releaseEnvironment,
  ...proxyEnvironment,
  REBROID_PROXY_BIND_ADDRESS: "192.0.2.10",
  REBROID_HTTPS_PORT: "4443",
  REBROID_TRUSTED_PROXIES: "192.0.2.20,2001:db8:1::/64",
  REBROID_WEBRTC_BIND_ADDRESS: "192.0.2.11",
  DISPLAY_WEBRTC_UDP_PORT: "42000",
  EXTERNAL_DISPLAY_WEBRTC_UDP_PORT: "42002",
});
checkStack(proxiedRelease, "4443", "42000", dockerSocket);
checkBroker(proxiedRelease, 42002, "external-adb-keys");
assert.equal(proxiedRelease.services.edge.ports[0].host_ip, "192.0.2.10");
assert.equal(
  proxiedRelease.services.edge.environment.REBROID_TRUSTED_PROXIES,
  "192.0.2.20,2001:db8:1::/64",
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
  assert.equal(broker.environment.EXTERNAL_ADB_USB_PORTS, undefined);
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

const usb = loadCompose([...productionFiles, "compose.usb.yaml"], usbSettings);
checkBroker(usb, 40002, "external-adb-keys");
const releaseUsb = loadCompose([...releaseFiles, "compose.usb.yaml"], {
  ...releaseEnvironment,
  ...usbSettings,
});
checkBroker(releaseUsb, 40002, "external-adb-keys");
assert.deepEqual(
  releaseUsb.services["external-adb"].volumes,
  usb.services["external-adb"].volumes,
);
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

const edgeFile = (name) =>
  readFileSync(new URL(`../deploy/edge/${name}`, import.meta.url), "utf8");
const sidecarDockerfile = readFileSync(
  new URL("../apps/display-sidecar/Dockerfile", import.meta.url),
  "utf8",
);
assert.match(sidecarDockerfile, /^HEALTHCHECK .*\/health\/ready/m);
assert.match(sidecarDockerfile, /^USER node$/m);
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
assert.match(
  edgeFile("Dockerfile"),
  /COPY external-display\.conf \/opt\/rebroid-edge\/external-display\.conf/,
);
assert.match(
  edgeFile("nginx.conf.template"),
  /include \/opt\/rebroid-edge\/external-display\.conf;/,
);
assert.match(
  edgeFile("external-display.conf"),
  /proxy_pass http:\/\/external-adb:8000;/,
);
console.log("Compose wiring checks passed.");

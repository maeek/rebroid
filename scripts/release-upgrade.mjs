#!/usr/bin/env node
// Upgrades a real installation from the last release to the images built from
// this checkout:
//
//   pnpm test:release-upgrade [--from v1.2.3] [--dry-run]
//
// Starts the published images of the last release with that release's
// compose.yaml, signs in with the generated password and changes settings, then
// stops it and starts the local `latest` images with this checkout's
// compose.yaml on the same volumes. Passes when the new stack is healthy, admin
// still signs in, the old session still works and the settings are unchanged.
//
// Both stacks use the fixed names and ports of compose.yaml, and the
// orchestrator gets the engine socket, so this refuses to run where the engine
// holds anything of Rebroid. It removes the containers, networks and volumes of
// its own Compose project afterwards and keeps the pulled images. OCR and
// Android devices are left out. --dry-run prints the commands and runs none.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { resolveContainerEngine } from "./container-engine.mjs";
import { parseRelease } from "./release-metadata.mjs";

const root = join(import.meta.dirname, "..");

const testedServices = [
  "rebroid",
  "display-sidecar",
  "firewall-agent",
  "stream-relay",
  "external-adb",
];

// Settings that both sides know, with values that are nobody's default.
export const changedSettings = {
  defaultInactivityTimeoutSeconds: 1234,
  maxApkUploadSizeMb: 321,
  removeRuntimeOnStop: true,
};

/** The stable releases before this commit, from tags sorted newest first. */
export function earlierReleases(tags, tagsOfThisCommit) {
  return tags.filter((tag) => {
    if (tagsOfThisCommit.includes(tag)) return false;
    try {
      return !parseRelease(tag).prerelease;
    } catch {
      return false;
    }
  });
}

/** The tested services a compose.yaml defines; an older one may lack some. */
export function servicesOf(compose) {
  const section = /^services:\n([\s\S]*?)(?=^\S|(?![\s\S]))/m.exec(compose);
  const defined = [...(section?.[1] ?? "").matchAll(/^ {2}([\w-]+):/gm)].map(
    ([, name]) => name,
  );
  return testedServices.filter((name) => defined.includes(name));
}

/** What is on the engine that a Rebroid stack made or would collide with. */
export function rebroidResources({ containers, networks, volumes, managed }) {
  return [
    ...containers.filter((line) => /rebroid/i.test(line)),
    ...networks.filter((name) => /rebroid/i.test(name)),
    ...volumes.filter((name) =>
      /rebroid|orchestrator(-test)?-(data|keys|uploads)$/i.test(name),
    ),
    ...managed,
  ];
}

export function lostSettings(settings) {
  return Object.entries(changedSettings)
    .filter(([name, value]) => settings[name] !== value)
    .map(([name]) => name);
}

/** Adds the cookies of an answer to a jar, as a browser would. */
export function storeCookies(jar, setCookie = []) {
  for (const cookie of setCookie) {
    const [pair] = cookie.split(";");
    const separator = pair.indexOf("=");
    jar.set(pair.slice(0, separator).trim(), pair.slice(separator + 1).trim());
  }
}

const git = (...args) => {
  const result = spawnSync("git", args, { cwd: root, encoding: "utf8" });
  if (result.status !== 0)
    throw new Error(`git ${args.join(" ")} failed: ${result.stderr.trim()}`);
  return result.stdout;
};
const lines = (text) => text.split("\n").filter(Boolean);

async function main() {
  const { values: options } = parseArgs({
    options: {
      from: { type: "string" },
      "dry-run": { type: "boolean", default: false },
    },
  });
  const dryRun = options["dry-run"];
  // The newest one may have no images yet, right after its tag was pushed.
  const candidates = options.from
    ? [options.from]
    : earlierReleases(
        lines(
          git("tag", "--merged", "HEAD", "--sort=-v:refname", "--list", "v*"),
        ),
        lines(git("tag", "--points-at", "HEAD")),
      ).slice(0, 2);
  if (candidates.length === 0)
    throw new Error("No earlier release tag. Check out with tags and history.");
  // Also keeps anything but a tag out of the git and engine arguments.
  candidates.forEach(parseRelease);

  const engine = resolveContainerEngine();
  const port = process.env.REBROID_HTTPS_PORT || "3443";
  const project = `rebroid-upgrade-${randomBytes(4).toString("hex")}`;
  // Both Compose files go to an empty folder, so no deploy/.env applies.
  const directory = mkdtempSync(join(tmpdir(), "rebroid-upgrade-"));
  const stackOf = (name, tag, compose) => {
    const file = join(directory, `${name}.yaml`);
    writeFileSync(file, compose);
    return { file, tag, services: servicesOf(compose) };
  };

  /**
   * Runs an engine command. Its output is returned only when captured, and never
   * printed then. A failure that is allowed returns null.
   */
  const run = (args, { tag, capture = false, allowFailure = false } = {}) => {
    const shown = args.map((arg) =>
      /[\s"'{}();]/.test(arg) ? JSON.stringify(arg) : arg,
    );
    console.log(
      `$ ${tag ? `REBROID_IMAGE_TAG=${tag} ` : ""}${engine} ${shown.join(" ")}`,
    );
    if (dryRun) return "";
    const result = spawnSync(engine, args, {
      encoding: "utf8",
      env: { ...process.env, ...(tag ? { REBROID_IMAGE_TAG: tag } : {}) },
      stdio: ["ignore", capture ? "pipe" : "inherit", "inherit"],
    });
    if (result.error) throw result.error;
    if (result.status !== 0) {
      if (allowFailure) return null;
      throw new Error(`${engine} ${args[0]} failed.`);
    }
    return result.stdout ?? "";
  };
  const compose = (stack, args, settings) =>
    run(
      [
        "compose",
        "--project-name",
        project,
        "--project-directory",
        directory,
        "--file",
        stack.file,
        ...args,
      ],
      { tag: stack.tag, ...settings },
    );

  const refuseExistingStack = () => {
    const list = (noun, format, ...flags) =>
      lines(run([noun, "ls", ...flags, "--format", format], { capture: true }));
    const managedLabel = ["--filter", "label=com.rebroid.managed=true"];
    const found = rebroidResources({
      containers: list("container", "{{.Names}} {{.Image}}", "--all"),
      networks: list("network", "{{.Name}}"),
      volumes: list("volume", "{{.Name}}"),
      managed: [
        ...list("container", "{{.Names}}", "--all", ...managedLabel),
        ...list("network", "{{.Name}}", ...managedLabel),
        ...list("volume", "{{.Name}}", ...managedLabel),
      ],
    });
    if (found.length > 0) {
      throw new Error(
        `This engine already holds a Rebroid stack or its data:\n${[...new Set(found)].map((name) => `- ${name}`).join("\n")}`,
      );
    }
  };

  const start = (stack) =>
    compose(stack, [
      "up",
      "--detach",
      "--no-build",
      "--pull",
      "never",
      "--wait",
      "--wait-timeout",
      "300",
      ...stack.services,
    ]);

  // The certificate is self-signed, and this only ever talks to this machine.
  const https = (
    path,
    { method = "GET", jar = new Map(), form, json } = {},
  ) => {
    console.log(`$ ${method} https://localhost:${port}${path}`);
    if (dryRun) return Promise.resolve({ status: 0, body: "" });
    return new Promise((resolve, reject) => {
      const body = json
        ? JSON.stringify(json)
        : form && new URLSearchParams(form).toString();
      const outgoing = request(
        {
          host: "localhost",
          port,
          path,
          method,
          rejectUnauthorized: false,
          timeout: 30_000,
          headers: {
            cookie: [...jar].map((pair) => pair.join("=")).join("; "),
            ...(body && {
              "content-type": json
                ? "application/json"
                : "application/x-www-form-urlencoded",
              "content-length": Buffer.byteLength(body),
            }),
          },
        },
        (response) => {
          let text = "";
          response.setEncoding("utf8");
          response.on("data", (chunk) => (text += chunk));
          response.on("error", reject);
          response.on("end", () => {
            storeCookies(jar, response.headers["set-cookie"]);
            resolve({ status: response.statusCode, body: text });
          });
        },
      );
      outgoing.on("timeout", () =>
        outgoing.destroy(new Error(`${path} did not answer.`)),
      );
      outgoing.on("error", reject);
      outgoing.end(body);
    });
  };
  const expectStatus = async (path, status, settings) => {
    const answer = await https(path, settings);
    if (!dryRun && answer.status !== status)
      throw new Error(`${path} answered ${answer.status}, not ${status}.`);
    return answer;
  };

  // Calls the orchestrator from inside its container, as the web console does.
  const callScript = `
    const [path, method, body] = process.argv.slice(1);
    const secret = require("node:fs").readFileSync("/app/secrets/rebroid-shared-secret", "utf8").trim();
    fetch("http://127.0.0.1:4100" + path, {
      method,
      body: body || undefined,
      headers: { "x-orchestrator-secret": secret, "content-type": "application/json" },
      signal: AbortSignal.timeout(30000),
    }).then(async (answer) => {
      if (!answer.ok) throw new Error(path + " answered " + answer.status);
      console.log(await answer.text());
    }).catch((error) => { console.error(error.message); process.exit(1); });`
    .replace(/\s+/g, " ")
    .trim();
  const orchestrator = (stack, path, method = "GET", body) => {
    const answer = compose(
      stack,
      [
        "exec",
        "-T",
        "rebroid",
        "node",
        "-e",
        callScript,
        path,
        method,
        ...(body ? [JSON.stringify(body)] : []),
      ],
      { capture: true },
    );
    return dryRun ? {} : JSON.parse(answer);
  };

  const checkHealth = async (stack) => {
    await expectStatus("/edge-health", 200);
    await expectStatus("/login", 200);
    const ready = orchestrator(stack, "/health/ready");
    if (!dryRun && ready.ok !== true)
      throw new Error("The orchestrator is not ready.");
  };

  const signIn = async (password) => {
    const jar = new Map();
    await expectStatus("/api/auth/sign-in", 200, {
      method: "POST",
      jar,
      json: { username: "admin", password },
    });
    await expectStatus("/api/auth/session-status", 204, { jar });
    return jar;
  };

  // Releases up to v1.0.0 sign in through next-auth, and their sessions end with the upgrade.
  const signInToOldRelease = async (password) => {
    const jar = new Map();
    const { status, body } = await https("/api/auth/csrf", { jar });
    if (!dryRun && status !== 200)
      return { jar: await signIn(password), survives: true };
    await expectStatus("/api/auth/callback/credentials", 200, {
      method: "POST",
      jar,
      form: {
        csrfToken: dryRun ? "" : JSON.parse(body).csrfToken,
        username: "admin",
        password,
        json: "true",
      },
    });
    await expectStatus("/api/auth/session-status", 204, { jar });
    return { jar, survives: false };
  };

  const checkSettings = (stack) => {
    const lost = lostSettings(orchestrator(stack, "/api/v1/settings"));
    if (!dryRun && lost.length > 0)
      throw new Error(`These settings were lost: ${lost.join(", ")}.`);
  };

  let stacks = [];
  const removeStacks = () => {
    // The old file too, for a volume or network only that release had.
    for (const stack of stacks.toReversed()) {
      compose(stack, ["down", "--volumes", "--remove-orphans"], {
        allowFailure: true,
      });
    }
    rmSync(directory, { recursive: true, force: true });
  };
  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.on(signal, () => {
      removeStacks();
      process.exit(130);
    });
  }

  try {
    const newStack = stackOf(
      "new",
      "latest",
      readFileSync(join(root, "deploy/compose.yaml"), "utf8"),
    );

    refuseExistingStack();
    const oldStack = candidates
      .map((tag) =>
        stackOf(`old-${tag}`, tag, git("show", `${tag}:deploy/compose.yaml`)),
      )
      .find((stack) => {
        const pulled = compose(stack, ["pull", ...stack.services], {
          allowFailure: true,
        });
        if (pulled === null)
          console.log(`The images of ${stack.tag} could not be pulled.`);
        return pulled !== null;
      });
    if (!oldStack)
      throw new Error(`No images to upgrade from: ${candidates.join(", ")}.`);

    console.log(`\nStarting ${oldStack.tag}.`);
    stacks = [oldStack];
    start(oldStack);
    await checkHealth(oldStack);
    // The entrypoint's generated password. Captured, so it is not printed.
    const password = compose(
      oldStack,
      ["exec", "-T", "rebroid", "cat", "/app/web-data/initial-admin-password"],
      { capture: true },
    ).trim();
    if (!dryRun && !password)
      throw new Error("The first start left no generated password.");
    const session = await signInToOldRelease(password);
    orchestrator(oldStack, "/api/v1/settings", "PATCH", changedSettings);
    checkSettings(oldStack);
    compose(oldStack, ["stop"]);

    console.log("\nStarting the images built from this checkout.");
    stacks = [oldStack, newStack];
    start(newStack);
    await checkHealth(newStack);
    await expectStatus(
      "/api/auth/session-status",
      session.survives ? 204 : 401,
      { jar: session.jar },
    );
    await signIn(password);
    checkSettings(newStack);
    console.log(
      dryRun
        ? "\nDry run: nothing was run."
        : `\nThe upgrade from ${oldStack.tag} works.`,
    );
  } catch (error) {
    const current = stacks.at(-1);
    if (current) {
      compose(current, ["ps", "--all"], { allowFailure: true });
      compose(current, ["logs", "--no-color", "--tail", "200"], {
        allowFailure: true,
      });
    }
    throw error;
  } finally {
    removeStacks();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    await main();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

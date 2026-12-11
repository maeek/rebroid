import { spawnSync } from "node:child_process";

// CONTAINER_ENGINE names the engine binary (docker, podman or a path).
// CONTAINER_ENGINE_BIN and PODMAN_BIN are deprecated spellings.
export const resolveContainerEngine = (environment = process.env) => {
  const configured =
    environment.CONTAINER_ENGINE ||
    environment.CONTAINER_ENGINE_BIN ||
    environment.PODMAN_BIN;
  if (configured) return configured;
  const docker = spawnSync("docker", ["--version"], { stdio: "ignore" });
  return docker.error?.code === "ENOENT" ? "podman" : "docker";
};

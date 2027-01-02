import { chmodSync, mkdirSync, rmSync } from "node:fs";
import { dirname } from "node:path";
import { RelayTargets } from "@rebroid/core/relay/targets";
import { createStreamRelayConfig } from "./config";
import { createLog } from "./log";
import { createStreamRelayServer } from "./server";

const { version, logLevel, socketPath, workspaceSubnets, getSecret } =
  createStreamRelayConfig();
const log = createLog(logLevel);
const server = createStreamRelayServer({
  version,
  getSecret,
  targets: new RelayTargets(workspaceSubnets),
  log,
});

mkdirSync(dirname(socketPath), { recursive: true });
rmSync(socketPath, { force: true });
server.listen(socketPath, () => {
  chmodSync(socketPath, 0o660);
  log.info("Started.", { version });
});

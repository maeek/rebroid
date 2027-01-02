import { chmodSync, mkdirSync, rmSync } from "node:fs";
import { dirname } from "node:path";
import { createFirewallAgentConfig } from "./config";
import { detectAdapter } from "./firewall";
import {
  FirewallPolicyCommands,
  keepRestoringPolicies,
  keepRoutingInPlace,
} from "./policy-commands";
import { FirewallPolicyStore } from "./policy-store";
import { createFirewallAgentServer } from "./server";
import { log } from "./log";

const config = createFirewallAgentConfig();
const { socketPath, statePath, adapter } = config;
const getSecret = () => config.getSecret();
const store = new FirewallPolicyStore(statePath);
const recovery = keepRestoringPolicies(
  () =>
    FirewallPolicyCommands.restore(store, () =>
      detectAdapter(adapter, undefined, config.namespace()),
    ),
  {
    onFailure: (error, retryInMs) =>
      log.error(
        `${error instanceof Error ? error.message : "Firewall backend is unavailable."} Retrying in ${Math.round(retryInMs / 1000)} s.`,
      ),
  },
);

keepRoutingInPlace(recovery, {
  onRestored: () =>
    log.warn(
      "Policy routing for egress gateways had changed and was restored.",
    ),
  onFailure: (error) =>
    log.error("Could not check policy routing.", { err: error }),
});

const server = createFirewallAgentServer({ getSecret, recovery });

mkdirSync(dirname(socketPath), { recursive: true });
rmSync(socketPath, { force: true });
server.listen(socketPath, () => chmodSync(socketPath, 0o660));

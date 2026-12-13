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

const { socketPath, statePath, getSecret, adapter } =
  createFirewallAgentConfig();
const store = new FirewallPolicyStore(statePath);
const recovery = keepRestoringPolicies(
  () => FirewallPolicyCommands.restore(store, () => detectAdapter(adapter)),
  {
    onFailure: (error, retryInMs) =>
      console.error(
        `[firewall-agent] ${error instanceof Error ? error.message : "Firewall backend is unavailable."} Retrying in ${Math.round(retryInMs / 1000)} s.`,
      ),
  },
);

keepRoutingInPlace(recovery, {
  onRestored: () =>
    console.warn(
      "[firewall-agent] Policy routing for egress gateways had changed and was restored.",
    ),
  onFailure: (error) =>
    console.error(
      `[firewall-agent] Could not check policy routing: ${error instanceof Error ? error.message : String(error)}`,
    ),
});

const server = createFirewallAgentServer({ getSecret, recovery });

mkdirSync(dirname(socketPath), { recursive: true });
rmSync(socketPath, { force: true });
server.listen(socketPath, () => chmodSync(socketPath, 0o660));

import { chmodSync, mkdirSync, rmSync } from "node:fs";
import { dirname } from "node:path";
import { createFirewallAgentConfig } from "./config";
import { detectAdapter } from "./firewall";
import {
  FirewallPolicyCommands,
  keepRestoringPolicies,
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

const server = createFirewallAgentServer({ getSecret, recovery });

mkdirSync(dirname(socketPath), { recursive: true });
rmSync(socketPath, { force: true });
server.listen(socketPath, () => chmodSync(socketPath, 0o660));

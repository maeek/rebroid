import {
  isExternalAdbTcpEndpoint,
  type ExternalWirelessPairing,
  type ExternalWirelessPairingResult,
} from "@rebroid/core/android/android-device";

function findService(list: string, type: string, name: string, host?: string) {
  const endpoints = new Set<string>();
  for (const line of list.split("\n")) {
    const [instance, service, endpoint] = line.trim().split(/\s+/);
    if (
      instance === name &&
      service?.replace(/\.$/, "") === type &&
      endpoint &&
      isExternalAdbTcpEndpoint(endpoint) &&
      (!host || endpoint.split(":")[0] === host)
    )
      endpoints.add(endpoint);
  }
  if (endpoints.size === 1) return endpoints.values().next().value;
}

export async function pairWirelessDevice(
  input: ExternalWirelessPairing,
  blocked: (endpoint: string) => "not_allowed" | "network_blocked" | undefined,
  services: () => Promise<string>,
  pair: (
    endpoint: string,
    password: string,
    authorize: () => void,
  ) => Promise<string>,
): Promise<ExternalWirelessPairingResult> {
  let endpoint: string;
  if (input.method === "qr") {
    const list = await services().catch(() => {
      // Reported to the caller as discovery_unavailable.
      return undefined;
    });
    if (list === undefined) return { status: "discovery_unavailable" };
    const discovered = findService(
      list,
      "_adb-tls-pairing._tcp",
      input.service,
    );
    if (!discovered) return { status: "waiting" };
    endpoint = discovered;
  } else {
    endpoint = input.endpoint;
  }
  const denied = blocked(endpoint);
  if (denied) return { status: denied, pairingEndpoint: endpoint };

  const reply = await pair(endpoint, input.password, () => {
    if (blocked(endpoint))
      throw new Error("Pairing destination is no longer approved.");
  }).catch(() => "");
  const prefix = `Successfully paired to ${endpoint} [guid=`;
  if (!reply.startsWith(prefix) || !reply.trimEnd().endsWith("]"))
    return { status: "failed" };
  const guid = reply.trimEnd().slice(prefix.length, -1);
  const list = await services().catch(() => "");
  const connectionEndpoint = findService(
    list,
    "_adb-tls-connect._tcp",
    guid,
    endpoint.split(":")[0],
  );
  return { status: "paired", pairingEndpoint: endpoint, connectionEndpoint };
}

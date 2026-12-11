import {
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  ServiceUnavailableException,
  type OnModuleDestroy,
} from "@nestjs/common";
import {
  type ExternalWirelessPairing,
  type ExternalWirelessPairingResult,
  isExternalAdbTcpEndpoint,
  type ExternalDeviceTransport,
  type ExternalAdbTcpCheckStatus,
} from "@rebroid/core/android/android-device";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { isProtectedBrokerAddress } from "./broker-network";
import { networkInterfaces } from "node:os";
import { settleInBackground } from "../shared/fault-isolation";
import { SidecarConfigService } from "../shared/sidecar-config.service";
import { SidecarFeatureService } from "../shared/sidecar-feature.service";
import { parseAdbInventory, type AdbTransport } from "./adb-inventory";
import { requestAdb } from "./adb-server-socket";
import { ExternalAdbDaemon, type AdbDaemon } from "./external-adb-daemon";
import { openTcpAttachmentRelay } from "./tcp-attachment-relay";
import { pairWirelessDevice } from "./wireless-pairing";
import { checkTcpPort } from "./tcp-port-check";
import {
  observationWindowMs,
  offlineConnection,
  verificationWindowMs,
  type Attempt,
} from "./external-adb-attempt";
import { ExternalAdbAttemptRegistry } from "./external-adb-attempt-registry";
import {
  ExternalAdbVerifier,
  type VerificationProof,
} from "./external-adb-verifier";
import { matchAttemptInventory } from "./external-adb-inventory-match";

const maximumAttempts = 64;
const maximumTcpChecks = 8;

interface Candidate {
  selector: string;
  expires: number;
}

@Injectable()
export class ExternalAdbAttachments implements OnModuleDestroy {
  private readonly logger = new Logger(ExternalAdbAttachments.name);
  private readonly candidates = new Map<string, Candidate>();
  private readonly attempts = new ExternalAdbAttemptRegistry();
  private readonly tcpChecks = new Map<
    string,
    Promise<ExternalAdbTcpCheckStatus>
  >();
  private pairing = false;
  private observing = false;
  private readonly timer = setInterval(() => {
    if (!this.observing && this.attempts.size)
      settleInBackground("External ADB attempt observation", this.observe());
  }, 1000).unref();

  private readonly verifier = new ExternalAdbVerifier(
    this.attempts,
    {
      read: (daemon) => this.inventory(daemon),
      apply: (row, inventory) => this.applyInventory(row, inventory),
    },
    this.logger,
  );

  constructor(
    private readonly config: SidecarConfigService,
    private readonly daemon: ExternalAdbDaemon,
    private readonly features: SidecarFeatureService,
  ) {}

  assertEnabled() {
    if (!this.features.isExternalAdbEnabled() || !this.config.hasSharedSecret) {
      throw new ForbiddenException("External ADB is disabled.");
    }
  }

  async listCandidates() {
    this.assertEnabled();
    const daemon = await this.daemon.open();
    const inventory = await this.inventory(daemon);
    const rows = inventory
      .filter((row) => this.eligibleUsb(row))
      .slice(0, maximumAttempts);
    this.expireTokens();
    const expires = Date.now() + 60_000;
    return rows.map((row) => {
      const candidateId = randomUUID();
      const label =
        row.model?.replaceAll("_", " ") ?? `USB port ${row.usbPath}`;
      this.candidates.set(candidateId, {
        selector: this.selector(row),
        expires,
      });
      if (this.candidates.size > 256) {
        const oldest = this.candidates.keys().next().value;
        if (oldest) this.candidates.delete(oldest);
      }
      return { candidateId, label, state: row.state };
    });
  }

  resolveCandidate(id: string) {
    this.assertEnabled();
    const candidate = this.candidates.get(id);
    if (!candidate || candidate.expires <= Date.now())
      throw new ConflictException("USB selection expired.");
    return { selector: candidate.selector };
  }

  async pairWireless(
    input: ExternalWirelessPairing,
  ): Promise<ExternalWirelessPairingResult> {
    this.assertEnabled();
    if (this.pairing) return { status: "busy" };
    this.pairing = true;
    try {
      const daemon = await this.daemon.open();
      return await pairWirelessDevice(
        input,
        (endpoint) => {
          this.assertEnabled();
          return this.tcpBlockReason(endpoint);
        },
        () => requestAdb(daemon.socket, ["host:mdns:services"], "length"),
        (endpoint, password, authorize) =>
          this.daemon.pair(endpoint, password, authorize),
      );
    } finally {
      this.pairing = false;
    }
  }

  async checkTcpEndpoint(
    endpoint: string,
  ): Promise<{ status: ExternalAdbTcpCheckStatus }> {
    this.assertEnabled();
    const blocked = this.tcpBlockReason(endpoint);
    if (blocked) return { status: blocked };

    const existing = this.tcpChecks.get(endpoint);
    if (existing) return { status: await existing };
    if (this.tcpChecks.size >= maximumTcpChecks) {
      throw new ServiceUnavailableException(
        "The broker is busy checking connections.",
      );
    }
    const [host, port] = endpoint.split(":");
    const check = checkTcpPort(host, Number(port));
    this.tcpChecks.set(endpoint, check);
    try {
      return { status: await check };
    } finally {
      this.tcpChecks.delete(endpoint);
    }
  }

  async connect(
    deviceId: string,
    attemptId: string,
    transport: ExternalDeviceTransport,
    selector: string,
  ) {
    this.assertEnabled();
    this.expireTokens();
    if (this.attempts.getRetired(attemptId))
      throw new ConflictException("Connection attempt expired.");
    const prior = this.attempts.get(attemptId);
    if (prior) {
      if (
        prior.deviceId !== deviceId ||
        prior.selector !== selector ||
        prior.transport !== transport
      ) {
        throw new ConflictException("Connection attempt changed.");
      }
      return prior.connection;
    }
    const row = this.reserveAttempt(deviceId, attemptId, transport, selector);
    try {
      await this.attachTransport(row);
    } catch {
      this.attempts.lose(row, "transport_unavailable");
    }
    return row.connection;
  }

  private reserveAttempt(
    deviceId: string,
    attemptId: string,
    transport: ExternalDeviceTransport,
    selector: string,
  ) {
    if (
      this.attempts.size >= maximumAttempts ||
      this.attempts.isReserved(deviceId, selector, transport)
    )
      throw new ConflictException(
        "External ADB attachment is already reserved.",
      );
    if (transport === "tcp" && this.tcpBlockReason(selector)) {
      throw new ForbiddenException(
        "TCP endpoint is outside the configured device list.",
      );
    }

    const row: Attempt = {
      deviceId,
      transport,
      selector,
      expires: Date.now() + verificationWindowMs,
      monitorBy: Date.now() + observationWindowMs,
      challenge: randomBytes(16).toString("hex"),
      sawUnauthorized: false,
      connection: {
        state: "connecting",
        failure: null,
        attemptId,
        attachmentId: null,
        observedAt: new Date().toISOString(),
      },
    };
    this.attempts.add(attemptId, row);
    return row;
  }

  private async attachTransport(row: Attempt) {
    const daemon = await this.daemon.open();
    if (!this.attempts.current(row)) return;
    if (!this.isAttemptApproved(row)) {
      this.attempts.lose(row, "verification_required");
      return;
    }
    row.daemon = daemon;
    if (row.transport === "tcp") {
      const connected = await this.connectTcpRelay(row, daemon);
      if (!connected) return;
    }
    if (this.attempts.current(row))
      this.applyInventory(row, await this.inventory(daemon));
  }

  private async connectTcpRelay(row: Attempt, daemon: AdbDaemon) {
    const [host, port] = row.selector.split(":");
    const relay = await openTcpAttachmentRelay(
      host,
      Number(port),
      daemon.relayPorts,
      () => this.attempts.lose(row, "transport_unavailable"),
    );
    if (!this.attempts.current(row)) {
      relay.close();
      return false;
    }
    row.serial = relay.endpoint;
    row.stop = relay.stop;
    row.close = relay.close;
    await requestAdb(
      daemon.socket,
      [`host:connect:${relay.endpoint}`],
      "length",
    );
    return true;
  }

  async inspect(deviceId: string, attemptId: string) {
    this.assertEnabled();
    const row = this.attempts.get(attemptId);
    if (row?.deviceId !== deviceId) {
      const retired = this.attempts.getRetired(attemptId);
      if (retired?.deviceId === deviceId) return retired.connection;
      return offlineConnection(attemptId, "transport_unavailable");
    }
    if (row.monitorBy <= Date.now())
      this.attempts.lose(row, "broker_unavailable");
    else if (row.daemon) {
      const inventory = await this.inventory(row.daemon).catch(() => null);
      if (inventory) this.applyInventory(row, inventory);
      else this.attempts.lose(row, "broker_unavailable");
      if (this.attempts.current(row))
        row.monitorBy = Date.now() + observationWindowMs;
    }
    return row.connection;
  }

  async instructions(deviceId: string, attemptId: string) {
    this.assertEnabled();
    const row = this.attempts.requireAttempt(deviceId, attemptId);
    return {
      challenge: row.transport === "tcp" ? row.challenge : null,
      fingerprint: await this.daemon.fingerprint().catch(() => null),
      androidPromptObserved: row.sawUnauthorized,
    };
  }

  async verify(
    deviceId: string,
    attemptId: string,
    proof: VerificationProof,
    code?: string,
    trustDigest?: string,
  ) {
    this.assertEnabled();
    return this.verifier.verify(deviceId, attemptId, proof, code, trustDigest);
  }

  /** Writes a new device-held secret for a verified attachment and returns its digest. */
  async trust(deviceId: string, attemptId: string) {
    this.assertEnabled();
    return this.verifier.trust(deviceId, attemptId);
  }

  /** Removes the device-held secret while the device is still attached. */
  async untrust(deviceId: string, attemptId: string) {
    this.assertEnabled();
    return this.verifier.untrust(deviceId, attemptId);
  }

  requireVerified(attachmentId: string, deviceId?: string) {
    this.assertEnabled();
    const row = this.attempts.getVerified(attachmentId);
    if (
      row &&
      (!this.isAttemptApproved(row) ||
        !row.daemon?.alive ||
        Math.min(row.expires, row.monitorBy) <= Date.now())
    ) {
      this.attempts.lose(row, "transport_unavailable");
    }
    if (
      !row?.client ||
      !row.transportId ||
      !row.retirement ||
      row.retirement.signal.aborted ||
      (deviceId !== undefined && deviceId !== row.deviceId)
    ) {
      throw new ConflictException("Verified device attachment is unavailable.");
    }
    return {
      port: row.client.port,
      transportId: row.transportId,
      socket: row.daemon!.socket,
      signal: row.retirement.signal,
      desktopMode: row.connection.desktopMode,
      virtualDisplays:
        row.connection.virtualDisplays === true ||
        row.connection.desktopMode !== undefined,
    };
  }

  hasAttachment(attachmentId: string) {
    return this.attempts.hasVerified(attachmentId);
  }

  onVerified(listener: (id: string) => void) {
    return this.attempts.onVerified(listener);
  }

  onRetired(listener: (id: string) => void) {
    return this.attempts.onRetired(listener);
  }

  async detach(deviceId: string, attemptId: string) {
    // Retirement still works when enrollment is disabled.
    if (!this.config.hasSharedSecret) throw new ForbiddenException();
    const row = this.attempts.get(attemptId);
    if (row && row.deviceId !== deviceId)
      throw new ConflictException("Connection attempt changed.");
    this.expireTokens();
    if (row) this.attempts.lose(row, "transport_unavailable");
    const retired = this.attempts.getRetired(attemptId);
    if (retired && retired.deviceId !== deviceId)
      throw new ConflictException("Connection attempt changed.");
    if (!retired)
      this.attempts.rememberRetired(
        deviceId,
        attemptId,
        "transport_unavailable",
      );
    await retired?.cleanup;
    return { detached: true as const };
  }

  private async observe() {
    this.observing = true;
    try {
      const rows = this.attempts.values();
      if (!this.features.isExternalAdbEnabled()) {
        for (const row of rows)
          this.attempts.lose(row, "verification_required");
        return;
      }
      for (const row of rows) {
        if (!this.isAttemptApproved(row))
          this.attempts.lose(row, "verification_required");
      }
      await this.observeDaemons(rows);
      for (const row of rows) {
        if (!this.attempts.current(row)) continue;
        if (row.monitorBy <= Date.now())
          this.attempts.lose(row, "broker_unavailable");
        else if (row.expires <= Date.now())
          this.attempts.lose(row, "attempt_expired");
      }
    } finally {
      this.observing = false;
    }
  }

  private async observeDaemons(rows: Attempt[]) {
    const daemons = new Set(
      rows.flatMap((row) => (row.daemon ? [row.daemon] : [])),
    );
    for (const daemon of daemons) {
      const result = await this.inventory(daemon).catch(() => null);
      for (const row of rows) {
        if (row.daemon !== daemon || !this.attempts.current(row)) continue;
        if (result) this.applyInventory(row, result);
        else this.attempts.lose(row, "broker_unavailable");
      }
    }
  }

  private applyInventory(row: Attempt, inventory: AdbTransport[]) {
    if (!this.attempts.current(row)) return;
    const failure =
      this.admissionFailure(row) ??
      matchAttemptInventory(row, inventory, {
        selectsUsb: (target) =>
          this.eligibleUsb(target) && this.selector(target) === row.selector,
        claimedByOther: (transportId) =>
          this.attempts.claimedByOther(row, transportId),
      });
    if (failure) this.attempts.lose(row, failure);
  }

  private admissionFailure(row: Attempt) {
    if (!this.isAttemptApproved(row)) return "verification_required";
    if (!row.daemon?.alive) return "broker_unavailable";
    if (row.monitorBy <= Date.now()) return "broker_unavailable";
    if (row.expires <= Date.now()) return "attempt_expired";
    return undefined;
  }

  private inventory(daemon: AdbDaemon) {
    if (!daemon.alive) return Promise.reject(new Error("ADB server exited."));
    return requestAdb(daemon.socket, ["host:devices-l"], "length").then(
      parseAdbInventory,
    );
  }

  private isAttemptApproved(row: Attempt) {
    return row.transport !== "tcp" || !this.tcpBlockReason(row.selector);
  }

  private tcpBlockReason(selector: string) {
    if (
      !isExternalAdbTcpEndpoint(selector) ||
      !this.features.isExternalTcpApproved(selector)
    )
      return "not_allowed";

    if (
      isProtectedBrokerAddress(
        selector.split(":")[0],
        networkInterfaces(),
        this.config.externalAdbDeviceInterface,
      )
    )
      return "network_blocked";
  }

  private eligibleUsb(row: AdbTransport) {
    return (
      !!row.usbPath &&
      this.config.externalAdbUsbPorts.has(row.usbPath) &&
      /^[\w.-]{1,128}$/.test(row.serial)
    );
  }

  private selector(row: AdbTransport) {
    return createHmac("sha256", this.config.sharedSecret)
      .update(`${row.usbPath}\0${row.serial}`)
      .digest("hex");
  }

  private expireTokens() {
    this.attempts.expireRetired();
    for (const [id, candidate] of this.candidates)
      if (candidate.expires <= Date.now()) this.candidates.delete(id);
  }

  onModuleDestroy() {
    clearInterval(this.timer);
    for (const row of this.attempts.values())
      this.attempts.lose(row, "broker_unavailable");
  }
}

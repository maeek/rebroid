# Health contributions for optional backends

Status: resolved
Type: task
Blocked by: none

Spec: ../spec.md (Platform contribution ports: health).

Add a contribution port to orchestrator diagnostics. A contribution has a key, a probe with a deadline, freshness rules (reuse `SummaryProbe`) and a feature flag. A contribution may report several entries under its key, such as one per host.

- **Where results appear.** Under their key in `services`, only while the flag is on.
- **Overall status.** Results never affect the top-level `ok` or the existing booleans that gate device pages.
- **Failures.** A probe that throws or times out shows as offline with a safe message.
- **Contract.** Update the health DTO and OpenAPI for the open-ended map. Existing keys stay exactly as they are.
- **Existing probes.** Docker, runtime, display, firewall and OCR stay where they are.

Prior art: `OrchestratorDiagnosticsService` and its spec.

Done when: A test contribution appears in the full and summary readings, never flips `ok`, and disappears when its flag is off. The existing diagnostics specs pass unchanged. `pnpm check` and `pnpm openapi:check` pass.

## Answer

Added a health contribution port: `HealthContribution` (key, feature flag, probe with deadline, freshness, safe unavailable message) registered through `HealthContributionRegistry` from `HealthContributionsModule`. Diagnostics reads enabled contributions, caches summary samples with `SummaryProbe`, and publishes `services[key]` as a map of entry id to health (several entries per key, e.g. one per host). Throws and timeouts become an offline entry with a fixed safe message. Contributions never change `ok` or the existing booleans; existing keys and the five probes are unchanged. DTO/OpenAPI updated for the open-ended map. Decision: result shape is a map even for single-entry contributions; the registry rejects keys that collide with built-ins. Deviation: none.

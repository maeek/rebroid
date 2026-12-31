import { describe, it, expect } from 'vitest';
import { DeviceAgentRunState } from './automation-device-agent-run-state';

const screen = (snapshotId: string) =>
  ({
    plannerText: `snapshotId=${snapshotId}`,
    observation: { snapshotId, summary: `Screen ${snapshotId}.` },
  }) as never;

describe('DeviceAgentRunState completion evidence', () => {
  it('accepts only what was observed after the last screen action', () => {
    const state = new DeviceAgentRunState({} as never, screen('initial'));
    expect([...state.completionEvidenceIds]).toEqual(['snapshot:initial']);

    state.beginAction();
    const read = state.recordAction(
      'android.getSetting',
      { kind: 'typed-result', summary: 'Wi-Fi is on.' },
      false,
    );
    expect([...state.completionEvidenceIds]).toEqual([
      'snapshot:initial',
      read.id,
    ]);

    state.beginAction();
    state.recordAction(
      'android.tap',
      { kind: 'action', summary: 'Tapped Wi-Fi.' },
      false,
    );
    expect([...state.completionEvidenceIds]).toEqual([]);
    expect(state.controllerEvidence()).not.toContainEqual(
      expect.stringContaining('snapshot:initial'),
    );

    state.beginAction();
    state.recordAction(
      'android.tap',
      { kind: 'action', summary: 'Tapped Wi-Fi.', snapshotId: 'after' },
      false,
      screen('after'),
    );
    expect([...state.completionEvidenceIds]).toEqual(['snapshot:after']);
    expect(state.controllerEvidence()).toContain(
      '- Observed screen [evidence=snapshot:after]',
    );
  });
});

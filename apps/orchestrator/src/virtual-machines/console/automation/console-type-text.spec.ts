import { planTyping } from './console-type-text';

const codes = (events: { code: string; down: boolean }[]) =>
  events.map((event) => `${event.down ? '+' : '-'}${event.code}`).join(' ');

describe('typing plan', () => {
  it('types what the layout has keys for, with Shift held around its key', () => {
    const plan = planTyping('aB', 'us');

    expect(plan.pasted).toEqual([]);
    expect(plan.steps).toHaveLength(1);
    const [step] = plan.steps;
    expect(step.kind === 'keys' && codes(step.events)).toBe(
      '+KeyA -KeyA +ShiftLeft +KeyB -KeyB -ShiftLeft',
    );
  });

  it('holds AltGr for the characters that need it', () => {
    const plan = planTyping('@', 'de');
    const [step] = plan.steps;

    expect(step.kind === 'keys' && codes(step.events)).toBe(
      '+AltRight +KeyQ -KeyQ -AltRight',
    );
  });

  it('types a dead-key character as the dead key and then its base key', () => {
    const [step] = planTyping('ê', 'fr').steps;

    expect(step.kind === 'keys' && codes(step.events)).toBe(
      '+BracketLeft -BracketLeft +KeyE -KeyE',
    );
  });

  it('pastes the run no key produces, between the keys around it', () => {
    const plan = planTyping('a€€b', 'us');

    expect(plan.pasted).toEqual(['€']);
    expect(plan.steps.map((step) => step.kind)).toEqual([
      'keys',
      'paste',
      'keys',
    ]);
    expect(plan.steps[1]).toEqual({ kind: 'paste', text: '€€' });
  });

  it('starts and ends with a paste when the text does', () => {
    const plan = planTyping('€a€', 'us');

    expect(plan.steps.map((step) => step.kind)).toEqual([
      'paste',
      'keys',
      'paste',
    ]);
  });

  it('lists each pasted character once, in order of first appearance', () => {
    expect(planTyping('€ä€é', 'us').pasted).toEqual(['€', 'ä', 'é']);
  });

  it('plans nothing for an empty text', () => {
    expect(planTyping('', 'us')).toEqual({ steps: [], pasted: [] });
  });
});

import { it, expect } from 'vitest';
import { WorkspaceSizeRequests } from './workspace-size-requests';

const held = { width: 1920, height: 1080 };
const settings = (values: object) =>
  Buffer.from(`SETTINGS,${JSON.stringify(values)}`);
const page = {
  displayId: 'primary',
  initialClientWidth: 1280,
  initialClientHeight: 720,
  manual_resolution: false,
  scaling_dpi: 96,
  framerate: 30,
};
const settled = `SETTINGS,${JSON.stringify({
  displayId: 'primary',
  initialClientWidth: 1920,
  initialClientHeight: 1080,
  framerate: 30,
  manual_resolution: false,
})}`;

const setup = () => {
  const requests = new WorkspaceSizeRequests();
  const pass = (message: string | Buffer, size: typeof held | null = held) =>
    requests.pass(Buffer.from(message as string), size);
  return { requests, pass };
};

it('changes nothing while the screen is free', () => {
  const { requests, pass } = setup();
  for (const message of ['r,800x600,primary', 's,120', settings(page)])
    expect(pass(message, null)).toEqual(Buffer.from(message as string));
  expect(requests.takeWithheld()).toEqual([]);
});

it('keeps the last size and density for later, and passes the rest on', () => {
  const { requests, pass } = setup();
  expect(pass('r,800x600,primary')).toBeNull();
  expect(pass('r,900x700,primary')).toBeNull();
  expect(pass('s,120')).toBeNull();
  expect(pass('REQUEST_KEYFRAME')).toEqual(Buffer.from('REQUEST_KEYFRAME'));
  expect(requests.takeWithheld()).toEqual(['s,120', 'r,900x700,primary']);
  expect(requests.takeWithheld()).toEqual([]);
});

it('gives a page that opens during a hold the size of the screen, and its own later', () => {
  const { requests, pass } = setup();
  expect(pass(settings(page))).toBe(settled);
  expect(requests.takeWithheld()).toEqual(['s,96', 'r,1280x720,primary']);
});

it('does not take the old window size of later settings for a wish', () => {
  const { requests, pass } = setup();
  pass(settings(page), null);
  expect(pass(settings({ ...page, scaling_dpi: undefined }))).toBe(settled);
  expect(requests.takeWithheld()).toEqual([]);
});

it('keeps a size that the person chose', () => {
  const { requests, pass } = setup();
  pass(settings(page), null);
  const chosen = {
    ...page,
    manual_resolution: true,
    manual_width: 1024,
    manual_height: 768,
    force_aligned_resolution: true,
  };
  expect(pass(settings(chosen))).toBe(settled);
  expect(requests.takeWithheld()).toEqual(['s,96', 'r,1024x768,primary']);
});

it.each(['SETTINGS,{', 'SETTINGS,[]', `SETTINGS,"${'a'.repeat(70_000)}"`])(
  'drops settings it cannot read',
  (message) => {
    expect(setup().pass(message)).toBeNull();
  },
);

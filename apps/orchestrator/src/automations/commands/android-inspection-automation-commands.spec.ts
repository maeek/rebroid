import { beforeAll, describe, expect, it, vi } from 'vitest';
import sharp from 'sharp';
import {
  connectedPorts,
  managedPorts,
} from '../../android-apps/testing/android-ports';
import { createAndroidActivityAutomationCommands } from './android-activity-automation-commands';
import { createAndroidInspectionAutomationCommands } from './android-inspection-automation-commands';

const commandOf = (uses: string) =>
  [
    ...createAndroidInspectionAutomationCommands(),
    ...createAndroidActivityAutomationCommands(),
  ].find((command) => command.uses === uses)!;

describe('the elements of an Android screen', () => {
  let dataUrl: string;
  beforeAll(async () => {
    const png = await sharp({
      create: { width: 1000, height: 2000, channels: 3, background: '#000' },
    })
      .png()
      .toBuffer();
    dataUrl = `data:image/png;base64,${png.toString('base64')}`;
  });

  const read = (nodes: string) =>
    commandOf('screen.readUi').execute(
      {},
      connectedPorts(
        { id: 'phone', attachmentId: 'attachment' },
        {
          adb: {
            screenshot: async () => ({ dataUrl }),
            dumpUi: async () => ({
              status: 'available',
              xml: `<hierarchy rotation="0">${nodes}</hierarchy>`,
            }),
          },
        },
      ),
    );

  it('says what each is and where, without layouts and passwords', async () => {
    const { data } = await read(
      `<node class="android.widget.FrameLayout" bounds="[0,0][1000,2000]">
         <node text="Sign in" resource-id="app:id/go" class="android.widget.Button" clickable="true" enabled="false" bounds="[100,200][300,400]" />
         <node text="hunter2" content-desc="Password" class="android.widget.EditText" clickable="true" focused="true" password="true" bounds="[0,1000][1000,1200]" />
         <node class="android.widget.CheckBox" checkable="true" clickable="true" bounds="[0,1900][100,2100]" />
       </node>`,
    );
    expect(data).toEqual({
      elementCount: 3,
      truncated: false,
      elements: [
        {
          text: 'Sign in',
          resourceId: 'app:id/go',
          className: 'android.widget.Button',
          ...{ x: 0.2, y: 0.15, width: 0.2, height: 0.1 },
          ...{ clickable: true, enabled: false },
        },
        {
          description: 'Password',
          className: 'android.widget.EditText',
          ...{ x: 0.5, y: 0.55, width: 1, height: 0.1 },
          ...{ clickable: true, enabled: true, focused: true, password: true },
        },
        {
          className: 'android.widget.CheckBox',
          ...{ x: 0.05, y: 0.975, width: 0.1, height: 0.05 },
          ...{ clickable: true, enabled: true, checked: false },
        },
      ],
    });
  });

  it('says when it leaves elements out', async () => {
    const { summary, data } = await read(
      '<node text="Row" bounds="[0,0][10,10]" />'.repeat(301),
    );
    expect(summary).toBe('Read the first 300 of 301 elements.');
    expect(data).toMatchObject({ elementCount: 301, truncated: true });
    expect(data?.elements).toHaveLength(300);
  });
});

describe('steps that build a command of Android', () => {
  it.each([
    ['android.readLog', { packageName: "com.example'; reboot; '" }],
    ['android.readLog', { lines: 2_001 }],
    ['android.openLink', { url: 'file:///sdcard/a.html' }],
    ['android.openLink', { url: 'https://example.com', packageName: 'a b' }],
    [
      'android.launchActivity',
      { packageName: 'com.example', activity: 'Main; reboot' },
    ],
    [
      'android.launchActivity',
      {
        packageName: 'com.example',
        activity: '.Main',
        extras: { '-n x': 'y' },
      },
    ],
  ])('%s refuses %j', (uses, input) => {
    expect(commandOf(uses).schema.safeParse(input).success).toBe(false);
  });

  it('fails when Android cannot open a link, and says why', async () => {
    const shell = vi.fn().mockResolvedValue({
      exitCode: 0,
      stdout: 'Error: Activity not started, unable to resolve Intent { }',
      stderr: '',
    });
    const command = commandOf('android.openLink');
    await expect(
      command.execute(
        command.schema.parse({ url: ' myapp://page ' }),
        managedPorts({ id: 'app_1' }, { adb: { shell } }),
      ),
    ).resolves.toMatchObject({
      outcome: 'failed',
      data: { opened: false, reason: expect.stringContaining('unable') },
    });
    expect(shell.mock.calls[0][1]).toBe(
      "am start -a android.intent.action.VIEW -d 'myapp://page'",
    );
  });
});

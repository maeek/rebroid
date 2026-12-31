import { describe, it, expect } from 'vitest';
import { AutomationVisionFusionService } from './automation-vision-fusion.service';
import { createDetection, type VisionDetection } from './vision-observation';
import type { AutomationVisionCapture } from './automation-vision-capture.service';
import type { AutomationVisionScreenState } from './automation-vision.types';

const capturedAt = '2026-07-10T00:00:00.000Z';
const hierarchy = [
  '<hierarchy rotation="0">',
  '<node class="android.widget.FrameLayout" bounds="[0,0][100,200]">',
  '<node text="Wi-Fi" class="android.widget.TextView" bounds="[10,20][60,40]"/>',
  '<node content-desc="Settings" class="android.widget.ImageButton" bounds="[70,20][90,40]"/>',
  '</node>',
  '</hierarchy>',
].join('');
// UI pixel bounds above, normalised against the 100x200 AI image.
const wifiBounds = { left: 0.1, top: 0.1, width: 0.5, height: 0.1 };

const ocrDetection = (
  text: string,
  bounds: VisionDetection['bounds'],
  confidence = 0.8,
) =>
  createDetection({
    id: `ocr-${text}`,
    label: text,
    text,
    confidence,
    bounds,
    source: 'ocr',
  });

const capture = ({
  ui = { status: 'available', xml: hierarchy },
  ocr = [],
}: {
  ui?: AutomationVisionCapture['ui'];
  ocr?: VisionDetection[];
} = {}): AutomationVisionCapture => ({
  screenshot: {
    mimeType: 'image/png',
    dataUrl: 'data:image/png;base64,AAAA',
    capturedAt,
  },
  aiImage: {
    // Not a data URL, so marking returns the image unchanged without sharp.
    dataUrl: 'unrendered',
    mimeType: 'image/jpeg',
    capturedAt,
    optimized: true,
    originalBytes: 4,
    bytes: 4,
    width: 100,
    height: 200,
    renderedWidth: 100,
    renderedHeight: 200,
  },
  ui,
  ocr: { status: 'available', detections: ocr },
});

const screenState = (
  overrides: Partial<AutomationVisionScreenState> = {},
): AutomationVisionScreenState => ({
  screenKind: 'app_screen',
  confidence: 0.9,
  visibleText: [],
  controls: [],
  evidence: [],
  uncertainty: [],
  summary: 'An app screen.',
  ...overrides,
});

describe('AutomationVisionFusionService', () => {
  const service = new AutomationVisionFusionService();

  it('fuses a complete UI hierarchy into sorted detections and UI XML metadata', async () => {
    const ocr = [
      ocrDetection('Battery', { left: 0, top: 0.9, width: 0.2, height: 0.05 }),
    ];
    const observation = await service.fuse(capture({ ocr }), {
      summary: 'Fallback summary',
    });

    expect(observation).toMatchObject({
      snapshotId: `screen-${capturedAt}`,
      markedScreenshotId: `som-${capturedAt}`,
      summary: 'Fallback summary',
      image: {
        width: 100,
        height: 200,
        mimeType: 'image/png',
        source: 'screenshot',
      },
      uiXml: {
        status: 'available',
        nodeCount: 3,
        rawNodeCount: 3,
        detectionCount: 3,
        bytes: Buffer.byteLength(hierarchy),
        truncated: false,
      },
    });
    expect(observation.detections.map(({ label }) => label)).toEqual([
      'Wi-Fi',
      'Settings',
      'android.widget.FrameLayout',
    ]);
    expect(observation.lookupDetections?.map(({ source }) => source)).toEqual([
      'ui-xml',
      'ui-xml',
      'ui-xml',
      'ocr',
    ]);
    expect(observation).not.toHaveProperty('screenState');
    expect(observation).not.toHaveProperty('reconciliation');
    expect(observation.markedImage).toBe(observation.aiImage);
  });

  it.each([
    [
      'a failed dump',
      { status: 'failed', error: 'uiautomator crashed' } as const,
      'uiautomator crashed',
    ],
    [
      'an incomplete hierarchy',
      {
        status: 'available',
        xml: '<hierarchy rotation="0"><node text="Wi-Fi" bounds="[0,0][10,10]">',
      } as const,
      undefined,
    ],
  ])('treats %s as failed UI evidence', async (_name, ui, error) => {
    const ocr = [ocrDetection('Wi-Fi', wifiBounds)];
    const input = capture({
      ui: { ...ui, diagnostics: { rawNodeCount: 7 } },
      ocr,
    });

    const observation = await service.fuse(input, {});

    expect(observation.uiXml).toEqual({
      bytes: 0,
      detectionCount: 0,
      diagnostics: { rawNodeCount: 7 },
      error,
      nodeCount: 0,
      rawNodeCount: 7,
      status: 'failed',
      truncated: false,
    });
    expect(observation.detections).toEqual([]);
    expect(observation.candidates.map(({ source }) => source)).toEqual(['ocr']);
    expect(service.lookupDetections(input)).toEqual(ocr);
  });

  it('reports an empty but complete hierarchy as empty', async () => {
    const observation = await service.fuse(
      capture({
        ui: { status: 'available', xml: '<hierarchy rotation="0"/>' },
      }),
      {},
    );

    expect(observation.uiXml).toMatchObject({
      status: 'empty',
      nodeCount: 0,
      detectionCount: 0,
    });
  });

  it('merges overlapping candidates with the same label into the most confident one', async () => {
    const observation = await service.fuse(
      capture({
        ocr: [
          ocrDetection(' wi-fi ', wifiBounds),
          ocrDetection('Wi-Fi', {
            left: 0.1,
            top: 0.8,
            width: 0.5,
            height: 0.1,
          }),
        ],
      }),
      {
        screenState: screenState({
          controls: [
            { label: 'WI-FI', bounds: { ...wifiBounds, width: 0.48 } },
            { label: 'Wi-Fi' },
          ],
        }),
      },
    );

    const wifi = observation.candidates.filter(
      ({ label }) => label.trim().toLowerCase() === 'wi-fi',
    );
    expect(wifi).toHaveLength(3);
    expect(wifi.find(({ source }) => source === 'ui-xml')).toMatchObject({
      evidence: [
        'text=Wi-Fi',
        'text= wi-fi ',
        'also-detected-by=ocr',
        'also-detected-by=vision-model',
      ],
    });
    // The distant OCR line and the unbounded vision control stay separate.
    expect(
      wifi
        .filter(({ source }) => source !== 'ui-xml')
        .map(({ source, bounds }) => [source, bounds?.top]),
    ).toEqual(
      expect.arrayContaining([
        ['ocr', 0.8],
        ['vision-model', undefined],
      ]),
    );
  });

  it('ranks settings access and goal-relevant candidates first', async () => {
    const input = capture({
      ocr: [
        ocrDetection(
          'Bluetooth',
          { left: 0, top: 0.5, width: 0.3, height: 0.05 },
          0.5,
        ),
      ],
    });

    const withoutGoal = await service.fuse(input, {});
    const withGoal = await service.fuse(
      input,
      {},
      { goal: 'Toggle bluetooth' },
    );

    expect(withoutGoal.candidates.map(({ id }) => id)).toEqual([
      'ui-2',
      'ui-1',
      'ui-3',
      'ocr-1',
    ]);
    expect(withGoal.candidates.map(({ id }) => id)).toEqual([
      'ui-2',
      'ui-1',
      'ocr-1',
      'ui-3',
    ]);
  });

  it('caps detections at 80 and candidates at 30', async () => {
    const nodes = Array.from(
      { length: 90 },
      (_, index) =>
        `<node text="Item ${index}" bounds="[0,${index * 2}][100,${index * 2 + 2}]"/>`,
    ).join('');
    const observation = await service.fuse(
      capture({
        ui: {
          status: 'available',
          xml: `<hierarchy rotation="0">${nodes}</hierarchy>`,
        },
      }),
      {},
    );

    expect(observation.uiXml).toMatchObject({ detectionCount: 90 });
    expect(observation.detections).toHaveLength(80);
    expect(observation.lookupDetections).toHaveLength(90);
    expect(observation.candidates).toHaveLength(30);
  });

  it('corrects a Settings claim contradicted by quick-settings landmarks', async () => {
    const uncertainty = Array.from({ length: 12 }, (_, index) => `u${index}`);
    const observation = await service.fuse(
      capture({
        ocr: [
          ocrDetection('Bluetooth', {
            left: 0,
            top: 0.5,
            width: 0.3,
            height: 0.05,
          }),
          ocrDetection('Airplane mode', {
            left: 0,
            top: 0.6,
            width: 0.3,
            height: 0.05,
          }),
        ],
      }),
      {
        summary: 'Model summary',
        visionSummaryError: 'Vision model was slow.',
        screenState: screenState({
          screenKind: 'settings_app',
          confidence: 0.9,
          summary: 'The Settings app.',
          uncertainty,
        }),
      },
    );

    expect(observation.summary).toBe('The Settings app.');
    expect(observation.visionSummaryError).toBe('Vision model was slow.');
    expect(observation.screenState).toMatchObject({
      screenKind: 'quick_settings',
      confidence: 0.45,
      rawScreenKind: 'settings_app',
      correctionReason: expect.stringContaining('bluetooth'),
    });
    expect(observation.screenState?.uncertainty).toHaveLength(12);
    expect(observation.screenState?.uncertainty[0]).toMatch(
      /^Vision said Settings app, but quick-settings landmarks/,
    );
    expect(observation.screenState?.uncertainty[11]).toBe('u10');
    expect(observation.reconciliation).toEqual({
      rawScreenKind: 'settings_app',
      rawConfidence: 0.9,
      visionReliable: false,
      contradictionReason: observation.screenState?.uncertainty[0],
    });
  });

  it('keeps a reliable vision hypothesis without correction or contradiction', async () => {
    const observation = await service.fuse(capture(), {
      screenState: screenState({ uncertainty: ['maybe a dialog'] }),
    });

    expect(observation.screenState).toMatchObject({
      screenKind: 'app_screen',
      confidence: 0.9,
      rawScreenKind: 'app_screen',
      uncertainty: ['maybe a dialog'],
    });
    expect(observation.screenState).not.toHaveProperty('correctionReason');
    expect(observation.reconciliation).toEqual({
      rawScreenKind: 'app_screen',
      rawConfidence: 0.9,
      visionReliable: true,
    });
  });
});

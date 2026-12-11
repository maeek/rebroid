import { OcrSidecarService } from './ocr-sidecar.service';
import type { OcrServiceSettings } from '../settings/contracts/settings-ports';

const dataUrl = 'data:image/png;base64,cGl4ZWxz';
const baseSettings: OcrServiceSettings = {
  endpoint: 'http://ocr.test',
  timeoutMs: 1000,
  language: 'en',
  minConfidence: 0.4,
  maxImageDimension: 1600,
};

const createService = ({
  enabled = true,
  read = async (): Promise<OcrServiceSettings> => baseSettings,
}: {
  enabled?: boolean;
  read?: () => Promise<OcrServiceSettings>;
} = {}) =>
  new OcrSidecarService(
    { readOcrServiceSettings: read } as never,
    { isEnabled: () => enabled } as never,
  );

const waitForAbort = (_url: unknown, init?: RequestInit) =>
  new Promise<Response>((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () =>
      reject(init.signal?.reason as Error),
    );
  });

afterEach(() => jest.restoreAllMocks());

describe('OcrSidecarService.readiness', () => {
  it('reports disabled and unconfigured states without contacting the sidecar', async () => {
    const fetch = jest.spyOn(globalThis, 'fetch');

    await expect(
      createService({ enabled: false }).readiness(),
    ).resolves.toEqual({ status: 'disabled' });
    await expect(
      createService({
        read: async () => ({ ...baseSettings, endpoint: null }),
      }).readiness(),
    ).resolves.toMatchObject({
      status: 'unavailable',
      message: 'OCR is enabled but no endpoint is configured.',
    });
    await expect(
      createService({
        read: () => Promise.reject(new Error('database is locked')),
      }).readiness(),
    ).resolves.toEqual({
      status: 'unavailable',
      message: 'OCR settings could not be loaded.',
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('reports a ready sidecar serving the configured language as healthy', async () => {
    const fetch = jest.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({
        ready: true,
        language: 'en',
        engine: 'paddle',
        message: 'warm',
      }),
    );

    const readiness = await createService().readiness();

    expect(fetch).toHaveBeenCalledWith('http://ocr.test/health', {
      signal: expect.any(AbortSignal),
    });
    expect(readiness).toEqual({
      status: 'healthy',
      message: 'OCR sidecar is reachable.',
      settings: baseSettings,
      response: { ready: true, language: 'en', engine: 'paddle' },
    });
  });

  it('prefers the language mismatch over the sidecar message', async () => {
    jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(
        Response.json({ ready: false, language: 'pl', message: 'warming' }),
      );

    await expect(createService().readiness()).resolves.toMatchObject({
      status: 'unhealthy',
      message: 'OCR expects en, but the sidecar serves pl.',
    });
  });

  it('uses the sidecar message, then a default, when it is not ready', async () => {
    jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        Response.json({ ready: false, language: 'en', message: 'warming' }),
      )
      .mockResolvedValueOnce(
        Response.json({ ready: true, language: 'en' }, { status: 503 }),
      );
    const service = createService();

    await expect(service.readiness()).resolves.toMatchObject({
      status: 'unhealthy',
      message: 'warming',
    });
    await expect(service.readiness()).resolves.toMatchObject({
      status: 'unhealthy',
      message: 'OCR sidecar is reachable but not ready.',
    });
  });

  it('classifies transport, oversized and malformed readiness responses', async () => {
    jest
      .spyOn(globalThis, 'fetch')
      .mockRejectedValueOnce(new TypeError('fetch failed'))
      .mockResolvedValueOnce(new Response('x'.repeat(16 * 1024 + 1)))
      .mockResolvedValueOnce(new Response('not json'));
    const service = createService();

    await expect(service.readiness()).resolves.toMatchObject({
      status: 'offline',
      message: 'The OCR response could not be read.',
    });
    await expect(service.readiness()).resolves.toMatchObject({
      status: 'unhealthy',
      message: 'OCR sidecar response exceeded the size limit.',
    });
    await expect(service.readiness()).resolves.toMatchObject({
      status: 'unhealthy',
      message: 'OCR sidecar returned an invalid readiness response.',
    });
  });

  it('reports a timed out readiness probe as offline', async () => {
    jest.spyOn(globalThis, 'fetch').mockImplementation(waitForAbort);

    await expect(
      createService({
        read: async () => ({ ...baseSettings, timeoutMs: 10 }),
      }).readiness(),
    ).resolves.toMatchObject({
      status: 'offline',
      message: 'OCR request timed out.',
    });
  });
});

describe('OcrSidecarService.recognize', () => {
  it('returns disabled or a failure without sending the screenshot when OCR is not configured', async () => {
    const fetch = jest.spyOn(globalThis, 'fetch');

    await expect(
      createService({ enabled: false }).recognize(dataUrl),
    ).resolves.toEqual({ status: 'disabled' });
    await expect(
      createService({
        read: async () => ({ ...baseSettings, endpoint: '' }),
      }).recognize(dataUrl),
    ).resolves.toEqual({
      status: 'failed',
      error: 'OCR is enabled but no endpoint is configured.',
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('fails fast when the caller deadline has already passed', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(5_000);
    const fetch = jest.spyOn(globalThis, 'fetch');

    await expect(
      createService().recognize(dataUrl, undefined, 5_000),
    ).resolves.toEqual({ status: 'failed', error: 'OCR request timed out.' });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('throws when the caller has already aborted', async () => {
    const fetch = jest.spyOn(globalThis, 'fetch');
    const controller = new AbortController();
    controller.abort(new Error('run canceled'));

    await expect(
      createService().recognize(dataUrl, controller.signal),
    ).rejects.toThrow('run canceled');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('returns validated detections with the sidecar image size in the trace', async () => {
    const payload = {
      status: 'available',
      language: 'en',
      detections: [
        {
          text: 'Wi-Fi',
          bounds: { left: 0.1, top: 0.2, width: 0.3, height: 0.1 },
        },
      ],
      image: { width: 720, height: 1280 },
    };
    jest.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json(payload));

    const result = await createService().recognize(dataUrl);

    expect(result).toMatchObject({
      status: 'available',
      value: { language: 'en', detections: payload.detections },
      trace: {
        httpStatus: 200,
        code: null,
        canceled: false,
        image: { width: 720, height: 1280 },
        parameters: { language: 'en', timeoutMs: 1000 },
      },
    });
  });

  it('ignores an invalid image size without failing recognition', async () => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({
        status: 'available',
        language: 'en',
        detections: [],
        image: { width: 0, height: 1280 },
      }),
    );

    await expect(createService().recognize(dataUrl)).resolves.toMatchObject({
      status: 'available',
      trace: { image: null },
    });
  });

  it.each([
    { status: 'available', language: 'de', detections: [] },
    { status: 'available', language: 'en', detections: [{ text: 'x' }] },
    'not json',
  ])('rejects an invalid recognition response %j', async (body) => {
    jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(
        typeof body === 'string' ? new Response(body) : Response.json(body),
      );

    await expect(createService().recognize(dataUrl)).resolves.toMatchObject({
      status: 'failed',
      error: 'OCR sidecar returned an invalid response.',
      trace: { code: 'ocr_invalid_response' },
    });
  });

  it('maps sidecar error codes and redacts attempt errors', async () => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json(
        {
          detail: {
            code: 'ocr_busy',
            attempts: [
              { mode: 'gray', status: 'failed', error: '/models/secret.onnx' },
              { mode: 42 },
            ],
          },
        },
        { status: 503 },
      ),
    );

    const result = await createService().recognize(dataUrl);

    expect(result).toEqual({
      status: 'failed',
      error: 'OCR inference capacity is busy.',
      attempts: [{ mode: 'gray', status: 'failed', error: 'OCR pass failed.' }],
      trace: expect.objectContaining({ httpStatus: 503, code: 'ocr_busy' }),
    });
    expect(JSON.stringify(result)).not.toContain('secret');
  });

  it('falls back to the HTTP status for an unrecognised error body', async () => {
    jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response('upstream exploded', { status: 500 }));

    await expect(createService().recognize(dataUrl)).resolves.toMatchObject({
      status: 'failed',
      error: 'OCR sidecar returned HTTP 500.',
      attempts: [],
      trace: { code: null },
    });
  });

  it('rejects a recognition response over the size limit', async () => {
    jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response('x'.repeat(2 * 1024 * 1024 + 1)));

    await expect(createService().recognize(dataUrl)).resolves.toMatchObject({
      status: 'failed',
      error: 'OCR sidecar response exceeded the size limit.',
      trace: { code: 'ocr_response_too_large', canceled: false },
    });
  });

  it('distinguishes a request timeout from a caller cancellation', async () => {
    jest.spyOn(globalThis, 'fetch').mockImplementation(waitForAbort);

    await expect(
      createService({
        read: async () => ({ ...baseSettings, timeoutMs: 10 }),
      }).recognize(dataUrl),
    ).resolves.toMatchObject({
      status: 'failed',
      error: 'OCR request timed out.',
      trace: { code: 'ocr_timeout', canceled: false },
    });

    const controller = new AbortController();
    const pending = createService().recognize(dataUrl, controller.signal);
    await new Promise((resolve) => setImmediate(resolve));
    controller.abort();

    await expect(pending).resolves.toMatchObject({
      status: 'failed',
      error: 'The OCR request was canceled.',
      trace: { code: null, canceled: true },
    });
  });
});

import { describe, it, expect } from 'vitest';
import { uploadedApkSchema } from '@rebroid/core/contracts/apks';
import type { UploadedApk } from '../entities/uploaded-apk.entity';
import { presentUploadedApk } from './uploaded-apk-response.dto';

const upload: UploadedApk = {
  id: '6c0f3cb4-3c43-4b4f-9a43-58e0ad7b4f10',
  ownerUserId: 'admin',
  isShared: false,
  originalName: 'calendar.apk',
  sha256: 'ab'.repeat(32),
  sizeBytes: 74311257,
  filePath: '/app/uploads/apks/calendar.apk',
  extractedIconDataUrl: null,
  displayName: 'Calendar',
  packageName: 'com.example.calendar',
  googlePlayServicesVerdict: 'required',
  googlePlayServicesEvidenceJson: '["manifest_gms_version","retired_code"]',
  googlePlayServicesAnalysisVersion: 1,
  createdAt: new Date('2026-05-16T20:39:29.000Z'),
  updatedAt: new Date('2026-05-16T20:39:31.000Z'),
};

describe('presentUploadedApk', () => {
  it('answers the upload with its times as ISO text and without its file path', () => {
    const answer = presentUploadedApk(upload);
    expect(answer).toEqual({
      id: '6c0f3cb4-3c43-4b4f-9a43-58e0ad7b4f10',
      ownerUserId: 'admin',
      isShared: false,
      originalName: 'calendar.apk',
      sha256: 'ab'.repeat(32),
      sizeBytes: 74311257,
      extractedIconDataUrl: null,
      displayName: 'Calendar',
      packageName: 'com.example.calendar',
      googlePlayServices: {
        verdict: 'required',
        evidence: ['manifest_gms_version'],
        analysisVersion: 1,
      },
      createdAt: '2026-05-16T20:39:29.000Z',
      updatedAt: '2026-05-16T20:39:31.000Z',
    });
    expect(uploadedApkSchema.parse(answer)).toEqual(answer);
  });
});

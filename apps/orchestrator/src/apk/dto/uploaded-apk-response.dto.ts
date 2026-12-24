import type { UploadedApk as UploadedApkAnswer } from '@rebroid/core/contracts/apks';
import type { UploadedApk } from '../entities/uploaded-apk.entity';
import { readGooglePlayServicesEvidence } from '../utils/google-play-services-evidence';

export const presentUploadedApk = (upload: UploadedApk): UploadedApkAnswer => ({
  id: upload.id,
  ownerUserId: upload.ownerUserId,
  isShared: upload.isShared,
  originalName: upload.originalName,
  sha256: upload.sha256,
  sizeBytes: upload.sizeBytes,
  extractedIconDataUrl: upload.extractedIconDataUrl,
  displayName: upload.displayName,
  packageName: upload.packageName,
  googlePlayServices: {
    verdict: upload.googlePlayServicesVerdict,
    evidence: readGooglePlayServicesEvidence(
      upload.googlePlayServicesEvidenceJson,
    ),
    analysisVersion: upload.googlePlayServicesAnalysisVersion,
  },
  createdAt: upload.createdAt.toISOString(),
  updatedAt: upload.updatedAt.toISOString(),
});

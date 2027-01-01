import {
  ConflictException,
  Inject,
  Injectable,
  PayloadTooLargeException,
} from '@nestjs/common';
import {
  ANDROID_APPS_APK_REFERENCES,
  type AndroidAppsApkReferencesPort,
} from '../../android-apps/contracts/android-apps-apk-references.port';
import {
  type MultipartUploadRequest,
  consumeSingleFileUpload,
} from '../../common/http-upload';
import { SettingsService } from '../../settings/settings.service';
import {
  availableToApkOwner,
  type ApkCatalogPort,
  type UploadedApkReference,
} from '../contracts/apk-catalog.port';
import type { UploadedApk } from '../entities/uploaded-apk.entity';
import { UploadedApksRepository } from '../persistence/uploaded-apks.repository';
import { apkGooglePlayServicesAnalysisVersion } from '../types/google-play-services-analysis';
import { readGooglePlayServicesEvidence } from '../utils/google-play-services-evidence';
import { ApkIconExtractorService } from './apk-icon-extractor.service';
import { ApkGooglePlayServicesAnalyzerService } from './apk-google-play-services-analyzer.service';
import { ApkStorageService } from './apk-storage.service';
import {
  ApkBlockPolicyService,
  isAndroidPackageName,
} from './apk-block-policy.service';
import { errorBody } from '../../common/errors/error-body';
import {
  HOST_DISK,
  type HostDiskPort,
} from '../../host-disk/contracts/host-disk.port';
import {
  INSTANCE_ADMISSION,
  type InstanceAdmissionPort,
} from '../../instance-admission/contracts/instance-admission.port';

type PolicyInput = Pick<UploadedApk, 'filePath' | 'sha256' | 'packageName'>;
type UploadDestination = { ownerUserId: string | null; isShared: boolean };

@Injectable()
export class ApkCatalogService implements ApkCatalogPort {
  constructor(
    private readonly uploadedApks: UploadedApksRepository,
    @Inject(ANDROID_APPS_APK_REFERENCES)
    private readonly applicationReferences: AndroidAppsApkReferencesPort,
    private readonly settings: SettingsService,
    private readonly storage: ApkStorageService,
    private readonly iconExtractor: ApkIconExtractorService,
    private readonly googlePlayServicesAnalyzer: ApkGooglePlayServicesAnalyzerService,
    private readonly policy: ApkBlockPolicyService,
    @Inject(INSTANCE_ADMISSION)
    private readonly admission: InstanceAdmissionPort,
    @Inject(HOST_DISK) private readonly disk: HostDiskPort,
  ) {}

  displayLabels(ids: string[]) {
    return this.uploadedApks.displayLabels(ids);
  }

  upload(request: MultipartUploadRequest, ownerUserId?: string | null) {
    return this.receiveUpload(request, {
      ownerUserId: ownerUserId?.trim() || null,
      isShared: false,
    });
  }

  uploadShared(request: MultipartUploadRequest) {
    return this.receiveUpload(request, { ownerUserId: null, isShared: true });
  }

  private receiveUpload(
    request: MultipartUploadRequest,
    destination: UploadDestination,
  ) {
    return this.admission.admit('upload', async () => {
      await this.disk.assertRoom();
      return this.persistUpload(request, destination);
    });
  }

  private async persistUpload(
    request: MultipartUploadRequest,
    destination: UploadDestination,
  ) {
    const maxBytes = await this.settings.getMaxApkUploadBytes();
    return consumeSingleFileUpload({
      request,
      fieldName: 'apk',
      maxBytes,
      missingError: () => new ConflictException('An APK file is required.'),
      limitError: () =>
        new PayloadTooLargeException(
          `APK exceeds configured upload limit of ${maxBytes / 1024 / 1024} MB.`,
        ),
      canceledError: () => new ConflictException('APK upload was cancelled.'),
      consume: (stream, originalName, limitExceeded) =>
        this.storage.withPersistedApk(stream, maxBytes, async (stored) => {
          if (limitExceeded()) {
            await this.storage.removeSharedFileIfUnreferenced(stored);
            throw new PayloadTooLargeException(
              `APK exceeds configured upload limit of ${maxBytes / 1024 / 1024} MB.`,
            );
          }
          return this.saveUploadedApk(
            stored,
            originalName || `${stored.sha256}.apk`,
            destination,
          ).catch(async (error) => {
            await this.storage.removeSharedFileIfUnreferenced(stored);
            throw error;
          });
        }),
    });
  }

  /**
   * Deduplicates APK uploads by hash and owner after the stream is persisted.
   * Existing records may still get updated extracted metadata.
   */
  private async saveUploadedApk(
    stored: { filePath: string; sha256: string; sizeBytes: number },
    originalName: string,
    destination: UploadDestination,
  ) {
    const { filePath, sha256, sizeBytes } = stored;
    await this.policy.assertFileAllowed(sha256);
    const [metadata, googlePlayServices] = await Promise.all([
      this.iconExtractor.extractMetadataFromFile(filePath),
      this.googlePlayServicesAnalyzer.analyze(filePath),
    ]);
    if (destination.isShared && !isAndroidPackageName(metadata.packageName)) {
      throw new ConflictException(
        errorBody(
          'apk_package_unavailable',
          'A shared APK must have an identifiable Android package.',
        ),
      );
    }
    await this.policy.assertAllowed(sha256, metadata.packageName, () =>
      this.iconExtractor.extractPackageNameFromFile(filePath),
    );
    const existing = destination.isShared
      ? await this.uploadedApks.findSharedBySha256(sha256)
      : await this.uploadedApks.findBySha256ForOwner(
          sha256,
          destination.ownerUserId,
        );
    if (existing) {
      if (
        (metadata.extractedIconDataUrl &&
          metadata.extractedIconDataUrl !== existing.extractedIconDataUrl) ||
        (metadata.displayName &&
          metadata.displayName !== existing.displayName) ||
        (metadata.packageName &&
          metadata.packageName !== existing.packageName) ||
        googlePlayServices.verdict !== existing.googlePlayServicesVerdict ||
        googlePlayServices.analysisVersion !==
          existing.googlePlayServicesAnalysisVersion ||
        JSON.stringify(googlePlayServices.evidence) !==
          existing.googlePlayServicesEvidenceJson
      ) {
        existing.extractedIconDataUrl =
          metadata.extractedIconDataUrl ?? existing.extractedIconDataUrl;
        existing.displayName = metadata.displayName ?? existing.displayName;
        existing.packageName = metadata.packageName ?? existing.packageName;
        existing.googlePlayServicesVerdict = googlePlayServices.verdict;
        existing.googlePlayServicesEvidenceJson = JSON.stringify(
          googlePlayServices.evidence,
        );
        existing.googlePlayServicesAnalysisVersion =
          googlePlayServices.analysisVersion;
        await this.uploadedApks.save(existing);
      }
      return existing;
    }

    const uploaded = this.uploadedApks.create({
      ...destination,
      originalName,
      sha256,
      sizeBytes,
      filePath,
      ...metadata,
      googlePlayServicesVerdict: googlePlayServices.verdict,
      googlePlayServicesEvidenceJson: JSON.stringify(
        googlePlayServices.evidence,
      ),
      googlePlayServicesAnalysisVersion: googlePlayServices.analysisVersion,
    });

    return this.uploadedApks.save(uploaded);
  }

  async findBySha256(sha256: string, ownerUserId?: string | null) {
    return this.storage.withHash(sha256, async () => {
      const upload = await this.uploadedApks.findBySha256ForOwner(
        sha256,
        ownerUserId,
      );
      if (
        !upload ||
        !isAndroidPackageName(upload.packageName) ||
        upload.googlePlayServicesAnalysisVersion !==
          apkGooglePlayServicesAnalysisVersion ||
        upload.sizeBytes > (await this.settings.getMaxApkUploadBytes())
      ) {
        return null;
      }

      if (
        upload.googlePlayServicesVerdict === 'unknown' &&
        !readGooglePlayServicesEvidence(
          upload.googlePlayServicesEvidenceJson,
        ).includes('dex_scan_limit_exceeded')
      ) {
        return null;
      }

      const available = await this.availableUpload(upload);
      return available && (await this.storage.hasVerifiedApk(available))
        ? available
        : null;
    });
  }

  private async availableUpload<T extends PolicyInput>(upload: T) {
    try {
      await this.assertAllowed(upload);
      return upload;
    } catch (error) {
      if (error instanceof ConflictException) return null;
      throw error;
    }
  }

  async list(ownerUserId?: string) {
    const records = await this.uploadedApks.list(ownerUserId);
    if (!ownerUserId) return records;
    const available = await Promise.all(
      records.map((upload) => this.availableUpload(upload)),
    );
    return available.filter((upload) => upload !== null);
  }

  async listChoices(ownerUserId: string) {
    const rows = await this.uploadedApks.listChoiceCandidates(ownerUserId);
    const available = await Promise.all(
      rows.map(async (row) => {
        if (row.hasPackageRules) {
          if (isAndroidPackageName(row.packageName)) {
            if (row.packageBlocked) return null;
          } else if (!(await this.availableUpload(row))) {
            // A legacy name requires a manifest read and a live rule check.
            return null;
          }
        }
        const {
          id,
          displayName,
          originalName,
          packageName,
          sha256,
          sizeBytes,
          isShared,
          createdAt,
        } = row;
        return {
          id,
          displayName,
          originalName,
          packageName,
          sha256,
          sizeBytes,
          isShared: Boolean(isShared),
          createdAt,
        };
      }),
    );
    return available.filter((choice) => choice !== null);
  }

  /**
   * Loads an uploaded APK or throws when the id does not exist.
   */
  async get(id: string) {
    const upload = await this.find(id);
    await this.assertAllowed(upload);
    return upload;
  }

  async newestOf(packageName: string, ownerUserId: string | null) {
    const uploads = await this.uploadedApks.listOfPackage(
      packageName,
      ownerUserId,
    );
    for (const upload of uploads)
      if (await this.availableUpload(upload)) return upload;
    throw new ConflictException(
      `The library has no APK of ${packageName} that may be installed.`,
    );
  }

  async getForOwner(id: string, ownerUserId?: string) {
    const upload = await this.find(id);
    if (!ownerUserId || !availableToApkOwner(upload, ownerUserId)) {
      throw new ConflictException('This APK is unavailable.');
    }
    await this.assertAllowed(upload);
    return upload;
  }

  private assertAllowed(upload: PolicyInput) {
    return this.policy.assertAllowed(upload.sha256, upload.packageName, () =>
      this.iconExtractor.extractPackageNameFromFile(upload.filePath),
    );
  }

  async withReference<T>(
    id: string,
    operation: (upload: UploadedApkReference) => Promise<T>,
  ) {
    const upload = await this.find(id);
    return this.storage.withHash(upload.sha256, async () =>
      operation(await this.get(id)),
    );
  }

  private async find(id: string) {
    const uploaded = await this.uploadedApks.findById(id);
    if (!uploaded) {
      throw new ConflictException(`Uploaded APK "${id}" was not found.`);
    }

    return uploaded;
  }

  /**
   * Reuses the shared APK file while creating an owner-scoped upload record.
   * This lets admins fork an application without granting access to the
   * original owner's upload record.
   */
  async cloneForOwner(id: string, ownerUserId?: string | null) {
    const source = await this.get(id);
    return this.storage.withHash(source.sha256, () =>
      this.cloneStoredForOwner(id, ownerUserId),
    );
  }

  private async cloneStoredForOwner(id: string, ownerUserId?: string | null) {
    const source = await this.get(id);
    if (source.isShared) return source;
    const owner = ownerUserId?.trim() || null;
    const existing = await this.uploadedApks.findBySha256ForOwner(
      source.sha256,
      owner,
    );

    if (existing) {
      return existing;
    }

    const upload = this.uploadedApks.create({
      ownerUserId: owner,
      originalName: source.originalName,
      sha256: source.sha256,
      sizeBytes: source.sizeBytes,
      filePath: source.filePath,
      extractedIconDataUrl: source.extractedIconDataUrl,
      displayName: source.displayName,
      packageName: source.packageName,
      googlePlayServicesVerdict: source.googlePlayServicesVerdict,
      googlePlayServicesEvidenceJson: source.googlePlayServicesEvidenceJson,
      googlePlayServicesAnalysisVersion:
        source.googlePlayServicesAnalysisVersion,
    });

    return this.uploadedApks.save(upload);
  }

  /**
   * Deletes an upload record only when no application still references it.
   */
  async remove(id: string) {
    const uploaded = await this.find(id);
    return this.storage.withHash(uploaded.sha256, async () => {
      const current = await this.find(id);
      const inUseCount =
        await this.applicationReferences.countUsingUploadedApk(id);
      if (inUseCount > 0) {
        throw new ConflictException(
          'Uploaded APK is used by one or more Android applications.',
        );
      }
      const deleted = { ...current };
      await this.storage.removeCatalogRecords(deleted, () =>
        this.uploadedApks.remove(current),
      );
      return deleted;
    });
  }

  cleanupOrphanedFiles() {
    return this.storage.cleanupOrphanedFiles();
  }
}

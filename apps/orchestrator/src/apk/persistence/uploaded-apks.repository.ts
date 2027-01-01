import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Repository } from 'typeorm';
import { UploadedApk } from '../entities/uploaded-apk.entity';

const choiceColumns = [
  'id',
  'displayName',
  'originalName',
  'packageName',
  'sizeBytes',
  'sha256',
  'filePath',
  'isShared',
] as const;
type ChoiceCandidate = Pick<UploadedApk, (typeof choiceColumns)[number]> & {
  /** ISO 8601, because a raw query answers what the database keeps. */
  createdAt: string;
  packageBlocked: number;
  hasPackageRules: number;
};

@Injectable()
export class UploadedApksRepository {
  constructor(
    @InjectRepository(UploadedApk)
    private readonly uploadedApks: Repository<UploadedApk>,
  ) {}

  create(values: Partial<UploadedApk>) {
    return this.uploadedApks.create(values);
  }

  save(upload: UploadedApk) {
    return this.uploadedApks.save(upload);
  }

  remove(upload: UploadedApk) {
    return this.uploadedApks.remove(upload);
  }

  async displayLabels(ids: string[]) {
    const labels = new Map<string, string>();
    for (let offset = 0; offset < ids.length; offset += 500) {
      const rows = await this.uploadedApks.find({
        select: { id: true, displayName: true, originalName: true },
        where: { id: In(ids.slice(offset, offset + 500)) },
      });
      for (const row of rows)
        labels.set(row.id, row.displayName || row.originalName);
    }
    return labels;
  }

  findById(id: string) {
    return this.uploadedApks.findOneBy({ id });
  }

  findBySha256ForOwner(sha256: string, ownerUserId?: string | null) {
    const owner = ownerUserId?.trim() || null;
    return this.uploadedApks.findOneBy({
      sha256,
      ownerUserId: owner ?? IsNull(),
      isShared: false,
    });
  }

  findSharedBySha256(sha256: string) {
    return this.uploadedApks.findOneBy({ sha256, isShared: true });
  }

  list(ownerUserId?: string | null) {
    const owner = ownerUserId?.trim();
    return this.uploadedApks.find({
      where: owner ? { ownerUserId: owner } : {},
      order: { createdAt: 'DESC', id: 'ASC' },
    });
  }

  /** The newest first. */
  listOfPackage(packageName: string, ownerUserId: string | null) {
    return this.uploadedApks.find({
      where: [
        { packageName, isShared: true },
        { packageName, ownerUserId: ownerUserId ?? IsNull() },
      ],
      order: { createdAt: 'DESC', id: 'ASC' },
    });
  }

  /** The newest first. */
  listChoiceCandidates(ownerUserId: string) {
    return this.uploadedApks
      .createQueryBuilder('upload')
      .select(choiceColumns.map((field) => `upload.${field} AS ${field}`))
      .addSelect(
        "strftime('%Y-%m-%dT%H:%M:%fZ', upload.createdAt)",
        'createdAt',
      )
      .addSelect(
        "EXISTS (SELECT 1 FROM apk_block_rules WHERE scope = 'package' AND value = upload.packageName)",
        'packageBlocked',
      )
      .addSelect(
        "EXISTS (SELECT 1 FROM apk_block_rules WHERE scope = 'package')",
        'hasPackageRules',
      )
      .where('(upload.ownerUserId = :owner OR upload.isShared = 1)', {
        owner: ownerUserId.trim(),
      })
      .andWhere(
        "NOT EXISTS (SELECT 1 FROM apk_block_rules WHERE scope = 'sha256' AND value = upload.sha256)",
      )
      .orderBy('upload.createdAt', 'DESC')
      .addOrderBy('upload.id', 'ASC')
      .getRawMany<ChoiceCandidate>();
  }

  findBySha256(sha256: string) {
    return this.uploadedApks.find({
      select: { id: true, sizeBytes: true },
      where: { sha256 },
    });
  }

  listForLibrary() {
    return this.uploadedApks.find({
      select: {
        id: true,
        ownerUserId: true,
        isShared: true,
        sha256: true,
        originalName: true,
        displayName: true,
        packageName: true,
        sizeBytes: true,
        googlePlayServicesVerdict: true,
        googlePlayServicesEvidenceJson: true,
      },
      order: { createdAt: 'DESC', id: 'ASC' },
    });
  }

  removeBySha256(sha256: string) {
    return this.uploadedApks.delete({ sha256 });
  }

  countBySha256(sha256: string) {
    return this.uploadedApks.countBy({ sha256 });
  }

  /** One row per stored upload; uploads of the same content share one blob. */
  listStoredBlobs() {
    return this.uploadedApks.find({
      select: { sha256: true, sizeBytes: true },
      order: { sha256: 'ASC' },
    });
  }

  async referencedFileNames() {
    const uploads = await this.uploadedApks.find({ select: { sha256: true } });
    return new Set(uploads.map((upload) => `${upload.sha256}.apk`));
  }
}

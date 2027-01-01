export const APK_CATALOG = Symbol('APK_CATALOG');

export interface UploadedApkReference {
  id: string;
  ownerUserId: string | null;
  isShared: boolean;
  filePath: string;
  originalName: string;
}

export const availableToApkOwner = (
  apk: Pick<UploadedApkReference, 'ownerUserId' | 'isShared'>,
  ownerUserId: string | null,
) => apk.isShared || apk.ownerUserId === ownerUserId;

export interface ApkCatalogPort {
  displayLabels(ids: string[]): Promise<Map<string, string>>;
  get(id: string): Promise<UploadedApkReference>;
  /** The APK of a package that the account got last, among its own and the shared ones that no rule blocks. */
  newestOf(
    packageName: string,
    ownerUserId: string | null,
  ): Promise<UploadedApkReference>;
  withReference<T>(
    id: string,
    operation: (apk: UploadedApkReference) => Promise<T>,
  ): Promise<T>;
  cloneForOwner(
    id: string,
    ownerUserId?: string | null,
  ): Promise<UploadedApkReference>;
  cleanupOrphanedFiles(): Promise<number>;
}

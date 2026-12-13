export const APK_BACKUP_SOURCE = Symbol('APK_BACKUP_SOURCE');

/** A content-addressed APK file in the upload store. */
export interface StoredApkFile {
  sha256: string;
  sizeBytes: number;
  filePath: string;
}

/** The uploaded APK files a backup includes. */
export interface ApkBackupSourcePort {
  listStoredApks(): Promise<StoredApkFile[]>;
}

export const BUILD_FILE_BACKUP_SOURCE = Symbol('BUILD_FILE_BACKUP_SOURCE');

/** The directory below the uploads directory that holds the files. */
export const BUILD_FILES_DIRECTORY = 'image-build-context';

/** A file uploaded for image builds. */
export interface StoredBuildFile {
  sha256: string;
  sizeBytes: number;
  filePath: string;
}

/** The files uploaded for image builds that a backup includes. */
export interface BuildFileBackupSourcePort {
  listStoredBuildFiles(): Promise<StoredBuildFile[]>;
}

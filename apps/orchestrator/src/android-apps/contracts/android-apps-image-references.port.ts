export const ANDROID_APPS_IMAGE_REFERENCES = Symbol(
  'ANDROID_APPS_IMAGE_REFERENCES',
);

/** A device and the image reference its configuration runs, whether or not its container exists. */
export interface AndroidAppImageReference {
  id: string;
  name: string;
  containerImage: string;
}

export interface AndroidAppsImageReferencesPort {
  /** Every device's configured image, read from stored state in one query. */
  listContainerImageReferences(): Promise<AndroidAppImageReference[]>;
}

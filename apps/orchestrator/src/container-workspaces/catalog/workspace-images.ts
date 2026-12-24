export interface WorkspaceImage {
  id: string;
  /** A product name, so it is not translated. */
  name: string;
  repository: string;
  digest: string;
  /** The day the digest was chosen. A pinned image gets no fixes by itself. */
  pinnedOn: string;
  /** The Selkies version in the image. The client in the browser must be the same one. */
  selkiesVersion: string;
  defaults: { memoryMb: number; cpus: number };
}

/** The images Rebroid offers. An entry that a release changes applies at the next start of its workspaces. */
export const workspaceImages: readonly WorkspaceImage[] = [
  {
    id: 'browser',
    name: 'Chromium',
    repository: 'linuxserver/chromium',
    digest:
      'sha256:0f5eaa917f8fbe5cfbf828f7e3951668babf4d9995aa851020d9cbeda31e8bfb',
    pinnedOn: '2026-12-22',
    selkiesVersion: '2.3.1',
    defaults: { memoryMb: 2_048, cpus: 1 },
  },
  {
    id: 'desktop',
    name: 'Debian with Xfce',
    repository: 'linuxserver/webtop',
    digest:
      'sha256:d4b36ba29240d24191821d9a45adb44dbed7a6130df3c7a599b38c729adb07a5',
    pinnedOn: '2026-12-22',
    selkiesVersion: '2.3.1',
    defaults: { memoryMb: 4_096, cpus: 2 },
  },
];

export const findWorkspaceImage = (id: string) =>
  workspaceImages.find((image) => image.id === id);

/** The name the engine pulls and runs the image by. */
export const imageReference = ({ repository, digest }: WorkspaceImage) =>
  `${repository}@${digest}`;

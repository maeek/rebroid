import type {
  WorkspaceImageCategory,
  WorkspaceImageId,
} from '@rebroid/core/contracts/container-workspace-values';

/**
 * The Selkies version of the client that the console shows screens with.
 * `deploy/app/Dockerfile` has the same one.
 */
export const selkiesClientVersion = '2.3.1';

export interface WorkspaceImage {
  id: WorkspaceImageId;
  /** A product name, so it is not translated. */
  name: string;
  category: WorkspaceImageCategory;
  repository: string;
  /** The tag whose image was pinned. `check-workspace-images.mjs` compares the two. */
  tag: string;
  digest: string;
  /** The day the digest was chosen. A pinned image gets no fixes by itself. */
  pinnedOn: string;
  /** The Selkies version in the image. The client in the browser must be the same one. */
  selkiesVersion: string;
  /** What a first start downloads on amd64. */
  downloadMb: number;
  defaults: { memoryMb: number; cpus: number };
  /** Its keyring, which keeps the app's sign-ins, starts only with the right to lock memory. */
  locksMemory?: true;
  /** The variable whose words the image adds to the start of its app. */
  argumentsVariable?: string;
}

/** What a container is started from. */
export interface StartImage extends Pick<
  WorkspaceImage,
  'argumentsVariable' | 'locksMemory'
> {
  /** The name the engine pulls and runs the image by. */
  reference: string;
}

const app = { memoryMb: 2_048, cpus: 1 };
/** For whole desktops and for apps that work with large files. */
const large = { memoryMb: 4_096, cpus: 2 };

/**
 * The apps and desktops Rebroid offers, in the order the console shows them.
 * An image belongs here when linuxserver.io builds it on the Selkies version of
 * the web client, for amd64 and arm64, and it needs no more rights than
 * `workspaceContainerSpec` gives, apart from `locksMemory`. An entry that a release changes applies at
 * the next start of its workspaces. `node scripts/check-workspace-images.mjs
 * --write` pins the newest images.
 */
export const workspaceImages: readonly WorkspaceImage[] = [
  {
    id: 'firefox',
    name: 'Firefox',
    category: 'browsers',
    repository: 'linuxserver/firefox',
    tag: 'latest',
    digest:
      'sha256:f580b0b3ed725d1ecb46c700c30b1d85532a26a40f7bf2ba20f9c1fbf107525f',
    pinnedOn: '2026-12-24',
    selkiesVersion: '2.3.1',
    downloadMb: 686,
    defaults: app,
    argumentsVariable: 'FIREFOX_CLI',
  },
  {
    id: 'browser',
    name: 'Chromium',
    category: 'browsers',
    repository: 'linuxserver/chromium',
    tag: 'latest',
    digest:
      'sha256:0f5eaa917f8fbe5cfbf828f7e3951668babf4d9995aa851020d9cbeda31e8bfb',
    pinnedOn: '2026-12-22',
    selkiesVersion: '2.3.1',
    downloadMb: 725,
    defaults: app,
    argumentsVariable: 'CHROME_CLI',
  },
  {
    id: 'chrome',
    name: 'Chrome',
    category: 'browsers',
    repository: 'linuxserver/chrome',
    tag: 'latest',
    digest:
      'sha256:cb9065d8f1b9cb0f461af65cade09a0cea8ef135ff6529530521d2607a2e47d7',
    pinnedOn: '2026-12-24',
    selkiesVersion: '2.3.1',
    downloadMb: 753,
    defaults: app,
    argumentsVariable: 'CHROME_CLI',
  },
  {
    id: 'brave',
    name: 'Brave',
    category: 'browsers',
    repository: 'linuxserver/brave',
    tag: 'latest',
    digest:
      'sha256:3ef0af4e57fc37f36387820440f0694521cd495cf8d7fa8168b212e70e84ea59',
    pinnedOn: '2026-12-24',
    selkiesVersion: '2.3.1',
    downloadMb: 760,
    defaults: app,
    argumentsVariable: 'BRAVE_CLI',
  },
  {
    id: 'librewolf',
    name: 'LibreWolf',
    category: 'browsers',
    repository: 'linuxserver/librewolf',
    tag: 'latest',
    digest:
      'sha256:a9ebc2b93fb16d9748557347c6d70083d550f8346d397acf041d3e179645ace7',
    pinnedOn: '2026-12-24',
    selkiesVersion: '2.3.1',
    downloadMb: 690,
    defaults: app,
    argumentsVariable: 'LIBREWOLF_CLI',
  },
  {
    id: 'zen',
    name: 'Zen Browser',
    category: 'browsers',
    repository: 'linuxserver/zen',
    tag: 'latest',
    digest:
      'sha256:800e18be16c87a5f690e7f043ed3b188cc61389170189088416e386a09cceb36',
    pinnedOn: '2026-12-24',
    selkiesVersion: '2.3.1',
    downloadMb: 696,
    defaults: app,
  },
  {
    id: 'ungoogled-chromium',
    name: 'Ungoogled Chromium',
    category: 'browsers',
    repository: 'linuxserver/ungoogled-chromium',
    tag: 'latest',
    digest:
      'sha256:270b7d1edd44bfa57e0fa19875266c1c7bb2ee626007268f71a7f377aaf0c4b2',
    pinnedOn: '2026-12-24',
    selkiesVersion: '2.3.1',
    downloadMb: 832,
    defaults: app,
    argumentsVariable: 'CHROME_CLI',
  },
  {
    id: 'desktop',
    name: 'Debian Xfce',
    category: 'desktops',
    repository: 'linuxserver/webtop',
    tag: 'debian-xfce',
    digest:
      'sha256:d4b36ba29240d24191821d9a45adb44dbed7a6130df3c7a599b38c729adb07a5',
    pinnedOn: '2026-12-22',
    selkiesVersion: '2.3.1',
    downloadMb: 914,
    defaults: large,
  },
  {
    id: 'ubuntu-kde',
    name: 'Ubuntu KDE',
    category: 'desktops',
    repository: 'linuxserver/webtop',
    tag: 'ubuntu-kde',
    digest:
      'sha256:f7c0e2b2b44e75a63bf3779d9b72db6b5995bc8f555978c458e122778281f90d',
    pinnedOn: '2026-12-24',
    selkiesVersion: '2.3.1',
    downloadMb: 1484,
    defaults: large,
  },
  {
    id: 'ubuntu-mate',
    name: 'Ubuntu MATE',
    category: 'desktops',
    repository: 'linuxserver/webtop',
    tag: 'ubuntu-mate',
    digest:
      'sha256:2e12adda316537bb08ce58bf7da62710c231f436a06179c6aa7f85396d257955',
    pinnedOn: '2026-12-24',
    selkiesVersion: '2.3.1',
    downloadMb: 1111,
    defaults: large,
  },
  {
    id: 'fedora-xfce',
    name: 'Fedora Xfce',
    category: 'desktops',
    repository: 'linuxserver/webtop',
    tag: 'fedora-xfce',
    digest:
      'sha256:d5bfcaaf79bf774284f9401eab8049bb3c264fee51408f44681688394ad32085',
    pinnedOn: '2026-12-24',
    selkiesVersion: '2.3.1',
    downloadMb: 942,
    defaults: large,
  },
  {
    id: 'arch-xfce',
    name: 'Arch Xfce',
    category: 'desktops',
    repository: 'linuxserver/webtop',
    tag: 'arch-xfce',
    digest:
      'sha256:7925bd0ecba1ede664a69b34ca11dd7df04b7af1b4409cef2b387c1eba5576b0',
    pinnedOn: '2026-12-24',
    selkiesVersion: '2.3.1',
    downloadMb: 1304,
    defaults: large,
  },
  {
    id: 'alpine-xfce',
    name: 'Alpine Xfce',
    category: 'desktops',
    repository: 'linuxserver/webtop',
    tag: 'alpine-xfce',
    digest:
      'sha256:236e27b4a49e74411f5e840d7281511543d07072d327683f4f26648736183f6e',
    pinnedOn: '2026-12-24',
    selkiesVersion: '2.3.1',
    downloadMb: 899,
    defaults: large,
  },
  {
    id: 'libreoffice',
    name: 'LibreOffice',
    category: 'office',
    repository: 'linuxserver/libreoffice',
    tag: 'latest',
    digest:
      'sha256:69f76f9aed04264bf13557aaf43dcaa1db05feac1b97f6de311ac0bc82f4972d',
    pinnedOn: '2026-12-24',
    selkiesVersion: '2.3.1',
    downloadMb: 879,
    defaults: app,
  },
  {
    id: 'obsidian',
    name: 'Obsidian',
    category: 'office',
    repository: 'linuxserver/obsidian',
    tag: 'latest',
    digest:
      'sha256:c7a5103a72a16119bf3fd96278cbd8d0dd121e572d7b56523be589f5646977a5',
    pinnedOn: '2026-12-24',
    selkiesVersion: '2.3.1',
    downloadMb: 883,
    defaults: app,
  },
  {
    id: 'calibre',
    name: 'calibre',
    category: 'office',
    repository: 'linuxserver/calibre',
    tag: 'latest',
    digest:
      'sha256:b5fe87a9d43d88f309972ab1a45a963883405ab35913d1d80854aeeb210e41a6',
    pinnedOn: '2026-12-24',
    selkiesVersion: '2.3.1',
    downloadMb: 962,
    defaults: app,
  },
  {
    id: 'zotero',
    name: 'Zotero',
    category: 'office',
    repository: 'linuxserver/zotero',
    tag: 'latest',
    digest:
      'sha256:7fdebc5c3d91f4722810b184b654ec8ebd75fe12dc7da138ebffa4ec79146984',
    pinnedOn: '2026-12-24',
    selkiesVersion: '2.3.1',
    downloadMb: 895,
    defaults: app,
  },
  {
    id: 'thunderbird',
    name: 'Thunderbird',
    category: 'communication',
    repository: 'linuxserver/thunderbird',
    tag: 'latest',
    digest:
      'sha256:60c2cd8d245e53e1fa8d589a87ade86be662e1dcfa1af69f04d343e6efb7ce7d',
    pinnedOn: '2026-12-24',
    selkiesVersion: '2.3.1',
    downloadMb: 649,
    defaults: app,
  },
  {
    id: 'telegram',
    name: 'Telegram',
    category: 'communication',
    repository: 'linuxserver/telegram',
    tag: 'latest',
    digest:
      'sha256:794457a30da18cc478af648f907356b898cfaff04cfd961b7863246f14b3cd23',
    pinnedOn: '2026-12-24',
    selkiesVersion: '2.3.1',
    downloadMb: 1419,
    defaults: app,
  },
  {
    id: 'signal',
    name: 'Signal',
    category: 'communication',
    repository: 'linuxserver/signal',
    tag: 'latest',
    digest:
      'sha256:4d61eff461d8756dd7d12202d904e51480f9b529cf8a1f0c033329ab6ca34757',
    pinnedOn: '2026-12-24',
    selkiesVersion: '2.3.1',
    downloadMb: 1308,
    defaults: app,
  },
  {
    id: 'webcord',
    name: 'WebCord',
    category: 'communication',
    repository: 'linuxserver/webcord',
    tag: 'latest',
    digest:
      'sha256:a28e636f922a5c044f38c72e32fb5c4a42c005c4cefb3790ccbb1cb377463636',
    pinnedOn: '2026-12-24',
    selkiesVersion: '2.3.1',
    downloadMb: 854,
    defaults: app,
  },
  {
    id: 'gimp',
    name: 'GIMP',
    category: 'media',
    repository: 'linuxserver/gimp',
    tag: 'latest',
    digest:
      'sha256:adcbc77eccd643e10969610494d823317759f00dd21f0312952dfeba5b143dc1',
    pinnedOn: '2026-12-24',
    selkiesVersion: '2.3.1',
    downloadMb: 692,
    defaults: large,
  },
  {
    id: 'inkscape',
    name: 'Inkscape',
    category: 'media',
    repository: 'linuxserver/inkscape',
    tag: 'latest',
    digest:
      'sha256:107faddd4eb6a24688416da0dac0720823a661b9a4e1d5382ce0dcf892a5128c',
    pinnedOn: '2026-12-24',
    selkiesVersion: '2.3.1',
    downloadMb: 577,
    defaults: app,
  },
  {
    id: 'rawtherapee',
    name: 'RawTherapee',
    category: 'media',
    repository: 'linuxserver/rawtherapee',
    tag: 'latest',
    digest:
      'sha256:45825a12ba848c300bbfae88199ee1227b0cc8f6f94f53a90ec78d977353d579',
    pinnedOn: '2026-12-24',
    selkiesVersion: '2.3.1',
    downloadMb: 673,
    defaults: large,
  },
  {
    id: 'blender',
    name: 'Blender',
    category: 'media',
    repository: 'linuxserver/blender',
    tag: 'latest',
    digest:
      'sha256:c6a5a8d8695b2cff3a6a7f25705e46e2bcc7893f0b46abf45114593e53d988d9',
    pinnedOn: '2026-12-24',
    selkiesVersion: '2.3.1',
    downloadMb: 1062,
    defaults: large,
  },
  {
    id: 'kdenlive',
    name: 'Kdenlive',
    category: 'media',
    repository: 'linuxserver/kdenlive',
    tag: 'latest',
    digest:
      'sha256:7f25f1116f604564665e968815c297fe69de6a15d9e49d9e75a522cafa295c01',
    pinnedOn: '2026-12-24',
    selkiesVersion: '2.3.1',
    downloadMb: 1353,
    defaults: large,
  },
  {
    id: 'vlc',
    name: 'VLC',
    category: 'media',
    repository: 'linuxserver/vlc',
    tag: 'latest',
    digest:
      'sha256:1dd704d92886cd727214e0237ab0c34adf65c9384b6840cbf2f012b034fc691f',
    pinnedOn: '2026-12-24',
    selkiesVersion: '2.3.1',
    downloadMb: 1080,
    defaults: app,
  },
  {
    id: 'vscode',
    name: 'VS Code',
    category: 'development',
    repository: 'linuxserver/vscode',
    tag: 'latest',
    digest:
      'sha256:b7c3a850aa13540be928b7293ded751d1370b232e56e4b38517b425c97d87f9a',
    pinnedOn: '2026-12-24',
    selkiesVersion: '2.3.1',
    downloadMb: 1130,
    defaults: large,
    locksMemory: true,
  },
  {
    id: 'vscodium',
    name: 'VSCodium',
    category: 'development',
    repository: 'linuxserver/vscodium',
    tag: 'latest',
    digest:
      'sha256:6aa4ffc5fd06b64b0df454846aaebff226bca3c539cb83fec303bdc049e94236',
    pinnedOn: '2026-12-24',
    selkiesVersion: '2.3.1',
    downloadMb: 977,
    defaults: large,
    locksMemory: true,
  },
  {
    id: 'github-desktop',
    name: 'GitHub Desktop',
    category: 'development',
    repository: 'linuxserver/github-desktop',
    tag: 'latest',
    digest:
      'sha256:0cd4678fe16b381ddb4311142b14f5ed8f56ab9bba89011b7b05ace895b48b1c',
    pinnedOn: '2026-12-24',
    selkiesVersion: '2.3.1',
    downloadMb: 1166,
    defaults: app,
    locksMemory: true,
  },
  {
    id: 'yaak',
    name: 'Yaak',
    category: 'development',
    repository: 'linuxserver/yaak',
    tag: 'latest',
    digest:
      'sha256:38b6614acf56a1b5153580307d6bbc400554e80e7bd49ebacb60d55a57076c03',
    pinnedOn: '2026-12-24',
    selkiesVersion: '2.3.1',
    downloadMb: 673,
    defaults: app,
  },
  {
    id: 'kicad',
    name: 'KiCad',
    category: 'development',
    repository: 'linuxserver/kicad',
    tag: 'latest',
    digest:
      'sha256:7112520223bdbb3209c146b98a844505886461878a7185bcd1e680761a504722',
    pinnedOn: '2026-12-24',
    selkiesVersion: '2.3.1',
    downloadMb: 1484,
    defaults: large,
  },
  {
    id: 'filezilla',
    name: 'FileZilla',
    category: 'tools',
    repository: 'linuxserver/filezilla',
    tag: 'latest',
    digest:
      'sha256:e7a69db80a07c6dad62fbbb107b8621f46c66f0499ccd17233b389be4249e2ba',
    pinnedOn: '2026-12-24',
    selkiesVersion: '2.3.1',
    downloadMb: 542,
    defaults: app,
  },
  {
    id: 'doublecommander',
    name: 'Double Commander',
    category: 'tools',
    repository: 'linuxserver/doublecommander',
    tag: 'latest',
    digest:
      'sha256:5cd0d4e90eb532fa81805917daef5041522b2750cdc198b2e0e290bd109873ed',
    pinnedOn: '2026-12-24',
    selkiesVersion: '2.3.1',
    downloadMb: 574,
    defaults: app,
  },
  {
    id: 'keepassxc',
    name: 'KeePassXC',
    category: 'tools',
    repository: 'linuxserver/keepassxc',
    tag: 'latest',
    digest:
      'sha256:411251fbeb8c763602b352a475912f75792e2028c9110f5a18625a9097d3eab8',
    pinnedOn: '2026-12-24',
    selkiesVersion: '2.3.1',
    downloadMb: 554,
    defaults: app,
  },
  {
    id: 'orcaslicer',
    name: 'OrcaSlicer',
    category: 'tools',
    repository: 'linuxserver/orcaslicer',
    tag: 'latest',
    digest:
      'sha256:8f273e639dd6e78a354015ee40e5764756c187ae7f9124f18f69f59b3db1d05c',
    pinnedOn: '2026-12-24',
    selkiesVersion: '2.3.1',
    downloadMb: 1378,
    defaults: large,
  },
];

export const findWorkspaceImage = (id: string) =>
  workspaceImages.find((image) => image.id === id);

export const startImageOf = ({
  repository,
  digest,
  locksMemory,
  argumentsVariable,
}: WorkspaceImage): StartImage => ({
  reference: `${repository}@${digest}`,
  locksMemory,
  argumentsVariable,
});

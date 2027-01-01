import type { ReactNode } from 'react'
import { IconBrandWindowsFilled, IconChevronRight, IconPointerFilled } from '@tabler/icons-react'
import Image from 'next/image'
import { StateIllustration } from '@/shared/ui/state-illustration'
import { WorkspaceGlyph } from '@/shared/ui/workspace-icon/workspace-icon'
import artwork from './kind-artwork.module.css'
import type { MachineKindId } from '@/shared/model/machines/machine-kinds'
import type { RemoteDesktopProtocol } from '@rebroid/core/contracts/remote-desktop-values'

/** Docker containers are not listed as machines, and a protocol is not one, but they have a picture beside them. */
export type KindArtworkId = MachineKindId | RemoteDesktopProtocol | 'docker'

/** Three handsets, the front one in use. */
const VirtualDeviceArtwork = () => (
  <span
    aria-hidden='true'
    className={artwork.artwork}
  >
    <span className={artwork.handsets}>
      <span className={artwork.handsetBehind} />
      <span className={artwork.handset}>
        <Image
          src='/illustrations/device-frame.webp'
          alt=''
          width={384}
          height={812}
          unoptimized
          loading='eager'
          className={artwork.frame}
        />
        <span className={artwork.mark} />
      </span>
      <span className={artwork.handsetBehind} />
    </span>
  </span>
)

/** A monitor on its stand with one open window and a taskbar. */
const Monitor = ({ children }: { children?: ReactNode }) => (
  <span className={artwork.monitor}>
    <span className={artwork.desktop}>
      <span className={artwork.desktopWindow}>
        <span className={artwork.desktopLine} />
        <span className={artwork.desktopLineShort} />
      </span>
      <span className={artwork.taskbar} />
      {children}
    </span>
  </span>
)

/** The desktop of the guest. */
const VirtualMachineArtwork = () => (
  <span
    aria-hidden='true'
    className={artwork.artwork}
  >
    <Monitor />
  </span>
)

/** Three app windows, the front one in use. */
const ContainerWorkspaceArtwork = () => (
  <span
    aria-hidden='true'
    className={artwork.artwork}
  >
    <span className={artwork.windows}>
      {(['vscode', 'firefox', 'desktop'] as const).map(app => (
        <span
          key={app}
          className={artwork.window}
        >
          <WorkspaceGlyph
            imageId={app}
            className={artwork.windowGlyph}
            stroke={1.5}
          />
        </span>
      ))}
    </span>
  </span>
)

/** The laptop in use, and the computer it shows. */
const RemoteDesktopArtwork = ({ children }: { children: ReactNode }) => (
  <span
    aria-hidden='true'
    className={artwork.artwork}
  >
    <span className={artwork.remote}>
      <span className={artwork.laptop}>{children}</span>
      <span className={artwork.line} />
      <span className={artwork.tower} />
    </span>
  </span>
)

/** The same screen on two monitors, the front one in use. */
const VncArtwork = () => (
  <span
    aria-hidden='true'
    className={artwork.artwork}
  >
    <span className={artwork.mirrored}>
      <Monitor />
      <Monitor>
        <IconPointerFilled className={artwork.mirroredPointer} />
      </Monitor>
    </span>
  </span>
)

/** A terminal at its prompt. */
const SshArtwork = () => (
  <span
    aria-hidden='true'
    className={artwork.artwork}
  >
    <span className={artwork.terminal}>
      <span className={artwork.terminalLine} />
      <span className={artwork.terminalLine} />
      <span className={artwork.prompt}>
        <IconChevronRight />
      </span>
    </span>
  </span>
)

/** The containers on the whale's back, by the corner of each. The last one is in use. */
const cargo = [
  [5, 10],
  [8, 10],
  [11, 10],
  [8, 7],
  [11, 7],
  [11, 4]
] as const

/** Docker's whale under its containers, in the outline of the icon that stands for Docker everywhere else. */
const DockerArtwork = () => (
  <span
    aria-hidden='true'
    className={artwork.artwork}
  >
    <svg
      viewBox='1.5 3 22 18'
      className={artwork.whale}
    >
      {cargo.map(([x, y], index) => (
        <g
          key={`${x}-${y}`}
          className={index === cargo.length - 1 ? artwork.cargoActive : artwork.cargo}
        >
          <rect
            x={x + 0.12}
            y={y + 0.12}
            width={2.76}
            height={2.76}
            rx={0.3}
          />
          <path d={`M${x + 0.9} ${y + 0.75}v1.5M${x + 1.5} ${y + 0.75}v1.5M${x + 2.1} ${y + 0.75}v1.5`} />
        </g>
      ))}
      <path
        className={artwork.whaleBody}
        d='M22 12.54c-1.804-.345-2.701-1.08-3.523-2.94-.487.696-1.102 1.568-.92 2.4.028.238-.32 1.12-.557 1.12H3C3 18.208 6.164 20 9.196 20c4.124.022 7.828-1.376 9.854-5 1.146-.101 2.296-1.505 2.95-2.46Z'
      />
      <circle
        className={artwork.whaleEye}
        cx={8.6}
        cy={15.9}
        r={0.5}
      />
    </svg>
  </span>
)

const kindArtwork: Record<KindArtworkId, ReactNode> = {
  android: <VirtualDeviceArtwork />,
  'virtual-machine': <VirtualMachineArtwork />,
  'container-workspace': <ContainerWorkspaceArtwork />,
  'remote-desktop': (
    <RemoteDesktopArtwork>
      <IconPointerFilled className={artwork.pointer} />
    </RemoteDesktopArtwork>
  ),
  rdp: (
    <RemoteDesktopArtwork>
      <IconBrandWindowsFilled className={artwork.pointer} />
    </RemoteDesktopArtwork>
  ),
  vnc: <VncArtwork />,
  ssh: <SshArtwork />,
  docker: <DockerArtwork />,
  external: (
    <StateIllustration
      kind='external-devices'
      size='page'
    />
  )
}

/** The picture of a kind of machine, of a protocol or of Docker. It is 7 by 4 and scales with the width it gets. */
export const KindArtwork = ({ kind }: { kind: KindArtworkId }) => kindArtwork[kind]

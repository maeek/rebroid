import { NewWorkspacePage } from '@/features/container-workspaces/create/new-workspace-page'
import { previewCatalog } from '@/features/container-workspaces/preview-data'
import type { ContainerWorkspaceCatalogImage } from '@/shared/contracts/container-workspaces'

/** As many apps as the orchestrator offers, for the layout. */
const images: [id: string, name: string, category: ContainerWorkspaceCatalogImage['category']][] = [
  ['firefox', 'Firefox', 'browsers'],
  ['browser', 'Chromium', 'browsers'],
  ['chrome', 'Chrome', 'browsers'],
  ['brave', 'Brave', 'browsers'],
  ['librewolf', 'LibreWolf', 'browsers'],
  ['zen', 'Zen Browser', 'browsers'],
  ['ungoogled-chromium', 'Ungoogled Chromium', 'browsers'],
  ['desktop', 'Debian Xfce', 'desktops'],
  ['ubuntu-kde', 'Ubuntu KDE', 'desktops'],
  ['ubuntu-mate', 'Ubuntu MATE', 'desktops'],
  ['fedora-xfce', 'Fedora Xfce', 'desktops'],
  ['arch-xfce', 'Arch Xfce', 'desktops'],
  ['alpine-xfce', 'Alpine Xfce', 'desktops'],
  ['libreoffice', 'LibreOffice', 'office'],
  ['obsidian', 'Obsidian', 'office'],
  ['calibre', 'calibre', 'office'],
  ['zotero', 'Zotero', 'office'],
  ['thunderbird', 'Thunderbird', 'communication'],
  ['telegram', 'Telegram', 'communication'],
  ['signal', 'Signal', 'communication'],
  ['webcord', 'WebCord', 'communication'],
  ['gimp', 'GIMP', 'media'],
  ['inkscape', 'Inkscape', 'media'],
  ['rawtherapee', 'RawTherapee', 'media'],
  ['blender', 'Blender', 'media'],
  ['kdenlive', 'Kdenlive', 'media'],
  ['vlc', 'VLC', 'media'],
  ['vscode', 'VS Code', 'development'],
  ['vscodium', 'VSCodium', 'development'],
  ['github-desktop', 'GitHub Desktop', 'development'],
  ['yaak', 'Yaak', 'development'],
  ['kicad', 'KiCad', 'development'],
  ['filezilla', 'FileZilla', 'tools'],
  ['doublecommander', 'Double Commander', 'tools'],
  ['keepassxc', 'KeePassXC', 'tools'],
  ['orcaslicer', 'OrcaSlicer', 'tools']
]

export const NewContainerPreview = () => (
  <NewWorkspacePage
    catalog={{
      ...previewCatalog,
      images: images.map(([id, name, category]) => ({ ...previewCatalog.images[0], id, name, category }))
    }}
  />
)

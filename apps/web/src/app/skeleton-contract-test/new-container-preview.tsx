import { NewWorkspaceLoading, NewWorkspacePage } from '@/features/container-workspaces/create/new-workspace-page'
import { WorkspaceChoices } from '@/features/container-workspaces/create/workspace-choices'
import { previewCatalog, previewTemplate, previewWorkspace } from '@/features/container-workspaces/preview-data'
import { WorkspaceLoading } from '@/features/container-workspaces/workspace/workspace-loading'
import { WorkspacePage } from '@/features/container-workspaces/workspace/workspace-page'
import type { WorkspaceTemplate } from '@/shared/contracts/container-workspaces'

type Offer = Omit<Partial<WorkspaceTemplate>, 'image'> & {
  image: string
  category: WorkspaceTemplate['image']['category']
}
const offers: Offer[] = [
  { name: 'Chromium', image: 'browser', category: 'browsers', containersPerUser: 2 },
  { name: 'Private browser', image: 'firefox', category: 'browsers', home: 'temporary' },
  {
    name: 'Firefox for research with the long name of a department',
    image: 'firefox',
    category: 'browsers',
    description: 'Opens the library catalogue, with the bookmarks and the certificates of the reading room.'
  },
  { name: 'Debian desktop', image: 'desktop', category: 'desktops', home: 'temporary' },
  { name: 'LibreOffice', image: 'libreoffice', category: 'office' },
  { name: 'Thunderbird', image: 'thunderbird', category: 'communication', needsFirewall: true },
  { name: 'GIMP', image: 'gimp', category: 'media' },
  { name: 'VS Code', image: 'vscode', category: 'development', enabled: false },
  { name: 'KeePassXC', image: 'keepassxc', category: 'tools' }
]

/** Every state a card can have, for the layout. */
const templates = offers.map(({ image, category, ...offer }, index): WorkspaceTemplate => ({
  ...previewTemplate,
  ...offer,
  id: index === 0 ? previewTemplate.id : `preview-template-${index}`,
  image: { ...previewTemplate.image, id: image, name: image, category }
}))

const NewContainer = () => (
  <NewWorkspacePage
    templates={{ value: { ok: true, data: { templates } } }}
    workspaces={{ value: { ok: true, data: { workspaces: [previewWorkspace] } } }}
    relayInstalled={{ value: true }}
    userId={previewWorkspace.ownerUserId!}
    administrator={false}
  />
)

/** The rows of apps on the New page. */
export const WorkspaceChoicesPreview = () => (
  <WorkspaceChoices
    templates={{ value: { ok: true, data: { templates } } }}
    workspaces={{ value: { ok: true, data: { workspaces: [previewWorkspace] } } }}
    userId={previewWorkspace.ownerUserId!}
  />
)

/** The page an account starts containers from, and the page of one that is stopped. */
export const containerWorkspacePreviews = {
  'new-container': () => <NewContainer />,
  'new-container-loading': () => <NewWorkspaceLoading />,
  'container-workspace': () => (
    <WorkspacePage
      initial={{ ...previewWorkspace, state: 'stopped' }}
      catalog={previewCatalog}
      templates={templates}
      abilities={{ view: true, create: true, open: true, operate: true, control: true, changeIdleLimit: true }}
    />
  ),
  'container-workspace-loading': () => <WorkspaceLoading />
}

export const isContainerWorkspacePreview = (
  editor: string | undefined
): editor is keyof typeof containerWorkspacePreviews =>
  editor !== undefined && Object.hasOwn(containerWorkspacePreviews, editor)

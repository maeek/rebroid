'use client'

import { useContext, useMemo, type ComponentType } from 'react'
import { isVirtualMachineHostCurrent } from '@/shared/model/machines/machine-list-item'
import { ownerName } from '@/shared/model/machines/virtual-machine-owners'
import { ShowMachineScreen } from '@/shared/ui/device-page/show-machine-screen'
import { MachineDevicesSection } from './devices/machine-devices-section'
import { domainFacts } from './domain-facts'
import { MachineFilesSection } from './files/machine-files-section'
import { MachineHealthSection } from './health/machine-health-section'
import { useMachineFrame } from './machine-frame-context'
import { MachineGuestToolsSection } from './machine-guest-tools-section'
import { MachinePerformanceSection } from './machine-performance-section'
import { MachineConsoleSection, MachineOverviewSection, MachineXmlSection } from './machine-sections'
import { MachineRecoverySection } from './recovery/machine-recovery-section'
import { MachineSnapshotsSection } from './recovery/machine-snapshots-section'
import { MachineWorkflows, type MachineWorkflowAccess } from './workflows/machine-workflows'
import type { MachineHardwareLinks } from '../admin/hardware-links'
import type { RawMachineXml } from '../admin/raw-machine-model'
import type { VirtualMachineView } from '@/shared/model/machines/virtual-machine-links'

export type MachineSectionProps = {
  view: VirtualMachineView
  /** The machine's definition, for the sections that show it. Undefined until it is read. */
  xml?: RawMachineXml
  /** Where disks and networks open, for administrators. */
  links?: MachineHardwareLinks
  /** Set for accounts that may run workflows. */
  workflows?: MachineWorkflowAccess
}

const OverviewContent = () => {
  const { machine, host, runner, abilities, isAdmin, accounts, ask } = useMachineFrame()
  return (
    <>
      <MachineOverviewSection
        runner={runner}
        machine={machine}
        host={host}
        abilities={abilities}
        ownerLabel={isAdmin ? ownerName(accounts, machine.ownerUserId) : undefined}
        onEdit={() => ask('details')}
        onChangeOwner={isAdmin ? () => ask('transfer') : undefined}
        onAdopt={isAdmin ? () => ask('adopt') : undefined}
        onRelease={isAdmin ? () => ask('release') : undefined}
      />
      <MachinePerformanceSection
        hostId={machine.hostId}
        hostKind={host.kind}
        uuid={machine.uuid}
        state={machine.state}
      />
      <MachineGuestToolsSection
        hostId={machine.hostId}
        uuid={machine.uuid}
        state={machine.state}
        current={isVirtualMachineHostCurrent(host)}
        isAdmin={isAdmin}
      />
    </>
  )
}

const FilesContent = () => {
  const { machine, host, files, connections, openRemoteDesktop } = useMachineFrame()
  const showScreen = useContext(ShowMachineScreen)
  return (
    <MachineFilesSection
      hostId={machine.hostId}
      uuid={machine.uuid}
      hostKind={host.kind}
      files={files}
      connections={connections}
      onConnect={
        openRemoteDesktop &&
        (() => {
          openRemoteDesktop()
          // The screen asks for the sign-in and says how far it is, so the person goes there.
          showScreen()
        })
      }
    />
  )
}

const ConsoleContent = () => {
  const { detail, machine, host, runner, abilities, connections, isAdmin, ask } = useMachineFrame()
  return (
    <MachineConsoleSection
      runner={runner}
      machine={machine}
      host={host}
      abilities={abilities}
      connections={connections}
      initial={detail.console}
      isAdmin={isAdmin}
      onShutDown={() => ask('shutdown')}
    />
  )
}

/** Hardware and XML. For administrators both are one editor, which stays with its changes from one tab to the other. */
const DefinitionContent = ({ view, xml, links }: MachineSectionProps) => {
  const { machine, host, abilities, isAdmin } = useMachineFrame()
  // Libvirt keeps no definition for a transient machine, so there is nothing to edit.
  const editable = abilities.editDetails && abilities.viewBackendDetails && machine.persistent
  const facts = useMemo(() => (isAdmin && xml && 'xml' in xml ? domainFacts(xml.xml.xml) : null), [isAdmin, xml])
  if (view === 'xml' && !(isAdmin && editable)) return <MachineXmlSection xml={xml} />
  return (
    <MachineDevicesSection
      machine={machine}
      host={host}
      links={links}
      allowXml={isAdmin}
      initialDomainXml={view === 'xml'}
      editable={editable}
      facts={facts}
    />
  )
}

const RecoveryContent = ({ xml }: MachineSectionProps) => {
  const { machine, isAdmin } = useMachineFrame()
  return (
    <MachineRecoverySection
      machine={machine}
      xml={xml}
      backups={isAdmin}
    />
  )
}

const SnapshotsContent = () => {
  const { machine, abilities } = useMachineFrame()
  return abilities.manageSnapshots ? <MachineSnapshotsSection machine={machine} /> : null
}

const WorkflowsContent = ({ workflows }: MachineSectionProps) => {
  const { machine, mine, ask } = useMachineFrame()
  return workflows ? (
    <MachineWorkflows
      machine={machine}
      mine={mine}
      access={workflows}
      onAdopt={() => ask('adopt')}
    />
  ) : null
}

const HealthContent = () => <MachineHealthSection machine={useMachineFrame().machine} />

/** Each section below the tabs. Null is a section that the server draws. */
const contents: Record<VirtualMachineView, ComponentType<MachineSectionProps> | null> = {
  overview: OverviewContent,
  files: FilesContent,
  hardware: DefinitionContent,
  health: HealthContent,
  snapshots: SnapshotsContent,
  workflows: WorkflowsContent,
  recovery: RecoveryContent,
  console: ConsoleContent,
  activity: null,
  xml: DefinitionContent
}

/** The open section of a machine's page, inside its frame. */
export const MachineSectionContent = (props: MachineSectionProps) => {
  const Content = contents[props.view]
  return Content ? <Content {...props} /> : null
}

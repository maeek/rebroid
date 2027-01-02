import { InitializeSqliteSchema1800000009000 } from './1800000009000-initialize-sqlite-schema';
import { AddV080Schema1800000010000 } from './1800000010000-add-v0-8-0-schema';
import { AddLibvirtHosts1800000011000 } from './1800000011000-add-libvirt-hosts';
import { AddRemoteLibvirtHosts1800000012000 } from './1800000012000-add-remote-libvirt-hosts';
import { AddVirtualMachineMetadata1800000013000 } from './1800000013000-add-virtual-machine-metadata';
import { AddVirtualMachineClaims1800000014000 } from './1800000014000-add-virtual-machine-claims';
import { AddVirtualMachineActivityOutbox1800000015000 } from './1800000015000-add-virtual-machine-activity-outbox';
import { AddVirtualMachineKeyboardLayout1800000016000 } from './1800000016000-add-virtual-machine-keyboard-layout';
import { AddVirtualMachineDisplayNameAndIcon1800000017000 } from './1800000017000-add-virtual-machine-display-name-and-icon';
import { AddVirtualMachineHostRemoved1800000018000 } from './1800000018000-add-virtual-machine-host-removed';
import { AddLibvirtHostKeyAuthorized1800000019000 } from './1800000019000-add-libvirt-host-key-authorized';
import { AddVirtualMachineTemplates1800000020000 } from './1800000020000-add-virtual-machine-templates';
import { AddHostAgents1800000021000 } from './1800000021000-add-host-agents';
import { AddWorkflowRunTargetHost1800000022000 } from './1800000022000-add-workflow-run-target-host';
import { AddWorkflowTriggerTargetHost1800000023000 } from './1800000023000-add-workflow-trigger-target-host';
import { AddWorkflowWebhookListenerTarget1800000024000 } from './1800000024000-add-workflow-webhook-listener-target';
import { AddHostAgentServices1800000025000 } from './1800000025000-add-host-agent-services';
import { AddVirtualMachineRdp1800000026000 } from './1800000026000-add-virtual-machine-rdp';
import { AddContainerWorkspaces1800000027000 } from './1800000027000-add-container-workspaces';
import { AddContainerWorkspaceTemplates1800000028000 } from './1800000028000-add-container-workspace-templates';
import { AddRemoteDesktops1800000029000 } from './1800000029000-add-remote-desktops';
import { AddVirtualMachineConnections1800000030000 } from './1800000030000-add-virtual-machine-connections';
import { AddContainerWorkspaceOverrides1800000031000 } from './1800000031000-add-container-workspace-overrides';
import { AddContainerWorkspaceDownloads1800000032000 } from './1800000032000-add-container-workspace-downloads';
import { AddSavedSignIns1800000033000 } from './1800000033000-add-saved-sign-ins';
import { AddWorkspaceRegistries1800000034000 } from './1800000034000-add-workspace-registries';
import { AddMachineColors1800000035000 } from './1800000035000-add-machine-colors';
import { AddWorkflowRunHistoryIndex1800000036000 } from './1800000036000-add-workflow-run-history-index';
import { AddMetricSamples1800000037000 } from './1800000037000-add-metric-samples';
import { AddAlerts1800000038000 } from './1800000038000-add-alerts';
import { AddContainerAutomaticUpdates1800000039000 } from './1800000039000-add-container-automatic-updates';
import { RemoveContainerAutomaticUpdates1800000040000 } from './1800000040000-remove-container-automatic-updates';
import { AddHostColors1800000041000 } from './1800000041000-add-host-colors';
import { AddHostFeatures1800000042000 } from './1800000042000-add-host-features';
import { AddJobs1800000043000 } from './1800000043000-add-jobs';
import { AddGuestTools1800000044000 } from './1800000044000-add-guest-tools';
import { AddMachineMetricSamples1800000045000 } from './1800000045000-add-machine-metric-samples';
import { AddCreatedInWorkflowRun1800000046000 } from './1800000046000-add-created-in-workflow-run';
import { NameAssistantOfChange1800000050000 } from './1800000050000-name-assistant-of-change';
import { AddChangedByAssistant1800000047000 } from './1800000047000-add-changed-by-assistant';
import { AddParentOfWorkflowRun1800000048000 } from './1800000048000-add-parent-of-workflow-run';
import { AddAlertDestinationOpenToAll1800000049000 } from './1800000049000-add-alert-destination-open-to-all';
import { AddZones1800000051000 } from './1800000051000-add-zones';
import { AddRemoteDesktopHosts1800000052000 } from './1800000052000-add-remote-desktop-hosts';
import { AddVolumeSizeHosts1800000053000 } from './1800000053000-add-volume-size-hosts';
import { AddContainerWorkspaceHosts1800000054000 } from './1800000054000-add-container-workspace-hosts';

/**
 * Every orchestrator migration in the order it runs. Released migrations never change:
 * each schema change adds a new class at the end.
 */
export const orchestratorMigrations = [
  InitializeSqliteSchema1800000009000,
  AddV080Schema1800000010000,
  AddLibvirtHosts1800000011000,
  AddRemoteLibvirtHosts1800000012000,
  AddVirtualMachineMetadata1800000013000,
  AddVirtualMachineClaims1800000014000,
  AddVirtualMachineActivityOutbox1800000015000,
  AddVirtualMachineKeyboardLayout1800000016000,
  AddVirtualMachineDisplayNameAndIcon1800000017000,
  AddVirtualMachineHostRemoved1800000018000,
  AddLibvirtHostKeyAuthorized1800000019000,
  AddVirtualMachineTemplates1800000020000,
  AddHostAgents1800000021000,
  AddWorkflowRunTargetHost1800000022000,
  AddWorkflowTriggerTargetHost1800000023000,
  AddWorkflowWebhookListenerTarget1800000024000,
  AddHostAgentServices1800000025000,
  AddVirtualMachineRdp1800000026000,
  AddContainerWorkspaces1800000027000,
  AddContainerWorkspaceTemplates1800000028000,
  AddRemoteDesktops1800000029000,
  AddVirtualMachineConnections1800000030000,
  AddContainerWorkspaceOverrides1800000031000,
  AddContainerWorkspaceDownloads1800000032000,
  AddSavedSignIns1800000033000,
  AddWorkspaceRegistries1800000034000,
  AddMachineColors1800000035000,
  AddWorkflowRunHistoryIndex1800000036000,
  AddMetricSamples1800000037000,
  AddAlerts1800000038000,
  AddContainerAutomaticUpdates1800000039000,
  RemoveContainerAutomaticUpdates1800000040000,
  AddHostColors1800000041000,
  AddHostFeatures1800000042000,
  AddJobs1800000043000,
  AddGuestTools1800000044000,
  AddMachineMetricSamples1800000045000,
  AddCreatedInWorkflowRun1800000046000,
  AddChangedByAssistant1800000047000,
  AddParentOfWorkflowRun1800000048000,
  AddAlertDestinationOpenToAll1800000049000,
  NameAssistantOfChange1800000050000,
  AddZones1800000051000,
  AddRemoteDesktopHosts1800000052000,
  AddVolumeSizeHosts1800000053000,
  AddContainerWorkspaceHosts1800000054000,
];

/** The names TypeORM records in the `migrations` table for this release. */
export const knownOrchestratorMigrationNames = () =>
  orchestratorMigrations.map((migration) => new migration().name);

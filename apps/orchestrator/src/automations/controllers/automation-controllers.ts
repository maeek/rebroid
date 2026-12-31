import { AdHocAiAutomationsController } from './ad-hoc-ai-automations.controller';
import { AdHocStepRunsController } from './ad-hoc-step-runs.controller';
import { AutomationAuthoringController } from './automation-authoring.controller';
import { AutomationDefinitionsController } from './automation-definitions.controller';
import { AutomationRunsController } from './automation-runs.controller';
import { AutomationTriggersController } from './automation-triggers.controller';
import { AutomationWorkflowController } from './automation-workflow.controller';

export const automationControllers = [
  AutomationAuthoringController,
  AdHocAiAutomationsController,
  AdHocStepRunsController,
  AutomationDefinitionsController,
  AutomationRunsController,
  AutomationTriggersController,
  AutomationWorkflowController,
];

import { AutomationDefinition } from '@rebroid/core/automation/definition';
import { Automation } from '../entities/automation.entity';

export interface RunnableAutomation {
  definition: AutomationDefinition;
  entity: Automation;
  ephemeral: boolean;
}

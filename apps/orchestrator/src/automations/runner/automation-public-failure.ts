import {
  publicFailure,
  type PublicErrorClass,
} from '../../common/errors/public-failure-message';
import { AiProviderConfigurationError } from '../../ai-provider/contracts/ai-provider';
import { TargetOperationError } from '../../workflow-targets/contracts/machine-ports';
import { AutomationAuthorizationError } from './automation-run-authorization.service';

/** Automation errors whose messages are written for workflow authors. */
const automationPublicErrors: readonly PublicErrorClass[] = [
  TargetOperationError,
  AutomationAuthorizationError,
  AiProviderConfigurationError,
];

/** The failure text to store on a run, step or trigger. */
export const automationPublicFailure = (error: unknown) =>
  publicFailure(error, automationPublicErrors);

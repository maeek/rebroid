import { afterEach, beforeEach } from 'vitest';
import { setWorkflowKeyring } from '../../database/workflow-keyring';

/** Seals with a made-up key while a spec runs. */
export const useTestKeyring = () => {
  beforeEach(() => void setWorkflowKeyring('ab'.repeat(32)));
  afterEach(() => void setWorkflowKeyring(null));
};

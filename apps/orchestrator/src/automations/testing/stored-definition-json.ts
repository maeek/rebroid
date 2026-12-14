import {
  AUTOMATION_API_VERSION,
  AUTOMATION_KIND,
} from '@rebroid/core/automation/definition';

/**
 * A saved definition's JSON for tests: the envelope every save writes, with the
 * given fields on top and an empty step list unless the test gives steps.
 */
export const storedDefinitionJson = (fields: object = {}) => {
  const definition = fields as Record<string, unknown>;
  const spec =
    typeof definition.spec === 'object' && definition.spec !== null
      ? (definition.spec as Record<string, unknown>)
      : {};
  return JSON.stringify({
    apiVersion: AUTOMATION_API_VERSION,
    kind: AUTOMATION_KIND,
    metadata: { name: 'Test workflow' },
    ...definition,
    spec: { steps: [], ...spec },
  });
};

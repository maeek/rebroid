/** The most inputs a workflow can declare. */
export const maxWorkflowInputs = 32;

/** The longest value, default or secret a workflow input accepts. */
export const maxWorkflowInputValueLength = 4096;

/** A workflow input key: a letter, then up to 63 letters, digits or underscores. */
export const workflowInputKeyPattern = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;

/** Whether a value is a usable workflow input key, which excludes `Object.prototype` names. */
export const isWorkflowInputKey = (key: unknown): key is string =>
  typeof key === "string" &&
  workflowInputKeyPattern.test(key) &&
  !Object.hasOwn(Object.prototype, key);

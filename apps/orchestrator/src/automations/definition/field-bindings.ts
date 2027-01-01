import { BadRequestException } from '@nestjs/common';
import {
  fieldReference,
  fieldText,
  hasActionInputBinding,
} from '@rebroid/core/automation/command-registry';
import type {
  AutomationFieldRef,
  AutomationValueRef,
} from '@rebroid/core/automation/definition';
import { runTargetOutput } from '@rebroid/core/automation/metadata';
import {
  renderText,
  textPlaceholders,
} from '@rebroid/core/automation/text-template';
import { checkValueRef, type ValueScope } from '../condition/value-refs';
import { workflowInputReference } from './workflow-inputs';

/** What puts a value into a field when the step runs. */
export type FieldBinding =
  { ref: AutomationFieldRef } | { input: string } | { text: string };

/** Reads the value of an input, an output or the run. Nothing when there is none. */
export type ReadValue = (ref: AutomationValueRef) => unknown;

/** A field needs a value that an earlier step did not give. */
export class MissingFieldValueError extends BadRequestException {}

/** Undefined for a value that is written in the workflow. */
export const readBinding = (
  value: unknown,
  path: string,
): FieldBinding | undefined => {
  const input = workflowInputReference(value);
  if (input) return { input };
  if (!hasActionInputBinding(value)) return undefined;
  const text = fieldText(value);
  if (text === null)
    throw new BadRequestException(`${path}.$text must be one text.`);
  if (text !== undefined) return { text };
  const ref = fieldReference(value);
  if (!ref)
    throw new BadRequestException(
      `${path}.$ref must identify a step output or a value of the run.`,
    );
  return { ref };
};

export const isBound = (value: unknown) =>
  hasActionInputBinding(value) || workflowInputReference(value) !== undefined;

/** The binding as a definition keeps it. */
export const writtenBinding = (binding: FieldBinding) => {
  if ('ref' in binding) return { $ref: binding.ref };
  return 'input' in binding
    ? { $input: binding.input }
    : { $text: binding.text };
};

const unshowable = new Set(['array', 'object', 'resource']);

/** Refuses a text with values that do not exist at this place or that are not text. */
export const checkText = (text: string, scope: ValueScope, path: string) => {
  for (const { source, ref } of textPlaceholders(text)) {
    if (!ref)
      throw new BadRequestException(
        `${path} has "${source}", which is not a value of a workflow. Write "{{" for a brace.`,
      );
    const type = checkValueRef(ref, scope, path)?.type;
    if (type !== undefined && unshowable.has(type))
      throw new BadRequestException(
        `${path} has "${source}", which is ${type} and not text.`,
      );
  }
};

/** Names a reference in a message. */
export const refName = (ref: AutomationFieldRef) =>
  ref.source === 'runContext' ? ref.key : `${ref.stepId}.${ref.outputKey}`;

const whyMissing = (ref: AutomationFieldRef) => {
  if (ref.source === 'stepOutput') return 'the step returned no value';
  return ref.key === runTargetOutput.key
    ? 'the run did not get its machine'
    : 'the run has no such value';
};

/** The value of a field now. Undefined only for an optional input that was left out. */
export const boundValue = (
  binding: FieldBinding,
  read: ReadValue,
  field: string,
) => {
  if ('text' in binding)
    return renderText(binding.text, ({ ref }) => ref && read(ref));
  if ('input' in binding) return read({ source: 'input', key: binding.input });
  const value = read(binding.ref);
  if (value !== undefined && value !== null) return value;
  throw new MissingFieldValueError(
    `Input "${field}" requires "${refName(binding.ref)}", but ${whyMissing(binding.ref)}.`,
  );
};

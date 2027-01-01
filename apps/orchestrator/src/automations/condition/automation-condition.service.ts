import { isRecord } from '../../common/object-record';
import { BadRequestException, Injectable } from '@nestjs/common';
import {
  AutomationConditionExpression,
  AutomationConditionOperator,
  AutomationConditionRule,
  AutomationValueRef,
} from '@rebroid/core/automation/definition';
import {
  conditionOperators,
  isMachineContextKey,
  runTargetOutput,
  unaryOperators,
} from '@rebroid/core/automation/metadata';
import { evaluateConditionPredicate } from './automation-condition-predicates';
import { runContextOf, type RunValues } from './run-values';
import { normalizeValueRef, valueAtPath } from './value-refs';
import type { PreparedTarget } from '../../workflow-targets/contracts/workflow-targets.port';

const conditionOperatorSet = new Set<AutomationConditionOperator>(
  conditionOperators,
);

interface AutomationConditionRuntimeState {
  runId: string;
  trigger: string;
  targetProfileMode: string | null;
  targetProfileName: string | null;
  target: Pick<PreparedTarget, 'conditionValues'>;
  outputsByStepId: Map<string, Record<string, unknown> | null>;
  inputs?: Record<string, string>;
  runValues: RunValues;
}

@Injectable()
export class AutomationConditionService {
  normalizeExpression(
    value: unknown,
    path: string,
  ): AutomationConditionExpression {
    if (!isRecord(value) || !Array.isArray(value.groups)) {
      throw new BadRequestException(`${path}.groups must be an array.`);
    }
    if (value.groups.length === 0) {
      throw new BadRequestException(`${path}.groups must not be empty.`);
    }

    return {
      groups: value.groups.map((group, groupIndex) => {
        if (!isRecord(group) || !Array.isArray(group.conditions)) {
          throw new BadRequestException(
            `${path}.groups[${groupIndex}].conditions must be an array.`,
          );
        }
        if (group.conditions.length === 0) {
          throw new BadRequestException(
            `${path}.groups[${groupIndex}].conditions must not be empty.`,
          );
        }
        return {
          conditions: group.conditions.map((condition, conditionIndex) =>
            this.normalizeRule(
              condition,
              `${path}.groups[${groupIndex}].conditions[${conditionIndex}]`,
            ),
          ),
        };
      }),
    };
  }

  evaluate(
    expression: AutomationConditionExpression,
    state: AutomationConditionRuntimeState,
  ) {
    return expression.groups.some((group) =>
      group.conditions.every((condition) =>
        this.evaluateRule(condition, state),
      ),
    );
  }

  resolveValueRef(
    ref: AutomationValueRef,
    state: AutomationConditionRuntimeState,
  ) {
    switch (ref.source) {
      case 'literal':
        return ref.value;
      case 'input':
        return state.inputs?.[ref.key];
      case 'runContext':
        return this.runContextValue(ref.key, state);
      case 'stepOutput':
        return valueAtPath(
          state.outputsByStepId.get(ref.stepId) ?? undefined,
          ref.outputKey,
        );
    }
  }

  private runContextValue(key: string, state: AutomationConditionRuntimeState) {
    if (key === runTargetOutput.key) return state.runValues.target;
    // Only these ask the machine, which may be gone when the last steps run.
    const values = isMachineContextKey(key)
      ? {
          ...state.target.conditionValues(),
          targetProfileMode: state.targetProfileMode,
          targetProfileName: state.targetProfileName,
        }
      : {
          runId: state.runId,
          trigger: state.trigger,
          run: runContextOf(state.runValues),
        };
    return valueAtPath(values, key);
  }

  private normalizeRule(value: unknown, path: string): AutomationConditionRule {
    if (!isRecord(value)) {
      throw new BadRequestException(`${path} must be an object.`);
    }
    if (
      typeof value.operator !== 'string' ||
      !conditionOperatorSet.has(value.operator as AutomationConditionOperator)
    ) {
      throw new BadRequestException(`${path}.operator is invalid.`);
    }
    const operator = value.operator as AutomationConditionOperator;
    return {
      value: normalizeValueRef(value.value, `${path}.value`),
      operator,
      ...(unaryOperators.has(operator)
        ? {}
        : {
            compare: normalizeValueRef(value.compare, `${path}.compare`),
          }),
    };
  }

  private evaluateRule(
    condition: AutomationConditionRule,
    state: AutomationConditionRuntimeState,
  ) {
    const value = this.resolveValueRef(condition.value, state);
    const compare = condition.compare
      ? this.resolveValueRef(condition.compare, state)
      : undefined;

    return evaluateConditionPredicate(condition.operator, value, compare);
  }
}

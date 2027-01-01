import { BadRequestException, Injectable } from '@nestjs/common';
import { parse, stringify } from 'yaml';
import { AutomationDefinition } from '@rebroid/core/automation/definition';
import { AutomationDefinitionNormalizerService } from './automation-definition-normalizer.service';

@Injectable()
export class AutomationDefinitionService {
  constructor(
    private readonly normalizer: AutomationDefinitionNormalizerService,
  ) {}

  parseYaml(yaml: string) {
    return this.normalize(this.readYaml(yaml));
  }

  /** What the text holds, before anything checks that it is a workflow. */
  readYaml(yaml: string): unknown {
    try {
      return parse(yaml);
    } catch (error) {
      throw new BadRequestException(
        `Automation YAML is invalid: ${error instanceof Error ? error.message : 'parse error'}`,
      );
    }
  }

  normalize(
    raw: unknown,
    options?: Parameters<AutomationDefinitionNormalizerService['normalize']>[1],
  ): AutomationDefinition {
    return this.normalizer.normalize(raw, options);
  }

  toYaml(definition: AutomationDefinition) {
    return stringify(definition, { indent: 2 });
  }

  validateYaml(yaml: string) {
    try {
      const definition = this.parseYaml(yaml);
      return {
        valid: true,
        definition,
        yaml: this.toYaml(definition),
        errors: [],
      };
    } catch (error) {
      return {
        valid: false,
        definition: null,
        yaml: null,
        errors: [error instanceof Error ? error.message : 'Unknown error'],
      };
    }
  }
}

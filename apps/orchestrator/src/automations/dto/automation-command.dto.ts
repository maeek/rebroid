import { ApiProperty } from '@nestjs/swagger';
import type { TargetCapability } from '@rebroid/core/automation/target-capabilities';
import type {
  AutomationCommandEditorMetadata,
  AutomationCommandOutputMetadata,
} from '../commands/automation-command.types';

export class AutomationCommandDto {
  @ApiProperty({ example: 'android.viewerCommand' })
  uses!: string;

  @ApiProperty({ example: 'Viewer command' })
  label!: string;

  @ApiProperty({ example: 'Sends a supported viewer control command.' })
  description!: string;

  @ApiProperty({ type: String, isArray: true })
  requiredPermissions!: string[];

  @ApiProperty({
    description:
      'Whether only platform administrators may use this command, because it runs as root in a device that can reach the host.',
  })
  administratorOnly!: boolean;

  @ApiProperty({
    type: String,
    isArray: true,
    description:
      'What the command uses of its target. A target that lacks one of these cannot run it.',
  })
  needs!: TargetCapability[];

  @ApiProperty({ type: Object })
  inputSchema!: Record<string, unknown>;

  @ApiProperty({ type: Object, isArray: true })
  outputs!: AutomationCommandOutputMetadata[];

  @ApiProperty({ type: Object })
  editor!: AutomationCommandEditorMetadata;
}

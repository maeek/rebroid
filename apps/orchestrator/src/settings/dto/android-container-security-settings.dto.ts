import { ApiProperty } from '@nestjs/swagger';
import { IsIn } from 'class-validator';
import {
  androidCgroupnsModes,
  androidContainerProfiles,
  type AndroidContainerSecuritySettings,
} from '@rebroid/core/android/redroid-runtime';

export class AndroidContainerSecuritySettingsDto implements AndroidContainerSecuritySettings {
  @ApiProperty({
    enum: androidContainerProfiles,
    description:
      'How Android containers start. A stopped device picks up a change on its next start.',
  })
  @IsIn(androidContainerProfiles)
  profile!: AndroidContainerSecuritySettings['profile'];

  @ApiProperty({ enum: androidCgroupnsModes })
  @IsIn(androidCgroupnsModes)
  cgroupnsMode!: AndroidContainerSecuritySettings['cgroupnsMode'];
}

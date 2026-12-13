import { Global, Module } from '@nestjs/common';
import { INSTANCE_ADMISSION } from './contracts/instance-admission.port';
import { InstanceAdmissionService } from './instance-admission.service';

/** Global so every module that admits new work can gate it on a restore. */
@Global()
@Module({
  providers: [
    InstanceAdmissionService,
    { provide: INSTANCE_ADMISSION, useExisting: InstanceAdmissionService },
  ],
  exports: [INSTANCE_ADMISSION],
})
export class InstanceAdmissionModule {}

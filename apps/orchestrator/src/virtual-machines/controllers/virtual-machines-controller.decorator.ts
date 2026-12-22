import { applyDecorators, Controller, UseInterceptors } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { VIRTUAL_MACHINES_FEATURE } from '../../feature-flags/feature-flag.registry';
import { RequiresFeature } from '../../feature-flags/feature-flags.guard';
import { ApiCallerHeaders } from '../scope/caller.decorator';
import { LibvirtErrorInterceptor } from './libvirt-error.interceptor';

/**
 * A controller of routes the BFF calls for a user: off with the feature,
 * libvirt errors mapped to HTTP, the caller headers documented. Routes that
 * must answer while the feature is off declare their decorators themselves.
 */
export const VirtualMachinesController = (path: string) =>
  applyDecorators(
    ApiTags('virtual-machines'),
    Controller(path),
    RequiresFeature(VIRTUAL_MACHINES_FEATURE),
    UseInterceptors(LibvirtErrorInterceptor),
    ApiCallerHeaders(),
  );

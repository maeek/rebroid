import { ForbiddenException } from '@nestjs/common';
import {
  isManagedRedroidGpuArg,
  parseCommandLine,
  redroidDefaultContainerArgs,
} from '@rebroid/android-application-core/redroid-runtime';

const displayArgKeys = new Set([
  'androidboot.redroid_width',
  'androidboot.redroid_height',
  'androidboot.redroid_dpi',
  'androidboot.redroid_fps',
]);
const displayArgValue = /^[1-9][0-9]{0,4}$/;

const isDisplayArg = (arg: string) => {
  const separator = arg.indexOf('=');
  return (
    separator > 0 &&
    displayArgKeys.has(arg.slice(0, separator)) &&
    displayArgValue.test(arg.slice(separator + 1))
  );
};

// ReDroid turns container arguments into Android system properties at boot, which can reconfigure root
// services such as adbd. A privileged device reaches the host, so non-admins may only change the display
// settings there, and keep the defaults and arguments the device already has.
export const assertContainerArgsAccess = (
  containerArgs: string | null | undefined,
  {
    administrator,
    privileged,
    current,
  }: { administrator: boolean; privileged: boolean; current?: string | null },
) => {
  if (administrator || !privileged || !containerArgs?.trim()) return;
  const kept = new Set([
    ...redroidDefaultContainerArgs,
    ...(parseCommandLine(current) ?? []),
  ]);
  const args = parseCommandLine(containerArgs) ?? [];
  const allowed = args.every(
    (arg) => kept.has(arg) || isDisplayArg(arg) || isManagedRedroidGpuArg(arg),
  );
  if (allowed) return;
  throw new ForbiddenException({
    statusCode: 403,
    code: 'application_container_args_forbidden',
    message:
      'Only administrators can change container arguments other than display settings while devices run privileged.',
  });
};

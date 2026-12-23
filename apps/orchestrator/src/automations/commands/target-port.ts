import { ConflictException } from '@nestjs/common';

/** A port that a command needs. The step executor hands it over, or refuses the step before. */
export const given = <Port>(port: Port | undefined): Port => {
  if (!port)
    throw new ConflictException('This step is not available on this machine.');
  return port;
};

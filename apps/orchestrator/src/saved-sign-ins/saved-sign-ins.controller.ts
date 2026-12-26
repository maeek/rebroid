import {
  BadRequestException,
  Body,
  Controller,
  createParamDecorator,
  Delete,
  type ExecutionContext,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
} from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiHeader,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { accountIdSchema } from '@rebroid/core/contracts/accounts';
import {
  type SavedSignIn,
  savedSignInSchema,
  type SavedSignIns,
  savedSignInsSchema,
  type SaveSignIn,
  saveSignInSchema,
} from '@rebroid/core/contracts/saved-sign-ins';
import { RequiresFeature } from '../feature-flags/feature-flags.guard';
import { SavedSignInsService } from './saved-sign-ins.service';

const ownerHeader = 'x-rebroid-sign-in-owner';

/** The account that the web BFF names after it authorized it. The shared-secret guard has already admitted the BFF. */
const OwnerParam = createParamDecorator(
  (_data: unknown, context: ExecutionContext): string => {
    const { headers } = context
      .switchToHttp()
      .getRequest<{ headers: Record<string, unknown> }>();
    const owner = accountIdSchema.safeParse(headers[ownerHeader]);
    if (!owner.success)
      throw new BadRequestException(`The ${ownerHeader} header is required.`);
    return owner.data;
  },
);

/** Every route but the removal, which has to work while the feature is off. */
const RequiresRemoteDesktops = () => RequiresFeature('feature.remote-desktops');

/** The saved sign-ins of the account in the header, and of nobody else. */
@ApiTags('saved-sign-ins')
@Controller('saved-sign-ins')
@ApiHeader({
  name: ownerHeader,
  required: true,
  description: 'The calling user, set by the trusted web service.',
})
export class SavedSignInsController {
  constructor(private readonly signIns: SavedSignInsService) {}

  @Get()
  @RequiresRemoteDesktops()
  @ApiOperation({
    summary:
      'The caller’s saved sign-ins, by name. Passwords and private keys are never answered.',
  })
  @ApiOkResponse({ standardSchema: savedSignInsSchema })
  list(@OwnerParam() owner: string): Promise<SavedSignIns> {
    return this.signIns.list(owner);
  }

  @Post()
  @RequiresRemoteDesktops()
  @ApiOperation({
    summary:
      'Saves a sign-in for the caller. 400 `saved_sign_in_key_invalid` or `saved_sign_in_key_passphrase` for a private key that cannot be used; 409 `saved_sign_in_limit_reached` at 50 for one account; 503 `saved_sign_in_unavailable` without the keyring that seals it.',
  })
  @ApiCreatedResponse({ standardSchema: savedSignInSchema })
  create(
    @OwnerParam() owner: string,
    @Body({ schema: saveSignInSchema }) dto: SaveSignIn,
  ): Promise<SavedSignIn> {
    return this.signIns.create(owner, dto);
  }

  @Put(':id')
  @RequiresRemoteDesktops()
  @ApiOperation({
    summary:
      'Changes a saved sign-in, everywhere the caller uses it. Without a secret the saved one stays. Refused as for a new one.',
  })
  @ApiOkResponse({ standardSchema: savedSignInSchema })
  update(
    @OwnerParam() owner: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: saveSignInSchema }) dto: SaveSignIn,
  ): Promise<SavedSignIn> {
    return this.signIns.update(owner, id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiOperation({
    summary:
      'Deletes a saved sign-in. Connections that used it ask for the sign-in again.',
  })
  @ApiNoContentResponse()
  remove(
    @OwnerParam() owner: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    return this.signIns.remove(owner, id);
  }
}

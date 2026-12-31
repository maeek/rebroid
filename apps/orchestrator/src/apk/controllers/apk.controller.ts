import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import {
  apkChoicesQuerySchema,
  apkLibraryMutationSchema,
  apkLookupQuerySchema,
  apkOwnerQuerySchema,
  type ApkChoicesQuery,
  type ApkLibraryEntry,
  type ApkLibraryMutation,
  type ApkLibraryMutationResult,
  type ApkLookupQuery,
  type ApkOwnerQuery,
  type UploadedApk,
  type UploadedApkChoice,
} from '@rebroid/core/contracts/apks';
import type { FastifyRequest } from 'fastify';
import { presentUploadedApk } from '../dto/uploaded-apk-response.dto';
import { ApkCatalogService } from '../services/apk-catalog.service';
import { ApkLibraryService } from '../services/apk-library.service';

const apkUploadBody = {
  schema: {
    type: 'object',
    required: ['apk'],
    properties: {
      apk: { type: 'string', format: 'binary' },
    },
  },
};

@Controller('apk-uploads')
export class ApkController {
  constructor(
    private readonly apk: ApkCatalogService,
    private readonly library: ApkLibraryService,
  ) {}

  @Get('library')
  listLibrary(): Promise<ApkLibraryEntry[]> {
    return this.library.list();
  }

  @Post('library')
  mutateLibrary(
    @Body({ schema: apkLibraryMutationSchema }) input: ApkLibraryMutation,
  ): Promise<ApkLibraryMutationResult> {
    return this.library.mutate(input);
  }

  @Post()
  async upload(
    @Req() request: FastifyRequest,
    @Query({ schema: apkOwnerQuerySchema }) query: ApkOwnerQuery,
  ): Promise<UploadedApk> {
    return presentUploadedApk(
      await this.apk.upload(request.raw, query.ownerUserId),
    );
  }

  @Post('library/upload')
  async uploadShared(@Req() request: FastifyRequest): Promise<UploadedApk> {
    return presentUploadedApk(await this.apk.uploadShared(request.raw));
  }

  @Get()
  async list(
    @Query({ schema: apkOwnerQuerySchema }) query: ApkOwnerQuery,
  ): Promise<UploadedApk[]> {
    return (await this.apk.list(query.ownerUserId)).map(presentUploadedApk);
  }

  @Get('choices')
  choices(
    @Query({ schema: apkChoicesQuerySchema }) query: ApkChoicesQuery,
  ): Promise<UploadedApkChoice[]> {
    return this.apk.listChoices(query.ownerUserId);
  }

  @Get('lookup')
  async lookup(
    @Query({ schema: apkLookupQuerySchema }) query: ApkLookupQuery,
  ): Promise<UploadedApk | null> {
    const upload = await this.apk.findBySha256(query.sha256, query.ownerUserId);
    return upload && presentUploadedApk(upload);
  }

  @Get('selection/:id')
  async selection(
    @Param('id') id: string,
    @Query({ schema: apkOwnerQuerySchema }) query: ApkOwnerQuery,
  ): Promise<UploadedApk> {
    return presentUploadedApk(
      await this.apk.getForOwner(id, query.ownerUserId),
    );
  }

  @Delete(':id')
  async remove(@Param('id') id: string): Promise<UploadedApk> {
    return presentUploadedApk(await this.apk.remove(id));
  }
}

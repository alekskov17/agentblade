import { Body, Controller, Delete, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { CreateKnowledgeSourceDto } from '../common/dto/create-knowledge-source.dto';
import { RagSearchDto } from '../common/dto/rag-search.dto';
import { IngestIndexedFileDto } from '../common/dto/ingest-indexed-file.dto';
import { MarkDeletedFilesDto } from '../common/dto/mark-deleted-files.dto';
import {
  ExternalRagFileBatchDto,
  ExternalRagFileDto,
  ExternalRagProjectSearchDto,
} from '../common/dto/external-rag-file.dto';
import { UpsertExternalRagProjectDto } from '../common/dto/external-rag-project.dto';
import { RagService } from './rag.service';
import { ExternalRagApiKeyGuard } from './external-rag-api-key.guard';
import { UpdateExternalRagProjectKeyDto } from '../common/dto/update-external-rag-project-key.dto';
import { UpdateRagProjectMetadataDto } from '../common/dto/update-rag-project-metadata.dto';
import { Public } from '../auth/public.decorator';

@Controller('rag')
export class RagController {
  constructor(private readonly ragService: RagService) {}

  @Post('sources')
  async createSource(@Body() body: CreateKnowledgeSourceDto) {
    return this.ragService.createSource(body);
  }

  @Get('sources')
  async listSources(@Query('projectId') projectId?: string) {
    return { items: await this.ragService.listSources(projectId) };
  }

  @Get('projects')
  async listRagProjects() {
    return { items: await this.ragService.listRagProjects() };
  }

  @Get('projects/:projectId')
  async getRagProject(@Param('projectId') projectId: string) {
    return await this.ragService.getRagProjectStats(projectId);
  }

  @Post('projects/:projectId/metadata')
  async updateRagProjectMetadata(
    @Param('projectId') projectId: string,
    @Body() body: UpdateRagProjectMetadataDto,
  ) {
    return this.ragService.updateRagProjectMetadata(projectId, body);
  }

  @Post('projects/:projectId/external-auth')
  async setExternalProjectApiKey(
    @Param('projectId') projectId: string,
    @Body() body: UpdateExternalRagProjectKeyDto,
  ) {
    return this.ragService.setExternalProjectApiKey(projectId, body.projectApiKey);
  }

  @Post('projects/:projectId/external-auth/regenerate')
  async regenerateExternalProjectApiKey(@Param('projectId') projectId: string) {
    return this.ragService.regenerateExternalProjectApiKey(projectId);
  }

  @Delete('projects/:projectId/external-auth')
  async clearExternalProjectApiKey(@Param('projectId') projectId: string) {
    return this.ragService.clearExternalProjectApiKey(projectId);
  }

  @Get('sources/:id')
  async getSource(@Param('id') id: string) {
    return this.ragService.getSourceDetail(id);
  }

  @Get('sources/:id/files')
  async listFiles(@Param('id') id: string) {
    return { items: await this.ragService.listFiles(id) };
  }

  @Post('sources/:id/index')
  async index(@Param('id') id: string) {
    return this.ragService.enqueueIndex(id);
  }

  @Delete('sources/:id')
  async deleteSource(@Param('id') id: string) {
    return this.ragService.deleteSource(id);
  }

  // Internal endpoints called by the worker during an index pass — not part
  // of the public agent-facing surface, but kept on the same controller
  // since they share the RagService and DTOs.
  @Post('sources/:id/complete')
  async complete(@Param('id') id: string, @Body() body: { errorText?: string }) {
    return this.ragService.completeIndex(id, body.errorText);
  }

  @Post('sources/:id/files')
  async ingestFile(@Param('id') id: string, @Body() body: IngestIndexedFileDto) {
    return this.ragService.ingestFile(id, body);
  }

  @Post('sources/:id/files/deleted')
  async markDeleted(@Param('id') id: string, @Body() body: MarkDeletedFilesDto) {
    return this.ragService.markDeletedFiles(id, body);
  }

  @Post('search')
  async search(@Body() body: RagSearchDto) {
    return this.ragService.search(body);
  }

  @UseGuards(ExternalRagApiKeyGuard)
  @Public()
  @Post('external/projects/upsert')
  async upsertExternalProject(@Body() body: UpsertExternalRagProjectDto) {
    return this.ragService.upsertExternalProject(body);
  }

  @UseGuards(ExternalRagApiKeyGuard)
  @Public()
  @Post('external/projects/:projectId/files')
  async ingestExternalFile(
    @Param('projectId') projectId: string,
    @Body() body: ExternalRagFileDto,
  ) {
    return this.ragService.ingestExternalFile(projectId, body);
  }

  @UseGuards(ExternalRagApiKeyGuard)
  @Public()
  @Post('external/projects/:projectId/files/batch')
  async ingestExternalFilesBatch(
    @Param('projectId') projectId: string,
    @Body() body: ExternalRagFileBatchDto,
  ) {
    return this.ragService.ingestExternalFilesBatch(projectId, body);
  }

  @UseGuards(ExternalRagApiKeyGuard)
  @Public()
  @Post('external/projects/:projectId/files/deleted')
  async deleteExternalFiles(
    @Param('projectId') projectId: string,
    @Body() body: MarkDeletedFilesDto,
  ) {
    return this.ragService.deleteExternalFiles(projectId, body);
  }

  @UseGuards(ExternalRagApiKeyGuard)
  @Public()
  @Post('external/projects/:projectId/search')
  async searchExternalProject(
    @Param('projectId') projectId: string,
    @Body() body: ExternalRagProjectSearchDto,
  ) {
    return this.ragService.searchExternalProject(projectId, body);
  }
}

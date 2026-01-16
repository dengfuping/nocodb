import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { GlobalGuard } from '~/guards/global/global.guard';
import { MetaApiLimiterGuard } from '~/guards/meta-api-limiter.guard';
import { Acl } from '~/middlewares/extract-ids/extract-ids.middleware';
import { TenantContext } from '~/decorators/tenant-context.decorator';
import { NcContext } from '~/interface/config';
import Source from '~/models/Source';
import { OceanbaseAIService } from '~/services/oceanbase-ai.service';
import { OceanbaseAIModelService } from '~/services/oceanbase-ai-model.service';
import { AIDataService } from '~/services/ai-data.service';

@Controller()
@UseGuards(MetaApiLimiterGuard, GlobalGuard)
export class OceanbaseAIController {
  constructor(
    private readonly oceanbaseAIService: OceanbaseAIService,
    private readonly oceanbaseAIModelService: OceanbaseAIModelService,
    private readonly aiDataService: AIDataService,
  ) {}

  /**
   * 列出可用的 AI 模型
   */
  @Get('/api/v2/oceanbase-ai/models')
  @Acl('dataRead', {
    scope: 'base',
  })
  async listModels(
    @TenantContext() context: NcContext,
    @Query('sourceId') sourceId: string,
  ) {
    const source = await Source.get(context, sourceId);
    return await this.oceanbaseAIModelService.listModels(context, source);
  }

  /**
   * 列出可用的 AI 模型端点
   */
  @Get('/api/v2/oceanbase-ai/endpoints')
  @Acl('dataRead', {
    scope: 'base',
  })
  async listEndpoints(
    @TenantContext() context: NcContext,
    @Query('sourceId') sourceId: string,
  ) {
    const source = await Source.get(context, sourceId);
    return await this.oceanbaseAIModelService.listEndpoints(context, source);
  }

  /**
   * 创建 AI 模型端点
   */
  @Post('/api/v2/oceanbase-ai/endpoints')
  @Acl('dataCreate', {
    scope: 'base',
  })
  async createEndpoint(
    @TenantContext() context: NcContext,
    @Body()
    body: {
      sourceId: string;
      endpointName: string;
      endpointUrl: string;
      endpointType: string;
      endpointAuth: Record<string, any>;
    },
  ) {
    const source = await Source.get(context, body.sourceId);
    return await this.oceanbaseAIModelService.createModelEndpoint(context, {
      source,
      endpointName: body.endpointName,
      endpointUrl: body.endpointUrl,
      endpointType: body.endpointType,
      endpointAuth: body.endpointAuth,
    });
  }

  /**
   * 创建 AI 模型
   */
  @Post('/api/v2/oceanbase-ai/models')
  @Acl('dataCreate', {
    scope: 'base',
  })
  async createModel(
    @TenantContext() context: NcContext,
    @Body()
    body: {
      sourceId: string;
      modelName: string;
      endpointName: string;
      modelType: 'COMPLETE' | 'EMBED' | 'RERANK';
    },
  ) {
    const source = await Source.get(context, body.sourceId);
    return await this.oceanbaseAIModelService.createModel(context, {
      source,
      modelName: body.modelName,
      endpointName: body.endpointName,
      modelType: body.modelType,
    });
  }

  /**
   * 生成 AI 内容（通过 Oceanbase AI Function）
   * 这个端点会被现有的 AI 数据生成服务调用
   * 返回 jobId 和状态，任务在后台异步处理
   */
  @Post('/api/v2/oceanbase-ai/tables/:modelId/columns/:columnId/generate')
  @Acl('dataUpdate', {
    scope: 'base',
  })
  async generateAIContent(
    @TenantContext() context: NcContext,
    @Param('modelId') modelId: string,
    @Param('columnId') columnId: string,
    @Body() body: { rowIds: string[] },
  ) {
    return await this.aiDataService.generateAIContent(context, {
      modelId,
      columnId,
      rowIds: body.rowIds,
    });
  }

  /**
   * 查询 AI 生成任务的状态
   */
  @Get('/api/v2/oceanbase-ai/jobs/:jobId/status')
  @Acl('dataRead', {
    scope: 'base',
  })
  async getJobStatus(
    @TenantContext() context: NcContext,
    @Param('jobId') jobId: string,
  ) {
    return await this.aiDataService.getJobStatus(context, jobId);
  }
}

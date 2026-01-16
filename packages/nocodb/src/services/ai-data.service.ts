import { forwardRef, Inject, Injectable } from '@nestjs/common';
import { OceanbaseAIService } from './oceanbase-ai.service';
import { OceanbaseAIModelService } from './oceanbase-ai-model.service';
import type { NcContext } from '~/interface/config';
import type Column from '~/models/Column';
import type Source from '~/models/Source';
import Model from '~/models/Model';
import OceanbaseAIColumn from '~/models/OceanbaseAIColumn';
import NcConnectionMgrv2 from '~/utils/common/NcConnectionMgrv2';
import { _wherePk } from '~/helpers/dbHelpers';
import { IJobsService } from '~/modules/jobs/jobs-service.interface';
import { JobTypes } from '~/interface/Jobs';

export interface AIGenerateParams {
  modelId: string;
  columnId: string;
  rowIds: string[];
}

@Injectable()
export class AIDataService {
  constructor(
    private readonly oceanbaseAIService: OceanbaseAIService,
    private readonly oceanbaseAIModelService: OceanbaseAIModelService,
    @Inject(forwardRef(() => 'JobsService'))
    private readonly jobsService: IJobsService,
  ) {}

  /**
   * 生成 AI 内容
   * 如果 rowIds 数量较多（>= 10），将任务提交到异步队列处理
   * 否则同步处理
   */
  async generateAIContent(
    context: NcContext,
    params: AIGenerateParams,
  ): Promise<Record<string, any>[]> {
    console.log('[AI Data Service] generateAIContent called:', {
      modelId: params.modelId,
      columnId: params.columnId,
      rowIdsCount: params.rowIds.length,
    });

    // 验证配置存在（异步任务中会再次获取）
    const oceanbaseAIColumn = await OceanbaseAIColumn.read(
      context,
      params.columnId,
    );

    if (!oceanbaseAIColumn) {
      throw new Error('Oceanbase AI column configuration not found');
    }

    // 所有生成都使用异步任务队列
    console.log('[AI Data Service] Adding job to queue...');
    console.log('[AI Data Service] Job data:', {
      modelId: params.modelId,
      columnId: params.columnId,
      rowIdsCount: params.rowIds.length,
      contextWorkspaceId: context.workspace_id,
      contextBaseId: context.base_id,
    });

    console.log('[AI Data Service] About to call jobsService.add...');
    let job;
    try {
      // 不提供自定义 jobId，让系统自动生成 nanoid，避免 ID 过长的问题
      job = await this.jobsService.add(
        JobTypes.OceanbaseAIGenerate,
        {
          modelId: params.modelId,
          columnId: params.columnId,
          rowIds: params.rowIds,
          context,
        },
        // 移除自定义 jobId，使用系统自动生成的 nanoid
      );
      console.log('[AI Data Service] jobsService.add completed');
    } catch (error) {
      console.error('[AI Data Service] Error calling jobsService.add:', error);
      console.error('[AI Data Service] Error stack:', error.stack);
      throw error;
    }

    console.log(
      '[AI Data Service] Job added to queue successfully:',
      job?.id || 'unknown',
    );
    console.log('[AI Data Service] Job details:', {
      id: job?.id,
      name: job?.name,
      data: job?.data,
      opts: job?.opts,
    });

    // 返回 jobId 和状态，供前端使用
    return {
      jobId: job?.id,
      status: 'queued', // 任务已加入队列
      rowIds: params.rowIds,
    } as any;
  }

  /**
   * 使用 Oceanbase AI 生成内容
   * 注意：此方法可以被任务队列 processor 调用
   * @param onProgress 可选的回调函数，在每行更新后调用，参数为已更新的行ID
   */
  public async generateWithOceanbaseAI(
    context: NcContext,
    params: {
      modelId: string;
      columnId: string;
      rowIds: string[];
      column: Column;
      oceanbaseAIColumn: OceanbaseAIColumn;
      table: Model;
      source: Source;
      onProgress?: (rowId: string, error?: string) => void | Promise<void>;
    },
  ): Promise<Record<string, any>[]> {
    console.log('[AI Data Service] generateWithOceanbaseAI called:', {
      modelId: params.modelId,
      columnId: params.columnId,
      rowIdsCount: params.rowIds.length,
      columnTitle: params.column.title,
      columnDtx: params.column.dtx,
      columnDtxp: params.column.dtxp,
    });

    // 根据场景类型构建提示词模板
    const promptTemplate = this.buildPromptTemplate(
      params.oceanbaseAIColumn,
      params.table,
    );

    // 获取行数据
    const rows = await this.getRowsData(
      context,
      params.modelId,
      params.rowIds,
      params.table,
      params.source,
    );

    // 为每行生成 AI 内容
    const results: Record<string, any>[] = [];

    // 解析引用字段 ID 列表
    const baseReferenceColumnIds: string[] = params.oceanbaseAIColumn
      .reference_columns
      ? JSON.parse(params.oceanbaseAIColumn.reference_columns)
      : [];

    // 自定义场景：如果 reference_columns 为空，从提示词模板中解析字段名
    let referenceColumnIds: string[] = [...baseReferenceColumnIds];
    if (
      params.oceanbaseAIColumn.scenario_type === 'customization' &&
      referenceColumnIds.length === 0 &&
      params.oceanbaseAIColumn.prompt_template
    ) {
      const userTemplate = params.oceanbaseAIColumn.prompt_template;
      // 提取所有 {字段名} 占位符
      const placeholders = userTemplate.match(/\{([^}]+)\}/g) || [];
      const uniqueFieldNames = [
        ...new Set(placeholders.map((p) => p.replace(/[{}]/g, ''))),
      ];

      // 根据字段名查找对应的列 ID，保持顺序
      referenceColumnIds = [];
      for (const fieldName of uniqueFieldNames) {
        const column = params.table.columns.find((c) => c.title === fieldName);
        if (column && !referenceColumnIds.includes(column.id)) {
          referenceColumnIds.push(column.id);
        }
      }
    }

    // 如果有源字段，优先使用源字段
    if (params.oceanbaseAIColumn.source_field_id) {
      referenceColumnIds.unshift(params.oceanbaseAIColumn.source_field_id);
    }

    // 获取或验证 model_key
    let modelKey = params.oceanbaseAIColumn.model_key;
    if (!modelKey) {
      // 如果 model_key 为空，尝试获取默认模型
      try {
        const models = await this.oceanbaseAIModelService.listModels(
          context,
          params.source,
        );
        if (models && models.length > 0) {
          // 优先使用标记为默认的模型，否则使用第一个
          const defaultModel = models.find((m) => m.is_default) || models[0];
          modelKey = defaultModel.model_name;
        }
      } catch (error) {
        // 如果获取模型列表失败，继续使用 null，后续会抛出错误
      }

      if (!modelKey) {
        throw new Error(
          'Model key is required for Oceanbase AI generation. Please configure a model in the AI field settings.',
        );
      }
    }

    // 获取字段的最大长度（在循环外获取一次即可）
    const maxLength = this.getColumnMaxLength(params.column);

    // 获取 BaseModel 实例（在循环外获取一次即可）
    const baseModel = await Model.getBaseModelSQL(context, {
      id: params.modelId,
      dbDriver: await NcConnectionMgrv2.get(params.source),
      source: params.source,
    });

    // 获取主键列（在循环外获取一次即可）
    const pkColumns = params.table.columns.filter((c) => c.pk);

    // 并发处理函数：处理单行数据
    const processRow = async (row: Record<string, any>) => {
      try {
        // 提取引用字段的值（按顺序）
        const refValues = referenceColumnIds.map((colId) => {
          const col = params.table.columns.find((c) => c.id === colId);
          return col ? String(row[col.title] || '') : '';
        });

        // 调用 OceanBase AI Function
        const aiResult = await this.oceanbaseAIService.generateContent(
          context,
          {
            source: params.source,
            modelKey,
            promptTemplate,
            referenceValues: refValues,
            usePromptFunction: true,
            parameters: params.oceanbaseAIColumn.parameters
              ? JSON.parse(params.oceanbaseAIColumn.parameters)
              : undefined,
          },
        );

        // 截断逻辑：考虑字节长度（对于 UTF-8，中文字符可能占用 3-4 字节）
        let truncatedResult = aiResult;
        if (maxLength && typeof aiResult === 'string') {
          // 先按字符长度截断
          if (aiResult.length > maxLength) {
            truncatedResult = aiResult.substring(0, maxLength);
          }

          // 检查字节长度（VARCHAR 可能按字节计算）
          const byteLength = Buffer.byteLength(truncatedResult, 'utf8');
          if (byteLength > maxLength) {
            // 需要按字节截断
            let byteTruncated = '';
            let currentByteLength = 0;
            for (let i = 0; i < truncatedResult.length; i++) {
              const char = truncatedResult[i];
              const charByteLength = Buffer.byteLength(char, 'utf8');
              if (currentByteLength + charByteLength > maxLength) {
                break;
              }
              byteTruncated += char;
              currentByteLength += charByteLength;
            }
            truncatedResult = byteTruncated;
          }
        }

        // 最终验证：确保更新数据不会超过字段长度（按字节）
        let finalValue = truncatedResult;
        if (typeof truncatedResult === 'string' && maxLength) {
          const finalByteLength = Buffer.byteLength(finalValue, 'utf8');
          if (finalByteLength > maxLength) {
            // 强制按字节截断
            let byteTruncated = '';
            let currentByteLength = 0;
            for (let i = 0; i < finalValue.length; i++) {
              const char = finalValue[i];
              const charByteLength = Buffer.byteLength(char, 'utf8');
              if (currentByteLength + charByteLength > maxLength) {
                break;
              }
              byteTruncated += char;
              currentByteLength += charByteLength;
            }
            finalValue = byteTruncated;
          }
        }

        // 更新行数据（只更新目标列，排除系统列）
        const updatedRow: Record<string, any> = {};
        // 只包含需要更新的列（目标列）
        updatedRow[params.column.title] = finalValue;
        // 保留主键用于更新
        for (const pkCol of pkColumns) {
          if (row[pkCol.title] !== undefined) {
            updatedRow[pkCol.title] = row[pkCol.title];
          }
        }

        // 立即更新单条记录到数据库
        await baseModel.bulkUpdate([updatedRow], {
          cookie: {} as any, // 传递空对象以支持 audit 功能
          throwExceptionIfNotExist: false,
        });

        // 提取主键值（用于标识已更新的行）
        // 使用与前端 extractPkFromRow 相同的格式：多个主键用 ___ 连接，单个主键直接返回字符串
        let rowId: string;
        if (pkColumns.length > 1) {
          // 多个主键：使用 ___ 连接，并转义 _ 为 \_
          rowId = pkColumns
            .map((pk) => {
              const value = updatedRow[pk.title];
              return value !== null && value !== undefined
                ? String(value).replaceAll('_', '\\_')
                : null;
            })
            .join('___');
        } else if (pkColumns.length === 1) {
          // 单个主键：直接返回字符串
          const id = updatedRow[pkColumns[0].title];
          rowId = id === null || id === undefined ? '' : `${id}`;
        } else {
          rowId = '';
        }

        // 调用进度回调（成功）
        if (params.onProgress) {
          await params.onProgress(rowId);
        }

        console.log(`[AI Data Service] Row updated immediately: ${rowId}`);
        return updatedRow;
      } catch (error: any) {
        console.error(
          `[AI Data Service] Failed to generate and update row:`,
          error,
        );
        // 调用进度回调（失败）
        if (params.onProgress) {
          let rowId: string;
          if (pkColumns.length > 1) {
            rowId = pkColumns
              .map((pk) => {
                const value = row[pk.title];
                return value !== null && value !== undefined
                  ? String(value).replaceAll('_', '\\_')
                  : null;
              })
              .join('___');
          } else if (pkColumns.length === 1) {
            const id = row[pkColumns[0].title];
            rowId =
              id === null || id === undefined
                ? ''
                : `${row[pkColumns[0].title]}`;
          } else {
            rowId = '';
          }
          await params.onProgress(rowId, error?.message || 'Unknown error');
        }
        // 返回 null 表示处理失败
        return null;
      }
    };

    // 并发批量处理：真正的异步并发，每行完成后立即更新进度和数据库
    // 使用 Promise 队列控制并发数，避免过多并发请求
    const CONCURRENCY = 10; // 并发处理 10 条记录（可根据实际情况调整）
    const runningPromises = new Set<Promise<Record<string, any> | null>>();

    // 处理单行并控制并发
    const processRowWithConcurrency = async (row: Record<string, any>) => {
      // 等待直到有可用的并发槽位
      while (runningPromises.size >= CONCURRENCY) {
        await Promise.race(runningPromises);
      }

      const promise = processRow(row)
        .catch((error: any) => {
          console.error('[AI Data Service] Error in processRow:', error);
          return null;
        })
        .finally(() => {
          runningPromises.delete(promise);
        });

      runningPromises.add(promise);
      return promise;
    };

    // 启动所有行的处理（真正的并发，不等待批次）
    // 所有行同时开始处理，但通过并发控制限制同时运行的数量
    const allPromises = rows.map((row) => processRowWithConcurrency(row));

    // 等待所有任务完成，并收集结果
    const allResults = await Promise.allSettled(allPromises);
    for (const result of allResults) {
      if (result.status === 'fulfilled' && result.value) {
        results.push(result.value);
      }
    }

    return results;
  }

  /**
   * 根据场景类型构建提示词模板
   * 对于自定义场景，将用户输入的 {字段名} 格式转换为 {0}, {1} 等索引格式
   */
  private buildPromptTemplate(
    oceanbaseAIColumn: OceanbaseAIColumn,
    table: Model,
  ): string {
    const scenarioType = oceanbaseAIColumn.scenario_type;

    // 自定义场景：使用用户提供的提示词模板
    if (scenarioType === 'customization' && oceanbaseAIColumn.prompt_template) {
      const userTemplate = oceanbaseAIColumn.prompt_template;
      // 提取所有 {字段名} 占位符
      const placeholders = userTemplate.match(/\{([^}]+)\}/g) || [];
      const uniqueFieldNames = [
        ...new Set(placeholders.map((p) => p.replace(/[{}]/g, ''))),
      ];

      // 查找对应的列，并转换为索引格式
      // 将 {字段名} 格式转换为 {0}, {1} 等索引格式
      let convertedTemplate = userTemplate;
      const fieldNameToIndex = new Map<string, number>();
      let index = 0;

      for (const fieldName of uniqueFieldNames) {
        // 尝试通过 title 查找列
        const column = table.columns.find((c) => c.title === fieldName);
        if (column) {
          if (!fieldNameToIndex.has(fieldName)) {
            fieldNameToIndex.set(fieldName, index++);
          }
          const placeholderIndex = fieldNameToIndex.get(fieldName);
          // 将 {字段名} 替换为 {索引}
          convertedTemplate = convertedTemplate.replace(
            new RegExp(`\\{${fieldName}\\}`, 'g'),
            `{${placeholderIndex}}`,
          );
        }
      }

      return convertedTemplate;
    }

    // 其他场景：根据场景类型和源字段构建提示词
    const sourceFieldId = oceanbaseAIColumn.source_field_id;
    if (!sourceFieldId) {
      throw new Error('Source field ID is required for this scenario');
    }

    const sourceField = table.columns.find((c) => c.id === sourceFieldId);
    if (!sourceField) {
      throw new Error(`Source field not found: ${sourceFieldId}`);
    }

    let basePrompt = '';

    switch (scenarioType) {
      case 'summary':
        basePrompt = `Summarize the following text: {0}`;
        break;
      case 'translation': {
        const targetLanguage = oceanbaseAIColumn.target_language || 'English';
        basePrompt = `Translate the following text to ${targetLanguage}: {0}`;
        break;
      }
      case 'extraction':
        basePrompt = `Extract key information from the following text: {0}`;
        break;
      case 'improvement':
        basePrompt = `Improve and rewrite the following text: {0}`;
        break;
      case 'classification':
        basePrompt = `Classify the following text into appropriate categories: {0}`;
        break;
      case 'rating':
        basePrompt = `Rate the following content on a scale of 1-10: {0}`;
        break;
      case 'tag':
        basePrompt = `Generate relevant tags for the following text: {0}`;
        break;
      case 'imageGeneration':
        basePrompt = `Generate an image based on the following description: {0}`;
        break;
      default:
        throw new Error(`Unsupported scenario type: ${scenarioType}`);
    }

    // 添加附加提示词
    if (oceanbaseAIColumn.attach_prompt) {
      basePrompt += `\n\nAdditional instructions: ${oceanbaseAIColumn.attach_prompt}`;
    }

    return basePrompt;
  }

  /**
   * 获取引用字段的值
   */
  private async getReferenceValues(
    oceanbaseAIColumn: OceanbaseAIColumn,
    table: Model,
    rowIds: string[],
  ): Promise<string[][]> {
    const referenceColumnIds: string[] = oceanbaseAIColumn.reference_columns
      ? JSON.parse(oceanbaseAIColumn.reference_columns)
      : [];

    // 如果有源字段，优先使用源字段
    if (oceanbaseAIColumn.source_field_id) {
      referenceColumnIds.unshift(oceanbaseAIColumn.source_field_id);
    }

    // 获取行数据
    const rows = await this.getRowsData(
      {} as NcContext,
      table.id,
      rowIds,
      table,
      {} as Source,
    );

    // 为每行提取引用字段的值
    return rows.map((row) => {
      return referenceColumnIds.map((colId) => {
        const col = table.columns.find((c) => c.id === colId);
        return col ? String(row[col.title] || '') : '';
      });
    });
  }

  /**
   * 获取行数据
   */
  private async getRowsData(
    context: NcContext,
    modelId: string,
    rowIds: string[],
    table: Model,
    source: Source,
  ): Promise<Record<string, any>[]> {
    // 使用 BaseModelSqlv2 获取行数据
    const baseModel = await Model.getBaseModelSQL(context, {
      id: modelId,
      dbDriver: await NcConnectionMgrv2.get(source),
      source,
    });

    const rows: Record<string, any>[] = [];
    for (const rowId of rowIds) {
      try {
        const row = await baseModel.readByPk(rowId, false, {});
        if (row) {
          rows.push(row);
        }
      } catch (error) {
        console.error(`Failed to read row ${rowId}:`, error);
      }
    }
    return rows;
  }

  /**
   * 批量更新行数据
   */
  private async bulkUpdateRows(
    context: NcContext,
    modelId: string,
    rows: Record<string, any>[],
    table: Model,
    source: Source,
  ): Promise<void> {
    // 使用 BaseModelSqlv2 批量更新行数据
    const baseModel = await Model.getBaseModelSQL(context, {
      id: modelId,
      dbDriver: await NcConnectionMgrv2.get(source),
      source,
    });

    await baseModel.bulkUpdate(rows, {
      cookie: {} as any, // 传递空对象以支持 audit 功能
      throwExceptionIfNotExist: false,
    });
  }

  /**
   * 获取字段的最大长度
   * 对于 VARCHAR 类型，从 dtxp 中提取长度
   * 对于 TEXT 类型，返回 null（无限制或使用数据库默认限制）
   */
  private getColumnMaxLength(column: Column): number | null {
    // 调试日志：输出字段的完整信息
    console.log('[AI Data Service] getColumnMaxLength - Column details:', {
      id: column.id,
      title: column.title,
      dtx: column.dtx,
      dtxp: column.dtxp,
      dtxs: column.dtxs,
      colOptions: column.colOptions,
    });

    if (!column.dtxp) {
      console.log('[AI Data Service] No dtxp found, returning null');
      return null;
    }

    // dtxp 可能是逗号分隔的值，第一个值通常是长度
    // 例如：dtxp = "255" 或 "255,0" 表示 VARCHAR(255)
    const dtxpParts = column.dtxp.split(',');
    const firstPart = dtxpParts[0]?.trim();

    if (!firstPart) {
      console.log('[AI Data Service] Empty dtxp first part, returning null');
      return null;
    }

    // 尝试解析为数字
    const length = parseInt(firstPart, 10);
    if (!isNaN(length) && length > 0) {
      console.log('[AI Data Service] Found max length:', length);
      return length;
    }

    // 如果无法解析长度，返回 null（表示无限制或使用数据库默认）
    console.log(
      '[AI Data Service] Could not parse length from dtxp, returning null',
    );
    return null;
  }

  /**
   * 查询任务状态
   * 优先从 Redis 读取进度信息，内存 Map 作为缓存层
   * 如果 Redis 和内存都没有，从 BullMQ 获取状态
   */
  async getJobStatus(
    context: NcContext,
    jobId: string,
  ): Promise<{
    jobId: string;
    status: string;
    progress?: {
      completedRowIds?: string[];
      total?: number;
      completed?: number;
      failedRowIds?: string[];
      errors?: Record<string, string>;
    };
    error?: string;
  }> {
    try {
      // 1. 优先从 Redis 获取进度信息（持久化存储）
      const { OceanbaseAIProgressService } = await import(
        '~/services/oceanbase-ai-progress.service'
      );
      const progressService = new OceanbaseAIProgressService();
      const redisProgress = await progressService.getProgress(jobId);

      if (redisProgress) {
        // 从 BullMQ 获取任务状态
        const jobStatusResult = await this.jobsService.jobStatus(jobId);
        const state = jobStatusResult
          ? (jobStatusResult as unknown as { state: string }).state
          : redisProgress.completed >= redisProgress.total
          ? 'completed'
          : 'unknown';

        return {
          jobId,
          status: state,
          progress: {
            completedRowIds: redisProgress.completedRowIds,
            total: redisProgress.total,
            completed: redisProgress.completed,
            failedRowIds: redisProgress.failedRowIds,
            errors: redisProgress.errors,
          },
        };
      }

      // 2. 如果 Redis 没有，尝试从内存 Map 获取（热数据缓存）
      const processorModule = await import(
        '~/modules/jobs/jobs/oceanbase-ai-generate/oceanbase-ai-generate.processor'
      );
      const jobCompletedRowIdsMap = (processorModule as any)
        .jobCompletedRowIdsMap;
      const completedRowIds = jobCompletedRowIdsMap?.get?.(jobId) || [];

      // 从 BullMQ 获取任务状态
      const jobStatusResult = await this.jobsService.jobStatus(jobId);
      if (jobStatusResult) {
        const result = jobStatusResult as unknown as {
          state: string;
          progress: any;
        };
        const state = String(result.state);
        return {
          jobId,
          status: state,
          progress: {
            completedRowIds,
          },
        };
      }

      // 3. 如果内存中有已完成的 rowId 列表，说明任务刚完成
      if (completedRowIds.length > 0) {
        return {
          jobId,
          status: 'completed',
          progress: {
            completedRowIds,
          },
        };
      }

      // 4. 否则返回 unknown，让前端重新加载数据验证
      return {
        jobId,
        status: 'unknown',
      };
    } catch (error) {
      console.error('[AI Data Service] Error getting job status:', error);
      return {
        jobId,
        status: 'error',
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }
}

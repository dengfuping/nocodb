import { forwardRef, Inject, Injectable, Logger } from '@nestjs/common';
import type { Job } from 'bull';
import type { JobData } from '~/interface/Jobs';
import type { NcContext } from '~/interface/config';
import { AIDataService } from '~/services/ai-data.service';
import { OceanbaseAIProgressService } from '~/services/oceanbase-ai-progress.service';
import Column from '~/models/Column';
import Model from '~/models/Model';
import Source from '~/models/Source';
import OceanbaseAIColumn from '~/models/OceanbaseAIColumn';
import { IJobsService } from '~/modules/jobs/jobs-service.interface';

const logger = new Logger('oceanbase-ai-generate');

// 维护已完成的 rowId 列表（用于前端实时更新，作为热数据缓存）
// Redis 作为主要存储，内存 Map 作为缓存层
export const jobCompletedRowIdsMap = new Map<string, string[]>();

export interface OceanbaseAIGenerateJobData extends JobData {
  modelId: string;
  columnId: string;
  rowIds: string[];
}

@Injectable()
export class OceanbaseAIGenerateProcessor {
  constructor(
    @Inject(forwardRef(() => AIDataService))
    private readonly aiDataService: AIDataService,
    @Inject('JobsService')
    private readonly jobsService: IJobsService,
    private readonly progressService: OceanbaseAIProgressService,
  ) {}

  async job(job: Job<OceanbaseAIGenerateJobData>) {
    const { modelId, columnId, rowIds } = job.data;
    const jobId = String(job.id);

    logger.log(
      `Processing Oceanbase AI generation job: jobId=${jobId}, modelId=${modelId}, columnId=${columnId}, rowIds=${rowIds.length}`,
    );

    // 批量更新定时器（在函数级别定义，以便在 catch 块中访问）
    let batchUpdateTimer: NodeJS.Timeout | null = null;

    try {
      // 使用 JobData 中的 context
      const context: NcContext = job.data.context;

      // 获取必要的模型信息
      const column = await Column.get(context, { colId: columnId });
      const oceanbaseAIColumn = await OceanbaseAIColumn.read(context, columnId);
      const table = await Model.get(context, modelId);
      await table.getColumns(context);
      const source = await Source.get(context, table.source_id);

      if (!oceanbaseAIColumn) {
        throw new Error('Oceanbase AI column configuration not found');
      }

      // 维护已完成的 rowId 列表（用于前端实时更新）
      const completedRowIdSet = new Set<string>();
      const failedRows: Array<{ rowId: string; error: string }> = [];

      // 批量更新配置：每完成 N 行或每 X 秒更新一次 Redis
      const BATCH_UPDATE_SIZE = 5; // 每完成 5 行更新一次 Redis
      const BATCH_UPDATE_INTERVAL = 2000; // 每 2 秒更新一次 Redis
      let pendingRowIds: string[] = [];
      let lastUpdateTime = Date.now();

      // 初始化进度信息（Redis + 内存缓存）
      await this.progressService.initializeProgress(jobId, rowIds.length);
      jobCompletedRowIdsMap.set(jobId, []);

      // 批量更新到 Redis 的函数
      const flushBatchUpdate = async () => {
        if (pendingRowIds.length > 0 || failedRows.length > 0) {
          await this.progressService.batchUpdateProgress(
            jobId,
            pendingRowIds,
            failedRows,
          );
          // 更新内存缓存
          jobCompletedRowIdsMap.set(jobId, Array.from(completedRowIdSet));
          pendingRowIds = [];
          failedRows.length = 0; // 清空已处理的失败记录
          lastUpdateTime = Date.now();
        }
      };

      // 清理函数：任务完成后清理
      const cleanup = async () => {
        // 最后一次批量更新
        await flushBatchUpdate();

        // 清理内存缓存（延迟清理，给前端一些时间查询）
        setTimeout(() => {
          jobCompletedRowIdsMap.delete(jobId);
          logger.debug(`Cleaned up completed rowIds for job ${jobId}`);
        }, 5 * 60 * 1000); // 5分钟后清理内存

        // Redis 数据由 TTL 自动清理（24 小时）
        // 可选：立即删除 Redis 数据（如果任务已完成）
        // await this.progressService.deleteProgress(jobId);
      };

      // 更新已完成的 rowId 列表（批量更新策略）
      const updateCompletedRowIds = async (rowId: string, error?: string) => {
        if (error) {
          // 记录失败的行
          failedRows.push({ rowId, error });
        } else {
          // 记录成功的行
          if (!completedRowIdSet.has(rowId)) {
            completedRowIdSet.add(rowId);
            pendingRowIds.push(rowId);
          }
        }

        // 立即更新内存缓存（用于前端实时查询）
        jobCompletedRowIdsMap.set(jobId, Array.from(completedRowIdSet));

        // 批量更新策略：达到批量大小或超过时间间隔时更新 Redis
        const shouldFlush =
          pendingRowIds.length >= BATCH_UPDATE_SIZE ||
          Date.now() - lastUpdateTime >= BATCH_UPDATE_INTERVAL;

        if (shouldFlush) {
          await flushBatchUpdate();
          // 清除定时器
          if (batchUpdateTimer) {
            clearTimeout(batchUpdateTimer);
            batchUpdateTimer = null;
          }
        } else if (!batchUpdateTimer) {
          // 设置定时器，确保定期更新
          batchUpdateTimer = setTimeout(() => {
            flushBatchUpdate();
            batchUpdateTimer = null;
          }, BATCH_UPDATE_INTERVAL);
        }

        logger.debug(
          `Row ${rowId} ${error ? 'failed' : 'completed'}, total: ${
            completedRowIdSet.size
          }/${rowIds.length}`,
        );
      };

      // 直接调用内部方法进行生成
      // 传递 onProgress 回调，在每行更新后记录已完成的 rowId
      const results = await this.aiDataService.generateWithOceanbaseAI(
        context,
        {
          modelId,
          columnId,
          rowIds,
          column,
          oceanbaseAIColumn,
          table,
          source,
          onProgress: updateCompletedRowIds,
        },
      );

      // 任务完成后，最后一次批量更新并清理
      if (batchUpdateTimer) {
        clearTimeout(batchUpdateTimer);
        batchUpdateTimer = null;
      }
      await cleanup();

      logger.log(
        `Successfully generated AI content: ${completedRowIdSet.size}/${rowIds.length} rows completed, ${results.length} results returned`,
      );

      return results;
    } catch (error) {
      logger.error(
        `Error processing Oceanbase AI generation job: ${error.message}`,
        error,
      );
      // 任务失败时，清理资源
      if (batchUpdateTimer) {
        clearTimeout(batchUpdateTimer);
        batchUpdateTimer = null;
      }
      // 保留失败任务的进度信息，供调试使用（Redis TTL 会自动清理）
      throw error;
    }
  }
}

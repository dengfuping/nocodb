import { Injectable, Logger } from '@nestjs/common';
import NocoCache from '~/cache/NocoCache';

const logger = new Logger('OceanbaseAIProgressService');

/**
 * AI 生成任务进度信息接口
 */
export interface AIProgressInfo {
  total: number;
  completed: number;
  completedRowIds: string[];
  failedRowIds: string[];
  errors: Record<string, string>;
  startedAt: string;
  lastUpdatedAt: string;
}

/**
 * Oceanbase AI 生成任务进度管理服务
 * 使用 Redis 存储任务进度，避免产生大量数据库记录
 */
@Injectable()
export class OceanbaseAIProgressService {
  private readonly REDIS_KEY_PREFIX = 'oceanbase-ai-progress';
  private readonly TTL_SECONDS = 24 * 60 * 60; // 24 小时 TTL

  /**
   * 获取 Redis key
   */
  private getRedisKey(jobId: string): string {
    return `${this.REDIS_KEY_PREFIX}:${jobId}`;
  }

  /**
   * 初始化任务进度
   */
  async initializeProgress(
    jobId: string,
    total: number,
  ): Promise<AIProgressInfo> {
    const progress: AIProgressInfo = {
      total,
      completed: 0,
      completedRowIds: [],
      failedRowIds: [],
      errors: {},
      startedAt: new Date().toISOString(),
      lastUpdatedAt: new Date().toISOString(),
    };

    await NocoCache.setExpiring(
      this.getRedisKey(jobId),
      progress,
      this.TTL_SECONDS,
    );

    logger.debug(`Initialized progress for job ${jobId}: ${total} rows`);
    return progress;
  }

  /**
   * 更新任务进度（批量更新策略）
   * @param jobId 任务 ID
   * @param completedRowId 已完成的 rowId
   * @param error 可选的错误信息
   */
  async updateProgress(
    jobId: string,
    completedRowId: string,
    error?: string,
  ): Promise<void> {
    try {
      const key = this.getRedisKey(jobId);
      const progress = (await NocoCache.get(
        key,
        'TYPE_OBJECT',
      )) as AIProgressInfo | null;

      if (!progress) {
        logger.warn(`Progress not found for job ${jobId}, initializing...`);
        // 如果进度不存在，尝试初始化（可能是在任务开始前查询）
        return;
      }

      // 更新进度信息
      if (error) {
        // 记录失败的行
        if (!progress.failedRowIds.includes(completedRowId)) {
          progress.failedRowIds.push(completedRowId);
          progress.errors[completedRowId] = error;
        }
      } else {
        // 记录成功的行
        if (!progress.completedRowIds.includes(completedRowId)) {
          progress.completedRowIds.push(completedRowId);
          progress.completed = progress.completedRowIds.length;
        }
      }

      progress.lastUpdatedAt = new Date().toISOString();

      // 更新 Redis（保持 TTL）
      await NocoCache.setExpiring(key, progress, this.TTL_SECONDS);

      logger.debug(
        `Updated progress for job ${jobId}: ${progress.completed}/${progress.total} completed`,
      );
    } catch (error) {
      logger.error(
        `Failed to update progress for job ${jobId}: ${error.message}`,
        error,
      );
      // 不抛出错误，避免影响主流程
    }
  }

  /**
   * 批量更新任务进度（减少 Redis 写入频率）
   * @param jobId 任务 ID
   * @param completedRowIds 已完成的 rowId 列表
   * @param failedRows 失败的行信息 { rowId: string, error: string }[]
   */
  async batchUpdateProgress(
    jobId: string,
    completedRowIds: string[],
    failedRows: Array<{ rowId: string; error: string }> = [],
  ): Promise<void> {
    try {
      const key = this.getRedisKey(jobId);
      const progress = (await NocoCache.get(
        key,
        'TYPE_OBJECT',
      )) as AIProgressInfo | null;

      if (!progress) {
        logger.warn(`Progress not found for job ${jobId}`);
        return;
      }

      // 批量更新已完成的 rowId
      for (const rowId of completedRowIds) {
        if (!progress.completedRowIds.includes(rowId)) {
          progress.completedRowIds.push(rowId);
        }
      }

      // 批量更新失败的行
      for (const { rowId, error } of failedRows) {
        if (!progress.failedRowIds.includes(rowId)) {
          progress.failedRowIds.push(rowId);
          progress.errors[rowId] = error;
        }
      }

      progress.completed = progress.completedRowIds.length;
      progress.lastUpdatedAt = new Date().toISOString();

      // 更新 Redis（保持 TTL）
      await NocoCache.setExpiring(key, progress, this.TTL_SECONDS);

      logger.debug(
        `Batch updated progress for job ${jobId}: ${progress.completed}/${progress.total} completed, ${progress.failedRowIds.length} failed`,
      );
    } catch (error) {
      logger.error(
        `Failed to batch update progress for job ${jobId}: ${error.message}`,
        error,
      );
      // 不抛出错误，避免影响主流程
    }
  }

  /**
   * 获取任务进度
   */
  async getProgress(jobId: string): Promise<AIProgressInfo | null> {
    try {
      const key = this.getRedisKey(jobId);
      const progress = (await NocoCache.get(
        key,
        'TYPE_OBJECT',
      )) as AIProgressInfo | null;
      return progress;
    } catch (error) {
      logger.error(
        `Failed to get progress for job ${jobId}: ${error.message}`,
        error,
      );
      return null;
    }
  }

  /**
   * 删除任务进度（任务完成后清理）
   */
  async deleteProgress(jobId: string): Promise<void> {
    try {
      const key = this.getRedisKey(jobId);
      await NocoCache.del(key);
      logger.debug(`Deleted progress for job ${jobId}`);
    } catch (error) {
      logger.error(
        `Failed to delete progress for job ${jobId}: ${error.message}`,
        error,
      );
    }
  }

  /**
   * 清理过期的任务进度（可选，Redis TTL 会自动清理）
   */
  async cleanupExpiredProgress(): Promise<void> {
    // Redis TTL 会自动清理过期数据，此方法可用于手动清理
    // 如果需要，可以实现扫描逻辑
    logger.debug('Cleanup expired progress (handled by Redis TTL)');
  }
}

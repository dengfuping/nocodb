import type { NcContext } from '~/interface/config';
import Noco from '~/Noco';
import NocoCache from '~/cache/NocoCache';
import { extractProps } from '~/helpers/extractProps';
import { CacheGetType, CacheScope, MetaTable } from '~/utils/globals';
import { Column } from '~/models/index';
import { NcError } from '~/helpers/catchError';

export default class OceanbaseAIColumn {
  id: string;

  fk_workspace_id?: string;
  base_id: string;
  fk_model_id: string;
  fk_column_id: string;

  // Oceanbase AI 配置
  scenario_type?: string; // AI 场景类型：summary, translation, extraction, improvement, customization, classification, rating, tag, imageGeneration
  model_key?: string; // Oceanbase 中注册的模型 key
  prompt_template?: string; // 提示词模板，使用 {0}, {1} 等占位符
  source_field_id?: string; // 源字段 ID（用于某些场景）
  target_language?: string; // 目标语言（用于翻译场景）
  attach_prompt?: string; // 附加提示词（用于某些场景）
  parameters?: string; // JSON 字符串，包含 temperature, top_p, max_tokens 等参数
  reference_columns?: string; // JSON 数组字符串，引用字段 ID 列表（用于索引占位符）
  attachment_field_ids?: string; // JSON 数组字符串，附件字段 ID 列表（用于自定义场景）
  error?: string;

  constructor(data: Partial<OceanbaseAIColumn>) {
    Object.assign(this, data);
  }

  public static castType(data: OceanbaseAIColumn): OceanbaseAIColumn {
    return data && new OceanbaseAIColumn(data);
  }

  public static async insert(
    context: NcContext,
    oceanbaseAIColumn: Partial<OceanbaseAIColumn> & {
      fk_model_id: string;
      fk_column_id: string;
    },
    ncMeta = Noco.ncMeta,
  ) {
    const insertObj = extractProps(oceanbaseAIColumn, [
      'fk_workspace_id',
      'base_id',
      'fk_model_id',
      'fk_column_id',
      'scenario_type',
      'model_key',
      'prompt_template',
      'source_field_id',
      'target_language',
      'attach_prompt',
      'parameters',
      'reference_columns',
      'attachment_field_ids',
      'error',
    ]);

    const column = await Column.get(
      context,
      {
        colId: insertObj.fk_column_id,
      },
      ncMeta,
    );

    if (!column) {
      NcError.fieldNotFound(insertObj.fk_column_id);
    }

    await ncMeta.metaInsert2(
      context.workspace_id,
      context.base_id,
      MetaTable.COL_AI,
      insertObj,
    );

    return this.read(context, oceanbaseAIColumn.fk_column_id, ncMeta);
  }

  public static async read(
    context: NcContext,
    columnId: string,
    ncMeta = Noco.ncMeta,
  ) {
    let column =
      columnId &&
      (await NocoCache.get(
        `${CacheScope.COL_AI}:${columnId}`,
        CacheGetType.TYPE_OBJECT,
      ));
    if (!column) {
      column = await ncMeta.metaGet2(
        context.workspace_id,
        context.base_id,
        MetaTable.COL_AI,
        { fk_column_id: columnId },
      );
      await NocoCache.set(`${CacheScope.COL_AI}:${columnId}`, column);
    }

    return column ? this.castType(column) : null;
  }

  public static async update(
    context: NcContext,
    columnId: string,
    oceanbaseAIColumn: Partial<OceanbaseAIColumn>,
    ncMeta = Noco.ncMeta,
  ) {
    const updateObj = extractProps(oceanbaseAIColumn, [
      'scenario_type',
      'model_key',
      'prompt_template',
      'source_field_id',
      'target_language',
      'attach_prompt',
      'parameters',
      'reference_columns',
      'attachment_field_ids',
      'error',
    ]);

    // set meta
    await ncMeta.metaUpdate(
      context.workspace_id,
      context.base_id,
      MetaTable.COL_AI,
      updateObj,
      {
        fk_column_id: columnId,
      },
    );

    await NocoCache.update(`${CacheScope.COL_AI}:${columnId}`, updateObj);
  }

  public static async delete(
    context: NcContext,
    columnId: string,
    ncMeta = Noco.ncMeta,
  ) {
    await ncMeta.metaDelete(
      context.workspace_id,
      context.base_id,
      MetaTable.COL_AI,
      {
        fk_column_id: columnId,
      },
    );

    await NocoCache.del(`${CacheScope.COL_AI}:${columnId}`);
  }
}

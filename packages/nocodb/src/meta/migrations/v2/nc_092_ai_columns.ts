import type { Knex } from 'knex';
import { MetaTable } from '~/utils/globals';

const up = async (knex: Knex) => {
  // 创建独立的 Oceanbase AI 字段配置表
  await knex.schema.createTable(MetaTable.COL_AI, (table) => {
    table.string('id', 20).primary();
    table.string('fk_workspace_id', 20);
    table.string('base_id', 20);
    table.string('fk_model_id', 20);
    table.string('fk_column_id', 20);

    // Oceanbase AI 配置字段
    table.string('scenario_type', 50); // AI 场景类型：summary, translation, extraction, improvement, customization, classification, rating, tag, imageGeneration
    table.string('model_key', 255); // Oceanbase 中注册的模型 key
    table.text('prompt_template'); // 提示词模板，使用 {0}, {1} 等占位符
    table.string('source_field_id', 20); // 源字段 ID（用于某些场景）
    table.string('target_language', 50); // 目标语言（用于翻译场景）
    table.text('attach_prompt'); // 附加提示词（用于某些场景）
    table.text('parameters'); // JSON 字符串，包含 temperature, top_p, max_tokens 等参数
    table.text('reference_columns'); // JSON 数组字符串，引用字段 ID 列表（用于索引占位符）
    table.text('attachment_field_ids'); // JSON 数组字符串，附件字段 ID 列表（用于自定义场景）
    table.text('error');

    table.timestamps(true, true);

    table.index('fk_column_id');
  });
};

const down = async (knex: Knex) => {
  await knex.schema.dropTable(MetaTable.COL_AI);
};

export { up, down };

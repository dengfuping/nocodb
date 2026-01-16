import { Injectable } from '@nestjs/common';
import type { NcContext } from '~/interface/config';
import type Source from '~/models/Source';
import NcConnectionMgrv2 from '~/utils/common/NcConnectionMgrv2';
import { NcError } from '~/helpers/catchError';

export interface OceanbaseAIGenerateParams {
  source: Source;
  modelKey: string; // AI 模型 key（如 "ob_complete"）
  promptTemplate: string; // 提示词模板（如 "生成{0}的描述，价格是{1}"）
  referenceValues: string[]; // 引用字段的值数组（按顺序对应模板中的 {0}, {1}...）
  usePromptFunction?: boolean; // 是否使用 AI_PROMPT 函数
  parameters?: {
    temperature?: number;
    top_p?: number;
    max_tokens?: number;
  };
}

@Injectable()
export class OceanbaseAIService {
  /**
   * 调用 Oceanbase AI Function 生成内容
   */
  async generateContent(
    context: NcContext,
    params: OceanbaseAIGenerateParams,
  ): Promise<string> {
    try {
      const knex = await NcConnectionMgrv2.get(params.source);
      const sql = this.buildAIFunctionSQL(
        params.modelKey,
        params.promptTemplate,
        params.referenceValues,
        params.usePromptFunction !== false,
        params.parameters,
      );

      // 执行 SQL 查询
      const result = await knex.raw(sql);

      // 解析结果
      // MySQL/Oceanbase 返回格式: [[{ result: '...' }]]
      if (Array.isArray(result) && result[0] && Array.isArray(result[0])) {
        const row = result[0][0];
        if (row && row.result) {
          return String(row.result);
        }
      }

      throw new Error('Unexpected result format from AI function');
    } catch (error: any) {
      throw NcError.badRequest(
        `Oceanbase AI Function execution failed: ${error.message || error}`,
      );
    }
  }

  /**
   * 构建 AI Function SQL
   * 根据 OceanBase 文档：
   * - AI_COMPLETE(model_key, prompt[, parameters])
   * - AI_PROMPT('template', expr0 [, expr1, ...])
   * - AI_COMPLETE(model_key, AI_PROMPT(template, expr0, expr1, ...))
   */
  private buildAIFunctionSQL(
    modelKey: string,
    promptTemplate: string,
    referenceValues: string[],
    usePromptFunction: boolean = true,
    parameters?: Record<string, any>,
  ): string {
    // 验证 modelKey 不为空
    if (!modelKey) {
      throw new Error(
        'Model key is required. Please configure a valid model in the AI field settings.',
      );
    }

    const escapedModelKey = this.escapeString(modelKey);
    const escapedTemplate = this.escapeString(promptTemplate);

    if (usePromptFunction) {
      // 使用 AI_PROMPT 函数（推荐方式）
      // AI_PROMPT 函数格式：AI_PROMPT('模板', expr0 [, expr1, ...])
      // - 如果模板包含占位符 {0}, {1} 等，expr 会替换对应的占位符
      // - 如果模板不包含占位符，expr 仍然会作为参数传入（OceanBase 会处理）
      // 示例：
      // 1. 内置场景（有占位符）：AI_PROMPT('Extract key information from the following text: {0}', '数据')
      // 2. 自定义场景（有占位符）：AI_PROMPT('从评论信息中获取用户年龄、购车意向等标签信息，结果逐一换行: {0}', '数据')
      // 3. 自定义场景（无占位符但有多字段）：AI_PROMPT('从评论信息中获取用户年龄...', '数据1', '数据2')

      let sql: string;

      if (referenceValues.length > 0) {
        // 有 referenceValues，传入 AI_PROMPT
        // 无论模板是否包含占位符，都传入所有 referenceValues
        // - 如果模板包含占位符 {0}, {1} 等，值会替换对应的占位符
        // - 如果模板不包含占位符，值仍然会作为参数传入（OceanBase 会处理）
        const escapedValues = referenceValues.map((v) => this.escapeString(v));
        const valuesStr = escapedValues.map((v) => `'${v}'`).join(', ');

        sql = `SELECT AI_COMPLETE('${escapedModelKey}', AI_PROMPT('${escapedTemplate}', ${valuesStr})) as result`;

        // 添加可选参数
        if (parameters && Object.keys(parameters).length > 0) {
          const paramsJson = JSON.stringify(parameters);
          const escapedParams = this.escapeString(paramsJson);
          sql = `SELECT AI_COMPLETE('${escapedModelKey}', AI_PROMPT('${escapedTemplate}', ${valuesStr}), '${escapedParams}') as result`;
        }
      } else {
        // 没有 referenceValues，直接使用模板（不推荐，但支持）
        sql = `SELECT AI_COMPLETE('${escapedModelKey}', '${escapedTemplate}') as result`;

        // 添加可选参数
        if (parameters && Object.keys(parameters).length > 0) {
          const paramsJson = JSON.stringify(parameters);
          const escapedParams = this.escapeString(paramsJson);
          sql = `SELECT AI_COMPLETE('${escapedModelKey}', '${escapedTemplate}', '${escapedParams}') as result`;
        }
      }

      return sql;
    } else {
      // 直接拼接提示词（不推荐，但支持）
      let prompt = promptTemplate;
      referenceValues.forEach((value, index) => {
        prompt = prompt.replace(`{${index}}`, value);
      });

      const escapedPrompt = this.escapeString(prompt);
      let sql = `SELECT AI_COMPLETE('${escapedModelKey}', '${escapedPrompt}') as result`;

      // 添加可选参数
      if (parameters && Object.keys(parameters).length > 0) {
        const paramsJson = JSON.stringify(parameters);
        const escapedParams = this.escapeString(paramsJson);
        sql = `SELECT AI_COMPLETE('${escapedModelKey}', '${escapedPrompt}', '${escapedParams}') as result`;
      }

      return sql;
    }
  }

  /**
   * 构建批量更新的 AI Function SQL（使用列名作为动态值）
   * 这个方法用于在 SQL UPDATE 语句中直接使用列名，而不是静态值
   *
   * @param modelKey AI 模型 key
   * @param promptTemplate 提示词模板（如 "生成{0}的描述，价格是{1}"）
   * @param referenceColumnNames 引用字段的列名数组（按顺序对应模板中的 {0}, {1}...）
   * @param parameters 可选的 AI 参数
   * @returns 包含 SQL 表达式和参数的对象，用于 knex.raw() 调用
   *
   * 示例：
   * buildBatchUpdateSQL('ob_complete', '生成{0}的描述', ['product_name'])
   * 返回: {
   *   sql: "AI_COMPLETE('ob_complete', AI_PROMPT('生成{0}的描述', CAST(?? AS VARCHAR(1000))))",
   *   bindings: ['product_name']
   * }
   */
  buildBatchUpdateSQL(
    modelKey: string,
    promptTemplate: string,
    referenceColumnNames: string[],
    parameters?: Record<string, any>,
  ): { sql: string; bindings: string[] } {
    // 验证 modelKey 不为空
    if (!modelKey) {
      throw new Error(
        'Model key is required. Please configure a valid model in the AI field settings.',
      );
    }

    const escapedModelKey = this.escapeString(modelKey);
    const escapedTemplate = this.escapeString(promptTemplate);

    // 将列名转换为 CAST(?? AS VARCHAR(...)) 以确保类型正确
    // AI_PROMPT 要求参数必须是 VARCHAR 类型
    // 使用 ?? 占位符，列名通过 bindings 传递，确保安全
    const columnExpressions = referenceColumnNames.map(() => {
      // 使用 CAST 确保类型为 VARCHAR，避免类型错误
      // 使用较大的长度（如 1000）以支持较长的文本
      return `CAST(?? AS VARCHAR(1000))`;
    });

    const promptArgs = columnExpressions.join(', ');

    let aiCompleteCall = `AI_COMPLETE('${escapedModelKey}', AI_PROMPT('${escapedTemplate}', ${promptArgs}))`;

    // 添加可选参数
    if (parameters && Object.keys(parameters).length > 0) {
      const paramsJson = JSON.stringify(parameters);
      const escapedParams = this.escapeString(paramsJson);
      aiCompleteCall = `AI_COMPLETE('${escapedModelKey}', AI_PROMPT('${escapedTemplate}', ${promptArgs}), '${escapedParams}')`;
    }

    return {
      sql: aiCompleteCall,
      bindings: referenceColumnNames, // 列名作为 bindings，knex 会自动转义
    };
  }

  /**
   * 转义 SQL 字符串
   */
  private escapeString(str: string): string {
    if (typeof str !== 'string') {
      str = String(str);
    }
    // 转义单引号和反斜杠
    return str.replace(/\\/g, '\\\\').replace(/'/g, "''");
  }
}

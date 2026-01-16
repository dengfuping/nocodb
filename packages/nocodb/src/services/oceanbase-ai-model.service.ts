import { Injectable } from '@nestjs/common';
import type { NcContext } from '~/interface/config';
import type Source from '~/models/Source';
import NcConnectionMgrv2 from '~/utils/common/NcConnectionMgrv2';
import { NcError } from '~/helpers/catchError';

export interface OceanbaseAIModel {
  model_name: string;
  model_type: string;
  endpoint_name: string;
  is_default?: boolean; // 是否为默认模型
}

export interface OceanbaseAIEndpoint {
  endpoint_name: string;
  endpoint_url: string;
  endpoint_type: string;
}

@Injectable()
export class OceanbaseAIModelService {
  /**
   * 列出所有 AI 模型
   * 从 oceanbase.DBA_OB_AI_MODELS 视图获取，第一个作为默认值
   */
  async listModels(
    context: NcContext,
    source: Source,
  ): Promise<OceanbaseAIModel[]> {
    try {
      const knex = await NcConnectionMgrv2.get(source);
      const sql =
        'SELECT MODEL_ID, NAME, TYPE, MODEL_NAME FROM oceanbase.DBA_OB_AI_MODELS ORDER BY MODEL_ID';
      const result = await knex.raw(sql);

      // 解析结果
      // Oceanbase 返回的字段名可能是大写或小写，需要兼容处理
      if (Array.isArray(result) && result[0] && Array.isArray(result[0])) {
        const models = result[0].map((row: any, index: number) => {
          // 兼容大小写字段名
          const modelName =
            row.MODEL_NAME || row.model_name || row.NAME || row.name || '';
          const modelType = row.TYPE || row.type || '';
          const endpointName = row.NAME || row.name || '';

          return {
            model_name: String(modelName),
            model_type: String(modelType),
            endpoint_name: String(endpointName),
            is_default: index === 0, // 第一个作为默认值
          };
        });

        return models;
      }

      return [];
    } catch (error: any) {
      throw NcError.badRequest(
        `Failed to list Oceanbase AI models: ${error.message || error}`,
      );
    }
  }

  /**
   * 列出所有 AI 模型端点
   */
  async listEndpoints(
    context: NcContext,
    source: Source,
  ): Promise<OceanbaseAIEndpoint[]> {
    try {
      const knex = await NcConnectionMgrv2.get(source);
      const sql =
        'SELECT endpoint_name, endpoint_url, endpoint_type FROM DBA_OB_AI_MODEL_ENDPOINTS';
      const result = await knex.raw(sql);

      // 解析结果
      if (Array.isArray(result) && result[0] && Array.isArray(result[0])) {
        return result[0].map((row: any) => ({
          endpoint_name: String(row.endpoint_name || ''),
          endpoint_url: String(row.endpoint_url || ''),
          endpoint_type: String(row.endpoint_type || ''),
        }));
      }

      return [];
    } catch (error: any) {
      throw NcError.badRequest(
        `Failed to list Oceanbase AI endpoints: ${error.message || error}`,
      );
    }
  }

  /**
   * 创建 AI 模型端点
   */
  async createModelEndpoint(
    context: NcContext,
    params: {
      source: Source;
      endpointName: string;
      endpointUrl: string;
      endpointType: string; // 'OPENAI', 'DASHSCOPE', etc.
      endpointAuth: Record<string, any>; // 认证信息，如 API Key
    },
  ): Promise<void> {
    try {
      const knex = await NcConnectionMgrv2.get(params.source);
      const escapedEndpointName = this.escapeString(params.endpointName);
      const escapedEndpointUrl = this.escapeString(params.endpointUrl);
      const escapedEndpointType = this.escapeString(params.endpointType);
      const escapedEndpointAuth = this.escapeString(
        JSON.stringify(params.endpointAuth),
      );

      const sql = `CALL DBMS_AI_SERVICE.CREATE_AI_MODEL_ENDPOINT(
        endpoint_name => '${escapedEndpointName}',
        endpoint_url => '${escapedEndpointUrl}',
        endpoint_type => '${escapedEndpointType}',
        endpoint_auth => '${escapedEndpointAuth}'
      )`;

      await knex.raw(sql);
    } catch (error: any) {
      throw NcError.badRequest(
        `Failed to create Oceanbase AI endpoint: ${error.message || error}`,
      );
    }
  }

  /**
   * 创建 AI 模型
   */
  async createModel(
    context: NcContext,
    params: {
      source: Source;
      modelName: string;
      endpointName: string;
      modelType: 'COMPLETE' | 'EMBED' | 'RERANK';
    },
  ): Promise<void> {
    try {
      const knex = await NcConnectionMgrv2.get(params.source);
      const escapedModelName = this.escapeString(params.modelName);
      const escapedEndpointName = this.escapeString(params.endpointName);
      const escapedModelType = this.escapeString(params.modelType);

      const sql = `CALL DBMS_AI_SERVICE.CREATE_AI_MODEL(
        model_name => '${escapedModelName}',
        endpoint_name => '${escapedEndpointName}',
        model_type => '${escapedModelType}'
      )`;

      await knex.raw(sql);
    } catch (error: any) {
      throw NcError.badRequest(
        `Failed to create Oceanbase AI model: ${error.message || error}`,
      );
    }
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

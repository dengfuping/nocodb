/**
 * Oceanbase AI 场景类型枚举
 * 参考 teable 的 FieldAIActionType
 */
export enum OceanbaseAIActionType {
  /** 摘要 - 文本字段 */
  Summary = 'summary',
  /** 翻译 - 文本字段 */
  Translation = 'translation',
  /** 提取 - 文本字段、日期字段 */
  Extraction = 'extraction',
  /** 改进 - 文本字段 */
  Improvement = 'improvement',
  /** 自定义 - 所有字段类型 */
  Customization = 'customization',
  /** 分类 - 单选字段 */
  Classification = 'classification',
  /** 评分 - 评分/数字字段 */
  Rating = 'rating',
  /** 标签 - 多选字段 */
  Tag = 'tag',
  /** 图片生成 - 附件字段 */
  ImageGeneration = 'imageGeneration',
}

/**
 * 支持的字段类型和对应的 AI 场景
 */
export const FIELD_TYPE_AI_SCENARIOS: Record<string, OceanbaseAIActionType[]> = {
  SingleLineText: [
    OceanbaseAIActionType.Summary,
    OceanbaseAIActionType.Translation,
    OceanbaseAIActionType.Extraction,
    OceanbaseAIActionType.Improvement,
    OceanbaseAIActionType.Customization,
  ],
  LongText: [
    OceanbaseAIActionType.Summary,
    OceanbaseAIActionType.Translation,
    OceanbaseAIActionType.Extraction,
    OceanbaseAIActionType.Improvement,
    OceanbaseAIActionType.Customization,
  ],
  SingleSelect: [OceanbaseAIActionType.Classification, OceanbaseAIActionType.Customization],
  MultiSelect: [OceanbaseAIActionType.Tag, OceanbaseAIActionType.Customization],
  Date: [OceanbaseAIActionType.Extraction, OceanbaseAIActionType.Customization],
  DateTime: [OceanbaseAIActionType.Extraction, OceanbaseAIActionType.Customization],
  Number: [OceanbaseAIActionType.Rating, OceanbaseAIActionType.Customization],
  Rating: [OceanbaseAIActionType.Rating, OceanbaseAIActionType.Customization],
  Attachment: [OceanbaseAIActionType.ImageGeneration, OceanbaseAIActionType.Customization],
}

# OceanBase AI 字段实现方案

## 一、概述

### 1.1 功能目标

基于 OceanBase AI Function 实现类似飞书多维表格的 AI 字段功能，允许用户通过配置提示词模板和引用字段，自动生成 AI 内容。

### 1.2 核心特性

- ✅ **场景化配置**：支持多种 AI 场景（摘要、翻译、提取、改进、自定义等）
- ✅ **提示词模板**：支持 `{字段名}` 格式的占位符，自动替换为实际值
- ✅ **模型管理**：集成 OceanBase `DBMS_AI_SERVICE`，支持模型和端点管理
- ✅ **批量生成**：支持为多行数据批量生成 AI 内容
- ✅ **异步任务队列**：使用 BullMQ 实现后台异步处理，支持并发控制
- ✅ **实时进度更新**：前端轮询任务状态，实时更新已完成的行数据
- ✅ **进度持久化**：使用 Redis 存储任务进度，页面刷新后仍可恢复状态
- ✅ **批量更新优化**：批量更新策略减少 Redis 写入频率（每5行或每2秒）
- ✅ **参数配置**：支持 temperature、top_p、max_tokens 等 AI 参数
- ✅ **自动填充**：支持自动填充空单元格

### 1.3 技术架构

```
┌─────────────────────────────────────────────────────────────┐
│                        前端层 (nc-gui)                        │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐      │
│  │ AI 字段配置   │  │ AI 生成按钮  │  │ 重新生成模态框 │      │
│  │ OceanbaseAI  │  │ (单元格内)   │  │ (列菜单)     │      │
│  │   Config     │  │              │  │              │      │
│  └──────────────┘  └──────────────┘  └──────────────┘      │
│  ┌──────────────────────────────────────────────────────┐   │
│  │  实时轮询 (1秒/次) → 任务状态查询 → 更新已完成行      │   │
│  └──────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────┘
                            │
                            ▼
┌─────────────────────────────────────────────────────────────┐
│                      API 层 (nocodb)                         │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐      │
│  │ AI 数据生成   │  │ OceanBase AI │  │ AI 模型管理   │      │
│  │   Service    │  │   Service    │  │   Service    │      │
│  └──────────────┘  └──────────────┘  └──────────────┘      │
│  ┌──────────────────────────────────────────────────────┐   │
│  │  任务状态查询 Service (优先 Redis → 内存 → BullMQ)   │   │
│  └──────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────┘
                            │
                            ▼
┌─────────────────────────────────────────────────────────────┐
│                   任务队列层 (BullMQ)                         │
│  ┌──────────────────────────────────────────────────────┐   │
│  │  OceanbaseAIGenerateProcessor (后台任务处理器)        │   │
│  │  - 批量生成 AI 内容                                    │   │
│  │  - 批量更新进度到 Redis (每5行或每2秒)                 │   │
│  │  - 实时更新内存缓存                                    │   │
│  └──────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────┘
                            │
                            ▼
┌─────────────────────────────────────────────────────────────┐
│                   缓存层 (Redis)                             │
│  ┌──────────────────────────────────────────────────────┐   │
│  │  OceanbaseAIProgressService (进度管理服务)            │   │
│  │  - 存储任务进度 (24小时 TTL)                         │   │
│  │  - 已完成行ID列表、失败行ID列表、错误信息              │   │
│  └──────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────┘
                            │
                            ▼
┌─────────────────────────────────────────────────────────────┐
│                   数据库层 (OceanBase)                        │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐      │
│  │ AI Function  │  │ 元数据存储    │  │ 数据表        │      │
│  │ AI_COMPLETE  │  │ COL_AI       │  │              │      │
│  │ AI_PROMPT    │  │              │  │              │      │
│  └──────────────┘  └──────────────┘  └──────────────┘      │
└─────────────────────────────────────────────────────────────┘
```

## 二、数据模型

### 2.1 OceanbaseAIColumn 模型

**存储位置**：`nc_col_ai` 表（MetaTable.COL_AI）

**字段定义**：

```typescript
export default class OceanbaseAIColumn {
  id: string;
  fk_workspace_id?: string;
  base_id: string;
  fk_model_id: string;
  fk_column_id: string; // 关联到 nc_columns_v2 表

  // AI 配置
  scenario_type?: string; // 场景类型：summary, translation, extraction,
  // improvement, customization, classification,
  // rating, tag, imageGeneration
  model_key?: string; // OceanBase 中注册的模型 key
  prompt_template?: string; // 提示词模板，使用 {0}, {1} 等占位符
  source_field_id?: string; // 源字段 ID（用于某些场景）
  target_language?: string; // 目标语言（用于翻译场景）
  attach_prompt?: string; // 附加提示词
  parameters?: string; // JSON 字符串，包含 temperature, top_p, max_tokens
  reference_columns?: string; // JSON 数组字符串，引用字段 ID 列表
  attachment_field_ids?: string; // JSON 数组字符串，附件字段 ID 列表
  error?: string;
}
```

### 2.2 列配置存储

**存储位置**：列的 `colOptions` 中（前端配置）

```typescript
interface ColumnColOptions {
  aiConfig?: {
    enabled: boolean;
    auto_fill?: boolean;
  };
  model_key?: string;
  prompt_template?: string;
  reference_columns?: string; // JSON 数组字符串
  parameters?: string; // JSON 字符串
}
```

**注意**：前端配置存储在 `colOptions` 中，后端同步到 `OceanbaseAIColumn` 模型。

## 三、核心服务

### 3.1 AIDataService（AI 数据生成服务）

**文件路径**：`packages/nocodb/src/services/ai-data.service.ts`

**核心功能**：

1. **生成 AI 内容**

   - 读取列配置和表信息
   - 获取行数据
   - 构建提示词模板
   - 调用 OceanBase AI Function
   - 批量更新数据

2. **提示词模板构建**
   - 支持场景化模板（summary、translation 等）
   - 支持自定义模板
   - 自动处理占位符替换

**关键方法**：

```typescript
// 生成 AI 内容（异步任务队列）
async generateAIContent(
  context: NcContext,
  params: {
    modelId: string;
    columnId: string;
    rowIds: string[];
  }
): Promise<{ jobId: string }>

// 查询任务状态（优先 Redis → 内存 → BullMQ）
async getJobStatus(
  context: NcContext,
  jobId: string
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
}>
```

### 3.2 OceanbaseAIService（OceanBase AI 服务）

**文件路径**：`packages/nocodb/src/services/oceanbase-ai.service.ts`

**核心功能**：

1. **生成 AI 内容**

   - 构建 AI Function SQL
   - 执行 SQL 查询
   - 解析返回结果

2. **SQL 构建**
   - 使用 `AI_PROMPT` 函数（推荐）
   - 支持直接拼接提示词
   - 支持参数配置

**关键方法**：

```typescript
async generateContent(
  context: NcContext,
  params: {
    source: Source;
    modelKey: string;
    promptTemplate: string;
    referenceValues: string[];
    usePromptFunction?: boolean;
    parameters?: {
      temperature?: number;
      top_p?: number;
      max_tokens?: number;
    };
  }
): Promise<string>
```

**SQL 示例**：

```sql
-- 使用 AI_PROMPT 函数（推荐）
SELECT AI_COMPLETE(
  'ob_complete',
  AI_PROMPT('生成{0}的描述，价格是{1}元', 'iPhone 15', '5999')
) AS result;

-- 带参数
SELECT AI_COMPLETE(
  'ob_complete',
  AI_PROMPT('生成{0}的描述', 'iPhone 15'),
  '{"temperature": 0.7, "max_tokens": 500}'
) AS result;
```

### 3.3 OceanbaseAIModelService（AI 模型管理服务）

**文件路径**：`packages/nocodb/src/services/oceanbase-ai-model.service.ts`

**核心功能**：

1. **模型管理**

   - 列出已注册的 AI 模型
   - 创建 AI 模型端点
   - 创建 AI 模型

2. **端点管理**
   - 列出 AI 模型端点
   - 创建端点配置

**关键方法**：

```typescript
// 列出模型
async listModels(
  context: NcContext,
  source: Source
): Promise<OceanbaseAIModel[]>

// 创建模型端点
async createModelEndpoint(
  context: NcContext,
  params: {
    source: Source;
    endpointName: string;
    endpointUrl: string;
    endpointType: string;
    endpointAuth: Record<string, any>;
  }
): Promise<void>

// 创建模型
async createModel(
  context: NcContext,
  params: {
    source: Source;
    modelName: string;
    endpointName: string;
    modelType: 'COMPLETE' | 'EMBED' | 'RERANK';
  }
): Promise<void>
```

### 3.4 OceanbaseAIProgressService（任务进度管理服务）

**文件路径**：`packages/nocodb/src/services/oceanbase-ai-progress.service.ts`

**核心功能**：

1. **进度存储**：使用 Redis 存储任务进度，避免产生大量数据库记录
2. **批量更新**：支持批量更新已完成行ID和失败行信息
3. **进度查询**：提供任务进度查询接口

**数据结构**：

```typescript
interface AIProgressInfo {
  total: number; // 总行数
  completed: number; // 已完成行数
  completedRowIds: string[]; // 已完成的 rowId 列表
  failedRowIds: string[]; // 失败的行 ID 列表
  errors: Record<string, string>; // 错误信息映射 { rowId: error }
  startedAt: string; // 任务开始时间
  lastUpdatedAt: string; // 最后更新时间
}
```

**关键方法**：

```typescript
// 初始化任务进度
async initializeProgress(
  jobId: string,
  total: number
): Promise<AIProgressInfo>

// 批量更新任务进度（减少 Redis 写入频率）
async batchUpdateProgress(
  jobId: string,
  completedRowIds: string[],
  failedRows: Array<{ rowId: string; error: string }>
): Promise<void>

// 获取任务进度
async getProgress(jobId: string): Promise<AIProgressInfo | null>

// 删除任务进度
async deleteProgress(jobId: string): Promise<void>
```

**存储策略**：

- **Redis Key**：`oceanbase-ai-progress:{jobId}`
- **TTL**：24 小时（自动过期清理）
- **更新策略**：批量更新（每完成 5 行或每 2 秒更新一次）

### 3.5 OceanbaseAIGenerateProcessor（任务处理器）

**文件路径**：`packages/nocodb/src/modules/jobs/jobs/oceanbase-ai-generate/oceanbase-ai-generate.processor.ts`

**核心功能**：

1. **后台任务处理**：使用 BullMQ 处理异步 AI 生成任务
2. **进度跟踪**：实时更新任务进度到 Redis 和内存缓存
3. **批量更新优化**：实现批量更新策略，减少 Redis 写入频率
4. **错误处理**：记录失败的行和错误信息

**关键逻辑**：

```typescript
// 批量更新配置
const BATCH_UPDATE_SIZE = 5;        // 每完成 5 行更新一次 Redis
const BATCH_UPDATE_INTERVAL = 2000; // 每 2 秒更新一次 Redis

// 更新策略
- 内存缓存（jobCompletedRowIdsMap）：立即更新，用于前端实时查询
- Redis 存储：批量更新，减少写入频率
- 任务完成时：最后一次批量更新，确保所有进度已保存
```

**工作流程**：

1. 初始化任务进度（Redis + 内存缓存）
2. 逐行生成 AI 内容，调用 `onProgress` 回调
3. 累积已完成行ID，达到批量大小或时间间隔时更新 Redis
4. 任务完成时，最后一次批量更新并清理资源

## 四、API 端点

### 4.1 OceanbaseAIController

**文件路径**：`packages/nocodb/src/controllers/oceanbase-ai.controller.ts`

**API 端点**：

1. **列出 AI 模型**

   ```
   GET /api/v2/oceanbase-ai/models?sourceId={sourceId}
   ```

2. **列出 AI 模型端点**

   ```
   GET /api/v2/oceanbase-ai/endpoints?sourceId={sourceId}
   ```

3. **创建 AI 模型端点**

   ```
   POST /api/v2/oceanbase-ai/endpoints
   Body: {
     sourceId: string;
     endpointName: string;
     endpointUrl: string;
     endpointType: string;
     endpointAuth: Record<string, any>;
   }
   ```

4. **创建 AI 模型**

   ```
   POST /api/v2/oceanbase-ai/models
   Body: {
     sourceId: string;
     modelName: string;
     endpointName: string;
     modelType: 'COMPLETE' | 'EMBED' | 'RERANK';
   }
   ```

5. **生成 AI 内容（异步）**

   ```
   POST /api/v2/oceanbase-ai/tables/:modelId/columns/:columnId/generate
   Body: {
     rowIds: string[];
   }
   Response: {
     jobId: string;  // 任务 ID，用于查询状态
   }
   ```

6. **查询任务状态**
   ```
   GET /api/v2/oceanbase-ai/jobs/:jobId/status
   Response: {
     jobId: string;
     status: string;  // 'queued' | 'active' | 'completed' | 'failed' | 'error' | 'unknown'
     progress?: {
       completedRowIds?: string[];
       total?: number;
       completed?: number;
       failedRowIds?: string[];
       errors?: Record<string, string>;
     };
     error?: string;
   }
   ```

## 五、前端实现

### 5.1 配置组件

**文件路径**：`packages/nc-gui/components/smartsheet/column/OceanbaseAIConfig.vue`

**功能**：

- ✅ 启用/禁用 OceanBase AI
- ✅ 选择 AI 模型
- ✅ 配置提示词模板（支持字段占位符）
- ✅ 选择引用字段
- ✅ 配置 AI 参数（temperature、top_p、max_tokens）
- ✅ 自动填充选项
- ✅ 预览功能

**配置项**：

```typescript
{
  aiConfig: {
    enabled: boolean;
    auto_fill?: boolean;
  };
  model_key: string;
  prompt_template: string;
  reference_columns: string[]; // 字段 ID 数组
  parameters: {
    temperature?: number;
    top_p?: number;
    max_tokens?: number;
  };
}
```

### 5.2 重新生成模态框

**文件路径**：`packages/nc-gui/components/smartsheet/header/OceanbaseAIRegenerateModal.vue`

**功能**：

- ✅ 选择生成模式（仅填充空单元格 / 整列生成）
- ✅ 显示统计信息（总行数、空行数、已填充行数）
- ✅ 确认生成操作

### 5.3 单元格渲染

**实现位置**：`packages/nc-gui/components/smartsheet/Cell.vue`

**检测逻辑**：

```typescript
const isOceanbaseAI = (column: ColumnType) => {
  return column.colOptions?.aiConfig?.enabled === true;
};
```

**渲染**：复用现有的 AI 单元格组件，通过 `isOceanbaseAI` 判断使用 OceanBase AI 逻辑。

## 六、工作流程

### 6.1 配置流程

1. 用户在列配置中启用 OceanBase AI
2. 选择已注册的 AI 模型
3. 配置提示词模板（使用 `{字段名}` 格式）
4. 选择引用字段（可选）
5. 配置 AI 参数（可选）
6. 保存配置

### 6.2 生成流程（异步任务队列）

1. **任务提交阶段**

   - 用户点击生成按钮（单元格内或列菜单）
   - 前端调用生成 API，传入行 ID 列表
   - 后端创建 BullMQ 任务，立即返回 `jobId`

2. **任务处理阶段（后台）**

   - 任务进入队列，等待处理
   - 任务处理器读取列配置和表信息
   - 初始化任务进度（Redis + 内存缓存）
   - 逐行生成 AI 内容：
     - 获取行数据，提取引用字段的值
     - 构建提示词模板（场景化或自定义）
     - 调用 OceanBase AI Function
     - 更新数据库中的行数据
     - 调用 `onProgress` 回调，记录已完成的行ID

3. **进度更新阶段**

   - 内存缓存：立即更新（用于前端实时查询）
   - Redis 存储：批量更新（每完成 5 行或每 2 秒）
   - 记录失败的行和错误信息

4. **前端轮询阶段**

   - 前端每 1 秒轮询一次任务状态
   - 根据 `completedRowIds` 实时更新已完成的行数据
   - 判断任务是否完成：`progress.completed >= progress.total`
   - 任务完成或失败时，停止轮询并清理状态

5. **任务完成阶段**
   - 最后一次批量更新进度到 Redis
   - 清理内存缓存（延迟 5 分钟，给前端查询时间）
   - Redis 数据由 TTL 自动清理（24 小时）

### 6.3 提示词处理流程

1. **场景化模板**：

   - 根据 `scenario_type` 选择基础模板
   - 将 `source_field_id` 的值作为 `{0}` 占位符
   - 添加附加提示词（如果有）

2. **自定义模板**：
   - 直接使用 `prompt_template`
   - 将 `{字段名}` 替换为 `{0}`, `{1}` 等索引格式
   - 按 `reference_columns` 顺序提取值

## 七、场景类型

### 7.1 支持的场景

| 场景类型          | 说明     | 基础模板                                                       |
| ----------------- | -------- | -------------------------------------------------------------- |
| `summary`         | 摘要     | `Summarize the following text: {0}`                            |
| `translation`     | 翻译     | `Translate the following text to {target_language}: {0}`       |
| `extraction`      | 提取     | `Extract key information from the following text: {0}`         |
| `improvement`     | 改进     | `Improve and rewrite the following text: {0}`                  |
| `classification`  | 分类     | `Classify the following text into appropriate categories: {0}` |
| `rating`          | 评分     | `Rate the following content on a scale of 1-10: {0}`           |
| `tag`             | 标签     | `Generate relevant tags for the following text: {0}`           |
| `imageGeneration` | 图片生成 | `Generate an image based on the following description: {0}`    |
| `customization`   | 自定义   | 使用用户提供的 `prompt_template`                               |

### 7.2 场景配置示例

```typescript
// 摘要场景
{
  scenario_type: 'summary',
  source_field_id: 'col_123',
  model_key: 'ob_complete'
}

// 翻译场景
{
  scenario_type: 'translation',
  source_field_id: 'col_123',
  target_language: 'English',
  model_key: 'ob_complete'
}

// 自定义场景
{
  scenario_type: 'customization',
  prompt_template: '生成{产品名称}的描述，价格是{价格}元',
  reference_columns: ['col_456', 'col_789'],
  model_key: 'ob_complete'
}
```

## 八、技术细节

### 8.1 提示词占位符处理

**前端格式**：`{字段名}`（如 `{产品名称}`）

**后端格式**：`{0}`, `{1}`, `{2}` 等索引格式

**转换逻辑**：

```typescript
// 1. 提取所有 {字段名} 占位符
const placeholders = promptTemplate.match(/\{([^}]+)\}/g) || [];

// 2. 查找对应的列
const referenceColumns = uniqueFieldNames.map((fieldName) => {
  return columns.find((c) => c.title === fieldName);
});

// 3. 转换为索引格式
let convertedTemplate = promptTemplate;
referenceColumns.forEach((col, index) => {
  convertedTemplate = convertedTemplate.replace(
    new RegExp(`\\{${col.title}\\}`, "g"),
    `{${index}}`
  );
});
```

### 8.2 SQL 转义

**转义规则**：

```typescript
private escapeString(str: string): string {
  if (typeof str !== 'string') {
    str = String(str);
  }
  // 转义反斜杠和单引号
  return str.replace(/\\/g, '\\\\').replace(/'/g, "''");
}
```

### 8.3 批量更新优化

**当前实现**：

1. **数据库更新**：逐行生成，逐行更新数据库
2. **进度更新**：批量更新策略，减少 Redis 写入频率
   - 每完成 5 行更新一次 Redis
   - 或每 2 秒更新一次 Redis（定时器）
   - 任务完成时，最后一次批量更新

**批量更新配置**：

```typescript
const BATCH_UPDATE_SIZE = 5; // 批量大小
const BATCH_UPDATE_INTERVAL = 2000; // 更新间隔（毫秒）
```

**更新策略**：

- **内存缓存（热数据）**：立即更新，用于前端实时查询
- **Redis 存储（持久化）**：批量更新，减少写入频率
- **任务完成时**：确保所有进度已保存到 Redis

### 8.4 进度存储架构

**三层存储架构**：

1. **Redis（持久化存储）**

   - 存储完整的任务进度信息
   - TTL：24 小时自动过期
   - 支持页面刷新后恢复状态

2. **内存 Map（热数据缓存）**

   - 存储已完成的 rowId 列表
   - 立即更新，用于前端实时查询
   - 任务完成后延迟 5 分钟清理

3. **BullMQ（任务状态）**
   - 存储任务的基本状态（queued、active、completed、failed）
   - 任务完成后可能被移除

**状态查询优先级**：

1. 优先从 Redis 读取（最完整、最持久）
2. 如果 Redis 没有，从内存 Map 读取（热数据）
3. 如果内存也没有，从 BullMQ 读取（基本状态）
4. 如果都没有，返回 `unknown` 状态

### 8.5 实时轮询机制

**前端轮询策略**：

- **轮询间隔**：每 1 秒轮询一次任务状态
- **轮询条件**：只要 `progress.completed < progress.total` 就继续轮询
- **完成判断**：基于 `progress.completed >= progress.total`，而非仅依赖 `status === 'completed'`
- **共享轮询**：同一批次的行共享一个轮询定时器，避免重复请求

**轮询逻辑**：

```typescript
const pollJobStatus = async () => {
  const jobStatus = await getJobStatus(jobId);

  // 更新已完成的行数据
  if (jobStatus.progress?.completedRowIds) {
    await updateCompletedRows(jobStatus.progress.completedRowIds);
  }

  // 判断任务是否真正完成
  const isAllRowsCompleted =
    jobStatus.progress?.total &&
    jobStatus.progress?.completed >= jobStatus.progress.total;

  if (isAllRowsCompleted || isFailed) {
    cleanupAllRows();
    clearInterval(pollingInterval);
  }
};
```

### 8.6 错误处理

**错误类型**：

1. **模型未找到**：提示用户配置模型
2. **SQL 执行失败**：记录详细错误信息
3. **数据格式错误**：验证引用字段是否存在
4. **提示词格式错误**：验证占位符数量是否匹配
5. **任务处理失败**：记录失败的行ID和错误信息

**错误存储**：

- **列配置错误**：存储在 `OceanbaseAIColumn.error` 字段中
- **行级错误**：存储在 Redis 进度信息的 `errors` 字段中
  ```typescript
  errors: {
    [rowId: string]: string;  // 错误信息
  }
  ```

**错误处理策略**：

- 单行失败不影响其他行的生成
- 失败的行ID记录在 `failedRowIds` 中
- 前端可以显示失败的行和错误信息

## 九、数据库表结构

### 9.1 nc_col_ai 表

```sql
CREATE TABLE nc_col_ai (
  id VARCHAR(20) PRIMARY KEY,
  fk_workspace_id VARCHAR(20),
  base_id VARCHAR(20),
  fk_model_id VARCHAR(20),
  fk_column_id VARCHAR(20), -- 关联到 nc_columns_v2.id

  -- AI 配置
  scenario_type VARCHAR(50),
  model_key VARCHAR(255),
  prompt_template TEXT,
  source_field_id VARCHAR(20),
  target_language VARCHAR(50),
  attach_prompt TEXT,
  parameters TEXT, -- JSON 字符串
  reference_columns TEXT, -- JSON 数组字符串
  attachment_field_ids TEXT, -- JSON 数组字符串
  error TEXT,

  created_at TIMESTAMP,
  updated_at TIMESTAMP,

  INDEX idx_fk_column_id (fk_column_id)
);
```

## 十、使用示例

### 10.1 配置示例

**场景：产品描述生成**

```typescript
{
  scenario_type: 'customization',
  model_key: 'ob_complete',
  prompt_template: '生成{产品名称}的详细描述，价格是{价格}元，类别是{类别}',
  reference_columns: ['col_product_name', 'col_price', 'col_category'],
  parameters: {
    temperature: 0.7,
    max_tokens: 500
  }
}
```

### 10.2 API 调用示例

```typescript
// 1. 生成 AI 内容（异步任务）
POST /api/v2/oceanbase-ai/tables/table_123/columns/col_456/generate
{
  "rowIds": ["row_1", "row_2", "row_3"]
}

// 响应
{
  "jobId": "job_abc123"
}

// 2. 查询任务状态（前端轮询）
GET /api/v2/oceanbase-ai/jobs/job_abc123/status

// 响应（进行中）
{
  "jobId": "job_abc123",
  "status": "active",
  "progress": {
    "total": 3,
    "completed": 2,
    "completedRowIds": ["row_1", "row_2"],
    "failedRowIds": [],
    "errors": {}
  }
}

// 响应（已完成）
{
  "jobId": "job_abc123",
  "status": "completed",
  "progress": {
    "total": 3,
    "completed": 3,
    "completedRowIds": ["row_1", "row_2", "row_3"],
    "failedRowIds": [],
    "errors": {}
  }
}
```

### 10.3 前端轮询示例

```typescript
// 开始生成
const res = await generateOceanbaseAIContent({
  modelId: "table_123",
  columnId: "col_456",
  rowIds: ["row_1", "row_2", "row_3"],
});

// 开始轮询任务状态
const pollJobStatus = async () => {
  const jobStatus = await getJobStatus(res.jobId);

  // 更新已完成的行数据
  if (jobStatus.progress?.completedRowIds) {
    await updateCompletedRows(jobStatus.progress.completedRowIds);
  }

  // 判断任务是否完成
  const isAllRowsCompleted =
    jobStatus.progress?.total &&
    jobStatus.progress?.completed >= jobStatus.progress.total;

  if (isAllRowsCompleted || jobStatus.status === "failed") {
    clearInterval(pollingInterval);
  }
};

// 每 1 秒轮询一次
const pollingInterval = setInterval(pollJobStatus, 1000);
```

## 十一、待优化项

### 11.1 性能优化

- [x] 支持异步生成（后台任务）✅
- [x] 添加缓存机制（Redis + 内存）✅
- [x] 批量更新策略（减少 Redis 写入）✅
- [ ] 支持批量 SQL 执行（使用 UPDATE 语句）
- [ ] 优化并发控制（限制同时处理的任务数）

### 11.2 功能增强

- [ ] 支持更多场景类型
- [ ] 支持附件字段（图片、文档等）
- [ ] 支持生成历史记录
- [ ] 支持自动重新生成（引用字段变化时）
- [ ] 支持任务取消功能

### 11.3 用户体验

- [x] 添加生成进度显示 ✅
- [x] 实时更新已完成的行 ✅
- [x] 页面刷新后恢复状态 ✅
- [ ] 改进错误提示（显示具体失败的行）
- [ ] 支持预览功能完善
- [ ] 添加使用统计

## 十二、注意事项

### 12.1 前置条件

1. **OceanBase 版本**：需要 4.5.0 或更高版本（支持 AI Function）
2. **模型注册**：需要在 OceanBase 中预先注册 AI 模型
3. **数据源类型**：仅支持 OceanBase 数据源（`source.meta.dbtype === 'oceanbase'`）

### 12.2 限制

1. **提示词长度**：受 OceanBase AI Function 限制
2. **批量大小**：建议单次生成不超过 100 行
3. **并发控制**：需要控制并发请求数量（通过 BullMQ 队列控制）
4. **进度存储**：Redis 进度信息保留 24 小时，过期后无法恢复
5. **内存缓存**：任务完成后 5 分钟清理，用于前端查询缓冲

### 12.3 最佳实践

1. **提示词设计**：使用清晰、具体的提示词
2. **引用字段**：只引用必要的字段
3. **参数调优**：根据场景调整 temperature 等参数
4. **错误处理**：及时处理错误，避免数据不一致

## 十三、相关文件

### 13.1 后端文件

- `packages/nocodb/src/models/OceanbaseAIColumn.ts` - 数据模型
- `packages/nocodb/src/services/ai-data.service.ts` - AI 数据生成服务
- `packages/nocodb/src/services/oceanbase-ai.service.ts` - OceanBase AI 服务
- `packages/nocodb/src/services/oceanbase-ai-model.service.ts` - AI 模型管理服务
- `packages/nocodb/src/services/oceanbase-ai-progress.service.ts` - 任务进度管理服务（Redis）
- `packages/nocodb/src/modules/jobs/jobs/oceanbase-ai-generate/oceanbase-ai-generate.processor.ts` - 任务处理器（BullMQ）
- `packages/nocodb/src/controllers/oceanbase-ai.controller.ts` - API 控制器

### 13.2 前端文件

- `packages/nc-gui/components/smartsheet/column/OceanbaseAIConfig.vue` - 配置组件
- `packages/nc-gui/components/smartsheet/header/OceanbaseAIRegenerateModal.vue` - 重新生成模态框
- `packages/nc-gui/components/smartsheet/Cell.vue` - 单元格渲染（检测逻辑）
- `packages/nc-gui/components/smartsheet/grid/canvas/index.vue` - 表格画布（包含轮询逻辑）

### 13.3 类型定义

- `packages/nc-gui/types/oceanbase-ai.ts` - TypeScript 类型定义

## 十四、实现细节

### 14.1 异步任务队列架构

**技术栈**：

- **BullMQ**：任务队列管理
- **Redis**：任务进度持久化存储
- **内存 Map**：热数据缓存

**任务生命周期**：

1. **任务创建**：API 接收请求，创建 BullMQ 任务，返回 `jobId`
2. **任务处理**：后台处理器逐行生成 AI 内容，实时更新进度
3. **进度存储**：批量更新策略，减少 Redis 写入频率
4. **状态查询**：前端轮询，优先从 Redis 读取进度
5. **任务完成**：清理资源，保留进度信息供查询（24 小时 TTL）

### 14.2 批量更新策略

**触发条件**：

- 每完成 `BATCH_UPDATE_SIZE`（5）行
- 或每 `BATCH_UPDATE_INTERVAL`（2000 毫秒）时间间隔
- 任务完成时，最后一次批量更新

**更新内容**：

- 已完成的 rowId 列表
- 失败的行ID和错误信息
- 完成计数和最后更新时间

### 14.3 状态恢复机制

**页面刷新后恢复状态**：

1. 前端检查是否有未完成的任务（通过 `jobId`）
2. 调用 `getJobStatus` API 查询任务状态
3. 优先从 Redis 读取进度信息（最持久）
4. 如果 Redis 有数据，恢复已完成的行状态
5. 继续轮询，直到任务完成或失败

**状态持久化**：

- Redis TTL：24 小时（足够长，支持页面刷新恢复）
- 内存缓存：5 分钟（给前端查询缓冲时间）
- BullMQ：任务完成后可能被移除（不依赖）

---

**文档版本**：v3.0  
**最后更新**：2025-01-XX  
**维护者**：NocoDB 开发团队

**更新内容**：

- ✅ 添加异步任务队列架构（BullMQ）
- ✅ 添加进度管理服务（Redis 存储）
- ✅ 添加批量更新策略
- ✅ 添加实时轮询机制
- ✅ 更新工作流程和技术细节

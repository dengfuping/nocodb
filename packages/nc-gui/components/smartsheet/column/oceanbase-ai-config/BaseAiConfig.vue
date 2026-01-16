<script setup lang="ts">
import type { ColumnType } from 'nocodb-sdk'
import { OceanbaseAIActionType } from '~/types/oceanbase-ai'

const props = defineProps<{
  modelValue: any
  availableFields?: ColumnType[]
  sourceId?: string
  scenarios: OceanbaseAIActionType[] // 支持的场景列表
}>()

const emit = defineEmits(['update:modelValue'])

const { t } = useI18n()

const meta = inject(MetaInj)!

const vModel = useVModel(props, 'modelValue', emit)

const { listModels } = useOceanbaseAi()

const models = ref<Array<{ model_name: string; model_type: string; endpoint_name: string }>>([])
const loadingModels = ref(false)

// 场景选项 - 根据传入的 scenarios 动态生成
const scenarioCandidates = computed(() => {
  const scenarioLabels: Record<OceanbaseAIActionType, string> = {
    [OceanbaseAIActionType.Summary]: t('labels.aiScenario.summary'),
    [OceanbaseAIActionType.Translation]: t('labels.aiScenario.translation'),
    [OceanbaseAIActionType.Extraction]: t('labels.aiScenario.extraction'),
    [OceanbaseAIActionType.Improvement]: t('labels.aiScenario.improvement'),
    [OceanbaseAIActionType.Customization]: t('labels.aiScenario.customization'),
    [OceanbaseAIActionType.Classification]: t('labels.aiScenario.classification'),
    [OceanbaseAIActionType.Rating]: t('labels.aiScenario.rating'),
    [OceanbaseAIActionType.Tag]: t('labels.aiScenario.tag'),
    [OceanbaseAIActionType.ImageGeneration]: t('labels.aiScenario.imageGeneration'),
  }

  const scenarioIcons: Record<OceanbaseAIActionType, string> = {
    [OceanbaseAIActionType.Summary]: 'layers',
    [OceanbaseAIActionType.Translation]: 'translation',
    [OceanbaseAIActionType.Extraction]: 'export',
    [OceanbaseAIActionType.Improvement]: 'edit',
    [OceanbaseAIActionType.Customization]: 'pencil',
    [OceanbaseAIActionType.Classification]: 'listChecks',
    [OceanbaseAIActionType.Rating]: 'star',
    [OceanbaseAIActionType.Tag]: 'tag',
    [OceanbaseAIActionType.ImageGeneration]: 'imageGeneration',
  }

  return props.scenarios.map((scenario) => ({
    id: scenario,
    label: scenarioLabels[scenario],
    icon: scenarioIcons[scenario],
  }))
})

// 辅助函数：确保 aiConfig 对象存在
const ensureAiConfig = () => {
  if (!vModel.value.colOptions) {
    vModel.value.colOptions = {}
  }
  if (!vModel.value.colOptions.aiConfig) {
    vModel.value.colOptions.aiConfig = {}
  }
}

// 场景类型
const scenarioType = computed({
  get: () => vModel.value?.colOptions?.aiConfig?.scenario_type || '',
  set: (value: string) => {
    ensureAiConfig()
    vModel.value.colOptions.aiConfig.scenario_type = value
  },
})

// 源字段 ID
const sourceFieldId = computed({
  get: () => vModel.value?.colOptions?.aiConfig?.source_field_id || '',
  set: (value: string) => {
    ensureAiConfig()
    vModel.value.colOptions.aiConfig.source_field_id = value
  },
})

// 目标语言（翻译场景）
const targetLanguage = computed({
  get: () => vModel.value?.colOptions?.aiConfig?.target_language || '',
  set: (value: string) => {
    ensureAiConfig()
    vModel.value.colOptions.aiConfig.target_language = value
  },
})

// 附加提示词
const attachPrompt = computed({
  get: () => vModel.value?.colOptions?.aiConfig?.attach_prompt || '',
  set: (value: string) => {
    ensureAiConfig()
    vModel.value.colOptions.aiConfig.attach_prompt = value
  },
})

// 提示词模板（自定义场景）
const promptTemplate = computed({
  get: () => vModel.value?.colOptions?.aiConfig?.prompt_template || '',
  set: (value: string) => {
    ensureAiConfig()
    vModel.value.colOptions.aiConfig.prompt_template = value
  },
})

// 模型键
const modelKey = computed({
  get: () => vModel.value?.colOptions?.aiConfig?.model_key,
  set: (value: string) => {
    ensureAiConfig()
    vModel.value.colOptions.aiConfig.model_key = value
  },
})

// 可用字段（排除当前字段）
const availableFieldsForSource = computed(() => {
  if (!props.availableFields || !meta.value?.columns) return []
  return meta.value.columns.filter(
    (c) => c.title && !c.system && (!vModel.value?.id || c.id !== vModel.value.id) && c.uidt !== 'Button' && c.uidt !== 'ID',
  )
})

// 来源字段搜索过滤函数
const filterSourceField = (input: string, option: { label: string; value: string }) => {
  if (!input) return true
  const searchText = input.toLowerCase()
  return option.label?.toLowerCase().includes(searchText) ?? false
}

// 获取占位符文本
const getAttachPromptPlaceholder = (scenario: string) => {
  const placeholderKeys: Record<string, string> = {
    [OceanbaseAIActionType.Summary]: 'placeholder.attachPrompt.summary',
    [OceanbaseAIActionType.Translation]: 'placeholder.attachPrompt.translation',
    [OceanbaseAIActionType.Extraction]: 'placeholder.attachPrompt.extraction',
    [OceanbaseAIActionType.Improvement]: 'placeholder.attachPrompt.improvement',
    [OceanbaseAIActionType.Classification]: 'placeholder.attachPrompt.classification',
    [OceanbaseAIActionType.Tag]: 'placeholder.attachPrompt.tag',
    [OceanbaseAIActionType.Rating]: 'placeholder.attachPrompt.rating',
    [OceanbaseAIActionType.ImageGeneration]: 'placeholder.attachPrompt.imageGeneration',
  }
  const key = placeholderKeys[scenario] || 'placeholder.attachPrompt.default'
  return t(key)
}

const loadModels = async () => {
  if (!props.sourceId) {
    message.warning(t('placeholder.sourceIdRequired'))
    return
  }

  loadingModels.value = true
  try {
    const result = await listModels(props.sourceId)
    models.value = result

    // 如果 modelKey 为空，使用第一个模型（默认模型）作为默认值
    if (!modelKey.value && result.length > 0) {
      const defaultModel = result.find((m) => m.is_default) || result[0]
      if (defaultModel) {
        modelKey.value = defaultModel.model_name
      }
    }
  } catch (e) {
    console.error('Failed to load models:', e)
  } finally {
    loadingModels.value = false
  }
}

onMounted(() => {
  if (props.sourceId) {
    loadModels()
  }
})

watch(
  () => props.sourceId,
  (newSourceId) => {
    if (newSourceId) {
      loadModels()
    }
  },
)
</script>

<template>
  <div class="flex flex-col gap-4">
    <!-- 场景类型选择 -->
    <a-form-item :label="$t('labels.aiScenario.type')" required>
      <NcSelect
        v-model:value="scenarioType"
        :options="scenarioCandidates.map((s) => ({ label: s.label, value: s.id }))"
        :placeholder="$t('placeholder.type')"
        class="w-full"
      />
    </a-form-item>

    <!-- 非自定义场景：来源字段选择和其他字段 -->
    <template v-if="scenarioType && scenarioType !== OceanbaseAIActionType.Customization">
      <a-form-item :label="$t('labels.aiScenario.sourceField')" required>
        <NcSelect
          v-model:value="sourceFieldId"
          :options="availableFieldsForSource.map((f) => ({ label: f.title, value: f.id }))"
          :placeholder="$t('placeholder.selectSourceField')"
          :show-search="true"
          :filter-option="filterSourceField"
          class="w-full"
        />
      </a-form-item>

      <!-- 翻译场景：目标语言 -->
      <a-form-item
        v-if="scenarioType === OceanbaseAIActionType.Translation"
        :label="$t('labels.aiScenario.targetLanguage')"
        required
      >
        <a-input
          :value="targetLanguage"
          :placeholder="$t('placeholder.targetLanguage')"
          class="w-full !rounded-lg"
          @update:value="targetLanguage = $event"
        />
      </a-form-item>

      <!-- 附加提示词 -->
      <a-form-item :label="$t('labels.aiScenario.attachPrompt')">
        <a-textarea
          v-model:value="attachPrompt"
          :placeholder="getAttachPromptPlaceholder(scenarioType)"
          :rows="3"
          class="w-full !rounded-lg"
        />
      </a-form-item>
    </template>

    <!-- 自定义场景：提示词模板 -->
    <template v-if="scenarioType === OceanbaseAIActionType.Customization">
      <a-form-item :label="$t('labels.promptTemplate')" required>
        <div class="nc-prompt-input-wrapper bg-nc-bg-gray-light rounded-lg w-full">
          <AiPromptWithFields
            v-model="promptTemplate"
            :options="availableFieldsForSource"
            :placeholder="$t('placeholder.promptTemplatePlaceholder')"
            prompt-field-tag-class-name="!text-nc-content-purple-dark font-weight-500"
            suggestion-icon-class-name="!text-nc-content-purple-medium"
          />
          <div class="rounded-b-lg flex items-center gap-1.5 p-1">
            <GeneralIcon icon="info" class="!text-nc-content-purple-medium w-3.5 h-3.5" />
            <span class="text-xs text-nc-content-gray-subtle2">
              {{ $t('tooltip.oceanbaseAIPromptTemplate') }}
            </span>
          </div>
        </div>
      </a-form-item>
    </template>

    <!-- 模型选择 -->
    <a-form-item v-if="scenarioType" :label="$t('labels.modelKey')" required>
      <NcSelect
        v-model:value="modelKey"
        :loading="loadingModels"
        :options="models.map((m) => ({ label: m.model_name, value: m.model_name }))"
        :placeholder="$t('placeholder.selectModel')"
        class="w-full"
      />
    </a-form-item>
  </div>
</template>

<style lang="scss" scoped>
.nc-prompt-input-wrapper {
  @apply border-1 border-nc-border-gray-medium;
  box-shadow: 0px 0px 4px 0px rgba(0, 0, 0, 0.08);
}
</style>

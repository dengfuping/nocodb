<script setup lang="ts">
import type { ColumnType } from 'nocodb-sdk'

const props = defineProps<{
  modelValue: any
  availableFields?: ColumnType[]
  sourceId?: string
}>()

const emit = defineEmits(['update:modelValue'])

const { t } = useI18n()

const meta = inject(MetaInj)!

const vModel = useVModel(props, 'modelValue', emit)

const { listModels, error: oceanbaseError } = useOceanbaseAi()

const previewRow = ref<any>({
  row: {},
  oldRow: {},
  rowMeta: { new: true },
})

const generatingPreview = ref(false)
const isAlreadyGenerated = ref(false)

const models = ref<Array<{ model_name: string; model_type: string; endpoint_name: string }>>([])
const loadingModels = ref(false)

// 确保 colOptions 存在
watch(
  () => vModel.value,
  (newVal) => {
    if (newVal && !newVal.colOptions) {
      newVal.colOptions = {}
    }
  },
  { immediate: true, deep: true },
)

const isEnabled = computed({
  get: () => {
    if (!vModel.value) return false
    if (!vModel.value.colOptions) {
      vModel.value.colOptions = {}
      return false
    }
    return !!vModel.value.colOptions.aiConfig
  },
  set: (value: boolean) => {
    if (!vModel.value) return
    if (!vModel.value.colOptions) {
      vModel.value.colOptions = {}
    }
    vModel.value.colOptions.aiConfig = value
    if (!value) {
      // 清除配置
      vModel.value.colOptions.aiConfig.model_key = undefined
      vModel.value.colOptions.aiConfig.prompt_template = undefined
      vModel.value.colOptions.aiConfig.parameters = undefined
      vModel.value.colOptions.aiConfig.reference_columns = undefined
    }
  },
})

const modelKey = computed({
  get: () => vModel.value?.colOptions?.model_key || '',
  set: (value: string) => {
    if (!vModel.value.colOptions) {
      vModel.value.colOptions = {}
    }
    vModel.value.colOptions.model_key = value
  },
})

const promptTemplate = computed({
  get: () => vModel.value?.colOptions?.prompt_template || '',
  set: (value: string) => {
    if (!vModel.value.colOptions) {
      vModel.value.colOptions = {}
    }
    vModel.value.colOptions.prompt_template = value
  },
})

const referenceColumns = computed({
  get: () => {
    const refs = vModel.value?.colOptions?.reference_columns
    return refs ? (typeof refs === 'string' ? JSON.parse(refs) : refs) : []
  },
  set: (value: string[]) => {
    if (!vModel.value.colOptions) {
      vModel.value.colOptions = {}
    }
    vModel.value.colOptions.reference_columns = JSON.stringify(value)
  },
})

const parameters = computed({
  get: () => {
    const params = vModel.value?.colOptions?.parameters
    return params ? (typeof params === 'string' ? JSON.parse(params) : params) : {}
  },
  set: (value: Record<string, any>) => {
    if (!vModel.value.colOptions) {
      vModel.value.colOptions = {}
    }
    vModel.value.colOptions.parameters = JSON.stringify(value)
  },
})

const availableFieldsForReference = computed(() => {
  if (!props.availableFields || !meta.value?.columns) return []
  return meta.value.columns.filter(
    (c) => c.title && !c.system && (!vModel.value?.id || c.id !== vModel.value.id) && c.uidt !== 'Button' && c.uidt !== 'ID',
  )
})

const isAutoFill = computed({
  get: () => !!vModel.value?.colOptions?.aiConfig?.auto_fill,
  set: (value: boolean) => {
    if (!vModel.value.colOptions) {
      vModel.value.colOptions = {}
    }
    vModel.value.colOptions.aiConfig.auto_fill = value
  },
})

const isPreviewEnabled = computed(() => {
  if (!promptTemplate.value || !modelKey.value) return false
  const hasFieldReference = availableFieldsForReference.value.some((f) => {
    return promptTemplate.value?.includes(`{${f.title}}`)
  })
  return hasFieldReference
})

const loadModels = async () => {
  if (!props.sourceId) {
    message.warning(t('placeholder.sourceIdRequired'))
    return
  }

  loadingModels.value = true
  try {
    const result = await listModels(props.sourceId)
    models.value = result
  } catch (e) {
    console.error('Failed to load models:', e)
  } finally {
    loadingModels.value = false
  }
}

onMounted(() => {
  // 确保 colOptions 存在
  if (vModel.value && !vModel.value.colOptions) {
    vModel.value.colOptions = {}
  }

  // 调试信息
  console.log('OceanbaseAIConfig mounted', {
    vModel: vModel.value,
    sourceId: props.sourceId,
    isEnabled: isEnabled.value,
  })

  if (props.sourceId && isEnabled.value) {
    loadModels()
  }
})

watch(
  () => props.sourceId,
  (newSourceId) => {
    if (newSourceId && isEnabled.value) {
      loadModels()
    }
  },
)

watch(isEnabled, (enabled) => {
  if (enabled && props.sourceId) {
    loadModels()
  }
})

const generatePreview = async () => {
  if (!meta.value?.id || !vModel.value?.id || !modelKey.value || !promptTemplate.value) {
    message.warning(t('placeholder.configureModelKeyAndPrompt'))
    return
  }

  generatingPreview.value = true

  try {
    // 使用第一个可用的行 ID 进行预览
    // 注意：这里简化了实现，实际使用时需要从表格数据中获取行 ID
    message.info(t('placeholder.previewRequiresTableData'))
    isAlreadyGenerated.value = false
  } catch (e) {
    console.error('Failed to generate preview:', e)
    message.error(t('placeholder.failedToGeneratePreview'))
  } finally {
    generatingPreview.value = false
  }
}
</script>

<template>
  <div class="flex flex-col gap-4 nc-oceanbase-ai-config" data-testid="oceanbase-ai-config">
    <a-form-item>
      <div class="flex items-center gap-1">
        <NcSwitch v-model:checked="isEnabled">
          <div class="text-sm text-gray-800 select-none font-semibold">
            {{ $t('labels.enableOceanbaseAI') }}
          </div>
        </NcSwitch>
        <NcTooltip class="ml-2 mr-[40px] flex cursor-pointer">
          <template #title>
            {{ $t('tooltip.oceanbaseAI') }}
          </template>
          <GeneralIcon icon="info" class="text-nc-content-gray-muted hover:text-nc-content-gray-subtle opacity-70 w-3.5 h-3.5" />
        </NcTooltip>
      </div>
    </a-form-item>

    <template v-if="isEnabled">
      <a-form-item :label="$t('labels.modelKey')" required>
        <NcSelect
          v-model:value="modelKey"
          :loading="loadingModels"
          :options="models.map((m) => ({ label: m.model_name, value: m.model_name }))"
          :placeholder="$t('placeholder.selectModel')"
          class="w-full"
          @click="loadModels"
        />
      </a-form-item>

      <a-form-item :label="$t('labels.promptTemplate')" required>
        <div class="nc-prompt-input-wrapper bg-nc-bg-gray-light rounded-lg w-full">
          <AiPromptWithFields
            v-model="promptTemplate"
            :options="availableFieldsForReference"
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

      <a-form-item :label="$t('labels.referenceColumns')">
        <NcSelect
          v-model:value="referenceColumns"
          :options="availableFieldsForReference.map((f) => ({ label: f.title, value: f.id }))"
          :placeholder="$t('placeholder.selectReferenceColumns')"
          mode="multiple"
          class="w-full"
        />
      </a-form-item>

      <a-form-item :label="$t('labels.parameters')">
        <div class="flex flex-col gap-2">
          <div class="flex items-center gap-2">
            <label class="text-xs text-gray-600 w-24">{{ $t('labels.temperature') }}:</label>
            <a-input-number v-model:value="parameters.temperature" :min="0" :max="2" :step="0.1" class="flex-1" />
          </div>
          <div class="flex items-center gap-2">
            <label class="text-xs text-gray-600 w-24">{{ $t('labels.topP') }}:</label>
            <a-input-number v-model:value="parameters.top_p" :min="0" :max="1" :step="0.1" class="flex-1" />
          </div>
          <div class="flex items-center gap-2">
            <label class="text-xs text-gray-600 w-24">{{ $t('labels.maxTokens') }}:</label>
            <a-input-number v-model:value="parameters.max_tokens" :min="1" :max="4096" :step="1" class="flex-1" />
          </div>
        </div>
      </a-form-item>

      <a-form-item>
        <div class="flex items-center gap-1">
          <NcSwitch v-model:checked="isAutoFill">
            <div class="text-sm text-gray-800 select-none font-semibold">
              {{ $t('labels.autoFill') }}
            </div>
          </NcSwitch>
          <NcTooltip class="ml-2 flex cursor-pointer">
            <template #title>
              {{ $t('tooltip.oceanbaseAIAutoFill') }}
            </template>
            <GeneralIcon
              icon="info"
              class="text-nc-content-gray-muted hover:text-nc-content-gray-subtle opacity-70 w-3.5 h-3.5"
            />
          </NcTooltip>
        </div>
      </a-form-item>

      <!-- Preview Section -->
      <div v-if="isPreviewEnabled" class="nc-ai-options-preview p-4">
        <div class="flex items-center justify-between mb-2">
          <span class="text-sm font-semibold">{{ $t('labels.preview') }}</span>
          <NcTooltip>
            <template #title>
              {{ $t('tooltip.oceanbaseAIPreview') }}
            </template>
            <NcButton
              type="secondary"
              size="small"
              :loading="generatingPreview"
              :disabled="!isPreviewEnabled || generatingPreview"
              class="nc-aioptions-preview-generate-btn"
              :class="{ 'nc-is-already-generated': isAlreadyGenerated }"
              @click="generatePreview"
            >
              <GeneralIcon icon="ncAutoAwesome" class="mr-1" />
              {{ generatingPreview ? $t('labels.generating') : $t('labels.generatePreview') }}
            </NcButton>
          </NcTooltip>
        </div>
        <div v-if="previewRow.row?.[vModel?.title || 'temp_title']?.value">
          <div class="relative">
            <LazySmartsheetRow :row="previewRow">
              <LazySmartsheetCell
                :edit-enabled="true"
                :model-value="previewRow.row[vModel?.title || 'temp_title']"
                :column="{ ...vModel, title: vModel.title || 'Untitled AI Text' }"
                class="!border-none h-auto my-auto pl-1"
              />
            </LazySmartsheetRow>
          </div>
        </div>
      </div>

      <div v-if="oceanbaseError" class="text-xs text-red-500">
        {{ oceanbaseError }}
      </div>
    </template>
  </div>
</template>

<style lang="scss" scoped>
.nc-prompt-input-wrapper {
  @apply border-1 border-nc-border-gray-medium;
  box-shadow: 0px 0px 4px 0px rgba(0, 0, 0, 0.08);
}

.nc-ai-options-preview {
  @apply rounded-lg border-1 border-nc-border-gray-medium;
  box-shadow: 0px 0px 4px 0px rgba(0, 0, 0, 0.08);

  :deep(.nc-text-area-expand-btn) {
    @apply right-1;
  }
}

.nc-aioptions-preview-generate-btn {
  &:not(.nc-is-already-generated) {
    &.nc-preview-enabled {
      @apply !border-transparent;
    }
  }
}
</style>

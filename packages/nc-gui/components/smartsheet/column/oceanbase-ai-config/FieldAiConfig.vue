<script setup lang="ts">
import type { ColumnType } from 'nocodb-sdk'
import BaseAiConfig from './BaseAiConfig.vue'
import { FIELD_TYPE_AI_SCENARIOS } from '~/types/oceanbase-ai'

const props = defineProps<{
  modelValue: any
  availableFields?: ColumnType[]
  sourceId?: string
}>()

const emit = defineEmits(['update:modelValue'])

const vModel = useVModel(props, 'modelValue', emit)

// 获取字段类型
const fieldType = computed(() => {
  return vModel.value?.uidt || vModel.value?.type
})

// 获取该字段类型支持的场景
const supportedScenarios = computed(() => {
  if (!fieldType.value) return []
  // fieldType.value 已经是字符串，如 'SingleLineText', 'LongText' 等
  // 直接使用作为键查找
  return FIELD_TYPE_AI_SCENARIOS[fieldType.value] || []
})

// 判断是否支持 AI
const isSupported = computed(() => {
  return supportedScenarios.value.length > 0
})

// 是否启用
const isEnabled = computed({
  get: () => {
    if (!vModel.value?.colOptions?.aiConfig) return false
    return !!vModel.value.colOptions.aiConfig.scenario_type
  },
  set: (value: boolean) => {
    if (!vModel.value.colOptions) {
      vModel.value.colOptions = {}
    }
    if (!vModel.value.colOptions.aiConfig) {
      vModel.value.colOptions.aiConfig = {}
    }
    if (!value) {
      // 清除配置
      vModel.value.colOptions.aiConfig = undefined
    }
  },
})

// 是否展开（如果有配置则默认展开）
const isExpanded = ref(!!vModel.value?.colOptions?.aiConfig?.scenario_type)

// 切换展开/折叠
const toggleExpand = () => {
  isExpanded.value = !isExpanded.value
  // 如果展开且未启用，则启用
  if (isExpanded.value && !isEnabled.value) {
    isEnabled.value = true
  }
}

// 移除配置
const removeConfig = () => {
  isEnabled.value = false
  isExpanded.value = false
}

onMounted(() => {
  if (vModel.value && !vModel.value.colOptions) {
    vModel.value.colOptions = {}
  }
})

watch(isEnabled, (enabled) => {
  if (enabled) {
    isExpanded.value = true
  } else {
    isExpanded.value = false
  }
})

// 获取该字段类型支持的场景列表
const fieldScenarios = computed(() => {
  if (!fieldType.value) return []
  return FIELD_TYPE_AI_SCENARIOS[fieldType.value] || []
})
</script>

<template>
  <div v-if="isSupported" class="nc-oceanbase-ai-config" data-testid="oceanbase-ai-config">
    <div class="w-full rounded-md border-1 border-solid border-nc-border-gray-medium text-sm shadow-sm">
      <!-- 头部：带渐变背景的可折叠区域 -->
      <div
        class="group flex cursor-pointer select-none items-center justify-between px-3 py-2 rounded-md gap-x-2 transition-all duration-500 ease-in-out bg-gradient-to-r from-teal-100 via-blue-50 to-rose-50 hover:from-teal-100/70 hover:via-blue-50/70 hover:to-rose-50/70"
        :class="{ 'rounded-b-none': isExpanded }"
        @click="toggleExpand"
      >
        <div class="flex shrink-0 items-center gap-x-1">
          <GeneralIcon icon="ncAutoAwesome" class="w-4 h-4 text-amber-500" />
          <span class="text-sm font-semibold">{{ $t('labels.aiConfig') }}</span>
        </div>
        <div class="flex items-center gap-x-3 overflow-hidden">
          <span
            v-if="isEnabled && vModel.value?.colOptions?.aiConfig?.scenario_type"
            class="cursor-pointer truncate border-b border-nc-content-gray-subtle/80 text-xs text-nc-content-gray-subtle"
            @click.stop="removeConfig"
          >
            {{ $t('labels.removeConfig') }}
          </span>
          <GeneralIcon :icon="isExpanded ? 'arrowDown' : 'arrowRight'" class="w-4 h-4 shrink-0 transition-transform" />
        </div>
      </div>

      <!-- 内容区域：展开时显示 -->
      <div v-if="isExpanded" class="space-y-4 border-t border-nc-border-gray-medium p-4">
        <BaseAiConfig v-model="vModel" :available-fields="availableFields" :source-id="sourceId" :scenarios="fieldScenarios" />
      </div>
    </div>
  </div>
</template>

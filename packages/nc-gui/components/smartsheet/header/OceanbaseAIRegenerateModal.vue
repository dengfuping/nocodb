<script setup lang="ts">
import type { ColumnType } from 'nocodb-sdk'

interface Props {
  visible: boolean
  column: ColumnType
  totalRows: number
  emptyRows: number
  filledRows: number
}

const props = defineProps<Props>()

const emit = defineEmits<{
  'update:visible': [value: boolean]
  'confirm': [mode: 'fillEmpty' | 'generateAll']
}>()

const { t } = useI18n()

const vModel = useVModel(props, 'visible', emit)

const selectedMode = ref<'fillEmpty' | 'generateAll'>('fillEmpty')

const handleConfirm = () => {
  emit('confirm', selectedMode.value)
  vModel.value = false
}

const handleCancel = () => {
  vModel.value = false
}
</script>

<template>
  <NcModal v-model:visible="vModel" size="small" :closable="true" :show-separator="true">
    <template #header>
      <div class="text-lg font-semibold">{{ t('labels.regenerateAIField') }}</div>
    </template>

    <div class="flex flex-col gap-4">
      <div class="text-sm text-gray-600">
        {{ t('labels.regenerateAIFieldDescription', { count: props.totalRows }) }}
      </div>

      <a-radio-group v-model:value="selectedMode" class="nc-oceanbase-ai-regenerate-options w-full">
        <!-- 仅填充空单元格 -->
        <a-radio value="fillEmpty" class="nc-option-item">
          <div class="flex flex-col gap-1 ml-2">
            <div class="flex items-center gap-2">
              <span class="font-medium text-base">{{ t('labels.fillEmptyCells') }}</span>
              <span class="text-xs text-gray-500">({{ props.emptyRows }}/{{ props.totalRows }})</span>
              <span class="text-xs px-2 py-0.5 text-primary rounded">{{ t('labels.recommended') }}</span>
            </div>
            <div class="text-sm text-gray-500">{{ t('labels.fillEmptyCellsDescription') }}</div>
          </div>
        </a-radio>

        <!-- 整列生成 -->
        <a-radio value="generateAll" class="nc-option-item">
          <div class="flex flex-col gap-1 ml-2">
            <div class="flex items-center gap-2">
              <span class="font-medium text-base">{{ t('labels.generateEntireColumn') }}</span>
              <span class="text-xs text-gray-500">({{ props.totalRows }})</span>
            </div>
            <div class="text-sm text-gray-500">
              {{ t('labels.generateEntireColumnDescription', { count: props.filledRows }) }}
            </div>
          </div>
        </a-radio>
      </a-radio-group>

      <div class="flex justify-end gap-2 pt-2 border-t border-gray-200 mt-2">
        <NcButton type="secondary" size="small" @click="handleCancel">
          {{ t('general.cancel') }}
        </NcButton>
        <NcButton type="primary" size="small" @click="handleConfirm">
          {{ selectedMode === 'fillEmpty' ? t('labels.fillEmptyCells') : t('labels.generateEntireColumn') }}
        </NcButton>
      </div>
    </div>
  </NcModal>
</template>

<style lang="scss" scoped>
.nc-oceanbase-ai-regenerate-options {
  :deep(.ant-radio-group) {
    @apply flex flex-col gap-3;
  }

  :deep(.ant-radio-wrapper) {
    @apply mb-4 !flex !items-start w-full px-3 py-2.5 border-1 border-gray-200 rounded-lg transition-all;
    @apply hover:border-gray-300 hover:shadow-sm;

    .ant-radio {
      @apply !top-0.5 !mt-0;
    }

    .ant-radio + span {
      @apply !flex !pl-2;
    }

    &.ant-radio-wrapper-checked {
      @apply border-primary shadow-sm;

      &:focus-within {
        @apply shadow-selected;
      }
    }

    &:not(.ant-radio-wrapper-disabled):not(:hover):not(:focus-within):not(.ant-radio-wrapper-checked) {
      box-shadow: 0px 0px 4px 0px rgba(0, 0, 0, 0.08);
    }

    &:hover:not(:focus-within):not(.ant-radio-wrapper-disabled) {
      box-shadow: 0px 0px 4px 0px rgba(0, 0, 0, 0.24);
    }
  }
}
</style>

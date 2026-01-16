<script setup lang="ts">
import type { ColumnType } from 'nocodb-sdk'
import { UITypes } from 'nocodb-sdk'

interface Props {
  modelValue?: any
}

const props = defineProps<Props>()

const emits = defineEmits(['update:modelValue', 'save'])

const { generateContent } = useOceanbaseAi()

const { row } = useSmartsheetRowStoreOrThrow()

const { isUIAllowed } = useRoles()

const isPublic = inject(IsPublicInj, ref(false))

const meta = inject(MetaInj, ref())

const column = inject(ColumnInj) as Ref<ColumnType>

const editEnabled = inject(EditModeInj, ref(false))

const readOnly = inject(ReadonlyInj, ref(false))

const isGrid = inject(IsGridInj, ref(false))

const isGallery = inject(IsGalleryInj, ref(false))

const isKanban = inject(IsKanbanInj, ref(false))

const isExpandedForm = inject(IsExpandedFormOpenInj, ref(false))

const extensionConfig = inject(ExtensionConfigInj, ref({ isPageDesignerPreviewPanel: false }))

const isPageDesignerPreviewPanel = computed(() => {
  return extensionConfig.value.isPageDesignerPreviewPanel
})

const active = inject(ActiveCellInj, null)

const isCanvasInjected = inject(IsCanvasInjectionInj, false)

const rowHeight = inject(RowHeightInj, ref(undefined))

const isForm = inject(IsFormInj, ref(false))

const isEditColumn = inject(EditColumnInj, ref(false))

const vModel = useVModel(props, 'modelValue', emits)

// 生成状态管理
const generatingRows = ref<string[]>([])
const generatingColumnRows = ref<string[]>([])

const pk = computed(() => {
  if (!meta.value?.columns) return
  return extractPkFromRow(unref(row).row, meta.value.columns)
})

const isGenerating = computed(() => {
  return !!(
    pk.value &&
    generatingRows.value.includes(pk.value) &&
    column.value?.id &&
    generatingColumnRows.value.includes(column.value.id)
  )
})

const generate = async () => {
  if (!meta?.value?.id || !meta.value.columns || !column?.value?.id) return

  if (!pk.value) return

  generatingRows.value.push(pk.value)
  generatingColumnRows.value.push(column.value.id)

  try {
    const res = await generateContent({
      modelId: meta.value.id,
      columnId: column.value.id,
      rowIds: [pk.value],
    })

    if (res?.length && res[0] && column.value.title) {
      const generatedValue = res[0][column.value.title]
      vModel.value = generatedValue
      emits('save')
    }
  } catch (error) {
    console.error('Failed to generate content:', error)
  } finally {
    generatingRows.value = generatingRows.value.filter((v) => v !== pk.value)
    generatingColumnRows.value = generatingColumnRows.value.filter((v) => v !== column.value.id)
  }
}

const isDisabledAiButton = computed(() => {
  return isGenerating.value || isPublic.value || !isUIAllowed('dataEdit')
})

// 根据字段类型决定渲染的组件
const baseCellType = computed(() => {
  if (!column.value) return 'text'
  const uidt = column.value.uidt

  if (uidt === UITypes.LongText) return 'textarea'
  if (uidt === UITypes.SingleLineText) return 'text'
  if (uidt === UITypes.Date || uidt === UITypes.DateTime) return 'date'
  if (uidt === UITypes.Number || uidt === UITypes.Rating) return 'number'
  if (uidt === UITypes.SingleSelect || uidt === UITypes.MultiSelect) return 'select'
  if (uidt === UITypes.Attachment) return 'attachment'

  return 'text'
})

// 判断是否显示只读字段
const showReadonlyField = computed(() => {
  return readOnly.value || !editEnabled.value
})

// 监听编辑状态变化，编辑完成时触发保存
watch(editEnabled, (newVal, oldVal) => {
  if (oldVal && !newVal) {
    // 编辑完成，触发保存
    emits('save')
  }
})
</script>

<template>
  <div
    v-if="(!readOnly || isGallery || isKanban) && !vModel"
    class="flex items-center w-full"
    :class="{
      'justify-center': isGrid && !isExpandedForm,
    }"
  >
    <NcTooltip :disabled="!isPublic && isUIAllowed('dataEdit')" class="flex">
      <template #title>
        {{ $t('tooltip.oceanbaseAiGenerate') }}
      </template>
      <button
        class="nc-cell-oceanbase-ai-button nc-cell-button"
        :class="{
          'is-expanded-form': isExpandedForm,
        }"
        size="small"
        :disabled="isDisabledAiButton"
        @click.stop="generate"
      >
        <div class="flex items-center gap-1">
          <GeneralLoader v-if="isGenerating" size="regular" />
          <GeneralIcon v-else icon="ncAutoAwesome" class="h-4 w-4" />
          <span class="leading-[18px] truncate font-medium" :class="{ 'text-sm': isExpandedForm, 'text-small': !isExpandedForm }">
            {{ $t('labels.generate') }}
          </span>
        </div>
      </button>
    </NcTooltip>
  </div>

  <!-- 根据基础字段类型渲染相应的单元格组件 -->
  <template v-else-if="vModel">
    <!-- LongText 类型 -->
    <LazyCellTextArea
      v-if="baseCellType === 'textarea'"
      v-model="vModel"
      :is-ai="true"
      :is-field-ai-integration-available="true"
      @update:model-value="emits('save')"
      @generate="generate"
    />

    <!-- 其他类型支持编辑和重新生成 -->
    <div v-else class="nc-cell-oceanbase-ai-content-wrapper relative group w-full">
      <!-- 文本类型 -->
      <template v-if="baseCellType === 'text'">
        <CellTextReadonly v-if="showReadonlyField" :model-value="vModel" />
        <CellTextEditor v-else v-model="vModel" />
      </template>

      <!-- 数字类型 -->
      <template v-else-if="baseCellType === 'number'">
        <CellFloatReadonly v-if="showReadonlyField" :model-value="vModel" />
        <CellFloatEditor v-else v-model="vModel" />
      </template>

      <!-- 日期类型 -->
      <template v-else-if="baseCellType === 'date'">
        <CellDateReadonly v-if="showReadonlyField" :model-value="vModel" />
        <CellDateEditor v-else v-model="vModel" @save="emits('save')" />
      </template>

      <!-- 默认文本显示 -->
      <template v-else>
        <LazyCellClampedText
          v-if="rowHeight && showReadonlyField"
          class="nc-cell-field clamped-text"
          :value="vModel"
          :lines="rowHeight"
          :style="{ 'word-break': 'break-word' }"
        />
        <span v-else-if="showReadonlyField" class="nc-cell-field">{{ vModel }}</span>
        <CellTextEditor v-else v-model="vModel" />
      </template>

      <!-- 重新生成按钮 -->
      <div
        v-if="!isPageDesignerPreviewPanel && !editEnabled"
        class="!absolute !hidden nc-oceanbase-ai-generate-btn group-hover:block z-3 items-center gap-1"
        :class="{
          'active': active && isCanvasInjected,
          'right-1': isForm,
          'right-0': !isForm,
          'top-0 right-0': isGrid && !isExpandedForm && !isForm,
          '!right-2 top-2': isGrid && !isExpandedForm && !isForm && (editEnabled || isForm),
          'top-1': !(isGrid && !isExpandedForm && !isForm),
        }"
      >
        <NcTooltip
          v-if="!editEnabled && !isForm && !readOnly && !isExpandedForm && !isEditColumn"
          placement="bottom"
          class="nc-action-icon"
        >
          <template #title>
            {{ isGenerating ? $t('labels.reGenerating') : $t('labels.reGenerate') }}
          </template>
          <NcButton
            type="secondary"
            size="xsmall"
            class="!p-0 !w-5 !h-5 !min-w-[fit-content] nc-oceanbase-ai-generate"
            :disabled="isGenerating"
            loader-size="small"
            icon-only
            @click.stop="generate"
          >
            <template #icon>
              <GeneralIcon
                icon="refresh"
                class="transform group-hover:(!text-gray-800) text-gray-700 w-3 h-3"
                :class="{ 'animate-infinite animate-spin': isGenerating }"
              />
            </template>
          </NcButton>
        </NcTooltip>
      </div>
    </div>
  </template>
</template>

<style scoped lang="scss">
.nc-cell-button {
  @apply px-2 flex items-center gap-2 transition-all justify-center bg-nc-bg-purple-light hover:bg-nc-bg-purple-dark text-nc-content-purple-medium;

  box-shadow: 0px 3px 1px -2px rgba(0, 0, 0, 0.06), 0px 5px 3px -2px rgba(0, 0, 0, 0.02);

  .nc-loader {
    @apply !text-nc-content-purple-dark;
  }

  &.is-expanded-form {
    @apply h-8 rounded-lg my-1;
  }

  &:not(.is-expanded-form) {
    @apply h-6 rounded-md;
  }

  &:focus-within {
    @apply outline-none ring-0;
    box-shadow: 0px 0px 0px 2px var(--nc-bg-default), 0px 0px 0px 4px var(--color-purple-500);
  }

  &[disabled] {
    @apply !bg-gray-100 opacity-50;
  }
}

.nc-cell-oceanbase-ai-content-wrapper {
  @apply w-full;

  .nc-oceanbase-ai-generate-btn {
    &.active {
      @apply !block;
    }
  }
}
</style>

<style lang="scss">
.nc-data-cell {
  &:has(.nc-cell-oceanbase-ai-button) {
    @apply !border-none;
    box-shadow: none !important;

    &:focus-within:not(.nc-readonly-div-data-cell):not(.nc-system-field) {
      box-shadow: none !important;
    }
  }

  &:has(.nc-cell-oceanbase-ai-button.is-expanded-form) {
    @apply -mt-1 -ml-1;
  }
}
</style>

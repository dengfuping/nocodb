<script setup lang="ts">
import type { ColumnType } from 'nocodb-sdk'
import FieldAiConfig from './oceanbase-ai-config/FieldAiConfig.vue'

const props = defineProps<{
  modelValue: any
}>()

const emit = defineEmits(['update:modelValue'])

const meta = inject(MetaInj)!

const vModel = useVModel(props, 'modelValue', emit)

const availableFields = computed(() => {
  if (!meta.value?.columns) return []
  return meta.value.columns.filter(
    (c) =>
      c.title &&
      !c.system &&
      (!vModel.value?.id || c.id !== vModel.value.id) &&
      c.uidt !== 'Button' &&
      c.uidt !== 'ID',
  )
})

const sourceId = computed(() => {
  return meta.value?.source_id
})
</script>

<template>
  <div class="flex flex-col gap-4">
    <!-- Oceanbase AI Configuration -->
    <hr class="border-nc-border-gray-medium" />
    <FieldAiConfig v-model="vModel" :available-fields="availableFields" :source-id="sourceId" />
  </div>
</template>


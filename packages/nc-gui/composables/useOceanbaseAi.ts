import axios from 'axios'

export interface OceanbaseAIModel {
  model_name: string
  model_type: string
  endpoint_name: string
  is_default?: boolean // 是否为默认模型
}

export interface OceanbaseAIEndpoint {
  endpoint_name: string
  endpoint_url: string
  endpoint_type: string
}

export interface OceanbaseAIGenerateParams {
  modelId: string
  columnId: string
  rowIds: string[]
}

export const useOceanbaseAi = createSharedComposable(() => {
  const { $api } = useNuxtApp()

  const loading = ref(false)
  const error = ref<string>('')

  /**
   * 列出可用的 AI 模型
   */
  const listModels = async (sourceId: string): Promise<OceanbaseAIModel[]> => {
    try {
      loading.value = true
      error.value = ''

      const response = await $api.instance.get('/api/v2/oceanbase-ai/models', {
        params: { sourceId },
      })

      return response.data || []
    } catch (e: any) {
      console.error(e)
      const errorMsg = e?.response?.data?.msg || e?.message || 'Failed to list models'
      error.value = errorMsg
      message.error(errorMsg)
      return []
    } finally {
      loading.value = false
    }
  }

  /**
   * 列出可用的 AI 模型端点
   */
  const listEndpoints = async (sourceId: string): Promise<OceanbaseAIEndpoint[]> => {
    try {
      loading.value = true
      error.value = ''

      const response = await $api.instance.get('/api/v2/oceanbase-ai/endpoints', {
        params: { sourceId },
      })

      return response.data || []
    } catch (e: any) {
      console.error(e)
      const errorMsg = e?.response?.data?.msg || e?.message || 'Failed to list endpoints'
      error.value = errorMsg
      message.error(errorMsg)
      return []
    } finally {
      loading.value = false
    }
  }

  /**
   * 创建 AI 模型端点
   */
  const createEndpoint = async (params: {
    sourceId: string
    endpointName: string
    endpointUrl: string
    endpointType: string
    endpointAuth: Record<string, any>
  }): Promise<void> => {
    try {
      loading.value = true
      error.value = ''

      await $api.instance.post('/api/v2/oceanbase-ai/endpoints', params)
      message.success('Endpoint created successfully')
    } catch (e: any) {
      console.error(e)
      const errorMsg = e?.response?.data?.msg || e?.message || 'Failed to create endpoint'
      error.value = errorMsg
      message.error(errorMsg)
      throw e
    } finally {
      loading.value = false
    }
  }

  /**
   * 创建 AI 模型
   */
  const createModel = async (params: {
    sourceId: string
    modelName: string
    endpointName: string
    modelType: 'COMPLETE' | 'EMBED' | 'RERANK'
  }): Promise<void> => {
    try {
      loading.value = true
      error.value = ''

      await $api.instance.post('/api/v2/oceanbase-ai/models', params)
      message.success('Model created successfully')
    } catch (e: any) {
      console.error(e)
      const errorMsg = e?.response?.data?.msg || e?.message || 'Failed to create model'
      error.value = errorMsg
      message.error(errorMsg)
      throw e
    } finally {
      loading.value = false
    }
  }

  /**
   * 生成 AI 内容
   * @param params 生成参数
   * @param signal 可选的 AbortSignal，用于取消请求
   * @returns 返回 { jobId, status, rowIds }，任务在后台异步处理
   */
  const generateContent = async (
    params: OceanbaseAIGenerateParams,
    signal?: AbortSignal,
  ): Promise<{ jobId: string; status: string; rowIds: string[] }> => {
    try {
      loading.value = true
      error.value = ''

      const response = await $api.instance.post(
        `/api/v2/oceanbase-ai/tables/${params.modelId}/columns/${params.columnId}/generate`,
        { rowIds: params.rowIds },
        { signal }, // 传递 signal 以支持取消
      )

      return response.data || { jobId: '', status: 'error', rowIds: [] }
    } catch (e: any) {
      // 如果是取消请求，不显示错误消息
      if (axios.isCancel(e) || e.name === 'AbortError' || e.name === 'CanceledError') {
        throw e
      }
      console.error(e)
      const errorMsg = e?.response?.data?.msg || e?.message || 'Failed to generate content'
      error.value = errorMsg
      message.error(errorMsg)
      throw e
    } finally {
      loading.value = false
    }
  }

  /**
   * 查询任务状态
   * @param jobId 任务 ID
   * @returns 任务状态信息
   */
  const getJobStatus = async (
    jobId: string,
  ): Promise<{
    jobId: string
    status: string
    progress?: {
      completedRowIds?: string[]
      total?: number
      completed?: number
    }
    error?: string
  }> => {
    try {
      const response = await $api.instance.get(`/api/v2/oceanbase-ai/jobs/${jobId}/status`)
      return response.data || { jobId, status: 'unknown' }
    } catch (e: any) {
      console.error('Failed to get job status:', e)
      return {
        jobId,
        status: 'error',
        error: e?.response?.data?.msg || e?.message || 'Failed to get job status',
      }
    }
  }

  return {
    loading,
    error,
    listModels,
    listEndpoints,
    createEndpoint,
    createModel,
    generateContent,
    getJobStatus,
  }
})

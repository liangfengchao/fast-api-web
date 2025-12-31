/**
 * 流式响应工具类
 * 支持 SSE (Server-Sent Events) 流式请求，自动处理 401 token 刷新
 */
import { BASE_URL, refreshToken, logout, getIsRefreshing, setIsRefreshing } from './token'

// ==================== Token 刷新相关 ====================
const waitingStreamRequests: Array<{
  url: string
  options: RequestInit
  resolve: (stream: ReadableStream<Uint8Array>) => void
  reject: (error: any) => void
}> = []

/**
 * 处理等待中的流式请求（刷新成功后）
 */
const processWaitingStreamRequests = (token: string | null, error?: any) => {
  waitingStreamRequests.forEach(({ url, options, resolve, reject }) => {
    if (error) {
      reject(error)
    } else if (token) {
      // 用新 token 更新请求头并重试
      const newHeaders = new Headers(options.headers)
      newHeaders.set('Authorization', `Bearer ${token}`)
      fetchStream(url, { ...options, headers: newHeaders }, true)
        .then(resolve)
        .catch(reject)
    } else {
      reject(new Error('刷新令牌失败'))
    }
  })
  waitingStreamRequests.length = 0
}

/**
 * 处理 401 错误：自动刷新 token（流式请求专用）
 */
const handleStreamUnauthorized = async (
  url: string,
  options: RequestInit,
  retry: boolean = false
): Promise<ReadableStream<Uint8Array>> => {
  // 如果已经重试过，直接退出登录（防止无限循环）
  if (retry) {
    logout()
    throw new Error('认证失败')
  }

  // 如果正在刷新，将请求加入等待队列
  if (getIsRefreshing()) {
    return new Promise((resolve, reject) => {
      waitingStreamRequests.push({
        url,
        options,
        resolve,
        reject
      })
    })
  }

  // 开始刷新 token
  setIsRefreshing(true)

  try {
    const newToken = await refreshToken()

    if (newToken) {
      // 刷新成功：先处理等待队列中的其他请求
      processWaitingStreamRequests(newToken)
      setIsRefreshing(false)
      
      // 然后重试当前请求
      const newHeaders = new Headers(options.headers)
      newHeaders.set('Authorization', `Bearer ${newToken}`)
      return fetchStream(url, { ...options, headers: newHeaders }, true)
    } else {
      // 刷新失败：refresh_token 也过期了
      processWaitingStreamRequests(null, new Error('刷新令牌失败'))
      setIsRefreshing(false)
      logout()
      throw new Error('刷新令牌失败')
    }
  } catch (error) {
    processWaitingStreamRequests(null, error)
    setIsRefreshing(false)
    logout()
    throw error
  }
}

/**
 * 获取流式响应（内部方法）
 */
const fetchStream = async (
  url: string,
  options: RequestInit,
  retry: boolean = false
): Promise<ReadableStream<Uint8Array>> => {
  const response = await fetch(url, options)

  // 处理 401 错误
  if (response.status === 401) {
    return handleStreamUnauthorized(url, options, retry)
  }

  if (!response.ok) {
    throw new Error(`HTTP error! status: ${response.status}`)
  }

  if (!response.body) {
    throw new Error('Response body is null')
  }

  return response.body
}

/**
 * 流式请求配置
 */
export interface StreamRequestConfig {
  url: string
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH'
  headers?: Record<string, string>
  body?: any
}

/**
 * 获取流式响应（返回 ReadableStream）
 * 自动处理 token 刷新，支持 401 自动重试
 * 
 * @param config 请求配置
 * @returns ReadableStream<Uint8Array>
 * 
 * @example
 * ```typescript
 * const stream = await fetchStreamResponse({
 *   url: '/api/ai/chat/stream',
 *   method: 'POST',
 *   body: { message: 'Hello' }
 * })
 * ```
 */
export const fetchStreamResponse = async (
  config: StreamRequestConfig
): Promise<ReadableStream<Uint8Array>> => {
  const { url, method = 'POST', headers = {}, body } = config

  // 构建完整 URL
  const fullUrl = url.startsWith('http') ? url : `${BASE_URL}${url}`

  // 获取 token
  const token = localStorage.getItem('token')
  const requestHeaders: Record<string, string> = {
    'Content-Type': 'application/json',
    ...headers,
  }
  
  if (token) {
    requestHeaders['Authorization'] = `Bearer ${token}`
  }

  // 构建请求选项
  const options: RequestInit = {
    method,
    headers: requestHeaders,
  }

  // 如果有 body，序列化为 JSON
  if (body) {
    options.body = JSON.stringify(body)
  }

  // 发送请求并获取流式响应
  return fetchStream(fullUrl, options)
}


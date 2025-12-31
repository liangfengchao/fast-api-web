import axios, { AxiosInstance, InternalAxiosRequestConfig, AxiosResponse, AxiosError } from 'axios'
import { ElMessage } from 'element-plus'
import NProgress from 'nprogress'
import type { R } from '@/types'
import { BASE_URL, refreshToken, logout, getIsRefreshing, setIsRefreshing } from './token'

// ==================== 创建 axios 实例 ====================
const service: AxiosInstance = axios.create({
  baseURL: BASE_URL,
  timeout: 30000,
  headers: {
    'Content-Type': 'application/json',
  },
})

// ==================== Token 刷新相关 ====================
const waitingRequests: Array<{
  resolve: (value?: any) => void
  reject: (reason?: any) => void
}> = []

/**
 * 处理等待中的请求（刷新成功后）
 */
const processWaitingRequests = (token: string | null, error?: any) => {
  waitingRequests.forEach(({ resolve, reject }) => {
    error ? reject(error) : resolve(token)
  })
  waitingRequests.length = 0
}

/**
 * 处理 401 错误：自动刷新 token
 */
const handleUnauthorized = async (config: InternalAxiosRequestConfig & { _retry?: boolean }) => {
  // 如果是刷新 token 接口失败，直接退出登录
  if (config.url?.includes('/auth/refresh')) {
    logout()
    return Promise.reject(new Error('刷新令牌失败'))
  }

  // 如果已经重试过，直接退出登录（防止无限循环）
  if (config._retry) {
    logout()
    return Promise.reject(new Error('认证失败'))
  }

  // 如果正在刷新，将请求加入等待队列
  if (getIsRefreshing()) {
    return new Promise((resolve, reject) => {
      waitingRequests.push({
        resolve: (token?: string) => {
          if (token && config.headers) {
            config.headers.Authorization = `Bearer ${token}`
          }
          service(config).then(resolve).catch(reject)
        },
        reject
      })
    })
  }

  // 开始刷新 token
  setIsRefreshing(true)
  config._retry = true

  try {
    const newToken = await refreshToken()

    if (newToken) {
      // 刷新成功：处理等待队列，并重试原请求
      processWaitingRequests(newToken)
      if (config.headers) {
        config.headers.Authorization = `Bearer ${newToken}`
      }
      setIsRefreshing(false)
      return service(config)
    } else {
      // 刷新失败：refresh_token 也过期了
      processWaitingRequests(null, new Error('刷新令牌失败'))
      setIsRefreshing(false)
      logout()
      return Promise.reject(new Error('刷新令牌失败'))
    }
  } catch (error) {
    processWaitingRequests(null, error)
    setIsRefreshing(false)
    logout()
    return Promise.reject(error)
  }
}

/**
 * 获取错误消息
 */
const getErrorMessage = (error: AxiosError): string => {
  if (error.response) {
    const { status, data } = error.response
    const res = data as R<any>
    
    // R 格式错误
    if (res && typeof res === 'object' && 'code' in res && 'message' in res) {
      return res.message || '请求失败'
    }
    
    // HTTP 状态码错误
    const statusMessages: Record<number, string> = {
      403: '拒绝访问',
      404: '请求错误，未找到该资源',
      500: '服务器错误',
    }
    
    return statusMessages[status] || (data as any)?.detail || (data as any)?.message || `连接错误${status}`
  }
  
  if (error.request) {
    return '网络连接失败'
  }
  
  return error.message || '请求失败'
}

// ==================== 请求拦截器 ====================
service.interceptors.request.use(
  (config: InternalAxiosRequestConfig) => {
    NProgress.start()
    
    // 添加 token
    const token = localStorage.getItem('token')
    if (token && config.headers) {
      config.headers.Authorization = `Bearer ${token}`
    }
    
    return config
  },
  (error: AxiosError) => {
    NProgress.done()
    return Promise.reject(error)
  }
)

// ==================== 响应拦截器 ====================
service.interceptors.response.use(
  (response: AxiosResponse) => {
    NProgress.done()
    
    const res = response.data as R<any>
    
    // 统一响应格式（R格式）
    if (res && typeof res === 'object' && 'code' in res && 'message' in res) {
      if (res.code !== 200) {
        // 业务错误（HTTP 200 但业务状态码非 200）
        ElMessage.error(res.message || '请求失败')
        return Promise.reject(new Error(res.message || '请求失败'))
      }
      // 成功时返回 data 字段
      return res.data
    }
    
    // 兼容旧格式
    return res
  },
  async (error: AxiosError) => {
    NProgress.done()
    
    const config = error.config as InternalAxiosRequestConfig & { _retry?: boolean }
    
    // 处理 401 错误（自动刷新 token）
    if (error.response?.status === 401 || (error.response?.data as R<any>)?.code === 401) {
      return handleUnauthorized(config)
    }
    
    // 处理其他错误
    const message = getErrorMessage(error)
    ElMessage.error(message)
    return Promise.reject(error)
  }
)

export default service

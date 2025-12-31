/**
 * Token 管理工具
 * 提供 token 刷新、退出登录等公共功能
 */
import { ElMessage } from 'element-plus'
import axios, { AxiosInstance } from 'axios'
import type { R } from '@/types'

// ==================== 配置 ====================
export const BASE_URL = (import.meta.env?.VITE_API_BASE_URL as string) || '/api'

// 独立的 axios 实例用于刷新 token（避免走拦截器）
export const refreshAxios: AxiosInstance = axios.create({
  baseURL: BASE_URL,
  timeout: 30000,
  headers: {
    'Content-Type': 'application/json',
  },
})

// ==================== Token 刷新相关 ====================
// 共享的刷新状态，确保普通请求和流式请求不会同时刷新
let isRefreshing = false

/**
 * 刷新 token
 */
export const refreshToken = async (): Promise<string | null> => {
  const refreshTokenValue = localStorage.getItem('refresh_token')
  if (!refreshTokenValue) return null

  try {
    const response = await refreshAxios.post('/auth/refresh', {
      refresh_token: refreshTokenValue
    })
    
    const res = response.data as R<any>
    if (res?.code === 200 && res.data) {
      const { access_token, refresh_token: newRefreshToken } = res.data
      localStorage.setItem('token', access_token)
      localStorage.setItem('refresh_token', newRefreshToken)
      return access_token
    }
    return null
  } catch {
    return null
  }
}

/**
 * 退出登录
 */
export const logout = () => {
  localStorage.removeItem('token')
  localStorage.removeItem('refresh_token')
  localStorage.removeItem('user')
  ElMessage.error('登录已过期，请重新登录')
  window.location.href = '/login'
}

/**
 * 获取刷新状态
 */
export const getIsRefreshing = (): boolean => isRefreshing

/**
 * 设置刷新状态
 */
export const setIsRefreshing = (value: boolean): void => {
  isRefreshing = value
}


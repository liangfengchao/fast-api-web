/**
 * 统一响应格式
 */
export interface R<T = any> {
  code: number
  message: string
  data: T
}

/**
 * 用户信息
 */
export interface User {
  id: number
  username: string
  email?: string
  first_name?: string
  last_name?: string
  nickname?: string
  is_superuser: boolean
  is_staff: boolean
  is_active: boolean
}


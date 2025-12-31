import request from '@/utils/request'

/**
 * 验证码响应
 */
export interface CaptchaResponse {
  captcha_id: string
  captcha_image: string
}

/**
 * 登录请求
 */
export interface LoginRequest {
  username: string
  password: string
  captcha_id: string
  captcha_code: string
}

/**
 * 登录响应
 */
export interface LoginResponse {
  access_token: string
  token_type: string
  user_id: number
  username: string
}

/**
 * 获取验证码
 */
export const getCaptcha = () => {
  return request<CaptchaResponse>({
    url: '/auth/captcha',
    method: 'get',
  })
}

/**
 * 用户登录
 */
export const login = (data: LoginRequest) => {
  return request<LoginResponse>({
    url: '/auth/login',
    method: 'post',
    data,
  })
}

/**
 * 获取当前用户信息
 */
export const getCurrentUser = () => {
  return request({
    url: '/auth/me',
    method: 'get',
  })
}


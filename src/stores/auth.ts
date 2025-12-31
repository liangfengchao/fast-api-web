import { defineStore } from 'pinia'
import { ref } from 'vue'
import { login, getCurrentUser } from '@/api/auth'
import type { User } from '@/types'
import type { LoginRequest } from '@/api/auth'

export const useAuthStore = defineStore('auth', () => {
  const token = ref<string | null>(localStorage.getItem('token'))
  const user = ref<User | null>(null)

  // 登录
  const loginAction = async (loginData: LoginRequest) => {
    const res:any = await login(loginData)
    token.value = res.access_token
    user.value = {
      id: res.user_id,
      username: res.username,
    } as User
    localStorage.setItem('token', res.access_token)
    localStorage.setItem('refresh_token', res.refresh_token)
    localStorage.setItem('user', JSON.stringify(user.value))
    return res
  }

  // 获取当前用户信息
  const fetchUser = async () => {
    try {
      const res = await getCurrentUser()
      user.value = res as User
      localStorage.setItem('user', JSON.stringify(user.value))
      return res
    } catch (error) {
      logout()
      throw error
    }
  }

  // 登出
  const logout = () => {
    token.value = null
    user.value = null
    localStorage.removeItem('token')
    localStorage.removeItem('user')
  }

  // 初始化用户信息
  const initUser = () => {
    const storedUser = localStorage.getItem('user')
    if (storedUser) {
      try {
        user.value = JSON.parse(storedUser)
      } catch (error) {
        console.error('Failed to parse user from localStorage', error)
      }
    }
  }

  return {
    token,
    user,
    loginAction,
    fetchUser,
    logout,
    initUser,
  }
})


import request from '@/utils/request'

/**
 * AI 聊天请求
 */
export interface ChatRequest {
  message: string
  conversation_id?: string
  history?: Array<{
    role: 'user' | 'assistant' | 'system'
    content: string
  }>
  stream?: boolean
  enable_web_search?: boolean  // 是否启用网络搜索
}

/**
 * AI 聊天响应
 */
export interface ChatResponse {
  reply: string
  conversation_id?: string
  finish_reason?: string
}

/**
 * SSE 流式响应事件类型
 */
export interface StreamEvent {
  type: 'conversation_id' | 'content' | 'done' | 'error'
  data: string
}

/**
 * 发送消息给 AI（非流式）
 */
export const sendMessage = (data: ChatRequest) => {
  return request<ChatResponse>({
    url: '/ai/chat',
    method: 'post',
    data: {
      ...data,
      stream: true, // 明确指定非流式
    },
  })
}

/**
 * 获取流式响应（返回 ReadableStream）
 * 用于配合 useXStream hook 使用
 * 参考: https://node-test.element-plus-x.com/api/sse
 * 
 * 自动处理 401 token 刷新，支持并发请求等待队列
 */
export const getStreamResponse = async (
  data: ChatRequest
): Promise<ReadableStream<Uint8Array>> => {
  const { fetchStreamResponse } = await import('@/utils/stream')
  
  return fetchStreamResponse({
    url: '/ai/chat/stream',
    method: 'POST',
    body: data,
  })
}

/**
 * 会话列表项
 */
export interface ConversationItem {
  conversation_id: string
  update_time: number
  title: string
  message_count: number
}

/**
 * 历史消息项
 */
export interface HistoryMessage {
  role: 'user' | 'assistant'
  content: string
}

/**
 * 获取会话列表
 */
export const getConversationList = (userId?: string, limit: number = 50) => {
  return request<ConversationItem[]>({
    url: '/ai/conversations',
    method: 'get',
    params: {
      ...(userId && { user_id: userId }),
      limit,
    },
  })
}

/**
 * 获取会话历史消息
 */
export const getConversationHistory = (conversationId: string, userId?: string) => {
  return request<HistoryMessage[]>({
    url: `/ai/history/${conversationId}`,
    method: 'get',
    params: userId ? { user_id: userId } : {},
  })
}

/**
 * 重命名会话
 */
export const renameConversation = (conversationId: string, title: string) => {
  return request({
    url: `/ai/conversations/${conversationId}/title`,
    method: 'put',
    data: { title },
  })
}

/**
 * 删除会话（物理删除）
 */
export const deleteConversation = (conversationId: string) => {
  return request({
    url: `/ai/conversations/${conversationId}`,
    method: 'delete',
  })
}


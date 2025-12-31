<template>
  <div class="ai-assistant-page">
    <!-- 左侧会话历史 -->
    <div class="conversations-sidebar">
      <div class="sidebar-header">
        <el-button type="primary" @click="handleNewConversation" :icon="Plus">
          新建会话
        </el-button>
      </div>
      <div class="conversations-container">
        <Conversations v-model:active="activeConversationId" :items="conversationItems" :label-max-width="200"
          :show-tooltip="true" row-key="id" show-built-in-menu show-to-top-btn @change="handleConversationChange"
          @menu-command="handleConversationMenuCommand" />
      </div>
    </div>

    <!-- 右侧聊天区域 -->
    <div class="chat-wrapper">
      <!-- 消息列表 -->
      <div class="message-list-wrapper" v-loading="loading">
        <BubbleList :list="bubbleItems">
          <template #header="{ item }">
            <div v-if="getThoughtChainByItem(item).length > 0" class="thought-chain-container">
              <ThoughtChain
                :thinking-items="getThoughtChainByItem(item)" 
                dot-size="small" 
                maxWidth="500px" 
              />
            </div>
          </template>
        </BubbleList>
      </div>
      <!-- 输入框 -->
      <EditorSender v-model="inputText" :loading="sending" :disabled="sending" variant="updown" clearable
        placeholder="输入您的问题，按 Enter 发送，Shift+Enter 换行" @submit="handleSend" @clear="handleClear" @cancel="cancel">
        <template #prefix>
          <div :class="{ isSelect: enableWebSearch }" class="web-search-toggle"
            :title="enableWebSearch ? '已启用联网搜索' : '点击启用联网搜索'" @click="toggleWebSearch">
            <el-icon>
              <Search />
            </el-icon>
            <span>联网搜索</span>
          </div>
        </template>
      </EditorSender>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch, onMounted } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Plus, Search } from '@element-plus/icons-vue'
import { BubbleList, EditorSender, useXStream, Conversations, ThoughtChain } from 'vue-element-plus-x'
import type { SubmitResult } from 'vue-element-plus-x/types/EditorSender'
import type {
  ConversationItem,
  ConversationMenuCommand
} from 'vue-element-plus-x/types/Conversations'
import {
  getStreamResponse,
  getConversationList,
  getConversationHistory,
  renameConversation,
  deleteConversation
} from '@/api/ai'
import type { HistoryMessage } from '@/api/ai'

// 会话数据类型
type ConversationData = {
  id: string
  title: string
  updateTime: number
  conversationId?: string
}

// 消息项类型
type MessageItem = {
  key: number;
  role: 'user' | 'ai';
  id: string;
  time: string;
  content: string;
  placement: 'start' | 'end';
  avatar?: string;
  avatarSize?: string;
  avatarGap?: string;
  shape?: 'corner' | 'round';
  variant?: 'filled' | 'outlined';
  isMarkdown?: boolean;
  typing?: boolean | { step?: number; suffix?: string; interval?: number };
  isFog?: boolean;
  loading?: boolean;
};

// 会话列表
const conversations = ref<ConversationData[]>([])
const activeConversationId = ref<string>()

// 消息列表
const messages = ref<MessageItem[]>([])
const inputText = ref('')
const sending = ref(false)
const loading = ref(false)
const conversationId = ref<string>()
const currentAiMessageId = ref<string>() // 当前正在处理的 AI 消息 ID
const enableWebSearch = ref(false) // 是否启用联网搜索

// 使用 useXStream hook 处理流式数据
const { startStream, data, error,cancel, isLoading } = useXStream()

// 头像常量
const avatarAI = 'https://cube.elemecdn.com/0/88/03b0d39583f48206768a7534e55bcpng.png'
const avatarUser = 'https://avatars.githubusercontent.com/u/76239030?v=4'

// 获取时间分组
const getTimeGroup = (timestamp: number): string => {
  const date = new Date(timestamp)
  const now = new Date()
  const diff = now.getTime() - date.getTime()
  const days = Math.floor(diff / (1000 * 60 * 60 * 24))

  if (days === 0) {
    return 'today'
  } else if (days === 1) {
    return 'yesterday'
  } else if (days < 7) {
    return 'week'
  } else if (days < 30) {
    return 'month'
  } else {
    return 'older'
  }
}

// 转换为 Conversations 组件需要的格式
const conversationItems = computed<ConversationItem<ConversationData>[]>(() => {
  return conversations.value.map(conv => ({
    ...conv,
    label: conv.title,
    group: getTimeGroup(conv.updateTime)
  }))
})

// 更新会话标题
const updateConversationTitle = (convId: string) => {
  const conv = conversations.value.find(c => c.id === convId || c.conversationId === convId)
  if (conv && messages.value.length > 0) {
    // 使用第一条用户消息作为标题
    const firstUserMsg = messages.value.find(m => m.role === 'user')
    if (firstUserMsg && firstUserMsg.content) {
      const title = firstUserMsg.content.length > 30
        ? firstUserMsg.content.substring(0, 30) + '...'
        : firstUserMsg.content
      conv.title = title
      conv.updateTime = Date.now()
    }
  }
}

// 思维链数据类型（后端直接返回此格式）
interface ThoughtChainItem {
  codeId: string
  title?: string
  thinkTitle?: string
  thinkContent?: string
  status?: 'success' | 'loading' | 'error'
}

// 思维链存储：按 messageId 组织 { messageId: ThoughtChainItem[] }
const thoughtChains = ref<Record<string, ThoughtChainItem[]>>({})

// 格式化思维链数据
const formatThoughtChain = (chains: ThoughtChainItem[]): any[] => {
  if (!chains || chains.length === 0) {
    return []
  }
  // 转换数据格式以匹配 ThoughtChain 组件的期望格式
  const formattedChains = chains.map(item => ({
    id: item.codeId, // 将 codeId 映射为 id
    title: item.title || '',
    thinkTitle: item.thinkTitle || '',
    thinkContent: item.thinkContent || '', // 必需字段
    status: item.status || 'loading',
    isCanExpand: true, // 必需字段，允许展开以显示 thinkContent
    isDefaultExpand: true, // 默认展开以显示内容
  }))
  return formattedChains
}

// 转换为 BubbleList 需要的格式
const bubbleItems = computed(() => {
  return messages.value.map(message => ({
    id: message.id, // 保留 id 用于关联思维链
    content: message.content,
    placement: message.placement,
    avatar: message.avatar,
    avatarSize: message.avatarSize,
    avatarGap: message.avatarGap,
    shape: message.shape,
    variant: message.variant,
    isMarkdown: message.isMarkdown,
    typing: message.typing,
    isFog: message.isFog,
    loading: message.loading,
    role: message.role, // 保留 role 用于判断是否为 AI 消息
  }))
})

// 根据 item 获取对应的思维链
const getThoughtChainByItem = (item: any): any[] => {
  if (!item || item.role !== 'ai') {
    return []
  }
  const chains = thoughtChains.value[item.id]
  return formatThoughtChain(chains || [])
}

// 性能优化：使用增量处理，避免每次重新遍历整个数组
const accumulatedText = ref('') // 累积的文本内容
const processedIndex = ref(0) // 已处理的数据索引
const hasReceivedContent = ref(false) // 是否已收到内容数据

// 处理单个数据块
const processChunk = (chunk: any) => {
  // chunk.data 是 JSON 字符串，需要解析
  const chunkData = chunk?.data || chunk

  // 如果 chunkData 不是字符串，跳过
  if (typeof chunkData !== 'string') {
    return
  }

  try {
    // 处理 SSE 格式: data: {...}
    const jsonStr = chunkData.startsWith('data: ')
      ? chunkData.substring(6)
      : chunkData

    // 解析 JSON
    const parsedData = JSON.parse(jsonStr)

    // 根据 type 处理不同类型的事件
    if (parsedData.type === 'content') {
      // 累积内容
      accumulatedText.value += parsedData.data || ''
      // 标记已收到内容数据
      hasReceivedContent.value = true
      
      // 当收到内容数据时，关闭 loading 并启用打字效果
      if (currentAiMessageId.value) {
        const aiIndex = messages.value.findIndex((msg) => msg.id === currentAiMessageId.value)
        if (aiIndex !== -1) {
          const currentMsg = messages.value[aiIndex]
          messages.value[aiIndex] = {
            ...currentMsg,
            loading: false,
            typing: { interval: 10 },
            isFog: true,
          } as MessageItem
        }
      }
    } else if (parsedData.type === 'thought_chain') {
      // 思维链信息（后端直接返回 ThoughtChainItem 格式）
      const chainItem: ThoughtChainItem = parsedData.data
      if (chainItem && chainItem.codeId && currentAiMessageId.value) {
        const messageId = currentAiMessageId.value
        
        // 初始化该消息的思维链数组（如果不存在）
        if (!thoughtChains.value[messageId]) {
          thoughtChains.value[messageId] = []
        }
        
        // 查找是否已存在相同 codeId 的思维链项
        const existingIndex = thoughtChains.value[messageId].findIndex(
          item => item.codeId === chainItem.codeId
        )
        if (existingIndex !== -1) {
          // 更新已存在的思维链项 - 使用 Vue 的响应式更新方式
          thoughtChains.value[messageId].splice(existingIndex, 1, chainItem)
        } else {
          // 添加新的思维链项
          thoughtChains.value[messageId].push(chainItem)
        }
      }
    } else if (parsedData.type === 'done') {
      // 完成时使用完整数据
      accumulatedText.value = parsedData.data || accumulatedText.value
      // 更新 conversation_id
      if (parsedData.conversation_id) {
        conversationId.value = parsedData.conversation_id
        updateConversationTitle(parsedData.conversation_id)
        // 更新会话列表中的 conversationId
        const currentConv = conversations.value.find(c => c.id === activeConversationId.value)
        if (currentConv) {
          currentConv.conversationId = parsedData.conversation_id
        }
      }
      // 消息完成后，思维链状态已经在 tool_result 时更新为 success
    } else if (parsedData.type === 'conversation_id') {
      // 更新会话ID
      conversationId.value = parsedData.data
      updateConversationTitle(parsedData.data)
      // 更新会话列表中的 conversationId
      const currentConv = conversations.value.find(c => c.id === activeConversationId.value)
      if (currentConv) {
        currentConv.conversationId = parsedData.data
      }
    } else if (parsedData.type === 'error') {
      // 错误信息
      throw new Error(parsedData.data || '未知错误')
    }
  } catch (error: any) {
    // 如果解析失败，检查是否是结束标识
    if (chunkData === ' [DONE]' || chunkData === '[DONE]') {
      // 数据接收完毕，不做处理
      return
    } else {
      console.error('解析数据时出错:', error, 'chunk:', chunkData)
    }
  }
}

// 增量处理新增的数据
watch(data, (newData) => {
  if (!newData || !newData.length) {
    // 如果数据被清空，重置处理索引
    if (processedIndex.value > 0) {
      processedIndex.value = 0
      accumulatedText.value = ''
      hasReceivedContent.value = false
    }
    return
  }

  // 如果数据长度小于已处理索引，说明数据被重置了，需要重新开始
  if (newData.length < processedIndex.value) {
    processedIndex.value = 0
    accumulatedText.value = ''
    hasReceivedContent.value = false
  }

  // 只处理新增的数据（从 processedIndex 开始）
  for (let index = processedIndex.value; index < newData.length; index++) {
    processChunk(newData[index])
  }
  
  // 更新已处理的索引
  processedIndex.value = newData.length
}, { deep: true })

// 当开始新的流时，重置状态
watch(currentAiMessageId, (newId) => {
  if (newId) {
    // 新消息开始时，重置累积文本和处理索引
    accumulatedText.value = ''
    processedIndex.value = 0
    hasReceivedContent.value = false
  }
})

// 处理流式数据，提取所有 content 类型的数据（现在只返回累积的文本）
const aiContent = computed(() => {
  return accumulatedText.value
})

// 监听数据变化，更新消息内容
watch([aiContent, error, isLoading], () => {

  if (!currentAiMessageId.value) return

  const aiIndex = messages.value.findIndex((msg) => msg.id === currentAiMessageId.value)
  if (aiIndex === -1) return

  // 处理错误
  if (error.value) {
    const currentMsg = messages.value[aiIndex]
    messages.value[aiIndex] = {
      ...currentMsg,
      content: error.value.message || '发送失败，请稍后重试',
      loading: false,
    } as MessageItem
    sending.value = false
    return
  }

  // 更新内容和状态（合并更新，避免多次覆盖）
  const currentMsg = messages.value[aiIndex]
  // 如果有内容或已经有打字效果，就保持打字效果
  // 只有当收到内容数据时才关闭 loading 并启用打字效果
  const hasContent = aiContent.value !== undefined && aiContent.value.length > 0
  const shouldTyping = hasReceivedContent.value && (hasContent || currentMsg.typing || false)
  // 如果还没有收到内容数据，保持 loading 状态
  const shouldLoading = isLoading.value && !hasReceivedContent.value
  
  messages.value[aiIndex] = {
    ...currentMsg,
    content: aiContent.value !== undefined ? aiContent.value : currentMsg.content,
    loading: shouldLoading,
    // 只有当收到内容数据时才启用打字效果，设置 interval 为 0
    typing: shouldTyping ? { interval: 10 } : false,
    isFog: shouldTyping,
  } as MessageItem
  sending.value = isLoading.value
}, { immediate: true })

// 当消息完成时清除当前消息ID（思维链数据保留，用于后续查看）
watch(isLoading, (loading) => {
  if (!loading) {
    currentAiMessageId.value = undefined
    // 思维链数据保留在thoughtChains中，不需要清空
  }
})

// 创建消息项的辅助函数
const createMessageItem = (
  role: 'user' | 'ai',
  content: string,
  options: {
    id?: string;
    key?: number;
    loading?: boolean;
    typing?: boolean | { step?: number; suffix?: string; interval?: number };
  } = {}
): MessageItem => {
  const placement = role === 'ai' ? 'start' : 'end'
  const variant = role === 'ai' ? 'filled' : 'outlined'
  const avatar = role === 'ai' ? avatarAI : avatarUser

  // 处理 typing 选项：如果是 true，转换为 { interval: 0 }，否则保持原值或 false
  const typingValue = options.typing === true 
    ? { interval: 10 } 
    : (options.typing || false)

  return {
    key: options.key || Date.now(),
    role,
    placement,
    content,
    loading: options.loading || false,
    shape: 'corner',
    variant,
    isMarkdown: role === 'ai', // AI 消息启用 markdown 渲染
    typing: typingValue,
    isFog: role === 'ai' && (options.typing ? true : false),
    avatar,
    avatarSize: '24px',
    avatarGap: '12px',
    id: options.id || `${role}-${Date.now()}`,
    time: new Date().toLocaleTimeString(),
  }
}

// 初始化欢迎消息
const initWelcomeMessage = () => {
  messages.value = [
    createMessageItem('ai', '您好！我是AI助手，有什么可以帮助您的吗？\n\n我可以帮您：\n- 回答问题\n- 提供建议\n- 协助分析\n- 进行对话\n\n请随时向我提问！', {
      typing: false,
    }),
  ]
}

// 新建会话
const handleNewConversation = () => {
  conversationId.value = undefined
  activeConversationId.value = undefined
  initWelcomeMessage()

  // 创建新会话记录（临时，发送第一条消息后会从后端获取真实ID）
  const newConv: ConversationData = {
    id: `conv-${Date.now()}`,
    title: '新会话',
    updateTime: Date.now()
  }
  conversations.value.unshift(newConv)
  activeConversationId.value = newConv.id
}

// 加载会话列表
const loadConversations = async () => {
  try {
    const list = (await getConversationList()) as any
    // 转换为前端需要的格式
    conversations.value = (Array.isArray(list) ? list : []).map((conv: any) => ({
      id: conv.conversation_id,
      title: conv.title,
      updateTime: conv.update_time,
      conversationId: conv.conversation_id
    }))

    // 如果有会话列表且当前没有选中会话，选中第一个
    if (conversations.value.length > 0 && !activeConversationId.value) {
      const firstConv = conversationItems.value[0]
      if (firstConv) {
        activeConversationId.value = firstConv.id
        await handleConversationChange(firstConv)
      }
    }
  } catch (error: any) {
    console.error('加载会话列表失败:', error)
    ElMessage.error('加载会话列表失败')
  }
}

// 选择会话
const handleConversationChange = async (item: ConversationItem<ConversationData>) => {
  activeConversationId.value = item.id
  const convId = item.conversationId || item.id
  conversationId.value = convId

  // 加载该会话的历史消息
  try {
    loading.value = true
    const history = (await getConversationHistory(convId)) as any
    const historyList: HistoryMessage[] = Array.isArray(history) ? history : []

    if (historyList && historyList.length > 0) {
      // 将历史消息转换为消息列表格式
      messages.value = historyList.map((msg: HistoryMessage, index: number) => {
        const role = msg.role
        return createMessageItem(
          role as 'user' | 'ai',
          msg.content,
          {
            id: `${role}-${index}`,
            key: index,
            typing: false
          }
        )
      })
    } else {
      // 如果没有历史消息，显示欢迎消息
      initWelcomeMessage()
    }
  } catch (error: any) {
    console.error('加载历史消息失败:', error)
    ElMessage.error('加载历史消息失败')
    // 加载失败时显示欢迎消息
    initWelcomeMessage()
  } finally {
    loading.value = false
  }
}

// 会话列表内置菜单（重命名 / 删除）
const handleConversationMenuCommand = async (
  command: ConversationMenuCommand,
  item: ConversationItem<ConversationData>
) => {
  // 删除会话
  if (command === 'delete') {
    try {
      await ElMessageBox.confirm('确定要删除这个会话吗？', '提示', {
        type: 'warning',
      })

      // 后端使用 conversation_id 作为 thread_id，如果已有真实 ID 优先使用
      const convId = item.conversationId || item.id
      // 调用后端物理删除接口
      await deleteConversation(convId)

      const index = conversations.value.findIndex(c => c.id === item.id || c.conversationId === convId)
      if (index !== -1) {
        conversations.value.splice(index, 1)

        // 如果删除的是当前会话，切换到其他会话或新建
        if (activeConversationId.value === item.id) {
          if (conversations.value.length > 0) {
            const firstConv = conversationItems.value[0]
            if (firstConv) {
              activeConversationId.value = firstConv.id
              await handleConversationChange(firstConv)
            }
          } else {
            handleNewConversation()
          }
        }

        ElMessage.success('删除成功')
      }
    } catch {
      // 用户取消
    }
    return
  }

  // 重命名会话
  if (command === 'rename') {
    try {
      const { value } = await ElMessageBox.prompt('请输入新的会话名称', '重命名会话', {
        inputValue: item.label,
        inputPlaceholder: '新的会话名称',
        confirmButtonText: '确定',
        cancelButtonText: '取消',
      })

      const convId = item.conversationId || item.id

      // 调用后端重命名接口（目前后端只是占位，不改变生成规则，主要给后续扩展预留）
      if (value && value.trim()) {
        await renameConversation(convId, value.trim())
      }

      const conv = conversations.value.find(c => c.id === item.id || c.conversationId === convId)
      if (conv) {
        conv.title = (value && value.trim()) || conv.title
        conv.updateTime = Date.now()
      }

      ElMessage.success('重命名成功')
    } catch {
      // 用户取消
    }
  }
}

// 发送消息
const handleSend = async ({ text }: SubmitResult) => {
  if (!text.trim()) {
    ElMessage.warning('请输入问题')
    return
  }

  // 如果是新会话，创建会话记录
  if (!activeConversationId.value) {
    handleNewConversation()
  }

  // 添加用户消息
  const userMessage = createMessageItem('user', text.trim(), {
    id: `user-${Date.now()}`,
  })
  messages.value.push(userMessage)

  // 添加 AI 回复占位符
  const aiMessageId = `ai-${Date.now()}`
  const aiMessage = createMessageItem('ai', '', {
    id: aiMessageId,
    key: Date.now() + 1,
    loading: true,
    typing: true, // 流式开始就启用打字效果
  })
  messages.value.push(aiMessage)

  // 设置当前正在处理的 AI 消息 ID
  currentAiMessageId.value = aiMessageId

  sending.value = true
  inputText.value = ''

  try {
    // 获取流式响应
    const readableStream = await getStreamResponse({
      message: text.trim(),
      conversation_id: conversationId.value,
      enable_web_search: enableWebSearch.value,
    })

    // 使用 useXStream 的 startStream 处理流
    await startStream({ readableStream })
  } catch (error: any) {
    // 更新错误消息
    const aiIndex = messages.value.findIndex((msg) => msg.id === aiMessageId)
    if (aiIndex !== -1) {
      const currentMsg = messages.value[aiIndex]
      messages.value[aiIndex] = {
        ...currentMsg,
        content: error.message || '发送失败，请稍后重试',
        loading: false,
      } as MessageItem
    }
    ElMessage.error(error.message || '发送失败，请稍后重试')
    sending.value = false
  }
}

// 切换联网搜索
const toggleWebSearch = () => {
  enableWebSearch.value = !enableWebSearch.value
  ElMessage.success(enableWebSearch.value ? '已启用联网搜索' : '已关闭联网搜索')
}

// 清空对话
const handleClear = async () => {
  try {
    await ElMessageBox.confirm('确定要清空所有对话吗？', '提示', {
      type: 'warning',
    })
    initWelcomeMessage()
    conversationId.value = undefined
    ElMessage.success('已清空对话')
  } catch {
    // 用户取消
  }
}

// 初始化
onMounted(async () => {
  // 先加载会话列表（按时间倒序，最新的在前）
  await loadConversations()

  // 如果没有会话，创建新会话
  // 如果有会话，会自动选中第一个（最新的会话）
  if (conversations.value.length === 0) {
    handleNewConversation()
  }
})
</script>

<style scoped lang="scss">
.ai-assistant-page {
  width: 100%;
  height: calc(100vh - 100px);
  display: flex;
  background: #f5f5f5;

  .conversations-sidebar {
    width: 280px;
    background: #fff;
    border-right: 1px solid #e4e7ed;
    display: flex;
    flex-direction: column;

    .sidebar-header {
      padding: 16px;
      border-bottom: 1px solid #e4e7ed;
    }

    .conversations-container {
      flex: 1;
      overflow: hidden;
    }
  }

  .chat-wrapper {
    flex: 1;
    display: flex;
    flex-direction: column;
    max-width: calc(100% - 280px);
    height: calc(100vh - 100px);
    padding: 20px;
    box-sizing: border-box;
  }
}

.thought-chain-container {
  width: 500px;
  padding: 12px;
  background: #fff;
  border-radius: 2px;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
  margin-bottom: 10px;
  :deep(.el-collapse-item__header){
    height: 20px !important;
    line-height: 20px !important;
    min-height: 20px !important;
  }
  :deep(.el-collapse-item__title){
    line-height: 20px !important;
  }
}

.message-list-wrapper {
  flex: 1;
  overflow: hidden;
  position: relative;
  margin-bottom: 20px;
}

:deep(.sender) {
  margin-top: 20px;
}

.web-search-toggle {
  display: flex;
  align-items: center;
  gap: 4px;
  height: 30px;
  padding: 0 12px;
  border: 1px solid silver;
  border-radius: 16px;
  cursor: pointer;
  font-size: 12px;
  transition: all 0.3s;

  &:hover {
    border-color: #626aef;
  }

  &.isSelect {
    color: #626aef;
    border: 1px solid #626aef !important;
    border-radius: 15px;
    padding: 3px 12px;
    font-weight: 700;
  }
}
</style>

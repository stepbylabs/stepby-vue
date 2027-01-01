import request from '@/utils/request'

/** AI 助手（NL2SQL）对话：返回 { code, msg, data: { answer, sql, tables, columns, rows, rowCount, tokenUsage, conversationId? } } */
export function aiChat(data: { question: string; conversationId?: string }) {
  return request({
    url: '/ai/chat',
    method: 'post',
    data,
    timeout: 60000
  })
}

/** b701（R6-X1）：本人 AI 常用问题收藏（落 sys_user_pref.extra，仅登录用户本人） */
export interface AiFavorite {
  id: string
  question: string
  createdAt: number
}

/** 查询当前用户 AI 常用问题收藏（按收藏时间倒序） */
export function listAiFavorites() {
  return request({
    url: '/system/profile/ai-favorites',
    method: 'get',
    timeout: 30000
  })
}

/** 收藏一条 AI 问题（幂等；同问题重复收藏不新增） */
export function saveAiFavorite(question: string) {
  return request({
    url: '/system/profile/ai-favorites',
    method: 'post',
    data: { question },
    timeout: 30000
  })
}

/** 删除一条 AI 常用问题收藏 */
export function deleteAiFavorite(favoriteId: string) {
  return request({
    url: `/system/profile/ai-favorites/${encodeURIComponent(favoriteId)}`,
    method: 'delete',
    timeout: 30000
  })
}

/** 可查询的白名单表 schema（供"查询范围"展示） */
export function aiTables() {
  return request({
    url: '/ai/tables',
    method: 'get',
    timeout: 30000
  })
}

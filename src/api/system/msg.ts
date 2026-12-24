import request from '@/utils/request'
import type {
  ChannelQueryParams,
  TemplateQueryParams,
  SendLogQueryParams,
  SysMsgChannel,
  SysMsgTemplate,
  SysMsgSendLog,
  MyMessageQueryParams,
  MyMessageItem,
  MyMessageUnreadVo,
  AjaxResult,
  TableDataInfo
} from '@/types'

// ==================== 消息渠道 ====================

// 查询消息渠道列表
export function listChannel(query: ChannelQueryParams): Promise<TableDataInfo<SysMsgChannel>> {
  return request({
    url: '/system/msg/channel/list',
    method: 'get',
    params: query
  })
}

// 查询消息渠道详细
export function getChannel(channelId: number | string): Promise<AjaxResult<SysMsgChannel>> {
  return request({
    url: '/system/msg/channel/' + channelId,
    method: 'get'
  })
}

// 新增消息渠道
export function addChannel(data: SysMsgChannel): Promise<AjaxResult> {
  return request({
    url: '/system/msg/channel',
    method: 'post',
    data: data
  })
}

// 修改消息渠道
export function updateChannel(data: SysMsgChannel): Promise<AjaxResult> {
  return request({
    url: '/system/msg/channel',
    method: 'put',
    data: data
  })
}

// 删除消息渠道
export function delChannel(channelIds: number | string | Array<number | string>): Promise<AjaxResult> {
  return request({
    url: '/system/msg/channel/' + channelIds,
    method: 'delete'
  })
}

// 渠道连通性测试
export function testChannel(channelId: number | string): Promise<AjaxResult> {
  return request({
    url: '/system/msg/channel/test/' + channelId,
    method: 'post'
  })
}

// ==================== 消息模板 ====================

// 查询消息模板列表
export function listTemplate(query: TemplateQueryParams): Promise<TableDataInfo<SysMsgTemplate>> {
  return request({
    url: '/system/msg/template/list',
    method: 'get',
    params: query
  })
}

// 查询消息模板详细
export function getTemplate(templateId: number | string): Promise<AjaxResult<SysMsgTemplate>> {
  return request({
    url: '/system/msg/template/' + templateId,
    method: 'get'
  })
}

// 新增消息模板
export function addTemplate(data: SysMsgTemplate): Promise<AjaxResult> {
  return request({
    url: '/system/msg/template',
    method: 'post',
    data: data
  })
}

// 修改消息模板
export function updateTemplate(data: SysMsgTemplate): Promise<AjaxResult> {
  return request({
    url: '/system/msg/template',
    method: 'put',
    data: data
  })
}

// 删除消息模板
export function delTemplate(templateIds: number | string | Array<number | string>): Promise<AjaxResult> {
  return request({
    url: '/system/msg/template/' + templateIds,
    method: 'delete'
  })
}

// ==================== 发送记录 ====================

// 查询发送记录列表
export function listSendLog(query: SendLogQueryParams): Promise<TableDataInfo<SysMsgSendLog>> {
  return request({
    url: '/system/msg/log/list',
    method: 'get',
    params: query
  })
}

// 删除发送记录（单条或批量）
export function delSendLog(logIds: number | string | Array<number | string>): Promise<AjaxResult> {
  return request({
    url: '/system/msg/log/' + logIds,
    method: 'delete'
  })
}

// 清空发送记录
export function cleanSendLog(): Promise<AjaxResult> {
  return request({
    url: '/system/msg/log/clean',
    method: 'delete'
  })
}

// 重试发送记录（单条或批量）
export function retrySendLog(logIds: number | string | Array<number | string>): Promise<AjaxResult> {
  return request({
    url: '/system/msg/log/retry/' + logIds,
    method: 'post'
  })
}

// 把失败终态记录交回重试队列（单条或批量）：仅 status='1' 行生效，
// 成功行由后端跳过（防重复投递）；data = 实际交回队列的条数
export function markPendingSendLog(logIds: number | string | Array<number | string>): Promise<AjaxResult<number>> {
  return request({
    url: '/system/msg/log/markPending/' + logIds,
    method: 'post'
  })
}

// ==================== 收件人「我的消息」（b678，仅登录，收件人由登录态决定） ====================

// 分页查询我的站内信
export function listMyMessages(query: MyMessageQueryParams): Promise<TableDataInfo<MyMessageItem>> {
  return request({
    url: '/system/profile/messages',
    method: 'get',
    params: query
  })
}

// 查询我的未读站内信数
export function getMyMessageUnreadCount(): Promise<AjaxResult<MyMessageUnreadVo>> {
  return request({
    url: '/system/profile/messages/unread-count',
    method: 'get'
  })
}

// 标记本人指定站内信已读（单条或批量）；data = 实际由未读转已读条数
export function markMyMessagesRead(logIds: number | string | Array<number | string>): Promise<AjaxResult<number>> {
  return request({
    url: '/system/profile/messages/read/' + logIds,
    method: 'post'
  })
}

// 标记本人全部站内信已读；data = 实际由未读转已读条数
export function markAllMyMessagesRead(): Promise<AjaxResult<number>> {
  return request({
    url: '/system/profile/messages/read-all',
    method: 'post'
  })
}

import type { PageDomain, BaseEntity } from '../common'

/** 渠道类型：email 邮件 / sms 短信 / site 站内 */
export type ChannelType = 'email' | 'sms' | 'site'

/** 消息渠道分页查询参数 */
export interface ChannelQueryParams extends PageDomain {
  /** 渠道名称 */
  channelName?: string
  /** 状态（0正常 1停用） */
  status?: '0' | '1'
}

/** 消息渠道 */
export interface SysMsgChannel extends BaseEntity {
  /** 渠道ID */
  channelId?: number
  /** 渠道名称 */
  channelName?: string
  /** 渠道编码（email/sms/site） */
  channelCode?: string
  /** 渠道类型（email/sms/site） */
  channelType?: string
  /** 渠道配置 JSON（敏感字段如 SMTP 密码已脱敏为 ******） */
  configJson?: string
  /** 状态（0正常 1停用） */
  status?: '0' | '1'
}

/** 消息模板分页查询参数 */
export interface TemplateQueryParams extends PageDomain {
  /** 模板名称 */
  templateName?: string
  /** 模板编码 */
  templateCode?: string
  /** 状态（0正常 1停用） */
  status?: '0' | '1'
}

/** 消息模板 */
export interface SysMsgTemplate extends BaseEntity {
  /** 模板ID */
  templateId?: number
  /** 模板名称 */
  templateName?: string
  /** 模板编码 */
  templateCode?: string
  /** 渠道编码（sys_msg_channel.channel_code，必须是已存在的渠道） */
  channelCode?: string
  /** 模板主题（支持 {{var}} 占位） */
  templateSubject?: string
  /** 模板内容（支持 {{var}} 占位） */
  templateContent?: string
  /**
   * 云厂商短信模板编号（阿里云 / 腾讯云控制台里的 TemplateCode）。
   * b157：这一列与投递内核自 G-07 就在，但新增/修改 DTO 从不带它 ⇒ 云厂商模板制短信在
   * 管理端永远配不出来（后端只会回 400「缺少云端模板编号」）。写侧补齐后此处必须可选。
   */
  smsTemplateCode?: string | null
  /** 状态（0正常 1停用） */
  status?: '0' | '1'
}

/** 发送记录分页查询参数 */
export interface SendLogQueryParams extends PageDomain {
  /** 收件地址 */
  toAddr?: string
  /** 模板编码 */
  templateCode?: string
  /** 渠道编码 */
  channelCode?: string
  /** 状态（0成功 1失败 2待重试） */
  status?: '0' | '1' | '2'
}

/** 发送记录 */
export interface SysMsgSendLog {
  /** 记录ID */
  logId?: number
  /** 模板编码 */
  templateCode?: string
  /** 渠道编码 */
  channelCode?: string
  /** 收件地址 */
  toAddr?: string
  /** 主题 */
  subject?: string
  /** 内容 */
  content?: string
  /** 状态（0成功 1失败 2待重试） */
  status?: '0' | '1' | '2'
  /** 已重试次数 */
  retryCount?: number
  /** 最大重试次数 */
  maxRetryCount?: number
  /** 最后一次错误信息 */
  lastError?: string
  /** 发送时间 */
  sendTime?: string
  /** 站内信收件人已读时刻（b678；null/缺省=未读） */
  readTime?: string | null
  /** 创建时间 */
  createTime?: string
}

/** b678：收件人「我的消息」分页查询参数 */
export type MyMessageQueryParams = PageDomain

/** b678：收件人视角的单条站内信 */
export interface MyMessageItem {
  /** 发送记录 ID（已读标记用） */
  logId: number
  /** 模板编码 */
  templateCode?: string | null
  /** 主题 */
  subject?: string | null
  /** 内容 */
  content?: string | null
  /** 发送时间 */
  sendTime?: string | null
  /** 已读时刻（null=未读） */
  readTime?: string | null
  /** 创建时间 */
  createTime?: string | null
  /** 是否已读 */
  isRead: boolean
}

/** b678：未读站内信数 */
export interface MyMessageUnreadVo {
  unreadCount: number
}

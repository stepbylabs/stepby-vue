/**
 * 报表看板纯函数工具（配置校验 / 卡片增删）
 *
 * 与后端 service/sys_report_board_service.rs 的 validate_config 口径一致：
 * - 卡片数 ≤ MAX_CARDS
 * - 卡片 id 非空、≤64 字符且看板内唯一
 * - 标题非空、≤64 字符（按 Unicode 字符计数）
 * - 尺寸 w/h ∈ 1..=2
 * - sourceKey 必须命中数据源白名单（白名单由后端 /sources 下发）
 *
 * 校验结果返回错误原因码（'count' | 'id' | 'title' | 'card' | 'size' | 'source'），
 * 页面层据此映射 i18n 文案——保持纯函数可测、文案集中。
 */
import type { CardSize, ReportBoardConfig, ReportCard } from '@/api/tool/reportBoard'

/** 看板卡片数量上限（与后端 MAX_CARDS 一致） */
export const MAX_CARDS = 24

/** 卡片 ID / 标题长度上限（与后端一致） */
const MAX_FIELD_LEN = 64

/** 校验失败原因码 */
export type ConfigErrorReason = 'count' | 'id' | 'title' | 'card' | 'size' | 'source'

/** 图表类型白名单（与后端 ChartType serde 枚举一致） */
const CHART_TYPES: readonly string[] = ['line', 'bar', 'pie']

const TEXT_ENCODER = new TextEncoder()

function utf8ByteLength(text: string): number {
  return TEXT_ENCODER.encode(text).length
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * 解析任意来源的 JSON 为强类型看板配置（非法结构返回 null）
 *
 * 兼容历史/异常数据：config 列可能存有损坏 JSON 或缺字段卡片。
 */
export function parseConfig(raw: unknown): ReportBoardConfig | null {
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw)
    } catch {
      return null
    }
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const obj = raw as Record<string, unknown>
  const cards = obj.cards
  if (cards !== undefined && !Array.isArray(cards)) return null
  if (Array.isArray(cards) && !cards.every(isCardWellFormed)) return null
  return {
    cards: Array.isArray(cards) ? (cards as ReportCard[]) : []
  }
}

/**
 * 单张卡片的结构校验（不含看板内 id 唯一性与数据源白名单）。
 *
 * 任何对外部 JSON 的访问都先收窄类型：`size: null` 等脏数据不得抛 TypeError，
 * 而应落到明确的错误码（交由页面提示/只读态处理）。
 */
function cardFieldError(card: unknown): 'id' | 'title' | 'card' | 'size' | null {
  if (!isRecord(card)) return 'card'
  // b510：后端 `validate_config` 对 id 用 `card.id.len()` 判上限（UTF-8 字节），
  // 旧实现用 JS `.length`（UTF-16 code unit）——同一串中文 22 字(66 字节)前端放行、
  // 后端 400，17 个 emoji(68 字节)也一样。按后端同一把尺计算字节数。
  if (typeof card.id !== 'string' || card.id.length === 0 || utf8ByteLength(card.id) > MAX_FIELD_LEN) return 'id'
  if (typeof card.title !== 'string' || card.title.length === 0 || [...card.title].length > MAX_FIELD_LEN) {
    return 'title'
  }
  if (typeof card.chartType !== 'string' || !CHART_TYPES.includes(card.chartType)) return 'card'
  if (typeof card.sourceKey !== 'string') return 'card'
  const size = card.size
  if (!isRecord(size)) return 'size'
  if ((size.w !== 1 && size.w !== 2) || (size.h !== 1 && size.h !== 2)) return 'size'
  return null
}

/** 判断卡片字段是否合法（id/title/chartType/sourceKey/size 结构层校验，不含白名单） */
export function isCardWellFormed(card: unknown): card is ReportCard {
  return isRecord(card) && cardFieldError(card) === null
}

/**
 * 校验看板配置业务规则（与后端 validate_config 同口径）
 *
 * @param config 看板配置
 * @param allowedSources 数据源白名单（来自后端 /sources，白名单外 → 'source'）
 * @returns 合法返回 null；非法返回原因码
 */
export function validateConfig(
  config: ReportBoardConfig | null | undefined,
  allowedSources: readonly string[]
): ConfigErrorReason | null {
  // 外部/异常配置可能缺 cards 或不是数组：不得在这里抛 TypeError，落到明确错误码。
  if (!isRecord(config) || !Array.isArray(config.cards)) return 'card'
  if (config.cards.length > MAX_CARDS) return 'count'
  const seenIds = new Set<string>()
  for (const card of config.cards) {
    const field = cardFieldError(card)
    if (field === 'id') return 'id'
    if (!isRecord(card)) return 'card'
    const id = card.id as string
    if (seenIds.has(id)) return 'id'
    seenIds.add(id)
    if (field) return field
    if (!allowedSources.includes(card.sourceKey as string)) return 'source'
  }
  return null
}

/** 生成卡片 ID（crypto.randomUUID 优先，降级时间戳+随机数） */
export function genCardId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().slice(0, 8)
  }
  return `c${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`
}

/**
 * 添加卡片（不可变：返回新数组）
 *
 * id 缺失时自动生成；不做白名单校验（调用前先 validateConfig）。
 */
export function addCard(cards: ReportCard[], card: ReportCard): ReportCard[] {
  const withId: ReportCard = card.id ? card : { ...card, id: genCardId() }
  return [...cards, withId]
}

/** 按 ID 删除卡片（不可变：返回新数组；id 不存在时原样返回新数组） */
export function removeCard(cards: ReportCard[], id: string): ReportCard[] {
  return cards.filter((c) => c.id !== id)
}

/** 尺寸 → 网格 class（Tailwind：2 列网格 + 行高） */
export function sizeToGridClass(size: CardSize): string {
  const col = size.w === 2 ? 'col-span-2' : 'col-span-1'
  const row = size.h === 2 ? 'row-span-2' : 'row-span-1'
  return `${col} ${row}`
}

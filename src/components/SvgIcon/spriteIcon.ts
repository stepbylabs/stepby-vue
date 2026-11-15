/**
 * 精灵图图标的「运行时可解析性」（b177 / N-175-B 收口）。
 *
 * ## 立案
 *
 * 图标名有两个来源：
 * 1. **静态**——模板标签 / `icon="X"` 属性。`elementIcons.guard.test.ts` 已做静态对账；
 * 2. **动态**——后端 `getRouters` 的 `meta.icon`、看板配置、表单设计器属性等。
 *
 * 动态名在构建期不存在，静态守卫扫不到；而 `SvgIcon` 只渲染 `<use xlink:href="#icon-X">`，
 * 名字不在精灵图里时**浏览器不报错、界面留一块空白**——「图标缺失」与「本来就没有图标」
 * 逐像素同形，控制台、a11y、请求面都看不见。这与 b175 修掉的 `<arrow-left />` 空白图标
 * 是同一类缺陷，只是入口从静态变成了数据。
 *
 * ## 三条可选修法与取舍
 *
 * 1. 只做后端枚举校验（白名单）——把新图标名锁在发布之外，运维加一个图标要发版；
 * 2. 保持空白、只写文档——现状，缺陷继续静默；
 * 3. **本仓落法**：渲染前按精灵图事实判定（`document.getElementById('icon-X')`），
 *    未知名回退到中性图标，并按名字去重记一条监控（`问题监控` 抽屉可见）。生产不再空白，
 *    数据面的错误也有落点；DEV 额外打一条可归因告警。
 *
 * 回退**不掩盖数据问题**：监控记录里点名未知名，修数据后同名的记录自然不再出现。
 */
import { errorHub } from '@/utils/errorHub'

/** 未知名回退到的精灵图图标：中性方框，既能占位又不冒充任何业务语义 */
export const SPRITE_ICON_FALLBACK = 'component'

/**
 * 精灵图里是否真实存在该符号。
 *
 * `document` 缺失（SSR / 非浏览器宿主）⇒ 返回 `true`：无从判定时**不改变**渲染结果，
 * 否则服务端与客户端首帧会不一致。
 */
export function spriteHasIcon(
  name: string,
  doc: Document | null = typeof document === 'undefined' ? null : document
): boolean {
  if (!doc) return true
  return doc.getElementById(`icon-${name}`) !== null
}

/**
 * 解析最终要渲染的图标名。
 *
 * - 空名 ⇒ 空（「没有图标」是合法状态，不能给它安一个回退图标）；
 * - 有名且在精灵图里 ⇒ 原样；
 * - 有名但不在 ⇒ 回退名。
 */
export function resolveSpriteIcon(name: string, has: (candidate: string) => boolean = spriteHasIcon): string {
  if (!name) return ''
  return has(name) ? name : SPRITE_ICON_FALLBACK
}

/** 已上报过的未知名（同一名字只记一条：图标在每行/每次重渲染都会解析一次） */
const reported = new Set<string>()

/** 记录一次未知名（去重）。DEV 下额外 console.warn，便于开发期直接看到拼错的名字。 */
export function reportMissingSpriteIcon(name: string): void {
  if (!name || reported.has(name)) return
  reported.add(name)
  if (import.meta.env.DEV) {
    console.warn(`[SvgIcon] 未知图标名 "${name}"：精灵图里没有 #icon-${name}，已回退到 "${SPRITE_ICON_FALLBACK}"`)
  }
  errorHub.record('warning', 'other', `未知图标名「${name}」（已回退到 ${SPRITE_ICON_FALLBACK}）`)
}

/** 测试与热更新用：清空已上报集合 */
export function __resetMissingSpriteIconReports(): void {
  reported.clear()
}

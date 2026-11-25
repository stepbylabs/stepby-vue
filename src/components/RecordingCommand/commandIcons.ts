/**
 * 录制命令 / 工作台任务的**图标解析单一事实源**。
 *
 * ## 为什么需要这个模块（b328）
 *
 * 命令的图标是后端存的**字符串名**（`RecordingCommand.icon`），渲染要把它变成组件对象
 * （项目移除了 Element Plus 全量注册，`<component :is>` 只认对象）。历史写法是
 * `import * as ElementPlusIconsVue from '@element-plus/icons-vue'` 再按名字取——
 * 图标包是单个 ESM 模块，命名空间导入会迫使**全部 293 个图标**被保留，并因此钉进
 * 与首屏具名导入共享的 chunk（b121 实测首屏图标块 42.4KB，而真正用到的只有 13.3KB）。
 *
 * 但改成 `?catalog` 独立实例也不是终点：`RecordingCommandMenu` 挂在 layout 上，
 * 全集随之进入**每个已登录页面**的静态依赖（41.5KB/页），只是把成本从门禁口径
 * 挪到了门禁看不见的地方（b328 前端深审指出）。
 *
 * 正解：图标名的取值域**本来就是有限的**——编辑器只会从 `COMMAND_ICON_CHOICES` 里选。
 * 所以这里用具名导入把这 12 个图标钉死，未知名统一回落到播放图标。
 * 新增可选图标时改这一处，编辑器下拉与两处渲染自动同步（此前是三处各写一份）。
 *
 * ## 与设计器目录实例（`?catalog`）的分工
 *
 * 设计器的图标选择器要展示**全部** 293 个图标（用户自由挑），它继续用 `?catalog`
 * 独立实例并随设计器 chunk 懒加载。本模块只服务"按名字解析有限集合"的场景。
 */
import {
  Bell,
  CaretRight,
  Document,
  Finished,
  Grid,
  MagicStick,
  Refresh,
  Setting,
  StarFilled,
  Tools,
  VideoPlay
} from '@element-plus/icons-vue'
import type { Component } from 'vue'

/**
 * 命令图标的可选名（编辑器下拉的唯一来源）。
 *
 * 顺序即下拉展示顺序；每一项都必须是 `@element-plus/icons-vue` 的真实导出，
 * 由 `commandIcons.guard.test.ts` 与真实导出的名字集合对账（拼错/改名当场红）。
 *
 * b328：这里原来有 `'Play'`——图标包里没有这个导出（只有 VideoPlay 一族），
 * 于是管理员选了它、后端存下 `Play`、渲染时静默回落成播放图标：**选项是假的**。
 * 这类"名字不存在"的选项只能靠"与真实导出对账"的守卫发现。
 */
export const COMMAND_ICON_CHOICES = [
  'VideoPlay',
  'CaretRight',
  'Finished',
  'Refresh',
  'Setting',
  'Document',
  'Grid',
  'Bell',
  'StarFilled',
  'Tools',
  'MagicStick'
] as const

/** 名字 → 组件对象。键集合必须与 [`COMMAND_ICON_CHOICES`] 逐字一致（守卫钉住）。 */
export const COMMAND_ICON_MAP: Record<string, Component> = {
  VideoPlay,
  CaretRight,
  Finished,
  Refresh,
  Setting,
  Document,
  Grid,
  Bell,
  StarFilled,
  Tools,
  MagicStick
}

/** 未配置 / 配置了未知名字时的回落图标（视频/播放语义，与历史行为一致）。 */
export const FALLBACK_COMMAND_ICON: Component = VideoPlay

/**
 * 把后端存的图标名解析成组件对象。
 *
 * 未知名字不得渲染 `undefined`（Vue 会告警并渲染空），一律回落 `VideoPlay`。
 */
export function resolveCommandIcon(name?: string | null): Component {
  if (!name) return FALLBACK_COMMAND_ICON
  return COMMAND_ICON_MAP[name] ?? FALLBACK_COMMAND_ICON
}

/**
 * 守卫：录制命令图标的**名字域**必须与图标包真实导出对账。
 *
 * ## 立的案（b328）
 *
 * 编辑器下拉里有 `'Play'`，而 `@element-plus/icons-vue` **没有这个导出**（只有
 * `VideoPlay` 一族）。管理员选了它 → 后端存下字符串 `Play` → 右键菜单按名字解析失败
 * 静默回落到播放图标。表现是"图标设置不生效"，而控制台、a11y、请求面全都看不见——
 * 只有把"候选名"和"真实导出"逐条对账才能发现（同一个白名单被三处消费，
 * 任一处手抄错一个名字都是这个形状）。
 *
 * ## 判据
 *
 * 1. `COMMAND_ICON_CHOICES` 每一项都是真实导出（权威来源是包本身，不是手抄清单）；
 * 2. `COMMAND_ICON_MAP` 的键集合与候选集合逐字相同（多一个少一个都红）；
 * 3. 解析器对未知/空名字回落同一个组件对象，绝不返回 undefined（Vue 会告警并渲染空）。
 */
import { describe, expect, it } from 'vitest'
import * as ElementPlusIcons from '@element-plus/icons-vue'
import { COMMAND_ICON_CHOICES, COMMAND_ICON_MAP, FALLBACK_COMMAND_ICON, resolveCommandIcon } from './commandIcons'

/** 图标包的权威导出名集合（不是手抄清单） */
const ICON_EXPORTS = new Set(Object.keys(ElementPlusIcons))

describe('录制命令图标白名单', () => {
  it('每个候选名都是图标包的真实导出（拼错/改名当场红）', () => {
    const bogus = COMMAND_ICON_CHOICES.filter((name) => !ICON_EXPORTS.has(name))
    expect(bogus).toEqual([])
  })

  it('候选集合非空且去重（采集面自证）', () => {
    expect(COMMAND_ICON_CHOICES.length).toBeGreaterThanOrEqual(10)
    expect(new Set(COMMAND_ICON_CHOICES).size).toBe(COMMAND_ICON_CHOICES.length)
  })

  it('映射键集合与候选集合逐字一致（不许多、不许少）', () => {
    expect(Object.keys(COMMAND_ICON_MAP).sort()).toEqual([...COMMAND_ICON_CHOICES].sort())
  })

  it('每个映射值都是真实组件对象（不是 undefined / 字符串）', () => {
    for (const [name, comp] of Object.entries(COMMAND_ICON_MAP)) {
      expect(comp, `${name} 必须是组件对象`).toBeTypeOf('object')
      expect(comp, `${name} 不得为 null`).not.toBeNull()
    }
  })

  it('解析器：命中白名单返回对应组件，未知/空名字回落同一组件', () => {
    const first = COMMAND_ICON_CHOICES[0]
    expect(resolveCommandIcon(first)).toBe(COMMAND_ICON_MAP[first])
    // 未知名字（含历史上可能落库的幽灵名 'Play'）一律回落，且不得是 undefined
    for (const bad of ['Play', 'NotAnIcon', '', null, undefined]) {
      expect(resolveCommandIcon(bad)).toBe(FALLBACK_COMMAND_ICON)
    }
  })
})

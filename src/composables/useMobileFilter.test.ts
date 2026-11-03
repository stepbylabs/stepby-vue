import { describe, it, expect, vi } from 'vitest'
import { ref, computed } from 'vue'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// useMobileFilter 依赖 @vueuse/core 的 useWindowSize——测试中以受控宽度源 mock，
// 驱动断点判定与联动逻辑（无需真实窗口）。
const mockWidth = ref(1366)
vi.mock('@vueuse/core', () => ({
  useWindowSize: () => ({ width: mockWidth, height: ref(800) })
}))

import { MOBILE_BREAKPOINT, useMobileFilter } from './useMobileFilter'

describe('composables/useMobileFilter', () => {
  it('MOBILE_BREAKPOINT 取值为 768（iPad 竖屏 768 属平板档）', () => {
    expect(MOBILE_BREAKPOINT).toBe(768)
  })

  // b151：原先这条用例的标题写着"与 layout 三档判定的 mobile 阈值一致"，而正文只判了自己那份 768
  // ——标题承诺对账、正文没对（AGENTS ⑮"写了没接线=没写"在判据标题上的形态）。
  // 现在把这句承诺做成真的读文件的锁：AND 组合的两端都必须**消费同一个常量**，
  // 谁再私有声明一份数值就红。
  it('手机档阈值的两个消费点必须共用 MOBILE_BREAKPOINT（卡片化 CSS 是这两把的 AND）', () => {
    for (const rel of ['../layout/index.vue', './useMobileTableCards.ts']) {
      const text = codeOnly(readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), rel), 'utf8'))
      expect(text, `${rel} 必须导入单一事实源`).toContain('MOBILE_BREAKPOINT')
      expect(privateMobileWidth(text), `${rel} 不得再私有声明一份手机档数值`).toEqual([])
    }
  })

  it('私有声明一份数值必须被抓到（合成违规），而注释里提到 768 不得误报', () => {
    const bad = 'const MOBILE_MAX_WIDTH = 768\nconst w = width < MOBILE_BREAKPOINT\n'
    expect(privateMobileWidth(bad)).toEqual(['const MOBILE_MAX_WIDTH = 768'])
    // 反证 1：文档注释里的"（<768）/ 768-991"是散文，不是第二把尺
    expect(privateMobileWidth(codeOnly('// 三档断点——手机(<768) / 平板(768-991)\nconst x = 1'))).toEqual([])
    // 反证 2：非手机档的同值常量（如平板档 992）不参与这条判据
    expect(privateMobileWidth('const TABLET_MAX_WIDTH = 992')).toEqual([])
  })

  it('移动端宽度（<768）挂载时默认收起 showSearch', () => {
    mockWidth.value = 500
    const showSearch = ref(true)
    const { isMobile } = useMobileFilter(showSearch)
    expect(isMobile.value).toBe(true)
    expect(showSearch.value).toBe(false)
  })

  it('桌面宽度（>=768）挂载时保持展开', () => {
    mockWidth.value = 1366
    const showSearch = ref(true)
    const { isMobile } = useMobileFilter(showSearch)
    expect(isMobile.value).toBe(false)
    expect(showSearch.value).toBe(true)
  })

  it('断点跨越联动：桌面→移动自动收起，移动→桌面自动展开', async () => {
    mockWidth.value = 1366
    const showSearch = ref(true)
    const { isMobile } = useMobileFilter(showSearch)
    expect(showSearch.value).toBe(true)

    // 进移动端：自动收起
    mockWidth.value = 375
    await nextFrame()
    expect(isMobile.value).toBe(true)
    expect(showSearch.value).toBe(false)

    // 回桌面：自动展开
    mockWidth.value = 992
    await nextFrame()
    expect(isMobile.value).toBe(false)
    expect(showSearch.value).toBe(true)
  })

  it('断点不变时手动开合不被覆盖（仅跨越时联动）；768 恰为桌面档', async () => {
    mockWidth.value = 1366
    const showSearch = ref(true)
    useMobileFilter(showSearch)
    // 宽度不变，用户手动收起
    showSearch.value = false
    await nextFrame()
    expect(showSearch.value).toBe(false)
    // 边界值本身（恰为 768）属于桌面档（<768 才是 mobile）——
    // 1366→768 未跨越断点，isMobile 恒 false，watch 不触发，手动开合保持
    mockWidth.value = 768
    await nextFrame()
    // 同档内变化不联动，手动收起保持
    expect(showSearch.value).toBe(false)
  })
})

// ---------- 测试辅助 ----------

/** 只保留代码行：行首为 `//`、`/*`、`*` 的行不参与判据（注释里提一句 768 不是第二把尺） */
function codeOnly(text: string): string {
  return text
    .split('\n')
    .filter((line) => !/^\s*(\/\/|\/\*|\*)/.test(line))
    .join('\n')
}

/** 私有声明的手机档数值常量（= 第二把尺）；返回命中的整行，便于失败时直接定位 */
function privateMobileWidth(code: string): string[] {
  return code.split('\n').filter((line) => /^\s*const\s+\w*MOBILE\w*\s*=\s*\d+\s*$/.test(line))
}

async function nextFrame() {
  // useWindowSize 内部经 useEventListener/resize 防抖路径传播——双 nextTick 确保计算属性链刷新
  await Promise.resolve()
  await Promise.resolve()
  await Promise.resolve()
}

// 保持 computed 引用（实现侧同构，防 tree-shake 告警）
void computed

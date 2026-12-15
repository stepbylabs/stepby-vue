/**
 * `utils/layoutSnapshot` 的单元测试（b150）。
 *
 * 立的案：`layout-setting` 这个键是**整体覆盖写**的，改造前有三份手写快照，字段集互不相同
 * （store 那份缺 `navType`、Settings 那份缺 `footerVisible`）——任何一份少写一个字段，就等于
 * 把用户那一项设置静默重置成出厂值，而界面上什么都不会说。
 *
 * 夹具形状一律取 **store `$state` 的真实形状**（含 `title` / `showSettings` / `footerContent`
 * / `userPrefs` 这些**不进**布局快照的字段），而不是"干净地只给那 11 个键"——按被测方的
 * 注释造夹具而不按它的产出造，是 AGENTS ㉓ 立过的案。
 *
 * 第二族案（同批收口）：写失败的提示曾在本通道里自写一份 `errorHub.report(t('common.persistFailed'))`，
 * 而 `utils/persistResult` 才是"写不进 ⇒ 那一句 + 会话内去重"的唯一出口——同一件事两份实现，
 * 就有两套措辞、两个去重严格度（㉘、b125 ⑤）。现在这里只转调出口，用例因此判的是
 * **"那句话是不是从出口出来的那一句"**。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { cacheMock, i18nMock, hubMock, stored } = vi.hoisted(() => {
  const bag: Record<string, string> = {}
  return {
    stored: bag as Record<string, string>,
    cacheMock: {
      local: {
        // 与生产实现同形：`cache.local.setJSON` 返回真实结局（b126），不抛错
        setJSON: vi.fn((key: string, value: unknown) => {
          bag[key] = JSON.stringify(value)
          return true
        }),
        getJSON: vi.fn((key: string) => (key in bag ? JSON.parse(bag[key]) : null))
      }
    },
    i18nMock: {
      // 带 params：只有把占位符一起回显，才能断言"说的是布局设置而不是通用说法"
      global: {
        t: (key: string, params?: Record<string, unknown>) => `T:${key}${params ? `:${JSON.stringify(params)}` : ''}`
      }
    },
    hubMock: { report: vi.fn() }
  }
})

vi.mock('@/plugins/cache', () => ({ default: cacheMock }))
vi.mock('@/i18n', () => ({ default: i18nMock }))
vi.mock('@/utils/errorHub', () => ({ errorHub: hubMock }))

import { __resetPersistPromptForTest } from './persistResult'
import {
  LAYOUT_SETTING_KEY,
  LAYOUT_SETTING_KEYS,
  buildLayoutSnapshot,
  normalizeLayoutSettings,
  persistLayoutSettings,
  writeLayoutSnapshot,
  type LayoutSettings
} from './layoutSnapshot'

/** 生产码的真实入参形状：pinia 的 `this.$state`，即完整 state（快照字段 + 若干不落盘的字段）。 */
function storeLikeState(): LayoutSettings & {
  title: string
  showSettings: boolean
  footerContent: string
  userPrefs: Record<string, unknown>
} {
  return {
    title: 'StepBy',
    theme: '#123456',
    sideTheme: 'theme-dark',
    showSettings: true,
    navType: 3,
    tagsView: false,
    tagsViewPersist: true,
    tagsIcon: true,
    tagsViewStyle: 'compact',
    fixedHeader: false,
    sidebarLogo: false,
    dynamicTitle: true,
    footerVisible: true,
    footerContent: 'Footer',
    userPrefs: { autoRefreshInterval: 25 }
  }
}

beforeEach(() => {
  for (const k of Object.keys(stored)) delete stored[k]
  cacheMock.local.setJSON.mockClear()
  cacheMock.local.setJSON.mockImplementation((key: string, value: unknown) => {
    stored[key] = JSON.stringify(value)
    return true
  })
  hubMock.report.mockClear()
  // 会话内去重住在 persistResult（唯一出口），不在本通道里——用例之间必须各自从头计
  __resetPersistPromptForTest()
})

describe('layoutSnapshot 字段表', () => {
  it('存储键必须仍是 layout-setting（改名 = 全体存量用户的布局设置静默失效）', () => {
    expect(LAYOUT_SETTING_KEY).toBe('layout-setting')
  })

  it('字段表含当年被两份实现各自漏掉的那两项', () => {
    // 正控：表本身少了项时，下面那条"键集 === 表"会同时成立于坏状态，所以先单独钉住
    expect(LAYOUT_SETTING_KEYS).toContain('navType')
    expect(LAYOUT_SETTING_KEYS).toContain('footerVisible')
    expect(LAYOUT_SETTING_KEYS.length).toBeGreaterThanOrEqual(11)
  })

  it('buildLayoutSnapshot 恰好产出字段表，并丢掉不属于快照的字段', () => {
    const state = storeLikeState()
    const snapshot = buildLayoutSnapshot(state)
    expect(Object.keys(snapshot).sort()).toEqual([...LAYOUT_SETTING_KEYS].sort())
    for (const key of ['title', 'showSettings', 'footerContent', 'userPrefs']) {
      expect(snapshot, `${key} 不得进布局快照`).not.toHaveProperty(key)
    }
    // 每一项都取到调用方给的真实值（不是默认值、不是 undefined）
    for (const key of LAYOUT_SETTING_KEYS) {
      expect(snapshot[key]).toEqual(state[key])
    }
  })

  it('序列化后 11 项一个不丢（undefined 会被 JSON.stringify 整个丢掉，与"少写一个字段"同结局）', () => {
    const written = JSON.parse(JSON.stringify(buildLayoutSnapshot(storeLikeState()))) as Record<string, unknown>
    expect(Object.keys(written).sort()).toEqual([...LAYOUT_SETTING_KEYS].sort())
    for (const key of LAYOUT_SETTING_KEYS) {
      expect(written[key], `${key} 不得在序列化时消失`).toBeDefined()
    }
  })
})

describe('layoutSnapshot 写入通道', () => {
  it('writeLayoutSnapshot 用键常量写、并透传存储结局：成功 true / 写不进 false', () => {
    expect(writeLayoutSnapshot(storeLikeState())).toBe(true)
    expect(cacheMock.local.setJSON).toHaveBeenCalledTimes(1)
    expect(cacheMock.local.setJSON).toHaveBeenCalledWith(LAYOUT_SETTING_KEY, expect.objectContaining({ navType: 3 }))

    // 配额满 / 隐私模式：`webStorage` 返回 false 而不抛（b89），通道不得把它读成成功
    cacheMock.local.setJSON.mockReturnValue(false)
    expect(() => writeLayoutSnapshot(storeLikeState())).not.toThrow()
    expect(writeLayoutSnapshot(storeLikeState())).toBe(false)
    // writeLayoutSnapshot 是"只要结局"的那一层：坏在这里不提示（提示是 persist 那一层的职责）
    expect(hubMock.report).not.toHaveBeenCalled()
  })

  it('persistLayoutSettings 把写不进交给唯一出口 persistResult，说的是"布局设置"而不是通用说法', () => {
    expect(persistLayoutSettings(storeLikeState())).toBe(true)
    expect(hubMock.report).not.toHaveBeenCalled()

    cacheMock.local.setJSON.mockReturnValue(false)
    expect(persistLayoutSettings(storeLikeState())).toBe(false)
    expect(hubMock.report).toHaveBeenCalledTimes(1)
    // 逐层核对：写失败走 persist.writeFailed，且承诺键 layout-setting 已登记 ⇒ 说得出"是什么没保存"
    expect(hubMock.report).toHaveBeenCalledWith(
      'warning',
      'other',
      'T:persist.writeFailed:{"target":"T:persist.targets.layout"}'
    )

    // 同键在会话内只说一次——这条去重归 persistResult（b126 ⑤），本通道不得再有第二份闸门；
    // 复位后同一键再次失败必须重新说 ⇒ 证明闸门确实只在通道那一侧，不是这里写死的。
    expect(persistLayoutSettings(storeLikeState())).toBe(false)
    expect(hubMock.report).toHaveBeenCalledTimes(1)
    __resetPersistPromptForTest()
    expect(persistLayoutSettings(storeLikeState())).toBe(false)
    expect(hubMock.report).toHaveBeenCalledTimes(2)
  })
})

describe('normalizeLayoutSettings（b503 读取侧值域收口）', () => {
  it('合法存档原样采用（11 项逐字保真）', () => {
    const defaults = storeLikeState()
    const raw = {
      theme: '#ff0000',
      sideTheme: 'theme-dark',
      navType: 2,
      tagsView: false,
      tagsViewPersist: true,
      tagsIcon: true,
      tagsViewStyle: 'chrome',
      fixedHeader: false,
      sidebarLogo: false,
      dynamicTitle: true,
      footerVisible: true
    }
    expect(normalizeLayoutSettings(raw, defaults)).toEqual(raw)
  })

  it('脏值逐字段回落默认，不把字符串/数组/越界枚举带进 store', () => {
    const defaults = storeLikeState()
    const normalized = normalizeLayoutSettings(
      {
        theme: 42,
        sideTheme: [],
        navType: 0,
        tagsView: 0,
        tagsViewPersist: 'true',
        tagsIcon: 1,
        tagsViewStyle: 'bogus',
        fixedHeader: 'false',
        sidebarLogo: null,
        dynamicTitle: 'yes',
        footerVisible: '0'
      },
      defaults
    )
    expect(normalized).toEqual({
      theme: defaults.theme,
      sideTheme: defaults.sideTheme,
      navType: defaults.navType,
      tagsView: defaults.tagsView,
      tagsViewPersist: defaults.tagsViewPersist,
      tagsIcon: defaults.tagsIcon,
      tagsViewStyle: defaults.tagsViewStyle,
      fixedHeader: defaults.fixedHeader,
      sidebarLogo: defaults.sidebarLogo,
      dynamicTitle: defaults.dynamicTitle,
      footerVisible: defaults.footerVisible
    })
  })

  it('非对象存档（数组/字符串/null）一律回落默认', () => {
    const defaults = storeLikeState()
    for (const raw of [[], 'x', 42, null, undefined]) {
      expect(normalizeLayoutSettings(raw, defaults).navType).toBe(defaults.navType)
      expect(normalizeLayoutSettings(raw, defaults).tagsView).toBe(defaults.tagsView)
      expect(normalizeLayoutSettings(raw, defaults).tagsViewStyle).toBe(defaults.tagsViewStyle)
    }
  })

  it('navType 只接受 1/2/3，其他整数（含 4/负数）回落默认', () => {
    const defaults = storeLikeState()
    for (const navType of [1, 2, 3]) {
      expect(normalizeLayoutSettings({ navType }, defaults).navType).toBe(navType)
    }
    for (const navType of [0, 4, -1, 2.5, '2']) {
      expect(normalizeLayoutSettings({ navType }, defaults).navType).toBe(defaults.navType)
    }
  })
})

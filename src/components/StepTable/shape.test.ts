/**
 * StepTable 接线的形状锁（b391-1）。
 *
 * 列宽持久化是**编译期接管**：`vite/plugins/components.ts` 的自定义 resolver 把
 * `ElTable` 指到 `components/StepTable`。这条链路任何一环被拆（resolver 删了、
 * 排到 ElementPlusResolver 之后被洗掉、包装组件改回 `<el-table>` 自吞、样式 import
 * 丢了），编译全绿、测试全绿——症状只有"用户拖的宽度又开始丢了"（静默失效）。
 * 这里用四条静态判据 + 一条运行时判据把整条链钉住，坏任何一环都点名。
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const HERE = dirname(fileURLToPath(import.meta.url))
const SRC = resolve(HERE, '..', '..')
const VUE_ROOT = resolve(SRC, '..')

const RESOLVER_PATH = resolve(VUE_ROOT, 'vite', 'plugins', 'components.ts')
const STEP_TABLE_PATH = resolve(HERE, 'index.vue')

describe('StepTable 列宽持久化接线形状锁', () => {
  const resolverSrc = readFileSync(RESOLVER_PATH, 'utf8')
  const stepTableSrc = readFileSync(STEP_TABLE_PATH, 'utf8')

  it('① resolver 里存在 ElTable 自定义指向，且排在 ElementPlusResolver 之前', () => {
    const customIdx = resolverSrc.indexOf("name !== 'ElTable'")
    const epIdx = resolverSrc.indexOf('ElementPlusResolver({')
    expect(customIdx, '自定义 ElTable resolver 被删除 ⇒ 列宽持久化全局静默失效').toBeGreaterThanOrEqual(0)
    expect(epIdx, 'ElementPlusResolver 配置丢失 ⇒ 全仓组件解析退化').toBeGreaterThanOrEqual(0)
    expect(
      customIdx < epIdx,
      '自定义 resolver 必须排在 ElementPlusResolver 之前：unplugin 按数组序取第一个命中，' +
        '排后面会被 EP 原生解析洗掉（ElTable 永远到不了 StepTable）'
    ).toBe(true)
    expect(
      resolverSrc.includes('@/components/StepTable/index.vue'),
      'resolver 的 from 目标必须指向 StepTable（被改名/搬目录时这里红）'
    ).toBe(true)
    expect(
      resolverSrc.includes("name: 'default'"),
      'resolver 返回的 name 必须是 default：unplugin 以命名导入生成 import { name } from …，' +
        'SFC 只有默认导出——写别的名字 = 全仓 el-table 页面 MISSING_EXPORT 构建错误'
    ).toBe(true)
  })

  it('② 包装组件显式 import EP 本体，模板不得出现会被 resolver 二次解析的 <el-table>', () => {
    expect(
      stepTableSrc.includes("import { ElTable } from 'element-plus'"),
      '包装组件必须显式 import EP 的 ElTable 本体：script setup 本地绑定优先于 resolver，' +
        '这是防递归的唯一手段（被改成按需解析即无限递归）'
    ).toBe(true)
    // 模板区不得出现 kebab 形态的 <el-table（含 <el-table-column> 子串——模板里
    // 用了它就会走 resolver 又指回本组件）。显式导入的 <ElTable PascalCase 不受影响。
    //
    // ⚠ 观测对象必须是**模板区**而不是整份源码（b443 修正）：判据原先扫全文，
    // 于是任何人在这份文件里写一句提到该标签的注释就误报（本仓 b439 的
    // `include_str!` 自吞、b443 ⑥b 同一族）。只取 `<template>…</template>` 段。
    const template = stepTableSrc.slice(stepTableSrc.indexOf('<template>'), stepTableSrc.indexOf('</template>'))
    expect(template.length, '取不到模板段 —— 采集面失效，本判据不可信').toBeGreaterThan(0)
    expect(
      /<el-table[\s>]/.test(template),
      '模板里出现了 <el-table… ⇒ 会被 resolver 二次解析回本组件造成无限递归；' + '只能用上方显式 import 的 <ElTable'
    ).toBe(false)
  })

  it('③ 表格样式在本文件导入（resolver 接管后 ElementPlusResolver 不再注入）', () => {
    expect(
      stepTableSrc.includes("import 'element-plus/es/components/table/style/css'"),
      '表格样式 import 丢失 ⇒ 全仓表格样式裸奔（无边框/无 hover，"看起来坏了"却不知从哪起）'
    ).toBe(true)
  })

  it('④ 事件接管不吞页面处理器：剥离与转发成对出现', () => {
    // 剔除点：passthroughAttrs 只放过非 onHeaderDragend
    expect(
      stepTableSrc.includes("if (k !== 'onHeaderDragend')"),
      '透传过滤缺了 onHeaderDragend 剥离 ⇒ 页面处理器会被 v-bind 双绑（触发两次）'
    ).toBe(true)
    // 转发点：handleHeaderDragend 里调用页面处理器
    expect(
      stepTableSrc.includes('attrs.onHeaderDragend'),
      'handleHeaderDragend 没有转发页面自己的处理器 ⇒ 接管吞事件（页面个性化逻辑静默失效）'
    ).toBe(true)
  })

  it('④b 列宽偏好挂在 userPrefs（与列显隐同族同面），不得另开独立存储键', () => {
    // 口径统一：列显隐（tableColumns）与列宽（tableColumnWidths）都是用户表格偏好，
    // 必须同走 settingsStore.userPrefs —— 登出复位（b326）/写失败口径（b141）自动继承。
    // 若有人把存储改回独立的 localStorage 键（历史初稿 stepby:colwidth:* 形态），
    // 登出清理链不再覆盖它 = 换号残留上一账号的界面偏好（b114 同族事故面）。
    expect(
      stepTableSrc.includes('tableColumnWidths'),
      '列宽偏好没有挂在 userPrefs.tableColumnWidths ⇒ 与列显隐口径分裂（登出清理不覆盖独立键）'
    ).toBe(true)
    expect(
      stepTableSrc.includes('updateUserPrefs'),
      '列宽写入没有走 settingsStore.updateUserPrefs ⇒ 绕过了写失败唯一出口（reportPersistWrite）'
    ).toBe(true)
    expect(
      stepTableSrc.includes('stepby:colwidth'),
      '出现了独立存储键字面量 stepby:colwidth ⇒ 列宽偏好绕开了 userPrefs 单面（口径分裂回潮）'
    ).toBe(false)
  })

  it('④c 存档键必须经 pageStorageKey(页键, 子键)，不得直接裸用 route.path（b443）', () => {
    // 缺陷本体：存档键只有 route.path ⇒ 同一页里的所有表格共用一份列宽表。
    // 本仓真实存在多表格页面：system/flow 4 个、tool/recording 5 个，且
    // system/flow 一页里 title 重名 4 次、days 3 次 ⇒ 在待办表拖宽 title，
    // 我发起/已办/全部三张表一起变宽（用户看到"我调好的列宽自己会变"）。
    //
    // 观测点：写入路径必须拿 storageKey.value（含签名），不能拿 persistKey.value。
    expect(
      stepTableSrc.includes('pageStorageKey('),
      '存档键没有经 pageStorageKey(persistKey, tableSubKey(...)) ⇒ 退回"整页共用一份列宽"'
    ).toBe(true)
    expect(stepTableSrc.includes('tableSubKey('), '存档键没有拼列集合签名 ⇒ 多表格页面各表的列宽互相污染').toBe(true)
    // tableColumnWidths 的下标必须是 storageKey，不能是 persistKey（裸 route.path）
    const writes = [...stepTableSrc.matchAll(/tableColumnWidths\??\.?\[([^\]]+)\]/g)].map((m) => m[1].trim())
    expect(writes.length, '取不到 tableColumnWidths 的下标表达式 —— 采集面失效').toBeGreaterThan(0)
    const bare = writes.filter((w) => w === 'persistKey')
    expect(bare, 'tableColumnWidths 直接以 persistKey（裸 route.path）为下标 ⇒ 同页多表共用存档（b443 回归）').toEqual(
      []
    )

    // ⚠ 上面三条都只判"出现了这些标识符"，`pageStorageKey(persistKey, '')`（签名恒空）
    // 一样能过——那等于没修。必须断言**第二个实参真的来自列集合**（b443 变异实测：
    // 把 tableSubKey(columnIds.value) 改成 tableSubKey([]) 时上面三条全绿）。
    const callIdx = stepTableSrc.indexOf('pageStorageKey(')
    expect(callIdx, '取不到 pageStorageKey 调用点 —— 判据无法观测签名来源').toBeGreaterThanOrEqual(0)
    const argStart = stepTableSrc.indexOf('(', callIdx) + 1
    // 括号配平取整个实参表（`[^)]+` 会在 `columnIds.value)` 处提前截断，b443 实测）
    let depth = 0
    let argEnd = argStart
    for (let i = argStart; i < stepTableSrc.length; i++) {
      const ch = stepTableSrc[i]
      if (ch === '(') depth++
      else if (ch === ')') {
        if (depth === 0) {
          argEnd = i
          break
        }
        depth--
      }
    }
    const args = stepTableSrc.slice(argStart, argEnd)
    expect(args.length, '括号配平失败，取不到实参表 —— 判据无法观测').toBeGreaterThan(0)
    expect(
      args,
      'pageStorageKey 的第二实参必须由 tableSubKey(列集合) 派生；写成字面量/空数组等于签名恒空（多表仍共用）'
    ).toMatch(/tableSubKey\(\s*columnIds\.value\s*\)/)
  })

  it('④d 签名漂移必须配迁移（否则换权限列就丢宽度，比多表污染更糟）', () => {
    // 签名方案的固有代价：列集合变化 ⇒ 键变化。本仓 11 个页面含 v-if 列
    // （权限列/租户列/条件列），不迁移 = 用户"拖好的宽度因为换了权限就丢了"。
    // 这条判据钉的是"代价已有对策"，不是"签名方案本身"。
    expect(
      stepTableSrc.includes('migrateIfNeeded'),
      '缺少键漂移迁移 ⇒ 列增减（v-if 列/权限列）时用户已拖的宽度读不回来'
    ).toBe(true)
    expect(
      stepTableSrc.includes('siblingKeys('),
      '迁移没有限定在本页候选键内（siblingKeys）⇒ 可能跨页搬别人的存档'
    ).toBe(true)
    expect(
      stepTableSrc.includes('migrateWidths('),
      '迁移没有走 migrateWidths 纯函数 ⇒ 覆盖/删除语义散落在组件里，无法单测'
    ).toBe(true)
    // 迁移必须在**两处**触发：签名变化（列晚注册）与挂载（同步列）。
    // 只挂一处会漏另一半场景（挂载时列已齐 ⇒ 不会再有签名变化事件）。
    const calls = stepTableSrc.match(/migrateIfNeeded\(\)/g) ?? []
    expect(
      calls.length,
      `migrateIfNeeded 只在 ${calls.length} 处被调用：必须同时挂在 watch(storageKey) 与 onMounted`
    ).toBeGreaterThanOrEqual(3) // 1 处定义 + 2 处调用
  })

  it('⑤ EP 包产物形状锁：表格 store 的 states.columns 构造在当前安装版本上成立', () => {
    // 恢复列宽依赖 EP 内部 store（`store.states.columns`，TableColumnCtx 列表）。
    // **不真加载 EP**（真实 import 会让 vitest worker 超时，与项目既有测试同因）——
    // 改读当前安装版本的产物源码：`states.columns` 的构造点就在 watcher.mjs 里
    // （`const columns = ref([])`，EP 2.14.9 实测）。EP 升级若重排该结构（改名/搬文件），
    // 生产码会静默降级（getColumns 返回 undefined 不崩）——只有这条判据能红并指路。
    const watcherPath = resolve(
      VUE_ROOT,
      'node_modules',
      'element-plus',
      'es',
      'components',
      'table',
      'src',
      'store',
      'watcher.mjs'
    )
    let watcherSrc: string
    try {
      watcherSrc = readFileSync(watcherPath, 'utf8')
    } catch {
      throw new Error(
        'element-plus 表格 store 产物（es/components/table/src/store/watcher.mjs）不存在——' +
          'EP 升级后内部结构已重排。请在安装版本里找 states.columns 的新构造点，' +
          '同步更新 StepTable.getColumns 与本锁的产物路径'
      )
    }
    expect(
      /columns\s*=\s*ref\(/.test(watcherSrc),
      'EP 表格 store 产物里找不到 `columns = ref(...)` 构造 ⇒ StepTable 恢复链路依赖的 ' +
        'states.columns 形状在当前版本不成立：更新 getColumns 访问链与本锁判据'
    ).toBe(true)
  })
})

describe('b442 包装层必须补回 EP 的「默认 true」布尔 prop', () => {
  const stepTableSrc = readFileSync(STEP_TABLE_PATH, 'utf8')

  /**
   * 缺陷本体（严重回归，b391 起存在、b442 发现）：
   * `TableProps<T>` 是**类型**，不含运行时默认值；Vue 对 `type: Boolean` 且未传的
   * prop 取 `false`。于是页面不写 `show-header` 时，包装层 `props.showHeader` 是
   * `false`，经 `v-bind="{...props}"` 转发**覆盖**了 ElTable 的 `default: true`
   * ⇒ ElTable 认为作者要隐藏表头，`header-wrapper` 整个不渲染。
   * 症状：全站 67 个页面表格没有表头，数据行照常显示；`fit` 同理让列宽不自适应。
   *
   * 为什么这条判据必须存在：接线形状锁①–⑤ 全部只判"resolver 在不在、样式在不在、
   * 事件转发有没有"，**没有一条观测过转发后的 props 值**。而 b391 台账自述
   * "本仓无浏览器 e2e 基建"⇒ 这个回归全程无判据可红。
   */
  it('四个 default:true 的布尔 prop 都用 withDefaults 补了同值', () => {
    for (const key of ['fit', 'showHeader', 'selectOnIndeterminate', 'allowDragLastColumn']) {
      expect(
        new RegExp(`\\b${key}:\\s*true`).test(stepTableSrc),
        `包装层没有为 \`${key}\` 声明 default: true —— Vue 对未传的 Boolean prop 取 false，` +
          `转发后会覆盖 EP 的运行时默认值。showHeader 坏掉 = 全站表格无表头（b442 实测）`
      ).toBe(true)
    }
  })

  it('defineProps 必须经 withDefaults（裸 defineProps 拿不到类型默认值）', () => {
    expect(
      stepTableSrc.includes('withDefaults('),
      'defineProps<TableProps<T>>() 是纯类型声明，产出的运行时 props 不带 default ⇒ ' +
        '必须用 withDefaults 补，否则所有 EP 声明了 default 的 prop 在包装后全部降级'
    ).toBe(true)
  })

  it('反向控制组：默认值清单必须与 EP 产物里的实际清单一致', () => {
    // 读 EP 源码里所有「type:Boolean, default:true」的项，逐个断言本组件也补了。
    // 这样 EP 将来新增同类 prop 时，本判据会红并点名，而不是让新 prop 静默降级。
    const defaultsPath = resolve(
      VUE_ROOT,
      'node_modules',
      'element-plus',
      'es',
      'components',
      'table',
      'src',
      'table',
      'defaults.mjs'
    )
    const epSrc = readFileSync(defaultsPath, 'utf8')
    const epTrueDefaults = [...epSrc.matchAll(/(\w+):\s*\{\s*type:\s*Boolean,\s*default:\s*true\s*\}/g)].map(
      (m) => m[1]
    )
    expect(
      epTrueDefaults.length,
      '没从 EP 产物里解析到任何 default:true 的布尔 prop —— 采集面失效，判据不可信'
    ).toBeGreaterThan(0)
    for (const key of epTrueDefaults) {
      expect(
        new RegExp(`\\b${key}:\\s*true`).test(stepTableSrc),
        `EP 声明了 ${key}: default true，但包装层没补 —— 该 prop 在包装后会被降级成 false`
      ).toBe(true)
    }
  })
})

describe('b443 实例方法转发面必须覆盖 EP 公开 API 全集', () => {
  const stepTableSrc = readFileSync(STEP_TABLE_PATH, 'utf8')

  /**
   * 缺陷本体：包装层 `defineExpose` 只转了 12 个方法，EP 实际公开 17 个。
   * `getSelectionRows` / `getHalfSelectionRows` / `updateKeyChildren` 三个公开 API
   * 没被转发——页面按 EP 文档调用时拿到 `undefined`，抛 `TypeError` 或静默失效，
   * 且**类型上完全合法**（页面 `ref<TableInstance>` 是断言出来的）。
   *
   * 为什么既有判据没红：①–⑤ 与 b442 那组都只观测 resolver/样式/事件/props 值，
   * **没有一条观测过 defineExpose 的方法面**。这与 b442「判据的采集面与实际实现
   * 脱节」是同一个根因：锁的是它自己写下的那几个名字，不是 EP 的真实契约。
   *
   * 采集面 = EP 产物 `table.vue.d.ts` 的 `expose:` 块里形如 `name: (` 的顶层方法。
   * 剔掉模板内部绑定（onScroll/onSelect/handleHeaderFooterMousewheel/handleMouseLeave/
   * setDragVisible）与 Vue 自带的 `default`（`__VLS_export` 泛型默认），其余逐个断言。
   */
  const EP_TABLE_DTS = resolve(
    VUE_ROOT,
    'node_modules',
    'element-plus',
    'es',
    'components',
    'table',
    'src',
    'table.vue.d.ts'
  )

  /** EP 模板内部绑定/非页面 API —— 不属于"页面可能调用"的公开面。 */
  const NOT_PAGE_API = new Set([
    'onScroll',
    'onSelect',
    'handleHeaderFooterMousewheel',
    'handleMouseLeave',
    'setDragVisible'
  ])

  /**
   * 从 EP 类型的 `expose:` 块里取顶层方法名。
   *
   * ⚠ 采集面必须**限定在 expose 块内**（b443 实测）：整份 d.ts 里同样有 4 空格缩进的
   * `default?: (props) => any` / `empty?` / `append?`——它们是 `slots` 的成员，
   * 不是实例方法。按缩进全局匹配会跨出块边界，把两个插槽名当成"漏转发的方法"，
   * 判据在**正确实现上误报**（这类假阳性本仓已多次踩过：b441 的 113 词条、
   * b442 的路由差集，根因都是采集面没闭合）。
   */
  function exposedMethodNames(dts: string): string[] {
    const start = dts.indexOf('  expose: (')
    if (start < 0) return []
    // expose 块以 `  }>) => void;` 收尾（EP SFC 的 expose 回调签名尾部），
    // 之后紧跟 `  attrs: any;` / `  slots: { … }`——那里才有 default/empty/append。
    const end = dts.indexOf('\n  }>) => void;', start)
    const block = end > start ? dts.slice(start, end) : dts.slice(start)
    return [...new Set([...block.matchAll(/^ {4}([a-zA-Z]+)\??:\s*[(<]/gm)].map((m) => m[1]))].filter(
      (n) => !NOT_PAGE_API.has(n)
    )
  }

  it('⑥ EP 产物里解析到的公开方法全部已转发（EP 升级新增时此处红并点名）', () => {
    let dts: string
    try {
      dts = readFileSync(EP_TABLE_DTS, 'utf8')
    } catch {
      throw new Error(
        'EP 表格类型产物（es/components/table/src/table.vue.d.ts）不存在——EP 升级后已重排。' +
          '请在新版本里找 expose 块，同步更新 StepTable 的 defineExpose 与本锁路径'
      )
    }
    const methods = exposedMethodNames(dts)
    // 采集面自检：解析不到就说明正则/块边界已失效，判据不可信（否则下面的 for 空转即"全绿"）
    expect(
      methods.length,
      '没从 EP 产物 expose 块里解析到任何公开方法 —— 采集面失效，本判据不可信（不是"全部已转发"）'
    ).toBeGreaterThan(8)
    // 反向控制组：插槽名绝不能被当方法（否则块边界又跑出去了）
    expect(methods, '插槽名 empty/append 被当成了实例方法 —— expose 块边界失效').not.toContain('empty')
    expect(methods, '插槽名 empty/append 被当成了实例方法 —— expose 块边界失效').not.toContain('append')
    const missing = methods.filter((name) => !new RegExp(`\\b${name}:`).test(stepTableSrc))
    expect(
      missing,
      `包装层没有转发 EP 公开方法：${missing.join(', ')}。页面按 EP 文档调用会拿到 undefined` +
        `（类型上仍合法，因为 ref<TableInstance> 是断言），调用点抛 TypeError 或静默失效`
    ).toEqual([])
  })

  it('⑥b 带参转发不得用「先取方法引用再调用」的写法（null 时抛 TypeError）', () => {
    // 反例（b443 实证）：`(inner()?.sort as F)(...a)` —— inner() 为 null 时
    // 可选链产出 undefined，随后 `undefined(...a)` 抛
    // `TypeError: (intermediate value) is not a function`。
    // 正例：`inner()?.sort(...)`（可选调用）或经 forward() helper。
    //
    // ⚠ 观测对象必须是**生产代码**：本文件若把反例原文写进注释，正则会把注释也当命中
    // （判据自吞，b439 踩过一次）。故先剥掉注释块再扫。
    const prodOnly = stepTableSrc
      .replace(/\/\*[\s\S]*?\*\//g, '') // 块注释
      .replace(/^[ \t]*\/\/.*$/gm, '') // 行注释
    // 观测语义：`inner()?.方法名` 后面**不是直接 `(`** 而是先出现类型断言 `as`，
    // 就说明走的是「先取方法引用再调用」形态。
    //
    // ⚠ 只锚到 `as` 为止，不试图用正则配平断言里的括号：断言体形如
    // `(...p: unknown[]) => void` 自带括号（b443 变异验证实测：写成
    // `[^)\n]*\)` 会在断言体的第一个 `)` 处停住，随后对不上调用括号 ⇒
    // 把缺陷改回去判据仍绿）。判据只需回答"是不是先取引用"，答案是它后面跟着 `as`。
    const badPattern = /(?:inner\(\)|tableRef\.value)\s*\?\.[a-zA-Z]+\s+as\b/g
    const hits = [...prodOnly.matchAll(badPattern)].map((m) => m[0].trim())
    expect(
      hits,
      'defineExpose 里出现「(inner()?.m as F)(...args)」形态：inner() 为 null 时抛 TypeError，' +
        '与其余方法的 no-op 语义分裂。改用 forward() 或 `inner()?.m(...)` 可选调用'
    ).toEqual([])
  })

  it('⑥c forward() 的 null 安全性（纯逻辑，不加载 EP）', () => {
    // 从产物源码里抠出 forward 实现做语义验证：不真挂载组件（EP css 导入会让
    // vitest worker 超时，与 ⑤ 同因），直接复刻同一写法验证"null 时为 no-op"。
    const m = stepTableSrc.match(/function forward<K[^{]*\{([\s\S]*?)\n\}/)
    expect(m, 'forward() 实现找不到 —— 判据无法观测转发语义').toBeTruthy()
    const body = m![1]
    // 关键语义必须在场：先取方法、判 typeof function、再 apply（而不是裸调用）
    expect(body, "forward() 必须先判 `typeof fn === 'function'` 再调用，否则 null 时抛错").toMatch(
      /typeof\s+fn\s*===\s*'function'/
    )
    expect(body, 'forward() 不得用裸调用 `fn(...args)`（null 判据之外的守卫必须靠 apply）').toMatch(/\.apply\(/)
  })
})

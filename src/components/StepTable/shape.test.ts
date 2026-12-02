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
    expect(
      /<el-table[\s>]/.test(stepTableSrc),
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

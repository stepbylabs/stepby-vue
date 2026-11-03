/**
 * 表单构建器（tool/build）动态配置值 ↔ Element Plus 控件值域的**唯一一处**归一实现。
 *
 * 两件事都在这里：`asNumber` / `asString` / `asBoolean` / `asArray` 管**读**（把存档值收成
 * 控件能显示的形状），`assignSwitch` / `assignDomain` 管**写**（把控件载荷收成配置项的域）。
 * 读写必须同处：分成两份实现，两侧各自的严格度必然漂（AGENTS 前言那条「同一句纪律写几遍，
 * 就有几个严格度」）。
 *
 * ## 为什么需要
 *
 * `activeData` / `formConf` 是「配置表决定形状」的对象（`utils/generator/config.js` 按组件类型
 * 给出各键），类型层只能收成带索引签名的 `unknown`（见 `./types.ts`）。把它们直接绑进 EP 控件
 * 会报 `TS2322: unknown 不能赋给 <控件值域>`；在模板里写 `x as number | undefined`
 * 又会被 `vue/no-deprecated-filter` 当成 Vue 2 的管道过滤器（实测报 error），并且是**断言**——
 * 它只告诉编译器"相信我"，不告诉运行期"这不是数字时怎么办"。
 *
 * ## 为什么读写必须共用同一对
 *
 * 本仓原写法是 `$event ? $event : undefined`：`0` 被折成 `undefined`。对「最少勾选 0 项」这类
 * 真有意义的 0，用户填的是 0、存进去的是"未设置"，生成的校验配置与屏幕上写的不一致。
 * 归一函数把这条判断收在一处，读侧与写侧因此不可能各写一套（同一句纪律写两遍就有两个严格度）。
 */

/** 「未设置」四种写法（`undefined` / `null` / 空串 / 非数字串）→ `undefined`；**`0` 原样保留** */
export function asNumber(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (trimmed === '') return undefined
    const parsed = Number(trimmed)
    return Number.isFinite(parsed) ? parsed : undefined
  }
  // 布尔、数组、对象**都不是数字**：`Number(true) === 1`、`Number([]) === 0`、`Number([7]) === 7`
  // 这三条隐式转换会把一个形状错的值洗成一个看起来合法的数（与前端归一规范里
  // 「IEEE754 把超长数字串折成 1.11e+99」同族——静默转换出来的"合法值"比拒绝更坏）。
  return undefined
}

/** 只有"本来就是文本或数字"的值才允许显示进文本框；数字 `0` 是合法文本，不得吞成空 */
export function asString(value: unknown): string | undefined {
  if (typeof value === 'string') return value
  // `undefined` / `null` 是「未设置」；布尔与对象各有自己的控件（见 `asBoolean` / `asArray`），
  // 给它们一个字面量等于把"形状不对"显示成"有值"——`String({})` 就是 `[object Object]`。
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : undefined
  return undefined
}

/** 开关类控件：只认 `true` / `false` 两个真值，其它一律「未设置」而不是"非空即真" */
export function asBoolean(value: unknown): boolean | undefined {
  return value === true || value === false ? value : undefined
}

/** 多选/级联类控件的数组值：非数组一律按「未设置」，不做 `[value]` 那种凭空包装 */
export function asArray(value: unknown): unknown[] | undefined {
  return Array.isArray(value) ? value : undefined
}

/** 可写入的配置槽（`BuildNodeData` 与 `BuildFormConf` 都带 `[key: string]: unknown`） */
type ConfigHolder = Record<string, unknown>

/**
 * 「开关控件的载荷 → 布尔存档值」的唯一写入出口。
 *
 * `el-switch` 声明的载荷是 `boolean | string | number`——因为它支持 active-value / inactive-value
 * 覆写；而构建器里的开关**一处都没有覆写**，真实载荷恒是布尔。用 `v-model` 就等于允许把
 * 字符串或数字写进一个语义只有真/假的键，生成器随后会把它原样拼进 `:disabled="…"`。
 * 这里改成「确实是布尔才写」：域外的载荷**不动原值**，而不是折成 `false`
 * （折成 false 会把"这次没读懂"显示成"用户关了它"，与 `Number(null) === 0` 同族）。
 */
export function assignSwitch(target: ConfigHolder, key: string, value: unknown): void {
  const bool = asBoolean(value)
  if (bool !== undefined) target[key] = bool
}

/**
 * 「单选组控件的载荷 → 档位存档值」的唯一写入出口；档位集合由调用方给出。
 *
 * 档位一律取自 `./types.ts` 的 `*_OPTIONS`（那几个联合类型正是由这些数组派生的），
 * 于是「类型」与「判定」同源，不会出现两份各自演化的严格度。
 * 为什么必须判：EP 对认不到的 `size` / `align` / `list-type` 值不报错，只是不加对应类名——
 * 「面板上选了、生成的代码里却没生效」正是本仓反复立案的假功能形状。
 */
export function assignDomain(target: ConfigHolder, key: string, value: unknown, options: readonly unknown[]): void {
  if (options.includes(value)) target[key] = value
}

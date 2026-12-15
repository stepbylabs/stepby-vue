// 处理主题样式
/** 出厂主色：存档缺省与「清空色板」的回落共用这一个值（单一事实源）。 */
export const DEFAULT_PRIMARY_COLOR = '#409EFF'

/**
 * 色板取值归一：Element Plus 色板自带「清空」，emit 的是 `null` —— null 不是颜色。
 * 原样写进 store 会让 `hexToRgb` 对 "null" 求值、算出 NaN 色阶（主色系整片损坏），
 * 存档里还会留下 null。清空语义定为「回到出厂主色」：宁可按默认配色，也不把界面
 * 留在坏色阶上（fail-safe）。
 *
 * 同一条 fail-safe 也管**格式**：store 的初值来自 localStorage（用户可改的外部输入），
 * 而 `hexToRgb` 对非 6 位 hex 一律算出 NaN —— 一处脏存档会让全站按钮/链接颜色整片失效，
 * 界面上却只显示那个怪串（与 b150 对 `sideTheme` 做值域校验同一取向：存档值必须过值域）。
 * 合法形态只有 `#rrggbb`；3 位简写按 CSS 语义展开（兼容手改存档），其余一律回落默认。
 */
const HEX6 = /^#[0-9a-fA-F]{6}$/
const HEX3 = /^#[0-9a-fA-F]{3}$/

export function normalizeThemeColor(value: string | null | undefined): string {
  if (!value) return DEFAULT_PRIMARY_COLOR
  const v = value.trim()
  if (HEX6.test(v)) return v
  if (HEX3.test(v)) return `#${[...v.slice(1)].map((c) => c + c).join('')}`
  return DEFAULT_PRIMARY_COLOR
}

export function handleThemeStyle(theme: string): void {
  // b510：无 document 环境（SSR/预渲染/非浏览器宿主）直接返回。原实现的暗色判据
  // 已经做了 typeof 守卫、紧接着却裸读 document.documentElement —— 守卫只挡了半句。
  if (typeof document === 'undefined' || !document.documentElement) return
  // b475：本函数是"把主题色铺到 CSS 变量"的**最后一道出口**，必须自己对入参设防。
  // 各 store 入口虽已走 `normalizeThemeColor`，但本函数是 public 导出（测试与未来
  // 调用点可直接传值）；`getLightColor` 对 3 位简写/脏串会按两位切分组出 NaN，
  // 于是 `--el-color-primary-light-*` 整族变成 `#NaNNaNNaN`。这里再归一一次成本为 0。
  const normalized = normalizeThemeColor(theme)
  const isDark = document.documentElement.classList.contains('dark')
  const primary = isDark ? softenPrimaryForDark(normalized) : normalized
  document.documentElement.style.setProperty('--el-color-primary', primary)
  for (let i = 1; i <= 9; i++) {
    document.documentElement.style.setProperty(`--el-color-primary-light-${i}`, `${getLightColor(primary, i / 10)}`)
  }
  for (let i = 1; i <= 9; i++) {
    document.documentElement.style.setProperty(`--el-color-primary-dark-${i}`, `${getDarkColor(primary, i / 10)}`)
  }
}

/** 混合两种十六进制颜色 */
function mixHexColors(fg: string, bg: string, t: number): string {
  const a = hexToRgb(String(fg).replace('#', ''))
  const b = hexToRgb(String(bg).replace('#', ''))
  const out = [0, 1, 2].map((i) => Math.round(a[i] * (1 - t) + b[i] * t))
  return rgbToHex(out[0], out[1], out[2])
}

/** 暗色模式下柔化主题色 */
function softenPrimaryForDark(theme: string): string {
  return mixHexColors(theme, '#2d3036', 0.34)
}

// hex 颜色转 rgb 颜色
function hexToRgb(str: string): number[] {
  str = str.replace('#', '')
  const hexs = str.match(/../g) || []
  for (let i = 0; i < 3; i++) {
    hexs[i] = String(parseInt(hexs[i], 16))
  }
  return hexs.map((h) => parseInt(h))
}

// rgb 颜色转 Hex 颜色
function rgbToHex(r: number, g: number, b: number): string {
  const hexs = [r.toString(16), g.toString(16), b.toString(16)]
  for (let i = 0; i < 3; i++) {
    if (hexs[i].length == 1) {
      hexs[i] = `0${hexs[i]}`
    }
  }
  return `#${hexs.join('')}`
}

// 变浅颜色值
function getLightColor(color: string, level: number): string {
  const rgb = hexToRgb(color)
  for (let i = 0; i < 3; i++) {
    rgb[i] = Math.floor((255 - rgb[i]) * level + rgb[i])
  }
  return rgbToHex(rgb[0], rgb[1], rgb[2])
}

// 变深颜色值
function getDarkColor(color: string, level: number): string {
  const rgb = hexToRgb(color)
  for (let i = 0; i < 3; i++) {
    rgb[i] = Math.floor(rgb[i] * (1 - level))
  }
  return rgbToHex(rgb[0], rgb[1], rgb[2])
}

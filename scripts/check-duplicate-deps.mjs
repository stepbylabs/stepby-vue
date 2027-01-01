#!/usr/bin/env node
/**
 * 重复依赖检测（R103-INF-MIN-008）
 *
 * 检查 stepby-vue/package.json 中的依赖声明是否存在“重复”：
 *   1) 同一依赖段内重复键——JSON 规范下后写覆盖前写，JSON.parse 会静默丢键，故需按原文扫描；
 *   2) 同一包同时出现在 dependencies / devDependencies / optionalDependencies / peerDependencies
 *      两个及以上段——属重复声明，会造成安装与升级语义歧义；
 *   3) pnpm-workspace.yaml 的 overrides 每条重写范围都必须带 major 上界（<X）——
 *      b380/b695 两次实证：无上界 `>=fix` 会跨 major 逃逸（vitest 被拉到 5.1.2、glob 跨到 13.0.7）；
 *      同时扫到的条目数必须 > 0，防止解析面塌陷时“零命中 = 通过”。
 *
 * 仅使用 Node 内置模块，不新增任何依赖（不修改依赖列表）。
 * 退出码：无问题 → 0；发现问题 → 1。
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

const SECTIONS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']

const here = dirname(fileURLToPath(import.meta.url))
const pkgPath = resolve(here, '..', 'package.json')
const raw = readFileSync(pkgPath, 'utf8')

// ---- 1) 段内重复键：按原文对每个依赖段做大括号配对切片后逐个扫描 ----
function sectionBodies(text) {
  const out = []
  for (const section of SECTIONS) {
    const re = new RegExp(`"${section}"\\s*:\\s*\\{`, 'g')
    let m
    while ((m = re.exec(text)) !== null) {
      let i = text.indexOf('{', m.index)
      const start = i
      let depth = 0
      for (; i < text.length; i++) {
        if (text[i] === '{') depth++
        else if (text[i] === '}') {
          depth--
          if (depth === 0) break
        }
      }
      out.push({ section, body: text.slice(start + 1, i) })
    }
  }
  return out
}

const duplicateKeys = []
for (const { section, body } of sectionBodies(raw)) {
  const seen = new Map()
  const re = /"([^"\\]+)"\s*:/g
  let m
  while ((m = re.exec(body)) !== null) {
    seen.set(m[1], (seen.get(m[1]) ?? 0) + 1)
  }
  for (const [key, count] of seen) {
    if (count > 1) duplicateKeys.push(`${section}.${key}（出现 ${count} 次）`)
  }
}

// ---- 2) 跨段重复包名 ----
const pkg = JSON.parse(raw)
const declaredIn = new Map() // name -> section[]
for (const section of SECTIONS) {
  const deps = pkg[section]
  if (!deps || typeof deps !== 'object') continue
  for (const name of Object.keys(deps)) {
    if (!declaredIn.has(name)) declaredIn.set(name, [])
    declaredIn.get(name).push(section)
  }
}
const crossSection = [...declaredIn.entries()]
  .filter(([, secs]) => secs.length > 1)
  .map(([name, secs]) => `${name} → ${secs.join(' + ')}`)

// ---- 3) pnpm-workspace.yaml overrides 上界 ----
const workspacePath = resolve(here, '..', 'pnpm-workspace.yaml')
const workspaceRaw = readFileSync(workspacePath, 'utf8')
const overrideMissingUpper = []
const overrideParseErrors = []
let overrideCount = 0
let inOverrides = false
for (const line of workspaceRaw.split(/\r?\n/)) {
  if (/^overrides:\s*(?:#.*)?$/.test(line)) {
    inOverrides = true
    continue
  }
  if (!inOverrides) continue
  if (/^\S/.test(line) && line.trim() !== '' && !line.trim().startsWith('#')) break
  const trimmed = line.trim()
  if (!trimmed || trimmed.startsWith('#')) continue
  const m = trimmed.match(/^(['"]?)([^'":\s]+)\1:\s*(['"]?)([^'"#]+?)\3\s*(?:#.*)?$/)
  if (!m) {
    overrideParseErrors.push(trimmed)
    continue
  }
  overrideCount++
  const range = m[4].trim()
  if (!range.includes('<')) overrideMissingUpper.push(`${m[2]} → ${range}`)
}
if (!inOverrides) overrideParseErrors.push('未找到 overrides: 顶层段')
if (inOverrides && overrideCount === 0 && overrideParseErrors.length === 0) {
  overrideParseErrors.push('overrides 段未解析到任何条目（解析面塌陷）')
}

// ---- 汇总 ----
const problems = []
if (duplicateKeys.length) problems.push(['同一依赖段内重复键', duplicateKeys])
if (crossSection.length) problems.push(['同一依赖跨段重复声明', crossSection])
if (overrideParseErrors.length) problems.push(['pnpm-workspace.yaml overrides 解析失败', overrideParseErrors])
if (overrideMissingUpper.length) problems.push(['pnpm overrides 存在无上界范围', overrideMissingUpper])

if (problems.length === 0) {
  // 用 stdout 直写而非 console.log：本仓 eslint 仅放行 console.warn/error（no-console），
  // 而这是 CLI 正常输出，不应触发告警也不应被降级成 stderr。
  process.stdout.write(
    `未发现重复依赖（共 ${declaredIn.size} 个依赖声明，dependencies/devDependencies/peer/optional 四段互不重叠）；pnpm overrides ${overrideCount} 条均带 major 上界。\n`
  )
  process.exit(0)
}

console.error('发现依赖声明/overrides 问题：')
for (const [title, items] of problems) {
  console.error(`  [${title}]`)
  for (const item of items) console.error(`    - ${item}`)
}
process.exit(1)

/**
 * 静态守卫：flow_definition.is_latest 跨端契约（b313 AK-01）。
 *
 * ## 立的案
 *
 * 后端 `entity/flow_definition.rs` 的 is_latest 是 String（'1'=每 code 最新已发布版、
 * '0'=历史草稿），集成测试 assert `v["data"]["isLatest"].as_str() == Some("0")`。
 * 但前端手写 `api/flow.ts::FlowDefinition.isLatest` 声成 boolean ⇒
 * `v-if="row.isLatest"` 对字符串 "0" 为真——所有历史草稿都显示"最新版"绿色标签、
 * 发布按钮挂到旧版本上，`sameCode.find(r => r.isLatest)` 还会取到历史行做版本对比基准。
 * 生成类型 types/api/generated/FlowDefinition.ts 一直是正确 string，两份类型副本漂移。
 *
 * ## 判据（三源对账，缺一即红）
 *
 * ① 后端权威形状：entity 声明 is_latest 为 String（读源码，防"后端哪天改了"而守卫没跟上）；
 * ② 前端手写类型：api/flow.ts 的 FlowDefinition.isLatest 必须 string；
 * ③ 消费端：designer/index.vue 不得有裸 `v-if="row.isLatest"` / `find(r => r.isLatest)`，
 *    必须严格 `=== '1'`。
 *
 * 合成双向：合规文本不误报，三种坏形状逐条点名；站点消失响亮失败（fail-closed）。
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const HERE = dirname(fileURLToPath(import.meta.url))
const VUE_ROOT = resolve(HERE, '..', '..', '..', '..')
const FLOW_TS = resolve(VUE_ROOT, 'src', 'api', 'flow.ts')
const DESIGNER = resolve(HERE, 'index.vue')
const ENTITY_RS = resolve(VUE_ROOT, '..', 'stepby-axum', 'src', 'entity', 'flow_definition.rs')

/** 后端形状：从 entity 源码取 is_latest 字段类型；取不到返回 null（响亮失败） */
export function backendIsLatestType(entitySrc: string): string | null {
  const m = entitySrc.match(/\bis_latest\s*:\s*([A-Za-z0-9_<>]+)/)
  return m ? m[1] : null
}

/** 前端类型：从 FlowDefinition 接口块取 isLatest 声明类型 */
export function frontendIsLatestType(flowTs: string): string | null {
  const iface = flowTs.match(/export interface FlowDefinition\s*\{([\s\S]*?)\n\}/)
  if (!iface) return null
  const m = iface[1].match(/\bisLatest\s*:\s*([A-Za-z0-9_<>]+)/)
  return m ? m[1] : null
}

/** 消费端违规：裸 truthy 判定（无 === '1' / !== '1' 紧随） */
export function bareTruthySites(designerSrc: string): string[] {
  const out: string[] = []
  const lines = designerSrc.split('\n')
  lines.forEach((line, i) => {
    if (!line.includes('isLatest')) return
    // 注释行不算
    if (line.trimStart().startsWith('*') || line.trimStart().startsWith('//')) return
    // 含严格比较的行合规
    if (/isLatest\s*(?:===|!==)\s*['"]1['"]/.test(line)) return
    // 含 isLatest 却既非严格比较也非纯类型标注 ⇒ 疑似裸 truthy
    if (/v-if|find\s*\(|\?\s*isLatest|if\s*\(/.test(line)) {
      out.push(`${i + 1}: ${line.trim()}`)
    }
  })
  return out
}

describe('flow_definition.is_latest 跨端契约（b313 AK-01）', () => {
  it('真实树：后端 String / 前端 string / 消费端无裸 truthy', () => {
    const entity = readFileSync(ENTITY_RS, 'utf8')
    const flow = readFileSync(FLOW_TS, 'utf8')
    const designer = readFileSync(DESIGNER, 'utf8')

    const be = backendIsLatestType(entity)
    const fe = frontendIsLatestType(flow)
    expect(be, '后端 entity 找不到 is_latest 字段（承诺源消失）').not.toBeNull()
    expect(fe, '前端 FlowDefinition 找不到 isLatest 字段（承诺源消失）').not.toBeNull()
    expect(be).toBe('String')
    expect(fe, '前端类型必须与后端 String 对齐（string），否则 "0" 被当真值').toBe('string')
    expect(bareTruthySites(designer), 'designer 有裸 isLatest truthy 判定，"0" 会被当最新版').toEqual([])
  })

  it('合成双向：合规不误报，三种坏形状逐条点名', () => {
    // 正控
    expect(
      bareTruthySites(`<el-tag v-if="row.isLatest === '1'">\nconst l = rows.find(r => r.isLatest === '1')`)
    ).toEqual([])
    // 反控① 裸 v-if
    expect(bareTruthySites(`<el-tag v-if="row.isLatest">`).length).toBe(1)
    // 反控② find 裸 truthy
    expect(bareTruthySites(`const l = sameCode.find(r => r.isLatest)`).length).toBe(1)
    // 反控③ 类型声明 boolean
    expect(frontendIsLatestType(`export interface FlowDefinition {\n isLatest: boolean\n}`)).toBe('boolean')
    // 源消失 fail-closed
    expect(backendIsLatestType('pub struct X {}')).toBeNull()
    expect(frontendIsLatestType('export interface Other {}')).toBeNull()
  })

  it('b564：新建草稿有发布入口，且版本对比按租户隔离同编码', () => {
    const designer = readFileSync(DESIGNER, 'utf8')
    expect(designer, '发布按钮必须走可发布判定，不能只认 isLatest===1').toContain(
      'v-if="isPublishable(row as FlowDefinition)"'
    )
    expect(designer).toContain('function isPublishable(row: FlowDefinition): boolean')
    expect(designer, '新建草稿 status=0/isLatest=0 必须能发布').toContain("if (row.status !== '0') return false")
    expect(designer, '同租户同编码已有 latest 时隐藏旧草稿发布').toContain(
      "r.tenantId === row.tenantId && r.flowCode === row.flowCode && r.isLatest === '1'"
    )
    const diffAt = designer.indexOf('async function openDiff(')
    const diffBody = designer.slice(diffAt, diffAt + 900)
    expect(diffBody, '版本对比的同 code 过滤必须带 tenantId').toContain('r.tenantId === row.tenantId')
  })
})

/**
 * 静态守卫：数据规则**编辑**必须走独立的 PUT 端点（b239）。
 *
 * ## 立的案
 *
 * 新增与编辑原先共用 `POST /system/dataRule`（后端 upsert）。后端路由权限表对
 * `POST /system/dataRule` 只认 `system:dataRule:add`，而前端「编辑」按钮按
 * `system:dataRule:edit` 显示 ⇒ "有 edit 无 add" 的角色**看得见按钮、点了必 403**，
 * 正是 AGENTS 里点名的"假入口"（菜单可见但请求被拒）。
 *
 * 修法：后端补 `PUT /system/dataRule/{id}` 并映射 `system:dataRule:edit`；
 * 前端按 `ruleId` 是否存在分流。本守卫钉住前端这一半——后端那一半由
 * `PERM_ROUTE_TABLE` 的契约测试与该端点的功能测试覆盖。
 *
 * ## 为什么不用 `maskVueScript`
 *
 * 那个工具会把**字符串内容**抹空（`'put'` → `'  '`），而本判据要看的正是字符串里的
 * 方法与 URL 形态。改用"原文 + 去行注释"视图：注释仍被排除（不得靠注释洗绿），
 * 字符串保留。同类取舍见 `blobDownload.guard.test.ts` 对 mask 的说明。
 *
 * ## 判据
 *
 * 定位 `submitRule` 函数体 → 要求三件事同时成立：
 * ① 存在 `isEdit` 身份判定（`form.ruleId != null`）；
 * ② 方法按身份分流——**两种载体都认**：`method: isEdit ? 'put' : 'post'`（b239 三元），
 *    或 `if (isEdit) { … 'put' … } else { … 'post' … }`（b241 显式双分支）。
 *    b241 把三元拆成两条 `request({url: 字面量})`，是因为 link-audit 只认字面量路径，
 *    三元让本页成为"url 表达式无法静态判定"的审计面破洞、新 PUT 端点在链路面上隐身。
 *    判据必须**载体无关**——钉"按身份分流"这件事本身，不钉某一种写法（同 addEdgeReset 的教训）。
 * ③ 编辑时的 URL 带路径 id（`/system/dataRule/${form.ruleId}`）。
 * 任一条缺失即点名；`submitRule` 整体消失也要响亮失败（承诺站点消失 ≠ 通过）。
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { functionBody } from '@/utils/listPageSurface'

const DATA_RULE = resolve(dirname(fileURLToPath(import.meta.url)), 'index.vue')

/** 去掉行注释（保留字符串）：判据不得被注释里的"看起来对的代码"满足 */
export function stripLineComments(src: string): string {
  return src
    .split('\n')
    .map((line) => {
      const i = line.indexOf('//')
      return i >= 0 ? line.slice(0, i) : line
    })
    .join('\n')
}

/** 纯函数：单份 submitRule 函数体的端点分流违规清单（真实树与合成夹具共用） */
export function auditSubmitEndpoint(body: string | null): string[] {
  if (body === null) return ['找不到 submitRule 函数体（承诺站点消失，本轮不作数）']
  const out: string[] = []
  if (!/form\.ruleId\s*!=\s*null/.test(body)) {
    out.push('缺少编辑身份判定 form.ruleId != null')
  }
  // 载体①：三元 method；载体②：显式 if(isEdit){put}else{post} 两条请求。
  const ternary = /method\s*:\s*isEdit\s*\?\s*'put'\s*:\s*'post'/.test(body)
  const branched =
    /if\s*\(\s*isEdit\s*\)\s*\{/.test(body) && /'put'/.test(body) && /\belse\s*\{/.test(body) && /'post'/.test(body)
  if (!ternary && !branched) {
    out.push('方法未按身份分流（应为 method 三元或 if(isEdit){put}else{post} 显式双分支）')
  }
  if (!/\/system\/dataRule\/\$\{\s*form\.ruleId\s*\}/.test(body)) {
    out.push('编辑 URL 未带路径 id（应为 `/system/dataRule/${form.ruleId}`）')
  }
  return out
}

const view = (src: string): string | null => {
  const body = functionBody(src, 'submitRule')
  return body === null ? null : stripLineComments(body)
}

describe('数据规则编辑端点分流（b239）', () => {
  const raw = readFileSync(DATA_RULE, 'utf8')

  it('① 真实树：submitRule 按身份分流到 PUT/POST', () => {
    expect(auditSubmitEndpoint(view(raw))).toEqual([])
  })

  it('② 合成双向：合规不误报，三种坏形状逐条点名，站点消失响亮失败', () => {
    const sfc = (url: string, method: string) =>
      `<script setup lang="ts">
async function submitRule() {
  const isEdit = form.ruleId != null
  await request({
    url: ${url},
    method: ${method},
    data: { ruleId: form.ruleId }
  })
}
</script>`
    // 合规：分流 + 路径 id
    expect(
      auditSubmitEndpoint(
        view(sfc("isEdit ? `/system/dataRule/${form.ruleId}` : '/system/dataRule'", "isEdit ? 'put' : 'post'"))
      )
    ).toEqual([])
    // b241 载体②：显式双分支 + 字面量 URL 同样合规（link-audit 可见形态）
    const explicit = `<script setup lang="ts">
async function submitRule() {
  const isEdit = form.ruleId != null
  const payload = { ruleId: form.ruleId }
  if (isEdit) {
    await request({ url: \`/system/dataRule/\${form.ruleId}\`, method: 'put', data: payload })
  } else {
    await request({ url: '/system/dataRule', method: 'post', data: payload })
  }
}
</script>`
    expect(auditSubmitEndpoint(view(explicit))).toEqual([])
    // 坏 ①：固定 POST（缺陷原形态）
    const badPost = auditSubmitEndpoint(view(sfc("'/system/dataRule'", "'post'"))).join()
    expect(badPost).toContain('方法未按身份分流')
    // 坏 ②：URL 不带路径 id
    expect(badPost).toContain('编辑 URL 未带路径 id')
    // 坏 ③：连身份判定都没了
    const badNoFlag = auditSubmitEndpoint(
      view(`<script setup lang="ts">
async function submitRule() {
  await request({ url: '/system/dataRule', method: 'post' })
}
</script>`)
    ).join()
    expect(badNoFlag).toContain('缺少编辑身份判定')
    // 把正确写法塞进注释：不得因此通过（去注释视图生效）
    const commented = auditSubmitEndpoint(
      view(`<script setup lang="ts">
async function submitRule() {
  // method: isEdit ? 'put' : 'post'  url: \`/system/dataRule/\${form.ruleId}\`
  await request({ url: '/system/dataRule', method: 'post' })
}
</script>`)
    ).join()
    expect(commented).toContain('方法未按身份分流')
    // 坏 ④：显式 if 存在但两分支都发 post —— 载体② 也不得被 if 的形状本身洗绿
    const bothPost = `<script setup lang="ts">
async function submitRule() {
  const isEdit = form.ruleId != null
  if (isEdit) {
    await request({ url: \`/system/dataRule/\${form.ruleId}\`, method: 'post' })
  } else {
    await request({ url: '/system/dataRule', method: 'post' })
  }
}
</script>`
    expect(auditSubmitEndpoint(view(bothPost)).join()).toContain('方法未按身份分流')
    // 站点消失：必须响亮失败而不是静默通过
    expect(auditSubmitEndpoint(null).join()).toContain('承诺站点消失')
  })
})

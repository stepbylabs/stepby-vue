/**
 * 静态守卫：回调式 `formRef.validate((valid) => { … })` 提交必须带**同步防重入闸**（b179）。
 *
 * ## 立的案
 *
 * `busyGateOrder.guard.test.ts` 只认语法上的 `await` 关键字（其判据是
 * `/\bawait\b/.test(script.slice(r.start, at))`），因此**回调式异步边界**结构上在面外：
 *
 * ```ts
 * function submitForm() {
 *   formRef.value?.validate((valid) => {
 *     if (valid) {
 *       submitLoading.value = true   // ← 占闸在异步回调里
 *       save(form.value)             // ← 两次点击都还没占闸 ⇒ 双投
 *     }
 *   })
 * }
 * ```
 *
 * `validate` 的回调可能延迟执行（异步校验器 / 主线程繁忙 / 回车连击），此时按钮的
 * `:loading="submitLoading"` 仍是 false，挡不住第二次进入。这与 `login.vue` 早已认定的
 * 缺陷同形（那里首行有 `if (loading.value) return`），但 b179 之前其余 10 个同类页面都没有。
 *
 * ## 判据形状
 *
 * 1. 面：每个 `.vue` 里的 `*.validate((valid` 回调，取其**外层函数体**（`function NAME …`）；
 * 2. 闸名：回调体内 `IDENT.value = true` 的写入（占闸点）派生出闸变量名；
 * 3. 违规 ⇔ 外层函数体在 `validate(` 调用点**之前**没有 `if (IDENT.value) return` 形态的同步闸。
 *
 * 反脆弱：不硬编码页面清单 / 闸变量名（都由源码派生）；合规形态（占闸本就在 validate 之前、
 * 或已有同步闸）不得判红；`login.vue` 作为正控必须在册且合规。
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { maskVueSource } from '@/utils/listPageSurface'
import { scanFunctionRanges } from '@/utils/e2eSuiteScanKit'

const VUE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const SRC_DIR = resolve(VUE_ROOT, 'src')
// b184：回调可带 `async` 前缀（`validate(async (valid) => …`）——旧式 `\(valid` 漏采，
// passkeys.vue 的 handleAdd 正是这个形状，让"回调内占闸、回调前无闸"的双投缺陷藏在面外
// （守卫恒绿的假绿）。`\s*async\s*` 覆盖 `async(valid` / `async (valid` 两种排版。
const VALIDATE_RE = /\.validate\(\s*(?:async\s*)?\(\s*valid\b/g

function collectVue(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const abs = resolve(dir, name)
    if (statSync(abs).isDirectory()) {
      if (name === 'types' || name === 'node_modules') continue
      collectVue(abs, out)
    } else if (name.endsWith('.vue')) out.push(abs)
  }
  return out
}

export interface SubmitGuardFinding {
  file: string
  fn: string
  gate: string
}

/** 模板里"用户看得见的闸"：`:loading="IDENT"` / `:disabled="IDENT"` / `v-loading="IDENT"` 的裸标识符。 */
const GATE_ATTR_RE = /(?:^|\s):(?:loading|disabled)="([A-Za-z_$][\w$]*)"/g
const V_LOADING_RE = /\bv-loading="([A-Za-z_$][\w$]*)"/g

/**
 * 判定一份 Vue 源码里所有"回调式 validate 提交缺同步闸"的点。
 *
 * 闸名来自**模板**而非回调里的任意 `X.value = true`：后者会把 `totpRequired` / `revealVisible`
 * 这类 UI 状态开关误当闸（b179 首版自证踩过——那不是占闸，是显示另一个弹层）。模板绑定才是
 * "用户看得见、按钮能挡的那个闸"，与 busyGateOrder 守卫同一口径。
 */
export function auditCallbackValidateGates(raw: string, rel: string): SubmitGuardFinding[] {
  const script = maskVueSource(raw)
  const template = raw.slice(0, raw.indexOf('<script')) // 模板区（闸位绑定所在）
  const gateNames = new Set<string>()
  for (const re of [GATE_ATTR_RE, V_LOADING_RE]) {
    re.lastIndex = 0
    for (const m of template.matchAll(re)) gateNames.add(m[1])
  }
  if (gateNames.size === 0) return []
  const ranges = scanFunctionRanges(script)
  const out: SubmitGuardFinding[] = []
  for (const m of script.matchAll(VALIDATE_RE)) {
    const at = m.index ?? 0
    const outer = ranges.filter((r) => at >= r.start && at < r.end).sort((a, b) => a.start - b.start)[0] // 最内层含该调用的函数
    if (!outer) continue
    const before = script.slice(outer.start, at) // validate 之前的外层函数体
    const body = script.slice(outer.start, outer.end) // 整个函数体
    for (const g of gateNames) {
      // b188：闸的置位可以在 validate 之前（TreeNodeDialog/CodeTypeDialog 的首行
      // `submitLoading.value = true`），旧判据只查 after（回调段）⇒ 这类恒绿。改为查整个
      // 函数体：只要该函数确实占了这个闸就要求同步闸，不关心 =true 在 validate 哪一侧。
      if (!new RegExp(`\\b${g}\\.value\\s*=\\s*true\\b`).test(body)) continue
      // 同步闸：`if (g.value) return` —— 只要 validate 之前出现即合规
      const syncGate = new RegExp(`\\bif\\s*\\(\\s*${g}\\.value\\s*\\)[\\s\\S]{0,24}?\\breturn\\b`).test(before)
      if (!syncGate) {
        out.push({ file: rel, fn: outer.name ?? '<anonymous>', gate: g })
      }
    }
  }
  return out
}

describe('回调式 validate 提交必须有同步防重入闸（b179）', () => {
  it('合成双向：缺闸红、有闸绿、非闸状态开关不误报', () => {
    const tpl = '<el-button :loading="submitLoading">提交</el-button>\n'
    const bad =
      tpl +
      `
      <script setup>
      function submitForm() {
        formRef.value?.validate((valid: boolean) => {
          if (valid) {
            submitLoading.value = true
            save(form.value)
          }
        })
      }
      </script>
    `
    const good =
      tpl +
      `
      <script setup>
      function submitForm() {
        if (submitLoading.value) return
        formRef.value?.validate((valid: boolean) => {
          if (valid) {
            submitLoading.value = true
            save(form.value)
          }
        })
      }
      </script>
    `
    // 回调里另有一个 revealVisible=true（UI 状态开关，不是闸）不得把它当闸名
    const nonGate =
      tpl +
      `
      <script setup>
      function submitForm() {
        if (submitLoading.value) return
        formRef.value?.validate((valid: boolean) => {
          if (valid) {
            submitLoading.value = true
            revealVisible.value = true
            save(form.value)
          }
        })
      }
      </script>
    `
    expect(auditCallbackValidateGates(bad, '<bad>').map((f) => f.gate)).toEqual(['submitLoading'])
    expect(auditCallbackValidateGates(good, '<good>')).toEqual([])
    expect(auditCallbackValidateGates(nonGate, '<nonGate>')).toEqual([])
  })

  it('b188 合成双向：置位在 validate 之前也必须纳入判据（旧只查回调段恒绿）', () => {
    const tpl = '<el-button :loading="submitLoading">提交</el-button>\n'
    // TreeNodeDialog/CodeTypeDialog 的形状：submitLoading=true 在 validate 之前，回调内只有 false
    const badBefore =
      tpl +
      `
      <script setup>
      function handleConfirm() {
        submitLoading.value = true
        formRef.value?.validate((valid: boolean) => {
          if (!valid) { submitLoading.value = false; return }
          emit('confirm', { ...form })
          submitLoading.value = false
        })
      }
      </script>
    `
    const goodBefore = badBefore.replace(
      'function handleConfirm() {\n        submitLoading.value = true',
      'function handleConfirm() {\n        if (submitLoading.value) return\n        submitLoading.value = true'
    )
    expect(
      auditCallbackValidateGates(badBefore, '<badBefore>').map((f) => f.gate),
      '置位在 validate 前、无同步闸 ⇒ 必报'
    ).toEqual(['submitLoading'])
    expect(auditCallbackValidateGates(goodBefore, '<goodBefore>'), '加了同步闸 ⇒ 不报').toEqual([])
  })

  it('b184 合成双向：async 回调形态必须同样被抓（旧 \\(valid 正则漏采 passkeys 的假绿）', () => {
    const tpl = '<el-button :loading="submitLoading">提交</el-button>\n'
    // async 回调 + 回调内占闸 + 回调前无闸 ⇒ 必须判红（这就是 passkeys 修前的形状）
    const badAsync =
      tpl +
      `
      <script setup>
      function submitForm() {
        formRef.value?.validate(async (valid: boolean) => {
          if (valid) { submitLoading.value = true; await save(form.value) }
        })
      }
      </script>
    `
    // async 回调 + 回调前已有同步闸 ⇒ 不得误报（修后形状）
    const goodAsync =
      tpl +
      `
      <script setup>
      function submitForm() {
        if (submitLoading.value) return
        formRef.value?.validate(async (valid: boolean) => {
          if (valid) { submitLoading.value = true; await save(form.value) }
        })
      }
      </script>
    `
    expect(
      auditCallbackValidateGates(badAsync, '<badAsync>').map((f) => f.gate),
      'async 回调缺闸必须判红'
    ).toEqual(['submitLoading'])
    expect(auditCallbackValidateGates(goodAsync, '<goodAsync>'), 'async 回调有闸不得误报').toEqual([])
  })

  it('真实树：所有回调式 validate 提交都有同步闸', () => {
    const files = collectVue(SRC_DIR)
    expect(files.length).toBeGreaterThan(100) // 采集面自证：扫不全 ≠ 没缺口
    const findings = files.flatMap((f) =>
      auditCallbackValidateGates(readFileSync(f, 'utf8'), f.slice(VUE_ROOT.length + 1).replace(/\\/g, '/'))
    )
    expect(
      findings,
      `缺同步防重入闸的回调式提交：${findings.map((f) => `${f.file}#${f.fn}(${f.gate})`).join(', ')}`
    ).toEqual([])
  })

  it('正控在册：login.vue 的同步闸形状必须被本守卫看见', () => {
    const src = readFileSync(resolve(SRC_DIR, 'views/login.vue'), 'utf8')
    expect(VALIDATE_RE.test(src)).toBe(true)
    expect(auditCallbackValidateGates(src, 'views/login.vue')).toEqual([])
  })
})

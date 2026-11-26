/**
 * 全仓守卫：异步 catch 里不得重复弹通用失败 toast（b335）。
 *
 * ## 立案
 *
 * b324/b325/b331 建立"request 层失败已由 errorHub 弹 ElMessage，页面 catch 再弹
 * `msgError(t('common.failed'))` 就是同一次失败两条提示"的纪律，但 b331 的守卫只扫
 * notice-center 单文件。b335 横查发现两个逃逸副本：
 *   - `system/user/index.vue` 的 getConfigKey().catch（初始密码配置加载失败）
 *   - `components/ExcelImportDialog/index.vue` 的上传失败分支
 * 二者失败源都是 request（errorHub 已弹），重复的 msgError 是纯粹的第二条噪声。
 *
 * ## 判定口径
 *
 * 采集面 = src 目录下所有 .vue 的 script 段。判据 = catch 块体内出现任意
 * `msgError(...)` / `message.error(...)`——b344 收紧：旧版只认字面 `common.failed`，
 * 于是 `t('cache.tip.loadFailed')`、`t('gen.createTable.msg.createFail')` 这类
 * **同义不同键**的第二条提示全部逃逸（实测三处），守卫形同虚设。
 *
 * 合法例外（白名单逐条带理由，语料迁走即红）：只对**不经 request**的本地失败开放——
 *   - `views/tool/gen/editTable.vue`：本地表单校验 / clone 异常，无网络请求；
 *   - `components/CommandPalette/index.vue`：本地 command.action() 同步异常；
 *   - `components/FileUpload/index.vue`：分片链按 b138 刻意走裸 axios（无拦截器），
 *     彻底失败必须自己报一次；
 *   - `views/system/file/index.vue`：同上，只有 `chunked` 分支需要自报；
 *   - `views/monitor/operlog/index.vue`：PDF 导出是浏览器本地打印，无 request。
 * 凡失败源走 request（API 调用）的 catch，一律不得再弹任何错误提示。新增例外须
 * 写清失败源为何不在拦截器面内。注意：`TenantDomainPanel.vue` 的 clipboard
 * 失败用 if/else 分支而非 catch，本就不在判据面内，不进白名单。
 *
 * b345 补强：白名单原本是"按文件整片豁免"，同一文件里再新增一条 catch 错误提示
 * 仍会被放过（分片页新增一个 request 失败 catch 即假绿）。现在每条登记带
 * `expected` 命中数，实测数必须**恰好**等于它——多一条即红（b343 计数绑定纪律）。
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { collectByExt, blankHtmlComments, maskVueForScan, EXCLUDED_DIRS } from './e2eSuiteScanKit'

const VUE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const SRC = resolve(VUE_ROOT, 'src')

/**
 * 本地/裸通道失败（无 request 拦截器兜底）才允许 catch 内自弹一次；
 * 逐条带理由 + **恰好允许的命中数**，多一条即判红。
 */
const LOCAL_ONLY_ALLOW: Record<string, { reason: string; expected: number }> = {
  'views/tool/gen/editTable.vue': {
    reason: '本地表单校验 / clone 异常，无网络请求，不弹则用户看不到失败',
    expected: 1
  },
  'components/CommandPalette/index.vue': {
    reason: '本地 command.action() 同步异常，无 request',
    expected: 1
  },
  'components/FileUpload/index.vue': {
    reason: '分片链按 b138 走裸 axios（无 errorHub 拦截器），彻底失败必须自报',
    expected: 1
  },
  'views/system/file/index.vue': {
    reason: '仅 chunked 分支走裸 axios；单请求失败由拦截器统一报',
    expected: 1
  },
  'views/monitor/operlog/index.vue': {
    reason: 'PDF 导出走浏览器本地打印，无 request',
    expected: 1
  }
}

const GENERIC_FAIL = /(?:msgError|message\.error)\s*\(/

/** 数**调用次数**而不是命中块数：同一 catch 里两条提示必须算 2（b345 自检实证）。 */
function countErrorCalls(bodies: string[]): number {
  return bodies.reduce((sum, body) => sum + (body.match(/(?:msgError|message\.error)\s*\(/g)?.length ?? 0), 0)
}

/**
 * b335 自检：本守卫初稿手写 `text.match(/<script…<\/script>/)` 只取第一块，
 * 是 b277 AG-1 已根治的"双 script 块 SFC 第二块失明"同族——真实载体 ChartCard.vue
 * 就是两块。改用共享 maskVueForScan（blankOutsideVueScripts 覆盖**所有**块），
 * keepStrings 保留 `t('common.failed')` 字面量供判据匹配。
 */
function scriptRegion(vueText: string): string {
  return maskVueForScan(blankHtmlComments(vueText), true, { keepStrings: true })
}

/** 花括号配对取每个 catch 块体；掩码去注释避免注释里的示例骗过判据。 */
function catchBodies(script: string): string[] {
  const out: string[] = []
  let from = 0
  for (;;) {
    const at = script.indexOf('catch', from)
    if (at < 0) break
    const open = script.indexOf('{', at)
    if (open < 0) break
    let depth = 0
    let end = open
    for (; end < script.length; end++) {
      const ch = script[end]
      if (ch === '{') depth++
      else if (ch === '}') {
        depth--
        if (depth === 0) break
      }
    }
    out.push(script.slice(open, end + 1))
    from = end + 1
  }
  return out
}

describe('全仓 catch 不重复弹通用失败 toast（b335）', () => {
  const vueFiles = collectByExt(SRC, '', '.vue', EXCLUDED_DIRS)

  it('采集面：全 src .vue 非空，且已知本地例外仍在面上', () => {
    expect(vueFiles.length).toBeGreaterThan(190)
    for (const rel of Object.keys(LOCAL_ONLY_ALLOW)) {
      expect(vueFiles).toContain(rel)
    }
  })

  it('除本地失败例外外，任何 catch 块都不得再弹通用操作失败', () => {
    const violations: string[] = []
    for (const rel of vueFiles) {
      const script = scriptRegion(readFileSync(resolve(SRC, rel), 'utf8'))
      for (const body of catchBodies(script)) {
        if (GENERIC_FAIL.test(body)) {
          if (!(rel in LOCAL_ONLY_ALLOW)) {
            violations.push(`${rel}: catch 内重复弹错误提示（request 层 errorHub 已弹）`)
          }
        }
      }
    }
    expect(violations).toEqual([])
  })

  it('白名单必须恰好命中登记次数（少了是腐化，多了是假绿）', () => {
    for (const [rel, entry] of Object.entries(LOCAL_ONLY_ALLOW)) {
      const script = scriptRegion(readFileSync(resolve(SRC, rel), 'utf8'))
      const hit = countErrorCalls(catchBodies(script))
      expect(hit, `${rel}：${entry.reason}；调用次数必须与登记值相等`).toBe(entry.expected)
    }
  })

  it('可证伪：一个 catch 内两条提示必须被数成 2（整片豁免挡不住的第二条）', () => {
    // 旧判据只判"文件在白名单里"，这里钉住计数本身能区分 1 与 2。
    const synthetic = "catch { modal.msgError(t('local.only')); modal.msgError(t('api.alreadyToasted')); }"
    expect(countErrorCalls(catchBodies(synthetic))).toBe(2)
  })

  it('可证伪：非 common.failed 键的重复弹窗也必须被判红（b344 收紧）', () => {
    // 真实逃逸形状：cache.tip.loadFailed / gen.createTable.msg.createFail 等语义等价键。
    const synth = "catch { modal.msgError(t('cache.tip.loadFailed')) }"
    expect(catchBodies(synth).filter((b) => GENERIC_FAIL.test(b)).length).toBe(1)
  })

  it('b277 AG-1 同族：重复 toast 写在第二 script 块也必须被扫到', () => {
    // 真实形状：setup 块在前，普通块在后（ChartCard.vue 即此形状）。初稿的私有
    // scriptRegion 只取第一块会漏判；共享 maskVueForScan 覆盖全部块。
    const twoBlocks = `<script setup>
const x = 1
</script>
<script lang="ts">
function load() { api().catch(() => { modal.msgError(t('common.failed')) }) }
</script>`
    const script = scriptRegion(twoBlocks)
    expect(script).toContain('common.failed')
    expect(catchBodies(script).filter((b) => GENERIC_FAIL.test(b)).length).toBe(1)
  })
})

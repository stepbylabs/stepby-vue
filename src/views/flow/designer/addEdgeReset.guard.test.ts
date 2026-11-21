/**
 * 静态守卫（b196）：flow designer「新增连线」弹窗取消后必须清空半填的端点。
 *
 * 立的案：`addEdgeOpen` 由模板里的「新增连线」按钮直接置 true（不走 useCrudTable 的
 * handleAdd 复位），弹窗的脏值守卫 `useDialogDirtyGuard(addEdgeOpen, ...)` 此前只传了
 * form getter，没有 `onClosed`。用户在起点/终点选了一半后按取消（含 Esc/遮罩确认离开），
 * `confirmLeave` 返回 true 但没人复位 ref ⇒ 下次打开弹窗带着上次的选择；若这次只改一端
 * 就确认，会建出一条指向错误节点的连线（保存即流程走向错误）。
 *
 * 为什么用静态形状锁而非挂载测试：这条缺陷的本质是「onClosed 回调没有接线」——
 * 代码里缺一个参数。挂载测试要 mock 掉 flow API / router / 图校验等十余个依赖才能走到
 * cancel，脆弱且与行为无关；形状锁直接钉「这处调用必须带 onClosed 且复位两个 ref」，
 * 删掉回调即精确变红（变异实证在台账），与仓内 dialogCloseSemantics.guard.test.ts
 * 同族（判"接线"而非具体实现）。
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const HERE = dirname(fileURLToPath(import.meta.url))
const SOURCE = resolve(HERE, 'index.vue')

/** 取 `useDialogDirtyGuard(addEdgeOpen, ...)` 调用的完整实参文本（括号平衡） */
function addEdgeGuardCall(src: string): string {
  const marker = 'useDialogDirtyGuard('
  let from = 0
  while ((from = src.indexOf(marker, from)) !== -1) {
    const open = from + marker.length - 1
    let depth = 0
    let inStr: string | null = null
    for (let i = open; i < src.length; i++) {
      const ch = src[i]
      if (inStr) {
        if (ch === inStr && src[i - 1] !== '\\') inStr = null
        continue
      }
      if (ch === '"' || ch === "'" || ch === '`') {
        inStr = ch
        continue
      }
      if (ch === '(') depth++
      else if (ch === ')') {
        depth--
        if (depth === 0) {
          const call = src.slice(open, i + 1)
          if (call.includes('addEdgeOpen')) return call
          break
        }
      }
    }
    from = open + 1
  }
  return ''
}

describe('flow designer 新增连线取消复位（b196）', () => {
  const src = readFileSync(SOURCE, 'utf8')
  const call = addEdgeGuardCall(src)

  it('能定位 useDialogDirtyGuard(addEdgeOpen, ...) 调用（采集面不是空的）', () => {
    expect(call, '未找到 addEdgeOpen 的脏值守卫调用——采集面坏了，不得据此报干净').toContain('addEdgeOpen')
  })

  it('守卫第三个参数带 onClosed，且回调体内复位 from/to 两个端点', () => {
    expect(call, 'addEdgeOpen 守卫缺 onClosed：取消后脏值残留').toMatch(/onClosed\s*:/)
    // b237：守卫只钉「接线 + 复位两个端点」，不钉具体载体名（注释开头的设计原则）。
    // b196 原实现是独立 ref `newEdgeFrom.value` / `newEdgeTo.value`；后续重构成 reactive
    // `newEdgeForm.from` / `.to`（同一 clearNewEdge 回调，功能等价），旧正则写死 ref 名 ⇒
    // 真树假红。改为从 `onClosed: NAME` 取回调名、定位其函数体，断言体内**同时**给
    // from / to 赋空串——删任一端点即转红（变异实证），换载体不误报。
    const cb = call.match(/onClosed\s*:\s*([A-Za-z_$][\w$]*)/)?.[1]
    expect(cb, 'onClosed 必须是具名回调（便于钉其复位体）').toBeTruthy()
    const decl = new RegExp(`(?:const|let)\\s+${cb}\\s*=\\s*\\([^)]*\\)\\s*=>\\s*\\{([\\s\\S]*?)\\n\\s*\\}`)
    const body = src.match(decl)?.[1] ?? ''
    expect(body, `${cb} 回调体为空或找不到：取消后半填端点不会复位`).not.toBe('')
    expect(body, `${cb} 未复位起点 from`).toMatch(/\bfrom\s*=\s*''/)
    expect(body, `${cb} 未复位终点 to`).toMatch(/\bto\s*=\s*''/)
  })

  it('正控：另一处 useDialogDirtyGuard（无 onClosed 需求）不得被本锁误纳', () => {
    // 合成反例：把 addEdgeOpen 换成别的 visible，本函数应返回空串（不误判别的调用）
    const synthetic = src.replace('useDialogDirtyGuard(\n  addEdgeOpen,', 'useDialogDirtyGuard(\n  otherOpen,')
    expect(addEdgeGuardCall(synthetic)).toBe('')
  })
})

/**
 * b478 守卫：三处「改了但没验证」的前端修复各配一条可证伪判据。
 *
 * 为什么不写在页面组件里：这三处都是**跨页面约定**（共享 composable / 标题与表单
 * 的一致性 / loading 的归属），写在组件里只能测某一次渲染；写成静态判据才能挡住
 * "下一个人改回去"。
 *
 * 三条判据分别对应：
 * 1. `useCrudTable.getList` 取数时必须清选择集（否则批量删除作用在看不见的行上）；
 * 2. `role/index.vue` 的"取消"必须走脏表单确认（不得绕过 `confirmLeave`）；
 * 3. `recording/index.vue` 的 `resetReplay` 必须复位 `replayLoading`。
 */
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')

function read(rel: string): string {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n')
}

/** 去掉行注释与块注释（保留字符串）：判据只看真实代码，不被解释性注释满足 */
function stripComments(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .filter((l) => !l.trimStart().startsWith('//'))
    .join('\n')
}

/** 取某函数体（从 `function <name>` 或 `async function <name>` 起，按花括号配平） */
function functionBody(src: string, name: string): string {
  const re = new RegExp(`(?:async\\s+)?function\\s+${name}\\s*\\(`)
  const m = re.exec(src)
  if (!m) return ''
  const braceStart = src.indexOf('{', m.index)
  if (braceStart < 0) return ''
  let depth = 0
  for (let i = braceStart; i < src.length; i++) {
    if (src[i] === '{') depth++
    else if (src[i] === '}') {
      depth--
      if (depth === 0) return src.slice(braceStart, i + 1)
    }
  }
  return ''
}

describe('b478 守卫：取数清选择集 / 取消走确认 / 回放 loading 复位', () => {
  it('useCrudTable.getList 必须在取数时清空选择集（否则批量删除看不见的行）', () => {
    const src = stripComments(read('src/composables/useCrudTable.ts'))
    const body = functionBody(src, 'getList')
    expect(body, 'getList 必须存在（判据前提）').not.toBe('')
    // 必须调用 clearSelection（而不是自己手写三行，那会与 multiple 的语义分叉）
    expect(
      /clearSelection\s*\(\s*\)/.test(body),
      'getList 必须调 clearSelection()：`loading=true` 会让 <el-table> 被 SkeletonTable 换掉，' +
        'EP 卸载时不发 selection-change ⇒ ids 留着上一页的行，用户看到"没勾选"却删掉看不见的行'
    ).toBe(true)
    // 且必须排在 loading.value = true 之后（语义：一旦开始取数，"当前屏上的行"这个前提就没了）
    const loadIdx = body.indexOf('loading.value = true')
    const clearIdx = body.indexOf('clearSelection()')
    expect(loadIdx, 'getList 里应有 loading.value = true').toBeGreaterThanOrEqual(0)
    expect(clearIdx, 'clearSelection 必须写在 loading 置位之后（与取数动作同一时机）').toBeGreaterThan(loadIdx)
  })

  it('useCrudTable.clearSelection 必须同时重置 ids / single / multiple', () => {
    const src = stripComments(read('src/composables/useCrudTable.ts'))
    const body = functionBody(src, 'clearSelection')
    expect(body, 'clearSelection 必须存在').not.toBe('')
    for (const field of ['ids.value', 'single.value', 'multiple.value']) {
      expect(body.includes(field), `clearSelection 必须重置 ${field}`).toBe(true)
    }
    // 反方向：删除成功后的清理也必须走这个函数，不得再手写三行（两份必然漂移）
    expect(/clearSelection\(\)/.test(src), 'handleDelete 的清理也必须调 clearSelection()（不得手写三行）').toBe(true)
  })

  it('role 页的「取消」必须走脏表单确认（不得直接 open=false + reset）', () => {
    const src = stripComments(read('src/views/system/role/index.vue'))
    const body = functionBody(src, 'cancel')
    expect(body, 'cancel 必须存在').not.toBe('')
    expect(
      /cancelConfirmed\s*\(/.test(body),
      'cancel() 必须委托给组合子的 cancel（cancelConfirmed）：' +
        '本页自写的 open=false + reset() 会把用户改的角色名/菜单授权一路无提示丢弃，' +
        '而 × / ESC 走 before-close 是有确认的——同一件事两个入口两种严格度'
    ).toBe(true)
    // 判据的活体前提：模板确实绑的是 cancel（不是别的名字）
    expect(/@click="cancel"/.test(src), '模板必须绑 @click="cancel"').toBe(true)
    // 反方向：不得再出现"直接关框 + reset"的那两行
    expect(
      /open\.value\s*=\s*false\s*\n\s*reset\(\)/.test(body),
      'cancel() 里不得直接 open=false + reset()（绕过确认）'
    ).toBe(false)
  })

  it('role 页 handleAdd 必须在 await 之后判票（否则能把"编辑"弹窗改成"新增"）', () => {
    const src = stripComments(read('src/views/system/role/index.vue'))
    const body = functionBody(src, 'handleAdd')
    expect(body, 'handleAdd 必须存在').not.toBe('')
    expect(
      /detailGuard\.begin\(\)/.test(body),
      'handleAdd 必须自己取票（只 invalidate 不 begin ⇒ await 之后没有判据）'
    ).toBe(true)
    const awaitIdx = body.indexOf('await getMenuTreeselect')
    expect(awaitIdx, 'handleAdd 应有 await getMenuTreeselect').toBeGreaterThanOrEqual(0)
    const tail = body.slice(awaitIdx)
    expect(
      /detailGuard\.isCurrent\(\s*ticket\s*\)/.test(tail),
      'await 之后必须判票：否则"点新增（树在飞）→ 点编辑"会让新增的后到响应把 title 改回"新增"，' +
        '而 form 仍是编辑对象 ⇒ 点确定走 updateRole 改错角色'
    ).toBe(true)
  })

  it('recording 页 resetReplay 必须在关框时复位 replayLoading', () => {
    const src = stripComments(read('src/views/tool/recording/index.vue'))
    const body = functionBody(src, 'resetReplay')
    expect(body, 'resetReplay 必须存在').not.toBe('')
    expect(
      /replayLoading\.value\s*=\s*false/.test(body),
      'resetReplay 必须复位 replayLoading：`@closed=resetReplay` 会先作废票据，' +
        'submitReplay 的 finally 因此恒判票失败 ⇒ loading 永远停在 true，' +
        '再打开任意录制时回放按钮恒 :loading 且禁用，只能整页刷新恢复'
    ).toBe(true)
    // 反方向：作废票据那条不能丢（丢了旧 run 的迟到结论会写进下一次打开）
    expect(/replayGuard\.invalidate\(\)/.test(body), 'resetReplay 仍须作废在飞票据').toBe(true)
  })

  it('build 页 formConf 必须是画布私有副本（不得直接包模块单例）', () => {
    const src = stripComments(read('src/views/tool/build/index.vue'))
    // 直接 `ref(formConfData)` = 包住模块对象；用户改 gutter/span 会污染模板
    expect(
      /ref<BuildFormConf>\(\s*formConfData\s*\)/.test(src),
      'formConf 不得直接 ref(formConfData)：那是模块级单例，' +
        '用户改的 labelWidth/span 会留在模板里，"放弃修改"只放弃了一半且无法回默认'
    ).toBe(false)
    expect(
      /formConf\s*=\s*ref<BuildFormConf>\(\s*JSON\.parse\(JSON\.stringify\(formConfData\)\)/.test(src),
      'formConf 必须是深拷贝的私有副本'
    ).toBe(true)
  })

  it('user 页 handleUpdate 必须在载荷缺失时拒绝开框', () => {
    const src = stripComments(read('src/views/system/user/index.vue'))
    const body = functionBody(src, 'handleUpdate')
    expect(body, 'handleUpdate 必须存在').not.toBe('')
    expect(
      /if\s*\(\s*!response\.data\s*\)/.test(body),
      '必须显式判 `!response.data`：`...(response.data || {})` 把"详情读不到"折成空对象，' +
        'editUser.userId 因此是 undefined ⇒ 点确定走 addUser，凭空多出一个同名用户'
    ).toBe(true)
    expect(
      /\.\.\.\(\s*response\.data\s*\|\|\s*\{\}\s*\)/.test(body),
      '不得再用 `...(response.data || {})` 兜底（那正是缺陷形态）'
    ).toBe(false)
  })
})

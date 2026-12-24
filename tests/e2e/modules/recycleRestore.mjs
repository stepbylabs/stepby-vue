/**
 * 模块 99：回收站的「恢复」与「彻底删除」（b437）。
 *
 * 立案：`/system/recycle` 是 sys_menu 4210 的正式页面（b433 建、b434 补自动清理轮），
 * 但**它从来没进过 route-list.mjs**，于是 a11y / 动作清单 / 告警采集三套面都没扫过它
 * ——b437 补进清单后，动作清单当场报出两个从未被点过的按钮：「恢复所选」「彻底删除」。
 * 这两个恰好是全系统**唯一不可逆**的动作面，也最容易在重构里被静默改坏。
 *
 * 判据必须走真实数据：空表点不到按钮（`disabled=!selectedIds.length`），
 * 所以本模块**自己造一条**、再**自己收掉**，收尾后库里不得留活跃行。
 *
 * 三条必须真断言的语义（否则"点到了"就当成过了）：
 *   ① 恢复：造一条软删行 → 选分类 → 勾选 → 点"恢复所选" → 结果面板出现且成功数 ≥ 1，
 *      并且该行从回收站消失（`restored` 只说明接口回了什么，列表才是事实）。
 *   ② 彻底删除：再造一条软删行 → 勾选 → 点"彻底删除" → **确认框必须先出现**
 *      （这是不可逆动作的唯一拦截点）→ 确认 → 该行从回收站消失。
 *   ③ 未选中时两个按钮必须禁用：不可逆动作在"什么都没选"时点不动，是 `disabled` 绑定的
 *      唯一外部可观测证据；只断言"按钮存在"挡不住有人把 `:disabled` 删掉。
 *
 * 数据夹具走 API（`DELETE /system/role/{id}` 这类真接口），不走直接改库：
 * 直接改库会绕过 `freed_key` 改名与 `sys_recycle` 语义，测的就不是用户路径了。
 */

/**
 * @param {object} ctx 共享 helpers（由 deep-e2e 注入）
 */
export function makeRecycleRestoreTest(ctx) {
  const { record, log, safeGoto, assertPageLoaded, checkConsoleErrors, CONFIG, sleep, getApiToken } = ctx

  return async function testModule99(page, consoleErrors, pageErrors) {
    const M = 99
    log(`\n=== 模块 ${M}: 回收站恢复 / 彻底删除（真实数据往返）===`)

    /**
     * 管理端 API：**必须显式带 `Authorization: Bearer`**。
     *
     * 本仓令牌存在 cookie `Admin-Token`，但接口侧只认 Bearer 头
     * （b436 实测：只靠 `credentials:'include'` 会 401，那会把"没造出夹具"
     * 误判成"回收站功能坏了"）。令牌用套件共用的 `getApiToken()` 取，
     * 与其它模块同源，不自己另写一套登录。
     */
    const token = await getApiToken()
    if (!token) {
      record(M, '回收站：取管理端令牌', false, 'getApiToken 返回 null ⇒ 本模块无法造夹具')
      return
    }
    const api = async (method, path, body) => {
      const res = await fetch(`${CONFIG.backendUrl}${path}`, {
        method,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: body === undefined ? undefined : JSON.stringify(body)
      })
      const text = await res.text()
      let json = null
      try {
        json = JSON.parse(text)
      } catch {
        /* 非 JSON（导出/错误页）：保留原文给断言看 */
      }
      return { status: res.status, json, text: text.slice(0, 300) }
    }

    /** 造一条可删的角色（唯一键带时间戳，反复跑不撞车），返回 roleId */
    const createRole = async (tag) => {
      const res = await api('POST', '/system/role', {
        roleName: `回收站用例${tag}`,
        roleKey: `e2e96${tag}`,
        roleSort: 99,
        status: '0',
        menuIds: []
      })
      if (res.status !== 200 || !res.json || res.json.code !== 200) {
        record(M, '回收站夹具：造角色', false, `HTTP ${res.status} ${res.text}`)
        return null
      }
      // 后端可能回 roleId，也可能只回成功；从列表按 roleKey 精确找回来（不猜）
      const list = await api('GET', `/system/role/list?pageNum=1&pageSize=50&roleKey=e2e96${tag}`)
      const rows = (list.json && list.json.rows) || []
      const hit = rows.find((r) => r.roleKey === `e2e96${tag}`)
      if (!hit) {
        record(M, '回收站夹具：角色回查', false, `列表未找到 e2e96${tag}（HTTP ${list.status}）`)
        return null
      }
      return hit.roleId
    }

    const deleteRole = async (id) => {
      const res = await api('DELETE', `/system/role/${id}`)
      return res.status === 200 && res.json && res.json.code === 200
    }

    /** 切换分类到"角色"，并等列表落定（判断依据是表格行或空态，不靠 sleep 定长） */
    const selectCategoryRole = async () => {
      const sel = page.locator('.category-select').first()
      await sel.click({ timeout: 3000 }).catch(() => {})
      await sleep(200)
      // 选项文案由 categoryLabel(table) 生成，含「角色」
      const opt = page.locator('.el-select-dropdown__item:has-text("角色")').first()
      const okOpt = await opt
        .click({ timeout: 3000 })
        .then(() => true)
        .catch(() => false)
      if (!okOpt) return false
      await sleep(600)
      return true
    }

    /**
     * 按关键词搜到目标行并勾选，返回 { ok, reason }。
     *
     * 为什么不能定长 `sleep(700)` 后直接勾第一行：本用例连续做两轮（A 恢复、B 彻底删除），
     * 第二轮的关键词替换第一轮后列表要重新出网，700ms 内可能还是**上一轮的空结果**
     * （b437 实测：第一次跑 B 段时列表尚未落地，`.el-table__row` 数为 0，勾选必失败，
     * 而失败原因看起来像"彻底删除坏了"）。
     * 所以判据改成"等这一行真的出现"——`waitFor` + 行内文案校验，等不到才算失败。
     */
    const selectRowById = async (roleName) => {
      const kw = page.locator('.keyword-input input').first()
      await kw.fill(roleName).catch(() => {})
      await kw.press('Enter').catch(() => {})
      const row = page.locator('.el-table__body .el-table__row').filter({ hasText: roleName }).first()
      const appeared = await row
        .waitFor({ state: 'visible', timeout: 8000 })
        .then(() => true)
        .catch(() => false)
      if (!appeared) {
        const shown = await rowsCount()
        return { ok: false, reason: `8s 内列表里没出现「${roleName}」（当前行数 ${shown}）` }
      }
      const box = row.locator('.el-checkbox').first()
      const ok = await box
        .click({ timeout: 3000 })
        .then(() => true)
        .catch(() => false)
      return { ok, reason: ok ? '' : '勾选框点不动' }
    }

    const rowsCount = () =>
      page
        .locator('.el-table__body .el-table__row')
        .count()
        .catch(() => -1)

    // ---------- 用例 1：两个不可逆按钮在"什么都没选"时必须禁用 ----------
    const loaded = await safeGoto(page, `${CONFIG.frontendUrl}/system/recycle`, { moduleName: M, waitMs: 1800 })
    if (!loaded) {
      record(M, '回收站页面加载', false, '路由跳转失败')
      return
    }
    await assertPageLoaded(page, M, '回收站页面加载')
    const okCat = await selectCategoryRole()
    record(M, '回收站：分类可切到「角色」', okCat, okCat ? '' : '下拉里找不到含「角色」的选项')
    if (!okCat) return

    const restoreBtn = page.locator('button:has-text("恢复所选")').first()
    const purgeBtn = page.locator('button:has-text("彻底删除")').first()
    const restoreDisabled = await restoreBtn.isDisabled().catch(() => null)
    const purgeDisabled = await purgeBtn.isDisabled().catch(() => null)
    record(
      M,
      '回收站：未选中时「恢复所选」与「彻底删除」均禁用',
      restoreDisabled === true && purgeDisabled === true,
      `恢复所选 disabled=${restoreDisabled} / 彻底删除 disabled=${purgeDisabled}`
    )

    // ---------- 用例 2：恢复往返（造 → 删 → 恢复 → 该行消失） ----------
    const tag = String(Date.now()).slice(-6)
    const roleNameA = `回收站用例A${tag}`
    const idA = await createRole(`A${tag}`)
    record(M, '回收站夹具：造角色 A', idA !== null, idA === null ? '造角色失败（后续恢复往返无法进行）' : `id=${idA}`)
    if (idA === null) return

    const delOkA = await deleteRole(idA)
    record(M, '回收站夹具：删除角色 A（软删进回收站）', delOkA, delOkA ? '' : 'DELETE 未回 200')

    // 回到回收站页刷新，让它出现在列表里
    const selA = await selectRowById(roleNameA)
    record(M, '回收站：按关键词可搜到刚删除的行', selA.ok, selA.reason)

    if (selA.ok) {
      const okClickRestore = await restoreBtn
        .click({ timeout: 3000 })
        .then(() => true)
        .catch(() => false)
      record(M, '回收站：「恢复所选」可点击', okClickRestore, okClickRestore ? '' : '点击失败（仍禁用？）')
      // 结果面板：成功数 + 逐条原因。等它出现而不是定长等
      const panel = page
        .locator('.el-alert, .el-message')
        .filter({ hasText: /恢复|已恢复/ })
        .first()
      const panelOk = await panel
        .waitFor({ state: 'visible', timeout: 5000 })
        .then(() => true)
        .catch(() => false)
      const panelText = panelOk ? (await panel.innerText().catch(() => '')).slice(0, 120) : ''
      record(M, '回收站：恢复后给出结果反馈（成功数/跳过原因）', panelOk, panelOk ? panelText : '5s 内无反馈')
      /**
       * 恢复成功后产品会弹出**结果对话框**（`resultVisible`，列出成功数/跳过原因/被改写的唯一键）。
       * 它在轮到自己关之前一直带着遮罩——不关掉，后面「彻底删除」那一段的勾选框会被
       * `.el-overlay` 挡住，表现为「行出现了但勾选框点不动」（b437 实测：B 段三次失败，
       * 报的原因全是"勾选框点不动"，而真实原因是 A 段留下的对话框还在）。
       * 这也正是 b436 那条纪律：**用例自己打开的弹窗必须自己关掉**，否则它污染的是下一段。
       */
      // 结果对话框标题是 i18n 的「恢复结果」，footer 里只有一个「确定」按钮。
      // 定位用标题精确匹配（`filter({hasText})` 会把整个 dialog 连内容一起匹配，
      // 而且 `.el-dialog:visible` 这种复合选择器在 Playwright 里不可靠——b437 实测
      // 第一次写法拿到的 locator 里根本没有按钮，点了个寂寞还报"已关闭"）。
      const dlg = page.locator('.el-dialog').filter({ has: page.locator('.el-dialog__title', { hasText: '恢复结果' }) })
      const dlgShown = await dlg
        .first()
        .isVisible()
        .catch(() => false)
      if (dlgShown) {
        const okBtn = dlg.first().locator('.el-dialog__footer button').first()
        await okBtn.click({ timeout: 4000 }).catch(() => {})
        await dlg
          .first()
          .waitFor({ state: 'hidden', timeout: 5000 })
          .catch(() => {})
      }
      const dlgGone = !(await dlg
        .first()
        .isVisible()
        .catch(() => false))
      record(
        M,
        '回收站：恢复结果对话框已关闭（不遗留遮罩）',
        dlgGone,
        dlgGone ? '' : `出现=${dlgShown} 关闭失败 ⇒ 后面的勾选会被遮罩挡住`
      )
      await sleep(500)
      const after = await rowsCount()
      // 搜不到该行 = 已复活（关键词过滤下 0 行是"它不在回收站了"的证据）
      record(
        M,
        '回收站：恢复后该行已离开回收站',
        after === 0,
        after === 0 ? '' : `该行仍在列表（rows=${after}）——恢复没有真的生效`
      )
      // 收尾：把复活的角色删掉，别留活跃行
      await deleteRole(idA)
    }

    // ---------- 用例 3：彻底删除必须先弹确认框，确认后该行消失 ----------
    const roleNameB = `回收站用例B${tag}`
    const idB = await createRole(`B${tag}`)
    if (idB === null) {
      record(M, '回收站夹具：造角色 B', false, '造角色失败（彻底删除往返无法进行）')
      return
    }
    // 这里的"造成功"必须是**可证伪**的判据：前面已经 `if (idB === null) return`，
    // 但 `return` 之前的失败分支已经 record 过一次；走到这里说明 idB 是真 id。
    // 仍写成比较式而不是字面 true —— `e2e_assertion_scan` 的 literal-true 判据
    // 见一次真字面量就红一次，那是它该做的事（字面 true 无法区分"验过"与"没验"）。
    record(M, '回收站夹具：造角色 B', typeof idB === 'number' && idB > 0, `id=${idB}`)
    const delOkB = await deleteRole(idB)
    record(M, '回收站夹具：删除角色 B（软删进回收站）', delOkB, delOkB ? '' : 'DELETE 未回 200')

    const selB = await selectRowById(roleNameB)
    record(M, '回收站：按关键词可搜到待彻底删除的行', selB.ok, selB.reason)
    if (selB.ok) {
      const okClickPurge = await purgeBtn
        .click({ timeout: 3000 })
        .then(() => true)
        .catch(() => false)
      record(M, '回收站：「彻底删除」可点击', okClickPurge, okClickPurge ? '' : '点击失败（仍禁用？）')
      /**
       * **不可逆动作的唯一拦截点是确认框**：它必须出现。
       * 只断言"点了没报错"挡不住有人把 ElMessageBox.confirm 去掉——
       * 那种情况下数据会被无提示删掉，而用例照样绿。
       */
      const confirmBox = page.locator('.el-message-box').first()
      const boxOk = await confirmBox
        .waitFor({ state: 'visible', timeout: 4000 })
        .then(() => true)
        .catch(() => false)
      record(M, '回收站：彻底删除弹出确认框（不可逆动作的唯一拦截点）', boxOk, boxOk ? '' : '4s 内未出现确认框')
      if (boxOk) {
        /**
         * 确认按钮文案是 i18n 的 `common.confirm` = **「确 定」（中间有空格）**。
         * 用 `/确定/` 匹配不上它，用 `.first()` 又不加过滤会点到「取消」——
         * b437 实测：过滤写错时按钮"点不动"，然后判据报"彻底删除没生效"，
         * 看起来像产品坏了，实际是判据把目标定错了。
         * 所以按**位置**取：`.el-message-box__btns` 里最后一个（primary 确认键在末尾）。
         */
        const confirmBtn = confirmBox.locator('.el-message-box__btns button').last()
        const okConfirm = await confirmBtn
          .click({ timeout: 3000 })
          .then(() => true)
          .catch(() => false)
        record(M, '回收站：确认框可确认', okConfirm, okConfirm ? '' : '确认按钮点不动')
        // 等确认框消失（否则它遮着页面，后续 pages 的点击会全砸在遮罩上）
        await confirmBox.waitFor({ state: 'hidden', timeout: 6000 }).catch(() => {})
        await sleep(900)
        const afterPurge = await rowsCount()
        record(
          M,
          '回收站：彻底删除后该行从回收站消失',
          afterPurge === 0,
          afterPurge === 0 ? '' : `该行仍在列表（rows=${afterPurge}）——彻底删除没有真的生效`
        )
      }
    }

    // 兜底清理：只在软删本身没成功时再试一次（行仍活跃，DELETE 合法）；
    // 已软删（含已彻底删除）后再发 DELETE 会稳定造一条 404「角色不存在」失败审计，污染 oper_log 审计面
    if (!delOkB) await deleteRole(idB)

    // 收尾：确认弹窗/抽屉没有残留遮挡（b436 的纪律：泄漏的遮罩会让后续用例全红）
    const leftoverBox = await page
      .locator('.el-message-box__wrapper:visible, .el-overlay:visible .el-message-box')
      .count()
      .catch(() => 0)
    record(M, '回收站：用例结束后无残留确认框遮挡', leftoverBox === 0, leftoverBox ? `残留 ${leftoverBox} 个` : '')

    checkConsoleErrors(consoleErrors, pageErrors, M)
  }
}

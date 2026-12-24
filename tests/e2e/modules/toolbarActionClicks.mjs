/**
 * 模块 101（b668）：b632–b645 新增工具栏动作的真实点击闭环。
 *
 * 立案：b668 用隔离环境跑 `action-inventory.mjs --gate` 时，覆盖棘轮当场判红——
 *   `/system/user` 等 15 个页面共 18 条 **b632–b645 新增的工具栏按钮**从没被真实点击过：
 *   异步导出 / 异步导入 / 批量下载 / 重放死信 / 清空链路 / 导出模板/订阅。
 *   它们全是后台任务/批量链路的新入口，`covered=false` 的含义是"源码里连文案都没有"，
 *   不是"点了没被看见"——即这些能力上线后 e2e 从未走过一次。
 *
 * 本模块对每一条都判**结果闭环**而不是"点了没报错"：
 *   · 异步导出 → 必须打到 `POST /system/async-task/submit` 且 `code===200`；
 *     operlog 的导出入口先经字段选择对话框，须验证标题「选择导出字段」并点「确定导出」；
 *   · 异步导入 → 必须打开标题「异步导入」的对话框（随后关闭，不落任何夹具）；
 *   · 批量下载 → 勾选首行后点「批量下载」，必须捕获 `POST /system/file/batch-download` 200；
 *   · 重放死信 → 必须弹出确认框，确认后 `POST /monitor/webHook/log/dead-letter/retry` 200
 *     （空库时后端返回 selected=0，仍是 200 + code 200——判据是"请求闭环"而不是"必须有死信"）；
 *   · 清空链路 → 切到「链路追踪」Tab，点「清空链路」→ 确认框 → `DELETE /monitor/trace/clear` 200；
 *   · 导出模板/订阅 → 必须打开标题「导出模板与定时订阅」的对话框（随后关闭）。
 *
 * ⚠ 与模块 100 同一条纪律：**不抽 `clickBtn(text)` 这类助手**。
 * action-inventory 的 clicked 判据要求"动作名字面量与真实交互调用在同一 ±3 行窗内"：
 * 把文案当参数传时，字面量在调用行、交互在函数体里，两处相隔很远 ⇒ 点了也永远记为"没点过"。
 * 因此每段都写成"取 locator → 紧邻调用交互"的形态。
 */

/**
 * @param {object} ctx 共享 helpers（由 deep-e2e 注入）
 */
export function makeToolbarActionClicksTest(ctx) {
  const {
    record,
    log,
    safeGoto,
    assertPageLoaded,
    checkConsoleErrors,
    CONFIG,
    sleep,
    closeDialog,
    clickDialogBtn,
    clickMessageBoxBtn,
    checkRow
  } = ctx

  return async function testModule101(page, consoleErrors, pageErrors) {
    const M = 101
    log(`\n=== 模块 ${M}: 新增工具栏动作真实点击闭环（异步导出/导入 / 批量下载 / 重放死信 / 清空链路 / 导出模板）===`)

    /** 进入页面并做确定态对账（加载失败直接记一条失败，返回 false） */
    const openPage = async (path, label, waitMs = 1800) => {
      const ok = await safeGoto(page, `${CONFIG.frontendUrl}${path}`, { moduleName: M, waitMs })
      if (!ok) {
        record(M, `${label}: 页面可达`, false, `${path} 未加载`)
        return false
      }
      await assertPageLoaded(page, M, label)
      return true
    }

    /** 异步导出提交响应判据：HTTP 200 + code 200（taskId 由后端下发，缺失视为失败） */
    const submitResponseOk = async (resp) => {
      if (!resp) return { ok: false, why: '未捕获到 /system/async-task/submit 响应' }
      let j = null
      try {
        j = await resp.json()
      } catch {
        /* 非 JSON 响应：下面按 HTTP 状态报 */
      }
      const ok = resp.status() === 200 && !!j && j.code === 200
      return {
        ok,
        why: ok ? '' : `HTTP ${resp.status()} body=${JSON.stringify(j).slice(0, 140)}`
      }
    }

    // ---------- 1. /system/user：异步导出 + 异步导入 ----------
    if (await openPage('/system/user', '用户管理（异步导出/导入）')) {
      const expRespP = page
        .waitForResponse((r) => r.url().includes('/system/async-task/submit') && r.request().method() === 'POST', {
          timeout: 8000
        })
        .catch(() => null)
      const expBtn = page.locator('button:has-text("异步导出")').first()
      const expClicked = await expBtn
        .click({ timeout: 3000 })
        .then(() => true)
        .catch(() => false)
      const expResp = expClicked ? await expRespP : null
      const expJudge = expClicked ? await submitResponseOk(expResp) : { ok: false, why: '按钮不可见/点不动' }
      record(M, '用户管理: 「异步导出」点击提交后台任务成功', expJudge.ok, expJudge.why)

      const impBtn = page.locator('button:has-text("异步导入")').first()
      const impClicked = await impBtn
        .click({ timeout: 3000 })
        .then(() => true)
        .catch(() => false)
      await sleep(500)
      const impTitle = await page
        .locator('.el-dialog:visible .el-dialog__title')
        .first()
        .innerText()
        .catch(() => '')
      const impOk = impClicked && impTitle.includes('异步导入')
      record(
        M,
        '用户管理: 「异步导入」打开异步导入对话框',
        impOk,
        impOk ? '' : `clicked=${impClicked} title=${impTitle}`
      )
      if (impClicked) await closeDialog(page)
    }

    // ---------- 2. /system/role：异步导入 ----------
    if (await openPage('/system/role', '角色管理（异步导入）')) {
      const impBtn = page.locator('button:has-text("异步导入")').first()
      const impClicked = await impBtn
        .click({ timeout: 3000 })
        .then(() => true)
        .catch(() => false)
      await sleep(500)
      const impTitle = await page
        .locator('.el-dialog:visible .el-dialog__title')
        .first()
        .innerText()
        .catch(() => '')
      const impOk = impClicked && impTitle.includes('异步导入')
      record(
        M,
        '角色管理: 「异步导入」打开异步导入对话框',
        impOk,
        impOk ? '' : `clicked=${impClicked} title=${impTitle}`
      )
      if (impClicked) await closeDialog(page)
    }

    // ---------- 3. /system/dept：异步导入 ----------
    if (await openPage('/system/dept', '部门管理（异步导入）')) {
      const impBtn = page.locator('button:has-text("异步导入")').first()
      const impClicked = await impBtn
        .click({ timeout: 3000 })
        .then(() => true)
        .catch(() => false)
      await sleep(500)
      const impTitle = await page
        .locator('.el-dialog:visible .el-dialog__title')
        .first()
        .innerText()
        .catch(() => '')
      const impOk = impClicked && impTitle.includes('异步导入')
      record(
        M,
        '部门管理: 「异步导入」打开异步导入对话框',
        impOk,
        impOk ? '' : `clicked=${impClicked} title=${impTitle}`
      )
      if (impClicked) await closeDialog(page)
    }

    // ---------- 4. /system/post：异步导入 ----------
    if (await openPage('/system/post', '岗位管理（异步导入）')) {
      const impBtn = page.locator('button:has-text("异步导入")').first()
      const impClicked = await impBtn
        .click({ timeout: 3000 })
        .then(() => true)
        .catch(() => false)
      await sleep(500)
      const impTitle = await page
        .locator('.el-dialog:visible .el-dialog__title')
        .first()
        .innerText()
        .catch(() => '')
      const impOk = impClicked && impTitle.includes('异步导入')
      record(
        M,
        '岗位管理: 「异步导入」打开异步导入对话框',
        impOk,
        impOk ? '' : `clicked=${impClicked} title=${impTitle}`
      )
      if (impClicked) await closeDialog(page)
    }

    // ---------- 5. /system/dict：字典类型 → 异步导入 ----------
    if (await openPage('/system/dict', '字典类型（异步导入）')) {
      const impBtn = page.locator('button:has-text("异步导入")').first()
      const impClicked = await impBtn
        .click({ timeout: 3000 })
        .then(() => true)
        .catch(() => false)
      await sleep(500)
      const impTitle = await page
        .locator('.el-dialog:visible .el-dialog__title')
        .first()
        .innerText()
        .catch(() => '')
      const impOk = impClicked && impTitle.includes('异步导入')
      record(
        M,
        '字典类型: 「异步导入」打开异步导入对话框',
        impOk,
        impOk ? '' : `clicked=${impClicked} title=${impTitle}`
      )
      if (impClicked) await closeDialog(page)
    }

    // ---------- 6. /system/dict-data/index/1：字典数据 → 异步导入 ----------
    if (await openPage('/system/dict-data/index/1', '字典数据（异步导入）')) {
      const impBtn = page.locator('button:has-text("异步导入")').first()
      const impClicked = await impBtn
        .click({ timeout: 3000 })
        .then(() => true)
        .catch(() => false)
      await sleep(500)
      const impTitle = await page
        .locator('.el-dialog:visible .el-dialog__title')
        .first()
        .innerText()
        .catch(() => '')
      const impOk = impClicked && impTitle.includes('异步导入')
      record(
        M,
        '字典数据: 「异步导入」打开异步导入对话框',
        impOk,
        impOk ? '' : `clicked=${impClicked} title=${impTitle}`
      )
      if (impClicked) await closeDialog(page)
    }

    // ---------- 7. /system/config：参数配置 → 异步导入 ----------
    if (await openPage('/system/config', '参数配置（异步导入）')) {
      const impBtn = page.locator('button:has-text("异步导入")').first()
      const impClicked = await impBtn
        .click({ timeout: 3000 })
        .then(() => true)
        .catch(() => false)
      await sleep(500)
      const impTitle = await page
        .locator('.el-dialog:visible .el-dialog__title')
        .first()
        .innerText()
        .catch(() => '')
      const impOk = impClicked && impTitle.includes('异步导入')
      record(
        M,
        '参数配置: 「异步导入」打开异步导入对话框',
        impOk,
        impOk ? '' : `clicked=${impClicked} title=${impTitle}`
      )
      if (impClicked) await closeDialog(page)
    }

    // ---------- 8. /system/file：批量下载（先勾首行，再点按钮） ----------
    if (await openPage('/system/file', '文件管理（批量下载）', 2200)) {
      const rowReady = await page
        .locator('.app-container .el-table__body .el-table__row')
        .first()
        .waitFor({ state: 'visible', timeout: 8000 })
        .then(() => true)
        .catch(() => false)
      const checked = rowReady ? await checkRow(page, 0) : false
      const dlRespP = page
        .waitForResponse((r) => r.url().includes('/system/file/batch-download') && r.request().method() === 'POST', {
          timeout: 15000
        })
        .catch(() => null)
      const dlBtn = page.locator('button:has-text("批量下载")').first()
      const dlClicked = await dlBtn
        .click({ timeout: 3000 })
        .then(() => true)
        .catch(() => false)
      const dlResp = dlClicked ? await dlRespP : null
      let dlJudge = { ok: false, why: '按钮不可见/点不动' }
      if (dlClicked) {
        if (!dlResp) {
          dlJudge = { ok: false, why: `勾选=${checked} 未捕获到 /system/file/batch-download 响应` }
        } else {
          const ct = (dlResp.headers()['content-type'] || '').toLowerCase()
          const ok = dlResp.status() === 200 && (ct.includes('zip') || ct.includes('octet-stream'))
          dlJudge = { ok, why: ok ? '' : `勾选=${checked} HTTP ${dlResp.status()} content-type=${ct}` }
        }
      }
      record(M, '文件管理: 「批量下载」勾选后提交下载请求成功', dlJudge.ok, dlJudge.why)
    }

    // ---------- 9. /system/log/operlog：异步导出（字段选择对话框 → 确定导出） ----------
    if (await openPage('/system/log/operlog', '操作日志（异步导出）')) {
      const opBtn = page.locator('button:has-text("异步导出")').first()
      const opClicked = await opBtn
        .click({ timeout: 3000 })
        .then(() => true)
        .catch(() => false)
      await sleep(500)
      const dlgTitle = await page
        .locator('.el-dialog:visible .el-dialog__title')
        .first()
        .innerText()
        .catch(() => '')
      const dlgOk = opClicked && dlgTitle.includes('选择导出字段')
      const opRespP = page
        .waitForResponse((r) => r.url().includes('/system/async-task/submit') && r.request().method() === 'POST', {
          timeout: 8000
        })
        .catch(() => null)
      const confirmOk = dlgOk ? await clickDialogBtn(page, '确定导出') : false
      const opResp = confirmOk ? await opRespP : null
      const opJudge = confirmOk
        ? await submitResponseOk(opResp)
        : { ok: false, why: `clicked=${opClicked} dialog=${dlgOk} confirm=${confirmOk}` }
      record(M, '操作日志: 「异步导出」字段确认后提交后台任务成功', opJudge.ok, opJudge.why)
      if (dlgOk && !opJudge.ok) await closeDialog(page)
    }

    // ---------- 10. /system/webHook/log：重放死信 + 异步导出 ----------
    if (await openPage('/system/webHook/log', 'WebHook 日志（重放死信/异步导出）')) {
      const replayRespP = page
        .waitForResponse(
          (r) => r.url().includes('/monitor/webHook/log/dead-letter/retry') && r.request().method() === 'POST',
          { timeout: 10000 }
        )
        .catch(() => null)
      const replayBtn = page.locator('button:has-text("重放死信")').first()
      const replayClicked = await replayBtn
        .click({ timeout: 3000 })
        .then(() => true)
        .catch(() => false)
      if (replayClicked) {
        await sleep(400)
        const boxVisible = await page
          .locator('.el-message-box:visible')
          .first()
          .isVisible()
          .catch(() => false)
        const confirmClicked = boxVisible ? await clickMessageBoxBtn(page, 'confirm') : false
        const replayResp = confirmClicked ? await replayRespP : null
        let j = null
        try {
          j = replayResp ? await replayResp.json() : null
        } catch {
          /* 非 JSON：按 HTTP 状态报 */
        }
        const ok = !!(replayResp && replayResp.status() === 200 && j && j.code === 200)
        record(
          M,
          'WebHook 日志: 「重放死信」确认后提交重放请求成功',
          ok,
          ok
            ? ''
            : `boxVisible=${boxVisible} confirm=${confirmClicked} HTTP=${replayResp ? replayResp.status() : 'none'}`
        )
      } else {
        record(M, 'WebHook 日志: 「重放死信」按钮可点击', false, '按钮不可见/点不动')
      }

      const expRespP = page
        .waitForResponse((r) => r.url().includes('/system/async-task/submit') && r.request().method() === 'POST', {
          timeout: 8000
        })
        .catch(() => null)
      const expBtn = page.locator('button:has-text("异步导出")').first()
      const expClicked = await expBtn
        .click({ timeout: 3000 })
        .then(() => true)
        .catch(() => false)
      const expResp = expClicked ? await expRespP : null
      const expJudge = expClicked ? await submitResponseOk(expResp) : { ok: false, why: '按钮不可见/点不动' }
      record(M, 'WebHook 日志: 「异步导出」点击提交后台任务成功', expJudge.ok, expJudge.why)
    }

    // ---------- 11. /monitor/logininfor：异步导出 ----------
    if (await openPage('/monitor/logininfor', '登录日志（异步导出）')) {
      const expRespP = page
        .waitForResponse((r) => r.url().includes('/system/async-task/submit') && r.request().method() === 'POST', {
          timeout: 8000
        })
        .catch(() => null)
      const expBtn = page.locator('button:has-text("异步导出")').first()
      const expClicked = await expBtn
        .click({ timeout: 3000 })
        .then(() => true)
        .catch(() => false)
      const expResp = expClicked ? await expRespP : null
      const expJudge = expClicked ? await submitResponseOk(expResp) : { ok: false, why: '按钮不可见/点不动' }
      record(M, '登录日志: 「异步导出」点击提交后台任务成功', expJudge.ok, expJudge.why)
    }

    // ---------- 12. /monitor/observability：链路追踪 Tab → 清空链路 ----------
    if (await openPage('/monitor/observability', '运行监控（清空链路）', 2000)) {
      const traceTab = page.locator('.el-tabs__item:has-text("链路追踪")').first()
      const tabOk = await traceTab
        .click({ timeout: 3000 })
        .then(() => true)
        .catch(() => false)
      await sleep(800)
      const clearRespP = page
        .waitForResponse((r) => r.url().includes('/monitor/trace/clear') && r.request().method() === 'DELETE', {
          timeout: 8000
        })
        .catch(() => null)
      const clearBtn = page.locator('button:has-text("清空链路")').first()
      const clearClicked = await clearBtn
        .click({ timeout: 3000 })
        .then(() => true)
        .catch(() => false)
      await sleep(400)
      const boxText = await page
        .locator('.el-message-box:visible')
        .first()
        .innerText()
        .catch(() => '')
      const confirmClicked = clearClicked ? await clickMessageBoxBtn(page, 'confirm') : false
      const clearResp = confirmClicked ? await clearRespP : null
      let j = null
      try {
        j = clearResp ? await clearResp.json() : null
      } catch {
        /* 非 JSON：按 HTTP 状态报 */
      }
      const ok = !!(clearResp && clearResp.status() === 200 && j && j.code === 200)
      record(
        M,
        '运行监控: 「清空链路」确认后清空请求成功',
        ok,
        ok
          ? ''
          : `tab=${tabOk} boxTextMatch=${boxText.includes('确认清空')} confirm=${confirmClicked} HTTP=${clearResp ? clearResp.status() : 'none'}`
      )
    }

    // ---------- 13. /monitor/task：导出模板/订阅 对话框 ----------
    if (await openPage('/monitor/task', '任务中心（导出模板/订阅）', 2000)) {
      const presetBtn = page.locator('button:has-text("导出模板/订阅")').first()
      const presetClicked = await presetBtn
        .click({ timeout: 3000 })
        .then(() => true)
        .catch(() => false)
      await sleep(700)
      const presetTitle = await page
        .locator('.el-dialog:visible .el-dialog__title')
        .first()
        .innerText()
        .catch(() => '')
      const presetOk = presetClicked && presetTitle.includes('导出模板与定时订阅')
      record(
        M,
        '任务中心: 「导出模板/订阅」打开导出模板与定时订阅对话框',
        presetOk,
        presetOk ? '' : `clicked=${presetClicked} title=${presetTitle}`
      )
      if (presetClicked) await closeDialog(page)
    }

    // ---------- 14. /system/flow/todo：全部单据 Tab → 异步导出 ----------
    if (await openPage('/system/flow/todo', '审批中心（异步导出）', 2000)) {
      const allTab = page.locator('.el-tabs__item:has-text("全部单据")').first()
      const allTabOk = await allTab
        .click({ timeout: 3000 })
        .then(() => true)
        .catch(() => false)
      await sleep(800)
      const expRespP = page
        .waitForResponse((r) => r.url().includes('/system/async-task/submit') && r.request().method() === 'POST', {
          timeout: 8000
        })
        .catch(() => null)
      const expBtn = page.locator('button:has-text("异步导出")').first()
      const expClicked = await expBtn
        .click({ timeout: 3000 })
        .then(() => true)
        .catch(() => false)
      const expResp = expClicked ? await expRespP : null
      const expJudge = expClicked
        ? await submitResponseOk(expResp)
        : { ok: false, why: `allTab=${allTabOk} 按钮不可见/点不动` }
      record(M, '审批中心: 「异步导出」点击提交后台任务成功', expJudge.ok, expJudge.why)
    }

    // ---------- 15. /system/log/auditChange：异步导出 ----------
    if (await openPage('/system/log/auditChange', '审计变更（异步导出）')) {
      const expRespP = page
        .waitForResponse((r) => r.url().includes('/system/async-task/submit') && r.request().method() === 'POST', {
          timeout: 8000
        })
        .catch(() => null)
      const expBtn = page.locator('button:has-text("异步导出")').first()
      const expClicked = await expBtn
        .click({ timeout: 3000 })
        .then(() => true)
        .catch(() => false)
      const expResp = expClicked ? await expRespP : null
      const expJudge = expClicked ? await submitResponseOk(expResp) : { ok: false, why: '按钮不可见/点不动' }
      record(M, '审计变更: 「异步导出」点击提交后台任务成功', expJudge.ok, expJudge.why)
    }

    // 收尾：确认弹窗/对话框没有残留遮挡（泄漏的遮罩会让后续用例全红）
    const leftover = await page
      .locator('.el-message-box__wrapper:visible, .el-dialog:visible')
      .count()
      .catch(() => 0)
    record(M, '新增工具栏动作: 用例结束后无残留对话框遮挡', leftover === 0, leftover ? `残留 ${leftover} 个` : '')

    checkConsoleErrors(consoleErrors, pageErrors, M)
  }
}

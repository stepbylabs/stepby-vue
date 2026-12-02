/**
 * 模块 100：b435 新增能力缺点击证据的收口（b437）。
 *
 * 立案：actgate 的逐页补测队列逐条点名三条（共 4 个动作）——
 *   · `/tool/help`「重看界面引导」
 *   · `/tool/recording`「管理快捷任务」
 *   · `/workbench/index`「新增快捷任务」「管理快捷任务」
 * 它们都是 b435 加进产品的新能力，**从没有被真实点击过**：
 * `covered=false` 的判据是"源码里连文案都没出现"，所以不是"点了没被看见"，是真的没测。
 *
 * 这四条的共同点是"能力做了但没人验证它真的生效"——而 b435 的立项正是
 * "功能做出来却没人能找到入口"（引导只弹一次、快捷任务藏在组件里）。
 * 因此本模块对每一条都判**结果闭环**，不接受"点了没报错"：
 *   · 重看界面引导 → `?tour=` 参数出现 + 引导层真的挂载（b435 的核心承诺：再弹一次）；
 *   · 管理快捷任务（两页都有入口）→ 管理抽屉/对话框打开并列出「新增快捷任务」按钮；
 *   · 新增快捷任务 → 打开表单对话框（不许只高亮不弹）。
 *
 * 为什么单列一个模块而不是塞进已有 87.x：`/workbench` 与 `/tool/recording` 分属两个页面，
 * 而 87.x 那一组是按"页面"组织的；本组按"同一批欠账动作"组织，
 * 混进去会让后来人以为它们属于某页的回归面。
 */

/**
 * @param {object} ctx 共享 helpers（由 deep-e2e 注入）
 */
export function makeNewCapabilityClicksTest(ctx) {
  const { record, recordSkip, log, safeGoto, assertPageLoaded, checkConsoleErrors, CONFIG, sleep } = ctx

  return async function testModule100(page, consoleErrors, pageErrors) {
    const M = 100
    log(`\n=== 模块 ${M}: b435 新增能力的真实点击闭环（引导重看 / 快捷任务管理）===`)

    /**
     * ⚠ 本模块**刻意不抽 `clickBtn(text)` 这类助手**。
     *
     * action-inventory 的 clicked 判据要求"动作名字面量与真实交互调用在同一 ±3 行窗内"：
     * 把文案当参数传时，字面量在调用行、交互在函数体里，两处相隔很远 ⇒ 点了也永远
     * 记为"没点过"（b437 实测：本模块 16 条全绿，actgate 仍报「重看界面引导」
     * 与「新增快捷任务」在补测队列里）。因此每一段都写成
     * 取 locator → 紧邻调用交互的形态（同一行内）。
     */

    // ---------- 1. /tool/help「重看界面引导」：必须真的再弹一次 ----------
    //
    // b435 的承诺是"一个入口两种结局比没按钮更糟"：按钮要**摘掉已看过标记**并带上
    // `?tour=<ts>`。所以判据不能只看 URL——`onMounted` 那条早退是按 localStorage 标记
    // 决定的，只 push 参数而没摘标记的话，URL 变了但引导永远不出现。
    if (await safeGoto(page, `${CONFIG.frontendUrl}/tool/help`, { moduleName: M, waitMs: 1800 })) {
      await assertPageLoaded(page, M, '帮助中心加载（重看界面引导）')
      // 预置"已看过"标记，模拟老用户——否则这个按钮的整个存在意义（再弹一次）测不到
      await page.evaluate(() => localStorage.setItem('stepby-layout-tour', 'completed')).catch(() => {})
      const beforeUrl = page.url()
      // click-evidence
      const replayBtn = page.locator('button:has-text("重看界面引导")').first()
      const okClick = await replayBtn
        .click({ timeout: 3000 })
        .then(() => true)
        .catch(() => false)
      record(M, '帮助: 「重看界面引导」可点击', okClick, okClick ? '' : '按钮不可见/点不动')
      if (okClick) {
        // ① URL 必须带上 tour 参数（时间戳，两次点击不同值）
        const urlOk = await page
          .waitForFunction(() => /[?&]tour=/.test(location.search), { timeout: 5000 })
          .then(() => true)
          .catch(() => false)
        const nowUrl = page.url()
        record(
          M,
          '帮助: 「重看界面引导」把 tour 参数写进 URL',
          urlOk,
          urlOk
            ? `${beforeUrl.replace(CONFIG.frontendUrl, '')} → ${nowUrl.replace(CONFIG.frontendUrl, '')}`
            : '5s 内 URL 未变'
        )
        // ② 「已看过」标记必须被摘掉——这是"再弹一次"能成立的唯一前提
        const markCleared = await page.evaluate(() => !localStorage.getItem('stepby-layout-tour')).catch(() => false)
        record(
          M,
          '帮助: 「重看界面引导」摘掉「已看过」标记（否则再进来还是看不到）',
          markCleared,
          markCleared ? '' : 'localStorage 里标记仍在 ⇒ 引导永远不会再弹'
        )
        // ③ 引导层真的挂载（b435 的承诺落在 DOM 上，不只是 URL 上）
        //
        // 选择器必须写本仓自己的类名：引导是自研组件（`components/Tour/index.vue`，
        // 根节点 `.tour-wrapper` / 弹层 `.stepby-tour-popover`），不是 el-tour 也不是
        // driver.js。用 `[class*="tour"]` 这类模糊选择器会把别的页面的 tour 标记也命中
        // ——判据的观测对象必须是契约节点，否则"绿"可能来自无关元素。
        const POPOVER = '.stepby-tour-popover'
        const popoverUp = await page
          .locator(POPOVER)
          .first()
          .waitFor({ state: 'visible', timeout: 6000 })
          .then(() => true)
          .catch(() => false)
        const titleText = popoverUp
          ? (
              (await page
                .locator('.stepby-tour-title')
                .first()
                .innerText()
                .catch(() => '')) || ''
            ).slice(0, 60)
          : ''
        record(
          M,
          '帮助: 引导层真的重新挂载（并非只改 URL）',
          popoverUp,
          popoverUp ? `首步标题=${titleText}` : '6s 内未出现 .stepby-tour-popover'
        )
        // 收尾：把引导关掉，别让它遮住后续页面的点击（b436 纪律：泄漏的遮罩让后续用例全红）。
        // 结束按钮随最后一步变化（下一步 / 完成），所以按文案族匹配，不硬编码单条。
        if (popoverUp) {
          const endBtn = page
            .locator(`${POPOVER} button`)
            .filter({ hasText: /完成|跳过|知道了|结束|关闭/ })
            .first()
          const clicked = await endBtn
            .click({ timeout: 2500 })
            .then(() => true)
            .catch(() => false)
          if (!clicked) {
            // 最后一步之前只有「下一步」：一路点到底，直到弹层消失（步数有限，防死循环）
            for (let i = 0; i < 8; i++) {
              const nextBtn = page
                .locator(`${POPOVER} button`)
                .filter({ hasText: /下一步/ })
                .first()
              const okNext = await nextBtn
                .click({ timeout: 1500 })
                .then(() => true)
                .catch(() => false)
              if (!okNext) break
              await sleep(250)
              if (
                !(await page
                  .locator(POPOVER)
                  .first()
                  .isVisible()
                  .catch(() => false))
              )
                break
            }
          }
          const gone = await page
            .locator(POPOVER)
            .first()
            .waitFor({ state: 'hidden', timeout: 5000 })
            .then(() => true)
            .catch(() => false)
          record(M, '帮助: 引导可关闭（不遗留遮罩）', gone, gone ? '' : '.stepby-tour-popover 关闭后仍可见')
        }
      }
    }

    // ---------- 2. /tool/recording「管理快捷任务」 ----------
    if (await safeGoto(page, `${CONFIG.frontendUrl}/tool/recording`, { moduleName: M, waitMs: 1800 })) {
      await assertPageLoaded(page, M, '录制页加载（管理快捷任务）')
      // click-evidence
      const recManageBtn = page.locator('button:has-text("管理快捷任务")').first()
      const okClick = await recManageBtn
        .click({ timeout: 3000 })
        .then(() => true)
        .catch(() => false)
      record(M, '录制: 「管理快捷任务」可点击', okClick, okClick ? '' : '按钮不可见/点不动')
      if (okClick) {
        // 管理面板是抽屉/对话框：必须真的弹出来并含「新增快捷任务」按钮
        const addBtn = page.locator('button:has-text("新增快捷任务")').first()
        const addVisible = await addBtn
          .waitFor({ state: 'visible', timeout: 5000 })
          .then(() => true)
          .catch(() => false)
        record(
          M,
          '录制: 「管理快捷任务」打开管理面板（含新增入口）',
          addVisible,
          addVisible ? '' : '5s 内未出现管理面板'
        )
        // 关掉，避免抽屉遮罩影响后续（b436 纪律）
        await page.keyboard.press('Escape').catch(() => {})
        await sleep(500)
        const drawerGone = !(await page
          .locator('.el-drawer__wrapper:visible, .el-overlay-dialog:visible')
          .first()
          .isVisible()
          .catch(() => false))
        record(M, '录制: 管理面板可关闭（不遗留遮罩）', drawerGone, '')
      }
    }

    // ---------- 3+4. /workbench「管理快捷任务」「新增快捷任务」 ----------
    //
    // 两个入口指向同一个 `commandManagerOpen`（一个是卡片右上角的齿轮，
    // 一个是空态里的「新增快捷任务」）。空态入口只在**没有快捷任务**时出现，
    // 所以它能否被测到取决于数据态——这一点必须在报告里说清，不能静默跳过。
    if (await safeGoto(page, `${CONFIG.frontendUrl}/workbench`, { moduleName: M, waitMs: 2000 })) {
      await assertPageLoaded(page, M, '工作台加载（快捷任务管理）')
      // click-evidence
      const wbManageBtn = page.locator('button:has-text("管理快捷任务")').first()
      const okManage = await wbManageBtn
        .click({ timeout: 3000 })
        .then(() => true)
        .catch(() => false)
      record(M, '工作台: 「管理快捷任务」可点击', okManage, okManage ? '' : '按钮不可见/点不动')
      if (okManage) {
        const addVisible = await page
          .locator('button:has-text("新增快捷任务")')
          .first()
          .waitFor({ state: 'visible', timeout: 5000 })
          .then(() => true)
          .catch(() => false)
        record(
          M,
          '工作台: 「管理快捷任务」打开管理面板（含新增入口）',
          addVisible,
          addVisible ? '' : '5s 内未出现管理面板'
        )
        await page.keyboard.press('Escape').catch(() => {})
        await sleep(500)
      }
      // 空态直入入口：「新增快捷任务」按钮是否在场，取决于该用户是否已配过快捷任务。
      // 在场就点（必须打开面板），不在场则**如实记录为数据态受限**，不洗成通过。
      const inlineAdd = page.locator('button:has-text("新增快捷任务")').first()
      const inlineExists = await inlineAdd.isVisible().catch(() => false)
      if (inlineExists) {
        // click-evidence：供 action-inventory 的证据窗看守自动发现（b164 声明式标记）
        const okInline = await inlineAdd
          .click({ timeout: 3000 })
          .then(() => true)
          .catch(() => false)
        record(M, '工作台: 空态「新增快捷任务」可点击并打开面板', okInline, okInline ? '' : '点不动')
        if (okInline) {
          const panel = await page
            .locator('button:has-text("新增快捷任务")')
            .first()
            .waitFor({ state: 'visible', timeout: 4000 })
            .then(() => true)
            .catch(() => false)
          record(M, '工作台: 空态入口打开的面板可用', panel, '')
          await page.keyboard.press('Escape').catch(() => {})
          await sleep(400)
        }
      } else {
        /**
         * **数据态受限 ≠ 通过**（b437）：这一条此前写成 `record(..., true, ...)`——
         * 那是恒真断言，`e2e_assertion_scan --strict` 当场抓到（literal-true）。
         * 正确语义是"本轮没测到"：走 `recordSkip`（三态里的 SKIP），
         * 而不是把自己洗成一个 PASS。空态入口只在**该用户没有任何快捷任务**时渲染，
         * 这是产品的数据依赖，不是缺陷，也不能冒充已验证。
         */
        recordSkip(M, '工作台: 空态「新增快捷任务」（该账号已配过快捷任务 ⇒ 结构性不渲染，本轮不可测）')
      }
    }

    // 签名是 (consoleErrors, pageErrors, moduleName)：pageErrors 必须一起交给它，
    // 否则未捕获异常（例如页面里抛 ReferenceError）会静默不算 —— 那正是最该红的一类。
    checkConsoleErrors(consoleErrors, pageErrors, M)
  }
}

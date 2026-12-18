/**
 * 通知公告共享状态 Store
 *
 * 设计目标：
 * 1. 解决 HeaderNotice 与 notice-center / notice CRUD 之间的状态联动问题
 *    （公告 CRUD 后 HeaderNotice 不刷新、通知中心已读后 HeaderNotice 不联动）
 * 2. 统一管理"顶部公告列表 + 未读数 + 当前用户已读 ID 集合"共享状态
 * 3. 提供跨组件的"标记已读"操作，自动更新本地状态，避免各组件重复维护
 *
 * 状态流向：
 * - HeaderNotice.vue: 订阅 topNotices + unreadCount，渲染铃铛气泡 + 弹层列表
 * - notice-center/index.vue: 使用 listNotice 分页查询，readIds / unreadCount 订阅本 store
 * - notice/index.vue（CRUD）: onAfterSubmit / onAfterDelete 调用 refreshTopNotices()
 *    触发 HeaderNotice 重新拉取最新公告列表
 *
 * 登出清理：user.ts logOut() 调用 noticeStore.clearAll() 重置状态
 */
import { defineStore } from 'pinia'
import { listNoticeTop, markNoticeRead, markNoticeReadAll, markAllUnreadNoticeRead } from '@/api/system/notice'
import type { SysNotice } from '@/types/api/system/notice'

interface NoticeState {
  /** 顶部公告列表（HeaderNotice 铃铛用，最多 10 条） */
  topNotices: SysNotice[]
  /** 当前用户未读公告数（全量，不限 top 10） */
  unreadCount: number
  /**
   * 可见公告总数（`status='0'`，与 `list?status=0` 的 total 同源）
   *
   * 通知中心顶部三张卡片需要"全部 / 未读 / 已读"三个自洽的数。列表的 `total` 会随筛选
   * 变化（'未读' 档下它就是未读数），拿它减 unreadCount 会算出"已读 0"——所以分母由
   * `listTop.totalCount` 在同一次往返里下发（b80）。
   */
  totalCount: number
  /** 当前用户已读公告 ID 集合（用于跨组件判断 isRead） */
  readIds: Set<number>
  /** 是否正在加载顶部公告 */
  loading: boolean
  /**
   * 最近一次刷新是否失败（b96）。
   *
   * 与 `topNotices.length === 0` 分开存：接口失败时列表同样是空的，但"加载失败"与
   * "真的没有公告"对用户是两件事（b90 §2：失败态不得伪装成空态）。失败时**不清空**
   * 已有列表（旧数据比空白更有用），但页面必须显示"刷新失败 + 重试"。
   */
  loadFailed: boolean
  /** P1 修复: 进行中的刷新 Promise，用于消除竞态条件 */
  refreshPromise: Promise<void> | null
  /** 在途期间又来了"代表新事件"的刷新请求（WS 公告帧），当前轮结束后必须补一轮 */
  refreshQueued: boolean
  /**
   * b614：读状态写操作序号与在途计数。
   *
   * 乐观已读（markRead / markBatchRead / markAllUnreadRead）与列表刷新并行时，刷新响应
   * 可能读的是写提交前的旧数据集：直接落地会把乐观已读/清零的未读数倒回旧值。写操作
   * 序号用于识别"刷新在途时有写发生"，在途计数用于把快照延后到写结算后再落地。
   */
  mutationSeq: number
  pendingReadMutations: number
  /** b614：是否有刷新因在途读状态写被推迟，写结算后由 _endReadMutation 补刷一次 */
  refreshDeferred: boolean
  /** b614：有写成功且需要写提交后的 trailing 刷新，待所有在途写结算后触发一次 */
  refreshTrailingPending: boolean
  /**
   * 会话内服务端状态版本（b552）：每次 refreshTopNotices 成功落地服务端返回的
   * topNotices/unreadCount/readIds 时递增。乐观已读在途期间若已有更新的服务端快照落地，
   * 失败回滚必须放弃旧快照（否则把更新后的列表/未读数倒回请求前）。
   */
  stateVersion: number
  /**
   * 会话代次（b272，与 b253 dict.epoch / b257 apiCache.sessionEpoch 同族）：clearAll 在
   * 登出/换号时递增，令旧账号**在途**的 listNoticeTop 响应回写失效。clearAll 只能清
   * 已落地的状态字段，动不了在途闭包——旧账号的响应 resolve 后若不判代次，
   * topNotices/unreadCount/readIds 会被整个写回新会话（跨账号数据污染），且污染后
   * HeaderNotice 的"空列表才重取"判据不再成立，新账号的铃铛永远停在上一个账号的公告。
   */
  sessionEpoch: number
}

const useNoticeStore = defineStore('notice', {
  state: (): NoticeState => ({
    topNotices: [],
    unreadCount: 0,
    totalCount: 0,
    readIds: new Set<number>(),
    loading: false,
    loadFailed: false,
    refreshPromise: null,
    refreshQueued: false,
    mutationSeq: 0,
    pendingReadMutations: 0,
    refreshDeferred: false,
    refreshTrailingPending: false,
    stateVersion: 0,
    sessionEpoch: 0
  }),
  getters: {
    /** 判断指定公告是否已读 */
    isRead:
      (state) =>
      (noticeId: number): boolean =>
        state.readIds.has(noticeId),
    /**
     * 已读数 = 可见总数 − 未读数（两个数都由 `listTop` 同一次往返下发，同一谓词产出）。
     *
     * 减法放在 store 而不是页面模板里：卡片要显示的不是"当前筛选结果的总数减角标"
     * （'未读' 档下列表 total 就是未读数，减出来恒为 0）。钳到 0 只是最后一道防线——
     * 真出现负数说明两个计数分家了，那属于后端判据要抓的事（集成测试里有同源等式）。
     */
    readCount: (state): number => Math.max(0, state.totalCount - state.unreadCount)
  },
  actions: {
    /** 内部使用：登记一次读状态写操作（先于乐观状态变更调用） */
    _beginReadMutation() {
      this.mutationSeq += 1
      this.pendingReadMutations += 1
    },
    /**
     * 内部使用：读状态写操作结算（成功/失败均调用）。
     * - 若刷新因"请求在途时发生了写"被判为陈旧并推迟（refreshDeferred），最后一个写
     *   结算后补刷一轮；
     * - 若写成功且期间已有刷新落地/仍在途（trailingRefresh），补一轮 trailing 取到
     *   写提交后的服务端快照，避免"写前读到的响应"把已读状态停留在旧值；
     * - markAllUnreadRead 会显式等待自己的 trailing 刷新，可传 autoRefresh=false。
     */
    _endReadMutation(epochAtStart: number, autoRefresh = true, trailingRefresh = false) {
      if (this.sessionEpoch !== epochAtStart) return
      // 并发写中先成功的一方可能不是最后一个结算者：把 trailing 需求持久到共享标记，
      // 否则后续写失败/静默结算时会把先成功写所需的提交后刷新丢掉。
      if (trailingRefresh) this.refreshTrailingPending = true
      if (this.pendingReadMutations > 0) this.pendingReadMutations -= 1
      if (this.pendingReadMutations === 0 && autoRefresh && (this.refreshDeferred || this.refreshTrailingPending)) {
        this.refreshDeferred = false
        this.refreshTrailingPending = false
        void this.refreshTopNotices(true).catch(() => {})
      }
    },
    /**
     * 刷新顶部公告列表 + 未读数 + 已读 ID 集合
     *
     * 调用时机：
     * - HeaderNotice 组件挂载时
     * - 公告 CRUD（notice/index.vue onAfterSubmit / onAfterDelete）后
     * - 通知中心（notice-center）列表加载后同步已读状态
     * - 登录后（由 HeaderNotice 触发）
     *
     * P1 修复: 使用 promise reuse 模式消除竞态条件。
     * 当多个调用者并发触发 refreshTopNotices 时，它们共享同一个 Promise，
     * 避免旧请求返回后覆盖新请求的结果，同时保证所有调用者都能拿到最新数据。
     *
     * @param trailing 本次调用是否代表一次**新事件**（WS 公告帧）而不是"我也要一份当前数据"。
     *   WS 推送可能在刷新在途时到达，而在途请求读的是事件之前的数据集 —— 直接复用它的
     *   promise 会把这次变更静默吞掉（铃铛少 1 直到下次交互）。trailing=true 时在当前轮
     *   结束后补取一轮，把"事件到达"这件事真正落到状态上；默认 false 保住并发去重
     *   （挂载期多个组件同时请求只打一次，request-storm 的密度也不会因补刷而漂）。
     */
    async refreshTopNotices(trailing = false): Promise<void> {
      // P1 修复: 复用进行中的 Promise，避免竞态条件
      if (this.refreshPromise) {
        if (trailing) this.refreshQueued = true
        return this.refreshPromise
      }
      this.refreshDeferred = false
      this.refreshTrailingPending = false
      this.refreshPromise = (async () => {
        // b272：在途判活票——闭包开头记录代次，写回前对表；clearAll 递增代次后，
        // 旧账号在途响应的回写整体作废（不写任何状态字段，也不续跑补刷循环）。
        const epochAtStart = this.sessionEpoch
        const alive = () => this.sessionEpoch === epochAtStart
        try {
          do {
            this.refreshQueued = false
            const seqAtStart = this.mutationSeq
            this.loading = true
            const res = await listNoticeTop()
            if (!alive()) return
            if (this.mutationSeq !== seqAtStart) {
              // 请求在途时发生了读状态写：这份响应早于写提交，不能覆盖乐观状态。
              // 写仍在途则丢弃本轮、等写结算后补刷；写已结算则立即重取（沿用本轮 promise）。
              if (this.pendingReadMutations > 0) {
                this.refreshDeferred = true
                return
              }
              this.refreshQueued = true
              continue
            }
            this.topNotices = res.data || []
            this.unreadCount =
              res.unreadCount !== undefined
                ? res.unreadCount
                : this.topNotices.filter((n: SysNotice) => !n.isRead).length
            // 缺字段按 0 fail-safe（与 unreadCount 同口径：宁可不显示数字，也不显示来路不明的数）
            this.totalCount = res.totalCount !== undefined ? res.totalCount : 0
            // 同步 readIds：listTop 返回的每条公告带 isRead 字段
            this.readIds = new Set(
              this.topNotices.filter((n: SysNotice) => n.isRead).map((n: SysNotice) => n.noticeId as number)
            )
            this.loadFailed = false
            this.stateVersion++
          } while (this.refreshQueued && alive())
        } catch (e) {
          if (!alive()) {
            // 会话已切换：旧账号的失败归因不得进新会话（新会话的失败由它自己的请求登记）
            return
          }
          // 失败留痕并保留旧列表：调用方（HeaderNotice）据此渲染失败态与重试入口。
          // 拒绝继续上抛——调用方仍要能感知失败（不允许把错误吞成"刷新完成"）。
          this.loadFailed = true
          throw e
        } finally {
          // 只在会话未切换时收尾：clearAll 已把 refreshPromise/loading 置回空/关闭（或新会话
          // 已发起新一轮刷新）——旧闭包不得清掉不属于自己的 refreshPromise，也不得把新会话
          // 正在进行的请求 loading 提前熄灭（b552）。
          if (alive()) {
            this.loading = false
            this.refreshPromise = null
            this.refreshQueued = false
          }
        }
      })()
      return this.refreshPromise
    },

    /**
     * 标记单条公告已读
     *
     * 乐观更新本地状态（readIds + unreadCount + topNotices 对应项 isRead），
     * API 失败时回滚。调用方无需重复维护本地状态。
     */
    async markRead(noticeId: number): Promise<void> {
      // 已读则跳过
      if (this.readIds.has(noticeId)) return
      // b279 P1：会话代次判活。乐观更新与失败回滚之间隔着 await，登出/换号（clearAll
      // 递增 sessionEpoch 并清空状态）若发生在在途窗口内，旧账号请求的失败回滚会把
      // readIds/unreadCount/topNotices 写回新会话（跨账号数据污染）。与 refreshTopNotices
      // 同口径：闭包开头记录代次，回滚前对表，代次已变则整体放弃写回（错误仍上抛给调用方）。
      const epochAtStart = this.sessionEpoch
      const versionAtStart = this.stateVersion
      this._beginReadMutation()
      // 乐观更新
      const wasInTop = this.topNotices.findIndex((n: SysNotice) => n.noticeId === noticeId)
      const oldItem = wasInTop !== -1 ? { ...this.topNotices[wasInTop] } : null
      const optimisticDelta = this.unreadCount > 0 ? 1 : 0
      this.readIds.add(noticeId)
      this.unreadCount -= optimisticDelta
      if (wasInTop !== -1 && oldItem) {
        this.topNotices[wasInTop] = { ...oldItem, isRead: true }
      }
      let succeeded = false
      try {
        await markNoticeRead(noticeId)
        succeeded = true
      } catch (e) {
        // 仅在会话未切换且没有更新的服务端列表落地时回滚：否则旧回滚会覆盖
        // 期间已刷新的 topNotices/unreadCount（b552 stale rollback）。
        if (this.sessionEpoch === epochAtStart && this.stateVersion === versionAtStart) {
          this.readIds.delete(noticeId)
          this.unreadCount += optimisticDelta
          if (wasInTop !== -1 && oldItem) {
            this.topNotices[wasInTop] = oldItem
          }
        }
        throw e
      } finally {
        const needsTrailing = succeeded && (this.stateVersion !== versionAtStart || this.refreshPromise !== null)
        this._endReadMutation(epochAtStart, true, needsTrailing)
      }
    },

    /**
     * 批量标记公告已读（指定 IDs）
     *
     * 用于通知中心"批量已读"功能（用户选中若干条后标记）。
     * 乐观更新本地状态，API 失败时回滚。
     */
    async markBatchRead(noticeIds: number[]): Promise<void> {
      if (noticeIds.length === 0) return
      // 同一 ID 重复传入只能算一次（否则 unreadCount 会被多扣、接口也收到重复列表）
      const uniqueIds = [...new Set(noticeIds)]
      const unreadIds = uniqueIds.filter((id) => !this.readIds.has(id))
      if (unreadIds.length === 0) return
      // b279 P1：与 markRead 同口径的会话代次判活——批量回滚不得污染换号后的新会话。
      const epochAtStart = this.sessionEpoch
      const versionAtStart = this.stateVersion
      this._beginReadMutation()
      // 乐观更新
      const unreadSet = new Set(unreadIds)
      const oldTopById = new Map<number, SysNotice>(
        this.topNotices
          .filter((n: SysNotice) => unreadSet.has(n.noticeId as number))
          .map((n: SysNotice) => [n.noticeId as number, { ...n }])
      )
      unreadIds.forEach((id) => this.readIds.add(id))
      const optimisticDelta = Math.min(this.unreadCount, unreadIds.length)
      this.unreadCount -= optimisticDelta
      this.topNotices = this.topNotices.map((n: SysNotice) =>
        unreadSet.has(n.noticeId as number) ? { ...n, isRead: true } : n
      )
      let succeeded = false
      try {
        await markNoticeReadAll(unreadIds.join(','))
        succeeded = true
      } catch (e) {
        // 仅回滚本批涉及的条目，保留在途期间其他公告的乐观/刷新结果（b552）。
        if (this.sessionEpoch === epochAtStart && this.stateVersion === versionAtStart) {
          this.topNotices = this.topNotices.map((n: SysNotice) => {
            const old = oldTopById.get(n.noticeId as number)
            return old ?? n
          })
          unreadIds.forEach((id) => this.readIds.delete(id))
          this.unreadCount += optimisticDelta
        }
        throw e
      } finally {
        const needsTrailing = succeeded && (this.stateVersion !== versionAtStart || this.refreshPromise !== null)
        this._endReadMutation(epochAtStart, true, needsTrailing)
      }
    },

    /**
     * 标记当前用户所有未读公告为已读（跨页"全部已读"）
     *
     * 使用服务端 markAllUnreadNoticeRead 接口，确保跨页未读也被清除。
     * 成功后刷新顶部公告列表以同步状态。
     *
     * @returns 实际标记的条数
     */
    async markAllUnreadRead(): Promise<number> {
      const epochAtStart = this.sessionEpoch
      this._beginReadMutation()
      let settled = false
      try {
        const res = await markAllUnreadNoticeRead()
        const count = (res.data as number) || 0
        // 换号/登出后在途的"全部已读"不得借新会话发起额外刷新
        if (this.sessionEpoch !== epochAtStart) return count
        this._endReadMutation(epochAtStart, false)
        settled = true
        // 刷新顶部公告列表 + readIds + unreadCount。
        // b614：全部已读是明确的读状态写事件，必须 trailing 补取；若弹层打开触发的
        // 列表刷新仍在途（读的是标记前数据），复用它会立刻把清零的未读数倒回旧值。
        await this.refreshTopNotices(true)
        return count
      } finally {
        if (!settled) this._endReadMutation(epochAtStart)
      }
    },

    /**
     * 清空所有状态（登出时调用）
     */
    clearAll(): void {
      // 会话边界（b272）：代次 +1，令旧账号在途的 listNoticeTop 响应回写/失败归因
      // 全部失效——在途闭包持有了 store 引用，仅清字段挡不住它稍后写回。
      this.sessionEpoch++
      this.stateVersion++
      this.topNotices = []
      this.unreadCount = 0
      this.totalCount = 0
      this.readIds = new Set<number>()
      this.loading = false
      this.loadFailed = false
      this.refreshPromise = null
      this.refreshQueued = false
      this.mutationSeq = 0
      this.pendingReadMutations = 0
      this.refreshDeferred = false
      this.refreshTrailingPending = false
    }
  }
})

export default useNoticeStore

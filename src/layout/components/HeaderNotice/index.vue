<template>
  <div>
    <!-- 手动开关走 v-model:visible（受控模式）：EP 的 trigger 枚举里没有 'manual'，
         而受控模式下 trigger 本来就不参与判定（tooltip trigger.d.ts:23 "not valid in controlled mode"）。
         开关逻辑见 toggleNotice / onNoticeEnter / onNoticeLeave。 -->
    <el-popover
      ref="noticePopover"
      placement="bottom-end"
      :width="320"
      v-model:visible="noticeVisible"
      popper-class="notice-popover"
    >
      <!-- 弹出内容 -->
      <!-- b272：内容根挂 id + region 语义——触发器的 aria-controls/aria-expanded（见下方
           #reference）需要有可指向的稳定目标；b201/b202 给 CommandPalette/HeaderSearch
           定下的口径（弹层状态必须同步给读屏）在此补齐。 -->
      <div id="notice-popover-panel" role="region" :aria-label="t('notice.title')">
        <div class="notice-header">
          <span class="notice-title">{{ t('notice.title') }}</span>
          <span
            class="notice-mark-all"
            :class="{ 'is-busy': markingAllRead }"
            role="button"
            tabindex="0"
            :aria-disabled="markingAllRead"
            :aria-busy="markingAllRead"
            @click="markAllRead"
            @keydown.enter="markAllRead"
            @keydown.space.prevent="markAllRead"
          >
            {{ t('noticeCenter.markAllRead') }}
          </span>
        </div>
        <!-- 注：保留 mode="out-in" 以保证 loading/empty/list 三态互不重叠。
           已知副作用：切到 list 瞬间内部 transition-group 的 enter 不会触发
           （因为外层 enter 完成后内层挂载已完成）。此处优先保证视觉清晰，
           牺牲列表项的进入动画。如需列表项淡入，可去掉 mode="out-in" 让
           loading 淡出与 list 淡入同步进行（但会有短暂重叠）。 -->
        <Transition mode="out-in" name="fade">
          <div v-if="noticeLoading" key="loading" class="notice-loading">
            <el-icon class="is-loading"><Loading /></el-icon>
            {{ t('common.loading') }}
          </div>
          <el-empty
            v-else-if="noticeLoadFailed && noticeList.length === 0"
            key="failed"
            :description="t('layout.headerNotice.loadFailed')"
            :image-size="48"
          >
            <el-button size="small" @click="refreshNoticeQuietly">{{ t('common.retry') }}</el-button>
          </el-empty>
          <el-empty
            v-else-if="noticeList.length === 0"
            key="empty"
            :description="t('layout.headerNotice.empty')"
            :image-size="48"
          />
          <div v-else key="list">
            <!-- 旧列表仍在但刷新失败：数据可以继续看（比空白有用），但必须标明"不是最新"，
               否则用户会把陈旧公告当现状（b90 §2：失败之后谁能看见什么）。 -->
            <div
              v-if="noticeLoadFailed"
              class="mb-2 flex items-center justify-between gap-2 text-[12px] text-[var(--el-color-warning)]"
              role="alert"
            >
              <span>{{ t('layout.headerNotice.loadFailed') }}</span>
              <el-button link type="warning" size="small" @click="refreshNoticeQuietly">
                {{ t('common.retry') }}
              </el-button>
            </div>
            <transition-group name="list" tag="div">
              <div
                v-for="item in noticeList"
                :key="item.noticeId"
                class="notice-item"
                :class="{ 'is-read': item.isRead }"
                role="button"
                tabindex="0"
                :aria-label="item.noticeTitle"
                @click="previewNotice(item)"
                @keydown.enter.prevent="previewNotice(item)"
                @keydown.space.prevent="previewNotice(item)"
              >
                <el-tag size="small" :type="noticeTagType(item.noticeType)" class="notice-tag">
                  {{ noticeTagLabel(item.noticeType) }}
                </el-tag>
                <span class="notice-item-title">{{ item.noticeTitle }}</span>
                <!-- b347：时间过 parseTime（UTC→本地，日期短格式防固定宽溢出），与公告中心列表同口径 -->
                <span class="notice-item-date">{{ parseTime(item.createTime, '{y}-{m}-{d}') }}</span>
              </div>
            </transition-group>
          </div>
        </Transition>
      </div>

      <!-- 触发器 -->
      <template #reference>
        <div
          class="right-menu-item hover-effect notice-trigger"
          role="button"
          tabindex="0"
          :aria-label="triggerAriaLabel"
          :aria-expanded="noticeVisible"
          aria-controls="notice-popover-panel"
          @mouseenter="onNoticeEnter"
          @mouseleave="onNoticeLeave"
          @click="toggleNotice"
          @keydown.enter.prevent="toggleNotice"
          @keydown.space.prevent="toggleNotice"
        >
          <svg-icon icon-class="bell" />
          <Transition name="fade">
            <span v-if="unreadCount > 0" class="notice-badge" aria-hidden="true">{{ unreadCount }}</span>
          </Transition>
          <!-- 角标是上一次成功取数的值：刷新失败时它仍是旧数。弹层里已有"非最新 + 重试"，
               但弹层是关着的——铃铛上必须留一个常驻记号，否则旧值被当成现状（㊷①/b90②）。 -->
          <span
            v-if="noticeLoadFailed"
            class="notice-stale-dot"
            data-test="notice-stale-dot"
            :title="t('layout.headerNotice.staleDotLabel')"
            aria-hidden="true"
          ></span>
        </div>
      </template>
    </el-popover>

    <!-- 预览弹窗 -->
    <notice-detail-view ref="noticeViewRef" />
  </div>
</template>

<script setup lang="ts">
import NoticeDetailView from './DetailView.vue'
import type { SysNotice } from '@/types/api/system/notice'
import useNotificationStore from '@/store/modules/notification'
import useNoticeStore from '@/store/modules/notice'
import modal from '@/plugins/modal'
import { notifyOnce } from '@/utils/persistResult'
import { isImeComposing } from '@/utils/keyboard'
// 动效优化：通知列表增删/已读时 FLIP 过渡（Vue 原生 transition-group，零依赖）

interface PopperElement extends HTMLElement {
  _noticeBound?: boolean
  _noticeMouseEnterHandler?: () => void
  _noticeMouseLeaveHandler?: () => void
}

const noticePopover = useTemplateRef<InstanceType<(typeof import('element-plus'))['ElPopover']>>('noticePopover')
const noticeViewRef = useTemplateRef('noticeViewRef')
const { t } = useI18n()
// P1 修复: 使用共享 notice store，确保 HeaderNotice 与 notice-center / notice CRUD 联动
const noticeStore = useNoticeStore()
// 直接订阅 store 状态，保持响应式
const noticeList = computed(() => noticeStore.topNotices)
const unreadCount = computed(() => noticeStore.unreadCount)
const noticeLoading = computed(() => noticeStore.loading)
const noticeLoadFailed = computed(() => noticeStore.loadFailed)
// 铃铛的可访问名：取数失败时把"数字可能不是最新"一并读出来——读屏用户同样不能把旧值当现状（㊷①）
const triggerAriaLabel = computed(() => {
  const base =
    unreadCount.value > 0
      ? t('layout.headerNotice.ariaWithUnread', { count: unreadCount.value })
      : t('layout.headerNotice.ariaNoUnread')
  return noticeLoadFailed.value ? `${base}${t('layout.headerNotice.ariaStaleSuffix')}` : base
})
const noticeVisible = ref<boolean>(false)
// b614：全部已读为写操作——服务端返回前 unreadCount 仍 > 0，必须同步占闸，
// 否则连点会并发重复提交、多次成功提示并叠加多轮补刷。
const markingAllRead = ref<boolean>(false)
const noticeLeaveTimer = ref<ReturnType<typeof setTimeout> | null>(null)
// FE-004：保存 popper 元素引用，用于卸载时移除事件监听器
let boundPopper: PopperElement | null = null

// 通知类型与 DetailView 三元分类保持一致：1=通知、2=公告、3=消息
// 类型刻意**不带** `''`：EP 的 ElTagType 含空串（走默认色），而本函数只有三种结局，
// 留着空串会让 `:type` 收到比 el-tag 允许值更宽的联合（b176）。
type ElTagType = 'success' | 'info' | 'warning' | 'danger'
function noticeTagType(noticeType: string | undefined): ElTagType {
  if (noticeType === '1') return 'warning'
  if (noticeType === '2') return 'success'
  return 'info'
}
function noticeTagLabel(noticeType: string | undefined): string {
  if (noticeType === '1') return t('noticeCenter.typeNotice')
  if (noticeType === '2') return t('noticeCenter.typeAnnouncement')
  return t('noticeCenter.typeMessage')
}

// 刷新公告但不让拒绝逸出：失败态由 store 的 `loadFailed` 驱动（空列表显示错误 + 重试，
// 有旧数据则在列表上方显示"非最新 + 重试"），这里只负责吞掉 Promise 拒绝。
function refreshNoticeQuietly(): void {
  noticeStore.refreshTopNotices().catch(() => {
    // done state: noticeStore.loadFailed
  })
}

onMounted(() => {
  // P1 修复: 仅在 store 未加载过时拉取，避免重复请求
  if (noticeStore.topNotices.length === 0 && !noticeStore.loading) {
    refreshNoticeQuietly()
  }
})

// P1-2: Esc 键关闭通知 popover（键盘可访问性）
function onNoticeKeydown(e: KeyboardEvent): void {
  // b114：组合态里的 Esc 属于输入法（取消候选），不得顺带关掉公告弹层
  if (isImeComposing(e)) return
  if (e.key === 'Escape' && noticeVisible.value) {
    noticeVisible.value = false
  }
}

watch(noticeVisible, (visible: boolean) => {
  if (visible) {
    document.addEventListener('keydown', onNoticeKeydown)
    // P1 修复: 弹出时拉取最新状态，确保用户看到的是最新公告
    refreshNoticeQuietly()
  } else {
    document.removeEventListener('keydown', onNoticeKeydown)
  }
})

// FE-004：组件卸载时清理定时器和事件监听器，防止内存泄漏
onBeforeUnmount(() => {
  if (noticeLeaveTimer.value !== null) {
    clearTimeout(noticeLeaveTimer.value)
    noticeLeaveTimer.value = null
  }
  // P1-2: 清理 Esc 键监听器
  document.removeEventListener('keydown', onNoticeKeydown)
  if (boundPopper && boundPopper._noticeMouseEnterHandler && boundPopper._noticeMouseLeaveHandler) {
    boundPopper.removeEventListener('mouseenter', boundPopper._noticeMouseEnterHandler)
    boundPopper.removeEventListener('mouseleave', boundPopper._noticeMouseLeaveHandler)
    boundPopper._noticeBound = false
    boundPopper = null
  }
})

// 鼠标移入铃铛区域
function onNoticeEnter(): void {
  clearTimeout(noticeLeaveTimer.value ?? undefined)
  noticeVisible.value = true
  nextTick(() => {
    const popper = noticePopover.value?.popperRef?.contentRef as PopperElement | undefined
    if (popper && !popper._noticeBound) {
      popper._noticeBound = true
      popper._noticeMouseEnterHandler = () => clearTimeout(noticeLeaveTimer.value ?? undefined)
      popper._noticeMouseLeaveHandler = () => {
        noticeLeaveTimer.value = setTimeout(() => {
          noticeVisible.value = false
        }, 100)
      }
      popper.addEventListener('mouseenter', popper._noticeMouseEnterHandler)
      popper.addEventListener('mouseleave', popper._noticeMouseLeaveHandler)
      boundPopper = popper
    }
  })
}

// 键盘 Enter 切换可见性（无障碍支持）
function toggleNotice(): void {
  // U13 优化：用户首次点击/Enter 铃铛时按需请求浏览器通知权限（替代加载时自动请求）
  // 改为 click/Enter 触发，符合 Chrome 86+ user activation 策略
  const willOpen = !noticeVisible.value
  noticeVisible.value = willOpen
  if (willOpen) askDesktopNotifyPermission()
}

/** 桌面通知权限的会话内去重键（只说一次，避免每次开铃铛都补一句） */
const DESKTOP_NOTIFY_SIGNAL = 'header-notice-desktop-permission'

/**
 * 请求桌面通知权限，并把**结局**说出口。
 *
 * 原先 `.catch(() => {})` 连同返回的布尔值一起丢进黑洞：权限被拒 / 该内核根本不支持
 * `Notification` 时，桌面通知再也不来，而界面一声不吭——用户以为"公告会弹到系统里"（㊷①）。
 * 弹层开关不等待权限对话框：点铃铛的当场反应必须还在（那是界面态，不是持久化承诺）。
 */
function askDesktopNotifyPermission(): void {
  useNotificationStore()
    .requestBrowserPermission()
    .then((granted: boolean) => {
      if (!granted) notifyOnce(DESKTOP_NOTIFY_SIGNAL, t('layout.headerNotice.desktopNotifyOff'))
    })
    .catch(() => {
      // 意外拒绝与"用户没给权限"对用户是同一句话（走同一条出口，b125 ⑤）
      notifyOnce(DESKTOP_NOTIFY_SIGNAL, t('layout.headerNotice.desktopNotifyOff'))
    })
}

// 鼠标离开铃铛区域
function onNoticeLeave(): void {
  noticeLeaveTimer.value = setTimeout(() => {
    noticeVisible.value = false
  }, 150)
}

// 预览公告详情
async function previewNotice(item: SysNotice): Promise<void> {
  // 无 id 的条目无法定位详情（后端 `noticeId` 是可选的）：不打开空白抽屉，
  // 也不把 `undefined` 塞给 open() 让它自己决定（b176）
  if (item.noticeId == null) return
  // P1 修复: 通过 store 标记已读（乐观更新 + 失败回滚由 store 处理）
  if (!item.isRead) {
    try {
      await noticeStore.markRead(item.noticeId)
    } catch (e) {
      // b343：markRead 走 request 层，失败已由 errorHub 统一弹窗（带理由/traceId）；
      // 此处再弹 markReadFail = 同一次失败两条提示（b324/b331 双 toast 纪律同族）。
      if (import.meta.env.DEV) console.error('[HeaderNotice] markRead 失败', e)
    }
  }
  noticeViewRef.value?.open(item.noticeId)
}

// 全部已读
async function markAllRead(): Promise<void> {
  // P1 修复: 使用服务端 markAllUnreadRead 接口，确保跨页未读也被清除
  // 原 markNoticeReadAll(ids) 仅能标记当前页可见的 ID，跨页未读会遗漏
  if (noticeStore.unreadCount === 0 || markingAllRead.value) return
  markingAllRead.value = true
  try {
    await noticeStore.markAllUnreadRead()
    modal.msgSuccess(t('noticeCenter.markAllReadSuccess'))
  } catch {
    // 失败时不改变本地状态，由拦截器统一提示
  } finally {
    markingAllRead.value = false
  }
}
</script>

<style lang="scss" scoped>
.notice-trigger {
  position: relative;
  transform: translateX(-6px);
  .svg-icon {
    width: 1.2em;
    height: 1.2em;
    vertical-align: -0.2em;
  }
  .notice-badge {
    position: absolute;
    top: 7px;
    right: -3px;
    background: var(--el-color-danger);
    color: var(--el-color-white);
    border-radius: 10px;
    /* a11y：正文最小 12px（原 10px 低于全站可读性基线）；高度同步 16→17 保持视觉比例 */
    font-size: 12px;
    height: 17px;
    line-height: 17px;
    padding: 0 4px;
    min-width: 17px;
    text-align: center;
    white-space: nowrap;
    pointer-events: none;
  }
  /* 刷新失败的常驻记号：放在铃铛左侧，避免与右侧红色未读角标叠在一起读成"又多一条"。
     用 scoped SCSS 而不是工具类：需要边框配色随主题变量、并与角标共用同一套绝对定位。 */
  .notice-stale-dot {
    position: absolute;
    top: 8px;
    left: -4px;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--el-color-warning);
    pointer-events: none;
  }
}
.notice-popover {
  padding: 0 !important;
}
.notice-popover .notice-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 14px;
  background: var(--el-fill-color-light);
  border-bottom: 1px solid var(--el-border-color-lighter);
  font-size: 13px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}
.notice-popover .notice-mark-all {
  font-size: 12px;
  color: var(--el-color-primary);
  font-weight: normal;
  cursor: pointer;
}
.notice-popover .notice-mark-all:hover {
  color: var(--el-color-primary-light-3);
}
.notice-popover .notice-mark-all.is-busy {
  opacity: 0.55;
  cursor: progress;
}
.notice-popover .notice-loading,
.notice-popover .notice-empty {
  padding: 24px;
  text-align: center;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  line-height: 1.8;
}
.notice-popover .notice-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 14px;
  border-bottom: 1px solid var(--el-border-color-lighter);
  cursor: pointer;
  transition:
    background 0.15s ease,
    opacity 0.2s ease,
    filter 0.2s ease;
}
.notice-popover .notice-item:last-child {
  border-bottom: none;
}
.notice-popover .notice-item:hover {
  background: var(--el-fill-color-light);
}
.notice-popover .notice-item.is-read .notice-tag,
.notice-popover .notice-item.is-read .notice-item-title,
.notice-popover .notice-item.is-read .notice-item-date {
  opacity: 0.45;
  filter: grayscale(1);
  color: var(--el-text-color-secondary);
}
.notice-popover .notice-tag {
  flex-shrink: 0;
}
.notice-popover .notice-item-title {
  flex: 1;
  font-size: 12px;
  color: var(--el-text-color-primary);
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.notice-popover .notice-item-date {
  flex-shrink: 0;
  font-size: 11px;
  color: var(--el-text-color-secondary);
}
</style>

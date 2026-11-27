<template>
  <!--
    b151：字典加载失败的全局出口（N-150-A）。

    立案事实：`useDict` 失败时把选项折成空数组，而下拉框"因为失败而空"与"这个字典本来
    就没有项"在界面上逐像素同形——用户看到的是"没有可用状态"，运维看到的是"字典表空了"，
    两边都会被那句话支使去改错的地方。30 个消费点、28 个下拉、15 个单选组、24 个表格标签列
    逐个挂出口等于把同一句纪律抄 60 遍（必然漂），所以出口只此一处：
      · 失败事实由 `store/modules/dict.ts` 的 `failed` 承载（唯一来源）；
      · 这里只陈述"哪些字典没加载出来 + 后端给的状态码"，并提供重试；
      · 重试成功后缓存写入会顺带撤销归因，本条自己消失，
        而所有已挂载页面的下拉/标签因为是**派生读数**而直接长出选项（无需重挂载、无需整页重载）。
    合法的空字典不会进来（失败与空是两种事实，见 `dict.ts` 的 setDict/markFailed 分流）。
  -->
  <div
    v-if="items.length > 0"
    data-testid="dict-failure-notice"
    class="fixed inset-x-0 bottom-0 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 border-t border-[var(--el-color-danger-light-5)] bg-[var(--el-color-danger-light-9)] px-3 py-2 text-xs shadow-sm"
    :style="{ zIndex: bannerZ }"
    role="status"
    aria-live="polite"
    :aria-label="t('dictNotice.ariaLabel')"
  >
    <span class="font-medium text-[var(--el-text-color-primary)]">{{ t('dictNotice.summary') }}</span>
    <span v-for="item in items" :key="item.key" class="text-[var(--el-text-color-regular)]">{{ item.label }}</span>
    <el-button size="small" type="primary" plain @click="onRetry">{{ t('dictNotice.retry') }}</el-button>
  </div>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { useZIndex } from 'element-plus'
import useDictStore from '@/store/modules/dict'
import { retryFailedDicts } from '@/utils/dict'

const { t } = useI18n()
const store = useDictStore()

/**
 * 状态码取不到（0）时只能说"未知"——不得回落成某一类失败（`httpStatusOf` 同一条纪律）。
 * dictType 是运维能拿去查的标识，因此原样点名，不翻译成"状态字典"这类猜测文案。
 */
const items = computed(() =>
  store.failed.map((failure) => ({
    key: failure.key,
    label:
      failure.status > 0
        ? t('dictNotice.item', { name: failure.key, status: failure.status })
        : t('dictNotice.itemUnknown', { name: failure.key })
  }))
)

// b352：z-index 走 EP 弹层池且显示时取号——原固定 z-[3000]，长会话池号超 3000 后
// 已打开弹层会压住本条（b347 TaskProgress 同案；失败条必须保持可点"重试"）。
const { nextZIndex } = useZIndex()
const bannerZ = ref<number>(2000)
watch(
  () => items.value.length > 0,
  (on) => {
    if (on) bannerZ.value = nextZIndex()
  },
  { immediate: true }
)

/**
 * 重试不给 loading 态：在途请求表（`utils/dict.ts` 的 pendingMap）不是响应式数据源，
 * 为凑一个转圈把它做成第二份事实源，就是新增一个必然漂移面（㉘）。两种结局本来就看得见：
 * 成功 ⇒ 缓存写入撤销归因、整条消失且下拉长出选项；再次失败 ⇒ 请求层给出那唯一一句提示，
 * 本条留下并刷新最近一次的状态码。
 */
function onRetry() {
  retryFailedDicts()
}
</script>

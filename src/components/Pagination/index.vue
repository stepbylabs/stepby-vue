<template>
  <div :class="{ hidden: hidden }" class="pagination-container bg-bg-page">
    <el-pagination
      :background="background"
      v-model:current-page="currentPage"
      v-model:page-size="pageSize"
      :layout="layout"
      :page-sizes="pageSizes"
      :pager-count="actualPagerCount"
      :total="total"
      @size-change="handleSizeChange"
      @current-change="handleCurrentChange"
    />
  </div>
</template>

<script setup lang="ts">
import { nextTick, onMounted, onUnmounted } from 'vue'
import { scrollTo } from '@/utils/scroll-to'
import { onPageNumClamped, onPageSizeClamped } from '@/utils/request'
import { useWindowSize } from '@vueuse/core'
import type { PropType } from 'vue'

const props = defineProps({
  total: {
    required: true,
    type: Number
  },
  page: {
    type: Number,
    default: 1
  },
  limit: {
    type: Number,
    default: 20
  },
  pageSizes: {
    // 裸 `Array` 推出 `unknown[]`，而 `el-pagination` 的 `:page-sizes` 只接受 `number[]`
    type: Array as PropType<number[]>,
    default() {
      return [10, 20, 30, 50]
    }
  },
  // 移动端页码按钮的数量端默认值5
  // 0 表示自动（根据窗口宽度计算），显式传入则优先使用
  pagerCount: {
    type: Number,
    default: 0
  },
  layout: {
    type: String,
    default: 'total, sizes, prev, pager, next, jumper'
  },
  background: {
    type: Boolean,
    default: true
  },
  autoScroll: {
    type: Boolean,
    default: true
  },
  hidden: {
    type: Boolean,
    default: false
  }
})

const emit = defineEmits(['update:page', 'update:limit', 'pagination'])
const currentPage = computed({
  get() {
    return props.page
  },
  set(val: number) {
    emit('update:page', val)
  }
})
const pageSize = computed({
  get() {
    return props.limit
  },
  set(val: number) {
    emit('update:limit', val)
  }
})

// P1 修复: pagerCount 响应窗口宽度变化，避免缩放窗口后页码按钮数量不更新
const { width } = useWindowSize()
const actualPagerCount = computed(() => {
  // 显式传入 pagerCount（>0）时优先使用传入值，否则根据窗口宽度自动计算
  if (props.pagerCount > 0) return props.pagerCount
  return width.value < 992 ? 5 : 7
})

// b303（坐实 b231 挂账"Pagination pageSize 双请求"）：el-pagination 在改 pageSize 且
// 当前页超界时会连发 size-change + current-change（内部把页钳回后补发），两个 handler
// 各自 emit ⇒ 双请求；且 size-change 里读 props.page（父渲染尚未 flush）是旧页码 ⇒
// 首个请求参数错位。统一走"同渲染周期合并"出口：本周期内多次调用只 emit 最后一次
// （参数取最后一次 = el-pagination 钳页后的正确值）；跨事件循环的独立点击各自 flush，
// 不受影响。若某版本 el-pagination 不补发 current-change，emit 的是钳页前的页码，
// 由 useCrudTable 既有的末页收敛（b132/b173）兜底——单一事实源仍在数据层。
let pendingEmit: { page: number; limit: number } | null = null
let flushScheduled = false
function requestSoon(page: number, limit: number) {
  pendingEmit = { page, limit }
  if (flushScheduled) return
  flushScheduled = true
  nextTick(() => {
    flushScheduled = false
    const payload = pendingEmit
    pendingEmit = null
    if (!payload) return
    emit('pagination', payload)
    if (props.autoScroll) {
      scrollTo(0, 800)
    }
  })
}

function handleSizeChange(val: number) {
  // 超界钳回第 1 页：页码用**局部值**而非回读 props——此刻父渲染尚未 flush，
  // props.page 仍是旧页码，emit 旧值会造成参数错位请求（b303 坐实的形态之一）
  let targetPage = currentPage.value
  if (targetPage * val > props.total) {
    targetPage = 1
    currentPage.value = 1
  }
  requestSoon(targetPage, val)
}

function handleCurrentChange(val: number) {
  // 同周期连发（size-change 刚发生）时沿用 pendingEmit.limit（新值，props.limit 尚未 flush）；
  // 正常翻页 pendingEmit 为 null，读 props
  requestSoon(val, pendingEmit?.limit ?? pageSize.value)
}

// b432：深翻页钳制的**页码纠正**。
//
// 后端 `offset_of` 把页码钳到 `MAX_PAGE_NUM`（1000）并回 `x-page-num-clamped`；
// `useCrudTable` 自己能从响应对象上读到并纠正，但本组件还服务一批**手写分页**的页面
// （monitor/operlog、system/dataRule、flow/designer 等），它们的 `page` 是各自的 ref，
// 拦截器碰不到。全局注册的 `<pagination>` 是两路交汇点，在这里补一次：
// **只把超出上限的页码拉回实际页，不 emit('pagination')** —— 本次响应的 rows 本来就是
// 边界页的数据，纠正后"页码 / 数据 / total"自洽；主动重发只会拿到同一份内容。
let offPageNumClamped: (() => void) | null = null
let offPageSizeClamped: (() => void) | null = null
onMounted(() => {
  offPageNumClamped = onPageNumClamped((max) => {
    if (Number(currentPage.value) > max) currentPage.value = max
  })
  // b482/b484：每页条数被后端钳制（`x-page-size-clamped`）时把控件拉到真实值。
  // 只改控件、不 emit('pagination')：本次响应的 rows 就是按实际条数取的，重发只会拿到同一份。
  //
  // 事件是**全局广播**，必须用 `x-page-size-requested` 确认归属：只有本控件当前值
  // 等于该请求的 pageSize，才可能是它发起的请求；否则一个 1000 条的请求会把另一个
  // keep-alive 页面的 200 条分页器压到 100，甚至把 10 条抬到 200。
  //
  // 没有请求值头时**不做修正**：旧后端不会发出该头，但"没有身份的信号"无法与任何
  // 分页器建立归属，按"只收缩"回退仍会把别人的 200 压到 100（错误比不修正更贵）。
  // 当前前后端同版本部署总会成对下发两个头；跨域漏 expose 时同样宁可不改。
  offPageSizeClamped = onPageSizeClamped((actual, requested) => {
    if (requested === undefined) return
    if (Number(pageSize.value) !== requested) return
    if (Number(pageSize.value) > actual) pageSize.value = actual
  })
})
onUnmounted(() => {
  offPageNumClamped?.()
  offPageNumClamped = null
  offPageSizeClamped?.()
  offPageSizeClamped = null
})
</script>

<style scoped>
.pagination-container {
  background: var(--el-bg-page);
}
.pagination-container.hidden {
  display: none;
}
</style>

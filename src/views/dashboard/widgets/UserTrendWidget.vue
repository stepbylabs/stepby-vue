<template>
  <WidgetCard :title="t('dashboard.userCreateTrend')" icon="Histogram">
    <template #header-actions>
      <el-tooltip :content="t('common.downloadChart')" placement="top">
        <el-button link type="primary" :aria-label="t('common.downloadChart')" @click="download">
          <el-icon><Download /></el-icon>
        </el-button>
      </el-tooltip>
    </template>

    <el-alert v-if="error && loaded" class="mb-2" type="warning" :closable="false" show-icon :title="staleHint">
      <el-button link type="primary" @click="refresh">{{ t('common.retry') }}</el-button>
    </el-alert>
    <div
      v-show="!empty && !(error && !loaded)"
      v-loading="loading"
      :element-loading-text="t('common.loading')"
      ref="el"
      class="chart-box w-full h-[280px]"
    ></div>
    <el-empty
      v-if="!loading && loaded && empty"
      class="chart-empty"
      :image-size="60"
      :description="t('common.noData')"
    />
    <el-empty
      v-if="!loading && error && !loaded"
      class="chart-empty"
      :image-size="60"
      :description="t('dashboard.userTrendLoadFail')"
    >
      <el-button link type="primary" @click="refresh">{{ t('common.retry') }}</el-button>
    </el-empty>
  </WidgetCard>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { Download } from '@element-plus/icons-vue'
import { formatClockTime } from '@/utils'
import { requireField } from '@/utils/apiField'
import request from '@/utils/request'
import { readCssVar } from '@/composables/useChart'
import { useEchartsWidget } from '@/composables/useEchartsWidget'
import { useAutoRefresh } from '@/composables/useAutoRefresh'
import WidgetCard from '../WidgetCard.vue'

interface UserTrendPoint {
  date: string
  count: number
}

const { t } = useI18n()

// b156：`createTrend: null` 是"这一项后端没读到"，不是"这 30 天没人注册"。
// 原先的 `.data || {}` + `(d.createTrend || []).length > 0` 把前者显示成"暂无数据"，
// 而"暂无数据"在趋势卡上的读法是"业务没有增长"——比缺一张图更坏的方向。
// 缺席即抛，交回组合子的失败通道；空数组仍走 hasData ⇒「暂无数据」（那是事实）。
const { el, loading, error, empty, loaded, lastSuccessAt, refresh, download } = useEchartsWidget<{
  createTrend: UserTrendPoint[]
}>({
  name: 'userTrend',
  fetchData: async () => {
    const res = (await request({ url: '/dashboard/user-stats', method: 'get' })) as {
      data?: { createTrend?: UserTrendPoint[] | null }
    }
    return { createTrend: requireField(res.data?.createTrend, 'createTrend') }
  },
  hasData: (d) => d.createTrend.length > 0,
  buildOption: (d) => {
    const trend = d.createTrend
    return {
      tooltip: { trigger: 'axis' },
      grid: { left: '3%', right: '4%', bottom: '3%', containLabel: true },
      xAxis: { type: 'category', data: trend.map((x) => x.date), axisLabel: { rotate: 30 } },
      yAxis: { type: 'value', minInterval: 1 },
      series: [
        {
          name: t('common.add'),
          type: 'bar',
          data: trend.map((x) => x.count),
          itemStyle: { color: readCssVar('--el-color-primary', '#409eff') }
        }
      ]
    }
  }
})

// 成功过再失败：保留旧图并说明"屏上是几点的数据"（b108）
const staleHint = computed(() => t('common.staleDataHintAt', { time: formatClockTime(lastSuccessAt.value) }))

useAutoRefresh(refresh)
</script>

<style lang="scss" scoped>
.chart-empty {
  height: 280px;
  display: flex;
  align-items: center;
  justify-content: center;
}
</style>

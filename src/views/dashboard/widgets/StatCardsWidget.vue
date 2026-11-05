<template>
  <WidgetCard :title="t('dashboard.layout.widgetStats')" icon="DataLine">
    <div v-loading="loading && !loaded" :element-loading-text="t('common.loading')">
      <el-empty
        v-if="loadError && !loaded"
        class="widget-load-fail"
        :image-size="60"
        :description="t('dashboard.statsLoadFail')"
      >
        <el-button link type="primary" @click="load">{{ t('common.retry') }}</el-button>
      </el-empty>
      <template v-else>
        <el-alert v-if="loadError" class="mb-2" type="warning" :closable="false" show-icon :title="staleHint">
          <el-button link type="primary" @click="load">{{ t('common.retry') }}</el-button>
        </el-alert>
        <!-- 后端逐字段可空（b156）：整卡请求成功但个别聚合读失败时，那些指标显示 `-`，
             并在这里点名"有几项没取到"。缺了这一条，`-` 就成了没人能解释的噪声；
             而把它折回 0，就是把"取不到"说成"真的是 0"（同一个缺陷的两种坏法）。
             只在 `loaded` 之后判——首屏还没回来时八项全是 `null`，那句话会在每次进页时谎报。 -->
        <el-alert
          v-if="loaded && missingCount > 0"
          class="mb-2"
          type="warning"
          :closable="false"
          show-icon
          :title="t('dashboard.statsPartialMissing', { count: missingCount })"
        >
          <el-button link type="primary" @click="load">{{ t('common.retry') }}</el-button>
        </el-alert>
        <!-- StatCards 输出的是 5 个 el-col（24 栅格各占 6 → 一行 4 张），
             el-col 必须作为 el-row 的直接子元素才成横向栅格；widget 化改造时
             遗漏了 el-row 容器导致卡片默认竖排（用户实测缺陷） -->
        <el-row :gutter="10">
          <StatCards :stats="cards" />
        </el-row>
      </template>
    </div>
  </WidgetCard>
</template>

<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { formatClockTime } from '@/utils'
import { requireField } from '@/utils/apiField'
import request from '@/utils/request'
import { useAutoRefresh } from '@/composables/useAutoRefresh'
import { useWidgetLoad } from '@/composables/useWidgetLoad'
import WidgetCard from '../WidgetCard.vue'
import StatCards from '../StatCards.vue'

const { t } = useI18n()

interface DashboardStats {
  totalUsers?: number | null
  totalRoles?: number | null
  activeRoles?: number | null
  todayLogins?: number | null
  loginFail?: number | null
  onlineCount?: number | null
  todayAnomalyIps?: number | null
  newUsersThisWeek?: number | null
}

/** 一张统计卡的八项指标（顺序与卡片一致，`missingCount` 数的是其中"没取到"的项） */
interface StatCardValues {
  totalUsers: number | null
  newUsers: number | null
  totalRoles: number | null
  activeRoles: number | null
  todayLogins: number | null
  loginFail: number | null
  onlineCount: number | null
  todayAnomalyIps: number | null
}

// 失败不再显示成"全是 0"：首载失败给失败态 + 重试；刷新失败保留上次数据并标注（b107）
// b156：整卡请求成功但个别聚合读失败时，后端交 `null`（`resolve_read` 通道）。此前这里用
// `EMPTY_STATS` + `|| 0` 把 `null` 折回 0——后端分开的两种事实又被界面合成一个数。
// 现在逐字段 `?? null`，取不到就是 `null`，由 StatCards 渲染 `-` 并配一条"有几项没取到"的告警。
const { data, loading, loaded, loadError, lastSuccessAt, load } = useWidgetLoad<DashboardStats>(async () => {
  const res: { data?: DashboardStats } = await request({ url: '/dashboard/stats', method: 'get' })
  // 整个载荷缺席 = 契约坏了，这不是"某项没取到"，而是"一项都没取到" ⇒ 交回失败通道
  return requireField(res.data, 'data')
}, {})

// 陈旧横幅必须说得出"屏上是几点的数据"（b108）
const staleHint = computed(() => t('common.staleDataHintAt', { time: formatClockTime(lastSuccessAt.value) }))

const cards = computed<StatCardValues>(() => {
  const d = data.value
  return {
    totalUsers: d.totalUsers ?? null,
    newUsers: d.newUsersThisWeek ?? null,
    totalRoles: d.totalRoles ?? null,
    activeRoles: d.activeRoles ?? null,
    todayLogins: d.todayLogins ?? null,
    loginFail: d.loginFail ?? null,
    onlineCount: d.onlineCount ?? null,
    todayAnomalyIps: d.todayAnomalyIps ?? null
  }
})

const missingCount = computed(() => Object.values(cards.value).filter((v) => v === null).length)

onMounted(load)
useAutoRefresh(load)
</script>

<style lang="scss" scoped>
.widget-load-fail {
  padding: 8px 0;
}
</style>

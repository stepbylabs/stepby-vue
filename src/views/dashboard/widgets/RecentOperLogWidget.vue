<template>
  <WidgetCard :title="t('dashboard.recentOperLog')" icon="List">
    <template #header-actions>
      <el-button link type="primary" @click="goToOperLog">{{ t('common.viewAll') }}</el-button>
    </template>

    <SkeletonTable v-if="loading && !loaded" :columns="4" :rows="6" />
    <el-empty
      v-else-if="loadError && !loaded"
      class="widget-load-fail"
      :image-size="60"
      :description="t('dashboard.recentOperLogLoadFail')"
    >
      <el-button link type="primary" @click="load">{{ t('common.retry') }}</el-button>
    </el-empty>
    <template v-else>
      <el-alert v-if="loadError" class="mb-2" type="warning" :closable="false" show-icon :title="staleHint">
        <el-button link type="primary" @click="load">{{ t('common.retry') }}</el-button>
      </el-alert>
      <el-table :data="rows" size="small" :show-header="true" class="w-full">
        <el-table-column :label="t('common.tip')" min-width="120" show-overflow-tooltip>
          <template #default="{ row }">{{ moduleTitle(row.title) }}</template>
        </el-table-column>
        <el-table-column prop="operName" :label="t('common.column.operator')" width="100" />
        <el-table-column :label="t('common.column.status')" width="70" align="center">
          <template #default="{ row }">
            <!-- b445：与操作日志列表（`monitor/operlog`）同尺——文案与色档都取
                 `sys_common_status` 字典。此前这里手写 `status === 0 ? 成功 : 失败`
                 的二元分支，且**先把字符串折成数字**（见 load 里的 map），于是：
                 ① 字典里新增的档位（如「超时」）一律被渲染成「失败」；
                 ② 数字比较还绕开了 statusDictSameRuler 的全站扫描（那把锁只认字符串字面量）。 -->
            <el-tag :type="selectDictTagType(sys_common_status, row.status)" size="small">
              {{ selectDictLabel(sys_common_status, row.status) || '-' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="costTime" :label="t('common.column.duration')" width="80" align="right">
          <template #default="{ row }">{{ row.costTime }}{{ t('common.unitMs') }}</template>
        </el-table-column>
      </el-table>
    </template>
  </WidgetCard>
</template>

<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import request from '@/utils/request'
import { requireField } from '@/utils/apiField'
import { formatClockTime } from '@/utils'
import { formatModuleTitle } from '@/utils/operModuleTitle'
import { selectDictLabel, selectDictTagType } from '@/utils/stepby'
import { useAutoRefresh } from '@/composables/useAutoRefresh'
import { useWidgetLoad } from '@/composables/useWidgetLoad'
import WidgetCard from '../WidgetCard.vue'
import SkeletonTable from '@/components/SkeletonTable/index.vue'

interface RecentOperLog {
  title: string
  operName: string
  status: string
  costTime: number
}

const { t, te } = useI18n()
const router = useRouter()
// 后端 `RecentOperLog.status` 是 `String`（`i64` 列按展示域透传，`0 成功 / 1 失败`），
// b445 起前端不再折成数字——折了之后字典查不到（`selectDictLabel` 按 `String(item.value)` 比对，
// 数字 0 与字符串 '0' 虽能 `==` 命中，但**未知值会先被折成 1**，冒充「失败」）。
const { sys_common_status } = useDict('sys_common_status')

function moduleTitle(title: string): string {
  return formatModuleTitle(title, t, te)
}

// 失败不再显示成"一张空表"：空表与"取数失败"必须可区分（b107）
// b156：后端把这一项读失败时交的是 `recentOperLogs: null`（不是缺字段也不是空数组），
// 这里必须把它当**取数失败**交给通道的 loadError，而不是 `|| []` 折成"今天没有操作日志"。
const { data, loading, loaded, loadError, lastSuccessAt, load } = useWidgetLoad<RecentOperLog[]>(async () => {
  const res: { data?: { recentOperLogs?: RecentOperLog[] } } = await request({
    url: '/dashboard/stats',
    method: 'get'
  })
  return requireField(res.data?.recentOperLogs, 'recentOperLogs').map((r) => ({
    title: r.title,
    operName: r.operName,
    // b445：原样保留后端给的值（`String`）。此前这里 `r.status === '0' ? 0 : 1`，
    // 把未知值（如后端将来加的第 3 档）悄悄折成 1 —— 这正是 b444 在导出侧批过的
    // "二元分支把未知值都说成失败"。折成数字还会让字典查表用不上。
    status: r.status == null ? '' : String(r.status),
    costTime: r.costTime
  }))
}, [])

const rows = computed(() => data.value)

// 陈旧横幅必须说得出"屏上是几点的数据"（b108）
const staleHint = computed(() => t('common.staleDataHintAt', { time: formatClockTime(lastSuccessAt.value) }))

function goToOperLog() {
  // 操作日志菜单动态注册路径为 /system/log/operlog（组件 monitor/operlog/index），
  // 旧值 /monitor/operlog 并非已注册路由，会命中 404 兜底页。
  router.push('/system/log/operlog')
}

onMounted(load)
useAutoRefresh(load)
</script>

<style lang="scss" scoped>
.widget-load-fail {
  padding: 8px 0;
}
</style>

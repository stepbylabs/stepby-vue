<template>
  <WidgetCard :title="t('dashboard.operTypeDist')" icon="PieChart">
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
      :description="t('dashboard.operDistLoadFail')"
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
import request from '@/utils/request'
import { readCssVar } from '@/composables/useChart'
import { useEchartsWidget } from '@/composables/useEchartsWidget'
import { useAutoRefresh } from '@/composables/useAutoRefresh'
import WidgetCard from '../WidgetCard.vue'

interface TypeCount {
  insert: number
  update: number
  delete: number
  // b437：后端按 sys_oper_type 全档返回（导出/导入/强退/生成代码/清空各自独立），
  // 老后端只回四桶时这些键是 undefined ⇒ `hasData` / 渲染都要按缺省 0 处理。
  export?: number
  import?: number
  forceLogout?: number
  genCode?: number
  clean?: number
  other: number
}

/** 后端字段名 → sys_oper_type code（与 `useAuditCharts.formatBusinessType` 同一份字典口径）。 */
const TYPE_CODE: Record<keyof TypeCount, number> = {
  insert: 1,
  update: 2,
  delete: 3,
  export: 5,
  import: 6,
  forceLogout: 7,
  genCode: 8,
  clean: 9,
  other: 0
}

const { t } = useI18n()

const { el, loading, error, empty, loaded, lastSuccessAt, refresh, download } = useEchartsWidget<TypeCount>({
  name: 'oper',
  fetchData: async () =>
    ((await request({ url: '/monitor/operlog/stats-by-type', method: 'get' })) as { data?: TypeCount }).data || {
      insert: 0,
      update: 0,
      delete: 0,
      other: 0
    },
  hasData: (d) => Object.values(d).some((v) => (v || 0) > 0),
  buildOption: (d) => {
    // b437：按 `sys_oper_type` 全档渲染。缺键（老后端）由 `|| 0` + `> 0` 过滤自然消失，
    // 不再把导出/导入/强退/清空并成一块"其他"——那样饼图看不出"谁在导出数据"。
    const keyMap: Record<string, string> = {
      insert: t('auditDashboard.businessType.insert'),
      update: t('auditDashboard.businessType.update'),
      delete: t('auditDashboard.businessType.delete'),
      export: t('auditDashboard.businessType.export'),
      import: t('auditDashboard.businessType.import'),
      forceLogout: t('auditDashboard.businessType.forceLogout'),
      genCode: t('auditDashboard.businessType.genCode'),
      clean: t('auditDashboard.businessType.clean'),
      other: t('auditDashboard.businessType.other')
    }
    // 固定按字典顺序输出，保证同一份数据每次渲染的扇区顺序与配色稳定
    const data = (Object.keys(TYPE_CODE) as (keyof TypeCount)[])
      .map((key) => ({ name: keyMap[key] || key, value: d[key] || 0 }))
      .filter((item) => item.value > 0)
    return {
      tooltip: { trigger: 'item', formatter: '{a}<br/>{b}: {c} ({d}%)' },
      legend: { orient: 'vertical', left: 'left' },
      series: [
        {
          name: t('dashboard.operTypeDist'),
          type: 'pie',
          radius: ['40%', '70%'],
          avoidLabelOverlap: false,
          label: { show: true, formatter: '{b}: {c}' },
          data,
          color: [
            readCssVar('--el-color-success', '#67c23a'),
            readCssVar('--el-color-primary', '#409eff'),
            readCssVar('--el-color-danger', '#f56c6c'),
            readCssVar('--el-color-warning', '#e6a23c'),
            readCssVar('--el-color-info', '#909399')
          ]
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

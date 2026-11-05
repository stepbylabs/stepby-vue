<template>
  <!-- 顶部统计卡片（5 张，错峰入场动效保留在父级 el-row 内） -->
  <el-col v-motion="staggerChildren(0)" :xs="12" :sm="12" :md="6" :lg="6">
    <el-card class="stat-card mb-3 stat-users" shadow="hover">
      <div class="stat-content flex items-center gap-[14px]">
        <div class="stat-icon w-12 h-12 rounded-[10px] flex items-center justify-center text-2xl text-white shrink-0">
          <el-icon><User /></el-icon>
        </div>
        <div class="stat-info flex-1 min-w-0">
          <div class="stat-value text-2xl font-semibold text-text-primary leading-[1.2]">
            {{ fmt(stats.totalUsers) }}
          </div>
          <div class="stat-label text-xs text-text-secondary mt-0.5">{{ t('dashboard.totalUsers') }}</div>
          <div
            class="stat-trend text-[12px] text-text-secondary mt-1 flex items-center gap-0.5"
            :class="positive(stats.newUsers) ? 'up' : ''"
          >
            <el-icon v-if="positive(stats.newUsers)"><Top /></el-icon>
            {{ t('dashboard.weekNew') }} {{ fmt(stats.newUsers) }}
          </div>
        </div>
      </div>
    </el-card>
  </el-col>
  <el-col v-motion="staggerChildren(1)" :xs="12" :sm="12" :md="6" :lg="6">
    <el-card class="stat-card mb-3 stat-roles" shadow="hover">
      <div class="stat-content flex items-center gap-[14px]">
        <div class="stat-icon w-12 h-12 rounded-[10px] flex items-center justify-center text-2xl text-white shrink-0">
          <el-icon><UserFilled /></el-icon>
        </div>
        <div class="stat-info flex-1 min-w-0">
          <div class="stat-value text-2xl font-semibold text-text-primary leading-[1.2]">
            {{ fmt(stats.totalRoles) }}
          </div>
          <div class="stat-label text-xs text-text-secondary mt-0.5">{{ t('dashboard.activeRoles') }}</div>
          <div class="stat-trend text-[12px] text-text-secondary mt-1 flex items-center gap-0.5">
            {{ fmt(stats.activeRoles) }} {{ t('dashboard.activeRolesSuffix') }}
          </div>
        </div>
      </div>
    </el-card>
  </el-col>
  <el-col v-motion="staggerChildren(2)" :xs="12" :sm="12" :md="6" :lg="6">
    <el-card class="stat-card mb-3 stat-logins" shadow="hover">
      <div class="stat-content flex items-center gap-[14px]">
        <div class="stat-icon w-12 h-12 rounded-[10px] flex items-center justify-center text-2xl text-white shrink-0">
          <el-icon><Monitor /></el-icon>
        </div>
        <div class="stat-info flex-1 min-w-0">
          <div class="stat-value text-2xl font-semibold text-text-primary leading-[1.2]">
            {{ fmt(stats.todayLogins) }}
          </div>
          <div class="stat-label text-xs text-text-secondary mt-0.5">{{ t('dashboard.todayLogin') }}</div>
          <div
            class="stat-trend text-[12px] text-text-secondary mt-1 flex items-center gap-0.5"
            :class="positive(stats.loginFail) ? 'down' : ''"
          >
            {{ t('dashboard.buttonFail') }} {{ fmt(stats.loginFail) }}
          </div>
        </div>
      </div>
    </el-card>
  </el-col>
  <el-col v-motion="staggerChildren(3)" :xs="12" :sm="12" :md="6" :lg="6">
    <el-card class="stat-card mb-3 stat-online" shadow="hover">
      <div class="stat-content flex items-center gap-[14px]">
        <div class="stat-icon w-12 h-12 rounded-[10px] flex items-center justify-center text-2xl text-white shrink-0">
          <el-icon><Connection /></el-icon>
        </div>
        <div class="stat-info flex-1 min-w-0">
          <div class="stat-value text-2xl font-semibold text-text-primary leading-[1.2]">
            {{ fmt(stats.onlineCount) }}
          </div>
          <div class="stat-label text-xs text-text-secondary mt-0.5">{{ t('dashboard.onlineUsers') }}</div>
          <div class="stat-trend up text-[12px] text-text-secondary mt-1 flex items-center gap-0.5">
            {{ t('dashboard.realtime') }}
          </div>
        </div>
      </div>
    </el-card>
  </el-col>
  <el-col v-motion="staggerChildren(4)" :xs="12" :sm="12" :md="6" :lg="6">
    <el-card class="stat-card mb-3 stat-anomaly" shadow="hover">
      <div class="stat-content flex items-center gap-[14px]">
        <div class="stat-icon w-12 h-12 rounded-[10px] flex items-center justify-center text-2xl text-white shrink-0">
          <el-icon><Warning /></el-icon>
        </div>
        <div class="stat-info flex-1 min-w-0">
          <div class="stat-value text-2xl font-semibold text-text-primary leading-[1.2]">
            {{ fmt(stats.todayAnomalyIps) }}
          </div>
          <div class="stat-label text-xs text-text-secondary mt-0.5">{{ t('dashboard.todayAnomaly') }}</div>
          <div
            class="stat-trend text-[12px] text-text-secondary mt-1 flex items-center gap-0.5"
            :class="positive(stats.todayAnomalyIps) ? 'down' : ''"
          >
            {{ t('dashboard.failIpCount') }}
          </div>
        </div>
      </div>
    </el-card>
  </el-col>
</template>

<script setup lang="ts">
import { User, UserFilled, Monitor, Connection, Warning, Top } from '@element-plus/icons-vue'
import { useMotionPresets } from '@/composables/useMotion'
import { formatMetric } from '@/utils/apiField'

/**
 * 八项指标逐字段可空（b156）：`null` ⇔ 后端这一项没读到。
 *
 * 类型上写成 `number` 就等于把"取不到"从组件的词汇表里删掉——调用方只能拿 `0` 顶替，
 * 而 `0` 是一个业务结论（今天零次登录 / 一个用户都没有）。父级（StatCardsWidget）
 * 交出 `null` 时会同时给一条"有 N 项没取到"的告警，`-` 因此不是无人解释的符号。
 */
interface StatCardStats {
  totalUsers: number | null
  newUsers: number | null
  totalRoles: number | null
  activeRoles: number | null
  todayLogins: number | null
  loginFail: number | null
  onlineCount: number | null
  todayAnomalyIps: number | null
}

defineProps<{ stats: StatCardStats }>()

const { t } = useI18n()
const fmt = formatMetric
/** 取不到的项不得被读成"没有增长/没有失败"：涨跌色与箭头只在真值 > 0 时出现 */
const positive = (value: number | null): boolean => value !== null && value > 0
// P0 动效：统计卡片错峰入场
const { staggerChildren } = useMotionPresets()
</script>

<style lang="scss" scoped>
.stat-card {
  :deep(.el-card__body) {
    padding: 16px;
  }
}

.stat-users .stat-icon {
  background: linear-gradient(135deg, var(--el-color-primary), var(--el-color-primary-light-3));
}
.stat-roles .stat-icon {
  background: linear-gradient(135deg, var(--el-color-success), var(--el-color-success-light-3));
}
.stat-logins .stat-icon {
  background: linear-gradient(135deg, var(--el-color-warning), var(--el-color-warning-light-3));
}
.stat-online .stat-icon {
  background: linear-gradient(135deg, var(--el-color-danger), var(--el-color-danger-light-3));
}
.stat-anomaly .stat-icon {
  background: linear-gradient(135deg, var(--el-color-info), var(--el-color-info-light-3));
}

.stat-trend {
  &.up {
    color: var(--el-color-success, #67c23a);
  }
  &.down {
    color: var(--el-color-danger, #f56c6c);
  }
}
</style>

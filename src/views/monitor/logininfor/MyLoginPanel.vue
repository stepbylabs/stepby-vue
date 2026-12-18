<template>
  <div class="my-login-panel">
    <!-- 顶部信息卡片：当前会话 + 异常提醒 -->
    <el-row :gutter="16" class="summary-cards mb-4">
      <el-col :xs="24" :sm="12" :md="6">
        <el-card shadow="hover" class="summary-card summary-current flex items-center p-4 mb-3 rounded-lg">
          <div class="summary-icon w-12 h-12 rounded-full flex items-center justify-center mr-3.5 shrink-0">
            <svg-icon icon-class="user" />
          </div>
          <div class="summary-meta flex-1 min-w-0">
            <div class="summary-label text-xs text-text-secondary mb-1">{{ t('myLogin.currentUser') }}</div>
            <div class="summary-value text-xl font-semibold text-text-primary leading-tight break-all">
              {{ userStore.name }}
            </div>
            <div class="summary-sub text-xs text-text-placeholder mt-1 whitespace-nowrap overflow-hidden text-ellipsis">
              {{ t('myLogin.currentSession') }}: {{ parseTime(currentSession?.loginTime) || '-' }}
            </div>
          </div>
        </el-card>
      </el-col>
      <el-col :xs="24" :sm="12" :md="6">
        <el-card shadow="hover" class="summary-card summary-total flex items-center p-4 mb-3 rounded-lg">
          <div class="summary-icon w-12 h-12 rounded-full flex items-center justify-center mr-3.5 shrink-0">
            <svg-icon icon-class="log" />
          </div>
          <div class="summary-meta flex-1 min-w-0">
            <div class="summary-label text-xs text-text-secondary mb-1">{{ t('myLogin.recentCount') }}</div>
            <div class="summary-value text-xl font-semibold text-text-primary leading-tight break-all">{{ total }}</div>
            <div class="summary-sub text-xs text-text-placeholder mt-1 whitespace-nowrap overflow-hidden text-ellipsis">
              {{ t('myLogin.successFail', { success: successCount, fail: failCount }) }}
            </div>
          </div>
        </el-card>
      </el-col>
      <el-col :xs="24" :sm="12" :md="6">
        <el-card shadow="hover" class="summary-card summary-ips flex items-center p-4 mb-3 rounded-lg">
          <div class="summary-icon w-12 h-12 rounded-full flex items-center justify-center mr-3.5 shrink-0">
            <svg-icon icon-class="international" />
          </div>
          <div class="summary-meta flex-1 min-w-0">
            <div class="summary-label text-xs text-text-secondary mb-1">{{ t('myLogin.commonIps') }}</div>
            <div class="summary-value text-xl font-semibold text-text-primary leading-tight break-all">
              {{ uniqueIps.length }}
            </div>
            <div class="summary-sub text-xs text-text-placeholder mt-1 whitespace-nowrap overflow-hidden text-ellipsis">
              {{ topIpsText }}
            </div>
          </div>
        </el-card>
      </el-col>
      <el-col :xs="24" :sm="12" :md="6">
        <el-card
          shadow="hover"
          :class="[
            'summary-card flex items-center p-4 mb-3 rounded-lg',
            hasAnomaly ? 'summary-anomaly-warn' : 'summary-anomaly-ok'
          ]"
        >
          <div class="summary-icon w-12 h-12 rounded-full flex items-center justify-center mr-3.5 shrink-0">
            <svg-icon icon-class="bug" />
          </div>
          <div class="summary-meta flex-1 min-w-0">
            <div class="summary-label text-xs text-text-secondary mb-1">{{ t('myLogin.anomaly') }}</div>
            <div class="summary-value text-xl font-semibold text-text-primary leading-tight break-all">
              {{ hasAnomaly ? t('myLogin.anomalyYes') : t('myLogin.anomalyNo') }}
            </div>
            <div class="summary-sub text-xs text-text-placeholder mt-1 whitespace-nowrap overflow-hidden text-ellipsis">
              {{ anomalyText }}
            </div>
          </div>
        </el-card>
      </el-col>
    </el-row>

    <!-- 异常登录提醒横幅 -->
    <Transition name="fade-slide">
      <el-alert
        v-if="hasAnomaly"
        :title="t('myLogin.anomalyBannerTitle')"
        :description="anomalyDetail"
        type="warning"
        show-icon
        :closable="false"
        class="anomaly-banner mb-4"
      />
    </Transition>

    <!-- 查询条件 -->
    <Transition name="expand-fade">
      <el-form
        :model="queryParams"
        ref="queryRef"
        :inline="true"
        v-show="showSearch"
        label-width="80px"
        class="query-form px-4 pt-4 rounded mb-3"
      >
        <el-form-item :label="t('myLogin.searchStatus')" prop="status">
          <el-select
            :aria-label="t('myLogin.searchStatus')"
            v-model="queryParams.status"
            :placeholder="t('myLogin.allStatus')"
            clearable
            class="w-[160px]"
          >
            <el-option v-for="dict in sys_common_status" :key="dict.value" :label="dict.label" :value="dict.value" />
          </el-select>
        </el-form-item>
        <el-form-item :label="t('myLogin.searchTime')" class="w-[380px]">
          <el-date-picker
            v-model="dateRange"
            value-format="YYYY-MM-DD HH:mm:ss"
            type="daterange"
            range-separator="-"
            :start-placeholder="t('myLogin.startDate')"
            :end-placeholder="t('myLogin.endDate')"
            :default-time="[new Date(2000, 1, 1, 0, 0, 0), new Date(2000, 1, 1, 23, 59, 59)]"
            :aria-label="t('myLogin.startDate')"
          />
        </el-form-item>
        <el-form-item>
          <el-button type="primary" icon="Search" @click="handleQuery">{{ t('common.search') }}</el-button>
          <el-button icon="Refresh" @click="resetQuery">{{ t('common.reset') }}</el-button>
        </el-form-item>
      </el-form>
    </Transition>

    <!-- 操作按钮 -->
    <el-row :gutter="10" class="mb8">
      <el-col :span="1.5">
        <el-button type="warning" plain icon="Warning" @click="refreshAnalysis">{{ t('myLogin.reanalyze') }}</el-button>
      </el-col>
      <right-toolbar v-model:showSearch="showSearch" @queryTable="getList" />
    </el-row>

    <!-- 最近一次刷新失败且仍有旧数据：失败必须可见（不得让旧数据冒充最新） -->
    <el-alert
      v-if="loadError && loginList.length > 0"
      type="warning"
      :closable="false"
      show-icon
      class="mb-2"
      data-test="my-login-load-error"
      :title="t('common.loadFailed')"
    >
      <el-button link type="primary" @click="getList">{{ t('common.retry') }}</el-button>
    </el-alert>

    <!-- 登录历史列表 -->
    <el-table
      ref="myLoginTableRef"
      v-loading="loading"
      :data="loginList"
      @sort-change="handleSortChange"
      :default-sort="sortArrow"
      highlight-current-row
    >
      <template #empty>
        <ListEmpty :load-error="loadError" @retry="getList" />
      </template>
      <el-table-column
        :label="t('myLogin.columnTime')"
        align="center"
        prop="loginTime"
        width="170"
        sortable="custom"
        :sort-orders="['descending', 'ascending']"
      >
        <template #default="scope">
          <span>{{ parseTime(scope.row.loginTime) }}</span>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('myLogin.columnStatus')"
        align="center"
        width="90"
        sortable="custom"
        prop="status"
        :sort-orders="['descending', 'ascending']"
      >
        <template #default="scope">
          <!-- b439：与上方筛选下拉（第 106 行）同尺——两处都取 `sys_common_status` 字典。
               此前这里走 `status === '0' ? 成功 : 失败` 的硬编码二分支：与字典是两份判据，
               字典被管理员改名/加档后此列不跟随（同页两套文案）。
               b445：颜色同样取字典 `elTagType`——b439 只改了文案，色档仍是手写二元，
               于是字典里那档标 `warning` 时会被渲染成 `danger`。 -->
          <el-tag :type="selectDictTagType(sys_common_status, scope.row.status)" size="small">
            {{ selectDictLabel(sys_common_status, scope.row.status) || '-' }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('myLogin.columnIp')"
        align="center"
        prop="ipaddr"
        width="140"
        sortable="custom"
        :sort-orders="['descending', 'ascending']"
      />
      <el-table-column
        :label="t('myLogin.columnLocation')"
        align="center"
        prop="loginLocation"
        show-overflow-tooltip
        min-width="140"
      />
      <el-table-column
        :label="t('myLogin.columnBrowser')"
        align="center"
        prop="browser"
        show-overflow-tooltip
        min-width="140"
      />
      <el-table-column :label="t('myLogin.columnOs')" align="center" prop="os" show-overflow-tooltip min-width="120" />
      <el-table-column
        :label="t('myLogin.columnMsg')"
        align="center"
        prop="msg"
        show-overflow-tooltip
        min-width="120"
      />
      <el-table-column :label="t('myLogin.columnSession')" align="center" width="100">
        <template #default="scope">
          <Transition mode="out-in" name="fade">
            <el-tag v-if="isCurrentSession(scope.row)" type="primary" size="small">
              {{ t('myLogin.sessionTag') }}
            </el-tag>
            <span v-else>-</span>
          </Transition>
        </template>
      </el-table-column>
    </el-table>

    <pagination
      v-show="total > 0"
      :total="total"
      v-model:page="queryParams.pageNum"
      v-model:limit="queryParams.pageSize"
      @pagination="getList"
    />
  </div>
</template>

<script setup lang="ts">
import type { FormInstance } from 'element-plus'
import { applySortChange } from '@/utils/sortDirection'
import { useSortArrow } from '@/composables/useSortArrow'
import { ref, reactive, computed, onMounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { listMyLogin as listLogininfor } from '@/api/monitor/logininfor'
import type { SysLogininfor, TableDataInfo, LogininforQueryParams } from '@/types'
import useUserStore from '@/store/modules/user'
import { addDateRange, selectDictLabel, selectDictTagType } from '@/utils/stepby'
import modal from '@/plugins/modal'
import { useMobileFilter } from '@/composables/useMobileFilter'
import { createLatestGuard } from '@/composables/latestRequest'
import { pageAfterEmptyResult } from '@/composables/useCrudTable'

const { t } = useI18n()
const userStore = useUserStore()
const { sys_common_status } = useDict('sys_common_status')
const queryRefRef = useTemplateRef<FormInstance>('queryRef')
const myLoginTableRef = useTemplateRef('myLoginTableRef')
let suppressSortChange = false

const loginList = shallowRef<SysLogininfor[]>([])
const loading = ref(true)
/** 列表请求守卫：连点搜索/翻页时只让最后一次请求的结局生效（b119） */
const listGuard = createLatestGuard()
// b102：失败态必须与"真的没有数据"可分（原实现 catch 静默，页面落回"暂无数据"）
const loadError = ref(false)
const showSearch = ref(true)
const total = ref(0)
const dateRange = ref<string[]>([])
const successCount = ref(0)
const failCount = ref(0)
// G-15a：移动端筛选收纳（<768 默认收起，断点跨越联动；桌面行为不变）
const { isMobile: isMobileFilter } = useMobileFilter(showSearch)
void isMobileFilter

// b426：不再传 userName——属主由后端登录态定死（`/monitor/my-login/list`），
// 前端带用户名只会让人误以为隔离发生在这里。
const queryParams = reactive<LogininforQueryParams>({
  pageNum: 1,
  pageSize: 10,
  status: undefined,
  orderByColumn: 'loginTime',
  isAsc: 'desc'
})

/** 当前会话标识（基于 IP + 浏览器 + 最近时间匹配） */
const currentSession = computed(() => loginList.value.find((r: SysLogininfor) => r.status === '0'))

/** 唯一 IP 列表 */
const uniqueIps = computed(() => {
  const set = new Set<string>()
  loginList.value.forEach((r: SysLogininfor) => r.ipaddr && set.add(r.ipaddr))
  return Array.from(set)
})

/** 最常用的 IP（取出现次数最多的前 2 个） */
const topIpsText = computed(() => {
  if (uniqueIps.value.length === 0) return '-'
  const counter: Record<string, number> = {}
  loginList.value.forEach((r: SysLogininfor) => {
    if (r.ipaddr) counter[r.ipaddr] = (counter[r.ipaddr] || 0) + 1
  })
  return Object.entries(counter)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
    .map(([ip]) => ip)
    .join(t('common.listSeparator'))
})

/** 异常登录检测 */
const hasAnomaly = computed(() => failCount.value >= 5 || uniqueIps.value.length > 5)
const anomalyText = computed(() =>
  hasAnomaly.value
    ? t('myLogin.anomalyTextWarn', { fail: failCount.value, ips: uniqueIps.value.length })
    : t('myLogin.anomalyTextOk')
)
const anomalyDetail = computed(() =>
  t('myLogin.anomalyBannerDetail', {
    total: total.value,
    fail: failCount.value,
    ips: uniqueIps.value.length
  })
)

/** 查询登录日志列表（返回本回合结局，供"重新分析"只在成功时提示） */
async function getList(): Promise<boolean> {
  const ticket = listGuard.begin()
  loading.value = true
  loadError.value = false
  try {
    const params = addDateRange(queryParams, dateRange.value)
    const res: TableDataInfo<SysLogininfor> = await listLogininfor(params)
    // 旧响应（期间又发起了新的查询）不得覆盖新请求的数据与结局
    if (!listGuard.isCurrent(ticket)) return false
    // 删掉末页最后一条后页码越界：有数据但本页为空 ⇒ 回退一页重取（b119）
    const nextPage = pageAfterEmptyResult(queryParams.pageNum, res.rows?.length ?? 0, res.total ?? 0)
    if (nextPage !== queryParams.pageNum) {
      queryParams.pageNum = nextPage
      return await getList()
    }
    loginList.value = res.rows || []
    total.value = res.total || 0
    successCount.value = loginList.value.filter((r: SysLogininfor) => r.status === '0').length
    failCount.value = loginList.value.filter((r: SysLogininfor) => r.status === '1').length
    return true
  } catch {
    if (!listGuard.isCurrent(ticket)) return false
    // 错误提示由响应拦截器统一弹出；页面侧只负责让失败可见（ListEmpty / 告警条）
    loadError.value = true
    return false
  } finally {
    if (listGuard.isCurrent(ticket)) loading.value = false
  }
}

/** 搜索 */
function handleQuery(): void {
  queryParams.pageNum = 1
  getList()
}

/** 重置 */
function resetQuery(): void {
  dateRange.value = []
  queryParams.status = undefined
  // 重置排序状态到默认值（表头箭头与查询参数一起回到 loginTime desc）
  queryParams.orderByColumn = 'loginTime'
  queryParams.isAsc = 'desc'
  queryRefRef.value?.resetFields()
  suppressSortChange = true
  myLoginTableRef.value?.sort('loginTime', 'descending')
  suppressSortChange = false
  handleQuery()
}

/** 箭头由页面实际下发的排序参数派生（成因见 composables/useSortArrow） */
const sortArrow = useSortArrow(queryParams)

/** 排序变更 */
function handleSortChange(column: { prop: string | null; order: string | null }): void {
  if (suppressSortChange) return
  applySortChange(queryParams, column, 'short')
  getList()
}

/** 是否当前会话 */
function isCurrentSession(row: SysLogininfor): boolean {
  if (!currentSession.value) return false
  return row === currentSession.value
}

/** 重新分析异常（重新查询；提示由本回合结局驱动，失败不得报成功） */
async function refreshAnalysis(): Promise<void> {
  const ok = await getList()
  if (ok) {
    modal.msgSuccess(t('myLogin.reanalyzeSuccess'))
  }
}

onMounted(async () => {
  await getList()
})
</script>

<style scoped>
.summary-card {
  border: none;
  transition: all 0.3s ease;
}

.summary-card:hover {
  transform: translateY(-2px);
  box-shadow: 0 6px 16px rgba(0, 0, 0, 0.08);
}

.summary-icon {
  font-size: 22px;
  color: var(--el-color-white);
}

.summary-current .summary-icon {
  background: linear-gradient(135deg, var(--el-color-primary), var(--el-color-primary-light-3));
}

.summary-total .summary-icon {
  background: linear-gradient(135deg, var(--el-color-success), var(--el-color-success-light-3));
}

.summary-ips .summary-icon {
  background: linear-gradient(135deg, var(--el-color-warning), var(--el-color-warning-light-3));
}

.summary-anomaly-ok .summary-icon {
  background: linear-gradient(135deg, var(--el-color-success), var(--el-color-success-light-3));
}

.summary-anomaly-warn .summary-icon {
  background: linear-gradient(135deg, var(--el-color-danger), var(--el-color-danger-light-3));
}

.summary-anomaly-warn {
  border-left: 4px solid var(--el-color-danger) !important;
}

.query-form {
  background: var(--el-bg-color);
}

:deep(html.dark) .summary-value {
  color: var(--el-text-color-primary);
}

:deep(html.dark) .summary-label,
:deep(html.dark) .summary-sub {
  color: var(--el-text-color-secondary);
}

:deep(.el-tag) {
  transition: all 0.2s ease;
}
</style>

<template>
  <div class="app-container">
    <el-tabs v-model="activeTab" class="logininfor-tabs">
      <!-- Tab 1: 全部日志（管理员视角） -->
      <el-tab-pane v-if="hasLogininforPerm" :label="t('logininfor.tab.allLog')" name="admin">
        <Transition name="expand-fade">
          <el-form :model="queryParams" ref="queryRef" :inline="true" v-show="showSearch" label-width="68px">
            <el-form-item :label="t('logininfor.search.ipaddr')" prop="ipaddr">
              <el-input
                v-model="queryParams.ipaddr"
                :placeholder="t('logininfor.search.phIpaddr')"
                :maxlength="50"
                clearable
                class="w-[240px]"
                @keyup.enter="handleQuery"
                :aria-label="t('logininfor.search.phIpaddr')"
              />
            </el-form-item>
            <el-form-item :label="t('logininfor.search.userName')" prop="userName">
              <el-input
                v-model="queryParams.userName"
                :placeholder="t('logininfor.search.phUserName')"
                :maxlength="30"
                clearable
                class="w-[240px]"
                @keyup.enter="handleQuery"
                :aria-label="t('logininfor.search.phUserName')"
              />
            </el-form-item>
            <el-form-item :label="t('common.column.status')" prop="status">
              <el-select
                :aria-label="t('common.column.status')"
                v-model="queryParams.status"
                :placeholder="t('logininfor.search.phStatus')"
                clearable
                class="w-[240px]"
              >
                <el-option
                  v-for="dict in sys_common_status"
                  :key="dict.value"
                  :label="dict.label"
                  :value="dict.value"
                />
              </el-select>
            </el-form-item>
            <el-form-item :label="t('logininfor.search.loginTime')" class="w-[308px]">
              <el-date-picker
                v-model="dateRange"
                value-format="YYYY-MM-DD HH:mm:ss"
                type="daterange"
                range-separator="-"
                :start-placeholder="t('common.form.startDate')"
                :end-placeholder="t('common.form.endDate')"
                :default-time="[new Date(2000, 1, 1, 0, 0, 0), new Date(2000, 1, 1, 23, 59, 59)]"
                :aria-label="t('common.form.startDate')"
              ></el-date-picker>
            </el-form-item>
            <el-form-item>
              <TenantFilter v-model="queryParams.tenantId" @search="handleQuery" />
            </el-form-item>
            <el-form-item>
              <el-button type="primary" icon="Search" @click="handleQuery">{{ t('common.search') }}</el-button>
              <el-button icon="Refresh" @click="resetQuery">{{ t('common.reset') }}</el-button>
            </el-form-item>
          </el-form>
        </Transition>

        <el-row :gutter="10" class="mb8">
          <el-col :span="1.5">
            <el-button
              type="danger"
              plain
              icon="Delete"
              :disabled="multiple"
              @click="handleDelete"
              v-hasPermi="['monitor:logininfor:remove']"
            >
              {{ t('common.delete') }}
            </el-button>
          </el-col>
          <el-col :span="1.5">
            <el-button
              type="danger"
              plain
              icon="Delete"
              @click="handleClean"
              v-hasPermi="['monitor:logininfor:remove']"
            >
              {{ t('common.clear') }}
            </el-button>
          </el-col>
          <el-col :span="1.5">
            <el-button
              type="primary"
              plain
              icon="Unlock"
              :disabled="single"
              @click="handleUnlock"
              v-hasPermi="['monitor:logininfor:unlock']"
            >
              {{ t('logininfor.btn.unlock') }}
            </el-button>
          </el-col>
          <el-col :span="1.5">
            <el-button
              type="warning"
              plain
              icon="Download"
              @click="handleExport"
              v-hasPermi="['monitor:logininfor:export']"
            >
              {{ t('common.export') }}
            </el-button>
          </el-col>
          <!-- b632：通用异步大导出（当前筛选条件提交后台，任务中心查看进度并下载） -->
          <el-col :span="1.5">
            <el-button
              type="warning"
              plain
              icon="Timer"
              :loading="asyncExportLoading"
              @click="handleAsyncExport"
              v-hasPermi="['monitor:logininfor:export']"
            >
              {{ t('common.asyncExport') }}
            </el-button>
          </el-col>
          <right-toolbar v-model:showSearch="showSearch" :columns="columns" @queryTable="getList"></right-toolbar>
        </el-row>

        <Transition name="fade" mode="out-in">
          <SkeletonTable v-if="loading" :columns="10" :rows="8" />
          <el-table
            v-else
            ref="logininforRef"
            v-loading="loading"
            :data="logininforList"
            :row-key="(row: SysLogininfor) => String(row.infoId)"
            @selection-change="onSelectionChange"
            :default-sort="sortArrow"
            @sort-change="handleSortChange"
          >
            <el-table-column type="selection" width="55" align="center" />
            <el-table-column
              v-if="columns.infoId.visible"
              :label="t('logininfor.column.infoId')"
              align="center"
              prop="infoId"
              sortable="custom"
              :sort-orders="['descending', 'ascending']"
            />
            <TenantColumn />
            <el-table-column
              v-if="columns.userName.visible"
              :label="t('logininfor.column.userName')"
              align="center"
              prop="userName"
              show-overflow-tooltip
              sortable="custom"
              :sort-orders="['descending', 'ascending']"
            />
            <el-table-column
              v-if="columns.ipaddr.visible"
              :label="t('logininfor.column.ipaddr')"
              align="center"
              prop="ipaddr"
              show-overflow-tooltip
              sortable="custom"
              :sort-orders="['descending', 'ascending']"
            />
            <el-table-column
              v-if="columns.loginLocation.visible"
              :label="t('logininfor.column.loginLocation')"
              align="center"
              prop="loginLocation"
              show-overflow-tooltip
            />
            <el-table-column
              v-if="columns.os.visible"
              :label="t('logininfor.column.os')"
              align="center"
              prop="os"
              show-overflow-tooltip
            />
            <el-table-column
              v-if="columns.browser.visible"
              :label="t('logininfor.column.browser')"
              align="center"
              prop="browser"
              show-overflow-tooltip
            />
            <el-table-column
              v-if="columns.status.visible"
              :label="t('logininfor.column.status')"
              align="center"
              prop="status"
              sortable="custom"
              :sort-orders="['descending', 'ascending']"
            >
              <template #default="scope">
                <dict-tag :options="sys_common_status" :value="scope.row.status" />
              </template>
            </el-table-column>
            <el-table-column
              v-if="columns.msg.visible"
              :label="t('common.column.description')"
              align="center"
              prop="msg"
              show-overflow-tooltip
            />
            <el-table-column
              v-if="columns.loginTime.visible"
              :label="t('logininfor.column.loginTime')"
              align="center"
              prop="loginTime"
              sortable="custom"
              :sort-orders="['descending', 'ascending']"
              width="180"
            >
              <template #default="scope">
                <span>{{ parseTime(scope.row.loginTime) }}</span>
              </template>
            </el-table-column>
            <template #empty>
              <list-empty :load-error="loadError" @retry="retryLoad" />
            </template>
          </el-table>
        </Transition>

        <pagination
          v-show="total > 0"
          :total="total"
          v-model:page="queryParams.pageNum"
          v-model:limit="queryParams.pageSize"
          @pagination="getList"
        />
      </el-tab-pane>

      <!-- Tab 2: 我的登录（用户视角，登录即可见 —— 后端 /monitor/my-login/list 仅要求登录） -->
      <el-tab-pane :label="t('logininfor.tab.myLogin')" name="user">
        <MyLoginPanel />
      </el-tab-pane>
    </el-tabs>
  </div>
</template>

<script setup lang="ts" name="Logininfor">
import { applySortChange, type SortEffect } from '@/utils/sortDirection'
import { useSortArrow } from '@/composables/useSortArrow'
import SkeletonTable from '@/components/SkeletonTable/index.vue'
import TenantColumn from '@/components/TenantColumn/index.vue'
import TenantFilter from '@/components/TenantFilter/index.vue'
import { list, delLogininfor, cleanLogininfor, unlockLogininfor } from '@/api/monitor/logininfor'
import type { FormInstance, TabPaneName } from 'element-plus'
import modal from '@/plugins/modal'
import { submitAsyncExport } from '@/api/system/asyncExport'
import { addDateRange, cleanupRangeParams } from '@/utils/stepby'
import { useAutoRefresh } from '@/composables/useAutoRefresh'
import { useRowActionGuard } from '@/composables/useRowActionGuard'
import { useExport } from '@/composables/useExport'
import { resetQueryDefaults, useCrudTable } from '@/composables/useCrudTable'
import { useMobileFilter } from '@/composables/useMobileFilter'
import type { SysLogininfor, LogininforQueryParams } from '@/types/api/monitor/logininfor'
import MyLoginPanel from './MyLoginPanel.vue'
import { checkPermi } from '@/utils/permission'
import { useTableColumns } from '@/composables/useTableColumns'
import { useColumnPreferences } from '@/composables/useColumnPreferences'
import type { TableColumnDef } from '@/utils/userPrefs'
import type { TableShowColumns } from '@/types/api/common'

const { t } = useI18n()
const queryRef = useTemplateRef<FormInstance>('queryRef')
const logininforRef = useTemplateRef('logininforRef')
const { sys_common_status } = useDict('sys_common_status')

// UX-7：列显隐偏好持久化 —— 接入 useTableColumns（用户偏好持久化单一数据源）：
// 偏好恢复 → columns ref；RightToolbar 直改 visible → 回写偏好（刷新/换设备保持一致）
// 读写 glue 由 useColumnPreferences 提供（合并写，不覆盖其它页面偏好）
const columnPrefs = useColumnPreferences('monitor:logininfor')
const LOGININFOR_TABLE_KEY = 'monitor:logininfor'
// 列定义顺序即设置面板展示顺序；多选列/租户列不参与显隐偏好（常驻）
const LOGININFOR_COLUMN_DEFS: TableColumnDef[] = [
  { key: 'infoId' },
  { key: 'userName' },
  { key: 'ipaddr' },
  { key: 'loginLocation' },
  { key: 'os' },
  { key: 'browser' },
  { key: 'status' },
  { key: 'msg' },
  { key: 'loginTime' }
]
// P2a：label 工厂——locale 切换时由 composable 重建 columns label（visible 偏好保留）
const LOGININFOR_COLUMN_LABELS = () => ({
  infoId: t('logininfor.column.infoId'),
  userName: t('logininfor.column.userName'),
  ipaddr: t('logininfor.column.ipaddr'),
  loginLocation: t('logininfor.column.loginLocation'),
  os: t('logininfor.column.os'),
  browser: t('logininfor.column.browser'),
  status: t('logininfor.column.status'),
  msg: t('common.column.description'),
  loginTime: t('logininfor.column.loginTime')
})
const {
  visibleKeys: logininforVisibleKeys,
  toggle: toggleLogininforColumn,
  bindLabels: bindLogininforLabels
} = useTableColumns({
  pageKey: LOGININFOR_TABLE_KEY,
  columns: LOGININFOR_COLUMN_DEFS,
  labels: LOGININFOR_COLUMN_LABELS,
  getSaved: () => columnPrefs.saved(),
  save: columnPrefs.save
})

// M1: columns 保持 ref（非 computed），因为 RightToolbar 通过 props 直接 mutate visible 属性来切换列显隐；
// 若改 computed，语言切换时 computed 重新求值会返回新对象，丢失用户已切换的 visible 状态。
const columns = ref<Record<string, TableShowColumns>>({
  infoId: { label: t('logininfor.column.infoId'), visible: true },
  userName: { label: t('logininfor.column.userName'), visible: true },
  ipaddr: { label: t('logininfor.column.ipaddr'), visible: true },
  loginLocation: { label: t('logininfor.column.loginLocation'), visible: true },
  os: { label: t('logininfor.column.os'), visible: true },
  browser: { label: t('logininfor.column.browser'), visible: true },
  status: { label: t('logininfor.column.status'), visible: true },
  msg: { label: t('common.column.description'), visible: true },
  loginTime: { label: t('logininfor.column.loginTime'), visible: true }
})
// P2a：locale 切换 → columns label 自动更新（labelMap immediate 应用 + watch 跟随）
bindLogininforLabels(columns)

// 偏好 → columns ref（immediate：setup 内同步应用，先于深 watch 注册避免回写回环）
watch(
  logininforVisibleKeys,
  (keys: string[]) => {
    for (const key of Object.keys(columns.value)) {
      columns.value[key].visible = keys.includes(key)
    }
  },
  { immediate: true }
)
// RightToolbar 直改 columns.visible → 回写 useTableColumns（内部仅在真正变化时持久化）
// columns 为原地逐键修改（非整体替换），浅监听不触发；改用 computed 签名仅跟踪 visible 位，
// label 更新（bindLabels）不再触发 deep 全量遍历。
const columnsVisibleSig = computed(() =>
  (Object.values(columns.value) as TableShowColumns[]).map((c) => (c.visible ? 1 : 0)).join('')
)
watch(columnsVisibleSig, () => {
  const v = columns.value
  for (const key of Object.keys(v)) {
    if (logininforVisibleKeys.value.includes(key) !== v[key].visible) {
      toggleLogininforColumn(key, v[key].visible)
    }
  }
})

const selectName = ref<string[]>([])
const dateRange = ref<string[]>([])
const defaultSort = ref<SortEffect>({ prop: 'loginTime', order: 'descending' })

// 查询参数
const queryParams = ref<LogininforQueryParams>({
  pageNum: 1,
  pageSize: 10,
  ipaddr: undefined,
  userName: undefined,
  status: undefined,
  orderByColumn: undefined,
  isAsc: undefined
})

const form = ref<SysLogininfor>({} as SysLogininfor)
const formRef = ref<FormInstance | null>(null)

// 权限判断：一律走 checkPermi（超管 `*:*:*` 的判定只有那一处实现）
const hasLogininforPerm = computed(() => checkPermi(['monitor:logininfor:list']))
// b426：「我的登录」页签**不需要权限键**。它读 `/monitor/my-login/list`，后端
// `is_login_only_path` 白名单里是"仅登录"，属主恒由登录态决定。
// 旧的 `checkPermi(['monitor:mylogin:list'])` 引用的是一个**已被删除**的键
// （menu 123 随 `m20260802_000003_merge_session_login_menus` 合并进登录日志菜单），
// 于是对除超管外的所有人恒 false ⇒ 页签永不渲染 ⇒ 后端那个仅登录端点成了无人可达的能力，
// 且无 `monitor:logininfor:list` 的用户连自己的登录记录都看不到。
// 前端判据必须与后端判据同源：后端"仅登录"，前端就不该再加 RBAC 门。

// 默认激活 tab。类型取 EP 的 TabPaneName：el-tabs 自持内部状态，守卫写回被丢弃时不回弹
// （实测见 utils/epModel.test.ts），值域由模板两个静态 name 封闭，故不加运行时守卫。
const activeTab = ref<TabPaneName>(hasLogininforPerm.value ? 'admin' : 'user')

const {
  dataList: logininforList,
  loading,
  showSearch,
  single,
  multiple,
  total,
  getList,
  loadError,
  retryLoad,
  handleQuery,
  handleSelectionChange,
  handleDelete
} = useCrudTable<SysLogininfor, LogininforQueryParams>({
  listApi: (params) => list(addDateRange(params as Record<string, unknown>, dateRange.value) as LogininforQueryParams),
  deleteApi: delLogininfor,
  idField: 'infoId',
  defaultForm: () => ({}) as SysLogininfor,
  titleKey: 'logininfor.title',
  deleteTipKey: 'logininfor.tip.confirmDelete',
  queryParams,
  form,
  formRef,
  queryRef
})

// G-15a：移动端筛选收纳（<768 默认收起，断点跨越联动；桌面行为不变）
const { isMobile: isMobileFilter } = useMobileFilter(showSearch)
void isMobileFilter

/**
 * b604：`table.sort()` 必 emit `sort-change`。重置时先落默认排序并忽略该事件，
 * 避免「handleQuery 一次 + sort-change 再取一次」双请求及排序方向漂移。
 */
let suppressSortChange = false

/** 重置按钮操作（审计 2.5 修复：重置后必须刷新列表）
 * 清除日期范围、重置排序参数并重新触发查询；与原始行为一致（重置后重新应用默认排序）。
 */
function resetQuery() {
  dateRange.value = []
  queryParams.value.tenantId = undefined
  queryRef.value?.resetFields()
  // 批六十四修复（F137⑤ 实证）：EP form-item initialValue 被「URL 同步 + fullPath 重挂载」
  // 污染为搜索值，resetFields 只会“重置回搜索值”——必须显式恢复页面定义的干净默认快照
  resetQueryDefaults(queryParams)
  // defaultSort 可能被 URL 恢复的排序回灌过（见上方），重置必须把它也拉回页面默认
  defaultSort.value = { prop: 'loginTime', order: 'descending' }
  queryParams.value.pageNum = 1
  queryParams.value.orderByColumn = defaultSort.value.prop
  queryParams.value.isAsc = defaultSort.value.order
  suppressSortChange = true
  logininforRef.value?.sort(defaultSort.value.prop, defaultSort.value.order)
  suppressSortChange = false
  getList()
}

/** 多选框选中数据（在基类基础上记录用户名用于解锁） */
function onSelectionChange(selection: SysLogininfor[]) {
  handleSelectionChange(selection)
  // b416：`userName` 在类型上是可选的（系统级日志可能没有账号），裸 `!` 会把它变成
  // `undefined`，解锁请求遂变成 `/unlock/undefined`——后端找不到该用户、删除 0 行
  // 仍返回 200「解锁成功」。这里只收**有账号名**的行；一条都没有时按"未选择"提示。
  selectName.value = selection
    .map((item) => item.userName)
    .filter((name): name is string => typeof name === 'string' && name !== '')
}

/** 箭头由页面实际下发的排序参数派生（成因见 composables/useSortArrow） */
const sortArrow = useSortArrow(queryParams, () => defaultSort.value)

/** 排序触发事件 */
function handleSortChange(column: { prop: string | null; order: string | null }) {
  if (suppressSortChange) return
  applySortChange(queryParams.value, column)
  getList()
}

/**
 * 清空 / 解锁的同步互斥（b157 项 8）
 *
 * 改造前两个处理器都写成 `modal\n  .confirm(...).then(() => 出网)`，确认之前界面上一个在途标志
 * 都没有 ⇒ 连点两次弹两个框、各做一遍：清空第二次只是重复删（0 行），**解锁第二次会把刚解锁的
 * 账号再走一遍锁定计数流程**，而用户看到的是"这句话失败了"。
 */
const { guarded: guardLockAction } = useRowActionGuard<string>()

/** 清空按钮操作 */
function handleClean() {
  // b419：选了时间范围就只清该区间（与 operlog/frontendError 及后端 cleanup_range 同判据）。
  // 旧实现无条件调 `cleanLogininfor()` ⇒ 用户筛了 7 天、点"清空"却把全部历史删除。
  const params = cleanupRangeParams(dateRange.value)
  const tip = params
    ? t('logininfor.tip.confirmClearRange', { begin: dateRange.value[0], end: dateRange.value[1] })
    : t('logininfor.tip.confirmClear')
  void guardLockAction(
    'clean',
    () => modal.confirm(tip),
    async () => {
      await cleanLogininfor(params)
      getList()
      modal.msgSuccess(t('common.clearSuccess'))
    }
  )
}

/** 解锁按钮操作 */
function handleUnlock() {
  // 单选校验：解锁仅支持单条记录
  if (selectName.value.length !== 1) {
    modal.msgWarning(t('common.selectOneToUnlock'))
    return
  }
  const username = selectName.value[0]
  void guardLockAction(
    `unlock:${username}`,
    () => modal.confirm(t('logininfor.tip.confirmUnlock', { name: username })),
    async () => {
      await unlockLogininfor(username)
      modal.msgSuccess(t('logininfor.tip.unlockSuccess', { name: username }))
      // b416：解锁会删除该账号的失败日志（后端 `unlock_user`）并清零锁定计数，
      // 不刷新的话列表仍显示已被删除的行——管理员看不出这次点击到底生效没有，
      // 也无法确认账号已恢复（同一页面的删除/清空分支本来就都带 getList）。
      getList()
    }
  )
}

/** 导出按钮操作（由 useExport 提供） */
const { handleExport: rawHandleExport } = useExport('/monitor/logininfor/export', 'logininfor', {
  successKey: 'common.exportSuccess'
})
function handleExport() {
  rawHandleExport(addDateRange({ ...queryParams.value }, dateRange.value))
}

/** b632：异步导出——提交当前筛选条件到后台任务，完成后在任务中心下载 */
const asyncExportLoading = ref(false)
function handleAsyncExport() {
  if (asyncExportLoading.value) return
  asyncExportLoading.value = true
  const filters: Record<string, unknown> = { ...addDateRange({ ...queryParams.value }, dateRange.value) }
  delete filters.pageNum
  delete filters.pageSize
  submitAsyncExport({ module: 'logininfor', filters })
    .then(() => {
      modal.msgSuccess(t('common.asyncExportSubmitted'))
    })
    .catch(() => {})
    .finally(() => {
      asyncExportLoading.value = false
    })
}

// TierS-7: 接入自动刷新（读取 userPrefs.autoRefreshInterval，0 表示禁用）
// hooks 规则：useAutoRefresh 必须在 setup 顶层调用，回调内判断权限
useAutoRefresh(() => {
  if (hasLogininforPerm.value) getList()
})

// 仅 admin tab 可见时才加载管理员数据
if (hasLogininforPerm.value) {
  getList()
}
</script>

<style scoped lang="scss">
.logininfor-tabs {
  :deep(.el-tabs__content) {
    transition: opacity 0.2s ease;
  }
}
</style>

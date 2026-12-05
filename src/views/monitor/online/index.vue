<template>
  <div class="app-container">
    <el-tabs v-model="activeTab" class="online-tabs">
      <!-- Tab 1: 全部在线（管理员视角） -->
      <el-tab-pane v-if="hasOnlinePerm" :label="t('online.tab.allOnline')" name="admin">
        <el-form :model="queryParams" ref="queryRef" :inline="true" v-show="showSearch">
          <el-form-item :label="t('online.search.ipaddr')" prop="ipaddr">
            <el-input
              v-model="queryParams.ipaddr"
              :aria-label="t('online.search.ipaddr')"
              :placeholder="t('online.search.phIpaddr')"
              :maxlength="50"
              clearable
              class="w-[200px]"
              @keyup.enter="handleQuery"
            />
          </el-form-item>
          <el-form-item :label="t('online.search.userName')" prop="userName">
            <el-input
              v-model="queryParams.userName"
              :aria-label="t('online.search.userName')"
              :placeholder="t('online.search.phUserName')"
              :maxlength="30"
              clearable
              class="w-[200px]"
              @keyup.enter="handleQuery"
            />
          </el-form-item>
          <!-- §27.13.2 分层视图：租户筛选仅平台操作者（tid=0）可见；租户操作者后端恒按本租户过滤。
               单机模式（showTenantFilter=false）一并隐藏——与 TenantFilter 组件同一布场口径 -->
          <el-form-item
            v-if="isPlatform && userStore.showTenantFilter"
            :label="t('online.search.tenantId')"
            prop="tenantId"
          >
            <el-input-number
              v-model="queryParams.tenantId"
              :min="0"
              :controls="false"
              :placeholder="t('online.search.phTenantId')"
              class="w-[140px]"
              @keyup.enter="handleQuery"
            />
          </el-form-item>
          <el-form-item>
            <el-button type="primary" icon="Search" @click="handleQuery">{{ t('common.search') }}</el-button>
            <el-button icon="Refresh" @click="resetQuery">{{ t('common.reset') }}</el-button>
          </el-form-item>
        </el-form>
        <!-- 前端 slice 分页：在线用户列表通常数据量小，全量拉取后前端分页即可，避免每页请求 -->
        <el-row :gutter="10" class="mb8">
          <el-col :span="1.5">
            <el-button
              v-hasPermi="['monitor:online:batchLogout']"
              type="danger"
              plain
              icon="Delete"
              :disabled="selectedTokenIds.length === 0"
              @click="handleBatchForceLogout"
            >
              {{ t('online.btn.batchForceLogout') }}
            </el-button>
          </el-col>
          <right-toolbar v-model:showSearch="showSearch" @queryTable="getList"></right-toolbar>
        </el-row>
        <!-- b279：批量强退的勾选必须跨自动刷新/搜索/强退后的 getList 存活。
             :data="pagedOnlineList" 每次 getList 换新引用，EP 的 setData 在
             dataInstanceChanged 分支无条件 clearSelection；row-key 不参与该分支，
             只有 reserve-selection + row-key 组合才能让 EP 按 key 保留选中（与
             system/user/authRole.vue 同口径）。行 tokenId 是会话稳定唯一键。 -->
        <el-table
          ref="onlineTableRef"
          v-loading="loading"
          :data="pagedOnlineList"
          :row-key="(row: SysUserOnline) => row.tokenId!"
          class="w-full"
          @selection-change="handleSelectionChange"
        >
          <el-table-column type="selection" :reserve-selection="true" width="55" align="center" />
          <el-table-column :label="t('common.column.sort')" width="50" type="index" align="center">
            <template #default="scope">
              <span>{{ (pageNum - 1) * pageSize + scope.$index + 1 }}</span>
            </template>
          </el-table-column>
          <el-table-column
            :label="t('online.column.tokenId')"
            align="center"
            prop="tokenId"
            min-width="180"
            show-overflow-tooltip
          />
          <el-table-column
            :label="t('online.column.userName')"
            align="center"
            prop="userName"
            min-width="120"
            show-overflow-tooltip
          />
          <!-- §27.13.2 分层视图：租户列仅平台视图展示（租户操作者全部会话同属本租户）；
               单机模式（[tenant].management=false ⇒ showTenantColumn=false）一并隐藏——
               与 TenantColumn 组件消费同一布场，租户列可见性全站单一口径 -->
          <el-table-column
            v-if="isPlatform && userStore.showTenantColumn"
            :label="t('online.column.tenantName')"
            align="center"
            prop="tenantName"
            min-width="120"
            show-overflow-tooltip
          >
            <template #default="{ row }">
              {{
                row.tenantName ||
                (row.tenantId === PLATFORM_TENANT_ID ? t('common.platformTenant') : `#${row.tenantId}`)
              }}
            </template>
          </el-table-column>
          <el-table-column
            :label="t('online.column.deptName')"
            align="center"
            prop="deptName"
            min-width="120"
            show-overflow-tooltip
          />
          <el-table-column
            :label="t('online.column.ipaddr')"
            align="center"
            prop="ipaddr"
            min-width="130"
            show-overflow-tooltip
          />
          <el-table-column
            :label="t('online.column.loginLocation')"
            align="center"
            prop="loginLocation"
            min-width="120"
            show-overflow-tooltip
          />
          <el-table-column
            :label="t('online.column.os')"
            align="center"
            prop="os"
            min-width="130"
            show-overflow-tooltip
          />
          <el-table-column
            :label="t('online.column.browser')"
            align="center"
            prop="browser"
            min-width="130"
            show-overflow-tooltip
          />
          <el-table-column :label="t('online.column.loginTime')" align="center" prop="loginTime" width="180">
            <template #default="scope">
              <span>{{ parseTime(scope.row.loginTime) }}</span>
            </template>
          </el-table-column>
          <el-table-column
            :label="t('common.column.operation')"
            align="center"
            width="120"
            class-name="small-padding fixed-width"
          >
            <template #default="scope">
              <el-button
                link
                type="primary"
                icon="Delete"
                class="transition-transform duration-100 active:scale-95"
                @click="handleForceLogout(scope.row)"
                v-hasPermi="['monitor:online:forceLogout']"
              >
                {{ t('online.btn.forceLogout') }}
              </el-button>
            </template>
          </el-table-column>
          <template #empty>
            <list-empty :load-error="loadError" @retry="retryLoad" />
          </template>
        </el-table>

        <pagination
          v-show="total > 0"
          :total="total"
          v-model:page="pageNum"
          v-model:limit="pageSize"
          @pagination="getList"
        />
      </el-tab-pane>

      <!-- Tab 2: 我的会话（用户视角，登录即可见 —— 后端 /monitor/my-session/list 仅要求登录） -->
      <el-tab-pane :label="t('online.tab.mySession')" name="user">
        <MySessionPanel />
      </el-tab-pane>
    </el-tabs>
  </div>
</template>

<script setup lang="ts" name="Online">
import { forceLogout, batchForceLogout, list as initData } from '@/api/monitor/online'
import type { FormInstance, TabPaneName } from 'element-plus'
import type { SysUserOnline, OnlineQueryParams } from '@/types/api/monitor/online'
import modal from '@/plugins/modal'
import { useAutoRefresh } from '@/composables/useAutoRefresh'
import { useCrudTable, clampPageToRowCount } from '@/composables/useCrudTable'
import { useMobileFilter } from '@/composables/useMobileFilter'
import { useRowActionGuard } from '@/composables/useRowActionGuard'
import MySessionPanel from './MySessionPanel.vue'
import useUserStore from '@/store/modules/user'
import { checkPermi } from '@/utils/permission'
import { isPlatformTenant, PLATFORM_TENANT_ID } from '@/constants/identity'

const { t } = useI18n()
const queryRefRef = useTemplateRef<FormInstance>('queryRef')
const userStore = useUserStore()

// 前端切片分页：在线用户列表通常数据量小，全量拉取后前端分页即可，避免每页请求
const pageNum = ref<number>(1)
const pageSize = ref<number>(10)

const form = ref<SysUserOnline>({} as SysUserOnline)
const formRef = ref<FormInstance | null>(null)
const selectedTokenIds = ref<string[]>([])
// b342：强退成功后必须清选。`reserve-selection`（b279）让勾选跨自动刷新存活，
// 但也意味着"被强退的行已不在新数据里"时 EP 仍按 row-key 保留其选中态 ⇒
// 按钮残留可点、再点必失败。清选与 authUser.vue 同口径（useTemplateRef + clearSelection）。
const onlineTableRef = useTemplateRef('onlineTableRef')

const queryParams = ref<OnlineQueryParams>({
  ipaddr: undefined,
  userName: undefined,
  tenantId: undefined
})

// §27.13.2 分层视图：平台操作者（tenantId=0）可跨租户查看并筛选；租户操作者仅本租户
// b274（V'-1）：哨兵判断统一走 constants/identity（此前 6 处两种写法）
const isPlatform = computed(() => isPlatformTenant(userStore.tenantId))

// 权限判断：管理员视角需要 monitor:online:list，用户视角需要 monitor:session:list。
// 一律走 checkPermi（超管 `*:*:*` 的判定只有那一处实现），禁裸 permissions.includes——
// 两处各写一份的结果是"超管能看 tab 但请求被 handler 拒"或反过来。
const hasOnlinePerm = computed(() => checkPermi(['monitor:online:list']))
// b426：「我的会话」页签**不需要权限键**。它读 `/monitor/my-session/list`，后端
// `is_login_only_path` 里是"仅登录"，属主恒由登录态决定（v5-N5）。
// 旧的 `checkPermi(['monitor:session:list'])` 引用的是一个**已被删除**的键
// （menu 126 随 `m20260802_000003_merge_session_login_menus` 合并进"在线会话"菜单），
// 对除超管外的所有人恒 false ⇒ 页签永不渲染 ⇒ 仅登录端点无人可达（功能做了但看不见）。
// 前端判据必须与后端判据同源：后端"仅登录"，前端就不该再加 RBAC 门。
// 随之 `empty` 提示页签也失去意义（`user` 页签恒在），一并移除。

// 默认激活 tab：有管理员权限则 admin，否则 mySession。
// 初值必须跟着落在真实存在的 pane 上——否则 modelValue 匹配不到任何 pane，
// 页签栏一个都不高亮（b176 实测）。类型取 EP 的 TabPaneName：el-tabs 自持内部状态，
// 守卫写回被丢弃时它不回弹，会把模型钉在旧值。
const activeTab = ref<TabPaneName>(hasOnlinePerm.value ? 'admin' : 'user')

// 复用 useCrudTable：列表数据 / loading / total / 选中态 / 查询 / 重置 等样板逻辑
const {
  dataList: onlineList,
  loading,
  total,
  showSearch,
  getList,
  loadError,
  retryLoad,
  handleQuery: baseHandleQuery,
  resetQuery: baseResetQuery
} = useCrudTable<SysUserOnline, OnlineQueryParams>({
  // 在线用户列表为全量返回，仅透传过滤字段（不向后端传分页参数，由前端切片分页）
  listApi: (params) => initData({ ipaddr: params.ipaddr, userName: params.userName, tenantId: params.tenantId }),
  idField: 'tokenId',
  defaultForm: () => ({}) as SysUserOnline,
  titleKey: 'online.title',
  queryParams,
  form,
  formRef,
  queryRef: queryRefRef
})

// G-15a：移动端筛选收纳（<768 默认收起，断点跨越联动；桌面行为不变）
const { isMobile: isMobileFilter } = useMobileFilter(showSearch)
void isMobileFilter

// 前端切片分页。b279 订正旧注释的一处错误因果：它声称"computed 依赖不变返回同一引用 ⇒
// 走 cleanSelection() 保留选中"，但 getList() 每次给 useCrudTable.dataList（即 onlineList）
// 换新数组 ⇒ 本 computed 的三个依赖之一必变 ⇒ 产出新引用 ⇒ EP setData 在
// dataInstanceChanged 分支无条件 clearSelection()（row-key 不参与该分支），
// 于是自动刷新/搜索/强退后的勾选会被静默清空。真正的保留手段是表格上的
// row-key + selection 列的 reserve-selection（见上方 el-table），二者缺一不可。
const pagedOnlineList = computed(() =>
  onlineList.value.slice((pageNum.value - 1) * pageSize.value, pageNum.value * pageSize.value)
)

// 强退/批量强退/自动刷新都会让全量列表变短：把本地切片页码收敛到仍存在的最大页。
// 本页分页由前端 slice 完成（useCrudTable 的 queryParams.pageNum 不参与），
// 删掉末页最后一条后若只依赖 useCrudTable 的空页回退，页码越界会停在空页。
watch([onlineList, pageSize], () => {
  pageNum.value = clampPageToRowCount(pageNum.value, onlineList.value.length, pageSize.value)
})

/** 搜索按钮操作（前端分页：重置到第 1 页并重新拉取全量数据） */
function handleQuery() {
  pageNum.value = 1
  baseHandleQuery()
}

/** 重置按钮操作（审计 2.5 修复：重置后必须刷新列表） */
function resetQuery() {
  queryRefRef.value?.resetFields()
  pageNum.value = 1
  baseResetQuery()
}

/**
 * 单行强退的同步互斥（b157 项 8）
 *
 * 与下面的批量强退同形：改造前是 `modal\n  .confirm(...).then(() => forceLogout(tokenId))`，
 * 确认框在途时没有任何在途标志，连点两次会弹两个框、各撤一遍。第二次撤销的会话已在第一批
 * 被吊销 ⇒ 落在 `data.failed` / 4xx，而用户看到的是"这句操作失败了"。
 */
const { guarded: guardForceLogout } = useRowActionGuard<string>((key, e) => {
  if (import.meta.env.DEV) console.error('[online] force logout failed:', key, e)
})

/** 强退按钮操作 */
function handleForceLogout(row: SysUserOnline) {
  void guardForceLogout(
    row.tokenId!,
    () => modal.confirm(t('online.tip.confirmForceLogout', { name: row.userName })),
    async () => {
      await forceLogout(row.tokenId!)
      // b476：单行强退也要清选择集——`reserve-selection` 按 row-key 保留已下线会话的勾选，
      // 不清则批量强退按钮仍可点、再点必失败（b342 只补了批量分支）。
      onlineTableRef.value?.clearSelection()
      selectedTokenIds.value = []
      getList()
      modal.msgSuccess(t('common.deleteSuccess'))
    }
  )
}

/** 多选变化（批量强退用） */
function handleSelectionChange(rows: SysUserOnline[]) {
  selectedTokenIds.value = rows.map((r) => r.tokenId!)
}

/**
 * 批量强退的**同步**互斥闸（b152 F5）；后端复用单个强退的吊销逻辑，逐项返回结果。
 *
 * 原先是 `await modal.confirm(...)` 之后才发请求 ⇒ 确认框打开期间没有任何在途标志，
 * 连点两次弹两个框、各自确认就是两批强退。第二批里第一批已经撤掉的会话只会出现
 * 在 `data.failed` 中（本仓批量语义是"整体 200 + 逐项结果"），于是用户看到的是一句
 * 「部分撤不掉」——而真相对他毫无意义。键取本次选中集（排序后拼接）。
 */
const { guarded: guardBatchLogout } = useRowActionGuard<string>((key, e) => {
  if (import.meta.env.DEV) console.error('[online] batch force logout failed:', key, e)
})

function handleBatchForceLogout(): void {
  const tokenIds = [...selectedTokenIds.value]
  const key = tokenIds.sort().join(',')
  void guardBatchLogout(
    key,
    () => modal.confirm(t('online.tip.confirmBatchForceLogout', { count: tokenIds.length })),
    async () => {
      const res = await batchForceLogout(tokenIds)
      const successCount = res.data?.successCount ?? 0
      const failedCount = res.data?.failed?.length ?? 0
      // b342：先清选再刷新——reserve-selection 会把已下线行保留在选中数组里
      // （按 row-key），不清按钮就残留可点、再点必然失败。部分失败时也整体清选：
      // 失败的会话还在列表里，用户重新勾选即可（比"半清半留"的可预期性好）。
      onlineTableRef.value?.clearSelection()
      selectedTokenIds.value = []
      getList()
      if (failedCount > 0) {
        modal.msgWarning(t('online.tip.batchForceLogoutPartial', { ok: successCount, failed: failedCount }))
      } else {
        modal.msgSuccess(t('online.tip.batchForceLogoutDone', { count: successCount }))
      }
    }
  )
}

// TierS-7: 接入自动刷新（读取 userPrefs.autoRefreshInterval，0 表示禁用）
// hooks 规则：useAutoRefresh 必须在 setup 顶层调用，回调内判断权限
// b348：回调补 activeTab 判据——"我的会话"页签下 admin pane 不可见，
// 全量列表请求照发 + 隐藏表格反复重建（与 383 行首载判据同口径）
useAutoRefresh(() => {
  if (hasOnlinePerm.value && activeTab.value === 'admin') getList()
})

// 仅 admin tab 可见时才加载管理员数据
if (hasOnlinePerm.value) {
  getList()
}
</script>

<style lang="scss" scoped>
/* 在线用户表格行 hover 过渡 */
:deep(.el-table__row) {
  transition:
    background-color 0.2s ease,
    transform 0.2s ease;
}

.online-tabs {
  :deep(.el-tabs__content) {
    transition: opacity 0.2s ease;
  }
}
</style>

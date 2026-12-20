<template>
  <div class="app-container tree-sidebar-manage-wrap">
    <tree-panel
      :title="t('user.search.dept')"
      :tree-data="deptOptions"
      :load-error="treeError"
      :loading="deptTreeLoading"
      :search-placeholder="t('user.search.phDept')"
      storage-key="dept-sidebar-width"
      :defaultExpandAll="true"
      @node-click="handleNodeClick"
      @refresh="refreshDeptTree"
      @retry="refreshDeptTree"
      ref="deptTreeRef"
    />
    <div class="tree-sidebar-content">
      <div class="content-inner">
        <Transition name="expand-fade">
          <el-form :model="queryParams" ref="queryRef" :inline="true" v-show="showSearch" label-width="68px">
            <el-form-item :label="t('user.search.username')" prop="userName">
              <el-input
                v-model="queryParams.userName"
                :placeholder="t('user.search.phUsername')"
                clearable
                class="w-[240px]"
                @keyup.enter="handleQuery"
                :aria-label="t('user.search.phUsername')"
              />
            </el-form-item>
            <el-form-item :label="t('user.search.phone')" prop="phonenumber">
              <el-input
                v-model="queryParams.phonenumber"
                :placeholder="t('user.search.phPhone')"
                clearable
                class="w-[240px]"
                @keyup.enter="handleQuery"
                :aria-label="t('user.search.phPhone')"
              />
            </el-form-item>
            <el-form-item :label="t('user.search.status')" prop="status">
              <el-select
                :aria-label="t('user.search.status')"
                v-model="queryParams.status"
                :placeholder="t('user.search.phStatus')"
                clearable
                class="w-[240px]"
              >
                <el-option
                  v-for="dict in sys_normal_disable"
                  :key="dict.value"
                  :label="dict.label"
                  :value="dict.value"
                />
              </el-select>
            </el-form-item>
            <el-form-item :label="t('user.search.createTime')" class="w-[308px]">
              <el-date-picker
                v-model="dateRange"
                value-format="YYYY-MM-DD"
                type="daterange"
                range-separator="-"
                :start-placeholder="t('common.form.startDate')"
                :end-placeholder="t('common.form.endDate')"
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
            <el-button type="primary" plain icon="Plus" @click="handleAdd" v-hasPermi="['system:user:add']">
              {{ t('common.add') }}
            </el-button>
          </el-col>
          <el-col :span="1.5">
            <el-button
              type="success"
              plain
              icon="Edit"
              :disabled="single"
              @click="handleUpdate"
              v-hasPermi="['system:user:edit']"
            >
              {{ t('common.edit') }}
            </el-button>
          </el-col>
          <el-col :span="1.5">
            <el-button
              type="danger"
              plain
              icon="Delete"
              :disabled="multiple"
              @click="handleDelete"
              v-hasPermi="['system:user:remove']"
            >
              {{ t('common.delete') }}
            </el-button>
          </el-col>
          <el-col :span="1.5">
            <el-button type="warning" plain icon="Download" @click="handleExport" v-hasPermi="['system:user:export']">
              {{ t('common.export') }}
            </el-button>
          </el-col>
          <el-col :span="1.5">
            <el-button
              type="warning"
              plain
              icon="Timer"
              :loading="asyncExportLoading"
              @click="handleAsyncExport"
              v-hasPermi="['system:user:export']"
            >
              {{ t('common.asyncExport') }}
            </el-button>
          </el-col>
          <el-col :span="1.5">
            <el-button type="info" plain icon="Upload" @click="handleImport" v-hasPermi="['system:user:import']">
              {{ t('common.import') }}
            </el-button>
          </el-col>
          <el-col :span="1.5">
            <!-- b636：通用异步导入入口——后台执行，任务中心下载失败行报告 -->
            <el-button
              type="primary"
              plain
              icon="UploadFilled"
              @click="handleAsyncImport"
              v-hasPermi="['system:user:import']"
            >
              {{ t('common.asyncImport') }}
            </el-button>
          </el-col>
          <right-toolbar
            v-model:showSearch="showSearch"
            @queryTable="getList"
            :columns="columns"
            :show-print="true"
            :print-data="userList"
            :print-title="t('user.title')"
          ></right-toolbar>
        </el-row>

        <Transition name="fade" mode="out-in">
          <SkeletonTable v-if="!fieldHiddenFailed && (loading || !fieldHiddenReady)" :columns="9" :rows="8" />
          <!-- 隐藏集读不出来 ⇒ 不画这张表（画出来就是替管理员决定"这次不隐藏"），
               并把结局写成可重试的失败条：可见、点得动、能重试，三件都成立才叫闭环 -->
          <el-alert
            v-else-if="fieldHiddenFailed"
            class="mb-2"
            type="error"
            :closable="false"
            show-icon
            :title="t('user.fieldPerm.hiddenLoadFailed')"
            data-test="field-hidden-failed"
          >
            <el-button link type="primary" :loading="fieldHiddenLoading" @click="retryFieldHidden">
              {{ t('common.retry') }}
            </el-button>
          </el-alert>
          <el-table
            v-else
            ref="userTableRef"
            v-loading="loading"
            :data="userList"
            :row-key="(row: SysUser) => String(row.userId)"
            @selection-change="handleSelectionChange"
            @sort-change="handleSortChange"
            :default-sort="sortArrow"
          >
            <el-table-column type="selection" width="50" align="center" />
            <el-table-column
              :label="t('user.column.id')"
              align="center"
              key="userId"
              prop="userId"
              v-if="columns.userId.visible"
              width="80"
              sortable="custom"
              :sort-orders="['descending', 'ascending']"
            />
            <TenantColumn />
            <el-table-column
              :label="t('user.column.username')"
              align="center"
              key="userName"
              prop="userName"
              v-if="columns.userName.visible"
              min-width="120"
              show-overflow-tooltip
              sortable="custom"
              :sort-orders="['descending', 'ascending']"
            >
              <template #default="scope">
                <el-button link type="primary" @click="handleViewData(scope.row)">
                  {{ scope.row.userName }}
                </el-button>
              </template>
            </el-table-column>
            <el-table-column
              :label="t('user.column.nickName')"
              align="center"
              key="nickName"
              prop="nickName"
              v-if="columns.nickName.visible"
              min-width="120"
              show-overflow-tooltip
              sortable="custom"
              :sort-orders="['descending', 'ascending']"
            />
            <el-table-column
              :label="t('user.column.dept')"
              align="center"
              key="deptName"
              prop="dept.deptName"
              v-if="columns.deptName.visible"
              min-width="120"
            >
              <template #default="scope">
                <span>{{ scope.row.dept?.deptName }}</span>
                <el-tooltip
                  v-if="(scope.row.deptIds?.length ?? 0) > 0"
                  :content="t('user.column.deptSecondaryTip', { count: scope.row.deptIds.length })"
                  placement="top"
                >
                  <el-tag size="small" type="info" class="ml-1">+{{ scope.row.deptIds.length }}</el-tag>
                </el-tooltip>
              </template>
            </el-table-column>
            <!-- M3 字段级权限：手机号列受字段隐藏集控制（列显隐偏好 + field-hidden 双条件） -->
            <el-table-column
              :label="t('user.column.phone')"
              align="center"
              key="phonenumber"
              prop="phonenumber"
              v-if="isColumnVisible('phonenumber', columns.phonenumber.visible, fieldHidden)"
              width="120"
              sortable="custom"
              :sort-orders="['descending', 'ascending']"
            >
              <template #default="scope">
                <span v-desensitize="'phone'" class="desensitized-phone">{{ scope.row.phonenumber }}</span>
              </template>
            </el-table-column>
            <el-table-column
              :label="t('user.column.status')"
              align="center"
              key="status"
              prop="status"
              v-if="columns.status.visible"
              sortable="custom"
              :sort-orders="['descending', 'ascending']"
            >
              <template #default="scope">
                <el-switch
                  :aria-label="`${scope.row.userName} ${t('user.column.status')}`"
                  v-hasPermi="['system:user:edit']"
                  v-model="scope.row.status"
                  :loading="statusLoadingIds.includes(scope.row.userId!)"
                  active-value="0"
                  inactive-value="1"
                  @change="handleStatusChange(scope.row)"
                ></el-switch>
              </template>
            </el-table-column>
            <!-- v5-E4：账号来源标识（sys_oauth_user 存在绑定 → 第三方） -->
            <el-table-column :label="t('user.column.oauthBound')" align="center" key="oauthBound" width="90">
              <template #default="scope">
                <el-tag v-if="scope.row.oauthBound" type="warning" size="small">
                  {{ t('user.column.oauthBoundTag') }}
                </el-tag>
                <span v-else class="text-text-placeholder">-</span>
              </template>
            </el-table-column>
            <el-table-column
              :label="t('user.column.loginIp')"
              align="center"
              prop="loginIp"
              v-if="columns.loginIp.visible"
              width="140"
            >
              <template #default="scope">
                <span>{{ scope.row.loginIp }}</span>
              </template>
            </el-table-column>
            <el-table-column
              :label="t('user.column.loginDate')"
              align="center"
              prop="loginDate"
              v-if="columns.loginDate.visible"
              width="160"
              sortable="custom"
              :sort-orders="['descending', 'ascending']"
            >
              <template #default="scope">
                <span>{{ parseTime(scope.row.loginDate) }}</span>
              </template>
            </el-table-column>
            <el-table-column
              :label="t('user.column.createTime')"
              align="center"
              prop="createTime"
              v-if="columns.createTime.visible"
              width="160"
              sortable="custom"
              :sort-orders="['descending', 'ascending']"
            >
              <template #default="scope">
                <span>{{ parseTime(scope.row.createTime) }}</span>
              </template>
            </el-table-column>
            <el-table-column
              :label="t('common.column.operation')"
              align="center"
              width="150"
              class-name="small-padding fixed-width"
              fixed="right"
            >
              <template #default="scope">
                <el-tooltip :content="t('common.edit')" placement="top" v-if="scope.row.userId !== 1">
                  <el-button
                    link
                    type="primary"
                    icon="Edit"
                    :aria-label="t('common.edit')"
                    @click="handleUpdate(scope.row)"
                    v-hasPermi="['system:user:edit']"
                  ></el-button>
                </el-tooltip>
                <el-tooltip :content="t('common.delete')" placement="top" v-if="scope.row.userId !== 1">
                  <el-button
                    link
                    type="primary"
                    icon="Delete"
                    :aria-label="t('common.delete')"
                    @click="handleDelete(scope.row)"
                    v-hasPermi="['system:user:remove']"
                  ></el-button>
                </el-tooltip>
                <el-tooltip :content="t('user.tip.resetPwdTitle')" placement="top" v-if="scope.row.userId !== 1">
                  <el-button
                    link
                    type="primary"
                    icon="Key"
                    :aria-label="t('user.resetPwd')"
                    @click="handleResetPwd(scope.row)"
                    v-hasPermi="['system:user:resetPwd']"
                  ></el-button>
                </el-tooltip>
                <el-tooltip :content="t('role.selectUser.title')" placement="top" v-if="scope.row.userId !== 1">
                  <el-button
                    link
                    type="primary"
                    icon="CircleCheck"
                    :aria-label="t('user.assignRoles')"
                    @click="handleAuthRole(scope.row)"
                    v-hasPermi="['system:user:edit']"
                  ></el-button>
                </el-tooltip>
                <!-- GDPR 用户匿名化：入口可见性由后端按能力位 privacy.user_erasure + 平台归属算好下发
                     （userStore.showUserErasure），不在此处二次推断 ⇒ 不会造出"可见但请求 404"的假入口 -->
                <el-tooltip
                  :content="t('user.erasure.button')"
                  placement="top"
                  v-if="scope.row.userId !== 1 && userStore.showUserErasure"
                >
                  <el-button
                    link
                    type="danger"
                    icon="UserFilled"
                    :aria-label="t('user.erasure.button')"
                    :loading="erasureLoadingIds.includes(scope.row.userId)"
                    @click="handleAnonymize(scope.row)"
                    v-hasPermi="['system:user:remove']"
                  ></el-button>
                </el-tooltip>
              </template>
            </el-table-column>
            <template #empty>
              <!-- 失败/空态分形（ListEmpty 单一实现）：加载失败显示「重试」，成功无数据保留原 CTA 空态 -->
              <list-empty :load-error="loadError" @retry="getList">
                <EmptyState
                  :description="t('common.noData')"
                  :action-text="hasQueryFilter ? t('common.emptyActionReset') : t('common.emptyActionCreate')"
                  :action-icon="hasQueryFilter ? 'RefreshLeft' : 'Plus'"
                  :show-reset="hasQueryFilter"
                  :reset-text="t('common.emptyActionReset')"
                  @action="hasQueryFilter ? resetQuery() : handleAdd()"
                  @reset="resetQuery"
                />
              </list-empty>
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
      </div>
    </div>
    <!-- 添加或修改用户配置对话框 -->
    <user-form-dialog
      v-model:open="open"
      :title="title"
      :dept-options="deptOptions"
      :enabled-dept-options="enabledDeptOptions"
      :post-options="postOptions"
      :role-options="roleOptions"
      :scim-role-ids="scimRoleIds"
      :scim-dept-ids="scimDeptIds"
      :edit-user="editUser"
      :init-password="initPassword"
      @submit-success="getList"
    />

    <!-- 用户详情抽屉 -->
    <user-view-drawer ref="userViewRef" />

    <!-- 批量操作浮动工具栏 -->
    <batch-actions :selected-count="ids.length" @clear="clearSelection">
      <el-button
        type="danger"
        plain
        size="small"
        icon="Delete"
        @click="handleDelete()"
        v-hasPermi="['system:user:remove']"
      >
        {{ t('common.batchDelete') }}
      </el-button>
      <el-button
        type="warning"
        plain
        size="small"
        icon="Download"
        @click="handleExport"
        v-hasPermi="['system:user:export']"
      >
        {{ t('common.export') }}
      </el-button>
    </batch-actions>

    <!-- 批量导入用户对话框（下载模板 + 上传 xlsx + 校验错误回显） -->
    <excel-import-dialog
      ref="importDialogRef"
      :title="t('user.import.title')"
      action="/system/user/importData"
      template-action="/system/user/importTemplate"
      template-file-name="user_import_template"
      :update-support-label="t('user.import.updateSupport')"
      :allow-update="canEditUser"
      @success="handleImportSuccess"
    />
    <!-- b636：异步导入对话框（模板下载 + 结构预检 + 提交后台任务）；b655：无编辑权限禁止覆盖更新 -->
    <async-import-dialog
      ref="asyncImportDialogRef"
      module="user"
      template-file-name="user_import_template"
      :allow-update="canEditUser"
    />
  </div>
</template>

<script setup lang="ts" name="User">
import { applySortChange } from '@/utils/sortDirection'
import { useSortArrow } from '@/composables/useSortArrow'
import TreePanel from '@/components/TreePanel/index.vue'
import { useMobileFilter } from '@/composables/useMobileFilter'
import { pageAfterEmptyResult, captureQueryDefaults, resetQueryDefaults } from '@/composables/useCrudTable'
import { buildUrlQuery, hasOwnUrlQuery, readUrlQueryInto } from '@/utils/queryUrl'
import { useQueryUrlAuthority, type QueryUrlAuthorityHandle } from '@/composables/queryUrlAuthority'
import { createLatestGuard } from '@/composables/latestRequest'
import SkeletonTable from '@/components/SkeletonTable/index.vue'
import TenantColumn from '@/components/TenantColumn/index.vue'
import TenantFilter from '@/components/TenantFilter/index.vue'
import BatchActions from '@/components/BatchActions/index.vue'
import ExcelImportDialog from '@/components/ExcelImportDialog/index.vue'
import AsyncImportDialog from '@/components/AsyncImportDialog/index.vue'
import UserViewDrawer from './view.vue'
import UserFormDialog from './UserFormDialog.vue'
import { usePasswordRule } from '@/utils/passwordRule'
import {
  changeUserStatus,
  listUser,
  resetUserPwd,
  delUser,
  getUser,
  deptTreeSelect,
  refreshDeptTreeSelect,
  anonymizeUserPrecheck,
  anonymizeUser
} from '@/api/system/user'
import { getFieldHidden } from '@/api/system/fieldPerm'
import { isColumnVisible } from '@/utils/fieldPerm'
import type { SysUser, UserQueryParams, UserErasureReport } from '@/types/api/system/user'
import type { SysRole } from '@/types/api/system/role'
import type { SysPost } from '@/types/api/system/post'
import type { TreeSelect, TableShowColumns, AjaxResult } from '@/types/api/common'
import modal from '@/plugins/modal'
import { addDateRange } from '@/utils/stepby'
import { filterDeptTree } from '@/utils/deptTree'
import { download } from '@/utils/request'
import { checkPermi } from '@/utils/permission'
import { submitAsyncExport } from '@/api/system/asyncExport'
import { getConfigKey } from '@/api/system/config'
import { ElMessage, ElMessageBox } from 'element-plus'
import type { FormInstance } from 'element-plus'
import { useSearchPersistence } from '@/composables/useSearchPersistence'
import { useRowActionGuard } from '@/composables/useRowActionGuard'
import { useTableColumns } from '@/composables/useTableColumns'
import type { TableColumnDef } from '@/utils/userPrefs'
import { useRoute } from 'vue-router'
import useSettingsStore from '@/store/modules/settings'
import useUserStore from '@/store/modules/user'

const userStore = useUserStore()
const router = useRouter()
const { t } = useI18n()
const queryRefRef = useTemplateRef<FormInstance>('queryRef')
const deptTreeRefRef = useTemplateRef('deptTreeRef')
const userViewRefRef = useTemplateRef('userViewRef')
const importDialogRef = useTemplateRef('importDialogRef')
const asyncImportDialogRef = useTemplateRef('asyncImportDialogRef')
const userTableRef = useTemplateRef('userTableRef')
const { pwdPromptValidator } = usePasswordRule()
// 搜索区状态筛选使用；对话框内的状态/性别字典已迁入 UserFormDialog
const { sys_normal_disable } = useDict('sys_normal_disable')

// b655：用户同步/异步导入覆盖更新需要 system:user:edit（与后端同一判据），
// 无编辑权限时两个导入弹窗均禁用覆盖更新，只允许新增。
const canEditUser = computed(() => checkPermi(['system:user:edit']))

const userList = ref<SysUser[]>([])
const open = ref<boolean>(false)
const loading = ref<boolean>(true)
const showSearch = ref<boolean>(true)
// G-15a：移动端筛选收纳（<768 默认收起，断点跨越联动；桌面行为不变）
const { isMobile: isMobileFilter } = useMobileFilter(showSearch)
void isMobileFilter
const ids = ref<number[]>([])
const single = ref<boolean>(true)
const multiple = ref<boolean>(true)
const total = ref<number>(0)
const title = ref<string>('')
// 失败态标记（与 useCrudTable.loadError 同语义，本页手写取数故为本地 ref）：
// 列表/部门树各自一条，供空态区分「加载失败 + 重试」与「暂无数据/无节点」
const loadError = ref(false)
const treeError = ref(false)
const deptTreeLoading = ref(false)
const dateRange = ref<string[]>([])
const deptOptions = ref<TreeSelect[] | undefined>(undefined)
const enabledDeptOptions = ref<TreeSelect[] | undefined>(undefined)
const initPassword = ref<string | undefined>(undefined)
const postOptions = ref<SysPost[]>([])
const roleOptions = ref<SysRole[]>([])
// 编辑场景回填用户数据（含 postIds/roleIds/deptIds），新增场景为 undefined
const editUser = ref<SysUser | undefined>(undefined)
// v5-D12 Group：SCIM 组联动角色/兼职部门（编辑表单只读标记）
const scimRoleIds = ref<number[]>([])
const scimDeptIds = ref<number[]>([])
// UX-7：列显隐偏好持久化 —— 接入 useTableColumns（用户偏好持久化单一数据源）：
// 偏好恢复 → columns ref；RightToolbar 直改 visible → 回写偏好（刷新/换设备保持一致）
const settingsStore = useSettingsStore()
const USER_TABLE_KEY = 'system:user'
// 列定义顺序即设置面板展示顺序；oauthBound/操作列/多选列不参与显隐偏好（常驻）
const USER_COLUMN_DEFS: TableColumnDef[] = [
  { key: 'userId' },
  { key: 'userName' },
  { key: 'nickName' },
  { key: 'deptName' },
  { key: 'phonenumber' },
  { key: 'status' },
  { key: 'loginIp' },
  { key: 'loginDate' },
  { key: 'createTime' }
]
// P2a：label 工厂——locale 切换时由 composable 重建 columns label（visible 偏好保留）
const USER_COLUMN_LABELS = () => ({
  userId: t('user.column.id'),
  userName: t('user.column.username'),
  nickName: t('user.column.nickName'),
  deptName: t('user.column.dept'),
  phonenumber: t('user.column.phone'),
  status: t('user.column.status'),
  loginIp: t('user.column.loginIp'),
  loginDate: t('user.column.loginDate'),
  createTime: t('user.column.createTime')
})
const {
  visibleKeys: userVisibleKeys,
  toggle: toggleUserColumn,
  bindLabels: bindUserLabels
} = useTableColumns({
  pageKey: USER_TABLE_KEY,
  columns: USER_COLUMN_DEFS,
  labels: USER_COLUMN_LABELS,
  getSaved: () => settingsStore.userPrefs.tableColumns?.[USER_TABLE_KEY],
  save: (visible) =>
    settingsStore.updateUserPrefs({
      tableColumns: { ...settingsStore.userPrefs.tableColumns, [USER_TABLE_KEY]: visible }
    })
})

// M1: columns 保持 ref（非 computed），因为 RightToolbar 通过 props 直接 mutate visible 属性来切换列显隐；
// 若改 computed，语言切换时 computed 重新求值会返回新对象，丢失用户已切换的 visible 状态。
// P2a 已修复 label 不响应语言切换的已知限制（bindLabels 随 locale 重建 label）。
const columns = ref<Record<string, TableShowColumns>>({
  userId: { label: t('user.column.id'), visible: true },
  userName: { label: t('user.column.username'), visible: true },
  nickName: { label: t('user.column.nickName'), visible: true },
  deptName: { label: t('user.column.dept'), visible: true },
  phonenumber: { label: t('user.column.phone'), visible: true },
  status: { label: t('user.column.status'), visible: true },
  loginIp: { label: t('user.column.loginIp'), visible: true },
  loginDate: { label: t('user.column.loginDate'), visible: true },
  createTime: { label: t('user.column.createTime'), visible: true }
})
// P2a：locale 切换 → columns label 自动更新（labelMap immediate 应用 + watch 跟随）
bindUserLabels(columns)

// 偏好 → columns ref（immediate：setup 内同步应用，先于深 watch 注册避免回写回环）
watch(
  userVisibleKeys,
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
    if (userVisibleKeys.value.includes(key) !== v[key].visible) {
      toggleUserColumn(key, v[key].visible)
    }
  }
})

// ===== M3 字段级权限：当前操作者生效的隐藏字段（动态隐藏列） =====
// 首期 tableKey 固定 sys_user；后端按当前用户的角色配置聚合算好下发（如 ["phonenumber","email"]）
const FIELD_HIDDEN_TABLE_KEY = 'sys_user'
/** 隐藏字段数组；只在**读成功**时被写入，失败一律清空并由 `fieldHiddenFailed` 说明原因 */
const fieldHidden = ref<string[]>([])
/** 隐藏集是否已就绪：就绪前列表继续展示骨架屏，避免隐藏列闪现 */
const fieldHiddenReady = ref<boolean>(false)
/**
 * 隐藏集是否**读失败**（b157 项 7）。
 *
 * 立的案：改造前 `catch` 把失败折成"无隐藏"，而空数组在本页**有语义**（= 这个操作者没有被
 * 限制任何列），于是"因为失败而不隐藏"与"管理员没配限制"在界面上逐像素同形——受保护列
 * （手机号等）就这样显示出来。这一族的分界不是"这一列重不重要"，而是
 * **读不出时界面上留下的那个状态**：这里唯一诚实的默认是"不画这张表"，并给出重试。
 */
const fieldHiddenFailed = ref<boolean>(false)
/** 隐藏集取数票据 + 单飞闸：重试连点只发一轮，旧失败不得盖掉新成功把表格藏起来 */
const fieldHiddenGuard = createLatestGuard()
const fieldHiddenLoading = ref<boolean>(false)

/** 加载当前操作者的字段隐藏集（页面加载时与列表请求并行） */
function loadFieldHidden() {
  if (fieldHiddenLoading.value) return
  const ticket = fieldHiddenGuard.begin()
  fieldHiddenLoading.value = true
  getFieldHidden(FIELD_HIDDEN_TABLE_KEY)
    .then((res) => {
      if (!fieldHiddenGuard.isCurrent(ticket)) return
      const list = res.data
      if (!Array.isArray(list)) {
        // 200 但没有载荷同样是"没读到"（b140 项 6(f) 同条）：后端关闭态恒回**空数组**，
        // 缺载荷只可能是响应坏了，不得由它代答"无隐藏"。
        fieldHidden.value = []
        fieldHiddenReady.value = false
        fieldHiddenFailed.value = true
        return
      }
      fieldHidden.value = list
      fieldHiddenReady.value = true
      fieldHiddenFailed.value = false
    })
    .catch(() => {
      if (!fieldHiddenGuard.isCurrent(ticket)) return
      // 失败不猜答案：清空是允许的，但必须同时标记「未就绪 + 已失败」，
      // 由模板换成可重试的失败条（b133 三条纪律：写侧首行判就绪、失败可见、可重试）。
      fieldHidden.value = []
      fieldHiddenReady.value = false
      fieldHiddenFailed.value = true
    })
    .finally(() => {
      if (fieldHiddenGuard.isCurrent(ticket)) fieldHiddenLoading.value = false
    })
}

/**
 * 重试读取隐藏集：先回到"未就绪"，只有读成功才允许画表。
 * 不清 `failed` 就直接重试会让失败条在请求在途时继续占位（用户看不见"正在重试"），
 * 不清 `ready` 则旧的一次成功值会被当成"这次已确认无隐藏"（b109 ②「换查询身份先丢快照」）。
 */
function retryFieldHidden() {
  if (fieldHiddenLoading.value) return
  fieldHiddenFailed.value = false
  fieldHiddenReady.value = false
  fieldHidden.value = []
  loadFieldHidden()
}

const data = reactive({
  queryParams: {
    pageNum: 1,
    pageSize: 10,
    userName: undefined,
    phonenumber: undefined,
    status: undefined,
    deptId: undefined,
    orderByColumn: undefined,
    isAsc: undefined
  } as UserQueryParams
})

const { queryParams } = toRefs(data)

// TierA-4: 是否有查询条件（用于空状态 CTA 切换文案）
const hasQueryFilter = computed(() => {
  const q = queryParams.value
  return !!(
    q.userName ||
    q.phonenumber ||
    q.status ||
    q.deptId ||
    // 日期区间由 `addDateRange()` 注入到 `params`（后端按 `params[beginTime]` 接收），
    // 读顶层 `beginTime` 永远读不到 —— 那会让"已按创建时间筛选"的空列表显示"新建"入口。
    q.params?.beginTime ||
    q.params?.endTime ||
    (dateRange.value && dateRange.value.length > 0)
  )
})

// TierB-3: 搜索条件持久化 - 进入页面时恢复，搜索/重置时保存
const { savedQuery, saveQuery: persistQuery, clearQuery: clearPersistedQuery } = useSearchPersistence('user-list')

// UX-6：恢复查询条件的优先级 —— **URL query 优先**（可分享/刷新/书签保持），
// 无 URL 参数时才回落到 localStorage 记忆（跨会话）。两者互补而非互相覆盖。
// b155：这段从"setup 顶层一次性副作用"改成**可重入的函数**——组件按 path 建 key、
// 且 b151 起被 keep-alive 缓存，所以"第二次带新查询串进来"不会再挂载，一次性副作用
// 从此没有第二次执行（成因与三种结局见 composables/queryUrlAuthority.ts）。
// 注入口径同时并轨到 `utils/queryUrl::readUrlQueryInto`：此前这一份只判
// `!Number.isNaN(Number(v))`，而组合子那一份要求「往返无损」——同一件事两个严格度，
// 宽松的那一份恰好把 IEEE754 折出的 `1.11e+99` 当合法数值注进 deptId（b73 轮 16 的闸门
// 在自己的第二份实现上被绕过），并轨一律取最严。
const route = useRoute()
captureQueryDefaults(queryParams)

/** 以「这一页当前的 URL」为完整描述重读查询条件（挂载时与每次深链第二跳都走这里） */
function restoreFromLocation(): void {
  resetQueryDefaults(queryParams)
  const urlQuery = route.query as Record<string, unknown>
  const target = queryParams.value as unknown as Record<string, unknown>
  if (hasOwnUrlQuery(target, urlQuery)) {
    readUrlQueryInto(target, urlQuery)
    return
  }
  if (savedQuery.value) {
    // 与 URL 读侧同一把闸：只注入当前查询对象仍存在的自有键。
    // 旧写法 `Object.assign` 会把已下线字段、原型键一起复活，甚至把
    // `__proto__` 写到 queryParams 的原型上（localStorage 是用户可改输入面）。
    readUrlQueryInto(target, savedQuery.value)
  }
}

restoreFromLocation()

/** b155：URL 权威通道的句柄（声明在 syncUrlQuery 之前，赋值在两个函数都就位之后） */
let authority: QueryUrlAuthorityHandle | null = null

/**
 * 查询条件写入 URL（UX-6，replace 不污染历史栈）
 * b131：改走 `utils/queryUrl::buildUrlQuery` —— 手写的这份此前只做 `String(v)`，
 * 于是 `addDateRange()` 注入的 `params: { beginTime, endTime }` 被序列化成
 * `params=[object+Object]` 写进地址栏（真机取证）。现行口径与 `useCrudTable`
 * 的同名逻辑同一份实现：既有非查询键保留、非原始值不同步、空值不写。
 */
function syncUrlQuery() {
  if (!router) return
  const q = buildUrlQuery(
    queryParams.value as unknown as Record<string, unknown>,
    route.query as Record<string, unknown>
  )
  if (JSON.stringify(q) === JSON.stringify(route.query as Record<string, string>)) return
  // b155：先记名再写，否则这次 replace 会被权威通道读成"外部深链到了"（自我循环，
  // 每跳一次多打一枪——只有请求条数判据能看见它）。
  authority?.markWritten(q)
  router.replace({ query: q }).catch(() => {})
}

// b155：接通「这一页的 URL 变了」的权威通道（本页是不走组合子的手写页，与
// useCrudTable 内的那处接线共用同一份实现与同一份决策）。
authority = useQueryUrlAuthority({
  path: () => route.path,
  urlQuery: () => route.query as Record<string, unknown>,
  target: () => queryParams.value as unknown as Record<string, unknown>,
  applyFromUrl: restoreFromLocation,
  reload: getList,
  republish: syncUrlQuery
})

/** 查询用户列表（UX-6：同步查询条件到 URL，刷新/分享不丢失） */
const listGuard = createLatestGuard()
// b181：详情取数（handleUpdate）与列表是两条独立时间线，共用 listGuard 会把
// 在飞的列表请求也判成过期；单独一枚只管"屏上该是哪一行的用户详情"。
const detailGuard = createLatestGuard()
function getList() {
  // 快速切部门/翻页时先发后到的响应会把旧结果盖在新条件上（页面显示 A 部门的行，
  // 而筛选器写着 B）。只让最后一次请求落地；失败/收尾也必须按同一序号判定，
  // 否则旧请求会把新请求的 loading 提前关掉。
  const ticket = listGuard.begin()
  loading.value = true
  syncUrlQuery()
  listUser(addDateRange(queryParams.value, dateRange.value))
    .then((res) => {
      if (!listGuard.isCurrent(ticket)) return
      loadError.value = false
      const nextPage = pageAfterEmptyResult(queryParams.value.pageNum, res.rows.length, res.total)
      if (nextPage !== queryParams.value.pageNum) {
        queryParams.value.pageNum = nextPage
        getList()
        return
      }
      userList.value = res.rows
      total.value = res.total
    })
    // 失败不再静默吞成空列表：置 loadError，空态显示「加载失败 + 重试」（与 useCrudTable 同口径）
    // b314 AN-1：必须同时清空列表与 total——ListEmpty 挂在 el-table 的 #empty 槽里，
    // 旧 rows 残留时槽不渲染，loadError=true 却看不见，用户盯着陈旧数据以为是最新的。
    .catch(() => {
      if (listGuard.isCurrent(ticket)) {
        loadError.value = true
        userList.value = []
        total.value = 0
      }
    })
    .finally(() => {
      if (listGuard.isCurrent(ticket)) loading.value = false
    })
}

/** 查询部门下拉树结构（b612：刷新/重试共用的支路加载器——同步单飞 + 票据判活） */
const deptTreeGuard = createLatestGuard()
function getDeptTree() {
  if (deptTreeLoading.value) return
  const ticket = deptTreeGuard.begin()
  deptTreeLoading.value = true
  deptTreeSelect()
    .then((response) => {
      if (!deptTreeGuard.isCurrent(ticket)) return
      treeError.value = false
      const tree = response.data ?? []
      deptOptions.value = tree
      // b358：裁剪已是纯函数（结构共享、不改入参），不再需要整棵深拷贝；
      // 拷贝只为隔离"就地改写入参"的副作用，副作用消失后它就是纯开销。
      enabledDeptOptions.value = filterDisabledDept(tree)
    })
    // 树加载失败置 treeError：侧栏显示「加载失败 + 重试」，不再与"没有部门"同形（静默空树）
    .catch(() => {
      if (!deptTreeGuard.isCurrent(ticket)) return
      treeError.value = true
    })
    .finally(() => {
      if (deptTreeGuard.isCurrent(ticket)) deptTreeLoading.value = false
    })
}

/** 树面板「刷新」是显式刷新：必须先失效 30s 缓存，否则点下去没有请求、数据也不变（b81 M89 实测） */
function refreshDeptTree() {
  if (deptTreeLoading.value) return
  refreshDeptTreeSelect()
  getDeptTree()
}

/**
 * 过滤禁用的部门（**纯函数**：返回新数组，不改入参）。
 *
 * 旧实现就地改写 `dept.children`，于是调用方必须先 `JSON.parse(JSON.stringify(tree))`
 * 深拷贝整棵树，否则被过滤掉的分支会从 `deptOptions`（左侧树的数据源）里**永久消失**。
 * 递归实现已收敛到 `utils/deptTree`（与用户表单的"排除主部门"共用同一份裁剪逻辑，
 * 结构共享 + 零变化零分配），这里只保留本页的谓词。
 */
function filterDisabledDept(deptList: TreeSelect[]): TreeSelect[] {
  return filterDeptTree(deptList, (dept) => dept.disabled === true)
}

/** 节点单击事件 */
function handleNodeClick(data: TreeSelect) {
  queryParams.value.deptId = data.id
  handleQuery()
}

/** 搜索按钮操作 */
function handleQuery() {
  queryParams.value.pageNum = 1
  // TierB-3: 持久化搜索条件（排除分页参数）
  persistQuery({
    userName: queryParams.value.userName,
    phonenumber: queryParams.value.phonenumber,
    status: queryParams.value.status,
    deptId: queryParams.value.deptId
  })
  getList()
}

/** 重置按钮操作 */
function resetQuery() {
  dateRange.value = []
  queryRefRef.value?.resetFields()
  // 批六十四修复（F137⑤ 同源缺陷）：本页自带 URL 同步 + AppMain 按 fullPath 重挂载，
  // 重挂载实例的 EP form-item initialValue 已被 URL 回填值污染——表单筛选键必须显式清空
  queryParams.value.userName = undefined
  queryParams.value.phonenumber = undefined
  queryParams.value.status = undefined
  queryParams.value.tenantId = undefined
  queryParams.value.deptId = undefined
  queryParams.value.orderByColumn = undefined
  queryParams.value.isAsc = undefined
  deptTreeRefRef.value?.setCurrentKey(null)
  // TierB-3: 清除持久化的搜索条件
  clearPersistedQuery()
  handleQuery()
  userTableRef.value?.clearSort()
}

/** 箭头由页面实际下发的排序参数派生（成因见 composables/useSortArrow） */
const sortArrow = useSortArrow(queryParams)

/** 排序触发事件（服务端排序：透传 orderByColumn/isAsc，仅白名单列可触发） */
function handleSortChange(column: { prop: string | null; order: string | null }) {
  applySortChange(queryParams.value, column)
  getList()
}

/**
 * 删除按钮操作
 *
 * 同步互斥走 useRowActionGuard 单一实现（b157 项 8）：改造前确认之后才 `delUser`，
 * 而删除是**匿名化之外本页第二不可逆**的动作 —— 连点两次会弹两个框、各删一遍，
 * 第二次通常落在服务端 4xx（用户在一件已经成功的删除后面看到一条错误），
 * 且 `clearSelection()` 与两次 `getList()` 会互相覆盖列表视图。
 */
const { guarded: guardUserDelete } = useRowActionGuard<string>()

function handleDelete(row?: SysUser) {
  const userIds = row?.userId != null ? [row.userId] : ids.value
  if (!userIds || userIds.length === 0) {
    modal.msgWarning(t('common.selectToDelete'))
    return
  }
  void guardUserDelete(
    `del:${userIds}`,
    () => modal.confirm(t('user.deleteConfirm', { ids: userIds })),
    async () => {
      await delUser(userIds)
      getList()
      // 清除选中状态：避免删除后按钮 disabled 状态与已删除数据不一致
      clearSelection()
      modal.msgSuccess(t('common.deleteSuccess'))
    }
  )
}

/** 导出按钮操作 */
// b272：同步重入闸（b261 useExport 同族；此前本页直调 download 无闸，连点并发多请求）
const exportInFlight = ref(false)
function handleExport() {
  if (exportInFlight.value) return
  exportInFlight.value = true
  download(
    '/system/user/export',
    {
      // b473：导出参数必须与列表**同源**——列表走 addDateRange(queryParams, dateRange)，
      // 导出此前只发 queryParams ⇒ 按创建时间筛出的 3 行，导出的却是全量（屏幕与文件行数
      // 对不上且无任何提示）。手写页直调 download，导出参数闭合守卫只认 exportUrl 配置形态，
      // 结构性隐身。
      ...addDateRange({ ...queryParams.value }, dateRange.value)
    },
    `user_${new Date().getTime()}.xlsx`
  ).finally(() => {
    exportInFlight.value = false
  })
}

/** b634：异步导出——当前筛选条件提交后台任务，任务中心查看进度并下载 */
const asyncExportLoading = ref(false)
function handleAsyncExport() {
  if (asyncExportLoading.value) return
  asyncExportLoading.value = true
  const filters: Record<string, unknown> = { ...addDateRange({ ...queryParams.value }, dateRange.value) }
  delete filters.pageNum
  delete filters.pageSize
  submitAsyncExport({ module: 'user', filters })
    .then(() => {
      modal.msgSuccess(t('common.asyncExportSubmitted'))
    })
    .catch(() => {})
    .finally(() => {
      asyncExportLoading.value = false
    })
}

/** 打开批量导入对话框 */
function handleImport() {
  importDialogRef.value?.open()
}

/** 打开异步导入对话框（b636：预检/提交后台任务，任务中心下载失败行报告） */
function handleAsyncImport() {
  asyncImportDialogRef.value?.open()
}

/** 导入成功后刷新列表 */
function handleImportSuccess() {
  getList()
}

/** 用户状态修改  */
/**
 * 启停切换（**行级**互斥 + 在途态，b106）：`v-model` 乐观更新，被挡掉/取消/失败三出口都回滚。
 * 停用用户会连带吊销其令牌与 PAT（后端 b103/b104 已收口），重复提交没有意义且会让
 * 两次请求的终态互相覆盖。
 */
const { runningIds: statusLoadingIds, guarded } = useRowActionGuard<number>()
/**
 * 匿名化（GDPR，**不可逆**）单独一把闸（b152 F5）。
 *
 * 不与上面的状态闸共用实例：共用的话 `runningIds` 会同时喂给状态开关的 loading，
 * 一次匿名化会让那一行的开关看起来在忙——两件事互相伪装。
 * 闸必须覆盖**整条链**（预检 → 确认 → 执行）：预检在飞时连点会弹两个确认框，
 * 各自确认就是两次不可逆执行，第二次回 4xx，用户在一件已经做完的事情后面看到错误。
 */
const { runningIds: erasureLoadingIds, guarded: guardErasure } = useRowActionGuard<number>((userId, e) => {
  // 提示由请求拦截器统一给出；这里只留可归因的 DEV 日志，列表必须继续可操作
  if (import.meta.env.DEV) console.error('[user] anonymize failed:', userId, e)
})

async function handleStatusChange(row: SysUser): Promise<void> {
  const oldVal = row.status === '0' ? '1' : '0'
  const text = row.status === '0' ? t('common.enabled') : t('common.disabled')
  const executed = await guarded(
    row.userId!,
    () => modal.confirm(t('user.tip.confirmStatusChange', { text, name: row.userName })),
    async () => {
      try {
        await changeUserStatus(row.userId!, row.status!)
        modal.msgSuccess(t('common.success'))
      } catch (e) {
        row.status = oldVal
        throw e
      }
    }
  )
  if (!executed) row.status = oldVal
}

/** 跳转角色分配 */
function handleAuthRole(row: SysUser) {
  // L5: 断言 userId 非空（表格行数据均来自后端列表，userId 必存在）
  const userId = row.userId!
  router.push('/system/user-auth/role/' + userId)
}

/**
 * 重置密码的同步互斥闸（b152 F5）：键取被重置的用户。
 *
 * 原先直接 `ElMessageBox.prompt(...).then(() => resetUserPwd(...))`，提示框打开期间没有
 * 任何在途标志 ⇒ 连点两次弹两个输入框，各自确认就是两次重置：第二次的成功提示会盖在
 * 第一次上面，而用户照着第一条提示去登录时，那个口令已经被第二次改掉了。
 */
const { guarded: guardResetPwd } = useRowActionGuard<number>((userId, e) => {
  // 重置失败由拦截器统一提示；取消（e === 'cancel'）不进这里
  if (import.meta.env.DEV) console.error('[user] reset password failed:', userId, e)
})

function handleResetPwd(row: SysUser): void {
  const userId = row.userId!
  let nextPwd = ''
  void guardResetPwd(
    userId,
    async () => {
      const { value } = await ElMessageBox.prompt(t('user.tip.editPwd'), t('user.tip.resetPwdTitle'), {
        confirmButtonText: t('common.confirm'),
        cancelButtonText: t('common.cancel'),
        closeOnClickModal: false,
        inputValidator: pwdPromptValidator
      })
      // 提示框的"确定"也可能给出空串（输入框清空后回车）：抛错 = 视为未确认，
      // 让执行端一次请求都不发，而不是把空口令写进 updatePwd 的载荷里
      if (!value) throw new Error('empty password')
      nextPwd = value
    },
    async () => {
      await resetUserPwd(userId, nextPwd)
      modal.msgSuccess(t('user.tip.resetPwdSuccess', { password: nextPwd }))
    }
  )
}

/**
 * GDPR 用户匿名化（不可逆）。
 *
 * 两段式：先调**只读预检**拿到影响面（字段清单 + 凭据计数），把后果逐项告知用户；
 * 用户在确认框中明确同意后才调执行端点。执行成功后刷新列表。
 *
 * 入口本身由后端 `userStore.showUserErasure` 门控（能力位 + 平台归属），
 * 因此正常情况下不会触达"能力关闭 ⇒ 404"的分支。
 */
async function handleAnonymize(row: SysUser): Promise<void> {
  if (!row.userId) return
  const userId = row.userId
  // 整条链（只读预检 → 确认框 → 不可逆执行）都在同步闸后面（b152 F5）：
  // 预检在飞时连点会弹两个确认框，各自确认就是两次匿名化——第二次回 4xx，
  // 而第一次已经把不可逆的事情做完了。
  void guardErasure(
    userId,
    async () => {
      let report: UserErasureReport | undefined
      try {
        report = (await anonymizeUserPrecheck(userId)).data
      } catch (e) {
        // 失败提示由请求拦截器统一给出；这里只留可归因的 DEV 日志后原样上抛，
        // 上抛 = 让 guarded 认定"本次没有确认"⇒ 执行端点一次都不发
        if (import.meta.env.DEV) console.error('[user] anonymize precheck failed:', e)
        throw e
      }
      if (!report) {
        // 200 但载荷为空 = 影响面未知，绝不能走进不可逆执行（b140(f)）
        ElMessage.error(t('common.loadFailed'))
        throw new Error('anonymize precheck returned no report')
      }
      const detail = t('user.erasure.confirm', {
        user: row.userName || '',
        fields: report.fields?.length ?? 0,
        pat: report.patCount ?? 0,
        sso: report.ssoBindingCount ?? 0,
        passkeys: report.passkeyCount ?? 0,
        sessions: report.onlineSessionCount ?? 0
      })
      // b475：计数读取失败时后端返回 countsIncomplete=true——此时上面的数字可能是低估，
      // 必须在确认框里明示，否则"0 个 PAT"会让操作员误以为影响面很小
      const detailWithWarning = report.countsIncomplete ? detail + t('user.erasure.countsIncomplete') : detail
      // 用户取消 ⇒ ElMessageBox 拒绝 ⇒ guarded 不执行动作段（既定语义）
      await ElMessageBox.confirm(detailWithWarning, t('user.erasure.title'), {
        confirmButtonText: t('user.erasure.confirmBtn'),
        cancelButtonText: t('common.cancel'),
        type: 'warning',
        closeOnClickModal: false
      })
    },
    async () => {
      await anonymizeUser(userId)
      modal.msgSuccess(t('user.erasure.done', { user: row.userName || '' }))
      getList()
    }
  )
}

/** 选择条数  */
function handleSelectionChange(selection: SysUser[]) {
  ids.value = selection.map((item) => item.userId!)
  single.value = selection.length != 1
  multiple.value = !selection.length
}

/** 清空选择 */
function clearSelection() {
  // 通过 ref 清空表格选择，避免 document.querySelector 在多表格场景下误清空
  userTableRef.value?.clearSelection()
  ids.value = []
  single.value = true
  multiple.value = true
}

/** 详情按钮操作 */
function handleViewData(row: SysUser) {
  // 列表行是已持久化实体，userId 恒有值（编辑/删除等同行内动作同款前提）
  userViewRefRef.value?.open(row.userId!)
}

/** 新增按钮操作 */
function handleAdd() {
  // b185：切到「新增」身份时作废在飞的「修改」详情——handleUpdate(A) 的 getUser(A)
  // 若在途，弹窗尚未打开、列表「新增」仍可点；不 invalidate 的话 A 的响应后到会把
  // editUser 写成 A 并以「新增」标题打开弹窗，保存即改错用户（写侧事故）。
  detailGuard.invalidate()
  // b481：**新增自己也是一次取数**，必须同样取票。
  //
  // 缺陷形态：`handleAdd` 只作废旧票、自己不取新票，于是它在途期间「修改 B」照常
  // invalidate + begin ⇒ 本次新增的 `getUser()` 响应后到时**没有任何判票**，
  // 照样把 `open` 置真——而此时 `editUser` / `title` 已属于 B。
  // `UserFormDialog` 的 `watch(open)` 在打开时读 `props.editUser` 回填，
  // `submitForm` 按 `form.userId != undefined` 分流 ⇒ 用户点「新增」看到的却是
  // 「编辑 B」，点确定就**改掉了 B**（与 handleUpdate 修掉的 b181 同族，方向相反）。
  //
  // 修法与 handleUpdate 同形：取票排在第一个 await 之前，落地前判票。
  const ticket = detailGuard.begin()
  editUser.value = undefined
  scimRoleIds.value = []
  scimDeptIds.value = []
  title.value = t('common.add')
  getUser()
    .then((response) => {
      if (!detailGuard.isCurrent(ticket)) return
      postOptions.value = response.posts
      roleOptions.value = response.roles
      open.value = true
    })
    .catch(() => {})
}

/** 修改按钮操作 */
function handleUpdate(row?: SysUser) {
  const userId = row?.userId || ids.value[0]
  title.value = t('common.edit')
  // b181：连点两行「修改」时先发的响应后到会把 A 用户（含主键/角色/岗位）填进 B 的表单，
  // 保存即改错用户。取票后仅在仍是最新一票时落地；详情与列表是两条独立时间线。
  detailGuard.invalidate()
  const ticket = detailGuard.begin()
  getUser(userId)
    .then((response) => {
      if (!detailGuard.isCurrent(ticket)) return
      // b478：**载荷缺省必须拒绝开框**，不能退化成"新增"。
      // 病根：`...(response.data || {})` 把"详情读不到（data 为 null）"折叠成空对象，
      // `editUser.userId` 因此是 undefined；弹窗照开，点确定时 `submitForm` 走
      // `form.userId == undefined` 分支 ⇒ 调 addUser，凭空多出一个同名用户
      // （用户以为在改，实际在加）。
      // 同形状的硬守卫组合子里早有（`useCrudTable` 的 handleUpdate 会提示
      // "详情加载失败"且不开框），本页是手写取数，漏了这一处。
      if (!response.data) {
        // request 层已 toast；这里补一条**可归因**的 DEV 日志并明确不开框
        if (import.meta.env.DEV) console.error('[user] 详情载荷缺失，拒绝打开编辑框', response)
        return
      }
      postOptions.value = response.posts
      roleOptions.value = response.roles
      editUser.value = {
        ...response.data,
        postIds: response.postIds,
        roleIds: response.roleIds,
        deptIds: response.deptIds
      }
      scimRoleIds.value = response.scimRoleIds ?? []
      scimDeptIds.value = response.scimDeptIds ?? []
      open.value = true
    })
    // M4: 加载用户信息失败由 request 拦截器提示，此处记录日志
    .catch((e) => {
      if (import.meta.env.DEV) console.error('Failed to load user info:', e)
    })
}

onMounted(() => {
  getDeptTree()
  getList()
  // M3 字段级权限：与列表/部门树并行加载当前操作者的隐藏字段集
  loadFieldHidden()
  getConfigKey('sys.user.initPassword')
    .then((response: AjaxResult<string>) => {
      // 生效值在 `data`（后端 `AjaxResult::success(value)`），`msg` 是"操作成功"文案。
      // 此前这里读 `msg`，等于把新增用户表单的初始密码预填成那句提示——
      // 界面看着有值、实际不是配置的口令（批八十六实测取证的既有缺陷）
      initPassword.value = response.data || undefined
    })
    // M4: initPassword 获取失败影响新增用户（密码为空）——失败提示由 request 层 errorHub
    // 统一弹出（b335），此处只留 DEV 日志；再补一条 msgError 就是同一次失败两条 toast。
    .catch((e) => {
      if (import.meta.env.DEV) console.error('Failed to get initial password config:', e)
    })
})
</script>

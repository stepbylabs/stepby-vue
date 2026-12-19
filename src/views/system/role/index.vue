<template>
  <div class="app-container">
    <Transition name="expand-fade">
      <el-form :model="queryParams" ref="queryRef" v-show="showSearch" :inline="true" label-width="68px">
        <el-form-item :label="t('role.search.roleName')" prop="roleName">
          <el-input
            v-model="queryParams.roleName"
            :placeholder="t('role.search.phRoleName')"
            clearable
            class="w-[240px]"
            @keyup.enter="handleQuery"
            :aria-label="t('role.search.phRoleName')"
          />
        </el-form-item>
        <el-form-item :label="t('role.search.roleKey')" prop="roleKey">
          <el-input
            v-model="queryParams.roleKey"
            :placeholder="t('role.search.phRoleKey')"
            clearable
            class="w-[240px]"
            @keyup.enter="handleQuery"
            :aria-label="t('role.search.phRoleKey')"
          />
        </el-form-item>
        <el-form-item :label="t('role.search.status')" prop="status">
          <el-select
            :aria-label="t('role.search.status')"
            v-model="queryParams.status"
            :placeholder="t('role.search.phStatus')"
            clearable
            class="w-[240px]"
          >
            <el-option v-for="dict in sys_normal_disable" :key="dict.value" :label="dict.label" :value="dict.value" />
          </el-select>
        </el-form-item>
        <el-form-item :label="t('role.search.createTime')" class="w-[308px]">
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
          <el-button type="primary" icon="Search" @click="handleQuery">{{ t('common.search') }}</el-button>
          <el-button icon="Refresh" @click="resetQuery">{{ t('common.reset') }}</el-button>
        </el-form-item>
      </el-form>
    </Transition>
    <el-row :gutter="10" class="mb8">
      <el-col :span="1.5">
        <el-button type="primary" plain icon="Plus" @click="handleAdd" v-hasPermi="['system:role:add']">
          {{ t('common.add') }}
        </el-button>
      </el-col>
      <el-col :span="1.5">
        <!-- b638：角色异步导入入口（不绑定菜单，新角色默认最小权限） -->
        <el-button type="primary" plain icon="UploadFilled" @click="handleAsyncImport" v-hasPermi="['system:role:add']">
          {{ t('common.asyncImport') }}
        </el-button>
      </el-col>
      <el-col :span="1.5">
        <el-button
          type="success"
          plain
          icon="Edit"
          :disabled="single"
          @click="handleUpdate"
          v-hasPermi="['system:role:edit']"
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
          v-hasPermi="['system:role:remove']"
        >
          {{ t('common.delete') }}
        </el-button>
      </el-col>
      <el-col :span="1.5">
        <el-button type="warning" plain icon="Download" @click="handleExport()" v-hasPermi="['system:role:export']">
          {{ t('common.export') }}
        </el-button>
      </el-col>
      <right-toolbar
        v-model:showSearch="showSearch"
        :columns="columns"
        @queryTable="getList"
        :show-print="true"
        :print-data="dataList"
        :print-title="t('role.title')"
      ></right-toolbar>
    </el-row>

    <!-- 表格数据 -->
    <Transition name="fade" mode="out-in">
      <SkeletonTable v-if="loading" :columns="8" :rows="8" />
      <el-table
        v-else
        ref="roleTableRef"
        v-loading="loading"
        :data="dataList"
        :row-key="(row: SysRole) => String(row.roleId)"
        @selection-change="handleSelectionChange"
        @sort-change="handleSortChange"
        :default-sort="sortArrow"
      >
        <el-table-column type="selection" width="55" align="center" />
        <el-table-column
          :label="t('role.column.id')"
          prop="roleId"
          width="80"
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        />
        <el-table-column
          :label="t('role.column.roleName')"
          prop="roleName"
          show-overflow-tooltip
          width="150"
          v-if="columns.roleName.visible"
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        />
        <el-table-column
          :label="t('role.column.roleKey')"
          prop="roleKey"
          show-overflow-tooltip
          width="150"
          v-if="columns.roleKey.visible"
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        />
        <el-table-column
          :label="t('role.column.sort')"
          prop="roleSort"
          width="100"
          v-if="columns.roleSort.visible"
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        />
        <el-table-column
          :label="t('role.column.status')"
          align="center"
          prop="status"
          width="100"
          v-if="columns.status.visible"
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        >
          <template #default="scope">
            <el-switch
              :aria-label="`${scope.row.roleName} ${t('role.column.status')}`"
              v-hasPermi="['system:role:edit']"
              v-model="scope.row.status"
              :loading="statusLoadingIds.includes(scope.row.roleId!)"
              active-value="0"
              inactive-value="1"
              @change="handleStatusChange(scope.row)"
            ></el-switch>
          </template>
        </el-table-column>
        <el-table-column
          :label="t('role.column.createTime')"
          align="center"
          prop="createTime"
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
          width="220"
          class-name="small-padding fixed-width"
        >
          <template #default="scope">
            <el-tooltip :content="t('common.edit')" placement="top" v-if="scope.row.roleId !== 1">
              <el-button
                link
                type="primary"
                icon="Edit"
                :aria-label="t('common.edit')"
                @click="handleUpdate(scope.row)"
                v-hasPermi="['system:role:edit']"
              ></el-button>
            </el-tooltip>
            <el-tooltip :content="t('common.delete')" placement="top" v-if="scope.row.roleId !== 1">
              <el-button
                link
                type="primary"
                icon="Delete"
                :aria-label="t('common.delete')"
                @click="handleDelete(scope.row)"
                v-hasPermi="['system:role:remove']"
              ></el-button>
            </el-tooltip>
            <el-tooltip :content="t('role.form.deptTree')" placement="top" v-if="scope.row.roleId !== 1">
              <el-button
                link
                type="primary"
                icon="CircleCheck"
                :aria-label="t('role.dataScope')"
                @click="handleDataScope(scope.row)"
                v-hasPermi="['system:role:edit']"
              ></el-button>
            </el-tooltip>
            <el-tooltip :content="t('role.selectUser.title')" placement="top" v-if="scope.row.roleId !== 1">
              <el-button
                link
                type="primary"
                icon="User"
                :aria-label="t('role.selectUser.title')"
                @click="handleAuthUser(scope.row)"
                v-hasPermi="['system:role:edit']"
              ></el-button>
            </el-tooltip>
            <!-- M3 字段级权限：打开该角色的字段授权矩阵（独立读权限位）。
                 v-if 额外消费后端 showFieldPerm（getInfo 下发，与矩阵接口开关链同源）：
                 平台开关或租户能力位关闭时矩阵接口 403，按钮必须同步隐藏（防假入口）。 -->
            <el-tooltip
              :content="t('role.fieldPerm.title')"
              placement="top"
              v-if="scope.row.roleId !== 1 && userStore.showFieldPerm"
            >
              <el-button
                link
                type="primary"
                icon="Hide"
                :aria-label="t('role.fieldPerm.title')"
                @click="handleFieldPerm(scope.row)"
                v-hasPermi="['system:role:fieldPerm']"
              ></el-button>
            </el-tooltip>
          </template>
        </el-table-column>
        <template #empty>
          <!-- 失败/空态分形（ListEmpty 单一实现）：加载失败显示「重试」，成功无数据保留原 CTA 空态 -->
          <list-empty :load-error="loadError" @retry="retryLoad">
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

    <!-- 添加或修改角色配置对话框 -->
    <el-dialog
      :title="title"
      :before-close="beforeDialogClose"
      v-model="open"
      width="min(90%, 500px)"
      append-to-body
      destroy-on-close
    >
      <el-form ref="roleRef" :model="form" :rules="rules" label-width="100px">
        <el-form-item :label="t('role.form.roleName')" prop="roleName">
          <el-input
            v-model.trim="form.roleName"
            :maxlength="FIELD_LIMITS.roleName.max"
            :placeholder="t('role.search.phRoleName')"
            :aria-label="t('role.search.phRoleName')"
          />
        </el-form-item>
        <el-form-item prop="roleKey">
          <template #label>
            <span>
              <el-tooltip :content="t('role.tip.roleKeyHelp')" placement="top">
                <el-icon><question-filled /></el-icon>
              </el-tooltip>
              {{ t('role.form.roleKey') }}
            </span>
          </template>
          <el-input
            v-model="form.roleKey"
            :placeholder="t('role.search.phRoleKey')"
            :maxlength="100"
            show-word-limit
            :aria-label="t('role.search.phRoleKey')"
          />
        </el-form-item>
        <el-form-item :label="t('role.form.roleSort')" prop="roleSort">
          <el-input-number v-model="form.roleSort" controls-position="right" :min="0" :max="999" />
        </el-form-item>
        <el-form-item :label="t('role.form.status')">
          <el-radio-group :model-value="form.status" @change="handleStatusChangeRaw">
            <el-radio v-for="dict in sys_normal_disable" :key="dict.value" :value="dict.value">
              {{ dict.label }}
            </el-radio>
          </el-radio-group>
        </el-form-item>
        <el-form-item :label="t('role.form.menuTree')">
          <el-checkbox :model-value="menuExpand" @change="handleTreeExpandChange">
            {{ t('common.expand') }}/{{ t('common.collapse') }}
          </el-checkbox>
          <el-checkbox :model-value="menuNodeAll" @change="handleTreeAllChange">
            {{ t('role.label.selectAll') }}
          </el-checkbox>
          <el-checkbox :model-value="form.menuCheckStrictly" @change="handleTreeConnectChange">
            {{ t('role.label.linkage') }}
          </el-checkbox>
          <el-tree
            class="tree-border"
            :data="menuOptions"
            show-checkbox
            ref="menuRef"
            node-key="id"
            :check-strictly="!form.menuCheckStrictly"
            :empty-text="t('common.noData')"
            :props="{ label: 'label', children: 'children' }"
          ></el-tree>
        </el-form-item>
        <el-form-item :label="t('role.form.remark')">
          <!-- b478：补 maxlength。后端 `RoleAddDto.remark` / `RoleEditDto.remark` 都是
               `length(chars, max = 500)`（sys_role_service.rs），前端不设限时
               用户粘 600 字 → 校验全过 → 提交 400，且提示只说"参数错误"，
               用户得自己猜哪个字段超了。同仓 `UserFormDialog.vue` 的 remark 有
               `maxlength="500"`，两处口径必须一致（前端不该放过后端必拒的输入）。 -->
          <el-input
            v-model="form.remark"
            type="textarea"
            maxlength="500"
            show-word-limit
            :placeholder="t('common.form.inputPlaceholder')"
            :aria-label="t('role.form.remark')"
          ></el-input>
        </el-form-item>
      </el-form>
      <template #footer>
        <div class="dialog-footer">
          <el-button type="primary" :loading="submitLoading" @click="submitForm">{{ t('common.confirm') }}</el-button>
          <el-button @click="cancel">{{ t('common.cancel') }}</el-button>
        </div>
      </template>
    </el-dialog>

    <!-- 分配角色数据权限对话框 -->
    <data-scope-dialog
      v-model:open="openDataScope"
      :title="title"
      :form="form"
      :dept-options="deptOptions"
      :tree-loaded="deptTreeLoaded"
      @success="getList"
      @cancel="reset"
      ref="dataScopeRef"
    />

    <!-- M3 字段级权限：角色字段授权矩阵对话框（首期 tableKey 固定 sys_user，tableKey 参数已预留多表） -->
    <el-dialog
      :title="`${t('role.fieldPerm.title')} - ${fieldPermRole?.roleName ?? ''}`"
      v-model="openFieldPerm"
      :before-close="beforeFieldPermClose"
      width="min(90%, 560px)"
      append-to-body
      destroy-on-close
    >
      <el-table v-loading="fieldPermLoading" :data="fieldPermFields" :empty-text="t('common.noData')">
        <el-table-column :label="t('role.fieldPerm.colFieldName')" min-width="140">
          <template #default="scope">
            <span>{{ t(scope.row.labelKey) }}</span>
          </template>
        </el-table-column>
        <el-table-column
          :label="t('role.fieldPerm.colFieldKey')"
          prop="fieldKey"
          min-width="130"
          show-overflow-tooltip
        />
        <el-table-column :label="t('role.fieldPerm.colHidden')" align="center" width="90">
          <template #default="scope">
            <!-- 勾选 = 对该角色隐藏该字段 -->
            <el-checkbox
              :model-value="fieldPermChecked[scope.row.fieldKey] ?? false"
              :aria-label="`${t(scope.row.labelKey)} ${t('role.fieldPerm.colHidden')}`"
              @change="handleFieldPermCheck(scope.row.fieldKey, $event)"
            />
          </template>
        </el-table-column>
      </el-table>
      <div class="mt-2 text-xs text-text-secondary">
        {{ t('role.fieldPerm.tipHidden', { table: fieldPermTableKey }) }}
      </div>
      <template #footer>
        <div class="dialog-footer">
          <el-button type="primary" :loading="fieldPermSaving" @click="submitFieldPerm">
            {{ t('common.confirm') }}
          </el-button>
          <el-button @click="cancelFieldPerm">{{ t('common.cancel') }}</el-button>
        </div>
      </template>
    </el-dialog>

    <!-- b638：角色异步导入对话框（无编辑权限时禁止覆盖更新，只能新增） -->
    <async-import-dialog
      ref="asyncImportDialogRef"
      module="role"
      template-file-name="role_import_template"
      :allow-update="canEditRole"
    />
  </div>
</template>

<script setup lang="ts" name="Role">
import { applySortChange } from '@/utils/sortDirection'
import { useSortArrow } from '@/composables/useSortArrow'
import SkeletonTable from '@/components/SkeletonTable/index.vue'
import AsyncImportDialog from '@/components/AsyncImportDialog/index.vue'
import DataScopeDialog from './DataScopeDialog.vue'
import { checkPermi } from '@/utils/permission'
import { addRole, changeRoleStatus, delRole, getRole, listRole, updateRole, deptTreeSelect } from '@/api/system/role'
import { roleMenuTreeselect, treeselect as menuTreeselect } from '@/api/system/menu'
import { getFieldPerm, saveFieldPerm } from '@/api/system/fieldPerm'
import { FIELD_PERM_TABLES, toCheckedMap, buildHiddenFields } from '@/utils/fieldPerm'
import type { SysRole, RoleQueryParams } from '@/types/api/system/role'
import type { FieldPermFieldDef } from '@/utils/fieldPerm'
import type { TreeSelect, TableShowColumns } from '@/types/api/common'
import type { TableColumnDef } from '@/utils/userPrefs'
import type { RoleDeptTreeResult } from '@/types/api/system/role'
import type { RoleMenuTreeselectResult } from '@/types/api/system/menu'
import type { TreeInstance } from 'element-plus'
import type { FormInstance } from 'element-plus'
import useUserStore from '@/store/modules/user'
import { resetQueryDefaults, useCrudTable } from '@/composables/useCrudTable'
import { useColumnPreferences } from '@/composables/useColumnPreferences'
import { useTableColumns } from '@/composables/useTableColumns'
import { useMobileFilter } from '@/composables/useMobileFilter'
import { useRowActionGuard } from '@/composables/useRowActionGuard'
import { useDialogDirtyGuard } from '@/composables/useDialogDirtyGuard'
import { createLatestGuard } from '@/composables/latestRequest'
import modal from '@/plugins/modal'
import { addDateRange } from '@/utils/stepby'
import { FIELD_LIMITS } from '@/utils/fieldLimits'

const router = useRouter()
const { t } = useI18n()
const userStore = useUserStore()
const roleRefRef = useTemplateRef<FormInstance>('roleRef')
const queryRefRef = useTemplateRef<FormInstance>('queryRef')
const roleTableRef = useTemplateRef('roleTableRef')
const { sys_normal_disable } = useDict('sys_normal_disable')

// UX-7：列显隐偏好持久化（与用户管理页同一模式：RightToolbar 面板 + userPrefs 存储）
// 读写 glue 收敛到 useColumnPreferences（合并写，避免覆盖其它页面偏好）
const ROLE_TABLE_KEY = 'system:role'
const columnPrefs = useColumnPreferences(ROLE_TABLE_KEY)
// 列定义顺序即设置面板展示顺序；常驻列不参与显隐偏好
const ROLE_COLUMN_DEFS: TableColumnDef[] = [
  { key: 'roleName' },
  { key: 'roleKey' },
  { key: 'roleSort' },
  { key: 'status' },
  { key: 'createTime' }
]
// P2a：label 工厂——locale 切换时由 composable 重建 columns label（visible 偏好保留）
const ROLE_COLUMN_LABELS = () => ({
  roleName: t('role.column.roleName'),
  roleKey: t('role.column.roleKey'),
  roleSort: t('role.column.sort'),
  status: t('role.column.status'),
  createTime: t('role.column.createTime')
})
const {
  visibleKeys: roleVisibleKeys,
  toggle: toggleRoleColumn,
  bindLabels: bindRoleLabels
} = useTableColumns({
  pageKey: ROLE_TABLE_KEY,
  columns: ROLE_COLUMN_DEFS,
  labels: ROLE_COLUMN_LABELS,
  getSaved: () => columnPrefs.saved(),
  save: columnPrefs.save
})
const columns = ref<Record<string, TableShowColumns>>({
  roleName: { label: t('role.column.roleName'), visible: true },
  roleKey: { label: t('role.column.roleKey'), visible: true },
  roleSort: { label: t('role.column.sort'), visible: true },
  status: { label: t('role.column.status'), visible: true },
  createTime: { label: t('role.column.createTime'), visible: true }
})
// P2a：locale 切换 → columns label 自动更新（labelMap immediate 应用 + watch 跟随）
bindRoleLabels(columns)
// 偏好 → columns ref（immediate：setup 内同步应用，先于深 watch 注册避免回写回环）
watch(
  roleVisibleKeys,
  (keys: string[]) => {
    for (const key of Object.keys(columns.value)) {
      columns.value[key].visible = keys.includes(key)
    }
  },
  { immediate: true }
)
// RightToolbar 直改 columns.visible → 回写 useTableColumns（内部仅在真正变化时持久化）
const columnsVisibleSig = computed(() =>
  (Object.values(columns.value) as TableShowColumns[]).map((c) => (c.visible ? 1 : 0)).join('')
)
watch(columnsVisibleSig, () => {
  const v = columns.value
  for (const key of Object.keys(v)) {
    if (roleVisibleKeys.value.includes(key) !== v[key].visible) {
      toggleRoleColumn(key, v[key].visible)
    }
  }
})

const dateRange = ref<string[]>([])
const menuOptions = ref<TreeSelect[]>([])
const menuExpand = ref<boolean>(false)
const menuNodeAll = ref<boolean>(false)
const deptOptions = ref<TreeSelect[]>([])
// 授权树"读成功"的闸：保存前必须为真（b133——读失败时不得把空树当成"没有授权"保存）
const menuTreeLoaded = ref<boolean>(false)
const deptTreeLoaded = ref<boolean>(false)
// b611：取回的授权树先暂存，由调用方在 detailGuard 判票通过后再落地——旧票的树
// 即使后到，也只能改写这里，不能覆盖新弹窗已经挂上的 menuOptions/deptOptions。
let pendingMenuOptions: TreeSelect[] = []
let pendingDeptOptions: TreeSelect[] = []
const openDataScope = ref<boolean>(false)
const menuRef = useTemplateRef<TreeInstance>('menuRef')
const dataScopeRef = useTemplateRef<InstanceType<typeof DataScopeDialog>>('dataScopeRef')

const data = reactive({
  form: {} as SysRole,
  queryParams: {
    pageNum: 1,
    pageSize: 10,
    roleName: undefined,
    roleKey: undefined,
    status: undefined,
    orderByColumn: undefined,
    isAsc: undefined
  } as RoleQueryParams
})

// M1: rules 改为 computed 以响应语言切换；el-form 通过 :rules 绑定读取最新值，validate 仍可正常工作
const rules = computed(() => ({
  // b217 A1：后端 role_name garde 2..30 / role_key 2..100，前端此前只 required
  roleName: [
    { required: true, message: t('role.validate.roleNameRequired'), trigger: 'blur' },
    {
      min: FIELD_LIMITS.roleName.min,
      max: FIELD_LIMITS.roleName.max,
      message: t('user.validate.lengthRange', {
        field: t('role.form.roleName'),
        min: FIELD_LIMITS.roleName.min,
        max: FIELD_LIMITS.roleName.max
      }),
      trigger: 'blur'
    }
  ],
  roleKey: [
    { required: true, message: t('role.validate.roleKeyRequired'), trigger: 'blur' },
    {
      min: FIELD_LIMITS.roleKey.min,
      max: FIELD_LIMITS.roleKey.max,
      message: t('user.validate.lengthRange', {
        field: t('role.form.roleKey'),
        min: FIELD_LIMITS.roleKey.min,
        max: FIELD_LIMITS.roleKey.max
      }),
      trigger: 'blur'
    }
  ],
  roleSort: [{ required: true, message: t('role.validate.roleSortRequired'), trigger: 'blur' }]
}))

const { queryParams, form } = toRefs(data)

// TierA-4: 是否有查询条件（用于空状态 CTA 切换文案）
const hasQueryFilter = computed(() => {
  const q = queryParams.value
  return !!(q.roleName || q.roleKey || q.status)
})

const {
  dataList,
  open,
  loading,
  submitLoading,
  showSearch,
  ids,
  single,
  multiple,
  total,
  title,
  getList,
  loadError,
  retryLoad,
  beforeDialogClose,
  handleQuery,
  handleSelectionChange,
  handleDelete,
  handleExport,
  // b478：组合子的 cancel 会先走脏表单确认（`confirmLeave`），本页必须复用它。
  // 别名 `cancelConfirmed` 是刻意的：模板绑的是本页的 `cancel()`（下面那个委托函数），
  // 名字不同才不会遮蔽——遮蔽正是本轮修的缺陷本身。
  cancel: cancelConfirmed
} = useCrudTable<SysRole, RoleQueryParams>({
  listApi: (params) => listRole(addDateRange(params as Record<string, unknown>, dateRange.value) as RoleQueryParams),
  getApi: getRole,
  addApi: addRole,
  updateApi: updateRole,
  deleteApi: delRole,
  idField: 'roleId',
  exportUrl: '/system/role/export',
  // b372：导出必须带上「创建时间」区间（dateRange 是独立 ref，组合子看不见）。
  // 与上面的 listApi 共用 addDateRange 同一口径，否则列表筛了日期、导出是全量。
  exportParams: () => addDateRange({ ...queryParams.value } as Record<string, unknown>, dateRange.value),
  defaultForm: () => ({
    roleId: undefined,
    roleName: undefined,
    roleKey: undefined,
    roleSort: 0,
    status: '0',
    menuIds: [],
    deptIds: [],
    menuCheckStrictly: true,
    deptCheckStrictly: true,
    remark: undefined
  }),
  titleKey: 'role.title',
  deleteTipKey: 'common.confirmDelete',
  queryParams,
  form,
  formRef: roleRefRef,
  queryRef: queryRefRef
})

// G-15a：移动端筛选收纳（<768 默认收起，断点跨越联动；桌面行为不变）
const { isMobile: isMobileFilter } = useMobileFilter(showSearch)
void isMobileFilter

/** 重置按钮操作 - 覆盖以清空 dateRange */
function resetQuery() {
  dateRange.value = []
  queryParams.value.orderByColumn = undefined
  queryParams.value.isAsc = undefined
  queryRefRef.value?.resetFields()
  // 批六十四修复（F137⑤ 实证）：EP form-item initialValue 被「URL 同步 + fullPath 重挂载」
  // 污染为搜索值，resetFields 只会“重置回搜索值”——必须显式恢复页面定义的干净默认快照
  resetQueryDefaults(queryParams)
  handleQuery()
  roleTableRef.value?.clearSort()
}

/** 箭头由页面实际下发的排序参数派生（成因见 composables/useSortArrow） */
const sortArrow = useSortArrow(queryParams)

/** 排序触发事件（服务端排序：透传 orderByColumn/isAsc，仅白名单列可触发） */
function handleSortChange(column: { prop: string | null; order: string | null }) {
  applySortChange(queryParams.value, column)
  getList()
}

/** 角色状态修改 */
/**
 * 启停切换（**行级**互斥 + 在途态，b106）：`v-model` 乐观更新，被挡掉/取消/失败三出口都回滚。
 * 原实现连点会叠确认框并发出两次状态请求，返回顺序不定 ⇒ 界面终态可反于服务端。
 */
const { runningIds: statusLoadingIds, guarded } = useRowActionGuard<number>()

async function handleStatusChange(row: SysRole): Promise<void> {
  const oldVal = row.status === '0' ? '1' : '0'
  const text = row.status === '0' ? t('common.enabled') : t('common.disabled')
  const executed = await guarded(
    row.roleId!,
    () => modal.confirm(t('role.tip.confirmStatusChange', { text, name: row.roleName })),
    async () => {
      try {
        await changeRoleStatus(row.roleId!, row.status!)
        modal.msgSuccess(t('common.success'))
      } catch (e) {
        row.status = oldVal
        throw e
      }
    }
  )
  if (!executed) row.status = oldVal
}

/** 分配用户 */
function handleAuthUser(row: SysRole) {
  router.push('/system/role-auth/user/' + row.roleId)
}

/**
 * 查询菜单树结构（新增角色用）。
 *
 * 返回值是"这棵树到底加载成功没有"——失败时**不得**把空数组当成"该角色没有任何菜单"，
 * 否则新增对话框在空树上勾不出任何节点，保存出来的角色就是无授权角色（b133）。
 */
async function getMenuTreeselect(): Promise<boolean> {
  try {
    const response = await menuTreeselect()
    pendingMenuOptions = response.data ?? []
    return true
  } catch {
    // 拦截器已提示；不在这里清空响应式树（旧票的 catch 会把新弹窗的树洗掉），
    // 返回值 false 让调用方拒绝开框。
    return false
  }
}

/** 重置新增的表单以及其他数据  */
function reset() {
  if (menuRef.value != undefined) {
    menuRef.value?.setCheckedKeys([])
  }
  menuExpand.value = false
  menuNodeAll.value = false
  form.value = {
    roleId: undefined,
    roleName: undefined,
    roleKey: undefined,
    roleSort: 0,
    status: '0',
    menuIds: [],
    deptIds: [],
    menuCheckStrictly: true,
    deptCheckStrictly: true,
    remark: undefined
  }
  roleRefRef.value?.resetFields()
}

/** 添加角色 */
async function handleAdd() {
  // b187：作废在飞的「修改/分配权限」详情——若 handleUpdate(A) 的 getRole(A) 在途，
  // 它后到会覆盖"新增"的空白表单并以 A 的主键写回（写错对象）。
  detailGuard.invalidate()
  // b478：作废之后必须**自己取一张新票**并在 `await` 之后判票。
  // 病根：原实现只 invalidate 不 begin ⇒ 本函数在 `await getMenuTreeselect()` 之后
  // 无条件写 `open/title`。用户点"新增"（菜单树在飞）→ 立刻点行内"编辑"
  // （begin 新票，getRole 先回，form=A、title=编辑）→ 新增的 await 后到，
  // 把 title 改回"新增"而 form 仍是 A ⇒ 用户以为在新增，点确定走 updateRole
  // 改掉 A 的名字与授权（写入对象错位）。
  const ticket = detailGuard.begin()
  reset()
  // 树没加载成功就不开对话框：空树 + 保存 = 创建出一个没有任何菜单授权的角色
  if (!(await getMenuTreeselect())) return
  if (!detailGuard.isCurrent(ticket)) return
  menuOptions.value = pendingMenuOptions
  menuTreeLoaded.value = true
  open.value = true
  title.value = t('common.add')
}

/** 修改角色 */
// M5: 用 async/await + Promise.all 重构嵌套 then + nextTick，提升可读性
async function handleUpdate(row?: SysRole) {
  // b187：换详情身份先作废在飞请求，再取票；每个落地处（数据/开框/菜单勾选）判票，
  // 先发的旧响应后到时 isCurrent=false ⇒ 整机丢弃，不得覆盖新角色的表单与授权勾选。
  detailGuard.invalidate()
  const ticket = detailGuard.begin()
  reset()
  // ids 是 useCrudTable 的通用主键集合（string|number），本页 API 收 number
  const roleId = Number(row?.roleId ?? ids.value[0])
  if (!Number.isFinite(roleId)) return
  try {
    const [roleRes, menuRes] = await Promise.all([getRole(roleId), getRoleMenuTreeselect(roleId)])
    if (!detailGuard.isCurrent(ticket)) return
    // 菜单树没拿到就不开对话框（b133）：空树 + 保存会把该角色的 menuIds 写成 []，
    // 一次加载失败就静默清空全部菜单授权——失败必须是失败，不能变成一次破坏性写入。
    if (!menuRes) return
    // b611：旧票的响应即使后到也不得覆盖新弹窗的菜单树，只有当前票能落地。
    menuOptions.value = pendingMenuOptions
    menuTreeLoaded.value = true
    // b372：200 + 空负载（角色在加载期间被并发删除）不得把 null 写进 form——
    // 下一行 `form.value.roleSort` 会抛错被 catch 吞掉，而 form 留成 null 会让
    // 之后任意一次 reset（Object.assign(form.value, …)）在点击处理器里直接崩。
    const role = roleRes.data
    if (!role) {
      modal.msgError(t('common.loadDetailFailed'))
      return
    }
    form.value = role
    form.value.roleSort = Number(form.value.roleSort)
    open.value = true
    title.value = t('common.edit')
    await nextTick()
    if (!detailGuard.isCurrent(ticket)) return
    // 等待 el-tree 渲染完成后统一设置选中节点
    for (const v of menuRes.checkedKeys) {
      menuRef.value?.setChecked(v, true, false)
    }
  } catch {
    // API 错误由 request.ts 全局拦截器处理（ElMessage 提示）
  }
}

/**
 * 根据角色ID查询菜单树结构。
 * 失败返回 `null`（而不是空对象兜底）：调用方据此**不打开对话框**，
 * 从结构上杜绝"空树 ⇒ 保存清空授权"（b133）。
 */
async function getRoleMenuTreeselect(roleId: number): Promise<RoleMenuTreeselectResult | null> {
  try {
    const response = await roleMenuTreeselect(roleId)
    // b611：只暂存，由调用方在 detailGuard 判票通过后落地（否则先点 A 后点 B、B 先回并开框，
    // A 迟到的 menus 会把 B 弹窗里的授权树换掉，保存即把 A 的菜单授权写给 B）。
    pendingMenuOptions = response.menus ?? []
    return response
  } catch {
    return null
  }
}

/**
 * 根据角色ID查询部门树结构。
 * 同 `getRoleMenuTreeselect`：失败返回 `null`，数据权限对话框不得在空树上打开。
 */
async function getDeptTree(roleId: number): Promise<RoleDeptTreeResult | null> {
  try {
    const response = await deptTreeSelect(roleId)
    // b611：与菜单树同形，暂存待调用方判票后再落地，防止旧票覆盖新弹窗的部门树。
    pendingDeptOptions = response.depts ?? []
    return response
  } catch {
    return null
  }
}

/**
 * EP 两向绑定的回调值域比业务字段宽（radio-group 回 `string|number|boolean|undefined`、
 * checkbox 回 `CheckboxValueType`）。这里一律在回调里窄化，而不是把字段放宽——
 * 字段一宽，`status === '0'` 这类消费点与提交给后端的载荷会同时失去约束。
 */
function handleStatusChangeRaw(value: string | number | boolean | undefined): void {
  if (value === '0' || value === '1') form.value.status = value
}

function handleTreeExpandChange(value: string | number | boolean): void {
  menuExpand.value = value === true
  handleCheckedTreeExpand(value === true, 'menu')
}

function handleTreeAllChange(value: string | number | boolean): void {
  menuNodeAll.value = value === true
  handleCheckedTreeNodeAll(value === true, 'menu')
}

function handleTreeConnectChange(value: string | number | boolean): void {
  form.value.menuCheckStrictly = value === true
  handleCheckedTreeConnect(value === true, 'menu')
}

/** 树权限（展开/折叠）*/
function handleCheckedTreeExpand(value: boolean, type: string) {
  if (type == 'menu') {
    // H4: 改用公共 getNode API 替代 store.nodesMap 私有 API，避免依赖内部实现
    for (const node of menuOptions.value) {
      if (node.id === undefined) continue
      const treeNode = menuRef.value?.getNode(node.id)
      if (treeNode) {
        treeNode.expanded = value
      }
    }
  }
}

/** 树权限（全选/全不选） */
function handleCheckedTreeNodeAll(value: boolean, type: string) {
  if (type == 'menu') {
    // setCheckedNodes 的 d.ts 要求 EP 内部 Node[]，而这里只有业务树数据（TreeSelect[]）。
    // 原写法 setCheckedNodes(menuOptions.value) 运行时其实只取顶层节点的 id 建 checkedKeys，
    // 再由 _setCheckedKeys 对非叶父节点 setChecked(true, true) 级联选中整棵子树。
    // setCheckedKeys(顶层 id) 走的是同一条 _setCheckedKeys、同一份 checkedKeys，可见结果一致，
    // 且类型正确、不依赖内部节点类型（tree-store.mjs:208/216 实证两者都归约到 _setCheckedKeys）。
    menuRef.value?.setCheckedKeys(value ? menuTopLevelIds() : [])
  }
}

/** 顶层菜单 id（node-key="id"；数据里缺 id 的节点对 setCheckedKeys 无意义，跳过） */
function menuTopLevelIds(): number[] {
  return menuOptions.value.flatMap((node) => (node.id === undefined ? [] : [node.id]))
}

/** 树权限（父子联动） */
function handleCheckedTreeConnect(value: boolean, type: string) {
  if (type == 'menu') {
    form.value.menuCheckStrictly = value
  }
}

/** 所有菜单节点数据 */
function getMenuAllCheckedKeys(): number[] {
  // 目前被选中的菜单节点
  const checkedKeys = (menuRef.value?.getCheckedKeys() ?? []).map(Number)
  // 半选中的菜单节点
  const halfCheckedKeys = (menuRef.value?.getHalfCheckedKeys() ?? []).map(Number)
  // L3: 使用 spread 替代 unshift.apply 老式写法
  checkedKeys.unshift(...halfCheckedKeys)
  return checkedKeys
}

/** 提交按钮 */
function submitForm() {
  // b259：占闸挪到 validate 之前（回调里才置位 = 假闸，连点会双投新增角色）
  if (submitLoading.value) return
  submitLoading.value = true
  roleRefRef.value?.validate((valid: boolean) => {
    if (!valid) {
      submitLoading.value = false
      return
    }
    if (valid) {
      // 纵深防御（b133）：即便某个入口在树未就绪时把对话框打开了，也不许把空树写进数据库
      if (!menuTreeLoaded.value) {
        modal.msgError(t('role.tip.treeNotLoaded'))
        submitLoading.value = false
        return
      }
      if (form.value.roleId != undefined) {
        form.value.menuIds = getMenuAllCheckedKeys()
        updateRole(form.value)
          .then(() => {
            modal.msgSuccess(t('common.editSuccess'))
            open.value = false
            getList()
          })
          .catch(() => {})
          .finally(() => {
            submitLoading.value = false
          })
      } else {
        form.value.menuIds = getMenuAllCheckedKeys()
        addRole(form.value)
          .then(() => {
            modal.msgSuccess(t('common.addSuccess'))
            open.value = false
            getList()
          })
          .catch(() => {})
          .finally(() => {
            submitLoading.value = false
          })
      }
    }
  })
}

/** 取消按钮（b478：必须走脏表单确认） */
function cancel() {
  // 病根：本页自写的 cancel 遮蔽了 useCrudTable 的同名实现（那份会先 `confirmLeave`），
  // 且未解构组合子的 cancel ⇒ 点"取消"直接把 open=false + reset()，改了角色名/菜单授权
  // 后一路无提示丢弃。反讽的是 × / ESC / 遮罩走 `:before-close="beforeDialogClose"`
  // （有确认）——同一件事两个入口两种严格度，用户学到的是"取消是安全的"。
  // 这里保留函数名（模板已绑定），内部改为委托给组合子：确认通过才关框 + reset。
  void cancelConfirmed()
}

/** 分配数据权限操作 */
async function handleDataScope(row: SysRole) {
  // b187：与 handleUpdate 共用 detailGuard（两弹窗共用 form、互斥打开）——换身份作废在飞
  // 详情，落地的 form/开框/部门勾选处判票，防止把 A 的数据范围写到 B 角色（越权/漏权）。
  detailGuard.invalidate()
  const ticket = detailGuard.begin()
  reset()
  // 两路都拿到才开对话框（b133）：部门树失败时若照开，屏幕上是一棵空树，
  // 点确定就会把该角色的 deptIds 覆盖成空——读失败变成了写破坏。
  try {
    const [roleRes, treeRes] = await Promise.all([getRole(row.roleId!), getDeptTree(row.roleId!)])
    if (!detailGuard.isCurrent(ticket)) return
    if (!treeRes) return
    // b611：旧票的部门树不得覆盖当前数据权限弹窗的 deptOptions。
    deptOptions.value = pendingDeptOptions
    deptTreeLoaded.value = true
    // b372：同 handleUpdate——空负载不得写进 form，否则后续 reset 必崩
    const role = roleRes.data
    if (!role) {
      modal.msgError(t('common.loadDetailFailed'))
      return
    }
    form.value = role
    title.value = t('role.form.deptTree')
    openDataScope.value = true
    await nextTick()
    if (!detailGuard.isCurrent(ticket)) return
    dataScopeRef.value?.setCheckedKeys(treeRes.checkedKeys)
  } catch {
    // 角色详情请求失败：拦截器已提示，不打开对话框（拒绝不得逸出事件处理器）
  }
}

// ===== M3 字段级权限：角色字段授权矩阵 =====
// 首期 tableKey 固定 sys_user；结构上保留 tableKey 参数，后续多表只需加切换 UI
const FIELD_PERM_TABLE_KEY = 'sys_user'
const fieldPermTableKey = FIELD_PERM_TABLE_KEY
/** 矩阵对话框可见性 */
const openFieldPerm = ref<boolean>(false)
/** 矩阵加载态 */
const fieldPermLoading = ref<boolean>(false)
/**
 * 保存按钮的在途态：**只有 `fieldPermRunning` 这一份**（b157 项 8 收口）。
 *
 * 页面再自持一个 ref 就必须靠 `try { await api() } finally { flag = false }` 复位，而那正是
 * `asyncApiRejection.guard` 判红的形状——没有 catch 的 `try/finally` 在失败时让拒绝逸出，
 * 结局是「点了确定，对话框没了、什么都没保存」。守卫的 `finally` 本来就无条件摘键，这里只消费它。
 */
const { runningIds: fieldPermRunning, guarded: guardFieldPermSave } = useRowActionGuard<number>()
const fieldPermSaving = computed<boolean>(() => fieldPermRunning.value.length > 0)
/** 当前操作的目标角色（矩阵标题 + 保存参数） */
const fieldPermRole = ref<SysRole | undefined>(undefined)
/** 勾选状态映射（fieldKey → 是否勾选隐藏），来自后端 hidden 态初始化 */
const fieldPermChecked = ref<Record<string, boolean>>({})
/** 白名单字段定义（fieldKey + 中文名 i18n key），首期固定 sys_user */
const fieldPermFields = computed<FieldPermFieldDef[]>(() => FIELD_PERM_TABLES[fieldPermTableKey] ?? [])

// 关闭语义（b135）：矩阵勾选改了一半按 Esc / 点遮罩 / 点 × 原先会静默丢弃
const {
  snapshot: snapshotFieldPerm,
  beforeClose: beforeFieldPermClose,
  cancel: cancelFieldPerm
} = useDialogDirtyGuard(openFieldPerm, () => fieldPermChecked.value)

/**
 * 字段权限矩阵的取数守卫：连点两行的「字段权限」时，只让最后一次打开的结局生效。
 *
 * 三个落地处（数据 / 关闭对话框 / 关 loading）都判票，缺一个都会留下错的那一半：
 * 只判数据 ⇒ 旧请求把新矩阵的 loading 关掉、并把**另一个角色**的隐藏态当基准快照下来
 * （b119：先发的响应后到，屏幕上是 A 的勾选而标题写着 B，点保存即写错角色）。
 */
const fieldPermGuard = createLatestGuard()

/**
 * b187：「修改」与「分配数据权限」两枚弹窗共用同一个 `form`，且 `open/openDataScope`
 * 都排在异步取数之后——取数期间遮罩未起、表格行仍可点。连点两行时先发的响应后到会把
 * A 角色（含 roleId）连同它的菜单/部门勾选写进表单，而保存用的正是 `form.roleId`
 * ⇒ 一次操作同时污染两个角色（写侧事故，不是显示错位）。二者互斥打开、共用一条时间线，
 * 因此共用一枚 detailGuard；与字段权限矩阵（fieldPermGuard）是独立时间线，各持一枚。
 */
const detailGuard = createLatestGuard()

/** 打开字段权限矩阵：加载该角色当前隐藏态（开关未开启时接口报业务错误，由全局拦截器提示） */
function handleFieldPerm(row: SysRole) {
  const ticket = fieldPermGuard.begin()
  fieldPermRole.value = row
  fieldPermChecked.value = {}
  openFieldPerm.value = true
  fieldPermLoading.value = true
  getFieldPerm(row.roleId!, fieldPermTableKey)
    .then((res) => {
      if (!fieldPermGuard.isCurrent(ticket)) return
      fieldPermChecked.value = toCheckedMap(res.data?.fields)
      // 后端隐藏态是"打开时用户看到的值"的基准：不回填基准的话，载入完成即被判成脏
      snapshotFieldPerm()
    })
    .catch(() => {
      // 失败（含"字段级权限未启用"）时关闭对话框，避免在空矩阵上误保存；错误提示由拦截器完成。
      // 判票：更晚一次打开正在等它自己的结果时，不得替它关对话框（旧失败会弹掉新矩阵）。
      if (!fieldPermGuard.isCurrent(ticket)) return
      openFieldPerm.value = false
    })
    .finally(() => {
      if (fieldPermGuard.isCurrent(ticket)) fieldPermLoading.value = false
    })
}

/** 矩阵勾选变更（el-checkbox change 事件转发；勾选 = 隐藏） */
function handleFieldPermCheck(fieldKey: string, val: unknown) {
  fieldPermChecked.value[fieldKey] = val === true
}

/**
 * 保存字段权限：全量覆盖，二次确认影响范围（该角色所有用户的列表可见性）
 *
 * 同步互斥走 useRowActionGuard 单一实现（b157 项 8）：改造前 `fieldPermSaving.value = true`
 * 排在 `modal\n  .confirm(...)` 的 `.then` 里 ⇒ 确认框在途那几秒按钮既不 loading 也没闸，
 * 连点两次弹两个框。这一族是**全量覆盖**写（`hiddenFields` 整组替换），两次提交的载荷
 * 来自同一张矩阵所以结果看着"一样"，但第二次会把第一次刚生效的配置再写一遍并再刷一次
 * 服务端字段权限缓存 —— 而界面上只有一句"保存成功"。失败仍然保持对话框打开可重试。
 */
function submitFieldPerm() {
  const roleId = fieldPermRole.value?.roleId
  if (roleId == undefined) return
  const hiddenFields = buildHiddenFields(
    fieldPermFields.value.map((f: FieldPermFieldDef) => f.fieldKey),
    fieldPermChecked.value
  )
  void guardFieldPermSave(
    roleId,
    () => modal.confirm(t('role.fieldPerm.confirmSave')),
    async () => {
      // 保存失败由全局拦截器提示，对话框保持打开可重试（b133：失败态不得静默关窗）；
      // 在途标志由守卫的 runningIds 派生，失败时守卫的 finally 照样摘键，无需页面复位。
      await saveFieldPerm(roleId, fieldPermTableKey, { hiddenFields })
      modal.msgSuccess(t('role.fieldPerm.saveSuccess'))
      openFieldPerm.value = false
    }
  )
}

// b638：角色异步导入（覆盖更新需 system:role:edit，无权限时弹窗禁用该选项）
const canEditRole = computed(() => checkPermi(['system:role:edit']))
const asyncImportDialogRef = useTemplateRef('asyncImportDialogRef')
function handleAsyncImport() {
  asyncImportDialogRef.value?.open()
}

getList()
</script>

<template>
  <div class="app-container">
    <Transition name="expand-fade">
      <el-form :model="queryParams" ref="queryRef" :inline="true" v-show="showSearch">
        <el-form-item :label="t('dept.search.deptName')" prop="deptName">
          <el-input
            v-model="queryParams.deptName"
            :aria-label="t('dept.search.deptName')"
            :placeholder="t('dept.search.phDeptName')"
            clearable
            class="w-[200px]"
            @keyup.enter="handleQuery"
          />
        </el-form-item>
        <el-form-item :label="t('dept.search.status')" prop="status">
          <el-select
            :aria-label="t('dept.search.status')"
            v-model="queryParams.status"
            :placeholder="t('dept.search.status')"
            clearable
            class="w-[200px]"
          >
            <el-option v-for="dict in sys_normal_disable" :key="dict.value" :label="dict.label" :value="dict.value" />
          </el-select>
        </el-form-item>
        <el-form-item>
          <el-button type="primary" icon="Search" @click="handleQuery">{{ t('common.search') }}</el-button>
          <el-button icon="Refresh" @click="resetQuery">{{ t('common.reset') }}</el-button>
        </el-form-item>
      </el-form>
    </Transition>

    <el-row :gutter="10" class="mb8">
      <el-col :span="1.5">
        <el-button type="primary" plain icon="Plus" @click="handleAdd" v-hasPermi="['system:dept:add']">
          {{ t('common.add') }}
        </el-button>
      </el-col>
      <el-col :span="1.5">
        <!-- b638：部门异步导入入口（路径定位、拓扑建树、任务中心失败行报告） -->
        <el-button type="primary" plain icon="UploadFilled" @click="handleAsyncImport" v-hasPermi="['system:dept:add']">
          {{ t('common.asyncImport') }}
        </el-button>
      </el-col>
      <el-col :span="1.5">
        <el-button
          type="warning"
          plain
          icon="Check"
          :loading="sortLoading"
          @click="handleSaveSort"
          v-hasPermi="['system:dept:edit']"
        >
          {{ t('common.save') }}{{ t('dept.column.order') }}
        </el-button>
      </el-col>
      <el-col :span="1.5">
        <el-button type="info" plain icon="Sort" @click="toggleExpandAll">
          {{ t('common.expand') }}/{{ t('common.collapse') }}
        </el-button>
      </el-col>
      <right-toolbar v-model:showSearch="showSearch" @queryTable="getList"></right-toolbar>
    </el-row>

    <el-table
      v-if="refreshTable"
      v-loading="loading"
      :data="dataList"
      row-key="deptId"
      :default-expand-all="isExpandAll"
      :tree-props="{ children: 'children', hasChildren: 'hasChildren' }"
    >
      <el-table-column prop="deptName" :label="t('dept.column.name')" width="260"></el-table-column>
      <el-table-column prop="orderNum" :label="t('dept.column.order')" width="120">
        <template #default="scope">
          <el-input-number
            :aria-label="`${scope.row.deptName} ${t('dept.column.order')}`"
            v-model="scope.row.orderNum"
            controls-position="right"
            :min="0"
            :max="999"
            class="w-[88px]"
          />
        </template>
      </el-table-column>
      <el-table-column prop="status" :label="t('common.column.status')" width="100">
        <template #default="scope">
          <dict-tag :options="sys_normal_disable" :value="scope.row.status" />
        </template>
      </el-table-column>
      <el-table-column :label="t('common.column.createTime')" align="center" prop="createTime" width="200">
        <template #default="scope">
          <span>{{ parseTime(scope.row.createTime) }}</span>
        </template>
      </el-table-column>
      <el-table-column :label="t('common.column.operation')" align="center" class-name="small-padding fixed-width">
        <template #default="scope">
          <el-button link type="primary" icon="Edit" @click="handleUpdate(scope.row)" v-hasPermi="['system:dept:edit']">
            {{ t('common.edit') }}
          </el-button>
          <el-button link type="primary" icon="Plus" @click="handleAdd(scope.row)" v-hasPermi="['system:dept:add']">
            {{ t('common.add') }}
          </el-button>
          <el-button
            v-if="scope.row.parentId !== 0"
            link
            type="primary"
            icon="Delete"
            @click="handleDelete(scope.row)"
            v-hasPermi="['system:dept:remove']"
          >
            {{ t('common.delete') }}
          </el-button>
        </template>
      </el-table-column>
      <template #empty>
        <list-empty :load-error="loadError" @retry="retryLoad" />
      </template>
    </el-table>

    <!-- 添加或修改部门对话框 -->
    <el-dialog
      :title="title"
      v-model="open"
      width="min(90%, 600px)"
      append-to-body
      destroy-on-close
      :close-on-click-modal="false"
      :before-close="beforeDialogClose"
    >
      <el-form ref="deptRef" :model="form" :rules="rules" label-width="80px">
        <el-row>
          <Transition name="expand-fade">
            <el-col :span="24" v-if="form.parentId !== 0">
              <el-form-item :label="t('dept.form.parentDept')" prop="parentId">
                <el-tree-select
                  v-model="form.parentId"
                  :data="deptOptions"
                  :props="{ label: 'deptName', children: 'children' }"
                  value-key="deptId"
                  :placeholder="t('dept.form.parentDept')"
                  check-strictly
                />
              </el-form-item>
            </el-col>
          </Transition>
          <el-col :span="12">
            <el-form-item :label="t('dept.form.deptName')" prop="deptName">
              <el-input
                v-model.trim="form.deptName"
                :placeholder="t('dept.search.phDeptName')"
                :maxlength="30"
                show-word-limit
              />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item :label="t('dept.form.order')" prop="orderNum">
              <el-input-number v-model="form.orderNum" controls-position="right" :min="0" :max="999" />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item :label="t('dept.form.leader')" prop="leader">
              <el-input v-model="form.leader" :placeholder="t('dept.form.leader')" maxlength="20" />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item :label="t('dept.form.phone')" prop="phone">
              <el-input v-model="form.phone" :placeholder="t('dept.form.phone')" maxlength="11" />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item :label="t('dept.form.email')" prop="email">
              <el-input v-model="form.email" :placeholder="t('dept.form.email')" maxlength="50" />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item :label="t('dept.form.status')">
              <el-radio-group :model-value="form.status" @update:model-value="setStatus">
                <el-radio v-for="dict in sys_normal_disable" :key="dict.value" :value="dict.value">
                  {{ dict.label }}
                </el-radio>
              </el-radio-group>
            </el-form-item>
          </el-col>
        </el-row>
      </el-form>
      <template #footer>
        <div class="dialog-footer">
          <el-button type="primary" :loading="submitLoading" @click="submitForm">{{ t('common.confirm') }}</el-button>
          <el-button @click="cancel">{{ t('common.cancel') }}</el-button>
        </div>
      </template>
    </el-dialog>

    <!-- b638：部门异步导入对话框（无编辑权限时禁止覆盖更新，只能新增） -->
    <async-import-dialog
      ref="asyncImportDialogRef"
      module="dept"
      template-file-name="dept_import_template"
      :allow-update="canEditDept"
    />
  </div>
</template>

<script setup lang="ts" name="Dept">
import type { FormInstance } from 'element-plus'
import { useMobileFilter } from '@/composables/useMobileFilter'
import { createLatestGuard } from '@/composables/latestRequest'
import { resetQueryDefaults, useCrudTable, type CrudPageQuery } from '@/composables/useCrudTable'
import {
  listDept,
  getDept,
  delDept,
  addDept,
  updateDept,
  updateDeptSort,
  listDeptExcludeChild
} from '@/api/system/dept'
import { refreshDeptTreeSelect } from '@/api/system/user'
import type { SysDept, DeptQueryParams } from '@/types/api/system/dept'
import modal from '@/plugins/modal'
import { handleTree } from '@/utils/stepby'
import { useTreeTableSort } from '@/composables/useTreeTableSort'
import { useRowActionGuard } from '@/composables/useRowActionGuard'
import { writeRefWithin } from '@/utils/epModel'
import { FIELD_LIMITS } from '@/utils/fieldLimits'
import AsyncImportDialog from '@/components/AsyncImportDialog/index.vue'
import { checkPermi } from '@/utils/permission'

const { t } = useI18n()
const deptRefRef = useTemplateRef<FormInstance>('deptRef')
const queryRefRef = useTemplateRef<FormInstance>('queryRef')
const { sys_normal_disable } = useDict('sys_normal_disable')

const deptOptions = ref<SysDept[]>([])

// 树形页查询参数（无分页语义，分页键只是 useCrudTable 的形状要求，后端 listDept 忽略）：
// 分页键取自组合子导出的 `CrudPageQuery`，不再手写一份 `{pageNum?: number; pageSize?: number}`——
// 那份手抄与组合子的契约是同一件事的两把尺，组合子改键名时它不会跟着变（AGENTS ㉘）。
type DeptCrudQueryParams = DeptQueryParams & CrudPageQuery

const data = reactive({
  form: {} as SysDept,
  queryParams: {
    deptName: undefined,
    status: undefined
  } as DeptCrudQueryParams,
  rules: {
    parentId: [{ required: true, message: () => t('dept.validate.parentDeptRequired'), trigger: 'blur' }],
    // b217 A1：后端 dept_name garde 2..30，前端此前只 required（1 字放行→后端 400）
    deptName: [
      { required: true, message: () => t('dept.validate.deptNameRequired'), trigger: 'blur' },
      {
        min: FIELD_LIMITS.deptName.min,
        max: FIELD_LIMITS.deptName.max,
        message: () =>
          t('user.validate.lengthRange', {
            field: t('dept.form.deptName'),
            min: FIELD_LIMITS.deptName.min,
            max: FIELD_LIMITS.deptName.max
          }),
        trigger: 'blur'
      }
    ],
    orderNum: [{ required: true, message: () => t('dept.validate.orderNumRequired'), trigger: 'blur' }],
    email: [{ type: 'email', message: () => t('dept.validate.emailFormat'), trigger: ['blur', 'change'] }],
    // b179：字符类里写 [3|4|…] 的 `|` 是字面竖线，会放行 1|123456789；改为区间 [3-9]。
    phone: [{ pattern: /^1[3-9]\d{9}$/, message: () => t('dept.validate.phoneFormat'), trigger: 'blur' }]
  }
})

const { queryParams, form, rules } = toRefs(data)

// EP radio-group 写回是宽联合，本字段是 '0'/'1'：越界值丢弃
const setStatus = writeRefWithin(form, 'status', ['0', '1'] as const)

const {
  dataList,
  open,
  loading,
  submitLoading,
  showSearch,
  title,
  getList,
  loadError,
  retryLoad,
  beforeDialogClose,
  cancel,
  handleAdd: crudHandleAdd,
  handleUpdate: crudHandleUpdate,
  submitForm
} = useCrudTable<SysDept, DeptCrudQueryParams>({
  // 树形接口无分页：包装为 { rows, total: 0 }，并在每次拉取后记录原始排序基准
  listApi: (params) =>
    listDept(params).then((response) => {
      const tree = handleTree(response.data ?? [], 'deptId')
      recordOriginalOrders(tree)
      return { rows: tree, total: 0 }
    }),
  getApi: (id) => getDept(id as number),
  addApi: addDept,
  updateApi: updateDept,
  deleteApi: delDept,
  idField: 'deptId',
  defaultForm: () => ({
    deptId: undefined,
    parentId: 0,
    deptName: undefined,
    orderNum: 0,
    leader: undefined,
    phone: undefined,
    email: undefined,
    status: '0'
  }),
  titleKey: 'dept.title',
  deleteTipKey: 'dept.tip.confirmDelete',
  queryParams,
  form,
  formRef: deptRefRef,
  queryRef: queryRefRef,
  // V-1 修复: 部门变更后失效下拉树缓存，确保用户管理/角色管理等页面拿到最新部门树
  onAfterSubmit: () => refreshDeptTreeSelect()
})

const { isExpandAll, refreshTable, toggleExpandAll, recordOriginalOrders, sortLoading, handleSaveSort } =
  useTreeTableSort<SysDept>({
    listRef: dataList,
    idField: 'deptId',
    sortApi: (p) => updateDeptSort({ deptIds: p.ids, orderNums: p.orderNums }),
    noSortChangeKey: 'dept.tip.noSortChange',
    sortSavedKey: 'dept.tip.sortSaved',
    defaultExpand: true
  })

// G-15a：移动端筛选收纳（<768 默认收起，断点跨越联动；桌面行为不变）
const { isMobile: isMobileFilter } = useMobileFilter(showSearch)
void isMobileFilter

// b195：详情身份守卫（与 menu b188 同构）。dept 走 useCrudTable 的 crudHandleUpdate，
// 但其内部 detailGuard.begin() 被本页的 `await loadDeptOptions(...)` 推迟到树加载完成之后，
// 取票顺序变成"树到达顺序"而非"点击顺序"：先点 A（树慢）再点 B（树快）时，B 先取票，
// 随后 A 的树返回再取票并作废 B ⇒ 最终表单写入 A 的部门（含 deptId），保存即改错对象。
// 修法：页面级在第一个 await **之前**同步取票，await 后只在仍是最新一票时才打开表单；
// 树只作下拉选项，不参与"看的是哪条详情"的身份判定。
// 保留 menu 同构的 `loadDeptOptions(): Promise<boolean>` 形状——b134（上级树失败不得开表单）
// 与 b133（catch 清空授权数据必须 return false 由调用方闸住）两把静态锁都按该形状取判据，
// 内联 `.then/.catch` 会让它们恒绿（形状不在刀口上），因此不得为竞态改写这条公共形状。
const detailGuard = createLatestGuard()

/**
 * 加载部门树下拉选项（返回是否加载成功：失败时不得打开表单，b134/b133）。
 *
 * b195：不在本函数里写 `deptOptions`——树的落地属于"看的是哪条详情"的身份判定，
 * 必须等调用方的 detailGuard 判票之后再写，否则先点 A（树慢）后点 B（树快）时，
 * A 的旧树迟到会覆盖 B 弹窗里的下拉选项。树暂存 `pendingTree`，由调用方在判票块内落地。
 */
let pendingTree: SysDept[] = []
function loadDeptOptions(excludeId?: number): Promise<boolean> {
  const req = excludeId ? listDeptExcludeChild(excludeId) : listDept()
  return req
    .then((response) => {
      pendingTree = handleTree(response.data ?? [], 'deptId')
      return true
    })
    .catch(() => false)
}

/** 搜索按钮操作（树形无分页，直接刷新） */
function handleQuery() {
  getList()
}

/** 重置按钮操作 */
function resetQuery() {
  queryRefRef.value?.resetFields()
  // 批六十四修复（F137⑤ 实证）：EP form-item initialValue 被「URL 同步 + fullPath 重挂载」
  // 污染为搜索值，resetFields 只会“重置回搜索值”——必须显式恢复页面定义的干净默认快照
  resetQueryDefaults(queryParams)
  handleQuery()
}

/** 新增按钮操作（可指定父部门） */
async function handleAdd(row?: SysDept) {
  // b195：取票在第一个 await 之前同步完成（点击序），树只填下拉、落地判票；
  // 保留 b134 的 `if (!(await loadDeptOptions()))` 闸住"树失败不开表单"。
  detailGuard.invalidate()
  const ticket = detailGuard.begin()
  if (!(await loadDeptOptions())) {
    if (!detailGuard.isCurrent(ticket)) return
    modal.msgError(t('dept.tip.parentTreeLoadFailed'))
    return
  }
  if (!detailGuard.isCurrent(ticket)) return
  deptOptions.value = pendingTree
  crudHandleAdd()
  if (row !== undefined) {
    form.value.parentId = row.deptId
  }
}

/** 修改按钮操作（编辑时下拉排除自身子树） */
async function handleUpdate(row: SysDept) {
  // b188/b195：取票必须在第一个 await 之前——票序=点击序，旧树迟到不覆盖新票。
  detailGuard.invalidate()
  const ticket = detailGuard.begin()
  if (!(await loadDeptOptions(row.deptId!))) {
    if (!detailGuard.isCurrent(ticket)) return
    modal.msgError(t('dept.tip.parentTreeLoadFailed'))
    return
  }
  if (!detailGuard.isCurrent(ticket)) return
  deptOptions.value = pendingTree
  crudHandleUpdate(row)
}

/**
 * 删除按钮操作：保留页面级实现——确认文案按部门名（{name}）而非 ids 插值，
 * 且树形页无批量删除；删除后失效部门下拉树缓存（V-1）
 *
 * 同步互斥走 useRowActionGuard 单一实现（b157 项 8）：改造前 `modal\n  .confirm(...)`
 * 之后才 `delDept`，确认框在途时页面没有任何在途标志 ⇒ 连点两次弹两个框、各删一遍，
 * 第二次落在服务端 4xx/404（用户在一件已经成功的删除后面看到一条错误），
 * 而且 `refreshDeptTreeSelect()` 会被白跑两次。
 */
const { guarded: guardDeptDelete } = useRowActionGuard<string>()

function handleDelete(row: SysDept) {
  void guardDeptDelete(
    `del:${row.deptId}`,
    () => modal.confirm(t('dept.tip.confirmDelete', { name: row.deptName })),
    async () => {
      await delDept(row.deptId!)
      getList()
      modal.msgSuccess(t('common.deleteSuccess'))
      // V-1 修复: 部门删除后失效下拉树缓存
      refreshDeptTreeSelect()
    }
  )
}

/** recordOriginalOrders / toggleExpandAll / handleSaveSort 由 useTreeTableSort 提供 */

// b638：部门异步导入（覆盖更新需 system:dept:edit，无权限时弹窗禁用该选项）
const canEditDept = computed(() => checkPermi(['system:dept:edit']))
const asyncImportDialogRef = useTemplateRef('asyncImportDialogRef')
function handleAsyncImport() {
  asyncImportDialogRef.value?.open()
}

getList()
</script>

<style scoped>
:deep(.el-table__row) {
  transition: background-color 0.2s ease;
}
</style>

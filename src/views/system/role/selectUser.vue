<template>
  <!-- 授权用户 -->
  <el-dialog
    :title="t('role.selectUser.title')"
    v-model="visible"
    :before-close="beforeClose"
    width="min(80%, 800px)"
    top="5vh"
    append-to-body
    destroy-on-close
  >
    <el-form :model="queryParams" ref="queryRef" :inline="true">
      <el-form-item :label="t('user.search.username')" prop="userName">
        <el-input
          v-model="queryParams.userName"
          :placeholder="t('user.search.phUsername')"
          :maxlength="30"
          clearable
          class="w-[180px]"
          @keyup.enter="handleQuery"
          :aria-label="t('user.search.phUsername')"
        />
      </el-form-item>
      <el-form-item :label="t('user.search.phone')" prop="phonenumber">
        <el-input
          v-model="queryParams.phonenumber"
          :placeholder="t('user.search.phPhone')"
          :maxlength="11"
          clearable
          class="w-[180px]"
          @keyup.enter="handleQuery"
          :aria-label="t('user.search.phPhone')"
        />
      </el-form-item>
      <el-form-item>
        <el-button type="primary" icon="Search" @click="handleQuery">{{ t('common.search') }}</el-button>
        <el-button icon="Refresh" @click="resetQuery">{{ t('common.reset') }}</el-button>
      </el-form-item>
    </el-form>
    <el-row>
      <el-table
        v-loading="loading"
        @row-click="clickRow"
        ref="refTable"
        :data="userList"
        :row-key="(row: SysUser) => String(row.userId)"
        :default-sort="sortArrow"
        @selection-change="handleSelectionChange"
        @sort-change="handleSortChange"
        height="260px"
      >
        <!-- b309：跨页保留勾选。此前翻页/搜索后选中集被清空，而「确定」只提交当前页的勾选 ⇒
           用户在第 1 页勾了 3 人、翻页再勾 1 人，实际只授权 1 人且提示"成功"（静默少授权）。 -->
        <el-table-column type="selection" width="55" :reserve-selection="true"></el-table-column>
        <!-- b604：与 authUser.vue 同用 AUTH_USER_SORTABLE_COLUMNS 白名单；email 不可排、不露出入口。 -->
        <el-table-column
          :label="t('user.column.username')"
          prop="userName"
          show-overflow-tooltip
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        />
        <el-table-column
          :label="t('user.column.nickName')"
          prop="nickName"
          show-overflow-tooltip
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        />
        <el-table-column :label="t('user.form.email')" prop="email" show-overflow-tooltip />
        <el-table-column
          :label="t('user.column.phone')"
          prop="phonenumber"
          show-overflow-tooltip
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        />
        <el-table-column
          :label="t('user.column.status')"
          align="center"
          prop="status"
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        >
          <template #default="scope">
            <dict-tag :options="sys_normal_disable" :value="scope.row.status" />
          </template>
        </el-table-column>
        <el-table-column
          :label="t('user.column.createTime')"
          align="center"
          prop="createTime"
          width="180"
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        >
          <template #default="scope">
            <span>{{ parseTime(scope.row.createTime) }}</span>
          </template>
        </el-table-column>
        <template #empty>
          <list-empty :load-error="loadError" @retry="getList" />
        </template>
      </el-table>
      <pagination
        v-show="total > 0"
        :total="total"
        v-model:page="queryParams.pageNum"
        v-model:limit="queryParams.pageSize"
        @pagination="getList"
      />
    </el-row>
    <template #footer>
      <div class="dialog-footer">
        <el-button type="primary" :loading="submitLoading" @click="handleSelectUser">
          {{ t('common.confirm') }}
        </el-button>
        <el-button @click="cancel">{{ t('common.cancel') }}</el-button>
      </div>
    </template>
  </el-dialog>
</template>

<script setup lang="ts" name="SelectUser">
import type { FormInstance } from 'element-plus'
import { authUserSelectAll, unallocatedUserList } from '@/api/system/role'
import { createLatestGuard } from '@/composables/latestRequest'
import { pageAfterEmptyResult } from '@/composables/useCrudTable'
import { useDialogDirtyGuard } from '@/composables/useDialogDirtyGuard'
import { useSortArrow } from '@/composables/useSortArrow'
import type { SysUser, UserQueryParams } from '@/types/api/system/user'
import modal from '@/plugins/modal'
import { applySortChange } from '@/utils/sortDirection'

const props = defineProps({
  roleId: {
    type: [Number, String]
  }
})

const queryRefRef = useTemplateRef<FormInstance>('queryRef')
const refTableRef = useTemplateRef('refTable')
/** 与 refTableRef 同一个实例；b135/b309 的语义名（打开时清空选中集） */
const userTableRef = refTableRef
const { t } = useI18n()
const { sys_normal_disable } = useDict('sys_normal_disable')

const userList = shallowRef<SysUser[]>([])
const visible = ref<boolean>(false)
const total = ref<number>(0)
const userIds = ref<number[]>([])
// 关闭语义（b135）：勾选用户后按 Esc / 点遮罩 / 点 × 原先会静默丢弃选择，用户得重新搜索再勾一遍
const { beforeClose, cancel } = useDialogDirtyGuard(visible, () => ({ ids: userIds.value }))
const loading = ref<boolean>(false)
/** 列表请求守卫：连点搜索/翻页时只让最后一次请求的结局生效（b119） */
const listGuard = createLatestGuard()
const submitLoading = ref<boolean>(false)
// 列表加载失败标记：失败置真（空态显示"加载失败 + 重试"），成功置假
const loadError = ref<boolean>(false)

const queryParams = reactive<UserQueryParams>({
  pageNum: 1,
  pageSize: 10,
  roleId: undefined,
  userName: undefined,
  phonenumber: undefined,
  orderByColumn: undefined,
  isAsc: undefined
})
const sortArrow = useSortArrow(queryParams)

// 显示弹框
function show() {
  // b358：筛选条件与页码必须随每次打开归零。旧实现只重置了 roleId 与选中集，
  // `userName` / `phonenumber` / `pageNum` 会从上次使用残留下来 —— 换一个角色再点
  // 「添加用户」，列表已被上一个角色的搜索词过滤过（用户看到"这个角色没人可选"），
  // 而页码停在第 N 页时，新角色未分配用户不足一页就落到空页（要等 pageAfterEmptyResult
  // 回跳一次才看见数据，中间闪一屏空态）。筛选框与列表显示的是同一份 queryParams，
  // 所以清参数同时就把输入框清了。
  queryParams.pageNum = 1
  queryParams.userName = undefined
  queryParams.phonenumber = undefined
  // b604：排序随开窗归零，避免上一次按某列排序的方向被带入另一个角色的候选列表
  queryParams.orderByColumn = undefined
  queryParams.isAsc = undefined
  userTableRef.value?.clearSort()
  // `roleId` 形参声明成 `[Number, String]`（父组件给数字、深链可能给字符串），而后端要的是数字。
  // 在写进查询参数这一层归一，避免把 `'12'` 塞进类型标注为 number 的字段（本轮 vue-tsc 报出）。
  queryParams.roleId = props.roleId === undefined || props.roleId === '' ? undefined : Number(props.roleId)
  // b135：选中集必须随每次打开归零——否则上一次没提交的勾选会被带到另一个角色的
  // "确定"里（页面上一个勾都没有，却给新角色授了上一次选的人）。
  // b309：开了 reserve-selection 之后**表格内部状态**也会跨页/跨次保留，
  // 只清 userIds 不够（表格仍把上次的行当选中，刷新后会再发一次 selection-change 把它们塞回来），
  // 必须同时 clearSelection —— 那才是"选中集"的真实来源。
  userTableRef.value?.clearSelection()
  userIds.value = []
  getList()
  visible.value = true
}

/**选择行 */
function clickRow(row: SysUser) {
  refTableRef.value?.toggleRowSelection(row)
}

// 多选框选中数据
function handleSelectionChange(selection: SysUser[]) {
  userIds.value = selection.map((item) => item.userId!)
}

// 查询表数据
function getList() {
  const ticket = listGuard.begin()
  loading.value = true
  unallocatedUserList(queryParams)
    .then((res) => {
      if (!listGuard.isCurrent(ticket)) return
      const nextPage = pageAfterEmptyResult(queryParams.pageNum, res.rows?.length ?? 0, res.total ?? 0)
      if (nextPage !== queryParams.pageNum) {
        queryParams.pageNum = nextPage
        getList()
        return
      }
      loadError.value = false
      userList.value = res.rows
      total.value = res.total
    })
    .catch(() => {
      if (!listGuard.isCurrent(ticket)) return
      // 失败必须与"没有可分配用户"可区分（b105）
      loadError.value = true
      userList.value = []
      total.value = 0
    })
    .finally(() => {
      if (listGuard.isCurrent(ticket)) loading.value = false
    })
}

/** 搜索按钮操作 */
function handleQuery() {
  queryParams.pageNum = 1
  getList()
}

/** 排序事件（b604）：写查询参数、页码归 1 后重取 */
function handleSortChange(column: { prop?: string | null; order?: string | null }): void {
  applySortChange(queryParams, column)
  getList()
}

/** 重置按钮操作 */
function resetQuery() {
  queryRefRef.value?.resetFields()
  queryParams.orderByColumn = undefined
  queryParams.isAsc = undefined
  userTableRef.value?.clearSort()
  handleQuery()
}

const emit = defineEmits(['ok'])
/** 选择授权用户操作 */
function handleSelectUser() {
  if (submitLoading.value) return
  const roleId = queryParams.roleId
  const uIds = userIds.value.join(',')
  if (uIds === '') {
    modal.msgError(t('role.selectUser.selectUser'))
    return
  }
  submitLoading.value = true
  authUserSelectAll({ roleId: roleId!, userIds: uIds })
    .then((res) => {
      modal.msgSuccess(res.msg)
      visible.value = false
      emit('ok')
    })
    .catch(() => {})
    .finally(() => {
      submitLoading.value = false
    })
}

defineExpose({
  show
})
</script>

<style scoped>
:deep(.el-table__row) {
  transition: background-color 0.2s ease;
}
</style>

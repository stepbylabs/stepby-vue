<template>
  <div class="app-container">
    <Transition name="expand-fade">
      <el-form :model="queryParams" ref="queryRef" v-show="showSearch" :inline="true">
        <el-form-item :label="t('user.search.username')" prop="userName">
          <el-input
            v-model="queryParams.userName"
            :placeholder="t('user.search.phUsername')"
            :maxlength="30"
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
            :maxlength="11"
            clearable
            class="w-[240px]"
            @keyup.enter="handleQuery"
            :aria-label="t('user.search.phPhone')"
          />
        </el-form-item>
        <el-form-item>
          <el-button type="primary" icon="Search" @click="handleQuery">{{ t('common.search') }}</el-button>
          <el-button icon="Refresh" @click="resetQuery">{{ t('common.reset') }}</el-button>
        </el-form-item>
      </el-form>
    </Transition>

    <el-row :gutter="10" class="mb8">
      <el-col :span="1.5">
        <el-button type="primary" plain icon="Plus" @click="openSelectUser" v-hasPermi="['system:role:edit']">
          {{ t('common.add') }}
        </el-button>
      </el-col>
      <el-col :span="1.5">
        <el-button
          type="danger"
          plain
          icon="CircleClose"
          :disabled="multiple"
          @click="cancelAuthUserAll"
          v-hasPermi="['system:role:edit']"
        >
          {{ t('role.authUser.batchCancel') }}
        </el-button>
      </el-col>
      <el-col :span="1.5">
        <el-button type="warning" plain icon="Close" @click="handleClose">{{ t('common.close') }}</el-button>
      </el-col>
      <right-toolbar v-model:showSearch="showSearch" @queryTable="getList"></right-toolbar>
    </el-row>

    <el-table
      ref="userTableRef"
      v-loading="loading"
      :data="userList"
      :row-key="(row: SysUser) => String(row.userId)"
      :default-sort="sortArrow"
      @selection-change="handleSelectionChange"
      @sort-change="handleSortChange"
    >
      <template #empty>
        <list-empty :load-error="loadError" @retry="getList" />
      </template>
      <!-- b309：跨页保留勾选。此前翻页/搜索后 Element Plus 会清空选中集，
           而「批量取消授权」只提交当前页的选中项 ⇒ 用户在第 1 页勾了 3 人、翻到第 2 页
           再勾 1 人，实际只撤销 1 人，界面照常弹"取消授权成功"（静默少做事）。
           row-key 已在，跨页保留只需 reserve-selection。 -->
      <el-table-column type="selection" width="55" align="center" :reserve-selection="true" />
      <!-- b604：AUTH_USER_SORTABLE_COLUMNS 白名单含 userName/nickName/phonenumber/status/createTime；
           email 不在白名单内，刻意不露出排序入口（避免"表头可点但后端静默回退默认排序"）。 -->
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
      <el-table-column :label="t('common.column.operation')" align="center" class-name="small-padding fixed-width">
        <template #default="scope">
          <el-button
            link
            type="primary"
            icon="CircleClose"
            @click="cancelAuthUser(scope.row)"
            v-hasPermi="['system:role:edit']"
          >
            {{ t('role.authUser.cancel') }}
          </el-button>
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
    <select-user ref="selectRef" :roleId="queryParams.roleId" @ok="handleQuery" />
  </div>
</template>

<script setup lang="ts" name="AuthUser">
import type { FormInstance } from 'element-plus'
import { useMobileFilter } from '@/composables/useMobileFilter'
import { createLatestGuard } from '@/composables/latestRequest'
import { pageAfterEmptyResult } from '@/composables/useCrudTable'
import { useRowActionGuard } from '@/composables/useRowActionGuard'
import { useSortArrow } from '@/composables/useSortArrow'
import selectUser from './selectUser.vue'
import { allocatedUserList, authUserCancel, authUserCancelAll } from '@/api/system/role'
import type { SysUser, AuthUserQueryParams } from '@/types/api/system/user'
import modal from '@/plugins/modal'
import tab from '@/plugins/tab'
import { applySortChange } from '@/utils/sortDirection'
import { toPositiveInt } from '@/utils/validate'

const route = useRoute()
const queryRefRef = useTemplateRef<FormInstance>('queryRef')
const selectRefRef = useTemplateRef('selectRef')
/** 表格实例：批量取消成功后必须清空「保留的勾选」，否则已撤销的行仍留在选中集里 */
const userTableRef = useTemplateRef('userTableRef')
const { t } = useI18n()
const { sys_normal_disable } = useDict('sys_normal_disable')

const userList = shallowRef<SysUser[]>([])
const loading = ref<boolean>(true)
/** 列表请求守卫：连点搜索/翻页时只让最后一次请求的结局生效（b119） */
const listGuard = createLatestGuard()
const showSearch = ref<boolean>(true)
// G-15a：移动端筛选收纳（<768 默认收起，断点跨越联动；桌面行为不变）
const { isMobile: isMobileFilter } = useMobileFilter(showSearch)
void isMobileFilter
const multiple = ref<boolean>(true)
const total = ref<number>(0)
const userIds = ref<number[]>([])
// 列表加载失败标记：失败置真（空态显示"加载失败 + 重试"），成功置假
const loadError = ref<boolean>(false)

const queryParams = reactive<AuthUserQueryParams>({
  pageNum: 1,
  pageSize: 10,
  roleId: toPositiveInt(route.params.roleId),
  userName: undefined,
  phonenumber: undefined,
  orderByColumn: undefined,
  isAsc: undefined
})
const sortArrow = useSortArrow(queryParams)

/** 查询授权用户列表 */
function getList() {
  const ticket = listGuard.begin()
  loading.value = true
  allocatedUserList(queryParams)
    .then((response) => {
      if (!listGuard.isCurrent(ticket)) return
      const nextPage = pageAfterEmptyResult(queryParams.pageNum, response.rows?.length ?? 0, response.total ?? 0)
      if (nextPage !== queryParams.pageNum) {
        queryParams.pageNum = nextPage
        getList()
        return
      }
      loadError.value = false
      userList.value = response.rows
      total.value = response.total
    })
    .catch(() => {
      if (!listGuard.isCurrent(ticket)) return
      // 失败必须与"暂无数据"可区分（b105）：清空陈旧行 + 失败态带重试入口
      loadError.value = true
      userList.value = []
      total.value = 0
    })
    .finally(() => {
      if (listGuard.isCurrent(ticket)) loading.value = false
    })
}

/** 返回按钮 */
function handleClose() {
  const obj = { path: '/system/role' }
  tab.closeOpenPage(obj)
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

/** 多选框选中数据 */
function handleSelectionChange(selection: SysUser[]) {
  userIds.value = selection.map((item) => item.userId!)
  multiple.value = !selection.length
}

/** 打开授权用户表弹窗 */
function openSelectUser() {
  selectRefRef.value?.show()
}

/**
 * 取消授权（单条与批量）的同步互斥（b157 项 8）
 *
 * 改造前两个处理器都是 `modal\n  .confirm(...).then(() => 出网)`，确认框在途时页面没有
 * 任何在途标志 ⇒ 连点两次弹两个框、各做一遍。**这里的第二次不是"报个 4xx"那么轻**：
 * 批量取消授权走 `DELETE /system/role/authUser/deleteAll`，第一批已经撤销的映射
 * 第二批只是重复删（0 行），界面却照常弹一句"取消授权成功" —— 用户以为撤销了两次，
 * 实际第二次什么都没做，而这句话本身没错，错的是它掩盖了"第二次点击根本没有落地"。
 * 与 b127 的整批原子性同取向：被闸掉的第二次**一次请求都不发**，而不是发了再吞掉。
 */
const { guarded: guardCancelAuth } = useRowActionGuard<string>()

/** 取消授权按钮操作 */
function cancelAuthUser(row: SysUser) {
  void guardCancelAuth(
    `one:${row.userId}:${queryParams.roleId}`,
    () => modal.confirm(t('role.authUser.confirmCancelAuth', { name: row.userName })),
    async () => {
      // roleId 由页尾守卫保证（深链非法 ⇒ 列表为空 ⇒ 按钮不可达），与 row.userId! 同款收窄
      await authUserCancel({ userId: row.userId!, roleId: queryParams.roleId! })
      // 保留选择下，被撤销的行会一直留在选中集（翻页也清不掉）⇒ 成功即清
      userTableRef.value?.clearSelection()
      getList()
      modal.msgSuccess(t('role.authUser.cancelAuthSuccess'))
    }
  )
}

/** 批量取消授权按钮操作 */
function cancelAuthUserAll() {
  // 同上：页尾守卫保证非空
  const roleId = queryParams.roleId!
  const uIds = userIds.value.join(',')
  void guardCancelAuth(
    `all:${roleId}:${uIds}`,
    () => modal.confirm(t('role.authUser.confirmBatchCancel')),
    async () => {
      await authUserCancelAll({ roleId: roleId, userIds: uIds })
      userTableRef.value?.clearSelection()
      getList()
      modal.msgSuccess(t('role.authUser.cancelAuthSuccess'))
    }
  )
}

// 深链 roleId 非法（缺失/畸形/越界）时不发注定 400 的请求，表格直接落空态
if (queryParams.roleId) getList()
else loading.value = false
</script>

<style scoped>
:deep(.el-table__row) {
  transition: background-color 0.2s ease;
}
</style>

<template>
  <!-- b346：深链参数非法（缺参/非正数/旧书签被截断）时不给"空白表单"，也不给必然失败的重试。
       改造前这里什么都不做：表格空着、`form.userId` 是 undefined，"提交授权"仍可点，
       点下去发出的是 `{userId: undefined, roleIds: ''}` —— 用户得到一条与角色无关的报错，
       而空表还在暗示"这个用户没有角色"。 -->
  <div v-if="invalidParam" class="app-container">
    <el-result icon="error" :title="t('common.invalidParam')">
      <template #extra>
        <el-button type="primary" @click="close()">{{ t('common.back') }}</el-button>
      </template>
    </el-result>
  </div>
  <div v-else class="app-container">
    <h4 class="form-header h4">{{ t('userView.basicInfo') }}</h4>
    <el-form :model="form" label-width="80px">
      <el-row>
        <el-col :span="8" :offset="2">
          <el-form-item :label="t('user.form.nickName')" prop="nickName">
            <el-input v-model="form.nickName" disabled :maxlength="30" />
          </el-form-item>
        </el-col>
        <el-col :span="8" :offset="2">
          <el-form-item :label="t('user.column.username')" prop="userName">
            <el-input v-model="form.userName" disabled :maxlength="30" />
          </el-form-item>
        </el-col>
      </el-row>
    </el-form>

    <h4 class="form-header h4">{{ t('user.authRole.title') }}</h4>
    <el-table
      v-loading="loading"
      :row-key="getRowKey"
      @row-click="clickRow"
      ref="roleRef"
      @selection-change="handleSelectionChange"
      :data="pagedRoles"
    >
      <template #empty>
        <!-- 失败与"该用户还没有角色"必须可分：失败由 ListEmpty 给重试入口（b110） -->
        <list-empty :load-error="loadError" @retry="loadAuthRole" />
      </template>
      <el-table-column :label="t('common.column.sort')" width="55" type="index" align="center">
        <template #default="scope">
          <span>{{ (pageNum - 1) * pageSize + scope.$index + 1 }}</span>
        </template>
      </el-table-column>
      <el-table-column
        type="selection"
        :reserve-selection="true"
        :selectable="checkSelectable"
        width="55"
      ></el-table-column>
      <el-table-column :label="t('role.column.id')" align="center" prop="roleId" />
      <el-table-column :label="t('role.column.roleName')" align="center" prop="roleName" />
      <el-table-column :label="t('role.column.roleKey')" align="center" prop="roleKey" />
      <el-table-column :label="t('role.column.createTime')" align="center" prop="createTime" width="180">
        <template #default="scope">
          <span>{{ parseTime(scope.row.createTime) }}</span>
        </template>
      </el-table-column>
    </el-table>

    <pagination
      v-show="total > 0"
      :total="total"
      v-model:page="pageNum"
      v-model:limit="pageSize"
      @pagination="handlePageChange"
    />

    <el-form label-width="100px">
      <div class="text-center -ml-[120px] mt-[30px]">
        <!-- b346：加载失败/深链非法时 `form.userId` 为空，提交必然发出无意义请求 ⇒ 禁用 -->
        <el-button type="primary" :loading="submitLoading" :disabled="!form.userId || loadError" @click="submitForm()">
          {{ t('userAuthRole.submit') }}
        </el-button>
        <el-button @click="close()">{{ t('userAuthRole.back') }}</el-button>
      </div>
    </el-form>
  </div>
</template>

<script setup lang="ts" name="AuthRole">
import { getAuthRole, updateAuthRole } from '@/api/system/user'
import type { SysUser, SysRoleWithFlag } from '@/types/api/system/user'
import modal from '@/plugins/modal'
import tab from '@/plugins/tab'
import { clampPageToRowCount } from '@/composables/useCrudTable'
import { createLatestGuard } from '@/composables/latestRequest'
import { toPositiveInt } from '@/utils/validate'

const route = useRoute()
const roleRefRef = useTemplateRef('roleRef')
const { t } = useI18n()

const loading = ref<boolean>(false)
// b611：授权角色加载/重试单飞与判票——旧失败不得清空新成功行集，旧 nextTick 不得回填错角色勾选
const loadGuard = createLatestGuard()
// 提交在途态：既是按钮的 loading，也是双击/连点的同步闸（避免重复 updateAuthRole）
const submitLoading = ref<boolean>(false)
// 列表加载失败标记：失败置真（空态显示"加载失败 + 重试"），成功置假
const loadError = ref<boolean>(false)
/** b346：深链参数非法（缺参/非正数/旧书签截断）——与"加载失败"分开：这个分支重试必然失败 */
const invalidParam = ref<boolean>(false)
const total = ref<number>(0)
const pageNum = ref<number>(1)
const pageSize = ref<number>(10)
const roleIds = ref<number[]>([])
const roles = shallowRef<SysRoleWithFlag[]>([])

/** 当前页的角色数据（前端分页） */
const pagedRoles = computed(() =>
  roles.value.slice((pageNum.value - 1) * pageSize.value, pageNum.value * pageSize.value)
)
/**
 * b481：本地切片分页的**页码收敛**（与 `monitor/online`、`monitor/cache/CacheKeys` 同形）。
 *
 * 本页当前没有删除角色的操作，`roles` 只在 `loadAuthRole` 重取时整体替换，
 * 因此**今天**不会变短。但"不会变短"是**当前功能集**的性质、不是结构保证：
 * ① `loadAuthRole` 的 `.catch` 会把 `roles` 置空再由用户重试——若期间页码停在第 2 页，
 *    成功重取后行数变少就会越界；② 改 `pageSize`（10 → 50）时当前页可能直接越界，
 *    而 `Pagination` 组件只在 `targetPage * val > total` 时才钳回第 1 页——
 *    两者对"越界"的判据不同，本地切片必须自己收。
 * 服务端分页的 `pageAfterEmptyResult` 看不见这种越界（行数仍非 0，只是不填满当前页）。
 */
watch([roles, pageSize], () => {
  pageNum.value = clampPageToRowCount(pageNum.value, roles.value.length, pageSize.value)
})
const form = ref<SysUser>({
  nickName: undefined,
  userName: undefined,
  userId: undefined
})

/** 单击选中行数据 */
function clickRow(row: SysRoleWithFlag) {
  if (checkSelectable(row)) {
    roleRefRef.value?.toggleRowSelection(row)
  }
}

/** 多选框选中数据 */
function handleSelectionChange(selection: SysRoleWithFlag[]) {
  roleIds.value = selection.map((item) => item.roleId!)
}

/** 保存选中的数据编号 */
function getRowKey(row: SysRoleWithFlag): string {
  return String(row.roleId!)
}

// 检查角色状态
function checkSelectable(row: SysRoleWithFlag): boolean {
  return row.status === '0'
}

/** 分页变化处理（数据通过 computed 响应式更新） */
function handlePageChange() {
  // 前端分页，数据已通过 pagedRoles computed 响应式更新
}

/** 关闭按钮 */
function close() {
  const obj = { path: '/system/user' }
  tab.closeOpenPage(obj)
}

/** 提交按钮（在途期重复点击直接丢弃，不重复发请求） */
function submitForm() {
  // b346：`form.userId` 只有加载成功才有值。改造前这里用 `userId!` 的非空断言骗过 TS，
  // 加载失败 / 深链非法时点"提交"会发出 `{userId: undefined, roleIds: ''}`——
  // 前端的类型断言不能当运行时判据用。
  if (submitLoading.value || !form.value.userId) return
  const userId = form.value.userId
  const rIds = roleIds.value.join(',')
  submitLoading.value = true
  updateAuthRole({ userId: userId!, roleIds: rIds })
    .then(() => {
      modal.msgSuccess(t('userAuthRole.authSuccess'))
      close()
    })
    .catch(() => {
      // 接口错误的提示由请求拦截器统一负责；这里只保证拒绝不逸出、按钮复位
    })
    .finally(() => {
      submitLoading.value = false
    })
}

/** 查询该用户的角色授权（重试入口与首次加载共用） */
function loadAuthRole() {
  if (loading.value) return
  const userId = toPositiveInt(route.params.userId)
  if (!userId) {
    // 深链参数非法（缺失/畸形/越界）：不发注定 400 的请求，给"明确的死路"而不是空白表单
    loadGuard.invalidate()
    loading.value = false
    loadError.value = false
    invalidParam.value = true
    roles.value = []
    total.value = 0
    return
  }
  invalidParam.value = false
  const ticket = loadGuard.begin()
  loading.value = true
  loadError.value = false
  getAuthRole(userId)
    .then((response) => {
      if (!loadGuard.isCurrent(ticket)) return
      form.value = response.user
      roles.value = response.roles
      total.value = roles.value.length
      nextTick(() => {
        if (!loadGuard.isCurrent(ticket)) return
        roles.value.forEach((row: SysRoleWithFlag) => {
          if (row.flag) {
            roleRefRef.value?.toggleRowSelection(row)
          }
        })
      })
    })
    .catch(() => {
      if (!loadGuard.isCurrent(ticket)) return
      // 失败必须与"该用户没有角色"可区分：清空陈旧行 + 空态给重试
      loadError.value = true
      roles.value = []
      total.value = 0
    })
    .finally(() => {
      if (loadGuard.isCurrent(ticket)) loading.value = false
    })
}

loadAuthRole()
</script>

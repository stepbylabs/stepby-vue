<template>
  <el-dialog
    v-model="visible"
    :title="t('notice.readUsers.dialogTitle', { title: noticeTitle })"
    width="min(80%, 760px)"
    top="6vh"
    append-to-body
    @close="handleClose"
    destroy-on-close
  >
    <el-form ref="queryRef" :model="queryParams" size="small" :inline="true" class="mb-1">
      <el-form-item prop="searchValue">
        <el-input
          v-model="queryParams.searchValue"
          :placeholder="t('notice.readUsers.phSearch')"
          :maxlength="50"
          clearable
          :prefix-icon="Search"
          class="w-[220px]"
          @keyup.enter="handleQuery"
          @clear="handleQuery"
          :aria-label="t('notice.readUsers.phSearch')"
        />
      </el-form-item>
      <el-form-item>
        <el-button type="primary" icon="Search" size="small" @click="handleQuery">{{ t('common.search') }}</el-button>
        <el-button icon="Refresh" size="small" @click="resetQuery">{{ t('common.reset') }}</el-button>
      </el-form-item>
      <el-form-item class="ml-auto">
        <span class="read-stat">
          {{ t('notice.readUsers.totalReaders', { count: total }) }}
        </span>
      </el-form-item>
    </el-form>
    <el-table
      ref="userTableRef"
      v-loading="loading"
      :data="userList"
      size="small"
      stripe
      height="340px"
      :default-sort="sortArrow"
      @sort-change="handleSortChange"
    >
      <el-table-column type="index" :label="t('notice.readUsers.column.id')" width="55" align="center" />
      <el-table-column
        :label="t('notice.readUsers.column.loginName')"
        prop="userName"
        align="center"
        show-overflow-tooltip
        sortable="custom"
        :sort-orders="['descending', 'ascending']"
      />
      <el-table-column
        :label="t('notice.readUsers.column.userName')"
        prop="nickName"
        align="center"
        show-overflow-tooltip
        sortable="custom"
        :sort-orders="['descending', 'ascending']"
      />
      <el-table-column
        :label="t('notice.readUsers.column.dept')"
        prop="deptName"
        align="center"
        show-overflow-tooltip
        sortable="custom"
        :sort-orders="['descending', 'ascending']"
      />
      <el-table-column
        :label="t('notice.readUsers.column.phone')"
        prop="phonenumber"
        align="center"
        width="120"
        sortable="custom"
        :sort-orders="['descending', 'ascending']"
      />
      <el-table-column
        :label="t('notice.readUsers.column.readTime')"
        prop="readTime"
        align="center"
        width="160"
        sortable="custom"
        :sort-orders="['descending', 'ascending']"
      >
        <template #default="scope">
          <span>{{ parseTime(scope.row.readTime) }}</span>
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
      class="py-1.5"
    />
  </el-dialog>
</template>

<script setup lang="ts" name="ReadUsers">
import type { FormInstance } from 'element-plus'
import { Search } from '@element-plus/icons-vue'
import { listNoticeReadUsers } from '@/api/system/notice'
import { createLatestGuard } from '@/composables/latestRequest'
import { pageAfterEmptyResult } from '@/composables/useCrudTable'
import { useSortArrow } from '@/composables/useSortArrow'
import type { NoticeReadUser, NoticeReadUserQueryParams, SysNotice } from '@/types/api/system/notice'
import { applySortChange } from '@/utils/sortDirection'

const { t } = useI18n()
const queryRefRef = useTemplateRef<FormInstance>('queryRef')
const userTableRef = useTemplateRef('userTableRef')

const visible = ref(false)
const loading = ref(false)
/** 列表请求守卫：连续打开不同公告时只让最后一次请求的结局生效（b119） */
const listGuard = createLatestGuard()
// 列表加载失败标记：失败置真（空态显示"加载失败 + 重试"），成功置假
const loadError = ref(false)
const noticeTitle = ref('')
const total = ref(0)
const userList = ref<NoticeReadUser[]>([])

const queryParams = reactive<NoticeReadUserQueryParams>({
  pageNum: 1,
  pageSize: 10,
  noticeId: undefined,
  searchValue: undefined,
  orderByColumn: undefined,
  isAsc: undefined
})
const sortArrow = useSortArrow(queryParams)

function open(row: SysNotice) {
  queryParams.noticeId = row.noticeId
  noticeTitle.value = row.noticeTitle ?? ''
  queryParams.searchValue = undefined
  queryParams.pageNum = 1
  queryParams.orderByColumn = undefined
  queryParams.isAsc = undefined
  userTableRef.value?.clearSort()
  visible.value = true
  getList()
}

function getList() {
  const ticket = listGuard.begin()
  loading.value = true
  listNoticeReadUsers(queryParams)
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
      // 失败必须与"无人已读"可区分（b105）：清空陈旧行 + 失败态带重试入口
      loadError.value = true
      userList.value = []
      total.value = 0
    })
    .finally(() => {
      if (listGuard.isCurrent(ticket)) loading.value = false
    })
}

function handleQuery() {
  queryParams.pageNum = 1
  getList()
}

/** 排序事件（b604）：写查询参数、页码归 1 后重取（后端 READ_USER_SORTABLE_COLUMNS 白名单） */
function handleSortChange(column: { prop?: string | null; order?: string | null }): void {
  applySortChange(queryParams, column)
  getList()
}

function resetQuery() {
  queryRefRef.value?.resetFields()
  queryParams.orderByColumn = undefined
  queryParams.isAsc = undefined
  userTableRef.value?.clearSort()
  handleQuery()
}

function handleClose() {
  userList.value = []
  total.value = 0
  queryParams.searchValue = undefined
  queryParams.orderByColumn = undefined
  queryParams.isAsc = undefined
}

defineExpose({
  open
})
</script>

<style scoped>
.read-stat {
  font-size: 13px;
  color: var(--el-text-color-regular);
  line-height: 28px;
}
.read-stat strong {
  color: var(--el-color-primary);
  font-size: 15px;
  margin: 0 2px;
}
</style>

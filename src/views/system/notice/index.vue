<template>
  <div class="app-container">
    <Transition name="expand-fade">
      <el-form :model="queryParams" ref="queryRef" :inline="true" v-show="showSearch">
        <el-form-item :label="t('notice.search.title')" prop="noticeTitle">
          <el-input
            v-model="queryParams.noticeTitle"
            :placeholder="t('notice.search.phTitle')"
            clearable
            class="w-[200px]"
            @keyup.enter="handleQuery"
            :aria-label="t('notice.search.phTitle')"
          />
        </el-form-item>
        <el-form-item :label="t('notice.search.createBy')" prop="createBy">
          <el-input
            v-model="queryParams.createBy"
            :placeholder="t('notice.search.phCreateBy')"
            clearable
            class="w-[200px]"
            @keyup.enter="handleQuery"
            :aria-label="t('notice.search.phCreateBy')"
          />
        </el-form-item>
        <el-form-item :label="t('notice.search.type')" prop="noticeType">
          <el-select
            :aria-label="t('notice.search.type')"
            v-model="queryParams.noticeType"
            :placeholder="t('notice.column.type')"
            clearable
            class="w-[200px]"
          >
            <el-option v-for="dict in sys_notice_type" :key="dict.value" :label="dict.label" :value="dict.value" />
          </el-select>
        </el-form-item>
        <!-- b80：`queryParams.status` 与 hasQueryFilter 早就存在，但后端 DTO 没有这个字段
             ⇒ 值被 serde 静默丢弃。后端补上 status 谓词后，这里把控件接上（否则仍是假控件）。 -->
        <el-form-item :label="t('notice.search.status')" prop="status">
          <el-select
            :aria-label="t('notice.search.status')"
            v-model="queryParams.status"
            :placeholder="t('notice.search.phStatus')"
            clearable
            class="w-[200px]"
          >
            <el-option v-for="dict in sys_notice_status" :key="dict.value" :label="dict.label" :value="dict.value" />
          </el-select>
        </el-form-item>
        <el-form-item :label="t('notice.search.createTime')" class="w-[308px]">
          <el-date-picker
            v-model="dateRange"
            value-format="YYYY-MM-DD"
            type="daterange"
            range-separator="-"
            :start-placeholder="t('common.form.startDate')"
            :end-placeholder="t('common.form.endDate')"
            :aria-label="t('notice.search.createTime')"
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
        <el-button type="primary" plain icon="Plus" @click="handleAdd" v-hasPermi="['system:notice:add']">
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
          v-hasPermi="['system:notice:edit']"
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
          v-hasPermi="['system:notice:remove']"
        >
          {{ t('common.delete') }}
        </el-button>
      </el-col>
      <right-toolbar
        v-model:showSearch="showSearch"
        @queryTable="getList"
        :show-print="true"
        :print-data="dataList"
        :print-title="t('notice.title')"
      ></right-toolbar>
    </el-row>

    <Transition name="fade" mode="out-in">
      <SkeletonTable v-if="loading" :columns="8" :rows="8" />
      <el-table
        v-else
        ref="noticeTableRef"
        v-loading="loading"
        :data="dataList"
        :row-key="(row: SysNotice) => String(row.noticeId)"
        @selection-change="handleSelectionChange"
        @sort-change="handleSortChange"
        :default-sort="sortArrow"
      >
        <el-table-column type="selection" width="55" align="center" />
        <el-table-column
          :label="t('notice.readUsers.column.id')"
          align="center"
          prop="noticeId"
          width="100"
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        />
        <el-table-column
          :label="t('notice.column.title')"
          align="center"
          prop="noticeTitle"
          show-overflow-tooltip
          min-width="200"
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        >
          <template #default="scope">
            <el-button link type="primary" @click="handleViewData(scope.row)">
              {{ scope.row.noticeTitle }}
            </el-button>
          </template>
        </el-table-column>
        <el-table-column
          :label="t('notice.column.type')"
          align="center"
          prop="noticeType"
          width="100"
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        >
          <template #default="scope">
            <dict-tag :options="sys_notice_type" :value="scope.row.noticeType" />
          </template>
        </el-table-column>
        <el-table-column
          :label="t('common.column.status')"
          align="center"
          prop="status"
          width="100"
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        >
          <template #default="scope">
            <dict-tag :options="sys_notice_status" :value="scope.row.status" />
          </template>
        </el-table-column>
        <el-table-column
          :label="t('notice.column.createBy')"
          align="center"
          prop="createBy"
          width="100"
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        />
        <el-table-column
          :label="t('notice.column.createTime')"
          align="center"
          prop="createTime"
          width="100"
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        >
          <template #default="scope">
            <span>{{ parseTime(scope.row.createTime, '{y}-{m}-{d}') }}</span>
          </template>
        </el-table-column>
        <el-table-column :label="t('common.column.operation')" align="center" class-name="small-padding fixed-width">
          <template #default="scope">
            <el-button
              link
              type="primary"
              icon="User"
              @click="handleReadUsers(scope.row)"
              v-hasPermi="['system:notice:list']"
            >
              {{ t('notice.btn.readUsers') }}
            </el-button>
            <el-button
              link
              type="primary"
              icon="Edit"
              @click="handleUpdate(scope.row)"
              v-hasPermi="['system:notice:edit']"
            >
              {{ t('common.edit') }}
            </el-button>
            <el-button
              link
              type="primary"
              icon="Delete"
              @click="handleDelete(scope.row)"
              v-hasPermi="['system:notice:remove']"
            >
              {{ t('common.delete') }}
            </el-button>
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

    <!-- 添加或修改公告对话框 -->
    <el-dialog
      :title="title"
      :before-close="beforeDialogClose"
      v-model="open"
      width="min(80%, 780px)"
      append-to-body
      destroy-on-close
    >
      <el-form ref="noticeRef" :model="form" :rules="rules" label-width="80px">
        <el-row>
          <el-col :span="12">
            <el-form-item :label="t('notice.form.title')" prop="noticeTitle">
              <el-input
                v-model.trim="form.noticeTitle"
                :placeholder="t('notice.search.phTitle')"
                :maxlength="50"
                show-word-limit
                :aria-label="t('notice.search.phTitle')"
              />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item :label="t('notice.form.type')" prop="noticeType">
              <el-select
                :aria-label="t('notice.form.type')"
                v-model="form.noticeType"
                :placeholder="t('common.form.selectPlaceholder')"
              >
                <el-option
                  v-for="dict in sys_notice_type"
                  :key="dict.value"
                  :label="dict.label"
                  :value="dict.value"
                ></el-option>
              </el-select>
            </el-form-item>
          </el-col>
          <el-col :span="24">
            <el-form-item :label="t('notice.form.status')">
              <el-radio-group :model-value="form.status" @update:model-value="setStatus">
                <el-radio v-for="dict in sys_notice_status" :key="dict.value" :value="dict.value">
                  {{ dict.label }}
                </el-radio>
              </el-radio-group>
            </el-form-item>
          </el-col>
          <el-col :span="24">
            <el-form-item :label="t('notice.form.emailNotify')">
              <el-switch
                :model-value="form.notifyEmail"
                :active-text="t('notice.form.emailTip')"
                :inactive-text="t('notice.form.emailInactive')"
                @update:model-value="setNotifyEmail"
              />
              <span class="ml-3 text-text-secondary text-xs">{{ t('notice.form.emailOnlyEnabled') }}</span>
            </el-form-item>
          </el-col>
          <el-col :span="24">
            <el-form-item :label="t('notice.form.content')">
              <editor v-model="form.noticeContent" :min-height="192" />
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
    <notice-detail-view ref="noticeViewRef" />
    <read-users-dialog ref="readUsersRef" />
  </div>
</template>

<script setup lang="ts" name="Notice">
import type { FormInstance } from 'element-plus'
import { useSortArrow } from '@/composables/useSortArrow'
import NoticeDetailView from '@/layout/components/HeaderNotice/DetailView.vue'
import SkeletonTable from '@/components/SkeletonTable/index.vue'
import ReadUsersDialog from './ReadUsers.vue'
import { listNotice, getNotice, delNotice, addNotice, updateNotice } from '@/api/system/notice'
import type { SysNotice, NoticeQueryParams } from '@/types/api/system/notice'
import { useCrudTable } from '@/composables/useCrudTable'
import { useMobileFilter } from '@/composables/useMobileFilter'
import useNoticeStore from '@/store/modules/notice'
import { addDateRange } from '@/utils/stepby'
import { writeRefField, writeRefWithin } from '@/utils/epModel'

const { t } = useI18n()
const noticeRefRef = useTemplateRef<FormInstance>('noticeRef')
const queryRefRef = useTemplateRef<FormInstance>('queryRef')
const noticeViewRefRef = useTemplateRef('noticeViewRef')
const readUsersRefRef = useTemplateRef('readUsersRef')
const noticeTableRef = useTemplateRef('noticeTableRef')
const { sys_notice_status, sys_notice_type } = useDict('sys_notice_status', 'sys_notice_type')
// P1 修复: 公告 CRUD 后同步刷新 HeaderNotice 铃铛未读数
// 否则新增/修改/删除公告后，顶部铃铛列表和未读数不会更新
const noticeStore = useNoticeStore()
const dateRange = ref<string[]>([])

const data = reactive({
  form: {} as SysNotice,
  queryParams: {
    pageNum: 1,
    pageSize: 10,
    noticeTitle: undefined,
    createBy: undefined,
    status: undefined,
    // 排序键必须显式声明，否则 URL 同步引发的页面重建会把用户排序丢掉（operlog 同族缺陷，b73 轮 14）
    orderByColumn: undefined,
    isAsc: undefined
  } as NoticeQueryParams,
  rules: {
    noticeTitle: [{ required: true, message: () => t('notice.validate.noticeTitleRequired'), trigger: 'blur' }],
    noticeType: [{ required: true, message: () => t('notice.validate.noticeTypeRequired'), trigger: 'change' }]
  }
})

const { queryParams, form, rules } = toRefs(data)

// EP 控件写回是宽联合，本页字段是窄值域：越界值丢弃
const setStatus = writeRefWithin(form, 'status', ['0', '1'] as const)
const setNotifyEmail = writeRefField(form, 'notifyEmail', (v): v is boolean => typeof v === 'boolean')

// TierA-4: 是否有查询条件（用于空状态 CTA 切换文案）
const hasQueryFilter = computed(() => {
  const q = queryParams.value
  return !!(q.noticeTitle || q.noticeType || q.createBy || q.status || dateRange.value.length > 0)
})

const {
  dataList,
  open,
  loading,
  submitLoading,
  showSearch,
  single,
  multiple,
  total,
  title,
  getList,
  loadError,
  retryLoad,
  beforeDialogClose,
  cancel,
  handleQuery,
  resetQuery: resetQueryBase,
  handleSortChange,
  handleSelectionChange,
  handleAdd,
  handleUpdate,
  submitForm,
  handleDelete
} = useCrudTable<SysNotice, NoticeQueryParams>({
  listApi: (params) =>
    listNotice(addDateRange(params as Record<string, unknown>, dateRange.value) as NoticeQueryParams),
  getApi: getNotice,
  addApi: addNotice,
  updateApi: updateNotice,
  deleteApi: delNotice,
  idField: 'noticeId',
  defaultForm: () => ({
    noticeId: undefined,
    noticeTitle: undefined,
    noticeType: undefined,
    noticeContent: undefined,
    status: '0',
    isRead: false,
    notifyEmail: false
  }),
  titleKey: 'notice.title',
  deleteTipKey: 'notice.tip.confirmDelete',
  // P1a：排序并入 queryParams（URL 同步 + reset 联动），替代页内手写排序透传
  supportsSort: true,
  onReset: () => {
    dateRange.value = []
  },
  queryParams,
  form,
  formRef: noticeRefRef,
  queryRef: queryRefRef,
  onAfterSubmit: () => {
    // P1 修复: 公告新增/修改后同步刷新 HeaderNotice 铃铛列表和未读数
    // 否则顶部铃铛仍显示旧列表，用户新建的公告不会出现在通知列表中
    // b614：CRUD 是明确的新事件，trailing=true 防止复用写提交前已在途的旧列表响应
    noticeStore.refreshTopNotices(true).catch(() => {})
  },
  onAfterDelete: () => {
    // P1 修复: 公告删除后同步刷新 HeaderNotice 铃铛列表和未读数
    // 否则已删除的公告仍留在铃铛列表中，且未读数不会减少
    noticeStore.refreshTopNotices(true).catch(() => {})
  }
})

/** 箭头由页面实际下发的排序参数派生（成因见 composables/useSortArrow） */
const sortArrow = useSortArrow(queryParams)

// G-15a：移动端筛选收纳（<768 默认收起，断点跨越联动；桌面行为不变）
const { isMobile: isMobileFilter } = useMobileFilter(showSearch)
void isMobileFilter

/** 查看公告详情 */
function handleViewData(row: SysNotice) {
  noticeViewRefRef.value?.open(row)
}

/** 重置（排序由 resetQueryBase 清空；此处仅清 el-table 表头排序指示器） */
function resetQuery() {
  resetQueryBase()
  noticeTableRef.value?.clearSort()
}

/** 查看已读用户 */
function handleReadUsers(row: SysNotice) {
  readUsersRefRef.value?.open(row)
}

getList()
</script>

<style lang="scss" scoped>
/* 表格行 hover 上浮过渡 */
:deep(.el-table__row) {
  transition:
    background-color 0.2s ease,
    transform 0.2s ease;
}

/* 类型/状态标签切换平滑过渡 */
:deep(.el-tag) {
  transition: all 0.2s ease;
}

/* 操作按钮点击反馈 */
:deep(.el-button) {
  transition: all 0.15s ease;
}
</style>

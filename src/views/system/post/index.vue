<template>
  <div class="app-container">
    <Transition name="expand-fade">
      <el-form :model="queryParams" ref="queryRef" :inline="true" v-show="showSearch">
        <el-form-item :label="t('post.search.postCode')" prop="postCode">
          <el-input
            v-model="queryParams.postCode"
            :placeholder="t('post.search.phPostCode')"
            :maxlength="64"
            clearable
            class="w-[200px]"
            @keyup.enter="handleQuery"
            :aria-label="t('post.search.phPostCode')"
          />
        </el-form-item>
        <el-form-item :label="t('post.search.postName')" prop="postName">
          <el-input
            v-model="queryParams.postName"
            :placeholder="t('post.search.phPostName')"
            clearable
            class="w-[200px]"
            @keyup.enter="handleQuery"
            :aria-label="t('post.search.phPostName')"
          />
        </el-form-item>
        <el-form-item :label="t('post.search.status')" prop="status">
          <el-select
            :aria-label="t('post.search.status')"
            v-model="queryParams.status"
            :placeholder="t('post.search.status')"
            clearable
            class="w-[200px]"
          >
            <el-option v-for="dict in sys_normal_disable" :key="dict.value" :label="dict.label" :value="dict.value" />
          </el-select>
        </el-form-item>
        <el-form-item :label="t('post.search.createTime')" class="w-[308px]">
          <el-date-picker
            v-model="dateRange"
            value-format="YYYY-MM-DD"
            type="daterange"
            range-separator="-"
            :start-placeholder="t('common.form.startDate')"
            :end-placeholder="t('common.form.endDate')"
            :aria-label="t('post.search.createTime')"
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
        <el-button type="primary" plain icon="Plus" @click="handleAdd" v-hasPermi="['system:post:add']">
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
          v-hasPermi="['system:post:edit']"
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
          v-hasPermi="['system:post:remove']"
        >
          {{ t('common.delete') }}
        </el-button>
      </el-col>
      <el-col :span="1.5">
        <el-button type="warning" plain icon="Download" @click="handleExport()" v-hasPermi="['system:post:export']">
          {{ t('common.export') }}
        </el-button>
      </el-col>
      <el-col :span="1.5">
        <!-- b637：岗位异步导入入口（模板 + 结构预检 + 后台导入 + 任务中心失败行报告） -->
        <el-button type="primary" plain icon="UploadFilled" @click="handleAsyncImport" v-hasPermi="['system:post:add']">
          {{ t('common.asyncImport') }}
        </el-button>
      </el-col>
      <right-toolbar v-model:showSearch="showSearch" @queryTable="getList"></right-toolbar>
    </el-row>

    <Transition name="fade" mode="out-in">
      <SkeletonTable v-if="loading" :columns="8" :rows="8" />
      <el-table
        v-else
        v-loading="loading"
        :data="dataList"
        :row-key="(row: SysPost) => String(row.postId)"
        @selection-change="handleSelectionChange"
        @sort-change="handleSortChange"
        :default-sort="sortArrow"
      >
        <el-table-column type="selection" width="55" align="center" />
        <el-table-column
          :label="t('post.column.id')"
          align="center"
          prop="postId"
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        />
        <el-table-column
          :label="t('post.column.postCode')"
          align="center"
          prop="postCode"
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        />
        <el-table-column
          :label="t('post.column.postName')"
          align="center"
          prop="postName"
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        />
        <el-table-column
          :label="t('post.column.sort')"
          align="center"
          prop="postSort"
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        />
        <el-table-column
          :label="t('common.column.status')"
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
          :label="t('common.column.createTime')"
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
        <el-table-column
          :label="t('common.column.operation')"
          width="180"
          align="center"
          class-name="small-padding fixed-width"
        >
          <template #default="scope">
            <el-button
              link
              type="primary"
              icon="Edit"
              @click="handleUpdate(scope.row)"
              v-hasPermi="['system:post:edit']"
            >
              {{ t('common.edit') }}
            </el-button>
            <el-button
              link
              type="primary"
              icon="Delete"
              @click="handleDelete(scope.row)"
              v-hasPermi="['system:post:remove']"
            >
              {{ t('common.delete') }}
            </el-button>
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

    <!-- 添加或修改岗位对话框 -->
    <el-dialog
      :title="title"
      :before-close="beforeDialogClose"
      v-model="open"
      width="min(90%, 500px)"
      append-to-body
      destroy-on-close
    >
      <el-form ref="postRef" :model="form" :rules="rules" label-width="80px">
        <el-form-item :label="t('post.form.postName')" prop="postName">
          <el-input
            v-model.trim="form.postName"
            :maxlength="50"
            :placeholder="t('post.search.phPostName')"
            :aria-label="t('post.search.phPostName')"
          />
        </el-form-item>
        <el-form-item :label="t('post.form.postCode')" prop="postCode">
          <el-input
            v-model.trim="form.postCode"
            :maxlength="64"
            :placeholder="t('post.search.phPostCode')"
            :aria-label="t('post.search.phPostCode')"
          />
        </el-form-item>
        <el-form-item :label="t('post.form.postSort')" prop="postSort">
          <el-input-number v-model="form.postSort" controls-position="right" :min="0" :max="999" />
        </el-form-item>
        <el-form-item :label="t('post.form.status')" prop="status">
          <el-radio-group :model-value="form.status" @update:model-value="setStatus">
            <el-radio v-for="dict in sys_normal_disable" :key="dict.value" :value="dict.value">
              {{ dict.label }}
            </el-radio>
          </el-radio-group>
        </el-form-item>
        <el-form-item :label="t('post.form.remark')" prop="remark">
          <el-input
            v-model="form.remark"
            type="textarea"
            :placeholder="t('common.form.inputPlaceholder')"
            :maxlength="500"
            show-word-limit
            :aria-label="t('post.form.remark')"
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <div class="dialog-footer">
          <el-button type="primary" :loading="submitLoading" @click="submitForm">{{ t('common.confirm') }}</el-button>
          <el-button @click="cancel">{{ t('common.cancel') }}</el-button>
        </div>
      </template>
    </el-dialog>

    <!-- b637：岗位异步导入对话框（无编辑权限时禁止覆盖更新，只能新增） -->
    <async-import-dialog
      ref="asyncImportDialogRef"
      module="post"
      template-file-name="post_import_template"
      :allow-update="canEditPost"
    />
  </div>
</template>

<script setup lang="ts" name="Post">
import type { FormInstance } from 'element-plus'
import { listPost, addPost, delPost, getPost, updatePost } from '@/api/system/post'
import type { SysPost, PostQueryParams } from '@/types/api/system/post'
import { useCrudTable } from '@/composables/useCrudTable'
import { useSortArrow } from '@/composables/useSortArrow'
import { useMobileFilter } from '@/composables/useMobileFilter'
import SkeletonTable from '@/components/SkeletonTable/index.vue'
import AsyncImportDialog from '@/components/AsyncImportDialog/index.vue'
import { checkPermi } from '@/utils/permission'
import { addDateRange } from '@/utils/stepby'
import { writeRefWithin } from '@/utils/epModel'

const { t } = useI18n()
const postRefRef = useTemplateRef<FormInstance>('postRef')
const queryRefRef = useTemplateRef<FormInstance>('queryRef')
const { sys_normal_disable } = useDict('sys_normal_disable')
const dateRange = ref<string[]>([])

const data = reactive({
  form: {} as SysPost,
  queryParams: {
    pageNum: 1,
    pageSize: 10,
    postCode: undefined,
    postName: undefined,
    status: undefined,
    orderByColumn: undefined,
    isAsc: undefined
  } as PostQueryParams,
  rules: {
    postName: [{ required: true, message: () => t('post.validate.postNameRequired'), trigger: 'blur' }],
    postCode: [{ required: true, message: () => t('post.validate.postCodeRequired'), trigger: 'blur' }],
    postSort: [{ required: true, message: () => t('post.validate.postSortRequired'), trigger: 'blur' }]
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
  resetQuery,
  handleSortChange,
  handleSelectionChange,
  handleAdd,
  handleUpdate,
  submitForm,
  handleDelete,
  handleExport
} = useCrudTable<SysPost, PostQueryParams>({
  listApi: (params) => listPost(addDateRange(params as Record<string, unknown>, dateRange.value) as PostQueryParams),
  getApi: getPost,
  addApi: addPost,
  updateApi: updatePost,
  deleteApi: delPost,
  idField: 'postId',
  exportUrl: '/system/post/export',
  exportParams: () => addDateRange({ ...queryParams.value } as Record<string, unknown>, dateRange.value),
  supportsSort: true,
  onReset: () => {
    dateRange.value = []
  },
  defaultForm: () => ({
    postId: undefined,
    postCode: undefined,
    postName: undefined,
    postSort: 0,
    status: '0',
    remark: undefined
  }),
  titleKey: 'post.title',
  deleteTipKey: 'post.tip.confirmDelete',
  queryParams,
  form,
  formRef: postRefRef,
  queryRef: queryRefRef
})

/** 箭头由页面实际下发的排序参数派生 */
const sortArrow = useSortArrow(queryParams)

// G-15a：移动端筛选收纳（<768 默认收起，断点跨越联动；桌面行为不变）
const { isMobile: isMobileFilter } = useMobileFilter(showSearch)
void isMobileFilter

// b637：岗位异步导入（覆盖更新需 system:post:edit，无权限时弹窗禁用该选项）
const canEditPost = computed(() => checkPermi(['system:post:edit']))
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

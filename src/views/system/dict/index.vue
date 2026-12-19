<template>
  <div class="app-container">
    <Transition name="expand-fade">
      <el-form :model="queryParams" ref="queryRef" :inline="true" v-show="showSearch" label-width="68px">
        <el-form-item :label="t('dict.search.dictName')" prop="dictName">
          <el-input
            v-model="queryParams.dictName"
            :placeholder="t('dict.search.phDictName')"
            clearable
            class="w-[240px]"
            @keyup.enter="handleQuery"
            :aria-label="t('dict.search.phDictName')"
          />
        </el-form-item>
        <el-form-item :label="t('dict.search.dictType')" prop="dictType">
          <el-input
            v-model="queryParams.dictType"
            :placeholder="t('dict.search.phDictType')"
            clearable
            class="w-[240px]"
            @keyup.enter="handleQuery"
            :aria-label="t('dict.search.phDictType')"
          />
        </el-form-item>
        <el-form-item :label="t('dict.search.status')" prop="status">
          <el-select
            :aria-label="t('dict.search.status')"
            v-model="queryParams.status"
            :placeholder="t('dict.search.phStatus')"
            clearable
            class="w-[240px]"
          >
            <el-option v-for="dict in sys_normal_disable" :key="dict.value" :label="dict.label" :value="dict.value" />
          </el-select>
        </el-form-item>
        <el-form-item :label="t('dict.search.createTime')" class="w-[308px]">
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
        <el-button type="primary" plain icon="Plus" @click="handleAdd" v-hasPermi="['system:dict:add']">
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
          v-hasPermi="['system:dict:edit']"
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
          v-hasPermi="['system:dict:remove']"
        >
          {{ t('common.delete') }}
        </el-button>
      </el-col>
      <el-col :span="1.5">
        <el-button type="warning" plain icon="Download" @click="handleExport()" v-hasPermi="['system:dict:export']">
          {{ t('common.export') }}
        </el-button>
      </el-col>
      <el-col :span="1.5">
        <!-- b637：字典类型异步导入入口（模板 + 结构预检 + 后台导入 + 失败行报告） -->
        <el-button type="primary" plain icon="UploadFilled" @click="handleAsyncImport" v-hasPermi="['system:dict:add']">
          {{ t('common.asyncImport') }}
        </el-button>
      </el-col>
      <el-col :span="1.5">
        <el-button
          type="danger"
          plain
          icon="Refresh"
          :loading="refreshCacheLoadingIds.includes('refresh-cache')"
          @click="handleRefreshCache"
          v-hasPermi="['system:dict:remove']"
        >
          {{ t('common.refresh') }}
        </el-button>
      </el-col>
      <right-toolbar v-model:showSearch="showSearch" @queryTable="getList"></right-toolbar>
    </el-row>

    <Transition name="fade" mode="out-in">
      <SkeletonTable v-if="loading" :columns="9" :rows="8" />
      <el-table
        v-else
        v-loading="loading"
        :data="dataList"
        :row-key="(row: SysDictType) => String(row.dictId)"
        @selection-change="handleSelectionChange"
        @sort-change="handleSortChange"
        :default-sort="sortArrow"
      >
        <el-table-column type="selection" width="55" align="center" />
        <el-table-column
          :label="t('dict.column.id')"
          align="center"
          prop="dictId"
          width="80"
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        />
        <el-table-column
          :label="t('dict.column.dictName')"
          align="center"
          prop="dictName"
          min-width="150"
          show-overflow-tooltip
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        />
        <el-table-column
          :label="t('dict.column.dictType')"
          align="center"
          prop="dictType"
          min-width="160"
          show-overflow-tooltip
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        >
          <template #default="scope">
            <el-button link type="primary" @click="handleViewData(scope.row)">
              {{ scope.row.dictType }}
            </el-button>
          </template>
        </el-table-column>
        <el-table-column
          :label="t('dict.column.status')"
          align="center"
          prop="status"
          width="90"
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        >
          <template #default="scope">
            <dict-tag :options="sys_normal_disable" :value="scope.row.status" />
          </template>
        </el-table-column>
        <el-table-column
          :label="t('dict.column.remark')"
          align="center"
          prop="remark"
          min-width="180"
          show-overflow-tooltip
        />
        <el-table-column
          :label="t('dict.column.createTime')"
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
          align="center"
          width="280"
          class-name="small-padding fixed-width"
        >
          <template #default="scope">
            <el-button
              link
              type="primary"
              icon="Edit"
              @click="handleUpdate(scope.row)"
              v-hasPermi="['system:dict:edit']"
            >
              {{ t('common.edit') }}
            </el-button>
            <el-button
              link
              type="primary"
              icon="Operation"
              @click="handleDataList(scope.row)"
              v-hasPermi="['system:dict:edit']"
            >
              {{ t('common.detail') }}
            </el-button>
            <el-button
              link
              type="primary"
              icon="Delete"
              @click="handleDelete(scope.row)"
              v-hasPermi="['system:dict:remove']"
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

    <!-- 添加或修改字典对话框 -->
    <el-dialog
      :title="title"
      :before-close="beforeDialogClose"
      v-model="open"
      width="min(90%, 500px)"
      append-to-body
      destroy-on-close
    >
      <el-form ref="dictRef" :model="form" :rules="rules" label-width="100px">
        <el-form-item :label="t('dict.form.dictName')" prop="dictName">
          <el-input
            v-model.trim="form.dictName"
            :maxlength="100"
            :placeholder="t('dict.search.phDictName')"
            :aria-label="t('dict.search.phDictName')"
          />
        </el-form-item>
        <el-form-item prop="dictType">
          <el-input
            v-model.trim="form.dictType"
            :maxlength="100"
            :placeholder="t('dict.search.phDictType')"
            :aria-label="t('dict.search.phDictType')"
          />
          <template #label>
            <span>
              <el-tooltip :content="t('dict.tip.dictTypeHelp')" placement="top">
                <el-icon><question-filled /></el-icon>
              </el-tooltip>
              {{ t('dict.form.dictType') }}
            </span>
          </template>
        </el-form-item>
        <el-form-item :label="t('dict.form.status')" prop="status">
          <el-radio-group :model-value="form.status" @update:model-value="setStatus">
            <el-radio v-for="dict in sys_normal_disable" :key="dict.value" :value="dict.value">
              {{ dict.label }}
            </el-radio>
          </el-radio-group>
        </el-form-item>
        <el-form-item :label="t('dict.form.remark')" prop="remark">
          <el-input
            v-model="form.remark"
            type="textarea"
            :placeholder="t('common.form.inputPlaceholder')"
            :maxlength="500"
            show-word-limit
            :aria-label="t('dict.form.remark')"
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

    <dict-data-drawer v-model:visible="drawerVisible" :row="drawerRow" />
    <!-- b637：字典类型异步导入对话框（无编辑权限时禁止覆盖更新） -->
    <async-import-dialog
      ref="asyncImportDialogRef"
      module="dict_type"
      template-file-name="dict_type_import_template"
      :allow-update="canEditDict"
    />
  </div>
</template>

<script setup lang="ts" name="Dict">
import type { FormInstance } from 'element-plus'
import DictDataDrawer from './detail.vue'
import useDictStore from '@/store/modules/dict'
import { listType, getType, delType, addType, updateType, refreshCache } from '@/api/system/dict/type'
import type { SysDictType, DictTypeQueryParams } from '@/types/api/system/dict'
import { useCrudTable } from '@/composables/useCrudTable'
import { useSortArrow } from '@/composables/useSortArrow'
import { useMobileFilter } from '@/composables/useMobileFilter'
import { useRowActionGuard } from '@/composables/useRowActionGuard'
import modal from '@/plugins/modal'
import SkeletonTable from '@/components/SkeletonTable/index.vue'
import AsyncImportDialog from '@/components/AsyncImportDialog/index.vue'
import tab from '@/plugins/tab'
import { checkPermi } from '@/utils/permission'
import { addDateRange } from '@/utils/stepby'
import { writeRefWithin } from '@/utils/epModel'

const dictRefRef = useTemplateRef<FormInstance>('dictRef')
const queryRefRef = useTemplateRef<FormInstance>('queryRef')
const { t } = useI18n()
const { sys_normal_disable } = useDict('sys_normal_disable')

const dateRange = ref<string[]>([])
const drawerVisible = ref<boolean>(false)
const drawerRow = ref<SysDictType | null>(null)

const data = reactive({
  form: {} as SysDictType,
  queryParams: {
    pageNum: 1,
    pageSize: 10,
    dictName: undefined,
    dictType: undefined,
    status: undefined,
    orderByColumn: undefined,
    isAsc: undefined
  } as DictTypeQueryParams,
  rules: {
    dictName: [{ required: true, message: () => t('dict.validate.dictNameRequired'), trigger: 'blur' }],
    dictType: [{ required: true, message: () => t('dict.validate.dictTypeRequired'), trigger: 'blur' }]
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
} = useCrudTable<SysDictType, DictTypeQueryParams>({
  listApi: (params) =>
    listType(addDateRange(params as Record<string, unknown>, dateRange.value) as DictTypeQueryParams),
  getApi: getType,
  addApi: addType,
  updateApi: updateType,
  deleteApi: delType,
  idField: 'dictId',
  exportUrl: '/system/dict/type/export',
  // b372：导出带上创建时间区间（同 listApi 的 addDateRange 口径，否则导出是全量）
  exportParams: () => addDateRange({ ...queryParams.value } as Record<string, unknown>, dateRange.value),
  supportsSort: true,
  onReset: () => {
    dateRange.value = []
  },
  defaultForm: () => ({
    dictId: undefined,
    dictName: undefined,
    dictType: undefined,
    status: '0',
    remark: undefined
  }),
  titleKey: 'dict.title',
  deleteTipKey: 'common.confirmDelete',
  queryParams,
  form,
  formRef: dictRefRef,
  queryRef: queryRefRef,
  onAfterSubmit: () => {
    // P0-M5 修复：await refreshCache 完成后再 cleanDict，避免后端缓存未刷新时前端重建脏数据
    //
    // b474：**缓存刷新失败必须可见**。原 `.catch(() => {})` 把失败完全吞掉——
    // 编辑字典后其它页面的下拉仍读内存旧字典，用户看到"保存成功"但全站字典没变，
    // 且无任何线索指向"缓存刷新失败"。失败时既提示，也**不去** cleanDict 之外的
    // 脏读（本页数据已保存成功，提示只说明"其它页面可能需要强刷"）。
    refreshCache()
      .then(() => {
        useDictStore().cleanDict()
      })
      .catch((e) => {
        if (import.meta.env.DEV) console.error('[dict] refreshCache after submit:', e)
        modal.msgWarning(t('dict.refreshCacheFailed'))
      })
  },
  onAfterDelete: () => {
    // P1 修复: 字典类型删除后也需失效缓存，与 onAfterSubmit 保持一致
    // 否则已删除的字典类型仍会残留在其他页面的下拉选项中
    refreshCache()
      .then(() => {
        useDictStore().cleanDict()
      })
      .catch((e) => {
        if (import.meta.env.DEV) console.error('[dict] refreshCache after delete:', e)
        modal.msgWarning(t('dict.refreshCacheFailed'))
      })
  }
})

/** 箭头由页面实际下发的排序参数派生 */
const sortArrow = useSortArrow(queryParams)

// G-15a：移动端筛选收纳（<768 默认收起，断点跨越联动；桌面行为不变）
const { isMobile: isMobileFilter } = useMobileFilter(showSearch)
void isMobileFilter

/** 重置按钮由 useCrudTable 统一处理（清空 dateRange 与排序字段） */

// b637：字典类型异步导入（覆盖更新需 system:dict:edit，无权限时弹窗禁用该选项）
const canEditDict = computed(() => checkPermi(['system:dict:edit']))
const asyncImportDialogRef = useTemplateRef('asyncImportDialogRef')
function handleAsyncImport() {
  asyncImportDialogRef.value?.open()
}

/** 字典数据抽屉 */
function handleViewData(row: SysDictType) {
  drawerRow.value = row
  drawerVisible.value = true
}

/** 字典数据列表页面 */
function handleDataList(row: SysDictType) {
  tab.openPage(t('dict.data.title'), '/system/dict-data/index/' + row.dictId)
}

/**
 * 刷新缓存（b140）：走 `useRowActionGuard` 的单一互斥实现，固定键名代表"这一条工具栏动作"。
 *
 * 后端这条链是**无上限 SCAN**（`refresh_all_dict_cache` 扫 `dict:*` 后整批删除），原先前端
 * 没有任何在途状态：连点会把同一张键空间的重建请求发两次。加 loading 后按钮在途即禁用。
 */
const { runningIds: refreshCacheLoadingIds, guarded: guardRefreshCache } = useRowActionGuard<string>()

/** 刷新缓存按钮操作 */
async function handleRefreshCache() {
  await guardRefreshCache(
    'refresh-cache',
    async () => {},
    async () => {
      await refreshCache()
      modal.msgSuccess(t('common.refreshSuccess'))
      // 后端缓存已重建 ⇒ 前端内存字典缓存必须一起丢，否则本页之下的下拉仍读旧值
      useDictStore().cleanDict()
    }
  )
}

getList()
</script>

<style scoped>
:deep(.el-table__row) {
  transition: background-color 0.2s ease;
}

:deep(.el-tag) {
  transition: all 0.2s ease;
}
</style>

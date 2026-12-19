<template>
  <div class="app-container">
    <Transition name="expand-fade">
      <el-form :model="queryParams" ref="queryRef" :inline="true" v-show="showSearch">
        <el-form-item :label="t('dict.search.dictName')" prop="dictType">
          <el-select :aria-label="t('dict.search.dictName')" v-model="queryParams.dictType" class="w-[200px]">
            <el-option
              v-for="item in typeOptions"
              :key="item.dictId"
              :label="item.dictName ?? ''"
              :value="item.dictType ?? ''"
            />
          </el-select>
          <!-- b476：类型下拉读失败必须可见且可重试——原 catch(() => {}) 让下拉恒空，
               用户无法判断是权限/数据为空还是故障 -->
          <el-button
            v-if="typeOptionsFailed"
            link
            type="primary"
            size="small"
            :loading="typeOptionsLoading"
            @click="getTypeList"
          >
            {{ t('common.loadFailed') }}·{{ t('common.retry') }}
          </el-button>
        </el-form-item>
        <el-form-item :label="t('dict.data.label')" prop="dictLabel">
          <el-input
            v-model="queryParams.dictLabel"
            :placeholder="t('common.form.inputPlaceholder')"
            clearable
            class="w-[200px]"
            @keyup.enter="handleQuery"
            :aria-label="t('dict.data.label')"
          />
        </el-form-item>
        <el-form-item :label="t('dict.search.status')" prop="status">
          <el-select
            :aria-label="t('dict.search.status')"
            v-model="queryParams.status"
            :placeholder="t('dict.search.phStatus')"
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
        <el-button type="warning" plain icon="Download" @click="handleExport" v-hasPermi="['system:dict:export']">
          {{ t('common.export') }}
        </el-button>
      </el-col>
      <el-col :span="1.5">
        <!-- b637：字典数据异步导入入口（模板 + 结构预检 + 后台导入 + 失败行报告） -->
        <el-button type="primary" plain icon="UploadFilled" @click="handleAsyncImport" v-hasPermi="['system:dict:add']">
          {{ t('common.asyncImport') }}
        </el-button>
      </el-col>
      <el-col :span="1.5">
        <el-button type="warning" plain icon="Close" @click="handleClose">{{ t('common.close') }}</el-button>
      </el-col>
      <right-toolbar v-model:showSearch="showSearch" @queryTable="getList"></right-toolbar>
    </el-row>

    <el-table
      v-loading="loading"
      :data="dataList"
      :row-key="(row: SysDictData) => String(row.dictCode)"
      :default-sort="sortArrow"
      @sort-change="handleSortChange"
      @selection-change="handleSelectionChange"
    >
      <el-table-column type="selection" width="55" align="center" />
      <el-table-column
        :label="t('dict.column.id')"
        align="center"
        prop="dictCode"
        sortable="custom"
        :sort-orders="['descending', 'ascending']"
      />
      <el-table-column
        :label="t('dict.data.label')"
        align="center"
        prop="dictLabel"
        sortable="custom"
        :sort-orders="['descending', 'ascending']"
      >
        <template #default="scope">
          <span
            v-if="
              (scope.row.listClass == '' || scope.row.listClass == 'default') &&
              (scope.row.cssClass == '' || scope.row.cssClass == null)
            "
            class="dict-label-text"
          >
            {{ scope.row.dictLabel }}
          </span>
          <el-tag
            v-else
            :type="
              ['success', 'info', 'warning', 'danger'].includes(scope.row.listClass) ? scope.row.listClass : undefined
            "
            :class="scope.row.cssClass"
          >
            {{ scope.row.dictLabel }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('dict.data.labelEn')"
        align="center"
        prop="dictLabelEn"
        width="120"
        show-overflow-tooltip
      />
      <el-table-column
        :label="t('dict.data.value')"
        align="center"
        prop="dictValue"
        sortable="custom"
        :sort-orders="['descending', 'ascending']"
      />
      <el-table-column
        :label="t('dict.data.sort')"
        align="center"
        prop="dictSort"
        sortable="custom"
        :sort-orders="['descending', 'ascending']"
      />
      <el-table-column
        :label="t('dict.column.status')"
        align="center"
        prop="status"
        sortable="custom"
        :sort-orders="['descending', 'ascending']"
      >
        <template #default="scope">
          <dict-tag :options="sys_normal_disable" :value="scope.row.status" />
        </template>
      </el-table-column>
      <el-table-column :label="t('dict.column.remark')" align="center" prop="remark" show-overflow-tooltip />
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
        width="160"
        class-name="small-padding fixed-width"
      >
        <template #default="scope">
          <el-button link type="primary" icon="Edit" @click="handleUpdate(scope.row)" v-hasPermi="['system:dict:edit']">
            {{ t('common.edit') }}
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
        <list-empty :load-error="loadError" @retry="initPage" />
      </template>
    </el-table>

    <pagination
      v-show="total > 0"
      :total="total"
      v-model:page="queryParams.pageNum"
      v-model:limit="queryParams.pageSize"
      @pagination="getList"
    />

    <!-- 添加或修改参数配置对话框 -->
    <el-dialog
      :title="title"
      v-model="open"
      width="min(90%, 500px)"
      append-to-body
      destroy-on-close
      :before-close="beforeClose"
    >
      <el-form ref="dataRef" :model="form" :rules="rules" label-width="80px">
        <el-form-item :label="t('dict.form.dictType')">
          <el-input v-model="form.dictType" :disabled="true" />
        </el-form-item>
        <el-form-item :label="t('dict.data.label')" prop="dictLabel">
          <el-input
            v-model.trim="form.dictLabel"
            :maxlength="100"
            :placeholder="t('common.form.inputPlaceholder')"
            :aria-label="t('dict.data.label')"
          />
        </el-form-item>
        <el-form-item :label="t('dict.data.labelEn')" prop="dictLabelEn">
          <el-input
            v-model.trim="form.dictLabelEn"
            :maxlength="100"
            :placeholder="t('common.form.inputPlaceholder')"
            :aria-label="t('dict.data.labelEn')"
          />
        </el-form-item>
        <el-form-item :label="t('dict.data.value')" prop="dictValue">
          <el-input
            v-model.trim="form.dictValue"
            :maxlength="100"
            :placeholder="t('common.form.inputPlaceholder')"
            :aria-label="t('dict.data.value')"
          />
        </el-form-item>
        <el-form-item :label="t('dict.data.cssClass')" prop="cssClass">
          <el-input
            v-model="form.cssClass"
            :maxlength="100"
            :placeholder="t('common.form.inputPlaceholder')"
            :aria-label="t('dict.data.cssClass')"
          />
        </el-form-item>
        <el-form-item :label="t('dict.data.sort')" prop="dictSort">
          <el-input-number v-model="form.dictSort" controls-position="right" :min="0" :max="999" />
        </el-form-item>
        <el-form-item :label="t('dict.data.listClass')" prop="listClass">
          <el-select :aria-label="t('dict.data.listClass')" v-model="form.listClass">
            <el-option
              v-for="item in listClassOptions"
              :key="item.value"
              :label="item.label + '(' + item.value + ')'"
              :value="item.value"
            ></el-option>
          </el-select>
        </el-form-item>
        <el-form-item :label="t('dict.data.status')" prop="status">
          <el-radio-group :model-value="form.status" @update:model-value="setStatus">
            <el-radio v-for="dict in sys_normal_disable" :key="dict.value" :value="dict.value">
              {{ dict.label }}
            </el-radio>
          </el-radio-group>
        </el-form-item>
        <el-form-item :label="t('dict.data.remark')" prop="remark">
          <el-input
            v-model="form.remark"
            type="textarea"
            :placeholder="t('common.form.inputPlaceholder')"
            :maxlength="500"
            show-word-limit
            :aria-label="t('dict.data.remark')"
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

    <!-- b637：字典数据异步导入对话框（无编辑权限时禁止覆盖更新） -->
    <async-import-dialog
      ref="asyncImportDialogRef"
      module="dict_data"
      template-file-name="dict_data_import_template"
      :allow-update="canEditDict"
    />
  </div>
</template>

<script setup lang="ts" name="Data">
import type { FormInstance } from 'element-plus'
import AsyncImportDialog from '@/components/AsyncImportDialog/index.vue'
import { useMobileFilter } from '@/composables/useMobileFilter'
import { useDialogDirtyGuard } from '@/composables/useDialogDirtyGuard'
import { pageAfterEmptyResult } from '@/composables/useCrudTable'
import { useSortArrow } from '@/composables/useSortArrow'
import { createLatestGuard } from '@/composables/latestRequest'
import { useRowActionGuard } from '@/composables/useRowActionGuard'
import useDictStore from '@/store/modules/dict'
import { optionselect as getDictOptionselect, getType } from '@/api/system/dict/type'
import { listData, getData, delData, addData, updateData } from '@/api/system/dict/data'
import type { SysDictData, SysDictType, DictDataQueryParams } from '@/types/api/system/dict'
import modal from '@/plugins/modal'
import tab from '@/plugins/tab'
import { checkPermi } from '@/utils/permission'
import { toPositiveInt } from '@/utils/validate'
import { useExport } from '@/composables/useExport'
import { writeRefWithin } from '@/utils/epModel'
import { applySortChange } from '@/utils/sortDirection'

interface ListClassOption {
  value: string
  label: string
}

const dataRefRef = useTemplateRef('dataRef')
const queryRefRef = useTemplateRef<FormInstance>('queryRef')
const { t } = useI18n()
const { sys_normal_disable } = useDict('sys_normal_disable')

const dataList = shallowRef<SysDictData[]>([])
const open = ref<boolean>(false)
const loading = ref<boolean>(true)
/** 列表请求守卫：连点搜索/翻页时只让最后一次请求的结局生效（b119） */
const listGuard = createLatestGuard()
// b183：详情取数与列表是两条独立时间线——连点两行「修改」时先发的详情响应后到会把 A 的
// 字典数据（含 dictCode）填进 B 的表单，保存即改错对象（写侧事故）。单独一枚守卫。
const detailGuard = createLatestGuard()
// b185：字典类型详情是**第三条**独立时间线。getTypes 由路由参数 watcher（含 keep-alive
// 失活期仍在跑）触发，旧响应后到会把 queryParams.dictType/defaultDictType 串值、并把
// loadError 置成与新字典相反的结局。与列表/详情分开，单独一枚守卫。
const typeGuard = createLatestGuard()
// 列表加载失败标记：失败置真（空态显示"加载失败 + 重试"），成功置假
const loadError = ref<boolean>(false)
const submitLoading = ref<boolean>(false)
const showSearch = ref<boolean>(true)
// G-15a：移动端筛选收纳（<768 默认收起，断点跨越联动；桌面行为不变）
const { isMobile: isMobileFilter } = useMobileFilter(showSearch)
void isMobileFilter
const ids = ref<number[]>([])
const single = ref<boolean>(true)
const multiple = ref<boolean>(true)
const total = ref<number>(0)
const title = ref<string>('')
const defaultDictType = ref<string>('')
const typeOptions = ref<SysDictType[]>([])
/** 字典类型下拉读取失败（b476）：必须可见且可重试，不能把"读失败"呈现为"没有可选类型" */
const typeOptionsFailed = ref(false)
/** 类型候选重试单飞闸 + 票据：连点只发一轮，旧失败不得覆盖新成功 */
const typeOptionsGuard = createLatestGuard()
const typeOptionsLoading = ref(false)
const route = useRoute()
// 数据标签回显样式
// b208：computed 随 locale 重算 label（setup 期静态 t() 快照切语言后不更新）
const listClassOptions = computed<ListClassOption[]>(() => [
  { value: 'default', label: t('dict.data.listClassOptions.default') },
  { value: 'primary', label: t('dict.data.listClassOptions.primary') },
  { value: 'success', label: t('dict.data.listClassOptions.success') },
  { value: 'info', label: t('dict.data.listClassOptions.info') },
  { value: 'warning', label: t('dict.data.listClassOptions.warning') },
  { value: 'danger', label: t('dict.data.listClassOptions.danger') }
])

const data = reactive({
  form: {} as SysDictData,
  queryParams: {
    pageNum: 1,
    pageSize: 10,
    dictType: undefined,
    dictLabel: undefined,
    status: undefined
  } as DictDataQueryParams,
  rules: {
    dictLabel: [{ required: true, message: () => t('dict.validate.dataLabelRequired'), trigger: 'blur' }],
    dictValue: [{ required: true, message: () => t('dict.validate.dataValueRequired'), trigger: 'blur' }],
    dictSort: [{ required: true, message: () => t('dict.validate.dataSortRequired'), trigger: 'blur' }]
  }
})

const { queryParams, form, rules } = toRefs(data)
const sortArrow = useSortArrow(queryParams)

// EP radio-group 写回是宽联合，本字段是 '0'/'1'：越界值丢弃
const setStatus = writeRefWithin(form, 'status', ['0', '1'] as const)

/**
 * 关闭语义（b135）：X / 遮罩 / Esc 三条通道在 Element Plus 里统一汇入 before-close，
 * 取消了原来的「点遮罩静默丢弃」。详情是异步取的，赋值后补 snapshot() 标定基准。
 */
const {
  snapshot,
  beforeClose,
  cancel: cancelDialog
} = useDialogDirtyGuard(open, form, {
  onClosed: () => reset()
})

/** 查询字典类型详细（失败必须可见：否则列表既不加载、页面又显示"暂无数据"） */
function getTypes(dictId: number) {
  loadError.value = false
  // b185：路由参数快切 / keep-alive 失活期 watcher 仍触发本函数，旧响应后到会串值。
  typeGuard.invalidate()
  const ticket = typeGuard.begin()
  getType(dictId)
    .then((response) => {
      if (!typeGuard.isCurrent(ticket)) return
      // b372：200 + 空负载（类型在切页期间被删）不得把 undefined 当 dictType 去查列表，
      // 否则列表退回"全量字典数据"而页面标题仍显示那个已不存在的类型。
      const type = response.data
      if (!type) {
        loadError.value = true
        dataList.value = []
        total.value = 0
        return
      }
      queryParams.value.dictType = type.dictType
      defaultDictType.value = type.dictType ?? ''
      getList()
    })
    .catch(() => {
      if (!typeGuard.isCurrent(ticket)) return
      // 类型详情没拿到 ⇒ 无 dictType 可查；落失败态而不是空列表（b110）
      loadError.value = true
      dataList.value = []
      total.value = 0
    })
}

/** 页面初始化（重试入口：类型详情失败时重跑本函数，不拿空 dictType 去查列表） */
function initPage() {
  const dictId = toPositiveInt(route.params.dictId)
  if (dictId) getTypes(dictId)
  else if (queryParams.value.dictType) getList()
}

/** 查询字典类型列表 */
async function getTypeList() {
  if (typeOptionsLoading.value) return
  const ticket = typeOptionsGuard.begin()
  typeOptionsLoading.value = true
  typeOptionsFailed.value = false
  try {
    const response = await getDictOptionselect()
    if (!typeOptionsGuard.isCurrent(ticket)) return
    // 200 无载荷按"没有可选字典类型"处理（成功但为空，不置失败态）
    typeOptions.value = response.data ?? []
  } catch {
    if (!typeOptionsGuard.isCurrent(ticket)) return
    // b476：失败必须可见——置失败态让模板显示"加载失败·重试"，不再静默留空下拉
    typeOptionsFailed.value = true
  } finally {
    if (typeOptionsGuard.isCurrent(ticket)) typeOptionsLoading.value = false
  }
}

/** 查询字典数据列表 */
function getList() {
  const ticket = listGuard.begin()
  loading.value = true
  listData(queryParams.value)
    .then((response) => {
      if (!listGuard.isCurrent(ticket)) return
      const nextPage = pageAfterEmptyResult(queryParams.value.pageNum, response.rows.length, response.total)
      if (nextPage !== queryParams.value.pageNum) {
        queryParams.value.pageNum = nextPage
        getList()
        return
      }
      loadError.value = false
      dataList.value = response.rows
      total.value = response.total
    })
    .catch(() => {
      if (!listGuard.isCurrent(ticket)) return
      // 失败必须与"暂无数据"可区分（b105）：清空陈旧行 + 失败态带重试入口
      loadError.value = true
      dataList.value = []
      total.value = 0
    })
    .finally(() => {
      if (listGuard.isCurrent(ticket)) loading.value = false
    })
}

/** 取消按钮 */
function cancel() {
  void cancelDialog()
}

/** 表单重置 */
function reset() {
  form.value = {
    dictCode: undefined,
    dictLabel: undefined,
    dictLabelEn: undefined,
    dictValue: undefined,
    cssClass: undefined,
    listClass: 'default',
    dictSort: 0,
    status: '0',
    remark: undefined
  }
  dataRefRef.value?.resetFields()
}

/** 搜索按钮操作 */
function handleQuery() {
  queryParams.value.pageNum = 1
  getList()
}

/** 排序触发事件（服务端排序：透传 orderByColumn/isAsc） */
function handleSortChange(column: { prop: string | null; order: string | null }): void {
  applySortChange(queryParams.value, column)
  getList()
}

/** 返回按钮操作 */
function handleClose() {
  const obj = { path: '/system/dict' }
  tab.closeOpenPage(obj)
}

/** 重置按钮操作 */
function resetQuery() {
  queryRefRef.value?.resetFields()
  queryParams.value.orderByColumn = undefined
  queryParams.value.isAsc = undefined
  queryParams.value.dictType = defaultDictType.value
  handleQuery()
}

/** 新增按钮操作 */
function handleAdd() {
  // 切到"新增"身份：作废在飞的编辑详情，避免它后到把空白新增表单覆盖成某条记录
  detailGuard.invalidate()
  reset()
  open.value = true
  title.value = t('common.add')
  form.value.dictType = queryParams.value.dictType
}

/** 多选框选中数据 */
function handleSelectionChange(selection: SysDictData[]) {
  ids.value = selection.map((item) => item.dictCode!)
  single.value = selection.length != 1
  multiple.value = !selection.length
}

/** 修改按钮操作 */
function handleUpdate(row?: SysDictData) {
  reset()
  const dictCode = row?.dictCode || ids.value[0]
  detailGuard.invalidate()
  const ticket = detailGuard.begin()
  getData(dictCode)
    .then((response) => {
      if (!detailGuard.isCurrent(ticket)) return
      // b372：200 + `data: null`（并发删除）时不得打开空详情——`form.value = null`
      // 会让模板读 `form.dictCode` 抛错，整页被 ErrorBoundary 接管。
      const data = response.data
      if (!data || typeof data !== 'object') {
        modal.msgError(t('common.loadDetailFailed'))
        return
      }
      form.value = data
      open.value = true
      title.value = t('common.edit')
      snapshot()
    })
    .catch(() => {})
}

/** 提交按钮 */
function submitForm() {
  // b259：占闸挪到 validate 之前（回调里才置位 = 假闸，连点会双投字典数据）
  if (submitLoading.value) return
  submitLoading.value = true
  dataRefRef.value?.validate((valid: boolean) => {
    if (!valid) {
      submitLoading.value = false
      return
    }
    if (valid) {
      if (form.value.dictCode != undefined) {
        updateData(form.value)
          .then(() => {
            useDictStore().removeDict(queryParams.value.dictType!)
            modal.msgSuccess(t('common.editSuccess'))
            open.value = false
            getList()
          })
          .catch(() => {})
          .finally(() => {
            submitLoading.value = false
          })
      } else {
        addData(form.value)
          .then(() => {
            useDictStore().removeDict(queryParams.value.dictType!)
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

/**
 * 删除按钮操作
 *
 * 同步互斥走 useRowActionGuard 单一实现（b157 项 8）：改造前 `modal\n  .confirm(...)`
 * 之后才 `delData`，确认框在途时界面上没有在途标志 ⇒ 连点两次弹两个框、各删一遍，
 * 第二次落在服务端 4xx；而 `removeDict()` 也会被多跑一次（字典缓存二次失效 = 下一屏
 * 每个用到该字典的页面各多打一次取数请求）。
 */
const { guarded: guardDictDataDelete } = useRowActionGuard<string>()

function handleDelete(row?: SysDictData) {
  const dictCodes = row?.dictCode || ids.value
  void guardDictDataDelete(
    `del:${dictCodes}`,
    () => modal.confirm(t('common.confirmDelete', { ids: dictCodes })),
    async () => {
      await delData(dictCodes)
      getList()
      modal.msgSuccess(t('common.deleteSuccess'))
      useDictStore().removeDict(queryParams.value.dictType!)
    }
  )
}

/** 导出按钮操作（由 useExport 提供） */
const { handleExport: rawHandleExport } = useExport('/system/dict/data/export', 'dict_data', {
  successKey: 'common.exportSuccess'
})
function handleExport() {
  rawHandleExport({ ...queryParams.value })
}

// b637：字典数据异步导入（覆盖更新需 system:dict:edit，无权限时弹窗禁用该选项）
const canEditDict = computed(() => checkPermi(['system:dict:edit']))
const asyncImportDialogRef = useTemplateRef('asyncImportDialogRef')
function handleAsyncImport() {
  asyncImportDialogRef.value?.open()
}

initPage()
getTypeList()

// FE-15: keep-alive 缓存后从字典类型页带不同 dictId 跳转时，setup 不会重新执行，
// 需 watch route.params.dictId 自动重新查询
watch(
  () => route.params.dictId,
  (newDictId: string | string[] | undefined) => {
    const dictId = toPositiveInt(newDictId)
    if (dictId) getTypes(dictId)
  }
)
</script>

<style scoped>
/* 字典标签列：el-tag 颜色/背景过渡（纯 CSS，避免 Transition 包裹单元素） */
:deep(.el-tag) {
  transition:
    background-color 0.2s ease,
    color 0.2s ease,
    border-color 0.2s ease;
}

.dict-label-text {
  transition: color 0.2s ease;
}
</style>

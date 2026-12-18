<template>
  <!-- 导入表 -->
  <el-dialog
    :close-on-click-modal="false"
    :before-close="beforeClose"
    :title="t('gen.importTable.title')"
    v-model="visible"
    width="min(95%, 800px)"
    top="5vh"
    append-to-body
    destroy-on-close
  >
    <el-form :model="queryParams" ref="queryRef" :inline="true">
      <el-form-item :label="t('gen.importTable.tableName')" prop="tableName">
        <el-input
          v-model="queryParams.tableName"
          :placeholder="t('gen.importTable.phTableName')"
          :maxlength="64"
          clearable
          class="w-[180px]"
          @keyup.enter="handleQuery"
        />
      </el-form-item>
      <el-form-item :label="t('gen.importTable.tableComment')" prop="tableComment">
        <el-input
          v-model="queryParams.tableComment"
          :placeholder="t('gen.importTable.phTableComment')"
          :maxlength="100"
          clearable
          class="w-[180px]"
          @keyup.enter="handleQuery"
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
        ref="table"
        :data="dbTableList"
        :row-key="(row: GenTable) => row.tableName ?? ''"
        :default-sort="sortArrow"
        @selection-change="handleSelectionChange"
        @sort-change="handleSortChange"
        height="260px"
      >
        <!-- b311：本页是"选中集即载荷"的选择器（跨页勾选的表名都要导入），必须开跨页保留。
             row-key 已在上方（tableName），二者缺一不可；与 selectUser/authUser 同族。 -->
        <el-table-column type="selection" width="55" :reserve-selection="true"></el-table-column>
        <!-- b604：DB_TABLE_SORTABLE_COLUMNS 只开放 table_name/table_comment；
             createTime/updateTime 虽展示但不在白名单内，刻意不加 sortable（避免露出无效排序）。 -->
        <el-table-column
          prop="tableName"
          :label="t('gen.importTable.tableName')"
          show-overflow-tooltip
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        ></el-table-column>
        <el-table-column
          prop="tableComment"
          :label="t('gen.importTable.tableComment')"
          show-overflow-tooltip
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        ></el-table-column>
        <el-table-column prop="createTime" :label="t('common.column.createTime')">
          <template #default="scope">
            <span>{{ parseTime(scope.row.createTime) }}</span>
          </template>
        </el-table-column>
        <el-table-column prop="updateTime" :label="t('common.column.updateTime')">
          <template #default="scope">
            <span>{{ parseTime(scope.row.updateTime) }}</span>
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
        <el-button type="primary" :loading="importing" @click="handleImportTable">{{ t('common.confirm') }}</el-button>
        <el-button @click="cancel">{{ t('common.cancel') }}</el-button>
      </div>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import type { FormInstance } from 'element-plus'
const { t } = useI18n()
import { listDbTable, importTable } from '@/api/tool/gen'
import { createLatestGuard } from '@/composables/latestRequest'
import { pageAfterEmptyResult } from '@/composables/useCrudTable'
import { useDialogDirtyGuard } from '@/composables/useDialogDirtyGuard'
import { useSortArrow } from '@/composables/useSortArrow'
import modal from '@/plugins/modal'
import type { GenQueryParams, GenTable } from '@/types/api/tool/gen'
import { applySortChange } from '@/utils/sortDirection'

const total = ref<number>(0)
// 列表加载失败标记：失败置真（空态显示"加载失败 + 重试"），成功置假
const loadError = ref<boolean>(false)
// 取数中的可见反馈：此前本页没有 loading 态，打开弹窗到数据回来之间是一张空表（b119）
const loading = ref<boolean>(false)
/** 列表请求守卫：连点搜索/翻页时只让最后一次请求的结局生效（b119） */
const listGuard = createLatestGuard()
const visible = ref<boolean>(false)
const tables = ref<string[]>([])
const dbTableList = ref<GenTable[]>([])
const tableRef = useTemplateRef('table')
const queryRefRef = useTemplateRef<FormInstance>('queryRef')

const queryParams = reactive<GenQueryParams>({
  pageNum: 1,
  pageSize: 10,
  tableName: undefined,
  tableComment: undefined,
  orderByColumn: undefined,
  isAsc: undefined
})
const sortArrow = useSortArrow(queryParams)

/** 关闭语义（b135）：勾选要导入的表之后按 Esc 原先会静默丢弃整批勾选 */
const { beforeClose, cancel, markSaved } = useDialogDirtyGuard(visible, () => ({ tables: tables.value }))

// 导入中的可见反馈 + 同步可重入闸（loading 是响应式的，同一 tick 的第二次点击看不到它）
const importing = ref(false)
let importBusy = false

const emit = defineEmits(['ok'])

/** 查询参数列表 */
function show(): void {
  // b358：筛选条件与页码随开窗归零（与 `role/selectUser.vue` 同一判据）。旧实现只清选中集，
  // `tableName` / `tableComment` / `pageNum` 从上次残留 —— 再次导入时列表已被上一个搜索词
  // 过滤（用户以为"库里没表"），或停在第 N 页而候选不足一页时先闪一屏空态。
  queryParams.pageNum = 1
  queryParams.tableName = undefined
  queryParams.tableComment = undefined
  // b604：排序同样随开窗归零，否则上次按表名/描述排序的残留会带入新一次导入检索
  queryParams.orderByColumn = undefined
  queryParams.isAsc = undefined
  tableRef.value?.clearSort()
  // 选择集必须随开窗归零：`destroy-on-close` 重建表格时 Element Plus 只在选中集非空时
  // emit `selection-change`（table/src/store/watcher.mjs），不会补发一次 `[]`——残留的
  // 表名会让"屏幕上一个都没勾、点确定却把上次的表再导一遍"成立（b136 实测）
  tables.value = []
  // b311：开了 reserve-selection 后表格内部选中态也跨页/跨次保留，只清 tables 不够——
  // 表格仍把上次的行当选中，下次刷新会再发一次 selection-change 把它们塞回来（b309 同类）。
  // 必须同时 clearSelection：它才是 EP 内部"选中集"的真实来源。
  tableRef.value?.clearSelection()
  getList()
  visible.value = true
}

/** 单击选择行（点击复选框列不重复切换，避免与 checkbox 原生切换叠加导致抖动，G8） */
function clickRow(row: GenTable, column: { type?: string } | null, event: PointerEvent) {
  const target = event.target as HTMLElement | null
  if (column?.type === 'selection' || target?.closest('.el-table-column--selection')) {
    return
  }
  tableRef.value?.toggleRowSelection(row)
}

/** 多选框选中数据 */
function handleSelectionChange(selection: GenTable[]) {
  // 表名可缺省的行不进入选中集合（生成/导入都要按表名定位）
  tables.value = selection.flatMap((item) => (item.tableName ? [item.tableName] : []))
}

/** 查询表数据 */
function getList() {
  const ticket = listGuard.begin()
  loading.value = true
  listDbTable(queryParams)
    .then((res) => {
      if (!listGuard.isCurrent(ticket)) return
      const nextPage = pageAfterEmptyResult(queryParams.pageNum, res.rows?.length ?? 0, res.total ?? 0)
      if (nextPage !== queryParams.pageNum) {
        queryParams.pageNum = nextPage
        getList()
        return
      }
      loadError.value = false
      dbTableList.value = res.rows
      total.value = res.total
    })
    .catch((err: unknown) => {
      if (!listGuard.isCurrent(ticket)) return
      // b105：失败落在空态里（带重试），不再只用一条会自动消失的 toast；
      // 错误文案仍由全局拦截器提示，此处只在 DEV 留痕，避免同一失败弹两次
      loadError.value = true
      dbTableList.value = []
      total.value = 0
      if (import.meta.env.DEV) console.error('[gen/importTable] getList:', err)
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

/** 排序事件（b604）：写查询参数、页码归 1 后重取当前筛选结果 */
function handleSortChange(column: { prop?: string | null; order?: string | null }): void {
  applySortChange(queryParams, column)
  getList()
}

/** 重置按钮操作 */
function resetQuery() {
  queryRefRef.value?.resetFields()
  queryParams.orderByColumn = undefined
  queryParams.isAsc = undefined
  tableRef.value?.clearSort()
  handleQuery()
}

/** 导入按钮操作 */
function handleImportTable(): void {
  if (importBusy) return
  const tableNames = tables.value.join(',')
  if (tableNames == '') {
    modal.msgError(t('gen.importTable.tipSelectTable'))
    return
  }
  importBusy = true
  importing.value = true
  importTable({ tables: tableNames, tplWebType: 'element-plus-typescript' })
    .then((res) => {
      modal.msgSuccess(res.msg)
      if (res.code === 200) {
        markSaved()
        visible.value = false
        emit('ok')
      }
    })
    .catch((err: unknown) => {
      // 失败提示由请求拦截器统一给出（b125：同一次失败只许一条）；此处只留痕，免得弹两条
      if (import.meta.env.DEV) console.error('[gen/importTable] import:', err)
    })
    .finally(() => {
      importBusy = false
      importing.value = false
    })
}

defineExpose({
  show
})
</script>

<template>
  <div class="app-container">
    <el-form :inline="true" :model="queryParams" class="mb8">
      <el-form-item :label="t('recycle.category')">
        <el-select
          v-model="queryParams.table"
          class="category-select"
          :placeholder="t('recycle.categoryPlaceholder')"
          @change="handleCategoryChange"
        >
          <el-option v-for="c in categories" :key="c.table" :label="categoryLabel(c.table)" :value="c.table" />
        </el-select>
      </el-form-item>
      <el-form-item :label="t('recycle.keyword')">
        <el-input
          v-model="queryParams.keyword"
          class="keyword-input"
          clearable
          :maxlength="100"
          :placeholder="t('recycle.keywordPlaceholder')"
          @keyup.enter="handleQuery"
        />
      </el-form-item>
      <el-form-item>
        <el-button type="primary" :loading="loading" @click="handleQuery">
          {{ t('common.search') }}
        </el-button>
        <el-button :disabled="loading" @click="resetQuery">{{ t('common.reset') }}</el-button>
      </el-form-item>
      <el-form-item>
        <el-button
          v-hasPermi="['system:recycle:restore']"
          type="success"
          :disabled="!selectedIds.length || loading"
          :loading="restoring"
          @click="handleRestore()"
        >
          {{ t('recycle.restoreSelected', { n: selectedIds.length }) }}
        </el-button>
        <el-button
          v-hasPermi="['system:recycle:purge']"
          type="danger"
          :disabled="!selectedIds.length || loading"
          :loading="purging"
          @click="handlePurge"
        >
          {{ t('recycle.purgeSelected', { n: selectedIds.length }) }}
        </el-button>
      </el-form-item>
    </el-form>

    <el-alert v-if="policyText" class="mb8" :title="policyText" :type="policyAlertType" :closable="false" show-icon />

    <el-alert
      v-if="categoryLoadError && !loading"
      :title="t('recycle.categoryLoadFailed')"
      type="error"
      :closable="false"
      show-icon
    >
      <el-button size="small" class="mt8" :loading="categoryLoading" @click="loadCategories">
        {{ t('common.retry') }}
      </el-button>
    </el-alert>
    <el-alert
      v-else-if="!categories.length && !loading"
      :title="t('recycle.noCategory')"
      type="info"
      :closable="false"
      show-icon
    />

    <el-table
      v-else
      ref="tableRef"
      v-loading="loading"
      :data="rows"
      :row-key="rowKey"
      empty-text=" "
      @selection-change="handleSelectionChange"
    >
      <el-table-column type="selection" width="50" :reserve-selection="true" />
      <el-table-column prop="label" :label="t('recycle.name')" min-width="220">
        <template #default="{ row }">
          <span class="mono-ellipsis" :title="row.label">{{ row.label || '—' }}</span>
        </template>
      </el-table-column>
      <el-table-column prop="id" :label="t('recycle.id')" width="120" />
      <el-table-column :label="t('recycle.deletedAt')" width="200">
        <template #default="{ row }">
          <!-- 后端发 UTC ISO；时间列必须走 parseTime（裸插值会显示 T 与 Z）。
               b456：`deletedAt` 为 null 时**必须**如实说"未知"而不是画一个破折号——
               破折号在别的页面上是"没有这个字段"，而这里它是一个真事实：该行的删除时刻
               从未被记录（全仓 25 处软删链此前都不写 update_time）。这类行**不参与**自动
               清理，使用者据此判断"要不要手动彻底删除"。 -->
          <span v-if="row.deletedAt">{{ parseTime(row.deletedAt) }}</span>
          <el-tooltip v-else :content="t('recycle.deletedAtUnknown')" placement="top">
            <span class="ts-unknown">{{ t('recycle.deletedAtUnknown') }}</span>
          </el-tooltip>
        </template>
      </el-table-column>
      <el-table-column :label="t('common.column.operation')" width="160" fixed="right">
        <template #default="{ row }">
          <el-button
            v-hasPermi="['system:recycle:restore']"
            type="success"
            link
            :disabled="restoring"
            @click="handleRestore(row as RecycleRow)"
          >
            {{ t('recycle.restore') }}
          </el-button>
        </template>
      </el-table-column>
      <template #empty>
        <!-- b337 口径：失败态与"真的没有数据"必须可区分 -->
        <div v-if="loadError" class="list-error" role="alert">
          {{ t('common.loadFailed') }}
          <el-button type="primary" link @click="getList">{{ t('common.retry') }}</el-button>
        </div>
        <el-empty v-else :image-size="60" :description="t('recycle.empty')" />
      </template>
    </el-table>

    <!-- b481：分页回调绑**专用**的 `handlePageChange`，而不是 `handleQuery`。
         两者都必须清选择（b437：翻页后上一页的行不可见，不可逆的「彻底删除」不能带上
         看不见的目标），但 `handleQuery` 还会 `pageNum = 1`——那是**筛选**语义。
         b437 把分页绑到 handleQuery 时没注意到这一条 ⇒ 点「下一页」→ v-model 先把
         pageNum 写成 2 → Pagination 在 nextTick emit → handleQuery 改回 1 并重取 ⇒
         表格永远停在第 1 页，**用户翻不到第 2 页**（全仓 41 处 @pagination 里唯一绑错的一处）。 -->
    <pagination
      v-show="total > 0"
      v-model:page="queryParams.pageNum"
      v-model:limit="queryParams.pageSize"
      :total="total"
      @pagination="handlePageChange"
    />

    <!-- 恢复结果：成功数 + 逐条跳过原因 + 被改写的唯一键 -->
    <el-dialog v-model="resultVisible" :title="t('recycle.resultTitle')" width="640px">
      <el-alert
        :title="t('recycle.restoredCount', { n: result.restored })"
        :type="result.skipped.length ? 'warning' : 'success'"
        :closable="false"
        show-icon
      />
      <div v-if="result.skipped.length" class="result-block">
        <div class="result-sub">{{ t('recycle.skippedTitle', { n: result.skipped.length }) }}</div>
        <ul class="result-list">
          <li v-for="s in result.skipped" :key="`s-${s.id}`">
            <span class="mono-ellipsis">#{{ s.id }}{{ s.label ? ' ' + s.label : '' }}</span>
            <span class="reason">{{ s.reason }}</span>
          </li>
        </ul>
      </div>
      <div v-if="result.renamed.length" class="result-block">
        <div class="result-sub">{{ t('recycle.renamedTitle') }}</div>
        <div class="result-hint">{{ t('recycle.renamedHint') }}</div>
        <ul class="result-list">
          <li v-for="r in result.renamed" :key="`r-${r.id}-${r.column}`">
            <span class="mono-ellipsis">#{{ r.id }} · {{ r.column }}</span>
            <span class="reason">{{ r.value }}</span>
          </li>
        </ul>
      </div>
      <template #footer>
        <el-button type="primary" @click="resultVisible = false">{{ t('common.confirm') }}</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { onMounted, computed, reactive, ref, useTemplateRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  getRecyclePolicy,
  listRecycle,
  listRecycleTables,
  purgeRecycle,
  restoreRecycle,
  type RecycleCategory,
  type RecyclePolicy,
  type RecycleRestoreReport,
  type RecycleRow
} from '@/api/system/recycle'
import { parseTime } from '@/utils/stepby'
import { recyclePolicyAlertType, recyclePolicyText } from '@/utils/recyclePolicy'
import { createLatestGuard } from '@/composables/latestRequest'
import { pageAfterEmptyResult } from '@/composables/useCrudTable'

const { t } = useI18n()

const loading = ref(false)
const restoring = ref(false)
const purging = ref(false)
const loadError = ref(false)
const categories = ref<RecycleCategory[]>([])
// b473：分类读取失败（与"没有可用分类"分开——失败不得被说成权限/数据事实）
const categoryLoadError = ref(false)
/** 分类重试单飞闸 + 票据：连点只发一轮，旧失败不得盖掉新成功把分类清空 */
const categoryGuard = createLatestGuard()
const categoryLoading = ref(false)
const rows = ref<RecycleRow[]>([])
const total = ref(0)
const selectedIds = ref<number[]>([])
const tableRef = useTemplateRef('tableRef')
// 连点刷新 / 切分类时旧响应后到会覆盖新结果：票在第一个 await 之前取，落地处逐一判。
const listGuard = createLatestGuard()

const resultVisible = ref(false)
const result = reactive<RecycleRestoreReport>({ restored: 0, skipped: [], renamed: [] })

const queryParams = reactive<{
  table: string
  keyword: string
  pageNum: number
  pageSize: number
}>({ table: '', keyword: '', pageNum: 1, pageSize: 20 })

/**
 * 自动清理策略（b434）。`null` = 还没读到（后端老版本 / 请求失败）⇒ 不显示提示条：
 * 宁可不显示，也不能显示一条猜的保留期。
 */
const policy = ref<RecyclePolicy | null>(null)

/**
 * 提示条文案。三档语义必须**各不相同**——统一写"系统会自动清理"是最坏的选择：
 * off 档下这句话是假的（数据其实永久留着），会让人误以为不用手动处理。
 * 映射逻辑在 `utils/recyclePolicy.ts`（纯函数，有单测），组件只负责取词条。
 */
const policyText = computed(() => {
  const text = recyclePolicyText(policy.value)
  return text ? t(text.key, text.params) : ''
})

const policyAlertType = computed(() => recyclePolicyAlertType(policy.value))

const rowKey = 'id'

/** 分类名走 i18n：`system.recycle.table.<物理表名>`，缺键时回退到表名本身。 */
function categoryLabel(table: string): string {
  const key = `recycle.table.${table}`
  return t(key) === key ? table : t(key)
}

function handleSelectionChange(selection: RecycleRow[]) {
  selectedIds.value = selection.map((r) => r.id)
}

async function loadCategories() {
  if (categoryLoading.value) return
  const ticket = categoryGuard.begin()
  categoryLoading.value = true
  try {
    const res = await listRecycleTables()
    if (!categoryGuard.isCurrent(ticket)) return
    categories.value = res.data || []
    categoryLoadError.value = false
    if (!queryParams.table && categories.value.length) {
      queryParams.table = categories.value[0].table
    }
  } catch (e) {
    if (!categoryGuard.isCurrent(ticket)) return
    // request 层已 toast，页面只留 DEV 现场
    if (import.meta.env.DEV) console.warn('[recycle] 分类加载失败', e)
    categories.value = []
    // b473：失败与"当前账号没有可用分类"必须可区分——此前两者同形，
    // 一次 500/超时会被说成权限/数据事实。
    categoryLoadError.value = true
  } finally {
    if (categoryGuard.isCurrent(ticket)) categoryLoading.value = false
  }
}

/** 读自动清理策略。失败**静默**（request 层已 toast）：提示条缺一条不影响回收站本身可用。 */
async function loadPolicy() {
  try {
    const res = await getRecyclePolicy()
    policy.value = res.data || null
  } catch (e) {
    // request 层已 toast；这里只留 DEV 现场，且**不改** policy（保持"未知"而不是当 off）
    if (import.meta.env.DEV) console.warn('[recycle] 策略加载失败', e)
    policy.value = null
  }
}

async function getList() {
  if (!queryParams.table) return
  const ticket = listGuard.begin()
  loading.value = true
  loadError.value = false
  try {
    const res = await listRecycle({
      table: queryParams.table,
      keyword: queryParams.keyword || undefined,
      pageNum: queryParams.pageNum,
      pageSize: queryParams.pageSize
    })
    // 旧响应后到不得覆盖新结果（切分类 / 切页码 / 连点刷新都会并发）
    if (!listGuard.isCurrent(ticket)) return
    rows.value = res.rows || []
    total.value = res.total || 0
    // 删空回退：恢复或彻底删除把末页最后一条清掉后，页码越界会显示"暂无数据"而前面还有数据。
    // 传 pageSize ⇒ 一次性收敛到末页（b132），不逐页 -1。
    const nextPage = pageAfterEmptyResult(queryParams.pageNum, rows.value.length, total.value, queryParams.pageSize)
    if (nextPage !== queryParams.pageNum) {
      if (!listGuard.isCurrent(ticket)) return
      queryParams.pageNum = nextPage
      // 递归自己会 begin() 拿新票，外层票随之作废（含 finally 的 loading）
      await getList()
      return
    }
  } catch (e) {
    if (!listGuard.isCurrent(ticket)) return
    if (import.meta.env.DEV) console.warn('[recycle] 列表加载失败', e)
    rows.value = []
    total.value = 0
    loadError.value = true
  } finally {
    if (listGuard.isCurrent(ticket)) loading.value = false
  }
}

function handleCategoryChange() {
  // 换分类必须清空选择：`reserve-selection` 会把上一张表的主键带过来，
  // 提交时等于拿 A 表的主键去恢复 B 表（后端会逐条 missing，但过程对使用者是噪音）。
  tableRef.value?.clearSelection()
  selectedIds.value = []
  queryParams.pageNum = 1
  getList()
}

function handleQuery() {
  // 搜/重置也要清空选择（b437）：`reserve-selection` 会在筛选后**保留看不见的行**的选择，
  // 于是「已选 3 条」里混着本轮根本不在列表上的行；此时点「彻底删除」，删掉的是
  // 用户当前看不到的那几条——不可逆动作 + 看不见的目标，是这一页最危险的状态。
  // `handleCategoryChange` 早就这么做了（换分类），搜索路径漏掉了同一件事；
  // 两个入口必须同尺，否则"换个方式筛选就不会误删"只是巧合。
  //
  // b481：本函数**只**服务两个筛选入口（搜索按钮 / 回车）。`pageNum = 1` 是筛选语义，
  // 分页器**不得**复用它（否则页码被重置、永远停在第 1 页）——分页走 `handlePageChange`。
  tableRef.value?.clearSelection()
  selectedIds.value = []
  queryParams.pageNum = 1
  getList()
}

/**
 * 分页回调（b481）。
 *
 * 与 `handleQuery` **同尺清选择**（b437 的判据要求翻页后不得留上一页的选择：不可逆的
 * 「彻底删除」不能带上用户看不见的目标），但**不动 `pageNum`**——页码已由分页器的
 * `v-model:page` 写好，这里重置就等于翻页失效。
 *
 * 为什么不能干脆绑 `getList`：那样会绕过 b437 的清理，留下"翻页后还能删到上一页的行"。
 * 为什么不能绑 `handleQuery`：它会重置页码（b481 立案的缺陷）。
 * 两个约束同时成立 ⇒ 必须有一个只清选择、不重置页码的专用回调。
 */
function handlePageChange() {
  tableRef.value?.clearSelection()
  selectedIds.value = []
  getList()
}

function resetQuery() {
  // 同上（b437）：重置也是筛选，同样必须清空 `reserve-selection` 留下的不可见选择。
  // 三个筛选入口（换分类 / 搜索 / 重置）现在同尺，见 handleQuery 的注释。
  tableRef.value?.clearSelection()
  selectedIds.value = []
  queryParams.keyword = ''
  queryParams.pageNum = 1
  getList()
}

function handleRestore(row?: RecycleRow) {
  const ids = row ? [row.id] : selectedIds.value
  if (!ids.length || restoring.value) return
  restoring.value = true
  restoreRecycle(queryParams.table, ids)
    .then((res) => {
      const report = res.data || { restored: 0, skipped: [], renamed: [] }
      Object.assign(result, report)
      resultVisible.value = true
      tableRef.value?.clearSelection()
      selectedIds.value = []
      getList()
    })
    .catch((e) => {
      if (import.meta.env.DEV) console.warn('[recycle] 恢复失败', e)
    })
    .finally(() => {
      restoring.value = false
    })
}

async function handlePurge() {
  if (!selectedIds.value.length || purging.value) return
  const ids = [...selectedIds.value]
  // 占闸**必须早于任何 await**：弹框本身是 await，把置位放到弹框之后，用户双击
  // "彻底删除"就能同时开出两个确认框、两个都能点确定 ⇒ 两次出网（b152 F5 与
  // busyGateOrder 的同一形状）。取消时复位，不把闸留在占用态。
  purging.value = true
  try {
    await ElMessageBox.confirm(t('recycle.purgeConfirm', { n: ids.length }), t('common.warning'), {
      type: 'warning',
      confirmButtonText: t('common.confirm'),
      cancelButtonText: t('common.cancel')
    })
  } catch {
    // 用户取消：不是失败，释放闸后静默返回
    purging.value = false
    return
  }
  purgeRecycle(queryParams.table, ids)
    .then((res) => {
      ElMessage.success(t('recycle.purged', { n: res.data || 0 }))
      tableRef.value?.clearSelection()
      selectedIds.value = []
      getList()
    })
    .catch((e) => {
      if (import.meta.env.DEV) console.warn('[recycle] 彻底删除失败', e)
    })
    .finally(() => {
      purging.value = false
    })
}

onMounted(async () => {
  // 策略与分类并行取：提示条只影响文案，不该挡住列表首屏（失败也只是不显示提示）
  const policyTask = loadPolicy()
  await loadCategories()
  await getList()
  await policyTask
})
</script>

<style scoped>
.category-select {
  width: 220px;
}
.keyword-input {
  width: 200px;
}
.mono-ellipsis {
  display: inline-block;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
/* 「删除时刻未知」：弱化但可见（它是事实陈述，不是占位符） */
.ts-unknown {
  color: var(--el-text-color-placeholder);
  font-size: 12px;
}
.list-error {
  padding: 16px 0;
  color: var(--el-color-danger);
}
.result-block {
  margin-top: 12px;
}
.result-sub {
  font-weight: 600;
  margin-bottom: 6px;
}
.result-hint {
  color: var(--el-text-color-secondary);
  font-size: 12px;
  margin-bottom: 6px;
}
.result-list {
  margin: 0;
  padding-left: 16px;
  max-height: 220px;
  overflow: auto;
}
.result-list li {
  display: flex;
  gap: 8px;
  line-height: 1.8;
}
.reason {
  color: var(--el-text-color-secondary);
}
</style>

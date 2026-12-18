<template>
  <div class="p-4">
    <!-- ==================== 列表模式 ==================== -->
    <template v-if="mode === 'list'">
      <div class="mb-4 flex flex-wrap items-center gap-2">
        <el-input
          v-model="query.flowCode"
          :placeholder="t('flowDef.searchByCode')"
          class="w-56"
          clearable
          @keyup.enter="handleQuery"
          :aria-label="t('flowDef.searchByCode')"
        />
        <el-button icon="Search" type="primary" plain @click="handleQuery">
          {{ t('common.search') }}
        </el-button>
        <el-button v-hasPermi="['flow:definition:add']" icon="Plus" type="primary" @click="openEdit()">
          {{ t('common.add') }}
        </el-button>
      </div>

      <el-table v-loading="loading" :data="rows" border>
        <template #empty>
          <list-empty :load-error="loadError" @retry="load" />
        </template>
        <el-table-column :label="t('flowDef.colCode')" prop="flowCode" min-width="130" />
        <el-table-column :label="t('flowDef.colName')" prop="flowName" min-width="150" />
        <el-table-column :label="t('flowDef.colVersion')" width="90">
          <template #default="{ row }">v{{ row.version }}</template>
        </el-table-column>
        <el-table-column :label="t('flowDef.colLatest')" width="90">
          <template #default="{ row }">
            <el-tag v-if="row.isLatest === '1'" type="success">{{ t('flowDef.latestTag') }}</el-tag>
            <el-tag v-else type="info">{{ t('flowDef.historyTag') }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column :label="t('common.column.remark')" prop="remark" min-width="140" show-overflow-tooltip />
        <el-table-column :label="t('common.column.updateTime')" prop="updateTime" width="160">
          <template #default="scope">
            <span>{{ parseTime(scope.row.updateTime) }}</span>
          </template>
        </el-table-column>
        <el-table-column :label="t('common.column.operation')" width="280" fixed="right">
          <template #default="{ row }">
            <el-button
              v-hasPermi="['flow:definition:edit']"
              link
              type="primary"
              icon="Edit"
              @click="openEdit(row as FlowDefinition)"
            >
              {{ t('common.edit') }}
            </el-button>
            <el-button
              v-if="isPublishable(row as FlowDefinition)"
              v-hasPermi="['flow:definition:publish']"
              link
              type="success"
              icon="Promotion"
              :loading="rowRunning.includes(row.flowId)"
              @click="handlePublish(row as FlowDefinition)"
            >
              {{ t('flowDef.publish') }}
            </el-button>
            <el-button link icon="DocumentCopy" @click="openDiff(row as FlowDefinition)">
              {{ t('flowDef.diffVsLatest') }}
            </el-button>
            <el-button
              v-if="row.isLatest === '1' && row.status === '1'"
              link
              type="warning"
              icon="Position"
              @click="openGraphSubmit(row as FlowDefinition)"
            >
              {{ t('flowDef.submitTest') }}
            </el-button>
            <el-button
              v-hasPermi="['flow:definition:remove']"
              link
              type="danger"
              icon="Delete"
              :loading="rowRunning.includes(row.flowId)"
              @click="handleRemove(row as FlowDefinition)"
            >
              {{ t('common.delete') }}
            </el-button>
          </template>
        </el-table-column>
      </el-table>
      <el-pagination
        v-model:current-page="pageNum"
        v-model:page-size="pageSize"
        :total="total"
        :page-sizes="[10, 20, 50]"
        layout="total, sizes, prev, pager, next"
        class="mt-3 justify-end"
        @current-change="requestLoad"
        @size-change="requestLoad"
      />

      <!-- 版本对比（同 code：历史版本 vs 最新版本） -->
      <el-drawer v-model="diffOpen" :title="t('flowDef.diffTitle', { code: diffCode })" size="min(90%, 480px)">
        <div v-loading="diffLoading">
          <!-- 取数失败必须可见且可重试（㉗）：原先失败时抽屉里什么都没有，
               与"这两个版本确实没有差异"逐像素同形 -->
          <el-alert
            v-if="diffError"
            type="error"
            :title="t('common.loadFailed')"
            :closable="false"
            show-icon
            class="mb-3"
            data-test="flow-diff-load-error"
          >
            <template #default>
              <el-button link type="primary" @click="retryDiff">{{ t('common.retry') }}</el-button>
            </template>
          </el-alert>
          <el-alert
            v-if="diffUnreadableIds.length > 0"
            type="error"
            :closable="false"
            show-icon
            class="mb-3"
            data-test="flow-diff-unreadable"
          >
            {{ t('flowDef.diffGraphUnreadable', { ids: diffUnreadableIds.join(', ') }) }}
          </el-alert>
          <div v-if="diff">
            <h4 class="mb-2 font-medium">{{ t('flowDef.diffNodes') }}</h4>
            <ul class="mb-4 list-inside text-sm">
              <li v-for="n in diff.addedNodes" :key="'an' + n" class="text-[var(--el-color-success)]">+ {{ n }}</li>
              <li v-for="n in diff.removedNodes" :key="'rn' + n" class="text-[var(--el-color-danger)]">- {{ n }}</li>
              <li v-for="n in diff.changedNodes" :key="'cn' + n" class="text-[var(--el-color-warning)]">~ {{ n }}</li>
              <li v-if="diffEmpty" class="text-[var(--el-text-color-secondary)]">{{ t('flowDef.diffNoChange') }}</li>
            </ul>
            <h4 class="mb-2 font-medium">{{ t('flowDef.diffEdges') }}</h4>
            <ul class="list-inside text-sm">
              <li v-for="e in diff.addedEdges" :key="'ae' + e" class="text-[var(--el-color-success)]">+ {{ e }}</li>
              <li v-for="e in diff.removedEdges" :key="'re' + e" class="text-[var(--el-color-danger)]">- {{ e }}</li>
              <li v-for="e in diff.changedEdges" :key="'ce' + e" class="text-[var(--el-color-warning)]">~ {{ e }}</li>
            </ul>
          </div>
        </div>
      </el-drawer>
    </template>

    <!-- ==================== 编辑模式（表单式设计器） ==================== -->
    <template v-else>
      <div class="mb-4 flex flex-wrap items-center gap-2">
        <el-button icon="Back" plain @click="handleBack">{{ t('common.back') }}</el-button>
        <span class="font-medium">{{ form.flowName || t('flowDef.newDefinition') }}</span>
        <el-button icon="Plus" type="primary" plain @click="addNode('approve')">
          {{ t('flowDef.addNode') }}
        </el-button>
        <el-button icon="Plus" plain @click="addNode('end')">{{ t('flowDef.addEnd') }}</el-button>
        <el-button icon="Plus" plain @click="openAddEdge">{{ t('flowDef.addEdge') }}</el-button>
        <el-button
          v-hasPermi="['flow:definition:add', 'flow:definition:edit']"
          type="success"
          :loading="saving"
          :disabled="graphDirty && !graphOverwriteConfirmed"
          @click="handleSave"
        >
          {{ t('common.save') }}
        </el-button>
      </div>

      <!-- 图数据读不出来必须**单独成一档**（b133 ③）：它既不是"这个流程没有节点"，也不是取数失败，
           三档各有各的动作。这里的出口是"看得见 + 显式确认才允许覆盖"，保存默认禁用。 -->
      <el-alert
        v-if="graphDirty"
        type="error"
        :closable="false"
        show-icon
        class="mb-3"
        data-test="flow-graph-unreadable"
      >
        <p>{{ t('flowDef.graphUnreadable') }}</p>
        <el-checkbox
          :model-value="graphOverwriteConfirmed"
          class="mt-1"
          data-test="flow-graph-overwrite"
          @change="onGraphOverwrite(Boolean($event))"
        >
          {{ t('flowDef.graphUnreadableConfirm') }}
        </el-checkbox>
        <!-- 勾选之后画布里的内容**从哪来**必须说清楚：不勾是"原图读不出来"，勾了是"骨架重建"，
             两档都不得让屏上的空看起来像流程本身的样子 -->
        <p v-if="graphOverwriteConfirmed" class="mt-1" data-test="flow-graph-rebuilt">
          {{ t('flowDef.graphUnreadableSeeded') }}
        </p>
      </el-alert>

      <!-- 校验错误清单（保存前前端先拦，与后端白名单校验器双份对齐；文案在 i18n flowDef.validate.*） -->
      <el-alert v-if="validationErrors.length > 0" type="error" :closable="false" class="mb-3">
        <p v-for="(e, i) in validationErrors" :key="`${e.key}-${i}`">{{ t(e.key, e.params ?? {}) }}</p>
      </el-alert>

      <!-- 节点表单列表 -->
      <h4 class="mb-2 font-medium">{{ t('flowDef.nodes') }}</h4>
      <el-card v-for="(n, i) in formNodes" :key="n.uiKey" shadow="never" class="mb-2">
        <div class="flex flex-wrap items-center gap-2">
          <el-tag :type="n.type === 'start' ? 'info' : n.type === 'end' ? 'warning' : 'primary'">
            {{ n.type }}
          </el-tag>
          <el-input
            :model-value="n.id"
            :placeholder="t('flowDef.nodeId')"
            class="w-32"
            size="small"
            :disabled="n.type === 'start'"
            :aria-label="t('flowDef.nodeId')"
            @update:model-value="onNodeIdChange(i, $event)"
          />
          <el-input
            v-model="n.name"
            :placeholder="t('flowDef.nodeName')"
            class="w-40"
            size="small"
            :aria-label="t('flowDef.nodeName')"
          />
          <template v-if="n.type === 'approve'">
            <el-select
              v-model="n.assignees"
              multiple
              filterable
              allow-create
              class="w-64"
              size="small"
              :placeholder="t('flowDef.assignees')"
              :aria-label="t('flowDef.assignees')"
            >
              <el-option value="dept_leader" :label="t('flowDef.assigneeDeptLeader')" />
              <el-option value="role:admin" :label="t('flowDef.assigneeRoleAdmin')" />
            </el-select>
            <el-select v-model="n.multi" class="w-32" size="small" :aria-label="t('flowDef.multiMode')">
              <el-option v-for="m in MULTI_MODES" :key="m" :value="m" :label="m" />
            </el-select>
            <el-input-number
              v-if="n.multi === 'weighted' || n.multi === 'countersign'"
              v-model="n.threshold"
              :min="1"
              :max="1000"
              size="small"
              :placeholder="t('flowDef.threshold')"
              :aria-label="t('flowDef.threshold')"
            />
            <el-select
              v-model="n.actions"
              multiple
              class="w-52"
              size="small"
              :placeholder="t('flowDef.actions')"
              :aria-label="t('flowDef.actions')"
            >
              <el-option v-for="a in ACTIONS" :key="a" :value="a" :label="a" />
            </el-select>
          </template>
          <el-button
            v-if="n.type !== 'start'"
            link
            type="danger"
            icon="Delete"
            size="small"
            :aria-label="t('common.delete')"
            @click="removeNode(i)"
          />
        </div>
      </el-card>

      <!-- 边表单列表 -->
      <h4 class="mt-4 mb-2 font-medium">{{ t('flowDef.edges') }}</h4>
      <el-card v-for="(e, i) in formEdges" :key="e.uiKey" shadow="never" class="mb-2">
        <div class="flex flex-wrap items-center gap-2">
          <el-select
            v-model="e.from"
            size="small"
            class="w-36"
            :placeholder="t('flowDef.edgeFrom')"
            :aria-label="t('flowDef.edgeFrom')"
          >
            <el-option v-for="n in formNodes" :key="n.id" :value="n.id" :label="`${n.id} (${n.type})`" />
          </el-select>
          <span>→</span>
          <el-select
            v-model="e.to"
            size="small"
            class="w-36"
            :placeholder="t('flowDef.edgeTo')"
            :aria-label="t('flowDef.edgeTo')"
          >
            <el-option v-for="n in formNodes" :key="n.id" :value="n.id" :label="`${n.id} (${n.type})`" />
          </el-select>
          <el-checkbox
            :model-value="e.hasCondition"
            size="small"
            @update:model-value="e.hasCondition = $event === true"
          >
            {{ t('flowDef.hasCondition') }}
          </el-checkbox>
          <template v-if="e.hasCondition">
            <el-input
              v-model="e.condField"
              size="small"
              class="w-36"
              :placeholder="t('flowDef.condField')"
              :aria-label="t('flowDef.condField')"
            />
            <el-select v-model="e.condOp" size="small" class="w-20" :aria-label="t('flowDef.condOp')">
              <el-option v-for="op in CONDITION_OPS" :key="op" :value="op" :label="op" />
            </el-select>
            <el-input
              v-model="e.condValue"
              size="small"
              class="w-28"
              :placeholder="t('flowDef.condValue')"
              :aria-label="t('flowDef.condValue')"
            />
          </template>
          <el-button
            link
            type="danger"
            icon="Delete"
            size="small"
            :aria-label="t('common.delete')"
            @click="formEdges.splice(i, 1)"
          />
        </div>
      </el-card>

      <!-- 新增边弹窗 -->
      <el-dialog
        v-model="addEdgeOpen"
        :title="t('flowDef.addEdge')"
        :before-close="beforeAddEdgeClose"
        width="min(90%, 380px)"
      >
        <!-- b229：原先 required 只是红星号（无 prop/rules），confirmAddEdge 靠手写 if 校验，
             留空时零反馈、弹窗不关。改为真实 rules + validateForm，字段级红字 + 聚焦定位。 -->
        <el-form ref="addEdgeFormRef" :model="newEdgeForm" :rules="addEdgeRules" label-width="70px">
          <el-form-item :label="t('flowDef.edgeFrom')" prop="from">
            <el-select v-model="newEdgeForm.from" filterable>
              <el-option v-for="n in formNodes" :key="n.id" :value="n.id" :label="n.id" />
            </el-select>
          </el-form-item>
          <el-form-item :label="t('flowDef.edgeTo')" prop="to">
            <el-select v-model="newEdgeForm.to" filterable>
              <el-option v-for="n in formNodes" :key="n.id" :value="n.id" :label="n.id" />
            </el-select>
          </el-form-item>
        </el-form>
        <template #footer>
          <el-button @click="cancelAddEdge">{{ t('common.cancel') }}</el-button>
          <el-button type="primary" :loading="addingEdge" @click="confirmAddEdge">{{ t('common.confirm') }}</el-button>
        </template>
      </el-dialog>
    </template>
    <!-- 批次十八修复：提交测试单据对话框原先误嵌在 v-else（designer）分支内，
         列表模式下组件未挂载导致按钮点击无响应（探针 v10/v11 实证）——移至根级两分支之外 -->
    <el-dialog
      v-model="graphSubmitOpen"
      :title="t('flowDef.submitTest')"
      :before-close="beforeGraphSubmitClose"
      width="min(90%, 480px)"
    >
      <el-form ref="graphSubmitFormRef" :model="graphSubmitForm" :rules="graphSubmitRules" label-width="90px">
        <el-form-item :label="t('flowDef.docTitle')" prop="title" required>
          <el-input
            v-model="graphSubmitTitle"
            maxlength="200"
            :placeholder="t('flowDef.submitTitlePh')"
            :aria-label="t('flowDef.submitTitlePh')"
          />
        </el-form-item>
        <el-form-item :label="t('flowDef.fieldsJson')" prop="fields" required>
          <el-input
            v-model="graphSubmitFields"
            type="textarea"
            :rows="6"
            :placeholder="t('flowDef.fieldsJsonTip')"
            :aria-label="t('flowDef.fieldsJsonTip')"
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="cancelGraphSubmit">{{ t('common.cancel') }}</el-button>
        <el-button type="primary" :loading="graphSubmitting" @click="confirmGraphSubmit">
          {{ t('common.confirm') }}
        </el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, reactive, ref } from 'vue'
import type { FormInstance, FormRules } from 'element-plus'
import { useI18n } from 'vue-i18n'
import { ElMessage, ElMessageBox } from 'element-plus'
import { validateForm } from '@/utils/formValidate'
import {
  addFlowDefinition,
  editFlowDefinition,
  getFlowDefinition,
  listFlowDefinitions,
  publishFlowDefinition,
  submitGraphDoc,
  removeFlowDefinition,
  type FlowDefinition,
  type FlowGraphEdge,
  type FlowGraphNode,
  type FlowNodeType
} from '@/api/flow'
import {
  diffGraphs,
  parseGraphJson,
  validateGraph,
  type GraphDiff,
  type GraphValidationMessage
} from '../definition/flowGraph'
import { useDialogDirtyGuard } from '@/composables/useDialogDirtyGuard'
import { useRowActionGuard } from '@/composables/useRowActionGuard'
import { useUnsavedChangesGuard } from '@/composables/useUnsavedChangesGuard'
import { createLatestGuard } from '@/composables/latestRequest'
import { pageAfterEmptyResult } from '@/composables/useCrudTable'
import { confirmAction } from '@/utils/confirm'

const { t } = useI18n()

const MULTI_MODES = ['single', 'countersign', 'or_sign', 'weighted'] as const
const ACTIONS = ['delegate', 'countersign_add', 'countersign_del'] as const
const CONDITION_OPS = ['=', '!=', '>', '>=', '<', '<='] as const

const mode = ref<'list' | 'edit'>('list')
const rows = ref<FlowDefinition[]>([])
const total = ref(0)
const pageNum = ref(1)
const pageSize = ref(20)
const loading = ref(false)
/** 列表取数是否失败（与 `useCrudTable.loadError` 同语义，驱动 `ListEmpty` 的失败分支） */
const loadError = ref(false)
const query = ref({ flowCode: '' })

/** 列表与详情各一枚票据（b144）：翻页/搜索与「编辑」取详情是两条独立时间线，
 *  共用一枚会让"点开另一行"把在飞的列表请求也判成过期。 */
const listGuard = createLatestGuard()
const detailGuard = createLatestGuard()

const form = ref<FlowDefUpsertFormLike>({ flowCode: '', flowName: '', graphJson: '' })

/**
 * 节点编辑行（b477）：节点 id 是**可就地编辑的业务字段**，不能同时充当 v-for 的 key。
 *
 * 原实现 `:key="n.id"` 与 `@update:model-value="onNodeIdChange"` 同源：用户改 id 时每敲一个
 * 字符就写回 `node.id`，key 随之变化 ⇒ Vue 销毁并重建整张 el-card，输入框 DOM 被替换，
 * **焦点丢失**（每敲一个字都要重新点一次输入框）；把两个节点的 id 改成相同值（或都清空）
 * 时出现重复 key，两卡按 key 复用补丁，审批人/多签模式/阈值显示到错误行上。
 * 这与 b273 给边做的修复同族（那里用 `uiKey`），此处此前漏改。`uiKey` 仅用于前端 UI，
 * `buildGraphJson` 显式挑业务字段，不会外泄。
 */
interface NodeFormRow extends FlowGraphNode {
  uiKey: number
}
const formNodes = ref<NodeFormRow[]>([])
const formEdges = ref<EdgeFormRow[]>([])

/** b348：节点 id 改名联动边端点。v-model 直写时既有边仍持有旧 id——select 无匹配
 * option 显示裸旧值（无红标无提示），保存才报 edgeFromMissing 且满屏找不到该节点。 */
function onNodeIdChange(index: number, next: string | number) {
  const node = formNodes.value[index]
  if (!node) return
  const oldId = node.id
  const nextId = String(next)
  node.id = nextId
  if (!nextId || nextId === oldId) return
  for (const e of formEdges.value) {
    if (e.from === oldId) e.from = nextId
    if (e.to === oldId) e.to = nextId
  }
}

/** b348：删节点级联删引用它的边——否则孤儿端点以裸旧 id 留在画布上，
 * 保存校验（edgeFromMissing/edgeToMissing）报的 id 在节点列表里已不存在。 */
function removeNode(index: number) {
  const node = formNodes.value[index]
  if (!node) return
  const removedId = node.id
  formNodes.value.splice(index, 1)
  formEdges.value = formEdges.value.filter((e) => e.from !== removedId && e.to !== removedId)
}
const saving = ref(false)
const validationErrors = ref<GraphValidationMessage[]>([])
/**
 * 库里的 `graph_json` 读不出来（b157）。真时画布是**空图占位**而不是"这个流程没有节点"，
 * 且保存默认禁用——空画布 + 一次保存 = 把无法解析的原存储覆盖成空流程（不可逆）。
 */
const graphDirty = ref(false)
/** 用户显式勾选"知道原图读不出来，仍要用画布内容覆盖"（能力保留，默认安全） */
const graphOverwriteConfirmed = ref(false)

// 页面级未保存保护（b135）：设计器全部是内存态（节点/边/条件只在前端点「保存」时才落库），
// 改造前点侧栏、刷新、关标签、切回列表四条路径都会静默丢弃。基准在进入编辑态时拍，
// 比对口径与落库口径同源（buildGraphJson + flowCode/flowName），不另立启发式。
let editBaseline = ''
function currentSnapshot(): string {
  return JSON.stringify({ code: form.value.flowCode, name: form.value.flowName, graph: buildGraphJson() })
}
function markEditBaseline(): void {
  editBaseline = currentSnapshot()
}
const isEditDirty = (): boolean => mode.value === 'edit' && currentSnapshot() !== editBaseline
useUnsavedChangesGuard(isEditDirty, () => t('common.unsavedConfirm'))

const addEdgeOpen = ref(false)
// b229：两个独立 ref 合并为 reactive form，配合 el-form rules 消除"假星号"
const newEdgeForm = reactive({ from: '', to: '' })
const addEdgeFormRef = ref<FormInstance>()
/** 加连线的在途闸（b366）：本地动作没有接口兜重复，必须同步占位（见 `confirmAddEdge`） */
const addingEdge = ref(false)
const addEdgeRules: FormRules = {
  from: [{ required: true, message: () => t('flowDef.edgeFrom'), trigger: 'change' }],
  to: [{ required: true, message: () => t('flowDef.edgeTo'), trigger: 'change' }]
}
const clearNewEdge = () => {
  newEdgeForm.from = ''
  newEdgeForm.to = ''
}

// b342：打开入口统一收口（此前是模板里 `addEdgeOpen = true`）。el-dialog 无
// destroy-on-close、清值不触发 revalidate ⇒ "必填校验失败 → 取消 → 再打开"时
// 两个下拉自带红字（用户还没输入就被否定）。打开时清一次校验态。
function openAddEdge(): void {
  addEdgeOpen.value = true
  nextTick(() => addEdgeFormRef.value?.clearValidate())
}

// 关闭语义（b135）：新增边选了一端就按 Esc / 点遮罩原先会静默丢弃
const { beforeClose: beforeAddEdgeClose, cancel: cancelAddEdge } = useDialogDirtyGuard(
  addEdgeOpen,
  () => ({
    from: newEdgeForm.from,
    to: newEdgeForm.to
  }),
  // b196：取消（含 Esc/遮罩确认离开）后必须清空半填的端点。此前只在 confirmAddEdge
  // 成功路径清零，取消路径保留脏值——下次点「新增连线」时弹窗带着上次的起点/终点，
  // 若用户只改一端就确认，会建出一条指向错误节点的连线（保存即流程走向错误）。
  // onClosed 只在「确认离开」后触发，confirmAddEdge 直接置 false 不走这里（它自己清零），
  // 两条路径互不干扰。
  {
    onClosed: clearNewEdge
  }
)

const diffOpen = ref(false)
const diffCode = ref('')
const diff = ref<GraphDiff>()
/** 对比取数的在途/失败态与身份（b152）：抽屉里"没对比出来"和"取数失败"必须是两种界面 */
const diffLoading = ref(false)
const diffError = ref(false)
const diffBaseFlowId = ref<number | null>(null)
/**
 * 版本对比里**读不出图结构**的那一侧的 flowId（b157）。
 * 非空时抽屉给"无法对比"而不是空清单——后者与「两个版本没有差异」逐像素同形。
 */
const diffUnreadableIds = ref<number[]>([])
const diffGuard = createLatestGuard()

interface FlowDefUpsertFormLike {
  flowId?: number
  flowCode: string
  flowName: string
  graphJson: string
  remark?: string
}
/** 边的编辑形态（condition 拆为三控件 + hasCondition 开关） */
interface EdgeFormRow {
  from: string
  to: string
  hasCondition: boolean
  condField: string
  condOp: string
  condValue: string
  /**
   * b273：v-for 的**稳定 key**（仅前端 UI 用，`buildGraphJson` 落库面显式挑字段，不会外泄）。
   * 此前用列表 index 作 key 且支持中间删除（splice）——删中间一条边后，后续卡片按 index
   * 原位复用补丁，条件分支输入框的 DOM 态（焦点/校验闪动）与数据错配。b477 起节点行
   * 也改用同族的 `uiKey`（节点 id 可就地编辑，不能当 key，见 `NodeFormRow`）。
   */
  uiKey: number
}

/** uiKey 发号器：节点与边**共用**一个单调序列。
 *
 * b477：原先是边专用（`edgeUiKeySeq`/`nextEdgeUiKey`），节点行用业务 id 当 key（缺陷）。
 * 两族共用同一序列不会互相冲突（key 只在各自 v-for 内比较），但省掉第二个计数器——
 * 每多一个计数器就多一处"新加的类型忘了发号"的入口。
 */
let uiKeySeq = 0
function nextUiKey(): number {
  return ++uiKeySeq
}
/** b273 的历史命名保留（边骨架/详情装载等多处引用），语义 = `nextUiKey` */
const nextEdgeUiKey = nextUiKey

const diffEmpty = computed(() => {
  if (!diff.value) return true
  const d = diff.value
  return (
    d.addedNodes.length +
      d.removedNodes.length +
      d.changedNodes.length +
      d.addedEdges.length +
      d.removedEdges.length +
      d.changedEdges.length ===
    0
  )
})

// b303（同 Pagination 组件修复）：el-pagination 改 pageSize 且当前页超界时会连发
// size-change + current-change，两个事件都绑 load ⇒ 同参数双请求。同渲染周期合并：
// 本周期内多次触发只 load 一次（此时 v-model 的 pageNum/pageSize 已同步为最终值）；
// 跨事件循环的独立操作各自触发，不受影响。
let loadScheduled = false
function requestLoad(): void {
  if (loadScheduled) return
  loadScheduled = true
  nextTick(() => {
    loadScheduled = false
    void load()
  })
}

async function load(): Promise<void> {
  const ticket = listGuard.begin()
  loading.value = true
  try {
    const res = await listFlowDefinitions({
      pageNum: pageNum.value,
      pageSize: pageSize.value,
      flowCode: query.value.flowCode || undefined
    })
    if (!listGuard.isCurrent(ticket)) return
    // b473：手写分页不经全局 <pagination>，必须自己消费 x-page-num-clamped（同 dataRule）。
    // 纠正不重发：rows 本来就是边界页数据。
    const clamped = (res as unknown as { __pageNumClamped?: number }).__pageNumClamped
    if (typeof clamped === 'number' && clamped > 0 && clamped !== pageNum.value) {
      pageNum.value = clamped
    }
    rows.value = res.rows ?? []
    total.value = res.total ?? 0
    // b481：**删空回退**。`handleRemove` 删除成功后调本函数重取，而末页最后一条被删掉时
    // 响应是 `rows=[] / total>0` ⇒ 表格显示「暂无数据」而前面还有数据。
    // 本页是服务端分页，用 `pageAfterEmptyResult`（传 pageSize 一次性收敛到末页，不逐页 -1）。
    //
    // 为什么此前没被 `latestRequest.guard.test.ts` 的 B 规则抓到：那条规则的采集面要求
    // 页面**声明 `getList`**，而本页的取数函数叫 `load`（b140 实测同一族：4 个页面因函数名
    // 不叫 getList 而整页在视野外）。这正是本轮 F6 要处理的采集面缺口。
    const nextPage = pageAfterEmptyResult(pageNum.value, rows.value.length, total.value, pageSize.value)
    if (nextPage !== pageNum.value) {
      pageNum.value = nextPage
      // 收敛后必须重取末页数据——与 useCrudTable 同形（递归自己会 begin() 拿新票，
      // 外层票随之作废，含 finally 的 loading）。
      if (!listGuard.isCurrent(ticket)) return
      await load()
      return
    }
    loadError.value = false
  } catch {
    if (!listGuard.isCurrent(ticket)) return
    // 列表加载失败（网络/5xx）：全局拦截器已弹错误，吞掉 rejection 防 AxiosError
    // 冒泡进 ErrorBoundary 整页崩溃（r44 实证 dataset 同型缺陷）。
    // b140：但"吞掉"不等于"什么都不留"——此前失败与"真的没有流程"在屏幕上逐像素同形
    // （表格落默认「暂无数据」、无重试入口），运维会把一次网络抖动读成"这套环境没配流程"。
    // 现在与 `useCrudTable` 同口径：清空 + 置 loadError，由 `ListEmpty` 分岔成
    // 「加载失败 + 重试」；提示仍只由拦截器给一条，这里不再补第二条（b125 ⑤）。
    rows.value = []
    loadError.value = true
  } finally {
    if (listGuard.isCurrent(ticket)) loading.value = false
  }
}

function handleQuery(): void {
  pageNum.value = 1
  load()
}

async function openEdit(row?: FlowDefinition): Promise<void> {
  if (row) {
    // 竞态（b144）：连点两行的「编辑」时先发的响应可能后到，把 A 流程的节点画进 B 的画布。
    // 设计器是"读→派生可编辑态"，写错的不是显示而是用户接下来要保存的内容。
    const ticket = detailGuard.begin()
    try {
      const res = await getFlowDefinition(row.flowId)
      if (!detailGuard.isCurrent(ticket)) return
      const d = res.data
      form.value = {
        flowId: d?.flowId,
        flowCode: d?.flowCode ?? '',
        flowName: d?.flowName ?? '',
        graphJson: d?.graphJson ?? '',
        remark: d?.remark
      }
      const facts = parseGraphJson(d?.graphJson)
      graphDirty.value = facts.dirty
      graphOverwriteConfirmed.value = false
      if (facts.dirty) {
        // 读不出来时只清空画布并挂出可见原因（b133 ②：catch 清空是允许的，但必须同时标记未就绪）。
        // 不得把它显示成"这个流程没有节点"，也不得让它成为一个可以直接保存的状态。
        formNodes.value = []
        formEdges.value = []
      } else {
        formNodes.value = facts.graph.nodes.map((n: FlowGraphNode) => ({ ...n, uiKey: nextUiKey() }))
        formEdges.value = facts.graph.edges.map((e: FlowGraphEdge) => ({
          from: e.from,
          to: e.to,
          hasCondition: !!e.condition,
          condField: e.condition?.field ?? '',
          condOp: e.condition?.op ?? '=',
          condValue: e.condition?.value !== undefined ? String(e.condition.value) : '',
          uiKey: nextEdgeUiKey()
        }))
      }
    } catch (e) {
      // 拒绝不得逸出：此前点「编辑」撞上 5xx 会让整页被 ErrorBoundary 接管，用户看到的是
      // 「页面加载失败」而后端理由早已由拦截器提示过（b125 ⑤：同一次失败只许一条声音）。
      // 留在列表页，再点一次「编辑」即重试。
      if (import.meta.env.DEV) console.error('[flowDesigner] openEdit 详情读取失败:', e)
      return
    }
  } else {
    // 新建同样是"换查询身份"：此刻若有详情在飞，它带回来的节点必须不得盖进这张空画布
    detailGuard.invalidate()
    // 脏标记属于**上一次读**，不得跨身份残留（否则新建也会被误禁用保存，㉗ 的"换身份先丢快照"）
    graphDirty.value = false
    graphOverwriteConfirmed.value = false
    // 新建：缺省三节点骨架（start → 审批 → end）
    form.value = {
      flowCode: `flow_${Date.now()}`,
      flowName: t('flowDef.newDefinitionDefaultName'),
      graphJson: ''
    }
    const skeleton = defaultSkeleton()
    formNodes.value = skeleton.nodes
    formEdges.value = skeleton.edges
  }
  validationErrors.value = []
  mode.value = 'edit'
  markEditBaseline()
}

/** 返回列表：脏了先问一句（这是第四条会丢改动的路径，与路由/刷新/关标签同源） */
async function handleBack(): Promise<void> {
  if (!isEditDirty() || (await confirmAction(t('common.unsavedConfirm')))) {
    mode.value = 'list'
  }
}

/** 节点骨架行（含 UI 稳定 key；`buildGraphJson` 只挑业务字段） */
function nodeRow(node: FlowGraphNode): NodeFormRow {
  return { ...node, uiKey: nextUiKey() }
}

function nodeSkeleton(id: string): FlowGraphNode {
  return { id, type: 'approve', name: id, assignees: ['dept_leader'], multi: 'single' }
}

/** 边的骨架行（无连线条件） */
function edgeSkeletonRow(from: string, to: string): EdgeFormRow {
  return {
    from,
    to,
    hasCondition: false,
    condField: '',
    condOp: '=',
    condValue: '',
    uiKey: nextEdgeUiKey()
  }
}

/**
 * 标准骨架：新建与「原图读不出来 + 用户确认重建」共用这一份实现。
 * 写两遍必然漂（㉘），而这里漂的后果是"重建出来的流程"与"新建的流程"校验行为不一致。
 */
function defaultSkeleton(): { nodes: NodeFormRow[]; edges: EdgeFormRow[] } {
  return {
    nodes: [nodeRow({ id: 'start', type: 'start' }), nodeRow(nodeSkeleton('a1')), nodeRow({ id: 'end', type: 'end' })],
    edges: [edgeSkeletonRow('start', 'a1'), edgeSkeletonRow('a1', 'end')]
  }
}

/**
 * 「确认重建」勾选（b157）：勾选必须**有可达的效果**，否则它只是一个看着像出口的控件（⑯(c)）。
 * 原图读不出来时画布是空的，而工具栏没有"加开始节点"——空画布永远过不了
 * `validateGraph`（`startCountMustBeOne`），所以"确认后保存"这条路在只解除禁用是不够的：
 * 这里直接把标准骨架铺进画布，让用户接着补审批人与连线，真正把这一版流程重建出来。
 */
function onGraphOverwrite(confirmed: boolean): void {
  graphOverwriteConfirmed.value = confirmed
  if (!confirmed || !graphDirty.value || formNodes.value.length > 0) return
  const skeleton = defaultSkeleton()
  formNodes.value = skeleton.nodes
  formEdges.value = skeleton.edges
}

function addNode(type: FlowNodeType): void {
  const used = new Set(formNodes.value.map((n: FlowGraphNode) => n.id))
  let i = formNodes.value.length + 1
  while (used.has(type === 'end' ? `end${i > 1 ? i : ''}` : `${type}_${i}`)) i++
  const id = type === 'end' ? `end${i > 1 ? i : ''}` : `${type}_${i}`
  formNodes.value.push(nodeRow(type === 'end' ? { id, type: 'end' } : nodeSkeleton(id)))
}

async function confirmAddEdge(): Promise<void> {
  // b366：同步占闸必须早于 `await validateForm`（b140 项8 C2 同族，本文件此前漏了这一处）。
  // 加连线是**本地**动作（推一条边到 formEdges 并关窗），没有接口替它兜重复：
  // 两次点击都停在 validate 的 await 上、都还没置位 ⇒ 两条 from/to 完全相同的边进图，
  // 保存后持久化成两份；端点相同的边在图上重合，用户看不出哪条是多余的。
  // 模板的 `:loading="addingEdge"` 同时把它拉进 `busyGateOrder` 守卫的采集面。
  if (addingEdge.value) return
  addingEdge.value = true
  try {
    // b229：旧实现 `if (!from || !to) return` 在必填留空时零反馈、弹窗不关——
    // 假星号（required 无 prop/rules）让用户以为有校验。改走统一 validateForm：
    // 字段级红字 + focusFirstError 定位聚焦，不隐藏错误。
    if (!(await validateForm(addEdgeFormRef.value))) return
    formEdges.value.push({
      from: newEdgeForm.from,
      to: newEdgeForm.to,
      hasCondition: false,
      condField: '',
      condOp: '=',
      condValue: '',
      uiKey: nextEdgeUiKey()
    })
    addEdgeOpen.value = false
    clearNewEdge()
  } finally {
    addingEdge.value = false
  }
}

/** 表单 → graph_json（条件值按数字优先归型） */
function buildGraphJson(): string {
  const nodes: FlowGraphNode[] = formNodes.value.map((n: FlowGraphNode) => ({
    id: n.id,
    type: n.type,
    name: n.name,
    ...(n.type === 'approve'
      ? {
          assignees: n.assignees,
          multi: n.multi ?? 'single',
          threshold: n.threshold,
          actions: n.actions
        }
      : {})
  }))
  const edges: FlowGraphEdge[] = formEdges.value.map((e: EdgeFormRow) => ({
    from: e.from,
    to: e.to,
    ...(e.hasCondition && e.condField
      ? {
          condition: {
            field: e.condField,
            op: e.condOp as (typeof CONDITION_OPS)[number],
            value: /^\d+$/.test(e.condValue) ? Number(e.condValue) : e.condValue
          } as FlowGraphEdge['condition']
        }
      : {})
  }))
  return JSON.stringify({ nodes, edges })
}

async function handleSave(): Promise<void> {
  // 同步在途闸：按钮 :loading 要等下一次渲染才生效，同一拍连点/程序化二次触发必须在这里挡住。
  if (saving.value) return
  // 写侧的安全边界（b133 ①：按钮的 `:disabled` 是 UI 约定，函数首行这一判才是边界；两处都要有）：
  // 画布内容是"读不出来的原图 + 空占位"时，保存等于把原存储覆盖成空流程，不可逆。
  if (graphDirty.value && !graphOverwriteConfirmed.value) {
    ElMessage.error(t('flowDef.graphUnreadableBlocked'))
    return
  }
  const graph: { nodes: FlowGraphNode[]; edges: FlowGraphEdge[] } = JSON.parse(buildGraphJson())
  // b477：表单态校验——勾了"有边条件"但字段名留空时，`buildGraphJson` 只挑
  // `hasCondition && condField` 的边，于是这条边**静默落库为无条件边**：界面显示带条件、
  // 引擎却无条件走该分支，且 `validateGraph` 看不到（它只校验已存在的 condition）。
  // 必须在 build 之后、保存之前把"想设条件却没设成"作为可见错误拦下。
  const missingCondField = formEdges.value
    .filter((e) => e.hasCondition && !e.condField.trim())
    .map((e) => ({
      // 键放在 `flowDef.*` 顶层而非 `flowDef.validate.*`：后者是**纯函数** `validateGraph`
      // 的产出域，`flowGraph.test.ts` 有一条"语言包里不得有纯函数从未产出的死消息"的守卫；
      // 本判据读的是编辑器表单态（hasCondition/condField），产地在页面，不在纯函数里。
      key: 'flowDef.edgeConditionFieldRequired',
      params: { from: e.from, to: e.to }
    }))
  const result = validateGraph(graph)
  validationErrors.value = [...missingCondField, ...result.errors]
  if (!result.ok || missingCondField.length > 0) {
    ElMessage.error(t('flowDef.graphInvalid'))
    return
  }
  if (!form.value.flowCode || !form.value.flowName) {
    ElMessage.warning(t('flowDef.codeNameRequired'))
    return
  }
  saving.value = true
  try {
    form.value.graphJson = JSON.stringify(graph)
    if (form.value.flowId) await editFlowDefinition(form.value)
    else await addFlowDefinition(form.value)
    ElMessage.success(t('common.operationSuccess'))
    mode.value = 'list'
    load()
  } catch {
    // 保存失败（如 flow_code 唯一约束 400）：拦截器已弹错，保持表单打开修正重试，
    // 吞 rejection 防 ErrorBoundary 整页崩溃（r44 实证 dataset 同型缺陷）
  } finally {
    saving.value = false
  }
}

/**
 * 行内写动作（发布 / 删除）的互斥闸（b152）。
 *
 * 原先两处都没有任何在途状态：连点两次会弹两个确认框，依次确认就发两次布、
 * 删两次（第二次是对已删行的 404，而屏幕上第一遍已经成功）。
 * 这里用的是仓内既有单一实现——`busy` 是**同步** Set，占位在 `await confirm()` 之前，
 * 所以第二次点击连确认框都不会再弹；`runningIds` 只负责按钮的 loading。
 */
const { runningIds: rowRunning, guarded: guardRowAction } = useRowActionGuard<number>((flowId, e) => {
  // 拦截器已提示；这里只留可归因的 DEV 日志，保持列表可继续操作，不得整页崩溃
  if (import.meta.env.DEV) console.error('[flowDesigner] row action failed:', flowId, e)
})

async function handlePublish(row: FlowDefinition): Promise<void> {
  await guardRowAction(
    row.flowId,
    () => ElMessageBox.confirm(t('flowDef.publishConfirm'), t('common.warning'), { type: 'warning' }),
    async () => {
      const res = await publishFlowDefinition(row.flowId)
      ElMessage.success(t('flowDef.publishDone', { version: res.data?.version ?? '' }))
      load()
    }
  )
}

// ==================== 批次十七：提交测试单据（按图推进体验入口） ====================
const graphSubmitOpen = ref(false)
const graphSubmitting = ref(false)
const graphSubmitCode = ref('')
const graphSubmitTitle = ref('')
const graphSubmitFields = ref('{\n  "days": 5\n}')
// 同 b229 F1：required 只画星号不拦提交，这里补真实 rules + 字段级红字。
// 表单模型用 computed 包住现有 ref，避免改坏 dirty guard 的取值形状。
const graphSubmitForm = computed(() => ({ title: graphSubmitTitle.value, fields: graphSubmitFields.value }))
const graphSubmitFormRef = ref<FormInstance>()
const graphSubmitRules: FormRules = {
  title: [{ required: true, whitespace: true, message: () => t('flowDef.submitTitleRequired'), trigger: 'blur' }],
  fields: [{ required: true, whitespace: true, message: () => t('flowDef.fieldsJsonInvalid'), trigger: 'blur' }]
}

// 关闭语义（b135）：单据标题 / 字段 JSON 改了一半按 Esc、点遮罩原先会静默丢弃
const { beforeClose: beforeGraphSubmitClose, cancel: cancelGraphSubmit } = useDialogDirtyGuard(graphSubmitOpen, () => ({
  title: graphSubmitTitle.value,
  fields: graphSubmitFields.value
}))

function openGraphSubmit(row: FlowDefinition): void {
  graphSubmitCode.value = row.flowCode
  graphSubmitTitle.value = t('flowDef.submitTitleDefault', { code: row.flowCode })
  graphSubmitFields.value = '{\n  "days": 5\n}'
  graphSubmitFormRef.value?.clearValidate()
  graphSubmitOpen.value = true
}

async function confirmGraphSubmit(): Promise<void> {
  if (graphSubmitting.value) return
  // b231（busyGateGuard）：占闸必须是函数体第一件事——校验/JSON 解析里都有 await，
  // 旧写法在它们之后才置 graphSubmitting=true，两次点击都停在 await 上、都还没占闸 ⇒
  // 同一份单据提交两次。同步早退 + 占闸后，第二次点击在这里就被挡回（:loading 只是下一帧的视觉反馈）。
  graphSubmitting.value = true
  try {
    // 兜底判据与 rules 同口径：表单实例未挂载时仍不许空标题出站。
    if (!graphSubmitTitle.value.trim()) {
      ElMessage.warning(t('flowDef.submitTitleRequired'))
      return
    }
    if (graphSubmitFormRef.value?.validate && !(await validateForm(graphSubmitFormRef.value))) return
    let fields: Record<string, unknown>
    try {
      const parsed: unknown = JSON.parse(graphSubmitFields.value)
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        throw new Error('not an object')
      }
      fields = parsed as Record<string, unknown>
    } catch {
      ElMessage.warning(t('flowDef.fieldsJsonInvalid'))
      return
    }
    const res = await submitGraphDoc({
      flowCode: graphSubmitCode.value,
      title: graphSubmitTitle.value.trim(),
      fields
    })
    ElMessage.success(t('flowDef.submitOk'))
    graphSubmitOpen.value = false
    void res
  } catch {
    // 提交失败：拦截器已弹错，保持对话框打开修正重试（吞 rejection 防整页崩溃）
  } finally {
    graphSubmitting.value = false
  }
}

async function handleRemove(row: FlowDefinition): Promise<void> {
  await guardRowAction(
    row.flowId,
    () => ElMessageBox.confirm(t('flowDef.removeConfirm'), t('common.warning'), { type: 'warning' }),
    async () => {
      await removeFlowDefinition(row.flowId)
      ElMessage.success(t('common.operationSuccess'))
      load()
    }
  )
}

/**
 * 是否显示"发布"按钮（b564）：
 * - 已发布 latest 可继续发布下一版本；
 * - 新建草稿 isLatest='0'，在尚无同租户同编码 latest 时也可发布（否则新流程永远没有发布入口，
 *   add 的草稿恒为 is_latest='0'，而旧条件只认 '1' 形成死锁）；
 * - 同编码已有 other latest 后的历史草稿不可再发布（后端同样 400 拦截，避免撞版本唯一索引）。
 */
function isPublishable(row: FlowDefinition): boolean {
  if (row.isLatest === '1') return true
  if (row.status !== '0') return false
  return !rows.value.some(
    (r: FlowDefinition) => r.tenantId === row.tenantId && r.flowCode === row.flowCode && r.isLatest === '1'
  )
}

/** 版本对比：历史版本 vs 同 code 最新版本 */
async function openDiff(row: FlowDefinition): Promise<void> {
  diffCode.value = row.flowCode
  const sameCode = rows.value.filter((r: FlowDefinition) => r.tenantId === row.tenantId && r.flowCode === row.flowCode)
  const latest = sameCode.find((r: FlowDefinition) => r.isLatest === '1')
  if (!latest || latest.flowId === row.flowId) {
    ElMessage.info(t('flowDef.diffNoOlderVersion'))
    return
  }
  // 换身份先丢快照再开抽屉（㉗）：原先取数成功才 `diffOpen = true`，加载期间屏幕上
  // 毫无反应，而两次连点（不同版本）会让后到的旧响应盖掉新一次的对比结果。
  const ticket = diffGuard.begin()
  diffBaseFlowId.value = row.flowId
  diff.value = undefined
  diffError.value = false
  diffUnreadableIds.value = []
  diffOpen.value = true
  diffLoading.value = true
  try {
    const [oldRes, newRes] = await Promise.all([getFlowDefinition(row.flowId), getFlowDefinition(latest.flowId)])
    if (!diffGuard.isCurrent(ticket)) return
    const oldFacts = parseGraphJson(oldRes.data?.graphJson)
    const newFacts = parseGraphJson(newRes.data?.graphJson)
    // 有一侧读不出来 ⇒ 对比**没有做**，不是"做了且没有差异"（b133 ③ / ㉗：把"证不了"写成"相同"
    // 就是界面在撒谎，而这句话的代价是用户据此认定两个版本一致）。脏侧的 flowId 点名出来，
    // 让运维知道该去查哪一行，而不是只说一句"对比失败"。
    if (oldFacts.dirty || newFacts.dirty) {
      diffUnreadableIds.value = [...(oldFacts.dirty ? [row.flowId] : []), ...(newFacts.dirty ? [latest.flowId] : [])]
    } else {
      diff.value = diffGraphs(oldFacts.graph, newFacts.graph)
    }
  } catch (e) {
    // 拒绝必须落在这里：`openDiff` 是行内点击处理器，逸出的拒绝会交给 ErrorBoundary
    // 把整页换成交底（b90 ④ / b126 ⑤ 的同一条）
    if (!diffGuard.isCurrent(ticket)) return
    diffError.value = true
    if (import.meta.env.DEV) console.error('[flowDesigner] diff:', e)
  } finally {
    if (diffGuard.isCurrent(ticket)) diffLoading.value = false
  }
}

/** 重新取本次对比（失败出口用）：按当初点进来的那一版本重跑，而不是重找"最新" */
function retryDiff(): void {
  const row = rows.value.find((r: FlowDefinition) => r.flowId === diffBaseFlowId.value)
  if (!row) {
    // 列表已刷新且该版本不在当前页：无法重取，只提示不静默
    ElMessage.info(t('flowDef.diffRowNotAvailable'))
    return
  }
  void openDiff(row)
}

onMounted(load)
</script>

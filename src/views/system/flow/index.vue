<template>
  <div class="app-container">
    <!-- 待办数量红点提示 -->
    <el-alert
      v-if="pendingCount > 0"
      :title="t('flow.pendingAlert', { count: pendingCount })"
      type="warning"
      show-icon
      class="mb12"
      :closable="false"
    />

    <el-tabs v-model="activeTab" @tab-change="handleTabChange">
      <!-- ============ 我的待办 ============ -->
      <el-tab-pane :label="t('flow.tabTodo')" name="todo">
        <!-- 刷新失败但上一份行集还在：横幅声明"屏上是几点的数据"并给重试入口。
             静默显示旧快照 = 把"刷新失败"伪装成"数据没变化"（b109 的第三断面）。 -->
        <el-alert
          v-if="todoStale"
          type="warning"
          show-icon
          :closable="false"
          class="mb8"
          :title="t('common.staleDataHintAt', { time: formatClockTime(todoLastSuccessAt) })"
        >
          <template #default>
            <el-button link type="primary" size="small" @click="loadTodo">{{ t('common.retry') }}</el-button>
          </template>
        </el-alert>
        <el-table v-loading="loading" :data="todoRows">
          <el-table-column :label="t('flow.colTitle')" prop="title" show-overflow-tooltip />
          <el-table-column :label="t('flow.colApplicant')" prop="applicantName" width="110" />
          <el-table-column :label="t('flow.colNode')" prop="nodeName" width="150" />
          <el-table-column :label="t('flow.colType')" width="100">
            <template #default="{ row }">
              <!-- 待办行 taskType 是引擎四模式定格值（NodeSpec::task_type），
                   single 以外的会签族一律高亮 -->
              <el-tag :type="row.taskType === 'single' ? 'primary' : 'warning'">
                {{ flowTypeLabel(row.taskType) }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column :label="t('flow.colDue')" width="170">
            <template #default="{ row }">
              <span :class="{ 'flow-overdue': isOverdue(row as SysFlowTask) }">{{ parseTime(row.dueAt) || '-' }}</span>
            </template>
          </el-table-column>
          <el-table-column :label="t('common.column.operation')" width="400" :fixed="opFixed">
            <template #default="{ row }">
              <el-button link type="success" icon="Check" @click="openAct(row as SysFlowTask, 'approve')">
                {{ t('flow.actApprove') }}
              </el-button>
              <el-button link type="danger" icon="Close" @click="openAct(row as SysFlowTask, 'reject')">
                {{ t('flow.actReject') }}
              </el-button>
              <el-button link type="primary" icon="Position" @click="openAct(row as SysFlowTask, 'transfer')">
                {{ t('flow.actTransfer') }}
              </el-button>
              <!-- 加签（W-3）：当前节点追加会签审批人，节点由单审升级为会签 -->
              <el-button link type="warning" icon="UserFilled" @click="openAct(row as SysFlowTask, 'countersign')">
                {{ t('flow.actCountersign') }}
              </el-button>
              <!-- 减签（G-02 M2）：移除本节点一名审批人；节点至少剩一名有效审批人，
                   否则后端 400 防线（与 designer 的 countersign_del 动作白名单同源） -->
              <el-button
                v-if="row.taskType !== 'single'"
                link
                type="warning"
                icon="RemoveFilled"
                @click="openAct(row as SysFlowTask, 'countersignDel')"
              >
                {{ t('flow.actCountersignDel') }}
              </el-button>
              <el-button link icon="View" @click="openDetail(row as SysFlowTask)">
                {{ t('common.detail') }}
              </el-button>
            </template>
          </el-table-column>
          <template #empty><list-empty :load-error="todoLoadError" @retry="loadTodo" /></template>
        </el-table>
        <pagination
          v-show="todoTotal > 0"
          v-model:page="todoQuery.pageNum"
          v-model:limit="todoQuery.pageSize"
          :total="todoTotal"
          @pagination="loadTodo"
        />
      </el-tab-pane>

      <!-- ============ 我发起的单据 ============ -->
      <el-tab-pane :label="t('flow.tabMine')" name="mine">
        <el-button type="primary" icon="Plus" class="mb8" @click="openSubmit">
          {{ t('flow.btnSubmit') }}
        </el-button>
        <el-alert
          v-if="mineStale"
          type="warning"
          show-icon
          :closable="false"
          class="mb8"
          :title="t('common.staleDataHintAt', { time: formatClockTime(mineLastSuccessAt) })"
        >
          <template #default>
            <el-button link type="primary" size="small" @click="loadMine">{{ t('common.retry') }}</el-button>
          </template>
        </el-alert>
        <el-table v-loading="loading" :data="mineRows">
          <el-table-column :label="t('flow.colTitle')" prop="title" show-overflow-tooltip />
          <el-table-column :label="t('flow.colLeaveType')" width="100">
            <template #default="{ row }">
              {{ leaveTypeLabel(row.leaveType) }}
            </template>
          </el-table-column>
          <el-table-column :label="t('flow.colDays')" prop="days" width="80" />
          <el-table-column :label="t('flow.colMode')" width="110">
            <template #default="{ row }">{{ flowTypeLabel(row.flowMode) }}</template>
          </el-table-column>
          <el-table-column :label="t('flow.colStatus')" width="100">
            <template #default="{ row }">
              <dict-tag :options="sys_flow_task_status" :value="row.status" />
            </template>
          </el-table-column>
          <el-table-column :label="t('flow.colRound')" prop="currentRound" width="80" />
          <el-table-column :label="t('common.column.operation')" width="200" :fixed="opFixed">
            <template #default="{ row }">
              <el-button
                v-if="row.status === 'pending' && row.applicantId === userId"
                link
                type="warning"
                icon="RefreshLeft"
                :loading="docActionLoadingIds.includes(row.docId)"
                @click="handleWithdraw(row as FlowDemoDoc)"
              >
                {{ t('flow.actWithdraw') }}
              </el-button>
              <el-button
                v-if="row.status !== 'pending' && row.applicantId === userId"
                link
                type="primary"
                icon="RefreshRight"
                :loading="docActionLoadingIds.includes(row.docId)"
                @click="handleResubmit(row as FlowDemoDoc)"
              >
                {{ t('flow.actResubmit') }}
              </el-button>
            </template>
          </el-table-column>
          <template #empty><list-empty :load-error="mineLoadError" @retry="loadMine" /></template>
        </el-table>
        <pagination
          v-show="mineTotal > 0"
          v-model:page="mineQuery.pageNum"
          v-model:limit="mineQuery.pageSize"
          :total="mineTotal"
          @pagination="loadMine"
        />
      </el-tab-pane>

      <!-- ============ 我的已办（我作为审批人处理过的流水） ============ -->
      <el-tab-pane :label="t('flow.tabDone')" name="done">
        <el-alert
          v-if="doneStale"
          type="warning"
          show-icon
          :closable="false"
          class="mb8"
          :title="t('common.staleDataHintAt', { time: formatClockTime(doneLastSuccessAt) })"
        >
          <template #default>
            <el-button link type="primary" size="small" @click="loadDone">{{ t('common.retry') }}</el-button>
          </template>
        </el-alert>
        <el-table v-loading="loading" :data="doneRows">
          <el-table-column :label="t('flow.colTitle')" width="220" show-overflow-tooltip>
            <template #default="{ row }">{{ row.title || '-' }}</template>
          </el-table-column>
          <el-table-column :label="t('flow.colBizId')" prop="bizId" width="90" />
          <el-table-column :label="t('flow.colAction')" width="100">
            <template #default="{ row }">
              <el-tag :type="row.action === 'approve' ? 'success' : 'danger'">
                {{ row.action === 'approve' ? t('flow.actApproveShort') : t('flow.actRejectShort') }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column :label="t('flow.colRound')" prop="roundNo" width="80" />
          <el-table-column :label="t('flow.colComment')" prop="comment" show-overflow-tooltip />
          <el-table-column :label="t('flow.colActedAt')" prop="actedAt" width="170">
            <template #default="scope">
              <span>{{ parseTime(scope.row.actedAt) }}</span>
            </template>
          </el-table-column>
          <template #empty><list-empty :load-error="doneLoadError" @retry="loadDone" /></template>
        </el-table>
        <pagination
          v-show="doneTotal > 0"
          v-model:page="doneQuery.pageNum"
          v-model:limit="doneQuery.pageSize"
          :total="doneTotal"
          @pagination="loadDone"
        />
      </el-tab-pane>

      <!-- ============ 全部单据（管理视图） ============ -->
      <el-tab-pane v-if="isManager" :label="t('flow.tabAll')" name="all">
        <el-row :gutter="10" class="mb8">
          <el-col :span="1.5">
            <el-button type="warning" plain icon="Download" :loading="exporting" @click="handleExport">
              {{ t('flow.btnExport') }}
            </el-button>
          </el-col>
          <el-col :span="1.5">
            <el-button type="warning" plain icon="Timer" :loading="asyncExporting" @click="handleAsyncExport">
              {{ t('common.asyncExport') }}
            </el-button>
          </el-col>
        </el-row>
        <el-alert
          v-if="allStale"
          type="warning"
          show-icon
          :closable="false"
          class="mb8"
          :title="t('common.staleDataHintAt', { time: formatClockTime(allLastSuccessAt) })"
        >
          <template #default>
            <el-button link type="primary" size="small" @click="loadAll">{{ t('common.retry') }}</el-button>
          </template>
        </el-alert>
        <el-table v-loading="loading" :data="allRows">
          <el-table-column :label="t('flow.colTitle')" prop="title" show-overflow-tooltip />
          <el-table-column :label="t('flow.colApplicant')" prop="applicantName" width="110" />
          <el-table-column :label="t('flow.colLeaveType')" width="100">
            <template #default="{ row }">
              {{ leaveTypeLabel(row.leaveType) }}
            </template>
          </el-table-column>
          <el-table-column :label="t('flow.colDays')" prop="days" width="80" />
          <el-table-column :label="t('flow.colStatus')" width="100">
            <template #default="{ row }">
              <dict-tag :options="sys_flow_task_status" :value="row.status" />
            </template>
          </el-table-column>
          <el-table-column :label="t('flow.colRound')" prop="currentRound" width="80" />
          <template #empty><list-empty :load-error="allLoadError" @retry="loadAll" /></template>
        </el-table>
        <pagination
          v-show="allTotal > 0"
          v-model:page="allQuery.pageNum"
          v-model:limit="allQuery.pageSize"
          :total="allTotal"
          @pagination="loadAll"
        />
      </el-tab-pane>
    </el-tabs>

    <!-- ============ 提交对话框 ============ -->
    <el-dialog
      v-model="submitOpen"
      :title="t('flow.submitTitle')"
      width="min(90%, 520px)"
      append-to-body
      :before-close="beforeSubmitClose"
    >
      <el-form ref="submitRef" :model="submitForm" :rules="submitRules" label-width="90px">
        <el-form-item :label="t('flow.formTitle')" prop="title">
          <el-input v-model="submitForm.title" :maxlength="200" />
        </el-form-item>
        <el-form-item :label="t('flow.formLeaveType')" prop="leaveType">
          <el-select :aria-label="t('flow.formLeaveType')" v-model="submitForm.leaveType" class="w-full">
            <el-option :label="t('flow.leave.annual')" value="annual" />
            <el-option :label="t('flow.leave.sick')" value="sick" />
            <el-option :label="t('flow.leave.personal')" value="personal" />
          </el-select>
        </el-form-item>
        <el-form-item :label="t('flow.formDays')" prop="days">
          <el-input-number
            :model-value="submitForm.days"
            :min="1"
            :max="365"
            @update:model-value="submitForm.days = $event ?? 1"
          />
        </el-form-item>
        <el-form-item :label="t('flow.formMode')" prop="flowMode">
          <el-radio-group :model-value="submitForm.flowMode" @update:model-value="setFlowMode">
            <el-radio value="single">{{ t('flow.typeSingle') }}</el-radio>
            <el-radio value="countersign">{{ t('flow.typeCountersign') }}</el-radio>
            <el-radio value="or_sign">{{ t('flow.typeOrSign') }}</el-radio>
            <el-radio value="weighted">{{ t('flow.typeWeighted') }}</el-radio>
          </el-radio-group>
        </el-form-item>
        <el-form-item :label="t('flow.formReason')" prop="reason">
          <el-input v-model="submitForm.reason" type="textarea" :rows="3" :maxlength="500" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="cancelSubmit">{{ t('common.cancel') }}</el-button>
        <el-button type="primary" :loading="submitting" @click="handleSubmit">
          {{ t('common.confirm') }}
        </el-button>
      </template>
    </el-dialog>

    <!-- ============ 审批动作对话框 ============ -->
    <el-dialog
      v-model="actOpen"
      :title="actTitle"
      width="min(90%, 460px)"
      append-to-body
      :before-close="beforeActClose"
    >
      <el-form label-width="90px">
        <el-form-item v-if="!needsTargetUser" :label="t('flow.formComment')">
          <el-input v-model="actComment" type="textarea" :rows="3" :maxlength="500" />
        </el-form-item>
        <el-form-item v-else :label="t('flow.formToUser')">
          <el-select
            :aria-label="t('flow.formToUser')"
            v-model="actToUserId"
            remote
            filterable
            clearable
            :remote-method="searchUsersDebounced"
            :loading="userSearching"
            :placeholder="actAction === 'countersignDel' ? t('flow.phToUserDel') : t('flow.phToUser')"
            class="!w-full"
          >
            <el-option
              v-for="u in userOptions"
              :key="u.userId"
              :label="`${u.nickName}(${u.userName})`"
              :value="u.userId!"
            />
          </el-select>
          <!-- b134：候选源失败/截断必须可见（空下拉不得冒充"没有匹配用户"） -->
          <div
            v-if="userSearchError"
            class="mt-1 text-xs leading-snug text-[var(--el-color-danger)]"
            data-test="flow-user-search-error"
          >
            {{ t('flow.userOptionsFailed') }}
            <el-button link type="primary" size="small" @click="retryUserSearch">{{ t('common.retry') }}</el-button>
          </div>
          <div
            v-else-if="userTruncated"
            class="mt-1 text-xs leading-snug text-[var(--el-color-warning)]"
            data-test="flow-user-truncated"
          >
            {{ t('common.optionsTruncated', { count: userOptions.length, total: userTotal }) }}
          </div>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="cancelAct">{{ t('common.cancel') }}</el-button>
        <el-button type="primary" :loading="acting" @click="handleAct">
          {{ t('common.confirm') }}
        </el-button>
      </template>
    </el-dialog>

    <!-- ============ 详情 / 时间线对话框 ============ -->
    <el-dialog v-model="detailOpen" :title="t('flow.detailTitle')" width="min(90%, 640px)" append-to-body>
      <el-descriptions v-if="detail" :column="2" border size="small">
        <el-descriptions-item :label="t('flow.colTitle')" :span="2">
          {{ detail.doc?.title }}
        </el-descriptions-item>
        <el-descriptions-item :label="t('flow.colLeaveType')">
          {{ detail.doc ? leaveTypeLabel(detail.doc.leaveType) : '-' }}
        </el-descriptions-item>
        <el-descriptions-item :label="t('flow.colDays')">
          {{ detail.doc?.days }}
        </el-descriptions-item>
        <el-descriptions-item :label="t('flow.formReason')" :span="2">
          {{ detail.doc?.reason || '-' }}
        </el-descriptions-item>
      </el-descriptions>
      <el-divider content-position="left">{{ t('flow.timeline') }}</el-divider>
      <el-timeline v-if="detail && detail.timeline.length">
        <el-timeline-item
          v-for="log in detail.timeline"
          :key="log.logId"
          :type="timelineType(log.action)"
          :timestamp="log.actedAt ? (parseTime(log.actedAt) ?? '') : ''"
        >
          <b>{{ t(`flow.action.${log.action}`) }}</b>
          <span v-if="log.nodeSeq" class="ml-2">#{{ log.nodeSeq }}</span>
          <div v-if="log.comment" class="text-xs text-text-secondary">{{ log.comment }}</div>
        </el-timeline-item>
      </el-timeline>
      <el-empty v-else :description="t('common.noData')" :image-size="60" />
    </el-dialog>
  </div>
</template>

<script setup name="Flow" lang="ts">
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { useAliveGuard } from '@/composables/useAliveGuard'
import { ElMessage } from 'element-plus'
import { useI18n } from 'vue-i18n'
import { useDict } from '@/utils/dict'
import { parseDateInput, selectDictLabel } from '@/utils/stepby'
import { validateForm } from '@/utils/formValidate'
import { createLatestGuard } from '@/composables/latestRequest'
import { useRemoteOptions } from '@/composables/useRemoteOptions'
import { useDialogDirtyGuard } from '@/composables/useDialogDirtyGuard'
import { useRowActionGuard } from '@/composables/useRowActionGuard'
import { useActivatedEvents } from '@/composables/useActivatedEvents'
import { wsService } from '@/utils/websocket'
import { download } from '@/utils/request'
import { submitAsyncExport } from '@/api/system/asyncExport'
import { formatClockTime } from '@/utils'
import { confirmAction } from '@/utils/confirm'
import { checkPermi } from '@/utils/permission'
import useUserStore from '@/store/modules/user'
import {
  listFlowTodo,
  listFlowMine,
  listFlowDone,
  listFlowAll,
  flowPendingCount,
  getFlowTaskDetail,
  submitFlowDemo,
  resubmitFlowDemo,
  withdrawFlowDemo,
  actFlowTask,
  countersignAddFlowTask,
  countersignDelFlowTask,
  type SysFlowTask,
  type FlowDoneVo,
  type FlowDemoDoc,
  type FlowTaskDetail,
  type FlowPageQuery
} from '@/api/flow'
import { listUser } from '@/api/system/user'
import type { SysUser } from '@/types'
import type { FlowActionForm } from '@/api/flow'
import type { TabPaneName } from 'element-plus'
import { writeRefField } from '@/utils/epModel'

const { t } = useI18n()
const userStore = useUserStore()
const userId = computed(() => Number(userStore.id ?? 0))
// 管理视图 tab 依赖权限键 system:flow:list（与 v-hasPermi 同一判定入口：checkPermi 内部
// 处理超管 `*:*:*`，前端不得各自手写 includes——两处口径必然漂移）
const isManager = computed(() => checkPermi(['system:flow:list']))

const activeTab = ref<TabPaneName>('todo')
// 四个 tab 共用一张表，但**可能并发加载**（切页签 + 翻页 + 提交后刷新）：
// 共享布尔量会被先完成的那条清掉，让另一张表在飞时转圈消失。改计数为 0 才熄灭。
const pendingLoads = ref(0)
const loading = computed(() => pendingLoads.value > 0)
const pendingCount = ref(0)
// 每个列表各自的请求序号：翻页/筛选快速切换时，**旧响应不得覆盖新响应**
// （否则页码停在第 2 页、表格显示第 1 页的数据，且总条数也对不上）。
const listGuards = {
  todo: createLatestGuard(),
  mine: createLatestGuard(),
  done: createLatestGuard(),
  all: createLatestGuard()
}
// b183：连点两行「详情」时先发的响应后到会把 A 的任务详情填进 B 的抽屉（显示错对象）。
// 详情与四个列表是独立时间线，单独一枚守卫。
const detailGuard = createLatestGuard()
// b339：WS `flowTodo` 每收到一帧就 reload 待办计数，多帧连发时并发请求乱序落地
// 会让角标停在旧值（实际 0 却显示 3）。计数不在四个列表的守卫面内，单独一枚。
const pendingCountGuard = createLatestGuard()

// W-17 移动端：窄屏下取消操作列右侧固定，避免遮挡内容
const isNarrow = ref(false)
let mq: MediaQueryList | null = null
const onMqChange = (e: MediaQueryListEvent) => {
  isNarrow.value = e.matches
}
const opFixed = computed<'right' | false>(() => (isNarrow.value ? false : 'right'))

const todoQuery = ref<FlowPageQuery>({ pageNum: 1, pageSize: 10 })
const mineQuery = ref<FlowPageQuery>({ pageNum: 1, pageSize: 10 })
const doneQuery = ref<FlowPageQuery>({ pageNum: 1, pageSize: 10 })
const allQuery = ref<FlowPageQuery>({ pageNum: 1, pageSize: 10 })
const todoRows = ref<SysFlowTask[]>([])
const mineRows = ref<FlowDemoDoc[]>([])
const doneRows = ref<FlowDoneVo[]>([])
const allRows = ref<FlowDemoDoc[]>([])
const todoTotal = ref(0)
const mineTotal = ref(0)
const doneTotal = ref(0)
const allTotal = ref(0)
// b140：取数失败时**保留上一份行集**（清空会把"加载失败"伪装成"没有数据"），
// 但屏上留着的是旧快照这件事必须让用户看见——于是每 tab 各自记
// 失败标志与最近一次成功时刻，横幅写"是几点的数据"并给重试入口。
const todoLoadError = ref(false)
const mineLoadError = ref(false)
const doneLoadError = ref(false)
const allLoadError = ref(false)
const todoLastSuccessAt = ref<number | null>(null)
const mineLastSuccessAt = ref<number | null>(null)
const doneLastSuccessAt = ref<number | null>(null)
const allLastSuccessAt = ref<number | null>(null)
// "陈旧"只在**有旧数据可留**时成立；从未成功过则走表格空态的失败分支（list-empty）
const todoStale = computed(() => todoLoadError.value && todoRows.value.length > 0)
const mineStale = computed(() => mineLoadError.value && mineRows.value.length > 0)
const doneStale = computed(() => doneLoadError.value && doneRows.value.length > 0)
const allStale = computed(() => allLoadError.value && allRows.value.length > 0)

// 审批状态/请假类型走字典中心（sys_flow_task_status / sys_flow_leave_type，迁移 70 段双语种子；
// useDict 按 locale 自动选 dict_label / dict_label_en，字典中心改动即时生效——与 notice/task 页面同惯例）
const { sys_flow_task_status, sys_flow_leave_type } = useDict('sys_flow_task_status', 'sys_flow_leave_type')
// b447：请假类型文案走 `selectDictLabel`，不再手写 `.find(...)?.label ?? value`。
//
// 缺陷本体是**同页两套判据**：`status` 列走 `<dict-tag>`（组件内部按 `pickDictRow`
// 选行，b446 已收敛），`leaveType` 却手写 `find` 取**首个匹配**。`sys_dict_data` 允许
// 同 `(dict_type, dict_value)` 多行（真机 `sys_normal_disable/0` 就有两行），一旦
// `sys_flow_leave_type` 也出现重复值，两列会在同一张表里按不同规则选行——文案取首行、
// 标签取信息更全的那行，拼出字典里不存在的组合（与 b446 主案 C 逐字同形）。
// 「现在库里没有重复值」不是理由：那正是"碰巧没坏"而非"结构上不能坏"。
//
// 未命中回落到**原值**而非空串（`selectDictLabel` 的既有语义，与服务端
// `dict_label_or_code` 一致），未知 code 至少可诊断。
const leaveTypeLabel = (value: string) => selectDictLabel(sys_flow_leave_type.value, value)

// 引擎四模式标签：待办行的 taskType 与单据的 flowMode 同源（NodeSpec::task_type）
const flowTypeLabel = (value: string) =>
  (
    ({
      single: t('flow.typeSingle'),
      countersign: t('flow.typeCountersign'),
      or_sign: t('flow.typeOrSign'),
      weighted: t('flow.typeWeighted')
    }) as Record<string, string>
  )[value] ?? value

const isOverdue = (row: SysFlowTask) => {
  const due = parseDateInput(row.dueAt)
  return row.status === 'pending' && due !== null && due.getTime() < Date.now()
}

// ---------- 数据加载 ----------
async function loadPendingCount() {
  const ticket = pendingCountGuard.begin()
  try {
    const res = await flowPendingCount()
    if (!pendingCountGuard.isCurrent(ticket)) return
    pendingCount.value = Number(res.data ?? 0)
  } catch (e) {
    if (!pendingCountGuard.isCurrent(ticket)) return
    // 拦截器已提示；角标数字保持上一次的值（不得清成 0 假装"没有待办"）
    if (import.meta.env.DEV) console.error('[flow] pendingCount:', e)
  }
}

/**
 * 四个列表共用的加载骨架：序号守卫 + 计数式 loading + 拒绝不逸出 + 失败态与成功时刻。
 * 旧实现在 `finally` 里直接熄 loading，且没有序号守卫——两条都是"看起来对"的写法。
 * b140 补最后一条：失败既不写标志也不留时刻，于是"刷新失败、屏上仍是旧行"与
 * "刷新成功"在界面上逐像素同形（拦截器 toast 5-6 秒就消失，不构成页面状态）。
 */
async function loadList<K extends 'todo' | 'mine' | 'done' | 'all', R>(
  key: K,
  // b138：原名 `fetch` 遮蔽了全局 fetch——可读性陷阱，也让"生产码禁裸 fetch"的守卫
  // 无法用一条正则区分"调用全局 fetch"与"调用局部形参"（实测这处会被误判成直连通道）
  loader: () => Promise<{ rows: R[]; total: number }>,
  rows: { value: R[] },
  total: { value: number },
  loadError: { value: boolean },
  lastSuccessAt: { value: number | null }
) {
  const ticket = listGuards[key].begin()
  pendingLoads.value += 1
  try {
    const res = await loader()
    if (!listGuards[key].isCurrent(ticket)) return // 已有更新的请求发出，丢弃这份过期结果
    rows.value = res.rows
    total.value = res.total
    loadError.value = false
    lastSuccessAt.value = Date.now()
  } catch (e) {
    // 过期请求的失败同样不得落地：否则旧请求的报错会把新结果的失败态点起来（b119 的三处判票）
    if (!listGuards[key].isCurrent(ticket)) return
    // 拦截器已提示；保留上一份数据（比清空成"暂无数据"诚实），并由横幅声明这是什么时候的数据
    loadError.value = true
    if (import.meta.env.DEV) console.error(`[flow] load ${key}:`, e)
  } finally {
    pendingLoads.value = Math.max(0, pendingLoads.value - 1)
  }
}

const loadTodo = () =>
  loadList('todo', () => listFlowTodo(todoQuery.value), todoRows, todoTotal, todoLoadError, todoLastSuccessAt)
const loadMine = () =>
  loadList('mine', () => listFlowMine(mineQuery.value), mineRows, mineTotal, mineLoadError, mineLastSuccessAt)
const loadDone = () =>
  loadList('done', () => listFlowDone(doneQuery.value), doneRows, doneTotal, doneLoadError, doneLastSuccessAt)
const loadAll = () =>
  loadList('all', () => listFlowAll(allQuery.value), allRows, allTotal, allLoadError, allLastSuccessAt)

function handleTabChange(tab: TabPaneName) {
  if (tab === 'todo') loadTodo()
  else if (tab === 'mine') loadMine()
  else if (tab === 'done') loadDone()
  else if (tab === 'all') loadAll()
}

// ---------- 导出（管理视图 all tab，权限 system:flow:list） ----------
const exporting = ref(false)

function handleExport() {
  // b334：同步重入闸（b261/b272 同族）。`:loading` 只改样式，DOM disabled 要等 nextTick；
  // 同一帧双击两次都会进到这里，各自发一次导出请求。占闸必须在首行、任何 await 之前。
  if (exporting.value) return
  // 护栏①：无数据时提示并中止
  if (allTotal.value === 0) {
    ElMessage.warning(t('flow.exportNoData'))
    return
  }
  exporting.value = true
  // 复用既有 download 工具：表单编码 + blob + saveAs + 截断提示 + 失败走统一错误通道
  // （errorHub）。这里**不按结局追加提示**，理由与 b125 ⑤ 同源：四类失败出口都已由
  // errorHub 弹出"后端具体理由 + 追踪号"，页面再补一条就是同一次失败两种措辞。
  // （`download()` 自 b146 起返回 `Promise<boolean>`，需要"成功才说话/成功才关窗"的
  // 调用点按 `ok` 分流——本处只需复位 loading，故仍用 finally。）
  // 护栏②：exporting 期间按钮 loading（视觉反馈）；真正的防重复提交是首行的同步闸
  download('/system/flow/export', { status: allQuery.value.status }, `flow_doc_${Date.now()}.xlsx`).finally(() => {
    exporting.value = false
  })
}

/** b634：异步导出——当前管理视图筛选提交后台任务，任务中心查看进度并下载 */
const asyncExporting = ref(false)
function handleAsyncExport() {
  if (asyncExporting.value) return
  asyncExporting.value = true
  submitAsyncExport({ module: 'flow_doc', filters: { status: allQuery.value.status } })
    .then(() => {
      ElMessage.success(t('common.asyncExportSubmitted'))
    })
    .catch(() => {})
    .finally(() => {
      asyncExporting.value = false
    })
}

// ---------- 提交 ----------
const submitOpen = ref(false)
const submitting = ref(false)
const submitRef = ref()
const submitForm = ref({
  title: '',
  leaveType: 'annual' as 'annual' | 'sick' | 'personal',
  days: 1,
  reason: '',
  flowMode: 'single' as 'single' | 'countersign' | 'or_sign' | 'weighted'
})
// EP radio-group 写回是宽联合：只接受引擎的四种任务类型
const setFlowMode = writeRefField(
  submitForm,
  'flowMode',
  (v): v is 'single' | 'countersign' | 'or_sign' | 'weighted' =>
    v === 'single' || v === 'countersign' || v === 'or_sign' || v === 'weighted'
)
const submitRules = {
  title: [{ required: true, message: () => t('flow.rules.title'), trigger: 'blur' }],
  days: [{ required: true, message: () => t('flow.rules.days'), trigger: 'blur' }]
}

function openSubmit() {
  submitForm.value = {
    title: '',
    leaveType: 'annual',
    days: 1,
    reason: '',
    flowMode: 'single'
  }
  submitOpen.value = true
  // b342：校验红字不随对话框关闭消失（el-dialog 无 destroy-on-close、reset 值不会
  // 触发 revalidate）⇒ 上次"必填校验失败→取消→再打开"时表单一打开就是错误态。
  nextTick(() => submitRef.value?.clearValidate())
}

async function handleSubmit() {
  // b140（项8 C2）：占闸必须早于校验的 await——原先 `submitting` 排在 `validateForm` 之后，
  // 连点会各自通过校验、各发起一次提交（同一张单据在引擎里落两份）。
  if (submitting.value) return
  submitting.value = true
  try {
    if (!(await validateForm(submitRef.value))) return
    await submitFlowDemo(submitForm.value)
    ElMessage.success(t('flow.msgSubmitted'))
    markSubmitSaved()
    submitOpen.value = false
    activeTab.value = 'mine'
    await Promise.all([loadMine(), loadPendingCount()])
  } catch (e) {
    // 拦截器已提示；对话框保持打开供修正（不得让拒绝逸出）
    if (import.meta.env.DEV) console.error('[flow] submit:', e)
  } finally {
    submitting.value = false
  }
}

// ---------- 审批动作 ----------
/** approve/reject/withdraw/transfer 走 /action，加减签各走独立端点 */
type ActKind = FlowActionForm['action'] | 'countersign' | 'countersignDel'
const actOpen = ref(false)
const acting = ref(false)
const actAction = ref<ActKind>('approve')
const actTaskId = ref(0)
const actComment = ref('')
const actToUserId = ref<number | undefined>(undefined)

/**
 * 关闭语义（b135）：提交单据与审批动作两个对话框原先都没有关闭确认，
 * 填好标题/理由/转办人后按 Esc 或误点遮罩会静默丢弃。审批动作的表单是两个独立 ref，
 * 用 getter 合成只读快照（useDialogDirtyGuard 支持 getter 形态）。
 */
const {
  beforeClose: beforeSubmitClose,
  cancel: cancelSubmit,
  markSaved: markSubmitSaved
} = useDialogDirtyGuard(submitOpen, submitForm)
const {
  beforeClose: beforeActClose,
  cancel: cancelAct,
  markSaved: markActSaved
} = useDialogDirtyGuard(actOpen, () => ({ comment: actComment.value, toUserId: actToUserId.value }))
const actTitle = computed(() => t(`flow.actTitle.${actAction.value}`))
/** 需要选择目标用户的动作（转办/加签/减签）：这三类不填审批意见 */
const needsTargetUser = computed(() => ['transfer', 'countersign', 'countersignDel'].includes(actAction.value))

// 加签/转办用户选择：复用既有用户列表 API（userName 模糊搜索），选项显示 昵称(用户名)
// b134：失败/截断/后发先回统一收进 useRemoteOptions（此前 catch 只写 DEV console，
// 空下拉与"没有匹配用户"同形；pageSize=50 的截断也无人提示）
const {
  options: userOptions,
  loading: userSearching,
  loadError: userSearchError,
  total: userTotal,
  truncated: userTruncated,
  search: searchUsers,
  searchDebounced: searchUsersDebounced,
  retry: retryUserSearch,
  reset: resetUserSearch
} = useRemoteOptions<SysUser>((keyword, pageNum, pageSize) =>
  listUser({ pageNum, pageSize, userName: keyword || undefined })
)

function openAct(row: SysFlowTask, action: ActKind) {
  actTaskId.value = row.taskId
  actAction.value = action
  actComment.value = ''
  actToUserId.value = undefined
  resetUserSearch()
  void searchUsers('')
  actOpen.value = true
}

async function handleAct() {
  // 同步在途闸：按钮 :loading 要等下一次渲染；重复审批/加签/减签必须在此挡住。
  if (acting.value) return
  if (needsTargetUser.value && !actToUserId.value) {
    ElMessage.warning(t('flow.rules.toUserRequired'))
    return
  }
  acting.value = true
  try {
    if (actAction.value === 'countersign') {
      // 加签走独立端点（节点由单审升级为会签，须全部通过）
      // 目标用户已由上方 needsTargetUser 守卫拦缺（computed 联动 TS 看不见，这里收窄）
      await countersignAddFlowTask(actTaskId.value, actToUserId.value!)
    } else if (actAction.value === 'countersignDel') {
      // 减签走独立端点（pending 目标行转 cancelled、已投票转 discarded，
      // 移除后节点仍满足完成条件时后端立即重新聚合推进）
      await countersignDelFlowTask(actTaskId.value, actToUserId.value!)
    } else {
      await actFlowTask(actTaskId.value, {
        action: actAction.value,
        comment: actComment.value || undefined,
        toUserId: actAction.value === 'transfer' ? actToUserId.value : undefined
      })
    }
    ElMessage.success(t('common.operationSuccess'))
    markActSaved()
    actOpen.value = false
    await Promise.all([loadTodo(), loadPendingCount()])
  } catch (e) {
    // 拦截器已提示；对话框保持打开供修正（不得让拒绝逸出）
    if (import.meta.env.DEV) console.error('[flow] act:', e)
  } finally {
    acting.value = false
  }
}

/**
 * 撤回 / 重新提交：行级互斥 + 在途 loading（复用 `useRowActionGuard` 单一实现，b140）。
 *
 * 两者改的是**同一张单据**的流程状态，所以共用一把闸：并发时"撤回在途审批"与"重新入队"
 * 会互相顶掉，终态由两个请求的返回顺序决定。
 * 原先两个动作都没有任何在途状态，连点会各自再发一次；`handleResubmit` 更缺确认框，
 * 而重新提交会让审批人重新收到一条待办（对外可见副作用，与撤回同级）。
 */
const { runningIds: docActionLoadingIds, guarded: guardDocAction } = useRowActionGuard<number>((id, e) => {
  if (import.meta.env.DEV) console.error('[flow] doc action failed:', id, e)
})

async function handleWithdraw(row: FlowDemoDoc) {
  // 撤回会取消在途审批（审批人待办即时消失），属破坏性操作，必须先确认
  await guardDocAction(
    row.docId,
    async () => {
      const ok = await confirmAction(t('flow.confirmWithdraw', { title: row.title }))
      if (!ok) throw new Error('cancelled')
    },
    async () => {
      await withdrawFlowDemo(row.docId)
      ElMessage.success(t('common.operationSuccess'))
      await Promise.all([loadMine(), loadPendingCount()])
    }
  )
}

async function handleResubmit(row: FlowDemoDoc) {
  await guardDocAction(
    row.docId,
    async () => {
      const ok = await confirmAction(t('flow.confirmResubmit', { title: row.title }))
      if (!ok) throw new Error('cancelled')
    },
    async () => {
      await resubmitFlowDemo(row.docId)
      ElMessage.success(t('common.operationSuccess'))
      await Promise.all([loadMine(), loadPendingCount()])
    }
  )
}

// ---------- 详情 / 时间线 ----------
const detailOpen = ref(false)
const detail = ref<FlowTaskDetail | null>(null)

async function openDetail(row: SysFlowTask) {
  // b183：换详情身份先作废在飞请求并取票，仅最新一票可落地（连点两行不显示错对象）
  detailGuard.invalidate()
  const ticket = detailGuard.begin()
  try {
    const res = await getFlowTaskDetail(row.taskId)
    if (!detailGuard.isCurrent(ticket)) return
    if (!res.data) {
      // 200 无载荷：没有可展示的详情，不打开空抽屉
      return
    }
    detail.value = res.data
    detailOpen.value = true
  } catch (e) {
    // 拦截器已提示；详情框不打开（不得让拒绝逸出卸载整页）
    if (import.meta.env.DEV) console.error('[flow] detail:', e)
  }
}

function timelineType(action: string) {
  if (action === 'approve') return 'success'
  if (action === 'reject') return 'danger'
  if (action === 'timeout_remind') return 'warning'
  return 'primary'
}

// WS 订阅 handler（具名以便 onUnmounted 解绑，防内存泄漏与重复注册）
//
// b154：这一页是**缓存页**（运行库 `sys_menu` 菜单 3601 `system/flow/index` 的 `is_cache='0'`
// ＝缓存），离开时组件不卸载，于是 `onMounted` 里注册的订阅会一直活着。帧在没人看的页面上
// 到达时立刻重取 = 只有消耗、没有观众；但推送不能当轮询那样省掉——红点漏补一次就是
// "有待办却看不见"。所以包装层的语义是"失活记账、回来各补一轮"（AGENTS：复用可合并、
// 事件必须补一轮）。
const { guard: guardPush } = useActivatedEvents()
const isAlive = useAliveGuard()
const onFlowTodo = guardPush('flowTodo', () => {
  loadPendingCount()
  if (activeTab.value === 'todo') loadTodo()
})
const onFlowFinished = guardPush('flowFinished', () => {
  if (activeTab.value === 'mine') loadMine()
  if (activeTab.value === 'done') loadDone()
  if (activeTab.value === 'all') loadAll()
})

onMounted(async () => {
  await loadPendingCount()
  if (isManager.value) {
    activeTab.value = 'todo'
  }
  await loadTodo()
  // b252 F1：两个 await 期间组件可能已卸载——那时 onUnmounted 的 off/removeEventListener
  // 已跑过（此刻还没有订阅可清），await 回来再注册就永久泄漏且触碰已销毁组件。
  if (!isAlive()) return
  // W-17 移动端：窄屏取消操作列固定（EP 2 固定列用 sticky 实现，纯 CSS 无法可靠取消）
  mq = window.matchMedia('(max-width: 768px)')
  isNarrow.value = mq.matches
  mq.addEventListener('change', onMqChange)
  // WS 加速器闭环：收到"新待办/已办结"推送即刷新当前 tab 与红点
  // （红点以 pending_count 列表为准，重新拉取保证准确——方案 §3-8/§3-6）
  wsService.on('flowTodo', onFlowTodo)
  wsService.on('flowFinished', onFlowFinished)
})

// 组件卸载时解绑，防内存泄漏与重复注册
onUnmounted(() => {
  wsService.off('flowTodo', onFlowTodo)
  wsService.off('flowFinished', onFlowFinished)
  mq?.removeEventListener('change', onMqChange)
})
</script>

<style scoped>
.mb12 {
  margin-bottom: 12px;
}
.flow-overdue {
  color: var(--el-color-danger);
  font-weight: 600;
}

/* W-17 移动端适配：窄屏下收紧内边距、表格横向滚动、时间列换行，
   避免固定列宽挤压导致操作按钮被截断（与本仓 privacy.vue 同断点） */
@media (max-width: 768px) {
  .app-container {
    padding: 8px;
  }
  :deep(.el-tabs__item) {
    padding: 0 8px;
    font-size: 13px;
  }
  :deep(.el-table) {
    font-size: 12px;
  }
  .mb12 {
    margin-bottom: 8px;
  }
}
</style>

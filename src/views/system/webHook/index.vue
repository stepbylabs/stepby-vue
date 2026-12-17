<template>
  <div class="app-container">
    <Transition name="expand-fade">
      <el-form :model="queryParams" ref="queryRef" :inline="true" v-show="showSearch" label-width="90px">
        <el-form-item :label="t('webHook.search.hookName')" prop="hookName">
          <el-input
            v-model="queryParams.hookName"
            :placeholder="t('webHook.search.phHookName')"
            clearable
            class="w-[200px]"
            @keyup.enter="handleQuery"
            :aria-label="t('webHook.search.phHookName')"
          />
        </el-form-item>
        <el-form-item :label="t('webHook.search.eventTypes')" prop="eventTypes">
          <el-select
            :aria-label="t('webHook.search.eventTypes')"
            v-model="searchEventTypes"
            :placeholder="t('webHook.search.phEventTypes')"
            multiple
            filterable
            allow-create
            default-first-option
            clearable
            class="w-[240px]"
          >
            <el-option v-for="opt in eventTypeOptions" :key="opt.value" :label="opt.label" :value="opt.value" />
          </el-select>
        </el-form-item>
        <el-form-item :label="t('webHook.search.status')" prop="status">
          <el-select
            :aria-label="t('webHook.search.status')"
            v-model="queryParams.status"
            :placeholder="t('webHook.search.phStatus')"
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
        <el-button type="primary" plain icon="Plus" @click="handleAdd" v-hasPermi="['system:webHook:add']">
          {{ t('common.add') }}
        </el-button>
      </el-col>
      <el-col :span="1.5">
        <el-button
          type="success"
          plain
          icon="Edit"
          :disabled="single"
          @click="handleUpdate()"
          v-hasPermi="['system:webHook:edit']"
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
          @click="handleDelete()"
          v-hasPermi="['system:webHook:remove']"
        >
          {{ t('common.delete') }}
        </el-button>
      </el-col>
      <el-col :span="1.5">
        <el-button
          type="warning"
          plain
          icon="Promotion"
          :disabled="single"
          @click="openTestDialog()"
          v-hasPermi="['system:webHook:test']"
        >
          {{ t('webHook.btn.test') }}
        </el-button>
      </el-col>
      <el-col :span="1.5">
        <el-button
          type="warning"
          plain
          icon="Download"
          :loading="exportLoading"
          @click="handleExport()"
          v-hasPermi="['system:webHook:query']"
        >
          {{ t('webHook.btn.export') }}
        </el-button>
      </el-col>
      <el-col :span="1.5">
        <el-button type="info" plain icon="Operation" @click="handleLog" v-hasPermi="['system:webHook:log:list']">
          {{ t('webHook.btn.log') }}
        </el-button>
      </el-col>
      <el-col :span="1.5">
        <el-button type="info" plain icon="Files" @click="openEventCatalog" v-hasPermi="['system:webhook:event:list']">
          {{ t('webHook.btn.eventCatalog') }}
        </el-button>
      </el-col>
      <right-toolbar v-model:showSearch="showSearch" @queryTable="getList"></right-toolbar>
    </el-row>

    <el-table
      v-loading="loading"
      :data="dataList"
      :row-key="(row: SysWebHook) => String(row.id)"
      @selection-change="handleSelectionChange"
      @sort-change="handleSortChange"
      :default-sort="sortArrow"
    >
      <el-table-column type="selection" width="55" align="center" />
      <el-table-column
        :label="t('webHook.column.id')"
        align="center"
        prop="id"
        width="80"
        sortable="custom"
        :sort-orders="['descending', 'ascending']"
      />
      <el-table-column
        :label="t('webHook.column.hookName')"
        align="center"
        prop="hookName"
        min-width="150"
        show-overflow-tooltip
        sortable="custom"
        :sort-orders="['descending', 'ascending']"
      >
        <template #default="scope">
          <el-button link type="primary" @click="handleUpdate(scope.row as SysWebHook)">
            {{ scope.row.hookName }}
          </el-button>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('webHook.column.eventTypes')"
        align="center"
        prop="eventTypes"
        width="200"
        sortable="custom"
        :sort-orders="['descending', 'ascending']"
      >
        <template #default="scope">
          <template v-if="scope.row.eventTypes">
            <el-tag v-for="et in splitEventTypes(scope.row.eventTypes)" :key="et" size="small" class="mr5">
              {{ eventTypeLabel(et) }}
            </el-tag>
          </template>
          <el-tag v-else size="small" type="success">{{ t('webHook.eventType.all') }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('webHook.column.targetUrl')"
        align="center"
        prop="targetUrl"
        min-width="220"
        show-overflow-tooltip
        sortable="custom"
        :sort-orders="['descending', 'ascending']"
      />
      <el-table-column
        :label="t('webHook.column.contentType')"
        align="center"
        prop="contentType"
        width="130"
        sortable="custom"
        :sort-orders="['descending', 'ascending']"
      />
      <el-table-column
        :label="t('webHook.column.timeoutSecs')"
        align="center"
        prop="timeoutSecs"
        width="90"
        sortable="custom"
        :sort-orders="['descending', 'ascending']"
      />
      <el-table-column
        :label="t('webHook.column.status')"
        align="center"
        prop="status"
        width="90"
        sortable="custom"
        :sort-orders="['descending', 'ascending']"
      >
        <template #default="scope">
          <el-switch
            :aria-label="`${scope.row.hookName} ${t('webHook.column.status')}`"
            v-model="scope.row.status"
            :loading="statusLoadingIds.includes(String(scope.row.id))"
            active-value="0"
            inactive-value="1"
            @change="handleStatusChange(scope.row as SysWebHook)"
            v-hasPermi="['system:webHook:status']"
          ></el-switch>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('webHook.column.createTime')"
        align="center"
        prop="createTime"
        width="170"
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
        fixed="right"
      >
        <template #default="scope">
          <el-button
            link
            type="primary"
            icon="Promotion"
            @click="openTestDialog(scope.row as SysWebHook)"
            v-hasPermi="['system:webHook:test']"
          >
            {{ t('webHook.btn.test') }}
          </el-button>
          <!-- 按事件目录测试发送：下拉选事件，点击即以该事件样例投递 -->
          <el-dropdown
            v-hasPermi="['system:webhook:test-send']"
            class="mr5"
            @command="(eventKey: string) => handleTestSendByEvent(scope.row as SysWebHook, eventKey)"
          >
            <el-button link type="primary" icon="Position" :loading="testSendLoadingId === scope.row.id">
              {{ t('webHook.btn.testSend') }}
            </el-button>
            <template #dropdown>
              <el-dropdown-menu>
                <el-dropdown-item
                  v-for="opt in eventCatalogOptions"
                  :key="opt.value"
                  :command="opt.value"
                  :disabled="opt.disabled"
                >
                  {{ opt.label }}
                </el-dropdown-item>
                <el-dropdown-item v-if="eventCatalogOptions.length === 0" disabled>
                  {{ t('webHook.eventCatalog.empty') }}
                </el-dropdown-item>
              </el-dropdown-menu>
            </template>
          </el-dropdown>
          <el-button
            link
            type="primary"
            icon="Edit"
            @click="handleUpdate(scope.row as SysWebHook)"
            v-hasPermi="['system:webHook:edit']"
          >
            {{ t('common.edit') }}
          </el-button>
          <el-button
            link
            type="primary"
            icon="Delete"
            @click="handleDelete(scope.row as SysWebHook)"
            v-hasPermi="['system:webHook:remove']"
          >
            {{ t('common.delete') }}
          </el-button>
        </template>
      </el-table-column>
      <template #empty>
        <list-empty :load-error="loadError" @retry="retryLoad" />
      </template>
    </el-table>

    <pagination
      v-show="total > 0"
      :total="total"
      v-model:page="queryParams.pageNum"
      v-model:limit="queryParams.pageSize"
      @pagination="getList"
    />

    <!-- 添加或修改回调配置对话框 -->
    <el-dialog
      :close-on-click-modal="false"
      :title="title"
      :before-close="beforeDialogClose"
      v-model="open"
      width="min(90%, 620px)"
      append-to-body
      destroy-on-close
      @open="onFormDialogOpen"
    >
      <el-form ref="formRef" :model="form" :rules="rules" label-width="110px">
        <el-form-item :label="t('webHook.form.hookName')" prop="hookName">
          <el-input
            v-model.trim="form.hookName"
            :placeholder="t('webHook.form.phHookName')"
            :maxlength="64"
            :aria-label="t('webHook.form.phHookName')"
          />
        </el-form-item>
        <!-- 方案 C：订阅口径收敛为事件目录 subscribed_events（旧 eventTypes 输入已移除，
             存量配置由后端迁移 m20261003_000004 收敛并回显在新列） -->
        <el-form-item :label="t('webHook.form.subscribedEvents')" prop="subscribedEvents">
          <div class="w-full">
            <el-select
              :aria-label="t('webHook.form.subscribedEvents')"
              v-model="formSubscribedEvents"
              multiple
              filterable
              :loading="eventCatalogLoading"
              :placeholder="t('webHook.form.phSubscribedEvents')"
              class="w-full"
            >
              <el-option v-for="opt in eventCatalogOptions" :key="opt.value" :label="opt.label" :value="opt.value" />
            </el-select>
            <!-- b157：库里存的是"读不出订阅范围"的形态时，不得显示成"订阅全部"（后端今天是一条都不派发），
                 也不得在下一次保存里替用户把它改成"全部都发"——默认不触碰这一列，要改必须由下面的显式勾选发起 -->
            <div
              v-if="subscribedDirty"
              class="mt-1 text-xs text-[var(--el-color-warning)]"
              data-test="subscribed-dirty"
            >
              <div>{{ t('webHook.form.subscribedDirty') }}</div>
              <!-- 不走 v-model：EP 把 checkbox 的 modelValue 声明成 CheckboxValueType
                   （string|number|boolean），v-model 到布尔 ref 上会让 vue-tsc 在写入方向
                   报 TS2322（本仓已有 12 处同款债，清债属 N-151-B 另批）。新写的站点不再加债。 -->
              <el-checkbox :model-value="subscribedAllConfirmed" class="mt-1" @change="setSubscribedAllConfirmed">
                {{ t('webHook.form.subscribedDirtyConfirm') }}
              </el-checkbox>
            </div>
            <div v-if="eventCatalogLoadError" class="mt-1 text-xs text-[var(--el-color-danger)]">
              {{ t('webHook.eventCatalog.loadFail') }}
              <el-button link type="primary" size="small" @click="loadEventOptionsFull">
                {{ t('common.retry') }}
              </el-button>
            </div>
            <div
              v-else-if="eventCatalogTruncated"
              class="mt-1 text-xs text-[var(--el-color-warning)]"
              data-test="event-catalog-truncated"
            >
              {{ t('common.optionsTruncated', { count: eventCatalogOptions.length, total: eventCatalogTotal }) }}
            </div>
            <div v-else class="mt-1 text-xs text-text-secondary">{{ t('webHook.form.subscribedEventsTip') }}</div>
          </div>
        </el-form-item>
        <el-form-item :label="t('webHook.form.targetUrl')" prop="targetUrl">
          <el-input
            v-model.trim="form.targetUrl"
            :placeholder="t('webHook.form.phTargetUrl')"
            :maxlength="2048"
            :aria-label="t('webHook.form.phTargetUrl')"
          />
        </el-form-item>
        <el-form-item :label="t('webHook.form.secret')" prop="secret">
          <div class="w-full">
            <el-input
              v-model="form.secret"
              type="password"
              show-password
              :placeholder="
                form.id != null && secretConfigured ? t('webHook.form.phSecretKeep') : t('webHook.form.phSecret')
              "
              :maxlength="255"
            />
            <div class="mt-1 text-xs text-text-secondary">{{ t('webHook.form.secretTip') }}</div>
          </div>
        </el-form-item>
        <el-form-item :label="t('webHook.form.contentType')" prop="contentType">
          <el-radio-group :model-value="form.contentType" @update:model-value="setContentType">
            <el-radio v-for="opt in contentTypeOptions" :key="opt" :value="opt">{{ opt }}</el-radio>
          </el-radio-group>
        </el-form-item>
        <el-form-item :label="t('webHook.form.timeoutSecs')" prop="timeoutSecs">
          <!-- b173：EP input-number 双向不对称 → 两侧归一到 :min 语义默认 -->
          <el-input-number
            :model-value="form.timeoutSecs ?? 1"
            :min="1"
            :max="30"
            :step="1"
            @update:model-value="form.timeoutSecs = $event ?? 1"
          />
          <span class="ml-2 text-text-secondary">{{ t('webHook.form.timeoutSecsUnit') }}</span>
        </el-form-item>
        <el-form-item :label="t('webHook.form.status')">
          <el-switch
            :model-value="form.status"
            @update:model-value="setStatus"
            active-value="0"
            inactive-value="1"
            :active-text="t('common.enabled')"
            :inactive-text="t('common.disabled')"
          />
        </el-form-item>
        <el-form-item :label="t('webHook.form.remark')" prop="remark">
          <el-input
            v-model="form.remark"
            type="textarea"
            :rows="2"
            :placeholder="t('webHook.form.phRemark')"
            :maxlength="500"
            show-word-limit
            :aria-label="t('webHook.form.phRemark')"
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

    <!-- 测试推送对话框 -->
    <el-dialog
      :close-on-click-modal="false"
      :title="t('webHook.tip.testTitle')"
      v-model="testOpen"
      :before-close="beforeTestClose"
      width="min(90%, 640px)"
      append-to-body
      destroy-on-close
    >
      <el-form :model="testForm" label-width="110px">
        <el-form-item :label="t('webHook.column.hookName')">
          <span>{{ currentHook?.hookName }}</span>
        </el-form-item>
        <el-form-item :label="t('webHook.test.eventType')">
          <el-select
            :aria-label="t('webHook.test.eventType')"
            v-model="testForm.eventType"
            :placeholder="t('webHook.test.phEventType')"
            clearable
            filterable
            allow-create
            class="w-full"
          >
            <el-option v-for="opt in eventCatalogOptions" :key="opt.value" :label="opt.label" :value="opt.value" />
            <el-option
              v-for="opt in eventTypeOptions"
              :key="'legacy-' + opt.value"
              :label="opt.label"
              :value="opt.value"
            />
          </el-select>
        </el-form-item>
        <el-form-item :label="t('webHook.test.payload')">
          <el-input
            v-model="testForm.payload"
            type="textarea"
            :rows="6"
            :placeholder="t('webHook.test.phPayload')"
            class="font-mono"
            :aria-label="t('webHook.test.phPayload')"
          />
        </el-form-item>
      </el-form>
      <el-descriptions :column="1" border v-if="testResult" class="mb15">
        <el-descriptions-item :label="t('webHook.test.result')">
          <el-tag v-if="testResult.ok" type="success">{{ t('webHook.test.ok') }}</el-tag>
          <el-tag v-else type="danger">{{ t('webHook.test.fail') }}</el-tag>
        </el-descriptions-item>
        <el-descriptions-item :label="t('webHook.test.statusCode')">{{ testResult.statusCode }}</el-descriptions-item>
        <el-descriptions-item :label="t('webHook.test.costMs')">{{ testResult.costMs }}</el-descriptions-item>
        <el-descriptions-item :label="t('webHook.test.response')">
          <pre class="result-pre">{{ testResult.response || '-' }}</pre>
        </el-descriptions-item>
        <el-descriptions-item v-if="testResult.error" :label="t('webHook.test.error')">
          <pre class="result-pre text-danger">{{ testResult.error }}</pre>
        </el-descriptions-item>
      </el-descriptions>
      <template #footer>
        <div class="dialog-footer">
          <el-button type="primary" :loading="testLoading" @click="doTest">{{ t('webHook.test.send') }}</el-button>
          <el-button @click="cancelTest">{{ t('common.cancel') }}</el-button>
        </div>
      </template>
    </el-dialog>

    <!-- 事件目录对话框 + 全量下拉 + 启停（独立区块，见 EventCatalogSection.vue） -->
    <EventCatalogSection
      ref="eventCatalogSectionRef"
      v-model:open="eventCatalogOpen"
      v-model:options="eventCatalogOptions"
    />
  </div>
</template>

<script setup lang="ts" name="SysWebHook">
import type { FormInstance } from 'element-plus'
import {
  listWebHook,
  getWebHook,
  delWebHook,
  addWebHook,
  updateWebHook,
  changeWebHookStatus,
  testWebHook,
  testSendByEvent,
  type WebHookSavePayload
} from '@/api/system/webHook'
import type { SysWebHook, DeliveryResult, WebHookQueryParams } from '@/types/api/system/webHook'
import { useCrudTable } from '@/composables/useCrudTable'
import { useSortArrow } from '@/composables/useSortArrow'
import { useDialogDirtyGuard } from '@/composables/useDialogDirtyGuard'
import { useMobileFilter } from '@/composables/useMobileFilter'
import EventCatalogSection from './EventCatalogSection.vue'
import { decideSubscribedPayload, parseSubscribedEvents } from '@/utils/webhookSubscription'
import { useRowActionGuard } from '@/composables/useRowActionGuard'
import modal from '@/plugins/modal'
import { useRouter } from 'vue-router'
import { writeRefField, writeRefWithin } from '@/utils/epModel'

const router = useRouter()
const { t } = useI18n()
const formRef = useTemplateRef<FormInstance>('formRef')
const queryRef = useTemplateRef<FormInstance>('queryRef')
const { sys_normal_disable } = useDict('sys_normal_disable')

// 事件类型选项（支持 allow-create 自定义）
const eventTypeOptions = computed(() => [
  { value: 'login_success', label: t('webHook.eventType.login_success') },
  { value: 'login_failure', label: t('webHook.eventType.login_failure') },
  { value: 'scim_user_provisioned', label: t('webHook.eventType.scim_user_provisioned') },
  { value: 'scim_user_deactivated', label: t('webHook.eventType.scim_user_deactivated') }
])

// 请求体格式
const contentTypeOptions = ['json', 'form-urlencoded']

// ==================== 事件目录（子组件承载目录对话框/全量下拉/启停，见 EventCatalogSection.vue） ====================
const eventCatalogOpen = ref(false)
// 目录下拉选项（停用事件在测试发送中禁用；名称与 event_key 一并展示）由子组件加载并回传
const eventCatalogOptions = ref<{ value: string; label: string; disabled: boolean }[]>([])
const eventCatalogSectionRef = useTemplateRef<{
  reloadOptions: () => void
  optionsLoading: boolean
  optionsError: boolean
  optionsTotal: number
  optionsTruncated: boolean
}>('eventCatalogSectionRef')
// 下拉数据源的进度/失败由子组件持有（单一数据源），父组件只消费不回推
const eventCatalogLoading = computed(() => eventCatalogSectionRef.value?.optionsLoading ?? false)
const eventCatalogLoadError = computed(() => eventCatalogSectionRef.value?.optionsError ?? false)
const eventCatalogTotal = computed(() => eventCatalogSectionRef.value?.optionsTotal ?? 0)
const eventCatalogTruncated = computed(() => eventCatalogSectionRef.value?.optionsTruncated ?? false)

/** 打开事件目录对话框 */
function openEventCatalog(): void {
  eventCatalogOpen.value = true
}

/** 全量加载事件目录（供订阅/测试发送下拉；防重入逻辑在子组件内，瞬时失败后可重拉兜底） */
function loadEventOptionsFull(): void {
  eventCatalogSectionRef.value?.reloadOptions()
}

// 搜索区：事件类型多选（UI 用数组，请求时 join 为逗号串）
const searchEventTypes = ref<string[]>([])

function splitEventTypes(types: string): string[] {
  return (types || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
}

function eventTypeLabel(value: string): string {
  const hit = eventTypeOptions.value.find((o: { value: string; label: string }) => o.value === value)
  return hit ? hit.label : value
}

const data = reactive({
  // b474：表单与行类型形状互斥（行是脱敏 VO：hookName/eventTypes/targetUrl/contentType/
  // timeoutSecs/status 必填 + hasSecret 展示列；表单是保存 DTO：全部可空/可选）。
  // WebHookForm = 保存形状，组合子以 F=WebHookForm + toForm 收口。
  form: {} as WebHookForm,
  // 查询参数按后端契约标注：不标的话 `undefined` 会被推断成字面量 undefined，
  // 输入框/事件类型的写回方向会全部报"string 不可赋给 undefined"
  queryParams: {
    pageNum: 1,
    pageSize: 10,
    hookName: undefined,
    eventTypes: undefined,
    status: undefined,
    orderByColumn: undefined,
    isAsc: undefined
  } as WebHookQueryParams,
  rules: {
    hookName: [{ required: true, message: () => t('webHook.validate.hookNameRequired'), trigger: 'blur' }],
    targetUrl: [
      { required: true, message: () => t('webHook.validate.targetUrlRequired'), trigger: 'blur' },
      { pattern: /^https?:\/\/.+/i, message: () => t('webHook.validate.targetUrlFormat'), trigger: 'blur' }
    ]
  }
})

const { queryParams, form, rules } = toRefs(data)

// b474：保存形状直接复用 API 层契约（SysWebHook 脱敏 VO 去 hasSecret 后全可选，与后端
// WebHookAddDto/EditDto 的 Option 字段族对齐）。行 VO 的必填列与 hasSecret 不入表单。
type WebHookForm = WebHookSavePayload

// EP 控件写回是宽联合，本页两个字段是窄值域：越界值丢弃
const setContentType = writeRefField(form, 'contentType', (v): v is string => v === 'json' || v === 'form-urlencoded')
const setStatus = writeRefWithin(form, 'status', ['0', '1'] as const)

const {
  dataList,
  open,
  loading,
  submitLoading,
  exportLoading,
  showSearch,
  single,
  multiple,
  total,
  title,
  ids,
  getList,
  loadError,
  retryLoad,
  beforeDialogClose,
  cancel,
  handleQuery: crudHandleQuery,
  resetQuery: crudResetQuery,
  handleSortChange,
  handleSelectionChange,
  handleAdd,
  handleUpdate,
  submitForm: crudSubmitForm,
  handleExport,
  handleDelete
} = useCrudTable<SysWebHook, WebHookQueryParams, WebHookForm>({
  listApi: listWebHook,
  getApi: getWebHook,
  addApi: addWebHook,
  updateApi: updateWebHook,
  deleteApi: delWebHook,
  idField: 'id',
  exportUrl: '/monitor/webHook/export',
  // b418：导出必须带上「事件类型」（`searchEventTypes` 是独立 ref，组合子看不见）。
  // 与 `handleQuery` 里写回 `queryParams.eventTypes` 的是同一份状态、同一串形态；
  // 缺这一项时：选完事件类型直接点导出 ⇒ 请求体里没有 eventTypes ⇒ 导出全量，
  // 用户拿到的文件与筛选意图对不上且无任何提示（b372 同族缺陷，只是变量名不同）。
  exportParams: () => ({
    ...queryParams.value,
    eventTypes: searchEventTypes.value.join(',') || undefined
  }),
  defaultForm: () =>
    ({
      id: undefined,
      hookName: undefined,
      eventTypes: undefined,
      subscribedEvents: undefined,
      targetUrl: undefined,
      secret: undefined,
      contentType: 'json',
      timeoutSecs: 10,
      status: '0',
      remark: undefined
    }) as WebHookForm,
  // b474：详情 VO → 保存形状逐字段回填（hasSecret 等展示列不入表单；secret 永不回填——
  // 后端不回传密钥原文，编辑留空 = 保持原值，与 i18n secretTip 契约一致）
  toForm: (row) => {
    // 「已配置密钥」占位提示的数据源：从详情 VO 缓存（编辑态才可能为 true）
    secretConfigured.value = row.hasSecret
    return {
      id: row.id,
      hookName: row.hookName,
      eventTypes: row.eventTypes,
      subscribedEvents: row.subscribedEvents,
      targetUrl: row.targetUrl,
      secret: undefined,
      contentType: row.contentType,
      timeoutSecs: row.timeoutSecs,
      status: row.status,
      remark: row.remark
    }
  },
  titleKey: 'webHook.title',
  deleteTipKey: 'webHook.tip.confirmDelete',
  supportsSort: true,
  queryParams,
  form,
  formRef,
  queryRef
})

/** 箭头由页面实际下发的排序参数派生 */
const sortArrow = useSortArrow(queryParams)

// G-15a：移动端筛选收纳（<768 默认收起，断点跨越联动；桌面行为不变）
const { isMobile: isMobileFilter } = useMobileFilter(showSearch)
void isMobileFilter

// 表单内订阅事件目录键（数组；空 = 订阅全部）。
// 方案 C：旧 eventTypes 表单数组已随输入框移除，订阅只经新字段提交
const formSubscribedEvents = ref<string[]>([])
/** 库里的订阅配置"读不出来"（非空但不是字符串数组）——不得显示成"订阅全部" */
const subscribedDirty = ref(false)
/** 脏数据下用户显式勾选"就是要改为订阅全部"；没勾选时保存不触碰这一列 */
const subscribedAllConfirmed = ref(false)

/**
 * 勾选框写回：EP 给的是 `CheckboxValueType`，这里只认 `true`。
 *
 * 方向取"非 true ⇒ 未确认"是刻意的：未确认 = 保存时不触碰 `subscribedEvents` 这一列，
 * 于是任何没想到的载荷形状都落在**不改数据**那一侧（与决策表的 `keep` 档同向）。
 */
function setSubscribedAllConfirmed(value: unknown) {
  subscribedAllConfirmed.value = value === true
}

// 打开对话框时同步订阅事件数组，并确保目录下拉可用
function onFormDialogOpen() {
  const facts = parseSubscribedEvents(form.value.subscribedEvents)
  formSubscribedEvents.value = facts.values
  subscribedDirty.value = facts.dirty
  subscribedAllConfirmed.value = false
  loadEventOptionsFull()
}

/**
 * 「已配置签名密钥」占位提示（b474）：hasSecret 是行 VO 的展示列，不属于保存表单形状；
 * 由行引用在打开弹窗时缓存（编辑态必然经过 handleUpdate → 行数据在手）。
 */
const secretConfigured = ref(false)

// 提交前处理：订阅事件键以**数组形态**只写新字段 subscribedEvents（空数组 = 订阅全部，
// 后端归一为 NULL）；旧字段 eventTypes 不再由前端提交（后端保留兼容转换，供存量调用方）。
// 编辑时 secret 留空表示不改变。
function submitForm() {
  const decision = decideSubscribedPayload({
    dirty: subscribedDirty.value,
    selected: formSubscribedEvents.value,
    confirmedAll: subscribedAllConfirmed.value
  })
  if (decision === 'keep') {
    // 读不出来、且这次没有表达任何新的订阅意图 ⇒ 不发送这个字段，后端 edit 的 None 分支保持现值。
    // 发空数组是**扩大**出站面：空数组在本页语义里 = 订阅全部，而库里那条脏值今天是一条都不派发。
    delete form.value.subscribedEvents
  } else {
    form.value.subscribedEvents = decision
  }
  if (form.value.id != null && !form.value.secret) {
    form.value.secret = undefined
  }
  crudSubmitForm()
}

// 通知搜索区查询（事件类型数组 -> 逗号串）
function handleQuery() {
  queryParams.value.eventTypes = searchEventTypes.value.join(',') || undefined
  crudHandleQuery()
}

function resetQuery() {
  searchEventTypes.value = []
  crudResetQuery()
}

// 状态切换
/**
 * 启停切换（**行级**互斥 + 在途态，b106）：停用会改变出站投递的可用性，
 * 连点叠两次确认并发出两个方向相反的状态请求是最坏形态（终态由返回顺序决定）。
 */
const { runningIds: statusLoadingIds, guarded } = useRowActionGuard<string>()

async function handleStatusChange(row: SysWebHook): Promise<void> {
  const oldVal = row.status === '0' ? '1' : '0'
  const text = row.status === '0' ? t('common.enabled') : t('common.disabled')
  const executed = await guarded(
    String(row.id),
    () => modal.confirm(t('webHook.tip.confirmChange', { text, name: row.hookName || '' })),
    async () => {
      try {
        await changeWebHookStatus(row.id, row.status!)
        modal.msgSuccess(t('common.statusChangeSuccess', { action: text }))
      } catch (e) {
        row.status = oldVal
        throw e
      }
    }
  )
  if (!executed) row.status = oldVal
}

// ----- 测试推送 -----
const testOpen = ref(false)
const testLoading = ref(false)
const currentHook = ref<SysWebHook | null>(null)
const testResult = ref<DeliveryResult | null>(null)
const testForm = reactive<{ eventType: string | undefined; payload: string }>({
  eventType: undefined,
  payload: ''
})

// 关闭语义（b135）：测试载荷写了一半按 Esc / 点遮罩 / 点 × 原先会静默丢弃
const { beforeClose: beforeTestClose, cancel: cancelTest } = useDialogDirtyGuard(testOpen, testForm)

function openTestDialog(row?: SysWebHook) {
  const target = row ?? dataList.value.find((r: SysWebHook) => r.id === ids.value[0]) ?? null
  if (!target) return
  currentHook.value = target
  // 事件下拉数据源（全量目录；防重入，瞬时失败后可重拉）
  loadEventOptionsFull()
  testForm.eventType = target.eventTypes ? splitEventTypes(target.eventTypes)[0] : undefined
  testForm.payload = ''
  testResult.value = null
  testOpen.value = true
}

function doTest() {
  const hook = currentHook.value
  if (!hook || testLoading.value) return
  // 同步占闸：按钮 :loading 要等下一次渲染才置位，连点仍会在第三个微任务前发出第二次真实投递。
  testLoading.value = true
  let payload: unknown
  if (testForm.payload && testForm.payload.trim()) {
    try {
      payload = JSON.parse(testForm.payload)
    } catch {
      payload = testForm.payload
    }
  } else {
    payload = undefined
  }
  testWebHook(hook.id, { eventType: testForm.eventType || undefined, payload })
    .then((res) => {
      testResult.value = res.data ?? null
      if (res.data?.ok) {
        modal.msgSuccess(t('webHook.tip.testSuccess'))
      } else {
        modal.msgError(t('webHook.tip.testFail'))
      }
    })
    .catch(() => {})
    .finally(() => {
      testLoading.value = false
    })
}

// ----- 按事件目录测试发送（POST /system/webhook/{id}/test-send） -----
const testSendLoadingId = ref<number | string | null>(null)

/** 行内"测试发送"下拉：选中事件后以该事件的 payload_example 真实投递 */
function handleTestSendByEvent(row: SysWebHook, eventKey: string): void {
  // 不可重放的真实出站投递：整页同步闸，任一在途测试期间拒绝第二次点击。
  if (!eventKey || testSendLoadingId.value !== null) return
  testSendLoadingId.value = row.id
  testSendByEvent(row.id, eventKey)
    .then((res) => {
      if (res.data?.ok) {
        modal.msgSuccess(t('webHook.tip.testSendSuccess', { event: eventKey }))
      } else {
        modal.msgError(t('webHook.tip.testSendFail', { event: eventKey }))
      }
    })
    .catch(() => {})
    .finally(() => {
      testSendLoadingId.value = null
    })
}

// ----- 日志跳转 -----
function handleLog() {
  router.push('/system/webHook/log')
}

handleQuery()
</script>

<style lang="scss" scoped>
.font-mono :deep(textarea),
.font-mono :deep(.el-textarea__inner),
.font-mono :deep(.el-input__inner) {
  font-family: 'JetBrains Mono', 'Fira Code', Consolas, monospace;
}
.result-pre {
  margin: 0;
  padding: 8px;
  border-radius: 4px;
  background: var(--el-fill-color-light);
  font-size: 12px;
  line-height: 1.5;
  white-space: pre-wrap;
  word-break: break-all;
  max-height: 200px;
  overflow: auto;
}
.text-danger {
  color: var(--el-color-danger);
}
</style>

<template>
  <el-dialog
    v-model="visible"
    :title="t('exportPreset.title')"
    width="min(96%, 1040px)"
    append-to-body
    :close-on-click-modal="false"
    destroy-on-close
  >
    <el-tabs v-model="activeTab">
      <el-tab-pane :label="t('exportPreset.tabs.templates')" name="templates">
        <div class="mb-3 flex items-center justify-between gap-2">
          <el-button type="primary" icon="Plus" size="small" @click="startCreateTemplate">
            {{ t('exportPreset.createTemplate') }}
          </el-button>
          <span class="text-xs text-[var(--el-text-color-secondary)]">
            {{ t('exportPreset.fieldsHint') }}
          </span>
        </div>
        <el-table v-loading="loading" :data="templates" size="small" border max-height="240">
          <el-table-column :label="t('exportPreset.name')" prop="name" min-width="140" show-overflow-tooltip />
          <el-table-column :label="t('exportPreset.module')" width="120">
            <template #default="{ row }">
              {{ moduleLabel((row as ExportTemplate).module) }}
            </template>
          </el-table-column>
          <el-table-column :label="t('exportPreset.fieldsLabel')" width="120">
            <template #default="{ row }">
              {{
                (row as ExportTemplate).fields?.length
                  ? t('exportPreset.fieldsSummary', { count: (row as ExportTemplate).fields?.length })
                  : t('exportPreset.allFields')
              }}
            </template>
          </el-table-column>
          <el-table-column :label="t('exportPreset.updatedAt')" width="165">
            <template #default="{ row }">
              {{ formatPresetTime((row as ExportTemplate).updatedAt) }}
            </template>
          </el-table-column>
          <el-table-column :label="t('exportPreset.actions')" width="230" fixed="right">
            <template #default="{ row }">
              <el-button
                link
                type="primary"
                :loading="runningTemplateId === (row as ExportTemplate).id"
                @click="handleRunTemplate(row as ExportTemplate)"
              >
                {{
                  runningTemplateId === (row as ExportTemplate).id
                    ? t('exportPreset.running')
                    : t('exportPreset.runTemplate')
                }}
              </el-button>
              <el-button link type="primary" @click="startEditTemplate(row as ExportTemplate)">
                {{ t('exportPreset.edit') }}
              </el-button>
              <el-button link type="danger" @click="handleDelete('template', row as ExportTemplate)">
                {{ t('exportPreset.delete') }}
              </el-button>
            </template>
          </el-table-column>
          <template #empty>
            <div class="py-6 text-center text-sm text-[var(--el-text-color-secondary)]">
              {{ t('exportPreset.emptyTemplates') }}
            </div>
          </template>
        </el-table>

        <Transition name="expand-fade">
          <div
            v-if="templateFormOpen"
            class="mt-3 rounded border border-[var(--el-border-color-lighter)] p-3"
            data-testid="export-template-form"
          >
            <el-form label-width="120px" size="small" label-position="left">
              <el-form-item :label="t('exportPreset.name')" required>
                <el-input
                  v-model="templateName"
                  :maxlength="30"
                  show-word-limit
                  :placeholder="t('exportPreset.namePlaceholder')"
                />
              </el-form-item>
              <el-form-item :label="t('exportPreset.module')" required>
                <el-select v-model="templateModule" class="w-[220px]">
                  <el-option v-for="m in EXPORT_PRESET_MODULES" :key="m" :label="moduleLabel(m)" :value="m" />
                </el-select>
              </el-form-item>
              <el-form-item :label="t('exportPreset.fieldsLabel')">
                <div v-if="templateAvailableFields.length" class="w-full">
                  <el-checkbox-group :model-value="templateFields" @update:model-value="setTemplateFields">
                    <el-checkbox v-for="f in templateAvailableFields" :key="f" :value="f" class="w-[150px]">
                      {{ fieldLabel(f) }}
                    </el-checkbox>
                  </el-checkbox-group>
                  <div class="mt-1">
                    <el-button link type="primary" size="small" @click="selectAllTemplateFields">
                      {{ t('exportDialog.selectAll') }}
                    </el-button>
                    <el-button link type="info" size="small" @click="templateFields = []">
                      {{ t('exportDialog.clear') }}
                    </el-button>
                    <span class="ml-2 text-xs text-[var(--el-text-color-secondary)]">
                      {{ t('exportPreset.fieldsHint') }}
                    </span>
                  </div>
                </div>
                <span v-else class="text-xs text-[var(--el-text-color-secondary)]">
                  {{ t('exportPreset.fieldsUnsupported') }}
                </span>
              </el-form-item>
              <el-form-item :label="t('exportPreset.filters')">
                <el-input
                  v-model="templateFiltersText"
                  type="textarea"
                  :rows="3"
                  :placeholder="t('exportPreset.filtersPlaceholder')"
                  @input="templateFiltersError = ''"
                />
                <div v-if="templateFiltersError" class="text-xs text-[var(--el-color-danger)]" role="alert">
                  {{ templateFiltersError }}
                </div>
                <div v-else class="text-xs text-[var(--el-text-color-secondary)]">
                  {{ t('exportPreset.filtersHint') }}
                </div>
              </el-form-item>
              <el-form-item>
                <el-button type="primary" :loading="saving" @click="handleSaveTemplate">
                  {{ saving ? t('exportPreset.saving') : t('exportPreset.save') }}
                </el-button>
                <el-button @click="closeTemplateForm">{{ t('exportPreset.cancel') }}</el-button>
              </el-form-item>
            </el-form>
          </div>
        </Transition>
      </el-tab-pane>

      <el-tab-pane :label="t('exportPreset.tabs.subscriptions')" name="subscriptions">
        <div class="mb-3 flex items-center justify-between gap-2">
          <el-button type="primary" icon="Plus" size="small" @click="startCreateSubscription">
            {{ t('exportPreset.createSubscription') }}
          </el-button>
          <span class="text-xs text-[var(--el-text-color-secondary)]">
            {{ t('exportPreset.cronHint') }}
          </span>
        </div>
        <el-table v-loading="loading" :data="subscriptions" size="small" border max-height="240">
          <el-table-column :label="t('exportPreset.name')" prop="name" min-width="130" show-overflow-tooltip />
          <el-table-column :label="t('exportPreset.module')" width="110">
            <template #default="{ row }">
              {{ moduleLabel((row as ExportSubscription).module) }}
            </template>
          </el-table-column>
          <el-table-column :label="t('exportPreset.cronLabel')" width="130">
            <template #default="{ row }">
              <code class="text-xs">{{ (row as ExportSubscription).cron }}</code>
            </template>
          </el-table-column>
          <el-table-column :label="t('exportPreset.enabled')" width="80" align="center">
            <template #default="{ row }">
              <el-switch
                :model-value="(row as ExportSubscription).enabled"
                :loading="togglingSubscriptionId === (row as ExportSubscription).id"
                :aria-label="t('exportPreset.enabled')"
                @update:model-value="(v: unknown) => handleToggleSubscription(row as ExportSubscription, v === true)"
              />
            </template>
          </el-table-column>
          <el-table-column :label="t('exportPreset.lastRun')" width="190">
            <template #default="{ row }">
              <div class="text-xs">
                {{
                  (row as ExportSubscription).lastRunAt
                    ? formatPresetTime((row as ExportSubscription).lastRunAt)
                    : t('exportPreset.neverRun')
                }}
              </div>
              <div v-if="(row as ExportSubscription).lastStatus" class="mt-0.5">
                <el-tooltip
                  v-if="(row as ExportSubscription).lastError"
                  :content="(row as ExportSubscription).lastError ?? ''"
                  placement="top"
                >
                  <el-tag size="small" type="danger">{{ t('exportPreset.statusFailed') }}</el-tag>
                </el-tooltip>
                <el-tag v-else size="small" type="success">{{ t('exportPreset.statusSubmitted') }}</el-tag>
                <span v-if="(row as ExportSubscription).lastTaskId" class="ml-1">
                  #{{ (row as ExportSubscription).lastTaskId }}
                </span>
              </div>
            </template>
          </el-table-column>
          <el-table-column :label="t('exportPreset.notifyColumn')" width="150">
            <template #default="{ row }">
              <div v-if="(row as ExportSubscription).notifyChannels?.length" class="flex flex-wrap gap-1">
                <el-tag v-for="ch in (row as ExportSubscription).notifyChannels" :key="ch" size="small" type="info">
                  {{ notifyChannelLabel(ch) }}
                </el-tag>
              </div>
              <span v-else class="text-xs text-[var(--el-text-color-secondary)]">
                {{ t('exportPreset.notifyNone') }}
              </span>
              <div v-if="(row as ExportSubscription).lastNotifyStatus" class="mt-0.5">
                <el-tooltip
                  v-if="(row as ExportSubscription).lastNotifyError"
                  :content="(row as ExportSubscription).lastNotifyError ?? ''"
                  placement="top"
                >
                  <el-tag size="small" :type="notifyStatusTag((row as ExportSubscription).lastNotifyStatus ?? '')">
                    {{ notifyStatusLabel((row as ExportSubscription).lastNotifyStatus ?? '') }}
                  </el-tag>
                </el-tooltip>
                <el-tag v-else size="small" :type="notifyStatusTag((row as ExportSubscription).lastNotifyStatus ?? '')">
                  {{ notifyStatusLabel((row as ExportSubscription).lastNotifyStatus ?? '') }}
                  <template v-if="(row as ExportSubscription).lastNotifyTaskId">
                    #{{ (row as ExportSubscription).lastNotifyTaskId }}
                  </template>
                </el-tag>
              </div>
            </template>
          </el-table-column>
          <el-table-column :label="t('exportPreset.actions')" width="230" fixed="right">
            <template #default="{ row }">
              <el-button
                link
                type="primary"
                :loading="runningSubscriptionId === (row as ExportSubscription).id"
                @click="handleRunSubscription(row as ExportSubscription)"
              >
                {{
                  runningSubscriptionId === (row as ExportSubscription).id
                    ? t('exportPreset.running')
                    : t('exportPreset.runSubscription')
                }}
              </el-button>
              <el-button link type="primary" @click="startEditSubscription(row as ExportSubscription)">
                {{ t('exportPreset.edit') }}
              </el-button>
              <el-button link type="danger" @click="handleDelete('subscription', row as ExportSubscription)">
                {{ t('exportPreset.delete') }}
              </el-button>
            </template>
          </el-table-column>
          <template #empty>
            <div class="py-6 text-center text-sm text-[var(--el-text-color-secondary)]">
              {{ t('exportPreset.emptySubscriptions') }}
            </div>
          </template>
        </el-table>

        <Transition name="expand-fade">
          <div
            v-if="subscriptionFormOpen"
            class="mt-3 rounded border border-[var(--el-border-color-lighter)] p-3"
            data-testid="export-subscription-form"
          >
            <el-form label-width="120px" size="small" label-position="left">
              <el-form-item :label="t('exportPreset.name')" required>
                <el-input
                  v-model="subscriptionName"
                  :maxlength="30"
                  show-word-limit
                  :placeholder="t('exportPreset.namePlaceholder')"
                />
              </el-form-item>
              <el-form-item :label="t('exportPreset.module')" required>
                <el-select v-model="subscriptionModule" class="w-[220px]">
                  <el-option v-for="m in EXPORT_PRESET_MODULES" :key="m" :label="moduleLabel(m)" :value="m" />
                </el-select>
              </el-form-item>
              <el-form-item :label="t('exportPreset.fieldsLabel')">
                <div v-if="subscriptionAvailableFields.length" class="w-full">
                  <el-checkbox-group :model-value="subscriptionFields" @update:model-value="setSubscriptionFields">
                    <el-checkbox v-for="f in subscriptionAvailableFields" :key="f" :value="f" class="w-[150px]">
                      {{ fieldLabel(f) }}
                    </el-checkbox>
                  </el-checkbox-group>
                  <div class="mt-1">
                    <el-button link type="primary" size="small" @click="selectAllSubscriptionFields">
                      {{ t('exportDialog.selectAll') }}
                    </el-button>
                    <el-button link type="info" size="small" @click="subscriptionFields = []">
                      {{ t('exportDialog.clear') }}
                    </el-button>
                    <span class="ml-2 text-xs text-[var(--el-text-color-secondary)]">
                      {{ t('exportPreset.fieldsHint') }}
                    </span>
                  </div>
                </div>
                <span v-else class="text-xs text-[var(--el-text-color-secondary)]">
                  {{ t('exportPreset.fieldsUnsupported') }}
                </span>
              </el-form-item>
              <el-form-item :label="t('exportPreset.filters')">
                <el-input
                  v-model="subscriptionFiltersText"
                  type="textarea"
                  :rows="3"
                  :placeholder="t('exportPreset.filtersPlaceholder')"
                  @input="subscriptionFiltersError = ''"
                />
                <div v-if="subscriptionFiltersError" class="text-xs text-[var(--el-color-danger)]" role="alert">
                  {{ subscriptionFiltersError }}
                </div>
                <div v-else class="text-xs text-[var(--el-text-color-secondary)]">
                  {{ t('exportPreset.filtersHint') }}
                </div>
              </el-form-item>
              <el-form-item :label="t('exportPreset.cron')" required>
                <el-select
                  v-model="subscriptionCron"
                  filterable
                  allow-create
                  default-first-option
                  class="w-[280px]"
                  :placeholder="t('exportPreset.cronPlaceholder')"
                >
                  <el-option
                    v-for="p in EXPORT_CRON_PRESETS"
                    :key="p.key"
                    :label="`${t(`exportPreset.cronPresets.${p.key}`)}（${p.cron}）`"
                    :value="p.cron"
                  />
                </el-select>
                <div class="text-xs text-[var(--el-text-color-secondary)]">
                  {{ t('exportPreset.cronHint') }}
                </div>
              </el-form-item>
              <el-form-item :label="t('exportPreset.enabled')">
                <el-switch
                  :model-value="subscriptionEnabled"
                  :aria-label="t('exportPreset.enabled')"
                  @update:model-value="setSubscriptionEnabled"
                />
              </el-form-item>
              <el-form-item :label="t('exportPreset.notifyChannels')">
                <div class="w-full">
                  <el-checkbox-group
                    :model-value="subscriptionNotifyChannels"
                    @update:model-value="setSubscriptionNotifyChannels"
                  >
                    <el-checkbox value="site">{{ t('exportPreset.notifySite') }}</el-checkbox>
                    <el-checkbox value="email">{{ t('exportPreset.notifyEmail') }}</el-checkbox>
                  </el-checkbox-group>
                  <div class="text-xs text-[var(--el-text-color-secondary)]">
                    {{ t('exportPreset.notifyHint') }}
                  </div>
                </div>
              </el-form-item>
              <el-form-item>
                <el-button type="primary" :loading="saving" @click="handleSaveSubscription">
                  {{ saving ? t('exportPreset.saving') : t('exportPreset.save') }}
                </el-button>
                <el-button @click="closeSubscriptionForm">{{ t('exportPreset.cancel') }}</el-button>
              </el-form-item>
            </el-form>
          </div>
        </Transition>
      </el-tab-pane>
    </el-tabs>
  </el-dialog>
</template>

<script setup lang="ts">
import modal from '@/plugins/modal'
import { errorHub } from '@/utils/errorHub'
import { submitAsyncExport } from '@/api/system/asyncExport'
import type { AsyncExportModule } from '@/api/system/asyncExport'
import {
  deleteExportSubscription,
  deleteExportTemplate,
  listExportSubscriptions,
  listExportTemplates,
  runExportSubscription,
  saveExportSubscription,
  saveExportTemplate
} from '@/api/system/exportPreset'
import type {
  ExportNotifyChannel,
  ExportSubscription,
  ExportSubscriptionSaveParams,
  ExportTemplate,
  ExportTemplateSaveParams
} from '@/api/system/exportPreset'
import {
  EXPORT_CRON_PRESETS,
  EXPORT_PRESET_MODULES,
  exportPresetFields,
  formatPresetTime,
  parseFiltersText,
  stringifyFilters
} from './exportPresetMeta'

interface Props {
  modelValue: boolean
  /** 新建模板/订阅时的默认模块（任务中心默认 operlog） */
  defaultModule?: AsyncExportModule
  /** 新建时的预填筛选条件 */
  defaultFilters?: Record<string, unknown>
  /** 新建模板时的预填字段（null/未传 = 该模块全部字段） */
  defaultFields?: string[] | null
}

const props = withDefaults(defineProps<Props>(), {
  defaultModule: 'operlog',
  defaultFilters: () => ({})
})

const emit = defineEmits<{
  (e: 'update:modelValue', v: boolean): void
  (e: 'submitted', taskId: number): void
}>()

const { t } = useI18n()

const visible = computed({
  get: () => props.modelValue,
  set: (v: boolean) => emit('update:modelValue', v)
})

const activeTab = ref<string | number>('templates')
const loading = ref(false)
const saving = ref(false)
const templates = ref<ExportTemplate[]>([])
const subscriptions = ref<ExportSubscription[]>([])
const runningTemplateId = ref<string | null>(null)
const runningSubscriptionId = ref<string | null>(null)
const togglingSubscriptionId = ref<string | null>(null)

const templateFormOpen = ref(false)
const editingTemplateId = ref<string | null>(null)
const templateName = ref('')
const templateModule = ref<AsyncExportModule>(props.defaultModule)
const templateFields = ref<string[]>([])
const templateFiltersText = ref('')
const templateFiltersError = ref('')

const subscriptionFormOpen = ref(false)
const editingSubscriptionId = ref<string | null>(null)
const subscriptionName = ref('')
const subscriptionModule = ref<AsyncExportModule>(props.defaultModule)
const subscriptionFields = ref<string[]>([])
const subscriptionFiltersText = ref('')
const subscriptionFiltersError = ref('')
const subscriptionCron = ref(EXPORT_CRON_PRESETS[1]?.cron ?? '0 0 9 * * *')
const subscriptionEnabled = ref(true)
const subscriptionNotifyChannels = ref<ExportNotifyChannel[]>([])

const templateAvailableFields = computed(() => exportPresetFields(templateModule.value))
const subscriptionAvailableFields = computed(() => exportPresetFields(subscriptionModule.value))

watch(templateModule, (m: AsyncExportModule) => {
  const avail = exportPresetFields(m)
  templateFields.value = templateFields.value.filter((f) => avail.includes(f))
})

watch(subscriptionModule, (m: AsyncExportModule) => {
  const avail = exportPresetFields(m)
  subscriptionFields.value = subscriptionFields.value.filter((f) => avail.includes(f))
})

watch(visible, (v: boolean) => {
  if (v) {
    closeTemplateForm()
    closeSubscriptionForm()
    activeTab.value = 'templates'
    void loadAll()
  }
})

function moduleLabel(module: AsyncExportModule): string {
  return t(`exportPreset.modules.${module}`)
}

function fieldLabel(field: string): string {
  return t(`exportPreset.fields.${field}`)
}

async function loadAll() {
  loading.value = true
  try {
    const [tplRes, subRes] = await Promise.allSettled([listExportTemplates(), listExportSubscriptions()])
    if (tplRes.status === 'fulfilled') {
      templates.value = tplRes.value.data ?? []
    }
    if (subRes.status === 'fulfilled') {
      subscriptions.value = subRes.value.data ?? []
    }
  } finally {
    loading.value = false
  }
}

async function refreshTemplates() {
  const res = await listExportTemplates()
  templates.value = res.data ?? []
}

async function refreshSubscriptions() {
  const res = await listExportSubscriptions()
  subscriptions.value = res.data ?? []
}

function reportValidation(message: string, setError?: (msg: string) => void) {
  if (setError) setError(message)
  errorHub.report('warning', 'other', message)
}

function filtersErrorMessage(reason: 'invalid_json' | 'not_object'): string {
  return reason === 'invalid_json' ? t('exportPreset.filtersInvalidJson') : t('exportPreset.filtersMustBeObject')
}

function selectAllTemplateFields() {
  templateFields.value = [...templateAvailableFields.value]
}

function selectAllSubscriptionFields() {
  subscriptionFields.value = [...subscriptionAvailableFields.value]
}

// EP checkbox-group 的 updater 是宽类型（string|number|boolean[]），只接受字符串数组
function setTemplateFields(value: unknown) {
  if (Array.isArray(value)) {
    templateFields.value = value.filter((x): x is string => typeof x === 'string')
  }
}

function setSubscriptionFields(value: unknown) {
  if (Array.isArray(value)) {
    subscriptionFields.value = value.filter((x): x is string => typeof x === 'string')
  }
}

function setSubscriptionEnabled(value: unknown) {
  subscriptionEnabled.value = value === true
}

function setSubscriptionNotifyChannels(value: unknown) {
  if (Array.isArray(value)) {
    subscriptionNotifyChannels.value = value.filter((x): x is ExportNotifyChannel => x === 'site' || x === 'email')
  }
}

function notifyChannelLabel(channel: string): string {
  if (channel === 'site') return t('exportPreset.notifySite')
  if (channel === 'email') return t('exportPreset.notifyEmail')
  return channel
}

const NOTIFY_STATUS_KEYS = ['sent', 'partial', 'queued', 'failed', 'skipped'] as const
function notifyStatusLabel(status: string): string {
  return (NOTIFY_STATUS_KEYS as readonly string[]).includes(status)
    ? t(`exportPreset.notifyStatus.${status as (typeof NOTIFY_STATUS_KEYS)[number]}`)
    : status
}

function notifyStatusTag(status: string): 'success' | 'warning' | 'danger' | 'info' {
  if (status === 'sent') return 'success'
  if (status === 'partial' || status === 'queued') return 'warning'
  if (status === 'failed') return 'danger'
  return 'info'
}

function closeTemplateForm() {
  templateFormOpen.value = false
  editingTemplateId.value = null
  templateName.value = ''
  templateFiltersText.value = ''
  templateFiltersError.value = ''
  templateFields.value = []
}

function startCreateTemplate() {
  editingTemplateId.value = null
  templateName.value = ''
  templateModule.value = props.defaultModule
  const avail = exportPresetFields(props.defaultModule)
  const preset = props.defaultFields?.filter((f) => avail.includes(f))
  templateFields.value = preset?.length ? [...preset] : [...avail]
  templateFiltersText.value = stringifyFilters(props.defaultFilters)
  templateFiltersError.value = ''
  templateFormOpen.value = true
}

function startEditTemplate(row: ExportTemplate) {
  editingTemplateId.value = row.id
  templateName.value = row.name
  templateModule.value = row.module
  const avail = exportPresetFields(row.module)
  const saved = row.fields?.filter((f) => avail.includes(f))
  templateFields.value = saved?.length ? [...saved] : [...avail]
  templateFiltersText.value = stringifyFilters(row.filters)
  templateFiltersError.value = ''
  templateFormOpen.value = true
}

function normalizedFields(module: AsyncExportModule, selected: string[]): string[] | null {
  const avail = exportPresetFields(module)
  if (!avail.length) return null
  const cleaned = selected.filter((f) => avail.includes(f))
  // 全选等价于「全部字段」，存 null 避免字段清单扩员后旧模板漏掉新列。
  if (!cleaned.length || cleaned.length === avail.length) return null
  return cleaned
}

async function handleSaveTemplate() {
  if (saving.value) return
  const name = templateName.value.trim()
  if (!name) {
    reportValidation(t('exportPreset.nameRequired'))
    return
  }
  const parsed = parseFiltersText(templateFiltersText.value)
  if (!parsed.ok) {
    reportValidation(filtersErrorMessage(parsed.reason), (msg) => (templateFiltersError.value = msg))
    return
  }
  const payload: ExportTemplateSaveParams = {
    name,
    module: templateModule.value,
    filters: parsed.value,
    fields: normalizedFields(templateModule.value, templateFields.value)
  }
  if (editingTemplateId.value) payload.id = editingTemplateId.value
  saving.value = true
  try {
    const res = await saveExportTemplate(payload)
    templates.value = res.data ?? []
    closeTemplateForm()
    modal.msgSuccess(t('exportPreset.templateSaved'))
  } finally {
    saving.value = false
  }
}

async function handleDelete(kind: 'template' | 'subscription', row: ExportTemplate | ExportSubscription) {
  try {
    await modal.confirm(t('exportPreset.deleteConfirm', { name: row.name }))
  } catch {
    return
  }
  if (kind === 'template') {
    const res = await deleteExportTemplate(row.id)
    templates.value = res.data ?? []
    if (editingTemplateId.value === row.id) closeTemplateForm()
  } else {
    const res = await deleteExportSubscription(row.id)
    subscriptions.value = res.data ?? []
    if (editingSubscriptionId.value === row.id) closeSubscriptionForm()
  }
  modal.msgSuccess(t('exportPreset.deleted'))
}

async function handleRunTemplate(row: ExportTemplate) {
  if (runningTemplateId.value) return
  runningTemplateId.value = row.id
  try {
    const res = await submitAsyncExport({
      module: row.module,
      filters: row.filters ?? {},
      fields: row.fields ?? undefined
    })
    const taskId = res.data?.taskId
    if (taskId) {
      modal.msgSuccess(t('exportPreset.submitted', { taskId }))
      emit('submitted', taskId)
    } else {
      void refreshTemplates()
    }
  } finally {
    runningTemplateId.value = null
  }
}

function closeSubscriptionForm() {
  subscriptionFormOpen.value = false
  editingSubscriptionId.value = null
  subscriptionName.value = ''
  subscriptionFiltersText.value = ''
  subscriptionFiltersError.value = ''
  subscriptionFields.value = []
  subscriptionCron.value = EXPORT_CRON_PRESETS[1]?.cron ?? '0 0 9 * * *'
  subscriptionEnabled.value = true
  subscriptionNotifyChannels.value = []
}

function startCreateSubscription() {
  editingSubscriptionId.value = null
  subscriptionName.value = ''
  subscriptionModule.value = props.defaultModule
  const avail = exportPresetFields(props.defaultModule)
  subscriptionFields.value = [...avail]
  subscriptionFiltersText.value = stringifyFilters(props.defaultFilters)
  subscriptionFiltersError.value = ''
  subscriptionCron.value = EXPORT_CRON_PRESETS[1]?.cron ?? '0 0 9 * * *'
  subscriptionEnabled.value = true
  subscriptionNotifyChannels.value = []
  subscriptionFormOpen.value = true
}

function startEditSubscription(row: ExportSubscription) {
  editingSubscriptionId.value = row.id
  subscriptionName.value = row.name
  subscriptionModule.value = row.module
  const avail = exportPresetFields(row.module)
  const saved = row.fields?.filter((f) => avail.includes(f))
  subscriptionFields.value = saved?.length ? [...saved] : [...avail]
  subscriptionFiltersText.value = stringifyFilters(row.filters)
  subscriptionFiltersError.value = ''
  subscriptionCron.value = row.cron
  subscriptionEnabled.value = row.enabled
  subscriptionNotifyChannels.value = (row.notifyChannels ?? []).filter(
    (c): c is ExportNotifyChannel => c === 'site' || c === 'email'
  )
  subscriptionFormOpen.value = true
}

async function handleSaveSubscription() {
  if (saving.value) return
  const name = subscriptionName.value.trim()
  if (!name) {
    reportValidation(t('exportPreset.nameRequired'))
    return
  }
  const cron = subscriptionCron.value.trim()
  if (!cron) {
    reportValidation(t('exportPreset.cronRequired'))
    return
  }
  const parsed = parseFiltersText(subscriptionFiltersText.value)
  if (!parsed.ok) {
    reportValidation(filtersErrorMessage(parsed.reason), (msg) => (subscriptionFiltersError.value = msg))
    return
  }
  const payload: ExportSubscriptionSaveParams = {
    name,
    module: subscriptionModule.value,
    filters: parsed.value,
    fields: normalizedFields(subscriptionModule.value, subscriptionFields.value),
    cron,
    enabled: subscriptionEnabled.value,
    notifyChannels: [...subscriptionNotifyChannels.value]
  }
  if (editingSubscriptionId.value) payload.id = editingSubscriptionId.value
  saving.value = true
  try {
    const res = await saveExportSubscription(payload)
    subscriptions.value = res.data ?? []
    closeSubscriptionForm()
    modal.msgSuccess(t('exportPreset.subscriptionSaved'))
  } finally {
    saving.value = false
  }
}

async function handleToggleSubscription(row: ExportSubscription, enabled: boolean) {
  if (togglingSubscriptionId.value) return
  togglingSubscriptionId.value = row.id
  try {
    const res = await saveExportSubscription({
      id: row.id,
      name: row.name,
      module: row.module,
      filters: row.filters,
      fields: row.fields,
      cron: row.cron,
      enabled,
      // b643：启停重存必须带上通知渠道，否则会把已配置通知清空（后端缺省虽会保留，显式传更稳）。
      notifyChannels: [...(row.notifyChannels ?? [])]
    })
    subscriptions.value = res.data ?? []
    modal.msgSuccess(t('exportPreset.subscriptionSaved'))
  } finally {
    togglingSubscriptionId.value = null
  }
}

async function handleRunSubscription(row: ExportSubscription) {
  if (runningSubscriptionId.value) return
  runningSubscriptionId.value = row.id
  try {
    const res = await runExportSubscription(row.id)
    const result = res.data
    if (result?.subscription) {
      subscriptions.value = subscriptions.value.map((s) => (s.id === result.subscription.id ? result.subscription : s))
    } else {
      void refreshSubscriptions()
    }
    if (result?.taskId) {
      modal.msgSuccess(t('exportPreset.submitted', { taskId: result.taskId }))
      emit('submitted', result.taskId)
    }
  } finally {
    runningSubscriptionId.value = null
  }
}
</script>

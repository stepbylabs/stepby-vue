<template>
  <!-- 快捷任务管理对话框：录制页/工作台共用。绑定一条录制 + 配置回放选项，
       之后即可在右键菜单或工作台一键执行（服务端仍按当前用户校验回放权限）。 -->
  <el-dialog
    :model-value="modelValue"
    :title="t('recordingCommand.manage')"
    width="min(94%, 720px)"
    append-to-body
    destroy-on-close
    @update:model-value="emit('update:modelValue', $event)"
    @open="onOpen"
  >
    <el-alert type="info" :closable="false" show-icon class="mb-3" :title="t('recordingCommand.manageTip')" />

    <div class="cmd-toolbar mb-3">
      <el-button type="primary" :icon="Plus" @click="openForm()">{{ t('recordingCommand.add') }}</el-button>
    </div>

    <el-table :data="store.commands" size="small" v-loading="store.loading" row-key="commandId" border>
      <el-table-column prop="name" :label="t('recordingCommand.name')" min-width="130" show-overflow-tooltip />
      <el-table-column :label="t('recordingCommand.binding')" min-width="150" show-overflow-tooltip>
        <template #default="scope">
          <span>{{ scope?.row?.recordingName || t('recordingCommand.emptyBinding') }}</span>
        </template>
      </el-table-column>
      <el-table-column :label="t('recordingCommand.placement')" width="110">
        <template #default="scope">
          <el-tag size="small" effect="plain">{{ placementLabel(scope?.row?.placement) }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column prop="scope" :label="t('recordingCommand.scope')" min-width="120" show-overflow-tooltip />
      <el-table-column :label="t('recordingCommand.enabled')" width="70" align="center">
        <template #default="scope">
          <el-tag :type="scope?.row?.enabled ? 'success' : 'info'" size="small" effect="dark">
            {{ scope?.row?.enabled ? '✓' : '✗' }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column :label="t('common.column.operation')" width="130" align="center">
        <template #default="scope">
          <el-button
            link
            type="primary"
            size="small"
            :disabled="!scope?.row"
            @click="scope?.row && openForm(scope.row as RecordingCommand)"
          >
            {{ t('common.edit') }}
          </el-button>
          <el-button
            link
            type="danger"
            size="small"
            :disabled="!scope?.row"
            :loading="runningIds.includes(scope?.row?.commandId ?? -1)"
            @click="scope?.row && onDelete(scope.row as RecordingCommand)"
          >
            {{ t('common.delete') }}
          </el-button>
        </template>
      </el-table-column>
    </el-table>

    <template #footer>
      <el-button @click="emit('update:modelValue', false)">{{ t('common.cancel') }}</el-button>
    </template>
  </el-dialog>

  <!-- 新增/编辑子对话框 -->
  <el-dialog
    v-model="formOpen"
    :title="editing ? t('recordingCommand.edit') : t('recordingCommand.add')"
    width="min(94%, 560px)"
    append-to-body
    destroy-on-close
    :before-close="beforeClose"
  >
    <el-form ref="formRef" :model="form" :rules="formRules" label-width="110px" v-loading="submitting">
      <el-form-item :label="t('recordingCommand.name')" prop="name" required>
        <el-input v-model="form.name" maxlength="60" show-word-limit />
      </el-form-item>
      <el-form-item :label="t('recordingCommand.icon')">
        <el-select
          v-model="form.icon"
          clearable
          filterable
          :placeholder="t('recordingCommand.icon')"
          style="width: 100%"
        >
          <el-option v-for="ic in ICON_CHOICES" :key="ic" :label="ic" :value="ic" />
        </el-select>
      </el-form-item>
      <el-form-item :label="t('recordingCommand.binding')" prop="recordingId" required>
        <el-select
          v-model="form.recordingId"
          filterable
          :loading="recordingsLoading"
          :placeholder="t('recordingCommand.binding')"
          style="width: 100%"
        >
          <!-- 编辑一条绑定录制已被删的命令：补一个禁用的空态选项，避免下拉里只剩裸 ID 无法辨认 -->
          <el-option
            v-if="editing && !recordings.some((rec) => rec.recordingId === form.recordingId)"
            :key="'dead-binding'"
            :label="t('recordingCommand.emptyBinding')"
            :value="form.recordingId ?? 0"
            disabled
          />
          <el-option v-for="rec in recordings" :key="rec.recordingId" :label="rec.name" :value="rec.recordingId" />
        </el-select>
      </el-form-item>
      <el-form-item :label="t('recordingCommand.placement')">
        <el-select v-model="form.placement" style="width: 100%">
          <el-option value="both" :label="t('recordingCommand.placementBoth')" />
          <el-option value="context" :label="t('recordingCommand.placementContext')" />
          <el-option value="workbench" :label="t('recordingCommand.placementWorkbench')" />
        </el-select>
      </el-form-item>
      <el-form-item :label="t('recordingCommand.scope')">
        <el-input v-model="form.scope" :placeholder="t('recordingCommand.scopeTip')" />
        <div class="form-tip">{{ t('recordingCommand.scopeTip') }}</div>
      </el-form-item>
      <el-form-item :label="t('recordingCommand.enabled')">
        <el-switch :model-value="form.enabled" @update:model-value="form.enabled = Boolean($event)" />
      </el-form-item>
      <el-form-item :label="t('recordingCommand.options')">
        <div class="options-box">
          <el-checkbox :model-value="form.stopOnError" @update:model-value="form.stopOnError = Boolean($event)">
            {{ t('recordingCommand.stopOnError') }}
          </el-checkbox>
          <div class="options-row">
            <span>{{ t('recordingCommand.maxSteps') }}</span>
            <el-input-number
              :model-value="form.maxSteps"
              @update:model-value="form.maxSteps = $event ?? 50"
              :min="1"
              :max="200"
              controls-position="right"
            />
          </div>
          <div class="options-row">
            <span>{{ t('recordingCommand.timeoutSecs') }}</span>
            <el-input-number
              :model-value="form.timeoutSecs"
              @update:model-value="form.timeoutSecs = $event ?? 10"
              :min="1"
              :max="30"
              controls-position="right"
            />
          </div>
          <div class="options-row options-row--col">
            <span>{{ t('recordingCommand.vars') }}</span>
            <el-input v-model="form.varsText" type="textarea" :rows="3" placeholder='{"deptId":"12"}' />
          </div>
        </div>
      </el-form-item>
    </el-form>

    <template #footer>
      <el-button @click="cancel">{{ t('common.cancel') }}</el-button>
      <el-button type="primary" :loading="submitting" @click="onSubmit">{{ t('common.save') }}</el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { reactive, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Plus } from '@element-plus/icons-vue'
import { COMMAND_ICON_CHOICES } from '@/components/RecordingCommand/commandIcons'
import useRecordingCommandStore from '@/store/modules/recordingCommand'
import { useDialogDirtyGuard } from '@/composables/useDialogDirtyGuard'
import { useRowActionGuard } from '@/composables/useRowActionGuard'
import { createLatestGuard } from '@/composables/latestRequest'
import { SERVER_MAX_PAGE_SIZE } from '@/utils/paging'
import type { FormInstance, FormRules } from 'element-plus'
import {
  addRecordingCommand,
  delRecordingCommand,
  parseCommandOptions,
  updateRecordingCommand,
  type CommandPlacement,
  type RecordingCommand
} from '@/api/tool/recordingCommand'
// listRecording / OpRecording 的单一事实源在 recording.ts
import { listRecording, type OpRecording } from '@/api/tool/recording'

defineProps<{ modelValue: boolean }>()
const emit = defineEmits<{ (e: 'update:modelValue', v: boolean): void }>()

const { t } = useI18n()
const store = useRecordingCommandStore()

const recordings = ref<OpRecording[]>([])
// b612：对话框重复打开/快速关闭重开会并发两次命令与录制列表请求，旧响应可覆盖新列表；
// 同时把 store.load 的拒绝收进本地（此前 await store.load 不在 try 内，失败会逸出 @open
// 成为未处理拒绝并跳过录制下拉加载）。两个独立请求并行、allSettled 收口。
const recordingsGuard = createLatestGuard()
const recordingsLoading = ref(false)
const formOpen = ref(false)
const submitting = ref(false)
const editing = ref<RecordingCommand | null>(null)

interface FormState {
  name: string
  icon: string
  recordingId: number | null
  placement: CommandPlacement
  scope: string
  enabled: boolean
  stopOnError: boolean
  maxSteps: number
  timeoutSecs: number
  varsText: string
}
const form = reactive<FormState>({
  name: '',
  icon: '',
  recordingId: null,
  placement: 'both',
  scope: '*',
  enabled: true,
  stopOnError: true,
  maxSteps: 50,
  timeoutSecs: 10,
  varsText: ''
})

// b322：对话框关闭语义走 useDialogDirtyGuard 单一实现——X / 遮罩 / Esc 三条通道
// 都经 beforeClose 确认，未保存的表单不再被静默丢弃（dialogCloseSemantics 守卫）。
const { beforeClose, cancel, snapshot, markSaved } = useDialogDirtyGuard(formOpen, form)

// b322：真必填校验（required 必须配 prop + rules——假必填星号守卫）。
// 提交前的 toast 校验保留作为兜底，两者不冲突。
const formRules: FormRules = {
  name: [{ required: true, message: () => t('recordingCommand.name'), trigger: 'blur' }],
  recordingId: [{ required: true, message: () => t('recordingCommand.binding'), trigger: 'change' }]
}
const formRef = ref<FormInstance | null>(null)

// b322：删除动作走行守卫——同步占闸防连点双确认双删除（confirmActionGate 守卫）。
const { runningIds, guarded } = useRowActionGuard()

/**
 * 可选图标：单一事实源在 `commandIcons`（与右键菜单/工作台共用）。
 * b328 前这里是第三份手写清单，注释只能"声称"对齐——加一个图标漏改一处就静默漂移。
 */
const ICON_CHOICES = COMMAND_ICON_CHOICES

function placementLabel(p: CommandPlacement): string {
  if (p === 'context') return t('recordingCommand.placementContext')
  if (p === 'workbench') return t('recordingCommand.placementWorkbench')
  return t('recordingCommand.placementBoth')
}

async function onOpen(): Promise<void> {
  if (recordingsLoading.value) return
  const ticket = recordingsGuard.begin()
  recordingsLoading.value = true
  try {
    const [commandsResult, recordingsResult] = await Promise.allSettled([
      store.load(true),
      listRecording({ pageNum: 1, pageSize: SERVER_MAX_PAGE_SIZE, status: 'ready' })
    ])
    if (!recordingsGuard.isCurrent(ticket)) return
    recordings.value = recordingsResult.status === 'fulfilled' ? (recordingsResult.value?.rows ?? []) : []
    if (commandsResult.status === 'rejected' && import.meta.env.DEV) {
      console.error('[recordingCommand] 命令列表加载失败:', commandsResult.reason)
    }
  } finally {
    if (recordingsGuard.isCurrent(ticket)) recordingsLoading.value = false
  }
}

function openForm(row?: RecordingCommand): void {
  editing.value = row ?? null
  const parsed = row ? parseCommandOptions(row.optionsJson) : {}
  form.name = row?.name ?? ''
  form.icon = row?.icon ?? ''
  form.recordingId = row?.recordingId ?? recordings.value[0]?.recordingId ?? null
  form.placement = row?.placement ?? 'both'
  form.scope = row?.scope ?? '*'
  form.enabled = row?.enabled ?? true
  form.stopOnError = parsed.stopOnError !== false
  form.maxSteps = parsed.maxSteps ?? 50
  form.timeoutSecs = parsed.timeoutSecs ?? 10
  form.varsText = parsed.vars ? JSON.stringify(parsed.vars, null, 2) : ''
  formOpen.value = true
  // 脏守卫基准 = 打开瞬间的表单（异步载入数据后必须再调一次的同款契约）
  snapshot()
}

/**
 * 构造 optionsJson；变量框填了却不是合法 JSON 时返回 null（阻止提交）。
 * 此前 catch 里静默吞成 {}：用户填错（如缺引号）后提示"已保存"，重开变量框为空，
 * 回放因缺变量失败且用户完全不知情——与录制页 parseVars 的错误提示口径对齐。
 */
function buildOptionsJson(): string | null {
  let vars: Record<string, string> = {}
  if (form.varsText.trim()) {
    try {
      const parsed = JSON.parse(form.varsText) as unknown
      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
        ElMessage.error(t('recordingCommand.varsInvalid'))
        return null
      }
      vars = Object.fromEntries(Object.entries(parsed as Record<string, unknown>).map(([k, v]) => [k, String(v)]))
    } catch {
      ElMessage.error(t('recordingCommand.varsInvalid'))
      return null
    }
  }
  return JSON.stringify({
    stopOnError: form.stopOnError,
    maxSteps: form.maxSteps,
    timeoutSecs: form.timeoutSecs,
    vars
  })
}

async function onSubmit(): Promise<void> {
  // b322：同步占闸必须是函数体第一件事（busyGateOrder 守卫）——validate 是 await，
  // 占闸晚于它则连点会各提交一次
  if (submitting.value) return
  submitting.value = true
  try {
    // 表单 rules 校验（真必填星号的承重面）；缺名与缺绑定分开提示（b320 深审 #2）
    const valid = await formRef.value?.validate().catch(() => false)
    if (!valid) return
    // rules 兜底 + TS 收窄（正常路径到不了这里：inline 错误已由 rules 呈现）
    if (!form.name.trim()) {
      ElMessage.warning(t('recordingCommand.name'))
      return
    }
    if (form.recordingId == null) {
      ElMessage.warning(t('recordingCommand.binding'))
      return
    }
    const optionsJson = buildOptionsJson()
    if (optionsJson === null) return // 变量非法，已提示，阻止提交
    const payload = {
      name: form.name.trim(),
      icon: form.icon,
      recordingId: form.recordingId,
      placement: form.placement,
      scope: form.scope.trim() || '*',
      enabled: form.enabled,
      sort: editing.value?.sort ?? 0,
      optionsJson
    }
    const epochAtStart = store.sessionEpoch
    const res = editing.value
      ? await updateRecordingCommand(editing.value.commandId, payload)
      : await addRecordingCommand(payload)
    // b615：登出/换号后迟到的保存响应不得写进新会话的共享 store，也不再弹成功提示
    if (epochAtStart !== store.sessionEpoch) return
    if (res?.data) store.upsertLocal(res.data, epochAtStart)
    ElMessage.success(t('recordingCommand.saved'))
    markSaved()
    formOpen.value = false
  } catch {
    // 拦截器已提示
  } finally {
    submitting.value = false
  }
}

async function onDelete(row: RecordingCommand): Promise<void> {
  // b322：同步占闸 + 确认框 + 动作三段经 useRowActionGuard（连点不会弹两个确认框、
  // 不会各删一遍；confirmed 拒绝/取消自动释放）
  await guarded(
    row.commandId,
    () =>
      ElMessageBox.confirm(t('recordingCommand.deleteConfirm', { name: row.name }), t('common.tip'), {
        type: 'warning'
      }),
    async () => {
      const epochAtStart = store.sessionEpoch
      await delRecordingCommand(row.commandId)
      if (epochAtStart !== store.sessionEpoch) return
      store.removeLocal(row.commandId, epochAtStart)
      ElMessage.success(t('recordingCommand.deleted'))
    }
  )
}
</script>

<style lang="scss" scoped>
.cmd-toolbar {
  display: flex;
  justify-content: flex-end;
}
.form-tip {
  font-size: 12px;
  color: var(--el-text-color-secondary);
  line-height: 1.4;
  margin-top: 2px;
}
.options-box {
  width: 100%;
  padding: 10px 12px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 6px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.options-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  &--col {
    flex-direction: column;
    align-items: stretch;
  }
}
</style>

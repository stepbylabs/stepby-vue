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
        <template #default="{ row }">
          <span>{{ row.recordingName || t('recordingCommand.emptyBinding') }}</span>
        </template>
      </el-table-column>
      <el-table-column :label="t('recordingCommand.placement')" width="110">
        <template #default="{ row }">
          <el-tag size="small" effect="plain">{{ placementLabel(row.placement) }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column prop="scope" :label="t('recordingCommand.scope')" min-width="120" show-overflow-tooltip />
      <el-table-column :label="t('recordingCommand.enabled')" width="70" align="center">
        <template #default="{ row }">
          <el-tag :type="row.enabled ? 'success' : 'info'" size="small" effect="dark">
            {{ row.enabled ? '✓' : '✗' }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column :label="t('common.column.operation')" width="130" align="center">
        <template #default="{ row }">
          <el-button link type="primary" size="small" @click="openForm(row as RecordingCommand)">
            {{ t('common.edit') }}
          </el-button>
          <el-button link type="danger" size="small" @click="onDelete(row as RecordingCommand)">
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
  >
    <el-form :model="form" label-width="110px" v-loading="submitting">
      <el-form-item :label="t('recordingCommand.name')" required>
        <el-input v-model="form.name" maxlength="60" show-word-limit />
      </el-form-item>
      <el-form-item :label="t('recordingCommand.binding')" required>
        <el-select
          v-model="form.recordingId"
          filterable
          :placeholder="t('recordingCommand.binding')"
          style="width: 100%"
        >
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
      <el-button @click="formOpen = false">{{ t('common.cancel') }}</el-button>
      <el-button type="primary" :loading="submitting" @click="onSubmit">{{ t('common.save') }}</el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { reactive, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Plus } from '@element-plus/icons-vue'
import useRecordingCommandStore from '@/store/modules/recordingCommand'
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
const formOpen = ref(false)
const submitting = ref(false)
const editing = ref<RecordingCommand | null>(null)

interface FormState {
  name: string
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
  recordingId: null,
  placement: 'both',
  scope: '*',
  enabled: true,
  stopOnError: true,
  maxSteps: 50,
  timeoutSecs: 10,
  varsText: ''
})

function placementLabel(p: CommandPlacement): string {
  if (p === 'context') return t('recordingCommand.placementContext')
  if (p === 'workbench') return t('recordingCommand.placementWorkbench')
  return t('recordingCommand.placementBoth')
}

async function onOpen(): Promise<void> {
  await store.load(true)
  try {
    const res = await listRecording({ pageNum: 1, pageSize: 200, status: 'ready' })
    recordings.value = res?.rows ?? []
  } catch {
    recordings.value = []
  }
}

function openForm(row?: RecordingCommand): void {
  editing.value = row ?? null
  const parsed = row ? parseCommandOptions(row.optionsJson) : {}
  form.name = row?.name ?? ''
  form.recordingId = row?.recordingId ?? recordings.value[0]?.recordingId ?? null
  form.placement = row?.placement ?? 'both'
  form.scope = row?.scope ?? '*'
  form.enabled = row?.enabled ?? true
  form.stopOnError = parsed.stopOnError !== false
  form.maxSteps = parsed.maxSteps ?? 50
  form.timeoutSecs = parsed.timeoutSecs ?? 10
  form.varsText = parsed.vars ? JSON.stringify(parsed.vars, null, 2) : ''
  formOpen.value = true
}

function buildOptionsJson(): string {
  let vars: Record<string, string> = {}
  if (form.varsText.trim()) {
    try {
      vars = JSON.parse(form.varsText) as Record<string, string>
    } catch {
      vars = {}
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
  if (!form.name.trim() || form.recordingId == null) {
    ElMessage.warning(t('recordingCommand.name'))
    return
  }
  submitting.value = true
  const payload = {
    name: form.name.trim(),
    recordingId: form.recordingId,
    placement: form.placement,
    scope: form.scope.trim() || '*',
    enabled: form.enabled,
    sort: editing.value?.sort ?? 0,
    optionsJson: buildOptionsJson()
  }
  try {
    const res = editing.value
      ? await updateRecordingCommand(editing.value.commandId, payload)
      : await addRecordingCommand(payload)
    if (res?.data) store.upsertLocal(res.data)
    ElMessage.success(t('recordingCommand.saved'))
    formOpen.value = false
  } catch {
    // 拦截器已提示
  } finally {
    submitting.value = false
  }
}

async function onDelete(row: RecordingCommand): Promise<void> {
  try {
    await ElMessageBox.confirm(t('recordingCommand.deleteConfirm', { name: row.name }), t('common.tip'), {
      type: 'warning'
    })
  } catch {
    return
  }
  try {
    await delRecordingCommand(row.commandId)
    store.removeLocal(row.commandId)
    ElMessage.success(t('recordingCommand.deleted'))
  } catch {
    // 拦截器已提示
  }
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

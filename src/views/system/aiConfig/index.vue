<template>
  <div class="app-container p-4" v-loading="loading">
    <el-card shadow="never" class="mb-4">
      <template #header>
        <div class="card-header flex items-center justify-between font-medium">
          <span class="flex items-center gap-1.5">
            <el-icon><Setting /></el-icon>
            {{ t('aiConfig.title') }}
          </span>
          <div class="flex items-center gap-3">
            <el-button :loading="testing" type="warning" plain icon="Connection" :disabled="!loaded" @click="onTest">
              {{ t('aiConfig.btn.test') }}
            </el-button>
            <el-button
              type="primary"
              icon="Check"
              :loading="saving"
              :disabled="!loaded"
              v-hasPermi="['system:aiConfig:edit']"
              @click="onSave"
            >
              {{ t('common.save') }}
            </el-button>
          </div>
        </div>
      </template>

      <el-alert :title="t('aiConfig.tip.dualSource')" type="info" :closable="false" class="mb-4" />
      <el-alert
        :title="t('aiConfig.tip.safety')"
        type="warning"
        :closable="false"
        class="mb-4"
        data-test="ai-config-safety-tip"
      />
      <el-alert v-if="loadError" type="error" :closable="false" class="mb-4" data-test="ai-config-load-error">
        <template #title>
          <div class="flex items-center justify-between">
            <span>{{ t('aiConfig.loadFailed') }}</span>
            <el-button link type="primary" :loading="loading" @click="load">{{ t('common.retry') }}</el-button>
          </div>
        </template>
      </el-alert>

      <el-form label-width="180px" class="max-w-[720px]" :disabled="!loaded">
        <el-form-item :label="t('aiConfig.field.enabled')">
          <el-switch :model-value="form.enabled" @update:model-value="setEnabled" />
        </el-form-item>
        <el-form-item :label="t('aiConfig.field.provider')">
          <div>
            <el-select
              :model-value="form.provider"
              class="w-[280px]"
              data-test="ai-config-provider"
              @update:model-value="onProviderChange"
            >
              <el-option :label="t('aiConfig.provider.openai')" value="openai" />
              <el-option :label="t('aiConfig.provider.custom')" value="custom" />
              <el-option :label="t('aiConfig.provider.anthropic')" value="anthropic" />
              <el-option :label="t('aiConfig.provider.gemini')" value="gemini" />
            </el-select>
            <div class="text-xs text-text-secondary mt-1 w-[520px]">
              {{ t('aiConfig.tip.provider') }}
            </div>
          </div>
        </el-form-item>
        <el-form-item :label="t('aiConfig.field.baseUrl')">
          <el-input
            v-model="form.baseUrl"
            :maxlength="300"
            :placeholder="baseUrlPlaceholder"
            class="w-[420px]"
            :aria-label="baseUrlPlaceholder"
          />
        </el-form-item>
        <el-form-item :label="t('aiConfig.field.apiKey')">
          <el-input
            v-model="apiKeyInput"
            type="password"
            show-password
            :maxlength="200"
            :placeholder="hasKey ? t('aiConfig.ph.apiKeyKeep') : t('aiConfig.ph.apiKeyNew')"
            class="w-[420px]"
          />
          <div v-if="hasKey" class="text-xs text-text-secondary mt-1 w-[420px]">
            {{ t('aiConfig.tip.apiKeyMasked', { masked: maskedKey }) }}
          </div>
        </el-form-item>
        <el-form-item :label="t('aiConfig.field.model')">
          <el-input
            v-model="form.model"
            :maxlength="100"
            :placeholder="modelPlaceholder"
            :aria-label="modelPlaceholder"
            class="w-[280px]"
          />
        </el-form-item>
        <el-form-item :label="t('aiConfig.field.allowedTables')">
          <el-select
            v-model="form.allowedTables"
            multiple
            filterable
            allow-create
            default-first-option
            :placeholder="t('aiConfig.ph.allowedTables')"
            class="w-[520px]"
            :aria-label="t('aiConfig.ph.allowedTables')"
          >
            <el-option v-for="tb in tableOptions" :key="tb" :label="tb" :value="tb" />
          </el-select>
        </el-form-item>
        <el-divider content-position="left">{{ t('aiConfig.quota.section') }}</el-divider>
        <el-alert
          :title="t('aiConfig.quota.tip')"
          type="info"
          :closable="false"
          class="mb-4"
          data-test="ai-config-quota-tip"
        />
        <el-form-item v-for="field in quotaFields" :key="field.key" :label="t(field.label)">
          <el-input-number
            :model-value="form[field.key]"
            :min="0"
            :max="1000000000"
            :step="field.step"
            :precision="0"
            controls-position="right"
            class="w-[200px]"
            :data-test="`ai-config-quota-${field.test}`"
            :aria-label="t(field.label)"
            @update:model-value="(value: number | undefined) => setQuota(field.key, value)"
          />
        </el-form-item>
        <el-divider content-position="left">{{ t('aiConfig.semantic.section') }}</el-divider>
        <el-alert
          :title="t('aiConfig.semantic.tip')"
          type="info"
          :closable="false"
          class="mb-4"
          data-test="ai-config-semantic-tip"
        />
        <el-form-item :label="t('aiConfig.semantic.notes')">
          <el-input
            v-model="form.semanticNotes"
            type="textarea"
            :rows="3"
            :maxlength="4000"
            show-word-limit
            :placeholder="t('aiConfig.semantic.notesPh')"
            data-test="ai-config-semantic-notes"
          />
        </el-form-item>
        <el-form-item :label="t('aiConfig.semantic.examples')">
          <el-input
            v-model="form.fewShotExamples"
            type="textarea"
            :rows="4"
            :maxlength="8000"
            show-word-limit
            :placeholder="t('aiConfig.semantic.examplesPh')"
            data-test="ai-config-semantic-examples"
          />
        </el-form-item>
        <el-form-item :label="t('aiConfig.semantic.template')">
          <el-input
            v-model="form.promptTemplate"
            type="textarea"
            :rows="3"
            :maxlength="3000"
            show-word-limit
            :placeholder="t('aiConfig.semantic.templatePh')"
            data-test="ai-config-semantic-template"
          />
        </el-form-item>
        <el-form-item :label="t('aiConfig.semantic.dictMappings')">
          <el-input
            v-model="form.dictMappings"
            type="textarea"
            :rows="3"
            :maxlength="8000"
            show-word-limit
            :placeholder="t('aiConfig.semantic.dictMappingsPh')"
            data-test="ai-config-semantic-dict"
          />
        </el-form-item>
      </el-form>
    </el-card>
  </div>
</template>

<script setup lang="ts" name="AiConfig">
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { ElMessage } from 'element-plus'
import { Setting } from '@element-plus/icons-vue'
import { getAiConfig, testAiConfig, updateAiConfig } from '@/api/system/aiConfig'
import { isBoolean, writeRefField } from '@/utils/epModel'

const { t } = useI18n()
const loading = ref(false)
const saving = ref(false)
const testing = ref(false)
const hasKey = ref(false)
const maskedKey = ref('')
/** 服务端配置是否已成功读到：未读到就不允许保存——否则表单里的默认值
 * （enabled=false、空 baseUrl/model）会被当成用户输入写回 `sys.ai.*`，
 * 一次加载失败就能把整段 AI 配置清空并关闭。 */
const loaded = ref(false)
const loadError = ref(false)
// 与后端 `default_ai_allowed_tables`（10 表）逐项一致：旧清单里的 sys_config（含
// config_value 配置明文）与 sys_tenant（租户主数据）不得再作为默认可选项露给管理员。
const tableOptions = ref<string[]>([
  'sys_user',
  'sys_dept',
  'sys_role',
  'sys_post',
  'sys_dict_type',
  'sys_dict_data',
  'sys_notice',
  'sys_job',
  'sys_logininfor',
  'sys_oper_log'
])

type QuotaKey = 'dailyRequestLimit' | 'dailyTokenLimit' | 'tenantDailyRequestLimit' | 'tenantDailyTokenLimit'
const quotaFields: { key: QuotaKey; label: string; step: number; test: string }[] = [
  { key: 'dailyRequestLimit', label: 'aiConfig.quota.userRequests', step: 1, test: 'user-requests' },
  { key: 'dailyTokenLimit', label: 'aiConfig.quota.userTokens', step: 1000, test: 'user-tokens' },
  { key: 'tenantDailyRequestLimit', label: 'aiConfig.quota.tenantRequests', step: 1, test: 'tenant-requests' },
  { key: 'tenantDailyTokenLimit', label: 'aiConfig.quota.tenantTokens', step: 1000, test: 'tenant-tokens' }
]
const form = ref({
  enabled: false,
  provider: 'openai',
  baseUrl: '',
  model: '',
  allowedTables: [] as string[],
  // el-input-number 的 v-model 允许清空回写 undefined，字段类型显式纳入 undefined，
  // 提交时再归一为 0（不限额）；避免模板类型检查报 number|undefined 不可赋给 number。
  dailyRequestLimit: 0 as number | undefined,
  dailyTokenLimit: 0 as number | undefined,
  tenantDailyRequestLimit: 0 as number | undefined,
  tenantDailyTokenLimit: 0 as number | undefined,
  // R6-U 语义层（空串 = 关闭对应增强）；上限与后端 ai::semantic 常量一致
  semanticNotes: '',
  fewShotExamples: '',
  promptTemplate: '',
  dictMappings: ''
})
// R6-P：各 provider 的原生/兼容协议默认值（仅用于切换提供方时自动填充，不覆盖自定义值）
const PROVIDER_PRESETS: Record<string, { baseUrl: string; model: string }> = {
  openai: { baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  custom: { baseUrl: '', model: '' },
  anthropic: { baseUrl: 'https://api.anthropic.com/v1', model: 'claude-sonnet-4-5-20250929' },
  gemini: { baseUrl: 'https://generativelanguage.googleapis.com/v1beta', model: 'gemini-2.5-flash' }
}
const baseUrlPlaceholder = computed(() => {
  if (form.value.provider === 'anthropic') return t('aiConfig.ph.baseUrlAnthropic')
  if (form.value.provider === 'gemini') return t('aiConfig.ph.baseUrlGemini')
  return t('aiConfig.ph.baseUrl')
})
const modelPlaceholder = computed(() => {
  if (form.value.provider === 'anthropic') return t('aiConfig.ph.modelAnthropic')
  if (form.value.provider === 'gemini') return t('aiConfig.ph.modelGemini')
  return t('aiConfig.ph.model')
})
/** 切换 provider：仅当当前 Base URL/模型尚未被管理员改过（为空或仍是上一提供方的默认值）时
 *  自动切换为新协议的默认值——含切到 `custom` 时清空原协议默认端点（否则会拿 Anthropic 地址
 *  按 OpenAI 兼容协议发请求）；管理员手填的自定义端点/模型保持不动。 */
function onProviderChange(value: unknown) {
  if (typeof value !== 'string' || value === form.value.provider) return
  const previous = PROVIDER_PRESETS[form.value.provider]
  const next = PROVIDER_PRESETS[value]
  if (!next) return
  const currentBase = form.value.baseUrl.trim()
  const currentModel = form.value.model.trim()
  form.value.provider = value
  const baseUntouched = !currentBase || (!!previous?.baseUrl && currentBase === previous.baseUrl)
  const modelUntouched = !currentModel || (!!previous?.model && currentModel === previous.model)
  if (baseUntouched) form.value.baseUrl = next.baseUrl
  if (modelUntouched) form.value.model = next.model
}
function setQuota(key: QuotaKey, value: number | undefined) {
  form.value[key] = value
}
const apiKeyInput = ref('')
// EP switch 写回宽域 → boolean（越界丢弃；switch 实测会回弹）
const setEnabled = writeRefField(form, 'enabled', isBoolean)

async function load() {
  if (loading.value) return
  loading.value = true
  loaded.value = false
  loadError.value = false
  try {
    const res = await getAiConfig()
    const vo = res.data
    if (vo) {
      form.value.enabled = vo.enabled
      form.value.provider = vo.provider
      form.value.baseUrl = vo.baseUrl
      form.value.model = vo.model
      form.value.allowedTables = [...vo.allowedTables]
      // R6-Q：旧后端缺字段时回退 0（不限额），避免 undefined 进入 el-input-number
      form.value.dailyRequestLimit = Number(vo.dailyRequestLimit ?? 0)
      form.value.dailyTokenLimit = Number(vo.dailyTokenLimit ?? 0)
      form.value.tenantDailyRequestLimit = Number(vo.tenantDailyRequestLimit ?? 0)
      form.value.tenantDailyTokenLimit = Number(vo.tenantDailyTokenLimit ?? 0)
      // R6-U：旧后端缺字段时回退空串（关闭增强），避免 undefined 进入输入框
      form.value.semanticNotes = vo.semanticNotes ?? ''
      form.value.fewShotExamples = vo.fewShotExamples ?? ''
      form.value.promptTemplate = vo.promptTemplate ?? ''
      form.value.dictMappings = vo.dictMappings ?? ''
      hasKey.value = vo.hasApiKey
      maskedKey.value = vo.apiKeyMasked
      // 候选下拉合并服务端白名单
      for (const tb of vo.allowedTables) {
        if (!tableOptions.value.includes(tb)) tableOptions.value.push(tb)
      }
      loaded.value = true
    } else {
      loadError.value = true
    }
  } catch (e) {
    loadError.value = true
    if (import.meta.env.DEV) console.error('[aiConfig] load failed:', e)
  } finally {
    loading.value = false
  }
}

/** 保存与"测试连接"共用同一份载荷（b341）：两处各拼一遍字段，迟早漂成"保存的是 A、测的是 B"。 */
function buildPayload() {
  return {
    enabled: form.value.enabled,
    provider: form.value.provider,
    baseUrl: form.value.baseUrl.trim(),
    // 留空 = 保留原值（不覆盖已存密文）；测试连接同样按"空 = 沿用已存凭据"叠加
    apiKey: apiKeyInput.value.trim(),
    model: form.value.model.trim(),
    allowedTables: form.value.allowedTables,
    // R6-Q：四项日配额始终随表单提交（0 = 不限额，显式清零可关闭限额）
    dailyRequestLimit: Number(form.value.dailyRequestLimit ?? 0),
    dailyTokenLimit: Number(form.value.dailyTokenLimit ?? 0),
    tenantDailyRequestLimit: Number(form.value.tenantDailyRequestLimit ?? 0),
    tenantDailyTokenLimit: Number(form.value.tenantDailyTokenLimit ?? 0),
    // R6-U：语义层四项始终随表单提交（空串 = 清空关闭；不提交则后端保留原值）
    semanticNotes: form.value.semanticNotes,
    fewShotExamples: form.value.fewShotExamples,
    promptTemplate: form.value.promptTemplate,
    dictMappings: form.value.dictMappings
  }
}

async function onSave() {
  if (!loaded.value) return
  if (saving.value) return
  saving.value = true
  try {
    await updateAiConfig(buildPayload())
    ElMessage.success(t('common.saveSuccess'))
    await load()
    apiKeyInput.value = ''
  } catch {
    // request 拦截器已统一弹错误
  } finally {
    saving.value = false
  }
}

async function onTest() {
  // 与保存同一道闸：未读到服务端配置时屏上只是空默认值，拿它当草稿测试会把
  // “屏上这份配置”的承诺变成测试库里的旧值；加载中/加载失败同样不得出网。
  if (!loaded.value) return
  if (testing.value) return
  testing.value = true
  try {
    // b341：测的是**屏上这份配置**（未保存的改动一并生效），不是库里的旧值
    const res = await testAiConfig(buildPayload())
    ElMessage.success(res.msg || t('aiConfig.tip.testOk'))
  } catch {
    // 拦截器已弹错误摘要
  } finally {
    testing.value = false
  }
}

onMounted(load)
</script>

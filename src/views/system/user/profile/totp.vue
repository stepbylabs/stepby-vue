<template>
  <el-card class="totp-card" shadow="hover">
    <template #header>
      <div class="flex items-center gap-3">
        <span>
          <el-icon><Lock /></el-icon>
          {{ t('profile.mfaSetting') }}
        </span>
        <template v-if="loadState === 'ok'">
          <el-tag v-if="status.enabled" type="success">{{ t('profile.totp.enabled') }}</el-tag>
          <el-tag v-else type="info">{{ t('profile.totp.disabled') }}</el-tag>
        </template>
      </div>
    </template>

    <!-- 状态未知时不得渲染"未启用"（那会把未知变成一条安全事实） -->
    <div v-if="loadState === 'loading'" class="py-6 text-center text-text-secondary">
      {{ t('common.loading') }}
    </div>
    <el-alert
      v-else-if="loadState === 'error'"
      :title="t('profile.totp.statusLoadFailed')"
      type="error"
      :closable="false"
      show-icon
      class="mb20"
    >
      <el-button link type="primary" :loading="statusLoading" @click="loadStatus">{{ t('common.retry') }}</el-button>
    </el-alert>

    <Transition v-else mode="out-in" name="fade-slide">
      <!-- 已启用 TOTP 状态 -->
      <div v-if="status.enabled && !showDisable" key="enabled" class="enabled-state">
        <el-alert :title="t('profile.totp.enabledTip')" type="success" :closable="false" show-icon>
          <template #default>
            <p>{{ t('profile.totp.enabledDesc') }}</p>
          </template>
        </el-alert>
        <el-button type="danger" plain icon="Close" @click="showDisable = true" class="mt20">
          {{ t('profile.totp.disabled') }}
        </el-button>
      </div>

      <!-- 关闭 TOTP 表单 -->
      <div v-else-if="status.enabled && showDisable" key="disabling" class="disable-form">
        <el-form ref="disableRef" :model="disableForm" :rules="disableRules" label-width="120px">
          <el-form-item :label="t('register.password')" prop="password">
            <el-input
              v-model="disableForm.password"
              type="password"
              :placeholder="t('lock.passwordPlaceholder')"
              :maxlength="20"
              show-password
              :aria-label="t('lock.passwordPlaceholder')"
            />
          </el-form-item>
          <el-form-item :label="t('login.code')" prop="code">
            <el-input
              v-model="disableForm.code"
              :placeholder="t('profile.totp.codePlaceholder')"
              maxlength="6"
              :aria-label="t('profile.totp.codePlaceholder')"
            />
          </el-form-item>
          <el-form-item>
            <el-button type="danger" :loading="disableLoading" :disabled="retryLocked" @click="handleDisable">
              {{ retryLocked ? t('profile.totp.retryIn', { seconds: retryRemaining }) : t('common.confirm') }}
            </el-button>
            <el-button @click="showDisable = false">{{ t('common.cancel') }}</el-button>
          </el-form-item>
        </el-form>
      </div>

      <!-- 未启用 TOTP - 引导流程 -->
      <div v-else key="setup" class="setup-state">
        <el-steps :active="stepActive" align-center class="mb20">
          <el-step :title="t('profile.totp.step1')" />
          <el-step :title="t('profile.totp.step2')" />
          <el-step :title="t('profile.totp.step3')" />
        </el-steps>

        <Transition mode="out-in" name="fade">
          <!-- Step 1: 生成密钥 -->
          <div v-if="stepActive === 0" key="step1" class="text-center">
            <p class="mb20">{{ t('profile.totp.setupIntro') }}</p>
            <el-button type="primary" size="large" :loading="setupLoading" @click="handleSetup">
              <el-icon><Key /></el-icon>
              {{ t('profile.totp.step1') }}
            </el-button>
          </div>

          <!-- Step 2: 扫码绑定 -->
          <div v-else-if="stepActive === 1" key="step2" class="qr-section">
            <el-row :gutter="20">
              <el-col :span="12" class="text-center">
                <p class="text-text-regular mb-3">{{ t('profile.totp.scanQrTip') }}</p>
                <img
                  v-if="setupData.qrCode"
                  :src="setupData.qrCode"
                  alt="TOTP QR Code"
                  class="w-[200px] h-[200px] border border-border-light p-2 rounded"
                  loading="lazy"
                />
              </el-col>
              <el-col :span="12">
                <p class="text-text-regular mb-3">{{ t('profile.totp.manualInputTip') }}</p>
                <el-input :model-value="setupData.secret" readonly>
                  <template #append>
                    <el-button icon="DocumentCopy" v-copyText="setupData.secret" v-copyText:callback="copySuccess">
                      {{ t('common.copy') }}
                    </el-button>
                  </template>
                </el-input>
                <el-alert type="info" :closable="false" class="mt20">
                  <template #default>
                    <ol>
                      <li>{{ t('profile.totp.manualStep1') }}</li>
                      <li>{{ t('profile.totp.manualStep2') }}</li>
                      <li>{{ t('profile.totp.manualStep3') }}</li>
                      <li>{{ t('profile.totp.manualStep4') }}</li>
                    </ol>
                  </template>
                </el-alert>
              </el-col>
            </el-row>
            <div class="text-center mt20">
              <el-button type="primary" @click="stepActive = 2">{{ t('common.confirm') }}</el-button>
            </div>
          </div>

          <!-- Step 3: 验证启用 -->
          <div v-else key="step3" class="verify-section">
            <el-form ref="verifyRef" :model="verifyForm" :rules="verifyRules" label-width="120px">
              <el-form-item :label="t('login.code')" prop="code">
                <el-input
                  v-model="verifyForm.code"
                  :placeholder="t('profile.totp.codePlaceholder')"
                  maxlength="6"
                  :aria-label="t('profile.totp.codePlaceholder')"
                />
              </el-form-item>
              <el-form-item>
                <!-- b83：动态码连错 5 次进入 10 分钟锁定窗口（后端 429 + Retry-After）。
                     没拿到 Retry-After 时 locked 恒 false ⇒ 与改造前逐字段一致。 -->
                <el-button type="primary" :loading="verifyLoading" :disabled="retryLocked" @click="handleVerify">
                  {{ retryLocked ? t('profile.totp.retryIn', { seconds: retryRemaining }) : t('profile.totp.step3') }}
                </el-button>
                <el-button @click="stepActive = 1">{{ t('common.back') }}</el-button>
              </el-form-item>
            </el-form>
          </div>
        </Transition>
      </div>
    </Transition>
  </el-card>
</template>

<script setup lang="ts" name="TotpSetting">
import { Lock, Key } from '@element-plus/icons-vue'
import { setupTotp, verifyTotp, getTotpStatus, disableTotp } from '@/api/system/totp'
import type { TotpSetupResponse, TotpStatusResponse } from '@/api/system/totp'
import modal from '@/plugins/modal'
import { validateForm } from '@/utils/formValidate'
import { useRetryAfterLock } from '@/composables/useRetryAfterLock'
import { createLatestGuard } from '@/composables/latestRequest'
import type { FormInstance, FormRules } from 'element-plus'

const { t } = useI18n()

// b83：锁定窗口倒计时（只有后端在 429 上给了 Retry-After 才会真的锁住按钮）
const {
  remaining: retryRemaining,
  locked: retryLocked,
  startFrom: startRetryLock,
  stop: stopRetryLock
} = useRetryAfterLock()

const status = ref<TotpStatusResponse>({ enabled: false })
/**
 * b339：状态读取三态。原实现只有 `{ enabled: false }` 默认值 + catch 里 DEV console：
 * 已开启 TOTP 的用户遇到 500/超时，页面会把"未知"渲染成"未启用"并给出重新生成的引导，
 * 用户照做会产出新密钥、旧密钥与恢复码事实被界面抹掉。未知必须与"确实未启用"分开。
 */
const loadState = ref<'loading' | 'ok' | 'error'>('loading')
/** 状态请求单飞闸 + 最新票据：连点重试/反复进入只让最后一轮写状态，旧失败不得盖掉新成功 */
const statusLoadGuard = createLatestGuard()
const statusLoading = ref(false)
const setupData = ref<TotpSetupResponse>({ secret: '', otpauthUrl: '', qrCode: '' })
const stepActive = ref(0)
const setupLoading = ref(false)
const verifyLoading = ref(false)
const disableLoading = ref(false)
const showDisable = ref(false)

const verifyRef = useTemplateRef<FormInstance>('verifyRef')
const disableRef = useTemplateRef<FormInstance>('disableRef')

const verifyForm = reactive({ secret: '', code: '' })
const disableForm = reactive({ password: '', code: '' })

const verifyRules: FormRules = {
  code: [
    { required: true, message: () => t('profile.totp.codeRequired'), trigger: 'blur' },
    { min: 6, max: 6, message: () => t('profile.totp.codeRule'), trigger: 'blur' }
  ]
}

const disableRules: FormRules = {
  password: [{ required: true, message: () => t('profile.totp.passwordRequired'), trigger: 'blur' }],
  code: [
    { required: true, message: () => t('profile.totp.codeRequired'), trigger: 'blur' },
    { min: 6, max: 6, message: () => t('profile.totp.codeRule'), trigger: 'blur' }
  ]
}

async function loadStatus(): Promise<void> {
  if (statusLoading.value) return
  const ticket = statusLoadGuard.begin()
  statusLoading.value = true
  loadState.value = 'loading'
  try {
    const res = await getTotpStatus()
    if (!statusLoadGuard.isCurrent(ticket)) return
    status.value = res.data || { enabled: false }
    loadState.value = 'ok'
  } catch (err) {
    if (!statusLoadGuard.isCurrent(ticket)) return
    // 拦截器已弹出一次错误提示；这里只把页面从"未启用"改成"状态未知 + 可重试"，
    // 禁止在未知态下进入生成/关闭流程。
    loadState.value = 'error'
    if (import.meta.env.DEV) console.error('[TOTP] Failed to load status:', err)
  } finally {
    if (statusLoadGuard.isCurrent(ticket)) statusLoading.value = false
  }
}

async function handleSetup(): Promise<void> {
  if (setupLoading.value) return
  setupLoading.value = true
  try {
    const res = await setupTotp()
    setupData.value = res.data || { secret: '', otpauthUrl: '', qrCode: '' }
    verifyForm.secret = setupData.value.secret
    stepActive.value = 1
    modal.msgSuccess(t('profile.totp.keyGenSuccess'))
  } catch (err) {
    // b343：setupTotp 走 request 层，失败已由 errorHub 统一弹窗；此处再弹 keyGenFail
    // = 同一次失败两条提示（b324/b331 双 toast 纪律同族）。
    if (import.meta.env.DEV) console.error('[TOTP] Failed to generate secret:', err)
  } finally {
    setupLoading.value = false
  }
}

async function handleVerify(): Promise<void> {
  if (!verifyRef.value || verifyLoading.value) return
  // 占闸先于校验：原先 `await validate(...)` 之后才置位，连点两次会各发一次
  // `verifyTotp`，第二次拿同一个已上屏的动态码必然失败并**错误地起 429 闸**。
  verifyLoading.value = true
  try {
    if (!(await validateForm(verifyRef.value))) return
    await verifyTotp(verifyForm.code, verifyForm.secret)
    // 成功即解锁：万一后端提前放开了窗口（管理员清了计数），不该让按钮继续锁着
    stopRetryLock()
    modal.msgSuccess(t('profile.totp.enableSuccess'))
    status.value.enabled = true
    stepActive.value = 0
    verifyForm.code = ''
    verifyForm.secret = ''
  } catch (err) {
    // 锁定态（429 + Retry-After）⇒ 起闸；其它失败（如动态码错）不带提示 ⇒ 不起闸
    startRetryLock(err)
    if (import.meta.env.DEV) console.error('[TOTP] Verification failed:', err)
  } finally {
    verifyLoading.value = false
  }
}

async function handleDisable(): Promise<void> {
  if (!disableRef.value || disableLoading.value || retryLocked.value) return
  disableLoading.value = true
  try {
    if (!(await validateForm(disableRef.value))) return
    await disableTotp(disableForm.password, disableForm.code)
    // 成功即解锁：与 verify 成功路径同口径，避免管理员清计数后按钮仍被旧倒计时占着
    stopRetryLock()
    modal.msgSuccess(t('profile.totp.disableSuccess'))
    status.value.enabled = false
    showDisable.value = false
    disableForm.password = ''
    disableForm.code = ''
  } catch (err) {
    // b622：disable 与 verify 共用后端同一失败计数键与 429 Retry-After 契约
    // （totp_handler::disable 锁定分支与 verify 同口径返回 429 + Retry-After）。
    // 旧实现只给 verify 起锁，关闭表单在锁定窗口仍可反复点确认，既没有剩余时间提示
    // 也会持续把锁定请求打到后端；这里必须消费同一个 startRetryLock。
    startRetryLock(err)
    if (import.meta.env.DEV) console.error('[TOTP] Disable failed:', err)
  } finally {
    disableLoading.value = false
  }
}

function copySuccess(ok: boolean): void {
  // 复制结果是真实结局（b111）：失败时不得再报"已复制"
  if (ok) modal.msgSuccess(t('profile.totp.keyCopied'))
  else modal.msgError(t('common.copyFail'))
}

onMounted(loadStatus)
</script>

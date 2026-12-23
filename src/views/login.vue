<template>
  <div class="login auth-aurora relative flex justify-center items-center h-full overflow-hidden">
    <!-- Aurora 科技背景：光斑 + 网格（纯 CSS，reduced-motion 由全局规则接管） -->
    <div class="aurora-blob aurora-1" aria-hidden="true"></div>
    <div class="aurora-blob aurora-2" aria-hidden="true"></div>
    <div class="aurora-grid" aria-hidden="true"></div>
    <el-form
      ref="loginRef"
      :model="loginForm"
      :rules="loginRules"
      class="login-form rounded-md w-[400px] max-w-[calc(100vw-20px)] pt-[25px] px-[25px] pb-[5px] z-[1]"
    >
      <h3 class="title text-center text-text-regular mx-auto mb-[30px]">{{ title }}</h3>
      <el-form-item prop="username">
        <el-input
          v-model.trim="loginForm.username"
          type="text"
          size="large"
          name="username"
          autocomplete="username"
          :aria-label="t('login.username')"
          :placeholder="t('login.username')"
          :maxlength="30"
        >
          <template #prefix><svg-icon icon-class="user" class="el-input__icon input-icon" /></template>
        </el-input>
      </el-form-item>
      <el-form-item prop="password">
        <el-input
          v-model="loginForm.password"
          :type="passwordVisible ? 'text' : 'password'"
          size="large"
          name="password"
          autocomplete="current-password"
          :placeholder="t('login.password')"
          :aria-label="t('login.password')"
          :maxlength="20"
          @keyup.enter="handleLogin"
          @keyup="capsLockOn = $event.getModifierState?.('CapsLock') ?? capsLockOn"
          @blur="capsLockOn = false"
        >
          <template #prefix><svg-icon icon-class="password" class="el-input__icon input-icon" /></template>
          <template #suffix>
            <!-- 明文/掩码切换：el-icon 渲染成 <i>，原本既不可聚焦也没有名字与状态。
                 补 role/tabindex/键盘激活三件；状态用 aria-pressed 而非 aria-expanded——
                 这个按钮不展开任何区域（改的是输入框 type），aria-expanded 会播报"已展开"却没有受控区。 -->
            <el-icon
              class="cursor-pointer text-base text-text-secondary hover:text-primary transition-colors"
              role="button"
              tabindex="0"
              :aria-label="passwordVisible ? t('login.hidePassword') : t('login.showPassword')"
              :aria-pressed="passwordVisible"
              @click="passwordVisible = !passwordVisible"
              @keydown.enter.prevent="passwordVisible = !passwordVisible"
              @keydown.space.prevent="passwordVisible = !passwordVisible"
            >
              <View v-if="passwordVisible" />
              <Hide v-else />
            </el-icon>
          </template>
        </el-input>
      </el-form-item>
      <!-- Caps Lock 检测提示（UX-4）：大小写敏感是登录失败常见原因 -->
      <Transition name="expand-fade">
        <el-alert
          v-if="capsLockOn"
          :title="t('login.capsLockOn')"
          type="warning"
          :closable="false"
          class="mb-1 -mt-1"
        />
      </Transition>
      <Transition name="expand-fade">
        <el-form-item prop="code" v-if="captchaEnabled === true">
          <!-- 成熟后台标准布局：验证码输入框与图片同行 flex，图片等高输入框贴右侧（点击刷新） -->
          <div class="flex w-full items-center gap-2.5">
            <el-input
              v-model="loginForm.code"
              size="large"
              name="captcha"
              autocomplete="one-time-code"
              :placeholder="t('login.code')"
              :aria-label="t('login.code')"
              :maxlength="10"
              class="flex-1 min-w-0"
              @keyup.enter="handleLogin"
            >
              <template #prefix><svg-icon icon-class="validCode" class="el-input__icon input-icon" /></template>
            </el-input>
            <div
              class="h-10 w-[110px] shrink-0 flex items-center justify-center overflow-hidden rounded border border-[var(--el-border-color-lighter)] bg-[var(--el-fill-color-light)]"
              role="button"
              tabindex="0"
              :aria-label="t('login.clickRefreshCaptcha')"
              @click="getCode"
              @keydown.enter.prevent="getCode"
              @keydown.space.prevent="getCode"
            >
              <Transition mode="out-in" name="fade">
                <el-icon v-if="codeLoading" key="loading" class="is-loading text-2xl text-primary"><Loading /></el-icon>
                <img
                  v-else-if="codeUrl"
                  key="img"
                  :src="codeUrl"
                  class="h-10 w-full cursor-pointer object-cover align-middle transition-opacity duration-300"
                  :alt="t('login.clickRefreshCaptcha')"
                />
                <span v-else key="failed" class="px-1 text-center text-xs text-[var(--el-color-danger)]">
                  {{ t('common.retry') }}
                </span>
              </Transition>
            </div>
          </div>
          <!-- 验证码读取失败必须可见且可重试：原实现把失败置成「后端关闭验证码」，
               用户会在没有验证码输入框的表单上提交，后端仍要校验 ⇒ 必然失败且没有解释 -->
          <div
            v-if="captchaLoadFailed"
            class="mt-1 flex items-center gap-2 text-xs text-[var(--el-color-danger)]"
            role="alert"
          >
            <span>{{ t('login.captchaLoadFailed') }}</span>
            <el-button link type="primary" size="small" :loading="codeLoading" @click="getCode">
              {{ t('common.retry') }}
            </el-button>
          </div>
        </el-form-item>
      </Transition>
      <Transition name="expand-fade">
        <el-form-item prop="totpCode" v-if="totpRequired">
          <el-input
            v-model="loginForm.totpCode"
            size="large"
            autocomplete="off"
            :placeholder="t('login.totpCode')"
            :aria-label="t('login.totpCode')"
            :maxlength="6"
            @keyup.enter="handleLogin"
          >
            <template #prefix><svg-icon icon-class="validCode" class="el-input__icon input-icon" /></template>
          </el-input>
        </el-form-item>
      </Transition>
      <!-- b173：rememberMe 已根修为 boolean（死掉的 string 臂随类型一并删除） -->
      <el-checkbox
        :model-value="loginForm.rememberMe"
        @update:model-value="loginForm.rememberMe = $event === true"
        class="mb-[25px]"
      >
        {{ t('login.remember') }}
      </el-checkbox>
      <el-form-item class="w-full">
        <el-button
          :loading="loading"
          :disabled="retryLocked"
          size="large"
          type="primary"
          class="w-full"
          @click.prevent="handleLogin"
        >
          <Transition mode="out-in" name="fade">
            <!-- b83：密码/TOTP 锁定态由后端 429 + Retry-After 给出真实剩余秒数。
                 没给提示时 locked 恒 false ⇒ 与其它分支逐字段等价（改造前形态）。 -->
            <span v-if="retryLocked" key="retry">{{ t('login.retryIn', { seconds: retryRemaining }) }}</span>
            <span v-else-if="!loading" key="text">{{ t('common.login') }}</span>
            <span v-else key="loading">{{ t('common.logging') }}</span>
          </Transition>
        </el-button>
        <Transition name="fade">
          <div class="ml-auto" v-if="register">
            <router-link class="link-type" :to="'/register'">{{ t('login.registerNow') }}</router-link>
          </div>
        </Transition>
      </el-form-item>
      <!-- WebAuthn / Passkey：通行密钥登录入口（**浏览器支持 且 服务端能力位 auth.webauthn 开启**时渲染；
           能力位关闭态后端端点为 404，若仍渲染即"入口可见但请求 404"的假入口） -->
      <!-- 注意：分隔线必须用**独立类名** `passkey-divider`，不得复用 `.oauth-divider`
           —— 后者是「OAuth 第三方登录」区块的语义锚点（e2e 功能 55 以 `.oauth-divider`
           计数断言"分隔线出现与否与 /oauth2/providers 启用数一致"）；复用会让
           "无 OAuth 供应商时计数应为 0" 的断言被 passkey 分隔线污染。视觉样式两处共用。 -->
      <template v-if="webauthnSupported && webauthnEnabled">
        <el-divider class="passkey-divider">
          <span class="passkey-divider-text">{{ t('login.passkeyDivider') }}</span>
        </el-divider>
        <el-form-item class="w-full">
          <el-button
            size="large"
            class="w-full"
            :loading="webauthnLoading"
            :disabled="retryLocked"
            @click.prevent="handlePasskeyLogin"
          >
            <svg-icon icon-class="lock" class="passkey-icon" />
            {{ t('login.passkeyLogin') }}
          </el-button>
        </el-form-item>
      </template>
      <!-- P0 OAuth：第三方登录入口 -->
      <template v-if="oauthProviders.length > 0">
        <el-divider class="oauth-divider">
          <span class="oauth-divider-text">{{ t('login.oauthDivider') }}</span>
        </el-divider>
        <div class="oauth-buttons flex justify-center gap-[16px] pb-[10px]">
          <el-tooltip v-for="p in oauthProviders" :key="p.providerCode" :content="p.providerName" placement="top">
            <el-button
              circle
              size="large"
              :aria-label="t('login.oauthTitle') + '-' + p.providerName"
              :loading="oauthLoading === p.providerCode"
              @click="handleOauthLogin(p.providerCode)"
            >
              <svg-icon :icon-class="oauthIcon(p.providerType)" class="oauth-icon" />
            </el-button>
          </el-tooltip>
        </div>
      </template>
    </el-form>
    <!--  底部  -->
    <div
      class="el-login-footer absolute bottom-0 w-full h-10 leading-10 text-center text-white text-xs tracking-[1px] z-[1]"
    >
      <span>{{ footerContent }}</span>
    </div>
  </div>
</template>

<script setup lang="ts">
const { t } = useI18n()
import { ElMessage, ElMessageBox } from 'element-plus'
import { errorHub } from '@/utils/errorHub'
import { getCodeImg } from '@/api/login'
import { listEnabledProviders, getAuthorizeUrl, bindOauth } from '@/api/oauth'
import { webauthnLoginStart, webauthnLoginFinish } from '@/api/webauthn'
import {
  isWebauthnSupported,
  isUserCancelled,
  classifyWebauthnFailure,
  toRequestOptions,
  assertionToDto
} from '@/utils/webauthn'
import { takePendingHandoff } from '@/utils/oauth'
import { resolveLoginTarget } from '@/utils/redirect'
import { readUrlQueryScalar } from '@/utils/queryUrl'
import { useRetryAfterLock } from '@/composables/useRetryAfterLock'
import { FIELD_LIMITS } from '@/utils/fieldLimits'
import Cookies from 'js-cookie'
import useUserStore from '@/store/modules/user'
import defaultSettings from '@/settings'
import type { LoginForm } from '@/types/api/login'
import type { RouteLocationNormalized } from 'vue-router'
import type { EnabledOauthProvider } from '@/types/api/oauth'

const title = import.meta.env.VITE_APP_TITLE
const footerContent = defaultSettings.footerContent
const userStore = useUserStore()
const route = useRoute()
const router = useRouter()
const loginRefRef = useTemplateRef('loginRef')
// b83：`Retry-After` 的消费点——锁定窗口内把"登录"按钮变成真的闸门（附剩余秒数）。
const {
  remaining: retryRemaining,
  locked: retryLocked,
  startFrom: startRetryLock,
  stop: stopRetryLock
} = useRetryAfterLock()

const loginForm = ref<LoginForm>({
  username: import.meta.env.DEV ? import.meta.env.VITE_DEV_USER || '' : '',
  password: import.meta.env.DEV ? import.meta.env.VITE_DEV_PWD || '' : '',
  rememberMe: false,
  code: '',
  uuid: '',
  totpCode: ''
})

const loginRules = computed(() => ({
  // b228：后端 LoginDto.username garde 2..30；旧规则只 required，1 字符用户名前端放行、
  // 后端 garde 400（用户只看到通用 400）。与 fieldLimits 单一事实源对齐，提前给出字段级提示。
  username: [
    { required: true, trigger: 'blur', message: t('common.form.inputRequired', { field: t('login.username') }) },
    {
      min: FIELD_LIMITS.userName.min,
      max: FIELD_LIMITS.userName.max,
      message: t('user.validate.lengthRange', {
        field: t('login.username'),
        min: FIELD_LIMITS.userName.min,
        max: FIELD_LIMITS.userName.max
      }),
      trigger: 'blur'
    }
  ],
  password: [
    { required: true, trigger: 'blur', message: t('common.form.inputRequired', { field: t('login.password') }) }
  ],
  // b448：captchaEnabled 为 null（尚未确定）时输入框不渲染，规则也不能要求必填
  code:
    captchaEnabled.value === true
      ? [{ required: true, trigger: 'change', message: t('common.form.inputRequired', { field: t('login.code') }) }]
      : [],
  // P0-4：TOTP 输入步骤中必填 6 位动态码
  totpCode: totpRequired.value
    ? [{ required: true, trigger: 'change', message: t('common.form.inputRequired', { field: t('login.totpCode') }) }]
    : []
}))

const codeUrl = ref('')
const loading = ref(false)
// 密码显示/隐藏切换
const passwordVisible = ref(false)
/** Caps Lock 开启检测（UX-4）：密码框 keyup 时刷新，失焦即隐藏 */
const capsLockOn = ref(false)
// 验证码刷新 loading
const codeLoading = ref(false)
/**
 * 验证码开关。
 *
 * b448：初值原为 `true`，而 `/captchaImage` 回来才知道真实值 ⇒ 后端关闭验证码时，
 * 登录页会**先渲染出验证码输入框与图片位，几百毫秒后又消失**（用户报的"密码框下面
 * 有个东西闪一下就消失"）。这既不是加载态也不是错误态，纯粹是"猜错了再撤回"。
 *
 * 改成三态：`null` = 尚未确定（此时整个验证码区域不渲染，不占位、不闪烁）。
 * 只认后端下发的值；请求失败时按 `true` 处理（保守：宁可要求填码，也不能在没有
 * 验证码框的情况下提交——见下方 catch 的既有注释）。
 */
const captchaEnabled = ref<boolean | null>(null)
/** 验证码读取失败（与「后端关闭验证码」是两个事实，不得互相冒充） */
const captchaLoadFailed = ref(false)
// 注册开关
const register = ref(false)
// P0-4：是否进入 TOTP 多因子验证步骤（后端返回业务码 1003 时置为 true）
const totpRequired = ref(false)
const redirect = ref<string | undefined>(undefined)

// P0 OAuth：登录页第三方登录提供商列表 + 跳转 loading
const oauthProviders = ref<EnabledOauthProvider[]>([])
const oauthLoading = ref('')

// WebAuthn / Passkey：浏览器是否支持 + 通行密钥登录 loading
const webauthnSupported = isWebauthnSupported()
// 服务端能力位 `auth.webauthn` 开关（由 /captchaImage 下发，与 WebAuthn 端点守卫同一判据）。
// 默认 false（fail-safe）：未取到时宁可不显示入口，避免"入口可见但请求 404"的假入口。
const webauthnEnabled = ref(false)
const webauthnLoading = ref(false)

// 第三方类型 → 图标名（svg 位于 src/assets/icons/svg）
function oauthIcon(providerType: string): string {
  switch (providerType) {
    case 'github':
      return 'github'
    case 'gitee':
      return 'gitee'
    case 'wecom':
      return 'wecom'
    default:
      return 'user'
  }
}

// 加载登录页启用的第三方提供商（静默失败：无第三方登录也不影响常规登录）
function loadOauthProviders(): void {
  listEnabledProviders()
    .then((res) => {
      if (res.data && Array.isArray(res.data)) {
        oauthProviders.value = res.data
      }
    })
    .catch(() => {
      oauthProviders.value = []
    })
}

// 点击第三方图标：生成授权 URL 后跳转第三方
function handleOauthLogin(providerCode: string): void {
  if (oauthLoading.value) return
  oauthLoading.value = providerCode
  getAuthorizeUrl(providerCode)
    .then((res) => {
      const authorizeUrl = res.data?.authorizeUrl
      if (authorizeUrl) {
        window.location.href = authorizeUrl
      } else {
        errorHub.report('error', 'other', t('oauth.error.authorizeFailed'))
      }
    })
    .catch(() => {
      errorHub.report('error', 'other', t('oauth.error.authorizeFailed'))
    })
    .finally(() => {
      oauthLoading.value = ''
    })
}

watch(
  route,
  (newRoute: RouteLocationNormalized) => {
    redirect.value = readUrlQueryScalar(newRoute.query.redirect)
  },
  { immediate: true }
)

// 登录成功后按用户选择完成导航（拉取用户信息由路由守卫完成）。
function navigateAfterLogin(): void {
  // F1 审计加固：校验用户可控的 redirect，防止开放重定向 / 协议相对路径；
  // 后端协议路由（SSO authorize/logout）非 SPA 路由，必须整页跳转交给后端
  // （判定逻辑与原因见 utils/redirect.ts resolveLoginTarget，已有单测钉死）。
  const { kind, target } = resolveLoginTarget(redirect.value)
  if (kind === 'backend') {
    window.location.href = target
    return
  }
  // SPA 路由：以字符串形式导航，保留 target 内嵌的 query/hash（对象 path 形式会丢查询）。
  router.push(target).catch(() => {})
}

/**
 * 登录成功后处理待绑定的第三方身份（b621）。
 *
 * 待绑定 handoff 来自同一标签页上一次第三方授权回调，本身不携带“它属于谁”的信息：
 * 共享浏览器上 A 发起授权后未完成登录，B 随即用密码/通行密钥登录时，原先会自动把
 * A 的第三方身份绑到 B 的账号上（之后 A 用第三方登录会直接进入 B 的账号）。
 * 因此必须让刚登录的用户确认“将其绑定到当前账号 xxx”，取消则丢弃该 handoff。
 * 确认弹窗关闭前保持 loading 占位，避免重复点击登录再次触发本流程。
 */
function afterLoginSuccess(): void {
  const pendingHandoff = takePendingHandoff()
  const finish = () => {
    // P1 修复：成功路径也重置 loading，避免 router.push 被守卫拒绝/重复导航失败时按钮永久 loading
    loading.value = false
    navigateAfterLogin()
  }
  if (!pendingHandoff) {
    finish()
    return
  }
  const account = loginForm.value.username.trim()
  ElMessageBox.confirm(t('oauth.tip.pendingBindConfirm', { account }), t('oauth.tip.pendingBindConfirmTitle'), {
    type: 'warning',
    confirmButtonText: t('common.confirm'),
    cancelButtonText: t('common.cancel')
  })
    .then(() => {
      bindOauth(pendingHandoff)
        .then(() => {
          ElMessage.success(t('oauth.tip.pendingHandoff'))
        })
        .catch(() => {
          // 绑定失败不阻塞登录，稍后可到个人中心「OAuth 绑定」页手动处理
        })
    })
    .catch(() => {
      // 用户取消：丢弃一次性 handoff，绝不绑定到当前账号
      ElMessage.info(t('oauth.tip.pendingBindDiscarded'))
    })
    .finally(finish)
}

function handleLogin(): void {
  // 回车键在用户名/密码/验证码三处都能触发；成功后跳转前按钮仍可点 ⇒ 必须防重入，
  // 否则一次登录会打出多条 /login（并累加后端失败/限流计数）。
  if (loading.value) return
  // b259：同步占闸挪到 validate 之前——Element Plus validate 是 async，回调里才置位
  // 时连续回车/双击会在回调执行前两次穿过闸，打出多条 /login（累积极限计数）。
  loading.value = true
  loginRefRef.value?.validate((valid: boolean) => {
    if (!valid) {
      loading.value = false
      return
    }
    if (valid) {
      // 验证码未取到（加载失败 / 尚未成功）时后端必然拒绝：先给可重试的提示，
      // 而不是把一次注定失败的登录请求打出去（还会累加后端失败计数）。
      if (captchaEnabled.value === true && !loginForm.value.uuid) {
        ElMessage.warning(t('login.captchaLoadFailed'))
        getCode()
        loading.value = false
        return
      }
      // 勾选了"记住用户名"则在 cookie 中保存用户名（不再保存密码）
      if (loginForm.value.rememberMe) {
        Cookies.set('username', loginForm.value.username, { expires: 30 })
        Cookies.set('rememberMe', String(loginForm.value.rememberMe), { expires: 30 })
      } else {
        // 否则移除
        Cookies.remove('username')
        Cookies.remove('rememberMe')
      }
      // 调用action的登录方法
      userStore
        .login(loginForm.value)
        .then(() => {
          stopRetryLock()
          afterLoginSuccess()
        })
        .catch((err: Error & { code?: number; retryAfterSeconds?: number }) => {
          loading.value = false
          // b83：后端在锁定/限流的 429 上带 Retry-After（真实剩余秒数）⇒ 起闸。
          // 放在 1003 早返回之前：TOTP 步骤本身也可能处于锁定态。
          startRetryLock(err)
          // P0-4：TOTP 多因子登录——进入/停留在 TOTP 输入步骤（密码已通过，仅缺动态码）
          if (err?.code === 1003) {
            totpRequired.value = true
            return
          }
          // 重新获取验证码
          if (captchaEnabled.value === true) {
            getCode()
          }
        })
    }
  })
}

// WebAuthn / Passkey：使用通行密钥登录。
// 取用户名 → login/start → navigator.credentials.get → login/finish →
// 复用密码登录同一套成功链路（写 token + 成功处理，用户信息由路由守卫拉取、跳转）。
async function handlePasskeyLogin(): Promise<void> {
  if (webauthnLoading.value || retryLocked.value) return
  const username = loginForm.value.username.trim()
  if (!username) {
    ElMessage.warning(t('login.passkeyUsernameRequired'))
    return
  }
  webauthnLoading.value = true
  try {
    const startRes = await webauthnLoginStart({ username })
    const options = startRes.data
    if (!options) {
      // 后端 200 却没给 options = 契约破坏；静默 return 会让按钮"点了没反应"
      ElMessage.error(t('common.passkeyInvalid'))
      return
    }
    const credential = await navigator.credentials.get({ publicKey: toRequestOptions(options) })
    if (!credential) {
      ElMessage.error(t('common.passkeyNoCredential'))
      return
    }
    // b478：把表单里已填的 TOTP 码透传给 passkey 登录（用户启用 TOTP 时是第二因素）。
    // 未填 ⇒ undefined ⇒ 服务端回 1003，页面进入 TOTP 步骤（与密码登录同一交互），
    // 用户填完再点一次即可——这条路径此前完全绕过 TOTP（passkey 单因素直接发令牌）。
    const finishRes = await webauthnLoginFinish(
      assertionToDto(credential as PublicKeyCredential, username, loginForm.value.totpCode)
    )
    userStore.applyLoginToken(finishRes.token)
    afterLoginSuccess()
  } catch (err) {
    // 用户取消认证器交互（NotAllowedError）：安静返回，不报错刷红
    if (isUserCancelled(err)) return
    // b622：passkey 与密码登录共用同一套后端契约——429（含 Retry-After）必须起锁，
    // 1003（TOTP 第二因素：需验证码 / 验证码错误 / 尝试过多）必须进入/停留在 TOTP
    // 输入步骤。此前这条 catch 两件都没做：用户启用 TOTP 后用 passkey 登录，前端
    // 既不显示 TOTP 输入框也不提示，表现为"点了没反应"；密码登录早已处理过同两件事。
    const authErr = err as (Error & { code?: number; retryAfterSeconds?: number }) | undefined
    startRetryLock(err)
    if (authErr?.code === 1003) {
      totpRequired.value = true
      return
    }
    // b126：浏览器能力失败的结局必须可见——此前这里只写"已由拦截器展示"，
    // 而 SecurityError / NotSupportedError / TypeError 根本不经过拦截器。
    const kind = classifyWebauthnFailure(err)
    if (kind === 'unsupported') ElMessage.error(t('common.passkeyUnsupported'))
    else if (kind === 'invalid') ElMessage.error(t('common.passkeyInvalid'))
    // unknown：接口错误（含能力位关闭的 404、登录失败反枚举的 401）由 request 拦截器展示
  } finally {
    webauthnLoading.value = false
  }
}

function getCode(): void {
  // P1 修复：防重复点击（快速点击验证码会并发请求，导致 uuid 与图片错配）
  if (codeLoading.value) return
  // P2 修复: 添加 .catch 处理验证码接口故障，避免未处理的 Promise rejection
  codeLoading.value = true
  getCodeImg()
    .then((res) => {
      captchaLoadFailed.value = false
      captchaEnabled.value = res.captchaEnabled === undefined ? true : res.captchaEnabled
      // 同时读取注册开关（后端 /captchaImage 已返回 registerEnabled 字段，避免探测 /register 触发 403）
      register.value = res.registerEnabled === true
      // 通行密钥登录开关：同样由后端算好下发（能力位 auth.webauthn 关闭 ⇒ 端点为 404，
      // 故入口必须同步隐藏，避免控制台 404 与"假入口"）
      webauthnEnabled.value = res.webauthnEnabled === true
      // 仅在 captchaEnabled 且 res.img 非空时设置验证码图片
      // 防止 res.img 为 undefined/空字符串时生成 data:image/gif;base64,undefined 的无效 URL
      if (captchaEnabled.value === true && res.img) {
        codeUrl.value = 'data:image/gif;base64,' + res.img
        loginForm.value.uuid = res.uuid
      } else if (captchaEnabled.value === true) {
        // P1 修复：后端声明启用验证码但图片为空时，不再静默关闭验证码（会绕过防爆破），
        // 而是保留开启状态并提示用户重试刷新。
        captchaEnabled.value = true
        codeUrl.value = ''
        loginForm.value.uuid = ''
        errorHub.report('warning', 'other', t('login.captchaLoadFailed'))
      } else {
        // 后端明确关闭验证码
        captchaEnabled.value = false
        codeUrl.value = ''
        loginForm.value.uuid = ''
      }
    })
    .catch((err) => {
      if (import.meta.env.DEV) console.error('[login] Captcha fetch failed:', err)
      // b142：读失败 ≠ 后端关闭验证码。原实现把 captchaEnabled 置 false 会**隐藏验证码输入框**，
      // 用户在“看起来不需要验证码”的表单上提交，而后端仍要校验 ⇒ 必然失败且毫无解释；
      // 更糟的是这条路把「验证码防爆破」在界面上关掉了。保持开启态 + 可见失败 + 重试入口。
      captchaEnabled.value = true
      captchaLoadFailed.value = true
      codeUrl.value = ''
      loginForm.value.uuid = ''
    })
    .finally(() => {
      codeLoading.value = false
    })
}

function getCookie(): void {
  const username = Cookies.get('username')
  const rememberMe = Cookies.get('rememberMe')
  loginForm.value = {
    ...loginForm.value,
    username: username === undefined ? loginForm.value.username : username,
    password: loginForm.value.password,
    rememberMe: rememberMe === undefined ? false : Boolean(rememberMe)
  }
}

getCookie()
getCode()
// P0 OAuth：加载登录页第三方登录提供商
loadOauthProviders()
</script>

<style lang="scss" scoped>
.login-form {
  background: rgba(255, 255, 255, 0.78);
  backdrop-filter: blur(20px);
  border: 1px solid rgba(255, 255, 255, 0.5);
  box-shadow: 0 24px 64px rgba(2, 6, 23, 0.35);
  transition:
    box-shadow 0.3s ease,
    transform 0.3s ease;
  &:hover {
    box-shadow: 0 8px 32px rgba(0, 0, 0, 0.12);
  }
  .el-input {
    height: 40px;
    transition: border-color 0.3s ease;
    input {
      height: 40px;
    }
  }
  .input-icon {
    height: 39px;
    width: 14px;
    margin-left: 0px;
  }
}
.login-tip {
  font-size: 13px;
  text-align: center;
  color: var(--el-text-color-placeholder);
}
.oauth-icon {
  font-size: 20px;
  color: var(--el-text-color-regular);
}
.passkey-icon {
  font-size: 18px;
  margin-right: 6px;
  color: var(--el-text-color-regular);
}
.oauth-divider,
.passkey-divider {
  margin: 8px 0 6px;
}
.oauth-divider-text,
.passkey-divider-text {
  color: var(--el-text-color-placeholder);
  font-size: 12px;
  white-space: nowrap;
}
.el-login-footer {
  font-family: Arial;
}

html.dark .login {
  .login-form {
    background: rgba(15, 23, 42, 0.72);
    border-color: rgba(148, 163, 184, 0.18);
    box-shadow: 0 12px 40px rgba(0, 0, 0, 0.5);
  }
}
</style>

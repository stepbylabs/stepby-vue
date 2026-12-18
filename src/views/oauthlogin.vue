<template>
  <div class="relative flex justify-center items-center h-full overflow-hidden auth-aurora">
    <!-- Aurora 科技背景（与 login.vue 共用 .auth-aurora） -->
    <div class="aurora-blob aurora-1" aria-hidden="true"></div>
    <div class="aurora-blob aurora-2" aria-hidden="true"></div>
    <div class="aurora-grid" aria-hidden="true"></div>
    <div class="panel rounded-md w-[400px] max-w-[calc(100vw-20px)] pt-[25px] px-[25px] pb-[25px] z-[1] text-center">
      <el-icon v-if="!showLoginLink" class="is-loading spin-icon"><Loading /></el-icon>
      <h3 class="title mt20 text-text-regular">{{ t('login.oauthTitle') }}</h3>
      <p class="desc mt10 text-text-secondary">{{ status }}</p>
      <el-button v-if="showLoginLink" type="primary" class="mt20" @click="toLogin">
        {{ t('login.oauthGoLogin') }}
      </el-button>
    </div>
    <div
      class="el-login-footer absolute bottom-0 w-full h-10 leading-10 text-center text-white text-xs tracking-[1px] z-[1]"
    >
      <span>{{ footerContent }}</span>
    </div>
  </div>
</template>

<script setup lang="ts">
// 第三方登录回调落地页（/oauth-login）
//
// 后端 /oauth2/callback 用 302 把浏览器带到本页，通过查询参数传递结果：
//   ?token=xxx&username=xxx  → 登录成功，落地 token 后进入首页
//   ?handoff=xxx              → 第三方身份未绑定系统账号，存档后引导用户先密码登录再绑定
//   ?error=xxx                → 授权失败，展示错误并给出返回登录入口
import { getToken } from '@/utils/auth'
import { bindOauth } from '@/api/oauth'
import { ElMessage } from 'element-plus'
import useUserStore from '@/store/modules/user'
import defaultSettings from '@/settings'
import { stashPendingHandoff } from '@/utils/oauth'
import { isSafeRedirect } from '@/utils/redirect'
import { readUrlQueryScalar } from '@/utils/queryUrl'

const { t } = useI18n()
const router = useRouter()
const route = useRoute()
const userStore = useUserStore()
const footerContent = defaultSettings.footerContent

const status = ref('')
const showLoginLink = ref(false)

/** 回跳目标只接受单个标量；重复 redirect 在 vue-router 里是数组，不能靠 as string 蒙混 */
function redirectTarget(): string {
  const target = readUrlQueryScalar(route.query.redirect)
  return isSafeRedirect(target) ? target : '/'
}

async function land() {
  try {
    await resolveLanding()
  } catch {
    // 兜底：任何取参/解析/跳转异常都必须落到确定态（可见提示 + 返回登录入口）。
    // 此前 land() 一旦 reject，页面就永远停在 spinner，用户零反馈、也无路可退。
    status.value = t('common.loadFailed')
    showLoginLink.value = true
  }
}

async function resolveLanding() {
  // 查询值是外部输入且可为数组（?handoff=a&handoff=b），统一按 string 归一后再用
  const error = readUrlQueryScalar(route.query.error) ?? ''
  // vue-router 已对查询串解码过一次，这里再 decodeURIComponent 会二次改写值（%25 → %），
  // 且畸形片段（如 %E4%BF）直接抛 URIError 让整条链路 reject。信任 router 的解码结果。
  const handoff = readUrlQueryScalar(route.query.handoff) ?? ''

  // 1. 授权失败
  if (error) {
    status.value = t('oauth.error.callbackError', { msg: error })
    showLoginLink.value = true
    return
  }

  // 2. 第三方身份需绑定系统账号
  if (handoff) {
    // 已登录用户（如从个人中心发起绑定）→ 直接用当前登录态完成绑定
    if (getToken()) {
      try {
        await bindOauth(handoff)
        ElMessage.success(t('oauth.tip.bindSuccess'))
        const redirect = redirectTarget()
        await router.replace(redirect)
        return
      } catch {
        // 批七十四 F1 补口：已登录用户绑定失败（handoff 过期/畸形/已被他人绑定）时，
        // 原实现 `router.replace('/login')` 会把一个**已有会话**的人甩到登录页且零解释——
        // 既丢了当前上下文，也让人误以为登录失效。改为留在本页给出可见原因 + 下一步入口。
        status.value = t('login.oauthBindFailed')
        showLoginLink.value = true
        return
      }
    }
    // 未登录 → 归档 handoff，等用户密码登录成功后由 login.vue 自动完成绑定
    if (!stashPendingHandoff(handoff)) {
      // 存不下来（隐私模式 / 站点数据被禁）时必须换一句文案：
      // 原先照旧显示"请先登录后绑定"，用户照做之后绑定无声丢失（b89 项 8）。
      status.value = t('login.oauthBindHandoffLost')
    } else {
      status.value = t('login.oauthBindRequired')
    }
    showLoginLink.value = true
    return
  }

  // 3. 登录成功（后端已签发 token）
  const token = readUrlQueryScalar(route.query.token) ?? ''
  if (!token) {
    status.value = t('oauth.error.loadFailed')
    showLoginLink.value = true
    return
  }
  const username = readUrlQueryScalar(route.query.username)
  // b619：第三方登录此前绕过 applyLoginToken 直接写 token，漏掉 SW 会话缓存清理、
  // 密码复杂度档位复位与通知连接初始化；若本页在已登录态（白名单允许直达）换到另一
  // 账号 token，更会保留上一身份的 store/动态路由/菜单与偏好。先按会话边界清场，
  // 再走与密码/Passkey 完全同一套登录落地通道。
  const previousToken = getToken()
  if (previousToken && previousToken !== token) {
    userStore.clearLocalSession()
  }
  userStore.applyLoginToken(token)
  const redirect = redirectTarget()
  await router.replace({ path: redirect, query: { oauthWelcome: username || undefined } })
}

function toLogin() {
  router.replace('/login')
}

onMounted(land)
</script>

<style lang="scss" scoped>
.oauth-login {
}
.panel {
  background: rgba(255, 255, 255, 0.78);
  backdrop-filter: blur(20px);
  border: 1px solid rgba(255, 255, 255, 0.5);
}
.spin-icon {
  font-size: 42px;
  color: var(--el-color-primary);
}
.desc {
  font-size: 14px;
}
.el-login-footer {
  font-family: Arial;
}
html.dark .oauth-login {
  .panel {
    background: rgba(15, 23, 42, 0.72);
  }
}
</style>

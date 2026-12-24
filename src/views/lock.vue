<template>
  <!-- b625：z-index 不再写死 9999（见脚本 lockZ 注释），改在挂载时从 EP 弹层池取号 -->
  <div
    class="lock-container fixed inset-0 flex flex-col items-center justify-center overflow-hidden"
    :style="{ zIndex: lockZ }"
  >
    <!-- 动态粒子背景 -->
    <canvas ref="particleCanvas" class="absolute inset-0 z-0"></canvas>

    <!-- 时钟 -->
    <div class="lock-time relative z-[1] text-[72px] font-extralight text-white tracking-[4px] mb-2 tabular-nums">
      {{ currentTime }}
    </div>
    <div class="lock-date relative z-[1] text-[15px] mb-12 tracking-[2px]">{{ currentDate }}</div>

    <!-- 锁屏卡片 -->
    <div
      class="lock-card relative z-[1] rounded-3xl py-10 px-12 w-[360px] max-w-[calc(100vw-32px)] flex flex-col items-center"
    >
      <div class="relative mb-4">
        <img
          :src="userStore.avatar || defAva"
          class="lock-avatar w-20 h-20 rounded-full object-cover block"
          :alt="t('layout.navbar.avatarAlt', { name: userStore.nickName || userStore.name })"
          @error="onAvatarError"
          loading="lazy"
        />
        <div
          class="lock-icon absolute -bottom-1 -right-1 rounded-full w-[26px] h-[26px] flex items-center justify-center text-[13px]"
          aria-hidden="true"
        >
          <el-icon :size="13"><Lock /></el-icon>
        </div>
      </div>
      <div class="text-white text-lg font-semibold mb-1.5 tracking-[1px]">{{ userStore.nickName }}</div>
      <div class="lock-hint text-[13px] mb-7">{{ t('lock.tip') }}</div>
      <!-- b89 项 8：存储写不进（配额满/隐私模式）时锁屏只剩内存态，刷新即解屏。
           不说出来就等于"看起来锁住了、其实没有"——这是安全提示的诚实性问题，不是美观问题。 -->
      <div
        v-if="!lockStore.storageOk"
        class="lock-warn text-[12px] mb-5 text-[#ffd66b] max-w-[300px] text-center"
        role="status"
      >
        {{ t('lock.notPersisted') }}
      </div>

      <div class="input-wrap w-full flex items-center rounded-full pt-1 pb-1 pr-1 pl-5" :class="{ shake: isShaking }">
        <input
          ref="passwordInput"
          v-model.trim="password"
          type="password"
          :placeholder="t('lock.passwordPlaceholder')"
          class="flex-1 bg-transparent border-none outline-none text-white text-[15px] py-2.5"
          :aria-label="t('lock.passwordPlaceholder')"
          @keyup.enter="handleUnlock"
          autocomplete="current-password"
          :disabled="loading || loggingOut || retryLocked"
        />
        <button
          class="unlock-btn w-[42px] h-[42px] rounded-full border-none text-white text-lg cursor-pointer flex items-center justify-center shrink-0"
          @click="handleUnlock"
          :disabled="loading || loggingOut || retryLocked"
          :aria-label="
            retryLocked
              ? t('common.retryAfterSeconds', { seconds: retryRemaining })
              : loading
                ? t('lock.unlocking')
                : t('lock.unlock')
          "
        >
          <Transition mode="out-in" name="fade">
            <span v-if="!loading" key="arrow">→</span>
            <span v-else key="dots" class="text-[13px] tracking-[1px]">···</span>
          </Transition>
        </button>
      </div>

      <!-- b623：解锁与登录是同一套失败计数锁（login_fail:{user}，5 次 / 10 分钟）。
           后端 429 已带 Retry-After，锁定期内即使密码正确也会被拒；这里必须把剩余
           秒数说清楚并真正禁用提交，否则用户只能反复点、反复换回同一条 429。 -->
      <Transition name="fade">
        <div v-if="retryLocked" class="lock-retry mt-[14px] text-[#ffd66b] text-[13px] text-center" role="status">
          {{ t('common.retryAfterSeconds', { seconds: retryRemaining }) }}
        </div>
      </Transition>

      <Transition name="fade">
        <div v-if="errorMsg" class="error-msg mt-[14px] text-danger text-[13px] text-center">{{ errorMsg }}</div>
      </Transition>

      <div class="mt-6 lock-footer">
        <el-button text type="primary" :loading="loggingOut" :disabled="loading" @click="goLogin">
          {{ t('lock.logout') }}
        </el-button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
const { t } = useI18n()
import { useRouter } from 'vue-router'
import { useZIndex } from 'element-plus'
import useUserStore from '@/store/modules/user'
import useLockStore from '@/store/modules/lock'
import { unlockScreen } from '@/api/login'
import { useRetryAfterLock } from '@/composables/useRetryAfterLock'
import defAva from '@/assets/images/profile.webp'
import { createAvatarErrorHandler } from '@/utils/avatarFallback'

const router = useRouter()
const userStore = useUserStore()
const lockStore = useLockStore()
// b625：锁屏覆盖层的 z-index 必须低于它自己触发的提示弹层（ElMessage / ElMessageBox）。
// 原实现写死 `z-[9999]`，而 EP 弹层池从 2000 起取号（实测错误密码提示 toast z=2014）——
// 锁屏页上所有提示与重新登录对话框都被这张不透明全屏覆盖层压在下面：既看不见也点不到
// （实测 elementFromPoint( toast 中心 ) 命中覆盖层 canvas）。与 b321/b347/b352 同范式：
// 挂载时从 EP 池取号，之后创建的弹层自然拿到更大的号，层叠顺序由打开顺序决定。
const { nextZIndex } = useZIndex()
const lockZ = ref<number>(2000)
// b623：解锁失败计数（与登录共用 login_fail 键）锁定时的倒计时闸门。
const {
  remaining: retryRemaining,
  locked: retryLocked,
  startFrom: startRetryLock,
  stop: stopRetryLock
} = useRetryAfterLock()

const password = ref<string>('')
const loading = ref<boolean>(false)
// b612：退出登录与解锁是两条互斥的异步出口。此前锁屏页连点「退出登录」会并发
// 两次 logOut（两次远程登出 + 两次会话广播）；解锁请求在飞时点退出还会让解锁响应
// 迟到把页面 replace 回锁屏路径。用同步在途闸隔开两条通道。
const loggingOut = ref<boolean>(false)
const errorMsg = ref<string>('')
const isShaking = ref<boolean>(false)
const currentTime = ref<string>('')
const currentDate = ref<string>('')
const passwordInput = useTemplateRef<HTMLInputElement>('passwordInput')
const particleCanvas = useTemplateRef<HTMLCanvasElement>('particleCanvas')

interface Particle {
  x: number
  y: number
  r: number
  dx: number
  dy: number
  alpha: number
}

let timer: ReturnType<typeof setInterval> | null = null
let animationId: number | null = null
let particles: Particle[] = []
let resizeHandler: (() => void) | null = null
// P1 修复: 标签页后台时暂停 setInterval/requestAnimationFrame，节省 CPU
let visibilityHandler: (() => void) | null = null

/**
 * 头像加载失败回退。
 *
 * b448：原实现 `(e.target as HTMLImageElement).src = defAva` **无任何守卫**——
 * 回退图自己也失败时会无限重设同一地址（自激循环）。改走站内单一实现。
 */
const onAvatarError = createAvatarErrorHandler(defAva)

const startClock = () => {
  const weekdayKeys = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const
  const update = () => {
    const now = new Date()
    const pad = (n: number) => String(n).padStart(2, '0')
    currentTime.value = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`
    const weekdayKey = 'lock.weekdays.' + weekdayKeys[now.getDay()]
    currentDate.value =
      now.getFullYear() +
      t('lock.year') +
      ' ' +
      (now.getMonth() + 1) +
      t('lock.month') +
      ' ' +
      now.getDate() +
      t('lock.day') +
      ' ' +
      t(weekdayKey)
  }
  update()
  timer = setInterval(update, 1000)
  // P1 修复: 标签页后台时暂停时钟和粒子动画，节省 CPU
  visibilityHandler = () => {
    if (document.hidden) {
      if (timer) {
        clearInterval(timer)
        timer = null
      }
      if (animationId) {
        cancelAnimationFrame(animationId)
        animationId = null
      }
    } else {
      if (!timer) {
        update()
        timer = setInterval(update, 1000)
      }
      if (!animationId && particleCanvas.value) {
        initParticles()
      }
    }
  }
  document.addEventListener('visibilitychange', visibilityHandler)
}

const handleUnlock = async () => {
  // b339：Enter 是第二条提交入口。加载中再按回车会并发发出第二次解锁请求
  // （弱网下常见）：可能触发 429/失败计数，或首个成功后第二个响应把错误渲染在
  // 正在跳转的页面上。登录/注册页都有同步早退，本页此前漏了。
  if (loading.value || loggingOut.value || retryLocked.value) return
  if (!password.value) {
    showError(t('lock.passwordRequired'))
    return
  }
  loading.value = true
  errorMsg.value = ''
  try {
    await unlockScreen(password.value)
    stopRetryLock()
    const lockPath = lockStore.lockPath
    lockStore.unlockScreen()
    router.replace(lockPath)
  } catch (err) {
    // b623：只有 429 带 retryAfterSeconds 时才真正起锁；普通密码错误行为不变。
    startRetryLock(err)
    // P0 修复：拦截器已通过 ElMessage 显示后端错误信息，这里不再重复 showError
    // 仅做交互反馈：抖动动画 + 清空密码 + 重新聚焦
    isShaking.value = true
    if (shakeTimer) clearTimeout(shakeTimer)
    shakeTimer = setTimeout(() => {
      isShaking.value = false
    }, 600)
    password.value = ''
    if (!retryLocked.value) nextTick(() => passwordInput.value?.focus())
  } finally {
    loading.value = false
  }
}

// P2 修复: shake 动画 setTimeout 句柄，组件卸载时清理避免内存泄漏
let shakeTimer: ReturnType<typeof setTimeout> | null = null

const showError = (msg: string) => {
  errorMsg.value = msg
  isShaking.value = true
  if (shakeTimer) clearTimeout(shakeTimer)
  shakeTimer = setTimeout(() => {
    isShaking.value = false
  }, 600)
}

const goLogin = async () => {
  if (loggingOut.value || loading.value) return
  loggingOut.value = true
  try {
    await userStore.logOut()
  } catch {
    // 远程登出失败不得阻断本地返回登录页（与旧 then/catch 双分支语义一致）
  }
  // b623：解屏必须在登出落定之后。原实现先 unlockScreen 再 await logOut，
  // 登录撤销请求未完成时刷新页面会读到「未锁定」——锁屏被一次 F5 绕过。
  // 放在这里既保证登出前锁态的持久性，也覆盖远程登出失败（本地仍收场）。
  lockStore.unlockScreen()
  await router.push('/login').catch(() => {})
  loggingOut.value = false
}

const initParticles = () => {
  const canvas = particleCanvas.value
  if (!canvas) return
  const ctx = canvas.getContext('2d')
  // 浏览器能力不是可用 API：内核裁剪 / 隐私策略下 2d 上下文会返回 null。
  // 粒子背景只是装饰，取不到就整段不启动——不能让锁屏页在 onMounted 里抛错，
  // 那会连带跳过下面的密码框聚焦（用户看到锁屏却输不进密码）。
  if (!ctx) return
  // P1 修复: 移除旧的 resize 监听器，避免累积泄漏
  if (resizeHandler) {
    window.removeEventListener('resize', resizeHandler)
    resizeHandler = null
  }
  // P1 修复: 取消旧的动画循环，避免多个 draw 并行
  if (animationId) {
    cancelAnimationFrame(animationId)
    animationId = null
  }
  resizeHandler = () => {
    canvas.width = window.innerWidth
    canvas.height = window.innerHeight
  }
  resizeHandler()
  window.addEventListener('resize', resizeHandler)

  particles = Array.from({ length: 80 }, () => ({
    x: Math.random() * canvas.width,
    y: Math.random() * canvas.height,
    r: Math.random() * 2 + 1,
    dx: (Math.random() - 0.5) * 0.6,
    dy: (Math.random() - 0.5) * 0.6,
    alpha: Math.random() * 0.5 + 0.2
  }))

  const draw = () => {
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    particles.forEach((p) => {
      ctx.beginPath()
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2)
      ctx.fillStyle = `rgba(255,255,255,${p.alpha})`
      ctx.fill()
      p.x += p.dx
      p.y += p.dy
      if (p.x < 0 || p.x > canvas.width) p.dx *= -1
      if (p.y < 0 || p.y > canvas.height) p.dy *= -1
    })
    for (let i = 0; i < particles.length; i++) {
      for (let j = i + 1; j < particles.length; j++) {
        const a = particles[i],
          b = particles[j]
        const dist = Math.hypot(a.x - b.x, a.y - b.y)
        if (dist < 120) {
          ctx.beginPath()
          ctx.moveTo(a.x, a.y)
          ctx.lineTo(b.x, b.y)
          ctx.strokeStyle = `rgba(255,255,255,${0.15 * (1 - dist / 120)})`
          ctx.lineWidth = 0.5
          ctx.stroke()
        }
      }
    }
    animationId = requestAnimationFrame(draw)
  }
  draw()
}

onMounted(() => {
  // b625：显示时取号（同 b352 口径）——太早取号会被先打开的弹层反超，太晚则自己压住提示。
  lockZ.value = nextZIndex()
  startClock()
  initParticles()
  nextTick(() => passwordInput.value?.focus())
})

onBeforeUnmount(() => {
  if (timer) clearInterval(timer)
  if (animationId) cancelAnimationFrame(animationId)
  if (resizeHandler) {
    window.removeEventListener('resize', resizeHandler)
    resizeHandler = null
  }
  // P1 修复: 移除 visibilitychange 监听，避免内存泄漏
  if (visibilityHandler) {
    document.removeEventListener('visibilitychange', visibilityHandler)
    visibilityHandler = null
  }
  // P2 修复: 清理 shake 动画 setTimeout
  if (shakeTimer) {
    clearTimeout(shakeTimer)
    shakeTimer = null
  }
})
</script>

<style scoped>
.lock-container {
  background: linear-gradient(135deg, #0f0c29, #302b63, #24243e);
  font-family: 'PingFang SC', 'Microsoft YaHei', sans-serif;
}

.lock-time {
  text-shadow: 0 0 40px rgba(255, 255, 255, 0.3);
}

.lock-date {
  color: rgba(255, 255, 255, 0.6);
}

.lock-card {
  background: rgba(255, 255, 255, 0.08);
  backdrop-filter: blur(20px);
  -webkit-backdrop-filter: blur(20px);
  border: 1px solid rgba(255, 255, 255, 0.15);
  box-shadow: 0 25px 60px rgba(0, 0, 0, 0.4);
}

.lock-avatar {
  border: 3px solid rgba(255, 255, 255, 0.3);
}

.lock-icon {
  background: rgba(255, 255, 255, 0.15);
  backdrop-filter: blur(8px);
}

.lock-hint {
  color: rgba(255, 255, 255, 0.5);
}

.input-wrap {
  background: rgba(255, 255, 255, 0.1);
  border: 1px solid rgba(255, 255, 255, 0.2);
  transition: border-color 0.3s;
}

.input-wrap:focus-within {
  border-color: rgba(255, 255, 255, 0.6);
  background: rgba(255, 255, 255, 0.13);
}

.input-wrap.shake {
  animation: shake 0.5s ease;
}

@keyframes shake {
  0%,
  100% {
    transform: translateX(0);
  }
  20% {
    transform: translateX(-8px);
  }
  40% {
    transform: translateX(8px);
  }
  60% {
    transform: translateX(-6px);
  }
  80% {
    transform: translateX(6px);
  }
}

.lock-input::placeholder {
  color: rgba(255, 255, 255, 0.35);
}

.unlock-btn {
  background: linear-gradient(135deg, #667eea, #764ba2);
  transition:
    transform 0.2s,
    opacity 0.2s;
}

.unlock-btn:hover:not(:disabled) {
  transform: scale(1.08);
}

.unlock-btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.error-msg {
  animation: fadeIn 0.3s ease;
}

@keyframes fadeIn {
  from {
    opacity: 0;
    transform: translateY(-4px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

.lock-footer :deep(.el-button) {
  color: rgba(255, 255, 255, 0.4);
  font-size: 13px;
  transition: color 0.2s;
}

.lock-footer :deep(.el-button:hover) {
  color: rgba(255, 255, 255, 0.8);
}
</style>

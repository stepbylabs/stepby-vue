<template>
  <el-form ref="pwdRef" :model="user" :rules="rules" label-width="80px">
    <el-form-item :label="t('user.tip.oldPwd')" prop="oldPassword">
      <el-input
        v-model.trim="user.oldPassword"
        :placeholder="t('user.tip.oldPwd')"
        type="password"
        :maxlength="20"
        show-password
        :aria-label="t('user.tip.oldPwd')"
      />
    </el-form-item>
    <el-form-item :label="t('user.tip.editPwd')" prop="newPassword" :rules="infoPwdValidator">
      <el-input
        v-model.trim="user.newPassword"
        :placeholder="t('user.tip.editPwd')"
        type="password"
        :maxlength="20"
        show-password
        :aria-label="t('user.tip.editPwd')"
      />
      <!-- TierA-5: 密码强度指示器 -->
      <PasswordStrength :password="user.newPassword || ''" />
    </el-form-item>
    <el-form-item :label="t('register.confirmPassword')" prop="confirmPassword">
      <el-input
        v-model.trim="user.confirmPassword"
        :placeholder="t('register.confirmPassword')"
        type="password"
        :maxlength="20"
        show-password
        :aria-label="t('register.confirmPassword')"
      />
    </el-form-item>
    <el-form-item>
      <el-button
        type="primary"
        :loading="submitLoading"
        :disabled="submitLoading || retry.locked.value"
        @click="submit"
      >
        {{ t('common.save') }}
      </el-button>
      <el-button type="danger" @click="close">{{ t('common.close') }}</el-button>
      <!-- b624：旧口令错误 5 次后后端与登录共用锁定窗口；倒计时期间按钮不可再点 -->
      <div v-if="retry.locked.value" class="pwd-retry" role="status" aria-live="polite">
        {{ t('common.retryAfterSeconds', { seconds: retry.remaining.value }) }}
      </div>
    </el-form-item>
  </el-form>
</template>

<script setup lang="ts">
import { ElLoading } from 'element-plus'
import { usePasswordRule } from '@/utils/passwordRule'
import { updateUserPwd } from '@/api/system/user'
import PasswordStrength from '@/components/PasswordStrength/index.vue'
import modal from '@/plugins/modal'
import tab from '@/plugins/tab'
import useUserStore from '@/store/modules/user'
import { goLogin } from '@/utils/navigation'
import { useRetryAfterLock } from '@/composables/useRetryAfterLock'

const { t } = useI18n()
const pwdRefRef = useTemplateRef('pwdRef')
const { infoPwdValidator } = usePasswordRule()
const userStore = useUserStore()
const submitLoading = ref(false)
// b624：后端把本端点纳入 `login_fail:` 账号锁定族后，429 的 `Retry-After` 必须被
// 消费——否则用户看到"5 分钟后再试"仍可反复点提交，每次换回一条 429 与一条失败审计。
const retry = useRetryAfterLock()

interface UserProfilePwd {
  // 旧密码
  oldPassword?: string
  // 新密码
  newPassword?: string
  // 确认密码
  confirmPassword?: string
}

const user = reactive<UserProfilePwd>({
  oldPassword: undefined,
  newPassword: undefined,
  confirmPassword: undefined
})

const equalToPassword = (rule: Record<string, unknown>, value: string, callback: (error?: Error) => void): void => {
  if (user.newPassword !== value) {
    callback(new Error(t('user.validate.passwordNotMatch')))
  } else {
    callback()
  }
}

const rules = {
  oldPassword: [{ required: true, message: () => t('user.validate.oldPasswordRequired'), trigger: 'blur' }],
  confirmPassword: [
    { required: true, message: () => t('user.validate.confirmPasswordRequired'), trigger: 'blur' },
    { required: true, validator: equalToPassword, trigger: 'blur' }
  ]
}

/** 提交按钮 */
function submit() {
  // b259：占闸挪到 validate 之前（回调里才置位 = 假闸，改密双投会触发两次 token 失效）
  // b624：锁定窗口内同样是假闸，必须在 validate 之前早退。
  if (submitLoading.value || retry.locked.value) return
  submitLoading.value = true
  pwdRefRef.value?.validate((valid: boolean) => {
    if (!valid) {
      submitLoading.value = false
      return
    }
    if (valid) {
      updateUserPwd(user.oldPassword!, user.newPassword!)
        .then(() => {
          retry.stop()
          // FE-24: 清空表单，避免残留旧密码明文（安全）
          pwdRefRef.value?.resetFields()
          // FE-25: 提示用户需重新登录（密码修改后后端会使旧 token 失效）
          modal.msgSuccess(t('profile.tip.modifyPwdSuccess'))
          // V-2 修复: 密码修改后后端立即失效旧 token，必须立即登出。
          // b623：原实现用 setTimeout(1500) 等提示，再在 onBeforeUnmount 里 clearTimeout——
          // 用户在这 1.5s 内切路由/关页签会取消登出，留下"后端已撤销凭据、前端仍按登录态
          // 渲染（mustChangePassword 也仍为 true）"的半登出态。登出改为与本次改密同一条
          // Promise 链：组件卸载不会取消已经发起的收场，成功提示由 ElLoading 持续承载。
          const loading = ElLoading.service({
            lock: true,
            text: t('profile.tip.modifyPwdSuccess'),
            background: 'rgba(0, 0, 0, 0.7)'
          })
          void userStore
            .logOut()
            .catch(() => {})
            .finally(() => {
              loading.close()
              goLogin()
              submitLoading.value = false
            })
        })
        .catch((err: unknown) => {
          // 只有 429 带 Retry-After 时起闸；普通 400 原密码错误行为不变
          retry.startFrom(err)
          submitLoading.value = false
        })
    }
  })
}

/** 关闭按钮 */
function close() {
  tab.closePage()
}
</script>

<style scoped>
.pwd-retry {
  margin-top: 8px;
  color: var(--el-color-warning);
  font-size: 12px;
  line-height: 1.4;
}
</style>

<template>
  <el-form ref="userRef" :model="form" :rules="rules" label-width="80px">
    <el-form-item :label="t('user.column.nickName')" prop="nickName">
      <el-input v-model.trim="form.nickName" maxlength="30" />
    </el-form-item>
    <el-form-item :label="t('profile.label.phone')" prop="phonenumber">
      <!-- aria-label 必须显式给：这一格的 #prepend 里有 el-select，Element Plus 的
           el-form-item 只把 label 的 for 关联到插槽内**第一个**表单控件（即区号选择器），
           于是手机号输入框本身没有任何可访问名称——读屏只会念"编辑框"。
           a11y-full 实测 /user/profile/* 4 个路由各 1 处（批七十六收口）。 -->
      <el-input v-model.trim="form.phonenumber" :aria-label="t('profile.label.phone')" maxlength="20" class="w-[70%]">
        <template #prepend>
          <el-select
            :aria-label="t('profile.label.country')"
            v-model="form.countryCode"
            :placeholder="t('profile.placeholder.areaCode')"
            class="w-[120px]"
          >
            <el-option v-for="opt in regionOptions" :key="opt.value" :label="t(opt.labelKey)" :value="opt.value" />
          </el-select>
        </template>
      </el-input>
    </el-form-item>
    <el-form-item :label="t('profile.label.email')" prop="email">
      <el-input v-model.trim="form.email" maxlength="50" />
    </el-form-item>
    <el-form-item :label="t('user.form.sex')">
      <!-- b439：三档与 `sys_user_sex` 字典值域一致（0 男 / 1 女 / 2 未知）。
           此前只渲染男/女两档，而 `setSex` 的值域与后端 DTO 都接受 '2' ⇒
           从用户管理页设为"未知"的账号，在这里看不到选中项、也无法再选回去
           （一组单选框里没有任何一项命中 ⇒ 界面表现为"性别为空"，
           提交时把空值发回去反而覆盖了原值）。 -->
      <el-radio-group :model-value="form.sex" @update:model-value="setSex">
        <el-radio value="0">{{ t('profile.sex.male') }}</el-radio>
        <el-radio value="1">{{ t('profile.sex.female') }}</el-radio>
        <el-radio value="2">{{ t('profile.sex.unknown') }}</el-radio>
      </el-radio-group>
    </el-form-item>
    <el-form-item>
      <el-button type="primary" :loading="submitLoading" @click="submit">{{ t('common.save') }}</el-button>
      <el-button type="danger" @click="close">{{ t('common.close') }}</el-button>
    </el-form-item>
  </el-form>
</template>

<script setup lang="ts">
import { updateUserProfile } from '@/api/system/user'
import type { SysUser } from '@/types/api/system/user'
import modal from '@/plugins/modal'
import tab from '@/plugins/tab'
import useUserStore from '@/store/modules/user'
import { REGION_OPTIONS, isValidPhoneByRegion, normalizePhoneNumber } from '@/utils/phone'
import { writeRefWithin } from '@/utils/epModel'
import { FIELD_LIMITS } from '@/utils/fieldLimits'

const { t } = useI18n()
interface Props {
  user?: SysUser
}

const props = defineProps<Props>()
const emit = defineEmits<{
  'update:user': [user: SysUser]
}>()
const userStore = useUserStore()

const regionOptions = REGION_OPTIONS

const userRefRef = useTemplateRef('userRef')
const submitLoading = ref(false)

const form = ref<SysUser>({})
// EP radio-group 写回是宽联合，性别值域是 '0'/'1'/'2'：越界值丢弃
const setSex = writeRefWithin(form, 'sex', ['0', '1', '2'] as const)
const rules = {
  // b232-F1：后端 ProfileUpdateDto.nick_name 有 garde(length 2..30)，此处此前只 required
  // （1 字前端放行→后端 400）。与 UserFormDialog 同源走 FIELD_LIMITS 单一事实源，
  // 任一侧改数字即由 fieldLimits.guard.test.ts 跨仓钉住。
  nickName: [
    { required: true, message: () => t('user.validate.nickNameRequired'), trigger: 'blur' },
    {
      min: FIELD_LIMITS.nickName.min,
      max: FIELD_LIMITS.nickName.max,
      message: () =>
        t('user.validate.lengthRange', {
          field: t('user.form.nickName'),
          min: FIELD_LIMITS.nickName.min,
          max: FIELD_LIMITS.nickName.max
        }),
      trigger: 'blur'
    }
  ],
  email: [
    { required: true, message: () => t('user.validate.emailRequired'), trigger: 'blur' },
    { type: 'email', message: () => t('user.validate.emailFormat'), trigger: ['blur', 'change'] }
  ],
  phonenumber: [
    { required: true, message: () => t('user.validate.phoneRequired'), trigger: 'blur' },
    {
      // 方案 D（G18）：按所选国家/地区校验手机号，不再写死中国号段
      validator: (_rule: unknown, value: string, callback: (error?: Error) => void) => {
        const phone = (value || '').trim()
        const region = (form.value.countryCode || 'CN').toUpperCase()
        if (phone && !isValidPhoneByRegion(phone, region)) {
          callback(new Error(t('user.validate.phoneRegion')))
        } else {
          callback()
        }
      },
      trigger: 'blur'
    }
  ]
}

/** 提交按钮 */
function submit() {
  // b259：占闸挪到 validate 之前（回调里才置位 = 假闸，连点会双投保存用户信息）
  if (submitLoading.value) return
  submitLoading.value = true
  userRefRef.value?.validate((valid: boolean) => {
    if (!valid) {
      submitLoading.value = false
      return
    }
    if (valid) {
      // 归一化手机号（去分隔符）后提交
      const payload: SysUser = {
        ...form.value,
        phonenumber: form.value.phonenumber ? normalizePhoneNumber(form.value.phonenumber) : form.value.phonenumber,
        countryCode: (form.value.countryCode || 'CN').toUpperCase()
      }
      updateUserProfile(payload)
        .then(() => {
          modal.msgSuccess(t('common.editSuccess'))
          // FE-26: 同步全部已修改字段到 props.user（原仅同步 phonenumber/email，遗漏 nickName/sex）
          if (props.user) {
            emit('update:user', {
              ...props.user,
              nickName: form.value.nickName,
              phonenumber: payload.phonenumber,
              countryCode: payload.countryCode,
              email: form.value.email,
              sex: form.value.sex
            })
          }
          // 同步到 userStore，确保 Navbar 等全局位置显示最新昵称
          if (userStore.nickName !== form.value.nickName) {
            userStore.nickName = form.value.nickName ?? ''
          }
        })
        .catch(() => {})
        .finally(() => {
          submitLoading.value = false
        })
    }
  })
}

/** 关闭按钮 */
function close() {
  tab.closePage()
}

// 回显当前登录用户信息
watch(
  () => props.user,
  (user: SysUser | undefined) => {
    if (user) {
      form.value = {
        nickName: user.nickName,
        phonenumber: user.phonenumber,
        countryCode: user.countryCode || 'CN',
        email: user.email,
        sex: user.sex
      }
    }
  },
  { immediate: true }
)
</script>

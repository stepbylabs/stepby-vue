<template>
  <el-dialog
    :title="title"
    v-model="open"
    width="min(90%, 600px)"
    append-to-body
    destroy-on-close
    :before-close="beforeClose"
  >
    <el-form :model="form" :rules="rules" ref="userRef" label-width="80px">
      <el-row>
        <el-col :span="12">
          <el-form-item :label="t('user.form.nickName')" prop="nickName">
            <el-input
              v-model="form.nickName"
              :placeholder="t('common.form.inputPlaceholder')"
              maxlength="30"
              :aria-label="t('user.form.nickName')"
            />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item :label="t('user.form.dept')" prop="deptId">
            <el-tree-select
              v-model="form.deptId"
              :data="enabledDeptOptions"
              :props="{ label: 'label', children: 'children' }"
              value-key="id"
              :placeholder="t('common.form.selectPlaceholder')"
              clearable
              check-strictly
              :aria-label="t('user.form.dept')"
            />
            <div class="el-form-item__tip">{{ t('user.form.deptPrimaryTip') }}</div>
          </el-form-item>
        </el-col>
      </el-row>
      <el-row>
        <el-col :span="24">
          <el-form-item :label="t('user.form.deptSecondary')">
            <el-tree-select
              v-model="form.deptIds"
              :data="secondaryDeptOptions"
              :props="{ label: 'label', children: 'children' }"
              value-key="id"
              :placeholder="t('common.form.selectPlaceholder')"
              multiple
              clearable
              check-strictly
              class="w-full"
              :aria-label="t('user.form.deptSecondary')"
            />
            <div v-if="scimDeptTags.length" class="el-form-item__tip">
              {{ t('user.form.scimDeptTags') }}：
              <el-tag v-for="d in scimDeptTags" :key="d.id" size="small" type="warning" class="mr-1">
                {{ d.label }}
              </el-tag>
            </div>
          </el-form-item>
        </el-col>
      </el-row>
      <el-row>
        <el-col :span="12">
          <el-form-item :label="t('user.form.phone')" prop="phonenumber">
            <!-- b430：区号选择器 + 按地区校验，与个人中心（profile/userInfo.vue）同口径。
                 此前这里写死 `maxlength=11` + `/^1[3-9]\d{9}$/`，而同一字段在个人中心
                 支持国际号码、后端也按地区校验 ⇒ 同一个 `sys_user.phonenumber`
                 有两条互不相认的输入契约：API/个人中心建的国际号码用户，
                 管理员在这张表单里**改不动**（一保存就被 CN 正则拒）。
                 aria-label 必须显式给：`#prepend` 里的 el-select 会成为第一个表单控件，
                 el-form-item 的 label `for` 会指向它而不是手机号输入框。 -->
            <el-input
              v-model.trim="form.phonenumber"
              :placeholder="t('common.form.inputPlaceholder')"
              maxlength="20"
              :aria-label="t('user.form.phone')"
            >
              <template #prepend>
                <el-select
                  v-model="form.countryCode"
                  :aria-label="t('profile.label.country')"
                  :placeholder="t('profile.placeholder.areaCode')"
                  class="w-[120px]"
                >
                  <el-option
                    v-for="opt in regionOptions"
                    :key="opt.value"
                    :label="t(opt.labelKey)"
                    :value="opt.value"
                  />
                </el-select>
              </template>
            </el-input>
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item :label="t('user.form.email')" prop="email">
            <el-input
              v-model.trim="form.email"
              :placeholder="t('common.form.inputPlaceholder')"
              maxlength="50"
              :aria-label="t('user.form.email')"
            />
          </el-form-item>
        </el-col>
      </el-row>
      <el-row>
        <el-col :span="12">
          <Transition name="expand-fade">
            <el-form-item v-if="form.userId == undefined" :label="t('user.form.username')" prop="userName">
              <el-input
                v-model="form.userName"
                :placeholder="t('common.form.inputPlaceholder')"
                maxlength="30"
                :aria-label="t('user.form.username')"
              />
            </el-form-item>
          </Transition>
        </el-col>
        <el-col :span="12">
          <Transition name="expand-fade">
            <el-form-item
              v-if="form.userId == undefined"
              :label="t('user.form.password')"
              prop="password"
              :rules="pwdValidator"
            >
              <el-input
                v-model.trim="form.password"
                :placeholder="t('user.form.phPassword')"
                type="password"
                maxlength="20"
                show-password
                :aria-label="t('user.form.phPassword')"
              />
            </el-form-item>
          </Transition>
        </el-col>
      </el-row>
      <el-row>
        <el-col :span="12">
          <el-form-item :label="t('user.form.sex')">
            <el-select
              :aria-label="t('user.form.sex')"
              v-model="form.sex"
              :placeholder="t('common.form.selectPlaceholder')"
            >
              <el-option
                v-for="dict in sys_user_sex"
                :key="dict.value"
                :label="dict.label"
                :value="dict.value"
              ></el-option>
            </el-select>
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item :label="t('user.form.status')">
            <el-radio-group :model-value="form.status" @update:model-value="setStatus">
              <el-radio v-for="dict in sys_normal_disable" :key="dict.value" :value="dict.value">
                {{ dict.label }}
              </el-radio>
            </el-radio-group>
          </el-form-item>
        </el-col>
      </el-row>
      <el-row>
        <el-col :span="12">
          <el-form-item :label="t('user.form.post')">
            <el-select
              :aria-label="t('user.form.post')"
              v-model="form.postIds"
              multiple
              :placeholder="t('common.form.selectPlaceholder')"
            >
              <template v-for="item in postOptions" :key="item.postId">
                <el-option
                  v-if="item.postId != null"
                  :label="item.postName"
                  :value="item.postId"
                  :disabled="item.status === '1'"
                ></el-option>
              </template>
            </el-select>
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item :label="t('user.form.role')">
            <el-select
              :aria-label="t('user.form.role')"
              v-model="form.roleIds"
              multiple
              :placeholder="t('common.form.selectPlaceholder')"
            >
              <template v-for="item in roleOptions" :key="item.roleId">
                <el-option
                  v-if="item.roleId != null"
                  :label="
                    scimRoleIds.includes(item.roleId)
                      ? item.roleName + '（' + t('user.form.scimRoleSuffix') + '）'
                      : item.roleName
                  "
                  :value="item.roleId"
                  :disabled="item.status === '1' || scimRoleIds.includes(item.roleId)"
                ></el-option>
              </template>
            </el-select>
          </el-form-item>
        </el-col>
      </el-row>
      <el-row>
        <el-col :span="24">
          <el-form-item :label="t('user.form.remark')">
            <el-input
              v-model="form.remark"
              type="textarea"
              :placeholder="t('common.form.inputPlaceholder')"
              :maxlength="500"
              show-word-limit
              :aria-label="t('user.form.remark')"
            ></el-input>
          </el-form-item>
        </el-col>
      </el-row>
    </el-form>
    <template #footer>
      <div class="dialog-footer">
        <el-button type="primary" :loading="submitLoading" @click="submitForm">{{ t('common.confirm') }}</el-button>
        <el-button @click="cancel">{{ t('common.cancel') }}</el-button>
      </div>
    </template>
  </el-dialog>
</template>

<script setup lang="ts" name="UserFormDialog">
import { addUser, updateUser } from '@/api/system/user'
import { useUnsavedGuard } from '@/composables/useUnsavedGuard'
import type { SysUser } from '@/types/api/system/user'
import type { SysRole } from '@/types/api/system/role'
import type { SysPost } from '@/types/api/system/post'
import type { TreeSelect } from '@/types/api/common'
import modal from '@/plugins/modal'
import { usePasswordRule } from '@/utils/passwordRule'
import { filterDeptTree } from '@/utils/deptTree'
import { writeRefWithin } from '@/utils/epModel'
import { FIELD_LIMITS } from '@/utils/fieldLimits'
// b430：手机号按地区校验/归一，与个人中心 `profile/userInfo.vue` 共用同一实现
import { REGION_OPTIONS, isValidPhoneByRegion, normalizePhoneNumber } from '@/utils/phone'

const { t } = useI18n()

const props = defineProps<{
  /** 对话框标题（新增/修改） */
  title: string
  /** 部门树（含禁用，供父级侧边树使用，此处仅透传保留） */
  deptOptions?: TreeSelect[]
  /** 启用的部门树（新增/修改用户时选择部门） */
  enabledDeptOptions?: TreeSelect[]
  /** 岗位选项 */
  postOptions?: SysPost[]
  /** 角色选项 */
  roleOptions?: SysRole[]
  /** v5-D12 Group：SCIM 组联动角色 id 集合（角色树禁选 + "来自组"标记） */
  scimRoleIds?: number[]
  /** v5-D12 Group：SCIM 组同步兼职部门 id 集合（只读 tags 展示） */
  scimDeptIds?: number[]
  /** 编辑场景回填的用户数据（含 postIds/roleIds），新增场景不传 */
  editUser?: SysUser
  /** 新增用户初始密码（取自 sys.user.initPassword 配置） */
  initPassword?: string
}>()

const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{
  (e: 'submit-success'): void
  (e: 'cancel'): void
}>()

const { pwdValidator } = usePasswordRule()
/** 未保存离开确认（UX-5）：弹窗打开时快照，× / ESC / 遮罩 / 取消 关闭前若脏则确认 */
const { snapshotForm, markSaved, confirmLeave } = useUnsavedGuard()

const regionOptions = REGION_OPTIONS
const scimRoleIds = computed(() => props.scimRoleIds ?? [])
const scimDeptIds = computed(() => props.scimDeptIds ?? [])

/** SCIM 兼职只读 tags 的名称解析（从部门树查找 label） */
const scimDeptTags = computed(() => {
  const out: { id: number; label: string }[] = []
  const walk = (nodes: TreeSelect[]) => {
    for (const n of nodes) {
      if (n.id != null && n.label != null && scimDeptIds.value.includes(n.id)) out.push({ id: n.id, label: n.label })
      if (n.children?.length) walk(n.children)
    }
  }
  walk(props.enabledDeptOptions ?? [])
  return out
})

/**
 * 兼职部门树：排除当前主部门（主部门唯一事实源 = deptId，防重复归属）。
 *
 * b339：原实现每次都 `JSON.parse(JSON.stringify(整棵树))` 再全量递归 —— 3000+ 部门的
 * 租户里，用户每切换一次主部门就深拷贝一次整树，弹窗内出现几十毫秒卡顿与 GC 抖动。
 * b358：递归与"结构共享/零变化零分配"契约统一收敛到 `utils/deptTree`（页面侧的
 * 「过滤禁用部门」曾另写一份就地改写的副本），此处只保留本场景的谓词。
 */
const secondaryDeptOptions = computed<TreeSelect[]>(() =>
  filterDeptTree(props.enabledDeptOptions ?? [], (node) => node.id === form.value.deptId)
)
const { sys_normal_disable, sys_user_sex } = useDict('sys_normal_disable', 'sys_user_sex')

const userRef = useTemplateRef('userRef')
const submitLoading = ref<boolean>(false)

const form = ref<SysUser>({
  userId: undefined,
  deptId: undefined,
  userName: undefined,
  nickName: undefined,
  password: undefined,
  phonenumber: undefined,
  countryCode: 'CN',
  email: undefined,
  sex: undefined,
  status: '0',
  remark: undefined,
  postIds: [],
  roleIds: [],
  deptIds: []
})

// EP radio-group 写回是宽联合，status 值域是 '0'/'1'：越界值丢弃
const setStatus = writeRefWithin(form, 'status', ['0', '1'] as const)

// M1: rules 改为 computed 以响应语言切换；el-form 通过 :rules 绑定读取最新值，validate 仍可正常工作
const rules = computed(() => ({
  userName: [
    { required: true, message: t('user.validate.userNameRequired'), trigger: 'blur' },
    {
      min: FIELD_LIMITS.userName.min,
      max: FIELD_LIMITS.userName.max,
      message: t('user.validate.userNameLength', {
        min: FIELD_LIMITS.userName.min,
        max: FIELD_LIMITS.userName.max
      }),
      trigger: 'blur'
    }
  ],
  // b217 A1：后端 nick_name garde 2..30，前端此前只 required（1 字放行→后端 400）
  nickName: [
    { required: true, message: t('user.validate.nickNameRequired'), trigger: 'blur' },
    {
      min: FIELD_LIMITS.nickName.min,
      max: FIELD_LIMITS.nickName.max,
      message: t('user.validate.lengthRange', {
        field: t('user.form.nickName'),
        min: FIELD_LIMITS.nickName.min,
        max: FIELD_LIMITS.nickName.max
      }),
      trigger: 'blur'
    }
  ],
  email: [{ type: 'email', message: t('user.validate.emailFormat'), trigger: ['blur', 'change'] }],
  // b430：按**所选国家/地区**校验（与个人中心、后端 `validate_phone_by_region` 同口径）。
  // 旧实现写死 CN 手机号正则 `/^1[3-9]\d{9}$/`——同一个 `sys_user.phonenumber`
  // 在个人中心能存国际号码、在这张表单里必然报"手机号格式不正确"，
  // 于是 API/个人中心建的国际号码用户在管理端**永远存不回去**。
  phonenumber: [
    {
      validator: (_rule: unknown, value: string, callback: (error?: Error) => void) => {
        const phone = (value || '').trim()
        const region = (form.value.countryCode || 'CN').toUpperCase()
        // 管理端允许留空（不是必填）；留空由后端落 NULL
        if (phone && !isValidPhoneByRegion(phone, region)) {
          callback(new Error(t('user.validate.phoneRegion')))
        } else {
          callback()
        }
      },
      trigger: 'blur'
    }
  ]
}))

/** 重置操作表单 */
function reset() {
  form.value = {
    userId: undefined,
    deptId: undefined,
    userName: undefined,
    nickName: undefined,
    password: undefined,
    phonenumber: undefined,
    countryCode: 'CN',
    email: undefined,
    sex: undefined,
    status: '0',
    remark: undefined,
    postIds: [],
    roleIds: [],
    deptIds: []
  }
  userRef.value?.resetFields()
}

// 弹窗打开时：先重置表单，再按场景回填（编辑回填用户数据，新增填充初始密码）
// 注意：destroy-on-close 下对话框内容在关闭时已销毁，此处 userRef 尚未挂载，resetFields 为空操作，
// 与原有实现行为一致；真正回填通过下方直接赋值 form 完成。
watch(open, (val: boolean) => {
  if (!val) return
  reset()
  if (props.editUser) {
    Object.assign(form.value, props.editUser, { password: '' })
    // VO 的 countryCode 可能是历史脏值（`86`）或 null：选择器认 alpha-2，落回 CN
    const cc = (form.value.countryCode || '').toString().toUpperCase()
    form.value.countryCode = regionOptions.some((o) => o.value === cc) ? cc : 'CN'
  } else {
    form.value.password = props.initPassword
  }
  // 回填完成后快照为"已保存"基准（before-close 脏检查依据）
  snapshotForm(form.value)
})

/** × / ESC / 遮罩关闭前确认（UX-5）：脏表单需用户显式确认放弃 */
async function beforeClose(done: () => void): Promise<void> {
  if (await confirmLeave(form.value)) done()
}

/** 取消按钮（显式取消同样走未保存确认） */
async function cancel(): Promise<void> {
  if (await confirmLeave(form.value)) {
    open.value = false
    emit('cancel')
  }
}

/** 提交按钮 */
function submitForm() {
  // b259：占闸挪到 validate 之前（回调里才置位 = 假闸，连点会双投新增用户）
  if (submitLoading.value) return
  submitLoading.value = true
  userRef.value?.validate((valid: boolean) => {
    if (!valid) {
      submitLoading.value = false
      return
    }
    if (valid) {
      // b430：提交前把号码归一（去空格/连字符），与个人中心同一处理；
      // 后端仍会再归一一次（国内号码 + 地区码），前端这步只是让请求体干净。
      form.value.phonenumber = form.value.phonenumber
        ? normalizePhoneNumber(form.value.phonenumber)
        : form.value.phonenumber
      // 兼职部门：提交前排除与主部门重复项（主部门唯一事实源 = deptId）
      if (form.value.deptIds?.length && form.value.deptId != null) {
        form.value.deptIds = form.value.deptIds.filter((d: number) => d !== form.value.deptId)
      }
      if (form.value.userId != undefined) {
        updateUser(form.value)
          .then(() => {
            modal.msgSuccess(t('common.editSuccess'))
            markSaved(form.value)
            open.value = false
            emit('submit-success')
          })
          // M4: 更新失败由 request 拦截器提示，此处记录日志
          .catch((e) => {
            if (import.meta.env.DEV) console.error('Failed to update user:', e)
          })
          .finally(() => {
            submitLoading.value = false
          })
      } else {
        addUser(form.value)
          .then(() => {
            modal.msgSuccess(t('common.addSuccess'))
            markSaved(form.value)
            open.value = false
            emit('submit-success')
          })
          // M4: 新增失败由 request 拦截器提示，此处记录日志
          .catch((e) => {
            if (import.meta.env.DEV) console.error('Failed to add user:', e)
          })
          .finally(() => {
            submitLoading.value = false
          })
      }
    }
  })
}
</script>

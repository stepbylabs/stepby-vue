<template>
  <el-card shadow="never">
    <template #header>
      <div class="flex items-center gap-3">
        <span class="flex items-center gap-1">
          <svg-icon icon-class="lock" />
          {{ t('profile.passkey.title') }}
        </span>
        <el-tooltip :content="t('profile.passkey.tip')">
          <svg-icon icon-class="question" class="cursor-pointer text-text-secondary" />
        </el-tooltip>
        <div class="ml-auto">
          <el-button v-if="supported" type="primary" size="small" @click="openDialog">
            {{ t('profile.passkey.add') }}
          </el-button>
        </div>
      </div>
    </template>

    <el-alert :title="t('profile.passkey.tip')" type="info" :closable="false" show-icon class="mb15" />

    <el-alert v-if="!supported" :title="t('profile.passkey.unsupported')" type="warning" :closable="false" show-icon />

    <el-table v-else v-loading="loading" :data="credentials">
      <el-table-column prop="name" :label="t('profile.passkey.column.name')" show-overflow-tooltip />
      <el-table-column :label="t('profile.passkey.column.createTime')" width="170" align="center">
        <template #default="scope">
          <span>{{ scope.row.createTime ? parseTime(scope.row.createTime) : '-' }}</span>
        </template>
      </el-table-column>
      <el-table-column :label="t('profile.passkey.column.lastUsedAt')" width="170" align="center">
        <template #default="scope">
          <span>{{ scope.row.lastUsedAt ? parseTime(scope.row.lastUsedAt) : t('profile.passkey.neverUsed') }}</span>
        </template>
      </el-table-column>
      <el-table-column prop="signCount" :label="t('profile.passkey.column.signCount')" width="100" align="center" />
      <el-table-column :label="t('profile.passkey.column.action')" width="90" align="center">
        <template #default="scope">
          <el-button
            link
            type="danger"
            :loading="deletingIds.includes(scope.row.credId)"
            @click="handleDelete(scope.row as WebauthnCredentialVo)"
          >
            {{ t('profile.passkey.delete') }}
          </el-button>
        </template>
      </el-table-column>
      <template #empty>
        <ListEmpty :load-error="loadError" @retry="load">
          <el-empty :description="t('profile.passkey.empty')" />
        </ListEmpty>
      </template>
    </el-table>

    <el-dialog
      v-model="dialogVisible"
      :title="t('profile.passkey.dialogTitle')"
      width="min(90%, 420px)"
      append-to-body
      destroy-on-close
      :close-on-click-modal="false"
      :before-close="beforeFormClose"
    >
      <el-form ref="formRef" :model="form" :rules="rules" label-width="80px">
        <el-form-item :label="t('profile.passkey.nameLabel')" prop="name">
          <el-input
            v-model.trim="form.name"
            :maxlength="50"
            :placeholder="t('profile.passkey.namePlaceholder')"
            :aria-label="t('profile.passkey.namePlaceholder')"
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="cancelForm">{{ t('common.cancel') }}</el-button>
        <el-button type="primary" :loading="adding" @click="handleAdd">{{ t('common.confirm') }}</el-button>
      </template>
    </el-dialog>
  </el-card>
</template>

<script setup lang="ts" name="ProfilePasskeys">
import { ElMessage, ElMessageBox } from 'element-plus'
import type { FormInstance, FormRules } from 'element-plus'
import { listCredentials, registerStart, registerFinish, deleteCredential } from '@/api/webauthn'
import type { WebauthnCredentialVo } from '@/types'
import {
  isWebauthnSupported,
  isUserCancelled,
  classifyWebauthnFailure,
  toCreationOptions,
  registrationToDto
} from '@/utils/webauthn'
import { useDialogDirtyGuard } from '@/composables/useDialogDirtyGuard'
import { useRowActionGuard } from '@/composables/useRowActionGuard'
import { createLatestGuard } from '@/composables/latestRequest'
import useUserStore from '@/store/modules/user'

const { t } = useI18n()
// 能力位 `auth.webauthn` 是否开启（后端 getInfo 下发；关闭态端点一律 404）
const userStore = useUserStore()
const supported = ref(isWebauthnSupported())
const loading = ref(false)
// b102：失败态与"尚未绑定任何通行密钥"必须可分
const loadError = ref(false)
const adding = ref(false)
const credentials = ref<WebauthnCredentialVo[]>([])
/**
 * 删除通行密钥的**同步**互斥闸（b152 F5）。
 *
 * 原先 `deleting` 是在确认通过之后才置位——连点两次时两次都还没占闸、都停在确认框上，
 * 各自确认后就是**两次删除**（第二次回 4xx，用户在一件已经成功的事情后面看到一条错误）。
 * 互斥必须由 `busy` Set 在 `confirm()` 之前完成；在途标记取守卫的 `runningIds`
 * （它在 `guarded` 自己的 try/finally 里维护，页面再叠一份就是第二份实现，且那份 try
 * 没有 catch ⇒ 失败时拒绝从 thunk 逸出，正是 `asyncApiRejection` 判的那一族）。
 */
const { guarded: guardDelete, runningIds: deletingIds } = useRowActionGuard<number>((credId, e) => {
  // 提示由请求拦截器统一给出；这里只留可归因的 DEV 日志，页面必须继续可用
  if (import.meta.env.DEV) console.error('[passkeys] delete failed:', credId, e)
})
const dialogVisible = ref(false)
const formRef = useTemplateRef<FormInstance>('formRef')
const form = reactive<{ name: string }>({ name: '' })

const rules = computed<FormRules>(() => ({
  name: [{ required: true, trigger: 'blur', message: t('profile.passkey.nameRequired') }]
}))

/**
 * 列表取数的**唯一票据**（b483）。
 *
 * 本页有三个 `load()` 发起点（mounted / 注册成功后 / 删除成功后），后两个都是
 * "先 await 再重新取列表"。连删两条通行密钥时：删除 A 的 load#1 与删除 B 的 load#2
 * 并发，若 #2 先回、#1 后回，旧列表会把 B 重新画回表格（用户以为没删掉，甚至再删一次）。
 * 同族的失败态也会被旧请求改写：新请求已成功，旧请求的 catch 再把 `loadError` 置真。
 *
 * `createLatestGuard` 是仓内唯一实现（b119）：只有最后一次 `begin()` 的结局能落地，
 * 连 `finally` 的 loading 也不能被旧请求提前关掉。
 */
const listGuard = createLatestGuard()

async function load(): Promise<void> {
  const my = listGuard.begin()
  loading.value = true
  loadError.value = false
  try {
    const res = await listCredentials()
    if (!listGuard.isCurrent(my)) return
    credentials.value = res.data || []
  } catch {
    if (!listGuard.isCurrent(my)) return
    // 拦截器已弹提示；页面侧必须把它渲染成失败态（可重试），不得与"尚未绑定"同形。
    // b326：清空行集让 #empty 槽渲染 ListEmpty 失败态（无分页页，无需归零 total）。
    loadError.value = true
    credentials.value = []
  } finally {
    if (listGuard.isCurrent(my)) loading.value = false
  }
}

function openDialog(): void {
  form.name = ''
  dialogVisible.value = true
}

/** 关闭语义（b135）：改名填一半按 Esc / 点遮罩原先会静默丢弃 */
const { beforeClose: beforeFormClose, cancel: cancelForm, markSaved } = useDialogDirtyGuard(dialogVisible, form)

function handleAdd(): void {
  // b184：同步防重入闸——validate 的 async 回调可能延迟执行（异步校验器/主线程繁忙），
  // 回调前连点会让两次都越过 :loading="adding" 进入 registerStart ⇒ 双投。
  // 闸必须在 validate 调用之前占住（b259：原实现注释说要占住、实际置位在回调里 = 假闸）。
  if (adding.value) return
  adding.value = true
  formRef.value?.validate(async (valid: boolean) => {
    if (!valid) {
      adding.value = false
      return
    }
    try {
      const startRes = await registerStart()
      const options = startRes.data
      if (!options) {
        // 后端 200 却没给 options = 契约破坏；静默 return 会让"添加"按钮点了没反应
        ElMessage.error(t('common.passkeyInvalid'))
        return
      }
      const credential = await navigator.credentials.create({ publicKey: toCreationOptions(options) })
      if (!credential) {
        ElMessage.error(t('common.passkeyNoCredential'))
        return
      }
      await registerFinish(registrationToDto(credential as PublicKeyCredential, form.name || null))
      ElMessage.success(t('profile.passkey.addSuccess'))
      markSaved()
      dialogVisible.value = false
      load()
    } catch (err) {
      // 用户取消认证器交互：安静返回，不报错
      if (isUserCancelled(err)) return
      // b126：浏览器能力失败（SecurityError / NotSupportedError / TypeError）不经过请求拦截器，
      // 必须由页面给出结局；接口错误仍交给拦截器，避免重复提示。
      const kind = classifyWebauthnFailure(err)
      if (kind === 'unsupported') ElMessage.error(t('common.passkeyUnsupported'))
      else if (kind === 'invalid') ElMessage.error(t('common.passkeyInvalid'))
    } finally {
      adding.value = false
    }
  })
}

function handleDelete(row: WebauthnCredentialVo): void {
  void guardDelete(
    row.credId,
    () =>
      ElMessageBox.confirm(t('profile.passkey.deleteConfirm', { name: row.name }), t('common.warning'), {
        confirmButtonText: t('common.confirm'),
        cancelButtonText: t('common.cancel'),
        type: 'warning'
      }),
    async () => {
      await deleteCredential(row.credId)
      ElMessage.success(t('profile.passkey.deleteSuccess'))
      load()
    }
  )
}

onMounted(() => {
  // 双重保险：父级已按能力位 `v-if` 收敛该页签；这里再判一次，保证组件被别处复用时
  // 也不会在能力位关闭态去探测端点（关闭态该端点 404 ⇒ 控制台报错 + 假入口）
  if (supported.value && userStore.showPasskey) load()
})
</script>

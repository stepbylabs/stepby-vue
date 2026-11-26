<template>
  <el-dialog
    :close-on-click-modal="false"
    :before-close="beforeClose"
    v-model="open"
    width="min(90%, 500px)"
    :title="t('build.codeTypeDialog.title')"
    @open="onOpen"
    @close="onClose"
    destroy-on-close
  >
    <el-form ref="codeTypeForm" :model="formData" :rules="rules" label-width="100px)">
      <el-form-item :label="t('build.codeTypeDialog.type')" prop="type">
        <!-- `el-radio-group` 的 `modelValue` 值域是 `string | number | boolean | undefined`（EP 定义），
             双向绑定的回写会把那个**宽值域**写进本组件的窄字段 ⇒ 改成 `:model-value` + `@change`，
             在边界上归一回 `string`（这里的取值只有 `'file'` / `'dialog'` 两个字符串）。 -->
        <el-radio-group :model-value="formData.type" @change="formData.type = String($event)">
          <el-radio-button v-for="item in typeOptions" :key="item.value" :value="item.value">
            {{ item.label }}
          </el-radio-button>
        </el-radio-group>
      </el-form-item>
      <Transition name="expand-fade" appear>
        <el-form-item v-if="showFileName" :label="t('build.codeTypeDialog.fileName')" prop="fileName">
          <el-input
            v-model="formData.fileName"
            :placeholder="t('build.codeTypeDialog.phFileName')"
            :maxlength="100"
            clearable
            :aria-label="t('build.codeTypeDialog.phFileName')"
          />
        </el-form-item>
      </Transition>
    </el-form>

    <template #footer>
      <el-button @click="cancel">{{ t('common.cancel') }}</el-button>
      <el-button type="primary" :loading="submitLoading" @click="handleConfirm">{{ t('common.confirm') }}</el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { useDialogDirtyGuard } from '@/composables/useDialogDirtyGuard'
import type { GenerateConf } from './types'
const { t } = useI18n()
// `defineModel()` 不给类型时得到的是 `ModelRef<unknown>`：`<el-dialog v-model>` 要
// `boolean | undefined`，而 `useDialogDirtyGuard` 的形参是 `Ref<boolean | undefined>`——
// 同一个「开关」在两处都必须是布尔，这里显式声明一次，胜过在调用点各处断言。
// `required: true`：调用点绑的都是真实布尔 ref，取掉它回写载荷会变成 `boolean | undefined`，
// 父侧那个 `Ref<boolean>` 反而接不住（本轮实测）。
const open = defineModel<boolean>({ required: true })
const props = defineProps({
  showFileName: Boolean
})
const emit = defineEmits<{ confirm: [data: GenerateConf] }>()
// 载荷类型就是对外承诺的 `GenerateConf`（此前 `fileName: undefined` 被推断成「只能是 undefined」，
// 于是自动填文件名那句赋值反而成了类型错误）。
const formData = ref<GenerateConf>({
  fileName: undefined,
  type: 'file'
})
/** 关闭语义（b135）：配置项填一半按 Esc / 点遮罩原先会静默丢弃 */
const { beforeClose, cancel, snapshot } = useDialogDirtyGuard(open, formData)
// P1 修复: 添加 submitLoading 防止重复提交
const submitLoading = ref(false)
const codeTypeForm = useTemplateRef('codeTypeForm')
const rules = {
  fileName: [
    {
      required: true,
      message: () => t('build.codeTypeDialog.validate.fileNameRequired'),
      trigger: 'blur'
    }
  ],
  type: [
    {
      required: true,
      message: () => t('build.codeTypeDialog.validate.typeRequired'),
      trigger: 'change'
    }
  ]
}
// b208：computed 随 locale 重算 label（setup 期静态 t() 快照切语言后不更新）
const typeOptions = computed(() => [
  {
    label: t('build.codeTypeDialog.typeFile'),
    value: 'file'
  },
  {
    label: t('build.codeTypeDialog.typeDialog'),
    value: 'dialog'
  }
])
function onOpen(): void {
  // 每次开窗都把「代码形态」复位到默认的整页文件：上次选了「弹窗(dialog)」后，
  // 下一次点「复制代码 / 下载文件」仍会按 dialog 生成——用户拿到的产物与本次意图不符，
  // 而对话框里只有一个小单选提示，极易漏看（b136 实测）
  formData.value = { fileName: undefined, type: 'file' }
  if (props.showFileName) {
    formData.value.fileName = `${+new Date()}.vue`
  }
  // 自动填的文件名 / 复位都发生在开窗基准之后，不重拍就会「一开窗即判脏」：Esc 变成弹确认
  snapshot()
}
function onClose(): void {
  open.value = false
}
function handleConfirm(): void {
  // b188：同步闸（同 TreeNodeDialog，防回调未落地时连点 emit 两次）
  if (submitLoading.value) return
  submitLoading.value = true
  codeTypeForm.value?.validate((valid: boolean) => {
    if (!valid) {
      submitLoading.value = false
      return
    }
    try {
      emit('confirm', { ...formData.value })
      onClose()
    } finally {
      submitLoading.value = false
    }
  })
}
</script>

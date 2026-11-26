<template>
  <div>
    <el-dialog
      :close-on-click-modal="false"
      :before-close="beforeClose"
      :title="t('build.treeNodeDialog.title')"
      v-model="open"
      width="min(95%, 800px)"
      append-to-body
      destroy-on-close
      @open="onOpen"
      @close="onClose"
    >
      <el-form ref="treeNodeForm" :model="formData" :rules="rules" label-width="100px)">
        <el-col :span="24">
          <el-form-item :label="t('build.treeNodeDialog.label')" prop="label">
            <el-input
              v-model="formData.label"
              :placeholder="t('build.treeNodeDialog.phOptionName')"
              :maxlength="50"
              clearable
              :aria-label="t('build.treeNodeDialog.phOptionName')"
            />
          </el-form-item>
        </el-col>
        <el-col :span="24">
          <el-form-item :label="t('build.treeNodeDialog.value')" prop="value">
            <el-input
              v-model="formData.value"
              :placeholder="t('build.treeNodeDialog.phOptionValue')"
              :maxlength="100"
              clearable
              :aria-label="t('build.treeNodeDialog.phOptionValue')"
            >
              <template #append>
                <el-select
                  :aria-label="t('build.treeNodeDialog.valueType')"
                  v-model="dataType"
                  :style="{ width: '100px' }"
                >
                  <el-option
                    v-for="item in dataTypeOptions"
                    :key="item.value"
                    :label="item.label"
                    :value="item.value"
                    :disabled="item.disabled"
                  />
                </el-select>
              </template>
            </el-input>
          </el-form-item>
        </el-col>
      </el-form>
      <template #footer>
        <div class="dialog-footer">
          <el-button type="primary" :loading="submitLoading" @click="handleConfirm">
            {{ t('common.confirm') }}
          </el-button>
          <el-button @click="cancel">{{ t('common.cancel') }}</el-button>
        </div>
      </template>
    </el-dialog>
  </div>
</template>
<script setup lang="ts">
import { useDialogDirtyGuard } from '@/composables/useDialogDirtyGuard'
import modal from '@/plugins/modal'
import type { TreeNodeFormData } from './types'
import type { TreeNodeData } from './useTreeNode'
/* eslint-disable @typescript-eslint/no-explicit-any */
// 表单构建器树节点对话框：节点数据结构由配置决定，类型无法静态约束
const { t } = useI18n()
// 未给类型的 `defineModel()` 得到 `ModelRef<unknown>`，`<el-dialog v-model>` 只接受
// `boolean | undefined`——对话框的开关本就只有两个状态，类型如实写。
// `required: true`：调用点（RightPanel 的 `dialogVisible`）绑的是真实布尔 ref。
const open = defineModel<boolean>({ required: true })
// P1 修复: emit 声明与实际 emit('commit') 不一致，修正为 'commit'
// b151：数组形 `defineEmits(['commit'])` 让 Volar 只能看到 `update:modelValue`，父组件写
// `@commit="addNode"` 因此在 `strictTemplates` 下报 TS2353——契约本身是对的，缺的是类型形状；
// 改成类型形后「提交什么」进了类型层，改名或换载荷会在两侧同时报错而不是静默失配。
const emit = defineEmits<{ commit: [data: TreeNodeData] }>()
const formData = ref<TreeNodeFormData>({
  label: undefined,
  value: undefined
})
/** 关闭语义（b135）：配置项填一半按 Esc / 点遮罩原先会静默丢弃 */
const { beforeClose, cancel, snapshot } = useDialogDirtyGuard(open, formData)
// P1 修复: 添加 submitLoading 防止重复提交
const submitLoading = ref(false)
const rules = {
  label: [
    {
      required: true,
      message: () => t('build.treeNodeDialog.validate.labelRequired'),
      trigger: 'blur'
    }
  ],
  value: [
    {
      required: true,
      message: () => t('build.treeNodeDialog.validate.valueRequired'),
      trigger: 'blur'
    }
  ]
}
const dataType = ref<string>('string')
// b208：computed 随 locale 重算 label（setup 期静态 t() 快照切语言后不更新）
const dataTypeOptions = computed<any[]>(() => [
  {
    label: t('build.treeNodeDialog.dataType.string'),
    value: 'string'
  },
  {
    label: t('build.treeNodeDialog.dataType.number'),
    value: 'number'
  }
])
const id = ref<number>(100)
const treeNodeForm = useTemplateRef<any>('treeNodeForm')

function onOpen(): void {
  formData.value = {
    label: undefined,
    value: undefined
  }
  // 类型必须随开窗复位：上一次选了「数字」后，下一次输入 "001" 会被 parseFloat 静默改成 1
  // （值类型由用户在该行单选组里选，但残留选择极易漏看，生成配置就此损坏）
  dataType.value = 'string'
  // 每开窗都重置：重置发生在开窗基准之后，不重拍就会拿上一次的残值当基准（开窗即判脏）
  snapshot()
}

function onClose(): void {
  open.value = false
}

function handleConfirm(): void {
  // b188：同步闸必须在 validate 之前——两次点击时回调尚未执行、按钮 :loading 的 DOM 更新也
  // 未完成，回调体会各自 emit 一次 ⇒ 生成两个不同 id 的重复节点。submitLoading 在首行置位，
  // 第二点击进来时它已为 true，直接返回。
  if (submitLoading.value) return
  submitLoading.value = true
  treeNodeForm.value?.validate((valid: boolean) => {
    if (!valid) {
      submitLoading.value = false
      return
    }
    try {
      if (dataType.value === 'number') {
        const raw = String(formData.value.value).trim()
        // 严格十进制（可选负号与小数位）：`parseFloat` 会把 "12abc" 读成 12、把 "0x10" 读成 0，
        // 用户以为存的是自己写的那串，生成配置里却是另一个值
        if (!/^-?\d+(\.\d+)?$/.test(raw)) {
          submitLoading.value = false
          // 原实现直接 return：点「确定」什么都没发生，用户以为按钮坏了
          modal.msgError(t('build.treeNodeDialog.validate.valueMustBeNumber'))
          return
        }
        formData.value.value = Number(raw)
      }
      // 提交给树的是**新建的对象**：`id` 由全局计数器在这里给出，同时把表单模型与树上节点解耦
      // （原实现先把 `id` 写进 `formData`、再把同一个响应式对象交给 el-tree——此后表单若被复用，
      // 已插入的节点会跟着改写）。
      const node: TreeNodeData = { ...formData.value, id: id.value++ }
      emit('commit', node)
      onClose()
    } finally {
      submitLoading.value = false
    }
  })
}
</script>

<template>
  <!-- 分配角色数据权限对话框 -->
  <el-dialog
    :title="title"
    v-model="open"
    width="min(90%, 500px)"
    append-to-body
    destroy-on-close
    :before-close="beforeClose"
  >
    <el-form :model="form" label-width="80px">
      <el-form-item :label="t('role.form.roleName')">
        <el-input v-model="form.roleName" :disabled="true" />
      </el-form-item>
      <el-form-item :label="t('role.form.roleKey')">
        <el-input v-model="form.roleKey" :disabled="true" />
      </el-form-item>
      <el-form-item :label="t('role.form.dataScope')">
        <el-select :aria-label="t('role.form.dataScope')" v-model="form.dataScope" @change="dataScopeSelectChange">
          <el-option
            v-for="item in dataScopeOptions"
            :key="item.value"
            :label="item.label"
            :value="item.value"
          ></el-option>
        </el-select>
      </el-form-item>
      <Transition name="expand-fade">
        <el-form-item :label="t('role.form.deptTree')" v-show="form.dataScope === '2'">
          <el-checkbox
            :model-value="deptExpand"
            @change="handleCheckedTreeExpand($event === true, 'dept')"
            @update:model-value="deptExpand = $event === true"
          >
            {{ t('common.expand') }}/{{ t('common.collapse') }}
          </el-checkbox>
          <el-checkbox
            :model-value="deptNodeAll"
            @change="handleCheckedTreeNodeAll($event === true, 'dept')"
            @update:model-value="deptNodeAll = $event === true"
          >
            {{ t('role.label.selectAll') }}
          </el-checkbox>
          <el-checkbox
            :model-value="form.deptCheckStrictly"
            @change="handleCheckedTreeConnect($event === true, 'dept')"
            @update:model-value="form.deptCheckStrictly = $event === true"
          >
            {{ t('role.label.linkage') }}
          </el-checkbox>
          <el-tree
            class="tree-border"
            :data="deptOptions"
            show-checkbox
            default-expand-all
            ref="deptRef"
            node-key="id"
            :check-strictly="!form.deptCheckStrictly"
            :empty-text="t('common.noData')"
            :props="{ label: 'label', children: 'children' }"
          ></el-tree>
        </el-form-item>
      </Transition>
    </el-form>
    <template #footer>
      <div class="dialog-footer">
        <el-button
          type="primary"
          :loading="dataScopeLoading"
          :disabled="!treeLoaded"
          :title="treeLoaded ? undefined : t('role.tip.treeNotLoaded')"
          @click="submitDataScope"
        >
          {{ t('common.confirm') }}
        </el-button>
        <el-button @click="cancelDataScope">{{ t('common.cancel') }}</el-button>
      </div>
    </template>
  </el-dialog>
</template>

<script setup lang="ts" name="DataScopeDialog">
import { dataScope } from '@/api/system/role'
import type { SysRole } from '@/types/api/system/role'
import type { TreeSelect } from '@/types/api/common'
import type { TreeInstance } from 'element-plus'
import { useDialogDirtyGuard } from '@/composables/useDialogDirtyGuard'
import modal from '@/plugins/modal'

const props = defineProps<{
  /** 对话框标题（父级 handleDataScope 设为 t('role.form.deptTree')） */
  title: string
  /** 部门树数据（父级 getDeptTree 加载） */
  deptOptions: TreeSelect[]
  /**
   * 部门树是否加载成功（b133）：为假时禁掉"确定"。
   * 空树 + 提交 = 把该角色的 deptIds 覆盖成空，读失败绝不能变成一次破坏性写入。
   */
  treeLoaded: boolean
}>()

/** 角色表单对象（父级持有；就地读写 roleName/roleKey/dataScope/deptCheckStrictly/deptIds，与拆分前共享同一 reactive 对象） */
// required：本对话框的**唯一打开路径**是父级 `handleDataScope`，它在打开前置 `data.form = {} as SysRole`
// 并恒传 `:form="form"`（role/index.vue:353）。缺省（undefined）在这里不是合法输入 ⇒ 模板里 7 处
// `form.xxx` 的 possibly-undefined 是类型层噪声，收紧绑定契约比逐处 `?.` 更贴近事实。
const form = defineModel<SysRole>('form', { required: true })

const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{
  (e: 'success'): void
  (e: 'cancel'): void
}>()

const { t } = useI18n()
const deptRef = useTemplateRef<TreeInstance>('deptRef')
const deptExpand = ref<boolean>(true)
const deptNodeAll = ref<boolean>(false)
// P1 修复: 数据权限提交按钮独立 loading，避免与 submitLoading（角色 CRUD）混淆
// 防止用户重复点击导致重复提交
const dataScopeLoading = ref<boolean>(false)

/** 数据范围选项 - M1: 使用 computed 响应语言切换 */
const dataScopeOptions = computed(() => [
  { value: '1', label: t('role.dataScopeOptions.all') },
  { value: '2', label: t('role.dataScopeOptions.custom') },
  { value: '3', label: t('role.dataScopeOptions.dept') },
  { value: '4', label: t('role.dataScopeOptions.deptAndBelow') },
  { value: '5', label: t('role.dataScopeOptions.self') }
])

// 打开时重置树快捷操作状态（原父级 reset() 的 dept 部分，随块迁入；行为等价：
// 父级每次打开本对话框前必先调用 reset()，此处于 open=true 时重置效果一致）
watch(
  open,
  (v: boolean) => {
    if (v) {
      deptExpand.value = true
      deptNodeAll.value = false
    }
  },
  { immediate: true }
)

/** 树权限（展开/折叠）*/
function handleCheckedTreeExpand(value: boolean, type: string) {
  if (type == 'dept') {
    // H4: 改用公共 getNode API 替代 store.nodesMap 私有 API，避免依赖内部实现
    for (const node of props.deptOptions) {
      if (node.id === undefined) continue
      const treeNode = deptRef.value?.getNode(node.id)
      if (treeNode) {
        treeNode.expanded = value
      }
    }
  }
}

/** 树权限（全选/全不选） */
function handleCheckedTreeNodeAll(value: boolean, type: string) {
  if (type == 'dept') {
    // setCheckedNodes 的 d.ts 要求 EP 内部 Node[]，而这里只有业务树数据（TreeSelect[]）：
    // setCheckedKeys(顶层 id) 走同一条 _setCheckedKeys，父节点会级联选中整棵子树（与角色页同口径）
    deptRef.value?.setCheckedKeys(value ? deptTopLevelIds() : [])
  }
}

/** 顶层部门 id（node-key="id"；缺 id 的节点对 setCheckedKeys 无意义，跳过） */
function deptTopLevelIds(): number[] {
  return props.deptOptions.flatMap((node) => (node.id === undefined ? [] : [node.id]))
}

/** 树权限（父子联动） */
function handleCheckedTreeConnect(value: boolean, type: string) {
  if (type == 'dept') {
    form.value!.deptCheckStrictly = value
  }
}

/** 所有部门节点数据 */
function getDeptAllCheckedKeys(): number[] {
  // 目前被选中的部门节点（el-tree 的 key 值域是 string|number，本页 node-key="id" 是数字）
  const checkedKeys = (deptRef.value?.getCheckedKeys() ?? []).map(Number)
  // 半选中的部门节点
  const halfCheckedKeys = (deptRef.value?.getHalfCheckedKeys() ?? []).map(Number)
  // L3: 使用 spread 替代 unshift.apply 老式写法
  checkedKeys.unshift(...halfCheckedKeys)
  return checkedKeys
}

/** 选择角色权限范围触发 */
// L9: 移除未使用的 value 参数，直接读取 v-model 绑定的 form.dataScope
function dataScopeSelectChange() {
  if (form.value!.dataScope !== '2') {
    deptRef.value?.setCheckedKeys([])
  }
}

/** 提交按钮（数据权限） */
function submitDataScope() {
  // 纵深防御（b133）：树未就绪时提交出去的是"空授权"
  if (!props.treeLoaded) {
    modal.msgError(t('role.tip.treeNotLoaded'))
    return
  }
  if (dataScopeLoading.value) return
  if (form.value!.roleId != undefined) {
    dataScopeLoading.value = true
    form.value!.deptIds = getDeptAllCheckedKeys()
    // P1 修复: 增加 loading 绑定 + catch 错误处理 + finally 重置 loading
    // 避免重复提交，且 API 失败时不关闭对话框（让用户能修改后重试）
    dataScope(form.value)
      .then(() => {
        modal.msgSuccess(t('common.editSuccess'))
        markSaved()
        open.value = false
        emit('success')
      })
      .catch(() => {})
      .finally(() => {
        dataScopeLoading.value = false
      })
  }
}

/** 取消按钮（数据权限）：与 X / 遮罩 / Esc 走同一确认（b135，此前直接关会丢弃刚勾的部门树） */
async function cancelDataScope() {
  await cancel()
  emit('cancel')
}

/** 父级在对话框渲染完成后回填该角色的已选部门（原 deptRef 直连的等价入口） */
/** 关闭语义（b135）：数据范围档位与部门勾选都是"未保存改动"，此前 X/遮罩/Esc 静默丢弃 */
// 快照必须含部门树的勾选：只比 form 会漏掉「只改了树、没改档位」的那一半改动
const { beforeClose, cancel, markSaved, snapshot } = useDialogDirtyGuard(open, () => ({
  ...form.value,
  deptIds: getDeptAllCheckedKeys()
}))

function setCheckedKeys(keys: number[]) {
  if (deptRef.value) {
    deptRef.value?.setCheckedKeys(keys)
  }
  // 父层在打开后回填已选部门：基准必须跟着更新，否则一进来就判脏
  snapshot()
}

defineExpose({ setCheckedKeys })
</script>

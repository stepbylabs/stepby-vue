<template>
  <div class="app-container p-4">
    <el-card shadow="never">
      <template #header>
        <div class="flex items-center justify-between">
          <span class="font-medium">{{ t('dataRule.title') }}</span>
          <el-button v-hasPermi="['system:dataRule:add']" type="primary" icon="Plus" @click="openCreate">
            {{ t('common.add') }}
          </el-button>
        </div>
      </template>

      <el-alert
        v-if="loadError"
        type="error"
        :title="t('dataRule.loadFailed')"
        :closable="false"
        class="mb-3"
        data-test="data-rule-load-error"
      >
        <template #default>
          <el-button link type="primary" @click="load()">{{ t('common.retry') }}</el-button>
        </template>
      </el-alert>

      <el-table :data="rows" border stripe max-height="560" v-loading="loading">
        <el-table-column prop="ruleId" label="ID" width="80" align="center" />
        <el-table-column prop="ruleName" :label="t('dataRule.name')" min-width="150" />
        <el-table-column prop="tableName" :label="t('dataRule.table')" min-width="140" />
        <el-table-column prop="fieldName" :label="t('dataRule.field')" min-width="130" />
        <el-table-column :label="t('dataRule.op')" width="80" align="center">
          <template #default="scope">
            <el-tag size="small">{{ scope.row.op }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="valueType" :label="t('dataRule.valueType')" width="170" />
        <el-table-column prop="ruleValue" :label="t('dataRule.value')" min-width="120" show-overflow-tooltip />
        <el-table-column :label="t('dataRule.status')" width="90" align="center">
          <template #default="scope">
            <!-- b440：与全站其它列表同尺，取 `sys_normal_disable` 字典（见 report/dataset 同处注释） -->
            <!-- b445：色档同样走字典的 elTagType（此前手写二元，与文案是两份判据） -->
            <el-tag :type="selectDictTagType(sys_normal_disable, scope.row.status)" size="small">
              {{ selectDictLabel(sys_normal_disable, scope.row.status) || '-' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column :label="t('common.column.operation')" width="150" align="center">
          <template #default="scope">
            <el-button
              v-hasPermi="['system:dataRule:edit']"
              link
              type="primary"
              @click="openEdit(scope.row as DataRuleRow)"
            >
              {{ t('common.edit') }}
            </el-button>
            <el-button
              v-hasPermi="['system:dataRule:remove']"
              link
              type="danger"
              :loading="deletingIds.includes(scope.row.ruleId)"
              @click="removeRule(scope.row.ruleId)"
            >
              {{ t('common.delete') }}
            </el-button>
          </template>
        </el-table-column>
      </el-table>

      <el-pagination
        v-model:current-page="page"
        :page-size="size"
        :total="total"
        layout="total, prev, pager, next"
        class="mt-3 justify-end"
        @current-change="load"
      />
    </el-card>

    <el-dialog
      v-model="dialogVisible"
      :title="form.ruleId ? t('common.edit') : t('common.add')"
      width="min(90%, 560px)"
      append-to-body
      destroy-on-close
      :close-on-click-modal="false"
      :before-close="beforeClose"
    >
      <el-form ref="formRef" :model="form" :rules="rules" label-width="110px">
        <el-form-item :label="t('dataRule.name')" prop="ruleName">
          <!-- 原生 maxlength 按 UTF-16 code unit 计数；Unicode 字符最多占 2 个 code unit，
               因此原生上限放宽为 2 倍，真正的 64 字符上限由 dataRuleRules 按码点校验。 -->
          <el-input v-model="form.ruleName" :maxlength="RULE_NAME_MAX * 2" />
        </el-form-item>
        <el-form-item :label="t('dataRule.table')" prop="tableName">
          <el-input v-model="form.tableName" placeholder="sys_user" />
        </el-form-item>
        <el-form-item :label="t('dataRule.field')" prop="fieldName">
          <el-input v-model="form.fieldName" placeholder="create_by" />
        </el-form-item>
        <el-form-item :label="t('dataRule.op')" prop="op">
          <el-select v-model="form.op" class="w-full" @change="revalidateValueType">
            <el-option v-for="op in DATA_RULE_OPS" :key="op" :value="op" :label="op" />
          </el-select>
        </el-form-item>
        <el-form-item :label="t('dataRule.valueType')" prop="valueType">
          <el-select v-model="form.valueType" class="w-full">
            <el-option v-for="vt in DATA_RULE_VALUE_TYPES" :key="vt" :value="vt" :label="vt" />
          </el-select>
        </el-form-item>
        <!-- 可见性与必填判据同源（b560）：只有 fixed 需要手填规则值；
             current_dept_children 的 in 列表由服务端按当前用户部门子树生成。 -->
        <el-form-item v-if="ruleValueRequired(form.valueType)" :label="t('dataRule.value')" prop="ruleValue">
          <!-- 同上：原生上限按 code unit 计，放宽 2 倍；500 字符上限由 validator 按码点校验。 -->
          <el-input v-model="form.ruleValue" :maxlength="RULE_VALUE_MAX * 2" />
        </el-form-item>
        <el-form-item :label="t('dataRule.role')">
          <el-select
            v-model="form.roleIds"
            multiple
            class="w-full"
            :placeholder="t('dataRule.ph.roles')"
            :aria-label="t('dataRule.ph.roles')"
          >
            <el-option v-for="r in roles" :key="r.roleId" :value="r.roleId" :label="r.roleName" />
          </el-select>
          <!-- 读失败 ≠ 没有角色（b142）：原实现只写 DEV console，下拉空白且无重试 -->
          <div
            v-if="rolesLoadFailed"
            class="mt-1 flex items-center gap-2 text-xs text-[var(--el-color-danger)]"
            role="alert"
          >
            <span>{{ t('dataRule.rolesLoadFailed') }}</span>
            <el-button link type="primary" size="small" :loading="rolesLoading" @click="loadRoles">
              {{ t('common.retry') }}
            </el-button>
          </div>
        </el-form-item>
        <el-form-item :label="t('dataRule.status')">
          <el-switch :model-value="form.enabled" @update:model-value="setEnabled" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="cancel">{{ t('common.cancel') }}</el-button>
        <el-button type="primary" :loading="saving" @click="submitRule">
          {{ t('common.confirm') }}
        </el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts" name="DataRule">
import { computed, onMounted, reactive, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { ElMessage, type FormInstance } from 'element-plus'
import request from '@/utils/request'
import { confirmAction } from '@/utils/confirm'
import { pageAfterEmptyResult } from '@/composables/useCrudTable'
import { createLatestGuard } from '@/composables/latestRequest'
import { useDialogDirtyGuard } from '@/composables/useDialogDirtyGuard'
import { validateForm } from '@/utils/formValidate'
import { useRowActionGuard } from '@/composables/useRowActionGuard'
import { isBoolean, writeReactiveField } from '@/utils/epModel'
import {
  DATA_RULE_OPS,
  DATA_RULE_VALUE_TYPES,
  RULE_NAME_MAX,
  RULE_VALUE_MAX,
  buildDataRuleRules,
  ruleValueRequired
} from '@/utils/dataRuleRules'
import { useDict } from '@/utils/dict'
import { selectDictLabel, selectDictTagType } from '@/utils/stepby'

interface DataRuleRow {
  ruleId: number
  ruleName: string
  tableName: string
  fieldName: string
  op: string
  valueType: string
  ruleValue?: string
  status: string
  /** 已绑定角色 ID 集（列表接口返回，编辑回显用） */
  roleIds?: number[]
}

interface RoleOption {
  roleId: number
  roleName: string
}

const { t } = useI18n()
// b440：状态列与全站其它列表同尺——统一取 `sys_normal_disable` 字典
const { sys_normal_disable } = useDict('sys_normal_disable')
const rows = ref<DataRuleRow[]>([])
const loading = ref(false)
const saving = ref(false)
/** 列表加载失败时不得与"没有规则"同形（表格空态会静默承担后者）。 */
const loadError = ref(false)
const page = ref(1)
const size = 20
const total = ref(0)
/** 列表请求守卫：连点翻页/重试时只让最后一次请求的结局生效（b119 同款手写页写法） */
const loadGuard = createLatestGuard()
const roles = ref<RoleOption[]>([])
/** 角色下拉读取失败（与"没有角色"是两个事实：失败时下拉空白但可重试） */
const rolesLoadFailed = ref(false)
const rolesLoading = ref(false)
/** 角色候选取数票据：重试单飞，旧失败不得盖掉新成功 */
const rolesGuard = createLatestGuard()

const dialogVisible = ref(false)
const form = reactive({
  ruleId: undefined as number | undefined,
  ruleName: '',
  tableName: '',
  fieldName: '',
  op: 'eq',
  valueType: 'fixed',
  ruleValue: '',
  roleIds: [] as number[],
  enabled: true
})
// EP switch 写回宽域 → boolean（越界丢弃；switch 实测会回弹）
const setEnabled = writeReactiveField(form, 'enabled', isBoolean)

const formRef = ref<FormInstance | null>(null)
// computed 而非 setup 期求值：i18n 校验文案随语言切换重算（b206 同类）。
const rules = computed(() => buildDataRuleRules(t, () => form))

/** op 改变后联动复校 valueType：操作符/值类型存在组合约束，纠正 op 后旧红字须及时消失。 */
function revalidateValueType() {
  if (!formRef.value) return
  void formRef.value.validateField('valueType').catch(() => {})
}

/** 关闭语义（b135）：填一半按 Esc / 点遮罩原先会静默丢弃 */
const { beforeClose, cancel } = useDialogDirtyGuard(dialogVisible, form)

async function load(p?: number) {
  if (p) page.value = p
  const ticket = loadGuard.begin()
  loading.value = true
  loadError.value = false
  try {
    const res = (await request({
      url: '/system/dataRule/list',
      method: 'get',
      params: { page: page.value, size }
    })) as unknown as { rows?: DataRuleRow[]; total?: number; __pageNumClamped?: number }
    // 旧响应后到不得覆盖新页数据（票在第一个 await 之前取，落地处逐一判）
    if (!loadGuard.isCurrent(ticket)) return
    // b473：手写分页不经过全局 <pagination> 组件，必须自己消费 x-page-num-clamped
    // （后端把 pageNum 钳到上限时回该头）。不纠的话界面写"第 3000 页"而表格是第 1000
    // 页的数据，用户再点"下一页"仍是同一页（b432 立案形态）。
    // 纠正**不重发**：本次响应的 rows 本来就是边界页数据。
    const clamped = res.__pageNumClamped
    if (typeof clamped === 'number' && clamped > 0 && clamped !== page.value) {
      page.value = clamped
    }
    rows.value = res.rows ?? []
    total.value = res.total ?? 0
    // 删掉末页最后一条后回到上一页（与 useCrudTable 页面同口径）：只有"有数据但本页为空"才回退。
    // b132：传 size ⇒ 一次性收敛到末页，避免深链大页码逐页 -1 连发上千请求。
    const nextPage = pageAfterEmptyResult(page.value, rows.value.length, total.value, size)
    if (nextPage !== page.value) {
      if (!loadGuard.isCurrent(ticket)) return
      page.value = nextPage
      // 递归会自己 begin() 拿新票；外层票随之作废，旧链不再落地（含 finally 的 loading）
      await load()
      return
    }
  } catch (e) {
    if (!loadGuard.isCurrent(ticket)) return
    loadError.value = true
    if (import.meta.env.DEV) console.error('[dataRule] load failed:', e)
  } finally {
    if (loadGuard.isCurrent(ticket)) loading.value = false
  }
}

async function loadRoles() {
  if (rolesLoading.value) return
  const ticket = rolesGuard.begin()
  rolesLoading.value = true
  rolesLoadFailed.value = false
  try {
    const res = (await request({
      url: '/system/role/optionselect',
      method: 'get'
    })) as unknown as { data?: RoleOption[] }
    if (!rolesGuard.isCurrent(ticket)) return
    roles.value = res.data ?? []
  } catch (e) {
    if (!rolesGuard.isCurrent(ticket)) return
    // 读失败必须可见：下拉空白会让用户以为"系统里没有角色"，且无法调整绑定
    rolesLoadFailed.value = true
    if (import.meta.env.DEV) console.error('[dataRule] loadRoles failed:', e)
  } finally {
    if (rolesGuard.isCurrent(ticket)) rolesLoading.value = false
  }
}

function openCreate() {
  form.ruleId = undefined
  form.ruleName = ''
  form.tableName = ''
  form.fieldName = ''
  form.op = 'eq'
  form.valueType = 'fixed'
  form.ruleValue = ''
  form.roleIds = []
  form.enabled = true
  dialogVisible.value = true
}

function openEdit(row: DataRuleRow) {
  form.ruleId = row.ruleId
  form.ruleName = row.ruleName
  form.tableName = row.tableName
  form.fieldName = row.fieldName
  form.op = row.op
  form.valueType = row.valueType
  form.ruleValue = row.ruleValue ?? ''
  form.enabled = row.status === '0'
  // 回显已绑定角色（列表接口带 roleIds）。此前恒置空 → 编辑弹窗不显示现有绑定，
  // 管理员改动即触发后端 upsert 全量覆盖、静默清除未勾选的原绑定。
  form.roleIds = [...(row.roleIds ?? [])]
  dialogVisible.value = true
}

async function submitRule() {
  // b237（b140 项8 C2 同类）：占闸必须早于校验的 await。b234 把 validateForm 插在占闸之前后，
  // validateForm 是 async，两次快速点击会各自通过校验、各发一次 POST（同一规则落两份）。
  // 与本仓 flow/tenant/tenantNav 的既定范式一致：先同步占闸 + 防重入，校验/请求都在闸内，
  // 校验失败在 try 里 return、由 finally 释放（见 busyGateOrder.guard）。
  if (saving.value) return
  saving.value = true
  try {
    // b234：字段级校验先行——把后端 validate_dto 的判据前移到表单，
    // 用户当场看到哪一格错，而不是填满点保存才收到一条笼统 400。
    if (formRef.value?.validate && !(await validateForm(formRef.value))) return
    // b239：编辑走 PUT /system/dataRule/{id}，与后端权限键 `system:dataRule:edit` 同源。
    // 此前新增与编辑共用 POST（后端只认 `add`），"有 edit 无 add"的角色看得见编辑按钮、
    // 点了必 403（假入口）。路径 id 为准，body 里的 ruleId 仅作兼容保留。
    const isEdit = form.ruleId != null
    const payload = {
      ruleId: form.ruleId,
      ruleName: form.ruleName,
      tableName: form.tableName,
      fieldName: form.fieldName,
      op: form.op,
      valueType: form.valueType,
      // b560：规则值输入框仅在 fixed 时可见/必填（同 ruleValueRequired 判据）；
      // current_dept_children 的 in 列表由服务端部门子树动态求值，不手填规则值。
      // 从 fixed 切到非必填态时输入框隐藏，但 form 里可能还留着旧值——
      // 裸发 form.ruleValue 会把这段不可见的旧值写回库（编辑切回 fixed 时凭空冒出）。
      // 非必填态一律发 undefined（后端 Set(None) ⇒ NULL，清空语义），与可见性同源。
      ruleValue: ruleValueRequired(form.valueType) ? form.ruleValue || undefined : undefined,
      status: form.enabled ? '0' : '1',
      // b181：始终发完整选择集（含空数组）。后端 role_ids=Some([]) 会 delete_many 清空
      // 全部绑定，正是"取消全选"的预期；传 undefined → None → 跳过覆盖 → 旧绑定残留，
      // 用户以为已解绑实际未解绑。"空集"与"未提供"是两个事实，不得用 length 折叠。
      roleIds: form.roleIds
    }
    // b241：两条端点各写一次 `request({url: 字面量})`，不在单个 url/method 里放三元。
    // link-audit 只认字面量路径：三元形态把本页记成"url 表达式无法判定"的审计面破洞，
    // b239 新加的 PUT 端点也因此在链路面上隐身。分叉后两条端点都进面，行为完全等价。
    if (isEdit) {
      await request({ url: `/system/dataRule/${form.ruleId}`, method: 'put', data: payload })
    } else {
      await request({ url: '/system/dataRule', method: 'post', data: payload })
    }
    ElMessage.success(t('common.success'))
    dialogVisible.value = false
    load(page.value)
  } catch (e) {
    if (import.meta.env.DEV) console.error('[dataRule] submit failed:', e)
  } finally {
    saving.value = false
  }
}

// b565：删除动作与全站行内写动作同尺——同步互斥闸必须早于确认框的 await，
// 否则连点会弹两个确认框并发出两次 DELETE（第二次对已删行 404）。
// runningIds 同时驱动行内按钮 loading，提供在途反馈。
const { runningIds: deletingIds, guarded: guardRemoveRule } = useRowActionGuard<number>((id, e) => {
  if (import.meta.env.DEV) console.error('[dataRule] remove failed:', id, e)
})

async function removeRule(id: number) {
  // 取消不是错误：confirmAction 把 rejected 折叠成 false；
  // 接口失败由拦截器提示，页面保留现状。
  await guardRemoveRule(
    id,
    () => confirmAction(t('dataRule.ph.confirmRemove')),
    async () => {
      await request({ url: `/system/dataRule/${id}`, method: 'delete' })
      ElMessage.success(t('common.success'))
      await load(page.value)
    }
  )
}

onMounted(() => {
  load(1)
  loadRoles()
})
</script>

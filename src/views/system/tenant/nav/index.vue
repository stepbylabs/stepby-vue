<template>
  <div class="app-container">
    <el-card shadow="never">
      <template #header>
        <span>{{ t('tenantNav.myTitle') }}</span>
      </template>

      <el-alert :title="t('tenantNav.tip')" type="info" :closable="false" class="mb-2" />

      <!-- 平台操作者：自助页语义 = 管理某个租户的自建导航，必须先选租户（否则后端 400：
           "平台操作者必须显式指定 tenantId"，见 sys_tenant_nav_service::effective_write_tenant/options）。
           租户操作者不受影响（后端强制本租户）。 -->
      <el-form v-if="isPlatform" inline class="mb-2" @submit.prevent>
        <el-form-item :label="t('tenantNav.targetTenant')">
          <el-select
            :aria-label="t('tenantNav.targetTenant')"
            v-model="selectedTenantId"
            filterable
            :placeholder="t('tenantNav.targetTenantPlaceholder')"
            class="w-[280px]"
            @change="onTenantSwitch"
          >
            <el-option
              v-for="tnt in tenantOptions"
              :key="tnt.tenantId"
              :label="`${tnt.tenantName} (${tnt.tenantCode})`"
              :value="tnt.tenantId"
            />
          </el-select>
        </el-form-item>
      </el-form>
      <el-alert
        v-if="isPlatform && !selectedTenantId"
        :title="t('tenantNav.platformPickTenant')"
        type="warning"
        :closable="false"
        class="mb-2"
      />
      <el-alert v-if="blocked" :title="blockedTip" type="warning" :closable="false" class="mb-2" />
      <el-alert
        v-else-if="!canWrite"
        :title="t('tenantNav.readonlyTip')"
        type="warning"
        :closable="false"
        class="mb-2"
      />
      <!-- b140：取数失败是**第三种**状态（既不是"能力位关闭"，也不是"这个租户没有导航"），
           必须在界面上可见且可重试；否则一次网络抖动会被读成一条业务结论。 -->
      <el-alert v-if="loadFailed" type="error" :closable="false" show-icon class="mb-2" :title="t('common.loadFailed')">
        <el-button link type="primary" :loading="loading" @click="reloadAll">{{ t('common.retry') }}</el-button>
      </el-alert>
      <el-alert
        v-if="tenantOptionsFailed"
        type="error"
        :closable="false"
        show-icon
        class="mb-2"
        :title="t('tenantNav.tenantListFailed')"
      >
        <el-button link type="primary" :loading="tenantOptionsLoading" @click="loadTenantOptions">
          {{ t('common.retry') }}
        </el-button>
      </el-alert>

      <el-row v-if="canLoad" :gutter="10" class="mb8">
        <el-col :span="1.5">
          <el-button v-hasPermi="['system:tenantMenu:add']" type="primary" plain icon="Plus" @click="openAdd">
            {{ t('tenantNav.add') }}
          </el-button>
        </el-col>
        <el-col :span="1.5">
          <el-button icon="Refresh" :loading="loading" @click="reloadAll">{{ t('common.refresh') }}</el-button>
        </el-col>
      </el-row>

      <el-table v-if="canLoad" v-loading="loading" :data="rows" row-key="l3Id" border>
        <el-table-column :label="t('tenantNav.refMenu')" prop="refMenuName" min-width="220" show-overflow-tooltip>
          <template #default="{ row }">
            <span>{{ row.refMenuName || '-' }}</span>
            <el-tag size="small" class="ml-1" :type="row.refMenuType === 'M' ? 'warning' : 'success'">
              {{ row.refMenuType === 'M' ? t('tenantNav.typeDir') : t('tenantNav.typePage') }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column :label="t('tenantNav.parent')" min-width="160">
          <template #default="{ row }">{{ parentLabel(row.parentId) }}</template>
        </el-table-column>
        <el-table-column :label="t('tenantNav.perms')" prop="refMenuPerms" min-width="180" show-overflow-tooltip>
          <template #default="{ row }">{{ row.refMenuPerms || '-' }}</template>
        </el-table-column>
        <el-table-column :label="t('tenantNav.orderNum')" prop="orderNum" width="100" align="center" />
        <el-table-column :label="t('tenantNav.visible')" width="100" align="center">
          <template #default="{ row }">
            <el-tag size="small" :type="row.visible === '1' ? 'info' : 'success'">
              {{ row.visible === '1' ? t('tenantNav.hide') : t('tenantNav.show') }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column :label="t('tenantNav.status')" width="100" align="center">
          <template #default="{ row }">
            <!-- b440：`sys_tenant_menu.status` 与 `sys_menu.status` 同为 0 正常 / 1 停用
                 （后端 `sys_tenant_nav_service::STATUS_DISABLED = "1"`），归
                 `sys_normal_disable` 字典。此前手写二元分支，与全站其它列表两套判据。
                 b445：色档同样走字典的 elTagType。注意这里原来把判据写成
                 `=== '1' ? danger : success`（反着写），字典驱动后不再有"方向"可写反。 -->
            <el-tag size="small" :type="selectDictTagType(sys_normal_disable, row.status)">
              {{ selectDictLabel(sys_normal_disable, row.status) || '-' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column :label="t('common.column.operation')" width="180" align="center" fixed="right">
          <template #default="{ row }">
            <el-button
              v-hasPermi="['system:tenantMenu:edit']"
              link
              type="primary"
              icon="Edit"
              @click="openEdit(row as SysTenantMenuVo)"
            >
              {{ t('common.edit') }}
            </el-button>
            <el-button
              v-hasPermi="['system:tenantMenu:remove']"
              link
              type="danger"
              icon="Delete"
              :loading="deletingIds.includes(row.l3Id)"
              @click="handleDelete(row as SysTenantMenuVo)"
            >
              {{ t('common.delete') }}
            </el-button>
          </template>
        </el-table-column>
      </el-table>
      <el-empty
        v-if="canLoad && !loading && !blocked && !loadFailed && rows.length === 0"
        :description="t('tenantNav.empty')"
      />
    </el-card>

    <el-dialog
      :close-on-click-modal="false"
      v-model="dialogVisible"
      :title="isEdit ? t('tenantNav.editTitle') : t('tenantNav.addTitle')"
      width="min(90%, 620px)"
      append-to-body
      destroy-on-close
      :before-close="beforeFormClose"
    >
      <el-form ref="formRef" :model="form" :rules="rules" label-width="110px" @submit.prevent>
        <el-form-item :label="t('tenantNav.refMenu')" prop="refMenuId">
          <el-select
            :aria-label="t('tenantNav.refMenu')"
            v-model="form.refMenuId"
            :disabled="isEdit"
            filterable
            class="w-full"
            :placeholder="t('tenantNav.refMenuPlaceholder')"
          >
            <el-option
              v-for="opt in menuOptions"
              :key="opt.menuId"
              :value="opt.menuId"
              :label="opt.menuName"
              :disabled="opt.selected"
            >
              <span>{{ opt.menuName }}</span>
              <span class="ml-1 text-xs text-text-placeholder">
                {{ opt.menuType === 'M' ? t('tenantNav.typeDir') : t('tenantNav.typePage') }}
              </span>
              <span v-if="opt.selected" class="ml-1 text-xs">({{ t('tenantNav.selected') }})</span>
            </el-option>
          </el-select>
          <div class="text-xs text-text-placeholder">{{ t('tenantNav.refMenuTip') }}</div>
        </el-form-item>
        <el-form-item :label="t('tenantNav.parent')" prop="parentId">
          <el-select :aria-label="t('tenantNav.parent')" v-model="form.parentId" class="w-full">
            <el-option :value="0" :label="t('tenantNav.parentTop')" />
            <el-option v-for="row in parentCandidates" :key="row.l3Id" :value="row.l3Id" :label="row.refMenuName" />
          </el-select>
        </el-form-item>
        <el-form-item :label="t('tenantNav.orderNum')" prop="orderNum">
          <!-- b374：排序号与全仓口径一致（后端服务层校验 0..=999）；经 v-model 绑定，
               让 sortOrderInput 守卫扫得到（:model-value 是它的采集面盲区） -->
          <el-input-number v-model="form.orderNum" :min="0" :max="999" controls-position="right" />
          <span class="ml-2 text-xs text-text-placeholder">{{ t('tenantNav.orderNumTip') }}</span>
        </el-form-item>
        <el-form-item :label="t('tenantNav.visible')" prop="visible">
          <el-radio-group :model-value="form.visible" @update:model-value="setVisible">
            <el-radio value="0">{{ t('tenantNav.show') }}</el-radio>
            <el-radio value="1">{{ t('tenantNav.hide') }}</el-radio>
          </el-radio-group>
        </el-form-item>
        <el-form-item v-if="isEdit" :label="t('tenantNav.status')" prop="status">
          <el-radio-group :model-value="form.status" @update:model-value="setStatus">
            <el-radio value="0">{{ t('tenantNav.statusNormal') }}</el-radio>
            <el-radio value="1">{{ t('tenantNav.statusDisabled') }}</el-radio>
          </el-radio-group>
          <div class="text-xs text-text-placeholder">{{ t('tenantNav.statusDisabledTip') }}</div>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button type="primary" :loading="saving" @click="submitForm">
          {{ t('common.save') }}
        </el-button>
        <el-button @click="cancelForm">{{ t('common.cancel') }}</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { listTenantNav, tenantNavOptions, addTenantNav, updateTenantNav, delTenantNav } from '@/api/system/tenantNav'
import { listTenant } from '@/api/system/tenant'
import type { SysTenantMenuVo, TenantNavMenuOptionVo } from '@/api/system/tenantNav'
import type { TenantVo } from '@/api/system/tenant'
import { computed } from 'vue'
import type { ComponentInternalInstance } from 'vue'
import { checkPermi } from '@/utils/permission'
import { confirmAction } from '@/utils/confirm'
import { useRowActionGuard } from '@/composables/useRowActionGuard'
import { useDialogDirtyGuard } from '@/composables/useDialogDirtyGuard'
import { createLatestGuard } from '@/composables/latestRequest'
import { validateForm } from '@/utils/formValidate'
import { httpStatusOf } from '@/utils/requestError'
import useUserStore from '@/store/modules/user'
import { writeReactiveField } from '@/utils/epModel'
import { isPlatformTenant } from '@/constants/identity'
import { useDict } from '@/utils/dict'
import { selectDictLabel, selectDictTagType } from '@/utils/stepby'

/**
 * 租户自建导航 L3 页面（批次 3 / MT-1）
 *
 * 语义：只调整「已授权菜单」的父级 / 排序 / 显隐——不新增页面、不新增权限码。
 * 准入由后端能力位 `nav.l3` 决定（off ⇒ 403；view_only ⇒ 只读；full ⇒ 可写），
 * 本页仅按 perms 控制按钮可见性，并在无 list 权限 / 403 时给出提示。
 *
 * 平台操作者（tid=0）：后端要求平台显式指定 tenantId（list/options 查询与
 * add 写入均校验，缺省 400），故页面提供租户选择器，选中后以平台身份代管
 * 该租户的自建导航；未选租户时不发请求，避免"打开页面即弹警告"。
 */
const { t } = useI18n()
// b440：状态列与全站其它列表同尺——统一取 `sys_normal_disable` 字典
const { sys_normal_disable } = useDict('sys_normal_disable')
const { proxy } = getCurrentInstance() as ComponentInternalInstance
const userStore = useUserStore()
/** 页面查看权限（无此权限 ⇒ 多半是能力位未开启或角色未授权，展示提示而非空表） */
// b216：权限判定用惰性 computed，与全仓同判据口径一致（权限运行时刷新时按钮态可重算）
const hasNavPermi = computed(() => checkPermi(['system:tenantMenu:list']))
/** 写权限（用于「只读档」提示） */
const canWrite = computed(() => checkPermi(['system:tenantMenu:add']))

/** 平台操作者（tid=0）：自助页必须先选目标租户 */
// b274（V'-1）：哨兵判断统一走 constants/identity（此前 6 处两种写法）
const isPlatform = isPlatformTenant(userStore.tenantId)

const loading = ref(false)
const saving = ref(false)
const { runningIds: deletingIds, guarded: guardDelete } = useRowActionGuard<number>()
const rows = ref<SysTenantMenuVo[]>([])
const menuOptions = ref<TenantNavMenuOptionVo[]>([])
const blocked = ref(false)
/** 取数失败（区别于"能力位被关闭"）：驱动可重试的错误条，并拦住写入口 */
const loadFailed = ref(false)
/** 平台侧租户下拉是否没读到：没读到 ⇒ 不能确定当前可代管哪个租户 */
const tenantOptionsFailed = ref(false)
/** 租户候选读取单飞闸 + 票据：连点重试只留最新一轮，旧失败不得盖章挡住写入口 */
const tenantOptionsGuard = createLatestGuard()
const tenantOptionsLoading = ref(false)
const blockedTip = ref('')
const tenantOptions = ref<TenantVo[]>([])
const selectedTenantId = ref<number | undefined>(undefined)

/** 平台未选租户 ⇒ 不发任何请求（防 400 警告）；租户操作者恒可加载 */
const canLoad = computed(() => (isPlatform ? selectedTenantId.value != null : true))
/** 实际传给后端的 tenantId：平台 = 选中的租户；租户操作者 = 不传（后端强制本租户） */
const targetTenantId = computed(() => (isPlatform ? selectedTenantId.value : undefined))

const dialogVisible = ref(false)
const isEdit = ref(false)
const formRef = ref()
const form = reactive({
  l3Id: 0,
  refMenuId: undefined as number | undefined,
  parentId: 0,
  // el-input-number 清空会回写 undefined ⇒ 提交前 `?? 0` 归一（与旧 `:model-value` 写法等价）
  orderNum: 0 as number | undefined,
  visible: '0' as '0' | '1',
  status: '0' as '0' | '1'
})
// EP radio-group 写回是宽联合，本页两字段都是 '0'/'1'：越界值丢弃
const setVisible = writeReactiveField(form, 'visible', (v): v is '0' | '1' => v === '0' || v === '1')
const setStatus = writeReactiveField(form, 'status', (v): v is '0' | '1' => v === '0' || v === '1')

const rules = {
  refMenuId: [{ required: true, message: () => t('common.inputText'), trigger: 'change' }]
}

/** 可选父级：编辑时必须排除**自身及其整棵子树**（否则可以把节点挂到自己的子孙下成环）。
 *
 * b474：原实现只排除 `r.l3Id !== form.l3Id`——自身被排除了，但**后代没有**。
 * 编辑时把某节点挂到它自己的子孙下会形成父子环；树的 `parentLabel` 递归或后端层级
 * 校验任一缺失就会产生不可见的悬挂节点或 500。
 * 后代判定：从每行向上走 `parentId` 链，若能走到当前编辑节点即为其子孙。
 */
const parentCandidates = computed(() => {
  if (!isEdit.value) return rows.value
  const byId = new Map<number, SysTenantMenuVo>()
  for (const r of rows.value) byId.set(r.l3Id, r)
  // 自当前节点出发收集整棵子树（含自身），一次遍历即可
  const blocked = new Set<number>([form.l3Id])
  let changed = true
  while (changed) {
    changed = false
    for (const r of rows.value) {
      if (!blocked.has(r.l3Id) && r.parentId && blocked.has(r.parentId)) {
        blocked.add(r.l3Id)
        changed = true
      }
    }
  }
  return rows.value.filter((r: SysTenantMenuVo) => !blocked.has(r.l3Id))
})

/** 父级展示：0 = 顶层；其余显示父行的引用菜单名（缺失时回退为 #id） */
function parentLabel(parentId: number): string {
  if (!parentId) return t('tenantNav.parentTop')
  const parent = rows.value.find((r: SysTenantMenuVo) => r.l3Id === parentId)
  return parent?.refMenuName || `#${parentId}`
}

/** 取数守卫（b198）：平台代管下拉切换目标租户时，身份变了必须作废在飞请求。
 *  loadAll 同时被 @change / 重试 / 刷新 / 保存后回调触发；慢网下先发的 A 租户响应后到
 *  会覆盖表格，而下拉已是 B，用户点 A 行编辑却以 B 身份提交 A 的主键 ⇒ 跨租户写错对象。
 *  begin() 放在最前（含早退之前）：清空选择(canLoad=false)时也要作废在飞请求。 */
const loadGuard = createLatestGuard()

/**
 * 切换目标租户（平台侧下拉 @change，b474）。
 *
 * 此前直接 `loadAll()`：新请求在途的整段窗口里表格仍渲染**旧租户的行**，行内
 * 「编辑/删除」照常可点——提交会以新租户身份写旧租户的主键（loadGuard 只能挡
 * "旧响应覆盖新数据"，挡不住"新身份提交旧数据"）。切租户是身份切换事件：
 * 先清空旧租户的行与错误态（表格回到"加载中"的空表），再发新请求。
 */
async function onTenantSwitch(): Promise<void> {
  rows.value = []
  menuOptions.value = []
  loadFailed.value = false
  blocked.value = false
  await loadAll()
}

async function loadAll() {
  const ticket = loadGuard.begin()
  if (!hasNavPermi.value) {
    blocked.value = true
    blockedTip.value = t('tenantNav.disabledTip')
    return
  }
  if (!canLoad.value) return
  loading.value = true
  try {
    const [listRes, optRes] = await Promise.all([
      listTenantNav(targetTenantId.value),
      tenantNavOptions(targetTenantId.value)
    ])
    if (!loadGuard.isCurrent(ticket)) return
    rows.value = listRes.data ?? []
    menuOptions.value = optRes.data ?? []
    blocked.value = false
    loadFailed.value = false
  } catch (e) {
    if (!loadGuard.isCurrent(ticket)) return
    // b140：这里此前把**任何**失败都折算成"能力位未开启"。403 才是被管理性关闭；
    // 网络抖动、5xx、后端 bug 一律显示"请联系平台管理员开启"，等于界面在撒谎——
    // 用户会去提工单要求开启一个本来已经开启的功能（AGENTS 前言 ⑨：错误提示会被
    // 当成行动指令；㊷①：失败、没有、被关闭是三种界面，不是两种文案）。
    if (httpStatusOf(e) === 403) {
      blocked.value = true
      blockedTip.value = t('tenantNav.disabledTip')
      loadFailed.value = false
    } else {
      blocked.value = false
      loadFailed.value = true
    }
  } finally {
    if (loadGuard.isCurrent(ticket)) loading.value = false
  }
}

/** 用户触发的整页重试/刷新：在途时同步忽略连点；切租户仍直接调 loadAll 以作废旧租户请求 */
async function reloadAll(): Promise<void> {
  if (loading.value) return
  await loadAll()
}

/** 平台操作者：拉取租户下拉（自助页 = 平台代管某租户的入口） */
async function loadTenantOptions() {
  if (!isPlatform) return
  if (tenantOptionsLoading.value) return
  const ticket = tenantOptionsGuard.begin()
  tenantOptionsLoading.value = true
  try {
    const res = await listTenant()
    if (!tenantOptionsGuard.isCurrent(ticket)) return
    tenantOptions.value = res.data ?? []
    tenantOptionsFailed.value = false
  } catch {
    if (!tenantOptionsGuard.isCurrent(ticket)) return
    // b140：读失败不得静默清成空列表——"没有租户"与"没读到"必须可区分（b133 同族），
    // 且未就绪时不得让人往下走（下面的 submitForm 有对应闸）。
    tenantOptionsFailed.value = true
  } finally {
    if (tenantOptionsGuard.isCurrent(ticket)) tenantOptionsLoading.value = false
  }
}

function resetForm() {
  Object.assign(form, {
    l3Id: 0,
    refMenuId: undefined,
    parentId: 0,
    orderNum: 0,
    visible: '0',
    status: '0'
  })
}

const { beforeClose: beforeFormClose, cancel: cancelForm, markSaved } = useDialogDirtyGuard(dialogVisible, form)

function openAdd() {
  isEdit.value = false
  resetForm()
  dialogVisible.value = true
}

function openEdit(row: SysTenantMenuVo) {
  isEdit.value = true
  Object.assign(form, {
    l3Id: row.l3Id,
    refMenuId: row.refMenuId,
    parentId: row.parentId ?? 0,
    orderNum: row.orderNum ?? 0,
    visible: row.visible === '1' ? '1' : '0',
    status: row.status === '1' ? '1' : '0'
  })
  dialogVisible.value = true
}

async function submitForm() {
  // b140（项8 C2）：**占闸必须是函数体第一件事**。原先 `await validateForm()` 排在置位之前，
  // 两次连点各自等校验、各自通过、各自提交一次——按钮的 `:loading` 挡不住，
  // 因为第一次点击时 `saving` 还是 false（与 `useRowActionGuard` 用同步 Set 的理由同源）。
  if (saving.value) return
  saving.value = true
  try {
    // b140 规则①（AGENTS ㉟/b133）：**没读到就不许写**。按钮 disabled 只是 UI 约定，
    // 函数才是安全边界——失败时菜单树是空的，提交上去的 parentId/ refMenuId 来自
    // 上一次（甚至上上次）成功的数据，界面上的"看起来正常"掩盖了一次脏写。
    if (loadFailed.value || tenantOptionsFailed.value) {
      proxy?.$modal.msgWarning(t('common.loadFailed'))
      return
    }
    if (!(await validateForm(formRef.value))) return
    // 清空输入时 el-input-number 回写 null ⇒ 归一 0（与换 v-model 前的 `?? 0` 行为一致）
    const orderNum = form.orderNum ?? 0
    if (isEdit.value) {
      await updateTenantNav({
        l3Id: form.l3Id,
        parentId: form.parentId,
        orderNum,
        visible: form.visible,
        status: form.status
      })
    } else {
      await addTenantNav({
        tenantId: targetTenantId.value,
        refMenuId: form.refMenuId as number,
        parentId: form.parentId,
        orderNum,
        visible: form.visible
      })
    }
    proxy?.$modal.msgSuccess(t('common.success'))
    markSaved()
    dialogVisible.value = false
    await loadAll()
  } catch (e) {
    // 提示由请求拦截器统一给（b125 ⑤：同一次失败只许一条），这里只负责**不让拒绝逸出**——
    // 此前没有 catch，接口失败会经 Vue 的错误处理链走到 ErrorBoundary 并把整张表单卸载
    // （用户视角：点了确定，表单没了，什么都没保存；b107 同一形状）。
    if (import.meta.env.DEV) console.error('[tenantNav] submit failed:', e)
  } finally {
    saving.value = false
  }
}

async function handleDelete(row: SysTenantMenuVo) {
  await guardDelete(
    row.l3Id,
    () => confirmAction(t('tenantNav.deleteConfirm', { name: row.refMenuName })),
    async () => {
      try {
        await delTenantNav(row.l3Id)
        proxy?.$modal.msgSuccess(t('common.success'))
        await loadAll()
      } catch (e) {
        // 拦截器已提示；阻止拒绝逸出
        if (import.meta.env.DEV) console.error('[tenantNav] delete:', e)
      }
    }
  )
}

onMounted(() => {
  loadTenantOptions()
  loadAll()
})
</script>

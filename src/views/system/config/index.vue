<template>
  <div class="app-container">
    <el-alert type="info" :closable="false" show-icon class="mb-2" :title="t('config.configTomlTip')" />
    <Transition name="expand-fade">
      <el-form :model="queryParams" ref="queryRef" :inline="true" v-show="showSearch" label-width="68px">
        <el-form-item :label="t('config.search.configName')" prop="configName">
          <el-input
            v-model="queryParams.configName"
            :placeholder="t('config.search.phConfigName')"
            :maxlength="100"
            clearable
            class="w-[240px]"
            @keyup.enter="handleQuery"
            :aria-label="t('config.search.phConfigName')"
          />
        </el-form-item>
        <el-form-item :label="t('config.search.configKey')" prop="configKey">
          <el-input
            v-model="queryParams.configKey"
            :placeholder="t('config.search.phConfigKey')"
            clearable
            class="w-[240px]"
            @keyup.enter="handleQuery"
            :aria-label="t('config.search.phConfigKey')"
          />
        </el-form-item>
        <el-form-item :label="t('config.search.configType')" prop="configType">
          <el-select
            :aria-label="t('config.search.configType')"
            v-model="queryParams.configType"
            :placeholder="t('config.search.phConfigType')"
            clearable
            class="w-[240px]"
          >
            <el-option v-for="dict in sys_yes_no" :key="dict.value" :label="dict.label" :value="dict.value" />
          </el-select>
        </el-form-item>
        <el-form-item :label="t('config.search.createTime')" class="w-[308px]">
          <el-date-picker
            v-model="dateRange"
            value-format="YYYY-MM-DD"
            type="daterange"
            range-separator="-"
            :start-placeholder="t('common.form.startDate')"
            :end-placeholder="t('common.form.endDate')"
            :aria-label="t('common.form.startDate')"
          ></el-date-picker>
        </el-form-item>
        <el-form-item>
          <el-button type="primary" icon="Search" @click="handleQuery">{{ t('common.search') }}</el-button>
          <el-button icon="Refresh" @click="resetQuery">{{ t('common.reset') }}</el-button>
        </el-form-item>
      </el-form>
    </Transition>

    <el-row :gutter="10" class="mb8">
      <el-col :span="1.5">
        <el-button type="primary" plain icon="Plus" @click="handleAdd" v-hasPermi="['system:config:add']">
          {{ t('common.add') }}
        </el-button>
      </el-col>
      <el-col :span="1.5">
        <el-button
          type="success"
          plain
          icon="Edit"
          :disabled="single"
          @click="handleUpdate"
          v-hasPermi="['system:config:edit']"
        >
          {{ t('common.edit') }}
        </el-button>
      </el-col>
      <el-col :span="1.5">
        <el-button
          type="danger"
          plain
          icon="Delete"
          :disabled="multiple"
          @click="handleDelete"
          v-hasPermi="['system:config:remove']"
        >
          {{ t('common.delete') }}
        </el-button>
      </el-col>
      <el-col :span="1.5">
        <el-button type="warning" plain icon="Download" @click="handleExport()" v-hasPermi="['system:config:export']">
          {{ t('common.export') }}
        </el-button>
      </el-col>
      <!-- b639：参数配置异步导入（覆盖更新需 system:config:edit，弹窗按 canEditValue 禁用该选项） -->
      <el-col :span="1.5">
        <el-button
          type="primary"
          plain
          icon="UploadFilled"
          @click="handleAsyncImport"
          v-hasPermi="['system:config:add']"
        >
          {{ t('common.asyncImport') }}
        </el-button>
      </el-col>
      <el-col :span="1.5">
        <el-button
          type="danger"
          plain
          icon="Refresh"
          :loading="refreshCacheLoadingIds.includes('refresh-cache')"
          @click="handleRefreshCache"
          v-hasPermi="['system:config:remove']"
        >
          {{ t('common.refresh') }}
        </el-button>
      </el-col>
      <right-toolbar v-model:showSearch="showSearch" @queryTable="getList"></right-toolbar>
    </el-row>

    <SkeletonTable v-if="loading" :columns="6" :rows="8" />
    <el-table
      v-else
      :data="dataList"
      :row-key="(row: SysConfig) => String(row.configId)"
      @selection-change="handleSelectionChange"
      @sort-change="handleSortChange"
      :default-sort="sortArrow"
    >
      <el-table-column type="selection" width="55" align="center" />
      <el-table-column
        :label="t('config.column.id')"
        align="center"
        prop="configId"
        width="80"
        sortable="custom"
        :sort-orders="['descending', 'ascending']"
      />
      <el-table-column
        :label="t('config.column.configName')"
        align="center"
        prop="configName"
        min-width="150"
        show-overflow-tooltip
        sortable="custom"
        :sort-orders="['descending', 'ascending']"
      />
      <el-table-column
        :label="t('config.column.configKey')"
        align="center"
        prop="configKey"
        min-width="180"
        show-overflow-tooltip
        sortable="custom"
        :sort-orders="['descending', 'ascending']"
      />
      <el-table-column :label="t('config.column.configValue')" align="center" prop="configValue" min-width="180">
        <template #default="scope">
          <EditableCell
            v-if="canEditValue"
            :model-value="scope.row.configValue"
            :maxlength="FIELD_LIMITS.configValue.max"
            :validate="validateConfigValue"
            @commit="(nv, ov) => onConfigValueCommit(scope.row, nv, ov)"
          />
          <span v-else class="block truncate">{{ scope.row.configValue }}</span>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('config.column.configType')"
        align="center"
        prop="configType"
        width="90"
        sortable="custom"
        :sort-orders="['descending', 'ascending']"
      >
        <template #default="scope">
          <dict-tag :options="sys_yes_no" :value="scope.row.configType" />
        </template>
      </el-table-column>
      <!-- E-04：多租户参数治理列（§27.8）——scope/tenant_editable/visible_to_tenant 只读展示，编辑防误改由后端 Locked 守卫兜底 -->
      <el-table-column :label="t('config.column.governance')" align="center" width="150">
        <template #default="scope">
          <el-tooltip :disabled="!isGovernanceRestricted(scope.row)" placement="top">
            <template #content>{{ t('config.column.governanceTip') }}</template>
            <span class="inline-flex items-center gap-1">
              <el-tag size="small" :type="scope.row.scope === 'platform_only' ? 'danger' : 'info'">
                {{ scope.row.scope || 'global' }}
              </el-tag>
              <el-tag v-if="scope.row.visibleToTenant === '0'" size="small" type="warning">
                {{ t('config.column.hiddenToTenant') }}
              </el-tag>
            </span>
          </el-tooltip>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('config.column.remark')"
        align="center"
        prop="remark"
        min-width="200"
        show-overflow-tooltip
      />
      <el-table-column
        :label="t('config.column.createTime')"
        align="center"
        prop="createTime"
        width="180"
        sortable="custom"
        :sort-orders="['descending', 'ascending']"
      >
        <template #default="scope">
          <span>{{ parseTime(scope.row.createTime) }}</span>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('common.column.operation')"
        align="center"
        width="150"
        class-name="small-padding fixed-width"
        fixed="right"
      >
        <template #default="scope">
          <el-button
            link
            type="primary"
            icon="Edit"
            @click="handleUpdate(scope.row)"
            v-hasPermi="['system:config:edit']"
          >
            {{ t('common.edit') }}
          </el-button>
          <el-button
            link
            type="primary"
            icon="Delete"
            @click="handleDelete(scope.row)"
            v-hasPermi="['system:config:remove']"
          >
            {{ t('common.delete') }}
          </el-button>
        </template>
      </el-table-column>
      <template #empty>
        <list-empty :load-error="loadError" @retry="retryLoad" />
      </template>
    </el-table>

    <pagination
      v-show="total > 0"
      :total="total"
      v-model:page="queryParams.pageNum"
      v-model:limit="queryParams.pageSize"
      @pagination="getList"
    />

    <!-- 添加或修改参数配置对话框（before-close：未保存离开确认，UX-5） -->
    <el-dialog
      :title="title"
      v-model="open"
      width="min(90%, 500px)"
      append-to-body
      destroy-on-close
      :before-close="beforeDialogClose"
      :close-on-click-modal="false"
    >
      <el-form ref="configRef" :model="form" :rules="rules" label-width="80px">
        <el-form-item :label="t('config.form.configName')" prop="configName">
          <!-- b284：后端 garde 上限 100，前端此前无 maxlength ⇒ 输入 101 字符提交必 400
               且错误不点名字段；这里在输入阶段就封顶（与 configValue 的 500 同口径） -->
          <el-input
            v-model.trim="form.configName"
            :maxlength="100"
            show-word-limit
            :placeholder="t('config.search.phConfigName')"
            :aria-label="t('config.search.phConfigName')"
          />
        </el-form-item>
        <el-form-item :label="t('config.form.configKey')" prop="configKey">
          <el-input
            v-model.trim="form.configKey"
            :maxlength="100"
            show-word-limit
            :placeholder="t('config.search.phConfigKey')"
            :aria-label="t('config.search.phConfigKey')"
          />
        </el-form-item>
        <el-form-item :label="t('config.form.configValue')" prop="configValue">
          <el-input
            v-model="form.configValue"
            type="textarea"
            :placeholder="t('common.form.inputPlaceholder')"
            :maxlength="FIELD_LIMITS.configValue.max"
            show-word-limit
            :aria-label="t('config.form.configValue')"
          />
        </el-form-item>
        <el-form-item :label="t('config.form.configType')" prop="configType">
          <el-radio-group :model-value="form.configType" @update:model-value="setConfigType">
            <el-radio v-for="dict in sys_yes_no" :key="dict.value" :value="dict.value">{{ dict.label }}</el-radio>
          </el-radio-group>
        </el-form-item>
        <el-form-item :label="t('config.form.remark')" prop="remark">
          <el-input
            v-model="form.remark"
            type="textarea"
            :placeholder="t('common.form.inputPlaceholder')"
            :maxlength="500"
            show-word-limit
            :aria-label="t('config.form.remark')"
          />
        </el-form-item>
        <!-- E-04 参数治理（仅平台管理员）：scope/editable/visible 三列编辑；
             Locked 键控件禁用（后端 resolve_governance fail-closed 兜底） -->
        <template v-if="isPlatform">
          <el-divider content-position="left">{{ t('config.governance.section') }}</el-divider>
          <el-form-item :label="t('config.governance.scope')" prop="scope">
            <el-select
              v-model="form.scope"
              :disabled="isLockedKey"
              :placeholder="t('config.governance.scopePlaceholder')"
              class="w-full"
              @change="onScopeChange"
              :aria-label="t('config.governance.scopePlaceholder')"
            >
              <el-option value="platform_only" :label="t('config.governance.scopePlatformOnly')" />
              <el-option value="platform_default" :label="t('config.governance.scopePlatformDefault')" />
              <el-option value="tenant_private" :label="t('config.governance.scopeTenantPrivate')" />
            </el-select>
          </el-form-item>
          <el-form-item :label="t('config.governance.tenantEditable')">
            <el-switch
              :model-value="tenantEditableOn"
              @update:model-value="setTenantEditableOn"
              :disabled="isLockedKey || form.scope === 'platform_only'"
              active-value="1"
              inactive-value="0"
            />
            <span class="ml-2 text-xs text-[var(--el-text-color-secondary)]">
              {{ t('config.governance.tenantEditableTip') }}
            </span>
          </el-form-item>
          <el-form-item :label="t('config.governance.visibleToTenant')">
            <el-switch
              :model-value="visibleToTenantOn"
              @update:model-value="setVisibleToTenantOn"
              :disabled="isLockedKey || form.scope === 'platform_only'"
              active-value="1"
              inactive-value="0"
            />
            <span class="ml-2 text-xs text-[var(--el-text-color-secondary)]">
              {{ t('config.governance.visibleToTenantTip') }}
            </span>
          </el-form-item>
          <el-alert
            v-if="isLockedKey"
            :title="t('config.governance.lockedTip')"
            type="warning"
            :closable="false"
            show-icon
            class="mb-2"
          />
          <!-- 清单没读到时不得沉默：沉默 = 屏上"这个键可编辑"这句话没有判据支撑（b146） -->
          <el-alert
            v-else-if="isLockedListUnknown"
            :title="t('config.governance.lockedListUnknown')"
            type="warning"
            :closable="false"
            show-icon
            class="mb-2"
          >
            <el-button link type="primary" :disabled="lockedListState === 'loading'" @click="loadLockedKeys">
              {{ t('common.retry') }}
            </el-button>
          </el-alert>
        </template>
      </el-form>
      <template #footer>
        <div class="dialog-footer">
          <el-button type="primary" :loading="submitLoading" @click="submitFormGuarded">
            {{ t('common.confirm') }}
          </el-button>
          <el-button @click="cancel">{{ t('common.cancel') }}</el-button>
        </div>
      </template>
    </el-dialog>

    <!-- b639：参数配置异步导入对话框（无编辑权限时禁止覆盖更新，只能新增） -->
    <async-import-dialog
      ref="asyncImportDialogRef"
      module="config"
      template-file-name="config_import_template"
      :allow-update="canEditValue"
    />
  </div>
</template>

<script setup lang="ts" name="Config">
import type { FormInstance } from 'element-plus'
import type { SysConfig, ConfigQueryParams } from '@/types/api/system/config'
import {
  listConfig,
  getConfig,
  delConfig,
  addConfig,
  updateConfig,
  refreshCache,
  invalidateConfigCache
} from '@/api/system/config'
import { useCrudTable } from '@/composables/useCrudTable'
import { useSortArrow } from '@/composables/useSortArrow'
import { useMobileFilter } from '@/composables/useMobileFilter'
import { useRowActionGuard } from '@/composables/useRowActionGuard'
import { createLatestGuard } from '@/composables/latestRequest'
import { addDateRange } from '@/utils/stepby'
import { checkPermi } from '@/utils/permission'
import { writeRefField, writeWithin } from '@/utils/epModel'
import modal from '@/plugins/modal'
import request from '@/utils/request'
import useUserStore from '@/store/modules/user'
import { isPlatformTenant } from '@/constants/identity'
import SkeletonTable from '@/components/SkeletonTable/index.vue'
import EditableCell from '@/components/EditableCell/index.vue'
import AsyncImportDialog from '@/components/AsyncImportDialog/index.vue'
// b429：参数值上限走 FIELD_LIMITS 单一事实源（与后端 garde `max = 255`、列宽 255 同源）
import { FIELD_LIMITS } from '@/utils/fieldLimits'

const userStore = useUserStore()
/** E-04 参数治理：治理编辑仅平台管理员（租户写治理字段被后端强制 tenant_private） */
// b274（V'-1）：哨兵判断统一走 constants/identity（此前 6 处两种写法）
const isPlatform = computed(() => isPlatformTenant(userStore.tenantId))

/** 平台锁定键清单（governance-locked 端点；Locked 键治理控件禁用，后端 resolve_governance fail-closed 兜底） */
const lockedKeys = ref<Set<string>>(new Set())
/**
 * 清单的可得性三态（b146）。
 *
 * 改造前是 `.catch(() => {})` ⇒ `lockedKeys` 恒空 ⇒ `isLockedKey` 把"没查到清单"读成
 * "这个键没被锁"，一次网络抖动之后平台专属键的治理控件**呈现成可编辑**（AGENTS 65：
 * 读失败 ≠ 空数据；禁用态静默消失与"读失败却声称已清空"是同一族）。
 *
 * 故障时不把控件全部禁用——那是把一种误导换成另一种（管理员会被锁在**所有**参数之外，
 * 而注册表里真正锁定的只有那几条）。取"如实说不知道 + 重试入口"，实际写入仍由后端
 * `resolve_governance` fail-closed 拒绝并按 C.8 契约回显具体理由。
 */
const lockedListState = ref<'ready' | 'loading' | 'failed'>('ready')
/** 治理锁定清单读取票据：连点重试/旧请求迟到只让最新一轮落状态 */
const lockedKeysGuard = createLatestGuard()
const isLockedListUnknown = computed(() => lockedListState.value === 'failed' && !!form.value.configKey)

/** 只有平台管理员渲染这一段治理控件，因此也只有他需要这份清单 */
async function loadLockedKeys(): Promise<void> {
  if (!isPlatform.value) return
  if (lockedListState.value === 'loading') return
  const ticket = lockedKeysGuard.begin()
  lockedListState.value = 'loading'
  try {
    const res = await request({ url: '/system/config/governance-locked', method: 'get' })
    if (!lockedKeysGuard.isCurrent(ticket)) return
    const keys = ((res as { data?: string[] }).data ?? (res as unknown as string[])) || []
    lockedKeys.value = new Set(keys)
    lockedListState.value = 'ready'
  } catch (error) {
    if (!lockedKeysGuard.isCurrent(ticket)) return
    // 清空是允许的，但必须同时标记"未就绪"（AGENTS 65 ②）
    lockedKeys.value = new Set()
    lockedListState.value = 'failed'
    if (import.meta.env.DEV) console.error('[config] 治理锁定清单读取失败:', error)
  }
}

onMounted(() => {
  void loadLockedKeys()
})
const isLockedKey = computed(() => !!form.value.configKey && lockedKeys.value.has(form.value.configKey))

const configRefRef = useTemplateRef<FormInstance>('configRef')
const queryRefRef = useTemplateRef<FormInstance>('queryRef')
const { t } = useI18n()
const { sys_yes_no } = useDict('sys_yes_no')

const dateRange = ref<string[]>([])

const data = reactive({
  form: {} as SysConfig,
  queryParams: {
    pageNum: 1,
    pageSize: 10,
    configName: undefined,
    configKey: undefined,
    configType: undefined,
    orderByColumn: undefined,
    isAsc: undefined
  } as ConfigQueryParams,
  rules: {
    configName: [{ required: true, message: () => t('config.validate.configNameRequired'), trigger: 'blur' }],
    configKey: [{ required: true, message: () => t('config.validate.configKeyRequired'), trigger: 'blur' }],
    configValue: [{ required: true, message: () => t('config.validate.configValueRequired'), trigger: 'blur' }]
  }
})

const { queryParams, form, rules } = toRefs(data)

const {
  dataList,
  open,
  loading,
  submitLoading,
  showSearch,
  single,
  multiple,
  total,
  title,
  beforeDialogClose,
  getList,
  loadError,
  retryLoad,
  cancel,
  handleQuery,
  resetQuery,
  handleSortChange,
  handleSelectionChange,
  handleAdd,
  handleUpdate,
  submitForm,
  handleDelete,
  handleExport
} = useCrudTable<SysConfig, ConfigQueryParams>({
  listApi: (params) =>
    listConfig(addDateRange(params as Record<string, unknown>, dateRange.value) as ConfigQueryParams),
  getApi: getConfig,
  addApi: addConfig,
  updateApi: updateConfig,
  deleteApi: delConfig,
  idField: 'configId',
  exportUrl: '/system/config/export',
  // b372：导出带上创建时间区间（同 listApi 的 addDateRange 口径，否则导出是全量）
  exportParams: () => addDateRange({ ...queryParams.value } as Record<string, unknown>, dateRange.value),
  supportsSort: true,
  onReset: () => {
    dateRange.value = []
  },
  defaultForm: () => ({
    configId: undefined,
    configName: undefined,
    configKey: undefined,
    configValue: undefined,
    configType: 'Y',
    remark: undefined,
    // E-04：治理缺省跟随后端 fail-closed（platform_only/'0'/'0'），下放需显式选择
    scope: 'platform_only',
    tenantEditable: '0',
    visibleToTenant: '0'
  }),
  titleKey: 'config.title',
  deleteTipKey: 'common.confirmDelete',
  queryParams,
  form,
  formRef: configRefRef,
  queryRef: queryRefRef,
  onAfterSubmit: () => {
    // P1 修复: 双层缓存失效
    // 1. invalidateConfigCache: 失效前端 cachedApi（getConfigKey 的 30s TTL 内存缓存）
    // 2. refreshCache: 失效后端 Redis 缓存（让其它节点/进程也拿到最新值）
    invalidateConfigCache()
    refreshCache().catch(() => {})
  },
  onAfterDelete: () => {
    invalidateConfigCache()
    refreshCache().catch(() => {})
  }
})

/** 箭头由页面实际下发的排序参数派生 */
const sortArrow = useSortArrow(queryParams)

// G-15a：移动端筛选收纳（<768 默认收起，断点跨越联动；桌面行为不变）
const { isMobile: isMobileFilter } = useMobileFilter(showSearch)
void isMobileFilter

/** E-04 治理表单状态：switch 与 scope 联动（platform_only 强制 '0'/'0'）+ 变更快照（二次确认） */
const tenantEditableOn = ref<'0' | '1'>('0')
const visibleToTenantOn = ref<'0' | '1'>('0')
// EP 控件写回是宽联合（string|number|boolean），本仓字段是窄值域：越界值丢弃，不放宽字段类型
const setConfigType = writeRefField(form, 'configType', (v): v is 'Y' | 'N' => v === 'Y' || v === 'N')
const setTenantEditableOn = writeWithin(tenantEditableOn, ['0', '1'] as const)
const setVisibleToTenantOn = writeWithin(visibleToTenantOn, ['0', '1'] as const)
let governanceSnapshot = ''

function syncSwitchesFromForm() {
  tenantEditableOn.value = (form.value.tenantEditable as '0' | '1') || '0'
  visibleToTenantOn.value = (form.value.visibleToTenant as '0' | '1') || '0'
}

/** scope 变更：platform_only 强制两开关关（镜像后端 resolve_governance 推导） */
function onScopeChange(scope: string) {
  if (scope === 'platform_only') {
    tenantEditableOn.value = '0'
    visibleToTenantOn.value = '0'
  }
}

/** 提交前把治理开关回写 form（非平台不上传治理字段——后端本就忽略，保持语义干净） */
function applyGovernanceToForm() {
  if (!isPlatform.value) {
    delete (form.value as Record<string, unknown>).scope
    delete (form.value as Record<string, unknown>).tenantEditable
    delete (form.value as Record<string, unknown>).visibleToTenant
    return
  }
  form.value.scope = (form.value.scope as string) || 'platform_only'
  if (form.value.scope === 'platform_only') {
    tenantEditableOn.value = '0'
    visibleToTenantOn.value = '0'
  }
  form.value.tenantEditable = tenantEditableOn.value
  form.value.visibleToTenant = visibleToTenantOn.value
}

/** 治理字段相对打开对话框时是否有变化（有变 → 保存前二次确认，防误改） */
function governanceChanged(): boolean {
  if (!isPlatform.value) return false
  const cur = JSON.stringify([form.value.scope || 'platform_only', tenantEditableOn.value, visibleToTenantOn.value])
  return cur !== governanceSnapshot
}

watch(open, (v: boolean) => {
  if (!v) return
  syncSwitchesFromForm()
  governanceSnapshot = JSON.stringify([
    form.value.scope || 'platform_only',
    tenantEditableOn.value,
    visibleToTenantOn.value
  ])
})

/** 提交守卫：治理字段变更时二次确认（E-04 防误改设计），再走 useCrudTable 提交 */
async function submitFormGuarded() {
  applyGovernanceToForm()
  if (governanceChanged()) {
    try {
      await modal.confirm(t('config.governance.confirmChange'))
    } catch {
      return
    }
  }
  submitForm()
}

/** 重置按钮操作由 useCrudTable 统一处理（清空 dateRange 与排序字段） */

/**
 * 刷新缓存（b140）：与字典页同族，走 `useRowActionGuard` 的单一互斥实现，固定键名代表本条工具栏动作。
 *
 * 两处修正：
 * ① 原先没有任何在途状态，连点会把"无上限 SCAN + 整批删除"（`cache:maintenance` 只有 2 个许可）
 *    的请求发两次，第二次多半撞 429；
 * ② `invalidateConfigCache()` 原先排在请求**之前**——请求失败时前端缓存已被清、后端缓存一字未动，
 *    界面上的"参数值"于是来自一次重新拉取的旧值，而用户只看到一条通用失败提示。失效动作属于
 *    "刷新成功之后才成立的事实"，挪进成功分支。
 */
const { runningIds: refreshCacheLoadingIds, guarded: guardRefreshCache } = useRowActionGuard<string>()

/** 刷新缓存按钮操作 */
async function handleRefreshCache() {
  await guardRefreshCache(
    'refresh-cache',
    async () => {},
    async () => {
      await refreshCache()
      invalidateConfigCache()
      modal.msgSuccess(t('common.refreshSuccess'))
    }
  )
}

// ==================== 行内编辑（Tier-S #5）====================
// 是否可编辑参数值：与「编辑」按钮同权限，无权限时单元格退化为纯文本。
const canEditValue = computed(() => checkPermi(['system:config:edit']))

// b639：参数配置异步导入（覆盖更新需 system:config:edit，无权限时弹窗禁用该选项）
const asyncImportDialogRef = useTemplateRef('asyncImportDialogRef')
function handleAsyncImport() {
  asyncImportDialogRef.value?.open()
}

// E-04：治理列受限判定（platform_only / 对租户不可见 → tooltip 提示防误改；
// 编辑防误改由后端 Locked 守卫兜底，前端仅提示语义）
function isGovernanceRestricted(row: { scope?: string; visibleToTenant?: string }): boolean {
  return row.scope === 'platform_only' || row.visibleToTenant === '0'
}

/** 行内校验：参数值必填（与对话框 configValue 规则同源）。
 *  入参取 unknown：单元格值域是 string|number|boolean|null|undefined，校验只需"是不是空"。 */
function validateConfigValue(v: unknown): string | true {
  if (v === null || v === undefined || String(v).trim() === '') {
    return t('config.validate.configValueRequired')
  }
  return true
}

/**
 * 提交行内编辑：真实调用 PUT /system/config（与对话框同一后端链路与审计）。
 * dataList 为 shallowRef（行非深层响应），故乐观写与失败回滚都必须通过
 * 整体重新赋值数组触发单元格重渲染；直接改 row.configValue 不会刷新视图。
 */
// b218：行内编辑的**独立**在途闸（与 refreshCache 的固定键闸分离，互不阻塞）。
// EditableCell commit 后置回查看态，用户可在首个 updateConfig 在途时再次编辑同一行提交；
// 无闸时两次 PUT 的终态由网络到达顺序决定（last-write-wins），UI 显示 B、库里落 A。
const { guarded: guardInlineEdit } = useRowActionGuard<string>()

async function onConfigValueCommit(
  row: SysConfig,
  newVal: string | number | boolean | null | undefined,
  oldVal: string | number | boolean | null | undefined
): Promise<void> {
  const next = newVal == null ? '' : String(newVal)
  const prev = oldVal == null ? '' : String(oldVal)
  const patch = (value: string): void => {
    dataList.value = dataList.value.map((r: SysConfig) =>
      r.configId === row.configId ? { ...r, configValue: value } : r
    )
  }
  await guardInlineEdit(
    String(row.configId),
    async () => {}, // 无确认步骤；同步闸判定由 useRowActionGuard 内部完成
    async () => {
      patch(next)
      try {
        await updateConfig({ ...row, configValue: next })
        invalidateConfigCache()
        refreshCache().catch(() => {})
        modal.msgSuccess(t('config.inlineEdit.saveSuccess'))
      } catch (e) {
        // b341：失败只回滚 + DEV 日志。请求层（网络/5xx/业务码）已由 errorHub 统一弹错，
        // 这里再弹一句"保存失败"就是同一次失败两个 toast（b324 判据：页面 catch 不再重复报错）。
        // 回滚本身是可见反馈——单元格退回旧值，用户不会误以为已生效。
        patch(prev)
        if (import.meta.env.DEV) console.error('[config] inline edit failed:', e)
      }
    }
  )
}

getList()
</script>

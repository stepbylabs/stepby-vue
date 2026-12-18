<template>
  <div class="app-container">
    <Transition name="expand-fade">
      <el-form :model="queryParams" ref="queryRef" :inline="true" v-show="showSearch" label-width="80px">
        <el-form-item :label="t('rateLimit.search.routePattern')" prop="routePattern">
          <el-input
            v-model="queryParams.routePattern"
            :placeholder="t('rateLimit.search.phRoutePattern')"
            :aria-label="t('rateLimit.search.routePattern')"
            clearable
            class="w-[240px]"
            @keyup.enter="handleQuery"
          />
        </el-form-item>
        <el-form-item :label="t('rateLimit.search.enabled')" prop="enabled">
          <el-select
            :aria-label="t('rateLimit.search.enabled')"
            v-model="queryParams.enabled"
            :placeholder="t('rateLimit.search.enabled')"
            clearable
            class="w-[240px]"
          >
            <el-option :label="t('common.enabled')" :value="true" />
            <el-option :label="t('common.disabled')" :value="false" />
          </el-select>
        </el-form-item>
        <el-form-item>
          <el-button type="primary" icon="Search" @click="handleQuery">{{ t('rateLimit.buttons.search') }}</el-button>
          <el-button icon="Refresh" @click="resetQuery">{{ t('rateLimit.buttons.reset') }}</el-button>
        </el-form-item>
      </el-form>
    </Transition>

    <el-row :gutter="10" class="mb8">
      <el-col :span="1.5">
        <el-button type="primary" plain icon="Plus" @click="handleAdd" v-hasPermi="['system:rateLimit:add']">
          {{ t('rateLimit.buttons.add') }}
        </el-button>
      </el-col>
      <el-col :span="1.5">
        <el-button
          type="success"
          plain
          icon="Edit"
          :disabled="single"
          @click="handleUpdate()"
          v-hasPermi="['system:rateLimit:edit']"
        >
          {{ t('rateLimit.buttons.edit') }}
        </el-button>
      </el-col>
      <el-col :span="1.5">
        <el-button
          type="danger"
          plain
          icon="Delete"
          :disabled="multiple"
          @click="handleDelete()"
          v-hasPermi="['system:rateLimit:remove']"
        >
          {{ t('rateLimit.buttons.delete') }}
        </el-button>
      </el-col>
      <el-col :span="1.5">
        <el-button type="warning" plain icon="Download" @click="handleExport" v-hasPermi="['system:rateLimit:export']">
          {{ t('rateLimit.buttons.export') }}
        </el-button>
      </el-col>
      <right-toolbar v-model:showSearch="showSearch" @queryTable="getList"></right-toolbar>
    </el-row>

    <Transition name="fade" mode="out-in">
      <SkeletonTable v-if="loading" :columns="9" :rows="8" />
      <el-table
        v-else
        v-loading="loading"
        :data="dataList"
        :row-key="(row: SysRateLimit) => String(row.id)"
        :default-sort="sortArrow"
        @sort-change="handleSortChange"
        @selection-change="handleSelectionChange"
      >
        <el-table-column type="selection" width="55" align="center" />
        <el-table-column
          :label="t('rateLimit.column.id')"
          align="center"
          prop="id"
          width="80"
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        />
        <el-table-column
          :label="t('rateLimit.column.routePattern')"
          align="center"
          prop="routePattern"
          show-overflow-tooltip
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        >
          <template #default="scope">
            <Transition mode="out-in" name="fade">
              <el-tag v-if="scope.row.routePattern === '*'" type="success" key="tag">
                {{ t('rateLimit.buttons.globalDefault') }}
              </el-tag>
              <span v-else key="text">{{ scope.row.routePattern }}</span>
            </Transition>
          </template>
        </el-table-column>
        <el-table-column
          :label="t('rateLimit.column.capacity')"
          align="center"
          prop="capacity"
          width="100"
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        />
        <el-table-column
          :label="t('rateLimit.column.refillPerSecond')"
          align="center"
          prop="refillPerSecond"
          width="140"
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        />
        <el-table-column
          :label="t('rateLimit.column.enabled')"
          align="center"
          prop="enabled"
          width="100"
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        >
          <template #default="scope">
            <el-switch
              v-model="scope.row.enabled"
              :aria-label="`${scope.row.routePattern} ${t('rateLimit.column.enabled')}`"
              :loading="statusLoadingIds.includes(scope.row.id)"
              :active-value="true"
              :inactive-value="false"
              @change="handleStatusChange(scope.row as SysRateLimit)"
            />
          </template>
        </el-table-column>
        <el-table-column
          :label="t('rateLimit.column.description')"
          align="center"
          prop="description"
          show-overflow-tooltip
        />
        <el-table-column
          :label="t('rateLimit.column.createTime')"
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
        >
          <template #default="scope">
            <el-button
              link
              type="primary"
              icon="Edit"
              @click="handleUpdate(scope.row as SysRateLimit)"
              v-hasPermi="['system:rateLimit:edit']"
            >
              {{ t('rateLimit.buttons.edit') }}
            </el-button>
            <el-button
              link
              type="primary"
              icon="Delete"
              @click="handleDelete(scope.row as SysRateLimit)"
              v-hasPermi="['system:rateLimit:remove']"
            >
              {{ t('rateLimit.buttons.delete') }}
            </el-button>
          </template>
        </el-table-column>
        <template #empty>
          <list-empty :load-error="loadError" @retry="retryLoad" />
        </template>
      </el-table>
    </Transition>

    <pagination
      v-show="total > 0"
      :total="total"
      v-model:page="queryParams.pageNum"
      v-model:limit="queryParams.pageSize"
      @pagination="getList"
    />

    <!-- 添加或修改限流配置对话框 -->
    <el-dialog
      :title="title"
      v-model="open"
      width="min(90%, 500px)"
      append-to-body
      destroy-on-close
      :close-on-click-modal="false"
      :before-close="beforeDialogClose"
    >
      <el-form ref="rateLimitRef" :model="form" :rules="rules" label-width="100px">
        <el-form-item :label="t('rateLimit.form.routePattern')" prop="routePattern">
          <el-input
            v-model.trim="form.routePattern"
            :maxlength="200"
            :placeholder="t('rateLimit.form.phRoutePattern')"
          />
        </el-form-item>
        <el-form-item :label="t('rateLimit.form.capacity')" prop="capacity">
          <!-- b173：EP input-number 双向不对称（读 number|null / 清空发 undefined）→ 两侧归一 -->
          <el-input-number
            :model-value="form.capacity ?? 1"
            :min="1"
            :max="10000"
            controls-position="right"
            class="w-[200px]"
            @update:model-value="form.capacity = $event ?? 1"
          />
          <span class="ml-2.5 text-text-placeholder text-xs">{{ t('rateLimit.form.capacityTip') }}</span>
        </el-form-item>
        <el-form-item :label="t('rateLimit.form.refillPerSecond')" prop="refillPerSecond">
          <el-input-number
            :model-value="form.refillPerSecond ?? 0.1"
            :min="0.1"
            :max="1000"
            :step="0.1"
            :precision="2"
            controls-position="right"
            class="w-[200px]"
            @update:model-value="form.refillPerSecond = $event ?? 0.1"
          />
          <span class="ml-2.5 text-text-placeholder text-xs">{{ t('rateLimit.form.refillTip') }}</span>
        </el-form-item>
        <el-form-item :label="t('rateLimit.form.enabled')" prop="enabled">
          <el-switch
            :model-value="form.enabled"
            :active-value="true"
            :inactive-value="false"
            @update:model-value="setEnabled"
          />
        </el-form-item>
        <el-form-item :label="t('rateLimit.form.description')" prop="description">
          <el-input
            v-model="form.description"
            type="textarea"
            :placeholder="t('rateLimit.form.phDescription')"
            :maxlength="500"
            show-word-limit
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <div class="dialog-footer">
          <el-button type="primary" :loading="submitLoading" @click="submitForm">
            {{ t('rateLimit.buttons.confirm') }}
          </el-button>
          <el-button @click="cancel">{{ t('rateLimit.buttons.cancel') }}</el-button>
        </div>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts" name="RateLimit">
import type { FormInstance } from 'element-plus'
import { useMobileFilter } from '@/composables/useMobileFilter'
import type { SysRateLimit, RateLimitQueryParams } from '@/api/system/rateLimit'
import { listRateLimit, getRateLimit, delRateLimit, addRateLimit, updateRateLimit } from '@/api/system/rateLimit'
import { useRowActionGuard } from '@/composables/useRowActionGuard'
import modal from '@/plugins/modal'
import SkeletonTable from '@/components/SkeletonTable/index.vue'
import { useExport } from '@/composables/useExport'
import { useCrudTable } from '@/composables/useCrudTable'
import { useSortArrow } from '@/composables/useSortArrow'
import { createLatestGuard } from '@/composables/latestRequest'
import { isBoolean, writeRefField } from '@/utils/epModel'

const rateLimitRefRef = useTemplateRef<FormInstance>('rateLimitRef')
const queryRefRef = useTemplateRef<FormInstance>('queryRef')
const { t } = useI18n()

const data = reactive({
  form: {} as RateLimitForm,
  queryParams: {
    pageNum: 1,
    pageSize: 10,
    routePattern: undefined,
    enabled: undefined
  } as RateLimitQueryParams,
  rules: {
    routePattern: [{ required: true, message: () => t('rateLimit.validate.routePatternRequired'), trigger: 'blur' }],
    capacity: [
      { required: true, message: () => t('rateLimit.validate.capacityRequired'), trigger: 'blur' },
      { type: 'number', min: 1, max: 10000, message: () => t('rateLimit.validate.capacityRange'), trigger: 'blur' }
    ],
    refillPerSecond: [
      { required: true, message: () => t('rateLimit.validate.refillRequired'), trigger: 'blur' },
      // b282：与后端 garde min=0.02 及初始化种子表（最小档 0.02）同源
      { type: 'number', min: 0.02, max: 1000, message: () => t('rateLimit.validate.refillRange'), trigger: 'blur' }
    ]
  }
})

// b474：表单缺省值缺 id（新增态），SysRateLimit.id 是必填 number——SaveDto 与行类型
// 形状互斥是真实契约（后端 RateLimitAddDto/EditDto 与 VO 分离），组合子以 F=RateLimitForm
// + toForm 收口，不再 `as unknown as`。RateLimitForm = SaveDto 形状（id 可选 + description 可空）。
type RateLimitForm = Omit<SysRateLimit, 'id' | 'description'> & {
  id?: number
  description?: string | null
}

const { queryParams, form, rules } = toRefs(data)
const sortArrow = useSortArrow(queryParams)

// EP switch 写回是宽联合（string|number|boolean），本字段是 boolean：越界值丢弃，不放宽字段类型
const setEnabled = writeRefField(form, 'enabled', isBoolean)

const {
  dataList,
  open,
  loading,
  submitLoading,
  showSearch,
  ids,
  single,
  multiple,
  total,
  title,
  snapshotForm,
  getList,
  loadError,
  retryLoad,
  beforeDialogClose,
  cancel,
  reset,
  handleQuery,
  resetQuery,
  handleSortChange,
  handleSelectionChange,
  submitForm
} = useCrudTable<SysRateLimit, RateLimitQueryParams, RateLimitForm>({
  listApi: listRateLimit,
  getApi: (id) => getRateLimit(Number(id)),
  addApi: addRateLimit,
  updateApi: updateRateLimit,
  // 批量删除显式 join 为逗号分隔字符串（后端 parse_id_list 按逗号拆分）
  deleteApi: (ids) => delRateLimit(Array.isArray(ids) ? ids.join(',') : ids),
  idField: 'id',
  defaultForm: () =>
    ({
      id: undefined,
      routePattern: '',
      capacity: 100,
      refillPerSecond: 10.0,
      enabled: true,
      description: undefined
    }) as RateLimitForm,
  titleKey: 'rateLimit.title',
  deleteTipKey: 'rateLimit.tip.confirmDelete',
  queryParams,
  form,
  formRef: rateLimitRefRef,
  queryRef: queryRefRef,
  supportsSort: true,
  // 存量行为：本页未做查询条件 URL 同步，保持等价
  syncQueryToUrl: false
})

// b183：连点两行「修改」时先发的详情响应可能后到，把 A 的限流配置（含 id）填进 B 的表单，
// 保存即改错对象（写侧事故）。详情取数与列表是两条独立时间线，单独一枚守卫。
const detailGuard = createLatestGuard()

// G-15a：移动端筛选收纳（<768 默认收起，断点跨越联动；桌面行为不变）
const { isMobile: isMobileFilter } = useMobileFilter(showSearch)
void isMobileFilter

/** 新增按钮操作（标题文案沿用页面专属 titleAdd/titleEdit，故不走 composable 默认流程） */
function handleAdd() {
  // 切到"新增"身份：作废在飞的编辑详情，避免它后到把空白新增表单覆盖成某条记录
  detailGuard.invalidate()
  reset()
  snapshotForm(form.value)
  open.value = true
  title.value = t('rateLimit.titleAdd')
}

/** 修改按钮操作 */
function handleUpdate(row?: SysRateLimit) {
  reset()
  // 主键在 ids 里是 string|number 的通用形态，本页 API 只收 number
  const id = Number(row?.id ?? ids.value[0])
  if (!Number.isFinite(id)) return
  detailGuard.invalidate()
  const ticket = detailGuard.begin()
  getRateLimit(id)
    .then((response) => {
      if (!detailGuard.isCurrent(ticket)) return
      const data = response.data
      if (!data) {
        // 200 无载荷：不打开表单（空表单保存会把记录覆盖成空值）
        modal.msgError(t('common.loadDetailFailed'))
        return
      }
      // b474：VO → 表单形状逐字段回填（id 可选 + description 可空；createTime 等展示列不入表单）
      form.value = {
        id: data.id,
        routePattern: data.routePattern,
        capacity: data.capacity,
        refillPerSecond: data.refillPerSecond,
        enabled: data.enabled,
        description: data.description ?? null
      }
      snapshotForm(form.value)
      open.value = true
      title.value = t('rateLimit.titleEdit')
    })
    .catch(() => {})
}

/**
 * 删除按钮操作（确认文案以 join 后字符串插值，保持原有展示格式）
 *
 * 同步互斥走 useRowActionGuard 单一实现（b157 项 8）：改造前占位的只有 `.then` 里的
 * `multiple.value = true` —— 那既在弹框**之后**、又不是在途标志（它只描述"当前没选中行"），
 * 连点两次于是弹两个框、各删一遍，第二次落在服务端 4xx。
 */
const { guarded: guardRateLimitDelete } = useRowActionGuard<string>()

function handleDelete(row?: SysRateLimit) {
  const delIds = row ? row.id : ids.value.join(',')
  void guardRateLimitDelete(
    `del:${delIds}`,
    () => modal.confirm(t('rateLimit.tip.confirmDelete', { ids: delIds })),
    async () => {
      await delRateLimit(delIds)
      getList()
      modal.msgSuccess(t('common.deleteSuccess'))
      ids.value = []
      multiple.value = true
    }
  )
}

/** 启用状态变更 */
/**
 * 启停切换（**行级**互斥 + 在途态，b106）：限流档位停用/启用直接影响全站或单路由的
 * 保护面，连点的最坏形态是两次方向相反请求乱序落地（终态不可预期）。
 */
const { runningIds: statusLoadingIds, guarded } = useRowActionGuard<number>()

async function handleStatusChange(row: SysRateLimit): Promise<void> {
  const oldVal = !row.enabled
  const text = row.enabled ? t('common.enabled') : t('common.disabled')
  const executed = await guarded(
    row.id,
    () => modal.confirm(t('rateLimit.tip.confirmStatusChange', { text, name: row.routePattern })),
    async () => {
      try {
        // b474：启停提交走保存形状（id 必填 + 展示列不入载荷），不是整行 VO 透传
        await updateRateLimit({
          id: row.id,
          routePattern: row.routePattern,
          capacity: row.capacity,
          refillPerSecond: row.refillPerSecond,
          enabled: !row.enabled,
          description: row.description ?? null
        })
        modal.msgSuccess(t('rateLimit.tip.statusChangeSuccess', { text }))
      } catch (e) {
        row.enabled = oldVal
        throw e
      }
    }
  )
  if (!executed) row.enabled = oldVal
}

/** 导出按钮操作（由 useExport 提供，文件名前缀 rate_limit 保持不变） */
const { handleExport: rawHandleExport } = useExport('/system/rateLimit/export', 'rate_limit', {
  successKey: 'common.exportSuccess'
})
function handleExport() {
  rawHandleExport({ ...queryParams.value })
}

getList()
</script>

<style scoped>
:deep(.el-table__row) {
  transition: background-color 0.2s ease;
}

:deep(.el-tag) {
  transition: all 0.2s ease;
}
</style>

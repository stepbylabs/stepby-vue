<template>
  <div class="app-container">
    <Transition name="expand-fade">
      <el-form :model="queryParams" ref="queryRef" :inline="true" v-show="showSearch">
        <el-form-item :label="t('backup.search.type')" prop="backupType">
          <el-select
            :aria-label="t('backup.search.type')"
            v-model="queryParams.backupType"
            :placeholder="t('backup.search.phType')"
            clearable
            class="w-[160px]"
          >
            <el-option :label="t('backup.form.manual')" value="manual" />
            <el-option :label="t('backup.form.auto')" value="auto" />
            <el-option :label="t('backup.form.tenantExport')" value="tenant_export" />
          </el-select>
        </el-form-item>
        <el-form-item :label="t('backup.search.status')" prop="status">
          <el-select
            :aria-label="t('backup.search.status')"
            v-model="queryParams.status"
            :placeholder="t('backup.search.phStatus')"
            clearable
            class="w-[160px]"
          >
            <el-option :label="t('backup.form.success')" value="success" />
            <el-option :label="t('backup.form.fail')" value="failed" />
          </el-select>
        </el-form-item>
        <el-form-item :label="t('backup.search.createTime')" prop="createTime">
          <el-date-picker
            v-model="dateRange"
            :aria-label="t('backup.search.createTime')"
            value-format="YYYY-MM-DD"
            type="daterange"
            range-separator="-"
            :start-placeholder="t('common.form.startDate')"
            :end-placeholder="t('common.form.endDate')"
            class="w-[240px]"
          />
        </el-form-item>
        <el-form-item>
          <el-button type="primary" icon="Search" @click="handleQuery">{{ t('common.search') }}</el-button>
          <el-button icon="Refresh" @click="resetQuery">{{ t('common.reset') }}</el-button>
        </el-form-item>
      </el-form>
    </Transition>

    <el-row :gutter="10" class="mb8">
      <el-col :span="1.5">
        <el-button
          type="primary"
          plain
          icon="Plus"
          :loading="creating"
          :disabled="restoring"
          @click="handleCreate"
          v-hasPermi="['system:backup:add']"
        >
          {{ t('backup.btn.create') }}
        </el-button>
      </el-col>
      <el-col :span="1.5">
        <el-button
          type="danger"
          plain
          icon="Delete"
          :disabled="multiple || restoring"
          @click="handleDelete()"
          v-hasPermi="['system:backup:remove']"
        >
          {{ t('common.delete') }}
        </el-button>
      </el-col>
      <el-col :span="1.5">
        <el-tooltip :content="t('backup.tip.selfExportTooltip')" placement="top">
          <el-button
            type="warning"
            plain
            icon="Upload"
            :loading="selfExporting"
            :disabled="restoring"
            @click="handleSelfExport"
            v-hasPermi="['system:backup:export']"
          >
            {{ t('backup.btn.exportSelf') }}
          </el-button>
        </el-tooltip>
      </el-col>
      <right-toolbar v-model:showSearch="showSearch" @queryTable="getList"></right-toolbar>
    </el-row>

    <Transition name="fade" mode="out-in">
      <SkeletonTable v-if="loading" :columns="9" :rows="8" />
      <el-table
        v-else
        v-loading="loading || restoring"
        :element-loading-text="t('backup.tip.restoring')"
        :data="dataList"
        :row-key="(row: SysBackupLog) => String(row.backupId)"
        :default-sort="sortArrow"
        @sort-change="handleSortChange"
        @selection-change="handleSelectionChange"
      >
        <el-table-column type="selection" width="55" align="center" />
        <el-table-column
          :label="t('backup.column.id')"
          align="center"
          prop="backupId"
          width="80"
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        />
        <el-table-column
          :label="t('backup.column.fileName')"
          align="center"
          prop="fileName"
          min-width="220"
          show-overflow-tooltip
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        />
        <el-table-column
          :label="t('backup.column.size')"
          align="center"
          prop="fileSize"
          width="120"
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        >
          <template #default="scope">
            <span>{{ formatFileSize(scope.row.fileSize) }}</span>
          </template>
        </el-table-column>
        <el-table-column
          :label="t('backup.column.type')"
          align="center"
          prop="backupType"
          width="110"
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        >
          <template #default="scope">
            <el-tag :type="backupTypeMeta(scope.row.backupType).tag" size="small">
              {{ backupTypeMeta(scope.row.backupType).label }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column
          :label="t('backup.column.status')"
          align="center"
          prop="status"
          width="100"
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        >
          <template #default="scope">
            <el-tag :type="scope.row.status === 'success' ? 'success' : 'danger'" size="small">
              {{ scope.row.status === 'success' ? t('backup.form.success') : t('backup.form.fail') }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column :label="t('backup.column.createBy')" align="center" prop="createBy" width="100" />
        <el-table-column
          :label="t('backup.column.createTime')"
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
          width="220"
          class-name="small-padding fixed-width"
          fixed="right"
        >
          <template #default="scope">
            <el-button
              link
              type="primary"
              icon="Download"
              :loading="downloadingIds.includes(scope.row.backupId)"
              :disabled="scope.row.status !== 'success' || restoring"
              @click="handleDownload(scope.row as SysBackupLog)"
              v-hasPermi="['system:backup:download']"
            >
              {{ t('backup.btn.download') }}
            </el-button>
            <el-button
              link
              type="warning"
              icon="RefreshRight"
              :loading="restoringId === scope.row.backupId"
              :disabled="
                scope.row.status !== 'success' ||
                scope.row.backupType === 'tenant_export' ||
                (restoring && restoringId !== scope.row.backupId)
              "
              @click="handleRestore(scope.row as SysBackupLog)"
              v-hasPermi="['system:backup:edit']"
            >
              {{ t('backup.btn.restore') }}
            </el-button>
            <el-button
              link
              type="danger"
              icon="Delete"
              :disabled="restoring"
              @click="handleDelete(scope.row as SysBackupLog)"
              v-hasPermi="['system:backup:remove']"
            >
              {{ t('common.delete') }}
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
  </div>
</template>

<script setup lang="ts" name="Backup">
import {
  listBackup,
  createBackup,
  restoreBackup,
  delBackup,
  downloadBackup,
  selfExportTenantPackage
} from '@/api/system/backup'
import type { SysBackupLog, BackupLogQueryParams } from '@/api/system/backup'
import { addDateRange } from '@/utils/stepby'
import { formatFileSize } from '@/utils'
import { formatTruncatedTables } from '@/utils/backupExport'
import modal from '@/plugins/modal'
import { useRowActionGuard } from '@/composables/useRowActionGuard'
import SkeletonTable from '@/components/SkeletonTable/index.vue'
import { resetQueryDefaults, useCrudTable } from '@/composables/useCrudTable'
import { useSortArrow } from '@/composables/useSortArrow'
import { useMobileFilter } from '@/composables/useMobileFilter'
import { ElLoading } from 'element-plus'
import type { FormInstance } from 'element-plus'
import useUserStore from '@/store/modules/user'
import { goLogin } from '@/utils/navigation'
import type { Ref } from 'vue'

const { t } = useI18n()
const queryRef = useTemplateRef<FormInstance>('queryRef')
const userStore = useUserStore()

const selfExporting = ref(false)
const downloadingIds = ref<number[]>([])
// `creating` / `restoringId` / `restoring` 三者一律由 `useRowActionGuard` 的在途键派生
// （见下方「备份三条不可逆动作的同步互斥」）——页面不再另持一份"这件事在飞"的真相。
const dateRange = ref<string[]>([])

const queryParams = ref<BackupLogQueryParams>({
  pageNum: 1,
  pageSize: 10,
  backupType: undefined,
  status: undefined
})

// 本页无新增/编辑表单（创建/恢复为独立确认流程）：getApi/addApi/updateApi 按只读页惯例传空实现
const form = ref({}) as Ref<SysBackupLog>
const formRef = ref<unknown>(null)
const sortArrow = useSortArrow(queryParams)

const {
  dataList,
  loading,
  showSearch,
  total,
  ids,
  multiple,
  getList,
  loadError,
  retryLoad,
  handleQuery,
  handleSortChange,
  handleSelectionChange
} = useCrudTable<SysBackupLog, BackupLogQueryParams>({
  listApi: (params) =>
    listBackup(addDateRange({ ...params } as Record<string, unknown>, dateRange.value) as BackupLogQueryParams),
  deleteApi: delBackup,
  idField: 'backupId',
  defaultForm: () => ({}) as SysBackupLog,
  titleKey: 'backup.column.fileName',
  deleteTipKey: 'backup.tip.confirmDelete',
  queryParams,
  form,
  formRef: formRef as never,
  queryRef,
  supportsSort: true
})

// G-15a：移动端筛选收纳（<768 默认收起，断点跨越联动；桌面行为不变）
useMobileFilter(showSearch)

/** 重置按钮操作 - 清空 dateRange 与排序 */
function resetQuery() {
  dateRange.value = []
  queryParams.value.orderByColumn = undefined
  queryParams.value.isAsc = undefined
  queryRef.value?.resetFields()
  // 批六十四修复（F137⑤ 实证）：EP form-item initialValue 被「URL 同步 + fullPath 重挂载」
  // 污染为搜索值，resetFields 只会“重置回搜索值”——必须显式恢复页面定义的干净默认快照
  resetQueryDefaults(queryParams)
  handleQuery()
}

/**
 * 备份三条不可逆动作的同步互斥（b157 项 8）
 *
 * 立项取证：三个处理器原先都在**弹框之后**才占位——
 * ① `handleCreate` 的 `creating.value = true` 排在 `.then` 里，
 * ② `handleRestore` 只有 `if (restoring.value) return` 这一句"读而不写"的早退，而
 * `restoring` 是由 `restoringId` 派生的 computed、`restoringId` 同样排在确认之后才置位，
 * ③ `handleDelete` 一个标志都没有。
 * 于是确认框在途的那几秒里，`:disabled="restoring"` 与 `:loading="creating"` 全是 false，
 * 连点两次 ⇒ 两个框、两遍动作：**两次备份 = 两份文件与两行日志**，
 * **两次恢复 = 后一次把前一次的结果又覆盖掉**，删除第二次落在服务端 4xx。
 * 键按"动作 + 目标"命名。**在途状态只有一份**（b157 项 8 收口）：`creating` / `restoringId` /
 * `restoring` 全部由守卫的 `runningIds` 派生，页面不再自持 ref + `try/finally` 复位——
 * 那份"第二真相"正是 `asyncApiRejection.guard` 判红的形状（没有 catch 的 `try/finally`
 * 在失败时会让拒绝逸出），而守卫的 `finally` 本来就在无条件摘键。
 *
 * 恢复单独用一个 `<number>` 实例：键就是被恢复那一行的 `backupId`，于是"哪一行在恢复"
 * 与"有没有恢复在途"由同一个数组派生，不需要把 id 编进字符串再解回来。
 */
const logActionFailure = (key: string | number, e: unknown) => {
  if (import.meta.env.DEV) console.error('[backup] 动作失败:', key, e)
}
const { runningIds: backupRunning, guarded: guardBackupAction } = useRowActionGuard<string>(logActionFailure)
const { runningIds: restoreRunning, guarded: guardRestore } = useRowActionGuard<number>(logActionFailure)
/** 「创建备份」按钮的在途态（同一实例也管删除，故按键取而不是看长度） */
const creating = computed(() => backupRunning.value.includes('create'))
// 恢复是分钟级同步操作（后端硬超时 300s）：用单值而不是布尔，既能给被恢复那一行
// 挂 loading，又能据此禁用全部写操作——恢复期间删掉正在被读的备份文件，
// 或并发再点一次恢复（服务端会回「恢复进行中」），都是纯自伤。
const restoringId = computed(() => restoreRunning.value[0] ?? null)
const restoring = computed(() => restoreRunning.value.length > 0)

function handleCreate() {
  void guardBackupAction(
    'create',
    () => modal.confirm(t('backup.tip.confirmCreate')),
    async () => {
      await createBackup()
      modal.msgSuccess(t('backup.tip.backupSuccess'))
      getList()
    }
  )
}

/**
 * 租户自助导出：POST /system/backup/self-export 让服务端按**登录用户所属租户**生成数据包，
 * 再用返回的 backupId 走既有下载链路（GET /system/backup/download/{id}）把文件交给浏览器。
 *
 * 改造前只发第一条请求、把响应体丢掉，然后就说"导出成功"：屏幕上任务结束了，用户手里
 * 却一个文件都没有（对照 `views/system/tenant` 的 handleExport——那条链是完整的）。
 * 现在四件事必须同批成立：① 有 backupId 才继续（200 但无记录 ⇒ 如实说"结果未知"，
 * 不报成功也不报失败）；② 记录已生成就先刷新列表，让「数据备份」里看得见这条；
 * ③ 成功话只由保存通道的认账驱动（`downloadBackup` 自 b146 起返回结局）；
 * ④ 响应带 `truncatedTables` 时不得再说"导出成功"——必须警告包内数据不完整（b486）。
 */
async function handleSelfExport() {
  if (selfExporting.value) return
  selfExporting.value = true
  try {
    const res = await selfExportTenantPackage()
    const created = res.data
    if (!created?.backupId) {
      modal.msgWarning(t('backup.tip.selfExportUnknown'))
      return
    }
    getList()
    const saved = await downloadBackup(created.backupId, created.fileName)
    if (saved) {
      // b486：截断事实原先只藏在下载文件的 `truncatedTables` 里，页面仍说“已导出”，
      // 用户会拿一份不完整的数据包当全量。这里必须用警告替代成功话，并点名触顶表。
      const truncated = created.truncatedTables ?? []
      if (truncated.length > 0) {
        modal.msgWarning(
          t('backup.tip.selfExportTruncated', {
            tables: formatTruncatedTables(truncated),
            count: truncated.length
          })
        )
      } else {
        modal.msgSuccess(t('backup.tip.selfExportSuccess'))
      }
    }
  } catch (err: unknown) {
    // 失败理由由拦截器 / errorHub 单通道给出（b125 ⑤：同一次失败只许一条提示），
    // 页面只留 DEV 痕；拒绝不得逸出，否则 ErrorBoundary 会把整页卸载（b103/b110）。
    if (import.meta.env.DEV) console.error('[backup] handleSelfExport:', err)
  } finally {
    selfExporting.value = false
  }
}

/**
 * 恢复备份。
 *
 * 成功之后**必须让当前会话下线**，理由与「改密后强制重登录」是同一条、但更强：
 * 恢复替换的是整库——当前账号、角色、权限、菜单都可能来自那份旧快照，而后端已清掉
 * `perm:user:*` 与业务缓存。前端 store 里仍是恢复前的 roles/permissions/动态路由，
 * 若只弹一句"恢复成功"，用户会带着**已经不存在的权限**继续操作一个刚被替换的库
 * （点下去才 403/404，或者看到已删除的菜单）。全屏 loading 文案即提示，不需要 sleep。
 */
function handleRestore(row: SysBackupLog) {
  void guardRestore(
    row.backupId,
    () => modal.confirm(t('backup.tip.confirmRestore', { name: row.fileName })),
    async () => {
      await restoreBackup(row.backupId)
      modal.msgSuccess(t('backup.tip.restoreSuccess'))
      const loading = ElLoading.service({
        lock: true,
        text: t('backup.tip.restoreRelogin'),
        background: 'rgba(0, 0, 0, 0.7)'
      })
      // logOut 内部已吞掉登出请求错误并在 finally 清本地态，不会 reject
      userStore.logOut().finally(() => {
        loading.close()
        goLogin()
      })
    }
  )
}

/**
 * 备份类型标签元信息（手动/自动/租户数据包）
 *
 * `tenant_export` 为租户数据包导出（只导出不导入，故表格中「恢复」按钮对其禁用），
 * 复用同一张 `sys_backup_log` 表与下载/删除链路，无需独立列表页。
 */
function backupTypeMeta(backupType: string): { label: string; tag: 'info' | 'success' | 'warning' } {
  if (backupType === 'manual') return { label: t('backup.form.manual'), tag: 'info' }
  if (backupType === 'tenant_export') return { label: t('backup.form.tenantExport'), tag: 'warning' }
  return { label: t('backup.form.auto'), tag: 'success' }
}

function handleDownload(row: SysBackupLog) {
  downloadingIds.value = [...downloadingIds.value, row.backupId]
  downloadBackup(row.backupId, row.fileName)
    .catch((err: unknown) => {
      // 请求层失败（403/404/500/网络）已由响应拦截器按统一文案上报并带追踪号；
      // 页面再弹一条只会让同一次失败出现两种措辞（b125 §(d) 的单一出口纪律）。
      // 这里只保留 DEV 留痕——生产环境用户已经看到那条唯一提示。
      if (import.meta.env.DEV) console.error('Download failed:', err)
    })
    .finally(() => {
      downloadingIds.value = downloadingIds.value.filter((id: number) => id !== row.backupId)
    })
}

/** 删除按钮操作 - 覆盖以使用 count 提示和 join(',') 调用 */
function handleDelete(row?: SysBackupLog) {
  const deleteIds = row ? [row.backupId] : ids.value
  if (!deleteIds.length) return
  void guardBackupAction(
    `del:${deleteIds.join(',')}`,
    () => modal.confirm(t('backup.tip.confirmDelete', { count: deleteIds.length })),
    async () => {
      await delBackup(deleteIds.join(','))
      modal.msgSuccess(t('common.deleteSuccess'))
      getList()
    }
  )
}

getList()
</script>

<style lang="scss" scoped>
/* 备份列表表格行 hover 过渡 */
:deep(.el-table__row) {
  transition:
    background-color 0.2s ease,
    transform 0.2s ease;
}

/* 状态/类型标签切换过渡 */
:deep(.el-tag) {
  transition: all 0.2s ease;
}

/* 操作按钮点击反馈 */
:deep(.el-button) {
  transition: all 0.15s ease;
}
</style>

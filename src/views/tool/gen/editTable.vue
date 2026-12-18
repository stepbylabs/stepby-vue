<template>
  // b346：非法 tableId（缺参 / 非数字 / 旧书签被截断）此前"什么都不做"——页面停在 //
  基本信息与字段列表全空的**可编辑**表单，既没有失败提示也没有重试入口，用户还会 //
  在这个空表单上点"保存"。这里与"读失败"分开：参数非法重试必然还失败，只给"返回"。
  <el-card v-if="invalidParam">
    <el-result icon="error" :title="t('common.invalidParam')">
      <template #extra>
        <el-button type="primary" @click="close()">{{ t('common.back') }}</el-button>
      </template>
    </el-result>
  </el-card>
  <!-- b324：加载失败态阻断（b105 口径——失败后页面呈现"可编辑的空表单"是假象，
       用户在空表单上编辑并提交会把垃圾数据写库）。失败分支可访问（重试 + 返回）。 -->
  <el-card v-else-if="loadFailed">
    <el-result icon="error" :title="t('common.failed')">
      <template #extra>
        <el-button type="primary" :loading="detailLoading" @click="loadDetail()">{{ t('common.retry') }}</el-button>
        <el-button @click="close()">{{ t('common.back') }}</el-button>
      </template>
    </el-result>
  </el-card>
  <!-- 详情真正读到之前不得渲染可编辑表单：空表单可保存会把垃圾配置写库 -->
  <el-card v-else-if="!detailLoaded" v-loading="true" :element-loading-text="t('common.loading')">
    <div class="min-h-[240px]" aria-busy="true"></div>
  </el-card>
  <el-card v-else>
    <el-tabs v-model="activeName">
      <el-tab-pane :label="t('gen.editTable.tabBasic')" name="basic">
        <Transition mode="out-in" name="fade-slide">
          <div :key="activeName">
            <basic-info-form ref="basicInfo" :info="info" />
          </div>
        </Transition>
      </el-tab-pane>
      <el-tab-pane :label="t('gen.editTable.tabField')" name="columnInfo">
        <Transition mode="out-in" name="fade-slide">
          <div :key="activeName">
            <el-table ref="dragTable" :data="columns" row-key="columnId" :max-height="tableHeight">
              <el-table-column :label="t('common.column.sort')" type="index" min-width="5%" class-name="allowDrag" />
              <el-table-column
                :label="t('gen.editTable.column.columnName')"
                prop="columnName"
                min-width="10%"
                show-overflow-tooltip
                class-name="allowDrag"
              />
              <el-table-column :label="t('gen.editTable.column.columnComment')" min-width="10%">
                <template #default="scope">
                  <el-input v-model="scope.row.columnComment"></el-input>
                </template>
              </el-table-column>
              <el-table-column
                :label="t('gen.editTable.column.columnType')"
                prop="columnType"
                min-width="10%"
                show-overflow-tooltip
              />
              <el-table-column :label="t('gen.editTable.column.rustType')" min-width="14%">
                <template #default="scope">
                  <!-- 值必须是**后端 `column_type_to_rust_type` 实际产出的 Rust 类型**：
                       模板会把该值原样写进实体/DTO 字段声明，填 Java 类型（Long/BigDecimal/Date）
                       会生成无法编译的 Rust。下拉项与 gen_table_service.rs 的映射逐一对应。 -->
                  <el-select :aria-label="t('gen.editTable.column.rustType')" v-model="scope.row.rustType">
                    <el-option label="i64" value="i64" />
                    <el-option label="i8" value="i8" />
                    <el-option label="i16" value="i16" />
                    <el-option label="f32" value="f32" />
                    <el-option label="f64" value="f64" />
                    <el-option label="bool" value="bool" />
                    <el-option label="String" value="String" />
                    <el-option label="chrono::NaiveDateTime" value="chrono::NaiveDateTime" />
                  </el-select>
                </template>
              </el-table-column>
              <el-table-column :label="t('gen.editTable.column.rustField')" min-width="10%">
                <template #default="scope">
                  <el-input v-model="scope.row.rustField" :maxlength="64"></el-input>
                </template>
              </el-table-column>

              <el-table-column :label="t('gen.editTable.column.isInsert')" min-width="5%">
                <template #default="scope">
                  <el-checkbox true-value="1" false-value="0" v-model="scope.row.isInsert"></el-checkbox>
                </template>
              </el-table-column>
              <el-table-column :label="t('gen.editTable.column.isEdit')" min-width="5%">
                <template #default="scope">
                  <el-checkbox true-value="1" false-value="0" v-model="scope.row.isEdit"></el-checkbox>
                </template>
              </el-table-column>
              <el-table-column :label="t('gen.editTable.column.isList')" min-width="5%">
                <template #default="scope">
                  <el-checkbox true-value="1" false-value="0" v-model="scope.row.isList"></el-checkbox>
                </template>
              </el-table-column>
              <el-table-column :label="t('gen.editTable.column.isQuery')" min-width="5%">
                <template #default="scope">
                  <el-checkbox true-value="1" false-value="0" v-model="scope.row.isQuery"></el-checkbox>
                </template>
              </el-table-column>
              <el-table-column :label="t('gen.editTable.column.queryType')" min-width="10%">
                <template #default="scope">
                  <el-select :aria-label="t('gen.editTable.column.queryType')" v-model="scope.row.queryType">
                    <el-option label="=" value="EQ" />
                    <el-option label="!=" value="NE" />
                    <el-option label=">" value="GT" />
                    <el-option label=">=" value="GTE" />
                    <el-option label="<" value="LT" />
                    <el-option label="<=" value="LTE" />
                    <el-option label="LIKE" value="LIKE" />
                    <el-option label="BETWEEN" value="BETWEEN" />
                  </el-select>
                </template>
              </el-table-column>
              <el-table-column :label="t('gen.editTable.column.isRequired')" min-width="5%">
                <template #default="scope">
                  <el-checkbox true-value="1" false-value="0" v-model="scope.row.isRequired"></el-checkbox>
                </template>
              </el-table-column>
              <el-table-column :label="t('gen.editTable.column.htmlType')" min-width="12%">
                <template #default="scope">
                  <el-select :aria-label="t('gen.editTable.column.htmlType')" v-model="scope.row.htmlType">
                    <el-option :label="t('gen.editTable.htmlType.input')" value="input" />
                    <el-option :label="t('gen.editTable.htmlType.textarea')" value="textarea" />
                    <el-option :label="t('gen.editTable.htmlType.select')" value="select" />
                    <el-option :label="t('gen.editTable.htmlType.radio')" value="radio" />
                    <el-option :label="t('gen.editTable.htmlType.checkbox')" value="checkbox" />
                    <el-option :label="t('gen.editTable.htmlType.datetime')" value="datetime" />
                    <el-option :label="t('gen.editTable.htmlType.imageUpload')" value="imageUpload" />
                    <el-option :label="t('gen.editTable.htmlType.fileUpload')" value="fileUpload" />
                    <el-option :label="t('gen.editTable.htmlType.editor')" value="editor" />
                  </el-select>
                </template>
              </el-table-column>
              <el-table-column :label="t('gen.editTable.column.dictType')" min-width="12%">
                <template #default="scope">
                  <el-select
                    :aria-label="t('gen.editTable.column.dictType')"
                    v-model="scope.row.dictType"
                    clearable
                    filterable
                    :placeholder="t('common.form.selectPlaceholder')"
                  >
                    <template v-for="dict in dictOptions" :key="dict.dictType">
                      <el-option v-if="dict.dictType != null" :label="dict.dictName" :value="dict.dictType">
                        <div class="flex w-full items-center justify-between gap-3">
                          <span>{{ dict.dictName }}</span>
                          <span class="shrink-0 text-[13px] text-[var(--el-text-color-secondary)]">
                            {{ dict.dictType }}
                          </span>
                        </div>
                      </el-option>
                    </template>
                  </el-select>
                </template>
              </el-table-column>
              <template #empty>
                <el-empty :description="t('common.empty')" />
              </template>
            </el-table>
          </div>
        </Transition>
      </el-tab-pane>
      <el-tab-pane :label="t('gen.editTable.tabGenInfo')" name="genInfo">
        <Transition mode="out-in" name="fade-slide">
          <div :key="activeName">
            <gen-info-form ref="genInfo" :info="info" :tables="tables" />
          </div>
        </Transition>
      </el-tab-pane>
    </el-tabs>
    <el-form label-width="100px">
      <div class="text-center ml-[-100px] mt-2.5">
        <el-button type="primary" :loading="submitLoading" @click="submitForm()">{{ t('common.submit') }}</el-button>
        <el-button @click="close()">{{ t('common.back') }}</el-button>
      </div>
    </el-form>
  </el-card>
</template>

<script setup lang="ts" name="GenEdit">
const { t } = useI18n()
import { getGenTable, updateGenTable } from '@/api/tool/gen'
import { optionselect as getDictOptionselect } from '@/api/system/dict/type'
import modal from '@/plugins/modal'
import tab from '@/plugins/tab'
import { toPositiveInt } from '@/utils/validate'
import { readUrlQueryScalar } from '@/utils/queryUrl'
import { clonePlain } from '@/utils/clone'
import type { TabPaneName } from 'element-plus'
import type { GenTable, GenTableColumn, GenTableInfoResult } from '@/types/api/tool/gen'
import type { SysDictType } from '@/types/api/system/dict'
import BasicInfoForm from './basicInfoForm.vue'
import GenInfoForm from './genInfoForm.vue'
import Sortable from 'sortablejs'
import { useUnsavedChangesGuard } from '@/composables/useUnsavedChangesGuard'
import { createLatestGuard } from '@/composables/latestRequest'

const route = useRoute()
const basicInfoRef = useTemplateRef('basicInfo')
const genInfoRef = useTemplateRef('genInfo')
const dragTableRef = useTemplateRef('dragTable')

const activeName = ref<TabPaneName>('columnInfo')
const submitLoading = ref(false)
// b324（b105 口径）：详情加载失败不再停留在"可编辑的空表单"——失败分支整卡替换
const loadFailed = ref(false)
// b609：详情首屏/重试加载中与已就绪分态——未读到真实数据前不渲染可编辑表单，重试单飞
const detailLoading = ref(false)
const detailLoaded = ref(false)
const loadGuard = createLatestGuard()
// b346：深链 tableId 非法（缺参/非数字/旧书签截断）——与"读失败"分开：重试必然还失败，只给返回
const invalidParam = ref(false)
// H3: 使用 window.innerHeight（视口高度）而非 document.documentElement.scrollHeight（文档总高度），
// 后者在内容超出视口时会随内容增长，导致表格高度异常膨胀
const calcTableHeight = (): string => window.innerHeight - 245 + 'px'
const tableHeight = ref<string>(calcTableHeight())
function handleResize(): void {
  tableHeight.value = calcTableHeight()
}
const tables = ref<GenTable[]>([])
const columns = ref<GenTableColumn[]>([])
const dictOptions = ref<SysDictType[]>([])
const info = ref<Record<string, unknown>>({})

/** 提交按钮 */
async function submitForm(): Promise<void> {
  // 占闸先于 `await nextTick()`（b152）：原先闸排在 nextTick 之后，两次连点都会停在
  // 那个 tick 上、都还没占闸，于是各发一次 `updateGenTable`（后一次把前一次的结果盖掉）。
  if (submitLoading.value || !detailLoaded.value) return
  submitLoading.value = true
  // FE-003：通过 defineExpose 暴露的 ref 直接访问，替代 .$refs 中转
  // G7 ②：切换 tab 后对应子表单的 ref 可能尚未挂载，先 nextTick 确保已激活 tab 的 ref 就绪
  await nextTick()
  const basicForm = basicInfoRef.value?.basicInfoFormRef
  const genForm = genInfoRef.value?.genInfoFormRef
  Promise.all([basicForm, genForm].map(getFormPromise))
    .then((res) => {
      const validateResult = res.every((item) => !!item)
      if (validateResult) {
        // b126：`info` 是 ref，`info.value` 是响应式 Proxy ⇒ 直接 structuredClone 必抛
        // DataCloneError（此前异常逸出处理器，保存按钮完全无反应）。
        const genTable = clonePlain(info.value) as unknown as GenTable
        genTable.columns = columns.value
        genTable.params = {
          genView: info.value.view ? '1' : '0',
          treeCode: info.value.treeCode,
          treeName: info.value.treeName,
          treeParentCode: info.value.treeParentCode,
          parentMenuId: info.value.parentMenuId
        }
        updateGenTable(genTable)
          .then((res) => {
            if (res.code === 200) {
              modal.msgSuccess(res.msg)
              // 保存成功：先复位脏判定再离开——路由守卫不再拦截 close()
              dirtySnapshot.value = JSON.stringify({ info: info.value, columns: columns.value })
              close()
            } else {
              // 业务码失败（HTTP 200）由 request 层 errorHub toast（b324 去重：不重复弹）
              if (import.meta.env.DEV) console.error('Save rejected:', res.msg)
            }
          })
          // M3: 明确提示用户保存失败，避免静默吞错
          // b324 去重：网络/服务端错误由 errorHub 统一 toast（聚合窗口 + traceId），
          // 页面再弹 t('common.failed') 是双重报错（b125 口径）——只留 DEV 日志
          .catch((e) => {
            if (import.meta.env.DEV) console.error('Failed to save table config:', e)
          })
      } else {
        modal.msgError(t('common.formValidationFailed'))
      }
    })
    // M3: 表单校验异常不应静默
    // b126：校验/克隆阶段的异常同样必须让用户看见——此前只进 DEV 控制台，
    // 用户点"提交"后屏幕毫无反应（structuredClone 对 reactive 必抛就落在这里）。
    .catch((e) => {
      if (import.meta.env.DEV) console.error('Form validation error:', e)
      modal.msgError(t('common.failed'))
    })
    .finally(() => {
      submitLoading.value = false
    })
}

function getFormPromise(form: unknown): Promise<boolean> {
  return new Promise((resolve) => {
    // 子表单 ref 是组件实例（暴露的 basicInfoFormRef/genInfoFormRef 可能还没挂载）：
    // 这里按运行时能力判定，拿不到 validate 就按"校验失败"处理，不开空口子
    const candidate = form as { validate?: (cb: (valid: boolean) => void) => void } | null | undefined
    if (!candidate || typeof candidate.validate !== 'function') {
      resolve(false)
      return
    }
    candidate.validate((res: boolean) => {
      resolve(res)
    })
  })
}

function close(): void {
  // 回列表要带回来源页的 pageNum：只透传单个标量，重复键（数组）不能原样塞回 query
  const obj = { path: '/tool/gen', query: { t: Date.now(), pageNum: readUrlQueryScalar(route.query.pageNum) } }
  tab.closeOpenPage(obj)
}

// ---------- b324：未保存内容守卫（useUnsavedChangesGuard，与 flow/report 设计器同款） ----------
// 立案：本页整页可编辑（列注释/rustType/开关列/拖动排序/两个子表单），此前三条离开路径
// （侧栏菜单 / 页签关闭 / 刷新）全无提示，一次误点丢掉全部改动。口径与 b113 一致：
// 只有脏了才拦（快照比对，不做启发式）；保存成功后 close() 走守卫时 isDirty 已复位。
const dirtySnapshot = ref('')
const isEditDirty = () =>
  dirtySnapshot.value !== '' && JSON.stringify({ info: info.value, columns: columns.value }) !== dirtySnapshot.value
useUnsavedChangesGuard(isEditDirty, () => t('common.unsavedConfirm'))

// M5: 改用 onMounted 确保在组件挂载生命周期内执行，而非 setup 同步阶段
onMounted(() => {
  // 深链参数必须过闸门：裸 Number() 会把 100 位数字串折成 1.11e+99 并照常出网（b73 轮 16 取证）
  const tableId = toPositiveInt(route.params?.tableId)
  if (tableId === 0) {
    // b346：非法 id 显式进"参数无效"态（此前分支为空 ⇒ 空白可编辑表单 + 可保存）
    invalidParam.value = true
    return
  }
  loadDetail()
  /** 查询字典下拉列表 */
  getDictOptionselect()
    .then((response) => {
      dictOptions.value = response.data ?? []
    })
    // M3: 字典选项是"次要数据"，失败不阻断主流程；错误提示由 request 层 errorHub 统一给出
    // （b324 去重口径：页面 catch 再弹一条就是双重报错），此处只留 DEV 留痕。
    .catch((e) => {
      if (import.meta.env.DEV) console.error('Failed to load dict options:', e)
    })
})

/** 加载表详情（onMounted 首次 + 失败态的重试按钮共用；b324/b609） */
function loadDetail(): void {
  if (detailLoading.value) return
  const tableId = toPositiveInt(route.params?.tableId)
  if (tableId === 0) {
    invalidParam.value = true
    detailLoaded.value = false
    return
  }
  const ticket = loadGuard.begin()
  detailLoading.value = true
  getGenTable(tableId)
    .then((res) => {
      if (!loadGuard.isCurrent(ticket)) return
      const data = res.data as GenTableInfoResult
      columns.value = data.rows
      info.value = data.info as unknown as Record<string, unknown>
      tables.value = data.tables
      // b324：未保存守卫的脏判定基线——加载成功后存快照，离开时与当前值比对
      dirtySnapshot.value = JSON.stringify({ info: info.value, columns: columns.value })
      detailLoaded.value = true
      loadFailed.value = false
    })
    .catch((e) => {
      if (!loadGuard.isCurrent(ticket)) return
      // b324（b105 口径）：失败必须可见且阻断——切到失败态（可重试），不再停留空表单
      if (import.meta.env.DEV) console.error('Failed to load table detail:', e)
      loadFailed.value = true
      detailLoaded.value = false
    })
    .finally(() => {
      if (loadGuard.isCurrent(ticket)) detailLoading.value = false
    })
}

// 拖动排序
let sortableInstance: InstanceType<typeof Sortable> | null = null

/** 在 el-table tbody 上创建 Sortable 实例（activeName 切换后 el-table 重新挂载，需重新创建） */
function createSortable(): void {
  if (sortableInstance) {
    sortableInstance.destroy()
    sortableInstance = null
  }
  // el-table 的公开类型不带 $el（模板 ref 在运行时是组件实例）：这里按"可能带 $el 的组件实例"收窄
  const host = (dragTableRef.value as { $el?: unknown } | null)?.$el
  const element = host instanceof HTMLElement ? host.querySelector('.el-table__body > tbody') : null
  if (element) {
    sortableInstance = Sortable.create(element as HTMLElement, {
      handle: '.allowDrag',
      animation: 200,
      easing: 'cubic-bezier(0.4, 0, 0.2, 1)',
      ghostClass: 'sortable-ghost-class',
      chosenClass: 'sortable-chosen-class',
      onEnd: (evt) => {
        const targetRow = columns.value.splice(evt.oldIndex!, 1)[0]
        columns.value.splice(evt.newIndex!, 0, targetRow)
        for (const [index, col] of columns.value.entries()) {
          col.sort = index + 1
        }
      }
    })
  }
}

// activeName 切换回 columnInfo 或详情首次就绪后 el-table 挂载，需重新绑定 Sortable 实例
watch([detailLoaded, activeName], ([loaded, val]) => {
  if (loaded && val === 'columnInfo') {
    nextTick(createSortable)
  }
})

onMounted(() => {
  createSortable()
  window.addEventListener('resize', handleResize)
})

onBeforeUnmount(() => {
  loadGuard.invalidate()
  if (sortableInstance) {
    sortableInstance.destroy()
    sortableInstance = null
  }
  window.removeEventListener('resize', handleResize)
})
</script>

<style lang="scss" scoped>
:deep(.sortable-ghost-class) {
  opacity: 0.5;
  background: var(--el-color-primary-light-9);
}

:deep(.sortable-chosen-class) {
  box-shadow: 0 0 10px rgba(0, 0, 0, 0.1);
}

/* 修复 el-table 内 el-select / el-input 在窄列下文本溢出（el-select__placeholder 文本超出列宽） */
:deep(.el-table) {
  .el-select,
  .el-input,
  .el-date-editor {
    width: 100%;
  }

  .el-select__placeholder {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    display: block;
  }

  .el-select__selected-item,
  .el-select__placeholder {
    span {
      max-width: 100%;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      display: inline-block;
      vertical-align: middle;
    }
  }

  /* el-input 内容溢出 */
  .el-input__inner {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
}
</style>

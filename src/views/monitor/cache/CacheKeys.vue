<template>
  <el-row :gutter="10">
    <el-col :xs="24" :sm="24" :md="8">
      <el-card class="h-[calc(100vh-180px)]">
        <template #header>
          <Collection class="align-middle w-[1em] h-[1em]" />
          <span class="align-middle">{{ t('cache.list.title') }}</span>
          <el-button
            v-hasPermi="['monitor:cache:list']"
            class="ml-auto py-[3px]"
            link
            type="primary"
            icon="Refresh"
            :aria-label="t('common.refresh')"
            @click="refreshCacheNames()"
          ></el-button>
        </template>
        <el-alert
          v-if="listErrorBar"
          class="mb-2 cache-error-bar"
          type="error"
          :closable="false"
          show-icon
          :title="t('common.loadFailed')"
        >
          <el-button link type="primary" @click="getCacheNames()">{{ t('common.retry') }}</el-button>
        </el-alert>
        <el-alert
          v-if="namesTruncated"
          class="mb-2 cache-truncated-bar"
          type="warning"
          :closable="false"
          show-icon
          :title="t('cache.list.tip.truncated', { limit: namesLimit })"
        />
        <el-table
          v-loading="listLoading"
          :data="cacheNames"
          :height="listTableHeight"
          highlight-current-row
          @row-click="getCacheKeys"
          class="w-full"
        >
          <el-table-column :label="t('cache.list.column.id')" width="60" type="index"></el-table-column>
          <el-table-column
            :label="t('cache.list.column.name')"
            align="center"
            prop="cacheName"
            show-overflow-tooltip
            :formatter="nameFormatte"
          ></el-table-column>
          <el-table-column :label="t('cache.list.column.remark')" align="center" prop="remark" show-overflow-tooltip />
          <el-table-column
            :label="t('cache.list.column.operation')"
            width="60"
            align="center"
            class-name="small-padding fixed-width"
          >
            <template #default="scope">
              <el-button
                v-hasPermi="['monitor:cache:clearName']"
                link
                type="primary"
                icon="Delete"
                :aria-label="t('common.delete')"
                @click.stop="handleClearCacheName(scope.row)"
              ></el-button>
            </template>
          </el-table-column>
          <template #empty>
            <list-empty :load-error="listError" @retry="getCacheNames" />
          </template>
        </el-table>
      </el-card>
    </el-col>

    <el-col :xs="24" :sm="24" :md="8">
      <el-card class="h-[calc(100vh-180px)]">
        <template #header>
          <Key class="align-middle w-[1em] h-[1em]" />
          <span class="align-middle">{{ t('cache.list.keyListTitle') }}</span>
          <Transition name="fade">
            <el-button
              v-if="nowCacheName"
              v-hasPermi="['monitor:cache:list']"
              class="ml-auto py-[3px]"
              link
              type="primary"
              icon="Refresh"
              :aria-label="t('common.refresh')"
              @click="refreshCacheKeys()"
            ></el-button>
          </Transition>
        </template>
        <el-alert
          v-if="keysErrorBar"
          class="mb-2 cache-error-bar"
          type="error"
          :closable="false"
          show-icon
          :title="t('common.loadFailed')"
        >
          <el-button link type="primary" @click="getCacheKeys()">{{ t('common.retry') }}</el-button>
        </el-alert>
        <el-alert
          v-if="keysTruncated"
          class="mb-2 cache-truncated-bar"
          type="warning"
          :closable="false"
          show-icon
          :title="t('cache.list.tip.keysTruncated', { limit: keysLimit })"
        />
        <el-table
          v-loading="subLoading"
          :data="pagedCacheKeys"
          :height="keyTableHeight"
          highlight-current-row
          @row-click="onKeyRowClick"
          class="w-full"
        >
          <el-table-column
            :label="t('cache.list.keyColumn.id')"
            width="70"
            type="index"
            :index="(i: number) => (keyPage - 1) * keyPageSize + i + 1"
          ></el-table-column>
          <el-table-column
            :label="t('cache.list.keyColumn.key')"
            prop="key"
            align="center"
            show-overflow-tooltip
          ></el-table-column>
          <el-table-column
            :label="t('cache.list.keyColumn.operation')"
            width="60"
            align="center"
            class-name="small-padding fixed-width"
          >
            <template #default="scope">
              <el-button
                v-hasPermi="['monitor:cache:clearKey']"
                link
                type="primary"
                icon="Delete"
                :aria-label="t('common.delete')"
                @click.stop="handleClearCacheKey((scope.row as CacheKeyRow).key)"
              ></el-button>
            </template>
          </el-table-column>
          <template #empty>
            <list-empty :load-error="keysError" @retry="getCacheKeys()">
              <el-empty :description="nowCacheName ? t('common.empty') : t('cache.list.tip.selectCacheFirst')" />
            </list-empty>
          </template>
        </el-table>
        <pagination
          v-show="keyTotal > keyPageSize"
          v-model:page="keyPage"
          v-model:limit="keyPageSize"
          :total="keyTotal"
          :page-sizes="[50, 100, 200]"
          layout="total, sizes, prev, pager, next"
          class="mt-2"
        />
      </el-card>
    </el-col>

    <el-col :xs="24" :sm="24" :md="8">
      <el-card class="h-[calc(100vh-180px)]">
        <template #header>
          <Document class="align-middle w-[1em] h-[1em]" />
          <span class="align-middle">{{ t('cache.list.contentTitle') }}</span>
        </template>
        <Transition mode="out-in" name="fade">
          <div v-if="valueError" key="valueError" class="cache-value-error">
            <el-alert type="error" :closable="false" show-icon :title="t('common.loadFailed')">
              <el-button link type="primary" @click="retryCacheValue()">{{ t('common.retry') }}</el-button>
            </el-alert>
          </div>
          <el-form v-else-if="cacheForm.cacheKey" key="form" :model="cacheForm">
            <el-row :gutter="32">
              <el-col :offset="1" :span="22">
                <el-form-item :label="t('cache.list.form.name')" prop="cacheName">
                  <el-input v-model="cacheForm.cacheName" readonly :maxlength="100" />
                </el-form-item>
              </el-col>
              <el-col :offset="1" :span="22">
                <el-form-item :label="t('cache.list.form.key')" prop="cacheKey">
                  <el-input v-model="cacheForm.cacheKey" readonly :maxlength="100" />
                </el-form-item>
              </el-col>
              <el-col :offset="1" :span="22">
                <el-form-item :label="t('cache.list.form.content')" prop="cacheValue">
                  <el-input
                    v-model="cacheForm.cacheValue"
                    type="textarea"
                    :rows="8"
                    readonly
                    :maxlength="500"
                    show-word-limit
                  />
                </el-form-item>
              </el-col>
            </el-row>
          </el-form>
          <div
            v-else-if="valueLoading"
            key="loading"
            v-loading="valueLoading"
            :element-loading-text="t('common.loading')"
            aria-busy="true"
            class="min-h-[160px]"
          ></div>
          <el-empty v-else key="empty" :description="t('cache.list.tip.selectKeyFirst')" :image-size="80" />
        </Transition>
      </el-card>
    </el-col>
  </el-row>
</template>

<script setup lang="ts" name="CacheKeys">
import { Collection, Key, Document } from '@element-plus/icons-vue'
import { listCacheName, listCacheKey, getCacheValue, clearCacheName, clearCacheKey } from '@/api/monitor/cache'
import { createLatestGuard } from '@/composables/latestRequest'
import { useRowActionGuard } from '@/composables/useRowActionGuard'
import { clampPageToRowCount } from '@/composables/useCrudTable'
import type { SysCache } from '@/types/api/monitor/cache'
import modal from '@/plugins/modal'

const props = defineProps<{ active: boolean }>()

const { t } = useI18n()

/**
 * 三个取数各一枚守卫：这一页的三层是**嵌套选择**（缓存名 → 该名的键 → 某个键的值），
 * 共用一枚会让"换一个缓存名"把在飞的键值请求判成过期（反之亦然）——三个问题的
 * "最后一次"不是同一次（b119 实例独立）。
 *
 * 立的案：快速连点两个缓存名时，先发的 `listCacheKey` 后到，会把**上一个缓存名**的键
 * 列表画在刚选中的名字下面；连点两行键值同理，右侧详情会挂着 A 键的值而高亮在 B 键上，
 * 而"清除"按钮按的是当前选中项 ⇒ 屏幕上看见的是 A、动的是 B。
 */
const nameGuard = createLatestGuard()
const keysGuard = createLatestGuard()
const valueGuard = createLatestGuard()

// ====== 键管理数据 ======
// 键列表的一行：EP 的表格行是"记录"（`DefaultRow = Record<PropertyKey, any>`），
// 裸字符串在类型上不是记录，`:data` / `@row-click` / `:formatter` 三处都会失效。
// 数据形状因此在这里与组件契约对齐：接口给 `string[]`，进表格时映射成记录，语义不变。
interface CacheKeyRow {
  key: string
}

interface CacheForm {
  cacheName?: string
  cacheKey?: string
  cacheValue?: string
}

const cacheNames = shallowRef<SysCache[]>([])
// b310：后端只扫前 N 个键（默认 5000）。截断时页面必须说明"这不是全部"，
// 否则"缓存只有 5000 个键"会成为一个看起来合理、实际错误的结论。
const namesTruncated = ref(false)
const namesLimit = ref(0)
// 键列表面板同样是扫描型列表（单前缀最多 5000 键），截断时必须说明
const keysTruncated = ref(false)
const keysLimit = ref(0)
const cacheKeys = shallowRef<CacheKeyRow[]>([])
/**
 * b339：单前缀最多 5000 键，直接把全量塞给 el-table 会一次性创建 5000×3 个单元格，
 * 主线程阻塞数秒（低配机明显卡顿），清除按钮也跟着变慢。这里做**前端切片**：
 * 取数仍是全量（清除/搜索需要全集），只把当前页交给表格渲染。
 */
const keyPage = ref(1)
const keyPageSize = ref(100)
const keyTotal = computed(() => cacheKeys.value.length)
const pagedCacheKeys = computed(() => {
  const start = (keyPage.value - 1) * keyPageSize.value
  return cacheKeys.value.slice(start, start + keyPageSize.value)
})
/**
 * b481：本地切片分页的**页码收敛**。
 *
 * 立案形态：`handleClearCacheKey` 清除成功后会调 `getCacheKeys()`（**无参** ⇒
 * `targetChanged === false` ⇒ 不重置 `keyPage`），而清除让 `cacheKeys` 变短。
 * 末页最后一条被清掉后 `keyPage` 越界 ⇒ `pagedCacheKeys` 是空数组，表格显示
 * 「暂无数据」而前面还有数据——服务端分页的空页回退（`pageAfterEmptyResult`）
 * 看不见这种越界：行数仍非 0，只是不再填满当前页。
 *
 * 与 `monitor/online/index.vue` 同形（那里用同一个 `clampPageToRowCount`）。
 * 同时盯 `keyPageSize`：改每页条数也会让当前页越界。
 */
watch([cacheKeys, keyPageSize], () => {
  keyPage.value = clampPageToRowCount(keyPage.value, cacheKeys.value.length, keyPageSize.value)
})
/** 分页器出现时给表格让出高度，避免卡片内溢出 */
const keyTableHeight = computed(() =>
  keyTotal.value > keyPageSize.value ? Math.max(200, listTableHeight.value - 46) : listTableHeight.value
)
// 失败态与"暂无数据"分形（网络故障时不能显示"没有缓存"）
const listError = ref(false)
const keysError = ref(false)
// 非空列表刷新失败：保留旧数据，用顶部错误条说明"这是旧数据"（N-90-4）
const listErrorBar = computed(() => listError.value && cacheNames.value.length > 0)
const keysErrorBar = computed(() => keysError.value && cacheKeys.value.length > 0)
// 右侧详情：失败时必须清掉上一个键的内容，否则页面会把 A 的值挂在 B 名下
const valueError = ref(false)
const valueLoading = ref(false)
const lastValueKey = ref('')
// 历史遗留修复：模板曾绑定不存在的 nameFormatte/keyFormatte（undefined，el-table 静默回退
// 默认渲染，行为=原样显示 prop/行值）。补上等价显式实现，消除悬空引用。
function nameFormatte(row: SysCache): string {
  return row?.cacheName ?? ''
}
const cacheForm = ref<CacheForm>({})
const listLoading = ref<boolean>(false)
const subLoading = ref<boolean>(false)
const nowCacheName = ref<string>('')
const listTableHeight = ref<number>(window.innerHeight - 260)

function handleListResize(): void {
  listTableHeight.value = window.innerHeight - 260
}

function getCacheNames(): Promise<boolean> {
  const ticket = nameGuard.begin()
  listLoading.value = true
  return listCacheName()
    .then((response) => {
      // 被更晚一次取数接管：这一发的结果已经不在屏上了，不得替它宣布"刷新成功"
      // （成功提示由调用方按结局弹；更晚那一发会给出它自己的结局）。
      if (!nameGuard.isCurrent(ticket)) return false
      listError.value = false
      cacheNames.value = response.data?.rows ?? []
      namesTruncated.value = response.data?.truncated === true
      namesLimit.value = response.data?.limit ?? 0
      return true
    })
    .catch(() => {
      if (!nameGuard.isCurrent(ticket)) return false
      listError.value = true
      return false
    })
    .finally(() => {
      if (nameGuard.isCurrent(ticket)) listLoading.value = false
    })
}

async function refreshCacheNames(): Promise<void> {
  // 提示必须跟着请求结果：先弹"刷新成功"再发请求，失败时用户会以为数据已更新
  if (await getCacheNames()) {
    modal.msgSuccess(t('cache.list.tip.refreshSuccess'))
  }
}

/**
 * 清理类动作的同步互斥（b157 项 8）。
 *
 * 改造前这两个处理器是 `modal.confirm(...).then(() => clearXxx(...))`：弹框之前没有任何占位，
 * 连点会弹两个确认框、各清一遍，第二次的结局是一条与"已经成功"无关的失败提示。
 * 键取真正被清理的对象（不同缓存名/缓存键互不阻塞），取消确认由守卫自己释放、不落动作。
 */
const { guarded: guardClear } = useRowActionGuard<string>()

function handleClearCacheName(row: SysCache): void {
  const name = row.cacheName ?? ''
  if (name === '') return
  void guardClear(
    `name:${name}`,
    () => modal.confirm(t('cache.list.tip.confirmClearName', { name })),
    async () => {
      await clearCacheName(name)
      modal.msgSuccess(t('cache.list.tip.clearNameSuccess', { name }))
      getCacheKeys()
    }
  )
}

function getCacheKeys(row?: SysCache): Promise<boolean> {
  const cacheName = (row !== undefined ? row.cacheName : nowCacheName.value) ?? ''
  if (cacheName === '') {
    return Promise.resolve(false)
  }
  const ticket = keysGuard.begin()
  // 换目标时旧键不属于新目标，必须先清；同目标刷新失败则保留旧键并用顶部错误条说明
  const targetChanged = cacheName !== nowCacheName.value
  if (targetChanged) {
    cacheKeys.value = []
    keysError.value = false
    keysTruncated.value = false
    keyPage.value = 1
  }
  subLoading.value = true
  // 选中即记住目标：失败后「重试」要能重发同一个缓存名（等成功再记会让重试按钮空转）
  nowCacheName.value = cacheName
  return listCacheKey(cacheName)
    .then((response) => {
      // 连点两个缓存名：先发的响应后到会把上一个名的键列表画在当前名下面
      // （"看见 A 的键、清除按钮作用在 B 上"就是这一族）。
      if (!keysGuard.isCurrent(ticket)) return false
      keysError.value = false
      cacheKeys.value = (response.data?.rows ?? []).map((key) => ({ key }))
      keysTruncated.value = response.data?.truncated === true
      keysLimit.value = response.data?.limit ?? 0
      return true
    })
    .catch(() => {
      if (!keysGuard.isCurrent(ticket)) return false
      keysError.value = true
      if (targetChanged) cacheKeys.value = []
      return false
    })
    .finally(() => {
      if (keysGuard.isCurrent(ticket)) subLoading.value = false
    })
}

async function refreshCacheKeys(): Promise<void> {
  if (await getCacheKeys()) {
    modal.msgSuccess(t('cache.list.tip.refreshKeySuccess'))
  }
}

function handleClearCacheKey(cacheKey: string): void {
  void guardClear(
    `key:${cacheKey}`,
    () => modal.confirm(t('cache.list.tip.confirmClearKey', { key: cacheKey })),
    async () => {
      await clearCacheKey(cacheKey)
      modal.msgSuccess(t('cache.list.tip.clearKeySuccess', { key: cacheKey }))
      getCacheKeys()
    }
  )
}

function onKeyRowClick(row: CacheKeyRow): void {
  handleCacheValue(row.key)
}

function handleCacheValue(cacheKey: string): void {
  const ticket = valueGuard.begin()
  lastValueKey.value = cacheKey
  valueError.value = false
  // 清掉旧值再发请求：失败时右侧不得继续显示上一个键的内容（页面在骗人）
  cacheForm.value = {}
  valueLoading.value = true
  getCacheValue(nowCacheName.value, cacheKey)
    .then((response) => {
      // 连点两行键值：旧响应后到会把 A 键的值挂在 B 键名下（右侧详情与高亮行不是同一个键）
      if (!valueGuard.isCurrent(ticket)) return
      // b372：200 + 空负载（键在读取窗口内被删）不得把 null 写进 cacheForm——
      // 模板的 `v-else-if="cacheForm.cacheKey"` 会抛错，整块面板被 ErrorBoundary 接管。
      const data = response.data
      if (!data || typeof data !== 'object') {
        cacheForm.value = {}
        valueError.value = true
        return
      }
      cacheForm.value = data
    })
    .catch(() => {
      if (!valueGuard.isCurrent(ticket)) return
      valueError.value = true
    })
    .finally(() => {
      if (valueGuard.isCurrent(ticket)) valueLoading.value = false
    })
}

function retryCacheValue(): void {
  if (lastValueKey.value !== '') {
    handleCacheValue(lastValueKey.value)
  }
}

// 切换到键管理 Tab 时首次加载
watch(
  () => props.active,
  (val: boolean) => {
    if (val && cacheNames.value.length === 0 && !listLoading.value) {
      getCacheNames()
    }
  }
)

onMounted(() => {
  window.addEventListener('resize', handleListResize)
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', handleListResize)
})
</script>

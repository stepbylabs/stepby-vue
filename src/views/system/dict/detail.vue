<template>
  <el-drawer v-model="visible" direction="rtl" size="min(80%, 700px)" append-to-body>
    <!-- 自定义标题 -->
    <template #header>
      <div class="flex items-center">
        <el-icon class="mr-2 text-[var(--el-color-primary)]"><List /></el-icon>
        <span class="drawer-head-name text-base font-semibold mr-2">{{ row?.dictName }}</span>
        <span class="drawer-head-type text-sm font-mono">{{ row?.dictType }}</span>
      </div>
    </template>

    <div class="px-5 pb-5">
      <Transition mode="out-in" name="fade">
        <!-- 加载中 -->
        <div
          v-if="loading"
          key="loading"
          class="drawer-loading flex items-center justify-center h-[120px] text-[13px] gap-2"
        >
          <el-icon class="is-loading"><Loading /></el-icon>
          <span>{{ t('dict.detail.loading') }}</span>
        </div>

        <!-- 加载失败：不得显示成"暂无数据"（b134） -->
        <div v-else-if="loadFailed" key="error" class="py-[40px]">
          <el-alert
            type="error"
            :closable="false"
            show-icon
            :title="t('dict.detail.loadFailed')"
            data-test="dict-detail-load-error"
          >
            <el-button link type="primary" @click="loadData">{{ t('common.retry') }}</el-button>
          </el-alert>
        </div>

        <!-- 空数据 -->
        <el-empty
          v-else-if="!dataList.length"
          key="empty"
          :description="t('dict.detail.noData')"
          :image-size="60"
          class="py-[60px]"
        />

        <div v-else key="content">
          <!-- 统计卡片 -->
          <div v-if="statsTruncated" class="form-tip-block mb-2" data-test="dict-detail-stats-truncated">
            {{ t('dict.detail.statsTruncated', { count: dataList.length, total: statsTotal }) }}
          </div>
          <el-row :gutter="12" class="mb-4">
            <el-col :span="disabledCount > 0 ? 8 : 12">
              <div class="stat-card rounded-md py-2.5 px-3.5 text-center">
                <div class="stat-num text-[22px] font-bold">{{ statsTotal }}</div>
                <div class="stat-label text-[12px] mt-1">{{ t('dict.detail.total') }}</div>
              </div>
            </el-col>
            <el-col :span="disabledCount > 0 ? 8 : 12">
              <div class="stat-card rounded-md py-2.5 px-3.5 text-center">
                <div class="stat-num success text-[22px] font-bold">{{ normalCount }}</div>
                <div class="stat-label text-[12px] mt-1">{{ t('dict.detail.normal') }}</div>
              </div>
            </el-col>
            <el-col v-if="disabledCount > 0" :span="8">
              <div class="stat-card rounded-md py-2.5 px-3.5 text-center">
                <div class="stat-num danger text-[22px] font-bold">{{ disabledCount }}</div>
                <div class="stat-label text-[12px] mt-1">{{ t('dict.detail.disabled') }}</div>
              </div>
            </el-col>
          </el-row>

          <!-- 数据列表 -->
          <TransitionGroup name="list" tag="div" class="dict-list">
            <div
              v-for="item in dataList"
              :key="item.dictCode"
              class="dict-item grid grid-cols-3 rounded-md overflow-hidden mb-2"
            >
              <div class="dict-cell grid grid-cols-[70px_1fr]">
                <div class="dict-cell-key">{{ t('dict.detail.label') }}</div>
                <div class="dict-cell-val flex items-center text-[13px] break-all py-[9px] px-3.5">
                  <el-tag
                    v-if="item.listClass && item.listClass !== 'default'"
                    :type="tagType(item.listClass)"
                    size="small"
                  >
                    {{ item.dictLabel }}
                  </el-tag>
                  <span v-else>{{ item.dictLabel }}</span>
                </div>
              </div>
              <div class="dict-cell grid grid-cols-[70px_1fr]">
                <div class="dict-cell-key">{{ t('dict.detail.value') }}</div>
                <div class="dict-cell-val flex items-center text-[13px] break-all py-[9px] px-3.5">
                  {{ item.dictValue }}
                </div>
              </div>
              <div class="dict-cell grid grid-cols-[70px_1fr]">
                <div class="dict-cell-key">{{ t('dict.detail.status') }}</div>
                <div class="dict-cell-val flex items-center text-[13px] break-all py-[9px] px-3.5">
                  <!-- b440：与全站其它列表同尺，取 `sys_normal_disable` 字典。
                       这里是字典数据自己的状态，用的正是同一套 0/1 域，
                       却手写了第三份 `status === '0' ? 正常 : 停用` 文案。
                       b445：色档同样走字典的 elTagType（此前手写二元）。 -->
                  <el-tag :type="selectDictTagType(sys_normal_disable, item.status)" size="small">
                    {{ selectDictLabel(sys_normal_disable, item.status) || '-' }}
                  </el-tag>
                </div>
              </div>
            </div>
          </TransitionGroup>
        </div>
      </Transition>
    </div>
  </el-drawer>
</template>

<script setup lang="ts">
import { listData } from '@/api/system/dict/data'
import type { SysDictData, SysDictType } from '@/types/api/system/dict'
import { createLatestGuard } from '@/composables/latestRequest'
import { fetchAllPages } from '@/utils/paging'
import { useDict } from '@/utils/dict'
import { selectDictLabel, selectDictTagType } from '@/utils/stepby'

const { t } = useI18n()
// b440：状态列与全站其它列表同尺——统一取 `sys_normal_disable` 字典
const { sys_normal_disable } = useDict('sys_normal_disable')

const props = defineProps<{ row: SysDictType | null }>()

/**
 * 字典数据里的 `listClass` 是后端投递的自由字符串（EP 的 el-tag 只认五个值）。
 * 值域外的值不能让 `:type` 收到——el-tag 会把它当未知类型渲染；这里按"没有类型"（默认色）处理。
 */
function tagType(listClass: string | undefined): 'primary' | 'success' | 'info' | 'warning' | 'danger' | undefined {
  if (listClass === 'primary' || listClass === 'success' || listClass === 'info') return listClass
  if (listClass === 'warning' || listClass === 'danger') return listClass
  return undefined
}

const visible = defineModel<boolean>('visible', { default: false })

const loading = ref<boolean>(false)
const loadFailed = ref<boolean>(false)
const dataList = ref<SysDictData[]>([])
/** 真实总数（服务端 total）；统计卡不得再拿"这一页的行数"冒充总数（b134） */
const statsTotal = ref<number>(0)
/** 全量拉取撞到硬上限：统计只覆盖前 N 条，必须如实告诉用户 */
const statsTruncated = ref<boolean>(false)
const loadGuard = createLatestGuard()

const normalCount = computed(() => dataList.value.filter((r: SysDictData) => r.status === '0').length)
const disabledCount = computed(() => dataList.value.filter((r: SysDictData) => r.status !== '0').length)

watch(
  visible,
  (val: boolean) => {
    if (val) {
      loadData()
    } else {
      loadGuard.invalidate()
      dataList.value = []
      loadFailed.value = false
      statsTotal.value = 0
      statsTruncated.value = false
    }
  },
  // 抽屉以「已打开」状态挂载时也要取数（immediate 让 watch 与挂载时机的耦合消失）
  { immediate: true }
)

function loadData() {
  const dictType = props.row?.dictType
  if (!dictType) return
  const ticket = loadGuard.begin()
  loading.value = true
  loadFailed.value = false
  dataList.value = []
  // 统计必须基于全量：此前只取前 50 行，却在卡片上把它当"共计条目"（b134）
  fetchAllPages((pageNum, pageSize) => listData({ dictType, pageNum, pageSize }))
    .then((res) => {
      if (!loadGuard.isCurrent(ticket)) return
      dataList.value = res.rows
      statsTotal.value = res.total
      statsTruncated.value = res.truncated
    })
    .catch(() => {
      if (!loadGuard.isCurrent(ticket)) return
      // 读失败不得落成"暂无字典数据"：抽屉里明确失败 + 重试
      dataList.value = []
      statsTotal.value = 0
      statsTruncated.value = false
      loadFailed.value = true
    })
    .finally(() => {
      if (loadGuard.isCurrent(ticket)) loading.value = false
    })
}
</script>

<style scoped>
/* P1 修复: 移除硬编码 fallback 颜色，直接使用 Element Plus CSS 变量适配暗色模式 */
.drawer-head-name {
  color: var(--el-text-color-primary);
}
.drawer-head-type {
  color: var(--el-text-color-secondary);
}
.drawer-loading {
  color: var(--el-text-color-secondary);
}
/* 统计口径提示：必须显眼（b134：截断不能被当成"全量统计"读） */
.form-tip-block {
  font-size: 12px;
  line-height: 1.4;
  color: var(--el-color-warning);
}
.stat-card {
  background: var(--el-fill-color-light);
  border: 1px solid var(--el-border-color-lighter);
  transition:
    background-color 0.25s ease,
    border-color 0.25s ease,
    transform 0.2s ease;
}
.stat-num {
  color: var(--el-text-color-primary);
}
.stat-num.success {
  color: var(--el-color-success);
}
.stat-num.danger {
  color: var(--el-color-danger);
}
.stat-label {
  color: var(--el-text-color-secondary);
}
.dict-item {
  border: 1px solid var(--el-border-color-lighter);
  transition:
    background-color 0.25s ease,
    border-color 0.25s ease,
    transform 0.2s ease;

  &:hover {
    background-color: var(--el-fill-color-light);
    border-color: var(--el-color-primary-light-5);
    transform: translateX(2px);
  }
}
.dict-cell {
  border-right: 1px solid var(--el-border-color-lighter);
}
.dict-cell:last-child {
  border-right: 0;
}
.dict-cell-key {
  padding: 9px 14px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
  background: var(--el-fill-color-light);
  border-right: 1px solid var(--el-border-color-lighter);
}
.dict-cell-val {
  color: var(--el-text-color-primary);
}
</style>

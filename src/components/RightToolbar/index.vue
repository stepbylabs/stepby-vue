<template>
  <div class="top-right-btn" :style="style">
    <el-row>
      <el-tooltip
        class="item"
        effect="dark"
        :content="showSearch ? t('rightToolbar.hideSearch') : t('rightToolbar.showSearch')"
        placement="top"
        v-if="search"
      >
        <!-- search 为 prop 名（是否显示检索图标），此前误写为 "searc" 导致按钮永不渲染 -->
        <el-button
          circle
          icon="Search"
          :aria-label="showSearch ? t('rightToolbar.hideSearch') : t('rightToolbar.showSearch')"
          :aria-expanded="showSearch"
          @click="toggleSearch()"
        />
      </el-tooltip>
      <el-tooltip class="item" effect="dark" :content="t('rightToolbar.refresh')" placement="top">
        <el-button circle icon="Refresh" :aria-label="t('rightToolbar.refresh')" @click="refresh()" />
      </el-tooltip>
      <!-- TierA-6: 表格打印 -->
      <el-tooltip class="item" effect="dark" :content="t('printTable.print')" placement="top" v-if="showPrint">
        <el-button circle icon="Printer" :aria-label="t('printTable.print')" @click="handlePrint()" />
      </el-tooltip>
      <el-tooltip
        class="item"
        effect="dark"
        :content="t('rightToolbar.columns')"
        placement="top"
        v-if="Object.keys(columns).length > 0"
      >
        <el-button
          circle
          icon="Menu"
          :aria-label="t('rightToolbar.columns')"
          @click="showColumn()"
          v-if="showColumnsType === 'transfer'"
        />
        <el-dropdown trigger="click" :hide-on-click="false" class="pl-3" v-if="showColumnsType === 'checkbox'">
          <el-button circle icon="Menu" :aria-label="t('rightToolbar.columns')" />
          <template #dropdown>
            <el-dropdown-menu>
              <!-- 全选/反选 按钮 -->
              <el-dropdown-item>
                <el-checkbox :indeterminate="isIndeterminate" :model-value="isChecked" @change="toggleCheckAll">
                  {{ t('rightToolbar.columnDisplay') }}
                </el-checkbox>
              </el-dropdown-item>
              <div class="check-line w-[90%] h-px bg-border my-[3px] mx-auto"></div>
              <template v-for="(item, key) in columns" :key="item.key">
                <el-dropdown-item>
                  <!-- b173：checkbox emit 是宽松联合；本组件的值恒为 boolean，$event === true 收窄 -->
                  <el-checkbox
                    :model-value="item.visible"
                    @change="checkboxChange($event === true, key)"
                    @update:model-value="item.visible = $event === true"
                    :label="item.label"
                  />
                </el-dropdown-item>
              </template>
            </el-dropdown-menu>
          </template>
        </el-dropdown>
      </el-tooltip>
    </el-row>
    <el-dialog :title="t('rightToolbar.showHideTitle')" v-model="open" append-to-body destroy-on-close>
      <el-transfer
        :titles="[t('rightToolbar.show'), t('rightToolbar.hide')]"
        v-model="value"
        :data="transferData"
        @change="dataChange"
      ></el-transfer>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import cache from '@/plugins/cache'
import { printTable, type PrintColumn } from '@/utils/printTable'
import { reportPersistUnavailable, reportPersistWrite } from '@/utils/persistResult'
import type { TableShowColumns } from '@/types/api/common'

/** 列项（扩展 TableShowColumns，增加 key/prop 用于打印与筛选） */
interface TableColumnItem extends TableShowColumns {
  key?: string | number
  prop?: string
}
/** columns 可能是数组或对象 */
type ColumnsProp = TableColumnItem[] | Record<string, TableColumnItem>

const { t } = useI18n()

const props = defineProps({
  /* 是否显示检索条件 */
  showSearch: {
    type: Boolean,
    default: true
  },
  /* 显隐列信息（数组格式、对象格式） */
  columns: {
    type: [Array, Object],
    default: () => ({})
  },
  /* 是否显示检索图标 */
  search: {
    type: Boolean,
    default: true
  },
  /* 显隐列类型（transfer穿梭框、checkbox复选框） */
  showColumnsType: {
    type: String,
    default: 'checkbox'
  },
  /* 右外边距 */
  gutter: {
    type: Number,
    default: 10
  },
  /* 列显隐状态记忆的 localStorage key（传入则启用记忆，不传则不记忆） */
  storageKey: {
    type: String,
    default: ''
  },
  /* TierA-6: 是否显示打印按钮 */
  showPrint: {
    type: Boolean,
    default: false
  },
  /* TierA-6: 打印的表格数据（rows） */
  printData: {
    type: Array,
    default: () => []
  },
  /* TierA-6: 打印的表格标题 */
  printTitle: {
    type: String,
    default: ''
  },
  /* TierA-6: 是否由父组件自定义打印逻辑（true 时仅触发 print 事件，不走默认打印） */
  customPrint: {
    type: Boolean,
    default: false
  }
})

const emits = defineEmits(['update:showSearch', 'queryTable', 'print'])

// 显隐数据（el-transfer 的 key 是 `string | number`，这里如实跟随，不窄化成 number）
const value = ref<Array<string | number>>([])
// 是否显示弹出层
const open = ref(false)

const style = computed(() => {
  const ret: Record<string, string> = {}
  if (props.gutter) {
    ret.marginRight = `${props.gutter / 2}px`
  }
  return ret
})

// 是否全选/半选 状态（只读 computed，实际变更由 toggleCheckAll 处理）
const isChecked = computed(() =>
  Array.isArray(props.columns)
    ? props.columns.every((col: TableShowColumns) => col.visible)
    : Object.values(props.columns).every((col) => (col as TableShowColumns).visible)
)
const isIndeterminate = computed(() =>
  Array.isArray(props.columns)
    ? props.columns.some((col: TableShowColumns) => col.visible) && !isChecked.value
    : Object.values(props.columns).some((col) => (col as TableShowColumns).visible) && !isChecked.value
)
const transferData = computed(() => {
  const columns = props.columns as ColumnsProp
  return Array.isArray(columns)
    ? columns.map((item: TableColumnItem, index: number) => ({ key: index, label: item.label }))
    : Object.keys(columns).map((key, index) => ({ key: index, label: columns[key].label }))
})

// 搜索切换：动画由父组件的 <Transition name="expand-fade"> 接管
function toggleSearch(): void {
  emits('update:showSearch', !props.showSearch)
}

// 刷新
function refresh(): void {
  emits('queryTable')
}

// TierA-6: 表格打印
function handlePrint(): void {
  // 始终触发 print 事件（父组件未监听则无副作用）
  emits('print')
  // 若父组件自定义打印逻辑，则跳过默认打印
  if (props.customPrint) {
    return
  }
  // 默认行为：使用 printData + columns 构建打印内容
  const printColumns: PrintColumn[] = []
  const columns = props.columns as ColumnsProp
  if (Array.isArray(columns)) {
    columns.forEach((col: TableColumnItem) => {
      if (col.visible !== false) {
        printColumns.push({ label: col.label, prop: col.prop || String(col.key ?? '') })
      }
    })
  } else {
    Object.keys(columns).forEach((key) => {
      const col = columns[key]
      if (col && col.visible !== false) {
        printColumns.push({ label: col.label, prop: col.prop || key })
      }
    })
  }
  printTable({
    title: props.printTitle || document.title,
    columns: printColumns,
    // 运行时声明只能给出 `unknown[]`；printTable 只按列 prop 取字段，无法在这里得到逐行形状
    data: props.printData as Record<string, unknown>[]
  })
}

// 右侧列表元素变化
function dataChange(data: Array<string | number>): void {
  const columns = props.columns as ColumnsProp
  if (Array.isArray(columns)) {
    // b558：transferData 的 key 恒为数组下标（见下方 computed），data 里存的是下标；
    // 旧实现拿 `col.key` 去 parseInt 后比较——当列 key 是字符串（如 'userName'）时
    // parseInt 得 NaN，data.includes(NaN) 恒 false，穿梭框勾选隐藏不了任何数组列。
    const hiddenIndexes = new Set(
      data.filter((item): item is number => typeof item === 'number' && Number.isInteger(item))
    )
    columns.forEach((col: TableColumnItem, index: number) => {
      col.visible = !hiddenIndexes.has(index)
    })
  } else {
    Object.keys(columns).forEach((key, index) => {
      columns[key].visible = !data.includes(index)
    })
  }
  saveStorage()
}

// 打开显隐列dialog
function showColumn(): void {
  open.value = true
}

// 如果传入了 storageKey，从 localStorage 恢复列显隐状态
if (props.storageKey) {
  // `cache.local.getJSON` 不抛错（脏数据由通道自己清理并返回 null），所以原先的 try/catch
  // 是结构上不可达的分支；"读不到"与"读不出来"要分开说，后者用存储可用性判定（㊷①）。
  const saved = cache.local.getJSON(props.storageKey) as Record<string, unknown> | null
  if (saved && typeof saved === 'object') {
    const columns = props.columns as ColumnsProp
    if (Array.isArray(columns)) {
      columns.forEach((col: TableColumnItem, index: number) => {
        // b502：只接受真实布尔。`"false"` / 0 / 对象都是脏值，as boolean 会把
        // 字符串 "false" 当 truthy，导致用户明明取消过勾选、下次却仍显示该列。
        if (typeof saved[index] === 'boolean') col.visible = saved[index]
      })
    } else {
      Object.keys(columns).forEach((key) => {
        if (typeof saved[key] === 'boolean') columns[key].visible = saved[key]
      })
    }
  } else {
    // 没有可读出的记忆时，只有存储**确实不可用**才提示——从没有勾选过列的用户不该被通知"设置丢了"
    reportPersistUnavailable(props.storageKey)
  }
}
if (props.showColumnsType === 'transfer') {
  // transfer穿梭显隐列初始默认隐藏列
  const columns = props.columns as ColumnsProp
  if (Array.isArray(columns)) {
    columns.forEach((col: TableColumnItem, index: number) => {
      if (col.visible === false) value.value.push(index)
    })
  } else {
    Object.keys(columns).forEach((key, index) => {
      if (columns[key].visible === false) value.value.push(index)
    })
  }
}

// 单勾选（key 由模板 v-for 给出：数组列是下标 number、对象列是键名 string）
function checkboxChange(event: boolean, key: string | number): void {
  const columns = props.columns as ColumnsProp
  if (Array.isArray(columns)) {
    // b558：v-for 遍历数组时 key 是下标而非列的 `key` 字段；旧实现按
    // `String(item.key) === String(index)` 查找，字符串键列永远匹配不到 ⇒ 勾选无反应。
    // 优先把入参当下标解释（内部模板走这条），越界/显式传列 key 时再按字段值兜底。
    let col: TableColumnItem | undefined
    if (typeof key === 'number' && Number.isInteger(key) && columns[key]) {
      col = columns[key]
    } else if (typeof key === 'string' && /^\d+$/.test(key) && columns[Number(key)]) {
      col = columns[Number(key)]
    } else {
      col = columns.find((item: TableColumnItem) => String(item.key) === String(key))
    }
    if (col) {
      col.visible = event
    }
  } else {
    columns[String(key)].visible = event
  }
  saveStorage()
}

// 切换全选/反选
function toggleCheckAll(): void {
  const newValue = !isChecked.value
  if (Array.isArray(props.columns)) {
    props.columns.forEach((col: TableShowColumns) => (col.visible = newValue))
  } else {
    Object.values(props.columns).forEach((col) => ((col as TableShowColumns).visible = newValue))
  }
  saveStorage()
}

// 将当前列显隐状态持久化到 localStorage
function saveStorage(): boolean {
  if (!props.storageKey) return true
  const state: { [key: string]: boolean } = {}
  const columns = props.columns as ColumnsProp
  if (Array.isArray(columns)) {
    columns.forEach((col: TableShowColumns, index: number) => {
      state[index] = col.visible
    })
  } else {
    Object.keys(columns).forEach((key) => {
      state[key] = columns[key].visible
    })
  }
  // 勾选本身是当场生效的界面态，保留给用户；这里消费的是"下次访问还记不记得"这个承诺（b126 ⑤）：
  // 写不进去时必须说一句话，否则未勾选的列下次全回来，用户完全不知道原因。
  return reportPersistWrite(props.storageKey, cache.local.setJSON(props.storageKey, state)) === 'ok'
}
</script>

<style lang="scss" scoped>
:deep(.el-transfer__button) {
  border-radius: 50%;
  display: block;
  margin-left: 0px;
}
:deep(.el-transfer__button:first-child) {
  margin-bottom: 10px;
}
:deep(.el-dropdown-menu__item) {
  line-height: 30px;
  padding: 0 17px;
}
</style>

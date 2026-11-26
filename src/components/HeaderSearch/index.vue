<template>
  <div class="header-search">
    <!-- 搜索入口：原先是挂 @click 的 svg-icon（渲染成 <svg>），键盘完全到不了。
         补 role=button + tabindex + 回车/空格（b89 项 9）。`@click.stop` 保留：
         它在 Navbar 的 flex 容器里，去掉会让冒泡语义发生变化。 -->
    <svg-icon
      class-name="search-icon"
      icon-class="search"
      role="button"
      tabindex="0"
      :aria-label="t('headerSearch.openAriaLabel')"
      @click.stop="click"
      @keydown.enter.prevent="click"
      @keydown.space.prevent="click"
    />
    <el-dialog
      v-model="show"
      width="600"
      @close="close"
      @opened="onDialogOpened"
      :show-close="false"
      append-to-body
      destroy-on-close
    >
      <el-input
        v-model="search"
        ref="headerSearchSelectRef"
        size="large"
        @input="querySearch"
        prefix-icon="Search"
        :placeholder="t('headerSearch.placeholderWithData')"
        :aria-label="t('headerSearch.placeholderWithData')"
        :maxlength="100"
        clearable
        v-bind="comboboxAttrs"
        @keyup.enter="selectActiveResult"
        @keydown.up.prevent="navigateResult('up')"
        @keydown.down.prevent="navigateResult('down')"
      ></el-input>

      <div class="result-count" v-if="search && options.length > 0">
        {{ t('headerSearch.resultCount', { count: options.length }) }}
      </div>

      <div class="result-wrap">
        <el-scrollbar>
          <Transition mode="out-in" name="fade">
            <TransitionGroup
              v-if="options.length > 0"
              name="list"
              tag="div"
              key="list"
              :id="listboxId"
              role="listbox"
              :aria-label="t('headerSearch.placeholderWithData')"
            >
              <div
                class="search-item"
                tabindex="0"
                role="option"
                :id="optionId(index)"
                :aria-selected="index === activeIndex"
                v-for="(item, index) in options"
                :key="item.key ?? item.path"
                :class="{ 'is-active': index === activeIndex }"
                :style="activeStyle(index)"
                :aria-label="t('headerSearch.menuAriaLabel', { title: item.title.join(' / ') })"
                @mouseenter="activeIndex = index"
                @mouseleave="activeIndex = -1"
                @click="change(item)"
                @keydown.enter.prevent="change(item)"
                @keydown.space.prevent="change(item)"
              >
                <div class="left">
                  <svg-icon class="menu-icon" :icon-class="item.icon" />
                </div>
                <!-- 原 @click 挂在这一层（只有文字区域可点，左侧图标与右侧回车提示点了没反应）。
                     上移到整行 ⇒ 鼠标命中区与"看上去是一个可点的行"这一视觉承诺一致（b89 项 9）。 -->
                <div class="search-info">
                  <div class="menu-title" v-html="highlightText(item.title.join(' / '))"></div>
                  <div class="menu-path">
                    <!-- UX-9：数据项展示来源分组 + 副标题；菜单项仍展示路由路径 -->
                    <el-tag v-if="item.group && item.group !== 'menu'" size="small" class="mr-1">
                      {{ t(`headerSearch.group.${item.group}`) }}
                    </el-tag>
                    <span v-if="item.group && item.group !== 'menu'" v-html="highlightText(item.subtitle || '')" />
                    <span v-else v-html="highlightText(item.path)" />
                  </div>
                </div>
                <svg-icon icon-class="enter" v-show="index === activeIndex" />
              </div>
            </TransitionGroup>
            <div v-else-if="search && options.length === 0" class="empty-state" key="empty">
              <el-icon class="empty-icon"><Search /></el-icon>
              <p class="empty-text">{{ t('headerSearch.noResult', { keyword: search }) }}</p>
              <p class="empty-tip">{{ t('headerSearch.noResultTip') }}</p>
            </div>
          </Transition>
        </el-scrollbar>
      </div>

      <div class="search-footer">
        <span class="shortcut-item">
          <kbd>↑</kbd>
          <kbd>↓</kbd>
          {{ t('headerSearch.switchShortcut') }}
        </span>
        <span class="shortcut-item">
          <kbd>↵</kbd>
          {{ t('headerSearch.selectShortcut') }}
        </span>
        <span class="shortcut-item">
          <kbd>Esc</kbd>
          {{ t('headerSearch.closeShortcut') }}
        </span>
      </div>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import Fuse from 'fuse.js'
import type { InputInstance } from 'element-plus'
import { getNormalPath } from '@/utils/stepby'
// HTML 转义统一走 @/utils 的规范实现（避免多处私有 escapeHtml 各自漂移导致注入回归）
import { escapeHtml } from '@/utils'
import { isExternal, isHttp } from '@/utils/validate'
import { parseMenuQuery } from '@/utils/menuQuery'
import useSettingsStore from '@/store/modules/settings'
import usePermissionStore from '@/store/modules/permission'
import { getLanguage } from '@/i18n'
import { translateTitle } from '@/composables/useMenuTitle'
// b191：数据搜索的过期响应判废走统一票据原语（与 CommandPalette 对齐），
// 文本相等判断在"删空后再输回相同关键词"时必然失效，导致同批结果被重复追加。
import { createLatestGuard } from '@/composables/latestRequest'
import { useListboxActiveScroll } from '@/composables/useListboxActiveScroll'
import type { AppRouteRecord } from '@/types'
// UX-9：数据级搜索（用户 / 角色 / 字典）
import { listUser } from '@/api/system/user'
import { listRole } from '@/api/system/role'
import { listType } from '@/api/system/dict/type'

const { t } = useI18n()

interface SearchItem {
  path: string
  title: string[]
  icon: string
  query?: string
  /** UX-9：结果分组（菜单 / 用户 / 角色 / 字典），用于在面板中分区展示 */
  group?: 'menu' | 'user' | 'role' | 'dict'
  /** 副标题（数据项展示账号/编码等次要信息） */
  subtitle?: string
  /**
   * 列表渲染的唯一 key（b191）：数据项 path 固定（同组全相同），不能作 :key，
   * 否则 TransitionGroup 撞键致 DOM 错乱、点击行带错 query。菜单项不设此字段，
   * 模板回落到 path（菜单路径天然唯一）。数据项用 `group:组内序号`，确定性且唯一。
   */
  key?: string
}

/** 数据级搜索触发的最小关键词长度（避免 1 个字符就打后端） */
const DATA_SEARCH_MIN_LEN = 2
/** 每组数据结果条数上限（控制请求体量与面板长度） */
const DATA_SEARCH_PAGE_SIZE = 5

/**
 * UX-9：数据级搜索（用户 / 角色 / 字典）
 * 命中后跳转到对应列表并带上筛选条件 —— 与 UX-6（查询条件同步到 URL）配合，
 * 跳转即完成"搜索"，无需用户再次输入。
 */
async function searchData(keyword: string): Promise<SearchItem[]> {
  const results: SearchItem[] = []
  const [users, roles, dicts] = await Promise.allSettled([
    listUser({ userName: keyword, pageNum: 1, pageSize: DATA_SEARCH_PAGE_SIZE }),
    listRole({ roleName: keyword, pageNum: 1, pageSize: DATA_SEARCH_PAGE_SIZE }),
    listType({ dictName: keyword, pageNum: 1, pageSize: DATA_SEARCH_PAGE_SIZE })
  ])
  if (users.status === 'fulfilled') {
    ;(users.value.rows ?? []).forEach((u, i) => {
      results.push({
        path: '/system/user',
        title: [u.userName ?? '', u.nickName ?? ''],
        icon: 'user',
        group: 'user',
        subtitle: u.phonenumber ?? '',
        query: JSON.stringify({ userName: u.userName ?? '' }),
        key: `user:${i}`
      })
    })
  }
  if (roles.status === 'fulfilled') {
    // listRole 声明为 TableDataInfo<SysRole[]>，运行时 rows 实为角色数组，此处做一次显式收窄
    const roleRows = (roles.value.rows ?? []) as unknown as Array<{
      roleName?: string
      roleKey?: string
    }>
    roleRows.forEach((r, i) => {
      results.push({
        path: '/system/role',
        title: [r.roleName ?? '', r.roleKey ?? ''],
        icon: 'peoples',
        group: 'role',
        subtitle: r.roleKey ?? '',
        query: JSON.stringify({ roleName: r.roleName ?? '' }),
        key: `role:${i}`
      })
    })
  }
  if (dicts.status === 'fulfilled') {
    ;(dicts.value.rows ?? []).forEach((d, i) => {
      results.push({
        path: '/system/dict',
        title: [d.dictName ?? '', d.dictType ?? ''],
        icon: 'dict',
        group: 'dict',
        subtitle: d.dictType ?? '',
        query: JSON.stringify({ dictName: d.dictName ?? '' }),
        key: `dict:${i}`
      })
    })
  }
  return results
}

// 数据搜索防抖定时器（输入过程中不打后端，停手 250ms 后才查）
let dataSearchTimer: ReturnType<typeof setTimeout> | null = null
// b191：在飞数据搜索的票据守卫。每次关键词变化（含清空）先 invalidate，
// 已 await 在途的旧请求因其票据失效而无法落地，杜绝"回到相同字符串"时重复追加。
const dataSearchGuard = createLatestGuard()

const search = ref<string>('')
const options = ref<SearchItem[]>([])
const searchPool = ref<SearchItem[]>([])
const activeIndex = ref<number>(-1)
const show = ref<boolean>(false)
// b202：combobox/listbox ARIA 模式（与 CommandPalette b201 同口径）。方向键只改
// activeIndex 与视觉高亮，焦点留在 input；没有 aria-activedescendant，读屏用户按
// ↓/↑ 听不到当前高亮项，Enter 直接跳转 ⇒ 键盘快捷搜索对该群体实质不可用。
const listboxId = 'header-search-listbox'
const optionId = (idx: number) => `header-search-option-${idx}`
// 高亮项 id 随 activeIndex 派生；-1（无高亮/鼠标移出）或越界时为空，
// aria-activedescendant 不得指向不存在的节点。
const activeId = computed(() =>
  options.value.length > 0 && activeIndex.value >= 0 && activeIndex.value < options.value.length
    ? optionId(activeIndex.value)
    : undefined
)
// 焦点留在 input 的 combobox：方向键改 activeIndex 后浏览器不会自动滚动，必须显式跟随
// 否则按 Enter 会跳到屏幕外的结果（b340）。
useListboxActiveScroll(
  () => listboxId,
  () => activeId.value
)
// el-input 的 props 类型白名单不含 aria-* / role，逐属性写会被 vue-tsc 判 TS2353；
// 用 v-bind 对象一次性透传到内部 <input>（Element Plus 会把 attrs 落到原生 input）。
const comboboxAttrs = computed(() => ({
  role: 'combobox',
  'aria-expanded': show.value && options.value.length > 0,
  'aria-controls': listboxId,
  'aria-autocomplete': 'list',
  'aria-activedescendant': activeId.value
}))
const fuse = ref<Fuse<SearchItem> | undefined>(undefined)
const headerSearchSelectRef = useTemplateRef<InputInstance>('headerSearchSelectRef')
const router = useRouter()
const theme = computed(() => useSettingsStore().theme)
const routes = computed(() => usePermissionStore().defaultRoutes)
// 监听 locale 变化，重新生成 searchPool（响应语言切换）
// 取 `getLanguage()` 而不是直读 `i18n.global.locale.value`：后者在类型层是构造期推断出的
// 字面量 `'zh-CN'`（en-US 按需加载 ⇒ 见 `src/i18n/index.ts` 的读写出口说明），
// 让这个 computed 带着"只可能是中文"的假类型参与响应式，任何后续比较都会被读成恒假。
const locale = computed(() => getLanguage())

function click(): void {
  show.value = !show.value
  if (show.value) {
    options.value = searchPool.value
  }
}

function onDialogOpened(): void {
  nextTick(() => {
    if (headerSearchSelectRef.value) headerSearchSelectRef.value.focus()
  })
}

function close(): void {
  if (headerSearchSelectRef.value) headerSearchSelectRef.value.blur()
  search.value = ''
  options.value = searchPool.value
  show.value = false
  activeIndex.value = -1
}

function change(val: SearchItem): void {
  const p = val.path
  const query = val.query
  if (isHttp(p)) {
    // http(s):// 路径新窗口打开。
    // 旧写法无条件 `p.slice(p.indexOf('http'))`：它的用意是剥掉"http 出现在串中间"时的前缀，
    // 但 isHttp 认三支，其中**协议相对 `//host` 那一支里根本没有 "http"** ⇒ indexOf 返回 -1
    // ⇒ `slice(-1)` 取到**最后一个字符**，新标签页打开的是一个单字符串（b89 取证，N-D 盘查时抓出）。
    const pindex = p.indexOf('http')
    window.open(pindex === -1 ? p : p.slice(pindex), '_blank', 'noopener,noreferrer')
  } else if (isExternal(p)) {
    // mailto:/tel: 菜单项：交给系统处理，不能 router.push（会落到 404 页）
    window.location.assign(p)
  } else {
    if (query) {
      // b304：判据收敛到 utils/menuQuery 单源——非法 JSON 与"合法但非 plain object"
      // （如 "5" / "[1,2]"）同一出口：回落为不传 query（三渲染分支同判据）
      const parsedQuery = parseMenuQuery(query)
      if (parsedQuery) {
        router.push({ path: p, query: parsedQuery })
      } else {
        if (import.meta.env.DEV) console.warn('[HeaderSearch] query JSON parse failed:', query)
        router.push(p)
      }
    } else {
      router.push(p)
    }
  }
  search.value = ''
  options.value = searchPool.value
  nextTick(() => {
    show.value = false
  })
}

function initFuse(list: SearchItem[]): void {
  fuse.value = new Fuse(list, {
    shouldSort: true,
    threshold: 0.2,
    minMatchCharLength: 1,
    keys: ['title', 'path']
  })
}

function generateRoutes(routes: AppRouteRecord[], basePath = '', prefixTitle: string[] = []): SearchItem[] {
  let res: SearchItem[] = []
  for (const r of routes) {
    if (r.hidden) {
      continue
    }
    const p = r.path.length > 0 && r.path[0] === '/' ? r.path : '/' + r.path
    const data: SearchItem = {
      path: !isHttp(r.path) ? getNormalPath(basePath + p) : r.path,
      title: [...prefixTitle],
      icon: ''
    }
    const meta = r.meta as { title?: string; icon?: string } | undefined
    if (meta && meta.title) {
      // 使用 translateTitle 翻译菜单标题，响应语言切换
      const translatedTitle = translateTitle(r.meta) || meta.title
      data.title = [...data.title, translatedTitle]
      data.icon = meta.icon || ''
      if (r.redirect !== 'noRedirect') {
        res.push(data)
      }
    }
    if (r.query) {
      data.query = r.query
    }
    if (r.children) {
      const tempRoutes = generateRoutes(r.children, data.path, data.title)
      if (tempRoutes.length >= 1) {
        res = [...res, ...tempRoutes]
      }
    }
  }
  return res
}

function querySearch(query: string): void {
  activeIndex.value = -1
  // b191：关键词一变，在飞的数据搜索立即失去写权（含"删空→重输相同词"这一文本判废盲区）
  dataSearchGuard.invalidate()
  if (dataSearchTimer) {
    clearTimeout(dataSearchTimer)
    dataSearchTimer = null
  }
  if (query !== '') {
    const q = query.toLowerCase()
    const pathMatches = searchPool.value.filter((item: SearchItem) => item.path.toLowerCase().includes(q))
    const fuseMatches = (fuse.value?.search(query) ?? []).map((item: { item: SearchItem }) => item.item)
    const merged: SearchItem[] = [...pathMatches]
    fuseMatches.forEach((item: SearchItem) => {
      if (!merged.find((m: SearchItem) => m.path === item.path)) {
        merged.push(item)
      }
    })
    options.value = merged
    // UX-9：菜单结果立刻呈现，数据结果防抖补齐（停手 250ms 后）
    if (query.trim().length >= DATA_SEARCH_MIN_LEN) {
      dataSearchTimer = setTimeout(async () => {
        const ticket = dataSearchGuard.begin()
        const dataHits = await searchData(query.trim())
        // b191：票据判废取代文本相等——"回到相同字符串"时旧票据已被新 querySearch invalidate，
        // 这里 isCurrent 为 false ⇒ 丢弃，不再把同一批数据重复追加进 options。
        if (!dataSearchGuard.isCurrent(ticket)) return
        const all = [...options.value, ...dataHits]
        options.value = all
      }, 250)
    }
  } else {
    options.value = searchPool.value
  }
}

function activeStyle(index: number): Record<string, string> {
  if (index !== activeIndex.value) return {}
  return {
    'background-color': theme.value,
    color: 'var(--el-color-white)'
  }
}

function navigateResult(direction: 'up' | 'down'): void {
  if (direction === 'up') {
    activeIndex.value = activeIndex.value <= 0 ? options.value.length - 1 : activeIndex.value - 1
  } else if (direction === 'down') {
    activeIndex.value = activeIndex.value >= options.value.length - 1 ? 0 : activeIndex.value + 1
  }
}

function selectActiveResult(): void {
  if (options.value.length > 0 && activeIndex.value >= 0) {
    change(options.value[activeIndex.value])
  }
}

function highlightText(text: string): string {
  if (!text) return ''
  // 先对原始文本进行 HTML 转义，避免通过菜单标题/路径注入 HTML 导致 XSS
  const safeText = escapeHtml(text)
  if (!search.value) return safeText
  const keyword = escapeRegExp(escapeHtml(search.value))
  const reg = new RegExp(`(${keyword})`, 'gi')
  return safeText.replace(reg, '<span class="highlight">$1</span>')
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

onMounted(() => {
  searchPool.value = generateRoutes(routes.value)
})

// 响应语言切换：重新生成 searchPool 和 Fuse 索引
watch(locale, () => {
  searchPool.value = generateRoutes(routes.value)
})

// 响应路由变化：重新生成 searchPool
watch(routes, () => {
  searchPool.value = generateRoutes(routes.value)
})

watch(searchPool, (list: SearchItem[]) => {
  initFuse(list)
})

// b204 P2-3：组件卸载时作废在飞的防抖定时器 + 数据搜索票据。
// HeaderSearch 常驻 Navbar 正常不卸载，但 Navbar 在布局切换/热更新时会重建；
// 卸载后定时器回调仍写 options.value（已卸载组件）虽不崩溃，却是无谓的副作用，
// 且与 CommandPalette 已有的 onBeforeUnmount 清理口径不一致。
onBeforeUnmount(() => {
  if (dataSearchTimer) {
    clearTimeout(dataSearchTimer)
    dataSearchTimer = null
  }
  dataSearchGuard.invalidate()
})
</script>

<style lang="scss" scoped>
:deep(.el-dialog__header) {
  padding: 6px !important;
}

:deep(.highlight) {
  color: var(--el-color-danger);
  font-weight: 600;
}

:deep(.is-active .highlight) {
  color: var(--el-color-white);
  font-weight: 600;
}

.header-search {
  .search-icon {
    cursor: pointer;
    font-size: 18px;
    vertical-align: middle;
  }
}

.result-count {
  padding: 6px 16px 0;
  font-size: 12px;
  color: var(--el-text-color-secondary);

  strong {
    color: var(--el-color-danger);
    font-weight: 600;
  }
}

.result-wrap {
  height: 280px;
  margin: 4px 0;

  .search-item {
    display: flex;
    height: 48px;
    align-items: center;
    padding-right: 10px;
    border-radius: 4px;
    transition:
      background-color 0.15s ease,
      color 0.15s ease;

    .left {
      width: 60px;
      text-align: center;
      flex-shrink: 0;

      .menu-icon {
        width: 18px;
        height: 18px;
      }
    }

    .search-info {
      padding-left: 5px;
      margin-top: 10px;
      width: 100%;
      display: flex;
      flex-direction: column;
      justify-content: flex-start;
      flex: 1;
      overflow: hidden;

      .menu-title,
      .menu-path {
        height: 20px;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      .menu-path {
        color: var(--el-text-color-placeholder);
        font-size: 10px;
      }
    }
  }

  .search-item:hover {
    cursor: pointer;
  }

  .empty-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    height: 100%;

    .empty-icon {
      font-size: 42px;
      color: var(--el-text-color-disabled);
      margin-bottom: 14px;
    }

    .empty-text {
      font-size: 14px;
      color: var(--el-text-color-secondary);
      margin: 0 0 6px;

      strong {
        color: var(--el-text-color-regular);
      }
    }

    .empty-tip {
      font-size: 12px;
      color: var(--el-text-color-placeholder);
      margin: 0;
    }
  }
}

.search-footer {
  display: flex;
  align-items: center;
  gap: 28px;
  padding: 10px 20px;
  border-top: 1px solid var(--el-border-color-lighter);
  color: var(--el-text-color-secondary);
  font-size: 12px;

  .shortcut-item {
    display: flex;
    align-items: center;
    gap: 5px;
  }

  kbd {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 20px;
    height: 20px;
    padding: 0 5px;
    border: 1px solid var(--el-border-color);
    border-radius: 4px;
    background: var(--el-fill-color-light);
    color: var(--el-text-color-regular);
    font-size: 11px;
    font-family: inherit;
    line-height: 1;
    box-shadow: 0 1px 0 var(--el-border-color-light);
  }
}
</style>

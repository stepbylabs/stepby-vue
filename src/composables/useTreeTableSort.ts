/**
 * 树形表格通用排序/展开 composable
 * Copyright (c) 2026 Stepby
 *
 * 用途：抽取 menu/dept 等树形表格的共性逻辑
 *   - isExpandAll / refreshTable：控制展开/折叠 + 强制重渲染
 *   - toggleExpandAll()：切换展开状态
 *   - recordOriginalOrders()：递归记录初始 orderNum，用于变更检测
 *   - handleSaveSort()：递归收集变更项并批量保存
 *
 * 用法：
 *   import { useTreeTableSort } from '@/composables/useTreeTableSort'
 *   const {
 *     isExpandAll, refreshTable, originalOrders,
 *     toggleExpandAll, recordOriginalOrders, handleSaveSort
 *   } = useTreeTableSort<SysMenu>({
 *     listRef,                       // 响应式树列表的 ref
 *     idField: 'menuId',             // 主键字段名
 *     sortApi: updateMenuSort,       // 批量排序保存 API
 *     noSortChangeKey: 'menuModule.tip.noSortChange',
 *     sortSavedKey: 'menuModule.tip.sortSaved',
 *     defaultExpand: false           // 默认是否展开（menu=false, dept=true）
 *   })
 */
import { ref, nextTick, type Ref } from 'vue'
import modal from '@/plugins/modal'
import { useI18n } from 'vue-i18n'

export interface TreeTableItem {
  [key: string]: unknown
  children?: TreeTableItem[]
}

export interface UseTreeTableSortOptions<T extends { children?: T[] }> {
  /** 树形列表数据的 ref */
  listRef: Ref<T[]>
  /** 主键字段名，如 'menuId' / 'deptId' */
  idField: keyof T
  /** orderNum 字段名（默认 'orderNum'） */
  orderField?: keyof T
  /** 批量排序保存 API：接收 { ids: string, orderNums: string } */
  sortApi: (params: { ids: string; orderNums: string }) => Promise<unknown>
  /** "无变更"提示的 i18n key */
  noSortChangeKey: string
  /** "保存成功"提示的 i18n key */
  sortSavedKey: string
  /** 默认是否展开（默认 false） */
  defaultExpand?: boolean
}

export function useTreeTableSort<T extends { children?: T[] }>(options: UseTreeTableSortOptions<T>) {
  const {
    listRef,
    idField,
    orderField = 'orderNum' as keyof T,
    sortApi,
    noSortChangeKey,
    sortSavedKey,
    defaultExpand = false
  } = options

  const { t } = useI18n()

  const isExpandAll = ref<boolean>(defaultExpand)
  const refreshTable = ref<boolean>(true)
  const originalOrders = ref<Record<string, number | string>>({})

  /** 展开/折叠切换：通过销毁+重建表格强制重渲染 */
  function toggleExpandAll(): void {
    refreshTable.value = false
    isExpandAll.value = !isExpandAll.value
    nextTick(() => {
      refreshTable.value = true
    })
  }

  /** 递归记录原始排序值（用于变更检测） */
  function recordOriginalOrders(list: T[]): void {
    list.forEach((item) => {
      const id = item[idField] as unknown as string | number
      const order = item[orderField] as unknown as number | string
      originalOrders.value[String(id)] = order
      if (item.children && item.children.length) {
        recordOriginalOrders(item.children)
      }
    })
  }

  const sortLoading = ref(false)

  /** 保存排序：递归收集变更项，批量调用 sortApi */
  function handleSaveSort(): void {
    // 保存期间忽略重复点击：否则会并发发出多份排序请求，且先完成的响应会提前清掉 loading。
    if (sortLoading.value) return
    const changedIds: (string | number)[] = []
    const changedOrderNums: (string | number)[] = []
    // 本次提交的快照：成功时只把这些行的基线推进到“后端实际收到的值”，失败时只回滚
    // 仍等于提交值的行。请求在飞期间用户对其余行/同一行的新编辑不能被整体覆盖或吞掉。
    const submitted = new Map<string, { submitted: number | string; previous: number | string | undefined }>()

    const collectChanged = (list: T[]) => {
      list.forEach((item) => {
        const id = item[idField] as unknown as string | number
        const order = item[orderField] as unknown as number | string
        const key = String(id)
        if (String(originalOrders.value[key]) !== String(order)) {
          changedIds.push(id)
          changedOrderNums.push(order)
          submitted.set(key, { submitted: order, previous: originalOrders.value[key] })
        }
        if (item.children && item.children.length) {
          collectChanged(item.children)
        }
      })
    }
    collectChanged(listRef.value)

    if (changedIds.length === 0) {
      modal.msgWarning(t(noSortChangeKey))
      return
    }

    sortLoading.value = true
    // sortApi 若同步抛错，也统一转成 rejected Promise，走同一条 catch 回滚 + finally
    // 复位 loading 的链，避免 sortLoading 永久卡在 true；同时保持正常路径同步发起请求。
    let request: Promise<unknown>
    try {
      request = Promise.resolve(
        sortApi({
          ids: changedIds.join(','),
          orderNums: changedOrderNums.join(',')
        })
      )
    } catch (e) {
      request = Promise.reject(e)
    }
    request
      .then(() => {
        modal.msgSuccess(t(sortSavedKey))
        // 只推进本次确实提交成功的行；在飞期间新改动的其它行仍是脏的，等待下一次保存。
        for (const [id, entry] of submitted) {
          originalOrders.value[id] = entry.submitted
        }
      })
      // b140：失败必须把**屏幕上的顺序**回滚到保存前的实测值。
      // 此前的 `.catch(() => {})` 只吞掉拒绝——行内 `el-input-number` 是直接 v-model 写到
      // `row.orderNum` 上的，所以保存失败后表格显示的仍是用户刚输入的新顺序，
      // 而数据库里是旧顺序；用户切页/刷新才发现"改了没生效"，而这条链上没有任何一处
      // 说过"这次没存上"（AGENTS ㊶④：错误提示由拦截器统一负责，页面侧的职责是
      // **回滚本地乐观状态**，让界面不再撒谎。这里刻意**不再补一条 toast**——
      // 同一次失败两条不同措辞的提示比只有一条更难读，见 b125 ⑤）。
      // 只回滚当前值仍等于提交快照的行；请求在飞期间被再次编辑的行保留用户新值。
      .catch(() => {
        const restore = (list: T[]) => {
          list.forEach((item) => {
            const id = item[idField] as unknown as string | number
            const key = String(id)
            const entry = submitted.get(key)
            if (entry && entry.previous !== undefined) {
              const current = item[orderField] as unknown as number | string
              if (String(current) === String(entry.submitted)) {
                ;(item as unknown as Record<string, unknown>)[String(orderField)] = entry.previous
              }
            }
            if (item.children && item.children.length) {
              restore(item.children)
            }
          })
        }
        restore(listRef.value)
      })
      .finally(() => {
        sortLoading.value = false
      })
  }

  return {
    isExpandAll,
    refreshTable,
    originalOrders,
    sortLoading,
    toggleExpandAll,
    recordOriginalOrders,
    handleSaveSort
  }
}

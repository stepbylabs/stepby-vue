import useDictStore from '@/store/modules/dict'
import { getDicts } from '@/api/system/dict/data'
import { getLanguage } from '@/i18n'
import { httpStatusOf } from '@/utils/requestError'
import type { DictOption } from '@/types'
import type { SysDictData } from '@/types'

// 并发请求去重：缓存正在进行的 Promise，避免多个组件同时请求同一字典类型
const pendingMap = new Map<string, Promise<DictOption[]>>()

/**
 * 获取字典数据
 *
 * 国际化（i18n）说明：
 * - 后端 sys_dict_data 表同时存储 dict_label（中文）和 dict_label_en（英文）
 * - useDict 在拉取字典时根据当前 locale（getLanguage()）自动选择 label：
 *   - zh-CN：使用 dictLabel（中文标签）
 *   - en-US：使用 dictLabelEn（英文标签），若英文标签为空则回退到中文标签
 * - 同时保留原始 labelZh / labelEn 字段，便于 locale 切换时动态计算（无需重新请求）
 * - 兼容性：保留 label 字段供 <dict-tag> 等组件直接使用
 */
export function useDict(...args: string[]) {
  const res = reactive<Record<string, DictOption[]>>({})
  args.forEach((dictType) => {
    res[dictType] = []
    const dicts = useDictStore().getDict(dictType)
    if (dicts) {
      res[dictType] = dicts
    } else {
      let p = pendingMap.get(dictType)
      if (!p) {
        // P0 修复: 使用 .finally 清理 pendingMap，避免请求失败时 Map 永久残留 rejected Promise
        // 导致该字典类型在整个会话内永远加载不出数据
        p = getDicts(dictType)
          .then((resp) => {
            const lang = getLanguage()
            const isEn = lang === 'en-US'
            const data: DictOption[] = ((resp.data as SysDictData[]) || []).map((item) => {
              const labelZh = item.dictLabel || ''
              const labelEn = item.dictLabelEn || ''
              return {
                // 根据当前 locale 自动选择中英文标签（英文为空时回退到中文）
                label: isEn ? labelEn || labelZh : labelZh,
                // 保留原始中英文标签，locale 切换时无需重新请求后端
                labelZh,
                labelEn,
                value: item.dictValue ?? '',
                elTagType: item.listClass,
                elTagClass: item.cssClass
              }
            })
            useDictStore().setDict(dictType, data)
            return data
          })
          .finally(() => {
            pendingMap.delete(dictType)
          })
        pendingMap.set(dictType, p)
      }
      // 失败时接住拒绝只为**避免 unhandled rejection**——`res[dictType]` 在本轮开头已是 `[]`。
      // 请求层已对这次失败说了唯一一句提示（b125⑤），这里不再补第二条；但那句提示说不出
      // 「是哪个字典空了」，而 dictType 只有这一层知道，所以归因必须由这里给。
      // 只落状态码（走 `httpStatusOf` 单一实现，取不到记 0 ⇒ 说 unknown 而不冒充某一类失败），
      // 不转发异常原文：原文里可能带后端 msg，而那条 msg 用户已经在提示里看过了。
      p.then((data) => {
        res[dictType] = data
      }).catch((err: unknown) => {
        if (import.meta.env.DEV) {
          const status = httpStatusOf(err)
          console.warn(
            `[useDict] dict "${dictType}" load failed (HTTP ${status || 'unknown'}), fallback to empty options`
          )
        }
      })
    }
  })
  return toRefs(res)
}

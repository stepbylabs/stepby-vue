import type { DictRawOption } from '@/types'

interface DictItem {
  key: string
  value: DictRawOption[]
}

/** 一次字典加载失败的归因条目（status=0 表示"取不到状态码"，不得冒充某一类失败） */
export interface DictFailure {
  key: string
  status: number
}

interface DictState {
  dict: DictItem[]
  /** 加载失败但**没有**写入缓存的字典类型；与"合法空字典"（缓存里有一条 value=[] 的记录）刻意分开 */
  failed: DictFailure[]
  /**
   * 会话代次（b253 F-B）：cleanDict 在登出/换号时递增，令旧账号在途的字典请求
   * 回写失效。字典按 operator.tenant_id 过滤（后端 get_dict_data_by_type 带租户），
   * 若不判代次，A 租户在途响应会写进 B 租户新会话 store ⇒ 跨租户数据污染。
   */
  epoch: number
}

const useDictStore = defineStore('dict', {
  state: (): DictState => ({
    dict: [],
    failed: [],
    epoch: 0
  }),
  getters: {
    /** 是否存在未加载成功的字典（全局提示条的唯一判据） */
    hasFailed(state): boolean {
      return state.failed.length > 0
    }
  },
  actions: {
    // 获取字典
    getDict(_key: string): DictRawOption[] | null {
      if (_key == null || _key === '') {
        return null
      }
      try {
        for (let i = 0; i < this.dict.length; i++) {
          if (this.dict[i].key === _key) {
            return this.dict[i].value
          }
        }
      } catch {
        return null
      }
      return null
    },
    // 设置字典
    setDict(_key: string, value: DictRawOption[]) {
      if (_key !== null && _key !== '') {
        // 先移除同 key 的旧记录，避免重复堆积导致 getDict 返回过期数据
        this.dict = this.dict.filter((item: DictItem) => item.key !== _key)
        this.dict.push({
          key: _key,
          value
        })
        // 成功即撤销失败归因：同一次失败只许说一句，恢复后旧提示必须自己消失
        this.clearFailed(_key)
      }
    },
    // 删除字典
    removeDict(_key: string): boolean {
      let bln = false
      try {
        for (let i = 0; i < this.dict.length; i++) {
          if (this.dict[i].key === _key) {
            this.dict.splice(i, 1)
            // 缓存作废 ⇒ 这条失败归因也不再描述任何在等的消费者（下次取数会重新落）
            this.clearFailed(_key)
            return true
          }
        }
      } catch {
        bln = false
      }
      return bln
    },
    // 清空字典
    cleanDict() {
      // 会话边界：代次 +1，令上一个账号在途的字典请求回写/归因全部失效（b253 F-B）
      this.epoch++
      this.dict = []
      // 登出/换号是会话边界：上一个账号看到的"字典加载失败"不得跟着进新会话
      this.failed = []
    },
    /** 登记一次字典加载失败（按 key 去重，同一字典只留最近一次的归因） */
    markFailed(_key: string, status: number) {
      if (_key === null || _key === undefined || _key === '') return
      const code = Number.isFinite(status) && status > 0 ? Math.trunc(status) : 0
      const existing = this.failed.find((item: DictFailure) => item.key === _key)
      if (existing) {
        existing.status = code
        return
      }
      this.failed.push({ key: _key, status: code })
    },
    /** 撤销一次字典加载失败归因（取数成功、缓存作废、显式重试前都要落这一步） */
    clearFailed(_key: string) {
      if (_key === null || _key === undefined || _key === '') return
      this.failed = this.failed.filter((item: DictFailure) => item.key !== _key)
    }
  }
})

export default useDictStore

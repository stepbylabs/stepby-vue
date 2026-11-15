<template>
  <inner-link
    v-for="(item, index) in iframeViews"
    :key="item.path"
    :iframeId="'iframe' + index"
    v-show="route.path === item.path"
    :src="iframeUrl(item.meta.link, item.query)"
  ></inner-link>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import InnerLink from '../InnerLink/index.vue'
import useTagsViewStore, { isIframeView } from '@/store/modules/tagsView'
import { isAbsoluteUrl } from '@/utils/validate'
import type { LocationQueryRaw } from 'vue-router'

const route = useRoute()
const tagsViewStore = useTagsViewStore()

// 只有带外链的条目才渲染：`ViewMeta.link` 可空，直接塞进 `iframeUrl(url: string)` 会
// 生成 `src=""`（浏览器把空 src 当成"当前文档"再请求一遍）——运行时先收窄（b176）
const iframeViews = computed(() => tagsViewStore.iframeViews.filter(isIframeView))

function iframeUrl(url: string, query: LocationQueryRaw = {}): string {
  // F5：用 URL + URLSearchParams 合并 query，避免 url 已含 ?/# 时拼坏（保留 hash）
  try {
    const isAbs = isAbsoluteUrl(url)
    const u = new URL(url, window.location.origin)
    const sp = new URLSearchParams(u.search)
    for (const [k, v] of Object.entries(query)) {
      sp.append(k, String(v))
    }
    u.search = sp.toString()
    // 绝对地址返回完整 URL；相对地址保持相对（与原实现行为一致）
    return isAbs ? u.toString() : u.pathname + u.search + u.hash
  } catch {
    // 退化：原拼接逻辑（仅正常 query，不处理已存在的 ?/#）
    if (Object.keys(query).length > 0) {
      const params = Object.keys(query)
        .map((k) => encodeURIComponent(k) + '=' + encodeURIComponent(String(query[k])))
        .join('&')
      return url + '?' + params
    }
    return url
  }
}
</script>

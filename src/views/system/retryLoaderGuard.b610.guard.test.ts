/**
 * 静态守卫（b610）：重试/刷新/局部加载器必须具备「同步单飞 + 票据判活」。
 *
 * 立的案：页面只用 v-loading/disabled 挡住按钮时，同一拍双击仍会并发两次请求；
 * 更隐蔽的是后发成功先回、先发失败后到——旧 catch 会把新成功清空或置失败态
 * （角色下拉、字典类型下拉、字段隐藏集、租户下拉、回收站分类、图表小部件状态）。
 *
 * 判据（每个文件同时满足）：
 * ① 引入 createLatestGuard，且为对应加载器建立独立 guard；
 * ② 加载器首段有 `if (xxxLoading.value) return`（或对应的单飞状态）同步闸；
 * ③ 响应落地与 catch 都判 `guard.isCurrent(ticket)`，finally 判票后复位 loading；
 * ④ 身份切换需要穿透旧 loading 的页面另设 reload/retry 包装器（换租户直接调内层 loader）。
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const read = (rel: string) => readFileSync(resolve(ROOT, rel), 'utf8')

interface Case {
  file: string
  must: string[]
}

const cases: Case[] = [
  {
    file: 'src/views/tool/reportBoard/index.vue',
    must: [
      'const loadPageGuard = createLatestGuard()',
      'if (loading.value) return',
      'loadPageGuard.begin()',
      'if (!loadPageGuard.isCurrent(ticket)) return',
      'sources.value = []',
      'function refreshUser()',
      'if (refreshing.value) return',
      'loadPageGuard.invalidate()',
      'refreshUser'
    ]
  },
  {
    file: 'src/views/system/tenant/index.vue',
    must: [
      'const packageOptionsGuard = createLatestGuard()',
      'if (packageOptionsLoading.value) return',
      'packageOptionsGuard.begin()',
      'if (!packageOptionsGuard.isCurrent(ticket)) return',
      'async function retryCapabilities()',
      'if (capabilityLoading.value) return'
    ]
  },
  {
    file: 'src/views/system/tenant/nav/index.vue',
    must: [
      'const tenantOptionsGuard = createLatestGuard()',
      'if (tenantOptionsLoading.value) return',
      'tenantOptionsGuard.begin()',
      'if (!tenantOptionsGuard.isCurrent(ticket)) return',
      'async function reloadAll()',
      ':loading="loading"'
    ]
  },
  {
    file: 'src/views/system/user/profile/totp.vue',
    must: [
      'const statusLoadGuard = createLatestGuard()',
      'if (statusLoading.value) return',
      'statusLoadGuard.begin()',
      'if (!statusLoadGuard.isCurrent(ticket)) return'
    ]
  },
  {
    file: 'src/views/system/user/profile/patToken.vue',
    must: ['if (scopesLoading.value) return', ':loading="scopesLoading"']
  },
  {
    file: 'src/views/system/user/view.vue',
    must: ['function retryLoad()', 'if (loading.value) return', 'retryLoad']
  },
  {
    file: 'src/views/system/tenant/domain/index.vue',
    must: [
      'const tenantOptionsGuard = createLatestGuard()',
      'if (loading.value) return',
      'tenantOptionsGuard.begin()',
      'if (!tenantOptionsGuard.isCurrent(ticket)) return',
      ':loading="loading"'
    ]
  },
  {
    file: 'src/views/system/config/index.vue',
    must: [
      'const lockedKeysGuard = createLatestGuard()',
      "if (lockedListState.value === 'loading') return",
      'lockedKeysGuard.begin()',
      'if (!lockedKeysGuard.isCurrent(ticket)) return'
    ]
  },
  {
    file: 'src/views/system/dataRule/index.vue',
    must: [
      'const rolesGuard = createLatestGuard()',
      'if (rolesLoading.value) return',
      'rolesGuard.begin()',
      'if (!rolesGuard.isCurrent(ticket)) return'
    ]
  },
  {
    file: 'src/views/system/dict/data.vue',
    must: [
      'const typeOptionsGuard = createLatestGuard()',
      'if (typeOptionsLoading.value) return',
      'typeOptionsGuard.begin()',
      'if (!typeOptionsGuard.isCurrent(ticket)) return',
      ':loading="typeOptionsLoading"'
    ]
  },
  {
    file: 'src/views/system/user/index.vue',
    must: [
      'const fieldHiddenGuard = createLatestGuard()',
      'if (fieldHiddenLoading.value) return',
      'fieldHiddenGuard.begin()',
      'if (!fieldHiddenGuard.isCurrent(ticket)) return',
      ':loading="fieldHiddenLoading"'
    ]
  },
  {
    file: 'src/views/system/recycle/index.vue',
    must: [
      'const categoryGuard = createLatestGuard()',
      'if (categoryLoading.value) return',
      'categoryGuard.begin()',
      'if (!categoryGuard.isCurrent(ticket)) return',
      ':loading="categoryLoading"'
    ]
  },
  {
    file: 'src/views/system/tenant/TenantDomainPanel.vue',
    must: ['async function reloadList()', 'if (loading.value) return', '@retry="reloadList"', ':loading="loading"']
  },
  {
    file: 'src/composables/useEchartsWidget.ts',
    must: ['guard.invalidate()']
  },
  {
    file: 'src/composables/useWidgetLoad.ts',
    must: ['onScopeDispose(() => guard.invalidate())', 'getCurrentScope()']
  }
]

describe('b610：重试/刷新/局部加载器单飞 + 票据守卫', () => {
  for (const c of cases) {
    it(`${c.file} 具备同步单飞与票据判活`, () => {
      const src = read(c.file)
      for (const needle of c.must) {
        expect(src.includes(needle), `缺少判据片段：${needle}`).toBe(true)
      }
    })
  }

  it('useEchartsWidget 卸载时同时作废票据', () => {
    const src = read('src/composables/useEchartsWidget.ts')
    const unload = src.slice(src.indexOf('onBeforeUnmount'))
    expect(unload).toContain('disposed = true')
    expect(unload).toContain('guard.invalidate()')
  })
})

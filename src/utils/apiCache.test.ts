import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

import {
  cachedApi,
  invalidateApiCache,
  clearAllApiCache,
  invalidateByPrefix,
  DEFAULT_API_CACHE_TTL
} from '@/utils/apiCache'

// ============================================================================
// apiCache API 响应缓存工具
// ============================================================================
// 由于 cacheMap / pendingMap 是模块级私有状态，每个用例前通过 clearAllApiCache 重置。
// TTL 通过 vi.useFakeTimers + advanceTimersByTime 控制，避免真实等待。
// ============================================================================

describe('apiCache', () => {
  beforeEach(() => {
    clearAllApiCache()
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  // ==========================================================================
  // cachedApi 基本行为
  // ==========================================================================
  describe('cachedApi', () => {
    it('返回的数据与原函数一致', async () => {
      const mockFn = vi.fn().mockResolvedValue({ id: 1, name: 'stepby' })
      const cached = cachedApi('test:basic', mockFn)

      const result = await cached()

      expect(result).toEqual({ id: 1, name: 'stepby' })
      expect(mockFn).toHaveBeenCalledTimes(1)
    })

    it('支持字符串参数透传给原函数', async () => {
      const mockFn = vi.fn().mockResolvedValue('ok')
      const cached = cachedApi('test:args', mockFn)

      await cached('a', 1, true)

      expect(mockFn).toHaveBeenCalledWith('a', 1, true)
    })

    it('key 为函数时按入参动态生成 cacheKey', async () => {
      const mockFn = vi.fn().mockResolvedValue('ok')
      const cached = cachedApi((...args) => `k:${args.join('-')}`, mockFn)

      await cached('x', 'y')
      await cached('x', 'y') // 命中缓存，不再调用
      await cached('z') // 不同 key，再次调用

      expect(mockFn).toHaveBeenCalledTimes(2)
      expect(mockFn).toHaveBeenNthCalledWith(1, 'x', 'y')
      expect(mockFn).toHaveBeenNthCalledWith(2, 'z')
    })

    // --------------------------------------------------------------------------
    // TTL 缓存命中
    // --------------------------------------------------------------------------
    it('TTL 缓存命中 - 同 key 第二次调用不发请求', async () => {
      const mockFn = vi.fn().mockResolvedValue('value-1')
      const cached = cachedApi('test:hit', mockFn)

      await cached()
      // 第二次调用：应命中缓存，不再触发 mockFn
      const second = await cached()

      expect(second).toBe('value-1')
      expect(mockFn).toHaveBeenCalledTimes(1)
    })

    // --------------------------------------------------------------------------
    // TTL 过期后重新请求
    // --------------------------------------------------------------------------
    it('TTL 过期后重新请求', async () => {
      let count = 0
      const mockFn = vi.fn().mockImplementation(() => Promise.resolve(`value-${++count}`))
      const ttl = 1000
      const cached = cachedApi('test:expire', mockFn, ttl)

      const first = await cached()
      expect(first).toBe('value-1')
      expect(mockFn).toHaveBeenCalledTimes(1)

      // 推进时间至 TTL 之前 - 仍命中缓存
      vi.advanceTimersByTime(ttl - 10)
      const beforeExpire = await cached()
      expect(beforeExpire).toBe('value-1')
      expect(mockFn).toHaveBeenCalledTimes(1)

      // 推进时间超过 TTL - 缓存失效，重新请求
      vi.advanceTimersByTime(20)
      const afterExpire = await cached()
      expect(afterExpire).toBe('value-2')
      expect(mockFn).toHaveBeenCalledTimes(2)
    })

    it('使用默认 TTL（DEFAULT_API_CACHE_TTL）时也能在过期后重新请求', async () => {
      let count = 0
      const mockFn = vi.fn().mockImplementation(() => Promise.resolve(`v-${++count}`))
      const cached = cachedApi('test:defaultTtl', mockFn)

      await cached()
      expect(mockFn).toHaveBeenCalledTimes(1)

      // 推进到默认 TTL 之前
      vi.advanceTimersByTime(DEFAULT_API_CACHE_TTL - 1)
      await cached()
      expect(mockFn).toHaveBeenCalledTimes(1)

      // 推进到默认 TTL 之后
      vi.advanceTimersByTime(2)
      await cached()
      expect(mockFn).toHaveBeenCalledTimes(2)
    })

    it('TTL 定时器自动过期回调会清理缓存条目（setEntry 内部 removeEntry）', async () => {
      let count = 0
      const mockFn = vi.fn().mockImplementation(() => Promise.resolve(`v-${++count}`))
      const ttl = 1000
      const cached = cachedApi('test:timerExpire', mockFn, ttl)

      await cached()
      expect(mockFn).toHaveBeenCalledTimes(1)

      // 推进超过 ttl + 100，触发 setTimeout 自动清理回调
      vi.advanceTimersByTime(ttl + 200)
      await cached()
      expect(mockFn).toHaveBeenCalledTimes(2)
    })

    it('真实定时器（jsdom 返回数字句柄）时跳过 unref 分支', async () => {
      // 默认 beforeEach 启用了 fake timers（其 setTimeout 返回带 unref 的对象）；
      // 切换到真实定时器后 jsdom 的 setTimeout 返回数字，覆盖 unref 守卫的 false 分支。
      vi.useRealTimers()
      const mockFn = vi.fn().mockResolvedValue('ok')
      const cached = cachedApi('test:realTimer', mockFn, 60_000)
      const result = await cached()
      expect(result).toBe('ok')
      expect(mockFn).toHaveBeenCalledTimes(1)
    })

    // --------------------------------------------------------------------------
    // 并发去重
    // --------------------------------------------------------------------------
    it('并发去重 - 同 key 并发调用只发一次请求，结果共享', async () => {
      let resolveFn!: (v: string) => void
      const mockFn = vi.fn().mockImplementation(
        () =>
          new Promise<string>((resolve) => {
            resolveFn = resolve
          })
      )
      const cached = cachedApi('test:concurrent', mockFn)

      // 同时发起三个并发调用
      const p1 = cached()
      const p2 = cached()
      const p3 = cached()

      // 三个 Promise 应该是同一个（共享 pending）
      expect(mockFn).toHaveBeenCalledTimes(1)

      // resolve 后所有调用拿到相同结果
      resolveFn('shared-result')
      const [r1, r2, r3] = await Promise.all([p1, p2, p3])

      expect(r1).toBe('shared-result')
      expect(r2).toBe('shared-result')
      expect(r3).toBe('shared-result')
      expect(mockFn).toHaveBeenCalledTimes(1)
    })

    it('并发请求完成后，后续调用命中缓存而非复用 pending', async () => {
      const mockFn = vi.fn().mockResolvedValue('done')
      const cached = cachedApi('test:afterPending', mockFn)

      await cached()
      await cached()

      expect(mockFn).toHaveBeenCalledTimes(1)
    })

    // --------------------------------------------------------------------------
    // 请求失败不写缓存
    // --------------------------------------------------------------------------
    it('请求失败时不写缓存，下次调用重新请求', async () => {
      const error = new Error('network')
      const mockFn = vi.fn().mockRejectedValueOnce(error).mockResolvedValueOnce('recovered')

      const cached = cachedApi('test:fail', mockFn)

      // 第一次调用失败
      await expect(cached()).rejects.toThrow('network')

      // 第二次调用：因失败未写缓存，应再次发请求并拿到成功结果
      const second = await cached()
      expect(second).toBe('recovered')
      expect(mockFn).toHaveBeenCalledTimes(2)
    })

    it('请求失败后不会卡住后续同 key 并发调用', async () => {
      const error = new Error('boom')
      const mockFn = vi.fn().mockRejectedValueOnce(error).mockResolvedValueOnce('ok')

      const cached = cachedApi('test:failConcurrent', mockFn)

      // 第一次失败
      await expect(cached()).rejects.toThrow('boom')

      // 立即并发两次调用 - 都应该能拿到第二次请求的结果
      const [a, b] = await Promise.all([cached(), cached()])
      expect(a).toBe('ok')
      expect(b).toBe('ok')
      // 失败 1 次 + 成功 1 次（第二次的并发去重）
      expect(mockFn).toHaveBeenCalledTimes(2)
    })

    // b510：fn 同步抛错（适配层参数校验等）时包装器必须返回 rejected Promise，
    // 且不能绕开 pendingMap 清理链——原实现直接同步抛出，pendingMap 永久残留该 key。
    it('原函数同步抛错 → 返回 rejected Promise 且清理 pending，后续调用可恢复', async () => {
      const throwing = (() => {
        throw new Error('sync boom')
      }) as unknown as () => Promise<string>
      const cached = cachedApi('test:syncThrow', throwing)

      let result!: Promise<string>
      expect(() => {
        result = cached()
      }).not.toThrow()
      await expect(result).rejects.toThrow('sync boom')

      const recovered = vi.fn().mockResolvedValue('ok')
      const cachedNext = cachedApi('test:syncThrow', recovered)
      expect(await cachedNext()).toBe('ok')
      expect(recovered).toHaveBeenCalledTimes(1)
    })

    it('非法 TTL（0/负数/NaN/Infinity）按不缓存处理，不产生脏定时器', async () => {
      for (const ttl of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
        const fn = vi.fn().mockResolvedValue('v')
        const cached = cachedApi(`test:badTtl:${String(ttl)}`, fn, ttl)
        expect(await cached()).toBe('v')
        expect(await cached()).toBe('v')
        expect(fn, `ttl=${String(ttl)} 不得缓存`).toHaveBeenCalledTimes(2)
      }
      expect(vi.getTimerCount()).toBe(0)
    })

    it('超大 TTL 超过单次定时器上限时分片续排，到期前不得被提前清理（b510）', async () => {
      const longTtl = 3_000_000_000
      const fn = vi.fn().mockResolvedValueOnce('long-1').mockResolvedValueOnce('long-2')
      const cached = cachedApi('test:longTtl', fn, longTtl)
      expect(await cached()).toBe('long-1')

      // 第一次定时器在上限处触发：尚未到期，应重排而不是误删缓存
      vi.advanceTimersByTime(2_147_483_647)
      expect(await cached()).toBe('long-1')
      expect(fn).toHaveBeenCalledTimes(1)

      // 跨过真正到期时刻后重新请求
      vi.advanceTimersByTime(longTtl - 2_147_483_647 + 1000)
      expect(await cached()).toBe('long-2')
      expect(fn).toHaveBeenCalledTimes(2)
    })
  })

  // ==========================================================================
  // invalidateApiCache 失效指定 key
  // ==========================================================================
  describe('invalidateApiCache', () => {
    it('清除指定 key 后下次调用重新请求', async () => {
      let count = 0
      const mockFn = vi.fn().mockImplementation(() => Promise.resolve(`v-${++count}`))
      const cached = cachedApi('test:invalidate', mockFn)

      await cached()
      expect(mockFn).toHaveBeenCalledTimes(1)

      // 命中缓存
      await cached()
      expect(mockFn).toHaveBeenCalledTimes(1)

      // 显式失效
      invalidateApiCache('test:invalidate')

      // 应重新请求
      const result = await cached()
      expect(result).toBe('v-2')
      expect(mockFn).toHaveBeenCalledTimes(2)
    })

    it('清除不存在的 key 不会抛错', () => {
      expect(() => invalidateApiCache('not-exist-key')).not.toThrow()
    })

    it('b539：失效不存在的 key 不递增全局代次，无关在途请求仍可写缓存', async () => {
      let resolveDept!: (v: string) => void
      const deptFn = vi.fn(
        () =>
          new Promise<string>((resolve) => {
            resolveDept = resolve
          })
      )
      const dept = cachedApi('dept:tree:noopInvalidate', deptFn)
      const pending = dept()
      invalidateApiCache('never-exist-key')
      resolveDept('DEPT')

      expect(await pending).toBe('DEPT')
      let extra = 0
      const probe = cachedApi('dept:tree:noopInvalidate', () => {
        extra++
        return Promise.resolve('PROBE')
      })
      expect(await probe()).toBe('DEPT')
      expect(extra).toBe(0)
      expect(deptFn).toHaveBeenCalledTimes(1)
    })

    // b257：在途请求期间显式失效——原实现只删 cacheMap 漏删 pendingMap，失效后立即再调
    // 命中旧 pending ⇒ 刷新按钮空操作（部门树 refreshDeptTree 的真实受害者）。
    it('在途请求期间失效：下次调用必须真正出网，旧响应不得写回缓存', async () => {
      let resolveOld: ((v: string) => void) | undefined
      const oldFn = vi.fn(
        () =>
          new Promise<string>((resolve) => {
            resolveOld = resolve
          })
      )
      const cached = cachedApi('test:invalidate:inflight', oldFn)

      const oldP = cached() // 发起，挂在途（只在 pendingMap，cacheMap 无条目）
      expect(oldFn).toHaveBeenCalledTimes(1)

      invalidateApiCache('test:invalidate:inflight') // 失效：删 pending + 代次 +1

      // 失效后立即再调：必须真正出网（不复用旧 pending）
      let resolveNew: ((v: string) => void) | undefined
      const newFn = vi.fn(
        () =>
          new Promise<string>((resolve) => {
            resolveNew = resolve
          })
      )
      const cachedNew = cachedApi('test:invalidate:inflight', newFn)
      const newP = cachedNew()
      expect(newFn).toHaveBeenCalledTimes(1)

      // 旧响应回来：代次过期，不得写缓存、不得删新 pending
      resolveOld!('STALE')
      await oldP
      resolveNew!('FRESH')
      await newP

      // 探针命中新值 ⇒ 旧值没污染
      let extra = 0
      const probe = cachedApi('test:invalidate:inflight', () => {
        extra++
        return Promise.resolve('PROBE')
      })
      expect(await probe()).toBe('FRESH')
      expect(extra).toBe(0)
    })

    it('只清除指定 key，不影响其他 key', async () => {
      const mockA = vi.fn().mockResolvedValue('a')
      const mockB = vi.fn().mockResolvedValue('b')
      const cachedA = cachedApi('test:invalidate:a', mockA)
      const cachedB = cachedApi('test:invalidate:b', mockB)

      await cachedA()
      await cachedB()
      expect(mockA).toHaveBeenCalledTimes(1)
      expect(mockB).toHaveBeenCalledTimes(1)

      // 只失效 A
      invalidateApiCache('test:invalidate:a')

      await cachedA() // 重新请求
      await cachedB() // 命中缓存

      expect(mockA).toHaveBeenCalledTimes(2)
      expect(mockB).toHaveBeenCalledTimes(1)
    })
  })

  // ==========================================================================
  // invalidateByPrefix 按前缀批量失效
  // ==========================================================================
  describe('invalidateByPrefix', () => {
    it('按前缀批量失效，命中前缀的 key 重新请求，其他 key 仍命中缓存', async () => {
      let countA = 0
      let countB = 0
      let countC = 0
      const mockA = vi.fn().mockImplementation(() => Promise.resolve(`a-${++countA}`))
      const mockB = vi.fn().mockImplementation(() => Promise.resolve(`b-${++countB}`))
      const mockC = vi.fn().mockImplementation(() => Promise.resolve(`c-${++countC}`))
      const cachedA = cachedApi('pre:a', mockA)
      const cachedB = cachedApi('pre:b', mockB)
      const cachedC = cachedApi('other:c', mockC)

      await cachedA()
      await cachedB()
      await cachedC()
      expect(mockA).toHaveBeenCalledTimes(1)
      expect(mockB).toHaveBeenCalledTimes(1)
      expect(mockC).toHaveBeenCalledTimes(1)

      invalidateByPrefix('pre:')

      await cachedA()
      await cachedB()
      await cachedC()

      // 命中前缀的两个 key 被失效后重新请求
      expect(mockA).toHaveBeenCalledTimes(2)
      expect(mockB).toHaveBeenCalledTimes(2)
      // 未命中前缀的 key 仍命中缓存
      expect(mockC).toHaveBeenCalledTimes(1)
    })

    it('对不存在的前缀调用不抛错', async () => {
      await cachedApi('pre:noop', vi.fn().mockResolvedValue('x'))()
      expect(() => invalidateByPrefix('never-used-prefix:')).not.toThrow()
    })

    it('b539：无命中前缀不递增全局代次，无关在途请求仍可写缓存', async () => {
      let resolveDept!: (v: string) => void
      const deptFn = vi.fn(
        () =>
          new Promise<string>((resolve) => {
            resolveDept = resolve
          })
      )
      const dept = cachedApi('dept:tree:unmatchedPrefix', deptFn)
      const pending = dept()
      invalidateByPrefix('cfg:')
      resolveDept('DEPT')

      expect(await pending).toBe('DEPT')
      let extra = 0
      const probe = cachedApi('dept:tree:unmatchedPrefix', () => {
        extra++
        return Promise.resolve('PROBE')
      })
      expect(await probe()).toBe('DEPT')
      expect(extra).toBe(0)
      expect(deptFn).toHaveBeenCalledTimes(1)
    })

    it('b532：空前缀/非字符串不得清空全部缓存或递增代次', async () => {
      const fnA = vi.fn().mockResolvedValue('A')
      const fnB = vi.fn().mockResolvedValue('B')
      const a = cachedApi('keep:a', fnA)
      const b = cachedApi('keep:b', fnB)
      await a()
      await b()

      expect(() => invalidateByPrefix('')).not.toThrow()
      expect(() => invalidateByPrefix(undefined as unknown as string)).not.toThrow()

      expect(await a()).toBe('A')
      expect(await b()).toBe('B')
      expect(fnA).toHaveBeenCalledTimes(1)
      expect(fnB).toHaveBeenCalledTimes(1)

      // 在途请求仍按原代次回写缓存（epoch 未被空前缀误递增）
      let resolveC!: (v: string) => void
      const fnC = vi.fn(
        () =>
          new Promise<string>((resolve) => {
            resolveC = resolve
          })
      )
      const c = cachedApi('keep:c', fnC)
      const p = c()
      invalidateByPrefix('')
      resolveC('C')
      await p
      expect(await c()).toBe('C')
      expect(fnC).toHaveBeenCalledTimes(1)
    })

    // b257：纯在途（无 cacheMap 条目）的前缀 key 也必须被失效——原实现只遍历 cacheMap，
    // 在途项漏删且代次不变 ⇒ 下次调用命中旧 pending + 旧响应写回（配置改完拿旧口令形态）。
    it('前缀失效覆盖纯在途 key，旧响应不写回', async () => {
      let resolveOld: ((v: string) => void) | undefined
      const oldFn = vi.fn(
        () =>
          new Promise<string>((resolve) => {
            resolveOld = resolve
          })
      )
      const cached = cachedApi('cfg:inflight:initPassword', oldFn)
      const oldP = cached() // 挂在途，cacheMap 无此 key
      expect(oldFn).toHaveBeenCalledTimes(1)

      invalidateByPrefix('cfg:') // 必须删纯在途 key + 代次 +1

      let resolveNew: ((v: string) => void) | undefined
      const newFn = vi.fn(
        () =>
          new Promise<string>((resolve) => {
            resolveNew = resolve
          })
      )
      const cachedNew = cachedApi('cfg:inflight:initPassword', newFn)
      const newP = cachedNew()
      expect(newFn).toHaveBeenCalledTimes(1)

      resolveOld!('OLD_PWD')
      await oldP
      resolveNew!('NEW_PWD')
      await newP

      let extra = 0
      const probe = cachedApi('cfg:inflight:initPassword', () => {
        extra++
        return Promise.resolve('PROBE')
      })
      expect(await probe()).toBe('NEW_PWD')
      expect(extra).toBe(0)
    })

    // b258：b257 让失效入口递增代次后，在途 .finally 里的 epoch 条件成了多余枷锁——
    // 失效一个前缀令 epoch+1 时，**无关 key** 的在途请求完成会因 epoch 不匹配而不删
    // 自己的 pending ⇒ pendingMap 残留已 resolve 的僵尸 Promise（旧数据），下次调用
    // 直接命中它返回旧值（配置页改配置后部门树仍看到旧树的真实受害者）。
    it('失效一个前缀不得让无关 key 的在途 pending 变僵尸', async () => {
      // 先让前缀真实命中一个 key（否则 b539 起无命中不再递增代次，不构成 b258 场景）
      await cachedApi('cfg:initPassword', vi.fn().mockResolvedValue('OLD_PWD'))()
      let resolveDept: ((v: string) => void) | undefined
      const deptFn = vi.fn(
        () =>
          new Promise<string>((resolve) => {
            resolveDept = resolve
          })
      )
      const dept = cachedApi('dept:tree', deptFn)
      const p1 = dept() // epoch=N，pendingMap['dept:tree']=p1
      expect(deptFn).toHaveBeenCalledTimes(1)

      invalidateByPrefix('cfg:') // 命中 cfg:initPassword，epoch N→N+1

      resolveDept!('OLD_DEPT')
      await p1

      // 再调部门树：必须真正出网，不得命中僵尸 pending 返回旧值
      const deptFn2 = vi.fn().mockResolvedValue('NEW_DEPT')
      const result = await cachedApi('dept:tree', deptFn2)()
      expect(result).toBe('NEW_DEPT')
      expect(deptFn2).toHaveBeenCalledTimes(1)
    })
  })

  // ==========================================================================
  // clearAllApiCache 清空所有缓存
  // ==========================================================================
  describe('clearAllApiCache', () => {
    it('清空所有缓存，所有 key 下次调用都重新请求', async () => {
      const mockA = vi.fn().mockResolvedValue('a')
      const mockB = vi.fn().mockResolvedValue('b')
      const cachedA = cachedApi('test:clear:a', mockA)
      const cachedB = cachedApi('test:clear:b', mockB)

      await cachedA()
      await cachedB()
      expect(mockA).toHaveBeenCalledTimes(1)
      expect(mockB).toHaveBeenCalledTimes(1)

      // 命中缓存
      await cachedA()
      await cachedB()
      expect(mockA).toHaveBeenCalledTimes(1)
      expect(mockB).toHaveBeenCalledTimes(1)

      // 清空全部
      clearAllApiCache()

      await cachedA()
      await cachedB()
      expect(mockA).toHaveBeenCalledTimes(2)
      expect(mockB).toHaveBeenCalledTimes(2)
    })

    it('清空后再调用不会返回旧的缓存数据', async () => {
      let count = 0
      const mockFn = vi.fn().mockImplementation(() => Promise.resolve(`v-${++count}`))
      const cached = cachedApi('test:clearStale', mockFn)

      const first = await cached()
      expect(first).toBe('v-1')

      clearAllApiCache()

      const second = await cached()
      expect(second).toBe('v-2')
    })

    // b253 F-B：会话边界在途请求回写污染——clearAllApiCache 后旧 Promise 仍会 resolve，
    // 若无 epoch 代次，它把旧账号数据写进新会话缓存；且旧 finally 会误删新会话的 pending。
    it('会话切换后在途响应不得写入新会话缓存，也不得误删新会话的 pending', async () => {
      let resolveOld: ((v: string) => void) | undefined
      const oldFn = vi.fn(
        () =>
          new Promise<string>((resolve) => {
            resolveOld = resolve
          })
      )
      const cached = cachedApi('test:sessionBoundary', oldFn)

      const oldP = cached() // 旧账号发起，挂在途
      expect(oldFn).toHaveBeenCalledTimes(1)
      clearAllApiCache() // 换号：epoch++、清缓存与 pending

      // 新会话对同 key 发起新请求（应真正出网，不复用旧 pending）
      let resolveNew: ((v: string) => void) | undefined
      const newFn = vi.fn(
        () =>
          new Promise<string>((resolve) => {
            resolveNew = resolve
          })
      )
      const cachedNew = cachedApi('test:sessionBoundary', newFn)
      const newP = cachedNew()
      expect(newFn).toHaveBeenCalledTimes(1)

      // 旧响应回来：不得写缓存、不得删新 pending
      resolveOld!('OLD_TENANT')
      await oldP
      resolveNew!('NEW_TENANT')
      await newP

      // 再调一次必须命中新会话的缓存 'NEW_TENANT'，而非旧值
      let extraCalls = 0
      const probe = cachedApi('test:sessionBoundary', () => {
        extraCalls++
        return Promise.resolve('PROBE')
      })
      expect(await probe()).toBe('NEW_TENANT')
      expect(extraCalls).toBe(0)
    })
  })
})

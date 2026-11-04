/**
 * 模板可用的全局属性（`app.config.globalProperties`）的唯一实现处。
 *
 * 单独成模块的理由：`main.ts` 注册它，组件级单测经 `@vue/test-utils` 的
 * `config.global.mocks` 复用**同一份**。在测试里另写一遍 `(t, p) => parseTime(t, p, true)`
 * 就有两份时区口径（㉘）——生产把 `tz` 改掉而测试不动时，测试照样绿着断言一个
 * 已经不存在的行为；而"模板里裸名调用 `parseTime`"的合法性由
 * `utils/templateUndefined.guard.test.ts`（eslint `ignores` 恰为 `['parseTime']`）钉住，
 * 与这里是不是同一份实现无关。
 *
 * 为什么它是全局而不是逐文件 import：见 `main.ts` M-12 的第九条核查
 * （28 个 `.vue` 的模板插值共 31 处裸名调用，且承担"默认追加本地时区偏移后缀"的展示约定）。
 */
import { parseTime } from '@/utils/stepby'

/** 模板时间过滤器：与 `parseTime` 同源，只是把 `tz` 固定为 true。 */
export function templateParseTime(time: unknown, pattern?: string): string | null {
  return parseTime(time as string | number | Date | null | undefined, pattern, true)
}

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
import { formatZonedWallclock, parseTime } from '@/utils/stepby'

/** 模板时间过滤器：与 `parseTime` 同源，只是把 `tz` 固定为 true。 */
export function templateParseTime(time: unknown, pattern?: string): string | null {
  return parseTime(time as string | number | Date | null | undefined, pattern, true)
}

/**
 * 模板可用的"指定时区墙钟"过滤器（b458）：`parseTime` 的**时区感知**版本。
 *
 * 立的案：后端有合法的"别的时区的墙钟串"（`JobVo.nextValidTime` 按
 * `[scheduler].timezone` 产出，见 `common::datetime::format_tz_wallclock`），
 * 而 `parseTime` 对空格串一律按**浏览器本地时区**解释。调度时区与浏览器不同时
 * 静默偏 8 小时——数字看起来完全正常，只是不对。
 *
 * 为什么不带 `tz=true` 的时区后缀：这里显示的是**调度时区的墙钟**，
 * 后缀若写"浏览器时区"反而制造新歧义。调用方应把时区名单独展示（如 `(Asia/Shanghai)`）。
 */
export function templateFormatZonedWallclock(time: unknown, tzName: unknown, pattern?: string): string | null {
  return formatZonedWallclock(time as string | null | undefined, tzName as string | null | undefined, pattern)
}

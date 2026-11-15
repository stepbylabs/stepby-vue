/**
 * vue-router `RouteMeta` 的项目级扩员（b176）。
 *
 * `RouteMeta` 缺省是 `Record<PropertyKey, unknown>`，于是 `meta.icon` / `meta.link` /
 * `meta.activeMenu` 在模板里全是 `unknown` —— 侧边栏 `:default-active`、`<svg-icon :icon-class>`、
 * iframe `:src` 这类"必填 string"的位置会各报一条 TS2322/TS2345，而它们读的其实是同一份
 * 由后端 `MetaVo` 投递的菜单元数据（`src/types/api/menu.ts`）。
 *
 * 这里按**真实读写面**登记：后端 `MetaVo`（`service/auth_service.rs:265`）投递 title/icon/
 * noCache/link/i18nKey，静态路由（`router/index.ts`）另写 affix/activeMenu/breadcrumb。
 * 刻意**不**登记 `permissions` / `roles`：它们是路由记录的**顶层**属性
 * （`dynamicRoutes[].permissions`），从来不在 `meta` 里 —— 登记进 RouteMeta 等于凭空造出
 * 一个没人写、没人读的键，下次有人照着它写 `meta.permissions` 会静默拿到 undefined。
 * 未登记的自定义键（租户扩展）仍走 `RouteMeta` 自带的索引签名 ⇒ `unknown`，不会误报。
 *
 * 注意：本文件必须是**模块**（有 import/export），才能做模块扩员；
 * 写成脚本作用域会变成"环境模块声明"，整块顶替真实 vue-router 模块（b151 的 global.d.ts 事故）。
 */
import 'vue-router'

declare module 'vue-router' {
  interface RouteMeta {
    /** 侧边栏/面包屑/页签展示名（后端 menu_name 原值） */
    title?: string
    /** i18n 翻译 key：优先 `t(i18nKey)`，回退 `title` 原文 */
    i18nKey?: string
    /** 图标名（对应 src/assets/icons/svg 下的 svg 文件名） */
    icon?: string
    /** 外链地址（http(s):// 开头）：有值时按 iframe 内嵌，不渲染面包屑 */
    link?: string
    /** 详情页高亮的父菜单路径（如 /system/user） */
    activeMenu?: string
    /** true = 不被 <keep-alive> 缓存 */
    noCache?: boolean
    /** true = 固定在页签栏，不可关闭 */
    affix?: boolean
    /** 面包屑里隐藏该层（默认显示） */
    breadcrumb?: boolean
  }
}

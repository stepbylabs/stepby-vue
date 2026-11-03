/**
 * Element Plus **运行时确实消费、但声明里没有**的属性面（b151 #22）。
 *
 * ## 立的案与它的两条腿（都是实测，不是推断）
 *
 * `src/utils/request.ts` 的网络错误分支写的是
 * `ElMessage({ message: '…点击此处重试', onClick: () => 重发原请求 })`，
 * 而 `MessageProps`（`node_modules/element-plus/es/components/message/src/message.d.ts`）
 * **没有 `onClick`** ⇒ `vue-tsc` 报 TS2353。
 *
 * "类型里没有"不等于"运行时不生效"，所以先量运行时，三个事实：
 *
 * 1. `message/src/method.mjs::createMessage` 把**整份 options 原样铺进 vnode props**
 *    （`const props = { ...options, id, onClose, onDestroy }` → `createVNode(message, props)`），
 *    没有按键白名单过滤；
 * 2. 消息组件**没有** `inheritAttrs: false`（`message.vue_vue_type_script_setup_true_lang.mjs`
 *    全文 grep 0 命中），渲染根是单一元素 ⇒ 未声明的 `onClick` 按 Vue 3 的透传规则
 *    成为根元素 `.el-message` 上的 click 监听器；
 * 3. 真跑核对（vitest + 真实 `element-plus` + jsdom）：`ElMessage({ onClick })` 之后
 *    `document.querySelector('.el-message').click()` ⇒ 处理器被调用**恰好 1 次**。
 *
 * ⇒ 这一条属于"库真的消费、只是没声明"（与 `sortablejs` 的 `handle` 同批处置，AGENTS ㉘：
 * 缺的是我们的声明，不是库的能力），所以**把它声明出来**，而不是 cast、也不是
 * `@ts-expect-error`（后者会把这句当成"库不支持"，等于给下一位读者签了一个假结论）。
 *
 * ## 为什么这条增强必须和一条真链路测试同批存在
 *
 * 透传成立的前提是"根元素唯一 + 库没关 inheritAttrs + options 不被过滤"这三条**库内实现事实**，
 * 它们都不在 Element Plus 的公开契约里。任何一条变了，重试就会**静默失效**——屏幕上照旧写着
 * "点击此处重试"，而点了什么都没有发生（b112/b139/㊺ 那一族"界面在撒谎"）。
 * 判据住在 `src/utils/request.retry.test.ts`：它测的是真链路
 * （GET 网络错误 ⇒ 拦截器弹出的那条消息 ⇒ 点击 ⇒ 原请求真的再发一次），
 * 不是"这个键在类型里存在"。
 */
export {}

declare module 'element-plus' {
  interface MessageProps {
    /**
     * 未声明的透传属性：`ElMessage(options)` 的 options 整体进 vnode props，
     * 该键落到消息根元素 `.el-message` 上成为 click 监听器（取证见本文件头）。
     */
    onClick?: (evt: MouseEvent) => void
  }
}

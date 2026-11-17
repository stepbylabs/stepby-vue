/**
 * 表单构建器里「就地编辑项」的稳定行键（b189）。
 *
 * 问题背景：`RightPanel.vue` 的正则校验列表曾用 `:key="item.pattern"`、选项列表曾用
 * `item-key="label"` / `:key="element.label"`——键来源正是用户在输入框里就地编辑的字段。
 * 每敲一个字符，key 就变了（'' → 'a' → 'ab'…），Vue 判定"这是新行"⇒ 销毁重建整个
 * `<div>`（连同两个 `<el-input>`）⇒ 输入框逐字符失焦；两条新规则 pattern 都为空时
 * 两个 key 都是 ''，触发 `Duplicate keys detected` 且删除中间行可能移错 DOM。
 *
 * 解法：按**对象身份**发号，而不是按字段值。WeakMap 以行对象为键：
 * - 同一对象无论字段怎么改，键恒定 ⇒ 输入不重挂载、不重建、不丢焦点；
 * - 两个字段值完全相同的不同对象拿到不同键 ⇒ 无重复 key；
 * - 不往对象上写任何属性 ⇒ 不进 `JSON.stringify(drawingList)` ⇒ 生成代码/存档形状零漂移。
 *
 * 为什么不用"push 时生成 uid 字段"：手工导入的配置没有 uid，两个同 label 的旧选项仍会
 * 撞键；而且 uid 会被序列化进生成产物。WeakMap 对新造/导入对象一视同仁，天然覆盖两路。
 *
 * 为什么 WeakMap 而不是普通 Map：行对象被删/被替换后可被 GC，不滞留（面板会被反复打开、
 * 切换字段，长会话里累积对象若常驻会慢慢吃内存）。
 */
const ROW_KEYS = new WeakMap<object, number>()
let nextKey = 0

/**
 * 返回该行对象在本会话内稳定且唯一的行键。
 * 同一个对象重复调用恒得同一个值；不同对象（哪怕字段完全一样）恒得不同值。
 */
export function stableRowKey(row: object): number {
  let key = ROW_KEYS.get(row)
  if (key === undefined) {
    key = ++nextKey
    ROW_KEYS.set(row, key)
  }
  return key
}

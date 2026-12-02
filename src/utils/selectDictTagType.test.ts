import { selectDictLabel, selectDictTagType, EL_TAG_TYPES } from '@/utils/stepby'

/**
 * b445：`selectDictTagType` 的单测。
 *
 * 立在两个真实后果上（不是"覆盖函数"）：
 *
 * 1. **文案与色档必须同源**。b440 让 15+ 页的 status 文案跟字典走，色档却手写在
 *    `:type` 里。管理员把某档在字典页标成 `warning`（或加第三档）后，这些页仍渲染
 *    `danger`，而走 `<dict-tag>` 的页会变 —— 同一状态两种颜色。本函数是那个"同一份
 *    字典"的落点，所以它必须与 `selectDictLabel` **查同一行**。
 *
 * 2. **未命中必须是 `undefined` 而不是兜底色**。返回 `'danger'` 会让"字典没加载出来"
 *    （`useDict` 失败读数是 `[]`）与"这档字典里就是红的"逐像素同形；`undefined` 交给
 *    EP 缺省样式，与 `DictTag` 的处理一致，至少视觉上不冒充某一档。
 */
describe('selectDictTagType', () => {
  const datas = [
    { value: '0', label: '正常', elTagType: 'primary' },
    { value: '1', label: '停用', elTagType: 'danger' }
  ]

  it('命中时返回该行字典的 elTagType', () => {
    expect(selectDictTagType(datas, '0')).toBe('primary')
    expect(selectDictTagType(datas, '1')).toBe('danger')
  })

  it('与 selectDictLabel 查同一行（文案与色档同源）', () => {
    // 这条是主判据：若两函数各自的匹配逻辑漂移（比如一个按 ==、一个按 ===），
    // 就会出现"文案说正常、颜色是停用的红"。
    for (const d of datas) {
      const label = selectDictLabel(datas, d.value)
      const tagType = selectDictTagType(datas, d.value)
      expect(label, `value=${d.value} 的文案`).toBe(d.label)
      expect(tagType, `value=${d.value} 的色档`).toBe(d.elTagType)
    }
  })

  it('数字 value 通过类型转换匹配（后端 status 有时是数字）', () => {
    expect(selectDictTagType(datas, 0)).toBe('primary')
    expect(selectDictTagType(datas, 1)).toBe('danger')
  })

  it('未命中返回 undefined（不冒充某一档颜色）', () => {
    expect(selectDictTagType(datas, '9')).toBeUndefined()
  })

  it('空字典返回 undefined —— "字典没加载出来"不得渲染成红色', () => {
    expect(selectDictTagType([], '0')).toBeUndefined()
    expect(selectDictTagType({}, '0')).toBeUndefined()
  })

  it('undefined / null value 返回 undefined', () => {
    expect(selectDictTagType(datas, undefined)).toBeUndefined()
    expect(selectDictTagType(datas, null as unknown as undefined)).toBeUndefined()
  })

  it('字典行 elTagType 缺失或不在五档内 ⇒ undefined（EP 只有五个具名档位）', () => {
    const odd = [
      { value: '0', label: '无档' },
      { value: '1', label: '空串', elTagType: '' },
      { value: '2', label: '自由串', elTagType: 'orange' },
      { value: '3', label: '脏值', elTagType: 'danger ' }
    ]
    for (const d of odd) {
      expect(selectDictTagType(odd, d.value), `value=${d.value} 的 elTagType='${d.elTagType}'`).toBeUndefined()
    }
  })

  it('EL_TAG_TYPES 恰为 EP el-tag 的五个具名档位', () => {
    // 多写一个会渲染成 `el-tag--<未知>` 的无样式类；少写一个会让该档静默退化成灰。
    expect([...EL_TAG_TYPES].sort()).toEqual(['danger', 'info', 'primary', 'success', 'warning'])
  })

  it('支持对象形态的字典读入（与 selectDictLabel 同签名）', () => {
    const asObject = { a: datas[0], b: datas[1] }
    expect(selectDictTagType(asObject, '0')).toBe('primary')
    expect(selectDictTagType(asObject, '1')).toBe('danger')
  })

  // b445 真机实测到的存量数据形态：`sys_dict_data` 允许同 `(dict_type, dict_value)` 多行
  // （`sys_normal_disable` 的 `dict_code` 1 与 6 都是 value='0'，前者 listClass 为空）。
  // 按"首个匹配"取会命中空值那行 ⇒ 返回 undefined ⇒ 页面上所有标签都变灰，
  // 而管理员在字典页明明把该档设成了 primary。
  it('重复 dict_value 时不得被"空 listClass"的那行遮蔽', () => {
    const dup = [
      { value: '0', label: '正常', elTagType: '' },
      { value: '0', label: '正常', elTagType: 'primary' },
      { value: '1', label: '停用', elTagType: 'danger' }
    ]
    expect(selectDictTagType(dup, '0'), '空档位行遮蔽了后面配了颜色的同值行').toBe('primary')
    expect(selectDictTagType(dup, '1')).toBe('danger')
  })

  it('重复 dict_value 且全都没配档位 ⇒ 仍是 undefined（不凭空造颜色）', () => {
    const dup = [
      { value: '0', label: '正常', elTagType: '' },
      { value: '0', label: '正常' },
      { value: '0', label: '正常', elTagType: 'orange' }
    ]
    expect(selectDictTagType(dup, '0')).toBeUndefined()
  })

  it('重复 dict_value 时取第一个**合法**档位（不跳过已配色的首行）', () => {
    const dup = [
      { value: '0', label: '正常', elTagType: 'success' },
      { value: '0', label: '正常', elTagType: 'danger' }
    ]
    expect(selectDictTagType(dup, '0'), '首行已配档位时应取首行，不得跳到后面').toBe('success')
  })

  // b446：文案与色档必须来自**同一行**。
  //
  // 修前两个函数各自遍历、规则微差：label 取首行、tagType 跳过空档位取次行 ⇒
  // 单元格拼出「首行的文案 + 次行的颜色」，那是**任何人在字典里都没配过的组合**。
  // 真机数据恰好两行文案相同（所以看不出来），这是"碰巧没坏"而不是"结构上不会坏"。
  it('文案与色档必须来自同一行（不得拼出没人配过的组合）', () => {
    // 这一形态是**唯一能暴露"两个函数各自遍历"的数据**（实测筛过 3 种组合）：
    //   首行 label 有值、档位空；次行 label 空、档位有值。
    // 变异回"各自遍历"时：label 取首行 'A'、tagType 跳过空档位取次行 'primary'
    // ⇒ 拼出「文案 A + 颜色 primary」，而这行组合在字典里根本不存在。
    const dup = [
      { value: '0', label: 'A', elTagType: '' },
      { value: '0', label: '', elTagType: 'primary' }
    ]
    const label = selectDictLabel(dup, '0')
    const tagType = selectDictTagType(dup, '0')
    const rowOfLabel = dup.find((d) => d.label === label)
    expect(rowOfLabel, `文案 ${label} 不在任何字典行里`).toBeDefined()
    expect(
      tagType,
      `文案取自「${JSON.stringify(rowOfLabel!.label)}」那行（档位 ${JSON.stringify(rowOfLabel!.elTagType)}）` +
        `但颜色是 ${tagType} —— 两者来自不同行，拼出了字典里不存在的组合`
    ).toBe(rowOfLabel!.elTagType || undefined)
  })

  it('信息更全的行优先（文案与色档都取它）', () => {
    const dup = [
      { value: '0', label: '', elTagType: '' },
      { value: '0', label: '启用', elTagType: 'primary' }
    ]
    expect(selectDictLabel(dup, '0')).toBe('启用')
    expect(selectDictTagType(dup, '0')).toBe('primary')
  })

  it('单行场景行为与改造前逐字一致（不得因选行规则变化而回归）', () => {
    const single = [{ value: '0', label: '正常', elTagType: 'primary' }]
    expect(selectDictLabel(single, '0')).toBe('正常')
    expect(selectDictTagType(single, '0')).toBe('primary')
    // 未命中仍返回原值（不是空串）
    expect(selectDictLabel(single, '9')).toBe('9')
    expect(selectDictTagType(single, '9')).toBeUndefined()
  })
})

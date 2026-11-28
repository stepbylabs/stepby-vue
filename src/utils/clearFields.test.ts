import { describe, it, expect } from 'vitest'
import { collectClearedFields } from './clearFields'

/** 与租户编辑表单的联系人三项同形（可选字符串） */
interface Contact {
  contactName?: string
  contactPhone?: string
  contactEmail?: string
}

const FIELDS = ['contactName', 'contactPhone', 'contactEmail'] as const

describe('collectClearedFields：把"用户清空"翻译成显式清空声明（b372）', () => {
  it('原来有值、现在空 ⇒ 声明清空（这是唯一能真正删掉值的路径）', () => {
    const cleared = collectClearedFields<Contact>(
      { contactName: '', contactPhone: undefined, contactEmail: '   ' },
      { contactName: '张三', contactPhone: '13800000000', contactEmail: 'a@b.c' },
      FIELDS
    )
    expect(cleared).toEqual(['contactName', 'contactPhone', 'contactEmail'])
  })

  it('原来就空、现在也空 ⇒ 不声明（避免每次保存都写无意义的清空审计）', () => {
    expect(collectClearedFields<Contact>({ contactName: '' }, { contactName: '' }, FIELDS)).toEqual([])
    expect(collectClearedFields<Contact>({ contactName: '' }, null, FIELDS)).toEqual([])
    expect(collectClearedFields<Contact>({}, undefined, FIELDS)).toEqual([])
  })

  it('改成新值 ⇒ 不声明（普通更新，由字段值本身生效）', () => {
    expect(collectClearedFields<Contact>({ contactName: '李四' }, { contactName: '张三' }, FIELDS)).toEqual([])
  })

  it('只声明真正被清空的那一个字段，不连带其它字段', () => {
    expect(
      collectClearedFields<Contact>(
        { contactName: '张三', contactPhone: '' },
        { contactName: '张三', contactPhone: '138' },
        FIELDS
      )
    ).toEqual(['contactPhone'])
  })
})

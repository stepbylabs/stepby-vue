import { describe, expect, it } from 'vitest'
import { moveTemplateField, resolveTemplateSelection, templateFieldLabel } from './templateFields'
import type { AsyncImportTemplateField } from '@/api/system/asyncImport'

const fields: AsyncImportTemplateField[] = [
  { key: 'loginName', labelZh: '登录名称', labelEn: 'Login Name', required: true, sensitive: false },
  { key: 'nickName', labelZh: '用户姓名', labelEn: 'Nickname', required: true, sensitive: false },
  { key: 'email', labelZh: '邮箱', labelEn: 'Email', required: false, sensitive: true },
  { key: 'remark', labelZh: '备注', labelEn: 'Remark', required: false, sensitive: false }
]

describe('AsyncImportDialog 模板字段纯函数（b641）', () => {
  it('按语言取字段标签并在缺失时回退另一种语言', () => {
    expect(templateFieldLabel(fields[0]!, 'zh-CN')).toBe('登录名称')
    expect(templateFieldLabel(fields[0]!, 'en-US')).toBe('Login Name')
    expect(templateFieldLabel({ ...fields[0]!, labelZh: '中文', labelEn: '' }, 'en-US')).toBe('中文')
  })

  it('无保存偏好时返回全部字段默认顺序', () => {
    expect(resolveTemplateSelection(fields, undefined)).toEqual(['loginName', 'nickName', 'email', 'remark'])
    expect(resolveTemplateSelection(fields, [])).toEqual(['loginName', 'nickName', 'email', 'remark'])
  })

  it('合法保存偏好保留自定义顺序并过滤未知/重复字段', () => {
    expect(resolveTemplateSelection(fields, ['email', 'nickName', 'unknown', 'loginName', 'email'])).toEqual([
      'email',
      'nickName',
      'loginName'
    ])
  })

  it('保存偏好缺少必填列时回退全部字段默认顺序', () => {
    expect(resolveTemplateSelection(fields, ['loginName', 'email'])).toEqual([
      'loginName',
      'nickName',
      'email',
      'remark'
    ])
    expect(resolveTemplateSelection(fields, ['unknown'])).toEqual(['loginName', 'nickName', 'email', 'remark'])
  })

  it('moveTemplateField 支持上移/下移且越界不变', () => {
    const base = ['a', 'b', 'c']
    expect(moveTemplateField(base, 2, -1)).toEqual(['a', 'c', 'b'])
    expect(moveTemplateField(base, 0, 1)).toEqual(['b', 'a', 'c'])
    expect(moveTemplateField(base, 0, -1)).toEqual(base)
    expect(moveTemplateField(base, 2, 1)).toEqual(base)
    expect(moveTemplateField(base, 9, 1)).toEqual(base)
    expect(base).toEqual(['a', 'b', 'c'])
  })
})

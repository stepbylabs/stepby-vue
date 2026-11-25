import { describe, expect, it } from 'vitest'
import { applyMappingType, type ScimMappingForm } from './mappingType'

function form(mappingType: 'role' | 'dept' = 'role', bindingTargetIds: number[] = [5]): ScimMappingForm {
  return { mappingType, bindingTargetIds }
}

describe('SCIM 组映射类型切换联动（b331）', () => {
  it('真正切换类型时清空绑定目标 ID，防止跨域同号误绑', () => {
    const f = form('role', [5, 8])
    expect(applyMappingType(f, 'dept')).toBe(true)
    expect(f.mappingType).toBe('dept')
    expect(f.bindingTargetIds).toEqual([])
  })

  it('反向切换同样清空', () => {
    const f = form('dept', [5])
    expect(applyMappingType(f, 'role')).toBe(true)
    expect(f.mappingType).toBe('role')
    expect(f.bindingTargetIds).toEqual([])
  })

  it('重复点击当前档位是幂等的：不清空已选目标', () => {
    const f = form('role', [5])
    expect(applyMappingType(f, 'role')).toBe(false)
    expect(f.bindingTargetIds).toEqual([5])
  })

  it('值域外的写回被丢弃，类型与绑定都不动', () => {
    const f = form('role', [5])
    expect(applyMappingType(f, 'admin')).toBe(false)
    expect(applyMappingType(f, null)).toBe(false)
    expect(applyMappingType(f, 42)).toBe(false)
    expect(f.mappingType).toBe('role')
    expect(f.bindingTargetIds).toEqual([5])
  })

  it('清空是原地赋新数组：外部持有的旧引用不被 mutate', () => {
    const ids = [5, 8]
    const f = form('role', ids)
    applyMappingType(f, 'dept')
    expect(f.bindingTargetIds).not.toBe(ids)
    expect(ids).toEqual([5, 8])
  })
})

import { describe, expect, it } from 'vitest'
import { commandMatchesScope } from './recordingCommandScope'

describe('commandMatchesScope', () => {
  it('wildcard and blank match everything', () => {
    expect(commandMatchesScope('*', '/tool/recording')).toBe(true)
    expect(commandMatchesScope('', '/anything')).toBe(true)
    expect(commandMatchesScope(null, '/anything')).toBe(true)
    expect(commandMatchesScope('  ', '/anything')).toBe(true)
  })

  it('exact path and prefix with segment boundary', () => {
    expect(commandMatchesScope('/tool/recording', '/tool/recording')).toBe(true)
    expect(commandMatchesScope('/system', '/system/user')).toBe(true)
    expect(commandMatchesScope('/system/', '/system/user')).toBe(true)
    expect(commandMatchesScope('/system/', '/system')).toBe(true)
    expect(commandMatchesScope('/system//', '/system')).toBe(true)
    expect(commandMatchesScope('/', '/system/user')).toBe(true)
    expect(commandMatchesScope('/tool/', '/toolbox')).toBe(false)
  })

  it('does not match a different segment prefix (no false positive)', () => {
    expect(commandMatchesScope('/tool', '/toolbox/foo')).toBe(false)
    expect(commandMatchesScope('/tool/recording', '/tool/recording-other')).toBe(false)
  })

  it('comma list matches any entry', () => {
    const scope = '/tool/recording, /system/task'
    expect(commandMatchesScope(scope, '/system/task')).toBe(true)
    expect(commandMatchesScope(scope, '/tool/recording')).toBe(true)
    expect(commandMatchesScope(scope, '/monitor/online')).toBe(false)
  })

  it('wildcard entry inside a list matches all', () => {
    expect(commandMatchesScope('/system, *', '/monitor/online')).toBe(true)
  })

  it('empty route path never matches a concrete prefix', () => {
    expect(commandMatchesScope('/system', '')).toBe(false)
  })
})

import {
  isAbsoluteUrl,
  isExternal,
  isPathMatch,
  isEmpty,
  isHttp,
  toPositiveInt,
  verifyImageMagicBytes
} from '@/utils/validate'
import { afterEach, vi } from 'vitest'

/** 构造内存 File：bytes 为文件内容，name 用于扩展名白名单判断 */
function makeFile(bytes: number[], name: string): File {
  return new File([new Uint8Array(bytes)], name, { type: 'application/octet-stream' })
}

/** 用可解析 File 内容的 MockFileReader 替换全局 FileReader（jsdom 默认不读取内容） */
function stubFileReader(): void {
  class MockFileReader {
    onload: (() => void) | null = null
    onerror: (() => void) | null = null
    result: ArrayBuffer | null = null
    readAsArrayBuffer(blob: Blob): void {
      blob
        .arrayBuffer()
        .then((buf) => {
          this.result = buf
          this.onload?.()
        })
        .catch(() => this.onerror?.())
    }
  }
  vi.stubGlobal('FileReader', MockFileReader)
}

/** 用拒绝读取的 MockFileReader 覆盖，模拟文件读取失败（onerror 分支） */
function stubFileReaderError(): void {
  class ErrorFileReader {
    onload: (() => void) | null = null
    onerror: (() => void) | null = null
    result: ArrayBuffer | null = null
    readAsArrayBuffer(): void {
      this.onerror?.()
    }
  }
  vi.stubGlobal('FileReader', ErrorFileReader)
}

// ============================================================================
// isExternal 外链判断
// ============================================================================
describe('isExternal', () => {
  it('http 链接为外链', () => {
    expect(isExternal('http://example.com')).toBe(true)
  })

  it('https 链接为外链', () => {
    expect(isExternal('https://example.com')).toBe(true)
  })

  it('mailto 链接为外链', () => {
    expect(isExternal('mailto:test@example.com')).toBe(true)
  })

  it('tel 链接为外链', () => {
    expect(isExternal('tel:13800138000')).toBe(true)
  })

  it('相对路径不是外链', () => {
    expect(isExternal('/system/user')).toBe(false)
  })

  it('协议相对地址是外链（//host 自带 host，不得被拼上 baseAPI）', () => {
    expect(isExternal('//cdn.example.com/a.png')).toBe(true)
    expect(isExternal('//')).toBe(true)
  })

  it('路由 name 不是外链', () => {
    expect(isExternal('system')).toBe(false)
  })

  it('空字符串不是外链', () => {
    expect(isExternal('')).toBe(false)
  })

  it('非字符串输入不抛错', () => {
    expect(isExternal(undefined as unknown as string)).toBe(false)
  })

  it('b516：URL scheme 大小写不敏感，与 isHttp/isAbsoluteUrl 口径一致', () => {
    expect(isExternal('HTTPS://example.com')).toBe(true)
    expect(isExternal('HTTP://example.com')).toBe(true)
    expect(isExternal('MAILTO:test@example.com')).toBe(true)
    expect(isExternal('TEL:13800138000')).toBe(true)
    // 大小写混合仍不得把站内路由误判为外链
    expect(isExternal('System/User')).toBe(false)
  })
})

// ============================================================================
// isAbsoluteUrl 绝对地址判断（IframeToggle 语义）
// ============================================================================
describe('isAbsoluteUrl', () => {
  it('http(s) 与协议相对地址是绝对地址', () => {
    expect(isAbsoluteUrl('https://x.test/a')).toBe(true)
    expect(isAbsoluteUrl('http://x.test/a')).toBe(true)
    expect(isAbsoluteUrl('//x.test/a')).toBe(true)
  })

  it('站内路径不是绝对地址（即使查询串里含 https）', () => {
    expect(isAbsoluteUrl('/iframe?u=https://x.test')).toBe(false)
    expect(isAbsoluteUrl('/system/user')).toBe(false)
  })

  it('mailto/tel 不是可嵌入的绝对地址', () => {
    expect(isAbsoluteUrl('mailto:a@x.test')).toBe(false)
    expect(isAbsoluteUrl('tel:13800138000')).toBe(false)
  })
})

// ============================================================================
// isPathMatch 路径匹配
// ============================================================================
describe('isPathMatch', () => {
  it('精确匹配', () => {
    expect(isPathMatch('/system/user', '/system/user')).toBe(true)
  })

  it('* 匹配单层任意字符', () => {
    expect(isPathMatch('/system/*', '/system/user')).toBe(true)
  })

  it('* 不匹配跨层路径', () => {
    // * 被转换为 [^/]*，不匹配 /
    expect(isPathMatch('/system/*', '/system/user/list')).toBe(false)
  })

  it('** 匹配多层路径', () => {
    expect(isPathMatch('/system/**', '/system/user/list')).toBe(true)
  })

  it('? 匹配单个非斜杠字符', () => {
    expect(isPathMatch('/system/?ser', '/system/user')).toBe(true)
    expect(isPathMatch('/system/?ser', '/system/userr')).toBe(false)
  })

  it('不匹配时返回 false', () => {
    expect(isPathMatch('/system/user', '/system/role')).toBe(false)
  })
})

// ============================================================================
// isEmpty 空值判断
// ============================================================================
describe('isEmpty', () => {
  it('null 为空', () => {
    expect(isEmpty(null)).toBe(true)
  })

  it('undefined 为空', () => {
    expect(isEmpty(undefined)).toBe(true)
  })

  it('空字符串为空', () => {
    expect(isEmpty('')).toBe(true)
  })

  it('"undefined" 字符串为空', () => {
    expect(isEmpty('undefined')).toBe(true)
  })

  it('非空字符串不为空', () => {
    expect(isEmpty('hello')).toBe(false)
  })

  it('0 不被判断为空（严格判断，不进行类型转换）', () => {
    // 改进：isEmpty 现在使用严格判断，0 不再被误判为空
    expect(isEmpty(0)).toBe(false)
  })

  it('false 不被判断为空（严格判断，不进行类型转换）', () => {
    // 改进：isEmpty 现在使用严格判断，false 不再被误判为空
    expect(isEmpty(false)).toBe(false)
  })

  it('空数组不被判断为空（严格判断，不进行类型转换）', () => {
    // 改进：isEmpty 现在使用严格判断，[] 不再被误判为空
    expect(isEmpty([])).toBe(false)
  })
})

// ============================================================================
// isHttp HTTP 协议判断
// ============================================================================
describe('isHttp', () => {
  it('http:// 链接', () => {
    expect(isHttp('http://localhost:8080')).toBe(true)
  })

  it('https:// 链接', () => {
    expect(isHttp('https://example.com')).toBe(true)
  })

  it('非 http 链接', () => {
    expect(isHttp('/system/user')).toBe(false)
  })

  it('ftp 链接不是 http', () => {
    expect(isHttp('ftp://files.example.com')).toBe(false)
  })

  it('空字符串', () => {
    expect(isHttp('')).toBe(false)
  })

  // 协议相对 URL：函数注释明写"同时处理以 // 开头的"，而这一支此前**没有任何断言钉住**
  // （b89 取证：`HeaderSearch` 的 `p.slice(p.indexOf('http'))` 正是只在这一支上炸——
  // 串里没有 "http" ⇒ indexOf 回 -1 ⇒ slice(-1) 取到最后一个字符）。
  it('协议相对 //host 是 http（注释声称的那一支）', () => {
    expect(isHttp('//example.com/path')).toBe(true)
  })

  it('裸 // 不得算 http 之外的含义（与上一条同一支，形状边界）', () => {
    expect(isHttp('//')).toBe(true)
    expect(isHttp('///')).toBe(true)
  })

  it('协议必须位于串首且大小写不敏感：串中嵌 http:// 不得算外链', () => {
    expect(isHttp('HTTPS://EXAMPLE.COM/a')).toBe(true)
    expect(isHttp('foohttp://example.com')).toBe(false)
    expect(isHttp('javascript:alert(http://x)')).toBe(false)
    expect(isHttp('/redirect?to=https://example.com')).toBe(false)
  })
})

// ============================================================================
// verifyImageMagicBytes 图片 magic bytes 校验（FE-002）
// ============================================================================
describe('verifyImageMagicBytes', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('PNG magic bytes 通过校验', async () => {
    stubFileReader()
    const file = makeFile([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d], 'a.png')
    expect(await verifyImageMagicBytes(file)).toBe(true)
  })

  it('JPEG magic bytes（FF D8 FF）通过校验', async () => {
    stubFileReader()
    const file = makeFile([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46], 'a.jpg')
    expect(await verifyImageMagicBytes(file)).toBe(true)
  })

  it('GIF magic bytes（GIF87a / GIF89a）通过校验', async () => {
    stubFileReader()
    const gif89 = makeFile([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x01, 0x00], 'a.gif')
    expect(await verifyImageMagicBytes(gif89)).toBe(true)
    const gif87 = makeFile([0x47, 0x49, 0x46, 0x38, 0x37, 0x61, 0x01, 0x00], 'b.gif')
    expect(await verifyImageMagicBytes(gif87)).toBe(true)
  })

  it('GIF 仅匹配 GIF8 前缀但版本字节非法或截断时拒绝（与后端 detect_image_ext 对齐）', async () => {
    stubFileReader()
    const badVersion = makeFile([0x47, 0x49, 0x46, 0x38, 0x00, 0x61, 0x01, 0x00], 'bad.gif')
    expect(await verifyImageMagicBytes(badVersion)).toBe(false)
    const truncated = makeFile([0x47, 0x49, 0x46, 0x38], 'short.gif')
    expect(await verifyImageMagicBytes(truncated)).toBe(false)
  })

  it('扩展名匹配但 magic bytes 不匹配返回 false', async () => {
    stubFileReader()
    const file = makeFile([0xff, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00], 'fake.png')
    expect(await verifyImageMagicBytes(file)).toBe(false)
  })

  it('扩展名不在白名单直接返回 false（不读文件头）', async () => {
    stubFileReader()
    const file = makeFile([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 'a.txt')
    expect(await verifyImageMagicBytes(file)).toBe(false)
  })

  it('allowedTypes 白名单之外的合法图片类型返回 false', async () => {
    stubFileReader()
    const file = makeFile([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 'a.png')
    expect(await verifyImageMagicBytes(file, ['jpeg'])).toBe(false)
  })

  it('文件内容不足 8 字节时仍按已有字节判定', async () => {
    stubFileReader()
    const file = makeFile([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a], 'short.png')
    expect(await verifyImageMagicBytes(file)).toBe(false)
  })

  it('文件读取失败（FileReader onerror）时返回 false', async () => {
    stubFileReaderError()
    const file = makeFile([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 'a.png')
    expect(await verifyImageMagicBytes(file)).toBe(false)
  })

  it('文件名以点结尾时扩展名取空串并判非法', async () => {
    stubFileReader()
    const file = makeFile([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 'photo.')
    expect(await verifyImageMagicBytes(file)).toBe(false)
  })

  it('无扩展名或仅以点开头的隐藏文件名不得把文件名片段当扩展名放行', async () => {
    stubFileReader()
    const noExt = makeFile([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 'png')
    expect(await verifyImageMagicBytes(noExt)).toBe(false)
    const hidden = makeFile([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], '.png')
    expect(await verifyImageMagicBytes(hidden)).toBe(false)
  })

  it('allowedTypes 含未知类型（不在 magic 表）时返回 false', async () => {
    stubFileReader()
    const file = makeFile([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 'a.png')
    expect(await verifyImageMagicBytes(file, ['bmp'])).toBe(false)
  })

  it('扩展名与 allowedTypes 不一致时即使 magic 命中另一允许类型也返回 false', async () => {
    stubFileReader()
    // 文件名 .jpg 不在 allowedTypes（只允许 png），即使内容是真 PNG 也不得放行
    const pngBytesInJpg = makeFile([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 'a.jpg')
    expect(await verifyImageMagicBytes(pngBytesInJpg, ['png'])).toBe(false)
    // 反过来：内容为 JPEG 但文件名 .png 且只允许 png 同样拒绝（magic 不匹配）
    const jpegBytesInPng = makeFile([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46], 'a.png')
    expect(await verifyImageMagicBytes(jpegBytesInPng, ['png'])).toBe(false)
  })

  it('allowedTypes 支持大小写、前导点与 jpg/jpeg 别名归一', async () => {
    stubFileReader()
    const jpeg = makeFile([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46], 'a.jpeg')
    expect(await verifyImageMagicBytes(jpeg, ['.JPG'])).toBe(true)
    const jpg = makeFile([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46], 'a.jpg')
    expect(await verifyImageMagicBytes(jpg, ['JPEG'])).toBe(true)
  })

  it('FileReader 读取同步抛错或中止时返回 false 且不 reject', async () => {
    class ThrowingFileReader {
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      onabort: (() => void) | null = null
      readAsArrayBuffer(): void {
        throw new Error('boom')
      }
    }
    vi.stubGlobal('FileReader', ThrowingFileReader)
    const png = makeFile([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 'a.png')
    await expect(verifyImageMagicBytes(png)).resolves.toBe(false)

    class AbortFileReader {
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      onabort: (() => void) | null = null
      readAsArrayBuffer(): void {
        this.onabort?.()
      }
    }
    vi.stubGlobal('FileReader', AbortFileReader)
    await expect(verifyImageMagicBytes(png)).resolves.toBe(false)
  })
})

// ============================================================================
// toPositiveInt 深链数字参数消毒闸（批七十三 轮 16 接线，此前只有 routeParamNumber
// 守卫测试间接引用它，闸本身的取值契约没有单测 ⇒ 改坏正则或去掉 isSafeInteger 都不会红）
// ============================================================================
describe('toPositiveInt', () => {
  /** 非正整数一律归 0：闸的产出永远是"可直接拼进请求的数"，不是 undefined/NaN */
  const toZero: Array<[string, unknown]> = [
    ['空串', ''],
    ['零', '0'],
    ['负号', '-1'],
    ['小数', '1.5'],
    ['科学计数', '1e3'],
    ['前导空格', ' 4'],
    ['尾随空格', '4 '],
    ['加号', '+4'],
    ['十六进制', '0x4'],
    ['非数字串', 'abc'],
    ['数值溢出（超出安全整数）', '9007199254740992'],
    ['数字 0', 0],
    ['负数', -1],
    ['小数（number）', 2.5],
    ['NaN', NaN],
    ['Infinity', Infinity],
    ['null', null],
    ['undefined', undefined],
    ['布尔', true],
    ['数组（不 coercion）', ['5']],
    ['对象（不 coercion）', { toString: () => '5' }]
  ]
  for (const [label, input] of toZero) {
    it(`${label} ⇒ 0`, () => {
      expect(toPositiveInt(input)).toBe(0)
    })
  }

  it('正整数字符串与数字都按值保留', () => {
    expect(toPositiveInt('7')).toBe(7)
    expect(toPositiveInt('007')).toBe(7)
    expect(toPositiveInt(7)).toBe(7)
    // 恰好等于最大安全整数仍保留（闸只挡"会变成 float 丢精度"的那一侧）
    expect(toPositiveInt('9007199254740991')).toBe(9007199254740991)
  })

  it('产出值可直接拼进请求（不出现 NaN / undefined / 空串）', () => {
    for (const [, input] of toZero) {
      const out = toPositiveInt(input)
      expect(Number.isSafeInteger(out)).toBe(true)
      expect(out).toBeGreaterThanOrEqual(0)
    }
  })
})

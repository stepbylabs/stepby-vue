/**
 * MIME 判据的唯一实现（b493）。
 *
 * 立的案：`blobValidate` 只看 `startsWith('application/json')`，能挡住
 * `application/json;charset=UTF-8`，却漏掉 RFC 7807 的
 * `application/problem+json` —— 网关/框架把错误体标成结构化 JSON 后缀时，
 * 下载通道仍会把 `{"title":"Bad Gateway"}` 存成 `.csv` / `.xlsx` / `.sql`。
 * `saveHttpBlob` 又各自写了一遍 `split(';')` 的 essence 解析；两处判据必须
 * 共用同一份实现，否则新增一个 MIME 就要靠人记得改两处。
 *
 * 只看响应头，不按内容猜：合法文件可以是 JSON 内容但标 `application/octet-stream`
 * （备份 `.json` 包就是），那时必须放行。
 */

/** 取 MIME 分号前的 essence，去空白并转小写；空值返回空串。 */
export function mimeEssence(type: string): string {
  return type.split(';', 1)[0].trim().toLowerCase()
}

/**
 * 是否结构化 JSON 错误体 MIME。
 *
 * 保留旧判据的全部覆盖：`application/json`、带参数的 `application/json;...`、
 * `application/json-seq`（JSON 文本序列）。新增 `+json` 后缀族
 * （`application/problem+json`、`application/vnd.api+json`）与
 * `application/json-patch+json` 这类 `application/json-*` 变体。
 */
export function isJsonMime(type: string): boolean {
  const essence = mimeEssence(type)
  return (
    essence === 'application/json' ||
    essence.startsWith('application/json-') ||
    essence.startsWith('application/json+') ||
    essence.endsWith('+json')
  )
}

/** 是否 HTML/XHTML 错误页 MIME（网关/SPA 回退页的常见形状）。 */
export function isMarkupMime(type: string): boolean {
  const essence = mimeEssence(type)
  return essence === 'text/html' || essence === 'application/xhtml+xml'
}

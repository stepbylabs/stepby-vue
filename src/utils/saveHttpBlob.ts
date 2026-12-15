/**
 * 保存 HTTP 下载响应：**HTTP 200 + JSON/HTML 错误体不得落盘**（b490 / b492 / b493）。
 *
 * 立据：`utils/request` 的 blob 拦截器在 `responseType === 'blob'` 时直接返回
 * `res.data`，不再看 `code`（`src/utils/request.ts:531`）。因此导出端点即使回了
 * `200 application/json` 的 `AjaxResult`，调用方拿到的仍是一个"非空 Blob"——
 * `saveBlob` 只判空载荷，于是错误 JSON 被当成 `.csv` / `.xlsx` 交给用户：
 * 文件名看起来正常、大小非零、双击后是 `{"code":500,...}`。
 *
 * b492 扩到 HTML：网关/SPA 回退页常以 `200 text/html` 返回；本模块服务的表格、
 * 备份出口成功时不可能返回 HTML（CSV/xlsx/SQL/octet-stream），因此 HTML/XHTML
 * 同样按错误体拒绝。通用下载通道不这么判——那里 HTML 文件可能是合法下载目标。
 *
 * b493 扩到 JSON 后缀族：`blobValidate` 原先只认 `application/json` 前缀，
 * `application/problem+json` 这类 RFC 7807 错误体会漏过去；现统一由
 * `utils/mime.isJsonMime` 判断（含 `application/vnd.api+json` 等 `+json`）。
 *
 * 通用下载通道（`utils/request.download` 与 `plugins/download.runDownload`）早已
 * 用 `blobValidate` 挡住 JSON 这一支；本模块把同一判据交给"自己拿 responseType:'blob'
 * 再 saveBlob"的直连出口，避免每个调用点各写一份（写漏一处就是一次静默假成功）。
 *
 * 适用范围：成功响应的 MIME **不是** JSON（含 `+json`）、`text/html` 或
 * `application/xhtml+xml` 的端点。内容可以是二进制/表格，也可以是后端以
 * `application/octet-stream` 下发的 `.json` 包（备份下载即此形状）；判据看响应头，
 * 不按文件内容猜。
 *
 * **可以**用于操作日志归档 `.jsonl`：后端成功分支固定 `application/octet-stream`
 * （`sys_oper_log_handler::download`），JSONL 正文不会被 `blobValidate` 误判；
 * 而 200 的 JSON/HTML 错误体必须拒绝（b493）。
 *
 * 不得用于成功响应本身就会标 `application/json` 的合法 JSON/JSONL 下载（任意文件代理），
 * 也不得用于合法 HTML 文件下载：那会把真文件判坏。这类端点要么走
 * `plugins/download` 的 `useHeaderName` 通道，要么自行按 `Content-Disposition` /
 * 文件名判据处理，不能直接套本函数。
 *
 * 语义与 `utils/request.download` 保持一致：
 * - 返回 `true` 只证明"载荷已交给保存通道"，不证明已落盘（b112 口径）；
 * - 失败只上报**一次**（错误体优先用后端 `msg` 与 `trace_id`，取不到才回通用文案），
 *   调用点不得再补一条"下载失败"。
 */
import i18n from '@/i18n'
import { blobValidate } from '@/utils/stepby'
import { isMarkupMime } from '@/utils/mime'
import { readBlobErrorBody } from '@/utils/blobError'
import { resolveApiErrorMessage } from '@/utils/apiError'
import { pickTraceId } from '@/utils/traceId'
import { saveBlob } from '@/utils/saveBlob'
import { errorHub } from '@/utils/errorHub'

export async function saveHttpBlob(data: Blob, fileName: string): Promise<boolean> {
  if (!blobValidate(data) || isMarkupMime(data.type)) {
    const body = await readBlobErrorBody(data)
    const traceId = pickTraceId(body)
    // 与 `plugins/download.printErrMsg` 同一优先级：后端 msg 是给用户看的那句话；
    // 只有连 msg 都取不到时才回落到通用"下载失败"（不得把空串当理由）。
    // HTML 错误页解析不出 JSON，自然走通用文案；仍只上报一次。
    const message =
      body && (body.code !== undefined || body.msg !== undefined)
        ? resolveApiErrorMessage(body.code, body.msg)
        : i18n.global.t('common.downloadError')
    errorHub.report('error', 'download', message, traceId)
    return false
  }
  const saved = saveBlob(data, fileName)
  if (!saved) {
    errorHub.report('error', 'download', i18n.global.t('common.downloadError'))
  }
  return saved
}

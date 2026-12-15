/**
 * 保存 HTTP 下载响应：**HTTP 200 + JSON 错误体不得落盘**（b490）。
 *
 * 立据：`utils/request` 的 blob 拦截器在 `responseType === 'blob'` 时直接返回
 * `res.data`，不再看 `code`（`src/utils/request.ts:531`）。因此导出端点即使回了
 * `200 application/json` 的 `AjaxResult`，调用方拿到的仍是一个"非空 Blob"——
 * `saveBlob` 只判空载荷，于是错误 JSON 被当成 `.csv` / `.xlsx` 交给用户：
 * 文件名看起来正常、大小非零、双击后是 `{"code":500,...}`。
 *
 * 通用下载通道（`utils/request.download` 与 `plugins/download.runDownload`）早已
 * 用 `blobValidate` 挡住这一支；本模块把同一判据交给"自己拿 responseType:'blob'
 * 再 saveBlob"的直连出口，避免每个调用点各写一份（写漏一处就是一次静默假成功）。
 *
 * 适用范围：成功响应的 MIME **不是** `application/json` 的端点。内容可以是二进制/表格，
 * 也可以是后端以 `application/octet-stream` 下发的 `.json` 包（备份下载即此形状）；
 * 判据看响应头，不按文件内容猜。
 *
 * 不得用于成功响应本身就会标 `application/json` 的合法 JSON/JSONL 下载（任意文件代理、
 * 操作日志归档 `.jsonl`）：`blobValidate` 会把 `application/json` 一律判成错误体，
 * 那会把真文件判坏。这类端点要么走 `plugins/download` 的 `useHeaderName` 通道，要么
 * 自行按 `Content-Disposition` / 文件名判据处理，不能直接套本函数。
 *
 * 语义与 `utils/request.download` 保持一致：
 * - 返回 `true` 只证明"载荷已交给保存通道"，不证明已落盘（b112 口径）；
 * - 失败只上报**一次**（错误体优先用后端 `msg` 与 `trace_id`，取不到才回通用文案），
 *   调用点不得再补一条"下载失败"。
 */
import i18n from '@/i18n'
import { blobValidate } from '@/utils/stepby'
import { readBlobErrorBody } from '@/utils/blobError'
import { resolveApiErrorMessage } from '@/utils/apiError'
import { pickTraceId } from '@/utils/traceId'
import { saveBlob } from '@/utils/saveBlob'
import { errorHub } from '@/utils/errorHub'

export async function saveHttpBlob(data: Blob, fileName: string): Promise<boolean> {
  if (!blobValidate(data)) {
    const body = await readBlobErrorBody(data)
    const traceId = pickTraceId(body)
    // 与 `plugins/download.printErrMsg` 同一优先级：后端 msg 是给用户看的那句话；
    // 只有连 msg 都取不到时才回落到通用"下载失败"（不得把空串当理由）。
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

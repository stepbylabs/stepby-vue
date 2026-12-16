/**
 * G-10 分片上传 / 断点续传 —— 前端 API 封装与编排器（批次十八）
 *
 * 后端协议（src/handler/upload_chunk_handler.rs）：
 * - init      POST /common/upload/chunk/init           JSON {fileName,totalParts,totalSize,partSize} → {sessionId,chunkSize,ttlSecs}
 * - part      POST /common/upload/chunk/part           multipart {sessionId,partIndex,file}         → {sessionId,received,totalParts,complete}
 * - session   GET  /common/upload/chunk/session/{id}   → {sessionId,received,totalParts,complete,receivedIndexes}
 * - complete  POST /common/upload/chunk/complete       JSON {sessionId} → CommonUploadResult（url/fileName/newFileName/originalFilename）
 * - abort     DELETE /common/upload/chunk/{sessionId}  → {code:200}
 *
 * 分流策略：≤ CHUNK_THRESHOLD 走既有单请求 /common/upload（el-upload 默认）；
 * > CHUNK_THRESHOLD 走分片链（单片 ≤ body limit 10MB 留 multipart 开销余量，取 5MB）。
 * 断点续传：任一片失败 → 查 session.receivedIndexes → 只补缺失片（最多 RESUME_ROUNDS 轮）；
 * 最终失败 → abort 清理会话与暂存分片（服务端 chunk_cleanup 定时任务兜底孤儿）。
 *
 * **为什么这一族用裸 axios 而不是 `utils/request`（b138，`directChannel.guard` 有登记）**：
 * 分片链的失败分级权在编排器——单片失败必须**静默**（`uploadOne` 的 catch），由续传轮按
 * 服务端 `receivedIndexes` 收敛，只在"彻底失败"时报一次；`abortChunk` 更是 best-effort 清理。
 * 走全局拦截器会把每一次可自愈的单片失败都记进错误面板（9MB 文件连续重传会刷出多条
 * "上传失败"，而上传最终是成功的）——面板被"其实已经自愈"的噪声刷屏比缺指标更糟
 * （AGENTS b69 口径失真同族）。代价是三件事要在这里自己做：令牌（authHeaders）、
 * 每类请求各自的超时（原先五处**全都没有 timeout** ⇒ 链路挂死时永远停在「上传中」）、
 * 以及原始 `e.response.status`（`isRetryableCompleteError` 的重试判据依赖它）。
 */
import axios from 'axios'
import { getToken } from '@/utils/auth'
import { isUploadAborted, uploadAbortError } from '@/utils/uploadAbort'
import { CHUNK_PART_TIMEOUT, CONTROL_REQUEST_TIMEOUT, LONG_TASK_TIMEOUT } from '@/utils/timeouts'

/** 分流阈值：> 8MB 走分片（单请求 body limit 10MB 含 multipart 边界开销，留 2MB 余量） */
export const CHUNK_THRESHOLD = 8 * 1024 * 1024

/** 单片大小 5MB（≤ body limit 10MB 留 multipart 开销余量；后端 init 按片校验） */
export const CHUNK_PART_SIZE = 5 * 1024 * 1024

/** part 上传并发数（分片写盘无服务端闸门；3 路避免占满浏览器连接池） */
export const CHUNK_CONCURRENCY = 3

/** 断点续传轮数（每轮查询服务端已收索引后只补缺失片） */
export const RESUME_ROUNDS = 2

const BASE = import.meta.env.VITE_APP_BASE_API

/** 分流决策（纯函数，供组件与单测复用） */
export function shouldChunk(size: number): boolean {
  return size > CHUNK_THRESHOLD
}

/** 分片数计算（纯函数）：向上取整，至少 1 片 */
export function calcParts(totalSize: number, partSize: number = CHUNK_PART_SIZE): number {
  if (totalSize <= 0) return 1
  return Math.ceil(totalSize / partSize)
}

/** 计算缺失分片索引（纯函数）：全部索引 - 已收索引，升序 */
export function calcMissing(totalParts: number, receivedIndexes: number[]): number[] {
  const received = new Set(receivedIndexes)
  const missing: number[] = []
  for (let i = 0; i < totalParts; i++) {
    if (!received.has(i)) missing.push(i)
  }
  return missing
}

/** 切片（纯函数）：按 partSize 切 Blob，末片可能不足 partSize */
export function sliceParts(file: Blob, totalParts: number, partSize: number = CHUNK_PART_SIZE): Blob[] {
  const parts: Blob[] = []
  for (let i = 0; i < totalParts; i++) {
    parts.push(file.slice(i * partSize, Math.min((i + 1) * partSize, file.size)))
  }
  return parts
}

function authHeaders(): Record<string, string> {
  return { Authorization: 'Bearer ' + getToken() }
}

/** init 响应（camelCase，对齐后端 ChunkInitVo） */
export interface ChunkInitVo {
  sessionId: string
  chunkSize: number
  ttlSecs: number
}

/** 进度响应（对齐后端 ChunkProgressVo；receivedIndexes 仅 session 端点返回） */
export interface ChunkProgressVo {
  sessionId: string
  received: number
  totalParts: number
  complete: boolean
  receivedIndexes?: number[]
}

/** complete 响应（对齐后端 CommonUploadResult；与单请求 UploadFileResult 字段对齐） */
export interface ChunkCompleteResult {
  code: number
  msg: string
  url: string
  fileName: string
  newFileName: string
  originalFilename: string
}

/** 创建分片会话 */
export async function initChunk(
  fileName: string,
  totalParts: number,
  totalSize: number,
  partSize: number,
  signal?: AbortSignal
): Promise<ChunkInitVo> {
  const res = await axios.post(
    `${BASE}/common/upload/chunk/init`,
    { fileName, totalParts, totalSize, partSize },
    { headers: authHeaders(), timeout: CONTROL_REQUEST_TIMEOUT, signal }
  )
  return res.data.data as ChunkInitVo
}

/** 上传单片（multipart：sessionId/partIndex/file） */
export async function uploadChunkPart(
  sessionId: string,
  index: number,
  blob: Blob,
  signal?: AbortSignal
): Promise<ChunkProgressVo> {
  const form = new FormData()
  form.append('sessionId', sessionId)
  form.append('partIndex', String(index))
  form.append('file', blob, `part-${index}`)
  const res = await axios.post(`${BASE}/common/upload/chunk/part`, form, {
    headers: { ...authHeaders() }, // Content-Type 留空让浏览器生成带 boundary 的头
    timeout: CHUNK_PART_TIMEOUT,
    signal
  })
  return res.data.data as ChunkProgressVo
}

/** 查询会话进度（断点续传：返回已收索引列表） */
export async function getChunkSession(sessionId: string, signal?: AbortSignal): Promise<ChunkProgressVo> {
  const res = await axios.get(`${BASE}/common/upload/chunk/session/${sessionId}`, {
    headers: authHeaders(),
    timeout: CONTROL_REQUEST_TIMEOUT,
    signal
  })
  return res.data.data as ChunkProgressVo
}

/** 完成合并（服务端：拼接 → 整对象扫描 → 统一校验链 → 落最终存储）
 *  响应为 AjaxResult 包套 {code,msg,data:{url,fileName,...}}（集成测试锁定形状；与单请求扁平结构不同） */
export async function completeChunk(sessionId: string, signal?: AbortSignal): Promise<ChunkCompleteResult> {
  // 合并 + 整对象扫描 + 校验链与备份同属"服务端同步长任务"，用同一档上限
  const res = await axios.post(
    `${BASE}/common/upload/chunk/complete`,
    { sessionId },
    { headers: authHeaders(), timeout: LONG_TASK_TIMEOUT, signal }
  )
  const body = res.data as { code: number; data?: ChunkCompleteResult }
  return (body.data ?? (body as unknown as ChunkCompleteResult)) as ChunkCompleteResult
}

/** 放弃会话（清理服务端会话与暂存分片） */
export async function abortChunk(sessionId: string): Promise<void> {
  await axios.delete(`${BASE}/common/upload/chunk/${sessionId}`, {
    headers: authHeaders(),
    timeout: CONTROL_REQUEST_TIMEOUT
  })
}

/**
 * complete 重试的可重试判据（纯函数，b118）。
 *
 * 重试只对"可能过一会儿就好了"的失败有意义：429（合并并发闸门忙）/ 503（服务暂不可用）
 * 与无响应（网络层）。确定性 4xx（会话缺失 / magic bytes 不符 / 大小超限）重试只会把
 * 失败反馈推迟 1.6s、并让一次用户动作在服务端留下 3 条 400——b118 实测一次 9MB 上传
 * 在 magic 校验失败时打了 3 次 complete。取不到状态码时按可重试处理（网络错误的形状）。
 */
export function isRetryableCompleteError(e: unknown): boolean {
  // 取消是用户意图，不是"等一会儿就好"的暂态失败：AbortError / CanceledError 必须立即中止，
  // 否则重试循环会把已取消的请求再拖 1.6s（两次 800ms 退避），期间遮罩不消失。
  if (isUploadAborted(e)) return false
  const status = (e as { response?: { status?: number } } | null)?.response?.status
  if (typeof status !== 'number') return true
  return status === 429 || status === 503
}

/** complete 重试退避，支持取消：abort 时立即拒绝并清掉定时器，不空等完整退避窗口。 */
function waitBeforeCompleteRetry(signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(uploadAbortError())
      return
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, 800)
    const onAbort = (): void => {
      clearTimeout(timer)
      reject(uploadAbortError())
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

/**
 * b188：会话失效判据（401）——分片链走裸 axios（见文件头 b138 理由），没有全局拦截器弹
 * "重新登录"框。init/单片/查询/complete 任一环节令牌过期都会以裸 AxiosError 冒到编排器，
 * 最终被 FileUpload 吞成一句笼统的"上传失败"：用户不会去重登，反复上传反复失败。
 * 与 `isRetryableCompleteError` 同源只读 `e.response.status`（纯函数可单测）。
 */
export function isSessionExpiredError(e: unknown): boolean {
  return (e as { response?: { status?: number } } | null)?.response?.status === 401
}

/** 触发会话失效对话框（动态导入避开 utils/request → upload 的循环依赖，同 blobRequest 口径）。 */
async function notifyChunkSessionExpired(): Promise<void> {
  try {
    const { notifySessionExpired } = await import('@/utils/request')
    await notifySessionExpired()
  } catch {
    // 会话失效链路自身不可用（极早 401/模块加载失败）不得吞掉上传失败结局：
    // 调用方仍拿到 401 错误并提示，用户刷新后自然落回登录页。
  }
}

export interface ChunkUploadOptions {
  /** 上传进度回调（0-100，按已传字节计） */
  onProgress?: (percent: number) => void
  /** 单片大小（字节）——默认 CHUNK_PART_SIZE；小文件测试/特殊场景可覆写 */
  partSize?: number
  /**
   * 取消信号（b310）。`abort()` 后：在飞的分片请求立即中断、后续不再发新片、
   * 服务端会话与暂存分片被清理（`abort` 端点），编排器抛 `AbortError`。
   *
   * 为什么需要它：分片链是"可以跑几分钟"的长任务，而页面只有一个不可交互的全屏遮罩。
   * 用户关弹窗 / 切路由 / 按 Esc 之前，请求会继续在后台跑完并把文件**完整落盘**——
   * 用户以为已经取消，实际服务端多了一份没人引用的整文件（孤儿）。
   */
  signal?: AbortSignal
}

// 取消语义的两个助手在 `utils/uploadAbort`（纯判定，不构成 api 面）；
// 这里 re-export 保持调用方 import 路径稳定，同时让 `api/` 只留真实请求函数。
export { isUploadAborted, uploadAbortError } from '@/utils/uploadAbort'

/**
 * 分片上传编排器（真实实现，无占位）：
 * init → 并发 N 路传片（失败片不打断批次）→ 断点续传轮（查 receivedIndexes 只补缺失片）
 * → 最终查询裁决：complete=true 才调 complete（429 闸门自动重试）；未收齐 → abort 清理后抛出。
 *
 * 返回 complete 的响应（url 字段为最终文件访问地址，与单请求 UploadFileResult.fileName 同义）。
 */
export async function uploadFileChunked(file: File, opts: ChunkUploadOptions = {}): Promise<ChunkCompleteResult> {
  const totalSize = file.size
  const partSize = opts.partSize ?? CHUNK_PART_SIZE
  const totalParts = calcParts(totalSize, partSize)

  // b188：init 在 try 之前（此时还没有 sessionId 可 abort），令牌过期会以裸 401 直接冒出——
  // 这里单独识别并弹"重新登录"框，与后续环节的最终 catch 同一口径。
  const signal = opts.signal
  /** 批次之间/关键动作之前检查取消：中断后不得再发新请求、也不得调用 complete */
  const assertActive = (): void => {
    if (signal?.aborted) throw uploadAbortError()
  }

  let initVo: Awaited<ReturnType<typeof initChunk>>
  try {
    initVo = await initChunk(file.name, totalParts, totalSize, partSize, signal)
  } catch (err) {
    if (isSessionExpiredError(err)) void notifyChunkSessionExpired()
    throw err
  }
  const sessionId = initVo.sessionId
  const parts = sliceParts(file, totalParts, partSize)

  let uploadedCount = 0

  /** 传一片（失败不抛——服务端 receivedIndexes 是权威进度，缺失片由续传轮补传；
   *  重复传幂等：服务端按索引覆盖写暂存分片） */
  async function uploadOne(index: number): Promise<void> {
    try {
      await uploadChunkPart(sessionId, index, parts[index], signal)
      // b117：只有服务端确认收下的片才计入进度。此前失败片也 +1 ⇒ 进度能到 99%
      // 而文件其实缺片（断点续传轮随后才补），慢网用户看到的是"快好了"然后失败。
      uploadedCount++
    } catch {
      // 静默：该片会在续传轮经 getChunkSession 发现后补传
    }
    if (opts.onProgress && !signal?.aborted) {
      opts.onProgress(Math.min(99, Math.round((uploadedCount / totalParts) * 99)))
    }
  }

  /** 并发受限的批量传片（allSettled：单片失败不打断批次，靠续传轮收敛） */
  async function uploadAll(indexes: number[]): Promise<void> {
    for (let i = 0; i < indexes.length; i += CHUNK_CONCURRENCY) {
      // 每批之前检查：取消后不再发新片（allSettled 会吞掉单片失败，必须在这里拦）
      assertActive()
      const batch = indexes.slice(i, i + CHUNK_CONCURRENCY)
      await Promise.allSettled(batch.map((idx) => uploadOne(idx)))
      assertActive()
    }
  }

  try {
    // 首轮：全量片
    await uploadAll(Array.from({ length: totalParts }, (_, i) => i))

    // 断点续传轮：查服务端已收索引，只补缺失片
    for (let round = 0; round < RESUME_ROUNDS; round++) {
      assertActive()
      const progress = await getChunkSession(sessionId, signal)
      if (progress.complete) break
      const received = progress.receivedIndexes ?? []
      const missing = calcMissing(totalParts, received)
      if (missing.length === 0) break
      await uploadAll(missing)
    }

    // 最终裁决：查询服务端权威进度——未收齐不盲调 complete（缺片 complete 必 400）
    assertActive()
    const final = await getChunkSession(sessionId, signal)
    if (!final.complete) {
      throw new Error(`chunk parts incomplete: ${final.received}/${final.totalParts}`)
    }

    // complete（仅对可重试失败重试：429 闸门忙 / 503 / 网络；确定性 4xx 立即抛出）
    let result: ChunkCompleteResult | null = null
    for (let attempt = 0; attempt < 3 && !result; attempt++) {
      if (attempt > 0) await waitBeforeCompleteRetry(signal)
      try {
        assertActive()
        result = await completeChunk(sessionId, signal)
      } catch (e) {
        if (attempt === 2 || !isRetryableCompleteError(e)) throw e
      }
    }
    if (!result) throw new Error('chunk complete failed')
    // complete 已返回也不能把“用户已取消”吞成成功：取消可能恰好落在响应回来后、
    // 调用方写屏前。这里再判一次信号，让取消语义覆盖最后一跳（服务端可能已落盘，
    // 清理请求仍会 best-effort 发起；至少不向已离开的页面报成功）。
    assertActive()
    if (opts.onProgress) opts.onProgress(100)
    return result
  } catch (err) {
    // b188：会话失效（401）必须与小文件上传一致地弹"重新登录"框——小文件走 EP 内置通道由
    // 拦截器统一弹，分片链走裸 axios 过去只报"上传失败"，用户不知要重登。
    // 用动态导入避免循环依赖；不 await 对话框结果（与 blobRequest 同口径，用户取消也照常失败）。
    if (isSessionExpiredError(err)) void notifyChunkSessionExpired()
    // 最终失败：清理服务端会话与暂存分片（best-effort；孤儿由 chunk_cleanup 定时任务兜底）。
    // 取消路径不等待清理请求：用户已经关弹窗/切路由，abort 端点若网络挂死会把全屏遮罩
    // 一直拖到 CONTROL_REQUEST_TIMEOUT；先抛出取消，清理在后台继续，服务端定时任务兜底。
    if (isUploadAborted(err)) {
      void abortChunk(sessionId).catch(() => {})
    } else {
      await abortChunk(sessionId).catch(() => {})
    }
    throw err
  }
}

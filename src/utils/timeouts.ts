/**
 * 前端等待上限的**单一常量表**（b138 从 `utils/request` 迁出）。
 *
 * 迁出原因：下载/导出走的是直连通道（`utils/blobRequest`），它们不该为了一个常量
 * 静态导入 `utils/request`——那里在模块顶层建 axios 实例并注册拦截器，会把整套
 * 请求栈拖进每个直连调用点的模块图与单测。`utils/request` 仍原样 re-export，
 * 既有导入点（`src/api/**` 的调用与 `blobTimeout.guard.test.ts` 的口径）不变。
 */

/**
 * 服务端同步长任务（备份创建 / 恢复 / IP 库热更新 / AI 非流式问数）的前端等待上限。
 *
 * 后端子进程/下载硬预算是 300s（`sys_backup_service.rs::BACKUP_TIMEOUT_SECS`、
 * `ip_location_service.rs::IP_DOWNLOAD_TIMEOUT_SECS`），全局 axios timeout 只有 30s ⇒
 * 大库上任务**还在正常跑**，前端已经 abort，用户重试一次就撞上「恢复进行中」互斥锁
 * （b99 实测：备份 43MB+ 时必然超时）。
 *
 * **b140 把口径从"比子进程预算久"改成"比服务端超时档久"**：服务端现在对这几个路由
 * 给的是 `LONG_RUNNING_TIMEOUT_SECS = 预算 + 60s`（360s，见
 * `stepby-axum/src/middleware/request_timeout.rs`）。方向必须是客户端更长——客户端先撤
 * 会断连接、让服务端 handler future 被丢弃并 `kill_on_drop` 杀掉半截恢复；服务端先撤则
 * 客户端收到一个可归因的 408。取 360s + 30s 余量；两端错开但同源，且这一条关系由
 * **两侧的锁同时对账**（前端 `api/blobTimeout.guard.test.ts` 与后端
 * `middleware::request_timeout::tests::frontend_waits_longer_than_the_server_tier`）。
 *
 * b704：非流式 `POST /ai/chat` 也纳入服务端同一长任务档（其最坏链路是两次 LLM +
 * 一次受控 SQL，不能再按旧全局 30s 或 60s 等待），因此 `api/ai/chat.ts` 同步使用本常量。
 */
export const LONG_TASK_TIMEOUT = 390_000

/**
 * 管理端「连通性测试 / 手动诊断」请求的等待上限（b704）。
 *
 * 服务端这些接口会在 handler 内同步等待一次出站请求，且各自的内部硬超时最高 30s：
 * - S3 存储连通测试（`storage/s3.rs` 客户端 `timeout(30s)`）
 * - WebHook 手动测试（`sys_web_hook_service.rs::MAX_TIMEOUT_SECS = 30`）
 * - 在线 HTTP 调试（`sys_http_debug_service.rs::MAX_TIMEOUT_SECS = 30`）
 * - AI 连通测试（`ai/config_service.rs::probe` 请求 `timeout(10s)` + SSRF 校验）
 *
 * 前端原先散落 `15000` 或走全局 30s：15s 小于 S3 的 30s 预算；默认 30s 又与
 * WebHook/HTTP 调试的最大预算贴边，出站刚好在 30s 返回时客户端先撤，用户只看到
 * "超时"而服务端仍可能完成并落库。统一取 30s 预算 + 30s 余量（覆盖 DB/审计/SSRF 的
 * 5s DNS 上限），仍远小于这些接口的请求层 120s 档；跨仓由
 * `src/api/connectivityTimeout.guard.test.ts` 对账，禁止再写裸字面量。
 */
export const CONNECTIVITY_TEST_TIMEOUT = 60_000

/**
 * 文件下载（blob 传输）的等待上限：耗时不取决于服务端处理时长，而取决于文件大小与链路。
 * 仍需**有限**上限——`timeout: 0` 会让连接挂死时全屏 loading 永不关闭（用户只能刷新页面），
 * 10 分钟足够传完数百 MB，也足以让挂死的连接最终落到可重试的错误提示。
 *
 * b138：`plugins/download` 三个方法此前各自写着 `60000`（1 分钟），与本常量差 10 倍——
 * 大型 `/common/download` 必然在第 60 秒被 abort，而守卫当时只扫 `src/api/**` 看不见它。
 */
export const FILE_DOWNLOAD_TIMEOUT = 600_000

/**
 * 普通控制请求的等待上限（请求层全局默认 / 分片会话的 init·session·abort 共用）。
 *
 * 单一事实源：`utils/request` 的 `service` 实例与 `src/api/upload` 的直连控制请求
 * 取同一个值，避免"全局 30s、分片链 0（永不超时）"这种两套口径（b138 勘察：`upload.ts`
 * 五处直连全部没有 timeout，链路挂死时编排器会永远停在「上传中」）。
 */
export const CONTROL_REQUEST_TIMEOUT = 30_000

/**
 * 整包上传（FormData / Blob 载荷走 `utils/request` 的单请求通道）的等待上限。
 *
 * **XHR 的 `timeout` 覆盖「上传 + 服务端处理」全程**，而上传耗时由文件大小 × 上行带宽
 * 决定，与"服务端处理快慢"无关——30s 只够传 ~8MB（2.2 Mbps 上行），慢网必在中途 abort。
 * 这与下载族（`FILE_DOWNLOAD_TIMEOUT`）是同一形态：传输时长由大小与链路决定，需要**有限**
 * 上限（`timeout: 0` 会让挂死连接全屏 loading 永不关闭，b138 对下载的否决理由同样成立），
 * 取与下载同一量纲 600s（10 分钟足够传完数百 MB，也足以让挂死连接落到可重试的错误）。
 *
 * **注入点是 `utils/request` 的请求拦截器**（`isUploadPayload` 分支，b401）：那里是
 * 「上传载荷走 service 实例」的唯一构造点——`uploadFile` / `uploadAvatar` /
 * `uploadViaRequest`（全部 `el-upload` 组件：用户导入等）今天共 3 个 api 站点，明天新增
 * 第 4 个时逐点补 `timeout` 一定会漏（b371/b144 同款「多份副本」形态），在拦截器按
 * 载荷形状注入则结构上不可能漏。调用点显式传了**非默认** timeout 时保持调用方值
 * （判据 `config.timeout === CONTROL_REQUEST_TIMEOUT` ⇒ 只有"未显式设置"才注入；
 * 今天的显式调用点——blob 下载/长任务——载荷都不是 FormData，互不影响）。
 * 分片上传（`api/upload.ts` 直连通道）单片已有 `CHUNK_PART_TIMEOUT`，不经本实例，不受影响。
 */
export const UPLOAD_TIMEOUT = 600_000

/**
 * 分片上传单片（默认 5MB/片）的等待上限。
 *
 * 按 50KB/s 的慢速公网下限，5MB 需 ≈100s，留 20s 余量取 120s。快失败比无限等好：
 * 超时片会被编排器当作"服务端未收下"，由续传轮按 `receivedIndexes` 重传（`uploadOne`
 * 的 catch 刻意静默），所以这里不需要为慢链路留长尾。
 */
export const CHUNK_PART_TIMEOUT = 120_000

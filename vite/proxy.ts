import type { ProxyOptions } from 'vite'

// 统一构造开发/预览代理配置：覆盖所有环境的请求基址前缀
// （dev → /dev-api，prod → /prod-api，stage → /stage-api），将对应前缀剥离后转发到后端。
// 这样 `vite preview` 预览生产/预发构建产物时，接口也能正确代理（否则 /prod-api、/stage-api 会 404）。
//
// b627 部署链路一致性：
// - OAuth 默认回调地址为 `${scheme}://${host}/oauth2/callback`（无 API 前缀），补根路径 /oauth2 代理，
//   避免浏览器顶层回调落入 SPA fallback；
// - API 前缀下的 /oauth2/* 必须保留浏览器外部 Host（changeOrigin: false），否则 authorize 生成的
//   redirect_uri 会指向后端内部地址（如 localhost:8080），回调落地与前端源不一致；
// - /uploads/* 与生产 nginx 对齐，避免 dev/preview 下头像、附件预览 404。
export function buildProxy(target: string): Record<string, ProxyOptions> {
  return {
    // 更具体的 API 前缀 OAuth 规则必须排在通用前缀之前（首个命中生效）
    '/dev-api/oauth2': {
      target,
      changeOrigin: false,
      rewrite: (p: string) => p.replace(/^\/dev-api/, '')
    },
    '/prod-api/oauth2': {
      target,
      changeOrigin: false,
      rewrite: (p: string) => p.replace(/^\/prod-api/, '')
    },
    '/stage-api/oauth2': {
      target,
      changeOrigin: false,
      rewrite: (p: string) => p.replace(/^\/stage-api/, '')
    },
    '/dev-api': {
      target,
      changeOrigin: true,
      rewrite: (p: string) => p.replace(/^\/dev-api/, '')
    },
    '/prod-api': {
      target,
      changeOrigin: true,
      rewrite: (p: string) => p.replace(/^\/prod-api/, '')
    },
    '/stage-api': {
      target,
      changeOrigin: true,
      rewrite: (p: string) => p.replace(/^\/stage-api/, '')
    },
    // OAuth 根路径端点/回调（浏览器顶层跳转，Host 透传保证重定向回前端同源）
    '/oauth2': {
      target,
      changeOrigin: false
    },
    // 上传文件静态访问（与 nginx /uploads/ 反代对齐）
    '/uploads': {
      target,
      changeOrigin: true
    },
    // WebSocket 代理：实时通知推送（token 走 Sec-WebSocket-Protocol 子协议，b418 起不再支持 ?token=）
    // 前端 wsService 连接 ws://localhost/ws，需代理到后端 8080
    '/ws': {
      target,
      changeOrigin: true,
      ws: true
    },
    // springdoc proxy
    '^/v3/api-docs/(.*)': {
      target,
      changeOrigin: true
    },
    // Swagger UI 静态页面（接口文档 iframe）：与 /v3/api-docs 同属 springdoc，
    // 同样需要代理到后端才能在 dev/preview 下工作（生产为同源直出，无需代理）
    '/swagger-ui': {
      target,
      changeOrigin: true
    }
  }
}

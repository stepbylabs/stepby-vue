/**
 * WebAuthn / Passkey 前端工具
 *
 * 后端 `register/start` / `login/start` 直出标准 WebAuthn options，其中
 * `challenge`、`user.id`、`excludeCredentials[].id`、`allowCredentials[].id`
 * 均为 **base64url 字符串**；而 `navigator.credentials.create/get` 需要 `ArrayBuffer`。
 * 本模块负责：
 * - base64url ↔ ArrayBuffer 互转；
 * - 后端 options 深转换为浏览器 API 所需形式（仅转需要的字段）；
 * - `PublicKeyCredential` 结果按后端 DTO 字段回写成 base64url。
 */

import type {
  SerializedCreationOptions,
  SerializedCredentialDescriptor,
  SerializedRequestOptions,
  WebauthnLoginFinishDto,
  WebauthnRegisterFinishDto
} from '@/types/api/webauthn'

/** 浏览器是否支持 WebAuthn（Passkey） */
export function isWebauthnSupported(): boolean {
  return typeof window !== 'undefined' && typeof window.PublicKeyCredential !== 'undefined'
}

/**
 * 判断是否为「用户取消 / 中断」类错误。
 *
 * 用户在认证器弹窗上取消、超时或主动中断时会抛 `NotAllowedError`（部分场景 `AbortError`），
 * 这属于正常交互而非故障，调用方应安静返回、不弹错误。
 */
function errorNameOf(error: unknown): string {
  if (typeof error !== 'object' || error === null) return ''
  const name = (error as { name?: unknown }).name
  return typeof name === 'string' ? name : ''
}

/**
 * 判断是否为「用户取消 / 中断」类错误。
 *
 * 用户在认证器弹窗上取消、超时或主动中断时会抛 `NotAllowedError`（部分场景 `AbortError`），
 * 这属于正常交互而非故障，调用方应安静返回、不弹错误。
 *
 * b511：按 `name` 判定而不是 `instanceof DOMException`——跨 realm（iframe/沙箱）
 * 或部分 WebView 抛出的错误对象不是本 realm 的 DOMException 实例，`instanceof` 会漏判，
 * 用户主动取消反被分类成 unknown 或误报故障。
 */
export function isUserCancelled(error: unknown): boolean {
  const name = errorNameOf(error)
  return name === 'NotAllowedError' || name === 'AbortError'
}

/**
 * 浏览器侧通行密钥失败的归因（b126）。
 *
 * 立项缺陷：两个入口（登录页 / 个人中心）都把 catch 写成"用户取消就安静返回，
 * 其余错误已由 request 拦截器展示"——前半句对，后半句只对**接口**错误成立。
 * 浏览器 API 抛出的 `SecurityError`（非安全上下文 / 策略禁止）、`NotSupportedError`
 * （内核裁剪）、`TypeError`（options 非法）不经过任何拦截器，用户看到的是
 * "点了按钮，什么都没发生"。
 *
 * `unknown` 刻意保留给接口错误：那一路已由请求层统一提示，页面不得重复弹。
 */
export type WebauthnFailureKind = 'cancelled' | 'unsupported' | 'invalid' | 'unknown'

export function classifyWebauthnFailure(error: unknown): WebauthnFailureKind {
  if (isUserCancelled(error)) {
    return 'cancelled'
  }
  const name = errorNameOf(error)
  if (name === 'NotSupportedError' || name === 'SecurityError') {
    return 'unsupported'
  }
  // InvalidStateError（该认证器已注册过凭据）/ DataError / InvalidCharacterError
  // （options 里的 base64url 无法解码，`atob` 抛出）/ 其他 DataError：数据层面不可用。
  // 这些错误不经过请求拦截器，必须归入 invalid 才能让两个入口给出可见结局（b511）。
  if (
    name === 'InvalidStateError' ||
    name === 'DataError' ||
    name === 'InvalidCharacterError' ||
    name === 'EncodingError' ||
    error instanceof TypeError ||
    name === 'TypeError'
  ) {
    return 'invalid'
  }
  return 'unknown'
}

/** base64url 字符串 → ArrayBuffer（还原 `-`/`_` 并补全 `=` 填充） */
export function base64UrlToBuffer(value: string): ArrayBuffer {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/')
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4)
  const binary = atob(padded)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes.buffer
}

/** ArrayBuffer → base64url 字符串（输出无填充，`+`/`/` 转为 `-`/`_`） */
export function bufferToBase64Url(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer)
  let binary = ''
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i])
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** 凭据描述符：`id` 深转换为 ArrayBuffer */
function toDescriptor(serialized: SerializedCredentialDescriptor): PublicKeyCredentialDescriptor {
  return {
    type: serialized.type as PublicKeyCredentialType,
    id: base64UrlToBuffer(serialized.id),
    transports: serialized.transports as AuthenticatorTransport[] | undefined
  }
}

/**
 * 把 `register/start` 出参深转换为 `navigator.credentials.create` 所需 options。
 *
 * 仅转换 base64url 字段：`challenge`、`user.id`、`excludeCredentials[].id`；
 * 其余（rp / pubKeyCredParams / timeout / authenticatorSelection / attestation）原样透传。
 */
export function toCreationOptions(serialized: SerializedCreationOptions): PublicKeyCredentialCreationOptions {
  const selection = serialized.authenticatorSelection
  return {
    rp: { name: serialized.rp.name, id: serialized.rp.id },
    user: {
      id: base64UrlToBuffer(serialized.user.id),
      name: serialized.user.name,
      displayName: serialized.user.displayName
    },
    challenge: base64UrlToBuffer(serialized.challenge),
    pubKeyCredParams: serialized.pubKeyCredParams.map((param) => ({
      type: param.type as PublicKeyCredentialType,
      alg: param.alg
    })),
    timeout: serialized.timeout,
    excludeCredentials: serialized.excludeCredentials?.map(toDescriptor),
    authenticatorSelection: selection
      ? {
          authenticatorAttachment: selection.authenticatorAttachment as AuthenticatorAttachment | undefined,
          requireResidentKey: selection.requireResidentKey,
          residentKey: selection.residentKey as ResidentKeyRequirement | undefined,
          userVerification: selection.userVerification as UserVerificationRequirement | undefined
        }
      : undefined,
    attestation: serialized.attestation as AttestationConveyancePreference | undefined
  }
}

/**
 * 把 `login/start` 出参深转换为 `navigator.credentials.get` 所需 options。
 *
 * 仅转换 base64url 字段：`challenge`、`allowCredentials[].id`；
 * 其余（rpId / timeout / userVerification）原样透传。
 */
export function toRequestOptions(serialized: SerializedRequestOptions): PublicKeyCredentialRequestOptions {
  return {
    challenge: base64UrlToBuffer(serialized.challenge),
    timeout: serialized.timeout,
    rpId: serialized.rpId,
    allowCredentials: serialized.allowCredentials?.map(toDescriptor),
    userVerification: serialized.userVerification as UserVerificationRequirement | undefined
  }
}

/** `navigator.credentials.create` 结果 → `register/finish` 出参（base64url 回写） */
export function registrationToDto(credential: PublicKeyCredential, name: string | null): WebauthnRegisterFinishDto {
  const response = credential.response as AuthenticatorAttestationResponse
  return {
    id: credential.id,
    rawId: bufferToBase64Url(credential.rawId),
    type: credential.type,
    response: {
      clientDataJSON: bufferToBase64Url(response.clientDataJSON),
      attestationObject: bufferToBase64Url(response.attestationObject)
    },
    name
  }
}

/** `navigator.credentials.get` 结果 → `login/finish` 出参（base64url 回写，含 username） */
export function assertionToDto(
  credential: PublicKeyCredential,
  username: string,
  /**
   * TOTP 六位码（b478）。
   *
   * passkey 是**单因素**；用户若另外启用了 TOTP，服务端会要求第二个因素。
   * 调用方把登录表单里已填的 `totpCode` 传进来（首次未填 ⇒ `undefined`，
   * 服务端回业务码 1003 让页面进入 TOTP 步骤，与密码登录完全同一条交互）。
   */
  totpCode?: string
): WebauthnLoginFinishDto {
  const response = credential.response as AuthenticatorAssertionResponse
  return {
    username,
    id: credential.id,
    rawId: bufferToBase64Url(credential.rawId),
    type: credential.type,
    response: {
      clientDataJSON: bufferToBase64Url(response.clientDataJSON),
      authenticatorData: bufferToBase64Url(response.authenticatorData),
      signature: bufferToBase64Url(response.signature),
      userHandle: response.userHandle ? bufferToBase64Url(response.userHandle) : null
    },
    // 空串归一成 null：后端用"有无 TOTP 码"判断是否进了第二因素，
    // 传空串会让它以为用户提交了码（然后校验失败），而不是"还没到那一步"。
    // 自动生成的 DTO 把 `Option<String>` 映成 `string | null`（不是 `undefined`）。
    totpCode: totpCode && totpCode.trim() ? totpCode.trim() : null
  }
}

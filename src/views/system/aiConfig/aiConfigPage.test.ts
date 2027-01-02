/**
 * AI 助手配置页的"加载失败不得可保存"回归锁（b95）。
 *
 * 立的案：`load()` 原先把失败吞成一条 DEV 日志，表单保留默认值
 * （`enabled=false`、`baseUrl/model` 空），保存按钮照样可点 ⇒ 一次加载失败
 * 就能把 `sys.ai.*` 整段写空并关闭 AI。后端 `config_service` 对空串是**无条件写**，
 * 所以这一页的失败态是真实的破坏面，不是"看起来不好看"。
 *
 * 本文件钉四件事：
 * 1. 初次加载失败 ⇒ 错误条可见、表单锁定、点保存不发请求；
 * 2. 加载成功 ⇒ 错误条消失、表单可用、保存载荷来自服务端值；
 * 3. 失败后重试成功 ⇒ 错误条消失并恢复可保存（不是永久锁死）；
 * 4. 加载失败时页面不得进入 `loaded` 态（save 的 early-return 与按钮 disabled 双保险）。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

const hoisted = vi.hoisted(() => ({
  getAiConfig: vi.fn(),
  updateAiConfig: vi.fn(),
  testAiConfig: vi.fn(),
  success: vi.fn(),
  error: vi.fn()
}))

vi.mock('@/api/system/aiConfig', () => ({
  getAiConfig: (...a: unknown[]) => hoisted.getAiConfig(...a),
  updateAiConfig: (...a: unknown[]) => hoisted.updateAiConfig(...a),
  testAiConfig: (...a: unknown[]) => hoisted.testAiConfig(...a)
}))

vi.mock('element-plus', () => ({
  ElMessage: { success: hoisted.success, error: hoisted.error }
}))

vi.mock('vue-i18n', async (orig) => {
  const actual = await orig<typeof import('vue-i18n')>()
  return { ...actual, useI18n: () => ({ t: (k: string) => k }) }
})

import AiConfig from './index.vue'

const stubs = {
  'el-card': { template: '<div><slot name="header" /><slot /></div>' },
  'el-icon': { template: '<i><slot /></i>' },
  'el-button': {
    props: ['disabled', 'loading'],
    emits: ['click'],
    template: '<button class="btn-stub" :disabled="disabled" @click="$emit(\'click\')"><slot /></button>'
  },
  'el-alert': {
    props: ['title'],
    template: '<div class="alert-stub">{{ title }}<slot name="title" /><slot /></div>'
  },
  'el-form': {
    props: ['disabled'],
    template: '<div class="form-stub" :data-disabled="String(disabled)"><slot /></div>'
  },
  'el-form-item': { template: '<div><slot /></div>' },
  'el-input': { template: '<input />' },
  'el-input-number': { template: '<input />' },
  'el-divider': { template: '<div><slot /></div>' },
  'el-select': {
    name: 'ElSelect',
    props: ['modelValue'],
    emits: ['update:modelValue'],
    template: '<div class="select-stub"><slot /></div>'
  },
  'el-option': {
    props: ['label', 'value'],
    template: '<div class="opt-stub" :data-value="value">{{ label }}</div>'
  },
  'el-switch': { template: '<div />' }
}

function mountPage() {
  return mount(AiConfig, {
    global: {
      stubs,
      directives: { hasPermi: {}, loading: {} }
    }
  })
}

function okVo(overrides: Record<string, unknown> = {}) {
  return {
    enabled: true,
    provider: 'openai',
    baseUrl: 'https://llm.example/v1',
    model: 'gpt-test',
    allowedTables: ['sys_user'],
    hasApiKey: true,
    apiKeyMasked: 'sk-***',
    dailyRequestLimit: 100,
    dailyTokenLimit: 200000,
    tenantDailyRequestLimit: 2000,
    tenantDailyTokenLimit: 4000000,
    semanticNotes: 'GMV=已完成订单金额合计',
    fewShotExamples: '问：用户总数 => SELECT COUNT(user_id) FROM sys_user',
    promptTemplate: '优先使用 status 列判断账号是否可用。',
    dictMappings: 'sys_user.status=sys_normal_disable',
    ...overrides
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  hoisted.getAiConfig.mockReset()
  hoisted.updateAiConfig.mockReset()
  hoisted.testAiConfig.mockReset()
})

describe('aiConfig 页面加载失败态', () => {
  it('初次加载失败：错误条 + 表单锁定 + 保存不发请求', async () => {
    hoisted.getAiConfig.mockRejectedValue(new Error('network down'))
    const wrapper = mountPage()
    await flushPromises()

    expect(wrapper.find('[data-test="ai-config-load-error"]').exists()).toBe(true)
    expect(wrapper.find('.form-stub').attributes('data-disabled')).toBe('true')

    const saveBtn = wrapper.findAll('.btn-stub').find((b) => b.text().includes('common.save'))
    expect(saveBtn).toBeTruthy()
    expect(saveBtn!.attributes('disabled')).toBeDefined()

    // 即使绕过 disabled（脚本触发/辅助技术），处理器 early-return 也不得写库
    await saveBtn!.trigger('click')
    await flushPromises()
    expect(hoisted.updateAiConfig).not.toHaveBeenCalled()
    expect(hoisted.success).not.toHaveBeenCalled()

    // b606：测试连接与保存同一道加载闸——未读到服务端配置不得拿空默认值当草稿出网
    const testBtn = wrapper.findAll('.btn-stub').find((b) => b.text().includes('aiConfig.btn.test'))!
    expect(testBtn.attributes('disabled')).toBeDefined()
    await testBtn.trigger('click')
    await flushPromises()
    expect(hoisted.testAiConfig).not.toHaveBeenCalled()
    expect(hoisted.success).not.toHaveBeenCalled()
  })

  it('加载成功：错误条消失、表单可用、保存载荷来自服务端值', async () => {
    hoisted.getAiConfig.mockResolvedValue({ data: okVo() })
    hoisted.updateAiConfig.mockResolvedValue({})
    const wrapper = mountPage()
    await flushPromises()

    expect(wrapper.find('[data-test="ai-config-load-error"]').exists()).toBe(false)
    expect(wrapper.find('.form-stub').attributes('data-disabled')).toBe('false')

    const saveBtn = wrapper.findAll('.btn-stub').find((b) => b.text().includes('common.save'))!
    await saveBtn.trigger('click')
    await flushPromises()

    expect(hoisted.updateAiConfig).toHaveBeenCalledTimes(1)
    expect(hoisted.updateAiConfig).toHaveBeenCalledWith({
      enabled: true,
      provider: 'openai',
      baseUrl: 'https://llm.example/v1',
      apiKey: '',
      model: 'gpt-test',
      allowedTables: ['sys_user'],
      dailyRequestLimit: 100,
      dailyTokenLimit: 200000,
      tenantDailyRequestLimit: 2000,
      tenantDailyTokenLimit: 4000000,
      semanticNotes: 'GMV=已完成订单金额合计',
      fewShotExamples: '问：用户总数 => SELECT COUNT(user_id) FROM sys_user',
      promptTemplate: '优先使用 status 列判断账号是否可用。',
      dictMappings: 'sys_user.status=sys_normal_disable'
    })
    expect(hoisted.success).toHaveBeenCalledWith('common.saveSuccess')
  })

  it('失败后重试成功：错误条消失且恢复可保存', async () => {
    hoisted.getAiConfig
      .mockRejectedValueOnce(new Error('first failed'))
      .mockResolvedValueOnce({ data: okVo({ enabled: false }) })
    hoisted.updateAiConfig.mockResolvedValue({})

    const wrapper = mountPage()
    await flushPromises()
    expect(wrapper.find('[data-test="ai-config-load-error"]').exists()).toBe(true)

    const retryBtn = wrapper.findAll('.btn-stub').find((b) => b.text().includes('common.retry'))!
    await retryBtn.trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-test="ai-config-load-error"]').exists()).toBe(false)
    expect(wrapper.find('.form-stub').attributes('data-disabled')).toBe('false')
  })

  it('保存后重新加载失败：页面回到锁定态（屏幕上不是已被确认的服务端值）', async () => {
    hoisted.getAiConfig.mockResolvedValueOnce({ data: okVo() }).mockRejectedValueOnce(new Error('reload failed'))
    hoisted.updateAiConfig.mockResolvedValue({})

    const wrapper = mountPage()
    await flushPromises()
    const saveBtn = wrapper.findAll('.btn-stub').find((b) => b.text().includes('common.save'))!
    await saveBtn.trigger('click')
    await flushPromises()

    expect(hoisted.updateAiConfig).toHaveBeenCalledTimes(1)
    expect(wrapper.find('[data-test="ai-config-load-error"]').exists()).toBe(true)
    expect(wrapper.find('.form-stub').attributes('data-disabled')).toBe('true')
  })
})

describe('测试连接以屏上这份配置为准（b341）', () => {
  it('点击测试：载荷是完整表单（与保存同一份），apiKey 空 = 保留原凭据', async () => {
    hoisted.getAiConfig.mockResolvedValue({ data: okVo() })
    hoisted.testAiConfig.mockResolvedValue({ msg: '连通正常' })

    const wrapper = mountPage()
    await flushPromises()

    const testBtn = wrapper.findAll('.btn-stub').find((b) => b.text().includes('aiConfig.btn.test'))!
    await testBtn.trigger('click')
    await flushPromises()

    // 关键判据：改造前是 `testAiConfig()`（无参）⇒ 测的是库里旧值；
    // 现在必须把屏上这份 payload 发过去，字段集合与 onSave 同源（buildPayload）。
    expect(hoisted.testAiConfig).toHaveBeenCalledTimes(1)
    expect(hoisted.testAiConfig).toHaveBeenCalledWith({
      enabled: true,
      provider: 'openai',
      baseUrl: 'https://llm.example/v1',
      apiKey: '',
      model: 'gpt-test',
      allowedTables: ['sys_user'],
      dailyRequestLimit: 100,
      dailyTokenLimit: 200000,
      tenantDailyRequestLimit: 2000,
      tenantDailyTokenLimit: 4000000,
      semanticNotes: 'GMV=已完成订单金额合计',
      fewShotExamples: '问：用户总数 => SELECT COUNT(user_id) FROM sys_user',
      promptTemplate: '优先使用 status 列判断账号是否可用。',
      dictMappings: 'sys_user.status=sys_normal_disable'
    })
    expect(hoisted.success).toHaveBeenCalled()
  })
})

describe('aiConfig 保存/测试连接同步防重入（b606）', () => {
  it('测试连接同一拍连点两次只发一次请求', async () => {
    hoisted.getAiConfig.mockResolvedValue({ data: okVo() })
    let release: (v: unknown) => void = () => {}
    hoisted.testAiConfig.mockReturnValueOnce(
      new Promise((resolve) => {
        release = resolve
      })
    )
    const wrapper = mountPage()
    await flushPromises()

    const testBtn = wrapper.findAll('.btn-stub').find((b) => b.text().includes('aiConfig.btn.test'))!
    await testBtn.trigger('click')
    await testBtn.trigger('click')
    await flushPromises()
    expect(hoisted.testAiConfig).toHaveBeenCalledTimes(1)

    release({ msg: '连通正常' })
    await flushPromises()
    expect(hoisted.success).toHaveBeenCalledTimes(1)
  })

  it('保存同一拍连点两次只发一次写请求', async () => {
    hoisted.getAiConfig.mockResolvedValue({ data: okVo() })
    let release: (v: unknown) => void = () => {}
    hoisted.updateAiConfig.mockReturnValueOnce(
      new Promise((resolve) => {
        release = resolve
      })
    )
    const wrapper = mountPage()
    await flushPromises()

    const saveBtn = wrapper.findAll('.btn-stub').find((b) => b.text().includes('common.save'))!
    await saveBtn.trigger('click')
    await saveBtn.trigger('click')
    await flushPromises()
    expect(hoisted.updateAiConfig).toHaveBeenCalledTimes(1)

    release({})
    await flushPromises()
    expect(hoisted.success).toHaveBeenCalledTimes(1)
  })
})

describe('aiConfig 原生 provider 选项与切换默认值（R6-P b703）', () => {
  it('provider 下拉包含 openai / custom / anthropic / gemini 四个受控枚举值', async () => {
    hoisted.getAiConfig.mockResolvedValue({ data: okVo() })
    const wrapper = mountPage()
    await flushPromises()
    const values = wrapper.findAll('.opt-stub').map((o) => o.attributes('data-value'))
    expect(values).toEqual(expect.arrayContaining(['openai', 'custom', 'anthropic', 'gemini']))
  })

  it('从默认 openai 切到 anthropic：自动填入 Anthropic 原生协议默认 Base URL 与模型', async () => {
    hoisted.getAiConfig.mockResolvedValue({
      data: okVo({ provider: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' })
    })
    hoisted.updateAiConfig.mockResolvedValue({})
    const wrapper = mountPage()
    await flushPromises()

    const providerSelect = wrapper.findAllComponents({ name: 'ElSelect' })[0]
    providerSelect.vm.$emit('update:modelValue', 'anthropic')
    await flushPromises()
    const saveBtn = wrapper.findAll('.btn-stub').find((b) => b.text().includes('common.save'))!
    await saveBtn.trigger('click')
    await flushPromises()

    expect(hoisted.updateAiConfig).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: 'anthropic',
        baseUrl: 'https://api.anthropic.com/v1',
        model: 'claude-sonnet-4-5-20250929'
      })
    )
  })

  it('切换 provider 不覆盖管理员已自定义的 Base URL 与模型', async () => {
    hoisted.getAiConfig.mockResolvedValue({
      data: okVo({ provider: 'openai', baseUrl: 'https://llm.example/v1', model: 'gpt-test' })
    })
    const wrapper = mountPage()
    await flushPromises()

    const providerSelect = wrapper.findAllComponents({ name: 'ElSelect' })[0]
    providerSelect.vm.$emit('update:modelValue', 'gemini')
    await flushPromises()
    const testBtn = wrapper.findAll('.btn-stub').find((b) => b.text().includes('aiConfig.btn.test'))!
    await testBtn.trigger('click')
    await flushPromises()

    expect(hoisted.testAiConfig).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: 'gemini',
        baseUrl: 'https://llm.example/v1',
        model: 'gpt-test'
      })
    )
  })

  it('从原生 provider 切到 custom 时清空未改动的上一协议默认端点', async () => {
    hoisted.getAiConfig.mockResolvedValue({
      data: okVo({
        provider: 'anthropic',
        baseUrl: 'https://api.anthropic.com/v1',
        model: 'claude-sonnet-4-5-20250929'
      })
    })
    const wrapper = mountPage()
    await flushPromises()

    const providerSelect = wrapper.findAllComponents({ name: 'ElSelect' })[0]
    providerSelect.vm.$emit('update:modelValue', 'custom')
    await flushPromises()
    const testBtn = wrapper.findAll('.btn-stub').find((b) => b.text().includes('aiConfig.btn.test'))!
    await testBtn.trigger('click')
    await flushPromises()

    expect(hoisted.testAiConfig).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: 'custom',
        baseUrl: '',
        model: ''
      })
    )
  })
})

describe('aiConfig 白名单默认候选与安全提示（b698）', () => {
  const NEW_DEFAULT = [
    'sys_user',
    'sys_dept',
    'sys_role',
    'sys_post',
    'sys_dict_type',
    'sys_dict_data',
    'sys_notice',
    'sys_job',
    'sys_logininfor',
    'sys_oper_log'
  ]

  it('默认候选与后端 10 表缺省一致：不含 sys_config / sys_tenant，且合并服务端自定义值', async () => {
    hoisted.getAiConfig.mockResolvedValue({ data: okVo({ allowedTables: ['sys_user', 'sys_custom'] }) })
    const wrapper = mountPage()
    await flushPromises()

    const values = wrapper.findAll('.opt-stub').map((o) => o.attributes('data-value'))
    expect(values).toEqual(expect.arrayContaining(NEW_DEFAULT))
    expect(values).toContain('sys_custom')
    expect(values).not.toContain('sys_config')
    expect(values).not.toContain('sys_tenant')
    expect(new Set(values).size).toBe(values.length)
  })

  it('页面常驻安全护栏提示（敏感列/字段权限/软删/行级数据权限）', async () => {
    hoisted.getAiConfig.mockResolvedValue({ data: okVo() })
    const wrapper = mountPage()
    await flushPromises()
    const tip = wrapper.find('[data-test="ai-config-safety-tip"]')
    expect(tip.exists()).toBe(true)
    expect(tip.text()).toContain('aiConfig.tip.safety')
  })
})

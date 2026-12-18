/**
 * 租户页「能力位 / 导出」的失败结局回归锁（b141）。
 *
 * 立的案（HEAD 实测）：
 * ① `loadCapabilities` 的 `try/finally` 没有 catch —— `getPackageFeatures` 失败时拒绝逸出
 *    事件处理器（ErrorBoundary 接管整页），且上一次打开的套餐 items/form 仍留在屏上，
 *    此时保存会把**另一个套餐**的能力位写进当前套餐；
 * ② `saveCapabilities` 同样无 catch，失败时对话框卡在 saving=false 但无结局、拒绝逸出；
 * ③ `handleExport` 在 `created?.backupId` 缺失时**照报导出成功**（假成功），且无 catch。
 *
 * 判据：读失败 ⇒ 清空 items/form + 失败标记 + 保存闸（按钮 disabled 与函数首行双闸）；
 * 保存失败 ⇒ 对话框保持打开、loading 复位、拒绝不逸出；导出无 backupId ⇒ 警告"结果未知"。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

const hoisted = vi.hoisted(() => ({
  listTenant: vi.fn(),
  listTenantPackageOptions: vi.fn(),
  getPackageFeatures: vi.fn(),
  updatePackageFeatures: vi.fn(),
  exportTenantPackage: vi.fn(),
  delTenant: vi.fn(),
  restoreTenant: vi.fn(),
  confirmAction: vi.fn(async () => true),
  downloadBackup: vi.fn(),
  msgSuccess: vi.fn(),
  msgWarning: vi.fn(),
  msgError: vi.fn()
}))

vi.mock('@/api/system/tenant', () => ({
  listTenant: (...a: unknown[]) => hoisted.listTenant(...a),
  getTenant: vi.fn(),
  addTenant: vi.fn(),
  updateTenant: vi.fn(),
  changeTenantStatus: vi.fn(),
  delTenant: (...a: unknown[]) => hoisted.delTenant(...a),
  restoreTenant: (...a: unknown[]) => hoisted.restoreTenant(...a),
  listTenantPackageOptions: (...a: unknown[]) => hoisted.listTenantPackageOptions(...a),
  exportTenantPackage: (...a: unknown[]) => hoisted.exportTenantPackage(...a),
  getPackageFeatures: (...a: unknown[]) => hoisted.getPackageFeatures(...a),
  updatePackageFeatures: (...a: unknown[]) => hoisted.updatePackageFeatures(...a)
}))

vi.mock('@/api/system/backup', () => ({
  downloadBackup: (...a: unknown[]) => hoisted.downloadBackup(...a)
}))

vi.mock('@/store/modules/user', () => ({ default: () => ({ tenantId: 0 }) }))
vi.mock('@/utils/permission', () => ({ checkPermi: () => true }))
vi.mock('@/utils/confirm', () => ({ confirmAction: () => hoisted.confirmAction() }))

/**
 * `$modal` 走**真实安装通道**（`plugins/index.ts`），桩打在它导入的模块上。
 *
 * 原先这里是 `global.config.globalProperties: { $modal: {...} }`，而 Vue 把
 * `AppConfig.globalProperties` 声明成 `ComponentCustomProperties & Record<string, any>`
 * ——那份增强里 `$modal: typeof modal` 是**必填且全量**的，于是"只注入三个方法"这种局部注入
 * 在类型上永远配不上（缺 20 项）。这不是断言能修的事：**运行时 $modal 本来就是插件装上去的**，
 * 所以把桩挪到被导入的那一侧，夹具形状与生产一致（前言 ㉓），也不用给类型开洞。
 */
vi.mock('@/plugins/modal', () => ({
  default: {
    msgSuccess: (...a: unknown[]) => hoisted.msgSuccess(...a),
    msgWarning: (...a: unknown[]) => hoisted.msgWarning(...a),
    msgError: (...a: unknown[]) => hoisted.msgError(...a)
  }
}))

vi.mock('vue-i18n', async (orig) => {
  const actual = await orig<typeof import('vue-i18n')>()
  return {
    ...actual,
    useI18n: () => ({
      t: (k: string, params?: Record<string, unknown>) =>
        typeof params?.tables === 'string' ? `${k}:${params.tables}` : k
    })
  }
})

import TenantPage from './index.vue'
import installPlugins from '@/plugins'

const EP_TAGS = [
  'el-alert',
  'el-button',
  'el-card',
  'el-col',
  'el-date-picker',
  'el-dialog',
  'el-divider',
  'el-form',
  'el-form-item',
  'el-input',
  'el-input-number',
  'el-option',
  'el-progress',
  'el-radio',
  'el-radio-button',
  'el-radio-group',
  'el-row',
  'el-select',
  'el-switch',
  'el-table',
  'el-table-column',
  'el-tag',
  'el-tooltip',
  'tenant-domain-drawer',
  'right-toolbar',
  'list-empty'
]
const stubs = Object.fromEntries(EP_TAGS.map((tag) => [tag, true]))

const globalOptions = {
  shallow: true,
  stubs,
  // 无操作指令的正确形状是函数式（`ObjectDirective` 全成员可选 ⇒ TS 的弱类型，空字面量
  // 因「no properties in common」被拒），见 workbenchRender.test.ts 同一条注释。
  directives: { loading: () => {}, hasPermi: () => {} },
  plugins: [installPlugins]
}

type Vm = {
  capabilityVisible: boolean
  capabilityLoadFailed: boolean
  capabilityItems: { key: string }[]
  capabilityForm: Record<string, string>
  capabilitySaving: boolean
  exportingIds: number[]
  statusLoadingIds: number[]
  openCapabilities: (row: Record<string, unknown>) => Promise<void>
  loadCapabilities: () => Promise<void>
  saveCapabilities: () => Promise<void>
  handleExport: (row: Record<string, unknown>) => Promise<void>
  handleDelete: (row: Record<string, unknown>) => Promise<void>
  handleRestore: (row: Record<string, unknown>) => Promise<void>
}

const row = { tenantId: 7, tenantName: 'T7', packageId: 3, packageName: 'P3' }

beforeEach(() => {
  vi.clearAllMocks()
  hoisted.listTenant.mockResolvedValue({ data: [] })
  hoisted.listTenantPackageOptions.mockResolvedValue({ data: [] })
  hoisted.delTenant.mockResolvedValue({ data: null })
  hoisted.restoreTenant.mockResolvedValue({ data: null })
  hoisted.getPackageFeatures.mockResolvedValue({
    data: { items: [{ key: 'ai.chat', modes: ['off', 'full'], mode: 'off' }], platformEnabled: ['ai.chat'] }
  })
  hoisted.updatePackageFeatures.mockResolvedValue({ data: null })
  hoisted.exportTenantPackage.mockResolvedValue({ data: { backupId: 9, fileName: 't7.json' } })
  // 夹具形状 = 生产码产出形状（㉓）：`downloadBackup` 自 b146 起返回"是否交给保存通道"，
  // 不再返回 Blob——原先那句 `new Blob(['x'])` 是随手造的真值，恰好绕过了新加的 `if (saved)`。
  hoisted.downloadBackup.mockResolvedValue(true)
})

async function mountPage() {
  const w = mount(TenantPage, { global: globalOptions })
  await flushPromises()
  return w
}

const vmOf = (w: Awaited<ReturnType<typeof mountPage>>) => w.vm as unknown as Vm

describe('租户能力位：读失败不得冒充"没有能力位"（b141）', () => {
  it('读取失败 ⇒ 清空表单 + 失败标记，且保存函数首行拒绝执行', async () => {
    hoisted.getPackageFeatures.mockRejectedValueOnce(new Error('down'))
    const w = await mountPage()
    const vm = vmOf(w)

    await vm.openCapabilities(row)

    expect(vm.capabilityVisible).toBe(true)
    expect(vm.capabilityLoadFailed).toBe(true)
    expect(vm.capabilityItems).toEqual([])
    expect(vm.capabilityForm).toEqual({})
    // 纵深防御：即便绕开按钮 disabled，函数本身也不得把空表写回去
    await vm.saveCapabilities()
    expect(hoisted.updatePackageFeatures).not.toHaveBeenCalled()
    expect(hoisted.msgSuccess).not.toHaveBeenCalled()
  })

  it('重试成功后恢复真实注册表；保存失败 ⇒ 不逸出、对话框保持打开、loading 复位', async () => {
    hoisted.getPackageFeatures.mockRejectedValueOnce(new Error('down'))
    const w = await mountPage()
    const vm = vmOf(w)
    await vm.openCapabilities(row)

    await vm.loadCapabilities()
    expect(vm.capabilityLoadFailed).toBe(false)
    expect(vm.capabilityItems.map((i) => i.key)).toEqual(['ai.chat'])
    expect(vm.capabilityForm['ai.chat']).toBe('off')

    hoisted.updatePackageFeatures.mockRejectedValueOnce(new Error('reject'))
    await expect(vm.saveCapabilities()).resolves.toBeUndefined()
    expect(hoisted.updatePackageFeatures).toHaveBeenCalledTimes(1)
    expect(vm.capabilitySaving).toBe(false)
    expect(vm.capabilityVisible).toBe(true)
    expect(hoisted.msgSuccess).not.toHaveBeenCalled()
  })

  it('保存成功 ⇒ 提示、关闭对话框', async () => {
    const w = await mountPage()
    const vm = vmOf(w)
    await vm.openCapabilities(row)
    vm.capabilityForm['ai.chat'] = 'full'
    await vm.saveCapabilities()
    expect(hoisted.updatePackageFeatures).toHaveBeenCalledWith({
      packageId: 3,
      features: { 'ai.chat': 'full' }
    })
    expect(hoisted.msgSuccess).toHaveBeenCalledWith('tenant.capabilitySaved')
    expect(vm.capabilityVisible).toBe(false)
  })
})

describe('租户导出：没有备份记录不得报"已导出"（b141）', () => {
  it('200 但无 backupId ⇒ 警告"结果未知"，不下载、不报成功', async () => {
    hoisted.exportTenantPackage.mockResolvedValueOnce({ data: undefined })
    const w = await mountPage()
    await vmOf(w).handleExport(row)

    expect(hoisted.downloadBackup).not.toHaveBeenCalled()
    expect(hoisted.msgSuccess).not.toHaveBeenCalled()
    expect(hoisted.msgWarning).toHaveBeenCalledWith('tenant.exportUnknown')
    expect(vmOf(w).exportingIds).toEqual([])
  })

  it('导出请求失败 ⇒ 拒绝不逸出、loading 复位、无成功提示', async () => {
    hoisted.exportTenantPackage.mockRejectedValueOnce(new Error('down'))
    const w = await mountPage()
    await expect(vmOf(w).handleExport(row)).resolves.toBeUndefined()

    expect(vmOf(w).exportingIds).toEqual([])
    expect(hoisted.msgSuccess).not.toHaveBeenCalled()
  })

  it('正常路径 ⇒ 用返回的 backupId 下载并提示', async () => {
    const w = await mountPage()
    await vmOf(w).handleExport(row)
    expect(hoisted.downloadBackup).toHaveBeenCalledWith(9, 't7.json')
    expect(hoisted.msgSuccess).toHaveBeenCalledWith('tenant.exportSuccess')
  })

  it('响应带 truncatedTables ⇒ 警告包内数据不完整，不得再说导出成功', async () => {
    hoisted.exportTenantPackage.mockResolvedValueOnce({
      data: {
        backupId: 10,
        fileName: 't7.json',
        truncatedTables: ['sys_user', 'sys_oper_log', 'sys_role', 'sys_job']
      }
    })
    const w = await mountPage()
    await vmOf(w).handleExport(row)

    expect(hoisted.downloadBackup).toHaveBeenCalledWith(10, 't7.json')
    expect(hoisted.msgWarning).toHaveBeenCalledWith('tenant.exportTruncated:sys_user, sys_oper_log, sys_role…')
    expect(hoisted.msgSuccess, '包内数据不完整时不得说成功').not.toHaveBeenCalled()
  })

  it('保存通道不认账（0 字节备份 / 通道被拒）⇒ 已下载不成，不得说"已开始下载"', async () => {
    // b146 立案本体：旧写法 `await downloadBackup(...)` 之后无条件 msgSuccess，
    // 而那条 API 在保存失败时同样正常返回 ⇒ 失败理由（errorHub）与成功提示同屏。
    hoisted.downloadBackup.mockResolvedValueOnce(false)
    const w = await mountPage()
    await vmOf(w).handleExport(row)

    expect(hoisted.downloadBackup).toHaveBeenCalledWith(9, 't7.json')
    expect(hoisted.msgSuccess).not.toHaveBeenCalled()
    expect(vmOf(w).exportingIds).toEqual([])
  })
})

describe('租户行级写动作闸（b607：确认框封装后仍不得重入）', () => {
  it('删除双击：确认与删除请求在途期间共享行闸，只确认并删除一次', async () => {
    let resolveDel: ((v: unknown) => void) | undefined
    hoisted.delTenant.mockImplementationOnce(
      () =>
        new Promise((r) => {
          resolveDel = r
        })
    )
    const w = await mountPage()
    const p1 = vmOf(w).handleDelete(row)
    const p2 = vmOf(w).handleDelete(row)
    await flushPromises()

    expect(hoisted.confirmAction).toHaveBeenCalledTimes(1)
    expect(hoisted.delTenant).toHaveBeenCalledTimes(1)
    expect(vmOf(w).statusLoadingIds).toContain(7)
    resolveDel?.({ data: null })
    await Promise.all([p1, p2])
    await flushPromises()
    expect(vmOf(w).statusLoadingIds).not.toContain(7)
  })

  it('恢复双击：同一行闸挡住第二次确认与第二次恢复请求', async () => {
    const recycleRow = { ...row, delFlag: '2' }
    let resolveRestore: ((v: unknown) => void) | undefined
    hoisted.restoreTenant.mockImplementationOnce(
      () =>
        new Promise((r) => {
          resolveRestore = r
        })
    )
    const w = await mountPage()
    const p1 = vmOf(w).handleRestore(recycleRow)
    const p2 = vmOf(w).handleRestore(recycleRow)
    await flushPromises()

    expect(hoisted.confirmAction).toHaveBeenCalledTimes(1)
    expect(hoisted.restoreTenant).toHaveBeenCalledTimes(1)
    resolveRestore?.({ data: null })
    await Promise.all([p1, p2])
    await flushPromises()
  })

  it('导出双击：确认只弹一次，导出请求在途时第二次点击不再弹框也不重复导出', async () => {
    let resolveExport: ((v: unknown) => void) | undefined
    hoisted.exportTenantPackage.mockImplementationOnce(
      () =>
        new Promise((r) => {
          resolveExport = r
        })
    )
    const w = await mountPage()
    const p1 = vmOf(w).handleExport(row)
    const p2 = vmOf(w).handleExport(row)
    await flushPromises()

    expect(hoisted.confirmAction).toHaveBeenCalledTimes(1)
    expect(hoisted.exportTenantPackage).toHaveBeenCalledTimes(1)
    expect(vmOf(w).exportingIds).toContain(7)
    resolveExport?.({ data: { backupId: 9, fileName: 't7.json' } })
    await Promise.all([p1, p2])
    await flushPromises()
    expect(vmOf(w).exportingIds).toEqual([])
  })
})

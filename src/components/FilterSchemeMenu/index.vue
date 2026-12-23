<template>
  <el-tooltip v-if="context" :content="t('filterScheme.title')" effect="dark" placement="bottom">
    <el-dropdown
      trigger="click"
      placement="bottom-start"
      @command="handleCommand"
      @visible-change="handleVisibleChange"
    >
      <div
        class="right-menu-item hover-effect filter-scheme-trigger"
        role="button"
        tabindex="0"
        :aria-label="t('filterScheme.title')"
        @keydown.enter.prevent="activateDecorativeByKeyboard"
        @keydown.space.prevent="activateDecorativeByKeyboard"
      >
        <el-icon><Filter /></el-icon>
        <Transition name="fade">
          <span v-if="totalCount" class="filter-scheme-count">{{ totalCount }}</span>
        </Transition>
      </div>
      <template #dropdown>
        <el-dropdown-menu>
          <div class="filter-scheme-head">{{ t('filterScheme.title') }}</div>
          <el-dropdown-item :disabled="!context.hasActiveFilters()" command="__save__">
            <el-icon><Plus /></el-icon>
            {{ t('filterScheme.saveCurrent') }}
          </el-dropdown-item>
          <el-dropdown-item :disabled="!context.hasActiveFilters()" command="__reset__">
            <el-icon><RefreshLeft /></el-icon>
            {{ t('filterScheme.resetCurrent') }}
          </el-dropdown-item>
          <el-dropdown-item divided :disabled="true" v-if="pageSchemes.length === 0">
            {{ loading ? t('filterScheme.loading') : t('filterScheme.empty') }}
          </el-dropdown-item>
          <el-dropdown-item v-for="item in pageSchemes" :key="item.id" :command="`apply:${item.id}`">
            <span class="filter-scheme-item-name" :title="item.name">{{ item.name }}</span>
          </el-dropdown-item>
          <el-dropdown-item v-if="pageSchemes.length > 0" divided command="__manage__">
            <el-icon><Setting /></el-icon>
            {{ t('filterScheme.manage') }}
          </el-dropdown-item>
          <div class="filter-scheme-head filter-scheme-shared-head">{{ t('filterScheme.sharedSection') }}</div>
          <el-dropdown-item v-if="sharedLoading && visibleSharedSchemes.length === 0" :disabled="true">
            {{ t('filterScheme.loading') }}
          </el-dropdown-item>
          <el-dropdown-item v-else-if="visibleSharedSchemes.length === 0" :disabled="true">
            {{ t('filterScheme.sharedEmpty') }}
          </el-dropdown-item>
          <el-dropdown-item
            v-for="item in visibleSharedSchemes"
            :key="`shared-${item.id}`"
            :command="`applyShared:${item.id}`"
          >
            <span class="filter-scheme-item-name" :title="item.name">{{ item.name }}</span>
            <span class="filter-scheme-scope">{{ t(sharedScopeLabelKey(item)) }}</span>
            <span class="filter-scheme-owner" :title="sharedOwnerTitle(item)">{{ item.ownerName }}</span>
          </el-dropdown-item>
        </el-dropdown-menu>
      </template>
    </el-dropdown>
  </el-tooltip>

  <el-dialog
    v-model="saveVisible"
    :title="saveDialogTitle"
    width="min(92%, 500px)"
    append-to-body
    destroy-on-close
    :before-close="handleSaveBeforeClose"
    class="filter-scheme-dialog"
  >
    <el-form :model="saveForm" label-width="110px" @submit.prevent="confirmSave">
      <el-form-item v-if="editingScheme" :label="t('filterScheme.nameLabel')">
        <span class="filter-scheme-editing-name" :title="editingScheme.name">{{ editingScheme.name }}</span>
      </el-form-item>
      <el-form-item v-else :label="t('filterScheme.nameLabel')">
        <el-input
          v-model="saveForm.name"
          :maxlength="30"
          show-word-limit
          :placeholder="t('filterScheme.namePlaceholder')"
          :aria-label="t('filterScheme.nameLabel')"
          @keyup.enter="confirmSave"
        />
      </el-form-item>
      <el-form-item>
        <el-checkbox
          :model-value="saveForm.shared"
          :aria-label="t('filterScheme.shareLabel')"
          @update:model-value="onSharedChange"
        >
          {{ t('filterScheme.shareLabel') }}
        </el-checkbox>
      </el-form-item>
      <el-form-item v-if="saveForm.shared" :label="t('filterScheme.shareScopeLabel')">
        <el-select v-model="saveForm.shareScope" :aria-label="t('filterScheme.shareScopeLabel')" style="width: 100%">
          <el-option :label="t('filterScheme.shareScopeTenant')" value="tenant" />
          <el-option :label="t('filterScheme.shareScopeDepartment')" value="department" />
          <el-option :label="t('filterScheme.shareScopeCustom')" value="custom" />
        </el-select>
      </el-form-item>
      <el-form-item v-if="saveForm.shared && saveForm.shareScope === 'department'">
        <el-checkbox
          :model-value="saveForm.includeSubDepts"
          :aria-label="t('filterScheme.shareDeptSubLabel')"
          @update:model-value="onIncludeSubDeptsChange"
        >
          {{ t('filterScheme.shareDeptSubLabel') }}
        </el-checkbox>
      </el-form-item>
      <template v-if="saveForm.shared && saveForm.shareScope === 'custom'">
        <el-form-item :label="t('filterScheme.shareUsersLabel')">
          <el-select
            v-model="saveForm.sharedUserIds"
            multiple
            filterable
            collapse-tags
            collapse-tags-tooltip
            :loading="shareOptionsLoading"
            :placeholder="t('filterScheme.shareUsersPlaceholder')"
            :aria-label="t('filterScheme.shareUsersLabel')"
            style="width: 100%"
          >
            <el-option
              v-for="user in shareUserOptions"
              :key="user.userId"
              :label="formatShareUser(user)"
              :value="user.userId"
            />
          </el-select>
        </el-form-item>
        <el-form-item :label="t('filterScheme.shareRolesLabel')">
          <el-select
            v-model="saveForm.sharedRoleIds"
            multiple
            filterable
            collapse-tags
            collapse-tags-tooltip
            :loading="shareOptionsLoading"
            :placeholder="t('filterScheme.shareRolesPlaceholder')"
            :aria-label="t('filterScheme.shareRolesLabel')"
            style="width: 100%"
          >
            <el-option
              v-for="role in shareRoleOptions"
              :key="role.roleId"
              :label="formatShareRole(role)"
              :value="role.roleId"
            />
          </el-select>
        </el-form-item>
        <p class="filter-scheme-tip filter-scheme-options-state" role="status">
          <template v-if="shareOptionsLoading">{{ t('filterScheme.shareOptionsLoading') }}</template>
          <template v-else-if="shareOptionsError">
            {{ t('filterScheme.shareOptionsFailed') }}
            <el-button link type="primary" @click="retryShareOptions">
              {{ t('filterScheme.shareOptionsRetry') }}
            </el-button>
          </template>
          <template v-else-if="shareOptionsLoaded && shareUserOptions.length === 0 && shareRoleOptions.length === 0">
            {{ t('filterScheme.shareOptionsEmpty') }}
          </template>
        </p>
      </template>
      <p class="filter-scheme-tip filter-scheme-share-hint">
        {{ shareHintText }}
      </p>
      <p v-if="!editingScheme" class="filter-scheme-tip">{{ t('filterScheme.saveTip') }}</p>
    </el-form>
    <template #footer>
      <el-button @click="cancelSaveDialog">{{ t('filterScheme.cancel') }}</el-button>
      <el-button type="primary" :loading="saving" @click="confirmSave">{{ t('filterScheme.save') }}</el-button>
    </template>
  </el-dialog>

  <el-dialog
    v-model="manageVisible"
    :title="t('filterScheme.manageTitle')"
    width="min(94%, 600px)"
    append-to-body
    destroy-on-close
    class="filter-scheme-dialog"
  >
    <div v-if="pageSchemes.length === 0" class="filter-scheme-manage-empty">{{ t('filterScheme.empty') }}</div>
    <ul v-else class="filter-scheme-manage-list">
      <li v-for="item in pageSchemes" :key="item.id">
        <span class="filter-scheme-manage-main">
          <span class="filter-scheme-manage-name" :title="item.name">{{ item.name }}</span>
          <span v-if="item.shared" class="filter-scheme-shared-badge" :class="sharedBadgeClass(item)">
            {{ t(sharedBadgeKey(item)) }}
          </span>
        </span>
        <span class="filter-scheme-manage-actions">
          <el-button
            link
            type="primary"
            :loading="togglingId === item.id"
            :disabled="anyActionBusy"
            :aria-label="
              item.shared
                ? t('filterScheme.unshareAria', { name: item.name })
                : t('filterScheme.shareAria', { name: item.name })
            "
            @click="toggleShare(item)"
          >
            {{ item.shared ? t('filterScheme.unshare') : t('filterScheme.share') }}
          </el-button>
          <el-button
            v-if="item.shared && item.shareScope !== 'custom'"
            link
            type="primary"
            :loading="scopeChangingId === item.id"
            :disabled="anyActionBusy"
            :aria-label="
              item.shareScope === 'department'
                ? t('filterScheme.toTenantScopeAria', { name: item.name })
                : t('filterScheme.toDeptScopeAria', { name: item.name })
            "
            @click="toggleShareScope(item)"
          >
            {{ item.shareScope === 'department' ? t('filterScheme.toTenantScope') : t('filterScheme.toDeptScope') }}
          </el-button>
          <el-button
            link
            type="primary"
            :disabled="anyActionBusy"
            :aria-label="t('filterScheme.shareSettingsAria', { name: item.name })"
            @click="openShareSettings(item)"
          >
            {{ t('filterScheme.shareSettings') }}
          </el-button>
          <el-button
            link
            type="primary"
            :disabled="anyActionBusy"
            :aria-label="t('filterScheme.transferAria', { name: item.name })"
            @click="openTransfer(item)"
          >
            {{ t('filterScheme.transfer') }}
          </el-button>
          <el-button
            link
            type="danger"
            :loading="deletingId === item.id"
            :disabled="anyActionBusy"
            :aria-label="t('filterScheme.deleteAria', { name: item.name })"
            @click="confirmDelete(item)"
          >
            {{ t('filterScheme.delete') }}
          </el-button>
        </span>
      </li>
    </ul>
  </el-dialog>

  <el-dialog
    v-model="transferVisible"
    :title="t('filterScheme.transferTitle')"
    width="min(92%, 460px)"
    append-to-body
    destroy-on-close
    :before-close="handleTransferBeforeClose"
    class="filter-scheme-dialog"
  >
    <el-form :model="transferForm" label-width="96px" @submit.prevent="confirmTransfer">
      <el-form-item :label="t('filterScheme.nameLabel')">
        <span class="filter-scheme-editing-name" :title="transferTargetScheme?.name">
          {{ transferTargetScheme?.name }}
        </span>
      </el-form-item>
      <el-form-item :label="t('filterScheme.transferTargetLabel')">
        <el-select
          v-model="transferForm.targetUserId"
          filterable
          :loading="shareOptionsLoading"
          :placeholder="t('filterScheme.transferTargetPlaceholder')"
          :aria-label="t('filterScheme.transferTargetLabel')"
          style="width: 100%"
        >
          <el-option
            v-for="user in shareUserOptions"
            :key="user.userId"
            :label="formatShareUser(user)"
            :value="user.userId"
          />
        </el-select>
      </el-form-item>
      <p class="filter-scheme-tip filter-scheme-options-state" role="status">
        <template v-if="shareOptionsLoading">{{ t('filterScheme.shareOptionsLoading') }}</template>
        <template v-else-if="shareOptionsError">
          {{ t('filterScheme.shareOptionsFailed') }}
          <el-button link type="primary" @click="retryShareOptions">
            {{ t('filterScheme.shareOptionsRetry') }}
          </el-button>
        </template>
        <template v-else-if="shareOptionsLoaded && shareUserOptions.length === 0">
          {{ t('filterScheme.transferEmpty') }}
        </template>
      </p>
      <p class="filter-scheme-tip">{{ t('filterScheme.transferHint') }}</p>
    </el-form>
    <template #footer>
      <el-button @click="cancelTransferDialog">{{ t('filterScheme.cancel') }}</el-button>
      <el-button type="primary" :loading="transferring" @click="confirmTransfer">
        {{ t('filterScheme.transferConfirm') }}
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import modal from '@/plugins/modal'
import { activateDecorativeByKeyboard } from '@/utils/keyboard'
import { useFilterSchemes } from '@/composables/useFilterSchemes'
import { useDialogDirtyGuard } from '@/composables/useDialogDirtyGuard'
import type {
  FilterSchemeSaveForm,
  FilterSchemeShareRoleOption,
  FilterSchemeShareScope,
  FilterSchemeShareUserOption,
  SavedFilterScheme
} from '@/types'

const { t } = useI18n()
const {
  activeContext,
  loading,
  ensureLoaded,
  listForPage,
  saveScheme,
  removeScheme,
  sharedSchemes,
  sharedPageKey,
  sharedLoading,
  loadShared,
  shareOptions,
  shareOptionsLoaded,
  shareOptionsLoading,
  ensureShareOptions,
  transferScheme
} = useFilterSchemes()

const context = computed(() => activeContext.value)
const pageSchemes = computed(() => listForPage(context.value?.pageKey))
const visibleSharedSchemes = computed(() => (sharedPageKey.value === context.value?.pageKey ? sharedSchemes.value : []))
const totalCount = computed(() => pageSchemes.value.length + visibleSharedSchemes.value.length)

const saveVisible = ref(false)
const manageVisible = ref(false)
const transferVisible = ref(false)
const saving = ref(false)
const transferring = ref(false)
const deletingId = ref('')
const togglingId = ref('')
const scopeChangingId = ref('')
const anyActionBusy = computed(
  () => !!(togglingId.value || scopeChangingId.value || deletingId.value || transferring.value)
)

const editingScheme = ref<SavedFilterScheme | null>(null)
const transferTargetScheme = ref<SavedFilterScheme | null>(null)
const shareOptionsError = ref(false)

const saveForm = reactive<{
  name: string
  shared: boolean
  shareScope: FilterSchemeShareScope
  includeSubDepts: boolean
  sharedUserIds: number[]
  sharedRoleIds: number[]
}>({
  name: '',
  shared: false,
  shareScope: 'tenant',
  includeSubDepts: false,
  sharedUserIds: [],
  sharedRoleIds: []
})

const transferForm = reactive<{ targetUserId: number | '' }>({ targetUserId: '' })

const saveDialogGuard = useDialogDirtyGuard(saveVisible, () => ({
  name: saveForm.name,
  shared: saveForm.shared,
  shareScope: saveForm.shareScope,
  includeSubDepts: saveForm.includeSubDepts,
  sharedUserIds: [...saveForm.sharedUserIds],
  sharedRoleIds: [...saveForm.sharedRoleIds]
}))
const transferDialogGuard = useDialogDirtyGuard(transferVisible, () => ({
  targetUserId: transferForm.targetUserId
}))

function handleSaveBeforeClose(done: () => void): void {
  void saveDialogGuard.beforeClose(done)
}

function cancelSaveDialog(): void {
  void saveDialogGuard.cancel()
}

function handleTransferBeforeClose(done: () => void): void {
  void transferDialogGuard.beforeClose(done)
}

function cancelTransferDialog(): void {
  void transferDialogGuard.cancel()
}

const shareUserOptions = computed<FilterSchemeShareUserOption[]>(() => shareOptions.value.users)
const shareRoleOptions = computed<FilterSchemeShareRoleOption[]>(() => shareOptions.value.roles)

const saveDialogTitle = computed(() =>
  editingScheme.value ? t('filterScheme.shareSettingsTitle') : t('filterScheme.saveTitle')
)

const shareHintText = computed(() => {
  if (!saveForm.shared) {
    return editingScheme.value ? t('filterScheme.privateHint') : t('filterScheme.shareHint')
  }
  if (saveForm.shareScope === 'department') {
    return saveForm.includeSubDepts ? t('filterScheme.shareDeptSubHint') : t('filterScheme.shareDeptHint')
  }
  if (saveForm.shareScope === 'custom') {
    return t('filterScheme.shareCustomHint')
  }
  return t('filterScheme.shareHint')
})

watch(
  () => `${saveForm.shared ? '1' : '0'}:${saveForm.shareScope}`,
  (state) => {
    if (state === '1:custom') {
      void loadShareOptions(false)
    }
  }
)

function formatShareUser(user: FilterSchemeShareUserOption): string {
  const nick = (user.nickName ?? '').trim()
  return nick ? `${nick} (${user.userName})` : user.userName
}

function formatShareRole(role: FilterSchemeShareRoleOption): string {
  const key = (role.roleKey ?? '').trim()
  return key ? `${role.roleName} (${key})` : role.roleName
}

async function loadShareOptions(force: boolean): Promise<void> {
  shareOptionsError.value = false
  try {
    await ensureShareOptions(force)
  } catch {
    // 失败提示由 request 拦截器统一给出；弹窗内保留重试入口
    shareOptionsError.value = true
  }
}

function retryShareOptions(): void {
  void loadShareOptions(true)
}

function sharedOwnerTitle(item: SavedFilterScheme): string {
  return t('filterScheme.sharedOwner', { owner: item.ownerName ?? '' })
}

function sharedScopeLabelKey(item: SavedFilterScheme): string {
  if (item.shareScope === 'custom') return 'filterScheme.customTag'
  if (item.shareScope === 'department') {
    return item.includeSubDepts ? 'filterScheme.deptSubTag' : 'filterScheme.deptTag'
  }
  return 'filterScheme.tenantTag'
}

function sharedBadgeKey(item: SavedFilterScheme): string {
  if (item.shareScope === 'custom') return 'filterScheme.sharedCustomBadge'
  if (item.shareScope === 'department') {
    return item.includeSubDepts ? 'filterScheme.sharedDeptSubBadge' : 'filterScheme.sharedDeptBadge'
  }
  return 'filterScheme.sharedBadge'
}

function sharedBadgeClass(item: SavedFilterScheme): string {
  if (item.shareScope === 'custom') return 'filter-scheme-shared-badge--custom'
  if (item.shareScope === 'department') return 'filter-scheme-shared-badge--dept'
  return ''
}

function refreshShared(pageKey: string | undefined): Promise<void> {
  return loadShared(pageKey, true).catch(() => {
    // 失败提示由 request 拦截器统一给出；共享区保持空态并可下次展开重试
  })
}

function handleVisibleChange(visible: boolean): void {
  if (!visible || !context.value) return
  ensureLoaded().catch(() => {
    // 失败提示由 request 拦截器统一给出；菜单保持可再次展开重试
  })
  refreshShared(context.value.pageKey)
}

watch(
  () => context.value?.pageKey,
  (pageKey) => {
    if (!pageKey) return
    ensureLoaded().catch(() => {})
    refreshShared(pageKey)
  }
)

function nextDefaultName(): string {
  const names = new Set(pageSchemes.value.map((item) => item.name))
  for (let i = pageSchemes.value.length + 1; i < 1000; i += 1) {
    const candidate = `${t('filterScheme.defaultName')} ${i}`
    if (!names.has(candidate)) return candidate
  }
  return t('filterScheme.defaultName')
}

function resetSaveForm(): void {
  saveForm.shared = false
  saveForm.shareScope = 'tenant'
  saveForm.includeSubDepts = false
  saveForm.sharedUserIds = []
  saveForm.sharedRoleIds = []
}

function openSaveDialog(): void {
  if (!context.value?.hasActiveFilters()) return
  editingScheme.value = null
  saveForm.name = nextDefaultName()
  resetSaveForm()
  saveVisible.value = true
}

function openShareSettings(item: SavedFilterScheme): void {
  if (anyActionBusy.value) return
  editingScheme.value = item
  saveForm.name = item.name
  saveForm.shared = !!item.shared
  saveForm.shareScope = item.shareScope ?? 'tenant'
  saveForm.includeSubDepts = !!item.includeSubDepts
  saveForm.sharedUserIds = [...(item.sharedUserIds ?? [])]
  saveForm.sharedRoleIds = [...(item.sharedRoleIds ?? [])]
  saveVisible.value = true
  if (saveForm.shared && saveForm.shareScope === 'custom') {
    void loadShareOptions(true)
  }
}

function openTransfer(item: SavedFilterScheme): void {
  if (anyActionBusy.value) return
  transferTargetScheme.value = item
  transferForm.targetUserId = ''
  transferVisible.value = true
  void loadShareOptions(true)
}

function onSharedChange(value: string | number | boolean): void {
  saveForm.shared = value === true
}

function onIncludeSubDeptsChange(value: string | number | boolean): void {
  saveForm.includeSubDepts = value === true
}

function handleCommand(command: string | number | object): void {
  if (typeof command !== 'string') return
  if (command === '__save__') {
    openSaveDialog()
    return
  }
  if (command === '__reset__') {
    context.value?.reset()
    return
  }
  if (command === '__manage__') {
    manageVisible.value = true
    return
  }
  if (command.startsWith('apply:')) {
    const id = command.slice('apply:'.length)
    const scheme = pageSchemes.value.find((item) => item.id === id)
    if (!scheme) return
    context.value?.apply(scheme.query)
    modal.msgSuccess(t('filterScheme.applied', { name: scheme.name }))
    return
  }
  if (command.startsWith('applyShared:')) {
    const id = command.slice('applyShared:'.length)
    const scheme = visibleSharedSchemes.value.find((item) => item.id === id)
    if (!scheme) return
    context.value?.apply(scheme.query)
    modal.msgSuccess(t('filterScheme.sharedApplied', { name: scheme.name, owner: scheme.ownerName ?? '' }))
  }
}

function buildSharePayload(): Partial<FilterSchemeSaveForm> | null {
  if (!saveForm.shared) return { shared: false }
  const scope = saveForm.shareScope
  if (scope === 'department') {
    return {
      shared: true,
      shareScope: 'department',
      // 新建且未勾选时省略（后端默认 false）；已开启或原值开启时必须显式提交以支持取消
      ...(saveForm.includeSubDepts || editingScheme.value?.includeSubDepts
        ? { includeSubDepts: saveForm.includeSubDepts }
        : {})
    }
  }
  if (scope === 'custom') {
    const users = saveForm.sharedUserIds.filter((id) => Number.isInteger(id) && id > 0)
    const roles = saveForm.sharedRoleIds.filter((id) => Number.isInteger(id) && id > 0)
    if (users.length === 0 && roles.length === 0) {
      modal.msgWarning(t('filterScheme.shareTargetRequired'))
      return null
    }
    return {
      shared: true,
      shareScope: 'custom',
      sharedUserIds: users,
      sharedRoleIds: roles
    }
  }
  return { shared: true, shareScope: 'tenant' }
}

async function confirmSave(): Promise<void> {
  if (saving.value) return
  const editing = editingScheme.value
  const ctx = context.value
  if (!editing && !ctx) return
  const name = (editing ? editing.name : saveForm.name).trim()
  if (!editing && !name) {
    modal.msgWarning(t('filterScheme.nameRequired'))
    return
  }
  const sharePayload = buildSharePayload()
  if (!sharePayload) return
  saving.value = true
  try {
    await saveScheme({
      ...(editing ? { id: editing.id } : {}),
      pageKey: editing ? editing.pageKey : ctx!.pageKey,
      name,
      query: editing ? editing.query : ctx!.snapshot(),
      ...sharePayload
    })
    modal.msgSuccess(t(editing ? 'filterScheme.shareSettingsSaved' : 'filterScheme.saved', { name }))
    saveVisible.value = false
    if (editing && editing.pageKey === context.value?.pageKey) {
      await refreshShared(editing.pageKey)
    }
  } catch {
    // 失败原因由 request 拦截器统一提示；保留弹窗与已填内容便于重试
  } finally {
    saving.value = false
  }
}

async function toggleShare(item: SavedFilterScheme): Promise<void> {
  if (togglingId.value || anyActionBusy.value) return
  const nextShared = !item.shared
  togglingId.value = item.id
  try {
    const payload: FilterSchemeSaveForm = {
      id: item.id,
      pageKey: item.pageKey,
      name: item.name,
      query: item.query,
      shared: nextShared,
      ...(nextShared ? { shareScope: item.shareScope ?? 'tenant' } : {})
    }
    if (nextShared && (item.shareScope ?? 'tenant') === 'custom') {
      payload.sharedUserIds = [...(item.sharedUserIds ?? [])]
      payload.sharedRoleIds = [...(item.sharedRoleIds ?? [])]
    }
    await saveScheme(payload)
    modal.msgSuccess(t(nextShared ? 'filterScheme.sharedDone' : 'filterScheme.unsharedDone', { name: item.name }))
    if (context.value?.pageKey === item.pageKey) await refreshShared(item.pageKey)
  } catch {
    // 失败原因由 request 拦截器统一提示；保留原分享状态便于重试
  } finally {
    togglingId.value = ''
  }
}

async function toggleShareScope(item: SavedFilterScheme): Promise<void> {
  if (scopeChangingId.value || anyActionBusy.value || !item.shared || item.shareScope === 'custom') return
  const nextScope: FilterSchemeShareScope = item.shareScope === 'department' ? 'tenant' : 'department'
  scopeChangingId.value = item.id
  try {
    const payload: FilterSchemeSaveForm = {
      id: item.id,
      pageKey: item.pageKey,
      name: item.name,
      query: item.query,
      shared: true,
      shareScope: nextScope
    }
    if (nextScope === 'department' && item.includeSubDepts) {
      payload.includeSubDepts = true
    }
    await saveScheme(payload)
    modal.msgSuccess(
      t(nextScope === 'department' ? 'filterScheme.scopeToDeptDone' : 'filterScheme.scopeToTenantDone', {
        name: item.name
      })
    )
    if (context.value?.pageKey === item.pageKey) await refreshShared(item.pageKey)
  } catch {
    // 失败原因由 request 拦截器统一提示；保留原共享范围便于重试
  } finally {
    scopeChangingId.value = ''
  }
}

async function confirmTransfer(): Promise<void> {
  if (transferring.value) return
  const scheme = transferTargetScheme.value
  if (!scheme) return
  const target = transferForm.targetUserId
  if (target === '' || !Number.isInteger(Number(target)) || Number(target) <= 0) {
    modal.msgWarning(t('filterScheme.transferTargetRequired'))
    return
  }
  transferring.value = true
  try {
    await transferScheme(scheme.id, Number(target))
    modal.msgSuccess(t('filterScheme.transferred', { name: scheme.name, target: formatShareUserById(Number(target)) }))
    transferVisible.value = false
    if (context.value?.pageKey) await refreshShared(context.value.pageKey)
  } catch {
    // 失败原因由 request 拦截器统一提示；保留弹窗便于重选目标或重试
  } finally {
    transferring.value = false
  }
}

function formatShareUserById(userId: number): string {
  const user = shareUserOptions.value.find((item) => item.userId === userId)
  return user ? formatShareUser(user) : String(userId)
}

function confirmDelete(item: SavedFilterScheme): void {
  if (deletingId.value || anyActionBusy.value) return
  deletingId.value = item.id
  modal
    .confirm(t('filterScheme.deleteConfirm', { name: item.name }))
    .then(async () => {
      try {
        await removeScheme(item.id)
        modal.msgSuccess(t('filterScheme.deleted', { name: item.name }))
        if (context.value?.pageKey === item.pageKey) await refreshShared(item.pageKey)
      } catch {
        // 失败原因由 request 拦截器统一提示
      } finally {
        deletingId.value = ''
      }
    })
    .catch(() => {
      deletingId.value = ''
    })
}
</script>

<style scoped lang="scss">
.filter-scheme-trigger {
  position: relative;
  cursor: pointer;
}

.filter-scheme-count {
  position: absolute;
  top: 6px;
  right: 4px;
  min-width: 14px;
  height: 14px;
  padding: 0 3px;
  border-radius: 7px;
  background: var(--el-color-primary);
  color: var(--el-color-white);
  font-size: 10px;
  line-height: 14px;
  text-align: center;
}

.filter-scheme-head {
  padding: 4px 16px 6px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}

.filter-scheme-item-name,
.filter-scheme-manage-name {
  display: inline-block;
  max-width: 220px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.filter-scheme-manage-name {
  max-width: 160px;
}

.filter-scheme-shared-head {
  margin-top: 4px;
  padding-top: 8px;
  border-top: 1px solid var(--el-border-color-lighter);
}

.filter-scheme-scope {
  margin-left: 8px;
  padding: 0 5px;
  border-radius: 7px;
  background: var(--el-fill-color-light);
  color: var(--el-text-color-secondary);
  font-size: 11px;
  line-height: 16px;
}

.filter-scheme-owner {
  margin-left: 8px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}

.filter-scheme-share-hint {
  margin-bottom: 6px;
}

.filter-scheme-tip {
  margin: 0;
  padding-left: 110px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  line-height: 1.6;
}

.filter-scheme-options-state {
  min-height: 18px;
  padding-bottom: 6px;
}

.filter-scheme-editing-name {
  display: inline-block;
  max-width: 100%;
  overflow: hidden;
  color: var(--el-text-color-primary);
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.filter-scheme-manage-main {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.filter-scheme-manage-actions {
  display: flex;
  align-items: center;
  flex-shrink: 0;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 4px;
}

.filter-scheme-shared-badge {
  flex-shrink: 0;
  padding: 0 6px;
  border-radius: 8px;
  background: var(--el-color-success-light-9);
  color: var(--el-color-success);
  font-size: 11px;
  line-height: 18px;
}

.filter-scheme-shared-badge--dept {
  background: var(--el-color-warning-light-9);
  color: var(--el-color-warning);
}

.filter-scheme-shared-badge--custom {
  background: var(--el-color-primary-light-9);
  color: var(--el-color-primary);
}

.filter-scheme-manage-list {
  max-height: 360px;
  margin: 0;
  padding: 0;
  overflow-y: auto;
  list-style: none;
}

.filter-scheme-manage-list li {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 8px 0;
  border-bottom: 1px solid var(--el-border-color-lighter);
}

.filter-scheme-manage-list li:last-child {
  border-bottom: none;
}

.filter-scheme-manage-empty {
  padding: 24px 0;
  color: var(--el-text-color-secondary);
  text-align: center;
}
</style>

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
          <span v-if="pageSchemes.length" class="filter-scheme-count">{{ pageSchemes.length }}</span>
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
        </el-dropdown-menu>
      </template>
    </el-dropdown>
  </el-tooltip>

  <el-dialog
    v-model="saveVisible"
    :title="t('filterScheme.saveTitle')"
    width="min(92%, 460px)"
    append-to-body
    destroy-on-close
    class="filter-scheme-dialog"
  >
    <el-form :model="saveForm" label-width="96px" @submit.prevent="confirmSave">
      <el-form-item :label="t('filterScheme.nameLabel')">
        <el-input
          v-model="saveForm.name"
          :maxlength="30"
          show-word-limit
          :placeholder="t('filterScheme.namePlaceholder')"
          :aria-label="t('filterScheme.nameLabel')"
          @keyup.enter="confirmSave"
        />
      </el-form-item>
      <p class="filter-scheme-tip">{{ t('filterScheme.saveTip') }}</p>
    </el-form>
    <template #footer>
      <el-button @click="saveVisible = false">{{ t('filterScheme.cancel') }}</el-button>
      <el-button type="primary" :loading="saving" @click="confirmSave">{{ t('filterScheme.save') }}</el-button>
    </template>
  </el-dialog>

  <el-dialog
    v-model="manageVisible"
    :title="t('filterScheme.manageTitle')"
    width="min(92%, 520px)"
    append-to-body
    destroy-on-close
    class="filter-scheme-dialog"
  >
    <div v-if="pageSchemes.length === 0" class="filter-scheme-manage-empty">{{ t('filterScheme.empty') }}</div>
    <ul v-else class="filter-scheme-manage-list">
      <li v-for="item in pageSchemes" :key="item.id">
        <span class="filter-scheme-manage-name" :title="item.name">{{ item.name }}</span>
        <el-button
          link
          type="danger"
          :loading="deletingId === item.id"
          :aria-label="t('filterScheme.deleteAria', { name: item.name })"
          @click="confirmDelete(item)"
        >
          {{ t('filterScheme.delete') }}
        </el-button>
      </li>
    </ul>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import modal from '@/plugins/modal'
import { activateDecorativeByKeyboard } from '@/utils/keyboard'
import { useFilterSchemes } from '@/composables/useFilterSchemes'
import type { SavedFilterScheme } from '@/types'

const { t } = useI18n()
const { activeContext, loading, ensureLoaded, listForPage, saveScheme, removeScheme } = useFilterSchemes()

const context = computed(() => activeContext.value)
const pageSchemes = computed(() => listForPage(context.value?.pageKey))

const saveVisible = ref(false)
const manageVisible = ref(false)
const saving = ref(false)
const deletingId = ref('')
const saveForm = reactive({ name: '' })

function handleVisibleChange(visible: boolean): void {
  if (!visible || !context.value) return
  ensureLoaded().catch(() => {
    // 失败提示由 request 拦截器统一给出；菜单保持可再次展开重试
  })
}

watch(
  () => context.value?.pageKey,
  (pageKey) => {
    if (!pageKey) return
    ensureLoaded().catch(() => {})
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

function openSaveDialog(): void {
  if (!context.value?.hasActiveFilters()) return
  saveForm.name = nextDefaultName()
  saveVisible.value = true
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
  }
}

async function confirmSave(): Promise<void> {
  if (saving.value) return
  const ctx = context.value
  if (!ctx) return
  const name = saveForm.name.trim()
  if (!name) {
    modal.msgWarning(t('filterScheme.nameRequired'))
    return
  }
  saving.value = true
  try {
    await saveScheme({ pageKey: ctx.pageKey, name, query: ctx.snapshot() })
    modal.msgSuccess(t('filterScheme.saved', { name }))
    saveVisible.value = false
  } catch {
    // 失败原因由 request 拦截器统一提示；保留弹窗与已填名称便于重试
  } finally {
    saving.value = false
  }
}

function confirmDelete(item: SavedFilterScheme): void {
  if (deletingId.value) return
  modal
    .confirm(t('filterScheme.deleteConfirm', { name: item.name }))
    .then(async () => {
      deletingId.value = item.id
      try {
        await removeScheme(item.id)
        modal.msgSuccess(t('filterScheme.deleted', { name: item.name }))
      } catch {
        // 失败原因由 request 拦截器统一提示
      } finally {
        deletingId.value = ''
      }
    })
    .catch(() => {})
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

.filter-scheme-tip {
  margin: 0;
  padding-left: 96px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  line-height: 1.6;
}

.filter-scheme-manage-list {
  max-height: 320px;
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

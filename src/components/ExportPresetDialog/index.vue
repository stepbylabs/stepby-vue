<template>
  <el-dialog
    v-model="visible"
    :title="t('exportPreset.title')"
    width="min(96%, 1040px)"
    append-to-body
    :close-on-click-modal="false"
    :before-close="handleBeforeClose"
    destroy-on-close
  >
    <el-tabs v-model="activeTab">
      <el-tab-pane :label="t('exportPreset.tabs.templates')" name="templates">
        <div class="mb-3 flex items-center justify-between gap-2">
          <el-button type="primary" icon="Plus" size="small" @click="startCreateTemplate">
            {{ t('exportPreset.createTemplate') }}
          </el-button>
          <span class="text-xs text-[var(--el-text-color-secondary)]">
            {{ t('exportPreset.fieldsHint') }}
          </span>
        </div>
        <el-table v-loading="loading" :data="templates" size="small" border max-height="240">
          <el-table-column :label="t('exportPreset.name')" prop="name" min-width="140" show-overflow-tooltip />
          <el-table-column :label="t('exportPreset.shareColumn')" width="120">
            <template #default="{ row }">
              <el-tag v-if="(row as ExportTemplate).shared" size="small" type="success">
                {{ shareScopeLabel(row as ExportTemplate) }}
              </el-tag>
              <span v-else class="text-xs text-[var(--el-text-color-secondary)]">
                {{ t('exportPreset.sharePrivateTag') }}
              </span>
            </template>
          </el-table-column>
          <el-table-column :label="t('exportPreset.module')" width="120">
            <template #default="{ row }">
              {{ moduleLabel((row as ExportTemplate).module) }}
            </template>
          </el-table-column>
          <el-table-column :label="t('exportPreset.fieldsLabel')" width="120">
            <template #default="{ row }">
              {{
                (row as ExportTemplate).fields?.length
                  ? t('exportPreset.fieldsSummary', { count: (row as ExportTemplate).fields?.length })
                  : t('exportPreset.allFields')
              }}
            </template>
          </el-table-column>
          <el-table-column :label="t('exportPreset.updatedAt')" width="165">
            <template #default="{ row }">
              {{ formatPresetTime((row as ExportTemplate).updatedAt) }}
            </template>
          </el-table-column>
          <el-table-column :label="t('exportPreset.actions')" width="230" fixed="right">
            <template #default="{ row }">
              <el-button
                v-if="canUseExportModule((row as ExportTemplate).module)"
                link
                type="primary"
                :loading="runningTemplateId === (row as ExportTemplate).id"
                @click="handleRunTemplate(row as ExportTemplate)"
              >
                {{
                  runningTemplateId === (row as ExportTemplate).id
                    ? t('exportPreset.running')
                    : t('exportPreset.runTemplate')
                }}
              </el-button>
              <el-button
                v-if="canUseExportModule((row as ExportTemplate).module)"
                link
                type="primary"
                @click="startEditTemplate(row as ExportTemplate)"
              >
                {{ t('exportPreset.edit') }}
              </el-button>
              <el-button link type="danger" @click="handleDelete('template', row as ExportTemplate)">
                {{ t('exportPreset.delete') }}
              </el-button>
            </template>
          </el-table-column>
          <template #empty>
            <div class="py-6 text-center text-sm text-[var(--el-text-color-secondary)]">
              {{ t('exportPreset.emptyTemplates') }}
            </div>
          </template>
        </el-table>

        <Transition name="expand-fade">
          <div
            v-if="templateFormOpen"
            class="mt-3 rounded border border-[var(--el-border-color-lighter)] p-3"
            data-testid="export-template-form"
          >
            <el-form
              ref="templateFormRef"
              :model="templateFormModel"
              :rules="templateRules"
              label-width="120px"
              size="small"
              label-position="left"
            >
              <el-form-item :label="t('exportPreset.name')" prop="templateName" required>
                <el-input
                  v-model="templateName"
                  :maxlength="30"
                  show-word-limit
                  :placeholder="t('exportPreset.namePlaceholder')"
                />
              </el-form-item>
              <el-form-item :label="t('exportPreset.module')" prop="templateModule" required>
                <el-select v-model="templateModule" class="w-[220px]">
                  <el-option v-for="m in allowedExportModules" :key="m" :label="moduleLabel(m)" :value="m" />
                </el-select>
              </el-form-item>
              <el-form-item :label="t('exportPreset.shareLabel')">
                <el-checkbox
                  :model-value="templateShare.shared"
                  :aria-label="t('exportPreset.shareLabel')"
                  @update:model-value="setTemplateShared"
                >
                  {{ t('exportPreset.shareLabel') }}
                </el-checkbox>
              </el-form-item>
              <template v-if="templateShare.shared">
                <el-form-item :label="t('exportPreset.shareScopeLabel')">
                  <el-select
                    v-model="templateShare.shareScope"
                    :aria-label="t('exportPreset.shareScopeLabel')"
                    class="w-[220px]"
                  >
                    <el-option :label="t('exportPreset.shareScopeTenant')" value="tenant" />
                    <el-option :label="t('exportPreset.shareScopeDepartment')" value="department" />
                    <el-option :label="t('exportPreset.shareScopeCustom')" value="custom" />
                  </el-select>
                </el-form-item>
                <el-form-item v-if="templateShare.shareScope === 'department'">
                  <el-checkbox
                    :model-value="templateShare.includeSubDepts"
                    :aria-label="t('exportPreset.shareDeptSubLabel')"
                    @update:model-value="setTemplateIncludeSubDepts"
                  >
                    {{ t('exportPreset.shareDeptSubLabel') }}
                  </el-checkbox>
                </el-form-item>
                <template v-if="templateShare.shareScope === 'custom'">
                  <el-form-item :label="t('exportPreset.shareUsersLabel')">
                    <el-select
                      v-model="templateShare.sharedUserIds"
                      multiple
                      filterable
                      collapse-tags
                      collapse-tags-tooltip
                      :loading="shareOptionsLoading"
                      :placeholder="t('exportPreset.shareUsersPlaceholder')"
                      :aria-label="t('exportPreset.shareUsersLabel')"
                      class="w-full"
                    >
                      <el-option
                        v-for="user in shareUserOptions"
                        :key="user.userId"
                        :label="formatShareUser(user)"
                        :value="user.userId"
                      />
                    </el-select>
                  </el-form-item>
                  <el-form-item :label="t('exportPreset.shareRolesLabel')">
                    <el-select
                      v-model="templateShare.sharedRoleIds"
                      multiple
                      filterable
                      collapse-tags
                      collapse-tags-tooltip
                      :loading="shareOptionsLoading"
                      :placeholder="t('exportPreset.shareRolesPlaceholder')"
                      :aria-label="t('exportPreset.shareRolesLabel')"
                      class="w-full"
                    >
                      <el-option
                        v-for="role in shareRoleOptions"
                        :key="role.roleId"
                        :label="formatShareRole(role)"
                        :value="role.roleId"
                      />
                    </el-select>
                  </el-form-item>
                  <p class="text-xs text-[var(--el-text-color-secondary)]" role="status">
                    <template v-if="shareOptionsLoading">{{ t('exportPreset.shareOptionsLoading') }}</template>
                    <template v-else-if="shareOptionsError">
                      {{ t('exportPreset.shareOptionsFailed') }}
                      <el-button link type="primary" @click="retryShareOptions">
                        {{ t('exportPreset.shareOptionsRetry') }}
                      </el-button>
                    </template>
                    <template
                      v-else-if="shareOptionsLoaded && shareUserOptions.length === 0 && shareRoleOptions.length === 0"
                    >
                      {{ t('exportPreset.shareOptionsEmpty') }}
                    </template>
                  </p>
                </template>
                <p class="text-xs text-[var(--el-text-color-secondary)]">
                  {{ t('exportPreset.shareHint') }}
                </p>
              </template>
              <el-form-item :label="t('exportPreset.fieldsLabel')">
                <div v-if="templateAvailableFields.length" class="w-full">
                  <el-checkbox-group :model-value="templateFields" @update:model-value="setTemplateFields">
                    <el-checkbox v-for="f in templateAvailableFields" :key="f" :value="f" class="w-[150px]">
                      {{ fieldLabel(f) }}
                    </el-checkbox>
                  </el-checkbox-group>
                  <div class="mt-1">
                    <el-button link type="primary" size="small" @click="selectAllTemplateFields">
                      {{ t('exportDialog.selectAll') }}
                    </el-button>
                    <el-button link type="info" size="small" @click="templateFields = []">
                      {{ t('exportDialog.clear') }}
                    </el-button>
                    <span class="ml-2 text-xs text-[var(--el-text-color-secondary)]">
                      {{ t('exportPreset.fieldsHint') }}
                    </span>
                  </div>
                </div>
                <span v-else class="text-xs text-[var(--el-text-color-secondary)]">
                  {{ t('exportPreset.fieldsUnsupported') }}
                </span>
              </el-form-item>
              <el-form-item :label="t('exportPreset.filters')">
                <el-input
                  v-model="templateFiltersText"
                  type="textarea"
                  :rows="3"
                  :placeholder="t('exportPreset.filtersPlaceholder')"
                  @input="templateFiltersError = ''"
                />
                <div v-if="templateFiltersError" class="text-xs text-[var(--el-color-danger)]" role="alert">
                  {{ templateFiltersError }}
                </div>
                <div v-else class="text-xs text-[var(--el-text-color-secondary)]">
                  {{ t('exportPreset.filtersHint') }}
                </div>
              </el-form-item>
              <el-form-item>
                <el-button type="primary" :loading="saving" @click="handleSaveTemplate">
                  {{ saving ? t('exportPreset.saving') : t('exportPreset.save') }}
                </el-button>
                <el-button @click="closeTemplateForm">{{ t('exportPreset.cancel') }}</el-button>
              </el-form-item>
            </el-form>
          </div>
        </Transition>

        <div class="mt-4" data-testid="shared-export-templates">
          <div class="mb-2 flex items-center justify-between gap-2">
            <span class="text-sm font-medium">{{ t('exportPreset.sharedTemplatesSection') }}</span>
            <span class="text-xs text-[var(--el-text-color-secondary)]">
              {{ t('exportPreset.sharedReadonlyHint') }}
            </span>
          </div>
          <el-table v-loading="loading" :data="sharedTemplates" size="small" border max-height="200">
            <el-table-column :label="t('exportPreset.name')" prop="name" min-width="130" show-overflow-tooltip />
            <el-table-column :label="t('exportPreset.owner')" width="110" show-overflow-tooltip>
              <template #default="{ row }">
                {{ (row as ExportTemplate).ownerName || '—' }}
              </template>
            </el-table-column>
            <el-table-column :label="t('exportPreset.module')" width="110">
              <template #default="{ row }">
                {{ moduleLabel((row as ExportTemplate).module) }}
              </template>
            </el-table-column>
            <el-table-column :label="t('exportPreset.shareColumn')" width="120">
              <template #default="{ row }">
                <el-tag v-if="(row as ExportTemplate).shared" size="small" type="success">
                  {{ shareScopeLabel(row as ExportTemplate) }}
                </el-tag>
              </template>
            </el-table-column>
            <el-table-column :label="t('exportPreset.updatedAt')" width="160">
              <template #default="{ row }">
                {{ formatPresetTime((row as ExportTemplate).updatedAt) }}
              </template>
            </el-table-column>
            <el-table-column :label="t('exportPreset.actions')" width="170" fixed="right">
              <template #default="{ row }">
                <el-button
                  v-if="canUseExportModule((row as ExportTemplate).module)"
                  link
                  type="primary"
                  :loading="runningTemplateId === (row as ExportTemplate).id"
                  @click="handleRunTemplate(row as ExportTemplate)"
                >
                  {{
                    runningTemplateId === (row as ExportTemplate).id
                      ? t('exportPreset.running')
                      : t('exportPreset.runTemplate')
                  }}
                </el-button>
                <el-button
                  v-if="canUseExportModule((row as ExportTemplate).module)"
                  link
                  type="primary"
                  @click="copySharedTemplate(row as ExportTemplate)"
                >
                  {{ t('exportPreset.copyToMine') }}
                </el-button>
              </template>
            </el-table-column>
            <template #empty>
              <div class="py-4 text-center text-sm text-[var(--el-text-color-secondary)]">
                {{ t('exportPreset.sharedEmptyTemplates') }}
              </div>
            </template>
          </el-table>
        </div>
      </el-tab-pane>

      <el-tab-pane :label="t('exportPreset.tabs.subscriptions')" name="subscriptions">
        <div class="mb-3 flex items-center justify-between gap-2">
          <el-button type="primary" icon="Plus" size="small" @click="startCreateSubscription">
            {{ t('exportPreset.createSubscription') }}
          </el-button>
          <span class="text-xs text-[var(--el-text-color-secondary)]">
            {{ t('exportPreset.cronHint') }}
          </span>
        </div>
        <el-table v-loading="loading" :data="subscriptions" size="small" border max-height="240">
          <el-table-column :label="t('exportPreset.name')" prop="name" min-width="130" show-overflow-tooltip />
          <el-table-column :label="t('exportPreset.shareColumn')" width="110">
            <template #default="{ row }">
              <el-tag v-if="(row as ExportSubscription).shared" size="small" type="success">
                {{ shareScopeLabel(row as ExportSubscription) }}
              </el-tag>
              <span v-else class="text-xs text-[var(--el-text-color-secondary)]">
                {{ t('exportPreset.sharePrivateTag') }}
              </span>
            </template>
          </el-table-column>
          <el-table-column :label="t('exportPreset.module')" width="110">
            <template #default="{ row }">
              {{ moduleLabel((row as ExportSubscription).module) }}
            </template>
          </el-table-column>
          <el-table-column :label="t('exportPreset.cronLabel')" width="130">
            <template #default="{ row }">
              <code class="text-xs">{{ (row as ExportSubscription).cron }}</code>
            </template>
          </el-table-column>
          <el-table-column :label="t('exportPreset.enabled')" width="80" align="center">
            <template #default="{ row }">
              <el-switch
                :model-value="(row as ExportSubscription).enabled"
                :loading="togglingSubscriptionId === (row as ExportSubscription).id"
                :disabled="!canUseExportModule((row as ExportSubscription).module)"
                :aria-label="t('exportPreset.enabled')"
                @update:model-value="(v: unknown) => handleToggleSubscription(row as ExportSubscription, v === true)"
              />
            </template>
          </el-table-column>
          <el-table-column :label="t('exportPreset.lastRun')" width="190">
            <template #default="{ row }">
              <div class="text-xs">
                {{
                  (row as ExportSubscription).lastRunAt
                    ? formatPresetTime((row as ExportSubscription).lastRunAt)
                    : t('exportPreset.neverRun')
                }}
              </div>
              <div v-if="(row as ExportSubscription).lastStatus" class="mt-0.5">
                <el-tooltip
                  v-if="(row as ExportSubscription).lastError"
                  :content="(row as ExportSubscription).lastError ?? ''"
                  placement="top"
                >
                  <el-tag size="small" type="danger">{{ t('exportPreset.statusFailed') }}</el-tag>
                </el-tooltip>
                <el-tag v-else size="small" type="success">{{ t('exportPreset.statusSubmitted') }}</el-tag>
                <span v-if="(row as ExportSubscription).lastTaskId" class="ml-1">
                  #{{ (row as ExportSubscription).lastTaskId }}
                </span>
              </div>
            </template>
          </el-table-column>
          <el-table-column :label="t('exportPreset.notifyColumn')" width="150">
            <template #default="{ row }">
              <div v-if="(row as ExportSubscription).notifyChannels?.length" class="flex flex-wrap gap-1">
                <el-tag v-for="ch in (row as ExportSubscription).notifyChannels" :key="ch" size="small" type="info">
                  {{ notifyChannelLabel(ch) }}
                </el-tag>
              </div>
              <span v-else class="text-xs text-[var(--el-text-color-secondary)]">
                {{ t('exportPreset.notifyNone') }}
              </span>
              <div v-if="(row as ExportSubscription).lastNotifyStatus" class="mt-0.5">
                <el-tooltip
                  v-if="(row as ExportSubscription).lastNotifyError"
                  :content="(row as ExportSubscription).lastNotifyError ?? ''"
                  placement="top"
                >
                  <el-tag size="small" :type="notifyStatusTag((row as ExportSubscription).lastNotifyStatus ?? '')">
                    {{ notifyStatusLabel((row as ExportSubscription).lastNotifyStatus ?? '') }}
                  </el-tag>
                </el-tooltip>
                <el-tag v-else size="small" :type="notifyStatusTag((row as ExportSubscription).lastNotifyStatus ?? '')">
                  {{ notifyStatusLabel((row as ExportSubscription).lastNotifyStatus ?? '') }}
                  <template v-if="(row as ExportSubscription).lastNotifyTaskId">
                    #{{ (row as ExportSubscription).lastNotifyTaskId }}
                  </template>
                </el-tag>
              </div>
            </template>
          </el-table-column>
          <el-table-column :label="t('exportPreset.actions')" width="230" fixed="right">
            <template #default="{ row }">
              <el-button
                v-if="canUseExportModule((row as ExportSubscription).module)"
                link
                type="primary"
                :loading="runningSubscriptionId === (row as ExportSubscription).id"
                @click="handleRunSubscription(row as ExportSubscription)"
              >
                {{
                  runningSubscriptionId === (row as ExportSubscription).id
                    ? t('exportPreset.running')
                    : t('exportPreset.runSubscription')
                }}
              </el-button>
              <el-button
                v-if="canUseExportModule((row as ExportSubscription).module)"
                link
                type="primary"
                @click="startEditSubscription(row as ExportSubscription)"
              >
                {{ t('exportPreset.edit') }}
              </el-button>
              <el-button link type="danger" @click="handleDelete('subscription', row as ExportSubscription)">
                {{ t('exportPreset.delete') }}
              </el-button>
            </template>
          </el-table-column>
          <template #empty>
            <div class="py-6 text-center text-sm text-[var(--el-text-color-secondary)]">
              {{ t('exportPreset.emptySubscriptions') }}
            </div>
          </template>
        </el-table>

        <Transition name="expand-fade">
          <div
            v-if="subscriptionFormOpen"
            class="mt-3 rounded border border-[var(--el-border-color-lighter)] p-3"
            data-testid="export-subscription-form"
          >
            <el-form
              ref="subscriptionFormRef"
              :model="subscriptionFormModel"
              :rules="subscriptionRules"
              label-width="120px"
              size="small"
              label-position="left"
            >
              <el-form-item :label="t('exportPreset.name')" prop="subscriptionName" required>
                <el-input
                  v-model="subscriptionName"
                  :maxlength="30"
                  show-word-limit
                  :placeholder="t('exportPreset.namePlaceholder')"
                />
              </el-form-item>
              <el-form-item :label="t('exportPreset.module')" prop="subscriptionModule" required>
                <el-select v-model="subscriptionModule" class="w-[220px]">
                  <el-option v-for="m in allowedExportModules" :key="m" :label="moduleLabel(m)" :value="m" />
                </el-select>
              </el-form-item>
              <el-form-item :label="t('exportPreset.shareLabel')">
                <el-checkbox
                  :model-value="subscriptionShare.shared"
                  :aria-label="t('exportPreset.shareLabel')"
                  @update:model-value="setSubscriptionShared"
                >
                  {{ t('exportPreset.shareLabel') }}
                </el-checkbox>
              </el-form-item>
              <template v-if="subscriptionShare.shared">
                <el-form-item :label="t('exportPreset.shareScopeLabel')">
                  <el-select
                    v-model="subscriptionShare.shareScope"
                    :aria-label="t('exportPreset.shareScopeLabel')"
                    class="w-[220px]"
                  >
                    <el-option :label="t('exportPreset.shareScopeTenant')" value="tenant" />
                    <el-option :label="t('exportPreset.shareScopeDepartment')" value="department" />
                    <el-option :label="t('exportPreset.shareScopeCustom')" value="custom" />
                  </el-select>
                </el-form-item>
                <el-form-item v-if="subscriptionShare.shareScope === 'department'">
                  <el-checkbox
                    :model-value="subscriptionShare.includeSubDepts"
                    :aria-label="t('exportPreset.shareDeptSubLabel')"
                    @update:model-value="setSubscriptionIncludeSubDepts"
                  >
                    {{ t('exportPreset.shareDeptSubLabel') }}
                  </el-checkbox>
                </el-form-item>
                <template v-if="subscriptionShare.shareScope === 'custom'">
                  <el-form-item :label="t('exportPreset.shareUsersLabel')">
                    <el-select
                      v-model="subscriptionShare.sharedUserIds"
                      multiple
                      filterable
                      collapse-tags
                      collapse-tags-tooltip
                      :loading="shareOptionsLoading"
                      :placeholder="t('exportPreset.shareUsersPlaceholder')"
                      :aria-label="t('exportPreset.shareUsersLabel')"
                      class="w-full"
                    >
                      <el-option
                        v-for="user in shareUserOptions"
                        :key="user.userId"
                        :label="formatShareUser(user)"
                        :value="user.userId"
                      />
                    </el-select>
                  </el-form-item>
                  <el-form-item :label="t('exportPreset.shareRolesLabel')">
                    <el-select
                      v-model="subscriptionShare.sharedRoleIds"
                      multiple
                      filterable
                      collapse-tags
                      collapse-tags-tooltip
                      :loading="shareOptionsLoading"
                      :placeholder="t('exportPreset.shareRolesPlaceholder')"
                      :aria-label="t('exportPreset.shareRolesLabel')"
                      class="w-full"
                    >
                      <el-option
                        v-for="role in shareRoleOptions"
                        :key="role.roleId"
                        :label="formatShareRole(role)"
                        :value="role.roleId"
                      />
                    </el-select>
                  </el-form-item>
                  <p class="text-xs text-[var(--el-text-color-secondary)]" role="status">
                    <template v-if="shareOptionsLoading">{{ t('exportPreset.shareOptionsLoading') }}</template>
                    <template v-else-if="shareOptionsError">
                      {{ t('exportPreset.shareOptionsFailed') }}
                      <el-button link type="primary" @click="retryShareOptions">
                        {{ t('exportPreset.shareOptionsRetry') }}
                      </el-button>
                    </template>
                    <template
                      v-else-if="shareOptionsLoaded && shareUserOptions.length === 0 && shareRoleOptions.length === 0"
                    >
                      {{ t('exportPreset.shareOptionsEmpty') }}
                    </template>
                  </p>
                </template>
                <p class="text-xs text-[var(--el-text-color-secondary)]">
                  {{ t('exportPreset.shareHint') }}
                </p>
              </template>
              <el-form-item :label="t('exportPreset.fieldsLabel')">
                <div v-if="subscriptionAvailableFields.length" class="w-full">
                  <el-checkbox-group :model-value="subscriptionFields" @update:model-value="setSubscriptionFields">
                    <el-checkbox v-for="f in subscriptionAvailableFields" :key="f" :value="f" class="w-[150px]">
                      {{ fieldLabel(f) }}
                    </el-checkbox>
                  </el-checkbox-group>
                  <div class="mt-1">
                    <el-button link type="primary" size="small" @click="selectAllSubscriptionFields">
                      {{ t('exportDialog.selectAll') }}
                    </el-button>
                    <el-button link type="info" size="small" @click="subscriptionFields = []">
                      {{ t('exportDialog.clear') }}
                    </el-button>
                    <span class="ml-2 text-xs text-[var(--el-text-color-secondary)]">
                      {{ t('exportPreset.fieldsHint') }}
                    </span>
                  </div>
                </div>
                <span v-else class="text-xs text-[var(--el-text-color-secondary)]">
                  {{ t('exportPreset.fieldsUnsupported') }}
                </span>
              </el-form-item>
              <el-form-item :label="t('exportPreset.filters')">
                <el-input
                  v-model="subscriptionFiltersText"
                  type="textarea"
                  :rows="3"
                  :placeholder="t('exportPreset.filtersPlaceholder')"
                  @input="subscriptionFiltersError = ''"
                />
                <div v-if="subscriptionFiltersError" class="text-xs text-[var(--el-color-danger)]" role="alert">
                  {{ subscriptionFiltersError }}
                </div>
                <div v-else class="text-xs text-[var(--el-text-color-secondary)]">
                  {{ t('exportPreset.filtersHint') }}
                </div>
              </el-form-item>
              <el-form-item :label="t('exportPreset.cron')" prop="subscriptionCron" required>
                <el-select
                  v-model="subscriptionCron"
                  filterable
                  allow-create
                  default-first-option
                  class="w-[280px]"
                  :placeholder="t('exportPreset.cronPlaceholder')"
                >
                  <el-option
                    v-for="p in EXPORT_CRON_PRESETS"
                    :key="p.key"
                    :label="`${t(`exportPreset.cronPresets.${p.key}`)}（${p.cron}）`"
                    :value="p.cron"
                  />
                </el-select>
                <div class="text-xs text-[var(--el-text-color-secondary)]">
                  {{ t('exportPreset.cronHint') }}
                </div>
              </el-form-item>
              <el-form-item :label="t('exportPreset.enabled')">
                <el-switch
                  :model-value="subscriptionEnabled"
                  :aria-label="t('exportPreset.enabled')"
                  @update:model-value="setSubscriptionEnabled"
                />
              </el-form-item>
              <el-form-item :label="t('exportPreset.notifyChannels')">
                <div class="w-full">
                  <el-checkbox-group
                    :model-value="subscriptionNotifyChannels"
                    @update:model-value="setSubscriptionNotifyChannels"
                  >
                    <el-checkbox value="site">{{ t('exportPreset.notifySite') }}</el-checkbox>
                    <el-checkbox value="email">{{ t('exportPreset.notifyEmail') }}</el-checkbox>
                  </el-checkbox-group>
                  <div class="text-xs text-[var(--el-text-color-secondary)]">
                    {{ t('exportPreset.notifyHint') }}
                  </div>
                </div>
              </el-form-item>
              <el-form-item>
                <el-button type="primary" :loading="saving" @click="handleSaveSubscription">
                  {{ saving ? t('exportPreset.saving') : t('exportPreset.save') }}
                </el-button>
                <el-button @click="closeSubscriptionForm">{{ t('exportPreset.cancel') }}</el-button>
              </el-form-item>
            </el-form>
          </div>
        </Transition>

        <div class="mt-4" data-testid="shared-export-subscriptions">
          <div class="mb-2 flex items-center justify-between gap-2">
            <span class="text-sm font-medium">{{ t('exportPreset.sharedSubscriptionsSection') }}</span>
            <span class="text-xs text-[var(--el-text-color-secondary)]">
              {{ t('exportPreset.sharedReadonlyHint') }}
            </span>
          </div>
          <el-table v-loading="loading" :data="sharedSubscriptions" size="small" border max-height="200">
            <el-table-column :label="t('exportPreset.name')" prop="name" min-width="130" show-overflow-tooltip />
            <el-table-column :label="t('exportPreset.owner')" width="110" show-overflow-tooltip>
              <template #default="{ row }">
                {{ (row as ExportSubscription).ownerName || '—' }}
              </template>
            </el-table-column>
            <el-table-column :label="t('exportPreset.module')" width="110">
              <template #default="{ row }">
                {{ moduleLabel((row as ExportSubscription).module) }}
              </template>
            </el-table-column>
            <el-table-column :label="t('exportPreset.cronLabel')" width="120">
              <template #default="{ row }">
                <code class="text-xs">{{ (row as ExportSubscription).cron }}</code>
              </template>
            </el-table-column>
            <el-table-column :label="t('exportPreset.shareColumn')" width="120">
              <template #default="{ row }">
                <el-tag v-if="(row as ExportSubscription).shared" size="small" type="success">
                  {{ shareScopeLabel(row as ExportSubscription) }}
                </el-tag>
              </template>
            </el-table-column>
            <el-table-column :label="t('exportPreset.updatedAt')" width="160">
              <template #default="{ row }">
                {{ formatPresetTime((row as ExportSubscription).updatedAt) }}
              </template>
            </el-table-column>
            <el-table-column :label="t('exportPreset.actions')" width="140" fixed="right">
              <template #default="{ row }">
                <el-button
                  v-if="canUseExportModule((row as ExportSubscription).module)"
                  link
                  type="primary"
                  @click="copySharedSubscription(row as ExportSubscription)"
                >
                  {{ t('exportPreset.copyToMine') }}
                </el-button>
              </template>
            </el-table-column>
            <template #empty>
              <div class="py-4 text-center text-sm text-[var(--el-text-color-secondary)]">
                {{ t('exportPreset.sharedEmptySubscriptions') }}
              </div>
            </template>
          </el-table>
        </div>
      </el-tab-pane>
    </el-tabs>
  </el-dialog>
</template>

<script setup lang="ts">
import { reactive, ref } from 'vue'
import type { FormInstance } from 'element-plus'
import modal from '@/plugins/modal'
import { errorHub } from '@/utils/errorHub'
import { checkPermi } from '@/utils/permission'
import { useDialogDirtyGuard } from '@/composables/useDialogDirtyGuard'
import { useRowActionGuard } from '@/composables/useRowActionGuard'
import { submitAsyncExport } from '@/api/system/asyncExport'
import type { AsyncExportModule } from '@/api/system/asyncExport'
import {
  deleteExportSubscription,
  deleteExportTemplate,
  listExportPresetShareOptions,
  listExportSubscriptions,
  listExportTemplates,
  listSharedExportSubscriptions,
  listSharedExportTemplates,
  runExportSubscription,
  saveExportSubscription,
  saveExportTemplate
} from '@/api/system/exportPreset'
import type {
  ExportNotifyChannel,
  ExportPresetShareFields,
  ExportSubscription,
  ExportSubscriptionSaveParams,
  ExportTemplate,
  ExportTemplateSaveParams
} from '@/api/system/exportPreset'
import type {
  FilterSchemeShareOptions,
  FilterSchemeShareRoleOption,
  FilterSchemeShareScope,
  FilterSchemeShareUserOption
} from '@/types'
import {
  EXPORT_CRON_PRESETS,
  EXPORT_PRESET_MODULES,
  exportPresetFields,
  exportPresetModulePermission,
  formatPresetTime,
  nextCopyName,
  parseFiltersText,
  stringifyFilters
} from './exportPresetMeta'

interface Props {
  modelValue: boolean
  /** 新建模板/订阅时的默认模块（任务中心默认 operlog） */
  defaultModule?: AsyncExportModule
  /** 新建时的预填筛选条件 */
  defaultFilters?: Record<string, unknown>
  /** 新建模板时的预填字段（null/未传 = 该模块全部字段） */
  defaultFields?: string[] | null
}

const props = withDefaults(defineProps<Props>(), {
  defaultModule: 'operlog',
  defaultFilters: () => ({})
})

const emit = defineEmits<{
  (e: 'update:modelValue', v: boolean): void
  (e: 'submitted', taskId: number): void
}>()

const { t } = useI18n()

const visible = computed({
  get: () => props.modelValue,
  set: (v: boolean) => emit('update:modelValue', v)
})

interface PresetShareForm {
  shared: boolean
  shareScope: FilterSchemeShareScope
  includeSubDepts: boolean
  sharedUserIds: number[]
  sharedRoleIds: number[]
}

function emptyShareForm(): PresetShareForm {
  return {
    shared: false,
    shareScope: 'tenant',
    includeSubDepts: false,
    sharedUserIds: [],
    sharedRoleIds: []
  }
}

const activeTab = ref<string | number>('templates')
const loading = ref(false)
const saving = ref(false)
const templates = ref<ExportTemplate[]>([])
const subscriptions = ref<ExportSubscription[]>([])
/** b644：同租户其他成员共享给当前用户的只读模板/订阅 */
const sharedTemplates = ref<ExportTemplate[]>([])
const sharedSubscriptions = ref<ExportSubscription[]>([])
const runningTemplateId = ref<string | null>(null)
const runningSubscriptionId = ref<string | null>(null)
const togglingSubscriptionId = ref<string | null>(null)

// b644：共享范围控件状态（与筛选方案共享语义一致，模板与订阅各一份表单状态）
const templateShare = reactive<PresetShareForm>(emptyShareForm())
const subscriptionShare = reactive<PresetShareForm>(emptyShareForm())
const templateOriginalShared = ref(false)
const subscriptionOriginalShared = ref(false)
const shareOptions = ref<FilterSchemeShareOptions>({ users: [], roles: [] })
const shareOptionsLoaded = ref(false)
const shareOptionsLoading = ref(false)
const shareOptionsError = ref(false)
const shareUserOptions = computed<FilterSchemeShareUserOption[]>(() => shareOptions.value.users ?? [])
const shareRoleOptions = computed<FilterSchemeShareRoleOption[]>(() => shareOptions.value.roles ?? [])

const templateFormOpen = ref(false)
const editingTemplateId = ref<string | null>(null)
const templateName = ref('')
const templateModule = ref<AsyncExportModule>(props.defaultModule)
const templateFields = ref<string[]>([])
const templateFiltersText = ref('')
const templateFiltersError = ref('')

const subscriptionFormOpen = ref(false)
const editingSubscriptionId = ref<string | null>(null)
const subscriptionName = ref('')
const subscriptionModule = ref<AsyncExportModule>(props.defaultModule)
const subscriptionFields = ref<string[]>([])
const subscriptionFiltersText = ref('')
const subscriptionFiltersError = ref('')
const subscriptionCron = ref(EXPORT_CRON_PRESETS[1]?.cron ?? '0 0 9 * * *')
const subscriptionEnabled = ref(true)
const subscriptionNotifyChannels = ref<ExportNotifyChannel[]>([])

const templateAvailableFields = computed(() => exportPresetFields(templateModule.value))
const subscriptionAvailableFields = computed(() => exportPresetFields(subscriptionModule.value))

const templateFormRef = ref<FormInstance>()
const subscriptionFormRef = ref<FormInstance>()
const templateFormModel = computed(() => ({
  templateName: templateName.value,
  templateModule: templateModule.value
}))
const subscriptionFormModel = computed(() => ({
  subscriptionName: subscriptionName.value,
  subscriptionModule: subscriptionModule.value,
  subscriptionCron: subscriptionCron.value
}))
const templateRules = {
  templateName: [{ required: true, message: () => t('exportPreset.nameRequired'), trigger: 'blur' }],
  templateModule: [{ required: true, message: () => t('exportPreset.modulePermissionRequired'), trigger: 'change' }]
}
const subscriptionRules = {
  subscriptionName: [{ required: true, message: () => t('exportPreset.nameRequired'), trigger: 'blur' }],
  subscriptionModule: [
    { required: true, message: () => t('exportPreset.modulePermissionRequired'), trigger: 'change' }
  ],
  subscriptionCron: [{ required: true, message: () => t('exportPreset.cronRequired'), trigger: 'change' }]
}

function dialogFormSnapshot() {
  return {
    editingTemplateId: editingTemplateId.value,
    templateFormOpen: templateFormOpen.value,
    templateName: templateName.value,
    templateModule: templateModule.value,
    templateFields: [...templateFields.value],
    templateFiltersText: templateFiltersText.value,
    templateShare: {
      ...templateShare,
      sharedUserIds: [...templateShare.sharedUserIds],
      sharedRoleIds: [...templateShare.sharedRoleIds]
    },
    editingSubscriptionId: editingSubscriptionId.value,
    subscriptionFormOpen: subscriptionFormOpen.value,
    subscriptionName: subscriptionName.value,
    subscriptionModule: subscriptionModule.value,
    subscriptionFields: [...subscriptionFields.value],
    subscriptionFiltersText: subscriptionFiltersText.value,
    subscriptionCron: subscriptionCron.value,
    subscriptionEnabled: subscriptionEnabled.value,
    subscriptionNotifyChannels: [...subscriptionNotifyChannels.value],
    subscriptionShare: {
      ...subscriptionShare,
      sharedUserIds: [...subscriptionShare.sharedUserIds],
      sharedRoleIds: [...subscriptionShare.sharedRoleIds]
    }
  }
}

const { beforeClose: beforeDialogClose, snapshot: snapshotDialogForm } = useDialogDirtyGuard(
  visible,
  dialogFormSnapshot
)

function handleBeforeClose(done: () => void): void {
  void beforeDialogClose(done)
}

const { guarded: guardDelete } = useRowActionGuard<string>()

async function validateTemplateForm(): Promise<boolean> {
  const form = templateFormRef.value
  if (!form?.validate) return true
  return await form.validate().catch(() => false)
}

async function validateSubscriptionForm(): Promise<boolean> {
  const form = subscriptionFormRef.value
  if (!form?.validate) return true
  return await form.validate().catch(() => false)
}

/** b654：当前账号可导出的模块（模块级权限控制，与后端 effective_perm_allows 同口径）。 */
function canUseExportModule(module: AsyncExportModule): boolean {
  const permission = exportPresetModulePermission(module)
  return permission !== '' && checkPermi([permission])
}

const allowedExportModules = computed<AsyncExportModule[]>(() =>
  EXPORT_PRESET_MODULES.filter((m) => canUseExportModule(m))
)

function preferredAllowedModule(preferred: AsyncExportModule): AsyncExportModule | null {
  if (canUseExportModule(preferred)) return preferred
  return allowedExportModules.value[0] ?? null
}

watch(templateModule, (m: AsyncExportModule) => {
  const avail = exportPresetFields(m)
  templateFields.value = templateFields.value.filter((f) => avail.includes(f))
})

watch(subscriptionModule, (m: AsyncExportModule) => {
  const avail = exportPresetFields(m)
  subscriptionFields.value = subscriptionFields.value.filter((f) => avail.includes(f))
})

watch(visible, (v: boolean) => {
  if (v) {
    closeTemplateForm()
    closeSubscriptionForm()
    resetShareOptions()
    activeTab.value = 'templates'
    void loadAll()
  }
})

watch(
  () =>
    [templateShare.shared, templateShare.shareScope, subscriptionShare.shared, subscriptionShare.shareScope] as const,
  ([tplShared, tplScope, subShared, subScope]) => {
    if ((tplShared && tplScope === 'custom') || (subShared && subScope === 'custom')) {
      void loadShareOptions(false)
    }
  }
)

function moduleLabel(module: AsyncExportModule): string {
  return t(`exportPreset.modules.${module}`)
}

function fieldLabel(field: string): string {
  return t(`exportPreset.fields.${field}`)
}

function resetShareOptions() {
  shareOptions.value = { users: [], roles: [] }
  shareOptionsLoaded.value = false
  shareOptionsError.value = false
  shareOptionsLoading.value = false
}

async function loadShareOptions(force: boolean): Promise<void> {
  shareOptionsError.value = false
  if (shareOptionsLoading.value) return
  if (shareOptionsLoaded.value && !force) return
  shareOptionsLoading.value = true
  try {
    const res = await listExportPresetShareOptions()
    shareOptions.value = {
      users: res.data?.users ?? [],
      roles: res.data?.roles ?? []
    }
    shareOptionsLoaded.value = true
  } catch {
    // 失败提示由 request 拦截器统一给出；表单内保留重试入口
    shareOptionsError.value = true
  } finally {
    shareOptionsLoading.value = false
  }
}

function retryShareOptions(): void {
  void loadShareOptions(true)
}

function formatShareUser(user: FilterSchemeShareUserOption): string {
  const nick = (user.nickName ?? '').trim()
  return nick ? `${nick} (${user.userName})` : user.userName
}

function formatShareRole(role: FilterSchemeShareRoleOption): string {
  const key = (role.roleKey ?? '').trim()
  return key ? `${role.roleName} (${key})` : role.roleName
}

function setTemplateShared(value: unknown) {
  templateShare.shared = value === true
}

function setTemplateIncludeSubDepts(value: unknown) {
  templateShare.includeSubDepts = value === true
}

function setSubscriptionShared(value: unknown) {
  subscriptionShare.shared = value === true
}

function setSubscriptionIncludeSubDepts(value: unknown) {
  subscriptionShare.includeSubDepts = value === true
}

function shareScopeLabel(row: ExportPresetShareFields): string {
  if (row.shareScope === 'custom') return t('exportPreset.shareScopeTags.custom')
  if (row.shareScope === 'department') {
    return row.includeSubDepts ? t('exportPreset.shareScopeTags.deptSub') : t('exportPreset.shareScopeTags.dept')
  }
  return t('exportPreset.shareScopeTags.tenant')
}

/** 保存共享设置：私有新建/私有对象未共享时省略字段，保持旧客户端/旧测试的请求体不变。 */
function buildSharePayload(form: PresetShareForm, originalShared: boolean): ExportPresetShareFields | null {
  if (!form.shared) return originalShared ? { shared: false } : {}
  if (form.shareScope === 'department') {
    return { shared: true, shareScope: 'department', includeSubDepts: form.includeSubDepts }
  }
  if (form.shareScope === 'custom') {
    const users = [...new Set(form.sharedUserIds.filter((id) => Number.isInteger(id) && id > 0))]
    const roles = [...new Set(form.sharedRoleIds.filter((id) => Number.isInteger(id) && id > 0))]
    if (users.length === 0 && roles.length === 0) {
      modal.msgWarning(t('exportPreset.shareTargetRequired'))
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

/** 启停订阅等「重存已有对象」场景显式带上共享字段，避免缺省语义下误把共享清掉。 */
function existingSharePayload(row: ExportPresetShareFields): ExportPresetShareFields {
  if (!row.shared) return {}
  return {
    shared: true,
    shareScope: row.shareScope ?? 'tenant',
    includeSubDepts: row.includeSubDepts === true,
    sharedUserIds: [...(row.sharedUserIds ?? [])],
    sharedRoleIds: [...(row.sharedRoleIds ?? [])]
  }
}

async function loadAll() {
  loading.value = true
  try {
    const [tplRes, subRes, sharedTplRes, sharedSubRes] = await Promise.allSettled([
      listExportTemplates(),
      listExportSubscriptions(),
      listSharedExportTemplates(),
      listSharedExportSubscriptions()
    ])
    if (tplRes.status === 'fulfilled') {
      templates.value = tplRes.value.data ?? []
    }
    if (subRes.status === 'fulfilled') {
      subscriptions.value = subRes.value.data ?? []
    }
    if (sharedTplRes.status === 'fulfilled') {
      sharedTemplates.value = sharedTplRes.value.data ?? []
    }
    if (sharedSubRes.status === 'fulfilled') {
      sharedSubscriptions.value = sharedSubRes.value.data ?? []
    }
  } finally {
    loading.value = false
  }
}

async function refreshTemplates() {
  const res = await listExportTemplates()
  templates.value = res.data ?? []
}

async function refreshSubscriptions() {
  const res = await listExportSubscriptions()
  subscriptions.value = res.data ?? []
}

function reportValidation(message: string, setError?: (msg: string) => void) {
  if (setError) setError(message)
  errorHub.report('warning', 'other', message)
}

function filtersErrorMessage(reason: 'invalid_json' | 'not_object'): string {
  return reason === 'invalid_json' ? t('exportPreset.filtersInvalidJson') : t('exportPreset.filtersMustBeObject')
}

function selectAllTemplateFields() {
  templateFields.value = [...templateAvailableFields.value]
}

function selectAllSubscriptionFields() {
  subscriptionFields.value = [...subscriptionAvailableFields.value]
}

// EP checkbox-group 的 updater 是宽类型（string|number|boolean[]），只接受字符串数组
function setTemplateFields(value: unknown) {
  if (Array.isArray(value)) {
    templateFields.value = value.filter((x): x is string => typeof x === 'string')
  }
}

function setSubscriptionFields(value: unknown) {
  if (Array.isArray(value)) {
    subscriptionFields.value = value.filter((x): x is string => typeof x === 'string')
  }
}

function setSubscriptionEnabled(value: unknown) {
  subscriptionEnabled.value = value === true
}

function setSubscriptionNotifyChannels(value: unknown) {
  if (Array.isArray(value)) {
    subscriptionNotifyChannels.value = value.filter((x): x is ExportNotifyChannel => x === 'site' || x === 'email')
  }
}

function notifyChannelLabel(channel: string): string {
  if (channel === 'site') return t('exportPreset.notifySite')
  if (channel === 'email') return t('exportPreset.notifyEmail')
  return channel
}

const NOTIFY_STATUS_KEYS = ['sent', 'partial', 'queued', 'failed', 'skipped'] as const
function notifyStatusLabel(status: string): string {
  return (NOTIFY_STATUS_KEYS as readonly string[]).includes(status)
    ? t(`exportPreset.notifyStatus.${status as (typeof NOTIFY_STATUS_KEYS)[number]}`)
    : status
}

function notifyStatusTag(status: string): 'success' | 'warning' | 'danger' | 'info' {
  if (status === 'sent') return 'success'
  if (status === 'partial' || status === 'queued') return 'warning'
  if (status === 'failed') return 'danger'
  return 'info'
}

function closeTemplateForm() {
  templateFormOpen.value = false
  editingTemplateId.value = null
  templateName.value = ''
  templateFiltersText.value = ''
  templateFiltersError.value = ''
  templateFields.value = []
  templateOriginalShared.value = false
  Object.assign(templateShare, emptyShareForm())
  snapshotDialogForm()
}

function startCreateTemplate() {
  const targetModule = preferredAllowedModule(props.defaultModule)
  if (!targetModule) {
    modal.msgWarning(t('exportPreset.modulePermissionRequired'))
    return
  }
  editingTemplateId.value = null
  templateOriginalShared.value = false
  Object.assign(templateShare, emptyShareForm())
  templateName.value = ''
  templateModule.value = targetModule
  const avail = exportPresetFields(targetModule)
  const preset = props.defaultFields?.filter((f) => avail.includes(f))
  templateFields.value = preset?.length ? [...preset] : [...avail]
  templateFiltersText.value = stringifyFilters(props.defaultFilters)
  templateFiltersError.value = ''
  templateFormOpen.value = true
  snapshotDialogForm()
}

function startEditTemplate(row: ExportTemplate) {
  if (!canUseExportModule(row.module)) {
    modal.msgWarning(t('exportPreset.modulePermissionRequired'))
    return
  }
  editingTemplateId.value = row.id
  templateOriginalShared.value = row.shared === true
  templateShare.shared = row.shared === true
  templateShare.shareScope = row.shareScope ?? 'tenant'
  templateShare.includeSubDepts = row.includeSubDepts === true
  templateShare.sharedUserIds = [...(row.sharedUserIds ?? [])]
  templateShare.sharedRoleIds = [...(row.sharedRoleIds ?? [])]
  templateName.value = row.name
  templateModule.value = row.module
  const avail = exportPresetFields(row.module)
  const saved = row.fields?.filter((f) => avail.includes(f))
  templateFields.value = saved?.length ? [...saved] : [...avail]
  templateFiltersText.value = stringifyFilters(row.filters)
  templateFiltersError.value = ''
  templateFormOpen.value = true
  snapshotDialogForm()
  if (templateShare.shared && templateShare.shareScope === 'custom') {
    void loadShareOptions(true)
  }
}

/** b644：把共享模板复制为我的私有模板（避免直接覆盖/改动分享人的定义）。 */
function copySharedTemplate(row: ExportTemplate) {
  if (!canUseExportModule(row.module)) {
    modal.msgWarning(t('exportPreset.modulePermissionRequired'))
    return
  }
  editingTemplateId.value = null
  templateOriginalShared.value = false
  Object.assign(templateShare, emptyShareForm())
  const sameModuleNames = templates.value.filter((t) => t.module === row.module).map((t) => t.name)
  templateName.value = nextCopyName(row.name, sameModuleNames, t('exportPreset.copySuffix'))
  templateModule.value = row.module
  const avail = exportPresetFields(row.module)
  const saved = row.fields?.filter((f) => avail.includes(f))
  templateFields.value = saved?.length ? [...saved] : [...avail]
  templateFiltersText.value = stringifyFilters(row.filters)
  templateFiltersError.value = ''
  templateFormOpen.value = true
  snapshotDialogForm()
}

function normalizedFields(module: AsyncExportModule, selected: string[]): string[] | null {
  const avail = exportPresetFields(module)
  if (!avail.length) return null
  const cleaned = selected.filter((f) => avail.includes(f))
  // 全选等价于「全部字段」，存 null 避免字段清单扩员后旧模板漏掉新列。
  if (!cleaned.length || cleaned.length === avail.length) return null
  return cleaned
}

async function handleSaveTemplate() {
  if (saving.value) return
  if (!canUseExportModule(templateModule.value)) {
    modal.msgWarning(t('exportPreset.modulePermissionRequired'))
    return
  }
  const name = templateName.value.trim()
  if (!name) {
    reportValidation(t('exportPreset.nameRequired'))
    return
  }
  // b665：占闸必须是异步校验前的第一件事；否则连点会各自通过校验并重复提交
  saving.value = true
  try {
    if (!(await validateTemplateForm())) return
    const parsed = parseFiltersText(templateFiltersText.value)
    if (!parsed.ok) {
      reportValidation(filtersErrorMessage(parsed.reason), (msg) => (templateFiltersError.value = msg))
      return
    }
    const sharePayload = buildSharePayload(templateShare, templateOriginalShared.value)
    if (!sharePayload) return
    const payload: ExportTemplateSaveParams = {
      name,
      module: templateModule.value,
      filters: parsed.value,
      fields: normalizedFields(templateModule.value, templateFields.value),
      ...sharePayload
    }
    if (editingTemplateId.value) payload.id = editingTemplateId.value
    const res = await saveExportTemplate(payload)
    templates.value = res.data ?? []
    closeTemplateForm()
    modal.msgSuccess(t('exportPreset.templateSaved'))
  } catch {
    // 失败提示由请求拦截器统一处理；保留表单与已填内容便于重试
  } finally {
    saving.value = false
  }
}

async function handleDelete(kind: 'template' | 'subscription', row: ExportTemplate | ExportSubscription) {
  const key = `${kind}:${row.id}`
  await guardDelete(
    key,
    () => modal.confirm(t('exportPreset.deleteConfirm', { name: row.name })),
    async () => {
      try {
        if (kind === 'template') {
          const res = await deleteExportTemplate(row.id)
          templates.value = res.data ?? []
          if (editingTemplateId.value === row.id) closeTemplateForm()
        } else {
          const res = await deleteExportSubscription(row.id)
          subscriptions.value = res.data ?? []
          if (editingSubscriptionId.value === row.id) closeSubscriptionForm()
        }
        modal.msgSuccess(t('exportPreset.deleted'))
      } catch {
        // 失败提示由请求拦截器统一处理；保留列表便于重试
      }
    }
  )
}

async function handleRunTemplate(row: ExportTemplate) {
  if (runningTemplateId.value) return
  if (!canUseExportModule(row.module)) {
    modal.msgWarning(t('exportPreset.modulePermissionRequired'))
    return
  }
  runningTemplateId.value = row.id
  try {
    const res = await submitAsyncExport({
      module: row.module,
      filters: row.filters ?? {},
      fields: row.fields ?? undefined
    })
    const taskId = res.data?.taskId
    if (taskId) {
      modal.msgSuccess(t('exportPreset.submitted', { taskId }))
      emit('submitted', taskId)
    } else {
      void refreshTemplates()
    }
  } catch {
    // 失败提示由请求拦截器统一处理；仅复位按钮闸
  } finally {
    runningTemplateId.value = null
  }
}

function closeSubscriptionForm() {
  subscriptionFormOpen.value = false
  editingSubscriptionId.value = null
  subscriptionName.value = ''
  subscriptionFiltersText.value = ''
  subscriptionFiltersError.value = ''
  subscriptionFields.value = []
  subscriptionCron.value = EXPORT_CRON_PRESETS[1]?.cron ?? '0 0 9 * * *'
  subscriptionEnabled.value = true
  subscriptionNotifyChannels.value = []
  subscriptionOriginalShared.value = false
  Object.assign(subscriptionShare, emptyShareForm())
  snapshotDialogForm()
}

function startCreateSubscription() {
  const targetModule = preferredAllowedModule(props.defaultModule)
  if (!targetModule) {
    modal.msgWarning(t('exportPreset.modulePermissionRequired'))
    return
  }
  editingSubscriptionId.value = null
  subscriptionOriginalShared.value = false
  Object.assign(subscriptionShare, emptyShareForm())
  subscriptionName.value = ''
  subscriptionModule.value = targetModule
  const avail = exportPresetFields(targetModule)
  subscriptionFields.value = [...avail]
  subscriptionFiltersText.value = stringifyFilters(props.defaultFilters)
  subscriptionFiltersError.value = ''
  subscriptionCron.value = EXPORT_CRON_PRESETS[1]?.cron ?? '0 0 9 * * *'
  subscriptionEnabled.value = true
  subscriptionNotifyChannels.value = []
  subscriptionFormOpen.value = true
  snapshotDialogForm()
}

function startEditSubscription(row: ExportSubscription) {
  if (!canUseExportModule(row.module)) {
    modal.msgWarning(t('exportPreset.modulePermissionRequired'))
    return
  }
  editingSubscriptionId.value = row.id
  subscriptionOriginalShared.value = row.shared === true
  subscriptionShare.shared = row.shared === true
  subscriptionShare.shareScope = row.shareScope ?? 'tenant'
  subscriptionShare.includeSubDepts = row.includeSubDepts === true
  subscriptionShare.sharedUserIds = [...(row.sharedUserIds ?? [])]
  subscriptionShare.sharedRoleIds = [...(row.sharedRoleIds ?? [])]
  subscriptionName.value = row.name
  subscriptionModule.value = row.module
  const avail = exportPresetFields(row.module)
  const saved = row.fields?.filter((f) => avail.includes(f))
  subscriptionFields.value = saved?.length ? [...saved] : [...avail]
  subscriptionFiltersText.value = stringifyFilters(row.filters)
  subscriptionFiltersError.value = ''
  subscriptionCron.value = row.cron
  subscriptionEnabled.value = row.enabled
  subscriptionNotifyChannels.value = (row.notifyChannels ?? []).filter(
    (c): c is ExportNotifyChannel => c === 'site' || c === 'email'
  )
  subscriptionFormOpen.value = true
  snapshotDialogForm()
  if (subscriptionShare.shared && subscriptionShare.shareScope === 'custom') {
    void loadShareOptions(true)
  }
}

/** b644：把共享订阅复制为我的私有订阅（默认不启用、通知渠道为空，避免无意中重复触发/代发）。 */
function copySharedSubscription(row: ExportSubscription) {
  if (!canUseExportModule(row.module)) {
    modal.msgWarning(t('exportPreset.modulePermissionRequired'))
    return
  }
  editingSubscriptionId.value = null
  subscriptionOriginalShared.value = false
  Object.assign(subscriptionShare, emptyShareForm())
  const sameModuleNames = subscriptions.value.filter((s) => s.module === row.module).map((s) => s.name)
  subscriptionName.value = nextCopyName(row.name, sameModuleNames, t('exportPreset.copySuffix'))
  subscriptionModule.value = row.module
  const avail = exportPresetFields(row.module)
  const saved = row.fields?.filter((f) => avail.includes(f))
  subscriptionFields.value = saved?.length ? [...saved] : [...avail]
  subscriptionFiltersText.value = stringifyFilters(row.filters)
  subscriptionFiltersError.value = ''
  subscriptionCron.value = row.cron
  subscriptionEnabled.value = false
  subscriptionNotifyChannels.value = []
  subscriptionFormOpen.value = true
  snapshotDialogForm()
}

async function handleSaveSubscription() {
  if (saving.value) return
  if (!canUseExportModule(subscriptionModule.value)) {
    modal.msgWarning(t('exportPreset.modulePermissionRequired'))
    return
  }
  const name = subscriptionName.value.trim()
  if (!name) {
    reportValidation(t('exportPreset.nameRequired'))
    return
  }
  const cron = subscriptionCron.value.trim()
  if (!cron) {
    reportValidation(t('exportPreset.cronRequired'))
    return
  }
  // b665：占闸必须是异步校验前的第一件事；否则连点会各自通过校验并重复提交
  saving.value = true
  try {
    if (!(await validateSubscriptionForm())) return
    const parsed = parseFiltersText(subscriptionFiltersText.value)
    if (!parsed.ok) {
      reportValidation(filtersErrorMessage(parsed.reason), (msg) => (subscriptionFiltersError.value = msg))
      return
    }
    const sharePayload = buildSharePayload(subscriptionShare, subscriptionOriginalShared.value)
    if (!sharePayload) return
    const payload: ExportSubscriptionSaveParams = {
      name,
      module: subscriptionModule.value,
      filters: parsed.value,
      fields: normalizedFields(subscriptionModule.value, subscriptionFields.value),
      cron,
      enabled: subscriptionEnabled.value,
      notifyChannels: [...subscriptionNotifyChannels.value],
      ...sharePayload
    }
    if (editingSubscriptionId.value) payload.id = editingSubscriptionId.value
    const res = await saveExportSubscription(payload)
    subscriptions.value = res.data ?? []
    closeSubscriptionForm()
    modal.msgSuccess(t('exportPreset.subscriptionSaved'))
  } catch {
    // 失败提示由请求拦截器统一处理；保留表单与已填内容便于重试
  } finally {
    saving.value = false
  }
}

async function handleToggleSubscription(row: ExportSubscription, enabled: boolean) {
  if (togglingSubscriptionId.value) return
  if (!canUseExportModule(row.module)) {
    modal.msgWarning(t('exportPreset.modulePermissionRequired'))
    return
  }
  togglingSubscriptionId.value = row.id
  try {
    const res = await saveExportSubscription({
      id: row.id,
      name: row.name,
      module: row.module,
      filters: row.filters,
      fields: row.fields,
      cron: row.cron,
      enabled,
      // b643：启停重存必须带上通知渠道，否则会把已配置通知清空（后端缺省虽会保留，显式传更稳）。
      notifyChannels: [...(row.notifyChannels ?? [])],
      // b644：启停重存同样显式保留共享设置，避免误取消共享。
      ...existingSharePayload(row)
    })
    subscriptions.value = res.data ?? []
    modal.msgSuccess(t('exportPreset.subscriptionSaved'))
  } catch {
    // 失败提示由请求拦截器统一处理；仅复位按钮闸
  } finally {
    togglingSubscriptionId.value = null
  }
}

async function handleRunSubscription(row: ExportSubscription) {
  if (runningSubscriptionId.value) return
  if (!canUseExportModule(row.module)) {
    modal.msgWarning(t('exportPreset.modulePermissionRequired'))
    return
  }
  runningSubscriptionId.value = row.id
  try {
    const res = await runExportSubscription(row.id)
    const result = res.data
    if (result?.subscription) {
      subscriptions.value = subscriptions.value.map((s) => (s.id === result.subscription.id ? result.subscription : s))
    } else {
      void refreshSubscriptions()
    }
    if (result?.taskId) {
      modal.msgSuccess(t('exportPreset.submitted', { taskId: result.taskId }))
      emit('submitted', result.taskId)
    }
  } catch {
    // 失败提示由请求拦截器统一处理；仅复位按钮闸
  } finally {
    runningSubscriptionId.value = null
  }
}
</script>

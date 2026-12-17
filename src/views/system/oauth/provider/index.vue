<template>
  <div class="app-container">
    <Transition name="expand-fade">
      <el-form :model="queryParams" ref="queryRef" :inline="true" v-show="showSearch" label-width="80px">
        <el-form-item :label="t('oauth.search.providerName')" prop="providerName">
          <el-input
            v-model.trim="queryParams.providerName"
            :placeholder="t('common.form.inputRequired', { field: t('oauth.search.providerName') })"
            :maxlength="64"
            clearable
            class="w-[200px]"
            @keyup.enter="handleQuery"
          />
        </el-form-item>
        <el-form-item :label="t('oauth.search.providerCode')" prop="providerCode">
          <el-input
            v-model.trim="queryParams.providerCode"
            :placeholder="t('common.form.inputRequired', { field: t('oauth.search.providerCode') })"
            :maxlength="64"
            clearable
            class="w-[200px]"
            @keyup.enter="handleQuery"
          />
        </el-form-item>
        <el-form-item :label="t('oauth.search.enabled')" prop="enabled">
          <el-select
            :aria-label="t('oauth.search.enabled')"
            v-model="queryParams.enabled"
            :placeholder="t('common.form.selectPlaceholder')"
            clearable
            class="w-[140px]"
          >
            <el-option v-for="dict in sys_normal_disable" :key="dict.value" :label="dict.label" :value="dict.value" />
          </el-select>
        </el-form-item>
        <el-form-item>
          <el-button type="primary" icon="Search" @click="handleQuery">{{ t('common.search') }}</el-button>
          <el-button icon="Refresh" @click="resetQuery">{{ t('common.reset') }}</el-button>
        </el-form-item>
      </el-form>
    </Transition>

    <el-row :gutter="10" class="mb8">
      <el-col :span="1.5">
        <el-button type="primary" plain icon="Plus" v-hasPermi="['system:oauth:provider:add']" @click="handleAdd">
          {{ t('oauth.add') }}
        </el-button>
      </el-col>
      <el-col :span="1.5">
        <el-button
          type="success"
          plain
          icon="Edit"
          :disabled="single"
          v-hasPermi="['system:oauth:provider:edit']"
          @click="handleUpdate()"
        >
          {{ t('oauth.edit') }}
        </el-button>
      </el-col>
      <el-col :span="1.5">
        <el-button
          type="danger"
          plain
          icon="Delete"
          :disabled="multiple"
          v-hasPermi="['system:oauth:provider:remove']"
          @click="handleDelete()"
        >
          {{ t('oauth.delete') }}
        </el-button>
      </el-col>
      <right-toolbar v-model:showSearch="showSearch" @queryTable="getList"></right-toolbar>
    </el-row>

    <el-table
      v-loading="loading"
      :data="dataList"
      :row-key="(row: OauthProviderForm) => String(row.providerId)"
      @selection-change="handleSelectionChange"
      @sort-change="handleSortChange"
      :default-sort="sortArrow"
    >
      <el-table-column type="selection" width="55" align="center" />
      <el-table-column
        :label="t('oauth.providerCode')"
        align="center"
        prop="providerCode"
        width="110"
        sortable="custom"
        :sort-orders="['descending', 'ascending']"
      />
      <el-table-column
        :label="t('oauth.providerName')"
        align="center"
        prop="providerName"
        min-width="130"
        show-overflow-tooltip
        sortable="custom"
        :sort-orders="['descending', 'ascending']"
      />
      <el-table-column
        :label="t('oauth.providerType')"
        align="center"
        prop="providerType"
        width="120"
        sortable="custom"
        :sort-orders="['descending', 'ascending']"
      >
        <template #default="scope">
          <el-tag>{{ typeLabel(scope.row.providerType) }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('oauth.clientId')"
        align="center"
        prop="clientId"
        min-width="150"
        show-overflow-tooltip
        sortable="custom"
        :sort-orders="['descending', 'ascending']"
      />
      <el-table-column
        :label="t('oauth.redirectUri')"
        align="center"
        prop="redirectUri"
        min-width="200"
        show-overflow-tooltip
      />
      <!-- 「归属」列消费 showTenantColumn 布场（与 TenantColumn 组件同口径）：
           单机模式（management=false ⇒ false）下隐藏——归属语义绑定租户体系 -->
      <el-table-column v-if="userStore.showTenantColumn" :label="t('oauth.ownership')" align="center" width="90">
        <template #default="scope">
          <!-- b274（V'-1）：行归属哨兵走 constants/identity（行数据与 TenantColumn 同判据，仅共享常量） -->
          <el-tag :type="scope.row.tenantId === PLATFORM_TENANT_ID ? 'warning' : 'primary'" disable-transitions>
            {{ scope.row.tenantId === PLATFORM_TENANT_ID ? t('oauth.ownershipPlatform') : t('oauth.ownershipTenant') }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('oauth.displayOrder')"
        align="center"
        prop="displayOrder"
        width="90"
        sortable="custom"
        :sort-orders="['descending', 'ascending']"
      />
      <el-table-column :label="t('oauth.autoCreateUser')" align="center" prop="autoCreateUser" width="130">
        <template #default="scope">
          <dict-tag :options="yesNo01" :value="scope.row.autoCreateUser" />
        </template>
      </el-table-column>
      <el-table-column
        :label="t('oauth.enabled')"
        align="center"
        prop="enabled"
        width="90"
        v-hasPermi="['system:oauth:provider:toggle']"
        sortable="custom"
        :sort-orders="['descending', 'ascending']"
      >
        <template #default="scope">
          <el-switch
            :aria-label="`${scope.row.providerName} ${t('oauth.enabled')}`"
            :model-value="scope.row.enabled === '1'"
            :disabled="toggleLoadingIds.includes(scope.row.providerId)"
            @change="(val: string | number | boolean) => handleToggle(scope.row as OauthProvider, val)"
          />
        </template>
      </el-table-column>
      <el-table-column
        :label="t('oauth.createTime')"
        align="center"
        prop="createTime"
        width="170"
        sortable="custom"
        :sort-orders="['descending', 'ascending']"
      >
        <template #default="scope">
          <span>{{ parseTime(scope.row.createTime) }}</span>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('oauth.column.operation')"
        align="center"
        width="150"
        class-name="small-padding fixed-width"
      >
        <template #default="scope">
          <el-button
            link
            type="primary"
            icon="Edit"
            v-hasPermi="['system:oauth:provider:edit']"
            @click="handleUpdate(scope.row as OauthProvider)"
          >
            {{ t('oauth.edit') }}
          </el-button>
          <el-button
            link
            type="primary"
            icon="Delete"
            v-hasPermi="['system:oauth:provider:remove']"
            @click="handleDelete(scope.row as OauthProviderForm)"
          >
            {{ t('oauth.delete') }}
          </el-button>
        </template>
      </el-table-column>
      <template #empty>
        <list-empty :load-error="loadError" @retry="retryLoad" />
      </template>
    </el-table>

    <pagination
      v-show="total > 0"
      :total="total"
      v-model:page="queryParams.pageNum"
      v-model:limit="queryParams.pageSize"
      @pagination="getList"
    />

    <!-- 新增 / 编辑提供商 -->
    <el-dialog
      :title="title"
      :before-close="beforeDialogClose"
      v-model="open"
      width="min(94%, 720px)"
      append-to-body
      destroy-on-close
    >
      <el-form ref="formRef" :model="form" :rules="rules" label-width="120px">
        <el-row :gutter="20">
          <el-col :span="12">
            <el-form-item :label="t('oauth.providerName')" prop="providerName">
              <el-input
                v-model.trim="form.providerName"
                :maxlength="64"
                :placeholder="t('common.form.inputPlaceholder')"
                :aria-label="t('oauth.providerName')"
              />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item :label="t('oauth.providerCode')" prop="providerCode">
              <el-input
                v-model.trim="form.providerCode"
                :maxlength="64"
                :disabled="form.providerId !== undefined && form.providerId !== null"
                :placeholder="'github / gitee / wecom / oidc'"
              />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item :label="t('oauth.providerType')" prop="providerType">
              <el-select
                :aria-label="t('oauth.providerType')"
                v-model="form.providerType"
                :placeholder="t('common.form.selectPlaceholder')"
              >
                <el-option v-for="(label, key) in typeOptions" :key="key" :label="label" :value="key" />
              </el-select>
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item :label="t('oauth.clientId')" prop="clientId">
              <el-input
                v-model.trim="form.clientId"
                :maxlength="200"
                :placeholder="t('common.form.inputPlaceholder')"
                :aria-label="t('oauth.clientId')"
              />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item :label="t('oauth.clientSecret')" prop="clientSecret">
              <el-input
                v-model.trim="form.clientSecret"
                type="password"
                show-password
                :maxlength="400"
                :placeholder="isEdit ? t('oauth.tip.secretMasked') : t('common.form.inputPlaceholder')"
              />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item :label="t('oauth.displayOrder')" prop="displayOrder">
              <el-input-number
                v-model="form.displayOrder"
                :min="0"
                :max="999"
                controls-position="right"
                class="w-full"
              />
            </el-form-item>
          </el-col>
          <el-col :span="24">
            <el-form-item :label="t('oauth.authorizeUrl')" prop="authorizeUrl">
              <el-input
                v-model.trim="form.authorizeUrl"
                :maxlength="500"
                :placeholder="t('common.form.inputPlaceholder')"
                :aria-label="t('oauth.authorizeUrl')"
              />
            </el-form-item>
          </el-col>
          <el-col :span="24">
            <el-form-item :label="t('oauth.tokenUrl')" prop="tokenUrl">
              <el-input
                v-model.trim="form.tokenUrl"
                :maxlength="500"
                :placeholder="t('common.form.inputPlaceholder')"
                :aria-label="t('oauth.tokenUrl')"
              />
            </el-form-item>
          </el-col>
          <el-col :span="24">
            <el-form-item :label="t('oauth.userInfoUrl')" prop="userInfoUrl">
              <el-input
                v-model.trim="form.userInfoUrl"
                :maxlength="500"
                :placeholder="t('common.form.inputPlaceholder')"
                :aria-label="t('oauth.userInfoUrl')"
              />
            </el-form-item>
          </el-col>
          <el-col :span="24">
            <el-form-item :label="t('oauth.redirectUri')" prop="redirectUri">
              <el-input
                v-model.trim="form.redirectUri"
                :maxlength="500"
                :placeholder="t('oauth.redirectUriPlaceholder')"
                :aria-label="t('oauth.redirectUriPlaceholder')"
              />
            </el-form-item>
          </el-col>
          <el-col :span="24">
            <el-form-item :label="t('oauth.scope')" prop="scope">
              <el-input
                v-model.trim="form.scope"
                :maxlength="200"
                :placeholder="t('oauth.scopePlaceholder')"
                :aria-label="t('oauth.scopePlaceholder')"
              />
            </el-form-item>
          </el-col>
          <el-col :span="24">
            <el-form-item :label="t('oauth.autoCreateUser')" prop="autoCreateUser">
              <el-radio-group :model-value="form.autoCreateUser" @update:model-value="setAutoCreateUser">
                <el-radio v-for="o in yesNo01" :key="o.value" :value="o.value">{{ o.label }}</el-radio>
              </el-radio-group>
            </el-form-item>
          </el-col>
          <el-col :span="24">
            <el-form-item :label="t('oauth.enabled')" prop="enabled">
              <el-radio-group :model-value="form.enabled" @update:model-value="setEnabled">
                <el-radio v-for="dict in sys_normal_disable" :key="dict.value" :value="dict.value">
                  {{ dict.label }}
                </el-radio>
              </el-radio-group>
              <div class="el-form-item__tip">{{ t('oauth.status.enabledTip') }}</div>
            </el-form-item>
          </el-col>
          <el-col :span="24">
            <el-form-item :label="t('oauth.remark')" prop="remark">
              <el-input
                v-model.trim="form.remark"
                type="textarea"
                :maxlength="500"
                show-word-limit
                :placeholder="t('common.form.inputPlaceholder')"
                :aria-label="t('oauth.remark')"
              />
            </el-form-item>
          </el-col>
        </el-row>
      </el-form>
      <template #footer>
        <div class="dialog-footer">
          <el-button type="primary" :loading="submitLoading" @click="submitForm">{{ t('common.confirm') }}</el-button>
          <el-button @click="cancel">{{ t('common.cancel') }}</el-button>
        </div>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts" name="OauthProvider">
import type { FormInstance } from 'element-plus'
import type { OauthProvider, OauthProviderQueryParams, OauthProviderForm } from '@/types/api/oauth'
import {
  listOauthProviders,
  getOauthProvider,
  addOauthProvider,
  updateOauthProvider,
  delOauthProvider,
  toggleOauthProvider
} from '@/api/oauth'
import { useCrudTable } from '@/composables/useCrudTable'
import { useSortArrow } from '@/composables/useSortArrow'
import { useRowActionGuard } from '@/composables/useRowActionGuard'
import { writeRefField } from '@/utils/epModel'
import { useMobileFilter } from '@/composables/useMobileFilter'
import modal from '@/plugins/modal'
import useUserStore from '@/store/modules/user'
import { PLATFORM_TENANT_ID } from '@/constants/identity'

const { t } = useI18n()
const userStore = useUserStore()
const { sys_normal_disable } = useDict('sys_normal_disable')

// b447: `autoCreateUser` 的值域是 0/1, 但语义是「是/否」而不是「正常/停用」.
//
// 三种候选的取舍:
//   (1) `sys_yes_no` (Y/N) -- 值域不符, `'1'` 不在其中, 正是本缺陷的成因;
//   (2) `sys_normal_disable` (0 正常 / 1 停用) -- 值域对, 但把「自动创建账号」读成
//       「停用」在语义上是错的 (`enabled` 用它是恰当的, 本字段不是);
//   (3) 本页构造 0/1 的是/否 -- 值域与语义都对, 文案取既有 `common.yes` / `common.no`
//       (中英均已存在), 不新增 i18n 键, 不改后端注册表.
// 选 (3). 它是**本页专用**而非通用字典: `0/1 + 是/否` 目前只有这两个 OAuth 开关用,
// 等第三处需要时再提升为内置字典 (届时按 `(dict_type,value)` 判缺失补种子).
const yesNo01 = computed(() => [
  { value: '1', label: t('common.yes'), elTagType: 'primary' },
  { value: '0', label: t('common.no'), elTagType: 'info' }
])
const formRef = useTemplateRef<FormInstance>('formRef')
const queryRef = useTemplateRef<FormInstance>('queryRef')

const typeOptions = computed<Record<string, string>>(() => ({
  github: t('oauth.type.github'),
  gitee: t('oauth.type.gitee'),
  wecom: t('oauth.type.wecom'),
  oidc: t('oauth.type.oidc')
}))

function typeLabel(type: string): string {
  return typeOptions.value[type] || type
}

const data = reactive({
  form: {} as OauthProviderForm,
  queryParams: {
    pageNum: 1,
    pageSize: 10,
    providerName: undefined,
    providerCode: undefined,
    providerType: undefined,
    enabled: undefined,
    orderByColumn: undefined,
    isAsc: undefined
  } as OauthProviderQueryParams
})
const { queryParams, form } = toRefs(data)

// b447：`autoCreateUser` 与 `enabled` 在后端都是 **yn 语义 `'0'`/`'1'`**，不是 `'Y'`/`'N'`。
//
// 真机取证：`sys_oauth_provider` 现有 4 行 `auto_create_user` 全是 `'1'`；
// 实体注释 `'1'=首次登录自动创建本地账号 '0'=仅允许绑定既有账号`，
// 服务层用 `ensure_yn_status`（只放行 `"0"|"1"`，`sys_oauth_service.rs:563`）。
//
// 原实现照抄 `sys_yes_no` 的 `Y`/`N`，导致：
//   ① 列表用 `sys_yes_no` 渲染 `'1'` ⇒ 字典无此档 ⇒ 整列显示裸 `1`；
//   ② 编辑回填 `'1'` 被 `writeRefField` 判为值域外而**静默丢弃**
//      （`utils/epModel.ts:72-80`）⇒ 开关恒空，管理员看不到当前值。
const isYn01 = (v: unknown): v is string => v === '0' || v === '1'
const setAutoCreateUser = writeRefField(form, 'autoCreateUser', isYn01)
const setEnabled = writeRefField(form, 'enabled', isYn01)

const isEdit = ref(false)

// clientSecret 仅在「新增」时必填；「编辑」时后端脱敏返回空串，留空表示不修改
const rules = computed(() => ({
  providerName: [{ required: true, message: t('oauth.tip.nameRequired'), trigger: 'blur' }],
  providerCode: [{ required: true, message: t('oauth.tip.codeRequired'), trigger: 'blur' }],
  providerType: [{ required: true, message: t('oauth.tip.typeRequired'), trigger: 'change' }],
  clientSecret: !isEdit.value ? [{ required: true, message: t('oauth.tip.secretRequired'), trigger: 'blur' }] : [],
  // b376：URL 格式与后端 validate_provider_urls 同口径（http(s) 绝对地址）；
  // async-validator 的 type:'url' 要求带协议前缀，与后端 scheme 判据一致。
  // redirectUri 选填（空 = 后端按请求 host 自动解析），非空时同样校验格式。
  authorizeUrl: [
    { required: true, message: t('common.form.inputRequired', { field: t('oauth.authorizeUrl') }), trigger: 'blur' },
    { type: 'url', message: t('oauth.tip.urlInvalid'), trigger: 'blur' }
  ],
  tokenUrl: [
    { required: true, message: t('common.form.inputRequired', { field: t('oauth.tokenUrl') }), trigger: 'blur' },
    { type: 'url', message: t('oauth.tip.urlInvalid'), trigger: 'blur' }
  ],
  userInfoUrl: [
    { required: true, message: t('common.form.inputRequired', { field: t('oauth.userInfoUrl') }), trigger: 'blur' },
    { type: 'url', message: t('oauth.tip.urlInvalid'), trigger: 'blur' }
  ],
  redirectUri: [{ type: 'url', message: t('oauth.tip.urlInvalid'), trigger: 'blur' }]
}))

// b188：行内开关改用 useRowActionGuard 的按行互斥。旧全局单值 toggleLoading 有三处缺陷：
// ① 当前行在途时 disabled 条件放行自身 ⇒ 同行可连点双投；② 另一行的 finally 无条件清 0 ⇒
// 抹掉本行在途标志；③ 全局值无法表达"多行各自在途"。busy Set 同步占位 + runningIds 响应式
// 禁用当前行，行与行互不影响（与 alert/job 等页同口径）。
const { runningIds: toggleLoadingIds, guarded: guardToggle } = useRowActionGuard<number>()

const {
  dataList,
  open,
  loading,
  submitLoading,
  showSearch,
  single,
  multiple,
  total,
  title,
  getList,
  loadError,
  retryLoad,
  beforeDialogClose,
  cancel,
  handleQuery,
  resetQuery,
  handleSortChange,
  handleSelectionChange,
  handleDelete,
  submitForm,
  handleAdd: _handleAdd,
  handleUpdate: _handleUpdate
} = useCrudTable<OauthProviderForm, OauthProviderQueryParams>({
  listApi: (params) => listOauthProviders(params) as Promise<unknown>,
  getApi: (id) => getOauthProvider(id) as unknown as Promise<{ data: OauthProviderForm }>,
  addApi: addOauthProvider,
  updateApi: updateOauthProvider,
  deleteApi: delOauthProvider,
  idField: 'providerId',
  defaultForm: (): OauthProviderForm => ({
    providerId: undefined,
    providerCode: '',
    providerName: '',
    providerType: 'github',
    clientId: '',
    clientSecret: '',
    authorizeUrl: '',
    tokenUrl: '',
    userInfoUrl: '',
    scope: '',
    redirectUri: '',
    autoCreateUser: '0',
    enabled: '1',
    displayOrder: 0,
    remark: ''
  }),
  titleKey: 'oauth.title',
  deleteTipKey: 'common.confirmDelete',
  supportsSort: true,
  queryParams,
  form,
  formRef,
  queryRef
})

/** 箭头由页面实际下发的排序参数派生 */
const sortArrow = useSortArrow(queryParams)

// G-15a：移动端筛选收纳（<768 默认收起，断点跨越联动；桌面行为不变）
const { isMobile: isMobileFilter } = useMobileFilter(showSearch)
void isMobileFilter

/** 新增：标记为新增模式（clientSecret 必填），打开弹窗 */
function handleAdd(): void {
  isEdit.value = false
  _handleAdd()
}

/** 编辑：标记为编辑模式（clientSecret 可留空），打开弹窗 */
function handleUpdate(row?: OauthProvider): void {
  isEdit.value = true
  _handleUpdate(row)
}

/** 重置由 useCrudTable 统一处理（含排序态） */

/** 启停提供商 */
async function handleToggle(row: OauthProvider, val: string | number | boolean): Promise<void> {
  const enabled = val ? '1' : '0'
  await guardToggle(
    row.providerId,
    () => Promise.resolve(), // 无确认框：直接进动作；busy Set 已在同步段占位挡连点
    async () => {
      // 接口失败：拦截器已提示，行状态保持原值（:model-value 未改），不重复弹。
      // 错误交给 useRowActionGuard 的 onError 默认 DEV 留痕，不在 action 里空 catch 再抛。
      await toggleOauthProvider(row.providerId, enabled)
      row.enabled = enabled
      modal.msgSuccess(t('common.operationSuccess'))
    }
  )
}

getList()
</script>

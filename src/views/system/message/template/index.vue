<template>
  <div class="app-container">
    <Transition name="expand-fade">
      <el-form :model="queryParams" ref="queryRef" :inline="true" v-show="showSearch" label-width="68px">
        <el-form-item :label="t('msg.template.search.templateName')" prop="templateName">
          <el-input
            v-model="queryParams.templateName"
            :aria-label="t('msg.template.search.templateName')"
            :placeholder="t('msg.template.search.phTemplateName')"
            clearable
            class="w-[200px]"
            @keyup.enter="handleQuery"
          />
        </el-form-item>
        <el-form-item :label="t('msg.template.search.templateCode')" prop="templateCode">
          <el-input
            v-model="queryParams.templateCode"
            :aria-label="t('msg.template.search.templateCode')"
            :placeholder="t('msg.template.search.phTemplateCode')"
            clearable
            class="w-[200px]"
            @keyup.enter="handleQuery"
          />
        </el-form-item>
        <el-form-item :label="t('common.column.status')" prop="status">
          <el-select
            :aria-label="t('common.column.status')"
            v-model="queryParams.status"
            :placeholder="t('msg.template.search.phStatus')"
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
        <el-button type="primary" plain icon="Plus" @click="handleAdd" v-hasPermi="['system:msg:template:add']">
          {{ t('common.add') }}
        </el-button>
      </el-col>
      <el-col :span="1.5">
        <el-button
          type="success"
          plain
          icon="Edit"
          :disabled="single"
          @click="handleUpdate"
          v-hasPermi="['system:msg:template:edit']"
        >
          {{ t('common.edit') }}
        </el-button>
      </el-col>
      <el-col :span="1.5">
        <el-button
          type="danger"
          plain
          icon="Delete"
          :disabled="multiple"
          @click="handleDelete"
          v-hasPermi="['system:msg:template:remove']"
        >
          {{ t('common.delete') }}
        </el-button>
      </el-col>
      <right-toolbar v-model:showSearch="showSearch" @queryTable="getList"></right-toolbar>
    </el-row>

    <el-table
      v-loading="loading"
      :data="dataList"
      :row-key="(row: SysMsgTemplate) => String(row.templateId)"
      :default-sort="sortArrow"
      @sort-change="handleSortChange"
      @selection-change="handleSelectionChange"
    >
      <el-table-column type="selection" width="55" align="center" />
      <el-table-column
        :label="t('msg.template.column.templateName')"
        align="center"
        prop="templateName"
        min-width="140"
        show-overflow-tooltip
        sortable="custom"
        :sort-orders="['descending', 'ascending']"
      />
      <el-table-column
        :label="t('msg.template.column.templateCode')"
        align="center"
        prop="templateCode"
        min-width="130"
        show-overflow-tooltip
        sortable="custom"
        :sort-orders="['descending', 'ascending']"
      />
      <el-table-column
        :label="t('msg.template.column.channelCode')"
        align="center"
        prop="channelCode"
        width="110"
        sortable="custom"
        :sort-orders="['descending', 'ascending']"
      >
        <template #default="scope">
          <!-- b447：`channelCode` 是**渠道标识**（用户可自定义，如真机的 `dbg_sms`），
               不是 `channelType` 那个受 `CHANNEL_TYPES` 白名单约束的枚举。
               原实现拿 `channelTypeOptions`（email/sms/site/…）去匹配它：
               任何自定义编码都不在枚举里 ⇒ 由 `DictTag` 的 `showValue` 回落成裸码。
               而本页数据源 `SysMsgTemplateModel` 只有 `channelCode`、**没有** `channelType`
               （`entity/sys_msg_template.rs`），拿不到类型就无法二选一 ⇒ 直接显示标识本身，
               这才是该列的真实语义，也与 `channel/index.vue` 的同名列一致。 -->
          <el-tag v-if="scope.row.channelCode" type="info" effect="plain">{{ scope.row.channelCode }}</el-tag>
          <span v-else>-</span>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('msg.template.column.templateSubject')"
        align="center"
        prop="templateSubject"
        min-width="200"
        show-overflow-tooltip
      />
      <el-table-column
        :label="t('common.column.status')"
        align="center"
        prop="status"
        width="90"
        sortable="custom"
        :sort-orders="['descending', 'ascending']"
      >
        <template #default="scope">
          <dict-tag :options="sys_normal_disable" :value="scope.row.status" />
        </template>
      </el-table-column>
      <el-table-column
        :label="t('common.column.createTime')"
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
        :label="t('common.column.operation')"
        align="center"
        width="150"
        class-name="small-padding fixed-width"
      >
        <template #default="scope">
          <el-button
            link
            type="primary"
            icon="Edit"
            @click="handleUpdate(scope.row)"
            v-hasPermi="['system:msg:template:edit']"
          >
            {{ t('common.edit') }}
          </el-button>
          <el-button
            link
            type="primary"
            icon="Delete"
            @click="handleDelete(scope.row)"
            v-hasPermi="['system:msg:template:remove']"
          >
            {{ t('common.delete') }}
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

    <!-- 添加或修改消息模板对话框 -->
    <el-dialog
      :title="title"
      :before-close="beforeDialogClose"
      v-model="open"
      width="min(92%, 720px)"
      append-to-body
      destroy-on-close
    >
      <el-alert
        v-if="channelLoadError"
        type="warning"
        :closable="false"
        show-icon
        class="mb-2"
        :title="t('msg.template.form.channelLoadFailed')"
      >
        <el-button link type="primary" size="small" @click="retryChannels">
          {{ t('common.retry') }}
        </el-button>
      </el-alert>
      <el-form ref="templateRef" :model="form" :rules="rules" label-width="80px" class="template-form">
        <el-row :gutter="16">
          <el-col :span="12">
            <el-form-item :label="t('msg.template.form.templateName')" prop="templateName">
              <el-input
                v-model.trim="form.templateName"
                :placeholder="t('msg.template.search.phTemplateName')"
                :maxlength="64"
              />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item :label="t('msg.template.form.templateCode')" prop="templateCode">
              <el-input
                v-model.trim="form.templateCode"
                :placeholder="t('msg.template.search.phTemplateCode')"
                :maxlength="64"
              />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item :label="t('msg.template.form.channelCode')" prop="channelCode">
              <!--
                b157：这里原先列的是**渠道类型**（email/sms/site 三个写死的值），而后端
                validate_channel_exists 按 **channel_code** 查渠道 ⇒ 用户新建的渠道（编码由用户
                自定，如 sms_prod）在模板上永远选不到，只能把渠道编码恰好取名成 email/sms/site。
                下拉标签写「渠道编码」却给类型选项，属于界面在撒谎。改成按真实渠道取候选。
              -->
              <el-select
                :aria-label="t('msg.template.form.channelCode')"
                v-model="form.channelCode"
                :placeholder="t('common.form.selectPlaceholder')"
                :loading="channelLoading"
                filterable
                remote
                :remote-method="searchChannelsDebounced"
                class="w-full"
              >
                <el-option
                  v-for="ch in channelList"
                  :key="ch.channelId"
                  :label="`${ch.channelName ?? ''}（${ch.channelCode ?? ''}）`"
                  :value="ch.channelCode ?? ''"
                />
              </el-select>
              <div
                v-if="channelTruncated"
                class="w-full mt-1 text-xs leading-snug text-text-secondary"
                data-test="channel-truncated"
              >
                {{ t('common.optionsTruncated', { count: channelList.length, total: channelTotal }) }}
              </div>
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item :label="t('msg.template.form.status')">
              <el-switch
                :model-value="form.status"
                active-value="0"
                inactive-value="1"
                :active-text="t('msg.template.form.statusNormal')"
                :inactive-text="t('msg.template.form.statusDisabled')"
                @update:model-value="setStatus"
              />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item :label="t('msg.template.form.smsTemplateCode')" prop="smsTemplateCode">
              <el-input
                v-model.trim="form.smsTemplateCode"
                :placeholder="t('msg.template.form.phSmsTemplateCode')"
                :maxlength="64"
                clearable
              />
              <div class="w-full mt-1 text-xs leading-snug text-text-secondary" data-test="sms-template-code-tip">
                {{ t('msg.template.form.smsTemplateCodeTip') }}
              </div>
            </el-form-item>
          </el-col>
        </el-row>
        <el-form-item :label="t('msg.template.form.templateSubject')" prop="templateSubject">
          <el-input
            v-model.trim="form.templateSubject"
            :placeholder="t('msg.template.form.phTemplateSubject')"
            :maxlength="200"
            show-word-limit
          />
        </el-form-item>
        <el-form-item :label="t('msg.template.form.templateContent')" prop="templateContent">
          <el-input
            v-model="form.templateContent"
            type="textarea"
            :rows="6"
            :placeholder="t('msg.template.form.phTemplateContent')"
          />
        </el-form-item>

        <!-- 变量插入与预览 -->
        <el-form-item :label="t('msg.template.var.label')">
          <div class="w-full">
            <div class="mb-2 flex flex-wrap items-center gap-2">
              <span class="text-text-secondary">{{ t('msg.template.var.hint') }}</span>
              <!-- 变量插入 chips：el-tag 渲染成 span，补 role/tabindex/键盘激活三件（可访问名取标签文本） -->
              <el-tag
                v-for="v in varList"
                :key="v"
                class="cursor-pointer"
                effect="plain"
                role="button"
                tabindex="0"
                @click="insertVar(v)"
                @keydown.enter.prevent="insertVar(v)"
                @keydown.space.prevent="insertVar(v)"
              >
                {{ '{' }}{{ '{' }}{{ v }}{{ '}' }}{{ '}' }}
              </el-tag>
            </div>
            <div class="rounded border border-dashed border-text-divider p-2">
              <div class="mb-1 text-xs text-text-secondary">
                {{ t('msg.template.var.previewSubject') }}
              </div>
              <div class="rounded bg-bg-tertiary px-2 py-1 text-sm">{{ previewSubject }}</div>
              <div class="mb-1 mt-2 text-xs text-text-secondary">
                {{ t('msg.template.var.previewContent') }}
              </div>
              <div class="whitespace-pre-wrap rounded bg-bg-tertiary px-2 py-1 text-sm">{{ previewContent }}</div>
            </div>
          </div>
        </el-form-item>

        <el-form-item :label="t('msg.template.form.remark')" prop="remark">
          <el-input
            v-model="form.remark"
            type="textarea"
            :rows="2"
            :placeholder="t('msg.template.form.phRemark')"
            :maxlength="500"
            show-word-limit
          />
        </el-form-item>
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

<script setup lang="ts" name="MsgTemplate">
import type { FormInstance } from 'element-plus'
import { listTemplate, getTemplate, delTemplate, addTemplate, updateTemplate, listChannel } from '@/api/system/msg'
import type { SysMsgChannel, SysMsgTemplate, TemplateQueryParams } from '@/types/api/system/msg'
import { useCrudTable } from '@/composables/useCrudTable'
import { useSortArrow } from '@/composables/useSortArrow'
import { useMobileFilter } from '@/composables/useMobileFilter'
import { useRemoteOptions } from '@/composables/useRemoteOptions'
import { writeRefWithin } from '@/utils/epModel'

const { t } = useI18n()
const templateRefRef = useTemplateRef<FormInstance>('templateRef')
const queryRefRef = useTemplateRef<FormInstance>('queryRef')
const { sys_normal_disable } = useDict('sys_normal_disable')

// 渠道类型 → 标签（列表列用；编码是用户自定的，命中不了类型时 DictTag 回显原值）
// b208：computed 随 locale 重算 label（setup 期静态 t() 快照切语言后不更新）
// b447：删掉本页的 `channelTypeOptions`。它是后端 `CHANNEL_TYPES`
// （`sys_msg_service.rs:59` 五项）的第三份手写副本，且只抄了前三项；
// 而本页数据源根本不含 `channelType`（见上方 `channelCode` 列的说明），
// 留着它就是"一份永远用不上、又必然会漂移的判据"。

// 渠道候选按真实渠道取（上限/截断/失败可见/后发先回四条义务由 useRemoteOptions 提供，b134）
const {
  options: channelList,
  loading: channelLoading,
  loadError: channelLoadError,
  total: channelTotal,
  truncated: channelTruncated,
  search: searchChannels,
  searchDebounced: searchChannelsDebounced,
  retry: retryChannels
} = useRemoteOptions<SysMsgChannel>((keyword, pageNum, pageSize) =>
  listChannel({ pageNum, pageSize, status: '0', channelName: keyword || undefined })
)

// 常用可插入变量
const varList = ['userName', 'nickName', 'email', 'phone', 'code', 'content']

// 变量预览示例值（渲染时替换）。b209：改 computed——t() 在 setup 期求值会是字符串快照，
// 切语言后 AppMain 按 route.path 复用组件不重挂载，预览会停在旧语言；computed 每次重算
// 都跟随 locale（与同仓 alert/report/observability 的选项 label 同一标准写法）。
const sampleVars = computed<Record<string, string>>(() => ({
  userName: t('msg.template.var.sampleName'),
  nickName: t('msg.template.var.sampleName'),
  email: 'user@example.com',
  phone: '13800000000',
  code: '123456',
  content: t('msg.template.var.sampleContent')
}))

/** 将模板文本中的 {{var}} 变量替换为示例值，用于预览 */
function renderPreview(text?: string): string {
  if (!text) return ''
  const vars = sampleVars.value
  return text.replace(/\{\{\s*([^}]+?)\s*\}\}/g, (_m, name: string) => vars[name.trim()] ?? `[${name.trim()}]`)
}

const previewSubject = computed(() => renderPreview(form.value.templateSubject))
const previewContent = computed(() => renderPreview(form.value.templateContent))

const data = reactive({
  form: {} as SysMsgTemplate,
  queryParams: {
    pageNum: 1,
    pageSize: 10,
    templateName: undefined,
    templateCode: undefined,
    status: undefined
  } as TemplateQueryParams,
  rules: {
    templateName: [{ required: true, message: () => t('msg.template.validate.templateNameRequired'), trigger: 'blur' }],
    templateCode: [{ required: true, message: () => t('msg.template.validate.templateCodeRequired'), trigger: 'blur' }],
    templateSubject: [
      { required: true, message: () => t('msg.template.validate.templateSubjectRequired'), trigger: 'blur' }
    ],
    templateContent: [
      { required: true, message: () => t('msg.template.validate.templateContentRequired'), trigger: 'blur' }
    ]
  }
})

const { queryParams, form, rules } = toRefs(data)
const sortArrow = useSortArrow(queryParams)

// EP switch 写回是宽联合，本字段是 '0'/'1'：越界值丢弃
const setStatus = writeRefWithin(form, 'status', ['0', '1'] as const)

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
  handleAdd: crudHandleAdd,
  handleUpdate: crudHandleUpdate,
  submitForm,
  handleDelete
} = useCrudTable<SysMsgTemplate, TemplateQueryParams>({
  listApi: listTemplate,
  getApi: getTemplate,
  addApi: addTemplate,
  updateApi: updateTemplate,
  deleteApi: delTemplate,
  idField: 'templateId',
  defaultForm: () => ({
    templateId: undefined,
    templateName: undefined,
    templateCode: undefined,
    channelCode: 'email',
    templateSubject: undefined,
    templateContent: undefined,
    smsTemplateCode: undefined,
    status: '0',
    remark: undefined
  }),
  titleKey: 'msg.template.title',
  deleteTipKey: 'msg.template.tip.confirmDelete',
  queryParams,
  form,
  formRef: templateRefRef,
  queryRef: queryRefRef,
  supportsSort: true
})

// G-15a：移动端筛选收纳（<768 默认收起，断点跨越联动；桌面行为不变）
const { isMobile: isMobileFilter } = useMobileFilter(showSearch)
void isMobileFilter

/** 打开弹窗前先取渠道候选（取不到时对话框内有告警与重试，不显示成"没有渠道"） */
function handleAdd(): void {
  void searchChannels('')
  crudHandleAdd()
}

function handleUpdate(row?: SysMsgTemplate): void {
  void searchChannels('')
  crudHandleUpdate(row)
}

/** 点击变量标签插入占位到内容末尾 */
function insertVar(v: string) {
  const cur = form.value.templateContent ?? ''
  form.value.templateContent = cur + (cur ? ' ' : '') + `{{${v}}} `
}

getList()
</script>

<style lang="scss" scoped>
.cursor-pointer {
  cursor: pointer;
}
</style>

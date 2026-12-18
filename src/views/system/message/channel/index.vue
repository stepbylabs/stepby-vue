<template>
  <div class="app-container">
    <Transition name="expand-fade">
      <el-form :model="queryParams" ref="queryRef" :inline="true" v-show="showSearch" label-width="68px">
        <el-form-item :label="t('msg.channel.search.channelName')" prop="channelName">
          <el-input
            v-model="queryParams.channelName"
            :aria-label="t('msg.channel.search.channelName')"
            :placeholder="t('msg.channel.search.phChannelName')"
            clearable
            class="w-[200px]"
            @keyup.enter="handleQuery"
          />
        </el-form-item>
        <el-form-item :label="t('common.column.status')" prop="status">
          <el-select
            :aria-label="t('common.column.status')"
            v-model="queryParams.status"
            :placeholder="t('msg.channel.search.phStatus')"
            clearable
            class="w-[200px]"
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
        <el-button type="primary" plain icon="Plus" @click="handleAdd" v-hasPermi="['system:msg:channel:add']">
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
          v-hasPermi="['system:msg:channel:edit']"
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
          v-hasPermi="['system:msg:channel:remove']"
        >
          {{ t('common.delete') }}
        </el-button>
      </el-col>
      <right-toolbar v-model:showSearch="showSearch" @queryTable="getList"></right-toolbar>
    </el-row>

    <el-table
      v-loading="loading"
      :data="dataList"
      :row-key="(row: SysMsgChannel) => String(row.channelId)"
      :default-sort="sortArrow"
      @sort-change="handleSortChange"
      @selection-change="handleSelectionChange"
    >
      <el-table-column type="selection" width="55" align="center" />
      <el-table-column
        :label="t('msg.channel.column.channelName')"
        align="center"
        prop="channelName"
        min-width="140"
        show-overflow-tooltip
        sortable="custom"
        :sort-orders="['descending', 'ascending']"
      />
      <el-table-column
        :label="t('msg.channel.column.channelCode')"
        align="center"
        prop="channelCode"
        width="120"
        sortable="custom"
        :sort-orders="['descending', 'ascending']"
      />
      <el-table-column
        :label="t('msg.channel.column.channelType')"
        align="center"
        prop="channelType"
        width="110"
        sortable="custom"
        :sort-orders="['descending', 'ascending']"
      >
        <template #default="scope">
          <dict-tag :options="channelTypeOptions" :value="scope.row.channelType" />
        </template>
      </el-table-column>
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
        :label="t('msg.channel.column.remark')"
        align="center"
        prop="remark"
        min-width="180"
        show-overflow-tooltip
      />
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
        width="170"
        class-name="small-padding fixed-width"
      >
        <template #default="scope">
          <el-button
            link
            type="primary"
            icon="Promotion"
            @click="handleTest(scope.row)"
            v-hasPermi="['system:msg:channel:test']"
          >
            {{ t('msg.channel.btn.test') }}
          </el-button>
          <el-button
            link
            type="primary"
            icon="Edit"
            @click="handleUpdate(scope.row)"
            v-hasPermi="['system:msg:channel:edit']"
          >
            {{ t('common.edit') }}
          </el-button>
          <el-button
            link
            type="primary"
            icon="Delete"
            @click="handleDelete(scope.row)"
            v-hasPermi="['system:msg:channel:remove']"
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

    <!-- 添加或修改消息渠道对话框 -->
    <el-dialog
      :title="title"
      :before-close="beforeDialogClose"
      v-model="open"
      width="min(90%, 560px)"
      append-to-body
      destroy-on-close
    >
      <el-form ref="channelRef" :model="form" :rules="rules" label-width="80px">
        <el-form-item :label="t('msg.channel.form.channelName')" prop="channelName">
          <el-input
            v-model.trim="form.channelName"
            :placeholder="t('msg.channel.search.phChannelName')"
            :maxlength="64"
          />
        </el-form-item>
        <el-form-item :label="t('msg.channel.form.channelType')" prop="channelType">
          <el-select
            :aria-label="t('msg.channel.form.channelType')"
            v-model="form.channelType"
            :placeholder="t('common.form.selectPlaceholder')"
            @change="onChannelTypeChange"
          >
            <el-option v-for="dict in channelTypeOptions" :key="dict.value" :label="dict.label" :value="dict.value" />
          </el-select>
        </el-form-item>
        <el-form-item :label="t('msg.channel.form.status')">
          <el-switch
            :model-value="form.status"
            active-value="0"
            inactive-value="1"
            :active-text="t('msg.channel.form.statusNormal')"
            :inactive-text="t('msg.channel.form.statusDisabled')"
            @update:model-value="setStatus"
          />
        </el-form-item>
        <el-form-item v-if="form.channelType === 'email'" :label="t('msg.channel.form.configJson')" prop="configJson">
          <div class="w-full">
            <el-input
              v-model="form.configJson"
              type="textarea"
              :rows="5"
              :placeholder="t('msg.channel.form.phConfigJson')"
              :disabled="clearConfig"
              class="font-mono"
            />
            <div class="mt-1 text-xs text-text-secondary">{{ t('msg.channel.form.configSecretTip') }}</div>
          </div>
        </el-form-item>
        <el-form-item v-else :label="t('msg.channel.form.configJson')">
          <div class="w-full">
            <el-input
              v-model="form.configJson"
              type="textarea"
              :rows="5"
              :placeholder="t('msg.channel.form.phConfigGeneric')"
              :disabled="clearConfig"
              class="font-mono"
            />
            <div class="mt-1 text-xs text-text-secondary">{{ t('msg.channel.form.configSecretTip') }}</div>
          </div>
        </el-form-item>
        <!-- 显式清空（后端 `common::clear_fields`）：缺省「留空」= 保持现值（防误擦密钥），
             故「清空」必须显式声明，避免"清空了却没生效"的静默失败 -->
        <el-form-item v-if="form.channelId != null">
          <el-checkbox :model-value="clearConfig" @update:model-value="clearConfig = $event === true">
            {{ t('msg.channel.form.clearConfig') }}
          </el-checkbox>
        </el-form-item>
        <el-form-item :label="t('msg.channel.form.remark')" prop="remark">
          <el-input
            v-model="form.remark"
            type="textarea"
            :rows="2"
            :placeholder="t('msg.channel.form.phRemark')"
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

    <!-- 渠道连通性测试对话框 -->
    <el-dialog
      :title="t('msg.channel.test.title')"
      v-model="testOpen"
      width="min(90%, 480px)"
      append-to-body
      destroy-on-close
    >
      <el-descriptions :column="1" border>
        <el-descriptions-item :label="t('msg.channel.form.channelName')">
          {{ testRow.channelName }}
        </el-descriptions-item>
        <el-descriptions-item :label="t('msg.channel.column.channelCode')">
          {{ testRow.channelCode }}
        </el-descriptions-item>
        <el-descriptions-item :label="t('msg.channel.column.channelType')">
          {{ testRow.channelType }}
        </el-descriptions-item>
      </el-descriptions>
      <div class="mt-3 text-xs text-text-secondary">{{ t('msg.channel.test.tip') }}</div>
      <template #footer>
        <div class="dialog-footer">
          <el-button type="primary" :loading="testLoading" @click="runTest">
            {{ t('msg.channel.test.start') }}
          </el-button>
          <el-button @click="testOpen = false">{{ t('common.cancel') }}</el-button>
        </div>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts" name="MsgChannel">
import type { FormInstance } from 'element-plus'
import { listChannel, getChannel, delChannel, addChannel, updateChannel, testChannel } from '@/api/system/msg'
import type { SysMsgChannel, ChannelQueryParams } from '@/types/api/system/msg'
import { useCrudTable } from '@/composables/useCrudTable'
import { useSortArrow } from '@/composables/useSortArrow'
import { useMobileFilter } from '@/composables/useMobileFilter'
import modal from '@/plugins/modal'
import { writeRefWithin } from '@/utils/epModel'

const { t } = useI18n()
const channelRefRef = useTemplateRef<FormInstance>('channelRef')

/** 显式清空渠道配置（编辑态可选）：对应后端 `clearFields: ['configJson']` */
const clearConfig = ref(false)
const queryRefRef = useTemplateRef<FormInstance>('queryRef')
const { sys_normal_disable } = useDict('sys_normal_disable')

// 渠道类型选项——**唯一一份**（b447）
//
// 值域必须与后端 `CHANNEL_TYPES`（`sys_msg_service.rs:59`）逐项对应：
//   email / sms / site / wecom_robot / dingtalk_robot
// 此前 `message/log` 与 `message/template` 各抄了一份且只抄前三项（现已删）：
// 三份副本必然漂移，而漂移的后果是那两页把 `wecom_robot` 渲染成裸码。
// 本页是**唯一**合法使用点（列的是 `channelType`，不是 `channelCode`）。
//
// b208：computed 让 label 随 locale 重算——setup 期静态数组的 t() 是快照，切语言后
// DictTag/el-option 会停在旧语言（同类见 useTableColumns 的 P2a bindLabels 修复）。
const channelTypeOptions = computed(() => [
  { value: 'email', label: t('msg.channel.type.email') },
  { value: 'sms', label: t('msg.channel.type.sms') },
  { value: 'site', label: t('msg.channel.type.site') },
  { value: 'wecom_robot', label: t('msg.channel.type.wecomRobot') },
  { value: 'dingtalk_robot', label: t('msg.channel.type.dingtalkRobot') }
])

const data = reactive({
  form: {} as SysMsgChannel,
  queryParams: {
    pageNum: 1,
    pageSize: 10,
    channelName: undefined,
    status: undefined
  } as ChannelQueryParams,
  rules: {
    channelName: [{ required: true, message: () => t('msg.channel.validate.channelNameRequired'), trigger: 'blur' }],
    channelType: [{ required: true, message: () => t('msg.channel.validate.channelTypeRequired'), trigger: 'change' }]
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
  handleAdd,
  handleUpdate,
  submitForm,
  handleDelete
} = useCrudTable<SysMsgChannel, ChannelQueryParams>({
  listApi: listChannel,
  getApi: getChannel,
  addApi: addChannel,
  updateApi: updateChannel,
  deleteApi: delChannel,
  idField: 'channelId',
  defaultForm: () => ({
    channelId: undefined,
    channelName: undefined,
    channelCode: 'email',
    channelType: 'email',
    configJson: undefined,
    status: '0',
    remark: undefined
  }),
  titleKey: 'msg.channel.title',
  deleteTipKey: 'msg.channel.tip.confirmDelete',
  queryParams,
  form,
  formRef: channelRefRef,
  queryRef: queryRefRef,
  supportsSort: true,
  beforeSubmit: (payload) => {
    // 显式清空渠道配置：值必须同时置空（后端对「既给值又声明清空」返回 400）
    if (payload.channelId == null || !clearConfig.value) return payload
    const withClear: SysMsgChannel & { clearFields: string[] } = {
      ...payload,
      configJson: undefined,
      clearFields: ['configJson']
    }
    return withClear
  }
})

// G-15a：移动端筛选收纳（<768 默认收起，断点跨越联动；桌面行为不变）
const { isMobile: isMobileFilter } = useMobileFilter(showSearch)
void isMobileFilter

// 每次打开弹窗重置「清空配置」勾选，避免上一轮的选择残留导致误清
watch(open, (visible: boolean) => {
  if (visible) clearConfig.value = false
})

/** 渠道类型变化时同步渠道编码 */
function onChannelTypeChange() {
  form.value.channelCode = form.value.channelType
}

// ----- 渠道连通性测试 -----
const testOpen = ref(false)
const testLoading = ref(false)
const testRow = ref<SysMsgChannel>({})

/** 打开测试弹窗 */
function handleTest(row: SysMsgChannel) {
  testRow.value = row
  testOpen.value = true
}

/** 执行连通性测试 */
function runTest() {
  // 连通性测试会真实投递邮件/短信：必须先同步占闸，连点不得重复出站。
  if (!testRow.value.channelId || testLoading.value) return
  testLoading.value = true
  testChannel(testRow.value.channelId)
    .then(() => {
      modal.msgSuccess(t('msg.channel.testSuccess'))
      testOpen.value = false
    })
    .catch(() => {
      // 测试失败（如 mail_disabled 400）：全局拦截器已弹具体错误，
      // 保持对话框打开让用户修正配置——吞 rejection 防 ErrorBoundary 整页崩溃
      // （批三十九：r44 dataset 同族缺陷，console Unhandled Rejection 实证）
    })
    .finally(() => {
      testLoading.value = false
    })
}

getList()
</script>

<style lang="scss" scoped>
.font-mono :deep(textarea),
.font-mono :deep(.el-textarea__inner) {
  font-family: 'JetBrains Mono', 'Fira Code', Consolas, monospace;
}
</style>

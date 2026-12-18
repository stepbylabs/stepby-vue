<template>
  <div class="app-container">
    <Transition name="expand-fade">
      <el-form ref="queryRef" :model="queryParams" :inline="true" v-show="showSearch">
        <el-form-item :label="t('recording.searchName')" prop="name">
          <el-input
            v-model="queryParams.name"
            :placeholder="t('recording.phName')"
            clearable
            class="w-[200px]"
            :aria-label="t('recording.phName')"
            @keyup.enter="handleQuery"
          />
        </el-form-item>
        <el-form-item :label="t('recording.status')" prop="status">
          <el-select
            v-model="queryParams.status"
            :placeholder="t('recording.phStatus')"
            clearable
            class="w-[160px]"
            :aria-label="t('recording.status')"
          >
            <el-option :label="t('recording.statusDraft')" value="draft" />
            <el-option :label="t('recording.statusReady')" value="ready" />
            <el-option :label="t('recording.statusArchived')" value="archived" />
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
        <el-button type="primary" plain icon="Plus" @click="handleAdd" v-hasPermi="['tool:recording:add']">
          {{ t('common.add') }}
        </el-button>
      </el-col>
      <el-col :span="1.5">
        <el-button
          type="danger"
          plain
          icon="Delete"
          :disabled="multiple"
          @click="handleDelete()"
          v-hasPermi="['tool:recording:remove']"
        >
          {{ t('common.delete') }}
        </el-button>
      </el-col>
      <el-col :span="1.5">
        <el-button type="warning" plain icon="Upload" @click="openImport" v-hasPermi="['tool:recording:add']">
          {{ t('recording.importScript') }}
        </el-button>
      </el-col>
      <el-col :span="1.5">
        <!-- 快捷任务：把录制固化成可跨界面调用的命令（个人数据，无需 RBAC 按钮权限） -->
        <el-button type="success" plain icon="MagicStick" @click="commandManagerOpen = true">
          {{ t('recordingCommand.manage') }}
        </el-button>
      </el-col>
      <right-toolbar v-model:showSearch="showSearch" @queryTable="getList" />
    </el-row>

    <!-- 表格区域声明为「快捷任务右键区」：在行/空白右键可弹出已配置命令（按本页路由 scope 过滤） -->
    <div data-recording-command-zone>
      <el-table
        v-loading="loading"
        :data="dataList"
        :default-sort="sortArrow"
        @sort-change="handleSortChange"
        @selection-change="handleSelectionChange"
      >
        <el-table-column type="selection" width="50" align="center" />
        <el-table-column
          :label="t('recording.name')"
          prop="name"
          :show-overflow-tooltip="true"
          min-width="180"
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        />
        <el-table-column
          :label="t('recording.stepCount')"
          prop="stepCount"
          width="90"
          align="center"
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        >
          <template #default="scope">
            <el-tag type="info" size="small">{{ scope.row.stepCount }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column
          :label="t('recording.source')"
          prop="source"
          width="100"
          align="center"
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        >
          <template #default="scope">{{ sourceLabel(scope.row.source) }}</template>
        </el-table-column>
        <el-table-column
          :label="t('recording.status')"
          prop="status"
          width="100"
          align="center"
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        >
          <template #default="scope">
            <el-tag :type="statusTagType(scope.row.status)" size="small">{{ statusLabel(scope.row.status) }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column
          :label="t('recording.lastRun')"
          prop="lastRunTime"
          width="150"
          align="center"
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        >
          <template #default="scope">
            <!-- b171：结论旁挂出最近回放时间（接口本来就有 lastRunTime，此前没接线）——
               "上次是什么时候跑的"不点开抽屉也答得上来。
               b458：`:content` 必须走 `parseTime` —— 后端发的是 `…T…Z` 的 UTC 串
               （`common/datetime.rs::serialize_opt`），裸绑定会让 tooltip 里显示
               `2026-12-03T06:42:06.289686Z`：既不可读、又比本地时区少 8 小时。
               同一张表的 createTime 列早就走了 parseTime，只有这条 tooltip 漏网
               （b339/b341 的守卫只扫 `<el-table-column prop>` 与 `{{ }}` 插值，
               **`:content` 这类绑定属性是第三层盲区**）。 -->
            <el-tooltip
              v-if="scope.row.lastRunStatus"
              :disabled="!scope.row.lastRunTime"
              :content="scope.row.lastRunTime ? (parseTime(scope.row.lastRunTime) ?? '') : ''"
              placement="top"
            >
              <el-tag :type="runTagType(scope.row.lastRunStatus)" size="small">
                {{ runLabel(scope.row.lastRunStatus) }}
              </el-tag>
            </el-tooltip>
            <span v-else class="text-text-placeholder">{{ t('recording.neverRun') }}</span>
          </template>
        </el-table-column>
        <el-table-column :label="t('recording.owner')" prop="ownerName" width="120" :show-overflow-tooltip="true" />
        <el-table-column
          :label="t('recording.createTime')"
          prop="createTime"
          width="160"
          align="center"
          sortable="custom"
          :sort-orders="['descending', 'ascending']"
        >
          <template #default="scope">
            <span>{{ parseTime(scope.row.createTime) }}</span>
          </template>
        </el-table-column>
        <el-table-column :label="t('common.column.operation')" width="220" align="center" fixed="right">
          <template #default="scope">
            <el-tooltip :content="t('recording.detail')" placement="top">
              <el-button
                link
                type="primary"
                icon="View"
                :aria-label="t('recording.detail')"
                @click="openDetail(scope.row as OpRecording)"
                v-hasPermi="['tool:recording:query']"
              />
            </el-tooltip>
            <el-tooltip :content="t('recording.replay')" placement="top">
              <el-button
                link
                type="success"
                icon="VideoPlay"
                :aria-label="t('recording.replay')"
                @click="openReplay(scope.row as OpRecording)"
                v-hasPermi="['tool:recording:replay']"
              />
            </el-tooltip>
            <el-dropdown
              class="ml-1"
              @command="(cmd: string) => handleExport(scope.row as OpRecording, cmd)"
              v-hasPermi="['tool:recording:export']"
            >
              <el-button link type="primary" icon="Download" :aria-label="t('recording.export')" />
              <template #dropdown>
                <el-dropdown-menu>
                  <el-dropdown-item command="curl">{{ t('recording.exportCurl') }}</el-dropdown-item>
                  <el-dropdown-item command="http">{{ t('recording.exportHttp') }}</el-dropdown-item>
                  <el-dropdown-item command="json">{{ t('recording.exportJson') }}</el-dropdown-item>
                </el-dropdown-menu>
              </template>
            </el-dropdown>
            <el-tooltip :content="t('recording.edit')" placement="top">
              <el-button
                link
                type="primary"
                icon="Edit"
                class="ml-1"
                :aria-label="t('recording.edit')"
                @click="handleUpdate(scope.row as OpRecording)"
                v-hasPermi="['tool:recording:edit']"
              />
            </el-tooltip>
            <el-tooltip :content="t('common.delete')" placement="top">
              <el-button
                link
                type="danger"
                icon="Delete"
                class="ml-1"
                :aria-label="t('common.delete')"
                @click="handleDelete(scope.row as OpRecording)"
                v-hasPermi="['tool:recording:remove']"
              />
            </el-tooltip>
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
    </div>

    <!-- 快捷任务管理（复用组件） -->
    <RecordingCommandManager v-model="commandManagerOpen" />

    <!-- 新建 / 编辑录制 -->
    <el-dialog
      :title="title"
      v-model="open"
      :before-close="beforeDialogClose"
      width="min(92%, 620px)"
      append-to-body
      destroy-on-close
    >
      <el-form ref="recordingRef" :model="form" :rules="rules" label-width="110px">
        <el-form-item :label="t('recording.name')" prop="name">
          <el-input
            v-model="form.name"
            :maxlength="120"
            show-word-limit
            :placeholder="t('recording.phName')"
            :aria-label="t('recording.name')"
          />
        </el-form-item>
        <el-form-item :label="t('recording.description')" prop="description">
          <el-input
            v-model="form.description"
            type="textarea"
            :rows="3"
            :maxlength="500"
            show-word-limit
            :placeholder="t('recording.phDescription')"
            :aria-label="t('recording.description')"
          />
        </el-form-item>
        <el-form-item v-if="form.recordingId" :label="t('recording.status')" prop="status">
          <el-radio-group :model-value="form.status" @update:model-value="setStatus">
            <el-radio-button value="draft">{{ t('recording.statusDraft') }}</el-radio-button>
            <el-radio-button value="ready">{{ t('recording.statusReady') }}</el-radio-button>
            <el-radio-button value="archived">{{ t('recording.statusArchived') }}</el-radio-button>
          </el-radio-group>
        </el-form-item>
      </el-form>
      <template #footer>
        <div class="dialog-footer">
          <el-button type="primary" :loading="submitLoading" @click="submitForm">
            {{ t('common.confirm') }}
          </el-button>
          <el-button @click="cancel">{{ t('common.cancel') }}</el-button>
        </div>
      </template>
    </el-dialog>

    <!-- 录制详情：抬头 + 步骤 -->
    <el-drawer
      v-model="detailOpen"
      :title="t('recording.detailTitle')"
      size="min(92%, 900px)"
      append-to-body
      destroy-on-close
    >
      <div v-loading="detailLoading">
        <!-- 取数失败必须自己成一条可见出口（㉗）：抽屉此前只有 v-if="detail" 一支，
             失败时既没有提示也点不到重试，用户只能关掉再开一次。
             两种失败各有其话：旧数据还在屏上 ⇒ 说"刷新失败、显示的是上次加载的数据"；
             从来没有读到过 ⇒ 说"加载失败"（㊷①：不得用同一句话盖两种状态）。 -->
        <el-alert
          v-if="detailError"
          type="error"
          :title="detail ? t('common.staleDataHint') : t('recording.detailLoadFailed')"
          :closable="false"
          show-icon
          class="mb-3"
          data-test="recording-detail-load-error"
        >
          <template #default>
            <el-button link type="primary" @click="reloadDetail">{{ t('common.retry') }}</el-button>
          </template>
        </el-alert>
        <template v-if="detail">
          <el-descriptions :column="2" border size="small" class="mb-3">
            <el-descriptions-item :label="t('recording.name')">{{ detail.name }}</el-descriptions-item>
            <el-descriptions-item :label="t('recording.stepCount')">
              {{ detail.steps.length }}
            </el-descriptions-item>
            <el-descriptions-item :label="t('recording.description')" :span="2">
              {{ detail.description || '—' }}
            </el-descriptions-item>
            <el-descriptions-item :label="t('recording.owner')">
              {{ detail.ownerName || '—' }}
            </el-descriptions-item>
            <el-descriptions-item :label="t('recording.lastRun')">
              {{ detail.lastRunStatus ? runLabel(detail.lastRunStatus) : t('recording.neverRun') }}
            </el-descriptions-item>
          </el-descriptions>

          <div class="mb-2 flex items-center justify-between">
            <span class="font-medium">{{ t('recording.steps') }}</span>
            <span class="flex gap-2">
              <!-- b171：「边操作边录制」入口。开关开着且正是本条 ⇒ 变"停止采集"；
                   归档态禁用（后端会 fail-loud 拒收新步骤，界面就不该让它点得响） -->
              <el-tooltip
                :disabled="!(detail && detail.status === 'archived')"
                :content="t('recording.captureArchivedTip')"
                placement="top"
              >
                <el-button
                  size="small"
                  :type="captureArmedHere ? 'warning' : 'primary'"
                  plain
                  :icon="captureArmedHere ? 'SwitchButton' : 'VideoCamera'"
                  :disabled="!!detail && detail.status === 'archived'"
                  :data-test="captureArmedHere ? 'recording-capture-stop' : 'recording-capture-start'"
                  @click="handleToggleCapture"
                  v-hasPermi="['tool:recording:record']"
                >
                  {{ captureArmedHere ? t('recording.captureStop') : t('recording.captureStart') }}
                </el-button>
              </el-tooltip>
              <!-- b171：补上「添加一步」——appendStep 此前只有 API 面（e2e 专用入口），
                   界面上只能改/删/清，想手补一步只能绕外部脚本 -->
              <el-button
                size="small"
                type="primary"
                plain
                icon="Plus"
                :data-test="'recording-step-add'"
                @click="openStepAdd"
                v-hasPermi="['tool:recording:edit']"
              >
                {{ t('recording.stepAdd') }}
              </el-button>
              <el-button size="small" icon="Refresh" @click="reloadDetail" :aria-label="t('common.refresh')">
                {{ t('common.refresh') }}
              </el-button>
              <el-button
                size="small"
                type="danger"
                plain
                icon="Delete"
                :disabled="!detail.steps.length"
                @click="handleClearSteps"
                v-hasPermi="['tool:recording:edit']"
              >
                {{ t('recording.clearSteps') }}
              </el-button>
            </span>
          </div>

          <el-table :data="detail.steps" size="small" border>
            <el-table-column :label="t('recording.stepSeq')" prop="seq" width="60" align="center" />
            <el-table-column :label="t('recording.stepMethod')" prop="method" width="90" align="center" />
            <el-table-column
              :label="t('recording.stepPath')"
              prop="path"
              min-width="200"
              :show-overflow-tooltip="true"
            />
            <el-table-column :label="t('recording.stepBody')" min-width="220">
              <template #default="scope">
                <!-- b171：截断体挂全文 tooltip——120 字截断只该影响"列表里看多长"，
                     不该让人点开编辑对话框才能看全文 -->
                <el-tooltip
                  :disabled="!scope.row.body"
                  :content="scope.row.body || ''"
                  placement="top"
                  :show-after="300"
                >
                  <span class="font-mono text-xs break-all">
                    {{ scope.row.body ? truncate(scope.row.body, 120) : '—' }}
                  </span>
                </el-tooltip>
              </template>
            </el-table-column>
            <el-table-column :label="t('recording.stepExpect')" width="90" align="center">
              <template #default="scope">{{ scope.row.expectStatus ?? '—' }}</template>
            </el-table-column>
            <el-table-column v-if="canEdit" :label="t('common.column.operation')" width="110" align="center">
              <template #default="scope">
                <el-button
                  link
                  type="primary"
                  icon="Edit"
                  :aria-label="t('recording.stepEdit')"
                  @click="openStepEdit(scope.row as OpRecordingStep)"
                />
                <el-button
                  link
                  type="danger"
                  icon="Delete"
                  :aria-label="t('common.delete')"
                  @click="handleDeleteStep(scope.row as { stepId: number })"
                />
              </template>
            </el-table-column>
            <template #empty>
              <div class="py-6 text-center text-text-secondary">{{ t('recording.noSteps') }}</div>
            </template>
          </el-table>

          <div class="mt-4">
            <div class="mb-2 font-medium">{{ t('recording.runs') }}</div>
            <el-table :data="runs" size="small" border>
              <el-table-column :label="t('recording.runId')" prop="runId" width="80" align="center" />
              <el-table-column :label="t('recording.runStatus')" width="110" align="center">
                <template #default="scope">
                  <el-tag :type="runTagType(scope.row.status)" size="small">
                    {{ runLabel(scope.row.status) }}
                  </el-tag>
                </template>
              </el-table-column>
              <el-table-column :label="t('recording.runStat')" width="160" align="center">
                <template #default="scope">
                  {{ scope.row.succeeded }} / {{ scope.row.failed }} / {{ scope.row.skipped }}
                </template>
              </el-table-column>
              <el-table-column :label="t('recording.operator')" prop="operator" width="120" />
              <el-table-column :label="t('recording.runStarted')" prop="startedAt" width="170">
                <template #default="scope">
                  <span>{{ parseTime(scope.row.startedAt) }}</span>
                </template>
              </el-table-column>
              <el-table-column :label="t('common.column.operation')" width="90" align="center">
                <template #default="scope">
                  <el-button link type="primary" @click="openRun(scope.row as OpReplayRun)">
                    {{ t('recording.runView') }}
                  </el-button>
                </template>
              </el-table-column>
              <template #empty>
                <div class="py-4 text-center text-text-secondary">{{ t('recording.noRuns') }}</div>
              </template>
            </el-table>
          </div>
        </template>
      </div>
    </el-drawer>

    <!-- 回放 -->
    <el-dialog
      v-model="replayOpen"
      :title="t('recording.replayTitle')"
      width="min(92%, 760px)"
      append-to-body
      destroy-on-close
      :before-close="beforeReplayClose"
      @closed="resetReplay"
    >
      <el-form label-width="130px">
        <el-form-item :label="t('recording.replayStopOnError')">
          <el-switch
            :model-value="replayForm.stopOnError"
            :aria-label="t('recording.replayStopOnError')"
            @update:model-value="setReplayStopOnError"
          />
          <span class="ml-2 text-xs text-text-secondary">{{ t('recording.replayStopOnErrorTip') }}</span>
        </el-form-item>
        <el-form-item :label="t('recording.replayMaxSteps')">
          <el-input-number
            :model-value="replayForm.maxSteps"
            :min="1"
            :max="200"
            controls-position="right"
            @update:model-value="replayForm.maxSteps = $event ?? 50"
          />
        </el-form-item>
        <el-form-item :label="t('recording.replayVars')">
          <el-input
            v-model="replayForm.varsText"
            type="textarea"
            :rows="4"
            placeholder='{"deptId":"12"}'
            :aria-label="t('recording.replayVars')"
          />
          <div class="mt-1 text-xs text-text-secondary">{{ t('recording.replayVarsTip') }}</div>
        </el-form-item>
        <el-form-item :label="t('recording.replayDryRun')">
          <el-switch
            :model-value="replayForm.dryRun"
            :aria-label="t('recording.replayDryRun')"
            @update:model-value="setReplayDryRun"
          />
          <span class="ml-2 text-xs text-text-secondary">{{ t('recording.replayDryRunTip') }}</span>
        </el-form-item>
      </el-form>

      <el-alert v-if="replayError" type="error" :closable="false" :title="replayError" class="mb-3" />

      <div v-if="preview.length" class="mb-3">
        <div class="mb-1 font-medium">{{ t('recording.replayPreview') }}</div>
        <el-table :data="preview" size="small" border max-height="320">
          <el-table-column :label="t('recording.stepSeq')" prop="seq" width="60" align="center" />
          <el-table-column :label="t('recording.stepMethod')" prop="method" width="90" align="center" />
          <el-table-column :label="t('recording.previewUrl')" prop="url" min-width="260" show-overflow-tooltip />
          <el-table-column :label="t('recording.previewProblem')" min-width="180">
            <template #default="scope">
              <span :class="scope.row.problem ? 'text-red-500' : 'text-green-600'">
                {{ scope.row.problem || t('recording.previewOk') }}
              </span>
            </template>
          </el-table-column>
        </el-table>
      </div>

      <div v-if="runDetail" class="mb-3">
        <div class="mb-1 flex items-center justify-between">
          <span class="font-medium">
            {{ t('recording.runDetail') }} #{{ runDetail.runId }}
            <el-tag :type="runTagType(runDetail.status)" size="small" class="ml-1">
              {{ runLabel(runDetail.status) }}
            </el-tag>
          </span>
          <span class="text-xs text-text-secondary">
            {{ runDetail.succeeded }} / {{ runDetail.failed }} / {{ runDetail.skipped }}
          </span>
        </div>
        <!-- 明细读不出来 ≠ 跑了 0 步：两种事实两种界面（㊷①）。
             计数（成功/失败/跳过）来自运行行本身，仍照常显示；只有步骤清单换成失败条。 -->
        <el-alert
          v-if="runDetail.stepsUnreadable"
          type="error"
          :closable="false"
          show-icon
          class="mb-2"
          :title="t('recording.stepsUnreadable')"
        />
        <el-table v-else :data="runDetail.steps" size="small" border max-height="360">
          <el-table-column :label="t('recording.stepSeq')" prop="seq" width="60" align="center" />
          <el-table-column :label="t('recording.stepMethod')" prop="method" width="90" align="center" />
          <el-table-column :label="t('recording.stepPath')" prop="path" min-width="180" show-overflow-tooltip />
          <el-table-column :label="t('recording.runCode')" prop="status" width="80" align="center" />
          <el-table-column :label="t('recording.runElapsed')" width="90" align="center">
            <template #default="scope">{{ scope.row.durationMs }}{{ t('common.unitMs') }}</template>
          </el-table-column>
          <el-table-column :label="t('recording.runOutcome')" min-width="200">
            <template #default="scope">
              <span :class="scope.row.ok ? 'text-green-600' : 'text-red-500'">
                {{
                  scope.row.skipped
                    ? t('recording.runSkipped')
                    : scope.row.ok
                      ? t('recording.previewOk')
                      : scope.row.error
                }}
              </span>
            </template>
          </el-table-column>
        </el-table>
      </div>

      <template #footer>
        <div class="dialog-footer">
          <!-- b171：查看历史运行时收起"开始回放/预检"——那个按钮语义是对 replayRecordingId
               重新发起回放，从运行记录点进来的人并不想再跑一遍；两种意图两种界面 -->
          <el-button v-if="!viewingHistoryRun" type="primary" :loading="replayLoading" @click="submitReplay">
            {{ replayForm.dryRun ? t('recording.replayPreviewBtn') : t('recording.replayStart') }}
          </el-button>
          <el-button @click="cancelReplay">{{ t('common.close') }}</el-button>
        </div>
      </template>
    </el-dialog>

    <el-dialog
      v-model="importOpen"
      :title="t('recording.importScript')"
      width="min(90%, 680px)"
      append-to-body
      :before-close="beforeImportClose"
    >
      <el-alert type="info" :closable="false" class="mb-3" :title="t('recording.importTip')" />
      <div class="mb-2 flex flex-wrap items-center gap-2">
        <el-button size="small" icon="FolderOpened" @click="pickImportFile">
          {{ t('recording.importPickFile') }}
        </el-button>
        <input
          ref="importFileRef"
          type="file"
          accept=".json,application/json"
          class="hidden"
          @change="onImportFilePicked"
        />
        <span class="text-xs text-text-secondary">{{ t('recording.importFileTip') }}</span>
      </div>
      <el-input
        v-model="importText"
        type="textarea"
        :rows="12"
        :aria-label="t('recording.importScript')"
        placeholder='{"name":"…","steps":[{"method":"POST","path":"/system/dept","body":"{}"}]}'
      />
      <el-alert v-if="importError" type="error" :closable="false" :title="importError" class="mt-3" />
      <template #footer>
        <div class="dialog-footer">
          <el-button type="primary" :loading="importSaving" @click="submitImport">
            {{ t('recording.importSubmit') }}
          </el-button>
          <el-button @click="cancelImport">{{ t('common.cancel') }}</el-button>
        </div>
      </template>
    </el-dialog>

    <el-dialog
      v-model="stepEditOpen"
      :title="editingStepId ? t('recording.stepEdit') : t('recording.stepAddTitle')"
      width="min(90%, 620px)"
      append-to-body
      :before-close="beforeStepEditClose"
    >
      <el-form :model="stepEditForm" label-width="120px">
        <el-form-item :label="t('recording.stepMethod')">
          <el-select v-model="stepEditForm.method" :aria-label="t('recording.stepMethod')">
            <el-option v-for="m in HTTP_METHODS" :key="m" :label="m" :value="m" />
          </el-select>
        </el-form-item>
        <el-form-item :label="t('recording.stepPath')">
          <el-input v-model="stepEditForm.path" :aria-label="t('recording.stepPath')" />
          <div class="mt-1 text-xs text-text-secondary">{{ t('recording.stepPathTip') }}</div>
        </el-form-item>
        <el-form-item :label="t('recording.stepQuery')">
          <el-input
            v-model="stepEditForm.queryString"
            :aria-label="t('recording.stepQuery')"
            placeholder="pageNum=1&pageSize=10"
          />
        </el-form-item>
        <el-form-item :label="t('recording.stepBody')">
          <el-input v-model="stepEditForm.body" type="textarea" :rows="4" :aria-label="t('recording.stepBody')" />
        </el-form-item>
        <el-form-item :label="t('recording.stepExpect')">
          <el-input-number
            v-model="stepEditForm.expectStatus"
            :min="100"
            :max="599"
            :value-on-clear="undefined"
            controls-position="right"
            :aria-label="t('recording.stepExpect')"
          />
          <span class="ml-2 text-xs text-text-secondary">{{ t('recording.stepExpectTip') }}</span>
        </el-form-item>
        <el-form-item :label="t('recording.stepExtract')">
          <el-input
            v-model="stepEditForm.extractJson"
            :aria-label="t('recording.stepExtract')"
            placeholder='{"deptId":"data.deptId"}'
          />
          <div class="mt-1 text-xs text-text-secondary">{{ t('recording.stepExtractTip') }}</div>
        </el-form-item>
        <el-form-item :label="t('recording.stepNote')">
          <el-input v-model="stepEditForm.note" maxlength="200" :aria-label="t('recording.stepNote')" />
        </el-form-item>
      </el-form>
      <el-alert v-if="stepEditError" type="error" :closable="false" :title="stepEditError" />
      <template #footer>
        <div class="dialog-footer">
          <el-button type="primary" :loading="stepEditSaving" @click="submitStepEdit">
            {{ t('common.confirm') }}
          </el-button>
          <el-button @click="cancelStepEdit">{{ t('common.cancel') }}</el-button>
        </div>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, toRefs, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { useCrudTable } from '@/composables/useCrudTable'
import { useSortArrow } from '@/composables/useSortArrow'
import { createLatestGuard } from '@/composables/latestRequest'
import { useDialogDirtyGuard } from '@/composables/useDialogDirtyGuard'
import { writeReactiveField, writeRefField } from '@/utils/epModel'
import { slugifyFilename } from '@/utils/slugFilename'
import { readUrlQueryScalar } from '@/utils/queryUrl'
import { toPositiveInt } from '@/utils/validate'
import { useRowActionGuard } from '@/composables/useRowActionGuard'
import { useMobileFilter } from '@/composables/useMobileFilter'
import { checkPermi } from '@/utils/permission'
import { armCapture, captureState, disarmCapture, isCaptureArmed } from '@/utils/opRecordingCapture'
import {
  addRecording,
  appendStep,
  clearSteps,
  delRecording,
  delStep,
  exportScript,
  getRecording,
  getRun,
  importRecording,
  listRecording,
  listRuns,
  replayRecording,
  updateRecording,
  updateStep
} from '@/api/tool/recording'
import type {
  ImportPayload,
  OpRecording,
  OpRecordingDetail,
  OpRecordingQuery,
  OpRecordingStep,
  OpReplayRun,
  OpReplayRunDetail,
  OpStepPreview
} from '@/api/tool/recording'
import RecordingCommandManager from '@/components/RecordingCommandManager/index.vue'

const { t } = useI18n()
/** 快捷任务管理对话框开关（个人数据，无按钮权限门控） */
const commandManagerOpen = ref(false)
const queryRef = ref()
const recordingRef = ref()

const data = reactive({
  form: {} as OpRecording,
  queryParams: {
    pageNum: 1,
    pageSize: 10,
    name: undefined,
    status: undefined
  } as OpRecordingQuery,
  rules: {
    name: [{ required: true, message: () => t('recording.nameRequired'), trigger: 'blur' }]
  }
})
const { queryParams, form, rules } = toRefs(data)
const sortArrow = useSortArrow(queryParams)

// EP 控件写回是宽联合，本页字段是窄值域：越界值丢弃
const setStatus = writeRefField(form, 'status', (v): v is string => v === 'draft' || v === 'ready' || v === 'archived')

const {
  dataList,
  open,
  loading,
  submitLoading,
  showSearch,
  ids,
  single,
  multiple,
  total,
  title,
  loadError,
  retryLoad,
  getList,
  beforeDialogClose,
  cancel,
  reset,
  handleQuery,
  resetQuery,
  handleSortChange,
  handleSelectionChange,
  handleAdd: baseAdd,
  handleUpdate: baseUpdate,
  submitForm
} = useCrudTable<OpRecording, OpRecordingQuery>({
  listApi: listRecording,
  getApi: getRecording,
  addApi: addRecording,
  updateApi: updateRecording,
  deleteApi: delRecording,
  idField: 'recordingId',
  defaultForm: () => ({
    recordingId: 0,
    name: '',
    description: '',
    source: 'ui',
    status: 'ready',
    stepCount: 0
  }),
  titleKey: 'recording.title',
  deleteTipKey: 'recording.confirmDelete',
  queryParams,
  form,
  formRef: recordingRef,
  queryRef,
  supportsSort: true
})

const canEdit = computed(() => checkPermi(['tool:recording:edit']))

// 移动端筛选收纳（MOBILE-UX-GUIDELINES §六）：本页有筛选控制点（名称 + 状态），
// 375 宽度下不收纳会把首屏全部让给筛选表单，一行数据都看不到。
const { isMobile: isMobileFilter } = useMobileFilter(showSearch)
void isMobileFilter

/** 是否有选中未处理（`single` 语义由组合子维护，这里保留可读别名） */
void single

// ==================== 展示映射（状态/来源/结论）====================

function statusLabel(v: string): string {
  if (v === 'draft') return t('recording.statusDraft')
  if (v === 'archived') return t('recording.statusArchived')
  return t('recording.statusReady')
}
function statusTagType(v: string): 'info' | 'success' | 'warning' {
  if (v === 'draft') return 'info'
  if (v === 'archived') return 'warning'
  return 'success'
}
function sourceLabel(v: string): string {
  if (v === 'api') return t('recording.sourceApi')
  if (v === 'import') return t('recording.sourceImport')
  return t('recording.sourceUi')
}
function runLabel(v: string): string {
  if (v === 'running') return t('recording.runRunning')
  if (v === 'success') return t('recording.runSuccess')
  if (v === 'partial') return t('recording.runPartial')
  return t('recording.runFailed')
}
function runTagType(v: string): 'success' | 'danger' | 'warning' | 'info' {
  if (v === 'success') return 'success'
  if (v === 'partial') return 'warning'
  if (v === 'running') return 'info'
  return 'danger'
}
function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}…` : text
}

// ==================== 新建 / 编辑 ====================

function handleAdd(): void {
  reset()
  baseAdd()
}

function handleUpdate(row: OpRecording): void {
  baseUpdate(row)
}

// ==================== 删除 ====================

/**
 * 本页三个破坏性动作（删除录制 / 清空步骤 / 删除单步）的**同步**互斥闸（b152 F5）。
 *
 * 三条原先都是"确认框弹出之后才发请求、期间没有任何标志"——连点会弹两个框，各自确认
 * 就是两次删除：第二次服务端回 4xx，用户在一件已经做成功的事情后面看到一条错误。
 * 键取**本次动作的目标集合**（同一次连点的键相同 ⇒ 被挡；不同行不互相阻塞）。
 */
const { guarded: guardDestructive } = useRowActionGuard<string>((key, e) => {
  // 提示由请求拦截器统一给出；这里只留可归因的 DEV 日志，列表必须继续可操作
  if (import.meta.env.DEV) console.error('[recording] action failed:', key, e)
})

function handleDelete(row?: OpRecording): void {
  const selectedIds = new Set(ids.value.map(String))
  const targets: OpRecording[] = row
    ? [row]
    : dataList.value.filter((r: OpRecording) => selectedIds.has(String(r.recordingId)))
  if (!targets.length) return
  const names = targets.map((r: OpRecording) => r.name).join(t('common.listSeparator'))
  const key = `recording:${targets
    .map((r: OpRecording) => r.recordingId)
    .sort((a, b) => a - b)
    .join(',')}`
  void guardDestructive(
    key,
    () =>
      ElMessageBox.confirm(t('recording.confirmDelete', { names }), t('common.warning'), {
        type: 'warning',
        confirmButtonText: t('common.confirm'),
        cancelButtonText: t('common.cancel')
      }),
    async () => {
      await delRecording(targets.map((r) => r.recordingId))
      // 被删的若正是抽屉里那条，必须关掉抽屉——否则用户还在看一条已不存在的数据
      if (detail.value && targets.some((r: OpRecording) => r.recordingId === detail.value!.recordingId)) {
        detailOpen.value = false
      }
      // b171：被删的若正是采集中的那条，就地停录——不等下一次业务请求吃 404 再自动摘除
      // （那条 404 会连用户的真实操作一起打断；本页删除时提前知道结果）
      const armedId = captureState().recordingId
      if (armedId !== null && targets.some((r: OpRecording) => r.recordingId === armedId)) {
        disarmCapture('manual')
      }
      getList()
    }
  )
}

// ==================== 详情抽屉 ====================

const detailOpen = ref(false)
const detailLoading = ref(false)
/**
 * 详情取数失败：与"这条录制没有步骤"是两种界面（前言 ㉗）。
 * 原先只有 `v-if="detail"` 一支，取数失败时抽屉要么停在上**一条**录制的快照上
 * （换身份没丢快照），要么一片空白 —— 用户看不出"没加载出来"和"真的没内容"。
 */
const detailError = ref(false)
const detail = ref<OpRecordingDetail | null>(null)
const runs = ref<OpReplayRun[]>([])
const detailRecordingId = ref<number | null>(null)
/** 先打开 A 再打开 B 时，A 的后发响应不得写进 B 的抽屉（b119 的同一条竞态） */
const detailGuard = createLatestGuard()

/** 换一个查询身份：先丢快照、再让在飞请求作废，最后才取数 */
function resetDetailSnapshot(): void {
  detail.value = null
  runs.value = []
  detailError.value = false
  detailGuard.invalidate()
}

async function openDetail(row: OpRecording): Promise<void> {
  detailRecordingId.value = row.recordingId
  resetDetailSnapshot()
  detailOpen.value = true
  await reloadDetail()
}

async function reloadDetail(): Promise<void> {
  if (!detailRecordingId.value) return
  const ticket = detailGuard.begin()
  detailLoading.value = true
  try {
    const [detailRes, runsRes] = await Promise.all([
      getRecording(detailRecordingId.value),
      listRuns(detailRecordingId.value, 20)
    ])
    if (!detailGuard.isCurrent(ticket)) return
    detail.value = detailRes?.data ?? null
    runs.value = runsRes?.data ?? []
    // 200 但载荷为空同样算"没读到"：抽屉不得用空白冒充"这条录制没有详情"
    detailError.value = detail.value === null
  } catch (e) {
    // 拒绝必须在这里落地成可见结局：`openDetail` 是点击处理器，逸出的拒绝会
    // 被全局 errorHandler / ErrorBoundary 接管并把整页换成交底（b90 ④）
    if (!detailGuard.isCurrent(ticket)) return
    // 「失败且屏上已有本条录制的旧数据」与「失败且从未读到过」是两种界面（㉗/㊷）：
    // 前者保留行并说明这是上一次成功加载的数据，后者才是失败占位。
    // 换身份时 `resetDetailSnapshot()` 已把 `detail` 清空，所以这里不会把
    // **另一条录制**的步骤说成本条的旧数据。
    if (!detail.value) runs.value = []
    detailError.value = true
    if (import.meta.env.DEV) console.error('[recording] reloadDetail:', e)
  } finally {
    if (detailGuard.isCurrent(ticket)) detailLoading.value = false
  }
}

function handleClearSteps(): void {
  const rid = detailRecordingId.value
  if (rid === null) return
  void guardDestructive(
    `clear-steps:${rid}`,
    () => ElMessageBox.confirm(t('recording.clearStepsConfirm'), t('common.warning'), { type: 'warning' }),
    async () => {
      await clearSteps(rid)
      ElMessage.success(t('common.success'))
      reloadDetail()
      getList()
    }
  )
}

function handleDeleteStep(step: { stepId: number }): void {
  const rid = detailRecordingId.value
  if (rid === null) return
  void guardDestructive(
    `delete-step:${step.stepId}`,
    () => ElMessageBox.confirm(t('recording.deleteStepConfirm'), t('common.warning'), { type: 'warning' }),
    async () => {
      await delStep(rid, step.stepId)
      ElMessage.success(t('common.success'))
      reloadDetail()
      getList()
    }
  )
}

// ==================== 边操作边录制（b171） ====================

/**
 * 采集开关的开/停/切换。三条路径各有其话：
 * - 正在录本条 → 停（成功话术）；
 * - 在录别的一条 → 先确认再切换（切走的那条就此停录，不算事故）；
 * - 空闲 → 直接开。
 * 归档态按钮已禁用（模板层），这里不再重复判。
 */
const captureArmedHere = computed(
  () => isCaptureArmed() && !!detail.value && captureState().recordingId === detail.value.recordingId
)

function handleToggleCapture(): void {
  const current = detail.value
  if (!current) return
  const armedId = captureState().recordingId
  if (armedId === current.recordingId) {
    disarmCapture('manual')
    ElMessage.success(t('recording.captureStopped'))
    return
  }
  if (armedId !== null) {
    ElMessageBox.confirm(
      t('recording.captureSwitchConfirm', {
        current: captureState().recordingName,
        target: current.name
      }),
      t('common.warning'),
      { type: 'warning', confirmButtonText: t('common.confirm'), cancelButtonText: t('common.cancel') }
    )
      .then(() => {
        disarmCapture('manual')
        startCapture(current)
      })
      .catch(() => null)
    return
  }
  startCapture(current)
}

function startCapture(target: OpRecordingDetail): void {
  // baseStepCount 取**服务端详情**的步数（steps.length 与抬头 stepCount 同源同事务），
  // 停录后的"本次新增几步"以这个基准算，不许前端自己数
  armCapture(target.recordingId, target.name, target.steps.length)
  ElMessage.success(t('recording.captureStarted', { name: target.name }))
}

// 任何地方发生的停录（含响应侧自动摘除）都要让抽屉与列表回到真实步数。
// 只对"正是当前抽屉这条"的停录刷新，别条的落点不惊动本屏。
watch(
  () => captureState().lastDisarm,
  (stop) => {
    if (!stop) return
    if (detailRecordingId.value === stop.recordingId) {
      reloadDetail()
      getList()
    }
  }
)

// ==================== 步骤就地编辑 ====================

/** 与后端 `normalize_step` 的方法白名单一致（不一致会让界面能选、服务端必拒） */
const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']

const stepEditOpen = ref(false)
const stepEditSaving = ref(false)
const stepEditError = ref('')
const editingStepId = ref<number | null>(null)
const stepEditForm = reactive({
  method: 'POST',
  path: '',
  queryString: '',
  body: '',
  expectStatus: undefined as number | undefined,
  extractJson: '',
  note: ''
})

// 手改了六七个字段再按 Esc ⇒ 静默丢输入；走同一条脏值守卫（三条关闭通道汇一处）。
const {
  beforeClose: beforeStepEditClose,
  cancel: cancelStepEdit,
  markSaved: markStepEditClean
} = useDialogDirtyGuard(stepEditOpen, () => ({
  method: stepEditForm.method,
  path: stepEditForm.path,
  queryString: stepEditForm.queryString,
  body: stepEditForm.body,
  expectStatus: stepEditForm.expectStatus,
  extractJson: stepEditForm.extractJson,
  note: stepEditForm.note
}))

function openStepEdit(step: OpRecordingStep): void {
  editingStepId.value = step.stepId
  fillStepForm(step)
  stepEditError.value = ''
  markStepEditClean()
  stepEditOpen.value = true
}

/** b171：「添加一步」复用同一个编辑对话框——editingStepId 为 null 即追加模式 */
function openStepAdd(): void {
  if (!detailRecordingId.value) return
  editingStepId.value = null
  fillStepForm({
    stepId: 0,
    recordingId: detailRecordingId.value,
    seq: 0,
    method: 'POST',
    path: '',
    queryString: null,
    contentType: null,
    body: null,
    headersJson: null,
    extractJson: null,
    expectStatus: null,
    note: null,
    createTime: null
  })
  stepEditError.value = ''
  markStepEditClean()
  stepEditOpen.value = true
}

function fillStepForm(step: OpRecordingStep): void {
  stepEditForm.method = step.method
  stepEditForm.path = step.path
  stepEditForm.queryString = step.queryString ?? ''
  stepEditForm.body = step.body ?? ''
  stepEditForm.expectStatus = step.expectStatus ?? undefined
  stepEditForm.extractJson = step.extractJson ?? ''
  stepEditForm.note = step.note ?? ''
}

async function submitStepEdit(): Promise<void> {
  if (stepEditSaving.value) return
  if (!detailRecordingId.value) return
  const payload = {
    method: stepEditForm.method,
    path: stepEditForm.path.trim(),
    queryString: stepEditForm.queryString.trim() || undefined,
    body: stepEditForm.body.trim() || undefined,
    expectStatus: stepEditForm.expectStatus,
    extractJson: stepEditForm.extractJson.trim() || undefined,
    note: stepEditForm.note.trim() || undefined
  }
  // 追加模式没有 stepId（editingStepId 为 null）——同一表单两条出口
  const isAppend = editingStepId.value === null
  if (!isAppend && !editingStepId.value) return
  stepEditSaving.value = true
  stepEditError.value = ''
  try {
    if (isAppend) {
      await appendStep(detailRecordingId.value, payload)
    } else {
      await updateStep(detailRecordingId.value, editingStepId.value as number, payload)
    }
    markStepEditClean()
    stepEditOpen.value = false
    ElMessage.success(t('common.success'))
    await reloadDetail()
    getList()
  } catch (e) {
    // 拦截器已弹过一次提示；这里是**留得住**的那一份（含服务端点名的原因）
    stepEditError.value = (e as Error)?.message || t('recording.stepEditFailed')
  } finally {
    stepEditSaving.value = false
  }
}

// ==================== 导入脚本 ====================

const importOpen = ref(false)
const importSaving = ref(false)
const importError = ref('')
const importText = ref('')
const importFileRef = ref<HTMLInputElement | null>(null)

const {
  beforeClose: beforeImportClose,
  cancel: cancelImport,
  markSaved: markImportClean
} = useDialogDirtyGuard(importOpen, () => ({ importText: importText.value }))

function openImport(): void {
  importText.value = ''
  importError.value = ''
  markImportClean()
  importOpen.value = true
}

function pickImportFile(): void {
  importFileRef.value?.click()
}

async function onImportFilePicked(ev: Event): Promise<void> {
  const input = ev.target as HTMLInputElement
  const file = input.files?.[0]
  // 清空 value：同一个文件选第二次也要触发 change（否则用户以为没反应）
  input.value = ''
  if (!file) return
  try {
    importText.value = await file.text()
    importError.value = ''
  } catch {
    importError.value = t('recording.importReadFailed')
  }
}

async function submitImport(): Promise<void> {
  if (importSaving.value) return
  const raw = importText.value.trim()
  if (!raw) {
    importError.value = t('recording.importEmpty')
    return
  }
  let payload: ImportPayload
  try {
    payload = JSON.parse(raw) as ImportPayload
  } catch {
    importError.value = t('recording.importBadJson')
    return
  }
  if (!Array.isArray(payload?.steps) || payload.steps.length === 0) {
    importError.value = t('recording.importNoSteps')
    return
  }
  importSaving.value = true
  importError.value = ''
  try {
    await importRecording(payload)
    markImportClean()
    importOpen.value = false
    ElMessage.success(t('common.success'))
    getList()
  } catch (e) {
    importError.value = (e as Error)?.message || t('recording.importFailed')
  } finally {
    importSaving.value = false
  }
}

// ==================== 导出 ====================

// b304：文件名 slug 收敛到 utils/slugFilename 单源——与后端
// `op_recording::sanitize_filename` 逐输入同语义（折叠 → trim → 空兜底
// "recording" → 60 UTF-8 字节按码点整装截断）。此前本地副本按 UTF-16 code unit
// 截断且空名兜底不同，中文 21 字起两端文件名永久分叉（实际落盘名由前端
// saveBlob 决定，blob 下载不读 Content-Disposition，两端口径必须一致）。

// 在途下载集合：键 = `${recordingId}:${format}`，同一份脚本的重复点击被拦下
const exportInFlight = new Set<string>()

async function handleExport(row: OpRecording, format: string): Promise<void> {
  // b272：同步重入闸（b261 useExport/useCrudTable 同族的缺失副本）——下载在途时
  // 连点下拉项会并发发多个 exportScript 请求（同一份脚本重复下载 + 触发多次保存框）。
  // 占闸先于 await（b259 口径），按行+格式分键允许"不同行/不同格式"并行，
  // 只有同一份脚本的重复点击被拦下。
  const key = `${row.recordingId}:${format}`
  if (exportInFlight.has(key)) return
  exportInFlight.add(key)
  const fmt = (format === 'http' || format === 'json' ? format : 'curl') as 'curl' | 'http' | 'json'
  const ext = fmt === 'curl' ? 'sh' : fmt
  // slug 永不为空（空名兜底 "recording"，与后端 sanitize_filename 一致）⇒ 恒带 slug 段
  const base = `recording-${row.recordingId}-${slugifyFilename(row.name || '')}`
  try {
    // 成功提示只能说"已发起下载"：浏览器是否落盘页面无法观测（utils/saveBlob 模块文档）
    const ok = await exportScript(row.recordingId, fmt, `${base}.${ext}`)
    if (ok) ElMessage.success(t('recording.exportStarted'))
  } catch {
    // 三类失败出口（超时 / 被取消 / 服务端拒绝）已在 download() 内分类提示，这里只收尾拒绝
  } finally {
    exportInFlight.delete(key)
  }
}

// ==================== 回放 ====================

const replayOpen = ref(false)
const replayLoading = ref(false)
const replayError = ref('')
const preview = ref<OpStepPreview[]>([])
const runDetail = ref<OpReplayRunDetail | null>(null)
const replayRecordingId = ref<number | null>(null)
/**
 * b171：回放对话框的竞态守卫（与详情抽屉的 detailGuard 同族）。
 * b170 前的形状：轮询循环没有 latest 语义——关掉对话框它照样打接口、照样写状态；
 * 期间再打开另一条录制的回放/历史运行，**旧 run 的结论会写进新对话框**。
 */
const replayGuard = createLatestGuard()
/** 当前显示的是不是"从运行记录点进来的历史运行"——此时 footer 收起"开始回放" */
const viewingHistoryRun = ref(false)

const replayForm = reactive({
  stopOnError: true,
  maxSteps: 50,
  varsText: '',
  dryRun: false
})
// EP switch 写回是宽联合（string|number|boolean），两个字段都是 boolean：越界值丢弃
const setReplayStopOnError = writeReactiveField(replayForm, 'stopOnError', (v): v is boolean => typeof v === 'boolean')
const setReplayDryRun = writeReactiveField(replayForm, 'dryRun', (v): v is boolean => typeof v === 'boolean')

// 回放对话框里是手写 JSON 变量表：误触遮罩 / Esc / × 会静默丢掉整段输入，
// 所以走 useDialogDirtyGuard（三条关闭通道汇入同一个 before-close）。
const {
  beforeClose: beforeReplayClose,
  cancel: cancelReplay,
  markSaved: markReplaySubmitted
} = useDialogDirtyGuard(replayOpen, () => ({
  stopOnError: replayForm.stopOnError,
  maxSteps: replayForm.maxSteps,
  varsText: replayForm.varsText,
  dryRun: replayForm.dryRun
}))

function openReplay(row: OpRecording): void {
  resetReplay()
  replayRecordingId.value = row.recordingId
  replayOpen.value = true
}

function resetReplay(): void {
  replayError.value = ''
  preview.value = []
  runDetail.value = null
  replayForm.stopOnError = true
  replayForm.maxSteps = 50
  replayForm.varsText = ''
  replayForm.dryRun = false
  // b171：关掉即作废在飞的轮询/读取——旧 run 的迟到结论不得写进下一次打开
  replayGuard.invalidate()
  // b478：**loading 必须在这里复位**，不能只靠 submitReplay 的 finally。
  // 病根：finally 是 `if (replayGuard.isCurrent(ticket)) replayLoading.value = false`，
  // 而本函数刚把票作废 ⇒ 那次判票必然失败 ⇒ `replayLoading` 永远停在 true。
  // 用户看到的后果：回放中点关闭（`@closed=resetReplay`）后再打开任意录制，
  // 回放按钮恒 `:loading` 且禁用，只能整页刷新恢复。
  // 语义上这也更正确：关框就是"这次回放不再由本界面跟踪"，loading 属于本界面。
  replayLoading.value = false
  viewingHistoryRun.value = false
}

/** 解析变量表：非法 JSON 必须当场报错，不能静默当空表（否则回放会缺变量失败） */
function parseVars(): Record<string, string> | null {
  const raw = replayForm.varsText.trim()
  if (!raw) return {}
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>
    const out: Record<string, string> = {}
    for (const [k, v] of Object.entries(parsed)) {
      out[k] = typeof v === 'string' ? v : String(v)
    }
    return out
  } catch {
    replayError.value = t('recording.varsInvalid')
    return null
  }
}

async function submitReplay(): Promise<void> {
  if (replayLoading.value) return
  if (!replayRecordingId.value) return
  const vars = parseVars()
  if (vars === null) return
  const ticket = replayGuard.begin()
  replayError.value = ''
  preview.value = []
  runDetail.value = null
  viewingHistoryRun.value = false
  replayLoading.value = true
  try {
    const res = await replayRecording(replayRecordingId.value, {
      stopOnError: replayForm.stopOnError,
      maxSteps: replayForm.maxSteps || undefined,
      vars,
      dryRun: replayForm.dryRun
    })
    if (!replayGuard.isCurrent(ticket)) return
    const data = res?.data
    if (!data) {
      replayError.value = t('recording.replayNoResult')
      return
    }
    if (replayForm.dryRun) {
      preview.value = data.preview ?? []
      // 输入已被消费（预检跑完了），后续关闭不再当"未保存"追问一次
      markReplaySubmitted()
      ElMessage.success(t('recording.previewDone'))
      return
    }
    markReplaySubmitted()
    ElMessage.success(t('recording.replayStarted', { runId: data.runId }))
    await pollRun(replayRecordingId.value, data.runId, ticket)
  } catch (e) {
    if (!replayGuard.isCurrent(ticket)) return
    // 拦截器已弹过一次提示；这里是「留得住」的那一份（b172，与 stepEditError 同款先例）：
    // 409「该录制已有回放正在运行（运行 #N）」、429 闸满 Retry-After——这些形状需要
    // 用户**读着原因决定等多久**，笼统的「回放请求失败」只会让人盲目重试撞在同一堵墙上。
    replayError.value = (e as Error)?.message || t('recording.replayRequestFailed')
  } finally {
    if (replayGuard.isCurrent(ticket)) replayLoading.value = false
  }
}

/**
 * 轮询回放结论。
 *
 * 用**有界轮询**而不是固定死等：回放可能几秒结束也可能几十秒，固定间隔会让短任务
 * 多等一轮、长任务疯狂打接口。上限 60 次 × 1.5s ≈ 90s，超过即提示"仍在后台运行"
 * （不谎称完成）。
 *
 * b171 两处补强：
 * - **latest 语义**：每一轮（含终态分支）先查 ticket——对话框已关/已换对象时立刻退出，
 *   不写任何状态、不弹任何提示（旧形状会在关掉后继续弹"回放全部通过"）；
 * - **瞬态容忍**：单次轮询请求失败不再整个逸出（逸出会把启动成功的回放说成
 *   "回放请求失败"）——连续 3 次才收场，收场话术指向"运行记录"，不谎称失败。
 */
async function pollRun(recordingId: number, runId: number, ticket: number): Promise<void> {
  const MAX_TRIES = 60
  const MAX_CONSECUTIVE_ERRORS = 3
  let consecutiveErrors = 0
  for (let i = 0; i < MAX_TRIES; i += 1) {
    if (!replayGuard.isCurrent(ticket)) return
    let data: OpReplayRunDetail | null | undefined
    try {
      const res = await getRun(recordingId, runId)
      data = res?.data
      consecutiveErrors = 0
    } catch {
      consecutiveErrors += 1
      if (consecutiveErrors >= MAX_CONSECUTIVE_ERRORS) {
        if (replayGuard.isCurrent(ticket)) {
          ElMessage.info(t('recording.replayPollAbandoned'))
        }
        return
      }
      await new Promise((resolve) => setTimeout(resolve, 1500))
      continue
    }
    if (!replayGuard.isCurrent(ticket)) return
    if (!data) break
    runDetail.value = data
    if (data.status !== 'running') {
      if (data.status === 'success') {
        ElMessage.success(t('recording.replayDone'))
      } else {
        ElMessage.warning(t('recording.replayNotAllPass'))
      }
      await reloadDetail()
      getList()
      return
    }
    await new Promise((resolve) => setTimeout(resolve, 1500))
  }
  if (replayGuard.isCurrent(ticket)) {
    ElMessage.info(t('recording.replayStillRunning'))
  }
}

async function openRun(row: OpReplayRun): Promise<void> {
  if (!detailRecordingId.value) return
  const ticket = replayGuard.begin()
  viewingHistoryRun.value = true
  try {
    const res = await getRun(detailRecordingId.value, row.runId)
    if (!replayGuard.isCurrent(ticket)) return
    replayRecordingId.value = detailRecordingId.value
    runDetail.value = res?.data ?? null
    replayOpen.value = true
  } catch {
    if (!replayGuard.isCurrent(ticket)) return
    // 拦截器已提示；不打开一个内容为空的"运行详情"对话框（那会被读成"跑了但没有步骤"）
    runDetail.value = null
    viewingHistoryRun.value = false
  }
}

// 首屏必须自己拉一次：`useCrudTable` 只提供 getList，不做 onMounted 自动加载
// （全仓同款约定，见 tool/gen、system/dict）。漏了这行页面会永远显示"共 0 条 · 暂无数据"——
// b147 的 e2e ⑭ 就是靠"新建后列表里找不到那一行"抓到它的。
getList()

// ==================== b172：任务页「查看录制」的深链落点 ====================
// /tool/recording?recordingId=N —— 直接按 id 拉详情开抽屉，不经过列表分页
// （目标录制可能不在第一页，靠列表找会"看起来像不存在"）。
// 失败降级如实：404（已删/跨租户）由拦截器提示，页面保持正常列表——
// 不假装"打开了什么"。落地后清掉 query，刷新/分享链接不会反复弹抽屉。
const route = useRoute()
const router = useRouter()
onMounted(async () => {
  const raw = readUrlQueryScalar(route.query.recordingId)
  const id = toPositiveInt(raw)
  if (!id) return
  clearDeepLinkQuery()
  try {
    const res = await getRecording(id)
    const row = res?.data
    if (row?.recordingId) await openDetail(row)
  } catch {
    // 拦截器已提示「录制不存在」；深链指向已删除的录制是正常业务事实
  }
})

/**
 * b337：页面卸载即作废回放票据。
 *
 * `pollRun` 只靠 `replayGuard.isCurrent(ticket)` 退出，而原先没有任何卸载钩子作废票据：
 * 启动一次长回放后关页签（KeepAlive 缓存被回收 ⇒ 真卸载），循环仍每 1.5s 调 `getRun`
 * 最多 60 次（≈90s），终态还会 `ElMessage` + `reloadDetail()` + `getList()` ——
 * 用户已经离开，后台仍在出站，并对已卸载的组件写 ref。
 *
 * 只作废票据不 clearTimeout：`await new Promise(setTimeout)` 的句柄拿不到，代价是
 * 最多多等 1.5s 才退出循环（下一轮开头就查票），换来的是**任何** await 点都能即时收手。
 */
onBeforeUnmount(() => {
  replayGuard.invalidate()
})

/** 清掉深链参数（保留其余 query；replace 不留历史记录） */
function clearDeepLinkQuery(): void {
  const { recordingId: _drop, ...rest } = route.query
  router.replace({ query: rest }).catch(() => null)
}
</script>

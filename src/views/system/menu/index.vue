<template>
  <div class="app-container">
    <Transition name="expand-fade">
      <el-form :model="queryParams" ref="queryRef" :inline="true" v-show="showSearch">
        <el-form-item :label="t('menuModule.search.menuName')" prop="menuName">
          <el-input
            v-model="queryParams.menuName"
            :placeholder="t('menuModule.search.phMenuName')"
            :aria-label="t('menuModule.search.menuName')"
            clearable
            class="w-[200px]"
            @keyup.enter="handleQuery"
          />
        </el-form-item>
        <el-form-item :label="t('menuModule.search.status')" prop="status">
          <el-select
            :aria-label="t('menuModule.search.status')"
            v-model="queryParams.status"
            :placeholder="t('menuModule.search.phStatus')"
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
        <el-button type="primary" plain icon="Plus" @click="handleAdd" v-hasPermi="['system:menu:add']">
          {{ t('common.add') }}
        </el-button>
      </el-col>
      <el-col :span="1.5">
        <el-button
          type="warning"
          plain
          icon="Check"
          :loading="sortLoading"
          @click="handleSaveSort"
          v-hasPermi="['system:menu:edit']"
        >
          {{ t('common.save') }}{{ t('menuModule.column.sort') }}
        </el-button>
      </el-col>
      <el-col :span="1.5">
        <el-button type="info" plain icon="Sort" @click="toggleExpandAll">
          {{ t('common.expand') }}/{{ t('common.collapse') }}
        </el-button>
      </el-col>
      <right-toolbar v-model:showSearch="showSearch" @queryTable="getList"></right-toolbar>
    </el-row>

    <el-table
      ref="tableRef"
      v-if="refreshTable"
      v-loading="loading"
      :data="dataList"
      row-key="menuId"
      :default-expand-all="isExpandAll"
      :tree-props="{ children: 'children', hasChildren: 'hasChildren' }"
    >
      <el-table-column prop="menuName" :label="t('menuModule.column.name')" show-overflow-tooltip width="240">
        <template #default="scope">
          <span class="inline-flex items-center gap-1">
            <svg-icon v-if="scope.row.icon" :icon-class="scope.row.icon" />
            <span class="truncate">
              {{ translateTitle({ title: scope.row.menuName, i18nKey: scope.row.i18nKey }) }}
            </span>
          </span>
        </template>
      </el-table-column>
      <el-table-column prop="menuName" :label="t('common.column.type')" show-overflow-tooltip width="100">
        <template #default="scope">
          <el-tag v-if="scope.row.menuType === 'M' && scope.row.isFrame === '0'" type="danger" size="small">
            {{ t('menuModule.tip.link') }}
          </el-tag>
          <el-tag v-else-if="scope.row.menuType === 'M'" type="primary" size="small">
            {{ t('menuModule.tip.menuTypeDir') }}
          </el-tag>
          <el-tag v-else-if="scope.row.menuType === 'C' && scope.row.isFrame === '0'" type="danger" size="small">
            {{ t('menuModule.tip.link') }}
          </el-tag>
          <el-tag v-else-if="scope.row.menuType === 'C'" type="success" size="small">
            {{ t('menuModule.tip.menuTypeMenu') }}
          </el-tag>
          <el-tag v-else-if="scope.row.menuType === 'F'" type="warning" size="small">
            {{ t('menuModule.tip.menuTypeButton') }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column prop="orderNum" :label="t('menuModule.column.sort')" width="120">
        <template #default="scope">
          <el-input-number
            :aria-label="`${scope.row.menuName} ${t('menuModule.column.sort')}`"
            v-model="scope.row.orderNum"
            controls-position="right"
            :min="0"
            :max="999"
            class="w-[88px]"
          />
        </template>
      </el-table-column>
      <el-table-column prop="perms" :label="t('menuModule.column.perms')" show-overflow-tooltip width="180" />
      <el-table-column prop="component" :label="t('menuModule.column.path')" show-overflow-tooltip width="200" />
      <el-table-column prop="status" :label="t('common.column.status')" width="80">
        <template #default="scope">
          <dict-tag :options="sys_normal_disable" :value="scope.row.status" />
        </template>
      </el-table-column>
      <el-table-column
        :label="t('common.column.operation')"
        align="center"
        width="210"
        class-name="small-padding fixed-width"
      >
        <template #default="scope">
          <el-button link type="primary" icon="Edit" @click="handleUpdate(scope.row)" v-hasPermi="['system:menu:edit']">
            {{ t('common.edit') }}
          </el-button>
          <el-button link type="primary" icon="Plus" @click="handleAdd(scope.row)" v-hasPermi="['system:menu:add']">
            {{ t('common.add') }}
          </el-button>
          <el-button
            link
            type="primary"
            icon="Delete"
            @click="handleDelete(scope.row)"
            v-hasPermi="['system:menu:remove']"
          >
            {{ t('common.delete') }}
          </el-button>
        </template>
      </el-table-column>
      <template #empty>
        <list-empty :load-error="loadError" @retry="retryLoad" />
      </template>
    </el-table>

    <!-- 添加或修改菜单对话框 -->
    <el-dialog
      :title="title"
      v-model="open"
      width="min(90%, 680px)"
      append-to-body
      destroy-on-close
      :close-on-click-modal="false"
      :before-close="beforeDialogClose"
    >
      <el-form ref="menuRef" :model="form" :rules="rules" label-width="100px">
        <el-row>
          <el-col :span="24">
            <el-form-item :label="t('menuModule.form.parentMenu')">
              <el-tree-select
                v-model="form.parentId"
                :data="translatedMenuOptions"
                :props="{ label: 'menuName', children: 'children' }"
                value-key="menuId"
                :placeholder="t('menuModule.form.phParentMenu')"
                check-strictly
              />
            </el-form-item>
          </el-col>
          <el-col :span="24">
            <el-form-item :label="t('menuModule.form.menuType')" prop="menuType">
              <el-radio-group :model-value="form.menuType" @update:model-value="setMenuType">
                <el-radio value="M">{{ t('menuModule.tip.menuTypeDir') }}</el-radio>
                <el-radio value="C">{{ t('menuModule.tip.menuTypeMenu') }}</el-radio>
                <el-radio value="F">{{ t('menuModule.tip.menuTypeButton') }}</el-radio>
              </el-radio-group>
            </el-form-item>
          </el-col>
          <Transition name="expand-fade">
            <el-col :span="12" v-if="form.menuType != 'F'">
              <el-form-item :label="t('menuModule.form.icon')" prop="icon">
                <el-popover placement="bottom-start" :width="540" trigger="click">
                  <template #reference>
                    <el-input
                      v-model="form.icon"
                      :placeholder="t('menuModule.form.phIcon')"
                      @blur="showSelectIcon"
                      readonly
                    >
                      <template #prefix>
                        <svg-icon v-if="form.icon" :icon-class="form.icon" class="el-input__icon h-8 w-4" />
                        <el-icon v-else class="h-8 w-4"><search /></el-icon>
                      </template>
                    </el-input>
                  </template>
                  <icon-select ref="iconSelectRef" @selected="selected" :active-icon="form.icon" />
                </el-popover>
              </el-form-item>
            </el-col>
          </Transition>
          <el-col :span="12">
            <el-form-item :label="t('menuModule.form.order')" prop="orderNum">
              <el-input-number v-model="form.orderNum" controls-position="right" :min="0" :max="999" />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item :label="t('menuModule.form.menuName')" prop="menuName">
              <el-input v-model="form.menuName" :placeholder="t('menuModule.form.phMenuName')" />
            </el-form-item>
          </el-col>
          <Transition name="expand-fade">
            <el-col :span="12" v-if="form.menuType == 'C'">
              <el-form-item prop="routeName">
                <template #label>
                  <span>
                    <el-tooltip :content="t('menuModule.tip.routeNameHelp')" placement="top">
                      <el-icon><question-filled /></el-icon>
                    </el-tooltip>
                    {{ t('menuModule.form.routeName') }}
                  </span>
                </template>
                <el-input
                  v-model="form.routeName"
                  :placeholder="t('menuModule.form.phRouteName')"
                  :maxlength="50"
                  show-word-limit
                />
              </el-form-item>
            </el-col>
          </Transition>
          <Transition name="expand-fade">
            <el-col :span="12" v-if="form.menuType != 'F'">
              <el-form-item>
                <template #label>
                  <span>
                    <el-tooltip :content="t('menuModule.tip.i18nKeyHelp')" placement="top">
                      <el-icon><question-filled /></el-icon>
                    </el-tooltip>
                    {{ t('menuModule.form.i18nKey') }}
                  </span>
                </template>
                <el-input
                  v-model.trim="form.i18nKey"
                  :placeholder="t('menuModule.form.phI18nKey')"
                  maxlength="100"
                  show-word-limit
                />
              </el-form-item>
            </el-col>
          </Transition>
          <Transition name="expand-fade">
            <el-col :span="12" v-if="form.menuType != 'F'">
              <el-form-item>
                <template #label>
                  <span>
                    <el-tooltip :content="t('menuModule.tip.isFrameHelp')" placement="top">
                      <el-icon><question-filled /></el-icon>
                    </el-tooltip>
                    {{ t('menuModule.form.isFrame') }}
                  </span>
                </template>
                <el-radio-group :model-value="form.isFrame" @update:model-value="setIsFrame">
                  <el-radio value="0">{{ t('common.yes') }}</el-radio>
                  <el-radio value="1">{{ t('common.no') }}</el-radio>
                </el-radio-group>
              </el-form-item>
            </el-col>
          </Transition>
          <Transition name="expand-fade">
            <el-col :span="12" v-if="form.menuType != 'F'">
              <el-form-item prop="path">
                <template #label>
                  <span>
                    <el-tooltip :content="t('menuModule.tip.pathHelp')" placement="top">
                      <el-icon><question-filled /></el-icon>
                    </el-tooltip>
                    {{ t('menuModule.form.path') }}
                  </span>
                </template>
                <el-input v-model="form.path" :placeholder="t('menuModule.form.phPath')" />
              </el-form-item>
            </el-col>
          </Transition>
          <Transition name="expand-fade">
            <el-col :span="12" v-if="form.menuType == 'C'">
              <el-form-item prop="component">
                <template #label>
                  <span>
                    <el-tooltip :content="t('menuModule.tip.componentHelp')" placement="top">
                      <el-icon><question-filled /></el-icon>
                    </el-tooltip>
                    {{ t('menuModule.form.component') }}
                  </span>
                </template>
                <el-input
                  v-model="form.component"
                  :placeholder="t('menuModule.form.phComponent')"
                  :maxlength="255"
                  show-word-limit
                />
              </el-form-item>
            </el-col>
          </Transition>
          <Transition name="expand-fade">
            <el-col :span="12" v-if="form.menuType != 'M'">
              <el-form-item>
                <el-input v-model.trim="form.perms" :placeholder="t('menuModule.form.phPerms')" maxlength="100" />
                <template #label>
                  <span>
                    <el-tooltip :content="t('menuModule.tip.permsHelp')" placement="top">
                      <el-icon><question-filled /></el-icon>
                    </el-tooltip>
                    {{ t('menuModule.form.perms') }}
                  </span>
                </template>
              </el-form-item>
            </el-col>
          </Transition>
          <Transition name="expand-fade">
            <el-col :span="12" v-if="form.menuType == 'C'">
              <el-form-item>
                <el-input v-model="form.query" :placeholder="t('menuModule.form.phQuery')" maxlength="255" />
                <template #label>
                  <span>
                    <el-tooltip :content="t('menuModule.tip.queryHelp')" placement="top">
                      <el-icon><question-filled /></el-icon>
                    </el-tooltip>
                    {{ t('menuModule.form.query') }}
                  </span>
                </template>
              </el-form-item>
            </el-col>
          </Transition>
          <Transition name="expand-fade">
            <el-col :span="12" v-if="form.menuType == 'C'">
              <el-form-item>
                <template #label>
                  <span>
                    <el-tooltip :content="t('menuModule.tip.cacheHelp')" placement="top">
                      <el-icon><question-filled /></el-icon>
                    </el-tooltip>
                    {{ t('menuModule.form.cache') }}
                  </span>
                </template>
                <el-radio-group :model-value="form.isCache" @update:model-value="setIsCache">
                  <el-radio value="0">{{ t('menuModule.tip.cache') }}</el-radio>
                  <el-radio value="1">{{ t('menuModule.tip.noCache') }}</el-radio>
                </el-radio-group>
              </el-form-item>
            </el-col>
          </Transition>
          <Transition name="expand-fade">
            <el-col :span="12" v-if="form.menuType != 'F'">
              <el-form-item>
                <template #label>
                  <span>
                    <el-tooltip :content="t('menuModule.tip.visibleHelp')" placement="top">
                      <el-icon><question-filled /></el-icon>
                    </el-tooltip>
                    {{ t('menuModule.form.visible') }}
                  </span>
                </template>
                <el-radio-group :model-value="form.visible" @update:model-value="setVisible">
                  <el-radio v-for="dict in sys_show_hide" :key="dict.value" :value="dict.value">
                    {{ dict.label }}
                  </el-radio>
                </el-radio-group>
              </el-form-item>
            </el-col>
          </Transition>
          <el-col :span="12">
            <el-form-item>
              <template #label>
                <span>
                  <el-tooltip :content="t('menuModule.tip.statusHelp')" placement="top">
                    <el-icon><question-filled /></el-icon>
                  </el-tooltip>
                  {{ t('menuModule.form.status') }}
                </span>
              </template>
              <el-radio-group :model-value="form.status" @update:model-value="setStatus">
                <el-radio v-for="dict in sys_normal_disable" :key="dict.value" :value="dict.value">
                  {{ dict.label }}
                </el-radio>
              </el-radio-group>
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

<script setup lang="ts" name="Menu">
import type { FormInstance } from 'element-plus'
import { useMobileFilter } from '@/composables/useMobileFilter'
import {
  addMenu,
  delMenu,
  getMenu,
  listMenu,
  updateMenu,
  updateMenuSort,
  refreshMenuTreeselect
} from '@/api/system/menu'
import SvgIcon from '@/components/SvgIcon/index.vue'
import IconSelect from '@/components/IconSelect/index.vue'
import type { SysMenu, MenuQueryParams } from '@/types/api/system/menu'
import modal from '@/plugins/modal'
import { handleTree } from '@/utils/stepby'
import { useMenuTitle } from '@/composables/useMenuTitle'
import { useTreeTableSort } from '@/composables/useTreeTableSort'
import { useRowActionGuard } from '@/composables/useRowActionGuard'
import { resetQueryDefaults, useCrudTable, type CrudPageQuery } from '@/composables/useCrudTable'
import { createLatestGuard } from '@/composables/latestRequest'
import { writeRefField } from '@/utils/epModel'
import { FIELD_LIMITS } from '@/utils/fieldLimits'

const { t } = useI18n()
const { translateTitle } = useMenuTitle()
// b181：连点两行「修改」时先发的详情响应可能后到，把 A 的菜单填进 B 的表单，
// 保存即改错对象。详情取数与列表是两条独立时间线，故单独一枚守卫。
const detailGuard = createLatestGuard()
const menuRefRef = useTemplateRef<FormInstance>('menuRef')
const queryRefRef = useTemplateRef<FormInstance>('queryRef')
const tableRef = useTemplateRef('tableRef')
const { sys_show_hide, sys_normal_disable } = useDict('sys_show_hide', 'sys_normal_disable')

const showSearch = ref<boolean>(true)
// G-15a：移动端筛选收纳（<768 默认收起，断点跨越联动；桌面行为不变）
const { isMobile: isMobileFilter } = useMobileFilter(showSearch)
void isMobileFilter
const menuOptions = ref<SysMenu[]>([])
const iconSelectRef = useTemplateRef<InstanceType<typeof IconSelect>>('iconSelectRef')

// 分页键是**查询对象的形状**而非菜单接口的契约：树形接口无分页、`listMenu` 忽略这两个键，
// 但 `handleQuery`/翻页会把 `pageNum` 写进这个对象，所以页面的查询类型必须声明它
// （`MenuQueryParams` 保持与 `GET /system/menu/list` 的入参一致，不虚报分页能力；与 dept 页同模式）。
type MenuCrudQueryParams = MenuQueryParams & CrudPageQuery

const data = reactive({
  form: {} as SysMenu,
  queryParams: {
    menuName: undefined,
    visible: undefined
  } as MenuCrudQueryParams,
  rules: {
    // b217 A1：后端 menu_name garde 2..50，前端此前只 required（模板 maxlength=50 但无 min 校验）
    menuName: [
      { required: true, message: () => t('menuModule.validate.menuNameRequired'), trigger: 'blur' },
      {
        min: FIELD_LIMITS.menuName.min,
        max: FIELD_LIMITS.menuName.max,
        message: () =>
          t('user.validate.lengthRange', {
            field: t('menuModule.form.menuName'),
            min: FIELD_LIMITS.menuName.min,
            max: FIELD_LIMITS.menuName.max
          }),
        trigger: 'blur'
      }
    ],
    orderNum: [{ required: true, message: () => t('menuModule.validate.orderNumRequired'), trigger: 'blur' }],
    path: [{ required: true, message: () => t('menuModule.validate.pathRequired'), trigger: 'blur' }]
  }
})

const { queryParams, form, rules } = toRefs(data)

// EP radio-group 写回是宽联合，本仓字段是窄值域：越界值丢弃，不放宽字段类型
const isYesNo = (v: unknown): v is '0' | '1' => v === '0' || v === '1'
const setMenuType = writeRefField(form, 'menuType', (v): v is 'M' | 'C' | 'F' => v === 'M' || v === 'C' || v === 'F')
const setIsFrame = writeRefField(form, 'isFrame', isYesNo)
const setIsCache = writeRefField(form, 'isCache', isYesNo)
const setVisible = writeRefField(form, 'visible', isYesNo)
const setStatus = writeRefField(form, 'status', isYesNo)

// 树形页接入 useCrudTable：列表/弹窗表单流程（loading/重置/未保存守卫/提交）由
// composable 承载；listApi 返回 handleTree 后的树形结构（rows/total 适配）。
// 新增（需父节点预选 + 下拉树）、修改（先取下拉树）、删除（确认文案按名称插值）
// 与排序保存为页面特有流程，保持手写。
const {
  dataList,
  open,
  loading,
  submitLoading,
  title,
  snapshotForm,
  getList,
  loadError,
  retryLoad,
  beforeDialogClose,
  cancel,
  reset,
  submitForm
} = useCrudTable<SysMenu, MenuCrudQueryParams>({
  listApi: (params) =>
    listMenu(params).then((response) => {
      const tree = handleTree(response.data ?? [], 'menuId')
      recordOriginalOrders(tree)
      return { rows: tree, total: 0 }
    }),
  getApi: (id) => getMenu(Number(id)),
  addApi: addMenu,
  updateApi: updateMenu,
  deleteApi: delMenu,
  idField: 'menuId',
  defaultForm: () => ({
    menuId: undefined,
    parentId: 0,
    menuName: undefined,
    icon: undefined,
    menuType: 'M',
    orderNum: undefined,
    isFrame: '1',
    isCache: '0',
    visible: '0',
    status: '0',
    i18nKey: undefined
  }),
  titleKey: 'menuModule.title',
  deleteTipKey: 'menuModule.tip.confirmDelete',
  queryParams,
  form,
  formRef: menuRefRef,
  queryRef: queryRefRef,
  onAfterSubmit: () => {
    // V-1 修复: 菜单变更后失效下拉树缓存，确保用户管理/角色管理等页面拿到最新菜单树
    refreshMenuTreeselect()
  },
  // 存量行为：本页未做查询条件 URL 同步，保持等价
  syncQueryToUrl: false
})

const { isExpandAll, refreshTable, toggleExpandAll, recordOriginalOrders, sortLoading, handleSaveSort } =
  useTreeTableSort<SysMenu>({
    listRef: dataList,
    idField: 'menuId',
    sortApi: (p) => updateMenuSort({ menuIds: p.ids, orderNums: p.orderNums }),
    noSortChangeKey: 'menuModule.tip.noSortChange',
    sortSavedKey: 'menuModule.tip.sortSaved',
    defaultExpand: false
  })

/**
 * 查询菜单下拉树结构（返回是否加载成功：失败时不得打开表单，b134）。
 * b611：响应先暂存到 pendingMenuTree，由 handleAdd/handleUpdate 在 detailGuard 判票后落地。
 * 原实现直接在响应回调里写 menuOptions：连点「修改 A→修改 B」且 A 的树后到时，
 * A 会把 B 已打开的弹窗里的父菜单下拉换掉（保存的 parentId 选项与屏幕不一致）。
 */
let pendingMenuTree: SysMenu[] = []
function getTreeselect(): Promise<boolean> {
  return listMenu()
    .then((response) => {
      const menu = { menuId: 0, menuName: t('menuModule.tip.menuTypeDir'), children: [] as SysMenu[] }
      menu.children = handleTree(response.data ?? [], 'menuId')
      pendingMenuTree = [menu]
      return true
    })
    .catch(() => {
      // 不在这里清空响应式 menuOptions：旧票的 catch 会把新弹窗已经挂上的树洗掉。
      return false
    })
}

/** 翻译菜单树（响应式跟随 locale，用于父菜单选择器显示当前语言的菜单名） */
const translatedMenuOptions = computed(() => {
  const translateNode = (node: SysMenu): SysMenu => {
    // 无需翻译且无子节点时直接返回原节点，避免不必要的对象拷贝
    if (!node.i18nKey && (!node.children || !node.children.length)) {
      return node
    }
    const translated: SysMenu = { ...node }
    if (node.i18nKey) {
      translated.menuName = translateTitle({ title: node.menuName, i18nKey: node.i18nKey })
    }
    if (node.children && node.children.length) {
      translated.children = node.children.map(translateNode)
    }
    return translated
  }
  return menuOptions.value.map(translateNode)
})

/** 展示下拉图标 */
function showSelectIcon() {
  iconSelectRef.value?.reset()
}

/** 搜索按钮操作（树形列表无分页，直接重查） */
function handleQuery() {
  getList()
}

/** 重置按钮操作 */
function resetQuery() {
  queryRefRef.value?.resetFields()
  // 批六十四修复（F137⑤ 实证）：EP form-item initialValue 被「URL 同步 + fullPath 重挂载」
  // 污染为搜索值，resetFields 只会“重置回搜索值”——必须显式恢复页面定义的干净默认快照
  resetQueryDefaults(queryParams)
  handleQuery()
}

/** 选择图标 */
function selected(name: string) {
  form.value.icon = name
}

/** 新增按钮操作 */
async function handleAdd(row?: SysMenu) {
  // b185：作废在飞的「修改」详情——handleUpdate(A) 的 getMenu(A) 若在途，弹窗未开时表格
  // 仍可点「新增」；不作废则 A 的响应后到会把 form 写成 A 并以「修改」标题打开，保存即改错菜单。
  detailGuard.invalidate()
  // b481：**新增自己也在 await（getTreeselect），必须同样取票**。
  //
  // 缺陷形态：`handleAdd` 只作废旧票、自己不取新票，于是它在等上级树期间「修改 B」
  // 照常 invalidate + begin 并把 `form` 写成 B、`open` 置真、标题置「修改」；随后本次新增的
  // 树返回，**没有任何判票**，照样执行 `open = true` + `title = 新增`。
  // 结果：标题显示「新增」、表单里却是 B 的数据（含 menuId）⇒ 提交按 `form.menuId`
  // 分流到 **更新 B**，用户以为在新建（与 handleUpdate 修掉的 b181 同族，方向相反）。
  //
  // 取票位置与 handleUpdate 同形：排在第一个 await 之前（b188 的纪律——取票顺序必须
  // 是点击顺序，不是"依赖加载完成顺序"）。
  const ticket = detailGuard.begin()
  reset()
  // b134：上级树没加载成功就打开表单，parentId 只能落到 0（或显示为空）⇒ 保存即建到根层级
  if (!(await getTreeselect())) {
    if (!detailGuard.isCurrent(ticket)) return
    modal.msgError(t('menuModule.tip.parentTreeLoadFailed'))
    return
  }
  if (!detailGuard.isCurrent(ticket)) return
  menuOptions.value = pendingMenuTree
  if (row != null && row.menuId) {
    form.value.parentId = row.menuId
  } else {
    form.value.parentId = 0
  }
  snapshotForm(form.value)
  open.value = true
  title.value = t('common.addTitle', { module: t('menuModule.title') })
}

/** 展开/折叠操作（由 useTreeTableSort 提供 toggleExpandAll） */

/** 修改按钮操作 */
async function handleUpdate(row: SysMenu) {
  // b188：取票必须在第一个 await 之前——b181 把 begin 放在 getTreeselect() 之后，取票顺序
  // 变成"树加载完成顺序"而非"点击顺序"：先点 A（树慢）再点 B（树快）时，B 先 begin 取票，
  // 随后 A 的树返回执行 invalidate 作废 B 的票 ⇒ 最终写入 A 的菜单，用户以为在改 B。
  // 树只用于下拉选项、不参与"看的是哪条详情"的身份判定，因此取票同步紧跟点击。
  detailGuard.invalidate()
  const ticket = detailGuard.begin()
  reset()
  if (!(await getTreeselect())) {
    if (!detailGuard.isCurrent(ticket)) return
    modal.msgError(t('menuModule.tip.parentTreeLoadFailed'))
    return
  }
  if (!detailGuard.isCurrent(ticket)) return
  menuOptions.value = pendingMenuTree
  // 连点两行「修改」时先发的响应后到会把 A 的菜单（含 menuId）填进 B 的表单，
  // 保存即改错对象。仅在仍是最新一票时落地。
  getMenu(row.menuId!)
    .then((response) => {
      if (!detailGuard.isCurrent(ticket)) return
      // b372：200 + `data: null`（并发删除）时不得打开空详情——模板读 `form.menuId` 会整页崩
      const data = response.data
      if (!data || typeof data !== 'object') {
        modal.msgError(t('common.loadDetailFailed'))
        return
      }
      form.value = data
      snapshotForm(form.value)
      open.value = true
      title.value = t('common.editTitle', { module: t('menuModule.title') })
    })
    .catch(() => {})
}

/** recordOriginalOrders / handleSaveSort 由 useTreeTableSort 提供 */

/**
 * 删除按钮操作（确认文案按菜单名称插值，故不走 composable 通用删除流程）
 *
 * 同步互斥走 useRowActionGuard 单一实现（b157 项 8）：改造前确认之后才出网，
 * 连点两次 ⇒ 两个确认框、两遍删除；第二次落在服务端 404，且 `refreshMenuTreeselect()`
 * 被白跑一次（它会把刚失效的下拉树缓存再刷一遍，界面看不出来但请求照常出网）。
 */
const { guarded: guardMenuDelete } = useRowActionGuard<string>()

function handleDelete(row: SysMenu) {
  void guardMenuDelete(
    `del:${row.menuId}`,
    () => modal.confirm(t('menuModule.tip.confirmDelete', { name: row.menuName })),
    async () => {
      await delMenu(row.menuId!)
      getList()
      modal.msgSuccess(t('common.deleteSuccess'))
      // V-1 修复: 菜单删除后失效下拉树缓存
      refreshMenuTreeselect()
    }
  )
}

getList()
</script>

<style scoped>
:deep(.el-table__row) {
  transition: background-color 0.2s ease;
}
:deep(.el-tag) {
  transition: all 0.2s ease;
}
</style>

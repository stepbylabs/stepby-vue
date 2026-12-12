<template>
  <!-- build-container 为本页专属类：样式全部收敛在其下，禁止再向全局裸写 .container（会与 Tailwind 的 container 工具类串台） -->
  <div class="container build-container">
    <!-- D8 真机核查修复：三栏设计工具（组件面板/画布/属性面板）在手机档无降级空间，
         逐层叠压不可用——明确告知用户使用平板横屏或桌面端（能力不砍，体验如实提示） -->
    <el-alert
      v-if="device === 'mobile'"
      class="build-mobile-tip m-3"
      type="warning"
      :closable="false"
      show-icon
      :title="t('build.mobileTip')"
    />
    <div class="left-board">
      <div class="logo-wrapper">
        <div class="logo">
          <img :src="logo" alt="logo" loading="lazy" />
          Form Generator
        </div>
      </div>
      <el-scrollbar class="left-scrollbar">
        <div class="components-list">
          <div class="components-title">
            <svg-icon icon-class="component" />
            {{ t('build.rightPanel.tagGroup.input') }}
          </div>
          <draggable
            class="components-draggable"
            v-bind="panelSortable"
            :list="inputComponents"
            :clone="cloneComponent"
            item-key="label"
          >
            <template #item="{ element }">
              <!-- 组件面板项：div + @click 不可键盘到达，补 role/tabindex/键盘激活三件 -->
              <div
                :key="element.label"
                class="components-item"
                role="button"
                tabindex="0"
                @click="addComponent(element)"
                @keydown.enter.prevent="addComponent(element)"
                @keydown.space.prevent="addComponent(element)"
              >
                <div class="components-body">
                  <svg-icon :icon-class="element.tagIcon" />
                  {{ element.label }}
                </div>
              </div>
            </template>
          </draggable>
          <div class="components-title">
            <svg-icon icon-class="component" />
            {{ t('build.rightPanel.tagGroup.select') }}
          </div>
          <draggable
            class="components-draggable"
            v-bind="panelSortable"
            :list="selectComponents"
            :clone="cloneComponent"
            item-key="label"
          >
            <template #item="{ element }">
              <!-- 组件面板项：div + @click 不可键盘到达，补 role/tabindex/键盘激活三件 -->
              <div
                :key="element.label"
                class="components-item"
                role="button"
                tabindex="0"
                @click="addComponent(element)"
                @keydown.enter.prevent="addComponent(element)"
                @keydown.space.prevent="addComponent(element)"
              >
                <div class="components-body">
                  <svg-icon :icon-class="element.tagIcon" />
                  {{ element.label }}
                </div>
              </div>
            </template>
          </draggable>
          <div class="components-title">
            <svg-icon icon-class="component" />
            {{ t('build.layoutComponents') }}
          </div>
          <draggable
            class="components-draggable"
            v-bind="panelSortable"
            :list="layoutComponents"
            :clone="cloneComponent"
            item-key="label"
          >
            <template #item="{ element }">
              <!-- 组件面板项：div + @click 不可键盘到达，补 role/tabindex/键盘激活三件 -->
              <div
                :key="element.label"
                class="components-item"
                role="button"
                tabindex="0"
                @click="addComponent(element)"
                @keydown.enter.prevent="addComponent(element)"
                @keydown.space.prevent="addComponent(element)"
              >
                <div class="components-body">
                  <svg-icon :icon-class="element.tagIcon" />
                  {{ element.label }}
                </div>
              </div>
            </template>
          </draggable>
        </div>
      </el-scrollbar>
    </div>
    <div class="center-board">
      <div class="action-bar">
        <el-button v-hasPermi="['tool:build:export']" icon="Download" type="primary" text @click="download">
          {{ t('build.exportVue') }}
        </el-button>
        <el-button
          v-hasPermi="['tool:build:copy']"
          class="copy-btn-main"
          icon="DocumentCopy"
          type="primary"
          text
          @click="copy"
        >
          {{ t('build.copyCode') }}
        </el-button>
        <el-button v-hasPermi="['tool:build:clear']" class="delete-btn" icon="Delete" text @click="empty" type="danger">
          {{ t('common.clear') }}
        </el-button>
      </div>
      <el-scrollbar class="center-scrollbar">
        <el-row class="center-board-row" :gutter="asNumber(formConf.gutter)">
          <el-form
            :size="formConf.size"
            :label-position="formConf.labelPosition"
            :disabled="formConf.disabled"
            :label-width="asNumber(formConf.labelWidth)"
          >
            <draggable class="drawing-board" v-bind="canvasSortable" :list="drawingList" item-key="label">
              <template #item="{ element, index }">
                <draggable-item
                  :key="element.renderKey"
                  :drawing-list="drawingList"
                  :element="element"
                  :index="index"
                  :active-id="activeId"
                  :form-conf="formConf"
                  @activeItem="activeFormItem"
                  @copyItem="drawingItemCopy"
                  @deleteItem="drawingItemDelete"
                />
              </template>
            </draggable>
            <Transition name="fade">
              <div v-if="!drawingList.length" class="empty-info">
                {{ t('build.emptyTip') }}
              </div>
            </Transition>
          </el-form>
        </el-row>
      </el-scrollbar>
    </div>
    <right-panel
      v-model:id-global="idGlobal"
      :active-data="activeData"
      :form-conf="formConf"
      :show-field="!!drawingList.length"
      @tag-change="tagChange"
    />

    <code-type-dialog
      v-model="dialogVisible"
      :title="t('build.codeTypeDialog.title')"
      :showFileName="showFileName"
      @confirm="generate"
    />
  </div>
</template>

<script setup lang="ts">
// 表单构建器主页面：节点结构用 BuildNodeData 最小约束（动态字段经索引签名放行），
// 拖拽回调链不再使用 any（无法约束的动态字段由 BuildNodeData 索引签名兜底）。
const { t } = useI18n()
import useAppStore from '@/store/modules/app'
import draggable from 'vuedraggable'
import type { SortableEvent, SortableOptions } from 'sortablejs'

const appStore = useAppStore()
const device = computed(() => appStore.device)
import beautifier from 'js-beautify'
import logo from '@/assets/logo/logo.svg'
import { inputComponents, selectComponents, layoutComponents, formConf as formConfData } from '@/utils/generator/config'
import { beautifierConf } from '@/utils/index'
import {
  drawingDefaultValue,
  initDrawingDefaultValue,
  cleanDrawingDefaultValue
} from '@/utils/generator/drawingDefault'
import { makeUpHtml, vueTemplate, vueScript, cssStyle } from '@/utils/generator/html'
import { makeUpJs } from '@/utils/generator/js'
import { makeUpCss } from '@/utils/generator/css'
import Download from '@/plugins/download'
import modal from '@/plugins/modal'
import { copyText as writeClipboard } from '@/utils/clipboard'
import { ElNotification } from 'element-plus'
import DraggableItem from './DraggableItem.vue'
import RightPanel from './RightPanel.vue'
import CodeTypeDialog from './CodeTypeDialog.vue'
// `asNumber` 是构建器里「控件载荷 → 配置值」的唯一归一出口（见 activeValue.ts）。
// 画布这两处原先写成 `formConf.labelWidth + 'px'`：EP 的数字输入框清空后给出的是 null/undefined，
// 于是模板拼出的是 `"nullpx"` / `"undefinedpx"` —— 一条非法 CSS 长度，标签宽度静默回落到默认值，
// 而 el-form/el-row 的 label-width / gutter 本来就接受数字（内部 addUnit 会补 px）。
// 所以这里传归一后的数字，既去掉假拼接，也让类型层看得见「未设置」这一档。
import { asNumber } from './activeValue'
import { useUnsavedChangesGuard } from '@/composables/useUnsavedChangesGuard'
import type { BuildFormConf, BuildFormData, BuildNodeData, GenerateConf } from './types'

/** 代码生成配置（CodeTypeDialog confirm 载荷） */
initDrawingDefaultValue()

/**
 * 画布初始值必须是**深拷贝**（b477）。
 *
 * 原实现 `ref(drawingDefaultValue)` 直接包住模块级数组：本页无 keep-alive，每次进入都是真
 * 重挂载，但用户加的节点仍留在那个模块数组里。于是"编辑后离开 → 确认放弃修改"之后再次进入，
 * `initDrawingDefaultValue` 因数组非空不再重置，`drawingList` 直接绑到这堆旧对象上——
 * 刚被"放弃"的字段原样回到画布，`dirtySnapshot` 也以它为新基准（再次离开不再提示），
 * 用户可以直接导出含"已放弃"字段的表单。模块数组从此只作为模板。
 */
const drawingList = ref<BuildNodeData[]>(JSON.parse(JSON.stringify(drawingDefaultValue)) as BuildNodeData[])
const dialogVisible = ref<boolean>(false)
const showFileName = ref<boolean>(false)
const operationType = ref<string>('')
const idGlobal = ref<number>(100)
// b477：选中对象必须取自**画布自己的**那份深拷贝（上面的 `drawingList`）——拿模块模板里的
// 对象会让"初始选中项"不在画布中，`findIndex(formId === activeId)` 定位到的是模板对象，
// 属性面板的改动不落到画布。
const activeData = ref<BuildNodeData>(drawingList.value[0] ?? drawingDefaultValue[0])
// 默认图里那枚节点的 formId 由 drawingDefault.js 写死（见那里的 `formId: number` 声明），
// 所以这一行取到的是确定的数，不需要断言。
const activeId = ref<number>(activeData.value.formId as number)
const generateConf = ref<GenerateConf | null>(null)
// `formData` 是三个代码生成器（makeUpJs / makeUpHtml / makeUpCss）共同的载荷：表单配置 + 画布字段清单。
// 原先写成 `ref<FormData>`——那是 **DOM 的 FormData**（浏览器表单对象），与这里的对象字面量毫无关系，
// 只因为两者同名；它让 `{ fields: … }` 这次赋值报 TS2353，也让三个生成器的入参类型形同虚设。
const formData = ref<BuildFormData>({ fields: [] })
// b478：**必须深拷贝**，理由与 b477 给 `drawingList` 做的那次一致。
// 病根：`ref(formConfData)` 直接包住 `@/utils/generator/config` 的模块级单例对象。
// 本页无 keep-alive、每次进入都是真重挂载，但用户在"表单属性"页签里改的
// gutter/size/labelWidth/span 全都写进了那个模块对象；离开（确认放弃）后再进入，
// 画布回到默认图而 formConf 仍是上次的值 ⇒ "放弃修改"只放弃了一半，
// 且没有任何入口能把它改回默认（除非刷新整页）。
const formConf = ref<BuildFormConf>(JSON.parse(JSON.stringify(formConfData)) as BuildFormConf)
let oldActiveId: number | undefined
let tempActiveData: BuildNodeData | undefined = undefined

/**
 * 把某个节点设为当前编辑对象。
 *
 * `formId` 在 `BuildNodeData` 里是可选的（组件模板还没有它），但**画布上的节点一定已经被
 * 分配过 id**（addComponent / cloneComponent 各写一次）。这个事实类型层表达不了，只能在这里
 * 判一次：把 `undefined` 折成 0 或直接写进去，会让 `oldActiveId !== activeId` 这条比较永久
 * 成立、`findIndex(formId === activeId)` 永远取不到行——表现为「属性面板改了，画布不跟着变」，
 * 而且没有任何提示（b151 立案的同一族：失败必须当场可见）。
 */
function activeFormItem(element: BuildNodeData): void {
  const id = element.formId
  if (id === undefined) {
    modal.msgError(t('build.activateTargetMissing'))
    return
  }
  activeData.value = element
  activeId.value = id
}
function copy(): void {
  dialogVisible.value = true
  showFileName.value = false
  operationType.value = 'copy'
}
function download(): void {
  dialogVisible.value = true
  showFileName.value = true
  operationType.value = 'download'
}
function empty(): void {
  modal
    .confirm(t('build.confirmClear'))
    .then(() => {
      idGlobal.value = 100
      drawingList.value = []
      cleanDrawingDefaultValue()
    })
    .catch((e: unknown) => {
      // P2 修复: 仅忽略用户取消，其他异常打印日志避免静默吞错
      if (e !== 'cancel' && e !== 'close') {
        if (import.meta.env.DEV) console.error('[build/empty]', e)
      }
    })
}

// ---------- b337：未保存离开守卫（与 flow/report 设计器、gen/editTable 同款） ----------
// 立案：画布 `drawingList` 只存在内存（无 localStorage、无后端草稿），而侧栏跳转 / 关页签 /
// 刷新三条路径全无提示。同仓另外三个设计器都接了 `useUnsavedChangesGuard`，唯独这个
// 使用频率同样高的构建器没有——连"清空画布"都做了二次确认，说明这些内容值得保护。
// 快照口径：画布节点 + 表单配置（两者共同决定生成结果）。进入页面时取一次基线，
// 之后每次离开按 JSON 比对；不做自动保存（会与"清空/新建"语义冲突，且跨会话残留旧画布）。
const dirtySnapshot = ref<string>('')
const buildSnapshot = (): string => JSON.stringify({ drawing: drawingList.value, conf: formConf.value })
const isBuildDirty = (): boolean => dirtySnapshot.value !== '' && buildSnapshot() !== dirtySnapshot.value
useUnsavedChangesGuard(isBuildDirty, () => t('common.unsavedConfirm'))

// 基线必须在挂载后取：`initDrawingDefaultValue()` 与 formConf 的共享默认对象都在 setup 期已就位
onMounted(() => {
  dirtySnapshot.value = buildSnapshot()
})

function onEnd(obj: SortableEvent): void {
  // from !== to ⇒ 这次投放换了容器（从左侧面板拖进画布），而不是画布内部换位
  if (obj.from !== obj.to) {
    if (tempActiveData) activeData.value = tempActiveData
    activeId.value = idGlobal.value
  }
}

/**
 * 拖拽转发项（b151）。
 *
 * 这些键**不是** vuedraggable 的 props：库把它们留在 `$attrs` 里，在 `mounted()` 里
 * `createSortableOption({ $attrs, ... })` 原样交给 `Sortable.create()`。此前给它们提供类型的是
 * `src/types/global.d.ts` 里那份 `declare module 'vuedraggable'`，而 `global.d.ts` 是**脚本**——
 * 那句因此是环境模块声明（不合并、整块顶替库自带的 7 个 props 类型），并且抄得不对：
 * `onEnd` 被写成转发项，实际库在 `emits` 里声明了 `end`，Vue 把它当监听器而不是 `$attrs`。
 * 遮蔽锁（`src/types/vueGlobals.guard.test.ts`）判脚本文件不得 declare module 一个解析得到类型的包，
 * 真实树必须 0 处——值域因此只取 `sortablejs` 这一份 `SortableOptions`（同 `AGENTS` ㉘：一件事实两份定义必漂）。
 *
 * `onEnd` 与改造前的模板 `@end="onEnd"` 同义：`v-bind` 对象里的 `onXxx` 走的是同一条 emit 通道，
 * 运行行为一字未变（画布内层 DraggableItem 同理）。
 */
const panelSortable: SortableOptions = {
  group: { name: 'componentsGroup', pull: 'clone', put: false },
  draggable: '.components-item',
  sort: false,
  onEnd
}

/** 画布：接住三块面板克隆来的件，换位动画 340ms（与 DraggableItem 内层同一档） */
const canvasSortable: SortableOptions = {
  animation: 340,
  group: 'componentsGroup'
}

function addComponent(item: BuildNodeData): void {
  const clone = cloneComponent(item)
  if (!clone) return
  drawingList.value.push(clone)
  activeFormItem(clone)
}

function cloneComponent(origin: BuildNodeData): BuildNodeData | undefined {
  const clone = JSON.parse(JSON.stringify(origin)) as BuildNodeData
  clone.formId = ++idGlobal.value
  clone.span = asNumber(formConf.value.span)
  // b477：renderKey 与 formId 同源发号（原 `+new Date()` 在同一 tick 内可能重复，
  // 连续两次添加/复制会撞 key）。发号器严格单调，天然唯一。
  clone.renderKey = clone.formId
  if (!clone.layout) clone.layout = 'colFormItem'
  if (clone.layout === 'colFormItem') {
    clone.vModel = `field${idGlobal.value}`
    if (clone.placeholder !== undefined) {
      clone.placeholder += clone.label ?? ''
    }
    tempActiveData = clone
  } else if (clone.layout === 'rowFormItem') {
    delete clone.label
    clone.componentName = `row${idGlobal.value}`
    clone.gutter = asNumber(formConf.value.gutter)
    tempActiveData = clone
  }
  return tempActiveData
}

function drawingItemCopy(item: BuildNodeData, parent: BuildNodeData[]): void {
  const clone = JSON.parse(JSON.stringify(item)) as BuildNodeData
  createIdAndKey(clone)
  parent.push(clone)
  activeFormItem(clone)
}

/**
 * 给节点（含子孙）重新分配 formId 与 renderKey（b477）。
 *
 * `renderKey` 是模板 v-for 的 key（`DraggableItem.vue`）。原实现用 `+new Date()`：
 * 复制一个含 ≥2 字段的行容器时，`children.map(createIdAndKey)` 在**同一个同步循环**里跑完，
 * 所有子项取到同一个毫秒值 ⇒ 兄弟节点出现重复 key ⇒ 删除其中一个子字段可能删掉另一个、
 * 输入内容串到相邻行。时间戳在同一 tick 内不可能单调，这不是"偶发"而是必然。
 * 改为走 `idGlobal` 发号器（与 `formId`/`vModel` 同一序列），保证严格单调唯一。
 */
function createIdAndKey(item: BuildNodeData): BuildNodeData {
  const id = ++idGlobal.value
  item.formId = id
  item.renderKey = id
  if (item.layout === 'colFormItem') {
    item.vModel = `field${id}`
  } else if (item.layout === 'rowFormItem') {
    item.componentName = `row${id}`
  }
  if (Array.isArray(item.children)) {
    item.children = item.children.map((childItem: BuildNodeData) => createIdAndKey(childItem))
  }
  return item
}

/**
 * 删除画布节点（b477 修两处）：
 * ① 子节点被删时，原实现用**子项下标**去索顶层 `drawingList`，属性面板会切到另一个
 *    顶层组件——用户以为在改刚删位置附近的字段，实际在改别处的 label/placeholder。
 *    改为：删除后优先选同容器内相邻项，容器空了则选其父行容器。
 * ② 容器删空后不得让 `activeData` 指向已脱离画布的对象。
 */
function drawingItemDelete(index: number, parent: BuildNodeData[]): void {
  parent.splice(index, 1)
  nextTick(() => {
    const isTopLevel = parent === drawingList.value
    // 删除中间项时选中前一项；删除首项时选中新的首项
    const newIdx = Math.max(0, Math.min(index - 1, parent.length - 1))
    const next = parent.length > 0 ? parent[newIdx] : undefined
    if (next) {
      activeFormItem(next)
      return
    }
    // 容器已空：回落到顶层画布（若有）；仍为空时保持当前选中不动（与改造前"末项删光"同形）
    if (!isTopLevel && drawingList.value.length > 0) {
      activeFormItem(drawingList.value[Math.min(newIdx, drawingList.value.length - 1)])
    }
  })
}

function tagChange(newTag: BuildNodeData): void {
  const clonedTag = cloneComponent(newTag)
  if (!clonedTag) return
  clonedTag.vModel = activeData.value.vModel
  clonedTag.formId = activeId.value
  clonedTag.span = activeData.value.span
  delete activeData.value.tag
  delete activeData.value.tagIcon
  delete activeData.value.document
  Object.keys(clonedTag).forEach((key) => {
    if (activeData.value[key] !== undefined && typeof activeData.value[key] === typeof clonedTag[key]) {
      clonedTag[key] = activeData.value[key]
    }
  })
  activeData.value = clonedTag
  updateDrawingList(clonedTag, drawingList.value)
}

function updateDrawingList(newTag: BuildNodeData, list: BuildNodeData[]): void {
  const index = list.findIndex((item) => item.formId === activeId.value)
  if (index > -1) {
    list.splice(index, 1, newTag)
  } else {
    list.forEach((item) => {
      if (Array.isArray(item.children)) updateDrawingList(newTag, item.children)
    })
  }
}
function generate(data: GenerateConf): void {
  generateConf.value = data
  nextTick(() => {
    switch (operationType.value) {
      case 'copy':
        execCopy()
        break
      case 'download':
        execDownload(data)
        break
      default:
        break
    }
  })
}

function execDownload(data: GenerateConf): void {
  const codeStr = generateCode()
  const blob = new Blob([codeStr], { type: 'text/plain;charset=utf-8' })
  Download.saveAs(blob, data.fileName!)
}

async function execCopy(): Promise<void> {
  const codeStr = generateCode()
  if (await writeClipboard(codeStr)) {
    ElNotification({ title: t('common.successStatus'), message: t('build.copyCodeSuccess'), type: 'success' })
  } else {
    modal.msgError(t('build.copyCodeFail'))
  }
}
function AssembleFormData(): void {
  formData.value = { fields: JSON.parse(JSON.stringify(drawingList.value)), ...formConf.value }
}
function generateCode(): string {
  if (!generateConf.value) return ''
  const { type } = generateConf.value
  AssembleFormData()
  const script = vueScript(makeUpJs(formData.value, type))
  const html = vueTemplate(makeUpHtml(formData.value, type))
  const css = cssStyle(makeUpCss(formData.value))
  // P2 修复: beautifier 调用包裹 try/catch，避免模板渲染失败导致 copy/download 无反馈
  try {
    return beautifier.html(html + script + css, beautifierConf.html)
  } catch (e) {
    if (import.meta.env.DEV) console.error('[build/generateCode] beautifier failed:', e)
    return html + script + css
  }
}
// 标题改动会同步进占位文案（设计器的既有行为）。`label` 是可选键，所以两侧都可能是
// undefined：原先把形参写成 `string` 是断言，运行期 `placeholder.replace(undefined, '')`
// 会把字面量 "undefined" 当成子串去删（占位文案真含这个词时就被吃掉一段），
// 而末尾再拼上 `undefined` 会把这三个字母写进用户生成的表单里。
watch(
  () => activeData.value.label,
  (val: string | undefined, oldVal: string | undefined) => {
    if (val === undefined || oldVal === undefined) return
    if (activeData.value.placeholder === undefined || !activeData.value.tag || oldActiveId !== activeId.value) {
      return
    }
    activeData.value.placeholder = activeData.value.placeholder.replace(oldVal, '') + val
  }
)
watch(
  activeId,
  (val: number) => {
    oldActiveId = val
  },
  { immediate: true }
)
</script>

<style lang="scss">
// 样式规范豁免说明：本页为三栏拖拽设计器，需覆盖 el-form / el-scrollbar 等第三方组件深层 DOM
// 且依赖 keyframes 与拖拽态级联，Tailwind 工具类与 EP props 无法表达；故保留 SCSS，
// 但整棵树收敛在页面专属类 .build-container 下（不再向全局裸写 .container）。
$lighterBlue: var(--el-color-primary);

.build-container {
  position: relative;
  width: 100%;
  background-color: var(--el-bg-color-overlay);
  height: calc(100vh - 50px - 40px);
  overflow: hidden;

  .left-board {
    width: 260px;
    position: absolute;
    left: 0;
    top: 0;
    height: calc(100vh - 50px - 40px);

    .logo-wrapper {
      position: relative;
      height: 42px;
      border-bottom: 1px solid var(--el-border-color-extra-light);
      box-sizing: border-box;

      .logo {
        position: absolute;
        left: 12px;
        top: 6px;
        line-height: 30px;
        color: var(--el-color-primary);
        font-weight: 600;
        font-size: 17px;
        white-space: nowrap;

        > img {
          width: 30px;
          height: 30px;
          vertical-align: top;
        }

        .github {
          display: inline-block;
          vertical-align: sub;
          margin-left: 15px;

          > img {
            height: 22px;
          }
        }
      }
    }

    .left-scrollbar {
      .el-scrollbar__wrap {
        box-sizing: border-box;
        overflow-x: hidden !important;
        margin-bottom: 0 !important;

        .components-list {
          padding: 8px;
          box-sizing: border-box;
          height: 100%;

          .components-title {
            font-size: 14px;
            // color: #222;
            margin: 6px 2px;

            .svg-icon {
              // color: #666;
              font-size: 18px;
              margin-right: 5px;
            }
          }

          .components-draggable {
            padding-bottom: 20px;

            .components-item {
              display: inline-block;
              width: 48%;
              margin: 1%;

              .components-body {
                padding: 8px 10px;
                background: var(--el-border-color-extra-light);
                font-size: 12px;
                cursor: move;
                border: 1px dashed var(--el-border-color-extra-light);
                border-radius: 3px;

                .svg-icon {
                  // color: #777;
                  font-size: 15px;
                  margin-right: 5px;
                }

                &:hover {
                  border: 1px dashed var(--el-color-primary);
                  color: var(--el-color-primary);

                  .svg-icon {
                    color: var(--el-color-primary);
                  }
                }
              }
            }

            .components-item.sortable-ghost,
            .components-item.sortable-chosen {
              transition: transform 0ms !important;
            }
          }
        }
      }
    }
  }

  .center-board {
    height: calc(100vh - 50px - 40px);
    width: auto;
    margin: 0 350px 0 260px;
    box-sizing: border-box;

    .action-bar {
      position: relative;
      height: 42px;
      padding: 0 15px;
      box-sizing: border-box;
      border: 1px solid var(--el-border-color-extra-light);
      border-top: none;
      border-left: none;
      display: flex;
      align-items: center;
      justify-content: flex-end;

      .delete-btn {
        color: var(--el-color-danger);
      }
    }

    .center-scrollbar {
      height: calc(100vh - 50px - 40px - 42px);
      overflow: hidden;
      border-left: 1px solid var(--el-border-color-extra-light);
      border-right: 1px solid var(--el-border-color-extra-light);
      box-sizing: border-box;

      .el-scrollbar__view {
        overflow-x: hidden;
      }

      .center-board-row {
        padding: 12px 12px 15px 12px;
        box-sizing: border-box;

        & > .el-form {
          // 69 = 12+15+42
          height: calc(100vh - 50px - 40px - 69px);
          flex: 1;

          .drawing-board {
            height: 100%;
            position: relative;

            .components-body {
              padding: 0;
              margin: 0;
              font-size: 0;
            }

            .sortable-ghost {
              position: relative;
              display: block;
              overflow: hidden;

              &::before {
                content: ' ';
                position: absolute;
                left: 0;
                right: 0;
                top: 0;
                height: 3px;
                background: var(--el-color-primary);
                z-index: 2;
              }
            }

            .components-item.sortable-ghost {
              width: 100%;
              height: 60px;
              background: var(--el-border-color-extra-light);
            }

            .active-from-item {
              & > .el-form-item {
                background: var(--el-border-color-extra-light);
                border-radius: 6px;
                transition:
                  background-color 0.25s ease,
                  border-color 0.25s ease,
                  box-shadow 0.25s ease;
              }

              & > .drawing-item-copy,
              & > .drawing-item-delete {
                opacity: 1;
                visibility: visible;
                transform: scale(1);
              }

              & > .component-name {
                color: $lighterBlue;
              }

              .el-input__wrapper {
                box-shadow: 0 0 0 1px var(--el-input-hover-border-color) inset;
              }
            }

            .el-form-item {
              margin-bottom: 15px;
            }
          }

          .drawing-item {
            position: relative;
            cursor: move;

            &.unfocus-bordered:not(.activeFromItem) > div:first-child {
              border: 1px dashed var(--el-border-color);
            }

            .el-form-item {
              padding: 12px 10px;
            }
          }

          .drawing-row-item {
            position: relative;
            cursor: move;
            box-sizing: border-box;
            border: 1px dashed var(--el-border-color);
            border-radius: 3px;
            padding: 0 2px;
            margin-bottom: 15px;

            .drawing-row-item {
              margin-bottom: 2px;
            }

            .el-col {
              margin-top: 22px;
            }

            .el-form-item {
              margin-bottom: 0;
            }

            .drag-wrapper {
              min-height: 80px;
              flex: 1;
              display: flex;
              flex-wrap: wrap;
            }

            &.active-from-item {
              border: 1px dashed $lighterBlue;
            }

            .component-name {
              position: absolute;
              top: 0;
              left: 0;
              font-size: 12px;
              color: var(--el-text-color-placeholder);
              display: inline-block;
              padding: 0 6px;
            }
          }

          .drawing-item,
          .drawing-row-item {
            &:hover {
              & > .el-form-item {
                background: var(--el-border-color-extra-light);
                border-radius: 6px;
              }

              & > .drawing-item-copy,
              & > .drawing-item-delete {
                opacity: 1;
                visibility: visible;
                transform: scale(1);
              }
            }

            & > .drawing-item-copy,
            & > .drawing-item-delete {
              opacity: 0;
              visibility: hidden;
              transform: scale(0.8);
              transition:
                opacity 0.2s ease,
                transform 0.2s ease,
                background-color 0.2s ease,
                color 0.2s ease;
              position: absolute;
              top: -10px;
              width: 22px;
              height: 22px;
              line-height: 22px;
              text-align: center;
              border-radius: 50%;
              font-size: 12px;
              border: 1px solid;
              cursor: pointer;
              z-index: 1;
            }

            & > .drawing-item-copy {
              right: 56px;
              border-color: $lighterBlue;
              color: $lighterBlue;
              background: var(--el-bg-color);

              &:hover {
                background: $lighterBlue;
                color: var(--el-color-white);
                transform: scale(1.1);
              }
            }

            & > .drawing-item-delete {
              right: 24px;
              border-color: var(--el-color-danger);
              color: var(--el-color-danger);
              background: var(--el-bg-color);

              &:hover {
                background: var(--el-color-danger);
                color: var(--el-color-white);
                transform: scale(1.1);
              }
            }
          }

          .empty-info {
            position: absolute;
            top: 46%;
            left: 0;
            right: 0;
            text-align: center;
            font-size: 18px;
            color: var(--el-color-primary-light-5);
            letter-spacing: 4px;
          }
        }
      }
    }
  }
}
</style>

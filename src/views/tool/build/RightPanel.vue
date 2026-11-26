<template>
  <!-- eslint-disable vue/no-mutating-props -->
  <div class="right-board">
    <el-tabs v-model="currentTab" stretch class="center-tabs">
      <!-- v-model 留在这里是对的：`currentTab` 只是**本面板的视图状态**，不进生成代码，
           所以它的值域就取控件自己的 `TabPaneName`（见 script 里的显式声明），
           不需要像配置项那样做域校验。 -->

      <el-tab-pane :label="t('build.rightPanel.tabField')" name="field" />
      <el-tab-pane :label="t('build.rightPanel.tabForm')" name="form" />
    </el-tabs>
    <div class="field-box">
      <a
        class="document-link absolute flex w-[26px] h-[26px] top-0 left-0 cursor-pointer bg-primary z-[1] rounded-br-md justify-center items-center text-white text-lg"
        target="_blank"
        rel="noopener noreferrer"
        :href="documentLink"
        :aria-label="t('build.rightPanel.docLink')"
        :title="t('build.rightPanel.docLink')"
      >
        <el-icon>
          <Link />
        </el-icon>
      </a>
      <el-scrollbar class="right-scrollbar">
        <!-- 组件属性 -->
        <Transition mode="out-in" name="fade-slide">
          <el-form
            v-if="currentTab === 'field' && showField"
            :key="activeData.formId"
            size="default"
            label-width="90px"
            label-position="top"
          >
            <el-form-item v-if="activeData.changeTag" :label="t('build.rightPanel.label.componentType')">
              <el-select
                :aria-label="t('build.rightPanel.label.componentType')"
                v-model="activeData.tagIcon"
                :placeholder="t('build.rightPanel.ph.componentType')"
                :style="{ width: '100%' }"
                @change="tagChange"
              >
                <el-option-group v-for="group in tagList" :key="group.label" :label="group.label">
                  <el-option v-for="item in group.options" :key="item.label" :label="item.label" :value="item.tagIcon">
                    <svg-icon class="node-icon text-text-placeholder mr-2.5" :icon-class="item.tagIcon" />
                    <span>{{ item.label }}</span>
                  </el-option>
                </el-option-group>
              </el-select>
            </el-form-item>
            <el-form-item v-if="activeData.vModel !== undefined" :label="t('build.rightPanel.label.fieldName')">
              <el-input
                v-model="activeData.vModel"
                :placeholder="t('build.rightPanel.ph.fieldName')"
                :aria-label="t('build.rightPanel.ph.fieldName')"
              />
            </el-form-item>
            <el-form-item
              v-if="activeData.componentName !== undefined"
              :label="t('build.rightPanel.label.componentName')"
            >
              {{ activeData.componentName }}
            </el-form-item>
            <el-form-item v-if="activeData.label !== undefined" :label="t('build.rightPanel.label.title')">
              <el-input
                v-model="activeData.label"
                :placeholder="t('build.rightPanel.ph.title')"
                :aria-label="t('build.rightPanel.ph.title')"
              />
            </el-form-item>
            <el-form-item v-if="activeData.placeholder !== undefined" :label="t('build.rightPanel.label.placeholder')">
              <el-input
                v-model="activeData.placeholder"
                :placeholder="t('build.rightPanel.ph.placeholder')"
                :aria-label="t('build.rightPanel.ph.placeholder')"
              />
            </el-form-item>
            <el-form-item
              v-if="activeData['start-placeholder'] !== undefined"
              :label="t('build.rightPanel.label.startPlaceholder')"
            >
              <el-input
                v-model="activeData['start-placeholder']"
                :placeholder="t('build.rightPanel.ph.placeholder')"
                :maxlength="100"
                :aria-label="t('build.rightPanel.ph.placeholder')"
              />
            </el-form-item>
            <el-form-item
              v-if="activeData['end-placeholder'] !== undefined"
              :label="t('build.rightPanel.label.endPlaceholder')"
            >
              <el-input
                v-model="activeData['end-placeholder']"
                :placeholder="t('build.rightPanel.ph.placeholder')"
                :aria-label="t('build.rightPanel.ph.placeholder')"
              />
            </el-form-item>
            <el-form-item v-if="activeData.span !== undefined" :label="t('build.rightPanel.label.span')">
              <!-- 滑块载荷声明是 `Arrayable<number>`（拖动中的数组形态也会发出来），
                   而 span 只能是 1..24 的一个数：读写各走一次归一，数组/空值不写入。 -->
              <el-slider
                :model-value="asNumber(activeData.span)"
                :max="24"
                :min="1"
                :marks="{ 12: '' }"
                @change="onSpanChange"
              />
            </el-form-item>
            <el-form-item v-if="activeData.layout === 'rowFormItem'" :label="t('build.rightPanel.label.gutter')">
              <el-input-number
                v-model="activeData.gutter"
                :min="0"
                :placeholder="t('build.rightPanel.ph.gutter')"
                :aria-label="t('build.rightPanel.ph.gutter')"
              />
            </el-form-item>

            <el-form-item v-if="activeData.justify !== undefined" :label="t('build.rightPanel.label.justify')">
              <el-select
                :aria-label="t('build.rightPanel.label.justify')"
                v-model="activeData.justify"
                :placeholder="t('build.rightPanel.ph.justify')"
                :style="{ width: '100%' }"
              >
                <el-option v-for="item in justifyOptions" :key="item.value" :label="item.label" :value="item.value" />
              </el-select>
            </el-form-item>
            <el-form-item v-if="activeData.align !== undefined" :label="t('build.rightPanel.label.align')">
              <el-radio-group
                :model-value="activeData.align"
                @update:model-value="assignDomain(activeData, 'align', $event, ALIGN_OPTIONS)"
              >
                <el-radio-button value="top">top</el-radio-button>
                <el-radio-button value="middle">middle</el-radio-button>
                <el-radio-button value="bottom">bottom</el-radio-button>
              </el-radio-group>
            </el-form-item>
            <el-form-item v-if="activeData.labelWidth !== undefined" :label="t('build.rightPanel.label.labelWidth')">
              <el-input
                :model-value="asNumber(activeData.labelWidth)"
                @input="activeData.labelWidth = asNumber($event)"
                type="number"
                :placeholder="t('build.rightPanel.ph.labelWidth')"
                :aria-label="t('build.rightPanel.ph.labelWidth')"
              />
            </el-form-item>
            <el-form-item
              v-if="activeData.style && activeData.style.width !== undefined"
              :label="t('build.rightPanel.label.componentWidth')"
            >
              <el-input
                v-model="activeData.style.width"
                :placeholder="t('build.rightPanel.ph.componentWidth')"
                clearable
                :aria-label="t('build.rightPanel.ph.componentWidth')"
              />
            </el-form-item>
            <el-form-item v-if="activeData.vModel !== undefined" :label="t('build.rightPanel.label.defaultValue')">
              <el-input
                :model-value="setDefaultValue(activeData.defaultValue)"
                :placeholder="t('build.rightPanel.ph.defaultValue')"
                @input="onDefaultValueInput"
                :aria-label="t('build.rightPanel.ph.defaultValue')"
              />
            </el-form-item>
            <!-- `activeData` 是带索引签名的 `BuildNodeData`（动态配置项，键与类型由
                 utils/generator/config.js 的配置表决定），按键取值的静态类型只能是 `unknown`。
                 这里与下面 format 一处的读写都走 `asNumber` / `asString` 这一对归一，
                 而不是在模板里写 `as number | undefined`：后者除了是断言，还会被
                 `vue/no-deprecated-filter` 读成 Vue2 的管道过滤器（实测报 3 条 error）。 -->
            <el-form-item v-if="activeData.tag === 'el-checkbox-group'" :label="t('build.rightPanel.label.minChecked')">
              <el-input-number
                :model-value="asNumber(activeData.min)"
                :min="0"
                :placeholder="t('build.rightPanel.ph.minChecked')"
                @input="activeData.min = asNumber($event)"
                :aria-label="t('build.rightPanel.ph.minChecked')"
              />
            </el-form-item>
            <el-form-item v-if="activeData.tag === 'el-checkbox-group'" :label="t('build.rightPanel.label.maxChecked')">
              <el-input-number
                :model-value="asNumber(activeData.max)"
                :min="0"
                :placeholder="t('build.rightPanel.ph.maxChecked')"
                @input="activeData.max = asNumber($event)"
                :aria-label="t('build.rightPanel.ph.maxChecked')"
              />
            </el-form-item>
            <el-form-item v-if="activeData.prepend !== undefined" :label="t('build.rightPanel.label.prepend')">
              <el-input
                v-model="activeData.prepend"
                :placeholder="t('build.rightPanel.ph.prepend')"
                :maxlength="50"
                :aria-label="t('build.rightPanel.ph.prepend')"
              />
            </el-form-item>
            <el-form-item v-if="activeData.append !== undefined" :label="t('build.rightPanel.label.append')">
              <el-input
                v-model="activeData.append"
                :placeholder="t('build.rightPanel.ph.append')"
                :aria-label="t('build.rightPanel.ph.append')"
              />
            </el-form-item>
            <el-form-item
              v-if="activeData['prefix-icon'] !== undefined"
              :label="t('build.rightPanel.label.prefixIcon')"
            >
              <el-input
                v-model="activeData['prefix-icon']"
                :placeholder="t('build.rightPanel.ph.prefixIcon')"
                :aria-label="t('build.rightPanel.ph.prefixIcon')"
              >
                <template #append>
                  <el-button icon="Pointer" @click="openIconsDialog('prefix-icon')">
                    {{ t('build.rightPanel.btn.select') }}
                  </el-button>
                </template>
              </el-input>
            </el-form-item>
            <el-form-item
              v-if="activeData['suffix-icon'] !== undefined"
              :label="t('build.rightPanel.label.suffixIcon')"
            >
              <el-input
                v-model="activeData['suffix-icon']"
                :placeholder="t('build.rightPanel.ph.suffixIcon')"
                :aria-label="t('build.rightPanel.ph.suffixIcon')"
              >
                <template #append>
                  <el-button icon="Pointer" @click="openIconsDialog('suffix-icon')">
                    {{ t('build.rightPanel.btn.select') }}
                  </el-button>
                </template>
              </el-input>
            </el-form-item>
            <el-form-item v-if="activeData.tag === 'el-cascader'" :label="t('build.rightPanel.label.separator')">
              <el-input
                v-model="activeData.separator"
                :placeholder="t('build.rightPanel.ph.separator')"
                :aria-label="t('build.rightPanel.ph.separator')"
              />
            </el-form-item>
            <el-form-item v-if="activeData.autosize !== undefined" :label="t('build.rightPanel.label.minRows')">
              <el-input-number
                v-model="activeData.autosize.minRows"
                :min="1"
                :placeholder="t('build.rightPanel.ph.minRows')"
                :aria-label="t('build.rightPanel.ph.minRows')"
              />
            </el-form-item>
            <el-form-item v-if="activeData.autosize !== undefined" :label="t('build.rightPanel.label.maxRows')">
              <el-input-number
                v-model="activeData.autosize.maxRows"
                :min="1"
                :placeholder="t('build.rightPanel.ph.maxRows')"
                :aria-label="t('build.rightPanel.ph.maxRows')"
              />
            </el-form-item>
            <el-form-item v-if="activeData.min !== undefined" :label="t('build.rightPanel.label.minValue')">
              <el-input-number
                v-model="activeData.min"
                :placeholder="t('build.rightPanel.ph.minValue')"
                :aria-label="t('build.rightPanel.ph.minValue')"
              />
            </el-form-item>
            <el-form-item v-if="activeData.max !== undefined" :label="t('build.rightPanel.label.maxValue')">
              <el-input-number
                v-model="activeData.max"
                :placeholder="t('build.rightPanel.ph.maxValue')"
                :aria-label="t('build.rightPanel.ph.maxValue')"
              />
            </el-form-item>
            <el-form-item v-if="activeData.step !== undefined" :label="t('build.rightPanel.label.step')">
              <el-input-number
                v-model="activeData.step"
                :placeholder="t('build.rightPanel.ph.step')"
                :aria-label="t('build.rightPanel.ph.step')"
              />
            </el-form-item>
            <el-form-item v-if="activeData.tag === 'el-input-number'" :label="t('build.rightPanel.label.precision')">
              <el-input-number
                v-model="activeData.precision"
                :min="0"
                :placeholder="t('build.rightPanel.ph.precision')"
                :aria-label="t('build.rightPanel.ph.precision')"
              />
            </el-form-item>
            <el-form-item
              v-if="activeData.tag === 'el-input-number'"
              :label="t('build.rightPanel.label.controlsPosition')"
            >
              <el-radio-group
                :model-value="activeData['controls-position']"
                @update:model-value="assignDomain(activeData, 'controls-position', $event, CONTROLS_POSITION_OPTIONS)"
              >
                <el-radio-button value="">
                  {{ t('build.rightPanel.radio.controlsDefault') }}
                </el-radio-button>
                <el-radio-button value="right">
                  {{ t('build.rightPanel.radio.controlsRight') }}
                </el-radio-button>
              </el-radio-group>
            </el-form-item>
            <el-form-item v-if="activeData.maxlength !== undefined" :label="t('build.rightPanel.label.maxLength')">
              <el-input
                :model-value="asString(activeData.maxlength)"
                @input="activeData.maxlength = asString($event)"
                :placeholder="t('build.rightPanel.ph.maxLength')"
                :aria-label="t('build.rightPanel.ph.maxLength')"
              >
                <template #append>
                  <span>{{ t('build.rightPanel.chars') }}</span>
                </template>
              </el-input>
            </el-form-item>
            <el-form-item
              v-if="activeData['active-text'] !== undefined"
              :label="t('build.rightPanel.label.activeText')"
            >
              <el-input
                v-model="activeData['active-text']"
                :placeholder="t('build.rightPanel.ph.activeText')"
                :maxlength="50"
                :aria-label="t('build.rightPanel.ph.activeText')"
              />
            </el-form-item>
            <el-form-item
              v-if="activeData['inactive-text'] !== undefined"
              :label="t('build.rightPanel.label.inactiveText')"
            >
              <el-input
                v-model="activeData['inactive-text']"
                :placeholder="t('build.rightPanel.ph.inactiveText')"
                :aria-label="t('build.rightPanel.ph.inactiveText')"
              />
            </el-form-item>
            <el-form-item
              v-if="activeData['active-value'] !== undefined"
              :label="t('build.rightPanel.label.activeValue')"
            >
              <el-input
                :model-value="setDefaultValue(activeData['active-value'])"
                :placeholder="t('build.rightPanel.ph.activeValue')"
                @input="onSwitchValueInput($event, 'active-value')"
                :aria-label="t('build.rightPanel.ph.activeValue')"
              />
            </el-form-item>
            <el-form-item
              v-if="activeData['inactive-value'] !== undefined"
              :label="t('build.rightPanel.label.inactiveValue')"
            >
              <el-input
                :model-value="setDefaultValue(activeData['inactive-value'])"
                :placeholder="t('build.rightPanel.ph.inactiveValue')"
                :maxlength="100"
                @input="onSwitchValueInput($event, 'inactive-value')"
                :aria-label="t('build.rightPanel.ph.inactiveValue')"
              />
            </el-form-item>
            <el-form-item
              v-if="activeData.type !== undefined && 'el-date-picker' === activeData.tag"
              :label="t('build.rightPanel.label.dateType')"
            >
              <el-select
                :aria-label="t('build.rightPanel.label.dateType')"
                v-model="activeData.type"
                :placeholder="t('build.rightPanel.ph.dateType')"
                :style="{ width: '100%' }"
                @change="dateTypeChange"
              >
                <el-option v-for="item in dateOptions" :key="item.value" :label="item.label" :value="item.value" />
              </el-select>
            </el-form-item>
            <el-form-item v-if="activeData.name !== undefined" :label="t('build.rightPanel.label.fileName')">
              <el-input
                v-model="activeData.name"
                :placeholder="t('build.rightPanel.ph.fileName')"
                :aria-label="t('build.rightPanel.ph.fileName')"
              />
            </el-form-item>
            <el-form-item v-if="activeData.accept !== undefined" :label="t('build.rightPanel.label.fileType')">
              <el-select
                :aria-label="t('build.rightPanel.label.fileType')"
                v-model="activeData.accept"
                :placeholder="t('build.rightPanel.ph.fileType')"
                :style="{ width: '100%' }"
                clearable
              >
                <el-option :label="t('build.rightPanel.fileType.image')" value="image/*" />
                <el-option :label="t('build.rightPanel.fileType.video')" value="video/*" />
                <el-option :label="t('build.rightPanel.fileType.audio')" value="audio/*" />
                <el-option label="excel" value=".xls,.xlsx" />
                <el-option label="word" value=".doc,.docx" />
                <el-option label="pdf" value=".pdf" />
                <el-option label="txt" value=".txt" />
              </el-select>
            </el-form-item>
            <el-form-item v-if="activeData.fileSize !== undefined" :label="t('build.rightPanel.label.fileSize')">
              <el-input
                :model-value="asNumber(activeData.fileSize)"
                @input="activeData.fileSize = asNumber($event)"
                :placeholder="t('build.rightPanel.ph.fileSize')"
                :aria-label="t('build.rightPanel.ph.fileSize')"
              >
                <template #append>
                  <el-select
                    :aria-label="t('build.rightPanel.label.sizeUnit')"
                    v-model="activeData.sizeUnit"
                    :style="{ width: '66px' }"
                  >
                    <el-option label="KB" value="KB" />
                    <el-option label="MB" value="MB" />
                    <el-option label="GB" value="GB" />
                  </el-select>
                </template>
              </el-input>
            </el-form-item>
            <el-form-item v-if="activeData.action !== undefined" :label="t('build.rightPanel.label.action')">
              <el-input
                v-model="activeData.action"
                :placeholder="t('build.rightPanel.ph.action')"
                clearable
                :aria-label="t('build.rightPanel.ph.action')"
              />
            </el-form-item>
            <el-form-item v-if="activeData['list-type'] !== undefined" :label="t('build.rightPanel.label.listType')">
              <el-radio-group
                :model-value="activeData['list-type']"
                size="small"
                @update:model-value="assignDomain(activeData, 'list-type', $event, LIST_TYPE_OPTIONS)"
              >
                <el-radio-button value="text">text</el-radio-button>
                <el-radio-button value="picture">picture</el-radio-button>
                <el-radio-button value="picture-card">picture-card</el-radio-button>
              </el-radio-group>
            </el-form-item>
            <el-form-item
              v-if="activeData.buttonText !== undefined && 'picture-card' !== activeData['list-type']"
              :label="t('build.rightPanel.label.buttonText')"
            >
              <el-input
                v-model="activeData.buttonText"
                :placeholder="t('build.rightPanel.ph.buttonText')"
                :aria-label="t('build.rightPanel.ph.buttonText')"
              />
            </el-form-item>
            <el-form-item
              v-if="activeData['range-separator'] !== undefined"
              :label="t('build.rightPanel.label.rangeSeparator')"
            >
              <el-input
                v-model="activeData['range-separator']"
                :placeholder="t('build.rightPanel.ph.rangeSeparator')"
                :aria-label="t('build.rightPanel.ph.rangeSeparator')"
              />
            </el-form-item>
            <el-form-item
              v-if="activeData['picker-options'] !== undefined"
              :label="t('build.rightPanel.label.pickerOptions')"
            >
              <el-input
                v-model="activeData['picker-options'].selectableRange"
                :placeholder="t('build.rightPanel.ph.pickerOptions')"
                :aria-label="t('build.rightPanel.ph.pickerOptions')"
              />
            </el-form-item>
            <el-form-item v-if="activeData.format !== undefined" :label="t('build.rightPanel.label.format')">
              <el-input
                :model-value="asString(activeData.format)"
                :placeholder="t('build.rightPanel.ph.format')"
                :maxlength="100"
                @input="setTimeValue($event)"
                :aria-label="t('build.rightPanel.ph.format')"
              />
            </el-form-item>
            <!-- `tag` 在类型层是可选的（布局容器不带它），而 `indexOf` 只接受 string：
                 先判存在再比，而不是把 `undefined` 塞进去让类型层闭眼。 -->
            <template
              v-if="
                activeData.tag !== undefined &&
                ['el-checkbox-group', 'el-radio-group', 'el-select'].indexOf(activeData.tag) > -1
              "
            >
              <el-divider>{{ t('build.rightPanel.options') }}</el-divider>
              <draggable v-bind="optionSortable" :list="activeData.options" :item-key="stableRowKey">
                <template #item="{ element, index }">
                  <!-- b189：键必须按对象身份发号，不能用就地编辑的 label——否则每敲一键就重建
                       整个选项行导致失焦，两个空 label 还会撞重复 key。stableRowKey 不写对象
                       属性，不进 JSON.stringify，生成代码/存档形状零漂移。 -->
                  <div :key="stableRowKey(element)" class="select-item flex border border-dashed box-border">
                    <div
                      class="select-line-icon option-drag leading-8 text-[22px] px-1 text-text-secondary cursor-move"
                    >
                      <i class="el-icon-s-operation" />
                    </div>
                    <el-input
                      v-model="element.label"
                      :placeholder="t('build.rightPanel.ph.optionName')"
                      size="small"
                      :aria-label="t('build.rightPanel.ph.optionName')"
                    />
                    <el-input
                      :placeholder="t('build.rightPanel.ph.optionValue')"
                      size="small"
                      :model-value="element.value"
                      @input="setOptionValue(element, $event)"
                      :aria-label="t('build.rightPanel.ph.optionValue')"
                    />
                    <div
                      class="close-btn select-line-icon leading-8 text-[22px] px-1 text-text-secondary"
                      role="button"
                      tabindex="0"
                      :aria-label="t('common.delete')"
                      :title="t('common.delete')"
                      @click="activeData.options?.splice(index, 1)"
                      @keydown.enter.prevent="activeData.options?.splice(index, 1)"
                      @keydown.space.prevent="activeData.options?.splice(index, 1)"
                    >
                      <el-icon>
                        <Remove />
                      </el-icon>
                    </div>
                  </div>
                </template>
              </draggable>
              <div>
                <el-button icon="CirclePlus" class="ml-2 mt-2.5" text bg type="primary" @click="addSelectItem">
                  {{ t('build.rightPanel.btn.addOption') }}
                </el-button>
              </div>
              <el-divider />
            </template>

            <template v-if="activeData.tag !== undefined && ['el-cascader'].indexOf(activeData.tag) > -1">
              <el-divider>{{ t('build.rightPanel.options') }}</el-divider>
              <el-form-item :label="t('build.rightPanel.label.dataType')">
                <el-radio-group
                  :model-value="activeData.dataType"
                  size="small"
                  @update:model-value="assignDomain(activeData, 'dataType', $event, DATA_TYPE_OPTIONS)"
                >
                  <el-radio-button value="dynamic">
                    {{ t('build.rightPanel.radio.dataTypeDynamic') }}
                  </el-radio-button>
                  <el-radio-button value="static">
                    {{ t('build.rightPanel.radio.dataTypeStatic') }}
                  </el-radio-button>
                </el-radio-group>
              </el-form-item>

              <template v-if="activeData.dataType === 'dynamic'">
                <el-form-item :label="t('build.rightPanel.label.labelKey')">
                  <el-input
                    v-model="activeData.labelKey"
                    :placeholder="t('build.rightPanel.ph.labelKey')"
                    :aria-label="t('build.rightPanel.ph.labelKey')"
                  />
                </el-form-item>
                <el-form-item :label="t('build.rightPanel.label.valueKey')">
                  <el-input
                    v-model="activeData.valueKey"
                    :placeholder="t('build.rightPanel.ph.valueKey')"
                    :aria-label="t('build.rightPanel.ph.valueKey')"
                  />
                </el-form-item>
                <el-form-item :label="t('build.rightPanel.label.childrenKey')">
                  <el-input
                    v-model="activeData.childrenKey"
                    :placeholder="t('build.rightPanel.ph.childrenKey')"
                    :aria-label="t('build.rightPanel.ph.childrenKey')"
                  />
                </el-form-item>
              </template>

              <el-tree
                v-if="activeData.dataType === 'static'"
                draggable
                :data="activeData.options"
                node-key="id"
                :expand-on-click-node="false"
                :render-content="renderContent"
              />
              <div v-if="activeData.dataType === 'static'">
                <el-button icon="CirclePlus" class="ml-0 mt-2.5" type="primary" text bg @click="addTreeItem">
                  {{ t('build.rightPanel.btn.addParent') }}
                </el-button>
              </div>
              <el-divider />
            </template>

            <el-form-item v-if="activeData.optionType !== undefined" :label="t('build.rightPanel.label.optionType')">
              <el-radio-group
                :model-value="activeData.optionType"
                @update:model-value="assignDomain(activeData, 'optionType', $event, OPTION_TYPE_OPTIONS)"
              >
                <el-radio-button value="default">
                  {{ t('build.rightPanel.radio.optionDefault') }}
                </el-radio-button>
                <el-radio-button value="button">
                  {{ t('build.rightPanel.radio.optionButton') }}
                </el-radio-button>
              </el-radio-group>
            </el-form-item>
            <el-form-item
              v-if="activeData['active-color'] !== undefined"
              :label="t('build.rightPanel.label.activeColor')"
            >
              <el-color-picker v-model="activeData['active-color']" />
            </el-form-item>
            <el-form-item
              v-if="activeData['inactive-color'] !== undefined"
              :label="t('build.rightPanel.label.inactiveColor')"
            >
              <el-color-picker v-model="activeData['inactive-color']" />
            </el-form-item>

            <!-- 开关类配置项一律 `:model-value` + `assignSwitch`（写侧唯一出口，见 activeValue.ts）：
                 el-switch 声明的载荷是 `boolean | string | number`，`v-model` 会把后两种也写进配置，
                 而生成器与 `html.js` 只按布尔语义产出 `:allow-half="true"` 这类代码。 -->
            <el-form-item v-if="activeData['allow-half'] !== undefined" :label="t('build.rightPanel.label.allowHalf')">
              <el-switch
                :model-value="asBoolean(activeData['allow-half'])"
                @update:model-value="assignSwitch(activeData, 'allow-half', $event)"
              />
            </el-form-item>
            <el-form-item v-if="activeData['show-text'] !== undefined" :label="t('build.rightPanel.label.showText')">
              <el-switch
                :model-value="asBoolean(activeData['show-text'])"
                @update:model-value="assignSwitch(activeData, 'show-text', $event)"
                @change="rateTextChange"
              />
            </el-form-item>
            <el-form-item v-if="activeData['show-score'] !== undefined" :label="t('build.rightPanel.label.showScore')">
              <el-switch
                :model-value="asBoolean(activeData['show-score'])"
                @update:model-value="assignSwitch(activeData, 'show-score', $event)"
                @change="rateScoreChange"
              />
            </el-form-item>
            <el-form-item v-if="activeData['show-stops'] !== undefined" :label="t('build.rightPanel.label.showStops')">
              <el-switch
                :model-value="asBoolean(activeData['show-stops'])"
                @update:model-value="assignSwitch(activeData, 'show-stops', $event)"
              />
            </el-form-item>
            <el-form-item v-if="activeData.range !== undefined" :label="t('build.rightPanel.label.range')">
              <el-switch
                :model-value="asBoolean(activeData.range)"
                @update:model-value="assignSwitch(activeData, 'range', $event)"
                @change="rangeChange"
              />
            </el-form-item>
            <el-form-item
              v-if="activeData.border !== undefined && activeData.optionType === 'default'"
              :label="t('build.rightPanel.label.border')"
            >
              <el-switch
                :model-value="asBoolean(activeData.border)"
                @update:model-value="assignSwitch(activeData, 'border', $event)"
              />
            </el-form-item>
            <el-form-item v-if="activeData.tag === 'el-color-picker'" :label="t('build.rightPanel.label.colorFormat')">
              <el-select
                :aria-label="t('build.rightPanel.label.colorFormat')"
                v-model="activeData['color-format']"
                :placeholder="t('build.rightPanel.ph.colorFormat')"
                :style="{ width: '100%' }"
                @change="colorFormatChange"
              >
                <el-option
                  v-for="item in colorFormatOptions"
                  :key="item.value"
                  :label="item.label"
                  :value="item.value"
                />
              </el-select>
            </el-form-item>
            <el-form-item
              v-if="
                activeData.size !== undefined &&
                (activeData.optionType === 'button' || activeData.border || activeData.tag === 'el-color-picker')
              "
              :label="t('build.rightPanel.label.size')"
            >
              <el-radio-group
                :model-value="activeData.size"
                @update:model-value="assignDomain(activeData, 'size', $event, NODE_SIZE_OPTIONS)"
              >
                <el-radio-button value="large">
                  {{ t('build.rightPanel.radio.sizeLarge') }}
                </el-radio-button>
                <el-radio-button value="default">
                  {{ t('build.rightPanel.radio.sizeDefault') }}
                </el-radio-button>
                <el-radio-button value="small">
                  {{ t('build.rightPanel.radio.sizeSmall') }}
                </el-radio-button>
              </el-radio-group>
            </el-form-item>
            <el-form-item
              v-if="activeData['show-word-limit'] !== undefined"
              :label="t('build.rightPanel.label.showWordLimit')"
            >
              <el-switch
                :model-value="asBoolean(activeData['show-word-limit'])"
                @update:model-value="assignSwitch(activeData, 'show-word-limit', $event)"
              />
            </el-form-item>
            <el-form-item v-if="activeData.tag === 'el-input-number'" :label="t('build.rightPanel.label.stepStrictly')">
              <el-switch
                :model-value="asBoolean(activeData['step-strictly'])"
                @update:model-value="assignSwitch(activeData, 'step-strictly', $event)"
              />
            </el-form-item>
            <el-form-item v-if="activeData.tag === 'el-cascader'" :label="t('build.rightPanel.label.multipleCascade')">
              <el-switch
                :model-value="asBoolean(activeData.props?.props?.multiple)"
                @update:model-value="onCascadeMultiple"
              />
            </el-form-item>
            <el-form-item v-if="activeData.tag === 'el-cascader'" :label="t('build.rightPanel.label.showAllLevels')">
              <el-switch
                :model-value="asBoolean(activeData['show-all-levels'])"
                @update:model-value="assignSwitch(activeData, 'show-all-levels', $event)"
              />
            </el-form-item>
            <el-form-item v-if="activeData.tag === 'el-cascader'" :label="t('build.rightPanel.label.filterable')">
              <el-switch
                :model-value="asBoolean(activeData.filterable)"
                @update:model-value="assignSwitch(activeData, 'filterable', $event)"
              />
            </el-form-item>
            <el-form-item v-if="activeData.clearable !== undefined" :label="t('build.rightPanel.label.clearable')">
              <el-switch
                :model-value="asBoolean(activeData.clearable)"
                @update:model-value="assignSwitch(activeData, 'clearable', $event)"
              />
            </el-form-item>
            <el-form-item v-if="activeData.showTip !== undefined" :label="t('build.rightPanel.label.showTip')">
              <el-switch
                :model-value="asBoolean(activeData.showTip)"
                @update:model-value="assignSwitch(activeData, 'showTip', $event)"
              />
            </el-form-item>
            <el-form-item v-if="activeData.multiple !== undefined" :label="t('build.rightPanel.label.multiple')">
              <el-switch
                :model-value="asBoolean(activeData.multiple)"
                @update:model-value="assignSwitch(activeData, 'multiple', $event)"
              />
            </el-form-item>
            <el-form-item
              v-if="activeData['auto-upload'] !== undefined"
              :label="t('build.rightPanel.label.autoUpload')"
            >
              <el-switch
                :model-value="asBoolean(activeData['auto-upload'])"
                @update:model-value="assignSwitch(activeData, 'auto-upload', $event)"
              />
            </el-form-item>
            <el-form-item v-if="activeData.readonly !== undefined" :label="t('build.rightPanel.label.readonly')">
              <el-switch
                :model-value="asBoolean(activeData.readonly)"
                @update:model-value="assignSwitch(activeData, 'readonly', $event)"
              />
            </el-form-item>
            <el-form-item v-if="activeData.disabled !== undefined" :label="t('build.rightPanel.label.disabled')">
              <el-switch
                :model-value="asBoolean(activeData.disabled)"
                @update:model-value="assignSwitch(activeData, 'disabled', $event)"
              />
            </el-form-item>
            <el-form-item v-if="activeData.tag === 'el-select'" :label="t('build.rightPanel.label.filterableSelect')">
              <el-switch
                :model-value="asBoolean(activeData.filterable)"
                @update:model-value="assignSwitch(activeData, 'filterable', $event)"
              />
            </el-form-item>
            <el-form-item v-if="activeData.tag === 'el-select'" :label="t('build.rightPanel.label.multipleSelect')">
              <el-switch
                :model-value="asBoolean(activeData.multiple)"
                @update:model-value="assignSwitch(activeData, 'multiple', $event)"
                @change="multipleChange"
              />
            </el-form-item>
            <el-form-item v-if="activeData.required !== undefined" :label="t('build.rightPanel.label.required')">
              <el-switch
                :model-value="asBoolean(activeData.required)"
                @update:model-value="assignSwitch(activeData, 'required', $event)"
              />
            </el-form-item>

            <template v-if="activeData.layoutTree">
              <el-divider>{{ t('build.rightPanel.layoutTree') }}</el-divider>
              <el-tree :data="[activeData]" :props="layoutTreeProps" node-key="renderKey" default-expand-all draggable>
                <template #default="{ node, data }">
                  <span class="node-label text-sm">
                    <svg-icon class="node-icon text-text-placeholder mr-1" :icon-class="data.tagIcon" />
                    {{ node.label }}
                  </span>
                </template>
              </el-tree>
            </template>

            <template v-if="activeData.layout === 'colFormItem'">
              <el-divider>{{ t('build.rightPanel.regexValidate') }}</el-divider>
              <!-- b189：同选项列表——pattern 是在这里就地编辑的字段，不能当 key。 -->
              <div
                v-for="(item, index) in activeData.regList"
                :key="stableRowKey(item)"
                class="reg-item py-3 px-1.5 relative rounded"
              >
                <span
                  class="close-btn"
                  role="button"
                  tabindex="0"
                  :aria-label="t('common.delete')"
                  :title="t('common.delete')"
                  @click="activeData.regList?.splice(index, 1)"
                  @keydown.enter.prevent="activeData.regList?.splice(index, 1)"
                  @keydown.space.prevent="activeData.regList?.splice(index, 1)"
                >
                  <el-icon>
                    <Close />
                  </el-icon>
                </span>
                <el-form-item :label="t('build.rightPanel.label.expression')">
                  <el-input
                    v-model="item.pattern"
                    :placeholder="t('build.rightPanel.ph.pattern')"
                    :maxlength="255"
                    :aria-label="t('build.rightPanel.ph.pattern')"
                  />
                </el-form-item>
                <el-form-item :label="t('build.rightPanel.label.errorTip')" class="mb-0">
                  <el-input
                    v-model="item.message"
                    :placeholder="t('build.rightPanel.ph.errorTip')"
                    :aria-label="t('build.rightPanel.ph.errorTip')"
                  />
                </el-form-item>
              </div>
              <div>
                <el-button icon="CirclePlus" class="ml-0 mt-2.5" type="primary" text bg @click="addReg">
                  {{ t('build.rightPanel.btn.addRule') }}
                </el-button>
              </div>
            </template>
          </el-form>
        </Transition>
        <!-- 表单属性 -->
        <Transition name="fade-slide">
          <form-props-panel v-if="currentTab === 'form'" :form-conf="formConf" />
        </Transition>
      </el-scrollbar>
    </div>
    <icons-dialog v-model="iconsVisible" :current="currentIconName" @select="setIcon" />
    <treeNode-dialog v-model="dialogVisible" @commit="addNode" />
  </div>
</template>

<script setup lang="ts">
/* eslint-disable vue/no-mutating-props */
// 表单构建器属性面板：Vue 2 风格直接修改 props，activeData 用 BuildNodeData 最小约束
// （动态字段经索引签名放行，就地修改为既有且有意设计，见 types.ts 说明）。
import draggable from 'vuedraggable'
// 选项列表的拖拽转发项（`animation` / `group` / `handle` 经 `$attrs` 交给 `Sortable.create()`，
// 不在库的 props 里）。值域只取 `sortablejs` 的 `SortableOptions` 这一份——为什么不再由
// `global.d.ts` 里的 `declare module 'vuedraggable'` 提供，见 `tool/build/index.vue::panelSortable` 的注释。
import type { SortableOptions } from 'sortablejs'
import { isNumberStr } from '@/utils/index'
import IconsDialog from './IconsDialog.vue'
import TreeNodeDialog from './TreeNodeDialog.vue'
import FormPropsPanel from './FormPropsPanel.vue'
import {
  createDateTimeFormat,
  createDateTypeOptions,
  createDateRangeTypeOptions,
  createColorFormatOptions,
  createJustifyOptions,
  createTagList
} from './rightPanelOptions'
import { inputComponents, selectComponents } from '@/utils/generator/config'
import { useTreeNode } from './useTreeNode'
import { asBoolean, asNumber, asString, assignDomain, assignSwitch } from './activeValue'
import { stableRowKey } from './stableRowKey'
import {
  ALIGN_OPTIONS,
  CONTROLS_POSITION_OPTIONS,
  DATA_TYPE_OPTIONS,
  LIST_TYPE_OPTIONS,
  NODE_SIZE_OPTIONS,
  OPTION_TYPE_OPTIONS
} from './types'
import type { BuildFormConf, BuildNodeData } from './types'

const { t } = useI18n()
const idGlobal = defineModel<number>('idGlobal', { default: 100 })
// b210：工厂回调形态的 i18n 冻结——computed 每次重算都重新注入 t()，切语言跟随 locale。
// 直接写 createDateTimeFormat((key)=>t(key)) 会在 setup 期求值成字符串快照（周格式串被写进生成配置）。
const dateTimeFormat = computed(() => createDateTimeFormat((key) => t(key)))
const props = defineProps<{
  showField: boolean
  activeData: BuildNodeData
  formConf: BuildFormConf
}>()

/** 选项列表（checkbox/radio/select 的候选项）拖拽排序的转发项，与改造前的模板属性逐字等价 */
const optionSortable: SortableOptions = {
  animation: 340,
  group: 'selectItem',
  handle: '.option-drag'
}

const data = reactive({
  // 页签是**本面板的视图状态**（不进生成代码），所以值域就取控件自己的 `TabPaneName`；
  // 裸写字面量会被推断成 `'field'`，el-tabs 写侧的 `string | number` 就接不上了。
  currentTab: 'field' as string | number,
  iconsVisible: false,
  // 图标对话框当前绑定的字段名（`v-model` 对应的键）。原先写成裸 `null`，`reactive` 把它的类型
  // 推断成 `null` ⇒ 后面 `currentIconModel.value = model` 与 `activeData[currentIconModel]`
  // 一条都过不了 `vue-tsc`（本轮报错把它暴露出来）。显式给 `string | null` 才是这里的真实语义。
  currentIconModel: null as string | null,
  // b210：computed 包住工厂调用，切语言时随 locale 重算（reactive 自动解包，消费处 .value 不变）
  dateTypeOptions: computed(() => createDateTypeOptions((key) => t(key))),
  dateRangeTypeOptions: computed(() => createDateRangeTypeOptions((key) => t(key))),
  colorFormatOptions: createColorFormatOptions(),
  justifyOptions: createJustifyOptions(),
  layoutTreeProps: {
    label(data: BuildNodeData, _node: unknown) {
      return data.componentName || `${data.label}: ${data.vModel}`
    }
  }
})

const {
  currentTab,
  iconsVisible,
  currentIconModel,
  dateTypeOptions,
  dateRangeTypeOptions,
  colorFormatOptions,
  justifyOptions,
  layoutTreeProps
} = toRefs(data)

// 树节点编辑逻辑（节点对话框状态与增删操作；append/remove 仅在使用树内 renderContent 的闭包中使用）
const { currentNode, dialogVisible, renderContent, addNode } = useTreeNode(idGlobal)

const documentLink = computed<string>(
  () => props.activeData.document || 'https://element-plus.org/zh-CN/guide/installation'
)

// 打开图标对话框时那个字段的**当前值**（用来高亮已选图标）。图标类字段（`prefix-icon` /
// `suffix-icon` / `active-text`）在配置表里播种为字符串，`setIcon` 也只写字符串；
// 这里仍走 `asString` 而不是断言：手工导入的配置里那个键可能是任何形状，
// 断言只骗过编译器，归一函数在"形状不对"时给出可预期的 undefined（选择框显示为空）。
const currentIconName = computed<string | undefined>(() => {
  const model = currentIconModel.value
  return model === null ? undefined : asString(props.activeData[model])
})

const dateOptions = computed(() => {
  if (props.activeData.type !== undefined && props.activeData.tag === 'el-date-picker') {
    if (props.activeData['start-placeholder'] === undefined) {
      return dateTypeOptions.value
    }
    return dateRangeTypeOptions.value
  }
  return []
})

// b210：computed 形态，模板 v-for 自动解包，切语言跟随 locale
const tagList = computed(() => createTagList((key) => t(key)))

const emit = defineEmits<{ 'tag-change': [target: BuildNodeData] }>()

function addReg(): void {
  if (!props.activeData.regList) {
    props.activeData.regList = []
  }
  props.activeData.regList.push({
    pattern: '',
    message: ''
  })
}
function addSelectItem(): void {
  if (!props.activeData.options) {
    props.activeData.options = []
  }
  props.activeData.options.push({
    label: '',
    value: ''
  })
}

function addTreeItem(): void {
  idGlobal.value++
  dialogVisible.value = true
  // 必须是 `options` **这一个数组引用**：TreeNodeDialog 提交后 addNode() 往它 push，
  // 写成 `?? []` 会在缺键时把新节点推进一个临时数组（看着加上了、刷新就没）。
  // 级联模板始终播种了 options，缺键只可能来自手工导入的配置——此时保持 null，
  // 由 addNode() 的失败分支给出可见提示（见 useTreeNode.ts）。
  currentNode.value = props.activeData.options ?? null
}

function setOptionValue(item: { value: unknown }, val: string): void {
  item.value = isNumberStr(val) ? +val : val
}
function setDefaultValue(val: unknown): string {
  // `undefined` / `null` 表示「没有默认值」（config.js 的种子），显示成字面 "undefined"/"null"
  // 会被用户当成已有内容续写（"undefinedX"）并固化进生成配置。空框才是未设置的呈现。
  // 布尔不在此列：开关的 active-value / inactive-value 种子是 true/false，必须照常显示。
  if (val === undefined || val === null) {
    return ''
  }
  if (Array.isArray(val)) {
    return val.join(',')
  }
  if (['string', 'number'].indexOf(typeof val) > -1) {
    return String(val)
  }
  if (typeof val === 'boolean') {
    return `${val}`
  }
  return String(val)
}

function onDefaultValueInput(str: string): void {
  // 与 setDefaultValue 的空框口径对称：清空即回到「未设置」(undefined，与 config.js 种子同形)，
  // 不留在原地变成空串、也不把旧数组/布尔值悄悄留住。
  if (str === '') {
    props.activeData.defaultValue = undefined
    return
  }
  if (Array.isArray(props.activeData.defaultValue)) {
    // 数组
    props.activeData.defaultValue = str.split(',').map((val) => (isNumberStr(val) ? +val : val))
  } else if (['true', 'false'].indexOf(str) > -1) {
    // 布尔
    props.activeData.defaultValue = JSON.parse(str)
  } else {
    // 字符串和数字
    props.activeData.defaultValue = isNumberStr(str) ? +str : str
  }
}

function onSwitchValueInput(val: string, name: string): void {
  if (['true', 'false'].indexOf(val) > -1) {
    props.activeData[name] = JSON.parse(val)
  } else {
    props.activeData[name] = isNumberStr(val) ? +val : val
  }
}

function setTimeValue(val: string, type?: string): void {
  const valueFormat = type === 'week' ? dateTimeFormat.value.date : val
  props.activeData.defaultValue = null
  props.activeData['value-format'] = valueFormat
  props.activeData.format = val
}

function onSpanChange(val: unknown): void {
  const span = asNumber(val)
  // 域外载荷（数组 / 空值 / 非数字）一律不写：把"形状不对"折成一个数字，
  // 配置里就会出现屏幕上没有的栅格宽度。
  if (span === undefined) return
  props.activeData.span = span
  props.formConf.span = span
}

function multipleChange(val: unknown): void {
  const bool = asBoolean(val)
  if (bool === undefined) return
  props.activeData.defaultValue = bool ? [] : ''
}

/** 级联「多选」藏在 `props.props` 两层里：取不到那一层就不写，而不是凭空造一个对象 */
function onCascadeMultiple(val: unknown): void {
  const holder = props.activeData.props?.props
  if (holder) assignSwitch(holder, 'multiple', val)
}

function dateTypeChange(val: string): void {
  setTimeValue(dateTimeFormat.value[val], val)
}

function rangeChange(val: unknown): void {
  const bool = asBoolean(val)
  if (bool === undefined) return
  props.activeData.defaultValue = bool ? [props.activeData.min, props.activeData.max] : props.activeData.min
}

function rateTextChange(val: unknown): void {
  if (asBoolean(val)) props.activeData['show-score'] = false
}

function rateScoreChange(val: unknown): void {
  if (asBoolean(val)) props.activeData['show-text'] = false
}

function colorFormatChange(val: string): void {
  props.activeData.defaultValue = null
  props.activeData['show-alpha'] = val.indexOf('a') > -1
  props.activeData.renderKey = +new Date() // 更新renderKey,重新渲染该组件
}

function openIconsDialog(model: string): void {
  iconsVisible.value = true
  currentIconModel.value = model
}

function setIcon(val: string): void {
  if (currentIconModel.value) {
    props.activeData[currentIconModel.value] = val
  }
}

function tagChange(tagIcon: string): void {
  let target: BuildNodeData | undefined
  target = inputComponents.find((item) => item.tagIcon === tagIcon)
  if (!target) {
    target = selectComponents.find((item) => item.tagIcon === tagIcon)
  }
  if (target) {
    emit('tag-change', target)
  }
}
</script>

<style lang="scss" scoped>
.right-board {
  width: 350px;
  position: absolute;
  right: 0;
  top: 0;
  padding-top: 3px;

  &:deep() {
    .el-tabs__header {
      margin: 0;
    }

    .el-input-group__append .el-button {
      display: inline-flex;
    }
  }

  .field-box {
    position: relative;
    height: calc(100vh - 50px - 40px - 42px);
    box-sizing: border-box;
    overflow: hidden;
  }

  .el-scrollbar {
    height: 100%;

    &:deep() {
      .el-scrollbar__view {
        padding: 30px 20px;
      }
    }
  }
}

.reg-item {
  background: var(--el-border-color-extra-light);

  .close-btn {
    position: absolute;
    right: -6px;
    top: -6px;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 16px;
    height: 16px;
    line-height: 16px;
    background: var(--el-overlay-color-light);
    border-radius: 50%;
    color: var(--el-color-white);
    z-index: 1;
    cursor: pointer;
    font-size: 12px;
  }
}

.select-item {
  border-color: var(--el-bg-color);

  & .close-btn {
    cursor: pointer;
    color: var(--el-color-danger);
  }

  & .el-input + .el-input {
    margin-left: 4px;
  }
}

.select-item + .select-item {
  margin-top: 4px;
}

.select-item.sortable-chosen {
  border: 1px dashed var(--el-color-primary);
}

.time-range {
  .el-date-editor {
    width: 227px;
  }

  :deep() {
    .el-icon-time {
      display: none;
    }
  }
}

.custom-tree-node {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 14px;
  padding-right: 8px;
}
</style>

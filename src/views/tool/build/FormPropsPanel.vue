<template>
  <el-form label-width="90px" label-position="top">
    <el-form-item :label="t('build.rightPanel.label.formRef')">
      <el-input
        v-model="formConf.formRef"
        :placeholder="t('build.rightPanel.ph.formRef')"
        :maxlength="50"
        :aria-label="t('build.rightPanel.ph.formRef')"
      />
    </el-form-item>
    <el-form-item :label="t('build.rightPanel.label.formModel')">
      <el-input
        v-model="formConf.formModel"
        :placeholder="t('build.rightPanel.ph.formModel')"
        :aria-label="t('build.rightPanel.ph.formModel')"
      />
    </el-form-item>
    <el-form-item :label="t('build.rightPanel.label.formRules')">
      <el-input
        v-model="formConf.formRules"
        :placeholder="t('build.rightPanel.ph.formRules')"
        :aria-label="t('build.rightPanel.ph.formRules')"
      />
    </el-form-item>
    <el-form-item :label="t('build.rightPanel.label.formSize')">
      <el-radio-group
        :model-value="formConf.size"
        @update:model-value="assignDomain(formConf, 'size', $event, NODE_SIZE_OPTIONS)"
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
    <el-form-item :label="t('build.rightPanel.label.labelPosition')">
      <el-radio-group
        :model-value="formConf.labelPosition"
        @update:model-value="assignDomain(formConf, 'labelPosition', $event, LABEL_POSITION_OPTIONS)"
      >
        <el-radio-button value="left">
          {{ t('build.rightPanel.radio.labelLeft') }}
        </el-radio-button>
        <el-radio-button value="right">
          {{ t('build.rightPanel.radio.labelRight') }}
        </el-radio-button>
        <el-radio-button value="top">
          {{ t('build.rightPanel.radio.labelTop') }}
        </el-radio-button>
      </el-radio-group>
    </el-form-item>
    <el-form-item :label="t('build.rightPanel.label.formLabelWidth')">
      <el-input-number
        v-model="formConf.labelWidth"
        :placeholder="t('build.rightPanel.ph.formLabelWidth')"
        :aria-label="t('build.rightPanel.ph.formLabelWidth')"
      />
    </el-form-item>
    <el-form-item :label="t('build.rightPanel.label.formGutter')">
      <el-input-number
        v-model="formConf.gutter"
        :min="0"
        :placeholder="t('build.rightPanel.ph.formGutter')"
        :aria-label="t('build.rightPanel.ph.formGutter')"
      />
    </el-form-item>
    <el-form-item :label="t('build.rightPanel.label.formDisabled')">
      <el-switch
        :model-value="asBoolean(formConf.disabled)"
        @update:model-value="assignSwitch(formConf, 'disabled', $event)"
      />
    </el-form-item>
    <el-form-item :label="t('build.rightPanel.label.formBtns')">
      <el-switch
        :model-value="asBoolean(formConf.formBtns)"
        @update:model-value="assignSwitch(formConf, 'formBtns', $event)"
      />
    </el-form-item>
    <el-form-item :label="t('build.rightPanel.label.formUnFocusedBorder')">
      <el-switch
        :model-value="asBoolean(formConf.unFocusedComponentBorder)"
        @update:model-value="assignSwitch(formConf, 'unFocusedComponentBorder', $event)"
      />
    </el-form-item>
  </el-form>
</template>

<script setup lang="ts">
// 表单构建器右侧面板：表单属性 tab（仅依赖 formConf，动态字段经 BuildFormConf 索引签名放行）
// 写入走 activeValue.ts 的归一出口：EP 的开关/单选控件声明的载荷比这里存档的值域宽
// （`boolean | string | number` 与任意 string|number|boolean），`v-model` 会把宽载荷原样写进
// formConf，于是「面板上点了一下、生成的代码里是多出来的第三种值」——域外值一律不写。
import { asBoolean, assignDomain, assignSwitch } from './activeValue'
import { LABEL_POSITION_OPTIONS, NODE_SIZE_OPTIONS } from './types'
import type { BuildFormConf } from './types'

const props = defineProps<{
  formConf: BuildFormConf
}>()

const { t } = useI18n()

const formConf = computed(() => props.formConf)
</script>

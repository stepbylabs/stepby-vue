// 画布上的节点必然带 `formId`（这一份默认图手工写了 6，用户加入的由 idGlobal 分配），
// 而组件模板里的节点还没有它——所以「画布节点」比 `BuildNodeData` 多一条必填键
//（types.ts 的 `CanvasNodeData`）。写成裸 `[]` 会让这个数组在整个构建链路里是 `any[]`：
// `activeId` 的初始化、`findIndex(formId === activeId)` 这类定位键比较全部失去类型层约束。
/** @type {import('@/views/tool/build/types').CanvasNodeData[]} */
export const drawingDefaultValue = []

export function initDrawingDefaultValue() {
  if (drawingDefaultValue.length === 0) {
    drawingDefaultValue.push({
      layout: 'colFormItem',
      tagIcon: 'input',
      label: '手机号',
      vModel: 'mobile',
      formId: 6,
      tag: 'el-input',
      placeholder: '请输入手机号',
      // 与 config.js 的空默认值种子同形：`undefined` 即「未设置」，显示层（RightPanel.setDefaultValue）
      // 一律渲染成空框。原先这里播 `''`、config.js 播 `undefined`，同一「空」有两种配置形状，
      // 生成的 formData 也因此一个是 `mobile: ''`、另一个是 `mobile: undefined`。
      defaultValue: undefined,
      span: 24,
      style: { width: '100%' },
      clearable: true,
      prepend: '',
      append: '',
      'prefix-icon': 'Cellphone',
      'suffix-icon': '',
      maxlength: 11,
      'show-word-limit': true,
      readonly: false,
      disabled: false,
      required: true,
      changeTag: true,
      regList: [
        {
          // 默认中国大陆号段。设计器生成的表单如需支持其他国家，
          // 可在此把 pattern 改为对应国家的正则（如美国 ^\d{10}$，香港 ^([5-9]\d{7})$）。
          // 注意：pattern 为纯正则字符串，不能带两端的 / 斜杠（消费处会用 new RegExp(pattern) 包裹）。
          pattern: '^1[3-9]\\d{9}$',
          message: '手机号格式错误'
        }
      ]
    })
  }
}

export function cleanDrawingDefaultValue() {
  drawingDefaultValue.splice(0, drawingDefaultValue.length)
}

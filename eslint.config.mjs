// eslint.config.mjs
// ESLint 9 Flat Config（P1-22）
// 配合 Prettier 使用，ESLint 负责代码质量/语法检查，Prettier 负责代码格式化
import js from '@eslint/js'
import vuePlugin from 'eslint-plugin-vue'
import tseslint from 'typescript-eslint'
import prettierConfig from 'eslint-config-prettier'

// unplugin-auto-import 注入的全局符号（仅声明常用部分，避免 no-undef 误报）
const autoImportGlobals = {
  globals: {
    // Vue Composition API
    ref: 'readonly',
    shallowRef: 'readonly',
    triggerRef: 'readonly',
    customRef: 'readonly',
    reactive: 'readonly',
    readonly: 'readonly',
    computed: 'readonly',
    watch: 'readonly',
    watchEffect: 'readonly',
    watchPostEffect: 'readonly',
    watchSyncEffect: 'readonly',
    isRef: 'readonly',
    unref: 'readonly',
    toRef: 'readonly',
    toRefs: 'readonly',
    toValue: 'readonly',
    isReactive: 'readonly',
    isReadonly: 'readonly',
    isProxy: 'readonly',
    markRaw: 'readonly',
    nextTick: 'readonly',
    onMounted: 'readonly',
    onUpdated: 'readonly',
    onUnmounted: 'readonly',
    onBeforeMount: 'readonly',
    onBeforeUpdate: 'readonly',
    onBeforeUnmount: 'readonly',
    onErrorCaptured: 'readonly',
    onActivated: 'readonly',
    onDeactivated: 'readonly',
    onScopeDispose: 'readonly',
    // Vue Router
    useRoute: 'readonly',
    useRouter: 'readonly',
    // Vue component instance helpers
    resolveComponent: 'readonly',
    resolveDirective: 'readonly',
    getCurrentInstance: 'readonly',
    h: 'readonly',
    // Pinia
    defineStore: 'readonly',
    storeToRefs: 'readonly',
    // Vue 3.5 useTemplateRef
    useTemplateRef: 'readonly',
    // Vue 3.5 reactive destructuring helpers
    useId: 'readonly',
    useModel: 'readonly',
    useSlots: 'readonly',
    useAttrs: 'readonly',
    useCssModule: 'readonly',
    // Vue Compiler Macros
    defineProps: 'readonly',
    defineEmits: 'readonly',
    defineExpose: 'readonly',
    defineOptions: 'readonly',
    defineSlots: 'readonly',
    withDefaults: 'readonly'
  }
}

export default [
  // 全局忽略
  {
    // `_scratch/` 是 b150 起登记的"取证件与盘上变异备份区"（.gitignore 第 105-109 行），
    // 里面的文件**按设计**含被故意改坏的形状——让它进 lint 面，等于让一次变异备份把常驻
    // 门禁判红（判据读到了不属于交付物的树）。忽略项与 .gitignore 同义，不是放宽任何规则。
    ignores: [
      'dist/**',
      'node_modules/**',
      'public/**',
      'src/types/api/generated/**',
      '_scratch/**',
      // 与 .gitignore 第 84 行 `/_*.cjs` 同义：根目录一次性审计/取证件是**本地草稿**，
      // 不属于交付物。ESLint 默认不读 .gitignore，漏这一条会让 `_tmp_*.cjs` 的
      // console/转义警告混进常驻 lint 面（b490 实测 6 条），把真实警告淹没。
      '_*.cjs',
      '*.config.{js,ts,mjs,cjs}',
      // b694（E1 远端 CI 首跑实证）：单仓 CI 把兄弟仓 stepby-axum 检出到工作区内
      // （跨仓镜像守卫按 resolve(VUE_ROOT,'..','stepby-axum',...) 读后端源码，单仓
      // 工作区下 `..` 是同级目录，故检出到工作区内再建同级软链）。该目录含后端自带
      // 压缩产物 static/swagger-ui/*.js 与脚本，被 `eslint .` 扫进来报 430 条与本仓无关的
      // 错误。它不是本仓源码（与 .gitignore 同义：不入库、不属交付物），整体忽略。
      'stepby-axum/**'
    ]
  },

  // JS 基础规则
  js.configs.recommended,

  // TypeScript 规则
  ...tseslint.configs.recommended,

  // Vue 3 规则（flat/essential 仅启用错误级别规则，不含格式化规则，避免与 Prettier 冲突）
  ...vuePlugin.configs['flat/essential'],

  // Vue + TypeScript 文件：解析器配置 + auto-import 全局符号
  {
    files: ['**/*.vue', '**/*.ts', '**/*.tsx'],
    languageOptions: {
      parserOptions: {
        parser: tseslint.parser
      },
      ...autoImportGlobals
    }
  },

  // JS 文件：仅声明 auto-import 全局符号（不强制 TS 解析器）
  {
    files: ['**/*.js', '**/*.mjs', '**/*.cjs'],
    languageOptions: {
      ...autoImportGlobals
    }
  },

  // 全 JS/TS/Vue 文件：TypeScript 已通过类型检查处理未定义变量，no-undef 会误报 auto-import
  {
    files: ['**/*.{ts,tsx,vue,js,mjs,cjs}'],
    rules: {
      'no-undef': 'off'
    }
  },

  // 项目自定义规则
  {
    files: ['**/*.{ts,tsx,vue,js,mjs,cjs}'],
    rules: {
      // 与 Prettier 冲突的格式化规则关闭
      'no-unused-vars': 'off',
      '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      // 允许 console.warn/console.error（生产环境需要）
      'no-console': ['warn', { allow: ['warn', 'error'] }],
      // Vue 3 相关
      'vue/multi-word-component-names': 'off',
      'vue/no-v-html': 'off',
      'vue/require-default-prop': 'off',
      // 模板未定义标识符（b110）：strictTemplates 只抓未注册组件/未知 prop，插值与绑定里的
      // 未定义名字 vue-tsc 一律不报（b110 探针实测），于是 `{{ tableRows }}` 这类"模板引用
      // 不存在的变量"会安静渲染成空。该规则一次扫全仓抓出 6 处真缺陷。
      // ignores 只放 app.config.globalProperties 上的成员（main.ts M-12），
      // 它们不在 script setup 绑定里，规则看不见；**不得**为此放宽成关掉规则。
      // b458：新增 formatZonedWallclock（时区感知的墙钟过滤器）——与 parseTime 同族，
      // 同样是模板裸名调用 + globalProperties 注册；契约见 utils/templateGlobals.ts。
      'vue/no-undef-properties': ['error', { ignores: ['parseTime', 'formatZonedWallclock'] }],
      // 低代码/代码生成器的 schema 对象天然共享可变（父以整对象持有、子就地改字段），
      // 全仓有意保留 6 处豁免：
      //   src/components/RightToolbar/index.vue:74
      //   src/views/tool/build/DraggableItem.vue:2
      //   src/views/tool/build/RightPanel.vue:2,610（live-editing contract，见 build/types.ts 头注释）
      //   src/views/tool/gen/basicInfoForm.vue:2
      //   src/views/tool/gen/genInfoForm.vue:2,275
      'vue/no-mutating-props': 'warn',
      // 以下规则在既有代码库存在历史遗留问题，降级为 warn 以便渐进式修复，
      // 同时在 IDE 中保留可见性，避免新代码引入同样问题
      'vue/require-valid-default-prop': 'warn',
      'vue/valid-define-emits': 'warn',
      'vue/no-dupe-keys': 'warn',
      'vue/no-ref-as-operand': 'warn',
      'vue/prefer-import-from-vue': 'warn',
      'vue/no-unused-vars': 'warn',
      'vue/no-async-in-computed-properties': 'warn',
      // TypeScript 相关
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/no-empty-object-type': 'off',
      '@typescript-eslint/no-require-imports': 'off',
      // 既有代码遗留的 ts-comment/no-unused-labels/no-prototype-builtins 降级为 warn
      '@typescript-eslint/ban-ts-comment': 'warn',
      'no-unused-labels': 'warn',
      'no-prototype-builtins': 'warn',
      'no-useless-escape': 'warn',
      'prefer-const': 'warn',
      'no-var': 'warn',
      '@typescript-eslint/no-unused-expressions': 'warn'
    }
  },

  // E2E 测试脚本专用规则：测试工具场景下的合法模式
  // - no-console：脚本需打印进度/结果，使用 console 是合理的
  // - no-empty allowEmptyCatch：catch(//) 忽略预期异常（控件未出现等）用于重试
  // - no-constant-condition checkLoops:false：允许 while(true)/do-while 轮询等待
  // - @typescript-eslint/no-unused-vars = off：运行脚本含大量"声明后等待/断言用"的辅助
  //   与调试变量（如点击返回值、临时 token、page 参数等），维护价值低且逐处加 `_` 会
  //   降低可读性；同时该规则为 warn 时会把注意力从真实问题引开，故对测试脚本整体关闭。
  //
  // 本轮补 `.cjs`（原 glob 只有 `*.mjs`）：`tests/e2e/_*.cjs` 与 `.mjs` 探针是同一种东西
  // （一次性审计/巡检 CLI，stdout 就是它的产出），此前只有扩展名不同就吃到
  // `no-console` / `no-unused-vars` 的误伤，属 glob 漏写而非规则分歧。真实缺陷
  // （valid-typeof、prefer-const）不在本块豁免内，已逐条修代码。
  {
    files: ['tests/e2e/**/*.{mjs,cjs}'],
    rules: {
      'no-console': 'off',
      'no-empty': ['error', { allowEmptyCatch: true }],
      'no-constant-condition': ['error', { checkLoops: false }],
      '@typescript-eslint/no-unused-vars': 'off',
      // b390：no-useless-assignment 是 typescript-eslint 8.7x 新增默认启用规则，
      // 探针脚本里"声明后等待/复写"的调试变量是常态（与 no-unused-vars 同理由）
      'no-useless-assignment': 'off',
      // b390：preserve-caught-error 同为 8.7x 新增——探针脚本 catch 后抛诊断错误
      // 的 cause 链是锦上添花（stdout 产出为主），逐处补 cause 维护价值低
      'preserve-caught-error': 'off'
    }
  },

  // 运维/工具脚本（scripts/*.mjs）：Node CLI 脚本打印进度与结果使用 console 是
  // 合理输出方式（批次十九收尾五：对齐 tests/e2e 先例，消除 7 条 no-console 误伤）
  {
    files: ['scripts/**/*.mjs'],
    rules: {
      'no-console': 'off'
    }
  },

  // Prettier 兼容层（必须放在最后）：关闭所有与 Prettier 冲突的格式化规则
  prettierConfig
]

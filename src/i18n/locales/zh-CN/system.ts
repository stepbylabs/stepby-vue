// zh-CN · 分类：system（系统管理）
// split_i18n.py 为一次性迁移脚本（旧单文件 locales/zh-CN.ts|en-US.ts 已删除），本文件即事实源，新增/修改文案直接改这里

export default {
  menu: {
    // 菜单 i18n key 翻译表：后端 sys_menu.i18n_key 存储key（如 "menu.user"），
    // 前端 useMenuTitle.translateTitle() 通过 t(i18nKey) 翻译，未匹配时回退到 menu_name
    system: '系统管理',
    monitor: '系统监控',
    tool: '系统工具',
    user: '用户管理',
    role: '角色管理',
    menu: '菜单管理',
    dept: '部门管理',
    post: '岗位管理',
    tenant: '租户管理',
    ai: 'AI助手',
    myDomain: '域名管理',
    myNav: '我的导航',
    dict: '字典管理',
    opRecording: '操作录制',
    config: '参数设置',
    notice: '公告管理',
    msg: '消息管理',
    msgChannel: '消息渠道',
    msgTemplate: '消息模板',
    msgLog: '发送记录',
    log: '日志管理',
    operlog: '操作日志',
    logininfor: '登录日志',
    online: '在线用户',
    job: '定时任务',
    druid: '数据监控',
    cache: '缓存管理',
    health: '健康检查',
    gen: '代码生成',
    build: '表单构建',
    swagger: '接口文档',
    file: '文件管理',
    rateLimit: '限流配置',
    backup: '备份管理',
    task: '后台任务',
    auditDashboard: '审计大屏',
    ipLocation: 'IP 库管理',
    myLogin: '我的登录',
    about: '关于系统',
    noticeCenter: '我的通知',
    mySession: '会话管理',
    workbench: '工作台',
    workbenchIndex: '工作台首页',
    recycle: '回收站',
    mq: 'MQ 监控',
    shortcuts: '快捷键中心',
    help: '使用帮助',
    helpCenter: '帮助中心',
    changelog: '更新日志',
    reportBoard: '报表看板',
    dashboard: '数据看板',
    tenantSpace: '租户服务',
    website: 'Stepby官网',
    pat: 'API 令牌',
    componentNotFound: '组件「{view}」不存在，请检查菜单配置'
  },
  pat: {
    title: 'API 访问令牌',
    tab: 'API 令牌',
    tip: '个人访问令牌可用于脚本或第三方应用以你的身份调用 API。令牌明文仅在创建时展示一次，请妥善保存；吊销后立即失效。',
    neverUsed: '从未使用',
    scopeAll: '全部权限',
    btn: {
      create: '新建令牌',
      revoke: '吊销',
      copy: '复制',
      done: '我已保存',
      rotateAk: '轮换 SK',
      revokeAk: '吊销 AK'
    },
    column: {
      name: '名称',
      token: '令牌',
      scopes: '权限范围',
      status: '状态',
      expiresAt: '有效期',
      lastUsedAt: '最近使用',
      createTime: '创建时间',
      operation: '操作'
    },
    status: {
      active: '有效',
      revoked: '已吊销'
    },
    expiry: {
      never: '永不过期',
      unknown: '到期时间异常',
      expired: '已过期',
      soon: '{days} 天后到期',
      active: '剩余 {days} 天'
    },
    create: {
      title: '新建访问令牌'
    },
    form: {
      name: '令牌名称',
      namePh: '请输入令牌名称，如 CI 部署',
      scopes: '权限范围',
      scopesPh: '选择授予该令牌的权限',
      scopeLoadFailed: '权限范围目录读取失败，请先重试后再创建',
      expireDays: '有效期',
      expireDaysTip: '天数，0 表示永不过期',
      withAk: '开通 AK/SK',
      withAkTip: '同时开通开放 API 访问密钥（AK/SK），用于 AK/SK 签名调用开放接口；SK 明文仅展示一次'
    },
    rule: {
      nameRequired: '请输入令牌名称',
      scopesRequired: '至少选择一项权限'
    },
    token: {
      title: '令牌已创建',
      warning: '请立即复制并妥善保存，此令牌仅展示一次，关闭后无法再次查看。'
    },
    msg: {
      copied: '已复制到剪贴板',
      copyFailed: '复制失败，请手动复制',
      revokeConfirm: '确认吊销令牌「{name}」？吊销后使用该令牌的请求将立即失效。',
      revoked: '令牌已吊销'
    },
    akSk: {
      accessKey: 'Access Key',
      secretKey: 'Secret Key',
      warning: '开放 API AK/SK 已生成，请立即复制并妥善保存，SK 明文仅展示一次，关闭后无法再次查看。',
      rotateConfirm: '确认轮换令牌「{name}」的开放 API SK？旧 SK 将立即失效，使用旧 SK 的签名请求将全部拒绝。',
      revokeConfirm: '确认吊销令牌「{name}」的开放 API AK/SK？吊销后 AK/SK 签名请求将立即失效。',
      revoked: 'AK/SK 已吊销',
      rotateFailed: '轮换失败：服务端未返回新的 AK/SK，旧密钥已失效，请重新开通后再配置'
    },
    admin: {
      tip: '此页面管理所有用户的个人访问令牌。管理员可吊销任意令牌，但访问令牌本身不得用于管理令牌（防止自我扩权）。',
      phUserId: '按用户 ID 过滤',
      invalidUserId: '用户 ID 必须是正整数，已取消本次查询（当前输入：{value}）',
      column: {
        userName: '所属用户'
      }
    }
  },
  noticeCenter: {
    title: '我的通知',
    notFound: '公告不存在或已被删除',
    unread: '未读通知',
    unreadTip: '尚未阅读的通知',
    total: '通知总数',
    totalTip: '所有通知公告',
    read: '已读通知',
    readTip: '已阅读的通知',
    filterAll: '全部',
    filterUnread: '未读',
    filterNotice: '通知',
    filterAnnouncement: '公告',
    searchPlaceholder: '搜索通知标题',
    markAllRead: '全部已读',
    markAllReadSuccess: '已全部标记为已读',
    markAllReadSuccessCount: '已标记 {count} 条通知为已读',
    batchRead: '批量已读',
    colStatus: '状态',
    colType: '类型',
    colTitle: '标题',
    colCreateBy: '创建者',
    colCreateTime: '创建时间',
    unreadTag: '未读',
    readTag: '已读',
    typeNotice: '通知',
    typeAnnouncement: '公告',
    typeMessage: '消息',
    markRead: '标记已读',
    detailTitle: '通知详情',
    noContent: '暂无内容',
    batchReadConfirm: '将选中的 {count} 条通知标记为已读？',
    markAllReadConfirm: '将所有未读通知标记为已读？',
    loadFail: '加载通知失败',
    syncReadFail: '同步已读状态失败',
    noUnreadTip: '所有通知均已阅读'
  },
  dataRule: {
    title: '数据权限规则',
    loadFailed: '规则列表加载失败，表格为空不代表没有规则',
    rolesLoadFailed: '生效角色列表加载失败，暂时无法调整角色绑定',
    name: '规则名',
    table: '目标表',
    field: '目标列',
    op: '操作符',
    valueType: '值类型',
    value: '规则值',
    status: '状态',
    role: '生效角色',
    ph: { roles: '选择生效角色', confirmRemove: '确认删除该规则？删除后关联角色立即失效' },
    validation: {
      nameRequired: '请输入规则名',
      nameMax: '规则名最多 {max} 个字符',
      tableRequired: '请输入目标表',
      fieldRequired: '请输入目标列',
      identifier: '{field}只能包含小写字母、数字与下划线，且不以数字开头',
      opInvalid: '操作符不合法',
      valueTypeInvalid: '值类型不合法',
      likeRequiresFixed: 'like 操作符只能使用 fixed 值类型',
      deptChildrenRequiresIn: 'current_dept_children 值类型只能使用 in 操作符',
      inRequiresFixedOrDeptChildren: 'in 操作符只能使用 fixed 或 current_dept_children 值类型',
      valueRequired: 'fixed 值类型必须填写规则值',
      valueMax: '规则值最多 {max} 个字符'
    }
  },
  // b433：回收站（软删恢复）。`table.*` 的键必须与后端
  // `recycle_service::RECYCLE_TABLES[].table` 逐条一致（缺键时页面回退显示物理表名）。
  recycle: {
    category: '数据分类',
    categoryPlaceholder: '请选择要恢复的数据分类',
    keyword: '名称',
    keywordPlaceholder: '按名称模糊搜索',
    name: '名称',
    id: '主键',
    deletedAt: '删除时间',
    deletedAtUnknown: '未知（历史数据无删除时刻）',
    empty: '该分类下没有已删除的数据',
    noCategory: '当前账号没有可用的回收站分类',
    categoryLoadFailed: '回收站分类加载失败，请重试',
    restore: '恢复',
    restoreSelected: '恢复所选（{n}）',
    purgeSelected: '彻底删除（{n}）',
    resultTitle: '恢复结果',
    restoredCount: '已恢复 {n} 条',
    skippedTitle: '以下 {n} 条未能恢复',
    renamedTitle: '唯一键已按删除时的原名还原',
    renamedHint: '删除时为让位曾按列宽截断，还原值可能与原名不完全一致，请核对。',
    purgeConfirm: '将永久删除所选 {n} 条记录，此操作不可撤销。确认继续？',
    purged: '已彻底删除 {n} 条',
    policyOn: '已开启自动清理：删除时间超过 {days} 天的数据将被系统彻底删除（单表单轮最多 {limit} 条，每日清理一次）。',
    policyDryRun: '自动清理处于演练档：超过 {days} 天的数据目前只会被统计，不会被删除。',
    policyOff: '自动清理未开启：此处数据将一直保留，需要时请手动「彻底删除」。',
    table: {
      sys_user: '用户',
      sys_role: '角色',
      sys_dept: '部门',
      sys_menu: '菜单',
      sys_post: '岗位',
      sys_dict_type: '字典类型',
      sys_dict_data: '字典数据',
      sys_job: '定时任务',
      sys_data_rule: '数据权限规则',
      sys_report: '报表定义',
      sys_report_sub: '报表订阅',
      report_dataset: '报表数据集',
      report_dashboard: '数据大屏',
      flow_definition: '流程定义',
      flow_graph_doc: '流程单据',
      sys_msg_channel: '消息渠道',
      sys_msg_template: '消息模板',
      sys_web_hook: 'WebHook',
      sys_oauth_client: 'OAuth 客户端',
      sys_scim_group: 'SCIM 组',
      sys_tenant_domain: '租户域名',
      sys_tenant_package: '租户套餐'
    }
  },
  aiHistory: {
    title: 'AI 问数历史',
    time: '时间',
    tenant: '租户',
    user: '用户',
    question: '问题',
    sql: 'SQL',
    rows: '行数',
    duration: '耗时(ms)',
    status: '状态',
    ok: '成功',
    failed: '失败',
    error: '错误信息',
    exportBtn: '导出',
    exportFailed: '导出失败，请稍后重试',
    exportStarted: '已发起下载，请留意浏览器下载记录',
    tenantInvalid: '租户 ID 必须是不小于 0 的整数',
    ph: { tenantFilter: '租户 ID 筛选（平台）' },
    usage: {
      section: '用量统计',
      totalRequests: '累计请求',
      successRate: '成功率',
      failedRequests: '失败请求',
      totalTokens: '累计 Tokens',
      todayRequests: '今日请求',
      todayTokens: '今日 Tokens',
      avgDuration: '平均耗时',
      promptCompletion: 'Prompt + Completion'
    }
  },
  aiConfig: {
    title: 'AI 助手配置',
    loadFailed: '配置加载失败，表单已锁定以免用默认值覆盖服务端配置',
    provider: {
      openai: 'OpenAI 兼容',
      custom: '自定义',
      anthropic: 'Anthropic（Claude 原生）',
      gemini: 'Google Gemini（原生）'
    },
    btn: {
      test: '测试连通'
    },
    field: {
      enabled: '启用 AI 助手',
      provider: 'LLM 提供方',
      baseUrl: 'Base URL',
      apiKey: 'API Key',
      model: '模型名',
      allowedTables: '可查询表白名单'
    },
    ph: {
      baseUrl: 'https://api.openai.com/v1 或 http://localhost:11434/v1',
      baseUrlAnthropic: 'https://api.anthropic.com/v1',
      baseUrlGemini: 'https://generativelanguage.googleapis.com/v1beta',
      model: 'gpt-4o-mini',
      modelAnthropic: 'claude-sonnet-4-5-20250929',
      modelGemini: 'gemini-2.5-flash',
      apiKeyKeep: '留空保留已保存的 Key',
      apiKeyNew: '输入 API Key',
      allowedTables: '选择或输入表名，回车确认'
    },
    tip: {
      dualSource: '配置热生效：sys.ai.* 优先于 config.toml [ai] 段（出厂缺省）。修改后立即影响 AI 面板，无需重启。',
      provider:
        'openai / 自定义走 OpenAI 兼容协议（/chat/completions）；Anthropic 走原生 Messages API（/messages，x-api-key 鉴权）；Google Gemini 走原生 generateContent API（/models/{model}:generateContent，x-goog-api-key 鉴权）。切换提供方时会自动填入该协议默认的 Base URL 与模型名（不改动已自定义的值）。',
      apiKeyMasked: '当前 Key：{masked}',
      safety:
        '安全护栏始终生效：密码/令牌/密钥等敏感列不会进入 AI 上下文或结果；字段级权限隐藏列对当前用户不可见；已软删记录自动排除；查询自动叠加当前用户的角色数据范围与行级数据权限规则。白名单仅决定可查询表，不会放开上述限制。',
      testOk: '连通正常'
    },
    quota: {
      section: '日配额（成本治理）',
      tip: '按本地自然日重置；0 = 不限额（缺省，保持原行为）。超限返回 429（带可读文案与 Retry-After），请求数按用户/租户原子计数，token 优先用供应商实耗、未上报时按字符保守估算。',
      userRequests: '每用户每日请求上限',
      userTokens: '每用户每日 Token 上限',
      tenantRequests: '每租户每日请求上限',
      tenantTokens: '每租户每日 Token 上限'
    },
    semantic: {
      section: '语义层与准确率增强（R6-U）',
      tip: '以下四项为空即关闭（提示词与默认完全一致）。内容只追加在强制安全规则与白名单 schema 之后，不能覆盖只读/租户/敏感列/软删/数据权限约束；保存后热生效。字典映射每行一条 table.column=dict_type（如 sys_user.status=sys_normal_disable），运行时自动从 sys_dict_data 取标签并按当前租户覆盖平台标签，仅对当前可见列生效。',
      notes: '业务术语与指标口径',
      notesPh: '例如：GMV=已完成订单金额合计；账号可用=status=0。最多 4000 字',
      examples: '示例问法与 SQL（few-shot）',
      examplesPh: '问：用户总数 => SELECT COUNT(user_id) FROM sys_user WHERE tenant_id = 1',
      template: '提示词模板补充',
      templatePh: '可配置补充说明（不得覆盖强制安全规则），最多 3000 字',
      dictMappings: '字典字段映射',
      dictMappingsPh: '每行一条 table.column=dict_type，最多 50 条'
    }
  },
  uploadConfig: {
    title: 'OSS 存储配置',
    loadFailed: '配置加载失败，表单已锁定以免用空默认值覆盖服务端配置',
    btn: {
      test: '测试连通'
    },
    field: {
      accessKey: 'Access Key',
      secretKey: 'Secret Key',
      endpoint: 'Endpoint',
      region: 'Region',
      bucket: 'Bucket',
      pathStyle: '路径风格寻址',
      publicEndpoint: '公开访问前缀'
    },
    ph: {
      keyKeep: '留空保留已保存的值',
      keyNew: '输入值',
      endpoint: 'https://s3.example.com 或 http://127.0.0.1:9000',
      publicEndpoint: '可选，CDN / 公网域名，缺省回退 endpoint'
    },
    tip: {
      dualSource:
        '配置热生效：sys.upload.s3.* 优先于 config.toml [upload.s3] 段（出厂缺省）。写后立即影响上传链路，无需重启。',
      mode: '当前存储档位：{mode}（运行时覆盖仅 s3 档生效；档位切换需改 config.toml 重启）',
      keyMasked: '当前值：{masked}',
      pathStyle: '开 = /{bucket}/{key}（MinIO/阿里云 OSS/腾讯 COS）；关 = {bucket}.{host}（AWS S3 推荐）',
      testOk: '连通正常'
    }
  },
  user: {
    title: '用户管理',
    // b400：删除是不可逆的，且服务端会在同一事务里清空该用户的私有数据——
    // 确认框必须把"删什么"说清楚（此前是通用「是否确认删除编号 … 的数据项？」）。
    deleteConfirm:
      '删除后不可恢复：该用户的登录令牌、偏好设置、AI 查询历史、SCIM 组成员关系与个人看板等私有数据将一并清理（登录审计与操作日志按合规保留）。是否继续删除编号为 "{ids}" 的用户？',
    search: {
      username: '用户名称',
      phUsername: '请输入用户名称',
      phone: '手机号码',
      phPhone: '请输入手机号码',
      status: '状态',
      phStatus: '用户状态',
      dept: '部门',
      phDept: '请输入部门名称',
      createTime: '创建时间'
    },
    fieldPerm: {
      hiddenLoadFailed: '字段权限配置读取失败，为避免显示受限字段，列表暂不展示。请重试，或联系管理员确认权限服务状态。'
    },
    column: {
      id: '用户编号',
      username: '用户名称',
      nickName: '用户昵称',
      dept: '部门',
      deptSecondaryTip: '另有 {count} 个兼职部门',
      phone: '手机号码',
      status: '状态',
      oauthBound: '第三方',
      oauthBoundTag: '已绑定',
      loginIp: '最后登录 IP',
      loginDate: '最后登录时间',
      createTime: '创建时间'
    },
    form: {
      username: '用户名称',
      nickName: '用户昵称',
      dept: '归属部门',
      deptPrimaryTip: '主部门：数据权限归属，仅可选择一个',
      deptSecondary: '兼职部门',
      phone: '手机号码',
      email: '邮箱',
      status: '状态',
      password: '用户密码',
      phPassword: '请输入用户密码',
      sex: '性别',
      role: '角色',
      remark: '备注',
      post: '岗位',
      scimRoleSuffix: '来自组',
      scimDeptTags: '来自组的兼职部门'
    },
    tip: {
      editPwd: '请输入新密码',
      resetPwdTitle: '重置密码',
      oldPwd: '旧密码',
      importUser: '导入用户',
      confirmStatusChange: '确认要"{text}""{name}"用户吗?',
      resetPwdSuccess: '修改成功，新密码是：{password}'
    },
    validate: {
      userNameRequired: '用户名称不能为空',
      userNameLength: '用户名称长度必须介于 {min} 和 {max} 之间',
      /** 通用长度区间文案（b217 A1）：min/max 由 fieldLimits 单一事实源注入 */
      lengthRange: '{field}长度必须介于 {min} 和 {max} 之间',
      nickNameRequired: '用户昵称不能为空',
      emailRequired: '邮箱地址不能为空',
      emailFormat: '请输入正确的邮箱地址',
      phoneRequired: '手机号码不能为空',
      phoneFormat: '请输入正确的手机号码',
      phoneRegion: '手机号与所选国家/地区不匹配',
      oldPasswordRequired: '旧密码不能为空',
      confirmPasswordRequired: '确认密码不能为空',
      passwordNotMatch: '两次输入的密码不一致'
    },
    import: {
      title: '导入用户',
      tip: '请先在下方下载模板，按模板格式填写数据后上传 xlsx 文件（仅支持 .xlsx）。逐行校验，错误行不会中断整批导入，结果在下方回显。',
      downloadTemplate: '下载导入模板',
      uploadTip: '点击或将文件拖拽到此处上传，仅支持 .xlsx 格式',
      uploadSuccess: '文件上传成功',
      uploadEmptyFile: '不能上传空文件',
      notXlsx: '仅支持 .xlsx 格式文件',
      updateSupport: '若登录名称已存在则更新该用户资料',
      importBtn: '开始导入',
      importing: '导入中...',
      successCount: '成功导入 {n} 个用户',
      errorTotal: '共 {n} 行校验失败',
      noError: '所有数据均校验通过',
      column: {
        rowNum: '错误行号',
        error: '错误原因'
      }
    },
    authRole: {
      title: '角色信息'
    },
    resetPwd: '重置密码',
    assignRoles: '分配角色',
    erasure: {
      button: '匿名化（GDPR）',
      title: '用户匿名化（不可逆）',
      confirm:
        '即将匿名化用户「{user}」，此操作不可逆：\n' +
        '· 将置换 {fields} 个字段（登录名 → deleted_编号、昵称/邮箱/手机号/性别/头像/备注/登录IP 清空）；\n' +
        '· 密码将被清空，该用户无法再登录，并被停用 + 软删除；\n' +
        '· 即时吊销全部凭据：PAT {pat} 个、第三方登录绑定 {sso} 个、通行密钥 {passkeys} 个、在线会话 {sessions} 个；\n' +
        '· 审计留痕（操作日志 / 登录日志）保留。\n\n是否继续？',
      confirmBtn: '确认匿名化',
      done: '用户「{user}」已匿名化（不可逆）',
      countsIncomplete: '\n\n⚠ 部分影响面计数读取失败，上方凭据数量可能被低估，请核实后再决定是否继续。'
    },
    initialPasswordWarning: '您的密码还是初始密码，请修改密码！',
    passwordExpiredWarning: '您的密码已过期，请尽快修改密码！',
    forcePasswordChangeWarning:
      '系统已开启强制改密策略：您正在使用初始密码或密码已过期，必须先修改密码后才能使用其他功能。',
    securityTip: '安全提示'
  },
  scimGroup: {
    displayName: '组名称',
    externalId: '外部标识',
    mappingType: '映射类型',
    memberCount: '成员数',
    bindingCount: '绑定数',
    sourceTip: '组数据由 SCIM 同步（IdP 侧管理），成员与绑定联动由系统自动维护，此处仅可调整绑定目标',
    editTitle: '组绑定配置',
    typeRole: '映射为角色',
    typeDept: '映射为兼职部门',
    mappingLocked: '已有绑定，映射类型不可切换（需先清空绑定）',
    mappingTip: '绑定后组成员将自动获得授权，映射类型确定后不可随意切换',
    bindRoles: '绑定角色',
    bindRoleTip: '组成员将自动被授予所选角色（来源标记为该组，与管理员手工授权互不影响）',
    bindDept: '绑定兼职部门',
    bindDeptTip: '组成员将自动加入所选部门为兼职（主部门不受影响）',
    members: '组成员',
    userName: '用户名称',
    nickName: '用户昵称',
    memberReadonly: '组成员由 SCIM IdP 侧管理，此处只读；如需移除成员请在 IdP 侧操作后同步',
    deleteConfirm: '确认删除组「{name}」？删除后该组的授权/兼职联动将被撤销，组数据软删除',
    batchDeleteConfirm: '确认删除选中的 {count} 个组？删除后其授权/兼职联动将被撤销，组数据软删除'
  },
  tenant: {
    tenantId: '租户 ID',
    tenantName: '租户名称',
    tenantCode: '租户短码',
    codePlaceholder: '按短码精确搜索',
    codeAutoTip: '留空由系统自动生成（t + 随机串）',
    codeRule: '短码为 2-32 位字母、数字、下划线或中划线',
    lifecycle: '生命周期',
    inRegister: '在册',
    recycleBin: '回收站',
    recycleTip:
      '回收站中的租户已软删除（不参与登录与组织树）。恢复后为「停用」态，需再显式启用；恢复不会自动恢复其历史会话。',
    baseSection: '基本信息',
    contactSection: '联系人与备注',
    contactName: '联系人',
    contactPhone: '联系电话',
    contactEmail: '联系邮箱',
    emailRule: '邮箱格式不正确',
    package: '租户套餐',
    packagePlaceholder: '选择套餐（缺省使用默认套餐）',
    packageOptionsFailed: '套餐候选加载失败：下拉为空不代表系统里没有套餐，请重试后再选择',
    domain: '主域名',
    domainEmpty: '未绑定',
    accountCount: '账号上限',
    accountUnlimited: '不限',
    accountUnlimitedTip: '0 表示不限账号数；批量导入按上限截断',
    accountUsage: '已用/上限',
    expireTime: '到期时间',
    expireForever: '永不过期',
    expiredTip: '已到期：该租户处于宽限期只读或已停用状态',
    remark: '备注',
    restore: '恢复',
    restoreConfirm: '确认将租户「{name}」从回收站恢复？恢复后为停用态，需再显式启用',
    exportPackage: '导出数据包',
    exportConfirm:
      '确认导出 租户「{name}」的数据包？将导出该租户全部数据为 JSON 文件（不含其它租户数据），可在「数据备份」中下载',
    exportSuccess: '租户数据包已导出并开始下载（记录见「数据备份」）',
    exportTruncated:
      '租户数据包已导出并开始下载，但以下表达到单表行数上限，包内数据不完整：{tables}（共 {count} 张表）。请下载后核对，或缩小导出范围。',
    modelTip:
      '租户模型：事实源为独立租户表（tenant_id 独立 id 空间）；套餐白名单控制菜单上限；停用/删除/到期会立即吊销该租户全部会话。',
    addTitle: '新增租户',
    editTitle: '修改租户',
    nameRequired: '租户名称不能为空',
    enableConfirm: '确认启用租户「{name}」？启用后该租户用户可正常登录',
    disableConfirm: '确认停用租户「{name}」？停用将立即吊销该租户全部会话（在线用户被踢出）',
    deleteConfirm: '确认删除租户「{name}」？需先移除该租户内全部用户；删除后进入回收站（可恢复）',
    adminInitTip:
      '租户管理员已创建：用户名 {user} / 初始密码 {password}（仅本次显示，请立即转交并提示首次登录修改密码）',
    capability: '能力位',
    capabilityTitle: '套餐能力位 — {package}',
    capabilityTip:
      '三层开关：平台 config [features]（能开什么）→ 套餐能力位（这个租户能开什么）→ 角色授权（这个人能用什么）。「平台未开启」的能力位在此无法开启；关闭能力位保存后会同步回收已下放的菜单授权（避免「菜单可见但请求 403」的假入口）。',
    capabilityKey: '能力位',
    capabilityMode: '模式',
    capabilityPlatformOff: '平台未开启',
    capabilitySave: '保存',
    capabilitySaved: '能力位已保存，并已同步收敛角色菜单授权',
    capabilityLoadFailed: '能力位注册表加载失败：现在保存会把该套餐的能力位清空，请先重试加载',
    exportUnknown: '导出结果未知：服务端未返回备份记录，请到「数据备份」确认后再重试',
    capabilityNoPackage: '该租户未分配套餐，请先在「编辑」中分配套餐后再配置能力位',
    capabilityModeOffTip: 'off = 关闭（与迁移前行为一致）',
    capabilityPlatformCeiling: '套餐能力位只能收窄平台层（平台是天花板）：平台未开启的能力位，套餐写什么都不会生效'
  },
  tenantDomain: {
    manage: '域名',
    title: '域名管理 — {name}',
    tip: '域名接入：网关反代按 Host 注入 X-Tenant-Code 头（仅 server.trusted_proxies 命中的直连反代生效）；自定义域名需先按提示配置 DNS TXT 记录并「验证」通过，未验证域名不能设为主域名。',
    add: '新增域名',
    addTitle: '新增域名绑定',
    domain: '域名',
    domainPlaceholder: '如 tenant.example.com（不含端口与路径）',
    domainRule: '域名格式不正确（仅小写字母、数字、点、中划线，且至少包含一个点）',
    domainType: '域名类型',
    typeSub: '子域名',
    typeCustom: '自定义域名',
    isPrimary: '设为主域名',
    isPrimaryTip: '该租户首个域名自动为主域名；主域名写入租户表冗余字段',
    primary: '主域名',
    secondary: '附加域名',
    verifyStatus: '验证状态',
    pendingVerify: '待验证',
    verified: '已验证',
    verifyFailed: '验证失败',
    verify: '验证',
    verifyTitle: 'DNS TXT 验证',
    verifyHint: '请在域名 DNS 服务商处添加如下 TXT 记录后重新「验证」（记录生效存在 TTL 延迟）：',
    txtRecord: '记录名',
    txtValue: '记录值',
    copy: '复制',
    copyOk: '已复制到剪贴板',
    verifyOk: '验证通过：该域名已可用于租户识别',
    verifyFail: '验证未通过：未查询到匹配的 TXT 记录（请确认记录已生效后重试）',
    verifiedAt: '验证时间',
    setPrimary: '设为主域名',
    setPrimaryConfirm: '确认将「{domain}」设为该租户主域名？',
    setPrimaryTip: '仅「已验证」且「启用」中的域名可设为主域名',
    deleteConfirm: '确认删除域名绑定「{domain}」？删除后该域名不再参与租户识别',
    statusTip: '停用后该域名不再参与租户识别（Host → 租户映射失效）',
    empty: '暂无域名绑定',
    myTitle: '域名管理',
    selfServiceTip:
      '本页为租户自助域名绑定：仅可添加自定义域名并通过 DNS TXT 验证。子域名由平台在【租户管理 → 域名查询】中统一分配，平台可免验证绑定。',
    targetTenant: '目标租户',
    targetTenantPlaceholder: '平台操作者请选择要管理的租户',
    platformPickTenant:
      '本页为租户自助功能。平台操作者请先在上方选择目标租户，再管理该租户的域名绑定；租户管理员打开本页时自动限定为本租户。',
    subdomainPlatformTip:
      '子域名由平台统一分配，租户侧仅可自助添加「自定义域名」，且需按提示配置 DNS TXT 记录并通过验证后方可设为主域名。',
    tenantListFailed: '租户列表加载失败，请重试后再选择目标租户'
  },
  tenantNav: {
    myTitle: '我的导航',
    targetTenant: '目标租户',
    targetTenantPlaceholder: '平台操作者请选择要管理的租户',
    platformPickTenant:
      '本页为租户自助功能。平台操作者请先在上方选择目标租户，再代管该租户的自建导航；租户管理员打开本页时自动限定为本租户。',
    tip: '自建导航只能调整「已授权菜单」的父级、排序与显隐：不新增页面、不新增权限码，故不会扩大任何权限。父级不可解、成环或超深的配置会自动回退到平台默认位置。',
    add: '新增导航项',
    addTitle: '新增导航项',
    editTitle: '修改导航项',
    refMenu: '引用菜单',
    refMenuPlaceholder: '请选择要加入导航的菜单',
    refMenuTip: '只能选择本租户套餐与角色均已授权的目录/页面；按钮不可作为导航节点',
    refMenuType: '类型',
    typeDir: '目录',
    typePage: '页面',
    parent: '父级导航',
    parentTop: '顶层',
    orderNum: '显示顺序',
    orderNumTip: '同级内按数字升序排列',
    visible: '显示状态',
    show: '显示',
    hide: '隐藏',
    status: '状态',
    statusNormal: '正常',
    statusDisabled: '停用',
    statusDisabledTip: '停用后该行整体不生效，节点回退到平台默认位置',
    perms: '权限标识',
    selected: '已加入',
    empty: '暂无自建导航配置（未配置时导航完全沿用平台默认结构）',
    deleteConfirm: '确认删除导航项「{name}」？删除后该节点回退到平台默认位置',
    duplicate: '该菜单已在导航中',
    readonlyTip: '当前能力位为只读档（nav.l3 = view_only），仅可查看导航配置。',
    tenantListFailed: '租户列表加载失败，请重试后再选择目标租户',
    disabledTip: '当前未开启「租户自建导航」能力位（nav.l3），请联系平台管理员开启。'
  },
  role: {
    title: '角色管理',
    search: {
      roleName: '角色名称',
      phRoleName: '请输入角色名称',
      roleKey: '权限字符',
      phRoleKey: '请输入权限字符',
      status: '状态',
      phStatus: '角色状态',
      createTime: '创建时间'
    },
    column: {
      id: '角色编号',
      roleName: '角色名称',
      roleKey: '权限字符',
      sort: '显示顺序',
      status: '状态',
      createTime: '创建时间'
    },
    form: {
      roleName: '角色名称',
      roleKey: '权限字符',
      roleSort: '显示顺序',
      status: '状态',
      dataScope: '数据范围',
      menuTree: '菜单权限',
      deptTree: '数据权限',
      remark: '备注'
    },
    authUser: {
      batchCancel: '批量取消授权',
      cancel: '取消授权',
      confirmCancelAuth: '确认要取消该用户"{name}"角色吗？',
      cancelAuthSuccess: '取消授权成功',
      confirmBatchCancel: '是否取消选中用户授权数据项？'
    },
    label: {
      selectAll: '全选/全不选',
      linkage: '父子联动'
    },
    selectUser: {
      title: '选择用户',
      selectUser: '请选择要分配的用户'
    },
    // M3 字段级权限：角色字段授权矩阵
    fieldPerm: {
      title: '字段权限',
      colFieldName: '字段名称',
      colFieldKey: '字段键',
      colHidden: '隐藏',
      fields: {
        phonenumber: '手机号码',
        email: '邮箱'
      },
      tipHidden: '勾选"隐藏"后，该字段将在 {table} 表的列表页对该角色所有用户隐藏',
      confirmSave: '保存将全量覆盖该角色的字段隐藏配置，影响该角色所有用户的列表可见性，是否继续？',
      saveSuccess: '保存成功'
    },
    dataScope: '数据权限',
    tip: {
      roleKeyHelp: "控制器中定义的权限字符，如：＠PreAuthorize(`＠ss.hasRole('admin')`)",
      confirmStatusChange: '确认要"{text}""{name}"角色吗?',
      treeNotLoaded: '授权树未加载成功，已阻止保存；请关闭对话框后重试'
    },
    dataScopeOptions: {
      all: '全部数据权限',
      custom: '自定数据权限',
      dept: '本部门数据权限',
      deptAndBelow: '本部门及以下数据权限',
      self: '仅本人数据权限'
    },
    validate: {
      roleNameRequired: '角色名称不能为空',
      roleKeyRequired: '权限字符不能为空',
      roleSortRequired: '角色顺序不能为空'
    }
  },
  userAuthRole: {
    submit: '提交',
    back: '返回',
    authSuccess: '授权成功'
  },
  dict: {
    title: '字典管理',
    refreshCacheFailed: '字典已保存，但刷新缓存失败：其它页面的下拉可能仍是旧值，请刷新页面或稍后重试',
    search: {
      dictName: '字典名称',
      phDictName: '请输入字典名称',
      dictType: '字典类型',
      phDictType: '请输入字典类型',
      status: '状态',
      phStatus: '字典状态',
      createTime: '创建时间'
    },
    column: {
      id: '字典编号',
      dictName: '字典名称',
      dictType: '字典类型',
      status: '状态',
      remark: '备注',
      createTime: '创建时间'
    },
    form: {
      dictName: '字典名称',
      dictType: '字典类型',
      status: '状态',
      remark: '备注'
    },
    data: {
      title: '字典数据',
      label: '数据标签',
      labelEn: '英文标签',
      value: '数据键值',
      sort: '显示排序',
      listClass: '回显样式',
      cssClass: '样式属性',
      status: '状态',
      remark: '备注',
      listClassOptions: {
        default: '默认',
        primary: '主要',
        success: '成功',
        info: '信息',
        warning: '警告',
        danger: '危险'
      }
    },
    detail: {
      loading: '加载中...',
      noData: '暂无字典数据',
      loadFailed: '字典数据加载失败，请重试',
      statsTruncated: '该字典共 {total} 条，下方统计仅基于前 {count} 条',
      total: '共计条目',
      normal: '正常',
      disabled: '停用',
      label: '标签',
      value: '键值',
      status: '状态'
    },
    tip: {
      dictTypeHelp: '数据存储中的Key值，如：sys_user_sex'
    },
    validate: {
      dictNameRequired: '字典名称不能为空',
      dictTypeRequired: '字典类型不能为空',
      dataLabelRequired: '数据标签不能为空',
      dataValueRequired: '数据键值不能为空',
      dataSortRequired: '数据顺序不能为空'
    }
  },
  config: {
    title: '参数设置',
    configTomlTip:
      '部分系统参数持久化于 config.toml（如数据库、Redis 连接等），此类参数修改后需重启服务才能生效；界面参数修改后实时生效。',
    search: {
      configName: '参数名称',
      phConfigName: '请输入参数名称',
      configKey: '参数键名',
      phConfigKey: '请输入参数键名',
      configType: '系统内置',
      phConfigType: '系统内置',
      createTime: '创建时间'
    },
    column: {
      id: '参数主键',
      configName: '参数名称',
      configKey: '参数键名',
      configValue: '参数键值',
      configType: '系统内置',
      governance: '治理',
      governanceTip: 'platform_only=平台专属参数；对租户隐藏的参数值不向租户下发。编辑防误改由后端锁定守卫兜底。',
      hiddenToTenant: '租户不可见',
      remark: '备注',
      createTime: '创建时间'
    },
    form: {
      configName: '参数名称',
      configKey: '参数键名',
      configValue: '参数键值',
      configType: '系统内置',
      remark: '备注'
    },
    governance: {
      section: '多租户治理（平台专属）',
      scope: '治理范围',
      scopePlaceholder: '请选择治理范围',
      scopePlatformOnly: '平台专属（租户不可见/不可改）',
      scopePlatformDefault: '平台默认（租户可见、可覆盖）',
      scopeTenantPrivate: '租户私有（租户自建键）',
      tenantEditable: '租户可覆盖',
      tenantEditableTip: '开启后租户管理员可修改本租户的参数值',
      visibleToTenant: '租户可见',
      visibleToTenantTip: '开启后该参数出现在租户的参数列表中',
      lockedTip: '该参数受平台治理锁定（Coverage::Locked），治理属性不可修改',
      lockedListUnknown:
        '无法确认该参数是否被平台锁定（锁定清单未取到）。界面没有禁用它，但提交时服务端仍会按注册表拒绝',
      confirmChange: '检测到参数治理属性变更：该操作影响所有租户对该参数的可见性与可覆盖性。确认保存？'
    },
    validate: {
      configNameRequired: '参数名称不能为空',
      configKeyRequired: '参数键名不能为空',
      configValueRequired: '参数键值不能为空'
    },
    inlineEdit: {
      saveSuccess: '参数值已保存',
      saveFailed: '保存失败，已恢复原值'
    }
  },
  rateLimit: {
    title: '限流配置',
    titleAdd: '添加限流配置',
    titleEdit: '修改限流配置',
    search: {
      routePattern: '路由前缀',
      phRoutePattern: '请输入路由前缀',
      enabled: '启用状态'
    },
    column: {
      id: 'ID',
      routePattern: '路由前缀',
      capacity: '桶容量',
      refillPerSecond: '补充速率(/秒)',
      enabled: '启用状态',
      description: '描述',
      createTime: '创建时间'
    },
    form: {
      routePattern: '路由前缀',
      phRoutePattern: '请输入路由前缀，如 /system/user、/login、*',
      capacity: '桶容量',
      capacityTip: '突发请求上限',
      phCapacity: '1-10000',
      refillPerSecond: '补充速率',
      refillTip: '每秒补充令牌数',
      phRefillPerSecond: '0.1-1000',
      enabled: '启用状态',
      description: '描述',
      phDescription: '请输入描述'
    },
    validate: {
      routePatternRequired: '路由前缀不能为空',
      capacityRequired: '桶容量不能为空',
      capacityRange: '桶容量范围为 1-10000',
      refillRequired: '补充速率不能为空',
      refillRange: '补充速率范围为 0.02-1000'
    },
    buttons: {
      add: '新增',
      edit: '修改',
      delete: '删除',
      export: '导出',
      search: '搜索',
      reset: '重置',
      confirm: '确 定',
      cancel: '取 消',
      globalDefault: '全局默认'
    },
    tip: {
      confirmDelete: '是否确认删除限流配置编号为"{ids}"的数据项？',
      confirmStatusChange: '确认要"{text}""{name}"限流配置吗？',
      statusChangeSuccess: '{text}成功'
    }
  },
  dept: {
    title: '部门管理',
    search: {
      deptName: '部门名称',
      phDeptName: '请输入部门名称',
      status: '状态'
    },
    column: {
      name: '部门名称',
      order: '显示顺序',
      status: '状态',
      createTime: '创建时间'
    },
    form: {
      parentDept: '上级部门',
      deptName: '部门名称',
      order: '显示顺序',
      leader: '负责人',
      phone: '联系电话',
      email: '邮箱',
      status: '状态'
    },
    tip: {
      noSortChange: '未检测到排序修改',
      sortSaved: '排序保存成功',
      parentTreeLoadFailed: '上级部门加载失败，已阻止打开表单以免把部门建到错误的层级',
      confirmDelete: '是否确认删除名称为"{name}"的数据项？'
    },
    validate: {
      parentDeptRequired: '上级部门不能为空',
      deptNameRequired: '部门名称不能为空',
      orderNumRequired: '显示排序不能为空',
      emailFormat: '请输入正确的邮箱地址',
      phoneFormat: '请输入正确的手机号码'
    }
  },
  post: {
    title: '岗位管理',
    search: {
      postCode: '岗位编码',
      phPostCode: '请输入岗位编码',
      postName: '岗位名称',
      phPostName: '请输入岗位名称',
      status: '状态',
      createTime: '创建时间'
    },
    column: {
      id: '岗位编号',
      postCode: '岗位编码',
      postName: '岗位名称',
      sort: '显示顺序',
      status: '状态',
      createTime: '创建时间'
    },
    form: {
      postName: '岗位名称',
      postCode: '岗位编码',
      postSort: '显示顺序',
      status: '状态',
      remark: '备注'
    },
    tip: {
      confirmDelete: '是否确认删除岗位编号为"{ids}"的数据项？'
    },
    validate: {
      postNameRequired: '岗位名称不能为空',
      postCodeRequired: '岗位编码不能为空',
      postSortRequired: '岗位顺序不能为空'
    }
  },
  menuModule: {
    title: '菜单管理',
    search: {
      menuName: '菜单名称',
      phMenuName: '请输入菜单名称',
      status: '状态',
      phStatus: '菜单状态'
    },
    column: {
      name: '菜单名称',
      icon: '图标',
      sort: '排序',
      perms: '权限标识',
      path: '组件路径',
      status: '状态'
    },
    form: {
      parentMenu: '上级菜单',
      phParentMenu: '选择上级菜单',
      menuType: '菜单类型',
      menuName: '菜单名称',
      phMenuName: '请输入菜单名称',
      order: '显示排序',
      icon: '菜单图标',
      phIcon: '点击选择图标',
      perms: '权限标识',
      phPerms: '请输入权限标识',
      path: '路由地址',
      phPath: '请输入路由地址',
      component: '组件路径',
      phComponent: '请输入组件路径',
      query: '路由参数',
      phQuery: '请输入路由参数',
      isFrame: '是否外链',
      cache: '是否缓存',
      visible: '显示状态',
      status: '菜单状态',
      routeName: '路由名称',
      phRouteName: '请输入路由名称',
      i18nKey: '国际化 key',
      phI18nKey: '请输入国际化 key，如 menu.user',
      i18nKeyColumn: '国际化 Key'
    },
    tip: {
      menuTypeDir: '目录',
      menuTypeMenu: '菜单',
      menuTypeButton: '按钮',
      parentTreeLoadFailed: '上级菜单加载失败，已阻止打开表单以免把菜单建到错误的层级',
      link: '外链',
      cache: '缓存',
      noCache: '不缓存',
      noSortChange: '未检测到排序修改',
      sortSaved: '排序保存成功',
      confirmDelete: '是否确认删除名称为"{name}"的数据项？',
      routeNameHelp:
        '默认不填则和路由地址相同：如地址为：`user`，则名称为`User`（注意：因为router会删除名称相同路由，为避免名字的冲突，特殊情况下请自定义，保证唯一性）',
      isFrameHelp: '选择是外链则路由地址需要以`http(s)://`开头',
      pathHelp: '访问的路由地址，如：`user`，如外网地址需内链访问则以`http(s)://`开头',
      componentHelp: '访问的组件路径，如：`system/user/index`，默认在`views`目录下',
      permsHelp: "控制器中定义的权限字符，如：＠PreAuthorize(`＠ss.hasPermi('system:user:list')`)",
      queryHelp: '访问路由的默认传递参数，如：`｛"id": 1, "name": "stepby"｝`',
      cacheHelp: '选择是则会被`keep-alive`缓存，需要匹配组件的`name`和地址保持一致',
      visibleHelp: '选择隐藏则路由将不会出现在侧边栏，但仍然可以访问',
      statusHelp: '选择停用则路由将不会出现在侧边栏，也不能被访问',
      i18nKeyHelp:
        '可选。填写后，前端会优先按此 key 翻译菜单标题（如 `menu.user`），未匹配时回退到菜单名称原文。留空则直接显示菜单名称。'
    },
    validate: {
      menuNameRequired: '菜单名称不能为空',
      orderNumRequired: '菜单顺序不能为空',
      pathRequired: '路由地址不能为空'
    }
  },
  notice: {
    title: '公告管理',
    search: {
      title: '公告标题',
      phTitle: '请输入公告标题',
      createBy: '创建者',
      phCreateBy: '请输入创建者',
      type: '公告类型',
      status: '状态',
      phStatus: '公告状态',
      createTime: '创建时间'
    },
    column: {
      id: '公告编号',
      title: '公告标题',
      type: '公告类型',
      createBy: '创建者',
      createTime: '创建时间'
    },
    form: {
      title: '公告标题',
      type: '公告类型',
      content: '公告内容',
      status: '状态',
      emailNotify: '邮件通知',
      emailTip: '同时通过邮件通知所有启用状态用户',
      emailInactive: '否',
      emailOnlyEnabled: '仅在系统邮件配置启用时生效'
    },
    btn: {
      readUsers: '阅读用户'
    },
    readUsers: {
      dialogTitle: '「{title}」已读用户',
      totalReaders: '共 {count} 人已读',
      phSearch: '登录名称 / 用户名称',
      column: {
        id: '序号',
        loginName: '登录名称',
        userName: '用户名称',
        dept: '所属部门',
        phone: '手机号码',
        readTime: '阅读时间'
      }
    },
    tip: {
      confirmDelete: '是否确认删除公告编号为"{ids}"的数据项？'
    },
    validate: {
      noticeTitleRequired: '公告标题不能为空',
      noticeTypeRequired: '公告类型不能为空'
    }
  },
  msg: {
    title: '消息管理',
    channel: {
      title: '消息渠道',
      type: {
        email: '邮件',
        sms: '短信',
        site: '站内',
        wecomRobot: '企微群机器人',
        dingtalkRobot: '钉钉机器人'
      },
      search: {
        channelName: '渠道名称',
        phChannelName: '请输入渠道名称',
        phStatus: '状态'
      },
      column: {
        channelName: '渠道名称',
        channelCode: '渠道编码',
        channelType: '渠道类型',
        remark: '备注'
      },
      form: {
        channelName: '渠道名称',
        channelType: '渠道类型',
        status: '状态',
        statusNormal: '正常',
        statusDisabled: '停用',
        configJson: '渠道配置',
        phConfigJson: `{'{ "smtp_host": "smtp.qq.com", "smtp_port": 465, "smtp_user": "xxx@qq.com", "smtp_password": "xxx" }'}`,
        phConfigGeneric: '请输入该渠道类型对应的配置 JSON',
        configSecretTip:
          '提示：包含 smtp_password / password 等敏感字段时，后端会以 ****** 脱敏保存，修改时可留空表示不更改。',
        clearConfig: '清空渠道配置（含密钥）',
        remark: '备注',
        phRemark: '请输入备注'
      },
      btn: {
        test: '测试'
      },
      test: {
        title: '渠道连通性测试',
        tip: '点击「开始测试」将使用该渠道配置进行连通性测试，请确保配置正确。',
        start: '开始测试'
      },
      testSuccess: '渠道测试通过',
      tip: {
        confirmDelete: '是否确认删除渠道编号为"{ids}"的数据项？'
      },
      validate: {
        channelNameRequired: '渠道名称不能为空',
        channelTypeRequired: '渠道类型不能为空'
      }
    },
    template: {
      title: '消息模板',
      search: {
        templateName: '模板名称',
        phTemplateName: '请输入模板名称',
        templateCode: '模板编码',
        phTemplateCode: '请输入模板编码',
        phStatus: '状态'
      },
      column: {
        templateName: '模板名称',
        templateCode: '模板编码',
        channelCode: '渠道编码',
        templateSubject: '模板主题'
      },
      form: {
        templateName: '模板名称',
        templateCode: '模板编码',
        channelCode: '渠道编码',
        status: '状态',
        statusNormal: '正常',
        statusDisabled: '停用',
        smsTemplateCode: '云端模板编号',
        phSmsTemplateCode: '如阿里云 SMS_12345678、腾讯云 100001',
        smsTemplateCodeTip:
          '仅当所选渠道的类型为短信、且渠道配置里声明了阿里云或腾讯云时生效：发送时用该编号调用云厂商模板，参数由模板正文里的变量占位组装。其他渠道留空即可；编辑时清空表示显式取消该编号。',
        channelLoadFailed: '渠道列表加载失败：下拉里现在没有任何渠道，但这不代表平台没有渠道。请先重试再保存。',
        templateSubject: '模板主题',
        phTemplateSubject: '请输入模板主题',
        templateContent: '模板内容',
        phTemplateContent: '请输入模板内容',
        remark: '备注',
        phRemark: '请输入备注'
      },
      var: {
        label: '变量占位',
        hint: `{'支持 {{变量名}} 占位，发送时替换为实际值，点击插入：'}`,
        previewSubject: '主题预览',
        previewContent: '内容预览',
        sampleName: '张三',
        sampleContent: '这是变量替换后的示例内容'
      },
      tip: {
        confirmDelete: '是否确认删除模板编号为"{ids}"的数据项？'
      },
      validate: {
        templateNameRequired: '模板名称不能为空',
        templateCodeRequired: '模板编码不能为空',
        templateSubjectRequired: '模板主题不能为空',
        templateContentRequired: '模板内容不能为空'
      }
    },
    log: {
      title: '发送记录',
      search: {
        toAddr: '收件地址',
        phToAddr: '请输入收件地址',
        templateCode: '模板编码',
        phTemplateCode: '模板编码',
        channelCode: '渠道编码',
        phChannelCode: '渠道编码',
        phStatus: '状态',
        sendTime: '发送时间'
      },
      column: {
        templateCode: '模板编码',
        channelCode: '渠道编码',
        toAddr: '收件地址',
        subject: '主题',
        status: '状态',
        retry: '重试次数',
        lastError: '最后错误',
        sendTime: '发送时间'
      },
      btn: {
        clean: '清空',
        retry: '重试',
        markPending: '标记待重试',
        export: '导出'
      },
      status: {
        success: '成功',
        fail: '失败',
        pending: '待重试'
      },
      tip: {
        confirmDelete: '是否确认删除发送记录编号为"{ids}"的数据项？',
        confirmClean:
          '是否确认清空全部已结束的发送记录（成功/失败终态）？待重试记录（未耗尽重试次数）会保留，此操作不可恢复！',
        confirmRetry: '是否确认重试发送记录"{logId}"？',
        confirmMarkPending: '已选 {count} 条：仅失败终态记录会被交回重试队列（成功记录跳过，不会重复投递），确认？'
      },
      cleanSuccess: '发送记录已清空',
      retrySuccess: '重试成功',
      markPendingSuccess: '已交回重试队列 {count} 条',
      markPendingDoneUnknown: '操作已完成（未返回交回条数，请刷新列表确认）'
    }
  },
  task: {
    title: '后台任务中心',
    search: {
      taskType: '任务类型',
      phTaskType: '任务类型',
      status: '状态',
      phStatus: '状态',
      operator: '操作者',
      phOperator: '请输入操作者',
      createTime: '创建时间'
    },
    column: {
      id: '任务ID',
      name: '任务名称',
      type: '任务类型',
      status: '状态',
      progress: '进度',
      currentTotal: '当前/总量',
      operator: '操作者',
      resultMsg: '结果消息',
      createTime: '创建时间'
    },
    form: {
      taskTypeOperLog: '操作日志导出',
      taskTypeAsyncExport: '异步导出',
      taskTypeAsyncImport: '异步导入',
      taskTypeReplay: '录制回放',
      taskTypeBackup: '数据备份',
      taskTypeOther: '其他',
      statusWaiting: '等待中',
      statusRunning: '进行中',
      statusCompleted: '已完成',
      statusFailed: '失败',
      statusCancelled: '已取消'
    },
    tip: {
      confirmDelete: '确认删除选中的 {count} 条任务记录？',
      // b474：进度轮询是静默的（不闪 loading），连续失败若不提示，用户看到的是
      // "进度条永远不动"。连续 3 次失败才弹一次（防骚扰），恢复成功自动复位。
      autoRefreshFailed: '任务进度自动刷新失败，请检查网络后重试；列表数据可能已过期',
      confirmCancel: '确认取消排队中的任务「{name}」？取消后不会再执行，可稍后重试。',
      cancelSuccess: '任务已取消',
      retrySuccess: '已创建重试任务（任务ID：{taskId}）'
    },
    btn: {
      viewBackups: '查看备份',
      viewRecording: '查看录制',
      downloadExport: '下载',
      downloadImportReport: '下载失败行报告',
      share: '分享链接',
      cancel: '取消',
      retry: '重试'
    },
    share: {
      title: '公开下载分享链接',
      tip: '生成的链接无需登录即可下载该任务的导出文件或失败行报告。请仅在可信范围传递，并设置合理有效期；可随时撤销。',
      taskLabel: '任务：{name}（ID：{id}）',
      expireLabel: '有效期',
      expire1h: '1 小时',
      expire24h: '24 小时',
      expire7d: '7 天',
      maxLabel: '下载次数',
      maxUnlimited: '不限次数',
      max1: '仅 1 次',
      max5: '5 次',
      max20: '20 次',
      create: '生成分享链接',
      createSuccess: '分享链接已生成',
      linkReady: '分享链接（仅本次显示，请立即复制）',
      copyLink: '复制链接',
      copySuccess: '链接已复制',
      copyFail: '复制失败，请手动选中链接复制',
      linkOnceHint: '出于安全考虑，服务端只保存令牌哈希；关闭后无法再次查看明文链接，只能撤销后重新生成。',
      col: {
        createdAt: '创建时间',
        expiresAt: '过期时间',
        status: '状态',
        usage: '已下载/上限',
        lastDownloadAt: '最近下载',
        actions: '操作'
      },
      statusActive: '有效',
      statusExpired: '已过期',
      statusExhausted: '次数用尽',
      statusRevoked: '已撤销',
      statusTaskUnavailable: '任务不可用',
      usageUnlimited: '{count} 次（不限）',
      usageLimited: '{count} / {max}',
      revoke: '撤销',
      revokedTag: '已撤销',
      revokeSuccess: '分享链接已撤销，后续访问立即失效',
      confirmRevoke: '确认撤销任务「{name}」的该分享链接？撤销后已发出的链接立即失效且不可恢复。',
      empty: '该任务暂无分享链接'
    }
  },
  backup: {
    title: '备份管理',
    search: {
      type: '备份类型',
      phType: '备份类型',
      status: '状态',
      phStatus: '状态',
      createTime: '备份时间'
    },
    column: {
      id: '备份ID',
      fileName: '文件名',
      size: '文件大小',
      type: '备份类型',
      status: '状态',
      createBy: '创建者',
      createTime: '创建时间'
    },
    form: {
      manual: '手动备份',
      auto: '自动备份',
      tenantExport: '租户数据包',
      success: '成功',
      fail: '失败'
    },
    btn: {
      create: '创建备份',
      download: '下载',
      restore: '恢复',
      exportSelf: '导出租户数据包'
    },
    tip: {
      backupSuccess: '备份成功',
      restoreSuccess: '恢复成功',
      selfExportTooltip: '导出当前登录账号所属租户的数据包',
      selfExportSuccess: '租户数据包已导出并开始下载（记录见「数据备份」）',
      selfExportTruncated:
        '租户数据包已导出并开始下载，但以下表达到单表行数上限，包内数据不完整：{tables}（共 {count} 张表）。请下载后核对，或缩小导出范围。',
      selfExportUnknown: '导出结果未知：服务端未返回备份记录，请到「数据备份」确认后再重试',
      confirmDelete: '确认删除选中的 {count} 条备份记录及文件？',
      confirmCreate: '确认立即创建一个数据库备份？该操作可能耗时数秒至数分钟。',
      confirmRestore: '确认从备份 "{name}" 恢复数据库？此操作将覆盖当前数据库所有数据，不可撤销！',
      restoring: '正在恢复数据库，请勿关闭或刷新页面…',
      restoreRelogin: '数据库已恢复，正在退出登录以便重新加载权限…'
    }
  },
  userView: {
    title: '用户信息详情',
    basicInfo: '基本信息',
    otherInfo: '其他信息',
    label: {
      userName: '用户名称：',
      dept: '归属部门：',
      phone: '手机号码：',
      email: '邮箱：',
      loginAccount: '登录账号：',
      status: '用户状态：',
      post: '岗位：',
      sex: '用户性别：',
      role: '角色：',
      createBy: '创建者：',
      createTime: '创建时间：',
      updateBy: '更新者：',
      updateTime: '更新时间：',
      lastLoginIp: '最后登录IP：',
      lastLoginTime: '最后登录时间：',
      remark: '备注：'
    },
    placeholder: {
      noPost: '无岗位',
      noRole: '无角色'
    }
  },
  report: {
    title: '报表定义',
    search: {
      reportName: '报表名称',
      phReportName: '请输入报表名称',
      phReportType: '报表类型',
      phStatus: '状态'
    },
    column: {
      reportCode: '报表编码',
      reportName: '报表名称',
      reportType: '报表类型',
      createBy: '创建者',
      createTime: '创建时间'
    },
    btn: {
      subscription: '订阅',
      preview: '预览'
    },
    form: {
      reportCode: '报表编码',
      phReportCode: '请输入报表编码',
      reportName: '报表名称',
      phReportName: '请输入报表名称',
      reportType: '报表类型',
      config: '报表配置',
      phConfig: `{'请输入报表配置 JSON，如 {"days":7}'}`,
      configTip: '提示：custom 类型将原样透传该 JSON；login_stats 可配置 days 天数。',
      status: '状态',
      remark: '备注',
      phRemark: '请输入备注'
    },
    type: {
      login_stats: '登录统计',
      user_stats: '用户统计',
      msg_stats: '消息统计',
      custom: '自定义'
    },
    validate: {
      reportCodeRequired: '报表编码不能为空',
      reportNameRequired: '报表名称不能为空',
      reportTypeRequired: '报表类型不能为空',
      configRequired: '报表配置不能为空'
    },
    tip: {
      confirmDelete: '是否确认删除报表编号为"{ids}"的数据项？',
      confirmChange: '是否确认将报表「{name}」{text}？'
    },
    preview: {
      title: '报表预览',
      generatedAt: '生成时间',
      data: '快照数据',
      summary: '统计摘要',
      loadFailed: '预览快照加载失败，请重试'
    },
    sub: {
      title: '报表订阅',
      target: '报表「{name}」的订阅',
      reportOptionsFailed: '报表候选加载失败，暂时无法选择关联报表。',
      listLoadFailed: '订阅列表加载失败，当前无法确认该报表的订阅情况',
      search: {
        subName: '订阅名称',
        phSubName: '请输入订阅名称',
        phStatus: '状态'
      },
      column: {
        subName: '订阅名称',
        reportId: '报表ID',
        cron: '周期 (cron)',
        channels: '推送渠道',
        receivers: '接收人',
        status: '状态',
        lastRunTime: '上次执行'
      },
      channel: {
        email: '邮件',
        site: '站内信'
      },
      btn: {
        run: '立即推送'
      },
      form: {
        subName: '订阅名称',
        phSubName: '请输入订阅名称',
        report: '关联报表',
        cron: '周期 (cron)',
        phCron: '如 0 0 9 * * *（6 字段，含秒）',
        cronTip: '六字段 cron 表达式（秒 分 时 日 月 周），例如每天 09:00 推送：0 0 9 * * *。',
        channels: '推送渠道',
        receiveEmail: '收件邮箱',
        phReceiveEmail: '多个邮箱用英文逗号分隔',
        receiveUserIds: '目标用户ID',
        phReceiveUserIds: '多个用户ID用英文逗号分隔',
        status: '状态',
        lastRunTime: '上次执行'
      },
      validate: {
        subNameRequired: '订阅名称不能为空',
        reportRequired: '请选择关联报表',
        cronRequired: '请填写 cron 表达式',
        channelRequired: '请至少选择一种推送渠道',
        emailRequired: '请填写收件人（多个地址用英文逗号分隔）',
        emailInvalidItems: '以下收件地址格式不正确：{items}'
      },
      tip: {
        confirmDelete: '是否确认删除订阅「{name}」？',
        confirmDeleteBatch: '是否确认删除订阅编号为"{ids}"的数据项？',
        confirmRun: '是否立即推送订阅「{name}」？',
        confirmStatusChange: '是否确认{text}订阅「{name}」？',
        runSuccess: '已触发推送'
      }
    }
  },
  webHook: {
    title: '回调配置',
    search: {
      hookName: '回调名称',
      phHookName: '请输入回调名称',
      eventTypes: '事件类型',
      phEventTypes: '请选择事件类型',
      status: '状态',
      phStatus: '状态'
    },
    column: {
      id: '回调编号',
      hookName: '回调名称',
      eventTypes: '事件类型',
      targetUrl: '目标 URL',
      contentType: '内容类型',
      timeoutSecs: '超时(秒)',
      status: '状态',
      createBy: '创建者',
      createTime: '创建时间'
    },
    form: {
      hookName: '回调名称',
      phHookName: '请输入回调名称',
      eventTypes: '事件类型',
      phEventTypes: '请选择事件类型',
      eventTypesTip: '留空表示订阅全部事件',
      subscribedEvents: '订阅事件',
      phSubscribedEvents: '请选择要订阅的事件',
      subscribedEventsTip: '选项来自事件目录；留空表示订阅全部事件',
      subscribedDirty:
        '已保存的订阅配置读不出订阅范围（不是合法的事件数组），服务端今天不会向该地址派发任何事件。本次保存不会替你改成「订阅全部」：选定事件后保存即可修复，或勾选下面一项显式改为订阅全部。',
      subscribedDirtyConfirm: '显式改为订阅全部（保存后开始接收所有目录事件）',
      targetUrl: '目标 URL',
      phTargetUrl: '请输入出站目标 URL，如 https://example.com/hook',
      secret: '签名密钥',
      phSecret: '请输入签名密钥',
      phSecretKeep: '已配置签名密钥，留空保持不变',
      secretTip: '编辑时留空表示不改变；新增时可选',
      contentType: '请求体格式',
      timeoutSecs: '超时秒数',
      timeoutSecsUnit: '秒',
      status: '状态',
      remark: '备注',
      phRemark: '请输入备注'
    },
    btn: {
      log: '日志',
      test: '测试推送',
      export: '导出',
      eventCatalog: '事件目录',
      testSend: '测试发送'
    },
    tip: {
      confirmDelete: '是否确认删除回调编号为"{ids}"的数据项？',
      confirmChange: '是否将该回调"{name}"{text}？',
      testTitle: '测试推送',
      testSuccess: '推送成功',
      testFail: '推送失败',
      testSendSuccess: '已按事件「{event}」发送测试推送',
      testSendFail: '事件「{event}」测试推送失败'
    },
    validate: {
      hookNameRequired: '回调名称不能为空',
      targetUrlRequired: '目标 URL 不能为空',
      targetUrlFormat: '目标 URL 必须以 http(s):// 开头'
    },
    eventType: {
      all: '全部',
      login_success: '登录成功',
      login_failure: '登录失败',
      scim_user_provisioned: 'SCIM 用户创建',
      scim_user_deactivated: 'SCIM 用户停用',
      user_created: '用户创建',
      scim_group_provisioned: 'SCIM 用户组创建',
      scim_group_deleted: 'SCIM 用户组删除'
    },
    test: {
      eventType: '事件类型',
      phEventType: '请选择要模拟的事件类型',
      payload: '事件载荷',
      phPayload: '可选，留空使用默认载荷',
      result: '推送结果',
      ok: '成功',
      fail: '失败',
      statusCode: '状态码',
      response: '响应体',
      error: '错误信息',
      costMs: '耗时(ms)',
      send: '开始测试'
    },
    status: {
      all: '全部',
      success: '成功',
      fail: '失败'
    },
    log: {
      title: '推送记录',
      search: {
        eventType: '事件类型',
        phEventType: '请输入事件类型',
        status: '状态',
        phStatus: '状态',
        deadLetter: '死信状态',
        phDeadLetter: '全部',
        deadLetterOnly: '仅看死信',
        deadLetterExclude: '排除死信',
        createTime: '创建时间'
      },
      column: {
        id: '记录ID',
        hookName: '回调名称',
        eventType: '事件类型',
        targetUrl: '目标 URL',
        statusCode: '状态码',
        costMs: '耗时(ms)',
        status: '状态',
        retryCount: '重试/上限',
        retryState: '重试状态',
        nextRetryTime: '下次重试时间',
        createTime: '创建时间'
      },
      retryState: {
        scheduled: '等待重试',
        dead: '死信',
        unretryable: '不可重试',
        stopped: '未自动排队'
      },
      btn: {
        clean: '清空',
        retry: '重试',
        replayDeadLetters: '重放死信',
        delete: '删除',
        export: '导出',
        view: '查看'
      },
      tip: {
        confirmDelete: '是否确认删除推送记录编号为"{ids}"的数据项？',
        confirmClean: '是否确认清空全部推送记录？此操作不可恢复！',
        confirmRetry: '是否确认重试推送记录编号为"{ids}"？',
        confirmReplayDeadLetters: '是否确认按当前筛选条件重放最多 {limit} 条待处理死信？重放会向原目标地址真实投递。'
      },
      detail: {
        title: '推送记录详情',
        payload: '事件载荷',
        response: '响应体',
        errorMsg: '错误信息',
        retryCount: '重试次数/上限',
        retryState: '重试状态',
        nextRetryTime: '下次重试时间',
        payloadTruncated: '载荷是否截断'
      },
      status: {
        success: '成功',
        fail: '失败'
      },
      cleanSuccess: '推送记录已清空',
      retrySuccess: '重试成功',
      replaySuccess: '死信重放完成：选中 {selected} 条，成功 {succeeded} 条，失败 {failed} 条，跳过 {skipped} 条'
    },
    eventCatalog: {
      title: 'Webhook 事件目录',
      eventKey: '事件键',
      name: '事件名称',
      description: '事件说明',
      payloadExample: '负载样例',
      empty: '暂无事件',
      loadFail: '事件目录加载失败，订阅选项可能为空'
    }
  },
  auditChange: {
    title: '变更留痕',
    search: {
      tableName: '表名',
      phTableName: '请输入被变更的表名',
      rowPk: '行主键',
      phRowPk: '请输入行主键',
      action: '变更动作',
      phAction: '请选择变更动作',
      operatorName: '操作人',
      phOperatorName: '请输入操作人',
      operatedAt: '变更时间'
    },
    column: {
      id: '记录ID',
      tableName: '表名',
      rowPk: '行主键',
      action: '变更动作',
      changedFields: '变更字段',
      operatorName: '操作人',
      operatedAt: '变更时间'
    },
    diff: {
      before: '变更前',
      after: '变更后',
      changedFields: '发生变更的字段',
      noChangedField: '该记录未携带字段差异信息'
    }
  },
  profile: {
    title: '个人中心',
    basicInfo: '基本资料',
    loadFailed: '个人信息加载失败',
    modifyPwd: '修改密码',
    mfaSetting: '安全设置 (MFA)',
    label: {
      userName: '用户名称',
      phone: '手机号码',
      country: '国家/地区',
      email: '用户邮箱',
      dept: '所属部门',
      role: '所属角色',
      createTime: '创建日期'
    },
    placeholder: {
      areaCode: '区号'
    },
    // 手机号国家/地区下拉（utils/phone.ts REGION_OPTIONS 的 labelKey 指向这里）
    region: {
      cn: '中国 (+86)',
      hk: '中国香港 (+852)',
      us: '美国/加拿大 (+1)',
      mo: '中国澳门 (+853)',
      tw: '中国台湾 (+886)',
      gb: '英国 (+44)',
      jp: '日本 (+81)'
    },
    sex: {
      male: '男',
      female: '女',
      unknown: '未知'
    },
    tip: {
      modifyPwdSuccess: '修改成功，请重新登录'
    },
    totp: {
      enabled: '已启用',
      statusLoadFailed: 'TOTP 状态读取失败，请重试后再操作（当前状态未知）',
      disabled: '未启用',
      enabledTip: '您的账户已启用 TOTP 多因子认证',
      enabledDesc: '登录时需要输入 Google Authenticator 等认证器中显示的 6 位验证码。',
      step1: '生成密钥',
      step2: '扫码绑定',
      step3: '验证启用',
      setupIntro: '点击下方按钮生成 TOTP 密钥和二维码',
      scanQrTip: '使用 Google Authenticator / Microsoft Authenticator 扫描二维码：',
      manualInputTip: '无法扫码？手动输入密钥：',
      manualStep1: '打开认证器 App，选择"手动输入"',
      manualStep2: '账户名随意，密钥填入上方字符串',
      manualStep3: '类型选择"基于时间"（TOTP）',
      manualStep4: '位数 6 位，间隔 30 秒',
      codePlaceholder: '请输入认证器中的 6 位验证码',
      codeRequired: '请输入验证码',
      codeRule: '验证码必须是 6 位数字',
      passwordRequired: '请输入密码',
      keyGenSuccess: '密钥生成成功',
      enableSuccess: 'TOTP 启用成功',
      disableSuccess: 'TOTP 已关闭',
      keyCopied: '密钥已复制',
      retryIn: '验证失败次数过多，请 {seconds} 秒后再试'
    },
    passkey: {
      title: '通行密钥 / Passkeys',
      tip: '通行密钥（Passkey）让您无需密码即可安全登录：通过本设备的指纹、面部识别或安全密钥完成验证。',
      add: '添加通行密钥',
      dialogTitle: '添加通行密钥',
      nameLabel: '名称',
      namePlaceholder: '为这个通行密钥起个名字（如：我的笔记本）',
      nameRequired: '请输入名称',
      column: {
        name: '名称',
        createTime: '创建时间',
        lastUsedAt: '最近使用',
        signCount: '签名计数',
        action: '操作'
      },
      delete: '删除',
      deleteConfirm: '确认删除通行密钥「{name}」？删除后该设备将无法再用于登录。',
      deleteSuccess: '已删除',
      addSuccess: '通行密钥添加成功',
      empty: '暂无已添加的通行密钥',
      neverUsed: '从未使用',
      unsupported: '当前浏览器不支持通行密钥（WebAuthn），请更换浏览器或设备。'
    },
    avatar: {
      uploadTip: '点击上传头像',
      currentAvatar: '当前头像，点击修改',
      previewAlt: '头像预览',
      formatError: '文件格式错误，请上传图片类型,如：JPG，PNG后缀的文件。',
      readError: '图片读取失败，请重新选择文件。',
      modifyTitle: '修改头像',
      zoomIn: '放大',
      zoomOut: '缩小',
      rotateLeft: '向左旋转',
      rotateRight: '向右旋转',
      refreshFailed: '头像已上传成功，但账号信息刷新失败，请刷新页面查看最新头像'
    },
    msgPref: '消息偏好 / 免打扰',
    messages: {
      tab: '我的消息',
      title: '我的消息',
      tip: '这里汇总发给您的站内信（告警通知、审批提醒、报表订阅等）；点击消息即可标记已读。',
      unreadCount: '{count} 条未读',
      markAll: '全部已读',
      markAllSuccess: '已将 {count} 条消息标记为已读',
      empty: '暂无站内信',
      loadFailed: '站内信加载失败，请重试',
      noSubject: '（无主题）',
      unread: '未读',
      read: '已读',
      detailTitle: '消息详情',
      sendTime: '发送时间',
      status: '状态',
      close: '关闭'
    },
    pref: {
      title: '消息偏好 / 免打扰',
      tip: '设置您希望接收的通知类型与免打扰时段，保存后即时生效。',
      notifyLabel: '通知类型',
      email: '接收公告邮件',
      sysmsg: '接收站内信通知',
      announce: '接收通知公告',
      dndTitle: '免打扰时段',
      dnd: '开启免打扰',
      dndStart: '开始时间',
      dndEnd: '结束时间',
      dndTip: '在免打扰时段内将屏蔽以上类型的新消息推送，可跨天（如 22:00 → 06:00）。',
      timeRequired: '开启免打扰后请设置开始与结束时间',
      save: '保存',
      saveSuccess: '保存成功',
      saveError: '保存失败',
      loadFailed: '消息偏好加载失败，保存已暂时禁用'
    }
  },
  userPrefs: {
    title: '用户偏好设置',
    listDisplay: '列表显示',
    tableDensity: '表格密度',
    densityComfortable: '宽松',
    densityDefault: '默认',
    densityCompact: '紧凑',
    autoRefreshInterval: '自动刷新间隔',
    autoRefreshTip: '秒（0 表示禁用）',
    mobileTableCards: '移动端表格卡片模式',
    mobileTableCardsTip: '开启后手机上表格按行显示为卡片（列名在前），适合列多的列表；默认关闭为横向滚动',
    appearance: '外观',
    followSystemDark: '跟随系统暗色模式',
    followSystemDarkTip: '开启后自动跟随系统主题切换',
    security: '安全',
    watermark: '页面水印',
    watermarkTip: '在所有页面叠加用户名水印，防止截图泄露',
    sessionTimeout: '会话超时',
    sessionTimeoutTip: '分钟（0 表示禁用，无操作自动登出）',
    shortcuts: '快捷键',
    shortcutTip: '点击输入框后按下新组合键（至少包含 Ctrl、Alt 或 Cmd）；修改保存后立即生效。',
    shortcutPlaceholder: '点击后按键',
    shortcutAria: '修改快捷键：{action}',
    shortcutRequireModifier: '快捷键至少需要 Ctrl、Alt 或 Cmd 中的一个',
    shortcutReserved: '该组合键已被浏览器占用，请换一个',
    shortcutConflict: '该组合键已被“{action}”占用',
    resetShortcut: '恢复默认',
    cancel: '取消',
    save: '保存',
    saveSuccess: '偏好设置已保存'
  },
  rp: {
    searchByName: '按名称搜索',
    datasetCode: '数据集编码',
    datasetName: '数据集名称',
    sqlTemplate: 'SQL 模板',
    sqlPlaceholder: 'SELECT id, name, cnt FROM ... WHERE day <= :days',
    sqlRuleHint:
      '仅允许单条参数化 SELECT（:param 命名占位符）；DML/DDL/注释/多语句/子查询/UNION/LIMIT 一律拒绝；' +
      '聚合函数（COUNT/SUM 等）可用。模板里的每个 :param 都必须在 params_schema 声明（参数输入框只按 schema 渲染，未声明就无处可填）；' +
      '租户数据集必须对每张带 tenant_id 的表加 `tenant_id = :__scope_tid` 过滤（该值由服务端注入）',
    paramsSchema: '参数 Schema',
    sqlLoadFailed: 'SQL 明文加载失败，请手动填写完整 SQL 后再保存',
    paramsSchemaInvalid: '参数 Schema 不是合法 JSON',
    preview: '试跑',
    previewTitle: '数据集试跑（LIMIT 100）',
    queryParams: '查询参数',
    runQuery: '执行查询',
    previewFailed: '查询失败：请检查参数后重试（具体原因见错误提示）',
    fieldOptionsFailed: '字段候选加载失败：下拉为空不代表数据集没有字段，请重试',
    truncatedHint: '结果超过 100 行已截断',
    removeDatasetConfirm: '删除后引用该数据集的图表将无法渲染，确认删除？',
    formRequired: '编码/名称/SQL 模板必填',
    chartEmptyHint: '无可渲染数据：请检查字段绑定或数据集配置',
    chartLoadFail: '取数失败，请重试',
    pickDashboard: '选择大屏',
    pickDataset: '选择数据集',
    newDashboard: '新建大屏',
    newChartDefaultName: '新建图表',
    newDashboardDefaultName: '未命名大屏',
    dashboardCode: '大屏编码',
    dashboardName: '大屏名称',
    codeNameRequired: '编码与名称必填',
    removeDashboardConfirm: '确认删除该大屏？',
    unsavedSwitchConfirm: '当前大屏有未保存的改动，切换后将丢失这些改动。确定继续吗？',
    unsavedLeaveConfirm: '当前大屏有未保存的改动，离开页面后将丢失这些改动。确定离开吗？',
    unsavedDiscardConfirm: '当前大屏有未保存的改动，切换到运行后将丢失这些改动。确定切换吗？',
    addChart: '添加图表',
    chartType: '图表类型',
    canvasEmpty: '画布为空：选择数据集后添加图表',
    chartProps: '图表属性',
    chartTitle: '标题',
    chartParams: '查询参数',
    chartParamMissing: '以下必填参数未填，图表将取不到数据',
    span: '宽度',
    nameField: '名称字段',
    valueField: '数值字段',
    modeView: '运行',
    modeDesign: '设计',
    refreshOff: '关闭刷新',
    refresh10s: '每 10 秒',
    refresh30s: '每 30 秒',
    refresh60s: '每 60 秒',
    exportPdf: '导出 PDF',
    fullscreen: '全屏',
    boardEmpty: '该大屏暂无图表，请切换到设计模式添加',
    pickDashboardFirst: '请先选择大屏',
    moveUp: '上移',
    moveDown: '下移',
    chartSetting: '图表设置'
  },
  flowDef: {
    searchByCode: '按编码搜索',
    colCode: '流程编码',
    colName: '流程名称',
    colVersion: '版本',
    colLatest: '版本态',
    docTitle: '单据标题',
    submitTest: '提交测试单据',
    submitTitleDefault: '测试单-{code}',
    submitTitlePh: '请输入单据标题',
    submitTitleRequired: '请输入单据标题',
    fieldsJson: '字段快照',
    fieldsJsonTip: 'JSON 对象；条件边按这些字段求值（如 days/leaveType）',
    fieldsJsonInvalid: '字段快照必须是合法的 JSON 对象',
    submitOk: '提交成功，审批人待办已生成',
    latestTag: '最新',
    historyTag: '历史',
    publish: '发布',
    publishConfirm: '发布将生成新版本并切换为最新版，确定？',
    publishDone: '已发布 v{version}',
    removeConfirm: '确定删除该流程定义？',
    diffVsLatest: '对比最新版',
    diffTitle: '版本对比：{code}（当前版本 vs 最新版本）',
    diffNodes: '节点差异',
    diffEdges: '边差异',
    diffNoChange: '无差异',
    diffNoOlderVersion: '该版本即为最新版本（或无同编码版本），无可对比项',
    diffRowNotAvailable: '该版本已不在当前列表，请重新打开对比',
    newDefinition: '新建流程定义',
    newDefinitionDefaultName: '未命名流程',
    addNode: '添加审批节点',
    addEnd: '添加结束节点',
    addEdge: '添加连线',
    nodes: '节点',
    edges: '连线',
    nodeId: '节点 ID',
    nodeName: '节点名称',
    assignees: '审批人',
    assigneeDeptLeader: '部门主管',
    assigneeRoleAdmin: '管理员角色（role:admin）',
    multiMode: '多签模式',
    threshold: '门槛',
    actions: '开放动作',
    edgeFrom: '起点',
    edgeTo: '终点',
    hasCondition: '条件',
    condField: '字段',
    condOp: '比较符',
    condValue: '值',
    graphInvalid: '流程图校验未通过，请按错误清单修正',
    codeNameRequired: '编码与名称必填',
    graphUnreadable: '这一版流程的图数据读不出来：画布显示为空，但「空」不代表原存储就是空流程',
    graphUnreadableConfirm: '确认后用标准骨架（开始 → 审批 → 结束）重建画布，保存将替换库中无法解析的原图',
    graphUnreadableSeeded: '画布已按标准骨架重建：请补齐审批人与连线后再保存，原图内容无法找回',
    graphUnreadableBlocked: '图数据读不出来，已禁止保存；如需重建这一版流程，请在上方显式勾选确认',
    edgeConditionFieldRequired:
      '边 {from} → {to}: 已勾选"有条件"但字段名为空——保存会把它落成无条件边，请填写字段名或取消勾选',
    diffGraphUnreadable:
      '无法对比：版本 {ids} 的图数据读不出来，这不代表两个版本一致。请先修复其存储内容，或在该版本的设计器里确认后重画',
    // 流程图前端校验消息：flowGraph.ts 是纯函数（无 i18n 上下文），只产出 key + 参数，由渲染端 t() 翻译
    validate: {
      nodesEmpty: 'nodes 不能为空',
      nodesOverLimit: '节点数超上界（≤{max}）',
      edgesOverLimit: '边数超上界（≤{max}）',
      nodeIdInvalid: '节点 id 非法（1-{max} 字符）: {id}',
      nodeIdDuplicated: '节点 id 重复: {id}',
      nodeTypeNotAllowed: '节点类型不在白名单: {type}',
      approveNodeMissingAssignees: '审批节点 {id} 缺少 assignees',
      assigneeInvalid: '节点 {id} 审批人形态非法: {assignee}（仅 dept_leader / role:<key>）',
      multiModeInvalid: '节点 {id} 多签模式非法: {mode}',
      thresholdNotPositiveInt: '节点 {id} 的 threshold 必须为正整数',
      thresholdOutOfRange: '节点 {id} threshold 越界: {threshold}',
      weightedMissingThreshold: '加权节点 {id} 缺少 threshold',
      actionNotAllowed: '节点 {id} 动作不在白名单: {action}',
      startCountMustBeOne: 'start 节点必须恰好 1 个，实际 {count}',
      endCountMustBeOne: 'end 节点必须恰好 1 个，实际 {count}',
      edgeFromMissing: '边起点不存在: {from}',
      edgeToMissing: '边终点不存在: {to}',
      selfLoop: '自环边: {id}',
      duplicateEdge: '重复边: {from} → {to}',
      conditionFieldInvalid: '边 {from} → {to}: 条件字段名非法: {field}',
      conditionOpNotAllowed: '边 {from} → {to}: 比较符不在白名单: {op}',
      conditionValueInvalid: '边 {from} → {to}: 条件值仅允许字符串或数字',
      endUnreachable: 'start 不可达 end（流程无出口）',
      approveNodeUnreachable: '审批节点 {id} 不可达（孤立节点）',
      cycleDetected: '检测到环: {from} → {to}',
      multipleDefaultOutgoing: '节点 {id} 存在多条无条件默认出边（路由歧义，仅第一条会被采用）'
    }
  },
  flow: {
    pendingAlert: '您有 {count} 条审批待办待处理',
    tabTodo: '我的待办',
    tabMine: '我发起的单据',
    tabDone: '已办',
    tabAll: '全部单据',
    colTitle: '单据标题',
    colApplicant: '提交人',
    colNode: '当前节点',
    colType: '审批方式',
    colDue: '办理时限',
    colLeaveType: '请假类型',
    colDays: '天数',
    colMode: '审批模式',
    colStatus: '状态',
    colRound: '轮次',
    colBizId: '单据ID',
    colAction: '审批动作',
    colComment: '审批意见',
    colActedAt: '审批时间',
    typeSingle: '单审',
    typeCountersign: '会签',
    typeOrSign: '或签',
    typeWeighted: '加权票',
    actApprove: '同意',
    actReject: '驳回',
    actApproveShort: '同意',
    actRejectShort: '驳回',
    btnExport: '导出',
    exportNoData: '暂无可导出的数据',
    cardMyTodo: '我的待办',
    cardMyTodoDesc: '待处理审批任务',
    cardTodoEmpty: '暂无待办',
    actTransfer: '转办',
    actCountersign: '加签',
    actCountersignDel: '减签',
    actWithdraw: '撤回',
    confirmWithdraw: '确定撤回「{title}」？撤回后审批人待办将立即消失。',
    confirmResubmit: '确定重新提交「{title}」？提交后会再次进入审批流程，审批人将重新收到待办。',
    actResubmit: '重新提交',
    btnSubmit: '提交请假单',
    submitTitle: '提交请假申请',
    detailTitle: '审批详情',
    timeline: '审批时间线',
    formTitle: '单据标题',
    formLeaveType: '请假类型',
    formDays: '请假天数',
    formMode: '审批模式',
    formReason: '事由',
    formComment: '审批意见',
    formToUser: '目标用户（用户 ID）',
    phToUser: '输入用户名远程搜索',
    phToUserDel: '选择本节点另一名审批人（减签后须至少剩一名）',
    userOptionsFailed: '用户候选加载失败，当前无法选择目标用户',
    actTitle: {
      approve: '同意审批',
      reject: '驳回审批',
      transfer: '转办审批',
      countersign: '加签审批',
      countersignDel: '减签审批'
    },
    rules: {
      title: '请输入单据标题',
      days: '请输入请假天数',
      toUserRequired: '请选择目标用户'
    },
    leave: {
      annual: '年假',
      sick: '病假',
      personal: '事假'
    },
    status: {
      pending: '待审批',
      approved: '已通过',
      rejected: '已驳回',
      cancelled: '已取消',
      transferred: '已转办',
      withdrawn: '已撤回',
      draft: '草稿'
    },
    action: {
      submit: '提交',
      approve: '同意',
      reject: '驳回',
      withdraw: '撤回',
      transfer: '转办',
      delegate: '委托',
      countersign_add: '加签',
      countersign_del: '减签',
      timeout_remind: '超时提醒'
    },
    msgSubmitted: '提交成功，已进入审批流程',
    msgNoTaskFound: '未找到该单据的待办任务'
  },
  aiPanel: {
    historyTitle: '查询历史',
    historyRecent: '仅显示最近 20 条',
    historyViewAll: '查看全部',
    history: {
      time: '时间',
      question: '问题',
      rows: '行数',
      status: '状态',
      ok: '成功',
      failed: '失败',
      empty: '暂无查询历史',
      loadFail: '查询历史加载失败',
      replay: '重放',
      replayFailed: '重放失败',
      remove: '删除',
      confirmRemove: '确认删除这条查询历史？删除后不可恢复'
    },
    title: 'AI 数据助手（自然语言查数据）',
    toggleTables: '可查询范围',
    tablesTitle: '可查询的表（白名单）',
    noTables: '未获取到白名单表',
    tablesLoadFail: '白名单表加载失败',
    placeholder: '用自然语言描述你要查的数据，例如：最近 7 天每天新增多少用户',
    ask: '查询',
    hint: '结果由 AI 生成 SQL 并经安全校验后执行（只读查询，自动按租户隔离、过滤软删、屏蔽敏感列与字段权限隐藏列，并叠加行级数据权限）',
    resultTitle: '查询结果',
    rowCount: '{n} 行',
    tokenUsage: '{promptTokens}+{completionTokens} tokens（共 {totalTokens}）',
    exportCsv: '导出 CSV',
    generatedSql: '生成的 SQL（引用表）：',
    emptyResult: '查询成功，但没有符合条件的数据',
    askFailed: 'AI 查询失败，请稍后再试',
    multiTurn: '多轮追问',
    newConversation: '新对话',
    multiTurnHint: '追问会带上本对话最近 3 轮问题与 SQL',
    stream: '流式输出',
    streamHint: '实时展示生成进度，可随时停止',
    streamTitle: '流式生成',
    streamWaiting: '正在准备查询…',
    streamStopped: '已停止生成',
    streamInterrupted: '流式响应中断，请重试',
    stopStream: '停止生成',
    streamStage: {
      loading_context: '加载对话上下文…',
      generating: '模型生成中…',
      validating: '校验 SQL 安全性…',
      rewriting: '受控重写中…',
      executing: '执行查询中…',
      finalizing: '整理结果中…'
    },
    favoritesTitle: '常用问题',
    favoritesEmpty: '暂无收藏，点击“收藏问题”保存当前问题',
    favoritesLoadFail: '常用问题加载失败',
    favorite: '收藏问题',
    favorited: '已收藏',
    favoriteFailed: '收藏失败，请稍后再试',
    favoriteRemoveFailed: '移除收藏失败，请稍后再试',
    chartView: '图表',
    chartTable: '表格',
    chartUnavailable: '当前数据暂无可视化内容',
    chartRecommended: '推荐：{type}',
    chartType: {
      bar: '柱状图',
      line: '折线图',
      pie: '饼图'
    },
    tpl1: '系统里有多少个启用的用户？',
    tpl2: '最近 10 条登录日志',
    tpl3: '每个部门各有多少用户？'
  }
}

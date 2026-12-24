// zh-CN · 分类：common（通用基础）
// split_i18n.py 为一次性迁移脚本（旧单文件 locales/zh-CN.ts|en-US.ts 已删除），本文件即事实源，新增/修改文案直接改这里

export default {
  common: {
    // b352：参数化弹窗标题/启停结果——替代 `t('common.add') + t('模块名')` 等裸拼接
    //（en 拼出 "AddMenu Management" / "EnabledOperation succeeded"；zh 与原拼接逐字一致）
    addTitle: '新增{module}',
    editTitle: '修改{module}',
    statusChangeSuccess: '{action}成功',
    // 按钮文本
    confirm: '确 定',
    cancel: '取 消',
    save: '保存',
    edit: '修改',
    delete: '删除',
    add: '新增',
    search: '搜索',
    reset: '重置',
    export: '导出',
    import: '导入',
    refresh: '刷新',
    close: '关 闭',
    clear: '清空',
    submit: '提交',
    back: '返回',
    expand: '展开',
    collapse: '收起',
    yes: '是',
    no: '否',
    // 多租户 Phase 3：平台租户展示名（tenant_id = 0）
    platformTenant: '平台',
    // 多租户 Phase 3：业务列表页「所属租户」归属列标题（[ui].show_tenant_column）
    tenantColumn: '所属租户',
    // 业务列表页「按租户筛选」输入框占位文案（[ui].tenant_filter）
    tenantFilterPlaceholder: '租户号',
    detail: '详细',
    download: '下载',
    upload: '上传文件',
    batchDelete: '批量删除',
    copy: '复制',
    copyLink: '复制链接',
    create: '创建',
    viewAll: '查看全部',
    all: '全部',
    inputText: '请输入',
    preview: '预览',
    sync: '同步',
    // TierS-6: 图表下载
    downloadChart: '下载为图片',
    // b112：落盘不可观测，成功提示只能表述为"已发起"（"图表已下载"是一种假成功）
    chartDownloading: '已发起下载，请留意浏览器下载记录',
    chartDownloadFail: '图表下载失败',
    chartNotReady: '图表尚未加载，请稍后再试',
    // 状态文本
    loading: '加载中...',
    success: '操作成功',
    failed: '操作失败',
    fullscreenFail: '无法切换全屏：浏览器拒绝了该操作（可能被嵌入策略或权限设置阻止）',
    noData: '暂无数据',
    empty: '暂无数据',
    // TierA-4: 空状态 CTA
    emptyActionCreate: '立即创建',
    emptyActionReset: '重置筛选',
    tip: '提示',
    // b339：列表连接符（顿号只在中文成立，英文必须 ', '）
    listSeparator: '、',
    // b339：毫秒单位（列表/详情/小组件同一口径）
    unitMs: '毫秒',
    unsavedConfirm: '当前表单内容尚未保存，确定要离开吗？',
    leaveWithoutSaving: '不保存并离开',
    warning: '警告',
    error: '错误',
    other: '其他',
    status: '状态',
    enabled: '启用',
    disabled: '停用',
    normal: '正常',
    stop: '停用',
    fail: '失败',
    successStatus: '成功',
    waiting: '等待中',
    running: '进行中',
    completed: '已完成',
    // 登录注册
    login: '登 录',
    logging: '登 录 中...',
    logout: '退出登录',
    logoutConfirm: '确定注销并退出系统吗？',
    relogin: '重新登录',
    reloginConfirm: '登录状态已过期，您可以继续留在该页面，或者重新登录',
    register: '注 册',
    registering: '注 册 中...',
    profile: '个人中心',
    // 操作成功提示
    addSuccess: '新增成功',
    editSuccess: '修改成功',
    deleteSuccess: '删除成功',
    operationSuccess: '操作成功',
    importSuccess: '导入成功',
    exportSuccess: '导出成功',
    exporting: '正在导出，数据量较大时请稍候…',
    copySuccess: '复制成功',
    copyFail: '复制失败',
    saveSuccess: '保存成功',
    refreshSuccess: '刷新成功',
    clearSuccess: '清空成功',
    clearFailed: '清空失败：本地存储不可用或已满，数据未被删除',
    batchDeleteSuccess: '批量删除成功',
    uploadSuccess: '上传成功',
    restoreSuccess: '恢复成功',
    // 确认提示模板
    confirmDelete: '是否确认删除编号为 "{ids}" 的数据项？',
    confirmDeleteName: '是否确认删除名称为 "{name}" 的数据项？',
    confirmClear: '是否确认清空所有数据项？',
    confirmBatchDelete: '确认删除选中的 {count} 条数据？',
    confirmCancelAuth: '是否取消选中用户授权数据项？',
    confirmForceLogout: '是否确认强退名称为 "{name}" 的用户？',
    // 错误提示
    selectToDelete: '请选择要删除的数据',
    selectToImport: '请选择要导入的数据',
    selectToExport: '请选择要导出的数据',
    selectToEdit: '请选择要修改的数据',
    selectOneToUnlock: '请选择一条要解锁的记录',
    selectUser: '请选择要分配的用户',
    fileTooLarge: '文件大小不能超过 10MB',
    formValidationFailed: '表单校验未通过，请重新检查提交内容',
    // 通行密钥（WebAuthn）浏览器侧结局：与接口错误分家，后者由请求层统一提示
    passkeyUnsupported: '当前环境不支持通行密钥（浏览器能力被禁用或站点非安全上下文）',
    passkeyInvalid: '通行密钥数据无效或已被使用，请重试',
    passkeyNoCredential: '没有可用的通行密钥，请先在个人中心添加',
    // 系统提示
    systemTip: '系统提示',
    gotIt: '我知道了',
    downloading: '正在下载数据，请稍候',
    routeLoadFailed: '路由加载失败',
    loginExpired: '登录已过期，请重新登录',
    downloadError: '下载文件出现错误，请联系管理员！',
    // P2/N5：导出截断提示
    exportTruncated: '导出数据已达上限，仅导出部分记录（如需全量请缩小查询范围）',
    // b632：通用异步大导出入口与提交成功提示
    asyncExport: '异步导出',
    asyncExportSubmitted: '已提交后台导出任务，可在任务中心查看进度并下载',
    // b636：通用异步导入入口
    asyncImport: '异步导入',
    // b432：深翻页钳制提示。后端 `offset_of` 把页码钳到 MAX_PAGE_NUM（1000）以限制
    // OFFSET 扫描代价，但**返回值不是你要的那一页**——不提示的话用户会以为自己在
    // 第 2000 页看数据，实际是第 1000 页的重复内容（做核对的人会据此得出错误结论）。
    pageNumClamped: '数据量较大，最多只能浏览前 {max} 页（当前显示第 {max} 页）。更早的数据请缩小筛选范围或使用导出',
    // b482：每页条数钳制提示。后端 `PageDomain::limit()` 把 pageSize 钳到 100 条，
    // 此前完全静默（响应里 rows 变短、分页器仍写"每页 1000 条"）。用户按"我选了
    // 1000 条"估算覆盖面时会漏看数据，故与页码钳制同样提示一次并回填真实条数。
    pageSizeClamped: '每页条数超过上限，已按每页 {max} 条显示',
    // request.ts 错误消息
    repeatSubmitWarning: '数据正在处理，请勿重复提交',
    requestSizeExceeded: '请求数据大小超出允许的5M限制，无法进行防重复提交验证。',
    sessionExpired: '无效的会话，或者会话已过期，请重新登录。',
    crossTabLogout: '登录状态已在其他标签页结束，请重新登录。',
    reloginCanceled: '用户取消重新登录。',
    usernameOrPasswordError: '用户名或密码错误',
    passwordError: '密码错误',
    requestParamError: '请求参数错误',
    noPermission: '当前操作没有权限',
    crudCapabilityMissing: '当前页面未开放该操作，请联系管理员配置相应能力',
    tooManyRequests: '请求过于频繁，请稍后再试',
    // 429 且响应带 Retry-After 时的补充（b138：直连通道此前把该头整个丢弃）
    retryAfterSeconds: '请在 {seconds} 秒后重试',
    serviceUnavailable: '服务暂时不可用，请稍后重试',
    backendConnectionError: '后端接口连接异常',
    // b143：服务端把 HTML 当接口响应回（同源兜底/反代配置错误），不得当成功
    unexpectedResponse: '服务返回了网页而不是数据（接口地址可能不存在），请刷新后重试',
    requestTimeout: '系统接口请求超时',
    requestError: '系统接口{code}异常',
    retryHint: '{message}，点击此处重试',
    // 通用加载/刷新失败提示（用于 catch 块向用户反馈）
    loadFailed: '数据加载失败，请刷新重试',
    // b346：深链参数非法（缺参/非正数/被截断的旧书签）时给"明确的死路"，而不是空白表单。
    // 与 loadFailed 分开：这个分支重试必然还失败，只应提供"返回列表"。
    invalidParam: '链接参数无效或已失效，请返回列表重新进入',
    // 列表空态「加载失败」分支的重试按钮
    retry: '重试',
    // 刷新失败但屏上仍是最近一次成功加载的数据时的显式标注
    staleDataHint: '数据刷新失败，当前展示为最近一次成功加载的数据',
    // 同上，但带上可对照日志的截止时刻（b108 起陈旧横幅一律带时间）
    staleDataHintAt: '数据刷新失败，当前展示为 {time} 加载的数据',
    loadDetailFailed: '详情加载失败，请稍后重试',
    submitFailed: '提交失败，请稍后重试',
    cacheRefreshFailed: '缓存刷新失败，前端可能显示脏数据',
    treeLoadFailed: '树结构加载失败',
    // 候选源（下拉）只加载到一页时的可见提示：总数来自服务端 total，不按请求值判（b134）
    optionsTruncated: '仅显示前 {count} 条（共 {total} 条），请用搜索缩小范围',
    // G17：列表/请求类接口失败的统一反馈
    requestFailed: '请求失败，请稍后重试',
    // 通用列
    column: {
      id: '编号',
      name: '名称',
      status: '状态',
      createTime: '创建时间',
      updateTime: '更新时间',
      createBy: '创建者',
      updateBy: '更新者',
      remark: '备注',
      operation: '操作',
      sort: '序号',
      type: '类型',
      description: '描述',
      size: '大小',
      duration: '耗时',
      progress: '进度',
      message: '消息',
      operator: '操作者',
      result: '结果'
    },
    form: {
      startDate: '开始日期',
      endDate: '结束日期',
      keyword: '请输入关键词',
      selectPlaceholder: '请选择',
      inputPlaceholder: '请输入',
      // b352：参数化必填提示——替代 `t('inputPlaceholder') + t('字段名')` 裸拼接
      //（zh 汉字相连恰好成立，en 拼出 "Please inputUsername"）
      inputRequired: '请输入{field}'
    },
    formDraft: {
      confirmRestore: '检测到未提交的草稿，是否恢复？',
      restoreSuccess: '草稿已恢复',
      restoreFailed: '草稿恢复失败'
    }
  },
  layout: {
    tabbar: {
      mine: '我的',
      navLabel: '底部导航'
    },
    forceLogoutMessage: '您已被管理员强制下线，请重新登录',
    tour: {
      sidebarTitle: '侧边栏菜单',
      sidebarContent: '点击菜单项导航到对应页面。可点击折叠按钮收起侧边栏。',
      navbarTitle: '顶部导航栏',
      navbarContent: '包含面包屑、菜单搜索、全屏切换、主题切换、通知铃铛、用户菜单等。',
      tagsViewTitle: '标签页',
      tagsViewContent: '已访问的页面会以标签页形式展示，右键标签可关闭/刷新/关闭其他。',
      appMainTitle: '主内容区',
      appMainContent: '当前页面的内容会在此区域显示。'
    },
    navbar: {
      skipToContent: '跳转到主内容',
      enterFullscreen: '进入全屏',
      exitFullscreen: '退出全屏',
      commandPalette: '命令面板',
      favorites: '收藏菜单',
      favEmpty: '暂无收藏菜单',
      favTip: '在侧边栏右键菜单添加收藏',
      clearFavorites: '清空收藏',
      recent: '最近访问',
      recentEmpty: '暂无访问记录',
      sourceCode: '源码地址',
      docs: '文档地址',
      themeMode: '主题模式',
      language: '多语言',
      layoutSize: '布局大小',
      preferences: '偏好设置',
      notifications: '消息通知',
      myMessages: '我的消息',
      avatarAlt: '{name}的头像',
      layoutSettings: '布局设置',
      lockScreen: '锁定屏幕'
    },
    tagsView: {
      scrollLeft: '向左滚动标签',
      scrollRight: '向右滚动标签',
      closeTag: '关闭标签 {title}',
      closeCurrent: '关闭当前',
      closeOthers: '关闭其他',
      closeLeft: '关闭左侧',
      closeRight: '关闭右侧',
      closeAll: '全部关闭',
      fullscreen: '全屏显示',
      exitFullscreen: '退出全屏',
      refreshCurrent: '刷新当前页面',
      refreshPage: '刷新页面',
      tagActions: '标签页操作'
    },
    settings: {
      menuNavSetting: '菜单导航设置',
      leftMenu: '左侧菜单',
      mixedMenu: '混合菜单',
      topMenu: '顶部菜单',
      themeStyleSetting: '主题风格设置',
      autoThemeStyle: '跟随主题（自动）',
      autoThemePreview: '跟随主题风格预览',
      darkThemeStyle: '深色主题风格',
      darkThemePreview: '深色主题风格预览',
      lightThemeStyle: '浅色主题风格',
      lightThemePreview: '浅色主题风格预览',
      iconCheck: '图标: check',
      themeColor: '主题颜色',
      systemLayoutConfig: '系统布局配置',
      enableTagsView: '开启页签',
      persistTagsView: '持久化标签页',
      showTagsIcon: '显示页签图标',
      tagsViewStyle: '标签页样式',
      styleCard: '卡片',
      styleChrome: '谷歌',
      fixedHeader: '固定 Header',
      showLogo: '显示 Logo',
      dynamicTitle: '动态标题',
      footerCopyright: '底部版权',
      advancedThemeEditor: '高级主题编辑器',
      saveConfig: '保存配置',
      resetConfig: '重置配置',
      savingTip: '正在保存到本地，请稍候...',
      resettingTip: '正在清除设置并刷新，请稍候...'
    },
    headerNotice: {
      detailTitle: '公告详情',
      detailLoadFailed: '公告详情加载失败，请重试',
      empty: '暂无公告',
      loadFailed: '公告加载失败，显示的可能不是最新内容',
      statusClosed: '已关闭',
      ariaWithUnread: '消息通知，{count} 条未读',
      ariaNoUnread: '消息通知，无未读消息',
      // b126 ⑤：角标是上一次成功取数的值，刷新失败时它仍是旧数——必须让用户分辨"没有新公告"与"没刷动"
      ariaStaleSuffix: '（上次刷新失败，数字可能不是最新）',
      staleDotLabel: '公告刷新失败',
      desktopNotifyOff: '浏览器通知未开启，公告只在站内铃铛提醒'
    },
    topNav: {
      moreMenus: '更多菜单'
    },
    innerLink: {
      loading: '正在加载页面，请稍候！'
    }
  },
  theme: {
    modeTitle: '外观模式',
    light: '亮色',
    dark: '暗色',
    auto: '跟随系统',
    lightDesc: '始终使用亮色主题',
    darkDesc: '始终使用暗色主题',
    autoDesc: '跟随系统主题自动切换',
    applied: '主题已切换'
  },
  headerSearch: {
    placeholder: '菜单搜索，支持标题、URL模糊查询',
    resultCount: '找到 {count} 个结果',
    noResult: '未找到 "{keyword}" 相关菜单',
    noResultTip: '试试其他关键词或路径',
    switchShortcut: '切换',
    selectShortcut: '选择',
    closeShortcut: '关闭',
    menuAriaLabel: '菜单：{title}',
    openAriaLabel: '打开菜单搜索',
    placeholderWithData: '搜索菜单、用户、角色、字典（2 个字以上自动搜索数据）',
    group: {
      menu: '菜单',
      user: '用户',
      role: '角色',
      dict: '字典'
    }
  },
  rightToolbar: {
    hideSearch: '隐藏搜索',
    showSearch: '显示搜索',
    refresh: '刷新',
    columns: '显隐列',
    columnDisplay: '列展示',
    showHideTitle: '显示/隐藏',
    show: '显示',
    hide: '隐藏'
  },
  themeEditor: {
    themeColor: '主题色',
    pickColor: '选择主题色 {color}',
    custom: '自定义',
    customTip: '点击选择任意颜色',
    sideTheme: '侧边栏主题',
    sideAuto: '跟随主题',
    sideDark: '深色',
    sideLight: '浅色',
    darkMode: '暗黑模式',
    darkModeTip: '或按 Ctrl+Shift+D 切换',
    followSystem: '跟随系统',
    followSystemTip: '自动跟随操作系统的暗色模式',
    reset: '恢复默认',
    followSystemEnabled: '已开启跟随系统暗色模式',
    resetSuccess: '已恢复默认主题'
  },
  langSelect: {
    simplifiedChinese: '简体中文',
    english: 'English',
    switchingLanguage: '正在切换语言，请稍候...',
    switchSuccess: '语言切换成功',
    switchFailed: '语言包加载失败，已保留原语言',
    switchNotPersisted: '语言已切换，但偏好未能保存（刷新后可能回退）',
    triggerAriaLabel: '切换语言'
  },
  sizeSelect: {
    large: '较大',
    default: '默认',
    small: '稍小',
    settingLayoutSize: '正在设置布局大小，请稍候...',
    triggerAriaLabel: '切换组件尺寸'
  },
  editableCell: {
    empty: '（空）',
    validateFailed: '校验失败'
  },
  breadcrumb: {
    home: '首页'
  },
  hamburger: {
    collapseSidebar: '折叠侧边栏',
    expandSidebar: '展开侧边栏'
  },
  iconSelect: {
    placeholder: '请输入图标名称',
    selectIcon: '选择图标 {name}',
    listboxLabel: '图标列表，使用方向键导航，回车选择'
  },
  envBanner: {
    tip: '当前为非生产环境，数据与操作仅用于测试',
    ariaLabel: '当前运行环境标识'
  },
  // b117：Service Worker 新版本提示（用户手动刷新，不静默打断未保存内容）
  swUpdate: {
    title: '系统有新版本',
    desc: '刷新后生效。未保存的修改会丢失，建议先保存再刷新。',
    reload: '立即刷新',
    later: '稍后'
  },
  // b122：浏览器网络状态横幅（只陈述浏览器报告的连通性，不承诺后端可达）
  networkBanner: {
    offline: '网络连接已断开，操作可能失败；恢复后会自动提示',
    recovered: '网络连接已恢复',
    ariaLabel: '网络连接状态'
  },
  // b628：列表筛选方案（服务端个人筛选视图）菜单与弹窗文案
  filterScheme: {
    title: '筛选方案',
    saveCurrent: '保存当前筛选…',
    resetCurrent: '重置当前筛选',
    empty: '当前页面暂无已保存方案',
    loading: '加载中…',
    manage: '管理已保存方案…',
    saveTitle: '保存筛选方案',
    nameLabel: '方案名称',
    namePlaceholder: '请输入方案名称（同页同名将覆盖）',
    saveTip: '保存当前筛选条件，可在任意设备上从筛选方案菜单应用；仅保存输入框、下拉等标量条件，不保存分页位置。',
    save: '保存',
    cancel: '取消',
    delete: '删除',
    deleteAria: '删除筛选方案 {name}',
    deleteConfirm: '确认删除筛选方案「{name}」吗？',
    manageTitle: '管理筛选方案',
    saved: '已保存筛选方案「{name}」',
    deleted: '已删除筛选方案「{name}」',
    applied: '已应用筛选方案「{name}」',
    nameRequired: '请输入方案名称',
    defaultName: '方案',
    sharedSection: '团队共享',
    sharedBadge: '全租户共享',
    sharedDeptBadge: '本部门共享',
    sharedOwner: '由 {owner} 共享',
    shareLabel: '分享给团队成员',
    shareHint: '同一租户的成员可在本页筛选方案菜单中看到并应用此方案（仅共享筛选条件，不含个人数据）',
    shareScopeLabel: '共享范围',
    shareScopeTenant: '全租户成员',
    shareScopeDepartment: '仅本部门成员',
    shareScopeCustom: '指定用户 / 角色',
    shareDeptHint: '仅与您同一部门的成员可在本页筛选方案菜单中看到并应用此方案（仅共享筛选条件，不含个人数据）',
    shareDeptSubLabel: '包含子部门成员',
    shareDeptSubHint:
      '与您同一部门及下级部门的成员可在本页筛选方案菜单中看到并应用此方案（仅共享筛选条件，不含个人数据）',
    shareCustomHint:
      '仅所选用户及所选角色中的成员可在本页筛选方案菜单中看到并应用此方案（仅共享筛选条件，不含个人数据）',
    privateHint: '当前为私有方案，仅自己可见；勾选“分享给团队成员”后可设置共享范围',
    shareUsersLabel: '共享用户',
    shareUsersPlaceholder: '选择一个或多个用户（可搜索）',
    shareRolesLabel: '共享角色',
    shareRolesPlaceholder: '选择一个或多个角色（可搜索）',
    shareTargetRequired: '请至少选择一个共享用户或共享角色',
    shareOptionsLoading: '正在加载可选用户与角色…',
    shareOptionsEmpty: '当前租户暂无可选的其他启用用户或角色',
    shareOptionsFailed: '加载共享候选失败',
    shareOptionsRetry: '重试',
    deptTag: '本部门',
    deptSubTag: '本部门及子部门',
    customTag: '指定成员',
    tenantTag: '全租户',
    sharedCustomBadge: '指定成员共享',
    sharedDeptSubBadge: '本部门及子部门共享',
    shareSettings: '共享设置',
    shareSettingsAria: '编辑筛选方案 {name} 的共享设置',
    shareSettingsTitle: '共享设置',
    shareSettingsSaved: '已更新筛选方案「{name}」的共享设置',
    transfer: '转移',
    transferAria: '转移筛选方案 {name} 给其他用户',
    transferTitle: '转移筛选方案',
    transferTargetLabel: '接收用户',
    transferTargetPlaceholder: '选择接收该方案的同租户用户（可搜索）',
    transferHint: '转移后该方案及其共享归属将移到对方名下，并从您的方案列表移除；此操作不可撤销。',
    transferTargetRequired: '请选择接收用户',
    transferConfirm: '确认转移',
    transferEmpty: '当前租户暂无其他启用用户可供转移',
    transferred: '已将筛选方案「{name}」转移给 {target}',
    shareAria: '分享筛选方案 {name}',
    unshareAria: '取消分享筛选方案 {name}',
    unshare: '取消分享',
    share: '分享',
    toDeptScope: '改为仅本部门',
    toTenantScope: '改为全租户',
    toDeptScopeAria: '将筛选方案 {name} 改为仅本部门共享',
    toTenantScopeAria: '将筛选方案 {name} 改为全租户共享',
    sharedDone: '已分享筛选方案「{name}」',
    unsharedDone: '已取消分享筛选方案「{name}」',
    scopeToDeptDone: '已将筛选方案「{name}」改为仅本部门共享',
    scopeToTenantDone: '已将筛选方案「{name}」改为全租户共享',
    sharedApplied: '已应用 {owner} 共享的方案「{name}」',
    sharedEmpty: '当前页面暂无团队共享方案'
  },
  // b151：字典"没加载出来"的全局出口（N-150-A）。
  // 立案事实：下拉/单选/状态标签在字典读取失败时与"这个字典本来就没有项"逐像素同形。
  // 文案只此一处定义，各页面不得再补第二条同义提示（b125⑤：同一次失败只许一句）。
  dictNotice: {
    summary: '以下字典未能加载，相关下拉与状态标签可能显示为空',
    item: '{name}（HTTP {status}）',
    itemUnknown: '{name}（后端未返回状态码）',
    retry: '重新加载',
    ariaLabel: '字典加载失败提示'
  },
  // b126 ⑤：浏览器存储写不进去（隐私模式 / 站点数据被禁 / 配额满）时的唯一一句话。
  // 措辞只在这里定义一处（`utils/persistResult.ts`），各页面不得再补第二条同义提示。
  persist: {
    writeFailed: '浏览器没能保存「{target}」，本次修改不会在下次访问时保留（多为隐私模式或本地存储已满）',
    readFailed: '浏览器读不出上次保存的「{target}」，这次按默认值显示（多为隐私模式或本地存储被禁用）',
    targets: {
      generic: '本地设置',
      searchQuery: '列表筛选条件',
      tagsView: '已打开的标签页',
      dashboardLayout: '仪表盘卡片布局',
      layout: '布局设置',
      announcement: '公告关闭状态',
      tour: '新手引导完成状态',
      pwdChrType: '密码字符限制',
      userPrefs: '用户偏好设置'
    }
  }
}

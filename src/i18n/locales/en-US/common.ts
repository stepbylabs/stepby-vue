// en-US · 分类：common（通用基础）
// split_i18n.py 为一次性迁移脚本（旧单文件 locales/zh-CN.ts|en-US.ts 已删除），本文件即事实源，新增/修改文案直接改这里

export default {
  common: {
    // b352：parameterized dialog title / status-change result — replaces the same
    // family of raw concatenation ("AddMenu Management" / "EnabledOperation succeeded")
    addTitle: 'Add {module}',
    editTitle: 'Edit {module}',
    statusChangeSuccess: '{action} successfully',
    // Button text
    confirm: 'OK',
    cancel: 'Cancel',
    save: 'Save',
    edit: 'Edit',
    delete: 'Delete',
    add: 'Add',
    search: 'Search',
    reset: 'Reset',
    export: 'Export',
    import: 'Import',
    refresh: 'Refresh',
    close: 'Close',
    clear: 'Clear',
    submit: 'Submit',
    back: 'Back',
    expand: 'Expand',
    collapse: 'Collapse',
    yes: 'Yes',
    no: 'No',
    // Multi-tenant Phase 3: platform tenant display name (tenant_id = 0)
    platformTenant: 'Platform',
    // Multi-tenant Phase 3: header of the "tenant ownership" column ([ui].show_tenant_column)
    tenantColumn: 'Tenant',
    // Placeholder of the "filter by tenant" input ([ui].tenant_filter)
    tenantFilterPlaceholder: 'Tenant ID',
    detail: 'Detail',
    download: 'Download',
    upload: 'Upload',
    batchDelete: 'Batch Delete',
    copy: 'Copy',
    copyLink: 'Copy Link',
    create: 'Create',
    viewAll: 'View All',
    all: 'All',
    inputText: 'Please enter',
    preview: 'Preview',
    sync: 'Sync',
    // TierS-6: Chart download
    downloadChart: 'Download as image',
    // b112: whether the file lands on disk is unobservable — the toast must say "started", not "downloaded"
    chartDownloading: 'Download started — check your browser downloads',
    chartDownloadFail: 'Chart download failed',
    chartNotReady: 'Chart not ready, please try again later',
    // Status text
    loading: 'Loading...',
    success: 'Operation succeeded',
    failed: 'Operation failed',
    fullscreenFail: 'Unable to toggle fullscreen: the browser denied the request (embedding policy or permissions)',
    noData: 'No data',
    empty: 'No data',
    // TierA-4: Empty state CTA
    emptyActionCreate: 'Create Now',
    emptyActionReset: 'Reset Filter',
    tip: 'Tip',
    // b339: list joiner (the Chinese enumeration comma is not valid in English)
    listSeparator: ', ',
    // b339: millisecond unit (same wording across lists/details/widgets)
    unitMs: 'ms',
    unsavedConfirm: 'The form has unsaved changes. Leave without saving?',
    leaveWithoutSaving: 'Leave without saving',
    warning: 'Warning',
    error: 'Error',
    other: 'Other',
    status: 'Status',
    enabled: 'Enabled',
    disabled: 'Disabled',
    normal: 'Normal',
    stop: 'Stopped',
    fail: 'Failed',
    successStatus: 'Success',
    waiting: 'Waiting',
    running: 'Running',
    completed: 'Completed',
    // Login & Register
    login: 'Login',
    logging: 'Logging in...',
    logout: 'Logout',
    logoutConfirm: 'Are you sure you want to logout?',
    relogin: 'Re-login',
    reloginConfirm: 'Your session has expired. You can stay on the current page or re-login.',
    register: 'Register',
    registering: 'Registering...',
    profile: 'Profile',
    // Operation success messages
    addSuccess: 'Added successfully',
    editSuccess: 'Updated successfully',
    deleteSuccess: 'Deleted successfully',
    operationSuccess: 'Operation successful',
    importSuccess: 'Imported successfully',
    exportSuccess: 'Exported successfully',
    exporting: 'Exporting, this may take a while for large datasets…',
    copySuccess: 'Copied successfully',
    copyFail: 'Copy failed',
    saveSuccess: 'Saved successfully',
    refreshSuccess: 'Refreshed successfully',
    clearSuccess: 'Cleared successfully',
    clearFailed: 'Clear failed: local storage is unavailable or full; nothing was removed',
    batchDeleteSuccess: 'Batch deleted successfully',
    uploadSuccess: 'Uploaded successfully',
    restoreSuccess: 'Restored successfully',
    // Confirmation templates
    confirmDelete: 'Are you sure to delete the data with ID "{ids}"?',
    confirmDeleteName: 'Are you sure to delete the data named "{name}"?',
    confirmClear: 'Are you sure to clear all data?',
    confirmBatchDelete: 'Confirm to delete {count} selected items?',
    confirmCancelAuth: 'Are you sure to cancel the authorization for the selected users?',
    confirmForceLogout: 'Are you sure to force logout user "{name}"?',
    // Error messages
    selectToDelete: 'Please select data to delete',
    selectToImport: 'Please select data to import',
    selectToExport: 'Please select data to export',
    selectToEdit: 'Please select data to edit',
    selectOneToUnlock: 'Please select one record to unlock',
    selectUser: 'Please select users to assign',
    fileTooLarge: 'File size cannot exceed 10MB',
    formValidationFailed: 'Form validation failed, please check and resubmit',
    // Passkey (WebAuthn) browser-side outcomes; API errors are surfaced by the request layer
    passkeyUnsupported: 'Passkeys are unavailable here (browser capability disabled or insecure context)',
    passkeyInvalid: 'The passkey data is invalid or already used, please retry',
    passkeyNoCredential: 'No passkey is available, please add one in your profile first',
    // System tips
    systemTip: 'System Tip',
    gotIt: 'Got it',
    downloading: 'Downloading data, please wait...',
    routeLoadFailed: 'Route loading failed',
    loginExpired: 'Login expired, please log in again',
    downloadError: 'Download error, please contact the administrator!',
    exportTruncated:
      'Export reached the row limit; only partial records were exported (narrow your query for full export)',
    // b632: generic async large export entry and submission toast
    asyncExport: 'Async Export',
    asyncExportSubmitted: 'Background export task submitted; view progress and download it in Task Center',
    // b636: generic async import entry
    asyncImport: 'Async Import',
    // b432: deep-paging clamp notice (see zh-CN comment for the reason)
    pageNumClamped:
      'Too many records; only the first {max} pages can be browsed (showing page {max}). Narrow your filters or use Export for older data',
    // b482: page-size clamp notice (see zh-CN comment for the reason)
    pageSizeClamped: 'Page size exceeds the limit; showing {max} rows per page',
    // request.ts error messages
    repeatSubmitWarning: 'Data is being processed, please do not submit repeatedly',
    requestSizeExceeded: 'Request data size exceeds the 5M limit, duplicate submission check is skipped.',
    sessionExpired: 'Invalid session or session has expired, please log in again.',
    crossTabLogout: 'Your session was ended in another tab. Please log in again.',
    reloginCanceled: 'User canceled re-login.',
    usernameOrPasswordError: 'Username or password is incorrect',
    passwordError: 'Password is incorrect',
    requestParamError: 'Request parameter error',
    noPermission: 'You do not have permission for this operation',
    crudCapabilityMissing: 'This page does not offer this operation; ask an administrator to enable the capability',
    tooManyRequests: 'Too many requests, please try again later',
    // Shown on 429 when the response carries Retry-After (b138)
    retryAfterSeconds: 'Please retry in {seconds} seconds',
    serviceUnavailable: 'Service is temporarily unavailable, please try again later',
    backendConnectionError: 'Backend API connection failed',
    // b143: the server answered with an HTML page instead of data (same-origin fallback / proxy misconfig)
    unexpectedResponse:
      'The service returned a web page instead of data (the API path may not exist). Please refresh and retry.',
    requestTimeout: 'System API request timed out',
    requestError: 'System API {code} error',
    retryHint: '{message}, click here to retry',
    // Generic load/refresh failure messages (for catch blocks to feedback users)
    loadFailed: 'Failed to load data, please refresh and retry',
    // b346: invalid deep-link param (missing / non-positive / truncated old bookmark).
    // Kept separate from loadFailed: retrying this branch cannot succeed, so only "back" is offered.
    invalidParam: 'The link is invalid or has expired. Please go back to the list and open it again.',
    // Retry button on the list empty state's "load failed" branch
    retry: 'Retry',
    // Explicit annotation when refresh failed but the screen still shows the last successful load
    staleDataHint: 'Refresh failed; showing the last successfully loaded data',
    // Same as above but with a timestamp that can be matched against logs (b108)
    staleDataHintAt: 'Refresh failed; showing data loaded at {time}',
    loadDetailFailed: 'Failed to load detail, please retry later',
    submitFailed: 'Submit failed, please retry later',
    cacheRefreshFailed: 'Cache refresh failed, frontend may show stale data',
    treeLoadFailed: 'Failed to load tree structure',
    // Visible hint when an option source only loaded one page; total comes from the server (b134)
    optionsTruncated: 'Showing the first {count} of {total}; refine your search to narrow it down',
    // G17: unified feedback for list/request failures
    requestFailed: 'Request failed, please try again later',
    // Common columns
    column: {
      id: 'ID',
      name: 'Name',
      status: 'Status',
      createTime: 'Created Time',
      updateTime: 'Updated Time',
      createBy: 'Created By',
      updateBy: 'Updated By',
      remark: 'Remark',
      operation: 'Operation',
      sort: 'Sort',
      type: 'Type',
      description: 'Description',
      size: 'Size',
      duration: 'Duration',
      progress: 'Progress',
      message: 'Message',
      operator: 'Operator',
      result: 'Result'
    },
    form: {
      startDate: 'Start Date',
      endDate: 'End Date',
      keyword: 'Enter keyword',
      selectPlaceholder: 'Please select',
      inputPlaceholder: 'Please input',
      // b352：parameterized required prompt — replaces raw concatenation
      // `t('inputPlaceholder') + t('field')` ("Please inputUsername")
      inputRequired: 'Please input {field}'
    },
    formDraft: {
      confirmRestore: 'Unsaved draft detected. Restore it?',
      restoreSuccess: 'Draft restored',
      restoreFailed: 'Failed to restore draft'
    }
  },
  layout: {
    tabbar: {
      mine: 'Mine',
      navLabel: 'Bottom navigation'
    },
    forceLogoutMessage: 'You have been forced offline by an administrator. Please log in again.',
    tour: {
      sidebarTitle: 'Sidebar Menu',
      sidebarContent: 'Click menu items to navigate to pages. Click the collapse button to fold the sidebar.',
      navbarTitle: 'Top Navigation Bar',
      navbarContent:
        'Contains breadcrumb, menu search, fullscreen toggle, theme switch, notification bell, user menu, etc.',
      tagsViewTitle: 'Tabs',
      tagsViewContent: 'Visited pages are displayed as tabs. Right-click a tab to close/refresh/close others.',
      appMainTitle: 'Main Content Area',
      appMainContent: 'The current page content is displayed in this area.'
    },
    navbar: {
      skipToContent: 'Skip to main content',
      enterFullscreen: 'Enter Fullscreen',
      exitFullscreen: 'Exit Fullscreen',
      commandPalette: 'Command Palette',
      favorites: 'Favorite Menus',
      favEmpty: 'No favorite menus yet',
      favTip: 'Add favorites via the sidebar right-click menu',
      clearFavorites: 'Clear Favorites',
      recent: 'Recent Views',
      recentEmpty: 'No recent views yet',
      sourceCode: 'Source Code',
      docs: 'Documentation',
      themeMode: 'Theme Mode',
      language: 'Language',
      layoutSize: 'Layout Size',
      preferences: 'Preferences',
      notifications: 'Notifications',
      myMessages: 'My Messages',
      avatarAlt: "{name}'s avatar",
      layoutSettings: 'Layout Settings',
      lockScreen: 'Lock Screen'
    },
    tagsView: {
      scrollLeft: 'Scroll tabs left',
      scrollRight: 'Scroll tabs right',
      closeTag: 'Close tab {title}',
      closeCurrent: 'Close Current',
      closeOthers: 'Close Others',
      closeLeft: 'Close Left',
      closeRight: 'Close Right',
      closeAll: 'Close All',
      fullscreen: 'Fullscreen',
      exitFullscreen: 'Exit Fullscreen',
      refreshCurrent: 'Refresh current page',
      refreshPage: 'Refresh Page',
      tagActions: 'Tab actions'
    },
    settings: {
      menuNavSetting: 'Menu Navigation Settings',
      leftMenu: 'Left Menu',
      mixedMenu: 'Mixed Menu',
      topMenu: 'Top Menu',
      themeStyleSetting: 'Theme Style Settings',
      autoThemeStyle: 'Follow Theme (Auto)',
      autoThemePreview: 'Follow theme style preview',
      darkThemeStyle: 'Dark theme style',
      darkThemePreview: 'Dark theme style preview',
      lightThemeStyle: 'Light theme style',
      lightThemePreview: 'Light theme style preview',
      iconCheck: 'Icon: check',
      themeColor: 'Theme Color',
      systemLayoutConfig: 'System Layout Config',
      enableTagsView: 'Enable Tags View',
      persistTagsView: 'Persist Tabs',
      showTagsIcon: 'Show Tab Icons',
      tagsViewStyle: 'Tab Style',
      styleCard: 'Card',
      styleChrome: 'Chrome',
      fixedHeader: 'Fixed Header',
      showLogo: 'Show Logo',
      dynamicTitle: 'Dynamic Title',
      footerCopyright: 'Footer Copyright',
      advancedThemeEditor: 'Advanced Theme Editor',
      saveConfig: 'Save Config',
      resetConfig: 'Reset Config',
      savingTip: 'Saving to local, please wait...',
      resettingTip: 'Clearing settings and refreshing, please wait...'
    },
    headerNotice: {
      detailTitle: 'Notice Details',
      detailLoadFailed: 'Failed to load notice detail, please retry',
      empty: 'No notices',
      loadFailed: 'Failed to load notices; content may be out of date',
      statusClosed: 'Closed',
      ariaWithUnread: 'Notifications, {count} unread',
      ariaNoUnread: 'Notifications, no unread messages',
      // b126 ⑤: the badge is the last successful count; a failed refresh must not read as "nothing new"
      ariaStaleSuffix: ' (last refresh failed, the count may be out of date)',
      staleDotLabel: 'Notice refresh failed',
      desktopNotifyOff: 'Desktop notifications are off; notices only appear in the in-app bell.'
    },
    topNav: {
      moreMenus: 'More Menus'
    },
    innerLink: {
      loading: 'Loading page, please wait...'
    }
  },
  theme: {
    modeTitle: 'Appearance Mode',
    light: 'Light',
    dark: 'Dark',
    auto: 'Follow System',
    lightDesc: 'Always use light theme',
    darkDesc: 'Always use dark theme',
    autoDesc: 'Follow system theme automatically',
    applied: 'Theme switched'
  },
  headerSearch: {
    placeholder: 'Menu search, supports title and URL fuzzy query',
    resultCount: 'Found {count} results',
    noResult: 'No menu found for "{keyword}"',
    noResultTip: 'Try other keywords or paths',
    switchShortcut: 'Switch',
    selectShortcut: 'Select',
    closeShortcut: 'Close',
    menuAriaLabel: 'Menu: {title}',
    openAriaLabel: 'Open menu search',
    placeholderWithData: 'Search menus, users, roles, dictionaries (2+ chars triggers data search)',
    group: {
      menu: 'Menu',
      user: 'User',
      role: 'Role',
      dict: 'Dict'
    }
  },
  rightToolbar: {
    hideSearch: 'Hide Search',
    showSearch: 'Show Search',
    refresh: 'Refresh',
    columns: 'Columns',
    columnDisplay: 'Column Display',
    showHideTitle: 'Show/Hide',
    show: 'Show',
    hide: 'Hide'
  },
  themeEditor: {
    themeColor: 'Theme Color',
    pickColor: 'Select theme color {color}',
    custom: 'Custom',
    customTip: 'Click to select any color',
    sideTheme: 'Sidebar Theme',
    sideAuto: 'Follow Theme',
    sideDark: 'Dark',
    sideLight: 'Light',
    darkMode: 'Dark Mode',
    darkModeTip: 'Or press Ctrl+Shift+D to toggle',
    followSystem: 'Follow System',
    followSystemTip: 'Automatically follow OS dark mode',
    reset: 'Reset to Default',
    followSystemEnabled: 'Follow system dark mode enabled',
    resetSuccess: 'Theme reset to default'
  },
  langSelect: {
    simplifiedChinese: 'Simplified Chinese',
    english: 'English',
    switchingLanguage: 'Switching language, please wait...',
    switchSuccess: 'Language switched successfully',
    switchFailed: 'Failed to load the language pack; previous language kept',
    switchNotPersisted: 'Language switched, but the preference could not be saved (it may revert after reload)',
    triggerAriaLabel: 'Switch language'
  },
  sizeSelect: {
    large: 'Large',
    default: 'Default',
    small: 'Small',
    settingLayoutSize: 'Setting layout size, please wait...',
    triggerAriaLabel: 'Switch component size'
  },
  editableCell: {
    empty: '(empty)',
    validateFailed: 'Validation failed'
  },
  breadcrumb: {
    home: 'Home'
  },
  hamburger: {
    collapseSidebar: 'Collapse Sidebar',
    expandSidebar: 'Expand Sidebar'
  },
  iconSelect: {
    placeholder: 'Enter icon name',
    selectIcon: 'Select icon {name}',
    listboxLabel: 'Icon list, use arrow keys to navigate, Enter to select'
  },
  envBanner: {
    tip: 'Non-production environment: data and actions are for testing only',
    ariaLabel: 'Current runtime environment banner'
  },
  // b117: Service Worker update notice (manual reload so unsaved work is not interrupted)
  swUpdate: {
    title: 'A new version is available',
    desc: 'Reload to apply it. Unsaved changes will be lost — save your work first.',
    reload: 'Reload now',
    later: 'Later'
  },
  // b122: browser connectivity banner (states what the browser reports, not backend reachability)
  networkBanner: {
    offline: 'You are offline. Actions may fail; you will be notified when the connection returns.',
    recovered: 'Connection restored',
    ariaLabel: 'Network connection status'
  },
  // b151: the global exit for "this dictionary did not load" (N-150-A).
  // b628: saved list filter schemes (server-side personal filter views)
  filterScheme: {
    title: 'Filter Schemes',
    saveCurrent: 'Save Current Filter…',
    resetCurrent: 'Reset Current Filter',
    empty: 'No saved schemes for this page',
    loading: 'Loading…',
    manage: 'Manage Saved Schemes…',
    saveTitle: 'Save Filter Scheme',
    nameLabel: 'Scheme Name',
    namePlaceholder: 'Enter a scheme name (same name on this page overwrites)',
    saveTip:
      'Saves the current filter conditions for use on any device from the filter schemes menu. Only scalar inputs and selects are saved; pagination is not.',
    save: 'Save',
    cancel: 'Cancel',
    delete: 'Delete',
    deleteAria: 'Delete filter scheme {name}',
    deleteConfirm: 'Delete filter scheme “{name}”?',
    manageTitle: 'Manage Filter Schemes',
    saved: 'Saved filter scheme “{name}”',
    deleted: 'Deleted filter scheme “{name}”',
    applied: 'Applied filter scheme “{name}”',
    nameRequired: 'Please enter a scheme name',
    defaultName: 'Scheme',
    sharedSection: 'Team Shared',
    sharedBadge: 'Tenant-wide',
    sharedDeptBadge: 'Department only',
    sharedOwner: 'Shared by {owner}',
    shareLabel: 'Share with team members',
    shareHint:
      'Members of the same tenant can see and apply this scheme from the filter schemes menu on this page (only filter conditions are shared, no personal data).',
    shareScopeLabel: 'Share Scope',
    shareScopeTenant: 'All tenant members',
    shareScopeDepartment: 'Same department only',
    shareScopeCustom: 'Specific users / roles',
    shareDeptHint:
      'Only members in the same department can see and apply this scheme from the filter schemes menu on this page (only filter conditions are shared, no personal data).',
    shareDeptSubLabel: 'Include sub-departments',
    shareDeptSubHint:
      'Members in your department and its sub-departments can see and apply this scheme from the filter schemes menu on this page (only filter conditions are shared, no personal data).',
    shareCustomHint:
      'Only selected users and members of selected roles can see and apply this scheme from the filter schemes menu on this page (only filter conditions are shared, no personal data).',
    privateHint:
      'This scheme is private and visible only to you. Check “Share with team members” to configure a share scope.',
    shareUsersLabel: 'Shared Users',
    shareUsersPlaceholder: 'Select one or more users (searchable)',
    shareRolesLabel: 'Shared Roles',
    shareRolesPlaceholder: 'Select one or more roles (searchable)',
    shareTargetRequired: 'Select at least one shared user or role',
    shareOptionsLoading: 'Loading available users and roles…',
    shareOptionsEmpty: 'No other enabled users or roles are available in this tenant',
    shareOptionsFailed: 'Failed to load share candidates',
    shareOptionsRetry: 'Retry',
    deptTag: 'Department',
    deptSubTag: 'Department + sub-depts',
    customTag: 'Specific targets',
    tenantTag: 'Tenant',
    sharedCustomBadge: 'Shared with selected targets',
    sharedDeptSubBadge: 'Shared with department + sub-depts',
    shareSettings: 'Share Settings',
    shareSettingsAria: 'Edit share settings for filter scheme {name}',
    shareSettingsTitle: 'Share Settings',
    shareSettingsSaved: 'Updated share settings for filter scheme “{name}”',
    transfer: 'Transfer',
    transferAria: 'Transfer filter scheme {name} to another user',
    transferTitle: 'Transfer Filter Scheme',
    transferTargetLabel: 'Recipient',
    transferTargetPlaceholder: 'Select a user in the same tenant (searchable)',
    transferHint:
      'After transfer, the scheme and its sharing ownership move to the recipient and are removed from your list. This cannot be undone.',
    transferTargetRequired: 'Select a recipient',
    transferConfirm: 'Transfer',
    transferEmpty: 'No other enabled users are available for transfer in this tenant',
    transferred: 'Transferred filter scheme “{name}” to {target}',
    shareAria: 'Share filter scheme {name}',
    unshareAria: 'Unshare filter scheme {name}',
    unshare: 'Unshare',
    share: 'Share',
    toDeptScope: 'Restrict to department',
    toTenantScope: 'Share tenant-wide',
    toDeptScopeAria: 'Restrict filter scheme {name} to the same department',
    toTenantScopeAria: 'Share filter scheme {name} tenant-wide',
    sharedDone: 'Shared filter scheme “{name}”',
    unsharedDone: 'Unshared filter scheme “{name}”',
    scopeToDeptDone: 'Restricted filter scheme “{name}” to the same department',
    scopeToTenantDone: 'Shared filter scheme “{name}” tenant-wide',
    sharedApplied: 'Applied shared scheme “{name}” from {owner}',
    sharedEmpty: 'No team shared schemes for this page'
  },
  // Before this, a failed dictionary looked pixel-identical to a legitimately empty one
  // in selects, radio groups and status tags. Wording is defined here only (b125⑤).
  dictNotice: {
    summary: 'These dictionaries did not load; related selects and status labels may appear empty',
    item: '{name} (HTTP {status})',
    itemUnknown: '{name} (no status code from the server)',
    retry: 'Reload',
    ariaLabel: 'Dictionary load failure notice'
  },
  // b126 ⑤: the single sentence for "the browser refused to persist this" (private mode,
  // site data blocked, quota full). Wording lives here only (`utils/persistResult.ts`);
  // call sites must not add a second synonymous toast.
  persist: {
    writeFailed:
      'The browser could not save “{target}”. This change will not survive the next visit (private mode or full local storage).',
    readFailed:
      'The browser could not read the saved “{target}”, so defaults are shown (private mode or local storage disabled).',
    targets: {
      generic: 'local settings',
      searchQuery: 'saved list filters',
      tagsView: 'open tabs',
      dashboardLayout: 'dashboard card layout',
      layout: 'layout settings',
      announcement: 'announcement dismissal',
      tour: 'guided tour status',
      pwdChrType: 'password character rule',
      userPrefs: 'user preferences'
    }
  }
}

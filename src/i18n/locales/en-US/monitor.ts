// en-US · 分类：monitor（系统监控）
// split_i18n.py 为一次性迁移脚本（旧单文件 locales/zh-CN.ts|en-US.ts 已删除），本文件即事实源，新增/修改文案直接改这里

export default {
  observability: {
    title: 'Observability',
    loading: 'Loading',
    refresh: 'Refresh',
    refreshSuccess: 'Refreshed',
    clearSuccess: 'Cleared',
    search: 'Search',
    reset: 'Reset',
    empty: 'No data',
    tab: {
      slow: 'Slow Requests',
      error: 'Error Aggregation',
      trace: 'Trace Timeline'
    },
    trace: {
      method: 'Method',
      phMethod: 'Select method',
      phPath: 'Enter path',
      phRequestId: 'Enter request ID',
      minDuration: 'Min Duration',
      phMinDuration: 'Select min duration',
      clear: 'Clear Traces',
      confirmClear: 'Clear all trace records?',
      detail: 'View Trace',
      detailTitle: 'Trace Details',
      column: {
        traceId: 'Trace ID',
        requestId: 'Request ID',
        method: 'Method',
        path: 'Path',
        status: 'Status',
        duration: 'Duration',
        startedAt: 'Time',
        action: 'Action'
      },
      span: {
        name: 'Stage',
        waterfall: 'Waterfall',
        timing: 'Offset / Duration'
      }
    },
    stat: {
      slowCount: 'Slow Requests',
      avgMs: 'Avg Duration',
      maxMs: 'Max Duration',
      over1s: 'Over 1s',
      thresholdMs: 'Threshold (ms)',
      errorTotal: 'Error Total',
      uptime: 'Uptime',
      usedMemory: 'Used Memory',
      connectedClients: 'Clients',
      hitRate: 'Hit Rate'
    },
    storeKind: {
      localHint:
        'Shared-state store is in "local" mode (same DB, no Redis): Redis-only metrics (uptime/memory/clients/hit rate) are not applicable and shown as "—".'
    },
    slow: {
      clear: 'Clear Slow Requests',
      ms: 'ms',
      topTitle: 'Top Slow Endpoints',
      confirmClear: 'Clear all slow request records？',
      column: {
        method: 'Method',
        path: 'Path',
        status: 'Status',
        duration: 'Duration',
        at: 'Time',
        count: 'Count',
        avg: 'Avg Duration',
        max: 'Max Duration'
      }
    },
    error: {
      clear: 'Clear Error Logs',
      confirmClear: 'Clear all error logs？',
      searchModule: 'Module',
      phModule: 'Enter module',
      level: 'Level',
      phLevel: 'Select level',
      byModuleTitle: 'By Module',
      byLevelTitle: 'By Level',
      column: {
        at: 'Time',
        level: 'Level',
        module: 'Module',
        requestId: 'Request ID',
        path: 'Path',
        message: 'Message'
      }
    }
  },
  online: {
    title: 'Online Users',
    tab: {
      allOnline: 'All Online',
      mySession: 'My Sessions'
    },
    search: {
      ipaddr: 'Login IP',
      phIpaddr: 'Enter login IP',
      userName: 'Username',
      phUserName: 'Enter username',
      tenantId: 'Tenant ID',
      phTenantId: 'Tenant ID (0 = platform)'
    },
    btn: {
      forceLogout: 'Force Logout',
      batchForceLogout: 'Batch Force Logout'
    },
    tip: {
      confirmForceLogout: 'Are you sure to force logout user "{name}"?',
      confirmBatchForceLogout: 'Are you sure to force logout the {count} selected sessions?',
      batchForceLogoutDone: '{count} sessions force logged out successfully',
      batchForceLogoutPartial: 'Batch force logout finished: {ok} succeeded, {failed} failed'
    },
    column: {
      tokenId: 'Session ID',
      userName: 'Username',
      tenantName: 'Tenant',
      deptName: 'Department',
      ipaddr: 'Host',
      loginLocation: 'Login Location',
      os: 'OS',
      browser: 'Browser',
      loginTime: 'Login Time'
    }
  },
  job: {
    title: 'Scheduled Jobs',
    search: {
      jobName: 'Job Name',
      jobGroup: 'Job Group',
      status: 'Job Status',
      phJobName: 'Enter job name',
      phJobGroup: 'Select job group',
      phStatus: 'Select job status'
    },
    column: {
      id: 'Job ID',
      name: 'Job Name',
      group: 'Job Group',
      target: 'Invoke Target',
      cron: 'Cron Expression',
      status: 'Status',
      nextTime: 'Next Run Time',
      createTime: 'Created Time'
    },
    form: {
      jobName: 'Job Name',
      jobGroup: 'Job Group',
      invokeTarget: 'Invoke Target String',
      cronExpression: 'Cron Expression',
      misfirePolicy: 'Misfire Policy',
      concurrent: 'Concurrent',
      status: 'Status',
      remark: 'Remark',
      phJobName: 'Enter job name',
      invokeTargetLabel: 'Invoke Method',
      invokeTargetTip:
        "Bean example: demoTask.demoParams('demo')<br />Class example: com.stepby.quartz.task.DemoTask.demoParams('demo')<br />Parameter description: supports string, boolean, long, float, integer",
      phInvokeTarget: 'Enter invoke target string',
      cronExpressionLabel: 'Cron Expression',
      phCronExpression: 'Enter cron expression',
      genExpression: 'Generate Expression'
    },
    cronPreview: {
      title: 'Next 5 trigger times',
      invalid: 'Cannot parse this expression, please check the cron format',
      none: 'No trigger time within the next 5 years'
    },
    btn: {
      log: 'Log'
    },
    runOnce: 'Run Once',
    jobLog: 'Job Log',
    tip: {
      normal: 'Normal',
      fail: 'Failed',
      paused: 'Paused',
      executeImmediate: 'Execute Immediately',
      executeOnce: 'Execute Once',
      abandon: 'Abandon',
      allowConcurrent: 'Allow',
      forbidConcurrent: 'Forbid',
      confirmChange: 'Are you sure to "{text}" job "{name}"?',
      confirmRunOnce: 'Are you sure to run job "{name}" once immediately?',
      runOnceSuccess: 'Execution succeeded',
      confirmDelete: 'Are you sure to delete the scheduled job with ID "{ids}"?'
    },
    cronTitle: 'Cron Expression Generator',
    titleAdd: 'Add Job',
    titleEdit: 'Edit Job',
    validate: {
      jobNameRequired: 'Job name cannot be empty',
      invokeTargetRequired: 'Invoke target string cannot be empty',
      cronExpressionRequired: 'Cron expression cannot be empty'
    }
  },
  jobLog: {
    stats: {
      title: 'Run Statistics (G-09)',
      days7: 'Last 7 days',
      days14: 'Last 14 days',
      days30: 'Last 30 days',
      total: 'Total Runs',
      successRate: 'Success Rate',
      avgMs: 'Avg Duration',
      maxMs: 'Max Duration',
      trend: 'Executions & Failure Rate Trend',
      topFailures: 'Top 10 Failures',
      noFailures: 'No failures in this window',
      jobName: 'Job Name',
      failedCount: 'Failures',
      truncated:
        'Log rows exceeded the stats cap; aggregated the latest 200000 rows (older rows excluded). Narrow the window or clean old logs first.',
      legend: {
        exec: 'Executions',
        failed: 'Failure Rate'
      }
    },
    title: 'Job Log',
    tip: {
      confirmDelete: 'Are you sure to delete the job log with ID "{ids}"?',
      confirmClear: 'Are you sure to clear all job logs?'
    },
    search: {
      phJobName: 'Enter job name',
      phJobGroup: 'Select job group',
      execStatus: 'Execution Status',
      phExecStatus: 'Select execution status',
      execTime: 'Execution Time'
    },
    column: {
      jobLogId: 'Log ID',
      jobMessage: 'Message',
      status: 'Status',
      createTime: 'Execution Time'
    },
    detail: {
      titleLog: 'Job Log Detail',
      titleJob: 'Job Detail',
      basicInfo: 'Basic Info',
      jobLogId: 'Log ID',
      execStatus: 'Status',
      recordTime: 'Record Time',
      costTime: 'Cost Time',
      millisecond: 'ms',
      taskInfo: 'Task Info',
      jobGroup: 'Job Group',
      jobMessage: 'Message',
      invokeTarget: 'Invoke Target',
      exceptionInfo: 'Exception Info',
      taskConfig: 'Task Config',
      scheduleInfo: 'Schedule Info',
      cronExpression: 'Cron Expression',
      concurrent: 'Concurrent',
      execMethod: 'Exec Method',
      metaInfo: 'Meta Info',
      empty: '(None)'
    }
  },
  cache: {
    title: 'Cache Monitor',
    list: {
      title: 'Cache List',
      keyListTitle: 'Key List',
      contentTitle: 'Cache Content',
      column: {
        id: 'ID',
        name: 'Cache Name',
        remark: 'Remark',
        operation: 'Operation'
      },
      keyColumn: {
        id: 'ID',
        key: 'Cache Key',
        operation: 'Operation'
      },
      form: {
        name: 'Cache Name:',
        key: 'Cache Key:',
        content: 'Cache Content:'
      },
      tip: {
        refreshSuccess: 'Cache list refreshed successfully',
        clearNameSuccess: 'Cache name [{name}] cleared successfully',
        refreshKeySuccess: 'Cache keys refreshed successfully',
        clearKeySuccess: 'Cache key [{key}] cleared successfully',
        selectCacheFirst: 'Please select a cache name from the left panel first',
        selectKeyFirst: 'Select a cache key to view its content',
        confirmClearName: 'Are you sure to clear all data for cache name "{name}"?',
        confirmClearKey: 'Are you sure to clear cache key "{key}"?',
        truncated:
          'Cache keys exceed the scan limit ({limit}); the list and counts below are incomplete. Clear unused prefixes before relying on them.',
        keysTruncated: 'This prefix has more keys than the display limit ({limit}); the list and counts are incomplete.'
      }
    },
    info: {
      basicInfo: 'Basic Info',
      redisVersion: 'Redis Version',
      runMode: 'Run Mode',
      port: 'Port',
      clients: 'Clients',
      uptimeDays: 'Uptime (days)',
      usedMemory: 'Used Memory',
      usedCpu: 'Used CPU',
      maxMemory: 'Max Memory',
      aofEnabled: 'AOF Enabled',
      rdbStatus: 'RDB Status',
      keyCount: 'Key Count',
      network: 'Network In/Out',
      commandStats: 'Command Stats',
      memoryInfo: 'Memory Info',
      standalone: 'Standalone',
      cluster: 'Cluster',
      memoryConsume: 'Memory Consumption',
      peak: 'Peak',
      command: 'Command'
    },
    prefix: {
      title: 'Prefix Memory Stats',
      refresh: 'Refresh Stats',
      column: {
        cacheName: 'Cache Prefix',
        keyCount: 'Key Count',
        memory: 'Memory'
      },
      empty: 'No prefix stats',
      tip: {
        truncated: 'Cache keys exceed the scan limit ({limit}); key counts and memory usage below are lower bounds.'
      }
    },
    hot: {
      title: 'Hot Key Alerts',
      refresh: 'Refresh Hot Keys',
      column: {
        key: 'Key',
        type: 'Type',
        memory: 'Memory',
        hotspot: 'Status'
      },
      hotspot: 'Hotspot',
      tip: {
        selectKeyFirst: 'Please select a hot key',
        confirmClearKey: 'Hot keys belong to business cache. Are you sure to clear "{key}"? The data will be deleted.',
        clearKeySuccess: 'Hot key [{key}] cleared successfully',
        truncated: 'Cache keys exceed the scan limit ({limit}); the hot-key ranking may miss larger keys.'
      }
    },
    tip: {
      loading: 'Loading cache monitor data, please wait...',
      loadFailed: 'Failed to load cache data',
      notConnected: 'Redis not connected, please check cache service status'
    }
  },
  // server module merged into health (P0-1), i18n keys migrated to health.column;
  // the server namespace below is dedicated to the P3-16 standalone server monitor page (realtime charts)
  server: {
    title: 'Server Monitor',
    btn: {
      refresh: 'Refresh'
    },
    stat: {
      cpuUsage: 'CPU Usage',
      memUsage: 'Memory Usage',
      cpuNum: 'Cores',
      runTime: 'Uptime',
      startTime: 'Started At',
      runtime: 'Runtime'
    },
    chart: {
      title: 'Resource Usage Trend',
      autoRefresh: 'Auto Refresh',
      lastUpdate: 'Last Updated:',
      cpu: 'CPU Usage',
      mem: 'Memory Usage'
    },
    diskInfo: 'Disk Partitions',
    runtimeInfo: 'Server & Runtime Info',
    column: {
      dirName: 'Drive Path',
      sysTypeName: 'File System',
      total: 'Total (G)',
      used: 'Used (G)',
      free: 'Free (G)',
      usage: 'Usage',
      computerName: 'Server Name',
      computerIp: 'Server IP',
      osName: 'OS',
      osArch: 'Architecture',
      runtimeName: 'Runtime Name',
      version: 'Runtime Version',
      startTime: 'Start Time',
      runTime: 'Uptime',
      userDir: 'Project Path',
      home: 'Home Path',
      inputArgs: 'Input Args'
    }
  },
  health: {
    title: 'System Health Status',
    btn: {
      refresh: 'Refresh'
    },
    column: {
      totalMemory: 'Total Memory',
      usedMemory: 'Used Memory',
      freeMemory: 'Free Memory',
      memoryUsage: 'Memory Usage',
      drivePath: 'Drive Path',
      fileSystem: 'File System',
      type: 'Type',
      total: 'Total',
      used: 'Used',
      free: 'Free',
      usage: 'Usage',
      // Merged from server module
      cpu: 'CPU',
      cpuNum: 'Cores',
      cpuUsage: 'Usage',
      sysUsage: 'System Usage',
      freeUsage: 'Free',
      serverInfo: 'Runtime Environment',
      serverName: 'Server Name',
      os: 'OS',
      serverIp: 'Server IP',
      osArch: 'Arch',
      projectPath: 'Project Path',
      startTime: 'Start Time',
      runTime: 'Uptime'
    },
    form: {
      autoRefresh: 'Auto Refresh (10s)',
      lastUpdate: 'Last Update:'
    },
    loadFailed: 'Some monitoring data failed to load; the page is not showing the latest values',
    loading: 'Loading',
    uptime: 'Uptime:',
    database: 'Database',
    redis: 'Redis Cache',
    cpuUsage: 'CPU Usage',
    cpuNum: 'Cores:',
    memUsage: 'Memory Usage',
    memDetail: 'Memory Details',
    diskInfo: 'Disk Info',
    serverInfo: 'Runtime Environment',
    unknown: 'Unknown',
    systemNormal: 'System is running normally',
    systemDegraded: 'Some features are degraded',
    systemDown: 'System unavailable',
    dbOk: 'Database connection normal',
    dbFail: 'Database connection failed',
    redisOk: 'Cache connection normal',
    redisFail: 'Cache connection failed',
    version: 'Version v',
    uptimeFormat: '{days}d {hours}h {minutes}m {secs}s',
    metricsTitle: 'Backend Runtime Metrics',
    metricsDesc: 'Process memory, uptime and database connectivity (admin runtime summary)',
    metricsUnavailable: 'Metrics unavailable (check backend status or platform permission)',
    dbPoolUnavailable: 'Connection pool metrics unavailable',
    dbBackend: 'Database Backend',
    dbConnected: 'DB Connection',
    dbConnectedOk: 'Connected',
    dbConnectedFail: 'Disconnected',
    processRss: 'Resident Memory (RSS)',
    processVms: 'Virtual Memory (VMS)',
    dbPool: {
      title: 'Database Connection Pool',
      dbKind: 'Database Type',
      poolSize: 'Pool Size',
      maxConn: 'DB Max Connections',
      connections: 'Connections',
      busyIdle: 'Busy {busy} / Idle {idle}',
      busy: 'Busy connections',
      idle: 'Idle connections',
      unavailable: 'Connection pool status unavailable'
    }
  },
  logTail: {
    title: 'Real-time Logs',
    subtitle: 'View application logs online, supporting level/keyword filtering and auto-refresh',
    file: 'Log File',
    selectFile: 'Please select a log file',
    level: 'Log Level',
    keyword: 'Keyword',
    lineCount: 'Lines',
    filter: 'Filter',
    refresh: 'Refresh',
    autoRefresh: 'Auto Refresh',
    empty: 'No log content',
    noFile: 'Please select a log file above first',
    total: '{total} entries',
    fileSize: 'Size',
    modified: 'Modified',
    lines: {
      '500': '500',
      '1000': '1000',
      '2000': '2000',
      all: 'All'
    },
    levels: {
      all: 'All Levels',
      debug: 'DEBUG+',
      info: 'INFO+',
      warn: 'WARN+',
      error: 'ERROR+'
    }
  },
  operlog: {
    title: 'Operation Log',
    detail: {
      title: 'Operation Log Detail',
      normal: 'Normal',
      abnormal: 'Abnormal',
      copy: 'Copy',
      diffCompare: 'Diff Compare',
      diffTip:
        'Prioritizes the backend-computed per-field changes (before → after); historical logs without this data fall back to comparing request params against the response',
      basicInfo: 'Basic Info',
      operModule: 'Module',
      businessType: 'Business Type',
      operTime: 'Operation Time',
      execStatus: 'Status',
      operUser: 'Operator',
      dept: 'Department',
      operAddress: 'Operation Address',
      requestInfo: 'Request Info',
      operUrl: 'Request URL',
      operMethod: 'Method',
      costTime: 'Cost Time',
      requestParam: 'Request Params',
      responseParam: 'Response Params',
      oldValue: 'Old Value',
      newValue: 'New Value',
      errorMsg: 'Error Message',
      noDiffConfirmed: 'Confirmed by the server: this edit changed no fields',
      noDiffHeuristic:
        'This historical log has no field-level diff record, and no matching field differs between request and response params',
      diffUnreadable:
        'The server-side field-level diff could not be parsed, so no diff is shown (compare the params above)',
      empty: '(Empty)',
      noData: '(No data)',
      millisecond: 'ms'
    },
    column: {
      operId: 'Log ID',
      title: 'Module',
      businessType: 'Business Type',
      operName: 'Operator',
      operIp: 'Operation Address',
      status: 'Status',
      operTime: 'Operation Time',
      millisecond: 'ms'
    },
    btn: {
      detail: 'Detail',
      exportPdf: 'Export PDF',
      exportFieldSelect: 'Select Export Fields',
      verifyChain: 'Verify Chain',
      complianceReport: 'Compliance Report',
      archiveList: 'Archives'
    },
    archive: {
      title: 'Cleanup Anchors / Archive Download (platform only)',
      colDeletedAt: 'Deleted At',
      colRange: 'Range (oper_id)',
      colCount: 'Rows',
      colMode: 'Mode',
      colAction: 'Archive',
      download: 'Download JSONL',
      totalLabel: 'anchors'
    },
    compliance: {
      title: 'Audit Compliance Report (last 30 days)',
      period: 'Period',
      total: 'Total Operations',
      generatedAt: 'Generated At',
      anomalyCount: '{count} anomalous operation(s) (failed writes, up to 50 shown)',
      colTime: 'Time',
      colModule: 'Module',
      colOperator: 'Operator',
      colUrl: 'URL',
      colIp: 'IP',
      colError: 'Error',
      refresh: 'Regenerate'
    },
    verify: {
      title: 'Operation Log Chain Integrity Verification',
      validTitle: 'Chain intact, not tampered',
      brokenTitle: 'Chain break detected',
      checkedCount: 'Verified {count} chain nodes',
      verifiedOfChecked: 'Verified {verified} of {checked} chain nodes',
      partialVerifyTip:
        'Verification stopped at the first break (the conservative direction for tamper ' +
        'detection: data after the break is no longer trustworthy), so the remaining ' +
        '{rest} nodes were NOT verified and must not be read as passing.',
      brokenAt:
        'First broken node: operation log #{operId}. Data after this log may have been tampered with or deleted; investigate immediately',
      gapTip:
        '{count} retention-cleanup gap(s) detected (verified via archive anchors; archives downloadable by platform admins)'
    },
    tip: {
      confirmDelete: 'Are you sure to delete the log with ID "{ids}"?',
      confirmClear: 'Are you sure to clear all operation logs?',
      confirmClearRange:
        'Time range {begin} to {end} is selected. Only operation logs in this range will be cleared. Continue?',
      pdfExportSuccess: 'PDF exported successfully',
      pdfExportFail: 'PDF export failed, please try again'
    },
    search: {
      operIp: 'Operation Address',
      phOperIp: 'Enter operation address',
      title: 'Module',
      phTitle: 'Enter module',
      operName: 'Operator',
      phOperName: 'Enter operator',
      phBusinessType: 'Business Type',
      phStatus: 'Status',
      operTime: 'Operation Time'
    },
    exportField: {
      logId: 'Log ID',
      moduleTitle: 'Module Title',
      businessType: 'Business Type',
      requestMethod: 'Request Method',
      operName: 'Operator',
      requestUrl: 'Request URL',
      operIp: 'Host Address',
      status: 'Status',
      errorMsg: 'Error Message',
      operTime: 'Operation Time',
      costTime: 'Cost Time (ms)'
    },
    // T-11: oper_log.title stores i18n keys (module.*), matching backend infer_module_title
    module: {
      user: 'User Management',
      profile: 'Profile Center',
      role: 'Role Management',
      menu: 'Menu Management',
      dict: 'Dict Management',
      dept: 'Dept Management',
      post: 'Post Management',
      config: 'Parameter Settings',
      notice: 'Announcements',
      backup: 'Backup Management',
      job: 'Scheduled Tasks',
      operlog: 'Operation Log',
      logininfor: 'Login Log',
      online: 'Online Users',
      gen: 'Code Generation',
      common: 'Common APIs',
      auth: 'Authentication',
      auditChange: 'Audit Trail',
      ai: 'AI Copilot',
      task: 'Task Management',
      rateLimit: 'Rate Limit',
      cache: 'Cache Monitor',
      server: 'Server Monitor',
      auditDashboard: 'Audit Dashboard',
      webHook: 'WebHook Subscription',
      flow: 'Approval Center',
      oauthClient: 'SSO Client Management',
      ssoConsent: 'SSO Consent',
      recycle: 'Recycle Bin',
      tenant: 'Tenant Management',
      msg: 'Messages',
      report: 'Reports',
      dataset: 'Datasets',
      reportBoard: 'Data Board',
      dataRule: 'Data Permissions',
      scim: 'SCIM Provisioning',
      ipLocation: 'IP Geolocation',
      uploadConfig: 'Upload Settings',
      pat: 'Access Tokens',
      file: 'Files',
      oauth: 'OAuth Providers',
      alert: 'Alert Rules',
      frontendError: 'Frontend Errors',
      observability: 'Observability',
      recording: 'Op Recording',
      httpDebug: 'HTTP Debug',
      sso: 'SSO Endpoints',
      mq: 'Message Queue',
      other: 'Other'
    },
    pdfFilename: 'Operation Log'
  },
  logininfor: {
    title: 'Login Log',
    tab: {
      allLog: 'All Logs',
      myLogin: 'My Logins'
    },
    btn: {
      unlock: 'Unlock'
    },
    column: {
      infoId: 'Access ID',
      userName: 'Username',
      ipaddr: 'Address',
      loginLocation: 'Login Location',
      os: 'OS',
      browser: 'Browser',
      status: 'Login Status',
      loginTime: 'Access Time'
    },
    tip: {
      confirmDelete: 'Are you sure to delete the login log with ID "{ids}"?',
      confirmClear: 'Are you sure to clear all login logs?',
      confirmClearRange:
        'Time range {begin} to {end} is selected. Only login logs in this range will be cleared. Continue?',
      confirmUnlock:
        'Are you sure to unlock user "{name}"? The login failure counters will be cleared and the account can sign in immediately.',
      unlockSuccess: 'User {name} unlocked successfully'
    },
    search: {
      ipaddr: 'Login Address',
      phIpaddr: 'Enter login address',
      userName: 'Username',
      phUserName: 'Enter username',
      phStatus: 'Login Status',
      loginTime: 'Login Time'
    }
  },
  ipLocation: {
    title: {
      detail: 'IP Library Details',
      config: 'IP Library Configuration',
      updateNow: 'Update IP Library Now'
    },
    stat: {
      mmdbStatus: 'mmdb Load Status',
      mmdbDesc: 'GeoLite2-City database',
      currentSource: 'Current Source',
      sourceDesc: 'P3TERX=mirror / MaxMind=official',
      fileSize: 'File Size',
      sizeDesc: 'Actual size of mmdb file',
      lastModified: 'Last Modified',
      modifiedDesc: 'Last update time of mmdb file',
      notLoaded: 'Not Loaded',
      configUnavailable: 'Not loaded',
      credentialUnreadable: 'Cannot decrypt'
    },
    field: {
      mmdbPath: 'mmdb File Path',
      mmdbSize: 'mmdb File Size',
      mmdbModified: 'mmdb Last Modified',
      currentSource: 'Current Source',
      maxmindAccountId: 'MaxMind Account ID',
      maxmindLicenseKey: 'MaxMind License Key',
      autoUpdateCron: 'Auto Update Cron',
      xdbStatus: 'ip2region xdb Status',
      updateSource: 'Update Source',
      accountId: 'Account ID',
      licenseKey: 'License Key',
      autoUpdateEnabled: 'Enable Scheduled Auto Update',
      clearCredentials: 'Clear stored MaxMind credentials'
    },
    btn: {
      reload: 'Hot Reload',
      reloadXdb: 'Update xDB',
      updateNow: 'Update Now',
      config: 'Config',
      confirmUpdate: 'Start Update'
    },
    source: {
      mirror: 'Mirror',
      official: 'Official',
      maxmindOfficial: 'MaxMind Official',
      p3terxMirror: 'P3TERX Mirror'
    },
    hint: {
      cronFormat: '6-field cron with seconds, e.g. 0 0 4 * * 2 = every Tuesday 04:00',
      xdbEnabled: 'Dual-library mode enabled, xdb takes priority for domestic IPs',
      sourceP3terx:
        'P3TERX mirror requires no credentials, downloads GeoLite2-City.mmdb from GitHub; MaxMind official requires Account ID and License Key',
      phAccountId: 'Enter MaxMind Account ID',
      phLicenseKey: 'Enter MaxMind License Key',
      credentialsConfigured: 'Configured (leave blank to keep current value)',
      configUnavailableTip:
        'Admin config could not be read, so the update source and credential states below are unknown (this is not the same as “not configured”). Retry, or check whether the config table is reachable.',
      credentialUnreadableTip:
        'MaxMind credentials are stored but cannot be decrypted (master key missing, rotated, or ciphertext damaged). Re-enter and save them to fix this; leaving the fields blank keeps the stored ciphertext untouched but does not repair it. Check “clear stored credentials” to remove them instead.',
      phAccountIdUnreadable: 'Stored but cannot be decrypted; re-enter the Account ID',
      phLicenseKeyUnreadable: 'Stored but cannot be decrypted; re-enter the License Key',
      autoUpdateTip: 'When enabled, will auto-update according to cron: {cron}',
      clearCredentialsTip: 'Check this to clear stored credentials (suitable when switching to P3TERX source)',
      updateAlert:
        'Update will download mmdb file (about 60-100 MB) from remote, then hot-reload automatically, no service restart required.'
    },
    validate: {
      sourceRequired: 'Please select update source'
    },
    tip: {
      loadFailed: 'Status and configuration were not fully loaded; the page is not showing the latest values',
      confirmReload: 'Confirm to reload mmdb file? Useful after manually replacing the file.',
      reloadSuccess: 'Hot reload successful',
      confirmReloadXdb: 'Confirm to reload ip2region xdb file? Useful after manually replacing the file.',
      reloadXdbSuccess: 'xdb hot reload successful',
      updateSuccess: 'Update successful, new file size {size}, elapsed {elapsed} seconds'
    }
  },
  desensitize: {
    maskedData: 'Masked data'
  },
  frontendError: {
    title: 'Frontend Error Monitoring',
    search: {
      level: 'Level',
      source: 'Source',
      name: 'Name',
      createTime: 'Occurred At',
      phLevel: 'Select level',
      phSource: 'Select source',
      phName: 'Enter error or metric name',
      deviceType: 'Device',
      phDeviceType: 'Select device type',
      includeVital: 'Include performance samples'
    },
    column: {
      id: 'ID',
      level: 'Level',
      source: 'Source',
      name: 'Name',
      message: 'Message',
      pageUrl: 'Page',
      value: 'Metric',
      userName: 'Reported By',
      createTime: 'Occurred At',
      operation: 'Operation'
    },
    level: {
      error: 'Error',
      warning: 'Warning',
      info: 'Info'
    },
    source: {
      vue: 'Vue',
      global: 'Global',
      unhandledrejection: 'Rejection',
      resource: 'Resource',
      api: 'API',
      download: 'Download',
      vital: 'Web Vital',
      other: 'Other'
    },
    deviceType: {
      mobile: 'Mobile',
      tablet: 'Tablet',
      desktop: 'Desktop'
    },
    btn: {
      detail: 'Detail',
      clean: 'Clean',
      delete: 'Delete'
    },
    detail: {
      title: 'Error Detail',
      basicInfo: 'Basic Info',
      level: 'Level',
      source: 'Source',
      name: 'Name',
      message: 'Message',
      stack: 'Stack',
      pageUrl: 'Page URL',
      userAgent: 'User Agent',
      viewport: 'Viewport',
      value: 'Metric Value',
      userName: 'Reported By',
      createTime: 'Occurred At',
      vitalInfo: 'Web Vital',
      copy: 'Copy',
      noData: 'No data'
    },
    stats: {
      title: 'Overview',
      bySource: 'By Source',
      daily: 'Daily Error Trend',
      total: 'Total',
      days: 'Last {days} days',
      range: '({range})',
      staleAt: '(load failed, showing data from {time})'
    },
    tip: {
      confirmDelete: 'Confirm to delete the selected frontend error records?',
      confirmClear: 'Confirm to clean frontend error records? All records beyond the retention period will be deleted.',
      confirmClearRange:
        'Time range {begin} to {end} is selected. Only frontend error records in this range will be deleted. Continue?',
      clearSuccess: 'Clean successful',
      noSelection: 'Please select records to delete first'
    }
  },
  alert: {
    title: 'Alert Rules',
    search: {
      name: 'Rule Name',
      phName: 'Enter rule name',
      metric: 'Metric',
      phMetric: 'Select metric',
      enabled: 'Enabled',
      phEnabled: 'Select enabled state'
    },
    column: {
      id: 'Rule ID',
      name: 'Rule Name',
      metric: 'Metric',
      trigger: 'Trigger Condition',
      silentMinutes: 'Silent Period',
      notifyChannel: 'Notify Channel',
      enabled: 'Enabled',
      lastFiredAt: 'Last Fired'
    },
    metric: {
      login_failed_5m: 'Login failures in 5 min',
      http_5xx_5m: 'HTTP 5xx count in 5 min',
      job_failed_24h: 'Job failures in 24 h',
      online_users: 'Online users',
      cpu_usage: 'CPU usage',
      mem_usage: 'Memory usage',
      disk_usage: 'Disk usage',
      backup_failed_24h: 'Backup failures in 24 h',
      https_rejected_5m: 'HTTPS rejections in 5 min',
      otlp_export_errors_5m: 'OTLP export errors in 5 min',
      otlp_export_dropped_5m: 'OTLP queue drops in 5 min',
      notify_failed_5m: 'Notify channel failures in 5 min',
      notify_dead_letter_5m: 'Notify channel dead letters in 5 min',
      notify_consecutive_failures: 'Max consecutive notify channel failures',
      mq_pending: 'MQ outbox pending rows',
      mq_dead: 'MQ outbox dead-letter rows',
      mq_oldest_pending_age_seconds: 'MQ oldest pending age (seconds)'
    },
    comparator: {
      gt: 'Greater than',
      lt: 'Less than',
      ge: 'Greater or equal',
      le: 'Less or equal'
    },
    unit: {
      minutes: 'min'
    },
    notifyNone: 'Record only',
    channelNameLoadFailed: 'Failed to load notify channel names; channels may show as IDs in the list',
    form: {
      name: 'Rule Name',
      phName: 'Enter rule name',
      metric: 'Metric',
      phMetric: 'Select metric',
      comparator: 'Comparator',
      threshold: 'Threshold',
      silentMinutes: 'Silent Period (min)',
      silentMinutesTip: 'No repeated notification within this window after firing',
      notifyChannelId: 'Notify Channel',
      phNotifyChannel: 'Select notify channel',
      notifyChannelTip: 'Leave empty to record only without sending notifications',
      optionsLoadFailed: 'Failed to load notify channels/templates; selects may be empty (saving is unaffected)',
      notifyTemplateId: 'Notify Template',
      phNotifyTemplate: 'Select notify template',
      enabled: 'Enabled'
    },
    rule: {
      nameRequired: 'Please enter rule name',
      metricRequired: 'Please select metric',
      comparatorRequired: 'Please select comparator',
      thresholdRequired: 'Please enter threshold'
    },
    tip: {
      confirmDelete: 'Are you sure to delete the alert rule with ID "{ids}"?',
      confirmChange: 'Are you sure to set alert rule "{name}" {text}?'
    },
    btn: {
      evaluate: 'Evaluate Now'
    },
    evaluate: {
      title: 'Evaluation Result',
      metricValue: 'Current Metric Value',
      fired: 'Fired',
      firedYes: 'Fired',
      firedNo: 'Not fired',
      reason: 'Reason'
    }
  },
  mq: {
    title: 'MQ Outbox Monitor',
    overview: {
      enabled: 'Provider status',
      on: 'Enabled',
      off: 'Disabled',
      provider: 'Provider',
      pending: 'Pending',
      dead: 'Dead letters',
      published: 'Published',
      oldestPendingAge: 'Oldest pending age',
      ageSeconds: '{n}s',
      loadFailed: 'Failed to load MQ overview',
      refresh: 'Refresh'
    },
    search: {
      status: 'Status',
      statusPlaceholder: 'All statuses',
      eventType: 'Event type',
      eventTypePlaceholder: 'Contains filter (e.g. tenant.created)',
      tenantId: 'Tenant ID',
      tenantIdPlaceholder: 'Exact match (0 = platform event)'
    },
    status: {
      pending: 'Pending',
      published: 'Published',
      dead: 'Dead'
    },
    table: {
      id: 'ID',
      eventId: 'Event ID',
      tenantId: 'Tenant ID',
      eventType: 'Event type',
      status: 'Status',
      attempts: 'Attempts',
      nextRetryAt: 'Next retry',
      lastError: 'Last error',
      createdAt: 'Created at',
      publishedAt: 'Published at',
      empty: 'No outbox records',
      noError: '—',
      platformTenant: 'Platform'
    },
    replay: {
      button: 'Replay selected ({n})',
      confirmTitle: 'Confirm dead-letter replay',
      confirm:
        'The {n} selected dead rows will be reset to pending with attempts cleared (eventId preserved for downstream idempotency). Continue?',
      resultTitle: 'Replay result',
      summary: 'Requested {requested}, replayed {replayed}, skipped {skipped}',
      replayed: 'Replayed',
      skipped: 'Skipped',
      reason: 'Reason',
      hint: 'Only dead rows are selectable. Rows already replayed or no longer dead are skipped idempotently without resetting or writing audit again.'
    }
  }
}

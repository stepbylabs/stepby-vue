import type { PageDomain, BaseEntity } from '../common'

/** 操作日志分页查询参数 */
export interface OperlogQueryParams extends PageDomain {
  /** 操作地址 */
  operIp?: string
  /** 系统模块 */
  title?: string
  /** 操作人员 */
  operName?: string
  /**
   * 类型（`sys_oper_type` 字典值）
   *
   * 声明成 `string` 而不是 `number`，因为**唯一的写入方产出的就是字符串**：
   * ① 筛选下拉 `:value="dict.value"`，而字典值来自后端 `sys_dict_data.dict_value`（varchar，
   *    实际取值 `'0'..'9'`）；② URL 回填 `applyRouteQuery()` 里 `String(q.businessType)`。
   * 早先这里写 `number`，而运行时一直是字符串 ⇒ 两处后果：
   * `queryParams.businessType !== String(...)` **恒真**（"筛选变了"这件事永远成立，
   * 于是每次 query 变化都白重置页码并重新取数），且类型层看不出这件事。
   * 后端 `business_type: Option<i32>` 经 `Query`（serde_urlencoded）解析，字符串形式照常工作，
   * 与既有 e2e 筛选链路一致。
   */
  businessType?: string
  /** 状态 */
  status?: string
  /** 登录时间 */
  params?: {
    beginTime?: string
    endTime?: string
  }
  /**
   * 按租户筛选（`[ui].tenant_filter` 决定前端是否给出入口）
   *
   * 仅用于**收窄**：后端与行级 `tenant_scope` 相与（AND），传他租户 id 只会得到空集。
   */
  tenantId?: number
}

/** 操作日志信息 */
export interface SysOperLog extends BaseEntity {
  /** 操作日志编号 */
  operId?: number
  /** 操作模块 */
  title?: string
  /** 业务类型（0=其它,1=新增,2=修改,3=删除,4=授权,5=导出,6=导入,7=强退,8=生成代码,9=清空数据） */
  businessType?: number
  /** 请求方法 */
  method?: string
  /** 请求方式 */
  requestMethod?: string
  /** 操作类别（0=其它,1=后台,2=手机端,3=其他） */
  operatorType?: number
  /** 操作人员 */
  operName?: string
  /** 部门名称 */
  deptName?: string
  /** 请求地址 */
  operUrl?: string
  /** 操作地址 */
  operIp?: string
  /** 操作地点 */
  operLocation?: string
  /** 请求参数 */
  operParam?: string
  /** 变更前数据快照 */
  operBefore?: string
  /** 字段级变更差异（JSON 数组 [{field,old,new}]，仅 PUT 成功记录） */
  operDiff?: string
  /** 返回参数 */
  jsonResult?: string
  /** 错误消息 */
  errorMsg?: string
  /** 操作时间 */
  operTime?: string
  /** 消耗时间 */
  costTime?: number
  /** 状态（0正常 1异常） */
  status?: '0' | '1'
}

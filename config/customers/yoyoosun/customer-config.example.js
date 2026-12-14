window.__PLUSH_ERP_CUSTOMER_CONFIG__ = Object.freeze({
  customerKey: "yoyoosun",
  label: "永绅 yoyoosun",
  brand: Object.freeze({
    brandMark: "永",
    companyName: "东莞市永绅玩具有限公司",
    systemName: "业务管理",
    faviconHref: "/customer-assets/yoyoosun/favicon-yoyoosun.svg",
    mobileFaviconHref: "/customer-assets/yoyoosun/favicon-yoyoosun-mobile.svg",
  }),
  legalNotice: Object.freeze({
    noticeVersion: "2026-08-11.1",
    effectiveDate: "2026-08-11",
    controllerName: "东莞市永绅玩具有限公司",
    contactChannel: "请联系本单位系统管理员或人事、信息化负责人。",
    storageLocation: "本单位指定的中国境内私有化部署环境。",
    crossBorderRule:
      "默认不向中华人民共和国境外提供个人信息；确需跨境时，由本单位另行履行评估、告知和必要授权程序。",
    processors: Object.freeze([
      Object.freeze({
        name: "阿里云短信服务",
        purpose: "发送登录验证码",
        dataCategories: "手机号、验证码发送状态",
        condition: "仅在本单位启用短信登录且用户主动获取验证码时",
      }),
    ]),
  }),
  desktopMenu: Object.freeze({
    presentation: "sectioned",
    hiddenItemKeys: Object.freeze([]),
    routeOnlyItemKeys: Object.freeze([
      "production-scheduling",
      "production-exceptions",
    ]),
    sections: Object.freeze([
      Object.freeze({
        title: "看板中心",
        items: Object.freeze([
          "global-dashboard",
          "task-board",
          "business-dashboard",
        ]),
      }),
      Object.freeze({
        title: "基础资料",
        items: Object.freeze([
          "customers",
          "suppliers",
          "products",
          "materials",
        ]),
      }),
      Object.freeze({
        title: "销售管理",
        items: Object.freeze(["sales-orders"]),
      }),
      Object.freeze({
        title: "产品工程",
        items: Object.freeze(["material-bom", "processes"]),
      }),
      Object.freeze({
        title: "采购管理",
        items: Object.freeze(["accessories-purchase"]),
      }),
      Object.freeze({
        title: "委外管理",
        items: Object.freeze(["processing-contracts"]),
      }),
      Object.freeze({
        title: "生产管理",
        items: Object.freeze(["production-orders", "production-progress", "production-monthly-cost"]),
      }),
      Object.freeze({
        title: "仓储管理",
        items: Object.freeze(["inventory", "inbound", "outbound"]),
      }),
      Object.freeze({
        title: "质检管理",
        items: Object.freeze(["quality-inspections"]),
      }),
      Object.freeze({
        title: "出货管理",
        items: Object.freeze(["shipments"]),
      }),
      Object.freeze({
        title: "财务管理",
        items: Object.freeze([
          "receivables",
          "payables",
          "finance-payments",
          "reconciliation",
          "invoices",
          "finance-month-end-check",
        ]),
      }),
      Object.freeze({
        title: "运营工具",
        items: Object.freeze(["print-center"]),
      }),
      Object.freeze({
        title: "系统管理",
        items: Object.freeze(["permission-center", "system-audit-logs"]),
      }),
    ]),
  }),
});

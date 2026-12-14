export const yoyoosunMenuConfig = Object.freeze({
  customerKey: "yoyoosun",
  label: "永绅 yoyoosun",
  brand: {
    brandMark: "永",
    companyName: "东莞市永绅玩具有限公司",
    systemName: "业务管理",
    faviconHref: "/customer-assets/yoyoosun/favicon-yoyoosun.svg",
    mobileFaviconHref: "/customer-assets/yoyoosun/favicon-yoyoosun-mobile.svg",
  },
  desktopMenu: {
    presentation: "sectioned",
    hiddenItemKeys: [],
    routeOnlyItemKeys: ["production-scheduling", "production-exceptions"],
    sections: [
      {
        title: "看板中心",
        items: ["global-dashboard", "task-board", "business-dashboard"],
      },
      {
        title: "基础资料",
        items: ["customers", "suppliers", "products", "materials"],
      },
      {
        title: "销售管理",
        items: ["sales-orders"],
      },
      {
        title: "产品工程",
        items: ["material-bom", "processes"],
      },
      {
        title: "采购管理",
        items: ["accessories-purchase"],
      },
      {
        title: "委外管理",
        items: ["processing-contracts"],
      },
      {
        title: "生产管理",
        items: ["production-orders", "production-progress", "production-monthly-cost"],
      },
      {
        title: "仓储管理",
        items: ["inventory", "inbound", "outbound"],
      },
      {
        title: "质检管理",
        items: ["quality-inspections"],
      },
      {
        title: "出货管理",
        items: ["shipments"],
      },
      {
        title: "财务管理",
        items: [
          "receivables",
          "payables",
          "finance-payments",
          "reconciliation",
          "invoices",
          "finance-month-end-check",
        ],
      },
      {
        title: "运营工具",
        items: ["print-center"],
      },
      {
        title: "系统管理",
        items: ["permission-center", "system-audit-logs"],
      },
    ],
  },
});

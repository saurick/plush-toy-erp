import React from 'react'

// 保留行列标题、跨列分组和调用方的滚动容器，查阅与分页由所属页面控制。
export const AppReadTable = React.forwardRef((props, ref) => (
  <table {...props} ref={ref} data-table-lines="appearance" data-table-kind="read" />
))
AppReadTable.displayName = 'AppReadTable'

export const AppMatrixTable = React.forwardRef((props, ref) => (
  <table {...props} ref={ref} data-table-lines="appearance" data-table-kind="matrix" />
))
AppMatrixTable.displayName = 'AppMatrixTable'

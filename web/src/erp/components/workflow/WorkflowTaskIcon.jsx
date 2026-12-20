import React from 'react'
import {
  ArrowUpOutlined,
  BellOutlined,
  CheckOutlined,
  ExclamationOutlined,
  FileAddOutlined,
  PlayCircleOutlined,
  RollbackOutlined,
  SwapOutlined,
  UndoOutlined,
} from '@ant-design/icons'
import { WorkflowTaskStatus } from '../../../common/consts/statuses.generated.mjs'

const icons = {
  created: FileAddOutlined,
  remind: BellOutlined,
  escalate: ArrowUpOutlined,
  transfer: SwapOutlined,
  resume: PlayCircleOutlined,
  [WorkflowTaskStatus.BLOCKED]: ExclamationOutlined,
  [WorkflowTaskStatus.DONE]: CheckOutlined,
  [WorkflowTaskStatus.REJECTED]: RollbackOutlined,
  [WorkflowTaskStatus.WITHDRAWN]: UndoOutlined,
}

export default function WorkflowTaskIcon({ kind }) {
  const Icon = icons[kind]
  return Icon ? <Icon aria-hidden="true" /> : null
}

import React from 'react'
import { Button } from 'antd'
import { BUSINESS_RULES } from '../../config/devBusinessRules.mjs'
import { chainRuleTestingURL } from '../../config/devBusinessChainVerification.mjs'
import { fulfillmentStageRuleIds } from '../../config/devFulfillmentRelations.mjs'
import { FlowLink } from './BusinessNodeFlow.jsx'

export default function SceneVerification({ row, from, onOpenVerification, batch }) {
  if (row.stepKey) {
    return (
      <Button
        type="link"
        onClick={(event) => onOpenVerification(row.chainKey, row.stepKey, event.currentTarget, batch)}
      >
        规则与验证
      </Button>
    )
  }
  return row.stageKey && fulfillmentStageRuleIds(row).map((id) => (
    <FlowLink key={id} from={from} to={chainRuleTestingURL(id)}>
      规则与验证 · {BUSINESS_RULES.find((rule) => rule.id === id).label}
    </FlowLink>
  ))
}

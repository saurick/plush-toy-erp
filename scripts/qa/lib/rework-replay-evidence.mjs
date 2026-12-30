import assert from 'node:assert/strict';

export const REWORK_EXECUTION_STEP = 'production_exception_execution_task:calls_domain_command:production_exception_execution';

// 只有原岗位返工实际执行了同一意图两次，并逐项核对节点、来源与在制批次。
export function reworkReplayAssertion(browser, chain, scenario) {
  if (browser.status !== 'passed' || chain.key !== 'production_exception' || scenario.kind !== 'idempotency') return {};
  const flow = browser.flows.find(({ key }) => key === 'quality_rework_to_settlement');
  const ids = flow.rework.replayRequests;
  assert.equal(scenario.expectedOutcome, 'same_intent_replays_original_result');
  assert.deepEqual(scenario.stepKeys, [REWORK_EXECUTION_STEP]);
  assert.equal(flow.passed, true);
  assert.equal(flow.rework.executionReplayExact, true);
  assert.equal(flow.rework.childDecisionID, flow.ids.exceptionID);
  assert.equal(flow.rework.childID, flow.ids.reworkBatchID);
  assert.equal(flow.rework.executionStatus, 'APPLIED');
  const proof = browser.steps.find(row => row.chainKey === chain.key && row.key === scenario.stepKeys[0] && row.caseKey === flow.key);
  assert.equal(proof.readback.exceptionID, flow.ids.exceptionID);
  assert.equal(proof.readback.reworkBatchID, flow.ids.reworkBatchID);
  assert.equal(ids.length, 2);
  assert.equal(new Set(ids).size, 2);
  for (const id of ids) {
    assert.ok(proof.requestIDs.includes(id));
    const calls = browser.fixtureRPC.filter(call => call.requestID === id);
    assert.equal(calls.length, 1);
    const [call] = calls;
    assert.equal(call.actor, 'production');
    assert.equal(call.domain, 'customer_config');
    assert.equal(call.method, 'execute_production_exception_process');
    assert.equal(call.code, 0);
  }
  return { assertion: { caseKey: flow.key, scenarioKey: scenario.key, stepKey: proof.key,
    expectedOutcome: scenario.expectedOutcome, requestIDs: ids, path: 'execution.json',
    observed: '原岗位返工重复执行，返回同一完成节点和来源结果，在制读回不变，仅生成一个返工子批次。' } };
}

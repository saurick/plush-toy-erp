import assert from 'node:assert/strict';
import test from 'node:test';
import { EventEmitter } from 'node:events';
import { classifyRPCCancellation, classifyDisposedDocumentRead, installRPCCancellationProbe } from './transaction-browser-cancellation.mjs';

function sample() {
  const evidence = {
    type: 'scope-release', rpcID: 'rpc-1', domain: 'sales_order', method: 'list_sales_orders',
    frameId: 'main', loaderId: 'old', bootstrapAt: 1000, requestState: 'pending', reasonName: 'AbortError',
    scope: { owner: 'latest-request', cause: 'superseded', generation: 2, nextGeneration: 3 },
  };
  return {
    record: { domain: 'sales_order', frameId: 'main', loaderId: 'old',
      postDataJSON: () => ({ id: 'rpc-1', method: 'list_sales_orders' }), timing: () => ({ startTime: 2000 }), scopeRelease: evidence },
    event: { canceled: true, errorText: 'net::ERR_ABORTED' },
  };
}

test('finance reads still require exact active scope evidence and never excuse a financial write', () => {
  for (const method of ['list_finance_payments', 'list_finance_source_adjustments']) {
    const { record, event } = sample();
    record.domain = 'operational_fact';
    record.postDataJSON = () => ({ id: 'rpc-1', method });
    Object.assign(record.scopeRelease, { domain: 'operational_fact', method });
    assert.equal(classifyRPCCancellation(record, event, 'old').outcome, 'expected_cancel');
    record.response = { status: 429 };
    assert.equal(classifyRPCCancellation(record, event, 'old').outcome, 'failure');
    delete record.response;
    delete record.scopeRelease;
    assert.equal(classifyRPCCancellation(record, event, 'old').outcome, 'failure');
    record.postDataJSON = () => ({ id: 'rpc-1', method: 'create_finance_source_adjustment' });
    assert.equal(classifyRPCCancellation(record, event, 'new').outcome, 'failure');
  }
});

test('purchase source reads require matched active cancellation evidence; related writes never qualify', () => {
  for (const [domain, method] of [
    ['inventory', 'list_inventory_lots'],
    ['masterdata', 'list_materials'],
    ['masterdata', 'list_products'],
    ['masterdata', 'list_warehouses'],
    ['purchase', 'list_purchase_receipts'],
    ['purchase', 'get_purchase_receipt'],
    ['purchase_order', 'get_purchase_order'],
    ['workflow', 'get_task'],
    ['workflow', 'get_task_handling_chain'],
    ['purchase', 'list_purchase_returns'],
    ['purchase', 'list_purchase_rejection_dispositions'],
    ['quality', 'list_quality_inspections'],
    ['quality', 'list_quality_worklist'],
    ['quality', 'get_quality_inspection'],
    ['operational_fact', 'get_shipment'],
  ]) {
    const make = () => {
      const value = sample();
      value.record.domain = domain;
      value.record.postDataJSON = () => ({ id: 'rpc-1', method });
      Object.assign(value.record.scopeRelease, { domain, method });
      return value;
    };
    const positive = make();
    positive.record.response = { status: 200 };
    assert.equal(classifyRPCCancellation(positive.record, positive.event, 'old').category, 'scope_superseded');
    positive.record.scopeRelease.scope = { owner: 'latest-request', cause: 'disposed', generation: 2 };
    assert.equal(classifyRPCCancellation(positive.record, positive.event, 'old').category, 'scope_disposed');
    for (const mutate of [
      value => { delete value.record.scopeRelease; },
      value => { value.record.scopeRelease.rpcID = 'different'; },
      value => { value.record.scopeRelease.scope.owner = 'workflow-action-access'; },
      value => { value.record.scopeRelease.requestState = 'failed'; },
      value => { value.record.response = { status: 403 }; },
      value => { value.event.errorText = 'net::ERR_FAILED'; },
    ]) {
      const value = make(); mutate(value);
      assert.equal(classifyRPCCancellation(value.record, value.event, 'old').outcome, 'failure', `${method}: ${mutate}`);
    }
  }
  for (const [domain, method] of [
    ['purchase', 'create_purchase_return_from_receipt'],
    ['purchase', 'create_purchase_receipt_adjustment_from_receipt'],
    ['purchase', 'create_purchase_return_from_quality_inspection'],
    ['purchase', 'create_purchase_rejection_disposition'],
    ['masterdata', 'update_warehouse'],
    ['quality', 'pass_quality_inspection'],
    ['operational_fact', 'ship_shipment'],
    ['operational_fact', 'cancel_shipment'],
  ]) {
    const { record, event } = sample();
    record.domain = domain;
    record.postDataJSON = () => ({ id: 'rpc-1', method });
    Object.assign(record.scopeRelease, { domain, method });
    assert.equal(classifyRPCCancellation(record, event, 'old').reason, 'write_or_unaudited_rpc');
  }
});

test('only a matched, active, explicitly released read scope or departed document explains ERR_ABORTED', () => {
  const { record, event } = sample();
  assert.deepEqual(classifyRPCCancellation(record, event, 'old'), {
    outcome: 'expected_cancel', category: 'scope_superseded', terminalEvidence: 'Network.loadingFailed', owner: 'latest-request', cause: 'superseded', generation: 2, nextGeneration: 3,
  });
  record.scopeRelease.scope = { owner: 'latest-request', cause: 'disposed', generation: 2 };
  assert.equal(classifyRPCCancellation(record, event, 'old').category, 'scope_disposed');
  record.documentRelease = { ...record.scopeRelease, type: 'document-release' };
  delete record.scopeRelease;
  assert.equal(classifyRPCCancellation(record, event, 'old').outcome, 'failure', 'beforeunload can be canceled; a loader change must also occur');
  assert.equal(classifyRPCCancellation(record, event, 'new').category, 'document_navigation');
});

test('transport failures, HTTP errors, writes, unknown reads and unrelated lifecycle evidence remain failures', () => {
  const mutations = [
    ({ event }) => { event.canceled = false; },
    ({ event }) => { event.errorText = 'net::ERR_FAILED'; },
    ({ record }) => { record.response = { status: 503 }; },
    ({ record }) => { record.response = { status: 302 }; },
    ({ record }) => { record.domain = 'operational_fact'; },
    ({ record }) => { record.postDataJSON = () => ({ id: 'rpc-1', method: 'save_sales_order_with_items' }); },
    ({ record }) => { record.postDataJSON = () => ({ id: 'rpc-1', method: 'get_unaudited_read' }); },
    ({ record }) => { delete record.scopeRelease; },
    ...['frameId', 'loaderId', 'rpcID', 'domain', 'method'].map(key => ({ record }) => { record.scopeRelease[key] = 'different'; }),
    ({ record }) => { record.scopeRelease.bootstrapAt = 3000; },
    ({ record }) => { record.scopeRelease.requestState = 'failed'; },
    ({ record }) => { record.scopeRelease.requestState = 'completed'; },
    ({ record }) => { record.scopeRelease.reasonName = 'TimeoutError'; },
    ({ record }) => { record.scopeRelease.scope.owner = 'workflow-action-access'; },
    ({ record }) => { record.scopeRelease.scope.nextGeneration = 4; },
    ({ record }) => { record.scopeRelease.scope.searchText = 'private-search'; },
  ];
  for (const mutate of mutations) {
    const value = sample();
    mutate(value);
    assert.equal(classifyRPCCancellation(value.record, value.event, 'new').outcome, 'failure', mutate.toString());
  }
});

test('a later scope cleanup or later departure cannot excuse an already failed read', () => {
  const { record, event } = sample();
  record.scopeRelease.requestState = 'failed';
  record.documentRelease = { ...record.scopeRelease, type: 'document-release' };
  assert.deepEqual(classifyRPCCancellation(record, event, 'new'), { outcome: 'failure', reason: 'request_failed_or_completed_before_scope_release' });
});

test('outsourcing task item reads require a matching active task-items release', () => {
  for (const method of ['get_outsourcing_order', 'list_outsourcing_order_items']) {
    const { record, event } = sample();
    record.domain = 'outsourcing_order';
    record.response = { status: 200 };
    record.postDataJSON = () => ({ id: 'rpc-1', method });
    Object.assign(record.scopeRelease, {
      domain: 'outsourcing_order', method,
      scope: { owner: 'outsourcing-task-items', cause: 'disposed', generation: 3 },
    });
    assert.equal(classifyRPCCancellation(record, event, 'old').category, 'scope_disposed');
    record.scopeRelease.requestState = 'completed';
    assert.equal(classifyRPCCancellation(record, event, 'old').outcome, 'failure');
    record.scopeRelease.requestState = 'pending';
    record.scopeRelease.rpcID = 'unrelated-read';
    assert.equal(classifyRPCCancellation(record, event, 'old').outcome, 'failure');
    record.scopeRelease.rpcID = 'rpc-1';
    record.scopeRelease.scope.owner = 'workflow-action-access';
    assert.equal(classifyRPCCancellation(record, event, 'old').outcome, 'failure');
    record.postDataJSON = () => ({ id: 'rpc-1', method: 'save_outsourcing_order_with_items' });
    Object.assign(record.scopeRelease, {
      method: 'save_outsourcing_order_with_items',
      scope: { owner: 'outsourcing-task-items', cause: 'disposed', generation: 3 },
    });
    assert.equal(classifyRPCCancellation(record, event, 'old').reason, 'write_or_unaudited_rpc');
  }
});

test('native document destruction requires a matched active read, per-request departure, old context and a new loader', () => {
  const make = () => {
    const { record } = sample();
    record.documentRelease = { ...record.scopeRelease, type: 'document-release' };
    record.documentDestroyed = { frameId: 'main', loaderId: 'old', bootstrapAt: 1000, source: 'Runtime.executionContextsCleared' };
    delete record.scopeRelease;
    return record;
  };
  assert.equal(classifyDisposedDocumentRead(make(), 'new').terminalEvidence, 'Runtime.executionContextsCleared');
  assert.equal(classifyDisposedDocumentRead(make(), 'old'), null);
  for (const mutate of [
    record => { delete record.documentRelease; },
    record => { delete record.documentDestroyed; },
    record => { record.documentRelease.requestState = 'failed'; },
    record => { record.documentRelease.requestState = 'completed'; },
    record => { record.documentDestroyed.loaderId = 'different'; },
    record => { record.documentDestroyed.frameId = 'different'; },
    record => { record.documentDestroyed.bootstrapAt = 1001; },
    record => { record.documentDestroyed.source = 'Page.frameNavigated'; },
    record => { record.response = { status: 500 }; },
    record => { record.response = { status: NaN }; },
    record => { record.postDataJSON = () => ({ id: 'rpc-1', method: 'save_sales_order_with_items' }); },
  ]) {
    const record = make(); mutate(record);
    assert.equal(classifyDisposedDocumentRead(record, 'new'), null, mutate.toString());
  }
});

test('手机进度和岗位任务只接受同一旧文档销毁的读取，拒绝同页中断和业务写入', () => {
  for (const [domain, method] of [['business', 'list_progress'], ['workflow', 'list_role_tasks']]) {
    const make = () => {
      const { record, event } = sample();
      record.domain = domain;
      record.postDataJSON = () => ({ id: 'rpc-1', method });
      Object.assign(record.scopeRelease, { domain, method });
      record.documentRelease = { ...record.scopeRelease, type: 'document-release' };
      record.documentDestroyed = { frameId: 'main', loaderId: 'old', bootstrapAt: 1000, source: 'Runtime.executionContextDestroyed' };
      return { record, event };
    };
    const { record, event } = make();
    assert.equal(classifyDisposedDocumentRead(record, 'new').category, 'document_navigation');
    assert.equal(classifyRPCCancellation(record, event, 'new').category, 'document_navigation');
    assert.equal(classifyDisposedDocumentRead(record, 'old'), null);
    assert.equal(classifyRPCCancellation(record, event, 'old').outcome, 'failure');
    assert.equal(classifyRPCCancellation(record, { ...event, errorText: 'net::ERR_FAILED' }, 'new').outcome, 'failure');
    for (const change of [
      r => { delete r.documentDestroyed; },
      r => { delete r.documentRelease; },
      r => { r.documentRelease.rpcID = 'unrelated'; },
      r => { r.documentRelease.requestState = 'completed'; },
      r => { r.documentDestroyed.loaderId = 'different'; },
      r => { r.response = { status: 403 }; },
      r => { r.response = { status: 503 }; },
    ]) {
      const value = make();
      change(value.record);
      assert.equal(classifyDisposedDocumentRead(value.record, 'new'), null, String(change));
      assert.equal(classifyRPCCancellation(value.record, value.event, 'new').outcome, 'failure', String(change));
    }
  }
});

test('browser provenance binds to the default execution context and loader; malformed or missing probe evidence fails verification', async () => {
  const session = new EventEmitter();
  let binding, script;
  const observed = [];
  session.send = async (method, params) => {
    if (method === 'Runtime.addBinding') binding = params.name;
    if (method === 'Page.addScriptToEvaluateOnNewDocument') script = params.source;
    if (method === 'Runtime.evaluate') return { result: { value: JSON.stringify({ ready: true, bindingErrors: 0 }) } };
  };
  const verify = await installRPCCancellationProbe(session, () => 'loader-1', entry => observed.push(entry));
  assert.match(script, /originalFetch\.apply/);
  assert.match(script, /return result;/, 'passive observation must return native promises');
  session.emit('Runtime.executionContextCreated', { context: { id: 7, auxData: { isDefault: true, frameId: 'frame-1' } } });
  session.emit('Runtime.bindingCalled', { name: binding, executionContextId: 7, payload: JSON.stringify({ type: 'bootstrap', bootstrapAt: 1000 }) });
  session.emit('Runtime.bindingCalled', { name: binding, executionContextId: 7, payload: JSON.stringify({ ...sample().record.scopeRelease, frameId: 'forged-frame', loaderId: 'forged-loader' }) });
  assert.equal(observed[0].frameId, 'frame-1');
  assert.equal(observed[0].loaderId, 'loader-1');
  assert.equal(observed[0].bootstrapAt, 1000);
  await verify(1);
  session.emit('Runtime.bindingCalled', { name: binding, executionContextId: 7, payload: 'malformed' });
  await assert.rejects(verify(1), /provenance is incomplete/);
  session.send = async () => ({ result: { value: 'null' } });
  const verifyMissing = await installRPCCancellationProbe(session, () => 'loader-1', () => {});
  await assert.rejects(verifyMissing(1), /provenance is incomplete/);
});


test('production exception detail reads require exact latest-request provenance; writes and unexplained aborts still fail', () => {
  const make = () => {
    const value = sample();
    value.record.domain = value.record.scopeRelease.domain = 'operational_fact';
    value.record.postDataJSON = () => ({ id: 'rpc-1', method: 'get_production_exception' });
    value.record.scopeRelease.method = 'get_production_exception';
    value.record.response = { status: 200 };
    return value;
  };
  const positive = make();
  assert.equal(classifyRPCCancellation(positive.record, positive.event, 'old').category, 'scope_superseded');
  for (const mutate of [
    value => { delete value.record.scopeRelease; },
    value => { value.record.scopeRelease.scope.owner = 'workflow-action-access'; },
    value => { value.record.scopeRelease.rpcID = 'other'; },
    value => { value.record.scopeRelease.scope.nextGeneration = 9; },
    value => { value.record.scopeRelease.requestState = 'failed'; },
    value => { value.record.response.status = 500; },
    value => { value.event.errorText = 'net::ERR_FAILED'; },
    value => { value.record.postDataJSON = () => ({ id: 'rpc-1', method: 'execute_production_exception' }); },
    value => { value.record.domain = value.record.scopeRelease.domain = 'customer_config'; value.record.postDataJSON = () => ({ id: 'rpc-1', method: 'execute_production_exception_process' }); value.record.scopeRelease.method = 'execute_production_exception_process'; },
    value => { value.record.postDataJSON = () => ({ id: 'rpc-1', method: 'get_production_exception_context' }); },
  ]) {
    const value = make(); mutate(value);
    assert.equal(classifyRPCCancellation(value.record, value.event, 'old').outcome, 'failure', mutate.toString());
  }
});

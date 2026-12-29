'use strict';

// 纯 Node 自测：不引入任何 npm 依赖，用 vm 把浏览器脚本装进带假 localStorage 的沙箱。
// 运行：node tests/calc.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.resolve(__dirname, '..');
const scripts = [
  'assets/js/catalog.js',
  'assets/js/contract.js',
  'assets/js/roles.js',
  'assets/js/data.js',
  'assets/js/calc.js',
  'assets/js/store.js',
  'assets/js/actions.js'
];

let assertions = 0;
let passed = 0;

function makeStorage(seed) {
  const data = Object.assign({}, seed || {});
  return {
    getItem(key) { return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null; },
    setItem(key, value) { data[key] = String(value); },
    removeItem(key) { delete data[key]; },
    keys() { return Object.keys(data); }
  };
}

// v1.6 起 actions 带角色守卫。旧的 v1.4 / v1.5 用例只测业务规则、不测权限，所以默认把 actions 包一层：
// 当前角色不允许该动作时，自动切到第一个允许的角色（不改 localStorage）；文末 v1.6 角色用例关掉 autoRole 显式断言。
function autoRole(B18) {
  const raw = Object.assign({}, B18.actions);
  Object.keys(raw).forEach((name) => {
    B18.actions[name] = function (...args) {
      if (autoRole.on && !B18.roles.can(B18.session.role, name)) {
        const allowed = B18.roles.ACTIONS[name];
        if (allowed && allowed.length) B18.session.role = allowed[0];
      }
      return raw[name].apply(null, args);
    };
  });
  return B18;
}
autoRole.on = true;

function boot(storage) {
  const sandbox = { console, localStorage: storage };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  for (const file of scripts) {
    const full = path.join(root, file);
    new vm.Script(fs.readFileSync(full, 'utf8'), { filename: file }).runInContext(sandbox);
  }
  return autoRole(sandbox.window.B18);
}

function ok(value, message) { assertions += 1; assert.ok(value, message); }
function eq(actual, expected, message) { assertions += 1; assert.strictEqual(actual, expected, message); }
function deep(actual, expected, message) {
  assertions += 1;
  // 两侧都转成宿主上下文的纯 JSON：vm 沙箱里取出来的数组 / 对象原型与本文件不同。
  assert.deepStrictEqual(JSON.parse(JSON.stringify(actual)), JSON.parse(JSON.stringify(expected)), message);
}
const failures = [];
function test(name, fn) {
  try {
    B18.actions.resetDemo();
    fn();
    passed += 1;
    console.log('  ok - ' + name);
  } catch (err) {
    failures.push(name + ' :: ' + String((err && err.message) || err).split('\n')[0]);
    console.log('  FAIL - ' + name + ' :: ' + String((err && err.message) || err).split('\n')[0]);
    if (process.env.B18_DEBUG) console.log(String((err && err.stack) || err));
  }
}

const storage = makeStorage();
const B18 = boot(storage);
const key = B18.STORAGE_KEY;
const ids = (rows) => rows.map((r) => r.id);
const byId = (rows, id) => rows.find((r) => r.id === id);
const buildView = (state) => B18.quote.build.view(state);
const purchaseById = (view, id) => view.purchase.find((p) => p.id === id);
const nodeById = (view, id) => view.nodes.find((n) => n.id === id);
const rowCount = (state) => B18.quote.rows(state).length;

function officialReady() {
  B18.actions.selectScheme('cream');
  B18.actions.generateEstimate();
  B18.actions.bookAppointment({ date: '2026-12-29', slot: '上午 9:00–12:00', address: '昆明市五华区演示地址', contact: '王女士', note: '保留木地板' });
}

// v1.9：现场核查要三步走——填全核查表结论 → 工程管家出具核查单（只出预览，不改报价）→
// 双方确认（客户系统访客签业主并勾选已说明，工程管家签现场核查人）→ 工程管家「双方确认并更新报价」。
function fillOnsiteChecks() {
  const s = B18.store.get();
  const official = B18.quote.isOfficialTemplate(s);
  const rows = (B18.catalog.ONSITE_CHECKS || []).filter((c) => official || !c.officialOnly);
  const cur = B18.store.get().onsiteChecks || {};
  rows.forEach((c) => {
    if (!(cur[c.id] && cur[c.id].status)) B18.actions.setOnsiteCheck(c.id, { status: 'ok' });
  });
}
function signOnsiteBoth() {
  const s = B18.store.get();
  const prev = B18.session.role;
  B18.session.role = 'customer';
  B18.actions.setOnsiteSign({ owner: (s.appointment && s.appointment.contact) || '王女士', agreed: true });
  B18.session.role = 'manager';
  B18.actions.setOnsiteSign({ inspector: '张工' });
  B18.session.role = prev;
}
function issueOnsiteFlow(opts) {
  fillOnsiteChecks();
  const prev = B18.session.role;
  B18.session.role = 'manager';
  const issued = B18.actions.issueOnsiteReport(opts || {});
  B18.session.role = prev;
  if (!issued || issued.ok === false) return issued;
  signOnsiteBoth();
  return issued;
}
function confirmOnsiteFlow(opts) {
  const s = B18.store.get();
  if (s.onsiteConfirmed) return B18.actions.confirmOnsite();
  const issued = issueOnsiteFlow(opts);
  if (!issued || issued.ok === false) return issued;
  const prev = B18.session.role;
  B18.session.role = 'manager';
  const res = B18.actions.confirmOnsite();
  B18.session.role = prev;
  return res;
}

// v1.11：客户确认节点验收（完成后 done 但 acceptAt=0 → acceptAt>0 才能开始下一道工序）。
function acceptNode(id, payload) {
  const prev = B18.session.role;
  B18.session.role = 'customer';
  const r = B18.actions.confirmNodeAccept(id, payload || {});
  B18.session.role = prev;
  if (!r || !r.ok) throw new Error('acceptNode ' + id + ': ' + (r && r.error));
  return r;
}

// v1.6：依次「开始 → 完成」标准工序；遇到采购未进场的门禁先全部验收入场。
function acceptAllPurchases() {
  const s = B18.store.get();
  if (!s.build) return;
  for (const p of s.build.purchase) {
    if (p.status === 'todo') B18.actions.orderPurchase(p.id);
    if (p.status === 'todo' || p.status === 'ordered') B18.actions.receivePurchase(p.id);
    if (p.status !== 'accepted') B18.actions.acceptPurchase(p.id);
  }
}
// v1.11：把 12 道工序全部「开始 → 完成 → 客户验收」（采购未进场先入场）。
function finishAllNodesAccepted() {
  const order = B18.catalog.BUILD_NODE_ORDER;
  for (const id of order) {
    let n = B18.store.get().build.nodes.find((x) => x.id === id);
    if (n.status !== 'done') {
      if (n.status === 'todo') {
        let r = B18.actions.startNode(id);
        if (!r.ok) { acceptAllPurchases(); r = B18.actions.startNode(id); }
        if (!r.ok) throw new Error('finishAllNodesAccepted start ' + id + ': ' + r.error);
      }
      const f = B18.actions.finishNode(id);
      if (!f.ok) throw new Error('finishAllNodesAccepted finish ' + id + ': ' + f.error);
    }
    n = B18.store.get().build.nodes.find((x) => x.id === id);
    if (!(n.acceptAt > 0)) acceptNode(id);
  }
}

// v1.11：把 12 道工序全部「开始 → 完成 → 客户验收」（采购未进场先入场）。
function finishAllNodesAccepted() {
  const order = B18.catalog.BUILD_NODE_ORDER;
  for (const id of order) {
    let n = B18.store.get().build.nodes.find((x) => x.id === id);
    if (n.status !== 'done') {
      if (n.status === 'todo') {
        let r = B18.actions.startNode(id);
        if (!r.ok) { acceptAllPurchases(); r = B18.actions.startNode(id); }
        if (!r.ok) throw new Error('finishAllNodesAccepted start ' + id + ': ' + r.error);
      }
      const f = B18.actions.finishNode(id);
      if (!f.ok) throw new Error('finishAllNodesAccepted finish ' + id + ': ' + f.error);
    }
    n = B18.store.get().build.nodes.find((x) => x.id === id);
    if (!(n.acceptAt > 0)) acceptNode(id);
  }
}

function finishThrough(lastId) {
  const order = B18.catalog.BUILD_NODE_ORDER;
  const end = lastId ? order.indexOf(lastId) : order.length - 1;
  for (let i = 0; i <= end; i++) {
    const id = order[i];
    const node = B18.store.get().build.nodes.find((n) => n.id === id);
    if (!node || node.status === 'done') continue;
    if (node.status === 'todo') {
      let r = B18.actions.startNode(id);
      if (!r.ok && /进场/.test(r.error || '')) { acceptAllPurchases(); r = B18.actions.startNode(id); }
      if (!r.ok) throw new Error('finishThrough start ' + id + ': ' + r.error);
    }
    const fin = B18.actions.finishNode(id);
    if (!fin.ok) throw new Error('finishThrough finish ' + id + ': ' + fin.error);
  }
}
const NODE_NAMES = ['开工交底', '成品保护', '主体拆改', '水电改造', '防水工程', '泥瓦铺贴', '木工工程', '墙面施工', '定制安装', '主材安装', '开荒保洁', '竣工验收'];

test('目录：16 色 / 4 族 / 5 类 25 项 / 6 方案模板 + 1 隐藏范围模板 / 11 单位', () => {
  const c = B18.catalog;
  eq(c.COLORS.length, 16);
  eq(c.COLORS.filter((x) => x.official).length, 2);
  eq(c.COLORS.filter((x) => !x.official).length, 14);
  eq(c.COLOR_FAMILIES.length, 4);
  eq(c.CATEGORIES.length, 5);
  eq(c.LIBRARY.length, 25);
  eq(c.TEMPLATES.filter((t) => !t.hidden).length, 6);
  eq(c.TEMPLATES.filter((t) => t.hidden).length, 1);
  eq(c.TEMPLATE_BY_ID.scope.hidden, true);
  eq(c.TEMPLATES.filter((t) => t.isOfficial).length, 1);
  eq(c.UNITS.length, 11);
  ok(c.UNITS.indexOf('间') >= 0, 'UNITS 增加「间」');
  ok(c.LIBRARY.every((it) => it.materialName && it.defaultUnit && Array.isArray(it.tags)), '每个项目都要有单位、标签与 materialName');
  ok(c.COLORS.filter((x) => !x.official).every((x) => x.family && x.img), '每个演示色都要有分组与图片路径');
  ok(c.TEMPLATES.filter((t) => !t.isOfficial).every((t) => t.scope.length >= 0), '扩展模板要有范围定义');
});

test('模拟数据保留组委会 7 条原始记录', () => {
  eq(B18.data.records.length, 7);
  eq(B18.data.records[0].item, '墙面涂刷');
  eq(B18.data.records[0].qty, 32);
  eq(B18.data.records[0].price, 30);
  eq(B18.data.records[5].item, '基层局部修补');
  eq(B18.data.records[5].qty, 3);
  eq(B18.data.records[5].price, 40);
  eq(B18.data.records[6].note, '已完成现场检查，未采购');
  ok(/组委会模拟资料/.test(B18.data.source));
});

test('初始状态与官方初始暂估：960 元，3 项待核查，无扩展', () => {
  const s = B18.store.get();
  eq(s.version, 5);
  eq(s.contract, null);
  eq(s.templateId, 'official');
  eq(s.step, 'inquiry');
  eq(s.scheme, null);
  eq(s.appointment, null);
  eq(s.onsiteConfirmed, false);
  eq(s.progress, undefined);
  eq(s.procurement, undefined);
  eq(s.order, null);
  eq(s.build, null);
  eq(s.customItems.length, 0);
  deep(ids(B18.quote.rows(s)), ['paint', 'edge', 'floor', 'date']);
  const t = B18.quote.totals(s);
  eq(t.officialTotal, 960); eq(t.customTotal, 0); eq(t.total, 960);
  eq(t.officialPending, 3); eq(t.pendingCount, 3);
  eq(t.hasCustom, false); eq(t.hasPriced, false);
  eq(B18.quote.procurement(s).length, 0);
});

test('待核查行不出现 0 元或空金额，官方行锁定', () => {
  const rows = B18.quote.rows(B18.store.get());
  for (const id of ['edge', 'floor', 'date']) {
    const row = byId(rows, id);
    eq(row.status, 'pending');
    ok(row.amount == null && row.price == null && row.qty == null, id + ' 不应有金额/单价/数量');
    ok(row.source === 'official' && row.locked === true, id + ' 应为官方锁定行');
  }
  eq(byId(rows, 'paint').locked, true);
  eq(byId(rows, 'paint').source, 'official');
});

test('16 色都能选为主色；非法配色被拒绝；主色写入历史', () => {
  for (const bad of ['toString', 'constructor', '__proto__', '', null, 'pink']) {
    const res = B18.actions.selectScheme(bad);
    eq(res.ok, false, '非法配色应被拒绝: ' + String(bad));
    eq(B18.store.get().scheme, null);
  }
  for (const c of B18.catalog.COLORS) {
    eq(B18.actions.selectScheme(c.id).ok, true, '合法色应可选: ' + c.id);
    eq(B18.store.get().scheme, c.id);
  }
  eq(B18.actions.selectScheme('peak_green').ok, false);
  eq(B18.actions.selectScheme('pea_green').ok, true);
  eq(B18.store.get().scheme, 'pea_green');
  eq(B18.store.get().step, 'design');
  ok(B18.store.get().history.some((e) => e.type === 'color_primary' && /豆绿/.test(e.text)));
  eq(JSON.parse(storage.getItem(key)).scheme, 'pea_green');
});

test('对比色：默认官方两色，最多 3 个，至少保留 1 个', () => {
  const s = B18.store.get();
  deep(s.compareColors, ['cream', 'grey']);
  eq(B18.actions.toggleCompareColor('pea_green').ok, true);
  deep(B18.store.get().compareColors, ['cream', 'grey', 'pea_green']);
  const full = B18.actions.toggleCompareColor('mist_blue');
  eq(full.ok, false);
  deep(B18.store.get().compareColors, ['cream', 'grey', 'pea_green']);
  eq(B18.actions.toggleCompareColor('grey').ok, true);
  deep(B18.store.get().compareColors, ['cream', 'pea_green']);
  eq(B18.actions.toggleCompareColor('cream').ok, true);
  deep(B18.store.get().compareColors, ['pea_green']);
  const last = B18.actions.toggleCompareColor('pea_green');
  eq(last.ok, false);
  deep(B18.store.get().compareColors, ['pea_green']);
});

test('未选配色不能生成暂估单；选色后可生成', () => {
  const res = B18.actions.generateEstimate();
  eq(res.ok, false);
  ok(typeof res.error === 'string' && res.error.length > 0);
  eq(B18.store.get().step, 'inquiry');
  eq(B18.actions.selectScheme('cream').ok, true);
  eq(B18.actions.generateEstimate().ok, true);
  eq(B18.store.get().step, 'estimate');
  ok(B18.store.get().history.some((e) => e.type === 'estimate_created'));
});

test('预约表单校验与保存', () => {
  eq(B18.actions.bookAppointment({}).ok, false);
  eq(B18.actions.bookAppointment({ date: '2026-12-29', slot: '上午 9:00–12:00', address: '昆明市五华区演示地址' }).ok, false);
  eq(B18.store.get().step, 'inquiry');
  const res = B18.actions.bookAppointment({
    date: ' 2026-12-29 ', slot: ' 上午 9:00–12:00 ', address: ' 昆明市五华区演示地址 ',
    contact: ' 王女士 ', note: ' 保留木地板，下午联系 '
  });
  eq(res.ok, true);
  const a = B18.store.get().appointment;
  eq(a.date, '2026-12-29');
  eq(a.slot, '上午 9:00–12:00');
  eq(a.address, '昆明市五华区演示地址');
  eq(a.contact, '王女士');
  eq(a.note, '保留木地板，下午联系');
  ok(typeof a.createdAt === 'number' && a.createdAt > 0);
  eq(B18.store.get().step, 'appointment');
  ok(B18.store.get().history.some((e) => e.type === 'appointment_booked'));
});

test('无施工单时：采购 / 节点 / 日志动作全部被拒绝', () => {
  eq(B18.actions.orderPurchase('mat-paint').ok, false);
  eq(B18.actions.receivePurchase('mat-paint', 32).ok, false);
  eq(B18.actions.acceptPurchase('mat-paint').ok, false);
  eq(B18.actions.startNode('protect').ok, false);
  eq(B18.actions.finishNode('protect').ok, false);
  eq(B18.actions.addJournal('还没确认现场').ok, false);
  eq(B18.store.get().onsiteConfirmed, false);
  eq(B18.store.get().build, null);
  eq(B18.store.get().order, null);
});

test('官方现场确认：1,080 元、3 项待核查、2 行采购、1 条历史、12 道标准工序', () => {
  officialReady();
  eq(confirmOnsiteFlow().ok, true);
  const s = B18.store.get();
  eq(s.onsiteConfirmed, true);
  eq(s.step, 'onsite');
  eq(s.contract, null, '现场确认后还没有合同，由装修业务员生成');
  const t = B18.quote.totals(s);
  eq(t.officialTotal, 1080); eq(t.total, 1080); eq(t.officialPending, 3); eq(t.pendingCount, 3);
  deep(ids(B18.quote.rows(s)), ['paint', 'repair', 'edge', 'floor', 'date']);
  const repair = byId(B18.quote.rows(s), 'repair');
  eq(repair.qty, 3); eq(repair.price, 40); eq(repair.amount, 120); eq(repair.status, 'confirmed');
  const list = B18.quote.procurement(s);
  eq(list.length, 2);
  eq(list[0].id, 'mat-paint'); eq(list[0].material, '墙面涂料'); eq(list[0].qty, 32); eq(list[0].unit, '平方米'); eq(list[0].nodeId, 'paint'); eq(list[0].source, '墙面涂刷');
  eq(list[1].id, 'mat-repair'); eq(list[1].material, '基层修补材料'); eq(list[1].qty, 3); eq(list[1].unit, '平方米'); eq(list[1].nodeId, 'paint'); eq(list[1].source, '基层局部修补');
  ok(list.every((p) => !('price' in p) && !('brand' in p) && !('status' in p)), '采购项只描述物料、数量与所属节点');
  // 现场确认同时生成订单（缺省自动补 DD 单）与施工单（12 道标准工序 + 2 采购项待采购）
  ok(/^DD-\d{8}-\d{4}$/.test(s.order.code), '订单号 DD-YYYYMMDD-NNNN');
  eq(s.order.total, 1080);
  ok(/^SG-\d{8}-\d{4}$/.test(s.build.code), '施工单号 SG-YYYYMMDD-NNNN');
  eq(s.build.orderCode, s.order.code);
  ok(s.build.at >= s.order.at && s.order.at > 0, '施工单时间晚于等于下单时间');
  deep(s.build.nodes.map((n) => n.id), B18.catalog.BUILD_NODE_ORDER);
  deep(s.build.nodes.map((n) => n.name), NODE_NAMES);
  ok(s.build.nodes.every((n) => n.status === 'todo' && n.progress === 0 && Array.isArray(n.doneItems) && n.doneItems.length === 0), '12 道工序初始 todo，施工项为空');
  deep(s.build.purchase.map((p) => p.id), ['mat-paint', 'mat-repair']);
  ok(s.build.purchase.every((p) => p.status === 'todo' && p.qty > 0 && p.orderedAt === 0 && p.acceptedAt === 0));
  const v = buildView(s);
  eq(v.done, 0); eq(v.total, 12); eq(v.pct, 0); eq(v.accepted, 0); eq(v.purchaseTotal, 2);
  eq(nodeById(v, 'kickoff').ready, true, '开工交底没有采购项，可以直接开工');
  eq(nodeById(v, 'protect').ready, false);
  deep(nodeById(v, 'protect').reasons, ['等「开工交底」完成']);
  eq(nodeById(v, 'paint').ready, false);
  deep(nodeById(v, 'paint').reasons, ['等「木工工程」完成', '等 墙面涂料、基层修补材料 进场']);
  deep(nodeById(v, 'final').reasons, ['等「开荒保洁」完成']);
  ok(s.history.some((e) => e.type === 'onsite_confirmed' && /120/.test(e.text)));
});

test('重复确认幂等：金额、订单、施工单只生成一次', () => {
  officialReady();
  confirmOnsiteFlow();
  const first = JSON.stringify({ build: B18.store.get().build, order: B18.store.get().order });
  confirmOnsiteFlow();
  confirmOnsiteFlow();
  const s = B18.store.get();
  eq(B18.quote.totals(s).officialTotal, 1080);
  eq(JSON.stringify({ build: s.build, order: s.order }), first, '重复确认不改单号、节点或采购状态');
  eq(s.history.filter((e) => e.type === 'onsite_confirmed').length, 1);
  eq(s.step, 'onsite');
});

test('step 只前进不回退，现场确认不回退', () => {
  officialReady();
  confirmOnsiteFlow();
  B18.store.patch({ step: 'design' });
  eq(B18.store.get().step, 'onsite');
  B18.store.patch({ step: 'not-a-step' });
  eq(B18.store.get().step, 'onsite');
  B18.store.patch({ onsiteConfirmed: false });
  eq(B18.store.get().onsiteConfirmed, true);
  eq(B18.quote.totals(B18.store.get()).total, 1080);
});

test('未知字段不进入状态；version=5；无变化的 patch 不通知；subscribe 可取消', () => {
  let calls = 0;
  const off = B18.store.subscribe(() => { calls += 1; });
  B18.store.patch({ evil: 'x', extra: 1 });
  eq(calls, 0, '只含未知字段的 patch：清洗后状态不变，不通知');
  ok(!('evil' in B18.store.get()) && !('extra' in B18.store.get()));
  eq(B18.store.get().version, 5);
  B18.store.patch({ scheme: 'grey' });
  eq(calls, 1);
  off();
  B18.store.patch({ scheme: 'cream' });
  eq(calls, 1);
});

test('官方待核查行可编辑：填数量+单价进入官方合计，可清空、可还原', () => {
  const res = B18.actions.updateItem('edge', { qty: 2, price: 50 });
  eq(res.ok, true);
  let s = B18.store.get();
  ok(s.officialEdits.edge && s.officialEdits.edge.qty === 2 && s.officialEdits.edge.price === 50);
  let row = byId(B18.quote.rows(s), 'edge');
  eq(row.status, 'estimated'); eq(row.amount, 100); eq(row.edited, true); eq(row.qty, 2); eq(row.price, 50);
  let t = B18.quote.totals(s);
  eq(t.officialTotal, 1060); eq(t.officialPending, 2); eq(t.pendingCount, 2); eq(t.hasOfficialEdits, true);
  ok(s.history.some((e) => e.type === 'item_updated' && /官方样例/.test(e.text) && /窗边起皮/.test(e.text)));

  eq(B18.actions.updateItem('edge', { price: '' }).ok, true);
  s = B18.store.get();
  row = byId(B18.quote.rows(s), 'edge');
  eq(row.status, 'pending'); eq(row.amount, null);
  t = B18.quote.totals(s);
  eq(t.officialTotal, 960); eq(t.officialPending, 3);

  eq(B18.actions.updateItem('edge', { price: 50 }).ok, true);
  eq(B18.quote.totals(B18.store.get()).officialTotal, 1060);
  eq(B18.actions.resetOfficialItem('edge').ok, true);
  s = B18.store.get();
  eq(s.officialEdits.edge, undefined);
  t = B18.quote.totals(s);
  eq(t.officialTotal, 960); eq(t.officialPending, 3); eq(t.hasOfficialEdits, false);
  ok(s.history.some((e) => e.type === 'official_reset' && /窗边起皮/.test(e.text)));
});

test('官方已计价行/现场行/日期行可编辑规则；采购按改后数量推导', () => {
  eq(B18.actions.updateItem('paint', { qty: 40 }).ok, true);
  let s = B18.store.get();
  eq(byId(B18.quote.rows(s), 'paint').amount, 1200);
  eq(B18.quote.totals(s).officialTotal, 1200);
  eq(B18.actions.updateItem('edge', { qty: -2 }).ok, false);
  eq(B18.actions.updateItem('edge', { price: 'abc' }).ok, false);
  eq(B18.actions.updateItem('date', { price: 10 }).ok, false);
  eq(B18.actions.updateItem('date', { note: '周六上午再确认' }).ok, true);
  s = B18.store.get();
  eq(byId(B18.quote.rows(s), 'date').note, '周六上午再确认');
  eq(B18.quote.totals(s).officialTotal, 1200);
  eq(B18.actions.updateItem('repair', { price: 50 }).ok, false, '未确认现场不可编辑基层修补');
  officialReady();
  B18.actions.updateItem('paint', { qty: 40 });
  confirmOnsiteFlow();
  s = B18.store.get();
  eq(B18.quote.totals(s).officialTotal, 1320);
  let list = B18.quote.procurement(s);
  eq(list.length, 2);
  eq(list[0].qty, 40); eq(list[0].unit, '平方米');
  eq(list[1].qty, 3); eq(list[1].unit, '平方米');
  eq(s.build.purchase[0].qty, 40, '施工单里的采购量按确认时的报价行冻结');
  eq(B18.actions.updateItem('repair', { price: 50 }).ok, true);
  s = B18.store.get();
  eq(byId(B18.quote.rows(s), 'repair').amount, 150);
  eq(B18.quote.totals(s).officialTotal, 1350);
  eq(B18.actions.resetOfficialItem('paint').ok, true);
  eq(B18.quote.totals(B18.store.get()).officialTotal, 1110);
});

test('官方样例加项：默认待核价，不改官方小计', () => {
  officialReady();
  confirmOnsiteFlow();
  const before = B18.quote.totals(B18.store.get());
  eq(before.officialTotal, 1080);
  const res = B18.actions.addLibraryItem('grout', { from: 'quote' });
  eq(res.ok, true);
  const s = B18.store.get();
  eq(s.customItems.length, 1);
  const row = B18.quote.rows(s).find((r) => r.itemId === 'grout');
  ok(row && row.status === 'pending' && row.amount === null && row.source === 'library' && row.locked === false);
  const t = B18.quote.totals(s);
  eq(t.officialTotal, 1080); eq(t.customTotal, 0); eq(t.total, 1080);
  eq(t.officialPending, 3); eq(t.pendingCount, 4); eq(t.hasCustom, true); eq(t.hasPriced, false);
  eq(B18.quote.procurement(s).length, 2, '待核价的扩展项不生成采购行');
  ok(s.history.some((e) => e.type === 'item_added' && /美缝/.test(e.text)));
});

test('扩展项填写：数量和单价同时为正才进演示小计；非法值被拒绝', () => {
  officialReady();
  confirmOnsiteFlow();
  const id = B18.actions.addLibraryItem('grout').id;
  eq(B18.actions.updateCustomItem(id, { qty: -1 }).ok, false);
  eq(B18.actions.updateCustomItem(id, { qty: 'abc' }).ok, false);
  eq(B18.actions.updateCustomItem(id, { price: 0 }).ok, false);
  eq(B18.actions.updateCustomItem(id, { price: -5 }).ok, false);
  eq(B18.actions.updateCustomItem(id, { qty: 12 }).ok, true);
  let t = B18.quote.totals(B18.store.get());
  eq(t.customTotal, 0); eq(t.pendingCount, 4); eq(t.hasPriced, false);
  eq(B18.actions.updateCustomItem(id, { price: 15 }).ok, true);
  const row = B18.quote.rows(B18.store.get()).find((r) => r.id === id);
  eq(row.status, 'estimated'); eq(row.amount, 180); eq(row.qty, 12); eq(row.price, 15);
  t = B18.quote.totals(B18.store.get());
  eq(t.officialTotal, 1080); eq(t.customTotal, 180); eq(t.total, 1260);
  eq(t.pendingCount, 3); eq(t.hasPriced, true);
  ok(B18.store.get().customItems[0].id === id);
  ok(B18.store.get().history.some((e) => e.type === 'item_updated'));
  eq(B18.actions.updateCustomItem(id, { qty: '' }).ok, true);
  t = B18.quote.totals(B18.store.get());
  eq(t.customTotal, 0); eq(t.pendingCount, 4); eq(t.total, 1080);
  eq(B18.actions.removeCustomItem(id).ok, true);
  t = B18.quote.totals(B18.store.get());
  eq(t.customTotal, 0); eq(t.pendingCount, 3); eq(t.total, 1080); eq(t.hasCustom, false);
  eq(B18.actions.removeCustomItem(id).ok, false);
});

test('切换扩展模板：清空流程、模板项全部待核、官方小计为 0', () => {
  officialReady();
  confirmOnsiteFlow();
  eq(B18.actions.switchTemplate('kitchen').ok, true);
  let s = B18.store.get();
  eq(s.templateId, 'kitchen');
  eq(s.step, 'design');
  eq(s.onsiteConfirmed, false);
  eq(s.build, null);
  eq(s.order, null);
  eq(s.appointment, null);
  eq(s.customItems.length, 8);
  const rows = B18.quote.rows(s);
  eq(rows.length, 8);
  ok(rows.every((r) => r.source === 'library' && r.status === 'pending' && r.price === null && r.amount === null));
  let t = B18.quote.totals(s);
  eq(t.officialTotal, 0); eq(t.customTotal, 0); eq(t.total, 0);
  eq(t.officialPending, 0); eq(t.pendingCount, 8); eq(t.hasCustom, true); eq(t.hasPriced, false);
  ok(s.history.some((e) => e.type === 'template_switched' && /厨房局部翻新/.test(e.text)));
  eq(B18.actions.switchTemplate('no-such').ok, false);
});

test('扩展模板：填价进入演示小计；确认不自动注入官方 3㎡×40；采购按 materialName 推导', () => {
  B18.actions.selectScheme('sage');
  B18.actions.switchTemplate('kitchen');
  let s = B18.store.get();
  const wall = s.customItems.find((x) => x.itemId === 'wall_paint');
  eq(B18.actions.updateCustomItem(wall.id, { price: 50 }).ok, true);
  s = B18.store.get();
  let t = B18.quote.totals(s);
  eq(t.officialTotal, 0); eq(t.customTotal, 900); eq(t.total, 900);
  eq(t.pendingCount, 7); eq(t.hasPriced, true);
  eq(confirmOnsiteFlow().ok, true);
  s = B18.store.get();
  eq(s.customItems.length, 8, '确认不应自动添加官方修补行');
  t = B18.quote.totals(s);
  eq(t.total, 900); eq(t.pendingCount, 7);
  const list = B18.quote.procurement(s);
  eq(list.length, 1);
  eq(list[0].material, '墙面涂料');
  eq(list[0].qty, 18); eq(list[0].unit, '平方米'); eq(list[0].nodeId, 'paint');
  eq(list[0].source, '墙面涂刷');
  ok(s.history.some((e) => e.type === 'onsite_confirmed'));
  // 扩展模板：只生成有采购项的工种节点 + 成品保护 + 竣工验收；待核价项不进采购、不生成对应节点
  deep(s.build.nodes.map((n) => n.id), B18.catalog.BUILD_NODE_ORDER);
  eq(s.build.purchase.length, 1);
  eq(s.build.purchase[0].qty, 18);
  eq(s.build.purchase[0].status, 'todo');
  eq(s.order.total, 900);
  const v = buildView(s);
  eq(v.pct, 0); eq(v.total, 12);
  eq(v.accepted, 0); eq(v.purchaseTotal, 1);
  deep(v.nodes.map((n) => n.name), NODE_NAMES);
});

test('切换回官方 / 恢复官方样例', () => {
  B18.actions.selectScheme('pea_green');
  B18.actions.switchTemplate('bath');
  eq(B18.store.get().templateId, 'bath');
  eq(B18.store.get().customItems.length, 7);
  eq(B18.actions.switchTemplate('official').ok, true);
  let s = B18.store.get();
  eq(s.templateId, 'official');
  eq(s.customItems.length, 0);
  eq(s.onsiteConfirmed, false);
  let t = B18.quote.totals(s);
  eq(t.officialTotal, 960); eq(t.pendingCount, 3); eq(t.total, 960);
  eq(B18.actions.restoreOfficialSample().ok, true);
  s = B18.store.get();
  eq(s.templateId, 'official'); eq(s.scheme, null); eq(s.customItems.length, 0);
  deep(s.compareColors, ['cream', 'grey']);
  eq(B18.quote.totals(s).total, 960);
  ok(s.history.length >= 1 && s.history[s.history.length - 1].type === 'template_switched' && /恢复官方样例/.test(s.history[s.history.length - 1].text));
});

test('v1 旧状态迁移到 v2 官方样例，不丢已选配色与现场状态', () => {
  const seed = {
    version: 1, step: 'updated', scheme: 'grey', appointment: { date: '2026-12-29', slot: '上午 9:00–12:00', address: '旧地址', contact: '王女士', note: '', createdAt: 1 },
    onsiteConfirmed: true, progress: [{ phase: '已核查', at: 1, note: '旧记录' }], updatedAt: 1
  };
  const B = boot(makeStorage({ [key]: JSON.stringify(seed) }));
  const s = B.store.get();
  eq(s.version, 5); eq(s.templateId, 'official'); eq(s.scheme, 'grey');
  eq(s.onsiteConfirmed, true); eq(s.customItems.length, 0); eq(s.history.length, 0);
  eq(B.quote.totals(s).officialTotal, 1080);
  deep(s.compareColors, ['cream', 'grey']);
  // 旧 progress / procurement 丢弃；已现场确认的旧状态按新规则重建订单与施工单
  eq(s.progress, undefined); eq(s.procurement, undefined);
  ok(/^DD-\d{8}-\d{4}$/.test(s.order.code)); eq(s.order.total, 1080);
  eq(s.build.orderCode, s.order.code);
  deep(s.build.nodes.map((n) => n.id), B18.catalog.BUILD_NODE_ORDER);
  deep(s.build.purchase.map((p) => p.material), ['墙面涂料', '基层修补材料']);
  ok(s.build.purchase.every((p) => p.status === 'todo'));
});

test('损坏的 localStorage 不阻塞启动', () => {
  const B = boot(makeStorage({ [key]: '{not-json' }));
  const s = B.store.get();
  eq(s.step, 'inquiry'); eq(s.scheme, null); eq(s.templateId, 'official');
  eq(B.quote.totals(s).total, 960);
});

test('刷新后从 localStorage 恢复扩展状态；重置回到初始', () => {
  B18.actions.selectScheme('cream');
  B18.actions.generateEstimate();
  B18.actions.addLibraryItem('light_replace');
  const id = B18.store.get().customItems[0].id;
  B18.actions.updateCustomItem(id, { qty: 2, price: 88 });
  const B = boot(storage);
  let s = B.store.get();
  eq(s.templateId, 'official'); eq(s.scheme, 'cream'); eq(s.customItems.length, 1);
  eq(s.customItems[0].qty, 2); eq(s.customItems[0].price, 88);
  eq(B.quote.totals(s).customTotal, 176); eq(B.quote.totals(s).officialTotal, 960);
  eq(B.actions.resetDemo().ok, true);
  s = B.store.get();
  eq(s.step, 'inquiry'); eq(s.scheme, null); eq(s.appointment, null);
  eq(s.onsiteConfirmed, false); eq(s.build, null); eq(s.order, null); eq(s.customItems.length, 0); eq(s.history.length, 0);
  eq(storage.getItem(key), null);
  eq(B.quote.totals(s).total, 960);
});

/* ---------- v1.2 五屏增强：咨询 / 配色 / 预约 / 现场核查 / 更新 ---------- */

test('咨询需求采集：只接受固定选项，可清除，未知值不写入', () => {
  eq(B18.actions.saveConsult({ residents: 'yes' }).ok, true);
  eq(B18.actions.saveConsult({ floor: 'keep', deadline: 'friday' }).ok, true);
  let s = B18.store.get();
  eq(s.consult.answers.residents, 'yes');
  eq(s.consult.answers.floor, 'keep');
  eq(s.consult.answers.deadline, 'friday');
  ok(s.consult.at > 0, '记录采集时间');
  eq(B18.actions.saveConsult({ residents: 'maybe', hack: 'x' }).ok, true);
  s = B18.store.get();
  eq(s.consult.answers.residents, 'yes');
  ok(!('hack' in s.consult.answers), '未知键不进入状态');
  B18.actions.saveConsult({ deadline: null });
  eq(B18.store.get().consult.answers.deadline, undefined);
  eq(B18.actions.saveConsult({ residents: '' }).ok, true);
  eq(Object.keys(B18.store.get().consult.answers).length, 1); // 只剩 floor
});

test('问答已读进度：0..11 合法、去重、越界忽略、刷新保留', () => {
  B18.actions.saveConsult({ floor: 'keep' });
  eq(B18.actions.markLearned(3).ok, true);
  eq(B18.actions.markLearned(3).ok, true);
  eq(B18.actions.markLearned(11).ok, true);
  eq(B18.actions.markLearned(-1).ok, false);
  eq(B18.actions.markLearned(12).ok, false);
  eq(B18.actions.markLearned(1.5).ok, false);
  deep(B18.store.get().learned, [3, 11]);
  const B = boot(storage);
  deep(B.store.get().learned, [3, 11]);
  eq(B.store.get().consult.answers.floor, 'keep');
});

test('配色收藏：收藏 / 取消 / 非法色 id 拒绝，刷新后保留', () => {
  eq(B18.actions.toggleFavorite('pea_green').ok, true);
  eq(B18.actions.toggleFavorite('ink_green').ok, true);
  deep(B18.store.get().favorites, ['pea_green', 'ink_green']);
  eq(B18.actions.toggleFavorite('no_such_color').ok, false);
  B18.actions.toggleFavorite('pea_green');
  deep(B18.store.get().favorites, ['ink_green']);
  const B = boot(storage);
  deep(B.store.get().favorites, ['ink_green']);
  eq(B.store.get().scheme, null);
});

test('预约增强：预约编号、房屋情况与手机号校验；修改保留编号与创建时间', () => {
  const r1 = B18.actions.bookAppointment({
    date: '2026-12-29', slot: '上午 9:00–12:00', address: '昆明市五华区演示地址', contact: '王女士',
    note: '', phone: '138 0013 8000', houseType: 'living', area: '60', residents: 'yes', keepFloor: true, deadline: 'friday'
  });
  eq(r1.ok, true);
  ok(/^YY-20261229-\d{4}$/.test(r1.code), '预约编号格式 YY-YYYYMMDD-NNNN');
  let a = B18.store.get().appointment;
  eq(a.code, r1.code);
  eq(a.phone, '138 0013 8000'.replace(/[\s-]/g, ''));
  eq(a.houseType, 'living');
  eq(a.area, 60);
  eq(a.residents, 'yes');
  eq(a.keepFloor, true);
  eq(a.deadline, 'friday');
  const created = a.createdAt;
  ok(created > 0, 'createdAt 写入');

  const badPhone = B18.actions.bookAppointment({ date: '2026-12-30', slot: '下午 14:00–17:00', address: '地址', contact: '李先生', phone: '12345' });
  eq(badPhone.ok, false);
  const badArea = B18.actions.bookAppointment({ date: '2026-12-30', slot: '下午 14:00–17:00', address: '地址', contact: '李先生', area: '0' });
  eq(badArea.ok, false);
  eq(B18.store.get().appointment.date, '2026-12-29');

  const r2 = B18.actions.bookAppointment({ date: '2026-12-30', slot: '下午 14:00–17:00', address: '新地址', contact: '王女士', note: '改期' });
  eq(r2.ok, true);
  a = B18.store.get().appointment;
  eq(a.code, r1.code, '修改保留原预约编号');
  eq(a.createdAt, created, '修改保留创建时间');
  eq(a.date, '2026-12-30');
  ok(a.houseType === '' && a.area === null && a.keepFloor === false, '未提交的选填项按空值处理');
});

test('预约：上门前准备清单勾选、取消预约清空', () => {
  B18.actions.bookAppointment({ date: '2026-12-29', slot: '上午 9:00–12:00', address: '地址', contact: '王女士' });
  eq(B18.actions.toggleApptPrep('floor').ok, true);
  eq(B18.actions.toggleApptPrep('window').ok, true);
  deep(B18.store.get().apptPrep, ['floor', 'window']);
  eq(B18.actions.toggleApptPrep('nope').ok, false);
  B18.actions.toggleApptPrep('floor');
  deep(B18.store.get().apptPrep, ['window']);
  eq(B18.actions.cancelAppointment().ok, true);
  eq(B18.store.get().appointment, null);
  deep(B18.store.get().apptPrep, []);
});

test('现场核查：实测面积 4㎡ × 50 元 → 1,160 元，写入官方改写并保留补充备注', () => {
  eq(confirmOnsiteFlow({ repairQty: '4', repairPrice: '50', note: '窗边受潮，先铲除再修补' }).ok, true);
  let s = B18.store.get();
  eq(B18.quote.totals(s).officialTotal, 1160); // 960 + 4×50
  eq(B18.quote.totals(s).officialPending, 3);
  eq(s.officialEdits.repair.qty, 4);
  eq(s.officialEdits.repair.price, 50);
  eq(s.onsiteNote, '窗边受潮，先铲除再修补');
  ok(s.history.some((e) => e.type === 'onsite_confirmed' && e.text.includes('4㎡ × 50 元 = 200 元')), '确认记录按实测口径');
  eq(s.onsiteNote, '窗边受潮，先铲除再修补');
  eq(s.build.purchase[1].material, '基层修补材料');
  eq(s.build.purchase[1].qty, 4, '施工单采购量跟随现场实测面积');
  eq(s.order.total, 1160);
  // 幂等：再次确认不改数字
  eq(confirmOnsiteFlow({ repairQty: '9', repairPrice: '9' }).ok, true);
  eq(B18.quote.totals(B18.store.get()).officialTotal, 1160);
  // 还原官方样例后回到 3×40 的 1,080 默认口径
  B18.actions.restoreOfficialSample();
  confirmOnsiteFlow();
  s = B18.store.get();
  eq(B18.quote.totals(s).officialTotal, 1080);
  eq(s.officialEdits.repair, undefined);
  eq(s.onsiteNote, '');
});

test('现场核查：实测输入非法时拒绝且不写状态', () => {
  eq(confirmOnsiteFlow({ repairQty: '0', repairPrice: '40' }).ok, false);
  eq(confirmOnsiteFlow({ repairQty: '3', repairPrice: '-1' }).ok, false);
  eq(confirmOnsiteFlow({ repairQty: 'abc', repairPrice: '40' }).ok, false);
  const s = B18.store.get();
  eq(s.onsiteConfirmed, false);
  eq(B18.quote.totals(s).officialTotal, 960);
});

test('v1.4 采购项：待采购 → 已下单 → 已到货 → 已进场，越级与非法数量被拒绝', () => {
  officialReady();
  confirmOnsiteFlow();
  const id = 'mat-paint';
  let v = buildView(B18.store.get());
  eq(purchaseById(v, id).status, 'todo');
  eq(B18.actions.acceptPurchase(id).ok, false, '待采购不能直接验收');
  eq(B18.actions.receivePurchase(id).ok, false, '待采购不能直接登记到货');
  eq(B18.actions.orderPurchase('no-such').ok, false);
  eq(B18.actions.orderPurchase(id).ok, true);
  let p = purchaseById(buildView(B18.store.get()), id);
  eq(p.status, 'ordered'); ok(p.orderedAt > 0); eq(p.arrivedAt, 0); eq(p.arrivedQty, null);
  eq(B18.actions.orderPurchase(id).ok, false, '重复下单被拒绝');
  eq(purchaseById(buildView(B18.store.get()), id).status, 'ordered', '被拒动作不改状态');
  eq(B18.actions.acceptPurchase(id).ok, false, '未到货不能验收');
  for (const bad of [0, -3, 'abc', 33]) eq(B18.actions.receivePurchase(id, bad).ok, false, '非法到货数量被拒绝: ' + bad);
  eq(purchaseById(buildView(B18.store.get()), id).status, 'ordered', '非法数量不改状态');
  eq(B18.actions.receivePurchase(id, 32).ok, true);
  p = purchaseById(buildView(B18.store.get()), id);
  eq(p.status, 'arrived'); eq(p.arrivedQty, 32); eq(p.shortfall, 0); ok(p.arrivedAt > 0);
  eq(B18.actions.receivePurchase(id).ok, false, '到齐后不能再补登记');
  eq(B18.actions.acceptPurchase(id).ok, true);
  p = purchaseById(buildView(B18.store.get()), id);
  eq(p.status, 'accepted'); ok(p.acceptedAt > 0);
  eq(B18.actions.acceptPurchase(id).ok, false, '重复验收被拒绝');
  eq(B18.actions.orderPurchase(id).ok, false, '已进场不能回退到下单');
  eq(purchaseById(buildView(B18.store.get()), 'mat-repair').status, 'todo', '另一条采购项不受影响');
  eq(B18.quote.totals(B18.store.get()).officialTotal, 1080);
  eq(B18.quote.procurement(B18.store.get()).length, 2);
  eq(B18.store.get().history.filter((e) => e.type === 'purchase_ordered').length, 1);
  eq(B18.store.get().history.filter((e) => e.type === 'purchase_arrived').length, 1);
  eq(B18.store.get().history.filter((e) => e.type === 'purchase_accepted').length, 1);
});

test('v1.4 到货短少：标缺料并拒绝验收，补登记到货补足后才能进场', () => {
  officialReady();
  confirmOnsiteFlow();
  const id = 'mat-repair';
  eq(B18.actions.orderPurchase(id).ok, true);
  eq(B18.actions.receivePurchase(id, 2).ok, true);
  let p = purchaseById(buildView(B18.store.get()), id);
  eq(p.status, 'arrived'); eq(p.qty, 3); eq(p.arrivedQty, 2); eq(p.shortfall, 1);
  const rej = B18.actions.acceptPurchase(id);
  eq(rej.ok, false);
  ok(/到货数量不足（缺 1 平方米）/.test(rej.error), '验收提示缺料数量与单位');
  eq(purchaseById(buildView(B18.store.get()), id).status, 'arrived', '被拒后仍为已到货');
  eq(B18.actions.receivePurchase(id).ok, false, '补登记必须填数量');
  eq(B18.actions.receivePurchase(id, 0).ok, false);
  eq(B18.actions.receivePurchase(id, 2).ok, false, '补到数量不能超过还差的 1 平方米');
  eq(purchaseById(buildView(B18.store.get()), id).arrivedQty, 2, '被拒不改到货数量');
  eq(B18.actions.receivePurchase(id, 1).ok, true, '补到 1 平方米');
  p = purchaseById(buildView(B18.store.get()), id);
  eq(p.status, 'arrived'); eq(p.arrivedQty, 3); eq(p.shortfall, 0);
  eq(B18.actions.receivePurchase(id, 1).ok, false, '到齐后不再接受补登记');
  eq(B18.actions.acceptPurchase(id).ok, true);
  eq(purchaseById(buildView(B18.store.get()), id).status, 'accepted');
});

test('v1.4 节点门禁：前序完成 + 本节点采购项全部进场才可开工；完成节点推进进度直到 100% 完工', () => {
  officialReady();
  confirmOnsiteFlow();
  let v = buildView(B18.store.get());
  eq(v.done, 0); eq(v.total, 12); eq(v.pct, 0);
  eq(B18.actions.finishNode('kickoff').ok, false, '未开始不能完成');
  eq(B18.actions.startNode('paint').ok, false, '前序未完成且采购未进场');
  ok(/还不能开始「墙面施工」/.test(B18.actions.startNode('paint').error));
  eq(B18.actions.startNode('final').ok, false, '竣工验收也受前序约束');
  eq(B18.actions.startNode('no-such').ok, false);
  ok(nodeById(v, 'kickoff').ready, '开工交底没有采购项，可以直接开工');
  eq(B18.actions.startNode('kickoff').ok, true);
  eq(B18.actions.startNode('kickoff').ok, false, '施工中不能重复开工');
  v = buildView(B18.store.get());
  eq(nodeById(v, 'kickoff').status, 'doing'); eq(v.pct, 0, '开工不推进进度，完成节点才推进');
  eq(B18.actions.finishNode('kickoff').ok, true);
  eq(B18.actions.finishNode('kickoff').ok, false, '已完成不能重复完成');
  v = buildView(B18.store.get());
  eq(v.done, 1); eq(v.pct, 8, '1 / 12 = 8');
  eq(nodeById(v, 'kickoff').waitingAccept, true, '完成后待客户验收');
  eq(nodeById(v, 'protect').ready, false, 'v1.11：前一道工序完成但客户未验收 → 下一道不能开工');
  deep(nodeById(v, 'protect').reasons, ['等客户确认「开工交底」验收']);
  eq(B18.actions.startNode('protect').ok, false, '客户未验收不能开始下一道工序');
  acceptNode('kickoff');
  v = buildView(B18.store.get());
  eq(nodeById(v, 'kickoff').accepted, true);
  eq(nodeById(v, 'kickoff').waitingAccept, false);
  eq(nodeById(v, 'protect').ready, true, '客户验收后，成品保护（没有采购项）可开工');
  // 依次完成 protect → wood（第 2–7 道），每道完成后由客户验收，到达 paint（第 8 道）
  for (const id of ['protect', 'demolish', 'mep', 'waterproof', 'masonry', 'wood']) {
    eq(B18.actions.startNode(id).ok, true, '开始 ' + id);
    eq(B18.actions.finishNode(id).ok, true, '完成 ' + id);
    acceptNode(id);
  }
  v = buildView(B18.store.get());
  eq(v.done, 7); eq(v.pct, 58, '7 / 12 = 58');
  deep(nodeById(v, 'paint').reasons, ['等 墙面涂料、基层修补材料 进场']);
  eq(nodeById(v, 'paint').ready, false);
  eq(B18.actions.startNode('paint').ok, false, '采购未进场不能开工');
  // 只进场一项仍不能开工
  B18.actions.orderPurchase('mat-paint');
  B18.actions.receivePurchase('mat-paint');
  B18.actions.acceptPurchase('mat-paint');
  v = buildView(B18.store.get());
  eq(nodeById(v, 'paint').ready, false);
  deep(nodeById(v, 'paint').reasons, ['等 基层修补材料 进场']);
  eq(B18.actions.startNode('paint').ok, false);
  B18.actions.orderPurchase('mat-repair');
  B18.actions.receivePurchase('mat-repair');
  B18.actions.acceptPurchase('mat-repair');
  v = buildView(B18.store.get());
  eq(v.accepted, 2); eq(v.purchaseTotal, 2);
  eq(nodeById(v, 'paint').ready, true);
  eq(nodeById(v, 'paint').reasons.length, 0);
  eq(nodeById(v, 'final').ready, false, '前一节点未完成，竣工验收不可开工');
  eq(B18.actions.startNode('paint').ok, true);
  // 勾选施工项：paint 共 7 项，勾 2 项 → 29% → 总进度 (7×100 + 29) / 12 = 61
  eq(B18.actions.toggleWorkItem('paint', 'strip').ok, true);
  eq(B18.actions.toggleWorkItem('paint', 'repair').ok, true);
  v = buildView(B18.store.get());
  eq(nodeById(v, 'paint').pct, 29, '2 / 7 = 29');
  eq(v.pct, 61, '(700 + 29) / 12 = 60.75 → 61');
  eq(B18.actions.finishNode('paint').ok, true);
  v = buildView(B18.store.get());
  eq(v.pct, 67); eq(v.finishedAt, 0);
  eq(nodeById(v, 'cabinet').ready, false, '墙面施工完成后要等客户验收');
  deep(nodeById(v, 'cabinet').reasons, ['等客户确认「墙面施工」验收']);
  acceptNode('paint');
  v = buildView(B18.store.get());
  eq(nodeById(v, 'cabinet').ready, true);
  eq(B18.actions.startNode('final').ok, false, '前序未完成，竣工验收仍受约束');
  for (const id of ['cabinet', 'install', 'clean']) {
    eq(B18.actions.startNode(id).ok, true, '开始 ' + id);
    eq(B18.actions.finishNode(id).ok, true, '完成 ' + id);
    acceptNode(id);
  }
  v = buildView(B18.store.get());
  eq(v.done, 11); eq(v.pct, 92);
  eq(nodeById(v, 'final').ready, true);
  eq(B18.actions.startNode('final').ok, true);
  eq(B18.actions.finishNode('final').ok, true);
  acceptNode('final');
  v = buildView(B18.store.get());
  eq(v.done, 12); eq(v.pct, 100); ok(v.finishedAt > 0);
  eq(v.allNodesAccepted, true);
  ok(B18.store.get().build.finishedAt > 0, '完工时间写入施工单');
  eq(B18.actions.startNode('final').ok, false);
  eq(B18.actions.finishNode('kickoff').ok, false);
  eq(B18.quote.totals(B18.store.get()).officialTotal, 1080, '施工推进不改报价');
});

test('v1.4 施工日志：必须现场确认，去掉首尾空白、≤200 字、最多 20 条', () => {
  eq(B18.actions.addJournal('还没确认现场').ok, false);
  officialReady();
  confirmOnsiteFlow();
  eq(B18.actions.addJournal('   ').ok, false);
  eq(B18.actions.addJournal('墙面基层清理完成').ok, true);
  eq(B18.actions.addJournal('明天开始涂刷').ok, true);
  eq(B18.store.get().journal.length, 2);
  eq(B18.store.get().journal[0].text, '墙面基层清理完成');
  ok(B18.store.get().journal[0].at > 0);
  eq(B18.actions.addJournal('字'.repeat(260)).ok, true);
  eq(B18.store.get().journal[2].text.length, 200);
  for (let i = 0; i < 25; i++) B18.actions.addJournal('日志 ' + i);
  eq(B18.store.get().journal.length, 20, '最多保留 20 条');
  eq(B18.store.get().journal[19].text, '日志 24');
});

test('新增字段的存储清洗：脏数据不污染状态', () => {
  const dirty = {
    version: 2, templateId: 'official', step: 'inquiry',
    consult: { answers: { residents: 'yes', floor: 'explode', deadline: 123 }, at: 'x' },
    learned: [1, 1, 2, 99, 'a', 3.5],
    favorites: ['cream', 'nope', 'cream', 5],
    apptPrep: ['floor', 'floor', 'nope'],
    order: { code: 'BAD', total: 5, at: 1 },
    build: { code: 'SG-1', nodes: [{ id: 'nope' }, null], purchase: [{ id: 'x', qty: -1 }] },
    journal: [{ at: 1, text: 'ok' }, { at: 2, text: '' }, null],
    onsiteNote: ' n '.repeat(300),
    appointment: { date: '2026-12-29', slot: '上午 9:00–12:00', address: '地址', contact: '王女士', phone: '138 0013 8000'.replace(/[\s-]/g, ''), area: 60, keepFloor: true, code: 'YY-20261229-1234', evil: 1 }
  };
  const B = boot(makeStorage({ [key]: JSON.stringify(dirty) }));
  const s = B.store.get();
  deep(s.consult.answers, { residents: 'yes' });
  eq(s.consult.at, 0);
  deep(s.learned, [1, 2]);
  deep(s.favorites, ['cream']);
  deep(s.apptPrep, ['floor']);
  eq(s.version, 5);
  eq(s.order, null, '非法订单号被丢弃');
  eq(s.build, null, '没有合法节点的施工单被丢弃');
  eq(s.procurement, undefined);
  eq(s.journal.length, 1);
  eq(s.journal[0].text, 'ok');
  eq(s.onsiteNote.length, 200);
  eq(s.appointment.phone.length, 11);
  eq(s.appointment.area, 60);
  eq(s.appointment.keepFloor, true);
  eq(s.appointment.code, 'YY-20261229-1234');
  eq(s.appointment.status, 'pending', '旧预约没有确认状态，回落为待确认');
  eq(s.contract, null);
  ok(!('evil' in s.appointment), 'appointment 未知字段被丢弃');
});

test('新增字段随重置清空；切换扩展模板保留咨询 / 收藏 / 已读', () => {
  B18.actions.saveConsult({ residents: 'yes' });
  B18.actions.markLearned(2);
  B18.actions.toggleFavorite('sage');
  B18.actions.bookAppointment({ date: '2026-12-29', slot: '上午 9:00–12:00', address: '地址', contact: '王女士' });
  B18.actions.toggleApptPrep('floor');
  confirmOnsiteFlow();
  B18.actions.addJournal('日志');
  B18.actions.orderPurchase('mat-paint');
  B18.actions.startNode('protect');
  B18.actions.switchTemplate('kitchen');
  let s = B18.store.get();
  eq(s.consult.answers.residents, 'yes');
  deep(s.learned, [2]);
  deep(s.favorites, ['sage']);
  eq(s.appointment, null);
  deep(s.apptPrep, []);
  eq(s.build, null);
  eq(s.order, null);
  eq(s.journal.length, 0);
  eq(s.onsiteNote, '');
  B18.actions.resetDemo();
  s = B18.store.get();
  deep(s.consult.answers, {});
  deep(s.learned, []);
  deep(s.favorites, []);
  eq(s.build, null);
  eq(s.order, null);
  eq(s.journal.length, 0);
  eq(s.onsiteNote, '');
});

/* ================= v1.3：改造范围（整屋 / 局部·整间重做 / 只改一部分）+ 风格 → 配色 ================= */

test('v1.3 目录：6 风格覆盖 14 演示色，官方 2 色只在官方风格；8 条演示参考区间带来源', () => {
  const c = B18.catalog;
  eq(c.STYLES.length, 6);
  eq(c.STYLES[0].id, 'official');
  deep(c.STYLE_BY_ID.official.colors, ['cream', 'grey']);
  ok(c.STYLES.filter((s) => s.id !== 'official').every((s) => s.colors.length >= 3 && s.colors.length <= 5), '演示风格 3–5 色');
  const demo = c.STYLES.filter((s) => s.id !== 'official').reduce((m, s) => m.concat(s.colors), []);
  const demoIds = c.COLORS.filter((x) => !x.official).map((x) => x.id);
  ok(demoIds.every((id) => demo.indexOf(id) >= 0), '14 个演示色都落在至少一个演示风格里');
  ok(demo.indexOf('cream') < 0 && demo.indexOf('grey') < 0, '演示风格不含官方 2 色');
  ok(c.STYLES.every((s) => s.name && s.tagline && s.desc && s.fit), '风格有名称 / 卖点 / 说明 / 适配');
  eq(c.REF_RANGES.length, 8);
  ok(c.REF_RANGES.some((r) => r.id === 'whole_half' && r.value.indexOf('600–800') >= 0), '半包 600–800 元/㎡');
  ok(c.REF_RANGES.some((r) => r.id === 'whole_full' && r.value.indexOf('1000–1500') >= 0), '全包 1000–1500 元/㎡');
  ok(c.REF_RANGES.some((r) => r.id === 'kitchen_bath_redo' && r.value.indexOf('1.2 万–2 万') >= 0), '厨卫局改 1.2–2 万/间');
  ok(c.REF_RANGES.some((r) => r.id === 'mep_redo' && r.value.indexOf('8,000–15,000') >= 0), '水电全改 8000–15000');
  ok(c.REF_RANGE_SOURCE.indexOf('wangshifu-repair') >= 0 && c.REF_RANGE_SOURCE.indexOf('不参与合计') >= 0, '参考区间标注出处与不进合计');
  deep(Object.keys(c.PRICING_LABELS).sort(), ['area', 'item', 'room']);
  c.SCOPES.whole.levels.forEach((lv) => ok(lv.items.every((d) => d.code || c.ITEM_BY_ID[d.itemId]), '整屋 ' + lv.id + ' 项目都在项目库'));
  c.SCOPES.partial.rooms.forEach((r) => {
    ok(r.redo.items.every((d) => d.code || c.ITEM_BY_ID[d.itemId]), r.id + ' 整间重做项目都在项目库');
    ok(r.parts.length >= 5 && r.parts.every((p) => !!c.ITEM_BY_ID[p.id] && p.qty > 0), r.id + ' 只改一部分项目都在项目库且有示例数量');
  });
});

test('v1.6 八屏顺序：咨询 → 范围 → 风格配色 → 暂估 → 预约 → 现场核查 → 合同 → 施工', () => {
  eq(B18.SCREEN_LIST.length, 8);
  deep(B18.SCREEN_LIST.map((x) => x.id), ['knowledge', 'scope', 'design', 'quote', 'appointment', 'onsite', 'contract', 'build']);
  deep(B18.SCREEN_LIST.map((x) => x.step), ['inquiry', 'scope', 'design', 'estimate', 'appointment', 'onsite', 'contract', 'updated']);
  eq(B18.SCREEN_LIST[1].label, '范围');
  eq(B18.SCREEN_LIST[2].label, '风格配色');
  eq(B18.SCREEN_LIST[2].title, '风格与配色');
  deep(B18.STEP_ORDER, ['inquiry', 'scope', 'design', 'estimate', 'appointment', 'onsite', 'contract', 'updated']);
  eq(B18.STEP_LABELS.scope, '已定范围');
  eq(B18.version, '1.12.0');
  eq(B18.SCREEN_LIST[6].label, '合同');
  eq(B18.SCREEN_LIST[6].title, '合同签订');
  eq(B18.SCREEN_LIST[7].label, '施工');
  eq(B18.STEP_LABELS.contract, '已签合同');
  eq(B18.STEP_LABELS.updated, '已进施工');
  eq(B18.DEFAULT_STATE.version, 5);
  eq(B18.DEFAULT_STATE.order, null);
  eq(B18.DEFAULT_STATE.build, null);
  eq(B18.DEFAULT_STATE.contract, null);
  ok(!('progress' in B18.DEFAULT_STATE) && !('procurement' in B18.DEFAULT_STATE), '旧 progress / procurement 字段已移除');
  eq(B18.DEFAULT_STATE.styleId, null);
  eq(B18.DEFAULT_STATE.scope, null);
});

test('v1.3 风格 → 配色：先选风格再选色，官方风格只限官方模板；选色不改价格', () => {
  let s = B18.store.get();
  eq(B18.styleLabel(s), '官方样例');
  eq(B18.scopeLabel(s), '保留木地板的客厅');
  eq(s.styleId, null);
  eq(B18.actions.selectStyle('nope').ok, false);
  ok(B18.actions.selectStyle('cream_wood').ok, '官方模板也能先试演示风格');
  s = B18.store.get();
  eq(s.styleId, 'cream_wood');
  eq(s.step, 'design');
  deep(s.compareColors, ['warm_white', 'oatmeal', 'milk_coffee'], '对比条换成该风格前 3 色');
  eq(B18.styleLabel(s), '奶油原木');
  eq(B18.quote.totals(s).officialTotal, 960, '选风格不改官方暂估');
  eq(B18.quote.totals(s).officialPending, 3);
  eq(s.scheme, null);
  const h = s.history.length;
  ok(B18.actions.selectStyle('cream_wood').ok);
  eq(B18.store.get().history.length, h, '同一风格重复点不写历史');
  ok(B18.actions.selectStyle('official').ok);
  deep(B18.store.get().compareColors, ['cream', 'grey']);
  // 扩展模板不能选官方样例风格
  B18.actions.switchTemplate('kitchen');
  eq(B18.store.get().styleId, null);
  eq(B18.styleLabel(B18.store.get()), '');
  const bad = B18.actions.selectStyle('official');
  eq(bad.ok, false);
  ok(String(bad.error).indexOf('官方') >= 0, '官方风格只在官方模板下可选');
  eq(B18.store.get().styleId, null);
  ok(B18.actions.selectStyle('natural_nordic').ok);
  deep(B18.store.get().compareColors, ['pea_green', 'sage', 'warm_white']);
  eq(B18.styleLabel(B18.store.get()), '自然北欧');
});

test('v1.3 改造范围：整屋全改 轻改 / 标准 / 深度 × 半包 / 全包', () => {
  let r = B18.actions.applyScope({ kind: 'whole', level: 'light', pack: 'half' });
  ok(r.ok);
  eq(r.label, '整屋全改 · 轻改 · 半包');
  let s = B18.store.get();
  eq(s.templateId, 'scope');
  eq(s.step, 'scope');
  eq(s.scope.kind, 'whole');
  eq(s.scope.level, 'light');
  eq(s.scope.pack, 'half');
  eq(s.scope.label, '整屋全改 · 轻改 · 半包');
  eq(s.scope.pricing, 'area');
  deep(s.scope.refs, ['whole_half', 'whole_full']);
  eq(s.customItems.length, 8);
  ok(s.customItems.every((x) => x.price === null && x.origin === 'scope' && /^sc-/.test(x.id)), '单价留空、来源 scope');
  let rows = B18.quote.rows(s);
  eq(rows.length, 8);
  ok(rows.every((x) => x.status === 'pending' && x.amount === null), '全部待核价');
  let t = B18.quote.totals(s);
  eq(t.officialTotal, 0);
  eq(t.total, 0);
  eq(t.pendingCount, 8);
  eq(t.hasPriced, false);
  eq(B18.scopeLabel(s), '整屋全改 · 轻改 · 半包');
  const wall = s.customItems.find((x) => x.itemId === 'wall_paint');
  eq(wall.qty, 65);
  eq(wall.unit, '平方米');
  eq(s.history[s.history.length - 1].type, 'scope_applied');

  ok(B18.actions.applyScope({ kind: 'whole', level: 'standard', pack: 'full' }).ok);
  s = B18.store.get();
  eq(s.scope.label, '整屋全改 · 标准 · 全包');
  eq(s.customItems.length, 10);
  ok(s.customItems.some((x) => x.itemId === 'kitchen_redo' && x.unit === '间' && x.qty === 1), '厨房整间重做 1 间');
  ok(s.customItems.some((x) => x.itemId === 'bath_redo' && x.unit === '间'), '卫生间整间重做 1 间');
  deep(s.scope.refs, ['whole_half', 'whole_full', 'whole_total']);
  eq(B18.quote.totals(s).pendingCount, 10);

  ok(B18.actions.applyScope({ kind: 'whole', level: 'deep', pack: 'half' }).ok);
  s = B18.store.get();
  eq(s.customItems.length, 11);
  ok(s.customItems.some((x) => x.itemId === 'mep_full_redo' && x.qty === 1), '深度含水全改');
  ok(s.scope.refs.indexOf('mep_redo') >= 0);
  eq(B18.quote.totals(s).pendingCount, 11);
  // 再次应用同范围是重新生成，不累加
  ok(B18.actions.applyScope({ kind: 'whole', level: 'deep', pack: 'half' }).ok);
  eq(B18.store.get().customItems.length, 11);
});

test('v1.3 改造范围：局部改 · 整间重做（厨卫按间，卧室 / 客厅按项）', () => {
  ok(B18.actions.applyScope({ kind: 'partial', room: 'kitchen', extent: 'redo' }).ok);
  let s = B18.store.get();
  eq(s.scope.label, '局部改 · 厨房 · 整间重做');
  eq(s.scope.pricing, 'room');
  eq(B18.catalog.PRICING_LABELS[s.scope.pricing], '按间（元/间）');
  deep(s.scope.refs, ['kitchen_bath_redo', 'kitchen_6']);
  eq(s.customItems.length, 1);
  eq(s.customItems[0].itemId, 'kitchen_redo');
  eq(s.customItems[0].unit, '间');
  eq(s.customItems[0].qty, 1);
  eq(s.customItems[0].price, null);
  eq(B18.quote.rows(s)[0].status, 'pending');
  eq(B18.quote.rows(s)[0].amount, null);

  ok(B18.actions.applyScope({ kind: 'partial', room: 'bath', extent: 'redo' }).ok);
  s = B18.store.get();
  eq(s.scope.pricing, 'room');
  eq(s.customItems.length, 1);
  eq(s.customItems[0].itemId, 'bath_redo');

  ok(B18.actions.applyScope({ kind: 'partial', room: 'bedroom', extent: 'redo' }).ok);
  s = B18.store.get();
  eq(s.scope.pricing, 'item');
  eq(s.customItems.length, 6);
  ok(s.customItems.every((x) => x.price === null));
  deep(s.scope.refs, []);

  ok(B18.actions.applyScope({ kind: 'partial', room: 'living', extent: 'redo' }).ok);
  s = B18.store.get();
  eq(s.customItems.length, 7);
  deep(s.scope.refs, ['wall_whole']);
  eq(s.scope.label, '局部改 · 客厅 · 整间重做');
});

test('v1.3 改造范围：局部改 · 只改一部分（至少 1 项、只认该空间的合法项）', () => {
  eq(B18.actions.applyScope({ kind: 'partial', room: 'kitchen', extent: 'part', parts: [] }).ok, false);
  eq(B18.store.get().templateId, 'official', '空勾选不生成');
  eq(B18.actions.applyScope({ kind: 'partial', room: 'kitchen', extent: 'part', parts: ['nope', 'wall_moisture'] }).ok, false, '别的空间的项不算');
  eq(B18.actions.applyScope({ kind: 'partial', room: 'kitchen', extent: 'part' }).ok, false);

  const r = B18.actions.applyScope({ kind: 'partial', room: 'kitchen', extent: 'part', parts: ['wall_paint', 'grout', 'wall_paint', 'bogus'] });
  ok(r.ok);
  let s = B18.store.get();
  eq(s.scope.label, '局部改 · 厨房 · 只改一部分（只刷墙面、只做美缝）');
  eq(s.scope.pricing, 'item');
  deep(s.scope.parts, ['wall_paint', 'grout']);
  deep(s.scope.refs, []);
  eq(s.customItems.length, 2);
  eq(s.customItems[0].name, '墙面涂刷');
  eq(s.customItems[0].qty, 18);
  eq(s.customItems[0].unit, '平方米');
  eq(s.customItems[1].name, '美缝');
  eq(s.customItems[1].qty, 12);
  eq(s.customItems[1].unit, '平方米');
  ok(s.customItems.every((x) => x.price === null && x.origin === 'scope'));
  eq(B18.quote.totals(s).pendingCount, 2);
  eq(B18.quote.totals(s).total, 0);

  ok(B18.actions.applyScope({ kind: 'partial', room: 'living', extent: 'part', parts: ['wall_paint', 'tile_repair', 'grout'] }).ok);
  s = B18.store.get();
  eq(s.scope.label, '局部改 · 客厅 · 只改一部分（只刷墙面、只补瓷砖 等 3 项）');
  eq(s.customItems.length, 3);
  eq(s.customItems.find((x) => x.itemId === 'tile_repair').unit, '处');
  eq(B18.quote.totals(s).pendingCount, 3);
});

test('v1.3 改造范围：非法选择被拒绝且不改状态', () => {
  const before = JSON.stringify(B18.store.get());
  eq(B18.actions.applyScope().ok, false);
  eq(B18.actions.applyScope({ kind: 'whatever' }).ok, false);
  eq(B18.actions.applyScope({ kind: 'whole', level: 'nope', pack: 'half' }).ok, false);
  eq(B18.actions.applyScope({ kind: 'whole', level: 'light', pack: 'nope' }).ok, false);
  eq(B18.actions.applyScope({ kind: 'partial', room: 'garage', extent: 'redo' }).ok, false);
  eq(B18.actions.applyScope({ kind: 'partial', room: 'kitchen', extent: 'half' }).ok, false);
  eq(JSON.stringify(B18.store.get()), before, '失败不改状态');
  eq(B18.store.get().templateId, 'official');
});

test('v1.3 改造范围：切范围清空流程与官方改写；官方入口回到 960 并仍可 1,080', () => {
  officialReady();
  confirmOnsiteFlow();
  eq(B18.quote.totals(B18.store.get()).officialTotal, 1080);
  ok(B18.actions.selectStyle('official').ok);
  ok(B18.actions.applyScope({ kind: 'whole', level: 'light', pack: 'half' }).ok);
  let s = B18.store.get();
  eq(s.appointment, null);
  deep(s.apptPrep, []);
  eq(s.onsiteConfirmed, false);
  eq(s.build, null);
  eq(s.order, null);
  deep(s.journal, []);
  deep(s.officialEdits, {});
  eq(s.styleId, null, '官方风格不带到范围清单');
  eq(s.step, 'scope');
  eq(B18.quote.totals(s).officialTotal, 0);
  eq(B18.quote.totals(s).total, 0);

  // 选回官方样例（隐藏的 scope 模板 → official）
  ok(B18.actions.applyScope({ kind: 'official' }).ok);
  s = B18.store.get();
  eq(s.templateId, 'official');
  eq(s.scope, null);
  eq(s.styleId, null);
  eq(s.customItems.length, 0);
  eq(B18.quote.totals(s).officialTotal, 960);
  // 官方 960 → 1,080 回归（先选官方风格再选米白）
  B18.actions.resetDemo();
  ok(B18.actions.selectStyle('official').ok);
  officialReady();
  eq(B18.quote.totals(B18.store.get()).officialTotal, 960);
  eq(confirmOnsiteFlow().ok, true);
  eq(B18.quote.totals(B18.store.get()).officialTotal, 1080);
  eq(B18.quote.totals(B18.store.get()).officialPending, 3);
});

test('v1.3 切模板清空范围与风格；恢复官方样例一并清空', () => {
  B18.actions.switchTemplate('kitchen');
  ok(B18.actions.selectStyle('modern_min').ok);
  ok(B18.actions.applyScope({ kind: 'partial', room: 'bath', extent: 'part', parts: ['grout', 'tile_repair'] }).ok);
  let s = B18.store.get();
  eq(s.styleId, 'modern_min', '演示风格在换范围时保留');
  eq(s.templateId, 'scope');
  B18.actions.switchTemplate('kitchen');
  s = B18.store.get();
  eq(s.templateId, 'kitchen');
  eq(s.scope, null);
  eq(s.styleId, null);
  ok(B18.actions.selectStyle('midcentury').ok);
  B18.actions.restoreOfficialSample();
  s = B18.store.get();
  eq(s.templateId, 'official');
  eq(s.scope, null);
  eq(s.styleId, null);
  eq(B18.quote.totals(s).officialTotal, 960);
});

test('v1.3 范围清单 → 选风格 → 主色 → 暂估：未填价合计仍为待核价', () => {
  ok(B18.actions.applyScope({ kind: 'whole', level: 'standard', pack: 'half' }).ok);
  ok(B18.actions.selectStyle('quiet_gray').ok);
  let s = B18.store.get();
  eq(s.step, 'design');
  deep(s.compareColors, ['graphite', 'gray_blue', 'oatmeal']);
  ok(B18.actions.selectScheme('graphite').ok);
  s = B18.store.get();
  eq(s.scheme, 'graphite');
  eq(s.step, 'design');
  ok(B18.actions.generateEstimate().ok);
  s = B18.store.get();
  eq(s.step, 'estimate');
  const t = B18.quote.totals(s);
  eq(t.officialTotal, 0);
  eq(t.total, 0);
  eq(t.hasPriced, false);
  eq(t.pendingCount, 10);
  ok(B18.quote.rows(s).every((r) => r.status === 'pending'));
  eq(B18.styleLabel(s), '静奢灰调');
  eq(B18.scopeLabel(s), '整屋全改 · 标准 · 半包');
});

test('v1.3 存储清洗：scope / styleId 白名单；scope 与模板不成对退回官方', () => {
  const scopeState = (extra) => Object.assign({
    version: 2, templateId: 'scope', step: 'scope', scheme: null, compareColors: ['cream', 'grey'], favorites: [],
    scope: { kind: 'whole', level: 'standard', pack: 'full', label: '<img onerror=1>', pricing: 'room', refs: ['whole_total', 'nope', 3, 'whole_total'], at: 5 },
    styleId: 'nope', customItems: [], history: [], updatedAt: 1
  }, extra || {});
  let B = boot(makeStorage({ [key]: JSON.stringify(scopeState()) }));
  let s = B.store.get();
  eq(s.templateId, 'scope');
  eq(s.scope.label, '整屋全改 · 标准 · 全包');
  eq(s.scope.pricing, 'area');
  deep(s.scope.refs, ['whole_half', 'whole_full', 'whole_total'], 'refs 由当前枚举重算，不吃外部列表');
  eq(s.scope.at, 5);
  eq(s.styleId, null);

  // 合法 styleId 保留
  B = boot(makeStorage({ [key]: JSON.stringify(scopeState({ styleId: 'cream_wood' })) }));
  eq(B.store.get().styleId, 'cream_wood');

  // scope 合法但 templateId 不是 scope → scope 清空
  B = boot(makeStorage({ [key]: JSON.stringify(scopeState({ templateId: 'official' })) }));
  eq(B.store.get().scope, null);
  eq(B.store.get().templateId, 'official');

  // templateId=scope 但 scope 非法 → 退回官方
  B = boot(makeStorage({ [key]: JSON.stringify(scopeState({ scope: { kind: 'partial', room: 'kitchen', extent: 'part', parts: ['nope'] } })) }));
  eq(B.store.get().templateId, 'official');
  eq(B.store.get().scope, null);
  B = boot(makeStorage({ [key]: JSON.stringify(scopeState({ scope: { kind: 'whole', level: 'deep', pack: 'nope' } })) }));
  eq(B.store.get().templateId, 'official');
  B = boot(makeStorage({ [key]: JSON.stringify(scopeState({ scope: { kind: 'partial', room: 'garage', extent: 'redo' } })) }));
  eq(B.store.get().templateId, 'official');
  B = boot(makeStorage({ [key]: JSON.stringify(scopeState({ scope: null })) }));
  eq(B.store.get().templateId, 'official');

  // 只改一部分：只保留该空间的合法枚举并去重
  B = boot(makeStorage({ [key]: JSON.stringify(scopeState({ scope: { kind: 'partial', room: 'kitchen', extent: 'part', parts: ['grout', 'grout', 'nope', 'wall_paint'] } })) }));
  s = B.store.get();
  eq(s.templateId, 'scope');
  deep(s.scope.parts, ['grout', 'wall_paint']);
  eq(s.scope.label, '局部改 · 厨房 · 只改一部分（只做美缝、只刷墙面）');
  eq(s.scope.pricing, 'item');
  deep(s.scope.refs, []);
});

/* ================= v1.4：客户下单 → 现场确认施工单 → 采购项进场 → 节点 → 进度 → 完工 ================= */

test('v1.4 下单：冻结单号与金额，幂等；下单本身不生成施工单', () => {
  eq(B18.actions.placeOrder().ok, true, '选配色前也能下单（金额按当前合计 960 冻结）');
  const first = B18.store.get().order;
  ok(/^DD-\d{8}-\d{4}$/.test(first.code));
  eq(first.total, 960);
  ok(first.at > 0);
  eq(B18.store.get().build, null, '下单还不是施工单，现场确认才生成');
  ok(B18.store.get().history.some((e) => e.type === 'order_placed'));
  // 下单后改价：订单金额冻结，暂估合计更新
  eq(B18.actions.updateItem('paint', { qty: 40 }).ok, true);
  eq(B18.quote.totals(B18.store.get()).total, 1200);
  eq(B18.store.get().order.total, 960, '已下单金额不随报价行后续编辑变动');
  // 幂等
  const again = B18.actions.placeOrder();
  eq(again.ok, true);
  eq(again.code, first.code);
  eq(B18.store.get().order.code, first.code);
  eq(B18.store.get().order.total, 960);
  eq(B18.store.get().history.filter((e) => e.type === 'order_placed').length, 1);
  // 现场确认：订单已在，不改单号；施工单按确认时的报价行生成（采购量 40 平方米）
  eq(confirmOnsiteFlow().ok, true);
  let s = B18.store.get();
  eq(s.order.code, first.code);
  eq(s.order.total, 960);
  eq(s.build.orderCode, first.code);
  eq(s.build.purchase[0].qty, 40);
  eq(s.build.purchase[0].status, 'todo');
  // 没有下单直接现场确认：自动补一张 DD 单，金额为确认后的合计
  B18.actions.resetDemo();
  officialReady();
  eq(confirmOnsiteFlow().ok, true);
  s = B18.store.get();
  ok(/^DD-\d{8}-\d{4}$/.test(s.order.code));
  eq(s.order.total, 1080);
  eq(s.build.orderCode, s.order.code);
});

test('v1.6 标准工序目录：任何施工单固定 12 道工序（含工期与施工项）', () => {
  const order = B18.catalog.BUILD_NODE_ORDER;
  deep(order, ['kickoff', 'protect', 'demolish', 'mep', 'waterproof', 'masonry', 'wood', 'paint', 'cabinet', 'install', 'clean', 'final']);
  deep(B18.quote.build.nodesFor([]).map((n) => n.id), order.slice(), '没有采购项也返回全部 12 道工序');
  deep(B18.quote.build.nodesFor([{ nodeId: 'install' }, { nodeId: 'paint' }, { nodeId: 'masonry' }]).map((n) => n.id), order.slice());
  eq(B18.quote.build.view(B18.store.get()), null, '没有施工单时视图为空');
  ok(/^SG-\d{8}-\d{4}$/.test(B18.quote.build.newCode('SG', new Date(2026, 11, 28).getTime()).replace(/\d{4}$/, '1234')));
  const catalog = B18.catalog;
  ok(catalog.BUILD_NODE_ORDER.every((id) => catalog.BUILD_NODES[id] && catalog.BUILD_NODES[id].name), '每个节点都有名称');
  deep(catalog.BUILD_NODE_ORDER.map((id) => catalog.BUILD_NODES[id].days), [1, 1, 2, 4, 3, 3, 3, 3, 2, 2, 1, 1]);
  eq(catalog.BUILD_NODE_ORDER.reduce((n, id) => n + catalog.BUILD_NODES[id].days, 0), 26, '标准工期合计 26 天');
  ok(catalog.BUILD_NODE_ORDER.every((id) => catalog.BUILD_NODES[id].items.length >= 4), '每道工序至少 4 个施工项');
  eq(catalog.BUILD_NODE_ORDER.reduce((n, id) => n + catalog.BUILD_NODES[id].items.length, 0), 55, '施工项合计 55 个');
  ok(catalog.BUILD_NODE_ORDER.every((id) => catalog.BUILD_NODES[id].items.every((it) => it.id && it.name)), '每个施工项都有 id 与名称');
  ok(catalog.LIBRARY.every((it) => typeof it.node === 'string'), '项目库每项都挂了节点');
  eq(catalog.nodeOfItem('wall_paint'), 'paint');
  eq(catalog.nodeOfItem('kitchen_redo'), 'demolish');
  eq(catalog.nodeOfItem('mep_full_redo'), 'mep');
  eq(catalog.nodeOfItem('grout'), 'masonry');
  eq(catalog.nodeOfItem('nope'), '');
});

test('v1.4 扩展范围：只有已定价行生成采购项；施工单固定 12 道标准工序', () => {
  const ORDER = B18.catalog.BUILD_NODE_ORDER;
  // 整屋全改 · 标准 · 半包：只给部分项定价 → 采购项只来自已定价行，工序仍是完整的 12 道
  ok(B18.actions.applyScope({ kind: 'whole', level: 'standard', pack: 'half' }).ok);
  let s = B18.store.get();
  const wall = s.customItems.find((x) => x.itemId === 'wall_paint');
  const floor = s.customItems.find((x) => x.itemId === 'floor_protection');
  eq(B18.actions.updateCustomItem(wall.id, { price: 50 }).ok, true);
  eq(B18.actions.updateCustomItem(floor.id, { price: 20 }).ok, true);
  eq(confirmOnsiteFlow().ok, true);
  s = B18.store.get();
  deep(s.build.nodes.map((n) => n.id), ORDER);
  deep(s.build.purchase.map((p) => p.nodeId), ['paint', 'protect']);
  ok(s.build.purchase.every((p) => p.status === 'todo'));
  eq(s.order.total, 65 * 50 + 50 * 20, '订单金额 = 已定价项合计');
  // 全部定价：采购项归到 成品保护 / 主体拆改 / 泥瓦铺贴 / 墙面施工 / 主材安装；工序仍是 12 道
  B18.actions.resetDemo();
  ok(B18.actions.applyScope({ kind: 'whole', level: 'standard', pack: 'half' }).ok);
  s = B18.store.get();
  for (const it of s.customItems) eq(B18.actions.updateCustomItem(it.id, { price: 10 }).ok, true);
  eq(confirmOnsiteFlow().ok, true);
  s = B18.store.get();
  deep(s.build.nodes.map((n) => n.id), ORDER);
  eq(s.build.purchase.length, 10);
  eq(B18.quote.build.view(s).total, 12);
  eq(B18.quote.build.view(s).pct, 0);
  const pricedNodes = s.build.purchase.map((p) => p.nodeId);
  ok(['protect', 'demolish', 'masonry', 'paint', 'install'].every((id) => pricedNodes.indexOf(id) >= 0), '采购项归到对应工序');
  // 深度：水电全改进「水电改造」节点
  B18.actions.resetDemo();
  ok(B18.actions.applyScope({ kind: 'whole', level: 'deep', pack: 'half' }).ok);
  s = B18.store.get();
  for (const it of s.customItems) eq(B18.actions.updateCustomItem(it.id, { price: 10 }).ok, true);
  eq(confirmOnsiteFlow().ok, true);
  s = B18.store.get();
  deep(s.build.nodes.map((n) => n.id), ORDER);
  ok(s.build.purchase.some((p) => p.material && p.nodeId === 'mep' && p.qty === 1), '水电全改 1 项进水电改造节点');
  // 只改一部分：厨房只刷墙面 + 美缝 → 采购项归 paint / masonry
  B18.actions.resetDemo();
  ok(B18.actions.applyScope({ kind: 'partial', room: 'kitchen', extent: 'part', parts: ['wall_paint', 'grout'] }).ok);
  s = B18.store.get();
  for (const it of s.customItems) eq(B18.actions.updateCustomItem(it.id, { price: 10 }).ok, true);
  eq(confirmOnsiteFlow().ok, true);
  s = B18.store.get();
  deep(s.build.nodes.map((n) => n.id), ORDER);
  deep(s.build.purchase.map((p) => p.nodeId), ['paint', 'masonry']);
  eq(s.build.purchase[0].qty, 18);
  eq(s.build.purchase[1].qty, 12);
  eq(B18.quote.build.view(s).pct, 0);
});

test('v1.4 存储清洗：订单与施工单按白名单重建，未知节点 / 状态 / 字段丢弃，未完工补齐 12 工序', () => {
  const ORDER = B18.catalog.BUILD_NODE_ORDER;
  const dirty = {
    version: 3, templateId: 'official', step: 'updated', scheme: 'cream', onsiteConfirmed: true,
    order: { code: 'DD-20261228-0001', at: 10, total: '1080.005', evil: 'x' },
    build: {
      code: 'SG-20261228-0002', at: 11, orderCode: 'DD-20261228-0001', finishedAt: 'x', evil: 1,
      nodes: [
        { id: 'protect', name: '<script>alert(1)</script>', status: 'done', startedAt: 1, doneAt: 2, evil: 1 },
        { id: 'protect', name: '重复', status: 'todo' },
        { id: 'nope', name: '未知节点', status: 'doing' },
        { id: 'paint', name: '外墙', status: 'hacking', startedAt: 'x', doneAt: null },
        null
      ],
      purchase: [
        { id: 'mat-paint', rowId: 'paint', material: '墙面涂料', qty: '32', unit: '平方米', nodeId: 'paint', source: '墙面涂刷', status: 'accepted', orderedAt: 1, arrivedAt: 2, acceptedAt: 3, arrivedQty: '30', evil: 1 },
        { id: 'mat-bad-qty', material: '负数', qty: -1, unit: '项', nodeId: 'paint', status: 'todo' },
        { id: 'mat-bad-node', material: '未知节点', qty: 1, unit: '项', nodeId: 'nope', status: 'todo' },
        { id: 'mat-paint', material: '重复 id', qty: 1, unit: '项', nodeId: 'paint', status: 'todo' },
        { id: 'mat-bad-status', material: '未知状态', qty: 2, unit: '桶', nodeId: 'paint', status: 'shipped', arrivedQty: 'abc' }
      ]
    },
    customItems: [], officialEdits: {}, history: []
  };
  const B = boot(makeStorage({ [key]: JSON.stringify(dirty) }));
  const s = B.store.get();
  eq(s.order.code, 'DD-20261228-0001');
  eq(s.order.total, 1080.01, '金额保留两位小数');
  ok(!('evil' in s.order), '订单未知字段丢弃');
  eq(s.build.code, 'SG-20261228-0002');
  eq(s.build.orderCode, 'DD-20261228-0001');
  eq(s.build.finishedAt, 0);
  ok(!('evil' in s.build));
  deep(s.build.nodes.map((n) => n.id), ORDER, '未完工的旧单保留已有节点，按标准顺序补齐 12 道工序（未知 / 重复丢弃）');
  const pn = s.build.nodes.find((n) => n.id === 'protect');
  const pt = s.build.nodes.find((n) => n.id === 'paint');
  const ko = s.build.nodes.find((n) => n.id === 'kickoff');
  eq(pn.name, '成品保护', '节点名称按目录重算，不信任外部字符串');
  eq(pn.status, 'done');
  eq(pt.name, '墙面施工');
  eq(pt.status, 'todo', '非法状态回落为 todo');
  eq(ko.status, 'todo', '补齐的工序初始 todo');
  eq(ko.name, '开工交底');
  ok(!('evil' in pn));
  deep(s.build.purchase.map((p) => p.id), ['mat-paint', 'mat-bad-status'], '无效数量 / 未知节点 / 重复 id 的采购项丢弃');
  eq(s.build.purchase[0].qty, 32);
  eq(s.build.purchase[0].status, 'accepted');
  eq(s.build.purchase[0].arrivedQty, 30);
  ok(!('evil' in s.build.purchase[0]), '采购项未知字段丢弃');
  eq(s.build.purchase[1].status, 'todo');
  eq(s.build.purchase[1].arrivedQty, null, '非法到货数量清零');
  const v = B.quote.build.view(s);
  eq(v.pct, 8, '1 / 12 节点完成 = 8%');
  eq(v.accepted, 1);
  eq(v.total, 12);
  eq(v.purchaseTotal, 2);
  // 非法订单 / 施工单整体回退为 null
  const B2 = boot(makeStorage({ [key]: JSON.stringify({ version: 3, order: { code: 'DD-1', total: 1 }, build: { code: '', nodes: [] } }) }));
  eq(B2.store.get().order, null);
  eq(B2.store.get().build, null);

  // v2 → v3：已有合法订单时沿用单号；旧 progress / procurement 丢弃并按新规则补施工单
  const seed = {
    version: 2, templateId: 'official', step: 'updated', scheme: 'cream', onsiteConfirmed: true,
    order: { code: 'DD-20261227-0042', at: 5, total: 1080 },
    progress: [{ phase: '已核查', at: 1, note: '旧记录' }],
    procurement: { 'paint-material': { bought: true, at: 5 } },
    history: [], updatedAt: 9
  };
  const B3 = boot(makeStorage({ [key]: JSON.stringify(seed) }));
  const s3 = B3.store.get();
  eq(s3.version, 5);
  eq(s3.order.code, 'DD-20261227-0042');
  eq(s3.order.total, 1080);
  eq(s3.build.orderCode, 'DD-20261227-0042');
  deep(s3.build.nodes.map((n) => n.id), ORDER);
  eq(s3.build.purchase.length, 2);
  eq(s3.progress, undefined);
  eq(s3.procurement, undefined);
  // v2 但未现场确认：不生成订单与施工单
  const B4 = boot(makeStorage({ [key]: JSON.stringify({ version: 2, onsiteConfirmed: false, scheme: 'cream', progress: [] }) }));
  eq(B4.store.get().order, null);
  eq(B4.store.get().build, null);
});

/* ================= v1.5：全屏上一步 / 多步回退 + 现场核查扩展 + 施工进度扩展 ================= */

test('v1.6 版本与默认状态：version=5，新增 contract；12 道标准工序目录', () => {
  eq(B18.version, '1.12.0');
  eq(B18.DEFAULT_STATE.version, 5);
  const s = B18.store.get();
  eq(s.version, 5);
  eq(s.contract, null);
  deep(s.onsiteInfo, { date: '', weather: '', people: '', startDate: '' });
  deep(s.onsiteChecks, {});
  deep(s.onsiteMeasures, []);
  deep(s.onsiteIssues, []);
  deep(s.onsiteSign, { owner: '', inspector: '', agreed: false, ownerAt: 0, inspectorAt: 0 });
  eq(B18.catalog.ONSITE_CHECKS.length, 8);
  eq(B18.catalog.ONSITE_CHECKS.filter((c) => c.officialOnly).length, 4);
  deep(B18.catalog.ONSITE_CHECKS.map((c) => c.id), ['paint', 'repair', 'edge', 'floor', 'door', 'window', 'plumbing', 'electric']);
  eq(B18.catalog.ONSITE_CHECK_STATUS.length, 4);
  eq(B18.catalog.ONSITE_WEATHER.length, 6);
  eq(B18.catalog.REPORT_WEATHER.length, 5);
  eq(B18.catalog.ISSUE_LEVELS.length, 3);
  deep(B18.catalog.BUILD_NODE_ORDER.map((id) => B18.catalog.BUILD_NODES[id].days), [1, 1, 2, 4, 3, 3, 3, 3, 2, 2, 1, 1]);
  eq(B18.catalog.BUILD_NODE_ORDER.reduce((n, id) => n + B18.catalog.BUILD_NODES[id].items.length, 0), 55);
});

test('v1.5 回退：空栈报错、操作后深度增加、撤销还原状态', () => {
  eq(B18.store.undoInfo().depth, 0);
  eq(B18.store.undoInfo().label, '');
  const none = B18.actions.undo();
  eq(none.ok, false);
  ok(/没有可回退/.test(none.error));
  eq(B18.actions.selectScheme('cream').ok, true);
  eq(B18.store.undoInfo().depth, 1);
  ok(B18.store.undoInfo().label.length > 0);
  const r = B18.actions.undo();
  eq(r.ok, true);
  eq(r.remaining, 0);
  eq(B18.store.get().scheme, null);
  eq(B18.store.get().step, 'inquiry');
  eq(B18.store.undoInfo().depth, 0);
  eq(B18.actions.undo().ok, false);
});

test('v1.5 回退：同键 8 秒内合并为一步，不同键分开', () => {
  B18.actions.setOnsiteInfo({ people: '甲' });
  eq(B18.store.undoInfo().depth, 1);
  B18.actions.setOnsiteInfo({ people: '乙' });
  B18.actions.setOnsiteInfo({ people: '丙' });
  eq(B18.store.undoInfo().depth, 1, '同一字段连续修改合并为一步');
  eq(B18.store.undoInfo().label, '现场信息：在场人员');
  B18.actions.setOnsiteInfo({ weather: 'sunny' });
  eq(B18.store.undoInfo().depth, 2, '不同字段另起一步');
  B18.actions.setOnsiteCheck('paint', { status: 'ok' });
  B18.actions.setOnsiteCheck('paint', { note: '起皮' });
  eq(B18.store.undoInfo().depth, 3, '同一核查项连续修改合并为一步');
  eq(B18.store.undoInfo().label, '核查结论：墙面涂刷 → 正常', '合并时沿用该步第一次的标签');
  B18.actions.undo();
  eq(B18.store.get().onsiteChecks.paint, undefined, '一次撤销回到该核查项修改前');
  B18.actions.undo();
  eq(B18.store.get().onsiteInfo.weather, '');
  eq(B18.store.get().onsiteInfo.people, '丙');
  B18.actions.undo();
  eq(B18.store.get().onsiteInfo.people, '', '一次撤销回到首次修改前');
  eq(B18.store.undoInfo().depth, 0);
});

test('v1.5 回退：最多保留 20 步', () => {
  for (let i = 0; i < 25; i++) {
    if (i % 2 === 0) eq(B18.actions.setOnsiteInfo({ people: 'p' + i }).ok, true);
    else eq(B18.actions.setOnsiteInfo({ weather: ['sunny', 'cloudy', 'rain'][i % 3] }).ok, true);
  }
  eq(B18.store.undoInfo().depth, 20, '超过 20 步时丢弃最早的快照');
  let n = 0;
  while (B18.actions.undo().ok) n++;
  eq(n, 20);
  eq(B18.store.undoInfo().depth, 0);
  eq(B18.actions.undo().ok, false);
});

test('v1.5 回退：刷新（重新启动）后回退栈保留；reset 清空', () => {
  const st = makeStorage();
  const A = boot(st);
  A.actions.selectScheme('cream');
  eq(A.store.undoInfo().depth, 1);
  ok(st.getItem(key + '.undo') != null, '回退栈写入独立存储键');
  const B = boot(st);
  eq(B.store.get().scheme, 'cream');
  eq(B.store.undoInfo().depth, 1);
  eq(B.actions.undo().ok, true);
  eq(B.store.get().scheme, null);
  eq(B.store.undoInfo().depth, 0);
  eq(st.getItem(key + '.undo'), null, '栈空后移除存储键');
  const st2 = makeStorage();
  const C = boot(st2);
  C.actions.selectScheme('grey');
  eq(C.store.undoInfo().depth, 1);
  C.actions.resetDemo();
  eq(C.store.undoInfo().depth, 0);
  eq(st2.getItem(key + '.undo'), null);
  eq(C.store.get().scheme, null);
});

test('v1.5 回退：现场确认、应用范围、切换方案都能整步回退', () => {
  officialReady();
  eq(confirmOnsiteFlow().ok, true);
  let s = B18.store.get();
  eq(s.onsiteConfirmed, true);
  ok(s.build);
  ok(s.order);
  eq(s.step, 'onsite');
  let r = B18.actions.undo();
  eq(r.ok, true);
  s = B18.store.get();
  eq(s.onsiteConfirmed, false);
  eq(s.build, null);
  eq(s.order, null);
  eq(s.step, 'appointment', 'step 随快照一起回退');
  eq(confirmOnsiteFlow().ok, true, '回退后可重新现场确认');
  ok(B18.store.get().build);

  B18.actions.resetDemo();
  ok(B18.actions.applyScope({ kind: 'whole', level: 'standard', pack: 'half' }).ok);
  s = B18.store.get();
  ok(s.scope && s.customItems.length > 0);
  r = B18.actions.undo();
  eq(r.ok, true);
  s = B18.store.get();
  eq(s.scope, null);
  eq(s.customItems.length, 0);
  eq(s.templateId, 'official');

  B18.actions.selectScheme('cream');
  const tpl = B18.catalog.TEMPLATES.find((t) => !t.isOfficial && !t.hidden).id;
  eq(B18.actions.switchTemplate(tpl).ok, true);
  s = B18.store.get();
  eq(s.templateId, tpl);
  eq(s.step, 'design');
  r = B18.actions.undo();
  eq(r.ok, true);
  s = B18.store.get();
  eq(s.templateId, 'official');
  eq(s.scheme, 'cream');
});

test('v1.5 现场核查：现场信息 / 核查表 / 实测 / 待整改 / 双方确认 校验', () => {
  eq(B18.actions.setOnsiteInfo({ date: '2026-12-28', weather: 'sunny', people: '  王女士  ', startDate: '2027-01-04' }).ok, true);
  let s = B18.store.get();
  deep(s.onsiteInfo, { date: '2026-12-28', weather: 'sunny', people: '王女士', startDate: '2027-01-04' });
  eq(B18.actions.setOnsiteInfo({ date: '2026-02-30' }).ok, false, '非法日期被拒绝');
  eq(B18.actions.setOnsiteInfo({ startDate: '2027-13-01' }).ok, false);
  eq(B18.actions.setOnsiteInfo({ weather: 'hail' }).ok, false);
  eq(B18.store.get().onsiteInfo.date, '2026-12-28', '被拒绝的输入不写状态');
  eq(B18.actions.setOnsiteInfo({ people: 'x'.repeat(60) }).ok, true);
  eq(B18.store.get().onsiteInfo.people.length, 40, '在场人员截断 40 字');

  eq(B18.actions.setOnsiteCheck('paint', { status: 'ok', note: ' 墙面干燥 ' }).ok, true);
  eq(B18.actions.setOnsiteCheck('door', { status: 'fix' }).ok, true);
  s = B18.store.get();
  deep(s.onsiteChecks.paint, { status: 'ok', note: '墙面干燥' });
  deep(s.onsiteChecks.door, { status: 'fix', note: '' });
  eq(B18.actions.setOnsiteCheck('nope', { status: 'ok' }).ok, false);
  eq(B18.actions.setOnsiteCheck('paint', { status: 'bad' }).ok, false);
  eq(B18.actions.setOnsiteCheck('paint', { status: '', note: '' }).ok, true);
  eq(B18.store.get().onsiteChecks.paint, undefined, '结论与备注都清空后移除该核查项');

  eq(B18.actions.addSiteMeasure({ name: ' 墙面 ', qty: '32.456', unit: '平方米', note: ' 距地 1.2m ' }).ok, true);
  eq(B18.actions.addSiteMeasure({ name: '门洞', qty: 2, unit: '光年' }).ok, true);
  s = B18.store.get();
  eq(s.onsiteMeasures.length, 2);
  eq(s.onsiteMeasures[0].name, '墙面');
  eq(s.onsiteMeasures[0].qty, 32.46);
  eq(s.onsiteMeasures[0].note, '距地 1.2m');
  eq(s.onsiteMeasures[1].unit, '项', '未知单位回落为「项」');
  ok(/^om-/.test(s.onsiteMeasures[0].id));
  eq(B18.actions.addSiteMeasure({ name: '', qty: 1 }).ok, false);
  eq(B18.actions.addSiteMeasure({ name: 'x', qty: 0 }).ok, false);
  eq(B18.actions.addSiteMeasure({ name: 'x', qty: 'abc' }).ok, false);
  eq(B18.actions.removeSiteMeasure(s.onsiteMeasures[0].id).ok, true);
  eq(B18.store.get().onsiteMeasures.length, 1);
  eq(B18.actions.removeSiteMeasure('nope').ok, false);

  eq(B18.actions.addSiteIssue({ title: ' 窗边起皮 ', place: '客厅', level: 'urgent', note: '铲到基层' }).ok, true);
  eq(B18.actions.addSiteIssue({ title: '地漏返味', level: 'weird' }).ok, true);
  s = B18.store.get();
  eq(s.onsiteIssues.length, 2);
  eq(s.onsiteIssues[0].title, '窗边起皮');
  eq(s.onsiteIssues[0].level, 'urgent');
  eq(s.onsiteIssues[0].status, 'open');
  eq(s.onsiteIssues[1].level, 'normal', '未知等级回落为一般');
  eq(B18.actions.addSiteIssue({ title: '' }).ok, false);
  const iid = s.onsiteIssues[0].id;
  eq(B18.actions.setSiteIssueStatus(iid, 'fixed').ok, true);
  ok(B18.store.get().onsiteIssues[0].fixedAt > 0);
  eq(B18.actions.setSiteIssueStatus(iid, 'done').ok, false);
  eq(B18.actions.setSiteIssueStatus(iid, 'open').ok, true);
  eq(B18.store.get().onsiteIssues[0].fixedAt, 0);
  eq(B18.actions.setSiteIssueStatus('nope', 'fixed').ok, false);
  eq(B18.actions.removeSiteIssue(iid).ok, true);
  eq(B18.store.get().onsiteIssues.length, 1);

  // v1.9：未出具核查单时不能签字（先出具 → 再双方确认）
  eq(B18.actions.setOnsiteSign({ owner: ' 王女士 ' }).ok, false, '未出具核查单不能签字');
  fillOnsiteChecks();
  eq(B18.actions.issueOnsiteReport().ok, true, '填全核查表后由工程管家出具核查单');
  eq(B18.actions.setOnsiteSign({ owner: ' 王女士 ', inspector: '李工', agreed: 'yes' }).ok, true);
  s = B18.store.get();
  eq(s.onsiteSign.owner, '王女士');
  eq(s.onsiteSign.inspector, '李工');
  eq(s.onsiteSign.agreed, false, 'agreed 只认布尔 true');
  ok(s.onsiteSign.ownerAt > 0 && s.onsiteSign.inspectorAt > 0, '签字时间写入');
  eq(B18.actions.setOnsiteSign({ agreed: true }).ok, true);
  eq(B18.store.get().onsiteSign.agreed, true);
});

test('v1.5 现场核查：实测 ≤12 条、待整改 ≤10 条', () => {
  for (let i = 0; i < 12; i++) eq(B18.actions.addSiteMeasure({ name: '项' + i, qty: 1, unit: '项' }).ok, true);
  const over = B18.actions.addSiteMeasure({ name: '多一条', qty: 1, unit: '项' });
  eq(over.ok, false);
  ok(/12/.test(over.error));
  eq(B18.store.get().onsiteMeasures.length, 12);
  for (let i = 0; i < 10; i++) eq(B18.actions.addSiteIssue({ title: '问题' + i }).ok, true);
  const over2 = B18.actions.addSiteIssue({ title: '多一条' });
  eq(over2.ok, false);
  ok(/10/.test(over2.error));
  eq(B18.store.get().onsiteIssues.length, 10);
  eq(B18.actions.removeSiteIssue(B18.store.get().onsiteIssues[0].id).ok, true);
  eq(B18.actions.addSiteIssue({ title: '腾出位置' }).ok, true, '删除后可再添加');
});

test('v1.5 现场核查：切范围清空扩展；现场确认后保留并决定默认计划起点', () => {
  B18.actions.setOnsiteInfo({ people: '王女士', startDate: '2027-01-04' });
  B18.actions.setOnsiteCheck('paint', { status: 'ok' });
  B18.actions.addSiteMeasure({ name: '墙面', qty: 32, unit: '平方米' });
  B18.actions.addSiteIssue({ title: '窗边起皮', level: 'important' });
  B18.actions.setOnsiteSign({ owner: '王女士', agreed: true });
  ok(B18.actions.applyScope({ kind: 'whole', level: 'standard', pack: 'half' }).ok);
  let s = B18.store.get();
  deep(s.onsiteInfo, { date: '', weather: '', people: '', startDate: '' });
  deep(s.onsiteChecks, {});
  eq(s.onsiteMeasures.length, 0);
  eq(s.onsiteIssues.length, 0);
  deep(s.onsiteSign, { owner: '', inspector: '', agreed: false, ownerAt: 0, inspectorAt: 0 });

  B18.actions.resetDemo();
  B18.actions.setOnsiteInfo({ people: '王女士', startDate: '2027-01-04' });
  B18.actions.setOnsiteCheck('paint', { status: 'ok' });
  B18.actions.addSiteMeasure({ name: '墙面', qty: 32, unit: '平方米' });
  B18.actions.addSiteIssue({ title: '窗边起皮', level: 'important' });
  eq(B18.actions.setOnsiteSign({ owner: '王女士', agreed: true }).ok, false, '未出具核查单时签字被拒');
  officialReady();
  eq(confirmOnsiteFlow().ok, true);
  s = B18.store.get();
  eq(s.onsiteInfo.people, '王女士');
  eq(s.onsiteInfo.startDate, '2027-01-04');
  eq(s.onsiteChecks.paint.status, 'ok');
  eq(s.onsiteMeasures.length, 1);
  eq(s.onsiteIssues.length, 1);
  eq(s.onsiteSign.agreed, true);
  eq(s.build.nodes[0].planStart, '2027-01-04', '默认计划起点 = 可施工日期');
  deep(s.build.nodes.map((n) => n.planStart), ['2027-01-04', '2027-01-05', '2027-01-06', '2027-01-08', '2027-01-12', '2027-01-15', '2027-01-18', '2027-01-21', '2027-01-24', '2027-01-26', '2027-01-28', '2027-01-29']);
  deep(s.build.nodes.map((n) => n.planEnd), ['2027-01-04', '2027-01-05', '2027-01-07', '2027-01-11', '2027-01-14', '2027-01-17', '2027-01-20', '2027-01-23', '2027-01-25', '2027-01-27', '2027-01-28', '2027-01-29']);
});

test('v1.5 施工计划：默认按目录工期顺延；调整日期逐项校验', () => {
  officialReady();
  eq(confirmOnsiteFlow().ok, true);
  const today = B18.quote.build.ymd();
  const add = B18.quote.build.addDays;
  const order = B18.catalog.BUILD_NODE_ORDER;
  const days = order.map((id) => B18.catalog.BUILD_NODES[id].days);
  const expStart = [], expEnd = [];
  let cur = today;
  days.forEach((d) => { expStart.push(cur); expEnd.push(add(cur, d - 1)); cur = add(cur, d); });
  let s = B18.store.get();
  deep(s.build.nodes.map((n) => n.planStart), expStart, '12 道工序按目录工期顺延');
  deep(s.build.nodes.map((n) => n.planEnd), expEnd);
  eq(s.build.nodes[11].planEnd, add(today, 25), '标准工期 26 天');
  ok(s.build.nodes.every((n) => n.progress === 0));
  deep(s.build.progressEntries, []);
  deep(s.build.reports, []);
  deep(s.build.materialUses, []);
  eq(s.build.rates.labor, null);
  eq(s.build.rates.equipment, null);
  deep(s.build.rates.material, {});
  eq(s.build.acceptedAt, 0);
  let v = B18.quote.build.view(s);
  deep(v.nodes.map((n) => n.planDays), days);
  const pi = order.indexOf('paint');
  eq(B18.actions.setNodePlan('paint', add(today, 3), add(today, 9)).ok, true);
  s = B18.store.get();
  eq(s.build.nodes[pi].planStart, add(today, 3));
  eq(s.build.nodes[pi].planEnd, add(today, 9));
  eq(B18.actions.setNodePlan('paint', add(today, 3), add(today, 2)).ok, false, '完成早于开始被拒绝');
  eq(B18.actions.setNodePlan('paint', add(today, 1), add(today, 95)).ok, false, '单节点 > 90 天被拒绝');
  eq(B18.actions.setNodePlan('paint', add(today, 130), add(today, 131)).ok, false, '超出 +120 天被拒绝');
  eq(B18.actions.setNodePlan('paint', add(today, -40), add(today, -39)).ok, false, '早于 −30 天被拒绝');
  eq(B18.actions.setNodePlan('nope', add(today, 1), add(today, 2)).ok, false);
  eq(B18.actions.setNodePlan('paint', '', '').ok, false);
  eq(B18.store.get().build.nodes[pi].planEnd, add(today, 9), '被拒绝的调整不写状态');
});

test('v1.5 进度填报：只对施工中节点、1–99 整数；总进度 = 各节点 pct 平均', () => {
  officialReady();
  confirmOnsiteFlow();
  eq(B18.actions.reportNodeProgress('kickoff', 50, '').ok, false, '未开工节点不能填报');
  eq(B18.actions.startNode('kickoff').ok, true);
  ok(B18.store.get().build.nodes[0].status === 'doing');
  for (const bad of [0, 100, 60.5, 'x', '', null]) {
    eq(B18.actions.reportNodeProgress('kickoff', bad, '').ok, false, '非法进度 ' + String(bad));
  }
  eq(B18.store.get().build.nodes[0].progress, 0, '非法值不写状态');
  eq(B18.actions.reportNodeProgress('kickoff', 60, ' 基层清理 ').ok, true);
  let s = B18.store.get();
  eq(s.build.nodes[0].progress, 60);
  eq(s.build.progressEntries.length, 1);
  eq(s.build.progressEntries[0].note, '基层清理');
  let v = B18.quote.build.view(s);
  eq(v.nodes[0].pct, 60);
  eq(v.pct, 5, '60 / 12 = 5');
  ok(v.entries.some((e) => e.type === 'node_progress' && /60%/.test(e.text)));
  eq(B18.actions.finishNode('kickoff').ok, true);
  s = B18.store.get();
  eq(s.build.nodes[0].progress, 100);
  eq(B18.quote.build.view(s).pct, 8, '1 / 12 = 8');
  acceptNode('kickoff');
  // 推进到墙面施工（第 8 道）：先全部采购进场，再完成前 7 道工序（每道完成 → 客户验收 → 下一道）
  for (const p of s.build.purchase) { B18.actions.orderPurchase(p.id); B18.actions.receivePurchase(p.id); B18.actions.acceptPurchase(p.id); }
  for (const id of ['protect', 'demolish', 'mep', 'waterproof', 'masonry', 'wood']) {
    eq(B18.actions.startNode(id).ok, true, '开始 ' + id);
    eq(B18.actions.finishNode(id).ok, true, '完成 ' + id);
    acceptNode(id);
  }
  eq(B18.actions.startNode('paint').ok, true);
  eq(B18.actions.reportNodeProgress('paint', 60, '').ok, true);
  v = B18.quote.build.view(B18.store.get());
  eq(v.nodes[7].id, 'paint');
  eq(v.nodes[7].pct, 60);
  eq(v.pct, 63, '(7 × 100 + 60) / 12 = 63.3 → 63');
  eq(B18.actions.finishNode('paint').ok, true);
  acceptNode('paint');
  v = B18.quote.build.view(B18.store.get());
  eq(v.pct, 67);
  for (const id of ['cabinet', 'install', 'clean']) {
    eq(B18.actions.startNode(id).ok, true, '开始 ' + id);
    eq(B18.actions.finishNode(id).ok, true, '完成 ' + id);
    acceptNode(id);
  }
  eq(B18.actions.startNode('final').ok, true);
  eq(B18.actions.finishNode('final').ok, true);
  acceptNode('final');
  v = B18.quote.build.view(B18.store.get());
  eq(v.pct, 100);
  eq(v.done, 12);
  eq(v.total, 12);
  ok(v.finishedAt > 0);
  eq(B18.actions.reportNodeProgress('kickoff', 50, '').ok, false, '已完成节点不能再填报');
});

test('v1.5 节点延期：未完成按今天 vs 计划完成日，完成按完成日 vs 计划完成日', () => {
  officialReady();
  confirmOnsiteFlow();
  const today = B18.quote.build.ymd();
  const add = B18.quote.build.addDays;
  eq(B18.actions.setNodePlan('kickoff', add(today, -3), add(today, -1)).ok, true);
  let v = B18.quote.build.view(B18.store.get());
  eq(v.nodes[0].id, 'kickoff');
  eq(v.nodes[0].lateDays, 1);
  eq(v.nodes[0].late, true);
  eq(v.nodes[1].lateDays, 0);
  eq(v.nodes[1].late, false);
  B18.actions.startNode('kickoff');
  B18.actions.finishNode('kickoff');
  v = B18.quote.build.view(B18.store.get());
  eq(v.nodes[0].status, 'done');
  eq(v.nodes[0].lateDays, 1, '今天完成比计划完成日晚 1 天');
  eq(v.nodes[0].actualEnd, today);
  eq(v.nodes[0].actualStart, today);
  eq(v.nodes[0].late, true, '已完成但延期仍计入延期');
  eq(v.nodes[1].lateDays, 0, '后续节点按自己的计划完成日计算');
});

test('v1.5 甘特与 S 曲线：范围含今日、计划线性累计、实际只算今天及以前', () => {
  officialReady();
  confirmOnsiteFlow();
  const today = B18.quote.build.ymd();
  const add = B18.quote.build.addDays;
  let v = B18.quote.build.view(B18.store.get());
  ok(v.gantt.days.indexOf(today) >= 0, '甘特日期范围包含今天');
  eq(v.gantt.days.length, 26, '12 道标准工序默认工期合计 26 天');
  eq(v.gantt.todayIndex, 0);
  eq(v.gantt.rows.length, 12);
  deep(v.gantt.rows.map((r) => r.planFrom), [0, 1, 2, 4, 8, 11, 14, 17, 20, 22, 24, 25]);
  deep(v.gantt.rows.map((r) => r.planTo), [0, 1, 3, 7, 10, 13, 16, 19, 21, 23, 24, 25]);
  eq(v.gantt.rows[0].actualFrom, -1);
  eq(v.gantt.rows[0].actualTo, -1);
  eq(v.curve.dates.length, 26);
  deep(v.curve.plan, [8, 17, 21, 25, 27, 29, 31, 33, 36, 39, 42, 44, 47, 50, 53, 56, 58, 61, 64, 67, 71, 75, 79, 83, 92, 100], '计划按节点等权线性累计并向下取整');
  eq(v.curve.actual.length, 26);
  deep(v.curve.actual.slice(0, 2), [0, null], '未来日期的实际为 null');
  eq(v.curve.planToday, 8);
  eq(v.curve.actualToday, 0);
  eq(v.curve.delta, -8);

  B18.actions.startNode('kickoff');
  B18.actions.reportNodeProgress('kickoff', 60, '');
  v = B18.quote.build.view(B18.store.get());
  eq(v.curve.actualToday, 5, '实际今日 = 60 / 12');
  eq(v.curve.planToday, 8);
  eq(v.curve.delta, -3);
  eq(v.gantt.rows[0].pct, 60);
  eq(v.gantt.rows[0].actualFrom, 0);
  eq(v.gantt.rows[0].actualTo, -1, '施工中的节点没有实际结束日');
  B18.actions.finishNode('kickoff');
  v = B18.quote.build.view(B18.store.get());
  eq(v.curve.actualToday, 8);
  eq(v.curve.delta, 0);
  eq(v.gantt.rows[0].actualTo, 0);

  // 150 列上限：最早 −30 天、最晚 +120 天 → 151 天截断为 150 列
  eq(B18.actions.setNodePlan('kickoff', add(today, -30), add(today, -30)).ok, true);
  eq(B18.actions.setNodePlan('final', add(today, 120), add(today, 120)).ok, true);
  v = B18.quote.build.view(B18.store.get());
  eq(v.gantt.days.length, 150, '甘特最多 150 列');
  eq(v.gantt.days[0], add(today, -30));
  eq(v.gantt.days[149], add(today, 119));
});

test('v1.5 施工日报：日期/人数/完成内容必填，累计人工工日与设备台班，可删除', () => {
  officialReady();
  confirmOnsiteFlow();
  const today = B18.quote.build.ymd();
  eq(B18.actions.addDailyReport({ date: '', weather: 'sunny', workers: 2, work: 'x' }).ok, false);
  eq(B18.actions.addDailyReport({ date: today, weather: 'sunny', workers: '', work: 'x' }).ok, false);
  eq(B18.actions.addDailyReport({ date: today, weather: 'sunny', workers: 2, work: '  ' }).ok, false);
  eq(B18.actions.addDailyReport({ date: today, weather: 'sunny', workers: 2.5, work: 'x' }).ok, false);
  eq(B18.actions.addDailyReport({ date: today, weather: 'sunny', workers: 100, work: 'x' }).ok, false);
  eq(B18.actions.addDailyReport({ date: today, weather: 'sunny', workers: 2, equipment: -1, work: 'x' }).ok, false);
  const r1 = B18.actions.addDailyReport({ date: today, weather: 'sunny', trade: ' 油漆工 ', workers: '2', equipment: '1.5', work: ' 成品保护 ', issue: ' 无 ' });
  eq(r1.ok, true);
  eq(B18.actions.addDailyReport({ date: today, weather: 'weird', workers: 3, equipment: '', work: '墙面基层处理' }).ok, true);
  let s = B18.store.get();
  eq(s.build.reports.length, 2);
  eq(s.build.reports[0].trade, '油漆工');
  eq(s.build.reports[0].workers, 2);
  eq(s.build.reports[0].equipment, 1.5);
  eq(s.build.reports[0].work, '成品保护');
  eq(s.build.reports[0].issue, '无');
  eq(s.build.reports[1].weather, 'other', '未知天气回落为其它');
  eq(s.build.reports[1].equipment, 0);
  let v = B18.quote.build.view(s);
  eq(v.cost.laborDays, 5, '2 + 3 人');
  eq(v.cost.equipmentShifts, 1.5);
  eq(v.reports.length, 2);
  eq(v.entries.filter((e) => e.type === 'daily_report').length, 2);
  eq(B18.actions.removeDailyReport(r1.id).ok, true);
  v = B18.quote.build.view(B18.store.get());
  eq(v.reports.length, 1);
  eq(v.cost.laborDays, 3);
  eq(B18.actions.removeDailyReport('nope').ok, false);
});

test('v1.5 材料消耗：必须已验收入场，累计不能超过采购量，删除后余量恢复', () => {
  officialReady();
  confirmOnsiteFlow();
  const today = B18.quote.build.ymd();
  eq(B18.actions.addMaterialUse({ purchaseId: 'mat-paint', qty: 5, date: today }).ok, false, '未进场不能登记消耗');
  eq(B18.actions.orderPurchase('mat-paint').ok, true);
  eq(B18.actions.receivePurchase('mat-paint').ok, true);
  eq(B18.actions.addMaterialUse({ purchaseId: 'mat-paint', qty: 5, date: today }).ok, false, '到货未验收仍不能登记');
  eq(B18.actions.acceptPurchase('mat-paint').ok, true);
  eq(B18.actions.addMaterialUse({ purchaseId: 'mat-paint', qty: 0, date: today }).ok, false);
  eq(B18.actions.addMaterialUse({ purchaseId: 'mat-paint', qty: 5, date: '' }).ok, false);
  eq(B18.actions.addMaterialUse({ purchaseId: 'nope', qty: 5, date: today }).ok, false);
  const u1 = B18.actions.addMaterialUse({ purchaseId: 'mat-paint', qty: 10, date: today });
  eq(u1.ok, true);
  eq(B18.actions.addMaterialUse({ purchaseId: 'mat-paint', qty: 22.01, date: today }).ok, false, '超出剩余 22 被拒绝');
  eq(B18.actions.addMaterialUse({ purchaseId: 'mat-paint', qty: 22, date: today }).ok, true);
  let v = B18.quote.build.view(B18.store.get());
  const paint = v.materialSummary.find((m) => m.id === 'mat-paint');
  eq(paint.qty, 32);
  eq(paint.used, 32);
  eq(paint.left, 0);
  eq(paint.accepted, true);
  eq(v.materialUses.length, 2);
  eq(v.cost.materialCost, 0, '未填单价不计成本');
  eq(B18.actions.removeMaterialUse(u1.id).ok, true);
  v = B18.quote.build.view(B18.store.get());
  eq(v.materialSummary.find((m) => m.id === 'mat-paint').left, 10);
  eq(B18.actions.removeMaterialUse('nope').ok, false);
});

test('v1.5 人材机成本：单价可空，未填单价不计成本并列出；成本、余额、占预算比', () => {
  officialReady();
  confirmOnsiteFlow();
  const today = B18.quote.build.ymd();
  for (const id of ['mat-paint', 'mat-repair']) { B18.actions.orderPurchase(id); B18.actions.receivePurchase(id); B18.actions.acceptPurchase(id); }
  B18.actions.addDailyReport({ date: today, weather: 'sunny', workers: 2, equipment: 1, work: '成品保护' });
  B18.actions.addDailyReport({ date: today, weather: 'sunny', workers: 3, equipment: 2, work: '墙面施工' });
  B18.actions.addMaterialUse({ purchaseId: 'mat-paint', qty: 10, date: today });
  let v = B18.quote.build.view(B18.store.get());
  eq(v.cost.budget, 1080);
  eq(v.cost.laborDays, 5);
  eq(v.cost.equipmentShifts, 3);
  eq(v.cost.totalCost, 0);
  eq(v.cost.hasRates, false);
  deep(v.cost.missingRates, ['人工', '设备', '墙面涂料'], '有消耗但没单价的列出');
  eq(B18.actions.setBuildRates({ labor: -1 }).ok, false);
  eq(B18.actions.setBuildRates({ labor: 1000001 }).ok, false);
  eq(B18.actions.setBuildRates({ labor: 300, equipment: 500, material: { 'mat-paint': 50 } }).ok, true);
  v = B18.quote.build.view(B18.store.get());
  eq(v.cost.laborCost, 1500);
  eq(v.cost.equipmentCost, 1500);
  eq(v.cost.materialCost, 500);
  eq(v.cost.totalCost, 3500);
  eq(v.cost.remaining, -2420);
  eq(v.cost.usedPct, 324);
  deep(v.cost.missingRates, [], '单价齐了不再列缺失');
  eq(v.cost.hasRates, true);
  eq(v.rates.labor, 300);
  ok(!('mat-repair' in v.rates.material), '未填的材料单价不写入视图');
  eq(B18.actions.setBuildRates({ labor: '', material: { 'mat-paint': '' } }).ok, true);
  v = B18.quote.build.view(B18.store.get());
  eq(v.cost.laborCost, 0);
  eq(v.cost.materialCost, 0);
  eq(v.cost.totalCost, 1500);
  ok(v.cost.missingRates.indexOf('人工') >= 0);
  ok(v.cost.missingRates.indexOf('墙面涂料') >= 0);
  eq(B18.actions.setBuildRates({ material: { nope: 1 } }).ok, false);
  eq(v.cost.equipmentCost, 1500, '清空一项单价不影响其它项');
});

test('v1.5 竣工验收（v1.11 两段）：全节点完成并逐节点客户验收 → 工程管家提交 → 客户确认 / 退回', () => {
  officialReady();
  confirmOnsiteFlow();
  eq(B18.actions.acceptBuild({ by: '王女士' }).ok, false, '未完工不能提交竣工验收');
  for (const id of ['mat-paint', 'mat-repair']) { B18.actions.orderPurchase(id); B18.actions.receivePurchase(id); B18.actions.acceptPurchase(id); }
  const order = B18.catalog.BUILD_NODE_ORDER;
  for (const id of order.slice(0, 11)) {
    eq(B18.actions.startNode(id).ok, true, '开始 ' + id);
    eq(B18.actions.finishNode(id).ok, true, '完成 ' + id);
    acceptNode(id);
  }
  eq(B18.actions.acceptBuild({ by: '王女士' }).ok, false, '最后一个节点未完成仍不能提交');
  eq(B18.actions.startNode('final').ok, true);
  eq(B18.actions.finishNode('final').ok, true);
  // 最后一个节点完成了，但客户还没验收 → 还不能提交
  let r = B18.actions.acceptBuild({ by: '张工' });
  eq(r.ok, false, '还有节点等待客户验收时不能提交竣工验收');
  ok(/等待客户验收/.test(r.error) && /竣工验收/.test(r.error), r.error);
  acceptNode('final');
  eq(B18.actions.acceptBuild({ by: '  ' }).ok, false, '提交人必填');
  r = B18.actions.acceptBuild({ by: ' 张工 ', note: ' 请业主确认 ' });
  eq(r.ok, true, '提交竣工验收申请');
  let v = B18.quote.build.view(B18.store.get());
  ok(v.acceptAppliedAt > 0, '写入提交时间');
  eq(v.acceptedAt, 0, '工程管家提交不等于验收通过：acceptedAt 仍为 0');
  eq(v.acceptBy, '张工');
  eq(v.acceptNote, '请业主确认');
  // 工程管家可以改备注重新提交（覆盖申请）
  eq(B18.actions.acceptBuild({ by: '李工', note: '补充说明' }).ok, true, '可再次提交，后者覆盖');
  v = B18.quote.build.view(B18.store.get());
  eq(v.acceptBy, '李工');
  eq(v.acceptNote, '补充说明');
  // 客户确认
  const prev = B18.session.role;
  B18.session.role = 'customer';
  eq(B18.actions.confirmBuildAccept({ note: ' 同意验收 ' }).ok, true, '客户确认竣工验收');
  B18.session.role = prev;
  v = B18.quote.build.view(B18.store.get());
  ok(v.acceptedAt > 0);
  eq(v.acceptedBy, '王女士', '客户验收人回落到预约联系人');
  eq(v.acceptConfirmNote, '同意验收');
  ok(v.entries.some((e) => e.type === 'acceptance' && /王女士/.test(e.text)));
  eq(B18.actions.acceptBuild({ by: '李工' }).ok, false, '客户确认后不能再改申请');
  v = B18.quote.build.view(B18.store.get());
  eq(v.pct, 100);
});

test('v1.5 存储清洗：v3 → v4 补默认计划；进度/日报/消耗/单价白名单', () => {
  const at = new Date(2026, 11, 28, 10, 0, 0).getTime();
  const dirty = {
    version: 3, templateId: 'official', step: 'updated', scheme: 'cream', onsiteConfirmed: true,
    order: { code: 'DD-20261228-0001', at: 10, total: 1080 },
    onsiteInfo: { date: '2026-13-40', weather: 'hail', people: 'x'.repeat(80), startDate: '2027-01-04', evil: 1 },
    onsiteChecks: { paint: { status: 'ok', note: 'n'.repeat(120), evil: 1 }, nope: { status: 'ok' }, door: { status: 'hacker' }, window: { status: '', note: '' } },
    onsiteMeasures: [
      { id: 'om-1', name: '墙面', qty: '32.006', unit: '平方米', note: 'n'.repeat(90), evil: 1 },
      { id: 'om-1', name: '重复', qty: 1, unit: '项' },
      { id: 'om-2', name: '', qty: 1, unit: '项' },
      { id: 'om-3', name: '负', qty: -1, unit: '项' },
      { id: 'om-4', name: '未知单位', qty: 2, unit: '光年' },
      null
    ],
    onsiteIssues: [
      { id: 'oi-1', title: '窗边起皮', place: '客厅', level: 'hack', note: 'n'.repeat(200), status: 'weird', at: 5, fixedAt: 9, evil: 1 },
      { id: 'oi-2', title: '已整改', level: 'urgent', status: 'fixed', fixedAt: 7 },
      { id: 'oi-3', title: '', status: 'open' },
      { id: 'oi-1', title: '重复' }
    ],
    onsiteSign: { owner: 'o'.repeat(50), inspector: '李工', agreed: 'yes', evil: 1 },
    build: {
      code: 'SG-20261228-0002', at: at, orderCode: 'DD-20261228-0001', finishedAt: 0,
      nodes: [
        { id: 'protect', status: 'done', startedAt: 1, doneAt: 2 },
        { id: 'paint', status: 'doing', progress: 88.6, planStart: '2026-12-29', planEnd: '2026-12-30' },
        { id: 'final', status: 'todo', progress: 120 }
      ],
      purchase: [
        { id: 'mat-paint', rowId: 'paint', material: '墙面涂料', qty: 32, unit: '平方米', nodeId: 'paint', source: '墙面涂刷', status: 'accepted', acceptedAt: 3, arrivedQty: 32 }
      ],
      progressEntries: [
        { id: 'pe-1', nodeId: 'paint', pct: '60', note: ' ok ', at: 6, evil: 1 },
        { id: 'pe-2', nodeId: 'paint', pct: 100 },
        { id: 'pe-3', nodeId: 'nope', pct: 50 },
        { id: 'pe-4', nodeId: 'paint', pct: 0 },
        { id: '', nodeId: 'paint', pct: 10 }
      ],
      reports: [
        { id: 'rp-1', date: '2026-12-28', weather: 'sunny', trade: '油漆工', workers: '2', equipment: '1.55', work: '基层处理', issue: '', at: 7, evil: 1 },
        { id: 'rp-2', date: '2026-12-28', weather: 'hack', workers: 300, equipment: 120, work: '' },
        { id: 'rp-3', date: '2026-12-28', weather: 'hack', workers: 300, equipment: 120, work: '有内容' }
      ],
      materialUses: [
        { id: 'mu-1', purchaseId: 'mat-paint', qty: '10', date: '2026-12-28', at: 8, evil: 1 },
        { id: 'mu-2', purchaseId: 'nope', qty: 1 },
        { id: 'mu-3', purchaseId: 'mat-paint', qty: -1 }
      ],
      rates: { labor: '300.5', equipment: -5, material: { 'mat-paint': '50', nope: 1, 'mat-repair': 'x' } }
    }
  };
  const B = boot(makeStorage({ [key]: JSON.stringify(dirty) }));
  const s = B.store.get();
  eq(s.version, 5);
  deep(s.onsiteInfo, { date: '', weather: '', people: 'x'.repeat(40), startDate: '2027-01-04' }, '非法日期/天气清空、人员截断 40');
  ok(!('evil' in s.onsiteInfo));
  deep(s.onsiteChecks, { paint: { status: 'ok', note: 'n'.repeat(80) } }, '只保留已知核查项、白名单状态与 80 字备注');
  deep(s.onsiteMeasures.map((m) => m.id), ['om-1', 'om-4']);
  eq(s.onsiteMeasures[0].qty, 32.01);
  eq(s.onsiteMeasures[0].note.length, 60);
  eq(s.onsiteMeasures[1].unit, '项');
  ok(!('evil' in s.onsiteMeasures[0]));
  deep(s.onsiteIssues.map((i) => i.id), ['oi-1', 'oi-2']);
  eq(s.onsiteIssues[0].level, 'normal');
  eq(s.onsiteIssues[0].status, 'open');
  eq(s.onsiteIssues[0].fixedAt, 0);
  eq(s.onsiteIssues[0].note.length, 120);
  eq(s.onsiteIssues[1].status, 'fixed');
  eq(s.onsiteIssues[1].fixedAt, 7);
  deep(s.onsiteSign, { owner: 'o'.repeat(30), inspector: '李工', agreed: false, ownerAt: 0, inspectorAt: 0 });
  deep(s.build.nodes.map((n) => n.id), B18.catalog.BUILD_NODE_ORDER, 'v4 未完工旧单补齐 12 道标准工序并按顺序排列');
  deep(s.build.nodes.map((n) => n.planStart), ['2026-12-28', '2026-12-29', '2026-12-30', '2027-01-01', '2027-01-05', '2027-01-08', '2027-01-11', '2026-12-29', '2026-12-31', '2027-01-02', '2027-01-04', '2027-01-05'], '缺失计划从生成日按目录工期顺延；已有计划保留');
  deep(s.build.nodes.map((n) => n.planEnd), ['2026-12-28', '2026-12-29', '2026-12-31', '2027-01-04', '2027-01-07', '2027-01-10', '2027-01-13', '2026-12-30', '2027-01-01', '2027-01-03', '2027-01-04', '2027-01-05']);
  eq(s.build.nodes[1].progress, 100, 'done 节点进度补 100');
  eq(s.build.nodes[7].progress, 89, 'doing 节点进度四舍五入并限 0–99');
  eq(s.build.nodes[11].progress, 0, 'todo 节点进度清零');
  eq(s.build.progressEntries.length, 1);
  eq(s.build.progressEntries[0].pct, 60);
  eq(s.build.progressEntries[0].note, 'ok');
  ok(!('evil' in s.build.progressEntries[0]));
  deep(s.build.reports.map((r) => r.id), ['rp-1', 'rp-3']);
  eq(s.build.reports[0].workers, 2);
  eq(s.build.reports[0].equipment, 1.6);
  eq(s.build.reports[1].weather, 'other');
  eq(s.build.reports[1].workers, 0);
  eq(s.build.reports[1].equipment, 0);
  eq(s.build.materialUses.length, 1);
  eq(s.build.materialUses[0].qty, 10);
  ok(!('evil' in s.build.materialUses[0]));
  eq(s.build.rates.labor, 300.5);
  eq(s.build.rates.equipment, null);
  deep(s.build.rates.material, { 'mat-paint': 50 });
  const v = B.quote.build.view(s);
  eq(v.pct, 16, '(100 + 89) / 12 = 15.75 → 16');
  eq(v.cost.budget, 1080);
  eq(v.cost.laborDays, 2, '清洗后的日报仍计入工日：2 + 0');
  eq(v.reports.length, 2);
});


/* ================= v1.6：合同签订 + 12 道标准工序 + 角色权限 ================= */

test('v1.6 角色矩阵：默认客户，ACTIONS 白名单与越权文案', () => {
  autoRole.on = false;
  try {
    eq(B18.session.role, 'customer', '本地演示默认客户');
    eq(B18.roles.ROLES.length, 3);
    deep(B18.roles.ROLES.map((r) => r.id), ['customer', 'sales', 'manager']);
    deep(B18.roles.ROLES.map((r) => r.name), ['客户', '装修业务员', '工程管家']);
    ok(B18.roles.ROLES.every((r) => r.desc && r.desc.length > 0), '每个角色都有职责说明');
    eq(B18.roles.can('customer', 'selectScheme'), true);
    eq(B18.roles.can('customer', 'bookAppointment'), true);
    eq(B18.roles.can('customer', 'signContract'), true, '合同甲方签字');
    eq(B18.roles.can('customer', 'confirmAppointment'), false);
    eq(B18.roles.can('customer', 'confirmOnsite'), false);
    eq(B18.roles.can('customer', 'issueOnsiteReport'), false);
    eq(B18.roles.can('customer', 'setOnsiteSign'), true, 'v1.9：客户系统访客可签业主并勾选已说明');
    eq(B18.roles.can('manager', 'issueOnsiteReport'), true);
    eq(B18.roles.can('manager', 'revokeOnsiteReport'), true);
    eq(B18.roles.can('manager', 'setOnsiteSign'), true);
    eq(B18.roles.can('sales', 'issueOnsiteReport'), false);
    eq(B18.roles.can('sales', 'confirmAppointment'), true);
    eq(B18.roles.can('sales', 'createContract'), true);
    eq(B18.roles.can('sales', 'signContract'), true, '合同乙方签字');
    eq(B18.roles.can('sales', 'confirmOnsite'), false);
    eq(B18.roles.can('sales', 'bookAppointment'), false);
    eq(B18.roles.can('manager', 'confirmOnsite'), true);
    eq(B18.roles.can('manager', 'startNode'), true);
    eq(B18.roles.can('manager', 'toggleWorkItem'), true);
    eq(B18.roles.can('manager', 'confirmAppointment'), false);
    eq(B18.roles.can('manager', 'createContract'), false);
    eq(B18.roles.can('manager', 'bookAppointment'), false);
    eq(B18.roles.can('admin', 'confirmAppointment'), true, '管理员可确定预约并安排上门人员');
    // v1.10：管理员可代行装修业务员 / 工程管家的全部业务动作；客户专属动作仍只有 customer
    eq(B18.roles.can('admin', 'createContract'), true, '管理员可代行装修业务员');
    eq(B18.roles.can('admin', 'signContract'), true, '管理员可代行乙方签字');
    eq(B18.roles.can('admin', 'confirmOnsite'), true, '管理员可代行工程管家');
    eq(B18.roles.can('admin', 'issueOnsiteReport'), true);
    eq(B18.roles.can('admin', 'setOnsiteCheck'), true);
    eq(B18.roles.can('admin', 'orderPurchase'), true);
    eq(B18.roles.can('admin', 'acceptBuild'), true);
    eq(B18.roles.can('admin', 'placeOrder'), false, '客户专属动作管理员也不能代做');
    eq(B18.roles.can('admin', 'applyScope'), false);
    eq(B18.roles.can('admin', 'bookAppointment'), false);
    eq(B18.roles.can('admin', 'selectScheme'), false);
    eq(B18.roles.can('admin', 'updateItem'), false);
    eq(B18.roles.can('customer', 'refreshOrder'), true, 'v1.10：0 元订单补价由客户发起');
    eq(B18.roles.can('admin', 'refreshOrder'), false);
    eq(B18.roles.can('manager', 'refreshOrder'), false);
    eq(B18.roles.can('customer', 'undo'), true, 'undo 不限角色');
    eq(B18.roles.need('confirmOnsite'), '工程管家');
    eq(B18.roles.need('issueOnsiteReport'), '工程管家');
    eq(B18.roles.need('confirmAppointment'), '装修业务员 或 管理员');
    eq(B18.roles.label('admin'), '管理员');
    eq(B18.roles.currentLabel(), '客户');
    const denied = B18.actions.confirmAppointment();
    eq(denied.ok, false);
    ok(/需由「装修业务员 或 管理员」完成（当前角色：客户）/.test(denied.error), denied.error);
    eq(B18.store.get().appointment, null, '越权不改状态');
    B18.session.role = 'sales';
    const denied2 = B18.actions.issueOnsiteReport();
    eq(denied2.ok, false);
    ok(/需由「工程管家」完成（当前角色：装修业务员）/.test(denied2.error), denied2.error);
    const denied3 = B18.actions.confirmOnsite();
    eq(denied3.ok, false);
    ok(/需由「工程管家」完成（当前角色：装修业务员）/.test(denied3.error), denied3.error);
    B18.session.role = 'manager';
    eq(B18.actions.bookAppointment({ date: '2026-12-29', slot: '上午 9:00–12:00', address: '地址', contact: '王女士' }).ok, false, '工程管家不能替客户提交预约');
    eq(B18.actions.selectScheme('cream').ok, false);
  } finally {
    B18.session.role = 'customer';
    autoRole.on = true;
  }
});

test('v1.6 预约确认：客户提交（待确认）→ 装修业务员确定 → 客户改约回到待确认', () => {
  autoRole.on = false;
  try {
    B18.session.role = 'customer';
    officialReady();
    let s = B18.store.get();
    eq(s.appointment.status, 'pending');
    eq(s.appointment.confirmedAt, 0);
    eq(s.appointment.confirmedBy, '');
    eq(B18.actions.confirmAppointment().ok, false, '客户不能确定预约');
    B18.session.role = 'sales';
    B18.session.name = '李顾问';
    eq(B18.actions.confirmAppointment().ok, true);
    s = B18.store.get();
    eq(s.appointment.status, 'confirmed');
    eq(s.appointment.confirmedBy, '李顾问');
    ok(s.appointment.confirmedAt > 0);
    const at = s.appointment.confirmedAt;
    eq(B18.actions.confirmAppointment().ok, true, '重复确定幂等');
    eq(B18.store.get().appointment.confirmedAt, at);
    // 客户改约：回到待确认，需要业务员重新确定
    B18.session.role = 'customer';
    const code = s.appointment.code;
    eq(B18.actions.bookAppointment({ date: '2026-12-30', slot: '下午 14:00–17:00', address: '昆明市五华区演示地址', contact: '王女士' }).ok, true);
    s = B18.store.get();
    eq(s.appointment.date, '2026-12-30');
    eq(s.appointment.status, 'pending');
    eq(s.appointment.confirmedAt, 0);
    eq(s.appointment.confirmedBy, '');
    eq(s.appointment.code, code, '改约保留预约编号');
    eq(B18.actions.confirmAppointment().ok, false, '客户不能再次确定');
    B18.session.role = 'sales';
    eq(B18.actions.confirmAppointment().ok, true);
    s = B18.store.get();
    eq(s.appointment.status, 'confirmed');
    eq(s.appointment.confirmedBy, '李顾问');
    eq(s.appointment.date, '2026-12-30');
  } finally {
    B18.session.role = 'customer';
    B18.session.name = '';
    autoRole.on = true;
  }
});

test('v1.6 合同：现场确认后由装修业务员生成；金额冻结、大写、付款节点、双方签字后生效', () => {
  autoRole.on = false;
  try {
    B18.session.role = 'customer';
    officialReady();
    eq(B18.actions.createContract().ok, false, '现场确认前不能生成合同');
    B18.session.role = 'manager';
    eq(confirmOnsiteFlow().ok, true);
    eq(B18.actions.createContract().ok, false, '工程管家不能生成合同');
    ok(/需由「装修业务员」完成/.test(B18.actions.createContract().error));
    B18.session.role = 'sales';
    eq(B18.actions.createContract().ok, true);
    let s = B18.store.get();
    const c = s.contract;
    ok(/^HT-\d{8}-\d{4}$/.test(c.code), '合同号 HT-YYYYMMDD-NNNN');
    eq(c.amount, 1080);
    eq(c.amountUpper, '壹仟零捌拾元整');
    eq(c.partyA, '王女士');
    eq(c.partyB, '旧改云南家居科技有限公司');
    eq(c.address, '昆明市五华区演示地址');
    eq(c.pendingCount, 3, '3 项待核查随合同提示');
    eq(c.days, 26);
    eq(c.startDate, s.build.nodes[0].planStart);
    eq(c.endDate, s.build.nodes[11].planEnd);
    deep(c.payPlan.map((p) => p.name), ['签约款', '开工款', '中期款', '尾款']);
    deep(c.payPlan.map((p) => p.pct), [30, 30, 30, 10]);
    deep(c.payPlan.map((p) => p.amount), [324, 324, 324, 108]);
    eq(c.rows.length, 2, '只快照已定价行（墙面涂刷 + 基层局部修补）');
    eq(c.rows[0].name, '墙面涂刷'); eq(c.rows[0].qty, 32); eq(c.rows[0].price, 30); eq(c.rows[0].amount, 960);
    eq(c.rows[1].name, '基层局部修补'); eq(c.rows[1].qty, 3); eq(c.rows[1].price, 40); eq(c.rows[1].amount, 120);
    eq(c.status, 'draft');
    eq(c.signA, null); eq(c.signB, null);
    eq(s.step, 'onsite', '还没签完，流程仍停在现场核查');
    // 重复生成幂等
    eq(B18.actions.createContract().ok, true);
    eq(B18.store.get().contract.code, c.code);
    // 甲方签字只能客户，且必须勾选同意
    eq(B18.actions.signContract('owner', { name: '王女士', agree: true }).ok, false, '业务员不能代签甲方');
    B18.session.role = 'customer';
    eq(B18.actions.signContract('owner', { name: '王女士' }).ok, false, '必须勾选同意条款');
    eq(B18.actions.signContract('owner', { name: '王女士', agree: true }).ok, true);
    s = B18.store.get();
    eq(s.contract.status, 'draft');
    eq(s.contract.signA.name, '王女士');
    eq(s.contract.signB, null);
    eq(s.step, 'onsite', '只有一方签字不生效');
    // 乙方签字只能业务员
    eq(B18.actions.signContract('sales', { name: '李顾问' }).ok, false, '客户不能代签乙方');
    B18.session.role = 'sales';
    eq(B18.actions.signContract('sales', { name: '李顾问' }).ok, true);
    s = B18.store.get();
    eq(s.contract.status, 'signed');
    ok(s.contract.signedAt > 0);
    eq(s.contract.signB.name, '李顾问');
    eq(s.step, 'updated', '双方签完合同生效并进入施工阶段');
    eq(B18.actions.signContract('sales', { name: '李顾问' }).ok, false, '已生效不能重复签署');
  } finally {
    B18.session.role = 'customer';
    autoRole.on = true;
  }
});

test('v1.6 合同金额冻结：生成后改清单不影响合同金额、大写与明细快照', () => {
  autoRole.on = false;
  try {
    B18.session.role = 'customer';
    officialReady();
    B18.session.role = 'manager';
    eq(confirmOnsiteFlow().ok, true);
    B18.session.role = 'sales';
    eq(B18.actions.createContract().ok, true);
    const before = JSON.parse(JSON.stringify(B18.store.get().contract));
    B18.session.role = 'customer';
    eq(B18.actions.updateItem('edge', { qty: 10, price: 50 }).ok, true, '现场确认后客户仍可改清单');
    const s = B18.store.get();
    eq(B18.quote.totals(s).total, 1080 + 500, '暂估总额随清单变化');
    deep(s.contract, before, '合同快照不随清单变化');
    eq(s.contract.amount, 1080);
    eq(s.contract.amountUpper, '壹仟零捌拾元整');
  } finally {
    B18.session.role = 'customer';
    autoRole.on = true;
  }
});

test('v1.6 施工项勾选：只能勾施工中节点；节点进度 = max(手动, 施工项比)；完成节点 100', () => {
  autoRole.on = false;
  try {
    B18.session.role = 'customer';
    officialReady();
    B18.session.role = 'manager';
    eq(confirmOnsiteFlow().ok, true);
    eq(B18.actions.toggleWorkItem('kickoff', 'site').ok, false, '未开始不能勾');
    eq(B18.actions.startNode('kickoff').ok, true);
    eq(B18.actions.toggleWorkItem('kickoff', 'nope').ok, false, '不存在的施工项被拒绝');
    let r = B18.actions.toggleWorkItem('kickoff', 'site');
    eq(r.ok, true); eq(r.done, true);
    let s = B18.store.get();
    deep(s.build.nodes[0].doneItems, ['site']);
    let v = B18.quote.build.view(s);
    eq(v.nodes[0].itemsTotal, 4);
    eq(v.nodes[0].itemsDone, 1);
    eq(v.nodes[0].pct, 25, '1 / 4 = 25%');
    eq(v.nodes[0].items.filter((i) => i.done).length, 1);
    eq(v.pct, 2, '25 / 12 = 2.08 → 2');
    // 取消勾选
    r = B18.actions.toggleWorkItem('kickoff', 'site');
    eq(r.ok, true); eq(r.done, false);
    eq(B18.quote.build.view(B18.store.get()).nodes[0].pct, 0);
    // 手动填报 60% 高于 0 → 取 60；勾 3/4 = 75% 高于 60 → 取 75
    eq(B18.actions.reportNodeProgress('kickoff', 60, '').ok, true);
    eq(B18.quote.build.view(B18.store.get()).nodes[0].pct, 60);
    B18.actions.toggleWorkItem('kickoff', 'site');
    B18.actions.toggleWorkItem('kickoff', 'protect_plan');
    B18.actions.toggleWorkItem('kickoff', 'material_plan');
    eq(B18.quote.build.view(B18.store.get()).nodes[0].pct, 75);
    // 客户不能勾
    B18.session.role = 'customer';
    eq(B18.actions.toggleWorkItem('kickoff', 'schedule').ok, false, '客户不能勾施工项');
    B18.session.role = 'manager';
    eq(B18.actions.finishNode('kickoff').ok, true);
    v = B18.quote.build.view(B18.store.get());
    eq(v.nodes[0].status, 'done'); eq(v.nodes[0].pct, 100);
    eq(v.nodes[0].itemsDone, 4, 'done 节点所有施工项视为完成');
    eq(B18.actions.toggleWorkItem('kickoff', 'schedule').ok, false, '已完成节点不能再勾');
    eq(B18.actions.toggleWorkItem('protect', 'floor').ok, false, '未开始节点不能勾');
  } finally {
    B18.session.role = 'customer';
    autoRole.on = true;
  }
});

test('v1.6 人民币大写：整元 / 角分 / 跨万跨亿', () => {
  const up = B18.quote.moneyUpper;
  eq(up(0), '零元整');
  eq(up(960), '玖佰陆拾元整');
  eq(up(1080), '壹仟零捌拾元整');
  eq(up(10005), '壹万零伍元整');
  eq(up(100000005), '壹亿零伍元整');
  eq(up(10.05), '壹拾元零伍分');
  eq(up(1080.5), '壹仟零捌拾元伍角整');
  eq(up(-120.3), '负壹佰贰拾元叁角整');
  eq(up('abc'), '零元整');
});

test('v1.6 存储清洗：v4 未完工施工单自动补 12 工序；已完工保持原节点；合同与预约确认字段白名单', () => {
  const v4 = {
    version: 4, templateId: 'official', step: 'updated', scheme: 'cream', onsiteConfirmed: true,
    appointment: { date: '2026-12-29', slot: '上午 9:00–12:00', address: '地址', contact: '王女士', status: 'confirmed', confirmedAt: 5, confirmedBy: '李顾问', evil: 1 },
    order: { code: 'DD-20261228-0001', at: 10, total: 1080 },
    build: {
      code: 'SG-20261228-0002', at: new Date(2026, 11, 28, 10).getTime(),
      nodes: [
        { id: 'protect', status: 'done', startedAt: 1, doneAt: 2 },
        { id: 'redo', status: 'doing', startedAt: 3, progress: 40, doneItems: ['line', 'nope', 'line', 5] },
        { id: 'final', status: 'todo' }
      ],
      purchase: []
    }
  };
  const B = boot(makeStorage({ [key]: JSON.stringify(v4) }));
  const s = B.store.get();
  eq(s.version, 5);
  deep(s.build.nodes.map((n) => n.id), B18.catalog.BUILD_NODE_ORDER);
  eq(s.build.nodes.length, 12);
  const d = s.build.nodes.find((n) => n.id === 'demolish');
  eq(d.name, '主体拆改', '旧节点 id redo 映射到标准工序 demolish');
  eq(d.status, 'doing');
  eq(d.progress, 40);
  deep(d.doneItems, ['line'], '施工项白名单 + 去重');
  eq(s.build.nodes[0].status, 'todo', '补齐的新工序初始 todo');
  eq(s.build.nodes[0].name, '开工交底');
  const ap = s.appointment;
  eq(ap.status, 'confirmed'); eq(ap.confirmedAt, 5); eq(ap.confirmedBy, '李顾问');
  ok(!('evil' in ap));
  // 已完工的旧单保持原节点，不补 12 工序
  const doneBuild = Object.assign({}, v4.build, {
    finishedAt: 100,
    nodes: [{ id: 'protect', status: 'done', startedAt: 1, doneAt: 2 }, { id: 'paint', status: 'done', startedAt: 3, doneAt: 4 }, { id: 'final', status: 'done', startedAt: 5, doneAt: 6 }]
  });
  const B2 = boot(makeStorage({ [key]: JSON.stringify(Object.assign({}, v4, { build: doneBuild })) }));
  deep(B2.store.get().build.nodes.map((n) => n.id), ['protect', 'paint', 'final'], '已完工的旧单不改节点');
  eq(B2.store.get().build.finishedAt, 100);
  // 合同清洗：未知字段丢弃、非法付款节点 / 空明细行丢弃、两方齐才 signed
  const dirtyContract = {
    code: 'HT-20261228-0001', amount: 1080, amountUpper: '大写', days: 26, status: 'signed', evil: 1,
    signA: { name: '王女士', at: 5, evil: 1 }, signB: { name: '李顾问' },
    payPlan: [{ name: '签约款', pct: 30, amount: 324 }, { name: '', pct: 10, amount: 1 }, { name: '尾款', pct: 200, amount: 1 }],
    rows: [{ name: '墙面涂刷', qty: 32, unit: '平方米', price: 30, amount: 960 }, { name: '' }]
  };
  const B3 = boot(makeStorage({ [key]: JSON.stringify(Object.assign({}, v4, { contract: dirtyContract })) }));
  const c = B3.store.get().contract;
  eq(c.code, 'HT-20261228-0001');
  eq(c.status, 'signed', '双方都有签字 → signed');
  eq(c.signA.name, '王女士');
  eq(c.signB.at, 0);
  ok(!('evil' in c) && !('evil' in c.signA));
  eq(c.payPlan.length, 1);
  eq(c.rows.length, 1);
  eq(c.rows[0].amount, 960);
  // 未现场确认时合同被丢弃；只有一方签字仍是 draft
  const B4 = boot(makeStorage({ [key]: JSON.stringify(Object.assign({}, v4, { onsiteConfirmed: false, contract: dirtyContract })) }));
  eq(B4.store.get().contract, null, '未现场确认不保留合同');
  const B5 = boot(makeStorage({ [key]: JSON.stringify(Object.assign({}, v4, { contract: Object.assign({}, dirtyContract, { signB: null }) })) }));
  eq(B5.store.get().contract.status, 'draft', '只有一方签字只能是待签署');
  eq(B5.store.get().contract.signedAt, 0);
});

test('v1.6 回退：确定预约 / 生成合同 / 签字 / 勾选施工项都能整步回退', () => {
  autoRole.on = false;
  try {
    B18.session.role = 'customer';
    officialReady();
    B18.session.role = 'sales';
    eq(B18.actions.confirmAppointment().ok, true);
    eq(B18.store.get().appointment.status, 'confirmed');
    let r = B18.actions.undo();
    eq(r.ok, true);
    eq(B18.store.get().appointment.status, 'pending', '回退预约确认');
    eq(B18.actions.confirmAppointment().ok, true);
    B18.session.role = 'manager';
    eq(confirmOnsiteFlow().ok, true);
    B18.session.role = 'sales';
    eq(B18.actions.createContract().ok, true);
    r = B18.actions.undo();
    eq(r.ok, true);
    eq(B18.store.get().contract, null, '回退合同生成');
    eq(B18.store.get().onsiteConfirmed, true, '只退一步：现场确认仍在');
    eq(B18.actions.createContract().ok, true);
    const code = B18.store.get().contract.code;
    B18.session.role = 'customer';
    eq(B18.actions.signContract('owner', { name: '王女士', agree: true }).ok, true);
    r = B18.actions.undo();
    eq(r.ok, true);
    eq(B18.store.get().contract.signA, null, '回退甲方签字');
    eq(B18.store.get().contract.code, code);
    eq(B18.actions.signContract('owner', { name: '王女士', agree: true }).ok, true);
    B18.session.role = 'sales';
    eq(B18.actions.signContract('sales', { name: '李顾问' }).ok, true);
    eq(B18.store.get().contract.status, 'signed');
    r = B18.actions.undo();
    eq(r.ok, true);
    eq(B18.store.get().contract.status, 'draft', '回退乙方签字 → 合同回到待签署');
    eq(B18.store.get().contract.signA.name, '王女士', '甲方签字保留');
    eq(B18.actions.signContract('sales', { name: '李顾问' }).ok, true);
    eq(B18.store.get().contract.status, 'signed');
    B18.session.role = 'manager';
    eq(B18.actions.startNode('kickoff').ok, true);
    eq(B18.actions.toggleWorkItem('kickoff', 'site').ok, true);
    deep(B18.store.get().build.nodes[0].doneItems, ['site']);
    r = B18.actions.undo();
    eq(r.ok, true);
    eq(B18.store.get().build.nodes[0].status, 'doing');
    deep(B18.store.get().build.nodes[0].doneItems, [], '回退施工项勾选');
  } finally {
    B18.session.role = 'customer';
    autoRole.on = true;
  }
});

test('v1.6 联机接管：applyServer 用服务端 state / undo 覆盖本地并保留回退栈', () => {
  officialReady();
  const state = JSON.parse(JSON.stringify(B18.store.get()));
  state.scheme = 'sage';
  state.appointment.status = 'confirmed';
  const undoRaw = JSON.stringify({ stack: [{ label: '服务端快照', at: 1, coalesce: '', state: { version: 5, step: 'inquiry', scheme: 'cream' } }] });
  B18.store.applyServer(state, undoRaw);
  const s = B18.store.get();
  eq(s.scheme, 'sage');
  eq(s.appointment.status, 'confirmed');
  eq(B18.store.undoInfo().depth, 1);
  eq(B18.store.undoInfo().label, '服务端快照');
  const r = B18.actions.undo();
  eq(r.ok, true);
  eq(B18.store.get().scheme, 'cream', '回退栈来自服务端');
  eq(B18.store.undoInfo().depth, 0);
});

/* ================= v1.7：局部改跳过风格配色 ================= */

test('v1.7 局部改跳过风格配色：screensFor 7 屏、没选配色也能生成暂估单', () => {
  eq(B18.SCREEN_LIST.length, 8, '静态屏表仍是 8 屏');
  deep(B18.screensFor(B18.store.get()).map((x) => x.id), ['knowledge', 'scope', 'design', 'quote', 'appointment', 'onsite', 'contract', 'build']);
  eq(B18.isPartialScope(B18.store.get()), false);
  autoRole.on = false;
  try {
    B18.session.role = 'customer';
    ok(B18.actions.applyScope({ kind: 'partial', room: 'bedroom', extent: 'redo' }).ok);
    let s = B18.store.get();
    eq(B18.isPartialScope(s), true);
    deep(B18.screensFor(s).map((x) => x.id), ['knowledge', 'scope', 'quote', 'appointment', 'onsite', 'contract', 'build']);
    eq(s.scheme, null);
    eq(s.styleId, null);
    eq(B18.actions.generateEstimate().ok, true, '局部改没选配色也能生成暂估单');
    eq(B18.store.get().step, 'estimate');
    // 局部改 · 只改一部分同样不要求配色
    ok(B18.actions.applyScope({ kind: 'partial', room: 'living', extent: 'part', parts: ['wall_paint'] }).ok);
    eq(B18.store.get().scheme, null);
    eq(B18.actions.generateEstimate().ok, true);
    // 整屋全改仍要先选配色
    ok(B18.actions.applyScope({ kind: 'whole', level: 'light', pack: 'half' }).ok);
    s = B18.store.get();
    eq(B18.isPartialScope(s), false);
    eq(B18.screensFor(s).length, 8);
    const bad = B18.actions.generateEstimate();
    eq(bad.ok, false, '整屋全改未选配色不能生成暂估单');
    ok(/配色/.test(bad.error));
    ok(B18.actions.selectScheme('cream').ok);
    eq(B18.actions.generateEstimate().ok, true);
    // 官方样例照旧要先选配色
    B18.session.role = 'customer';
    B18.actions.resetDemo();
    B18.session.role = 'customer';
    eq(B18.actions.generateEstimate().ok, false, '官方样例未选配色仍不能生成暂估单');
    eq(B18.screensFor(B18.store.get()).length, 8);
  } finally {
    autoRole.on = true;
    B18.session.role = 'customer';
  }
});

test('v1.7 局部改保留旧风格偏好但不校验；切回整屋全改后用回原主色', () => {
  autoRole.on = false;
  try {
    B18.session.role = 'customer';
    ok(B18.actions.applyScope({ kind: 'whole', level: 'light', pack: 'half' }).ok);
    ok(B18.actions.selectStyle('natural_nordic').ok);
    ok(B18.actions.selectScheme('cream').ok);
    eq(B18.actions.generateEstimate().ok, true);
    // 整屋 → 局部改：偏好（styleId / scheme）还在 state 里，但局部改不校验、不展示
    ok(B18.actions.applyScope({ kind: 'partial', room: 'kitchen', extent: 'redo' }).ok);
    let s = B18.store.get();
    eq(B18.isPartialScope(s), true);
    eq(s.styleId, 'natural_nordic', '换范围保留风格偏好');
    eq(s.scheme, 'cream', '换范围保留主色');
    eq(s.step, 'scope');
    eq(B18.actions.generateEstimate().ok, true, '局部改直接生成暂估单，不再要求选配色');
    eq(B18.store.get().step, 'estimate');
    // 局部改 → 整屋全改：沿用保留的偏好，无需重选
    ok(B18.actions.applyScope({ kind: 'whole', level: 'standard', pack: 'half' }).ok);
    s = B18.store.get();
    eq(B18.isPartialScope(s), false);
    eq(s.scheme, 'cream');
    eq(B18.actions.generateEstimate().ok, true);
  } finally {
    autoRole.on = true;
    B18.session.role = 'customer';
  }
});

/* ================= v1.8：后台确定预约 + 安排 / 改派上门人员 ================= */

test('v1.8 确定预约 + 安排 / 改派上门人员：无参兼容、幂等、改派、非法入参', () => {
  autoRole.on = false;
  try {
    B18.session.role = 'customer';
    B18.session.name = '';
    officialReady();
    eq(B18.store.get().appointment.assignee, '');
    eq(B18.store.get().appointment.assigneeRole, '');
    // 无参调用（本地演示预约屏 / 旧调用）仍可确认，confirmedBy 回落默认签名，上门人员留空 = 待安排
    B18.session.role = 'sales';
    eq(B18.actions.confirmAppointment().ok, true);
    let s = B18.store.get();
    eq(s.appointment.status, 'confirmed');
    eq(s.appointment.confirmedBy, '装修业务员');
    eq(s.appointment.assignee, '', '无参确认不写上门人员');
    ok(s.appointment.confirmedAt > 0);
    const confirmedAt = s.appointment.confirmedAt;
    // 已确认后安排上门人员：写四个字段并记「安排上门人员」事件，不改确认时间
    eq(B18.actions.confirmAppointment({ name: '管理员', assignee: '张工', assigneeRole: 'manager' }).ok, true);
    s = B18.store.get();
    eq(s.appointment.status, 'confirmed');
    eq(s.appointment.confirmedAt, confirmedAt);
    eq(s.appointment.confirmedBy, '装修业务员');
    eq(s.appointment.assignee, '张工');
    eq(s.appointment.assigneeRole, 'manager');
    eq(s.appointment.assignedBy, '管理员');
    ok(s.appointment.assignedAt > 0);
    eq(s.history[s.history.length - 1].type, 'appointment_assigned');
    ok(s.history[s.history.length - 1].text.includes('安排上门人员：张工（工程管家）'));
    const assignedAt = s.appointment.assignedAt;
    // 重复同一人同一角色：幂等，不改时间、不追加事件
    const histLen = s.history.length;
    eq(B18.actions.confirmAppointment({ name: '管理员', assignee: '张工', assigneeRole: 'manager' }).ok, true);
    eq(B18.store.get().appointment.assignedAt, assignedAt);
    eq(B18.store.get().history.length, histLen, '重复安排不追加事件');
    // 改派：换成李顾问（装修业务员）
    eq(B18.actions.confirmAppointment({ name: '李顾问', assignee: '李顾问', assigneeRole: 'sales' }).ok, true);
    s = B18.store.get();
    eq(s.appointment.assignee, '李顾问');
    eq(s.appointment.assigneeRole, 'sales');
    eq(s.appointment.assignedBy, '李顾问');
    ok(s.appointment.assignedAt >= assignedAt);
    // 非法入参：空姓名 / 非法角色被拒绝且不改状态；姓名去空格
    eq(B18.actions.confirmAppointment({ assignee: '  ', assigneeRole: 'manager' }).ok, false);
    eq(B18.store.get().appointment.assignee, '李顾问', '空姓名被拒');
    eq(B18.actions.confirmAppointment({ assignee: '张工', assigneeRole: 'admin' }).ok, false);
    eq(B18.actions.confirmAppointment({ assignee: '张工', assigneeRole: '' }).ok, false);
    eq(B18.store.get().appointment.assignee, '李顾问', '非法角色被拒');
    eq(B18.actions.confirmAppointment({ assignee: ' 王师傅 ', assigneeRole: 'manager' }).ok, true);
    eq(B18.store.get().appointment.assignee, '王师傅', '姓名去空格');
    // 客户改约回到待确认，上门人员与安排信息清空
    B18.session.role = 'customer';
    eq(B18.actions.bookAppointment({ date: '2026-12-30', slot: '下午 14:00–17:00', address: '昆明市五华区演示地址', contact: '王女士' }).ok, true);
    s = B18.store.get();
    eq(s.appointment.status, 'pending');
    eq(s.appointment.assignee, '');
    eq(s.appointment.assigneeRole, '');
    eq(s.appointment.assignedAt, 0);
  } finally {
    autoRole.on = true;
    B18.session.role = 'customer';
    B18.session.name = '';
  }
});

test('v1.8 管理员一次完成确认 + 安排；工程管家不能派工；cleanAppointment 白名单', () => {
  autoRole.on = false;
  try {
    B18.session.role = 'customer';
    B18.session.name = '';
    officialReady();
    B18.session.role = 'admin';
    B18.session.name = '管理员';
    eq(B18.actions.confirmAppointment({ name: '管理员', assignee: '张工', assigneeRole: 'manager' }).ok, true);
    let s = B18.store.get();
    eq(s.appointment.status, 'confirmed');
    eq(s.appointment.confirmedBy, '管理员', '管理员确认写入登录人姓名');
    eq(s.appointment.assignee, '张工');
    eq(s.appointment.assigneeRole, 'manager');
    eq(s.appointment.assignedBy, '管理员');
    eq(s.history[s.history.length - 1].type, 'appointment_confirmed');
    ok(s.history[s.history.length - 1].text.includes('上门：张工'), '确定预约事件带上门人员');
    // 工程管家不能确定预约 / 派工
    B18.session.role = 'manager';
    const denied = B18.actions.confirmAppointment({ name: '张工', assignee: '李顾问', assigneeRole: 'sales' });
    eq(denied.ok, false);
    ok(/需由「装修业务员 或 管理员」完成（当前角色：工程管家）/.test(denied.error), denied.error);
    eq(B18.store.get().appointment.assignee, '张工', '工程管家越权不改状态');
    // 存储清洗：非法角色清空、姓名去空格、安排人截断 30 字、时间归零
    const bad = { version: 5, appointment: { date: '2026-12-29', slot: '上午', address: '演示地址', contact: '访客', code: 'YY-20261229-0001', status: 'confirmed',
      assignee: ' 张工 ', assigneeRole: 'admin', assignedAt: 'x', assignedBy: 'x'.repeat(40) } };
    const B2 = boot(makeStorage({ [key]: JSON.stringify(bad) }));
    const ca = B2.store.get().appointment;
    eq(ca.assignee, '张工');
    eq(ca.assigneeRole, '', '非法角色清空');
    eq(ca.assignedAt, 0);
    eq(ca.assignedBy.length, 30, '安排人截断 30 字');
    // 旧 v1.7 数据没有上门人员字段：清洗后缺省为空
    const old = { version: 5, appointment: { date: '2026-12-29', slot: '上午', address: '演示地址', contact: '访客', code: 'YY-20261229-0002', status: 'pending' } };
    const B3 = boot(makeStorage({ [key]: JSON.stringify(old) }));
    eq(B3.store.get().appointment.assignee, '');
    eq(B3.store.get().appointment.assigneeRole, '');
    eq(B3.store.get().appointment.assignedAt, 0);
    eq(B3.store.get().appointment.assignedBy, '');
    // 已确认但没安排上门人员的历史数据可后补安排
    const B4 = boot(makeStorage({ [key]: JSON.stringify({ version: 5, templateId: 'official', appointment: { date: '2026-12-29', slot: '上午', address: '演示地址', contact: '访客', code: 'YY-20261229-0003', status: 'confirmed', confirmedAt: 1, confirmedBy: '李顾问' } }) }));
    B4.session.role = 'sales';
    eq(B4.actions.confirmAppointment({ name: '李顾问', assignee: '张工', assigneeRole: 'manager' }).ok, true);
    eq(B4.store.get().appointment.assignee, '张工');
    eq(B4.store.get().appointment.confirmedAt, 1, '补安排不改原确认时间');
  } finally {
    autoRole.on = true;
    B18.session.role = 'customer';
    B18.session.name = '';
  }
});

test('v1.9 现场核查 · 出具：未填全结论不能出具；出具生成 HC 单号、只出预览不改报价、签字清空', () => {
  autoRole.on = false;
  try {
    B18.session.role = 'customer';
    officialReady();
    B18.session.role = 'manager';
    let r = B18.actions.issueOnsiteReport();
    eq(r.ok, false);
    ok(/8 项核查表未记录结论/.test(r.error), r.error);
    eq(B18.store.get().onsiteReport, null, '未填全不出具');
    const ids = B18.catalog.ONSITE_CHECKS.map((c) => c.id);
    ids.slice(0, 7).forEach((id) => eq(B18.actions.setOnsiteCheck(id, { status: 'ok' }).ok, true));
    r = B18.actions.issueOnsiteReport();
    eq(r.ok, false);
    ok(/还有 1 项核查表未记录结论/.test(r.error), r.error);
    eq(B18.actions.markOnsiteChecksOk().ok, true);
    eq(B18.store.get().onsiteChecks[ids[7]].status, 'ok', '未记录项一键标为正常');
    eq(B18.actions.markOnsiteChecksOk().filled, 0, '已记录的结论不动');
    // 客户不能出具核查单
    B18.session.role = 'customer';
    eq(B18.actions.issueOnsiteReport().ok, false);
    B18.session.role = 'manager';
    r = B18.actions.issueOnsiteReport({ by: '张工' });
    eq(r.ok, true);
    ok(/^HC-\d{8}-\d{4}$/.test(r.code), r.code);
    let s = B18.store.get();
    eq(s.onsiteReport.code, r.code);
    eq(s.onsiteReport.issuedBy, '张工');
    ok(s.onsiteReport.issuedAt > 0);
    deep(s.onsiteReport.repair, { qty: 3, price: 40, amount: 120 });
    eq(s.onsiteReport.quoteBefore, 960);
    eq(s.onsiteReport.quoteAfter, 1080, '官方模板：960 → 1,080');
    eq(s.onsiteReport.checks.length, 8, '核查结论快照 8 项');
    eq(s.onsiteConfirmed, false, '出具不等于确认');
    eq(B18.quote.totals(s).officialTotal, 960, '出具不改报价');
    eq(s.build, null, '出具不生成施工单');
    eq(s.onsiteSign.owner, '');
    eq(B18.actions.issueOnsiteReport().code, r.code, '重复出具幂等');
    eq(B18.store.get().onsiteReport.code, r.code);
    eq(B18.actions.undo().ok, true);
    eq(B18.store.get().onsiteReport, null, '回退撤销出具');
  } finally {
    autoRole.on = true;
    B18.session.role = 'customer';
  }
});

test('v1.9 现场核查 · 双方确认：未出具 / 缺任一方 / 未勾选时确认失败并列出缺项；客户只能签业主', () => {
  autoRole.on = false;
  try {
    B18.session.role = 'customer';
    officialReady();
    B18.session.role = 'manager';
    let r = B18.actions.confirmOnsite();
    eq(r.ok, false);
    ok(/请先由工程管家出具核查内容/.test(r.error), r.error);
    eq(B18.actions.setOnsiteSign({ owner: '王女士' }).ok, false, '未出具核查单不能签字');
    fillOnsiteChecks();
    eq(B18.actions.issueOnsiteReport().ok, true);
    r = B18.actions.confirmOnsite();
    eq(r.ok, false);
    ok(/待业主 \/ 委托人确认/.test(r.error) && /待现场核查人确认/.test(r.error) && /未勾选「已说明」/.test(r.error), r.error);
    eq(B18.store.get().onsiteConfirmed, false, '缺任一方都不更新报价');

    B18.session.role = 'customer';
    eq(B18.actions.setOnsiteSign({ inspector: '张工' }).ok, false, '客户不能签现场核查人');
    eq(B18.actions.confirmOnsite().ok, false, '客户不能确认并更新报价');
    eq(B18.actions.issueOnsiteReport().ok, false, '客户不能出具核查单');
    eq(B18.actions.setOnsiteSign({ owner: '王女士' }).ok, true);
    eq(B18.actions.setOnsiteSign({ agreed: true }).ok, true);

    B18.session.role = 'manager';
    r = B18.actions.confirmOnsite();
    eq(r.ok, false);
    ok(/待现场核查人确认/.test(r.error) && !/待业主/.test(r.error) && !/未勾选/.test(r.error), r.error);
    eq(B18.actions.setOnsiteSign({ inspector: '张工' }).ok, true);
    eq(B18.actions.confirmOnsite().ok, true);
    const s = B18.store.get();
    eq(s.onsiteConfirmed, true);
    eq(s.onsiteReport.confirmedAt > 0, true);
    eq(s.onsiteReport.confirmedBy, '工程管家');
    eq(B18.quote.totals(s).officialTotal, 1080);
    ok(s.build && /^SG-/.test(s.build.code), '确认后生成施工单');
    eq(B18.actions.setOnsiteSign({ owner: '别人' }).ok, false, '确认后签字锁定');
    eq(B18.actions.confirmOnsite().ok, true, '已确认再次调用幂等');
    eq(B18.quote.totals(B18.store.get()).officialTotal, 1080);
  } finally {
    autoRole.on = true;
    B18.session.role = 'customer';
  }
});

test('v1.9 现场核查 · 锁定与撤回：出具后现场记录锁定；撤回清空核查单与签字；官方修补按 report 写 officialEdits', () => {
  autoRole.on = false;
  try {
    B18.session.role = 'customer';
    officialReady();
    B18.session.role = 'manager';
    fillOnsiteChecks();
    let r = B18.actions.issueOnsiteReport({ repairQty: '4', repairPrice: '45', note: '窗边受潮，先铲除再修补' });
    eq(r.ok, true);
    let s = B18.store.get();
    deep(s.onsiteReport.repair, { qty: 4, price: 45, amount: 180 });
    eq(s.onsiteReport.quoteBefore, 960);
    eq(s.onsiteReport.quoteAfter, 1140, '4㎡ × 45 元 → 1,140');
    eq(B18.quote.totals(s).officialTotal, 960, '出具后报价仍是 960');
    eq(B18.actions.setOnsiteCheck('paint', { status: 'fix' }).ok, false, '出具后核查表锁定');
    ok(/撤回重出/.test(B18.actions.setOnsiteCheck('paint', { status: 'fix' }).error));
    eq(B18.actions.setOnsiteInfo({ people: 'x' }).ok, false, '出具后现场信息锁定');
    eq(B18.actions.addSiteMeasure({ name: '墙面', qty: 1 }).ok, false, '出具后实测锁定');
    eq(B18.actions.addSiteIssue({ title: '起皮' }).ok, false, '出具后待整改锁定');
    eq(B18.actions.markOnsiteChecksOk().ok, false, '出具后不能一键改结论');
    // 无效面积 / 单价在出具时就被拒绝，不出单
    eq(B18.actions.revokeOnsiteReport().ok, true);
    s = B18.store.get();
    eq(s.onsiteReport, null);
    eq(B18.actions.issueOnsiteReport({ repairQty: '0', repairPrice: '40' }).ok, false);
    eq(B18.actions.issueOnsiteReport({ repairQty: '4', repairPrice: '-1' }).ok, false);
    eq(B18.actions.issueOnsiteReport({ repairQty: 'abc', repairPrice: '40' }).ok, false);
    eq(B18.store.get().onsiteReport, null, '非法面积 / 单价不出单');
    // 重新出具 → 双方确认 → 撤回：核查单与签字一并清空
    r = B18.actions.issueOnsiteReport({ repairQty: '4', repairPrice: '45', note: '窗边受潮，先铲除再修补' });
    eq(r.ok, true);
    signOnsiteBoth();
    eq(B18.store.get().onsiteSign.owner, '王女士');
    eq(B18.actions.revokeOnsiteReport().ok, true);
    s = B18.store.get();
    eq(s.onsiteReport, null);
    eq(s.onsiteSign.owner, '', '撤回清空业主签字');
    eq(s.onsiteSign.inspector, '', '撤回清空核查人签字');
    eq(s.onsiteSign.agreed, false, '撤回清空已说明勾选');
    eq(B18.actions.setOnsiteCheck('paint', { status: 'fix' }).ok, true, '撤回后恢复可编辑');
    eq(B18.actions.setOnsiteCheck('paint', { status: 'ok' }).ok, true);
    // 再出具 → 双方确认 → 确认并更新报价：officialEdits.repair 来自核查单
    r = B18.actions.issueOnsiteReport({ repairQty: '4', repairPrice: '45', note: '窗边受潮，先铲除再修补' });
    eq(r.ok, true);
    signOnsiteBoth();
    eq(B18.actions.confirmOnsite().ok, true);
    s = B18.store.get();
    eq(s.officialEdits.repair.qty, 4);
    eq(s.officialEdits.repair.price, 45);
    eq(s.onsiteNote, '窗边受潮，先铲除再修补');
    eq(B18.quote.totals(s).officialTotal, 1140);
    eq(s.build.purchase[1].qty, 4, '施工单采购量跟随核查单面积');
    eq(s.order.total, 1140);
    ok(s.history.some((e) => e.type === 'onsite_confirmed' && e.text.includes('4㎡ × 45 元 = 180 元')), '确认记录按核查单口径');
    eq(B18.actions.revokeOnsiteReport().ok, false, '已确认后不能撤回');
  } finally {
    autoRole.on = true;
    B18.session.role = 'customer';
  }
});

test('v1.9 扩展模板：出具不自动加 120（quoteAfter = quoteBefore）；cleanOnsiteReport 白名单', () => {
  autoRole.on = false;
  try {
    B18.session.role = 'customer';
    eq(B18.actions.switchTemplate('kitchen').ok, true);
    // v1.10：先给一项填单价（合计 ¥0 时不能自动补单 / 进入更新报价）
    eq(B18.actions.updateCustomItem(B18.store.get().customItems.find((x) => x.itemId === 'wall_paint').id, { price: 50 }).ok, true);
    eq(B18.actions.selectScheme('cream').ok, true);
    B18.session.role = 'manager';
    const before = B18.quote.totals(B18.store.get()).total;
    ok(before > 0, 'kitchen 已填一项单价：合计 ' + before);
    fillOnsiteChecks();
    eq(B18.store.get().onsiteChecks.paint, undefined, '扩展模板不要求 officialOnly 的核查项');
    ok(B18.store.get().onsiteChecks.electric && B18.store.get().onsiteChecks.electric.status === 'ok', '扩展模板的 4 项常规核查已记录');
    eq(B18.actions.issueOnsiteReport().ok, true);
    let s = B18.store.get();
    eq(s.onsiteReport.repair, null, '扩展模板没有官方修补行');
    eq(s.onsiteReport.quoteBefore, before);
    eq(s.onsiteReport.quoteAfter, before, '扩展模板 quoteAfter 不变');
    signOnsiteBoth();
    eq(B18.actions.confirmOnsite().ok, true);
    s = B18.store.get();
    eq(B18.quote.totals(s).total, before, '扩展模板确认后合计不变');
    eq(s.onsiteConfirmed, true);
  } finally {
    autoRole.on = true;
    B18.session.role = 'customer';
  }
  // 存储清洗：非法字段 / 超长 / 非法枚举都按白名单收敛
  const dirtyReport = {
    version: 5, evil: 1,
    onsiteReport: {
      code: 'HC-20261229-0001', issuedAt: '7', issuedBy: 'x'.repeat(40), date: '2026-12-29', weather: 'hail',
      people: 'p'.repeat(50), startDate: 'bad', evil: 1,
      checks: [{ id: 'paint', status: 'ok', note: 'n'.repeat(90), evil: 1 }, { id: 'nope', status: 'ok' }, { id: 'paint', status: 'fix' }, { id: 'door', status: 'bad' }],
      measures: [{ name: '墙面', qty: 2.345, unit: '光年', note: 'x'.repeat(70), evil: 1 }, { name: '', qty: 1 }],
      issues: [{ title: '起皮', level: 'weird', status: 'done', note: 'n'.repeat(130), evil: 1 }],
      repair: { qty: 4, price: 45, amount: 999, evil: 1 },
      quoteBefore: '960', quoteAfter: 1140.5, note: 'x'.repeat(230), confirmedAt: 'x', confirmedBy: null, evil: 1
    }
  };
  const B = boot(makeStorage({ [key]: JSON.stringify(dirtyReport) }));
  const rep = B.store.get().onsiteReport;
  eq(rep.code, 'HC-20261229-0001');
  eq(rep.issuedAt, 7);
  eq(rep.issuedBy.length, 30);
  eq(rep.weather, '');
  eq(rep.people.length, 40);
  eq(rep.startDate, '');
  eq(rep.checks.length, 1, '只保留已知核查项、合法状态、去重');
  eq(rep.checks[0].id, 'paint');
  eq(rep.checks[0].note.length, 80);
  eq(rep.measures.length, 1);
  eq(rep.measures[0].qty, 2.35);
  eq(rep.measures[0].unit, '项');
  eq(rep.issues.length, 1);
  eq(rep.issues[0].level, 'normal');
  eq(rep.issues[0].status, 'open');
  eq(rep.issues[0].note.length, 120);
  eq(rep.repair.amount, 180, '金额按 qty × price 重算，不信任传入 amount');
  eq(rep.quoteBefore, 960);
  eq(rep.quoteAfter, 1140.5);
  eq(rep.note.length, 200);
  eq(rep.confirmedAt, 0);
  eq(rep.confirmedBy, '');
  ok(!('evil' in rep) && !('evil' in rep.checks[0]) && !('evil' in rep.measures[0]) && !('evil' in rep.issues[0]) && !('evil' in rep.repair), '未知字段不进核查单');
  // 单号不合格式的核查单视为没出具
  const B2 = boot(makeStorage({ [key]: JSON.stringify({ version: 5, onsiteReport: { code: 'HC-bad', checks: [] } }) }));
  eq(B2.store.get().onsiteReport, null);
});

test('v1.10 0 元订单：placeOrder 拒绝 ¥0；填单价后可下单；已存在的 0 元订单 refreshOrder 补价', () => {
  autoRole.on = false;
  try {
    B18.session.role = 'customer';
    B18.actions.resetDemo();
    eq(B18.actions.switchTemplate('bedroom').ok, true);
    eq(B18.quote.totals(B18.store.get()).total, 0, 'bedroom 模板单价全空 → 合计 0');
    let r = B18.actions.placeOrder();
    eq(r.ok, false, 'v1.10：合计 ¥0 不能下单');
    ok(/暂估合计为 ¥0/.test(r.error), r.error);
    eq(B18.store.get().order, null, '没有生成订单');
    // 填上单价 → 可下单（额度 = qty × 10）
    B18.store.get().customItems.forEach((it) => { eq(B18.actions.updateCustomItem(it.id, { price: 10 }).ok, true); });
    const total = B18.quote.totals(B18.store.get()).total;
    ok(total > 0);
    r = B18.actions.placeOrder();
    eq(r.ok, true);
    eq(B18.store.get().order.total, total);
    eq(B18.actions.refreshOrder().unchanged, true, '正价订单 refreshOrder 不改金额');
    // 老数据：0 元订单 + 暂估已有价 → refreshOrder 0 → 合计
    B18.actions.resetDemo();
    eq(B18.actions.switchTemplate('bedroom').ok, true);
    B18.store.patch({ order: { code: 'DD-20261228-1053', at: Date.now(), total: 0 } });
    r = B18.actions.refreshOrder();
    eq(r.ok, false, '暂估还是 0 时不能补价');
    ok(/还是 ¥0/.test(r.error), r.error);
    const first = B18.store.get().customItems[0];
    eq(B18.actions.updateCustomItem(first.id, { price: 50 }).ok, true);
    const t2 = B18.quote.totals(B18.store.get()).total;
    eq(B18.store.get().order.total, 0, '填单价不改已冻结的下单金额');
    r = B18.actions.refreshOrder();
    eq(r.ok, true, 'v1.10：refreshOrder 补价成功');
    eq(r.from, 0);
    eq(r.total, t2);
    eq(B18.store.get().order.code, 'DD-20261228-1053', '单号不变');
    eq(B18.store.get().order.total, t2);
    eq(B18.actions.refreshOrder().unchanged, true, '已补价后再点幂等');
    ok(B18.store.get().history.some((e) => e.type === 'order_refreshed'), '流水记 order_refreshed');
    // 角色：refreshOrder 只给客户（员工 / 管理员不能调）
    B18.session.role = 'admin';
    eq(B18.roles.can('admin', 'refreshOrder'), false);
    eq(B18.roles.can('manager', 'refreshOrder'), false);
    eq(B18.roles.can('sales', 'refreshOrder'), false);
    eq(B18.roles.can('customer', 'refreshOrder'), true);
    // 访客（customer）走 /api/guest/actions 白名单：ACTIONS 里列了 refreshOrder
    ok(B18.roles.ACTIONS.refreshOrder.length === 1 && B18.roles.ACTIONS.refreshOrder[0] === 'customer');
  } finally {
    B18.session.role = 'customer';
    autoRole.on = true;
  }
});

test('v1.10 管理员代行：can() 对员工动作放行、客户动作不放行；signContract 乙方接受管理员', () => {
  autoRole.on = false;
  try {
    // 员工动作：含 manager / sales 的列表
    ['confirmOnsite', 'issueOnsiteReport', 'revokeOnsiteReport', 'markOnsiteChecksOk', 'setOnsiteSign', 'setOnsiteInfo', 'setOnsiteCheck',
      'addSiteMeasure', 'removeSiteMeasure', 'addSiteIssue', 'setSiteIssueStatus', 'removeSiteIssue', 'orderPurchase', 'receivePurchase',
      'acceptPurchase', 'startNode', 'finishNode', 'toggleWorkItem', 'acceptBuild', 'reportNodeProgress', 'setNodePlan', 'addDailyReport',
      'removeDailyReport', 'addMaterialUse', 'removeMaterialUse', 'setBuildRates', 'addJournal', 'createContract', 'signContract', 'confirmAppointment'
    ].forEach((a) => eq(B18.roles.can('admin', a), true, 'admin 可代行 ' + a));
    // 客户专属：不放行
    ['selectScheme', 'setPrimaryColor', 'toggleCompareColor', 'toggleFavorite', 'selectStyle', 'applyScope', 'saveConsult', 'markLearned',
      'generateEstimate', 'switchTemplate', 'restoreOfficialSample', 'addLibraryItem', 'updateItem', 'updateCustomItem', 'resetOfficialItem',
      'removeCustomItem', 'placeOrder', 'refreshOrder', 'bookAppointment', 'cancelAppointment', 'toggleApptPrep'
    ].forEach((a) => eq(B18.roles.can('admin', a), false, 'admin 不能代做客户动作 ' + a));
    eq(B18.roles.can('manager', 'createContract'), false, '工程管家仍不能生成合同');
    eq(B18.roles.can('sales', 'issueOnsiteReport'), false, '业务员仍不能出具核查单');
    // 乙方签字：管理员在管理端点「乙方签字」要能过 signContract 的内部角色校验
    B18.actions.resetDemo();
    officialReady();
    B18.session.role = 'customer';
    B18.session.role = 'manager';
    eq(confirmOnsiteFlow().ok, true);
    B18.session.role = 'sales';
    eq(B18.actions.createContract().ok, true);
    B18.session.role = 'customer';
    eq(B18.actions.signContract('owner', { name: '王女士', agree: true }).ok, true);
    B18.session.role = 'admin';
    const sr = B18.actions.signContract('sales', { name: '管理员' });
    eq(sr.ok, true, 'v1.10：管理员代行乙方签字');
    eq(sr.signed, true);
    eq(B18.store.get().contract.status, 'signed');
    eq(B18.store.get().contract.signB.name, '管理员');
    // 管理员仍不能签甲方
    B18.actions.resetDemo();
    officialReady();
    B18.session.role = 'customer';
    B18.session.role = 'manager';
    eq(confirmOnsiteFlow().ok, true);
    B18.session.role = 'sales';
    eq(B18.actions.createContract().ok, true);
    B18.session.role = 'admin';
    const own = B18.actions.signContract('owner', { name: '管理员', agree: true });
    eq(own.ok, false, '甲方签字仍只能客户');
    ok(/甲方签字需由客户完成/.test(own.error), own.error);
    // undo 不分角色（管理端「回退上一步」）
    eq(B18.roles.can('admin', 'undo'), true);
  } finally {
    B18.session.role = 'customer';
    autoRole.on = true;
  }
});

test('v1.10 0 元订单：没下单且合计 ¥0 时不能「双方确认并更新报价」；下单金额 ¥0 时不能生成合同', () => {
  autoRole.on = false;
  try {
    B18.session.role = 'customer';
    B18.actions.resetDemo();
    eq(B18.actions.switchTemplate('bedroom').ok, true);
    B18.session.role = 'manager';
    fillOnsiteChecks();
    eq(B18.actions.issueOnsiteReport().ok, true);
    signOnsiteBoth();
    let r = B18.actions.confirmOnsite();
    eq(r.ok, false, '没下单 + 合计 ¥0：确认更新报价被拒');
    ok(/暂估合计为 ¥0/.test(r.error), r.error);
    eq(B18.store.get().order, null, '没有补出 0 元订单');
    eq(B18.store.get().build, null, '没有生成施工单');
    // 客户填一项单价 → 再确认成功
    B18.session.role = 'customer';
    eq(B18.actions.updateCustomItem(B18.store.get().customItems[0].id, { price: 50 }).ok, true);
    B18.session.role = 'manager';
    r = B18.actions.confirmOnsite();
    eq(r.ok, true);
    ok(B18.store.get().order.total > 0, '补出的订单金额 > 0');
    // 老数据：已现场确认、下单金额 0 → 不能生成 0 元合同；客户 refreshOrder 补价后可以
    B18.store.patch({ order: { code: B18.store.get().order.code, at: Date.now(), total: 0 } });
    B18.session.role = 'sales';
    r = B18.actions.createContract();
    eq(r.ok, false, '下单金额 ¥0：不能生成 0 元合同');
    ok(/下单金额为 ¥0/.test(r.error), r.error);
    B18.session.role = 'customer';
    r = B18.actions.refreshOrder();
    eq(r.ok, true, '现场确认后、合同前：仍可 refreshOrder 补价');
    ok(r.total > 0);
    B18.session.role = 'sales';
    r = B18.actions.createContract();
    eq(r.ok, true, '补价后可生成合同');
    eq(B18.store.get().contract.amount, B18.store.get().order.total);
  } finally {
    B18.session.role = 'customer';
    autoRole.on = true;
  }
});


/* ================= v1.11：客户验收 / 节点备注 / 已录入事项修改 / 合同草稿修改 / 点选预设 ================= */

test('v1.11 点选预设目录：18 组预设，两端共用（catalog.PRESETS）', () => {
  const P = B18.catalog.PRESETS;
  deep(Object.keys(P).sort(), ['acceptNote', 'appointmentNote', 'checkNote', 'contractAddress', 'contractNote', 'customerAcceptNote', 'issueNote', 'issuePlace', 'issueTitle', 'journal', 'measureName', 'measureNote', 'nodeNote', 'onsiteNote', 'onsitePeople', 'reportIssue', 'reportTrade', 'reportWork']);
  Object.keys(P).forEach((k) => ok(Array.isArray(P[k]) && P[k].length >= 3 && P[k].every((x) => typeof x === 'string' && x.length > 0 && x.length <= 300), '预设 ' + k + ' 是非空字符串数组'));
});

test('v1.11 客户逐节点验收：未完成不能验收、确认写 acceptBy/acceptNote、退回返工、权限', () => {
  autoRole.on = false;
  try {
    B18.session.role = 'customer';
    officialReady();
    B18.session.role = 'manager';
    confirmOnsiteFlow();
    B18.session.role = 'customer';
    eq(B18.actions.startNode('kickoff').ok, false, '客户不能开始施工');
    eq(B18.actions.confirmNodeAccept('kickoff', {}).ok, false, '未完成节点不能验收');
    B18.session.role = 'manager';
    eq(B18.actions.startNode('kickoff').ok, true);
    eq(B18.actions.confirmNodeAccept('kickoff', {}).ok, false, '施工中节点不能验收（需先完成节点）');
    eq(B18.actions.confirmNodeAccept('nope', {}).ok, false);
    eq(B18.actions.finishNode('kickoff').ok, true);
    B18.session.role = 'customer';
    eq(B18.actions.finishNode('kickoff').ok, false, '客户不能完成节点');
    let r = B18.actions.confirmNodeAccept('kickoff', { name: ' 王女士 ', note: ' 现场查看通过 ' });
    eq(r.ok, true);
    let v = buildView(B18.store.get());
    let n = nodeById(v, 'kickoff');
    ok(n.acceptAt > 0); eq(n.acceptBy, '王女士'); eq(n.acceptNote, '现场查看通过');
    eq(n.waitingAccept, false); eq(n.accepted, true);
    eq(B18.actions.confirmNodeAccept('kickoff', {}).ok, true, '重复确认幂等');
    // 管理员不能代客户验收
    eq(B18.roles.can('admin', 'confirmNodeAccept'), false);
    eq(B18.roles.can('admin', 'rejectNodeAccept'), false);
    eq(B18.roles.can('sales', 'confirmNodeAccept'), false);
    eq(B18.roles.can('manager', 'confirmNodeAccept'), false);
    B18.session.role = 'manager';
    eq(B18.actions.startNode('protect').ok, true);
    eq(B18.actions.finishNode('protect').ok, true);
    B18.session.role = 'customer';
    r = B18.actions.rejectNodeAccept('protect', { note: '  ' });
    eq(r.ok, false, '退回必须写原因');
    eq(B18.actions.rejectNodeAccept('protect', { note: ' 阴阳角不平，返工 ' }).ok, true);
    v = buildView(B18.store.get());
    n = nodeById(v, 'protect');
    eq(n.status, 'doing'); eq(n.doneAt, 0); eq(B18.store.get().build.nodes[1].progress, 80); eq(n.acceptAt, 0); eq(n.rejectNote, '阴阳角不平，返工');
    eq(B18.store.get().build.nodes[1].doneItems.length, 0, '退回后施工项清空等待返工');
    ok(!B18.store.get().build.finishedAt);
    B18.session.role = 'manager';
    eq(B18.actions.startNode('protect').ok, false, '返工中的节点不能再开始');
    eq(B18.actions.finishNode('protect').ok, true, '返工完成');
    B18.session.role = 'customer';
    eq(B18.actions.confirmNodeAccept('protect', {}).ok, true);
    v = buildView(B18.store.get());
    eq(nodeById(v, 'protect').rejectNote, '', '重新验收后清退回原因');
    eq(nodeById(v, 'protect').acceptBy, '王女士', '不填姓名回落到预约联系人');
  } finally {
    B18.session.role = 'customer';
    autoRole.on = true;
  }
});

test('v1.11 竣工验收两段：全节点已客户验收才能提交 → 客户确认 / 退回 → 重新提交', () => {
  autoRole.on = false;
  try {
    B18.session.role = 'customer';
    officialReady();
    B18.session.role = 'manager';
    confirmOnsiteFlow();
    for (const id of ['mat-paint', 'mat-repair']) { B18.actions.orderPurchase(id); B18.actions.receivePurchase(id); B18.actions.acceptPurchase(id); }
    const order = B18.catalog.BUILD_NODE_ORDER;
    for (const id of order.slice(0, 11)) {
      eq(B18.actions.startNode(id).ok, true, '开始 ' + id);
      eq(B18.actions.finishNode(id).ok, true, '完成 ' + id);
      acceptNode(id);
    }
    eq(B18.actions.startNode('final').ok, true, '开始 final');
    eq(B18.actions.finishNode('final').ok, true, '完成 final');
    ok(B18.store.get().build.finishedAt > 0, '全部完成后写 finishedAt');
    let r = B18.actions.acceptBuild({ by: '张工' });
    eq(r.ok, false, '最后一道工序还没客户验收 → 不能提交竣工验收');
    ok(/等待客户验收/.test(r.error) && /1 道/.test(r.error), r.error);
    acceptNode('final');
    eq(B18.store.get().build.acceptedAt, 0, '逐节点验收完成不等于竣工验收');
    ok(buildView(B18.store.get()).allNodesAccepted);
    r = B18.actions.acceptBuild({ by: '  ' });
    eq(r.ok, false, '提交人必填');
    r = B18.actions.acceptBuild({ by: ' 张工 ', note: ' 请客户确认 ' });
    eq(r.ok, true, '提交竣工验收申请');
    let v = buildView(B18.store.get());
    ok(v.acceptAppliedAt > 0); eq(v.acceptedAt, 0);
    eq(v.acceptBy, '张工'); eq(v.acceptNote, '请客户确认');
    // 客户退回
    B18.session.role = 'customer';
    eq(B18.actions.rejectBuildAccept({ note: ' ' }).ok, false, '退回必须写原因');
    eq(B18.actions.rejectBuildAccept({ note: ' 厨房台面未清洁 ' }).ok, true);
    B18.session.role = 'manager';
    v = buildView(B18.store.get());
    eq(v.acceptAppliedAt, 0, '退回后申请清空');
    eq(v.acceptRejectNote, '厨房台面未清洁');
    eq(v.acceptedAt, 0);
    eq(B18.actions.acceptBuild({ by: '李工' }).ok, true, '退回后可重新提交');
    v = buildView(B18.store.get());
    eq(v.acceptRejectNote, '', '重新提交清退回原因');
    B18.session.role = 'customer';
    eq(B18.actions.rejectBuildAccept({ note: '还说不行' }).ok, true);
    B18.session.role = 'manager';
    eq(B18.actions.acceptBuild({ by: '李工' }).ok, true);
    B18.session.role = 'customer';
    r = B18.actions.confirmBuildAccept({ note: ' 同意 ' });
    eq(r.ok, true, '客户确认竣工验收（姓名回落预约联系人）');
    eq(B18.actions.confirmBuildAccept({}).ok, true, '重复确认幂等');
    eq(B18.actions.confirmBuildAccept({}).already, true);
    B18.session.role = 'manager';
    v = buildView(B18.store.get());
    ok(v.acceptedAt > 0);
    eq(v.acceptedBy, '王女士');
    eq(v.acceptConfirmNote, '同意');
    r = B18.actions.acceptBuild({ by: '张工' });
    eq(r.ok, false, '客户确认后不能再改申请');
    ok(/已由客户确认/.test(r.error), r.error);
    B18.session.role = 'customer';
    eq(B18.actions.rejectBuildAccept({ note: '不确认了' }).ok, false, '客户确认后不能再退回');
    eq(B18.roles.can('admin', 'confirmBuildAccept'), false);
    eq(B18.roles.can('admin', 'rejectBuildAccept'), false);
    eq(B18.roles.can('sales', 'confirmBuildAccept'), false);
  } finally {
    B18.session.role = 'customer';
    autoRole.on = true;
  }
});

test('v1.11 节点备注与退回：备注 ≤200 可清空；客户退回节点会撤回竣工验收申请', () => {
  autoRole.on = false;
  try {
    officialReady();
    B18.session.role = 'manager';
    confirmOnsiteFlow();
    eq(B18.actions.setNodeNote('kickoff', ' 开工前先贴保护 ').ok, true);
    let v = buildView(B18.store.get());
    eq(nodeById(v, 'kickoff').note, '开工前先贴保护');
    eq(B18.actions.setNodeNote('kickoff', '字'.repeat(260)).ok, true);
    eq(B18.store.get().build.nodes[0].note.length, 200, '备注最多 200 字');
    eq(B18.actions.setNodeNote('nope', 'x').ok, false);
    eq(B18.actions.setNodeNote('kickoff', '').ok, true);
    eq(B18.store.get().build.nodes[0].note, '', '可清空');
    eq(B18.roles.can('customer', 'setNodeNote'), false);
    eq(B18.roles.can('admin', 'setNodeNote'), true, '管理员可代行工程管家');
    B18.session.role = 'customer';
    eq(B18.actions.setNodeNote('kickoff', 'x').ok, false, '客户不能写节点备注');
    B18.session.role = 'manager';
    finishAllNodesAccepted();
    eq(B18.actions.acceptBuild({ by: '张工' }).ok, true);
    ok(B18.store.get().build.acceptAppliedAt > 0);
    B18.session.role = 'customer';
    eq(B18.actions.rejectNodeAccept('final', { note: '踢脚线未收口' }).ok, true);
    B18.session.role = 'manager';
    let s = B18.store.get();
    eq(s.build.acceptAppliedAt, 0, '节点退回后竣工验收申请失效');
    eq(s.build.finishedAt, 0, 'finishedAt 清零');
    eq(s.build.nodes.find((n) => n.id === 'final').status, 'doing');
    eq(nodeById(buildView(s), 'final').rejectNote, '踢脚线未收口');
    eq(B18.actions.acceptBuild({ by: '张工' }).ok, false, '退回后不能直接重新提交竣工验收（先返工并重新验收）');
  } finally {
    B18.session.role = 'customer';
    autoRole.on = true;
  }
});

test('v1.11 修改已录入事项：实测 / 待整改（核查单锁定）/ 日报 / 消耗（累计校验）/ 日志', () => {
  autoRole.on = false;
  try {
    officialReady();
    B18.session.role = 'manager';
    const today = B18.quote.build.ymd();
    // 现场实测
    eq(B18.actions.addSiteMeasure({ name: '踢脚线长度', qty: 12, unit: '米', note: '客厅' }).ok, true);
    let mid = B18.store.get().onsiteMeasures[0].id;
    eq(B18.actions.updateSiteMeasure(mid, { name: ' 踢脚线 ', qty: ' 15.5 ', unit: '米', note: ' 客厅 + 过道 ' }).ok, true);
    let m = B18.store.get().onsiteMeasures[0];
    eq(m.name, '踢脚线'); eq(m.qty, 15.5); eq(m.note, '客厅 + 过道');
    eq(B18.actions.updateSiteMeasure(mid, { qty: 0 }).ok, false);
    eq(B18.actions.updateSiteMeasure(mid, { name: '  ' }).ok, false);
    eq(B18.actions.updateSiteMeasure('nope', { qty: 1 }).ok, false);
    eq(B18.store.get().onsiteMeasures[0].qty, 15.5, '非法修改不写状态');
    // 待整改
    eq(B18.actions.addSiteIssue({ title: '墙皮起鼓', place: '主卧', level: 'important', note: '已拍照' }).ok, true);
    let iid = B18.store.get().onsiteIssues[0].id;
    eq(B18.actions.updateSiteIssue(iid, { title: ' 墙皮起鼓（扩大） ', level: 'urgent' }).ok, true);
    let it = B18.store.get().onsiteIssues[0];
    eq(it.title, '墙皮起鼓（扩大）'); eq(it.level, 'urgent'); eq(it.place, '主卧');
    eq(B18.actions.updateSiteIssue(iid, { level: 'hack' }).ok, false);
    eq(B18.actions.updateSiteIssue(iid, { title: '' }).ok, false);
    // 出具核查单后锁定，撤回后可改
    fillOnsiteChecks();
    eq(B18.actions.issueOnsiteReport().ok, true);
    let r = B18.actions.updateSiteMeasure(mid, { qty: 1 });
    eq(r.ok, false, '出具核查单后实测锁定');
    ok(/撤回/.test(r.error), r.error);
    eq(B18.actions.updateSiteIssue(iid, { title: 'x' }).ok, false, '出具核查单后待整改锁定');
    eq(B18.actions.revokeOnsiteReport().ok, true);
    eq(B18.actions.updateSiteMeasure(mid, { qty: 16 }).ok, true, '撤回后可改');
    // 权限
    eq(B18.roles.can('customer', 'updateSiteMeasure'), false);
    eq(B18.roles.can('customer', 'updateSiteIssue'), false);
    eq(B18.roles.can('admin', 'updateSiteMeasure'), true);
    // 进入施工
    confirmOnsiteFlow();
    eq(B18.actions.addDailyReport({ date: today, weather: 'sunny', trade: '油漆工', workers: 2, equipment: 1, work: '墙面找平', issue: '' }).ok, true);
    let rid = B18.store.get().build.reports[0].id;
    eq(B18.actions.updateDailyReport(rid, { workers: '3', work: ' 完成客餐厅墙面找平 ', weather: 'rain', issue: '等材料' }).ok, true);
    let rep = B18.store.get().build.reports[0];
    eq(rep.workers, 3); eq(rep.work, '完成客餐厅墙面找平'); eq(rep.weather, 'rain'); eq(rep.issue, '等材料');
    eq(B18.actions.updateDailyReport(rid, { workers: 99.5 }).ok, false);
    eq(B18.actions.updateDailyReport(rid, { work: ' ' }).ok, false);
    eq(B18.actions.updateDailyReport(rid, { date: '2026-13-99' }).ok, false);
    eq(B18.actions.updateDailyReport('nope', { workers: 1 }).ok, false);
    eq(B18.store.get().build.reports[0].workers, 3, '非法日报修改不写状态');
    // 材料消耗
    acceptAllPurchases();
    let pur = B18.store.get().build.purchase.find((p) => p.id === 'mat-paint');
    eq(B18.actions.addMaterialUse({ purchaseId: 'mat-paint', date: today, qty: 1 }).ok, true);
    let uid = B18.store.get().build.materialUses[0].id;
    eq(B18.actions.updateMaterialUse(uid, { qty: 2, date: today }).ok, true);
    eq(B18.store.get().build.materialUses[0].qty, 2);
    eq(B18.actions.updateMaterialUse(uid, { qty: pur.qty + 1 }).ok, false, '累计不能超过采购量');
    eq(B18.actions.updateMaterialUse(uid, { qty: 0 }).ok, false);
    eq(B18.actions.updateMaterialUse(uid, { date: 'bad' }).ok, false);
    eq(B18.store.get().build.materialUses[0].qty, 2, '非法消耗修改不写状态');
    eq(B18.actions.addMaterialUse({ purchaseId: 'mat-paint', date: today, qty: 1 }).ok, true);
    let uid2 = B18.store.get().build.materialUses[1].id;
    eq(B18.actions.updateMaterialUse(uid2, { qty: pur.qty - 2 }).ok, true, '排除自身后，其余记录已用 2');
    eq(B18.actions.updateMaterialUse(uid2, { qty: pur.qty - 1 }).ok, false, '含自身会超量');
    // 施工日志
    eq(B18.actions.addJournal('日志一').ok, true);
    eq(B18.actions.addJournal('日志二').ok, true);
    eq(B18.actions.updateJournal(0, ' 日志一（改） ').ok, true);
    let j = B18.store.get().journal;
    eq(j[0].text, '日志一（改）'); eq(j.length, 2);
    eq(B18.actions.updateJournal(0, '   ').ok, false);
    eq(B18.actions.updateJournal(9, 'x').ok, false);
    eq(B18.actions.updateJournal(-1, 'x').ok, false);
    eq(B18.store.get().journal[0].text, '日志一（改）');
  } finally {
    B18.session.role = 'customer';
    autoRole.on = true;
  }
});

test('v1.11 合同草稿可修改 / 撤回：金额联动大写与付款节点，日期联动工期，条款 1–8 条，生效后冻结', () => {
  autoRole.on = false;
  try {
    officialReady();
    B18.session.role = 'manager';
    confirmOnsiteFlow();
    B18.session.role = 'sales';
    eq(B18.actions.createContract().ok, true);
    let c = B18.store.get().contract;
    eq(c.terms.length, 5, '生成合同时快照默认 5 条条款');
    eq(c.note, '');
    eq(c.terms[0], B18.quote.contractTerms(c.pendingCount)[0]);
    // 基本字段
    eq(B18.actions.updateContract({ partyA: ' 王女士 ', address: ' 昆明市五华区新地址 ' }).ok, true);
    c = B18.store.get().contract;
    eq(c.partyA, '王女士'); eq(c.address, '昆明市五华区新地址');
    eq(B18.actions.updateContract({ partyA: '  ' }).ok, false);
    eq(B18.actions.updateContract({ partyB: '' }).ok, false);
    eq(B18.actions.updateContract({ contentLabel: '' }).ok, false);
    // 金额 → 大写 + 付款节点联动（不改 order.total）
    const orderTotal = B18.store.get().order.total;
    eq(B18.actions.updateContract({ amount: '1200' }).ok, true);
    c = B18.store.get().contract;
    eq(c.amount, 1200);
    eq(c.amountUpper, B18.quote.moneyUpper(1200));
    deep(c.payPlan.map((p) => p.amount), [360, 360, 360, 120]);
    eq(B18.store.get().order.total, orderTotal, '合同改价不回写下单金额');
    eq(B18.actions.updateContract({ amount: 0 }).ok, false);
    eq(B18.actions.updateContract({ amount: 'abc' }).ok, false);
    eq(B18.actions.updateContract({ amount: 10000001 }).ok, false);
    // 付款比例
    eq(B18.actions.updateContract({ payPlan: [{ name: '签约款', pct: 50 }, { name: '尾款', pct: 40 }] }).ok, false, '比例合计必须 100');
    eq(B18.actions.updateContract({ payPlan: [{ name: '签约款', pct: 50 }, { name: '尾款', pct: 50 }] }).ok, true);
    c = B18.store.get().contract;
    deep(c.payPlan.map((p) => p.amount), [600, 600]);
    eq(B18.actions.updateContract({ payPlan: [] }).ok, false);
    eq(B18.actions.updateContract({ payPlan: [{ name: '', pct: 100 }] }).ok, false);
    eq(B18.actions.updateContract({ payPlan: [1, 2, 3, 4, 5].map((i) => ({ name: '第' + i + '期', pct: 20 })) }).ok, false, '最多 4 期');
    // 日期 → 工期自动算；显式 days 优先
    eq(B18.actions.updateContract({ startDate: '2027-01-01', endDate: '2027-01-10' }).ok, true);
    c = B18.store.get().contract;
    eq(c.days, 10); eq(c.startDate, '2027-01-01'); eq(c.endDate, '2027-01-10');
    eq(B18.actions.updateContract({ startDate: '2027-01-10', endDate: '2027-01-01' }).ok, false, '结束不能早于开始');
    eq(B18.actions.updateContract({ startDate: '2027-13-01' }).ok, false);
    eq(B18.actions.updateContract({ days: 0 }).ok, false);
    eq(B18.actions.updateContract({ days: 366 }).ok, false);
    eq(B18.actions.updateContract({ days: 30, startDate: '2027-02-01', endDate: '2027-02-28' }).ok, true);
    eq(B18.store.get().contract.days, 30, '显式 days 优先');
    // 条款 1–8 条 + 补充说明
    eq(B18.actions.updateContract({ terms: [] }).ok, false);
    eq(B18.actions.updateContract({ terms: ['x', ' '] }).ok, false, '空条款拒绝');
    eq(B18.actions.updateContract({ terms: new Array(9).fill('条款') }).ok, false, '最多 8 条');
    eq(B18.actions.updateContract({ terms: [' 条款一 ', '条款二'] }).ok, true);
    deep(B18.store.get().contract.terms, ['条款一', '条款二']);
    eq(B18.actions.updateContract({ note: ' 补充：周末不施工 ' }).ok, true);
    eq(B18.store.get().contract.note, '补充：周末不施工');
    eq(B18.actions.updateContract({ note: '字'.repeat(260) }).ok, true);
    eq(B18.store.get().contract.note.length, 200, '补充说明最多 200 字');
    // 权限
    eq(B18.roles.can('manager', 'updateContract'), false);
    eq(B18.roles.can('manager', 'revokeContract'), false);
    eq(B18.roles.can('admin', 'updateContract'), true);
    eq(B18.roles.can('admin', 'revokeContract'), true);
    B18.session.role = 'manager';
    eq(B18.actions.updateContract({ partyA: 'x' }).ok, false, '工程管家不能改合同');
    B18.session.role = 'sales';
    // 撤回草稿
    eq(B18.actions.revokeContract().ok, true);
    eq(B18.store.get().contract, null, '撤回后合同清空');
    // 重新生成 → 乙方签 → 客户签 → 生效 → 冻结
    eq(B18.actions.createContract().ok, true);
    eq(B18.actions.signContract('sales', { name: '李业务' }).ok, true);
    B18.session.role = 'customer';
    eq(B18.actions.signContract('owner', { name: '王女士', agree: true }).ok, true);
    eq(B18.store.get().contract.status, 'signed');
    eq(B18.store.get().contract.terms.length, 5, '重新生成的合同回到默认条款');
    B18.session.role = 'sales';
    let r = B18.actions.updateContract({ partyA: 'x' });
    eq(r.ok, false, '生效后不能修改');
    ok(/已生效/.test(r.error), r.error);
    r = B18.actions.revokeContract();
    eq(r.ok, false, '生效后不能撤回');
    ok(/已生效/.test(r.error), r.error);
  } finally {
    B18.session.role = 'customer';
    autoRole.on = true;
  }
});

test('v1.11 存储清洗：节点验收 / 节点备注 / 竣工申请 / 合同条款与补充说明白名单', () => {
  const at = new Date(2026, 11, 28, 10, 0, 0).getTime();
  const dirty = {
    version: 5, templateId: 'official', step: 'updated', scheme: 'cream', onsiteConfirmed: true,
    order: { code: 'DD-20261228-0001', at: at, total: 1080 },
    contract: {
      code: 'HT-20261228-0001', at: at, partyA: '王女士', partyB: '旧改云南家居科技有限公司',
      address: '地址', contentLabel: '客厅', amount: 1080, amountUpper: '壹仟零捌拾元整',
      days: 18, startDate: '2026-12-29', endDate: '2027-01-15',
      payPlan: [{ name: '签约款', pct: 30, amount: 324 }], rows: [], pendingCount: 3,
      terms: ['条款一', ' 条款二 ', '', 5, null, 'x'.repeat(260)], note: 'n'.repeat(260), evil: 1,
      signA: { name: '王女士', at: at }, signB: { name: '李业务', at: at }, status: 'signed', signedAt: at
    },
    build: {
      code: 'SG-20261228-0001', at: at, orderCode: 'DD-20261228-0001', finishedAt: at,
      nodes: B18.catalog.BUILD_NODE_ORDER.map((id, i) => ({
        id, status: 'done', startedAt: at, doneAt: at, progress: 100, doneItems: [],
        note: 'n'.repeat(260), acceptAt: at, acceptBy: 'b'.repeat(40), acceptNote: 'a'.repeat(200), rejectNote: 'r'.repeat(200), evil: 1
      })),
      acceptAppliedAt: at, acceptBy: 'x'.repeat(40), acceptNote: 'y'.repeat(200),
      acceptedAt: at, acceptedBy: 'z'.repeat(40), acceptConfirmNote: 'c'.repeat(200), acceptRejectNote: 'q'.repeat(200),
      purchase: [], progressEntries: [], reports: [], materialUses: [], rates: { labor: null, equipment: null, material: {} }, evil: 1
    }
  };
  const B = boot(makeStorage({ [key]: JSON.stringify(dirty) }));
  const s = B.store.get();
  eq(s.contract.terms.length, 4, '空字符串 / null 条款丢弃，数字转文本保留，超长截到 200');
  eq(s.contract.terms[1], '条款二', '条款去首尾空白');
  deep(s.contract.terms.map((t) => t.length), [3, 3, 1, 200]);
  eq(s.contract.note.length, 200, '补充说明 ≤200');
  ok(!('evil' in s.contract), '合同未知字段丢弃');
  const n0 = s.build.nodes[0];
  eq(n0.note.length, 200, '节点备注 ≤200');
  eq(n0.acceptBy.length, 30, '节点验收人 ≤30');
  eq(n0.acceptNote.length, 120, '节点验收备注 ≤120');
  eq(n0.rejectNote.length, 120, '节点退回原因 ≤120');
  ok(n0.acceptAt > 0, '节点验收时间保留');
  ok(!('evil' in n0), '节点未知字段丢弃');
  eq(s.build.acceptBy.length, 30);
  eq(s.build.acceptNote.length, 120);
  eq(s.build.acceptedBy.length, 30);
  eq(s.build.acceptConfirmNote.length, 120);
  eq(s.build.acceptRejectNote.length, 120);
  ok(s.build.acceptAppliedAt > 0 && s.build.acceptedAt > 0, '竣工申请与确认时间保留');
  ok(!('evil' in s.build), '施工单未知字段丢弃');
  // 旧合同（无 terms / note）读取后回落为空，由渲染端用默认 5 条
  const old = JSON.parse(JSON.stringify(dirty));
  delete old.contract.terms; delete old.contract.note;
  delete old.build.nodes[0].acceptAt; delete old.build.acceptAppliedAt; delete old.build.acceptedBy;
  const B2 = boot(makeStorage({ [key]: JSON.stringify(old) }));
  const s2 = B2.store.get();
  deep(s2.contract.terms, []);
  eq(s2.contract.note, '');
  eq(s2.build.nodes[0].acceptAt, 0);
  eq(s2.build.acceptAppliedAt, 0);
  eq(s2.build.acceptedBy, '');
});

/* ================= v1.12：暂估单单价列演示预设 ================= */

test('v1.12 单价预设：项目库 25 项 + 改造范围 3 个整包都有正数演示单价；选中写回价格并重算', () => {
  const defs = B18.catalog.PRICE_PRESETS;
  ok(defs && typeof defs === 'object', 'PRICE_PRESETS 已导出');
  B18.catalog.LIBRARY.forEach((it) => {
    const d = defs[it.id];
    ok(!!d, '预设：有项目库项 ' + it.id);
    ok(Array.isArray(d.prices) && d.prices.length >= 4, it.id + ' 至少 4 个演示单价');
    ok(d.prices.every((p) => typeof p === 'number' && isFinite(p) && p > 0), it.id + ' 单价全为正数');
    eq(d.unit, it.defaultUnit, it.id + ' 菜单单位与项目库默认单位一致');
    deep(d.prices.slice().sort((a, b) => a - b), d.prices.slice(), it.id + ' 预设单价升序');
  });
  ['kitchen_redo', 'bath_redo', 'mep_full_redo'].forEach((id) => {
    ok(defs[id] && defs[id].prices.length >= 4 && defs[id].prices.every((p) => p > 0), '整包 ' + id + ' 也有演示单价预设');
  });
  // 官方样例口径不被预设改动：未选预设时仍 960 / 待核查 3 项
  const B = boot(makeStorage({}));
  const t0 = B.quote.totals(B.store.get());
  eq(t0.officialTotal, 960);
  eq(t0.officialPending, 3);
  // 选中预设 40 元/㎡：墙面涂刷 32 × 40 = 1280，进入 officialEdits 并能还原
  B.actions.updateItem('paint', { price: '40' });
  const s1 = B.store.get();
  eq(s1.officialEdits.paint.price, 40);
  eq(B.quote.totals(s1).officialTotal, 1280);
  B.actions.resetOfficialItem('paint');
  eq(B.quote.totals(B.store.get()).officialTotal, 960);
  // 扩展行：局部改 · 卧室 · 整间重做，第一个项目选中预设 35 → 24 × 35 = 840，其余 5 项仍待核价
  B.actions.applyScope({ kind: 'partial', room: 'bedroom', extent: 'redo' });
  const first = B.store.get().customItems[0];
  eq(first.itemId, 'wall_paint');
  eq(first.price, null);
  B.actions.updateItem(first.id, { price: '35' });
  const s2 = B.store.get();
  const row = B.quote.rows(s2).filter((r) => r.id === first.id)[0];
  eq(s2.customItems[0].price, 35);
  eq(row.amount, 840);
  eq(B.quote.totals(s2).total, 840);
  eq(B.quote.totals(s2).pendingCount, 5);
});


console.log('\n' + passed + ' test groups passed, ' + assertions + ' assertions.');
if (failures.length) {
  console.error('\nFAILED ' + failures.length + ' group(s):');
  failures.forEach((x) => console.error('  - ' + x));
  process.exit(1);
}

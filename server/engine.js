'use strict';

// B18 旧改云 · 演示后端引擎：
// 用 node:vm 在沙箱里加载前端同一套 roles/catalog/contract/data/calc/store/actions，
// 内存 localStorage 包住该订单的 storage_json（与浏览器 localStorage 的两个键同构），
// 所以后端执行的动作和前端本地演示完全同构，不重写业务规则。
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const STORAGE_KEY = 'b18' + '.demo' + '.v1';
const SCRIPTS = [
  'assets/js/catalog.js',
  'assets/js/contract.js',
  'assets/js/roles.js',
  'assets/js/data.js',
  'assets/js/calc.js',
  'assets/js/store.js',
  'assets/js/actions.js'
];
// v1.10：不再在 require 时一次性编译 —— 每次进引擎前按 7 个脚本的 mtimeMs + size 判断是否要重编译，
// 这样改完前端脚本（actions / roles / calc …）不用重启后端，也不会再出现「页面是新的、接口逻辑是旧的」。
// 复杂度：每个请求 7 次 stat（微秒级）；只有真的改过文件才重编译。
let SOURCES = [];
let loadedSig = '';
let loadedAtMs = 0;
let rolesRef = null;
let actionNames = null;

function scriptsSig() {
  return SCRIPTS.map((rel) => {
    try {
      const st = fs.statSync(path.join(ROOT, rel));
      return rel + ':' + st.mtimeMs + ':' + st.size;
    } catch (err) { return rel + ':missing'; }
  }).join('|');
}

function ensureFresh() {
  const sig = scriptsSig();
  if (SOURCES.length && sig === loadedSig) return;
  SOURCES = SCRIPTS.map((rel) => new vm.Script(fs.readFileSync(path.join(ROOT, rel), 'utf8'), { filename: rel }));
  loadedSig = sig;
  loadedAtMs = Date.now();
  rolesRef = null;
  actionNames = null;
}

function makeStorage(initial) {
  const data = Object.assign({}, initial || {});
  return {
    getItem(k) { return Object.prototype.hasOwnProperty.call(data, k) ? data[k] : null; },
    setItem(k, v) { data[k] = String(v); },
    removeItem(k) { delete data[k]; },
    dump() { return data; }
  };
}

function boot(storage) {
  ensureFresh();
  const sandbox = { console, localStorage: storage, Date };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  for (const s of SOURCES) s.runInContext(sandbox);
  return sandbox.window.B18;
}

// storage_json = JSON.stringify({ state: "<state json>", undo: "<undo stack json>" | null })
function loadStorage(storageJson) {
  let obj = {};
  try { obj = storageJson ? JSON.parse(storageJson) : {}; } catch (err) { obj = {}; }
  const init = {};
  if (obj && obj.state) init[STORAGE_KEY] = typeof obj.state === 'string' ? obj.state : JSON.stringify(obj.state);
  if (obj && obj.undo) init[STORAGE_KEY + '.undo'] = typeof obj.undo === 'string' ? obj.undo : JSON.stringify(obj.undo);
  return makeStorage(init);
}

function dumpStorage(storage) {
  const d = storage.dump();
  return JSON.stringify({ state: d[STORAGE_KEY] || null, undo: d[STORAGE_KEY + '.undo'] || null });
}

// 跑一个动作：role 写进 B18.session，action 走 actions 里的同一套角色守卫与校验。
function runAction(storageJson, role, action, args) {
  const storage = loadStorage(storageJson);
  let B18;
  try { B18 = boot(storage); } catch (err) { return { ok: false, error: '引擎启动失败：' + err.message, storage: storageJson }; }
  B18.session.role = role;
  if (!B18.actions || typeof B18.actions[action] !== 'function') return { ok: false, error: '没有这个动作：' + action, storage: storageJson };
  let result;
  try {
    result = B18.actions[action].apply(null, Array.isArray(args) ? args : []);
  } catch (err) {
    return { ok: false, error: '动作执行失败：' + err.message, storage: storageJson };
  }
  const ok = !!(result && result.ok !== false);
  return {
    ok: ok,
    result: result,
    error: result && result.error ? result.error : undefined,
    state: B18.store.get(),
    undo: B18.store.undoInfo(),
    storage: dumpStorage(storage),
    changed: ok
  };
}

// 只做归一化（/api/sync：客户系统本地先算，服务端按同一套 normalize 清洗后落库）。
function normalize(state) {
  const storage = makeStorage({});
  const B18 = boot(storage);
  if (state && typeof state === 'object') storage.setItem(STORAGE_KEY, JSON.stringify(state));
  // 重新 boot 让 store.read() 走 normalize
  const B18b = boot(storage);
  const s = B18b.store.get();
  return { state: s, code: s.order && s.order.code ? s.order.code : null };
}

// 角色复核（服务端自己再查一遍，不信任客户端）；ensureFresh() 在脚本变更时已把 rolesRef 清空。
function roles() {
  ensureFresh();
  if (!rolesRef) { const B18 = boot(makeStorage({})); rolesRef = B18.roles; }
  return rolesRef;
}
// 只有 actions.js 里真实导出的动作才放行：roles.can() 对「未列出的动作」默认放行（undo / resetDemo），
// 接口层不能把未列出的任意字符串（比如拼错的、伪造的 action）当成合法动作记进流水。
function knownAction(action) {
  ensureFresh();
  if (!actionNames) { const B18 = boot(makeStorage({})); actionNames = new Set(Object.keys(B18.actions || {})); }
  return actionNames.has(action);
}
function can(role, action) { return knownAction(action) && roles().can(role, action); }
function deny(role, action) {
  if (!knownAction(action)) return '没有这个动作：' + action;
  const r = roles();
  return '此操作需由「' + r.need(action) + '」完成（当前角色：' + r.label(role) + '）';
}

// 订单摘要（列表 / 工作台 KPI）：同一套 calc 视图派生
function analyze(storageJson) {
  const storage = loadStorage(storageJson);
  let B18;
  try { B18 = boot(storage); } catch (err) { return null; }
  const s = B18.store.get();
  const view = s.build ? B18.quote.build.view(s) : null;
  const totals = B18.quote.totals(s);
  let current = '';
  let late = 0;
  let progress = 0;
  if (view) {
    progress = view.pct;
    const doing = view.nodes.filter((n) => n.status === 'doing')[0];
    const firstTodo = view.nodes.filter((n) => n.status !== 'done')[0];
    current = doing ? doing.name : (firstTodo ? firstTodo.name : '已完工');
    late = view.nodes.filter((n) => n.lateDays > 0).length;
  }
  return {
    state: s,
    undo: B18.store.undoInfo(),
    view: view,
    totals: totals,
    summary: {
      code: s.order && s.order.code ? s.order.code : null,
      step: s.step,
      amount: s.order ? s.order.total : 0,
      appointment: s.appointment ? {
        code: s.appointment.code || '', status: s.appointment.status || 'pending',
        date: s.appointment.date || '', slot: s.appointment.slot || '',
        address: s.appointment.address || '', contact: s.appointment.contact || '',
        assignee: s.appointment.assignee || '', assigneeRole: s.appointment.assigneeRole || ''
      } : null,
      contract: s.contract ? { code: s.contract.code, status: s.contract.status, amount: s.contract.amount, days: s.contract.days, hasA: !!s.contract.signA, hasB: !!s.contract.signB } : null,
      onsiteConfirmed: s.onsiteConfirmed === true,
      onsite: (() => {
        const r = s.onsiteReport || null;
        const g = s.onsiteSign || {};
        const owner = !!(g.owner && String(g.owner).trim());
        const inspector = !!(g.inspector && String(g.inspector).trim());
        const agreed = g.agreed === true;
        return {
          reportCode: r ? r.code : '', issued: !!r,
          ownerSigned: owner, inspectorSigned: inspector, agreed: agreed,
          ready: !!(r && owner && inspector && agreed),
          confirmed: s.onsiteConfirmed === true
        };
      })(),
      build: view ? {
        code: view.code, pct: progress, done: view.done, total: view.total,
        current: current, late: late, finishedAt: view.finishedAt || 0, acceptedAt: view.acceptedAt || 0,
        purchaseAccepted: view.accepted, purchaseTotal: view.purchaseTotal
      } : null,
      cost: view ? { budget: view.cost.budget, totalCost: view.cost.totalCost, materialCost: view.cost.materialCost, laborCost: view.cost.laborCost, equipmentCost: view.cost.equipmentCost } : null,
      updatedAt: s.updatedAt || 0
    }
  };
}

// v1.10：/api/health 用 —— 版本取自已加载引擎里的 B18.version（与 contract.js 同一份），不再手写。
function version() { return boot(makeStorage({})).version || ''; }
function loadedAt() { ensureFresh(); return loadedAtMs; }

module.exports = { STORAGE_KEY, boot, makeStorage, loadStorage, dumpStorage, runAction, normalize, can, deny, analyze, version, loadedAt };

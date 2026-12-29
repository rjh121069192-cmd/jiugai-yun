// B18 管理系统（admin.html）验收：真实 Node 后端（临时 SQLite）+ 本机 Chrome headless + CDP。
// 运行：node tests/admin.e2e.mjs
// 覆盖（v1.8）：登录页（只有 3 个独立员工账号，customer 登不进）→ 业务员「预约详情 → 确定预约并安排上门人员」→
//       管理员在预约详情改派上门人员 → 业务员生成合同 / 签乙方 →
//       工程管家现场确认 / 12 道工序 / 施工项 / 采购 → 共用访客签甲方 → 合同生效解锁施工 → 管理员只读看板与 3 个员工账号 →
//       375 窄屏无横向溢出 → 客户系统联机模式（免登录自动成为共用访客，不再有登录卡）。
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const { open } = require(path.join(root, 'server', 'db.js'));
const seed = require(path.join(root, 'server', 'seed.js'));
const { createServer } = require(path.join(root, 'server', 'server.js'));

const chrome = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const cdpPort = 9500 + Math.floor(Math.random() * 400);
const runId = Date.now();
const profile = path.join(os.tmpdir(), 'b18-admin-e2e-' + runId);
const dbFile = path.join(os.tmpdir(), 'b18-admin-e2e-' + runId + '.db');
const shotDir = path.join(root, '.tmp-e2e');
fs.mkdirSync(shotDir, { recursive: true });

let failures = 0;
let checks = 0;
function ok(cond, label, extra) {
  checks += 1;
  if (cond) console.log('  ok  ' + label);
  else { failures += 1; console.error('FAIL  ' + label + (extra === undefined ? '' : ' :: ' + JSON.stringify(extra))); }
}
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

/* ---------- 后端：临时库 + 随机端口 ---------- */
const db = open(dbFile);
seed.seed(db);
const server = createServer(db);
await new Promise((res) => server.listen(0, '127.0.0.1', res));
const base = 'http://127.0.0.1:' + server.address().port;

async function apiCall(method, p, body, cookie) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (cookie) headers['Cookie'] = cookie;
  const res = await fetch(base + p, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const setCookie = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
  let json = null;
  try { json = await res.json(); } catch (err) { json = null; }
  return { status: res.status, body: json, cookie: setCookie[0] ? setCookie[0].split(';')[0] : '' };
}

/* ---------- Chrome headless + CDP ---------- */
const chromeProc = spawn(chrome, [
  '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
  '--remote-debugging-port=' + cdpPort, '--user-data-dir=' + profile,
  '--window-size=1440,1100', 'about:blank'
], { stdio: 'ignore' });

let ws;
const pending = new Map();
let seq = 0;
let externalRequests = [];
let consoleErrors = [];

function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function waitJson(url, timeout = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    try { const r = await fetch(url); if (r.ok) return await r.json(); } catch (e) {}
    await sleep(150);
  }
  throw new Error('DevTools endpoint timeout: ' + url);
}
async function connect() {
  const list = await waitJson('http://127.0.0.1:' + cdpPort + '/json/list');
  const target = list.find((t) => t.type === 'page');
  if (!target) throw new Error('no page target');
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id) {
      const p = pending.get(msg.id);
      if (!p) return;
      pending.delete(msg.id);
      if (msg.error) p.reject(new Error(msg.error.message)); else p.resolve(msg.result);
      return;
    }
    if (msg.method === 'Runtime.exceptionThrown') {
      const d = msg.params.exceptionDetails;
      consoleErrors.push('exception: ' + (d.exception?.description || d.text));
    }
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      consoleErrors.push('console.error: ' + msg.params.args.map((a) => a.value ?? a.description ?? '').join(' '));
    }
    if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') {
      const t = msg.params.entry.text || '';
      // 登录页探测 /api/auth/me 的 401 是预期结果（未登录），不算脚本错误
      if (/status of 401/.test(t)) return;
      consoleErrors.push('log: ' + t);
    }
    if (msg.method === 'Network.requestWillBeSent') {
      const u = msg.params.request.url;
      if (/^https?:\/\//i.test(u) && !u.startsWith(base + '/')) externalRequests.push(u);
    }
  });
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Log.enable');
  await send('Network.enable');
}

async function evaluate(expression) {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true });
  if (r.exceptionDetails) {
    throw new Error('evaluate failed: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text) + ' :: ' + expression.slice(0, 140));
  }
  return r.result.value;
}
async function waitFor(expression, label, timeout = 6000) {
  const start = Date.now();
  let last;
  while (Date.now() - start < timeout) {
    try { last = await evaluate(expression); if (last) return last; } catch (e) { last = e.message; }
    await sleep(120);
  }
  throw new Error('waitFor timeout: ' + label + ' :: ' + JSON.stringify(last));
}
async function click(selector, label) {
  const hit = await evaluate('(function(){var el=document.querySelector(' + JSON.stringify(selector) + '); if(!el) return false; el.click(); return true;})()');
  if (!hit) throw new Error('click target missing: ' + selector + ' (' + label + ')');
  await sleep(240);
}
// 登录卡下方角色按钮：点一下只自动填入账号+密码，再由登录按钮提交。
async function demoLogin(role, label) {
  await click('[data-admin-user="' + role + '"]', label + ' · 点角色按钮');
  const filled = await evaluate('(function(){var u=document.getElementById("admin-username"),p=document.getElementById("admin-password");return !!u && !!p && u.value===' + JSON.stringify(role) + ' && p.value==="b18demo";})()');
  ok(filled, label + '：点角色按钮自动填入账号和密码');
  await click('[data-admin-login]', label + ' · 点登录');
}
async function shot(name) {
  const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  fs.writeFileSync(path.join(shotDir, name + '.png'), Buffer.from(r.data, 'base64'));
}
async function text(selector) {
  return await evaluate('(function(){var el=document.querySelector(' + JSON.stringify(selector) + '); return el ? el.innerText : "";})()');
}
// 在表达式里引用选择器：JSON.stringify 避免引号转义问题
const q = (sel) => 'document.querySelector(' + JSON.stringify(sel) + ')';
const stateAttr = (sel, name) => '(' + q(sel) + ' ? ' + q(sel) + '.getAttribute(' + JSON.stringify(name) + ') : null)';

/* ---------- 主流程 ---------- */
async function main() {
  // 1) 预置：共用访客（/api/guest/actions，免登录）选色 → 暂估 → 预约 → 下单
  let r = await apiCall('POST', '/api/guest/actions', { action: 'selectScheme', args: ['cream'] });
  ok(r.status === 200 && r.body.ok === true, 'API：共用访客选配色 cream（免登录 /api/guest/actions）');
  await apiCall('POST', '/api/guest/actions', { action: 'generateEstimate', args: [] });
  const apptPhone = ['139', '0013', '9000'].join('');
  r = await apiCall('POST', '/api/guest/actions', { action: 'bookAppointment', args: [{ date: '2026-12-29', slot: '上午 9:00–12:00', address: '昆明市五华区演示路 18 号', contact: '访客', phone: apptPhone, note: '保留木地板，期望两周内完成', houseType: 'whole', area: 72, residents: 'yes', keepFloor: true, deadline: 'twoweeks' }] });
  ok(r.status === 200 && r.body.ok === true && r.body.state.appointment.phone === apptPhone, 'API：访客提交预约（含手机号 / 备注 / 房屋情况，待确认）');
  r = await apiCall('POST', '/api/guest/actions', { action: 'placeOrder', args: [] });
  ok(r.status === 200 && r.body.ok === true && r.body.state.order.total === 960, 'API：访客下单，金额 960 冻结');
  const orderId = (await apiCall('GET', '/api/guest/state')).body.id;
  ok(orderId > 0, 'API：共用访客订单 id = ' + orderId);
  ok((await apiCall('POST', '/api/auth/login', { username: 'customer', password: 'b18demo' })).status === 401, 'API：旧 customer 账号已不存在，登录 401');
  ok((await apiCall('POST', '/api/auth/login', { username: 'guest', password: 'b18demo' })).status === 401, 'API：访客不能登录管理系统（401）');
  const row = '[data-appt-row="' + orderId + '"]';
  const crow = '[data-contract-row="' + orderId + '"]';
  const srow = '[data-site-row="' + orderId + '"]';

  await connect();
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1100, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: base + '/admin.html' });
  await waitFor("document.readyState==='complete' && !!document.querySelector('#admin-login-form')", 'admin login rendered');
  ok((await evaluate('document.title')).includes('管理系统'), '管理系统标题：' + (await evaluate('document.title')));
  ok((await text('body')).includes('装修业务员 / 工程管家 / 管理员登录'), '登录卡说明值班角色');
  ok(await evaluate('!!document.querySelector(\'[data-admin-user="sales"]\') && !!document.querySelector(\'[data-admin-user="manager"]\') && !!document.querySelector(\'[data-admin-user="admin"]\')'), '登录卡 3 个演示账号快捷按钮');
  // 错误密码留在登录页
  await evaluate("(function(){document.getElementById('admin-username').value='sales';document.getElementById('admin-password').value='wrong';document.getElementById('admin-login-form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));})()");
  await waitFor("document.querySelector('[data-admin-error]') && document.querySelector('[data-admin-error]').hidden === false", 'wrong password error');
  ok((await text('[data-admin-error]')).includes('账号或密码不对'), '错误密码提示：' + (await text('[data-admin-error]')));
  // v1.7：原 customer 账号不能再登录管理系统，也不再出现「当前登录的是客户账号」提示
  await evaluate("(function(){document.getElementById('admin-username').value='customer';document.getElementById('admin-password').value='b18demo';document.getElementById('admin-login-form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));})()");
  await sleep(450);
  ok(await evaluate('!!document.querySelector("#admin-login-form")'), 'customer 登录被拒绝：仍停在登录卡');
  ok(!(await text('body')).includes('当前登录的是客户账号'), '不再出现「当前登录的是客户账号」提示');
  ok((await text('[data-admin-error]')).includes('账号或密码不对'), 'customer 登录提示：账号或密码不对');
  await shot('a01-admin-login');
  // 角色按钮只负责自动填入账号和密码，不直接提交登录：逐个点一遍核对输入框内容。
  for (const role of ['sales', 'manager', 'admin']) {
    await click('[data-admin-user="' + role + '"]', role + ' 自动填入');
    const v = await evaluate('(function(){var u=document.getElementById("admin-username"),p=document.getElementById("admin-password"),a=document.querySelector(".admin-demo-btn.is-active");return {u:u?u.value:"",p:p?p.value:"",active:a?a.getAttribute("data-admin-user"):null,form:!!document.querySelector("#admin-login-form"),err:(function(){var e=document.querySelector("[data-admin-error]");return !e||e.hidden;})()};})()');
    ok(v.u === role && v.p === 'b18demo' && v.active === role && v.form && v.err, '点「' + role + '」自动填入账号和密码，且不自动提交', v);
  }

  /* ---------- 2) 装修业务员：列表 → 预约详情 → 确定预约并安排上门人员（默认张工） ---------- */
  await demoLogin('sales', 'sales demo login');
  await waitFor("!!document.querySelector('[data-admin-user-name]') && document.querySelector('[data-admin-user-name]').innerText.indexOf('李顾问') >= 0", 'sales logged in');
  ok((await text('[data-admin-role]')) === '装修业务员', '顶栏显示当前角色：装修业务员');
  await waitFor("!!document.querySelector('[data-dashboard-todos]')", 'sales dashboard');
  const dash = await text('[data-dashboard-todos]');
  ok(dash.includes('访客') && dash.includes('预约待确认'), '工作台待办列访客预约待确认');
  ok((await text('#admin-main')).includes('由装修业务员 / 管理员确认并安排上门'), '工作台 KPI 提示：由装修业务员 / 管理员确认并安排上门');
  await shot('a02-admin-sales-dashboard');
  await click('[data-nav="appointments"]', 'nav appointments');
  await waitFor("!!document.querySelector('[data-appt-table]')", 'appointments table');
  ok((await evaluate(stateAttr(row, 'data-appt-status') + ' === "pending"')), '预约行状态为待确认');
  ok((await text(row)).includes('查看 · 确定预约'), '列表操作：查看 · 确定预约 入口');
  ok((await evaluate(q(row + ' td[data-appt-assignee-cell]') + '.innerText.trim() === "—"')), '未确认时列表上门人员为 —');
  const apptLink = row + ' a[href="#/appointments/' + orderId + '"]';
  ok(await evaluate('!!document.querySelector(' + JSON.stringify(apptLink) + ')'), '列表有进入预约详情的链接');
  await click(apptLink, '进入预约详情');
  await waitFor("location.hash==='#/appointments/" + orderId + "' && !!document.querySelector('[data-appt-card=\"info\"]')", 'appointment detail rendered');
  ok((await evaluate('document.querySelector("[data-appt-detail-status]").getAttribute("data-appt-detail-status")')) === 'pending', '预约详情：状态待确认');
  const detailText = await text('#admin-main');
  ok(detailText.includes('YY-') && detailText.includes('2026-12-29 上午 9:00–12:00'), '预约详情：预约编号与上门时间');
  ok(detailText.includes('访客') && detailText.includes('昆明市五华区演示路 18 号'), '预约详情：联系人与上门地址');
  ok(detailText.includes(apptPhone), '预约详情：手机号 ' + apptPhone);
  ok(detailText.includes('保留木地板，期望两周内完成'), '预约详情：备注');
  ok(detailText.includes('整屋翻新') && detailText.includes('72 平方米') && detailText.includes('有人居住') && detailText.includes('两周内') && detailText.includes('要保留'), '预约详情：房屋类型 / 面积 / 居住状态 / 期望完工 / 木地板');
  ok(detailText.includes('客户勾选的上门前准备'), '预约详情：上门前准备区块');
  const selInfo = await evaluate("(function(){var s=document.getElementById('admin-appt-assignee');return s?{value:s.value,options:Array.prototype.map.call(s.options,function(o){return o.textContent;}),disabled:s.disabled}:null;})()");
  ok(selInfo && selInfo.value === 'manager|张工' && selInfo.options.join('|') === '张工 · 工程管家|李顾问 · 装修业务员' && !selInfo.disabled, '预约详情：上门人员下拉默认张工（工程管家），可选李顾问（装修业务员）', selInfo);
  const confirmBtn = '[data-appt-card="dispatch"] [data-action="confirmAppointment"]';
  ok(await evaluate(q(confirmBtn) + '.disabled === false && ' + q(confirmBtn) + '.innerText.indexOf("确定预约并安排上门") >= 0'), '业务员可点「确定预约并安排上门」');
  await shot('a03a-admin-appt-detail-pre');
  await click(confirmBtn, '确定预约并安排上门（张工）');
  await waitFor("document.querySelector('[data-appt-detail-status]') && document.querySelector('[data-appt-detail-status]').getAttribute('data-appt-detail-status') === 'confirmed'", 'appointment confirmed in detail');
  await waitFor("document.querySelector('[data-appt-detail-assignee]') && document.querySelector('[data-appt-detail-assignee]').innerText.indexOf('张工') >= 0", 'assignee shown in detail');
  const detailConfirmed = await text('#admin-main');
  ok(detailConfirmed.includes('已确定预约 · 待现场核查'), '详情确定后：状态已确定预约 · 待现场核查');
  ok(detailConfirmed.includes('李顾问') && detailConfirmed.includes('已确定预约'), '详情确定后：展示确认人李顾问');
  ok(detailConfirmed.includes('张工 · 工程管家'), '详情确定后：上门人员 张工 · 工程管家');
  ok((await evaluate(q(confirmBtn) + '.innerText')).includes('改派上门人员'), '已安排后按钮变「改派上门人员」');
  await shot('a03b-admin-appt-detail-confirmed');
  await click('a[href="#/appointments"]', '返回预约确认列表');
  await waitFor("!!document.querySelector('[data-appt-table]') && " + stateAttr(row, 'data-appt-status') + ' === "confirmed"', 'appointment confirmed in list');
  ok((await text(row)).includes('张工 · 工程管家'), '列表上门人员列显示 张工 · 工程管家');
  ok((await text(row)).includes('已确定预约'), '确定后行状态：已确定预约 · 待现场核查');
  ok((await text(row)).includes('查看 · 改派'), '已确认列表操作：查看 · 改派');
  await shot('a03-admin-appt-confirmed');
  // 业务员看账号页：只提示仅管理员可查看
  await click('[data-nav="accounts"]', 'nav accounts (sales)');
  await waitFor("!!document.querySelector('[data-role-matrix]')", 'role matrix');
  ok((await text('#admin-main')).includes('仅管理员可查看全部账号'), '业务员看账号页：仅管理员可查看全部账号');
  ok(await evaluate('!document.querySelector("[data-account-table]")'), '业务员看不到账号表');
  await click('[data-logout]', 'sales logout');
  await waitFor("!!document.querySelector('#admin-login-form')", 'login after sales logout');
  ok(true, '退出后回到登录卡');

  /* ---------- 2b) 管理员：预约详情可查看、可改派上门人员 ---------- */
  await demoLogin('admin', 'admin login for dispatch');
  await waitFor("!!document.querySelector('[data-admin-user-name]') && document.querySelector('[data-admin-user-name]').innerText.indexOf('管理员') >= 0", 'admin logged in for dispatch');
  await click('[data-nav="appointments"]', 'nav appointments (admin)');
  await waitFor("!!document.querySelector('[data-appt-table]')", 'appointments table (admin)');
  ok((await text(row)).includes('张工 · 工程管家'), '管理员列表看到上门人员 张工');
  await click(row + ' a[href="#/appointments/' + orderId + '"]', '管理员进入预约详情');
  await waitFor("!!document.querySelector('[data-appt-card=\"dispatch\"]')", 'admin appointment detail');
  ok((await evaluate('document.getElementById("admin-appt-assignee").value')) === 'manager|张工', '管理员看到当前上门人员预选 张工');
  const btnAdmin = '[data-appt-card="dispatch"] [data-action="confirmAppointment"]';
  ok(await evaluate(q(btnAdmin) + '.disabled === false && ' + q(btnAdmin) + '.innerText.indexOf("改派上门人员") >= 0'), '管理员可操作「改派上门人员」');
  await evaluate("(function(){var s=document.getElementById('admin-appt-assignee');s.value='sales|李顾问';s.dispatchEvent(new Event('change',{bubbles:true}));return true;})()");
  await click(btnAdmin, '管理员改派上门人员为李顾问');
  await waitFor("document.querySelector('[data-appt-detail-assignee]') && document.querySelector('[data-appt-detail-assignee]').innerText.indexOf('李顾问') >= 0", 'assignee changed to 李顾问');
  const afterReassign = await text('#admin-main');
  ok(afterReassign.includes('李顾问 · 装修业务员'), '管理员改派成功：上门人员 李顾问 · 装修业务员');
  ok(afterReassign.includes('管理员'), '管理员改派成功：安排人显示管理员');
  await shot('a03c-admin-appt-reassigned');
  // 375：预约详情无横向溢出
  await send('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 1, mobile: true });
  await sleep(250);
  const am = await evaluate('({sw:document.documentElement.scrollWidth, iw:window.innerWidth, body:document.body.scrollWidth})');
  ok(am.sw <= am.iw + 1 && am.body <= am.iw + 1, '375 预约详情无横向溢出 (' + am.sw + '/' + am.body + ' vs ' + am.iw + ')', am);
  await shot('a03d-admin-appt-detail-mobile');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1100, deviceScaleFactor: 1, mobile: false });
  await click('[data-logout]', 'admin logout after dispatch');
  await waitFor("!!document.querySelector('#admin-login-form')", 'login after admin dispatch logout');

  /* ---------- 3) 工程管家：现场确认 → 施工单 12 道工序 ---------- */
  await demoLogin('manager', 'manager demo login');
  await waitFor("!!document.querySelector('[data-admin-user-name]') && document.querySelector('[data-admin-user-name]').innerText.indexOf('张工') >= 0", 'manager logged in');
  await click('[data-nav="sites"]', 'nav sites (manager)');
  await waitFor("!!document.querySelector('[data-site-table]')", 'sites table');
  ok((await text(srow)).includes('访客'), '工地行显示访客');
  await click('[data-open-site="' + orderId + '"]', 'open site detail');
  await waitFor('!!' + q('[data-card="onsite"]'), 'site detail rendered');
  ok((await text('[data-detail-code]')).includes('DD-'), '详情页显示订单号');
  ok((await text('[data-card="nodes"]')).includes('现场核查确认后生成施工单'), '现场确认前：施工工序未生成');
  // v1.9 现场核查三步：未出具 → 出具核查单 → 双方确认 → 更新报价
  ok((await text('[data-card="onsite"]')).includes('未出具核查单'), '现场核查卡：阶段未出具核查单');
  ok(await evaluate(q('[data-card="onsite"] [data-action="issueOnsiteReport"]') + '.disabled === true'), '未填全核查表：出具核查单禁用');
  ok(await evaluate('!document.querySelector(\'[data-card="onsite"] [data-action="confirmOnsite"]\')'), '未出具核查单：还没有「双方确认并更新报价」按钮');
  // v1.10：页头流程条 + 阶段派生 + 「↺ 回退上一步」
  ok(await evaluate('document.querySelector(\'[data-admin-flow] [data-flow-step="onsite"]\').classList.contains("is-current")'), 'v1.10：页头 4 步条（现场核查 → 合同签订 → 采购施工 → 竣工验收）当前在第 1 步');
  ok((await text('[data-detail-stage]')) === '待现场核查', 'v1.10：流程阶段按状态派生 → 待现场核查');
  ok(!!(await evaluate('document.querySelector(\'[data-action="undo"]\')')), 'v1.10：详情页头有「↺ 回退上一步」按钮');
  // v1.10：管理端现场核查录入区（未出具前可编辑）：现场信息 / 核查表 8 行 / 实测 / 待整改 / 官方修补预览
  ok(await evaluate('!!document.querySelector("[data-onsite-editor]")'), 'v1.10：工地详情有现场核查录入区');
  ok((await evaluate('document.querySelectorAll("[data-onsite-check-row]").length')) === 8, 'v1.10：官方模板 8 行核查表每行可录结论');
  ok((await evaluate('document.querySelectorAll("[data-onsite-info]").length')) === 4, 'v1.10：现场信息 4 个字段（核查日期 / 天气 / 在场人员 / 可施工日期）');
  ok(await evaluate('!!document.querySelector("[data-onsite-check=\\"paint\\"][value=\\"fix\\"]")'), 'v1.10：核查表每行三态（正常 / 需处理 / 不涉及）');
  ok(await evaluate('!!document.getElementById("admin-repair-qty") && !!document.getElementById("admin-repair-price") && document.getElementById("admin-repair-preview").innerText.indexOf("¥3 × 40 = ¥120.00") >= 0'), 'v1.10：官方样例修补面积 / 单价 + 预览 ¥3 × 40 = ¥120.00');
  await shot('a04-admin-site-pre-onsite');
  // 点「需处理」radio → change → setOnsiteCheck 落库
  await click('[data-onsite-check="paint"][value="fix"]', '核查表：墙面涂刷 → 需处理');
  await waitFor('fetch("/api/orders/' + orderId + '",{credentials:"same-origin"}).then(function(r){return r.json()}).then(function(j){return j.state.onsiteChecks.paint && j.state.onsiteChecks.paint.status === "fix"})', 'check paint fix saved');
  ok(true, 'v1.10：管理端点选「需处理」→ setOnsiteCheck 落库（不用再一键全正常）');
  ok(await evaluate('document.querySelector(\'[data-onsite-check="paint"][value="fix"]\').checked === true'), 'v1.10：重渲染后「需处理」保持选中');
  // 现场实测：添加一条
  await evaluate('(function(){document.getElementById("admin-measure-name").value="墙面粉化面积";document.getElementById("admin-measure-qty").value="12";return true;})()');
  await click('[data-action="addSiteMeasure"]', '添加现场实测');
  await waitFor('!!document.querySelector("[data-onsite-measure]")', 'measure added');
  ok((await text('[data-onsite-measure-count]')).includes('1 / 12'), 'v1.10：现场实测 1 / 12');
  // 待整改：添加一条 → 标为已整改
  await evaluate('(function(){document.getElementById("admin-issue-title").value="门口墙皮起鼓";document.getElementById("admin-issue-place").value="卫生间门口";return true;})()');
  await click('[data-action="addSiteIssue"]', '添加待整改');
  await waitFor('!!document.querySelector("[data-onsite-issue]")', 'issue added');
  ok((await text('[data-onsite-issue-count]')).includes('1 / 10'), 'v1.10：待整改 1 / 10');
  ok((await text('[data-onsite-issue]')).includes('门口墙皮起鼓') && (await text('[data-onsite-issue]')).includes('待整改'), 'v1.10：待整改项显示描述与状态');
  await click('[data-onsite-issue] [data-action="setSiteIssueStatus"]', '待整改：标为已整改');
  await waitFor('!!document.querySelector("[data-onsite-issue-state=\\"fixed\\"]")', 'issue fixed');
  ok(true, 'v1.10：待整改项可标为已整改');
  await click('[data-card="onsite"] [data-action="markOnsiteChecksOk"]', '未记录项全部标为正常');
  await waitFor(q('[data-card="onsite"]') + '.innerText.indexOf("核查结论 8 / 8 项") >= 0', '8 checks recorded');
  await click('[data-card="onsite"] [data-action="issueOnsiteReport"]', '出具核查单');
  await waitFor('!!document.querySelector(\'[data-onsite-stage="issued"]\')', 'onsite report issued');
  const issuedTxt = await text('[data-card="onsite"]');
  ok(issuedTxt.includes('已出具 · 待双方确认') && /HC-\d{8}-\d{4}/.test(issuedTxt), '已出具核查单：HC 单号 + 待双方确认');
  ok(issuedTxt.includes('¥960.00 → ¥1,080.00'), '核查单摘要：报价 960 → 1,080');
  ok(await evaluate('!document.querySelector("[data-onsite-editor]")'), 'v1.10：出具核查单后录入区锁定（不再显示编辑器）');
  ok(issuedTxt.includes('实测 1 条') && issuedTxt.includes('待整改 1 条'), 'v1.10：核查单摘要带实测 / 待整改条数（1 条 / 1 条）');
  ok(await evaluate(q('[data-card="onsite"] [data-action="confirmOnsite"]') + '.disabled === true'), '缺双方确认：更新报价仍禁用');
  ok((await text('[data-card="onsite"]')).includes('待业主 / 委托人确认') && (await text('[data-card="onsite"]')).includes('待现场核查人确认'), '禁用原因逐条列出');
  await shot('a04b-admin-site-report-issued');
  // 业主 / 委托人 + 现场核查人 + 已说明：字段 change 时走 setOnsiteSign（服务端复核角色）
  await evaluate('(function(){var el=document.querySelector(\'[data-onsite-sign="owner"]\'); el.value="王女士"; el.dispatchEvent(new Event("change",{bubbles:true})); return true;})()');
  await waitFor(q('[data-card="onsite"]') + '.innerText.indexOf("待业主 / 委托人确认") < 0', 'owner signed');
  await evaluate('(function(){var el=document.querySelector(\'[data-onsite-sign="inspector"]\'); el.value="张工"; el.dispatchEvent(new Event("change",{bubbles:true})); return true;})()');
  await waitFor(q('[data-card="onsite"]') + '.innerText.indexOf("待现场核查人确认") < 0', 'inspector signed');
  await evaluate('(function(){var el=document.querySelector(\'[data-onsite-sign="agreed"]\'); el.click(); return true;})()');
  await waitFor(q('[data-card="onsite"] [data-action="confirmOnsite"]') + '.disabled === false', 'onsite confirm enabled after both signed');
  await click('[data-action="confirmOnsite"]', '双方确认并更新报价');
  await waitFor(q('[data-card="onsite"]') + '.innerText.indexOf("现场核查已确认") >= 0', 'onsite confirmed');
  await waitFor("!!document.querySelector('[data-node-count]')", 'nodes after onsite');
  ok(await evaluate('document.querySelector(\'[data-admin-flow] [data-flow-step="onsite"]\').classList.contains("is-done") && document.querySelector(\'[data-admin-flow] [data-flow-step="contract"]\').classList.contains("is-current")'), 'v1.10：确认后页头 4 步条：现场核查 ✓ → 合同签订进行中');
  ok((await text('[data-detail-stage]')) === '待生成合同', 'v1.10：确认后阶段 → 待生成合同');
  ok((await evaluate('document.querySelectorAll(".admin-node[data-node]").length')) === 12, '施工单 12 道标准工序');
  ok((await text('[data-node-count]')).includes('0 / 12'), '工序计数 0 / 12');
  const startKickoff = q('[data-node="kickoff"] [data-action="startNode"]');
  ok(await evaluate(startKickoff + '.disabled === true'), '合同未生效时「开始施工」禁用');
  ok((await evaluate(startKickoff + '.title')).includes('合同双方签署生效后解锁'), '禁用原因：合同双方签署生效后解锁');
  ok((await text('[data-card="contract"]')).includes('现场核查已确认'), '合同卡提示等待业务员生成合同');
  await shot('a05-admin-site-onsite-done');
  await click('[data-logout]', 'manager logout');
  await waitFor("!!document.querySelector('#admin-login-form')", 'login after manager logout');

  /* ---------- 4) 装修业务员：生成合同 + 乙方签字 ---------- */
  await demoLogin('sales', 'sales login again');
  await waitFor("!!document.querySelector('[data-admin-user-name]')", 'sales logged in again');
  await click('[data-nav="contracts"]', 'nav contracts');
  await waitFor("!!document.querySelector('[data-contract-table]')", 'contracts table');
  ok(await evaluate(stateAttr(crow, 'data-contract-status') + ' === "none"'), '合同行状态：待生成');
  ok(await evaluate(q(crow + ' [data-action="createContract"]') + '.disabled === false'), '业务员可点「生成合同」');
  await click(crow + ' [data-action="createContract"]', '生成合同');
  await waitFor(stateAttr(crow, 'data-contract-status') + ' === "draft"', 'contract draft');
  const draftRow = await text(crow);
  ok(/HT-\d{8}-\d{4}/.test(draftRow), '合同号 HT-YYYYMMDD-NNNN');
  ok(draftRow.includes('¥960.00'), '合同金额 = 下单冻结金额 960');
  ok(draftRow.includes('26 天'), '合同工期 26 天（12 道标准工序）');
  ok(draftRow.includes('甲方 待签') && draftRow.includes('乙方 待签'), '双方均待签');
  await shot('a06-admin-contract-draft');
  // v1.11：合同草稿可改（补充说明 / 条款）—— 业务员在工地详情「② 合同签订」保存
  await evaluate("location.hash = '#/sites/' + " + orderId);
  await waitFor("!!document.querySelector('[data-contract-edit]')", 'v111 contract edit form');
  ok((await evaluate("document.querySelectorAll('[data-contract-terms] li').length")) === 5, 'v1.11 合同：草稿显示 5 条默认条款');
  ok((await evaluate(q('[data-card="contract"] [data-action="revokeContract"]') + '.disabled')) === false, 'v1.11 合同：草稿期可「撤回重签」');
  await evaluate("(function(){document.querySelector('[data-contract-field=note]').value='补充约定：周末不施工。';return true;})()");
  await click('[data-card="contract"] [data-action="saveContractEdit"]', 'v1.11 合同：保存补充说明');
  await waitFor("!!document.querySelector('[data-contract-note]') && document.querySelector('[data-contract-note]').innerText.indexOf('周末不施工') >= 0", 'v111 contract note saved');
  ok((await text('[data-card="contract"]')).includes('待签署'), 'v1.11 合同：改草稿不影响「待签署」状态');
  await evaluate("(function(){document.querySelector('[data-contract-term]').value='条款一：验收前请提前一天通知业主';return true;})()");
  await click('[data-card="contract"] [data-action="saveContractEdit"]', 'v1.11 合同：保存条款修改');
  await waitFor("document.querySelector('[data-contract-terms] li') && document.querySelector('[data-contract-terms] li').innerText.indexOf('验收前请提前一天通知') >= 0", 'v111 contract terms saved');
  ok((await evaluate("document.querySelectorAll('[data-contract-terms] li').length")) === 5, 'v1.11 合同：改 1 条条款后仍是 5 条');
  await click('[data-nav="contracts"]', 'v1.11 合同：回合同列表');
  await waitFor("!!document.querySelector('[data-contract-table]') && " + stateAttr(crow, 'data-contract-status') + ' === "draft"', 'contracts table after edit');
  ok(await evaluate(q(crow + ' [data-action="signContract"]') + '.disabled === false'), '业务员可点「乙方签字」');
  await click(crow + ' [data-action="signContract"]', '乙方签字');
  await waitFor(q(crow) + '.innerText.indexOf("乙方 已签") >= 0', 'sales signed');
  const signedB = await text(crow);
  ok(signedB.includes('甲方 待签'), '只有乙方签字：甲方仍待签');
  ok(!signedB.includes('乙方签字'), '乙方签字按钮已消失');
  await shot('a07-admin-contract-sales-signed');
  await click('[data-logout]', 'sales logout 2');
  await waitFor("!!document.querySelector('#admin-login-form')", 'login after sales logout 2');

  /* ---------- 5) 访客在客户系统签甲方（同源 API，同一份共用订单，免登录） ---------- */
  r = await apiCall('POST', '/api/guest/actions', { action: 'signContract', args: ['owner', { name: '访客', agree: true }] });
  ok(r.status === 200 && r.body.ok === true && r.body.state.contract.status === 'signed', 'API：访客在客户系统签甲方 → 合同生效');
  ok(r.body.state.step === 'updated', 'API：合同生效后流程进入施工阶段');
  ok(r.body.state.contract.amount === 960 && r.body.state.contract.amountUpper === '玖佰陆拾元整', 'API：合同金额大写冻结');

  /* ---------- 6) 业务员在详情页只读：施工按钮禁用（需工程管家） ---------- */
  await demoLogin('sales', 'sales login 3');
  await waitFor("!!document.querySelector('[data-admin-user-name]')", 'sales logged in 3');
  await click('[data-nav="contracts"]', 'nav contracts 2');
  await waitFor(stateAttr(crow, 'data-contract-status') + ' === "signed"', 'contract signed row');
  ok((await text(crow)).includes('已生效'), '合同行状态：已生效');
  await click('[data-nav="sites"]', 'nav sites 2');
  await waitFor("!!document.querySelector('[data-site-table]')", 'sites table 2');
  ok((await text(srow)).includes('施工中'), '工地行状态：施工中');
  await click('[data-open-site="' + orderId + '"]', 'open site detail 2');
  await waitFor("!!document.querySelector('[data-node-count]')", 'site detail 2');
  ok(await evaluate(startKickoff + '.disabled === true'), '业务员在工地详情：开始施工禁用');
  ok((await evaluate(startKickoff + '.title')).includes('仅「工程管家 / 管理员」可操作'), '业务员禁用原因：仅「工程管家 / 管理员」可操作（v1.10：管理员可代行）');
  ok((await text('[data-card="contract"]')).includes('已生效'), '详情页合同卡显示已生效');
  await shot('a08-admin-site-signed-sales-view');
  await click('[data-logout]', 'sales logout 3');
  await waitFor("!!document.querySelector('#admin-login-form')", 'login after sales logout 3');

  /* ---------- 7) 工程管家：开工 → 施工项 → 采购进场 ---------- */
  await demoLogin('manager', 'manager login 2');
  await waitFor("!!document.querySelector('[data-admin-user-name]') && document.querySelector('[data-admin-user-name]').innerText.indexOf('张工') >= 0", 'manager logged in 2');
  await click('[data-nav="sites"]', 'nav sites 3');
  await waitFor("!!document.querySelector('[data-site-table]')", 'sites table 3');
  await click('[data-open-site="' + orderId + '"]', 'open site detail 3');
  await waitFor("!!document.querySelector('[data-node-count]')", 'site detail 3');
  ok(await evaluate(startKickoff + '.disabled === false'), '合同生效后工程管家可开始施工');
  await click('[data-node="kickoff"] [data-action="startNode"]', '开始开工交底');
  await waitFor(stateAttr('[data-node="kickoff"]', 'data-node-status') + ' === "doing"', 'kickoff doing');
  ok(await evaluate(q('[data-work="kickoff:site"]') + '.disabled === false'), '施工中节点的施工项可勾选');
  await click('[data-work="kickoff:site"]', '勾选施工项 现场交底');
  await waitFor(q('[data-work="kickoff:site"]') + '.classList.contains("is-done")', 'work item done');
  ok((await text('[data-node="kickoff"] .admin-work-count')).includes('1 / 4'), '施工项计数 1 / 4');
  ok((await text('[data-node="kickoff"] .admin-node-pct')) === '25%', '节点进度 = 施工项 1 / 4 = 25%');
  await shot('a09-admin-site-workitem');
  await click('[data-node="kickoff"] [data-action="finishNode"]', '完成开工交底');
  await waitFor(stateAttr('[data-node="kickoff"]', 'data-node-status') + ' === "done"', 'kickoff done');
  ok((await text('[data-node-count]')).includes('1 / 12'), '工序计数 1 / 12');
  // v1.11：完成节点 → 待客户验收（下一道工序被门禁挡住）→ 共用访客（客户系统）确认验收后才解锁
  ok((await evaluate(q('[data-node="kickoff"] [data-node-accept]') + '.innerText')).includes('待客户验收'), 'v1.11：完成节点后徽标显示「已完成 · 待客户验收」');
  ok((await evaluate(q('[data-admin-next]') + '.innerText')).includes('客户'), 'v1.11：下一步引导条提示等待客户验收');
  ok(await evaluate(q('[data-node="protect"] [data-action="startNode"]') + '.disabled === true'), 'v1.11：客户未验收时下一道工序（成品保护）不可开工');
  ok((await evaluate(q('[data-node="kickoff"] [data-node-waiting]') + '.innerText')).includes('等待客户'), 'v1.11：节点行提示等待客户在客户系统确认验收');
  const gacc = await apiCall('POST', '/api/guest/actions', { action: 'confirmNodeAccept', args: ['kickoff', { name: '王女士', note: '交底清楚' }] });
  ok(gacc.status === 200 && gacc.body.ok === true && gacc.body.state.build.nodes[0].acceptAt > 0, 'v1.11 API：共用访客（客户系统）确认开工交底验收');
  await evaluate('location.reload()');
  await waitFor("!!document.querySelector('[data-node-count]') && document.querySelector('[data-purchase-row=\"mat-paint\"]') && document.querySelector('[data-node=\"kickoff\"]').getAttribute('data-node-status') === 'done'", 'site detail reloaded after guest accept');
  ok((await evaluate(q('[data-node="kickoff"] [data-node-accepted]') + '.innerText')).includes('王女士'), 'v1.11：节点行显示客户验收人');
  ok((await evaluate(q('[data-node="kickoff"] [data-node-accepted]') + '.innerText')).includes('交底清楚'), 'v1.11：节点行显示客户验收备注');
  ok((await evaluate(q('[data-node="protect"] [data-action="startNode"]') + '.disabled')) === false, 'v1.11：客户验收后下一道工序（成品保护）解锁');
  ok(await evaluate(q('[data-node="paint"] [data-action="startNode"]') + '.disabled === true'), '墙面施工：前序未完成且采购未进场 → 禁用');
  // 采购：下单 → 到货 → 验收入场
  ok(await evaluate(q('[data-purchase-row="mat-paint"] [data-action="orderPurchase"]') + '.disabled === false'), '工程管家可对采购项下单');
  await click('[data-purchase-row="mat-paint"] [data-action="orderPurchase"]', '采购下单 mat-paint');
  await waitFor("!!document.querySelector('[data-purchase-row=\"mat-paint\"] [data-purchase-status=\"ordered\"]')", 'purchase ordered');
  await click('[data-purchase-row="mat-paint"] [data-action="receivePurchase"]', '登记到货 mat-paint');
  await waitFor("!!document.querySelector('[data-purchase-row=\"mat-paint\"] [data-purchase-status=\"arrived\"]')", 'purchase arrived');
  await click('[data-purchase-row="mat-paint"] [data-action="acceptPurchase"]', '验收入场 mat-paint');
  await waitFor("!!document.querySelector('[data-purchase-row=\"mat-paint\"] [data-purchase-status=\"accepted\"]')", 'purchase accepted');
  ok((await text('[data-purchase-count]')).includes('已进场 1 / 2'), '采购计数 已进场 1 / 2');
  ok((await text('[data-purchase-row="mat-paint"]')).includes('已进场'), '采购行显示已进场');
  await shot('a10-admin-site-purchase');
  // 375 窄屏：工地详情无横向溢出
  await send('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 1, mobile: true });
  await sleep(250);
  const m = await evaluate('({sw:document.documentElement.scrollWidth, iw:window.innerWidth, body:document.body.scrollWidth})');
  ok(m.sw <= m.iw + 1 && m.body <= m.iw + 1, '375 工地详情无横向溢出 (' + m.sw + '/' + m.body + ' vs ' + m.iw + ')', m);
  await shot('a11-admin-site-mobile');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1100, deviceScaleFactor: 1, mobile: false });
  await click('[data-logout]', 'manager logout 2');
  await waitFor("!!document.querySelector('#admin-login-form')", 'login after manager logout 2');

  /* ---------- 8) 管理员：看板 / 账号 / 只读 ---------- */
  await demoLogin('admin', 'admin login');
  await waitFor("!!document.querySelector('[data-admin-role]') && document.querySelector('[data-admin-role]').getAttribute('data-admin-role') === 'admin'", 'admin logged in');
  await waitFor("!!document.querySelector('[data-dashboard-todos]')", 'admin dashboard');
  await click('[data-nav="accounts"]', 'nav accounts (admin)');
  await waitFor("!!document.querySelector('[data-account-table]')", 'accounts table');
  ok((await evaluate('document.querySelectorAll("[data-account-row]").length')) === 3, '账号表 3 个独立员工账号');
  const accText = await text('[data-account-table]');
  ok(['sales', 'manager', 'admin'].every((u) => accText.includes(u)), '账号表含 sales / manager / admin');
  ok(!accText.includes('customer') && !accText.includes('guest'), '账号表不含 customer / 访客');
  ok((await text('[data-role-matrix]')).includes('访客（客户）'), '权限矩阵客户列标为访客（客户）');
  ok(await evaluate('!!document.querySelector("[data-role-matrix]")'), '账号页有角色权限矩阵');
  ok((await text('[data-role-matrix]')).includes('合同甲方签字'), '权限矩阵含合同甲方签字');
  ok((await text('[data-role-matrix]')).includes('安排 / 改派上门人员'), '权限矩阵含安排 / 改派上门人员');
  ok((await text('#admin-main')).includes('管理员可代行装修业务员 / 工程管家的全部业务动作'), 'v1.10：权限矩阵说明管理员可代行员工动作');
  ok((await text('[data-role-matrix]')).includes('回退上一步'), 'v1.10：权限矩阵含「回退上一步」');
  await shot('a12-admin-accounts');
  await click('[data-nav="materials"]', 'nav materials (admin)');
  await waitFor("!!document.querySelector('[data-material-table]')", 'materials table');
  ok((await text('[data-material-row="' + orderId + '"]')).includes('访客'), '材料与成本表有访客订单行');
  await click('[data-nav="sites"]', 'nav sites (admin)');
  await waitFor("!!document.querySelector('[data-site-table]')", 'sites table (admin)');
  await click('[data-open-site="' + orderId + '"]', 'open site detail (admin)');
  await waitFor("!!document.querySelector('[data-node-count]')", 'site detail (admin)');
  const startProtect = q('[data-node="protect"] [data-action="startNode"]');
  // v1.10：管理员可代行装修业务员 / 工程管家的全部业务动作（不再只读）；客户动作仍只能客户系统访客做
  ok(await evaluate(startProtect + '.disabled === false'), 'v1.10：管理员可代行工程管家 —— 开始施工按钮可点');
  ok(await evaluate(q('[data-purchase-row="mat-repair"] [data-action="orderPurchase"]') + '.disabled === false'), 'v1.10：管理员可代行采购下单');
  ok(await evaluate('!!document.querySelector("[data-card=\\"records\\"]")'), 'v1.10：工地详情有 ⑥ 施工记录区（日报 / 消耗 / 单价 / 日志）');
  ok(await evaluate('!!document.getElementById("admin-journal-text") && !!document.getElementById("admin-report-work") && !!document.getElementById("admin-use-purchase")'), 'v1.10：施工记录区含施工日报 / 材料消耗 / 施工日志表单');
  // 管理员代行写一条施工日志 → 刷新可见 → 「↺ 回退上一步」撤销
  await evaluate('(function(){document.getElementById("admin-journal-text").value="管理员代行：竣工验收资料已归档";return true;})()');
  await click('[data-card="records"] [data-action="addJournal"]', '管理员代行：记录施工日志');
  await waitFor('!!document.querySelector("[data-journal-list]")', 'journal added');
  ok((await text('[data-journal-count]')).includes('1'), 'v1.10：管理员可代行工程管家写施工日志');
  ok(await evaluate(q('[data-action="undo"]') + '.disabled === false'), 'v1.10：有操作后「↺ 回退上一步」可点');
  // v1.11：管理端点选预设（节点备注：点输入框 → 弹菜单 → 点选 → change 自动保存）、详情引导条、4 步条可点
  ok(await evaluate("!!document.querySelector('[data-admin-next]')"), 'v1.11 管理端：详情页头有「下一步」引导条');
  ok(await evaluate("document.querySelectorAll('[data-flow-jump]').length === 4"), 'v1.11 管理端：页头 4 步条都可点击跳转');
  await evaluate(q('[data-node="kickoff"] [data-node-note]') + '.click()');
  await waitFor("!!document.querySelector('[data-pick-menu] [data-pick-value]')", 'v111 admin pick menu open');
  ok((await evaluate("document.querySelectorAll('[data-pick-menu] [data-pick-value]').length")) >= 3, 'v1.11 管理端：节点备注点选菜单列出预设');
  const admNote = await evaluate("document.querySelector('[data-pick-menu] [data-pick-value]').getAttribute('data-pick-value')");
  await click('[data-pick-menu] [data-pick-value]', 'v1.11 管理端：点选一条节点备注');
  await waitFor("!!document.querySelector('[data-node-note-text]') && document.querySelector('[data-node-note-text]').innerText.indexOf(" + JSON.stringify(admNote) + ") >= 0", 'v111 node note saved');
  ok((await evaluate(q('[data-node="kickoff"]') + '.innerText')).includes('节点备注'), 'v1.11 管理端：节点行显示节点备注');
  ok((await evaluate(q('[data-node="kickoff"] [data-node-note]') + '.value')) === admNote, 'v1.11 管理端：节点备注输入框保留已选内容');
  // v1.11：⑥ 施工日志行内修改（details「修改」→ 改正文 → 保存）
  await evaluate("(function(){document.querySelector('[data-edit-journal]').value='管理员代行：竣工验收资料已归档（改）';return true;})()");
  await click('[data-card="records"] [data-action="updateJournal"]', 'v1.11 管理端：保存日志修改');
  await waitFor("document.querySelector('[data-journal-list]') && document.querySelector('[data-journal-list]').innerText.indexOf('（改）') >= 0", 'journal edited v111');
  await click('[data-action="undo"]', '管理员：回退上一步（撤销日志修改）');
  await waitFor("document.querySelector('[data-journal-list]') && document.querySelector('[data-journal-list]').innerText.indexOf('（改）') < 0", 'journal edit undone');
  ok(true, 'v1.11：管理端「回退上一步」先撤销日志修改');
  await click('[data-action="undo"]', '管理员：再回退一步（撤销节点备注）');
  await waitFor('!document.querySelector("[data-node-note-text]")', 'node note undone');
  ok(true, 'v1.11：再回退一步撤销节点备注');
  await click('[data-action="undo"]', '管理员：再回退一步（撤销新增日志）');
  await waitFor('!document.querySelector("[data-journal-list]")', 'journal add undone');
  ok(true, 'v1.10：管理端「回退上一步」撤销了刚才的施工日志');
  await shot('a13-admin-site-admin-can-operate');
  await click('[data-logout]', 'admin logout');
  await waitFor("!!document.querySelector('#admin-login-form')", 'login after admin logout');
  ok(true, '全部角色退出后回到登录卡');

  /* ---------- 9) 客户系统联机模式（同源后端 + api.js）：免登录自动成为共用访客 → 载入共用订单 → 动作后 /api/guest/sync 落库 ---------- */
  await send('Page.navigate', { url: base + '/' });
  await waitFor("document.readyState==='complete' && !!document.querySelector('.screen-knowledge') && !!window.B18 && !!B18.api && B18.api.mode === 'server'", 'client guest screen (server mode)');
  ok(true, '客户系统联机模式：/api/health 可达 → 免登录直接进入访客界面');
  ok(await evaluate('!document.querySelector("#login-form")'), '客户系统没有登录卡');
  await waitFor("B18.session.role === 'customer' && B18.session.mode === 'server' && B18.session.username === 'guest'", 'client guest session');
  ok((await evaluate('B18.api.mode')) === 'server', '客户系统：B18.api.mode = server');
  ok((await evaluate('document.querySelectorAll(".role-btn").length')) === 0, '联机模式：不提供角色切换按钮');
  const roleBarText = await text('#role-bar');
  ok(roleBarText.includes('访客') && roleBarText.includes('共用') && roleBarText.includes('客户'), '联机模式：角色条显示访客 · 客户（共用）');
  ok((await evaluate('B18.store.get().scheme')) === 'cream', '联机模式：从 /api/guest/state 载入共用订单（scheme=cream）');
  await evaluate("location.hash='#/design'");
  await waitFor("document.querySelectorAll('.design-card').length===2", 'design screen (server mode)');
  await click('.design-card[data-scheme="grey"]', '联机模式：改选浅灰');
  await waitFor("B18.store.get().scheme === 'grey'", 'scheme grey in client store');
  await waitFor("fetch('/api/guest/state',{credentials:'same-origin'}).then(function(r){return r.json()}).then(function(j){return !!(j.state && j.state.scheme === 'grey' && j.state.order && /^DD-/.test(j.state.order.code))})", 'client sync persisted scheme grey');
  ok(true, '联机模式：访客动作后 /api/guest/sync 已落库（scheme=grey，订单号保留）');
  // 员工登录管理系统不影响客户系统：登录 sales 拿到 Cookie 后，客户系统刷新仍是访客（不是员工、也不是登录卡）
  await evaluate("fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'sales',password:'b18demo'})}).then(function(){return true})");
  await send('Page.reload', { ignoreCache: true });
  await waitFor("document.readyState==='complete' && !!document.querySelector('.screen') && !!window.B18 && B18.session.username === 'guest' && B18.session.mode === 'server'", 'client still guest after staff cookie');
  ok(true, '同浏览器登录了员工账号，客户系统刷新后仍是共用访客');
  ok(await evaluate('!document.querySelector("#login-form")'), '刷新后也不出登录卡');

  ok(consoleErrors.length === 0, '控制台无错误', consoleErrors);
  ok(externalRequests.length === 0, '无外部网络请求（全部同源）', externalRequests);
}

try {
  await main();
  console.log('\n' + checks + ' checks, ' + failures + ' failed');
} catch (err) {
  failures += 1;
  console.error('\nADMIN E2E ABORTED: ' + (err && err.stack || err));
  console.error('consoleErrors:', consoleErrors);
  console.error('externalRequests:', externalRequests);
} finally {
  try { if (ws) ws.close(); } catch (e) {}
  try { chromeProc.kill(); } catch (e) {}
  try { await new Promise((res) => server.close(res)); } catch (e) {}
  try { db.close(); } catch (e) {}
  await sleep(300);
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) {}
  try { fs.rmSync(dbFile, { force: true }); } catch (e) {}
  try { fs.rmSync(dbFile + '-wal', { force: true }); } catch (e) {}
  try { fs.rmSync(dbFile + '-shm', { force: true }); } catch (e) {}
  process.exitCode = failures ? 1 : 0;
}

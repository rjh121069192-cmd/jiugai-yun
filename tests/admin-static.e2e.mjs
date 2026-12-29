// B18 管理系统「纯静态演示模式」验收：只托管静态文件、不提供任何 /api 后端（等价 GitHub Pages），
// 本机 Chrome headless + CDP。运行：node tests/admin-static.e2e.mjs
// 覆盖：探测为本地模式 → 登录卡角色按钮自动填入 → 错误密码提示 → 登录成功 → 工作台 / 预约确认 /
//       账号权限 → 动作落 localStorage → 刷新后仍保持登录与已确认预约 → 控制台无脚本错误、无外部请求。
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const chrome = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const cdpPort = 9900 + Math.floor(Math.random() * 80);
const runId = Date.now();
const profile = path.join(os.tmpdir(), 'b18-admin-static-' + runId);
const shotDir = path.join(root, '.tmp-e2e');
fs.mkdirSync(shotDir, { recursive: true });

/* ---------- 纯静态服务器：/api/* 一律 404，模拟 GitHub Pages ---------- */
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.ico': 'image/x-icon'
};
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname.startsWith('/api/')) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('404 Not Found'); return; }
  let rel = decodeURIComponent(u.pathname);
  if (rel === '/') rel = '/index.html';
  const file = path.normalize(path.join(root, rel));
  if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('404 Not Found'); return;
  }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = 'http://127.0.0.1:' + server.address().port;

let failures = 0;
let checks = 0;
function ok(cond, label, extra) {
  checks += 1;
  if (cond) console.log('  ok  ' + label);
  else { failures += 1; console.error('FAIL  ' + label + (extra === undefined ? '' : ' :: ' + JSON.stringify(extra))); }
}
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

/* ---------- Chrome headless + CDP ---------- */
const chromeProc = spawn(chrome, [
  '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
  '--remote-debugging-port=' + cdpPort, '--user-data-dir=' + profile,
  '--window-size=1440,1100', 'about:blank'
], { stdio: 'ignore' });

let ws; const pending = new Map(); let seq = 0;
let externalRequests = []; let consoleErrors = [];
function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++seq; pending.set(id, { resolve, reject });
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
      const p = pending.get(msg.id); if (!p) return; pending.delete(msg.id);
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
      // 静态模式探测 /api/health 的 404 是预期结果（浏览器会记一条网络日志），不算脚本错误
      if (/\/api\/health/.test(msg.params.entry.url || '') && /404/.test(t)) return;
      consoleErrors.push('log: ' + t);
    }
    if (msg.method === 'Network.requestWillBeSent') {
      const u = msg.params.request.url;
      if (/^https?:\/\//i.test(u) && !u.startsWith(base + '/') && !u.startsWith('data:')) externalRequests.push(u);
    }
  });
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Log.enable');
  await send('Network.enable');
}
async function evaluate(expression) {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true });
  if (r.exceptionDetails) throw new Error('evaluate failed: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text) + ' :: ' + expression.slice(0, 140));
  return r.result.value;
}
async function waitFor(expression, label, timeout = 8000) {
  const start = Date.now(); let last;
  while (Date.now() - start < timeout) {
    try { last = await evaluate(expression); if (last) return last; } catch (e) { last = e.message; }
    await sleep(120);
  }
  throw new Error('waitFor timeout: ' + label + ' :: ' + JSON.stringify(last));
}
async function click(selector, label) {
  const hit = await evaluate('(function(){var el=document.querySelector(' + JSON.stringify(selector) + '); if(!el) return false; el.click(); return true;})()');
  if (!hit) throw new Error('click target missing: ' + selector + ' (' + label + ')');
  await sleep(260);
}
async function shot(name) {
  const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  fs.writeFileSync(path.join(shotDir, name + '.png'), Buffer.from(r.data, 'base64'));
}
async function text(selector) {
  return await evaluate('(function(){var el=document.querySelector(' + JSON.stringify(selector) + '); return el ? el.innerText : "";})()');
}
// 点角色按钮（只自动填入）→ 核对账号/密码 → 点「登录管理系统」提交
async function demoLogin(role, label) {
  await click('[data-admin-user="' + role + '"]', label + ' · 点角色按钮');
  const filled = await evaluate('(function(){var u=document.getElementById("admin-username"),p=document.getElementById("admin-password"),a=document.querySelector(".admin-demo-btn.is-active");return !!u && !!p && u.value===' + JSON.stringify(role) + ' && p.value==="b18demo" && a && a.getAttribute("data-admin-user")===' + JSON.stringify(role) + ';})()');
  ok(filled, label + '：点角色按钮自动填入账号和密码');
  await click('[data-admin-login]', label + ' · 点登录');
}

async function main() {
  await connect();
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1100, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: base + '/admin.html' });
  await waitFor("document.readyState==='complete' && !!document.querySelector('#admin-login-form')", 'admin login rendered');
  // 异步探测完成 → 登录卡出现「纯静态演示模式」说明
  await waitFor("!!document.querySelector('[data-admin-mode-note]')", 'local mode note rendered');
  ok((await text('[data-admin-mode-note]')).includes('纯静态演示模式'), '登录卡提示当前为纯静态演示模式');
  ok((await text('.admin-demo span')).includes('点下方角色自动填入'), '演示账号提示：点角色自动填入');

  // 先用客户系统同一套动作造一张「已下单 + 待确认预约」的本地状态（模拟用户在 index.html 本地演示里的操作）
  const seeded = await evaluate('(function(){var B=window.B18; B.session.role="customer"; var rs=[]; rs.push(B.actions.selectScheme("cream")); rs.push(B.actions.generateEstimate()); rs.push(B.actions.bookAppointment({date:"2026-12-29",slot:"上午 9:00–12:00",address:"昆明市五华区演示路 18 号",contact:"访客",phone:"13900139000",note:"静态演示模式验收",houseType:"whole",area:72,residents:"yes",keepFloor:true,deadline:"twoweeks"})); rs.push(B.actions.placeOrder()); var s=B.store.get(); return {oks:rs.map(function(r){return !!(r&&r.ok!==false);}), apptStatus:s.appointment&&s.appointment.status, total:s.order&&s.order.total};})()');
  ok(seeded.oks.every(Boolean) && seeded.apptStatus === 'pending' && seeded.total === 960, '客户本地状态已就绪：下单 ¥960 + 预约待确认', seeded);

  // 错误密码：仍是本地校验，不再出现「服务返回了无法识别的内容。」
  await click('[data-admin-user="sales"]', 'sales 自动填入');
  await evaluate('(function(){document.getElementById("admin-password").value="wrong";document.getElementById("admin-login-form").dispatchEvent(new Event("submit",{bubbles:true,cancelable:true}));})()');
  await waitFor("document.querySelector('[data-admin-error]') && document.querySelector('[data-admin-error]').hidden === false", 'wrong password error');
  const errText = await text('[data-admin-error]');
  ok(errText.includes('账号或密码不对') && !errText.includes('无法识别'), '错误密码提示为「账号或密码不对」，不再是「无法识别的内容」', errText);
  await shot('a-static-01-login-error');

  // 工程管家登录（点角色自动填入 → 点登录）
  await demoLogin('manager', 'manager 登录');
  await waitFor("!!document.querySelector('[data-admin-user-name]') && document.querySelector('[data-admin-user-name]').innerText.indexOf('张工') >= 0", 'manager logged in');
  ok((await text('[data-admin-role]')) === '工程管家', '顶栏角色：工程管家（张工）');
  ok((await text('[data-admin-mode]')) === '纯静态演示', '顶栏显示「纯静态演示」标记');
  await waitFor("!!document.querySelector('[data-dashboard-todos]')", 'dashboard rendered');
  const dashText = await text('#admin-main');
  ok(dashText.includes('预约待确认'), '工作台待办显示「预约待确认」');
  ok(dashText.includes('访客') && dashText.includes('昆明市五华区演示路 18 号'), '工作台待办显示访客与预约地址');
  await shot('a-static-02-manager-dashboard');
  // 工程管家看不到账号表
  await click('[data-nav="accounts"]', 'nav accounts (manager)');
  await waitFor("!!document.querySelector('[data-role-matrix]')", 'role matrix (manager)');
  ok((await text('#admin-main')).includes('仅管理员可查看全部账号'), '工程管家看账号页：仅管理员可查看全部账号');
  ok(await evaluate('!document.querySelector("[data-account-table]")'), '工程管家看不到账号表');
  await click('[data-logout]', 'manager logout');
  await waitFor("!!document.querySelector('#admin-login-form')", 'login after manager logout');
  ok(await evaluate('!!document.querySelector("[data-admin-mode-note]")'), '退出后登录卡仍显示纯静态演示说明');

  // 装修业务员登录 → 预约确认 → 安排上门人员 → 状态落 localStorage
  await demoLogin('sales', 'sales 登录');
  await waitFor("!!document.querySelector('[data-admin-user-name]') && document.querySelector('[data-admin-user-name]').innerText.indexOf('李顾问') >= 0", 'sales logged in');
  await click('[data-nav="appointments"]', 'nav appointments (sales)');
  await waitFor("!!document.querySelector('[data-appt-table]')", 'appointments table');
  const row = '[data-appt-row="1"]';
  ok(await evaluate('!!document.querySelector(' + JSON.stringify(row) + ')'), '预约列表出现本地订单行（id=1）');
  ok((await text(row)).includes('pending') || (await text(row)).includes('待确认'), '预约行状态为待确认');
  await click(row + ' a[href="#/appointments/1"]', '打开预约详情');
  await waitFor("location.hash==='#/appointments/1' && !!document.querySelector('[data-appt-card=\"dispatch\"]')", 'appointment detail');
  ok((await evaluate('document.getElementById("admin-appt-assignee").value')) === 'manager|张工', '上门人员下拉默认张工（工程管家）');
  const confirmBtn = '[data-appt-card="dispatch"] [data-action="confirmAppointment"]';
  ok(await evaluate('document.querySelector(' + JSON.stringify(confirmBtn) + ').disabled === false'), '业务员可点「确定预约并安排上门」');
  await click(confirmBtn, '确定预约并安排上门');
  await waitFor("document.querySelector('[data-appt-detail-status]') && document.querySelector('[data-appt-detail-status]').getAttribute('data-appt-detail-status') === 'confirmed'", 'appointment confirmed');
  const persisted = await evaluate('(function(){var s=JSON.parse(localStorage.getItem(window.B18.STORAGE_KEY));return {status:s.appointment&&s.appointment.status,assignee:s.appointment&&s.appointment.assignee,assigneeRole:s.appointment&&s.appointment.assigneeRole};})()');
  ok(persisted.status === 'confirmed' && persisted.assignee === '张工' && persisted.assigneeRole === 'manager', '确认结果已写入 localStorage（appointment.status=confirmed / 张工）', persisted);
  await shot('a-static-03-sales-confirmed');
  // 操作动态也记了一笔，工作台能看到
  await click('[data-nav="dashboard"]', 'nav dashboard (sales)');
  await waitFor("!!document.querySelector('[data-dashboard-todos]')", 'dashboard after confirm');
  await waitFor("document.body.innerText.indexOf('确定预约') >= 0", 'event feed shows confirm action');
  ok((await text('body')).includes('李顾问') && (await text('body')).includes('确定预约'), '工作台动态记录：李顾问 · 确定预约');
  await click('[data-logout]', 'sales logout');
  await waitFor("!!document.querySelector('#admin-login-form')", 'login after sales logout');

  // 管理员登录 → 账号表 3 个员工账号 → 刷新后保持登录与预约状态
  await demoLogin('admin', 'admin 登录');
  await waitFor("!!document.querySelector('[data-admin-user-name]') && document.querySelector('[data-admin-user-name]').innerText.indexOf('管理员') >= 0", 'admin logged in');
  await click('[data-nav="accounts"]', 'nav accounts (admin)');
  await waitFor("!!document.querySelector('[data-account-table]')", 'accounts table');
  const accTable = await text('[data-account-table]');
  ok(accTable.includes('sales') && accTable.includes('manager') && accTable.includes('admin'), '账号表含 sales / manager / admin');
  ok(!accTable.includes('guest') && !accTable.includes('customer') && !accTable.includes('访客'), '账号表不含 guest / customer / 访客');
  ok((await text('#admin-main')).includes('权限矩阵'), '账号页有角色权限矩阵');
  await shot('a-static-04-admin-accounts');
  await send('Page.reload');
  await waitFor("!!document.querySelector('[data-admin-user-name]') && document.querySelector('[data-admin-user-name]').innerText.indexOf('管理员') >= 0", 'admin still logged in after reload');
  await waitFor("!!document.querySelector('[data-admin-role]') && document.querySelector('[data-admin-role]').getAttribute('data-admin-role') === 'admin'", 'admin role kept after reload');
  const persisted2 = await evaluate('(function(){var s=JSON.parse(localStorage.getItem(window.B18.STORAGE_KEY));return s.appointment&&s.appointment.status;})()');
  ok(persisted2 === 'confirmed', '刷新后预约仍是已确认（localStorage 持久化）');
  await click('[data-nav="sites"]', 'nav sites (admin)');
  await waitFor("!!document.querySelector('[data-site-table]')", 'sites table');
  ok((await text('[data-site-table]')).includes('访客'), '工地列表显示共用访客的订单');
  await click('[data-logout]', 'admin logout');
  await waitFor("!!document.querySelector('#admin-login-form')", 'login after admin logout');
  ok(true, '退出后回到登录卡（纯静态本地模式流程结束）');

  ok(consoleErrors.length === 0, '控制台无脚本错误', consoleErrors);
  ok(externalRequests.length === 0, '无外部网络请求（全部同源）', externalRequests);
}

try {
  await main();
  console.log('\n' + checks + ' checks, ' + failures + ' failed');
} catch (err) {
  failures += 1;
  console.error('FATAL ' + (err && err.stack || err));
  console.log('\n' + checks + ' checks, ' + failures + ' failed');
} finally {
  try { ws && ws.close(); } catch (e) {}
  try { chromeProc.kill(); } catch (e) {}
  try { server.close(); } catch (e) {}
}
process.exit(failures ? 1 : 0);

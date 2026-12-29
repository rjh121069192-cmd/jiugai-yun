// B18 全链路验收：用本机 Chrome headless + CDP 跑完整演示路径。
// 运行：node tests/e2e.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const chrome = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const port = 9400 + Math.floor(Math.random() * 400);
const profile = path.join(os.tmpdir(), 'b18-e2e-' + Date.now());
const shotDir = path.join(root, '.tmp-e2e');
fs.mkdirSync(shotDir, { recursive: true });

// 默认跑本地 file://；验收线上版本时设置 B18_E2E_URL=https://.../
const pageUrl = process.env.B18_E2E_URL
  ? process.env.B18_E2E_URL.replace(/\/?$/, '/') + '#/knowledge'
  : 'file:///' + root.replace(/\\/g, '/') + '/index.html#/knowledge';
const allowedOrigin = process.env.B18_E2E_URL ? new URL(process.env.B18_E2E_URL).origin + '/' : null;
let failures = 0;
let checks = 0;
function ok(cond, label, extra) {
  checks += 1;
  if (cond) console.log('  ok  ' + label);
  else { failures += 1; console.error('FAIL  ' + label + (extra === undefined ? '' : ' :: ' + JSON.stringify(extra))); }
}
function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

const chromeProc = spawn(chrome, [
  '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
  '--remote-debugging-port=' + port, '--user-data-dir=' + profile,
  '--window-size=1440,1100', 'about:blank'
], { stdio: 'ignore' });

let ws;
const pending = new Map();
const events = [];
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
    try {
      const r = await fetch(url);
      if (r.ok) return await r.json();
    } catch (e) {}
    await sleep(150);
  }
  throw new Error('DevTools endpoint timeout: ' + url);
}

async function connect() {
  const list = await waitJson('http://127.0.0.1:' + port + '/json/list');
  const target = list.find(t => t.type === 'page');
  if (!target) throw new Error('no page target');
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  ws.addEventListener('message', ev => {
    const msg = JSON.parse(ev.data);
    if (msg.id) {
      const p = pending.get(msg.id);
      if (!p) return;
      pending.delete(msg.id);
      if (msg.error) p.reject(new Error(msg.error.message));
      else p.resolve(msg.result);
      return;
    }
    events.push(msg);
    if (msg.method === 'Runtime.exceptionThrown') {
      const d = msg.params.exceptionDetails;
      consoleErrors.push('exception: ' + (d.exception?.description || d.text));
    }
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      consoleErrors.push('console.error: ' + msg.params.args.map(a => a.value ?? a.description ?? '').join(' '));
    }
    if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') {
      const ent = msg.params.entry;
      // 静态托管（GitHub Pages）线上验收：客户系统启动时探测 GET /api/health 得到 404 是预期结果
      // （api.js 据此回落到本地演示模式），浏览器会记一条 network 404，不算脚本错误。
      if (ent.source === 'network' && /\/api\/health$/.test(ent.url || '') && /404/.test(ent.text || '')) return;
      consoleErrors.push('log: ' + ent.text);
    }
    if (msg.method === 'Network.requestWillBeSent') {
      const u = msg.params.request.url;
      // 本地 file:// 验收时任何 http(s) 请求都算外链；线上验收时只允许本站同源静态资源。
      if (/^https?:\/\//i.test(u) && !(allowedOrigin && u.startsWith(allowedOrigin))) externalRequests.push(u);
    }
  });
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Log.enable');
  await send('Network.enable');
}

async function evaluate(expression) {
  const r = await send('Runtime.evaluate', {
    expression, returnByValue: true, awaitPromise: true, userGesture: true
  });
  if (r.exceptionDetails) {
    throw new Error('evaluate failed: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text) + ' :: ' + expression.slice(0, 120));
  }
  return r.result.value;
}

async function waitFor(expression, label, timeout = 5000) {
  const start = Date.now();
  let last;
  while (Date.now() - start < timeout) {
    try {
      last = await evaluate(expression);
      if (last) return last;
    } catch (e) { last = e.message; }
    await sleep(120);
  }
  throw new Error('waitFor timeout: ' + label + ' :: ' + JSON.stringify(last));
}

async function click(selector, label) {
  const hit = await evaluate(`(function(){var el=document.querySelector(${JSON.stringify(selector)}); if(!el) return false; el.click(); return true;})()`);
  if (!hit) throw new Error('click target missing: ' + selector + ' (' + label + ')');
  await sleep(220);
}

async function setValue(selector, value) {
  const hit = await evaluate(`(function(){var el=document.querySelector(${JSON.stringify(selector)}); if(!el) return false; el.focus(); el.value=${JSON.stringify(value)}; el.dispatchEvent(new Event('input',{bubbles:true})); el.dispatchEvent(new Event('change',{bubbles:true})); return true;})()`);
  if (!hit) throw new Error('input missing: ' + selector);
}

async function shot(name) {
  const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  fs.writeFileSync(path.join(shotDir, name + '.png'), Buffer.from(r.data, 'base64'));
}

async function goto(hash) {
  await evaluate(`location.hash = ${JSON.stringify(hash)}`);
  await sleep(350);
}

function localDate(offset) {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  const p = n => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}

function localTomorrow() {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  const p = n => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}

// v1.6：切换演示角色（本地 file:// 模式）→ 触发整屏重渲染
async function role(name) {
  await evaluate('B18.setRole(' + JSON.stringify(name) + ')');
  await sleep(180);
}

// v1.9 现场核查三步（页面点击）：
//   ① 未记录项「未记录项全部标为正常」→ ② 工程管家「出具核查单」→
//   ③ 客户签业主 + 勾选已说明 → 工程管家签现场核查人 → 「双方确认并更新报价」。
async function issueOnsiteByUi(prefix) {
  const canFill = await evaluate("!!document.querySelector('[data-action=\"mark-checks-ok\"]') && !document.querySelector('[data-action=\"mark-checks-ok\"]').disabled");
  if (canFill) await click('[data-action="mark-checks-ok"]', prefix + ' 未记录项全部标为正常');
  await waitFor("!!document.querySelector('[data-action=\"issue-onsite-report\"]') && !document.querySelector('[data-action=\"issue-onsite-report\"]').disabled", prefix + ' 可出具核查单');
  await click('[data-action="issue-onsite-report"]', prefix + ' 出具核查单');
  await waitFor('!!B18.store.get().onsiteReport', prefix + ' 已出具核查单');
  await sleep(150);
}
async function signAndConfirmOnsiteByUi(prefix, ownerName) {
  if (await evaluate("B18.session.role !== 'customer'")) await role('customer');
  await waitFor("!!document.querySelector('#sign-owner') && !document.querySelector('#sign-owner').disabled", prefix + ' 客户可签业主');
  await setValue('#sign-owner', ownerName || '王女士');
  await sleep(160);
  if (!(await evaluate('B18.store.get().onsiteSign.agreed === true'))) {
    await click('#sign-agreed', prefix + ' 勾选已说明');
    await sleep(140);
  }
  await role('manager');
  await waitFor("!!document.querySelector('#sign-inspector') && !document.querySelector('#sign-inspector').disabled", prefix + ' 管家可签核查人');
  await setValue('#sign-inspector', '张工');
  await sleep(160);
  await waitFor("!!document.querySelector('[data-action=\"confirm-onsite\"]') && !document.querySelector('[data-action=\"confirm-onsite\"]').disabled", prefix + ' 可双方确认并更新报价');
  await click('[data-action="confirm-onsite"]', prefix + ' 双方确认并更新报价');
  await waitFor('B18.store.get().onsiteConfirmed===true', prefix + ' 已确认并更新报价');
  await sleep(150);
}
async function confirmOnsiteByUi(prefix, ownerName) {
  await issueOnsiteByUi(prefix);
  await signAndConfirmOnsiteByUi(prefix, ownerName);
}
const ALL_NODES = ['kickoff', 'protect', 'demolish', 'mep', 'waterproof', 'masonry', 'wood', 'paint', 'cabinet', 'install', 'clean', 'final'];

// 依次点「开始施工 → 完成节点」推完一组工序（需当前角色是工程管家，且停在施工节点页签）
async function walkNodes(ids, prefix) {
  for (const id of ids) {
    await click('[data-node-start="' + id + '"]', prefix + ' 开工 ' + id);
    await waitFor('B18.store.get().build.nodes.find(function(n){return n.id===' + JSON.stringify(id) + "}).status==='doing'", prefix + ' doing ' + id);
    await click('[data-node-finish="' + id + '"]', prefix + ' 完成 ' + id);
    await waitFor('B18.store.get().build.nodes.find(function(n){return n.id===' + JSON.stringify(id) + "}).status==='done'", prefix + ' done ' + id);
    // v1.11：完成节点后由客户确认验收（本地演示临时切到 customer），再切回工程管家重渲染，下一道工序才能开工
    const acc = await evaluate('(function(){B18.session.role="customer";var r=B18.actions.confirmNodeAccept(' + JSON.stringify(id) + ',{});B18.session.role="manager";B18.__render();return !!(r&&r.ok);})()');
    if (!acc) throw new Error('walkNodes accept failed: ' + id);
    await sleep(160);
  }
}

// 直接用 actions 走完「生成合同 → 客户签甲方 → 业务员签乙方」，结束时角色停在工程管家（打开施工屏）
async function finishContractByApi() {
  await evaluate("(function(){B18.session.role='sales';B18.actions.createContract();B18.session.role='customer';B18.actions.signContract('owner',{name:'王女士',agree:true});B18.session.role='sales';B18.actions.signContract('sales',{name:'李顾问'});B18.setRole('manager');})()");
  await sleep(200);
}

async function checkNoOverflow(label) {
  const m = await evaluate('({sw:document.documentElement.scrollWidth, iw:window.innerWidth, body:document.body.scrollWidth})');
  // mobile 模拟下内容溢出会把布局视口撑宽（innerWidth 从 375 变大），所以同时要求视口没被撑开。
  ok(m.sw <= m.iw + 1 && m.body <= m.iw + 1 && m.iw <= 376, label + ' 无横向溢出 (' + m.sw + '/' + m.body + ' vs ' + m.iw + ')', m);
}

async function main() {
  await connect();
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1100, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: pageUrl });
  await waitFor("document.readyState==='complete' && document.querySelectorAll('.qa-group').length===3 && document.querySelectorAll('.qa-q').length===4", 'knowledge loaded');

  ok((await evaluate('document.querySelector("h1").innerText')).includes('先看效果'), '首页主标题');
  ok((await evaluate('document.querySelectorAll(".qa-group").length')) === 3, '知识问答 3 个分组');
  ok((await evaluate('document.querySelectorAll(".qa-q").length')) === 4, '知识问答首组 4 题');
  await click('.qa-q[data-q="3"]', '最终报价题');
  ok((await evaluate('document.getElementById("qa-answer-title").innerText')).includes('最终报价'), '最终报价题答案切换');
  ok((await evaluate('document.body.innerText')).includes('不是最终报价') || (await evaluate('document.body.innerText')).includes('不是'), '第 6 题答案口径');
  await click('.qa-group[data-group="1"]', '切到工艺与保护组');
  await waitFor("document.querySelector('.qa-q[data-q=\"7\"]')", 'group 2 rendered');
  await click('.qa-q[data-q="7"]', '扩展项目怎么计价');
  ok((await evaluate('document.getElementById("qa-answer-title").innerText')).includes('扩展项目'), '第 8 题答案切换');
  ok((await evaluate('document.getElementById("qa-answer-tag").innerText')).includes('演示规则'), '扩展规则题标注演示规则');
  await click('.qa-group[data-group="0"]', '切回费用与暂估组');
  await shot('01-knowledge');

  // 重置
  await click('#reset-demo', '重置演示');
  await waitFor("location.hash==='#/knowledge'", 'reset -> knowledge');
  ok((await evaluate('B18.store.get().step')) === 'inquiry', '重置后 step=inquiry');
  ok((await evaluate('B18.store.get().scheme')) === null, '重置后 scheme=null');

  // v1.3 范围屏（新版第 2 屏）：先定改造范围，再进风格配色
  ok((await evaluate('document.querySelectorAll(".step").length')) === 8, '顶部 8 步：咨询 / 范围 / 风格配色 / 暂估 / 预约 / 现场核查 / 合同 / 施工');
  ok((await evaluate('document.querySelectorAll(".flow-list li").length')) === 5, '首页链路 5 步');
  await click('#screen-knowledge .know-cta a[href="#/scope"]', '先选改造范围');
  await waitFor("location.hash==='#/scope'", 'route scope');
  await waitFor("document.querySelector('[data-scope-official]') && document.querySelector('[data-scope-apply]')", 'scope wizard');
  ok((await evaluate('document.querySelector(".scope-official").innerText')).includes('960'), '范围屏保留官方样例入口与 960 口径');
  ok((await evaluate('document.querySelector(".scope-summary-title").innerText')) === '整屋全改 · 轻改 · 半包', '默认整屋全改 · 轻改 · 半包');
  ok((await evaluate('document.querySelector(".scope-summary-pricing").innerText')).includes('按施工面积'), '整屋按施工面积计价');
  ok((await evaluate('document.querySelector(".scope-summary-count").innerText')).includes('清单 8 项'), '轻改 8 项清单');
  ok((await evaluate('B18.store.get().scope')) === null, '未点生成前不写 state.scope');

  // 官方样例主线：从范围屏走官方样例 → 风格配色
  await click('[data-scope-official]', '用官方样例去选风格配色');
  await waitFor("location.hash==='#/design'", 'route design');
  await waitFor("document.querySelectorAll('.style-card').length===6", 'style cards (official template)');
  ok((await evaluate('document.querySelectorAll(".style-card").length')) === 6, '官方模板 6 个风格卡（官方 + 5 演示）');
  ok(await evaluate('!!document.querySelector(".style-card[data-style=\\"official\\"]")'), '官方模板含官方样例风格');
  ok((await evaluate('document.querySelectorAll(".design-card").length')) === 2, '默认官方样例风格显示两版配色卡');
  ok((await evaluate('document.querySelectorAll(".swatch").length')) === 0, '未展开全部色库时只显示当前风格的 2 色大卡');
  ok((await evaluate('document.querySelectorAll(".compare-card").length')) === 2, '默认 2 格对比');
  ok((await evaluate('document.body.innerText')).includes('预置配色示意'), '配色标注非实拍');
  await click('.design-card[data-scheme="cream"]', '选米白');
  ok((await evaluate('B18.store.get().scheme')) === 'cream', 'scheme=cream');
  await shot('02-design');
  await click('[data-confirm]', '生成暂估单');
  await waitFor("location.hash==='#/quote'", 'route quote');
  await waitFor("document.querySelector('[data-quote-total]')", 'quote rendered');

  // 暂估单
  ok((await evaluate('document.querySelector("[data-quote-total]").innerText')).includes('960'), '暂估合计 960');
  ok((await evaluate('document.querySelectorAll(".b18-table tr.is-pending").length')) === 3, '3 项待核查');
  ok(!(await evaluate('document.querySelector(".b18-table").innerText')).match(/¥\s*0\b/), '待核查表格无 ¥0');
  ok((await evaluate('document.body.innerText')).includes('不含 3 项待核查'), '合计口径含待核查说明');
  await shot('03-quote');

  // 下单：暂估单主按钮先确认下单（冻结 DD 单号与金额），再进预约
  ok((await evaluate('B18.store.get().order')) === null, '下单前没有订单');
  ok((await evaluate('document.body.innerText')).includes('确认下单'), '暂估单主按钮为确认下单');
  await click('#quote-go-appointment', '确认下单并预约');
  await waitFor("location.hash==='#/appointment'", 'route appointment');
  await waitFor("document.querySelector('#appointment-form')", 'appointment form');
  ok(/^DD-\d{8}-\d{4}$/.test(await evaluate('B18.store.get().order.code')), '下单生成 DD-YYYYMMDD-NNNN 订单号');
  ok((await evaluate('B18.store.get().order.total')) === 960, '下单金额 960 冻结');
  await shot('04-appointment');
  // 空提交必须被拦截
  await click('#appt-submit', '空提交');
  ok((await evaluate('location.hash')) === '#/appointment', '空表单不跳转');
  ok((await evaluate('document.querySelectorAll(".b18-field-error:not([hidden])").length')) >= 3, '空表单显示字段错误');
  ok((await evaluate('B18.store.get().appointment')) === null, '空提交未写预约');

  await setValue('[name="date"]', localTomorrow());
  await click('input[name="slot"]', '选时段');
  await setValue('[name="address"]', '昆明市五华区演示路 18 号 3 栋 501（演示）');
  await setValue('[name="contact"]', '王女士（演示）');
  await setValue('[name="note"]', '保留木地板，希望周五前完工（仅记录诉求）');
  await click('#appt-submit', '提交预约');
  await waitFor("B18.store.get().appointment !== null", 'appointment saved');
  await waitFor("document.body.innerText.indexOf('已预约')>=0", 'appointment success card');
  ok((await evaluate('B18.store.get().appointment.address')).includes('演示路'), '预约地址已保存');
  ok((await evaluate('B18.store.get().appointment.status')) === 'pending', '客户提交后预约是「待确认」');
  ok(await evaluate('document.querySelector("#appt-confirm") !== null && document.querySelector("#appt-confirm").disabled === true'), '客户角色下「确定预约」禁用（需装修业务员）');
  ok((await evaluate('document.querySelectorAll(".role-btn").length')) === 3, '角色条 3 个角色：客户 / 装修业务员 / 工程管家');
  await shot('05-appointment-success');
  // v1.6：预约确认由装修业务员点「确定预约」
  await role('sales');
  await waitFor("document.querySelector('#appt-confirm') && document.querySelector('#appt-confirm').disabled === false", 'sales can confirm appointment');
  await click('#appt-confirm', '装修业务员：确定预约');
  await waitFor("B18.store.get().appointment.status==='confirmed'", 'appointment confirmed');
  ok((await evaluate('document.body.innerText')).includes('已确认'), '预约时间线显示已确认');
  ok(await evaluate('document.querySelector("#appt-to-onsite") !== null && document.querySelector("#appt-to-onsite").disabled === true'), '业务员角色下「开始现场核查」禁用（需工程管家）');
  await shot('05b-appointment-confirmed');
  await role('manager');
  await waitFor("document.querySelector('#appt-to-onsite') && document.querySelector('#appt-to-onsite').disabled === false", 'manager can go onsite');
  await click('#appt-to-onsite', '工程管家：进入现场核查');
  await waitFor("location.hash==='#/onsite'", 'route onsite');
  await waitFor("document.querySelector('[data-action=\"confirm-onsite\"]')", 'onsite pre-confirm');
  await shot('06-onsite-pre');

  // v1.9.1：首屏「核查流程」卡（4 步状态 + 当前该点的按钮）—— 不滚动就能看到，不用再往下找「出具核查单」
  const flowTop = await evaluate("(function(){var f=document.querySelector('[data-onsite-flow]'); if(!f) return null; var r=f.getBoundingClientRect(); return {top: Math.round(r.top + window.scrollY), bottom: Math.round(r.bottom + window.scrollY), vh: window.innerHeight, stage: f.getAttribute('data-stage'), steps: f.querySelectorAll('[data-flow-step]').length};})()");
  ok(!!flowTop && flowTop.top < flowTop.vh, 'v1.9.1 首屏就有「核查流程」卡（top ' + (flowTop && flowTop.top) + ' < ' + (flowTop && flowTop.vh) + '）', flowTop);
  ok(!!flowTop && flowTop.stage === 'record' && flowTop.steps === 4, 'v1.9.1 流程卡 4 步：① 现场核查 / ② 出具核查内容 / ③ 双方确认 / ④ 更新报价', flowTop);
  ok(await evaluate("!!document.querySelector('[data-onsite-flow] [data-flow-action]') && document.querySelector('[data-onsite-flow] [data-flow-action]').disabled === true"), 'v1.9.1 未填全核查表：首屏「出具核查单」禁用');
  ok(await evaluate("!!document.querySelector('[data-onsite-flow] [data-action=\"mark-checks-ok\"]') && !!document.querySelector('[data-onsite-flow] [data-scroll-to=\"onsite-checks-title\"]')"), 'v1.9.1 首屏流程卡里有「未记录项全部标为正常」与「去填核查表 ↓」');
  ok((await evaluate("document.querySelector('[data-onsite-flow]').innerText")).includes('还有 8 项核查表未记录结论') || (await evaluate('document.body.innerText')).includes('还差 8 项'), 'v1.9.1 首屏流程卡写出还差几项');

  // v1.9 现场核查三步：① 核查表填全 → ② 出具核查内容 → ③ 双方确认 → 更新报价
  ok(await evaluate("document.querySelector('[data-action=\"confirm-onsite\"]').disabled === true"), '未出具核查单：双方确认并更新报价禁用');
  ok(await evaluate("!!document.querySelector('[data-action=\"issue-onsite-report\"]') && !!document.querySelector('[data-action=\"mark-checks-ok\"]')"), '现场页有「出具核查单」与一键标正常入口');
  ok((await evaluate('document.body.innerText')).includes('② 出具核查内容') && (await evaluate('document.body.innerText')).includes('③ 双方确认'), '现场页显示 ② 出具核查内容 / ③ 双方确认 两段');
  await issueOnsiteByUi('主流程');
  ok(/^HC-\d{8}-\d{4}$/.test(await evaluate('B18.store.get().onsiteReport.code')), '出具核查单：HC-YYYYMMDD-NNNN');
  ok((await evaluate('B18.quote.totals(B18.store.get()).total')) === 960, '出具后报价仍是 960');
  ok((await evaluate('B18.store.get().onsiteReport.quoteAfter')) === 1080, '核查单预览：960 → 1,080');
  ok((await evaluate('document.body.innerText')).includes('已出具 · 待双方确认'), '页面显示已出具 · 待双方确认');
  ok((await evaluate("document.querySelector('[data-onsite-flow]').getAttribute('data-stage')")) === 'sign', 'v1.9.1 出具后流程卡进入「③ 待双方确认」');
  ok((await evaluate("(document.querySelector('[data-onsite-flow] [data-onsite-flow-code]')||{innerText:''}).innerText")) === (await evaluate('B18.store.get().onsiteReport.code')), 'v1.9.1 流程卡显示 HC 单号');
  ok(await evaluate("document.querySelector('[data-onsite-flow] [data-flow-action]').disabled === true"), 'v1.9.1 没签齐时首屏「双方确认并更新报价」也禁用');
  ok((await evaluate("document.querySelector('[data-onsite-flow]').innerText")).includes('待业主 / 委托人确认'), 'v1.9.1 首屏流程卡列出「待业主 / 委托人确认」');
  ok(await evaluate("document.querySelector('[data-action=\"confirm-onsite\"]').disabled === true"), '还没双方确认：更新报价按钮仍禁用');
  ok((await evaluate('document.body.innerText')).includes('待业主 / 委托人确认') && (await evaluate('document.body.innerText')).includes('待现场核查人确认'), '按钮下逐条列出缺项原因');
  ok(await evaluate('document.querySelector("#sign-owner").disabled === false'), '已出具后客户可填写业主签字');
  await shot('06b-onsite-report-issued');
  // v1.13：核查单已出具后，客户在预约屏刷新页面也能点「开始现场核查 →」进现场页签业主 / 勾选已说明
  await role('customer');
  await goto('#/appointment');
  await send('Page.reload', { ignoreCache: true });
  await waitFor("document.readyState==='complete' && !!document.querySelector('#appt-to-onsite')", 'v1.13 刷新后客户预约屏渲染');
  ok((await evaluate('B18.session.role')) === 'customer', 'v1.13 刷新后仍是客户角色');
  ok(await evaluate("document.querySelector('#appt-to-onsite').disabled === false"), 'v1.13 已出具核查单 + 刷新后：客户角色「开始现场核查 →」可点击');
  ok((await evaluate("document.querySelector('.appt-timeline').innerText")).includes('已出具核查单 · 待双方确认'), 'v1.13 预约时间线：上门核查显示「已出具核查单 · 待双方确认」');
  ok((await evaluate('document.body.innerText')).includes('核查单已出具，待双方确认'), 'v1.13 下一步卡：核查单已出具，待双方确认');
  ok((await evaluate('document.body.innerText')).includes('已出具 · 待双方确认：业主 / 委托人在现场核查页填写姓名并勾选「已说明」'), 'v1.13 角色提示：指引业主 / 委托人到现场核查页确认');
  await click('#appt-to-onsite', 'v1.13 客户：点「开始现场核查 →」');
  await waitFor("location.hash==='#/onsite'", 'v1.13 客户从预约屏进入现场核查页');
  await waitFor("!!document.querySelector('#sign-owner') && !document.querySelector('#sign-owner').disabled", 'v1.13 客户进入现场页后可填业主 / 委托人');
  ok(await evaluate("document.querySelector('[data-action=\"confirm-onsite\"]').disabled === true"), 'v1.13 客户仍不能点「双方确认并更新报价」（只给工程管家）');
  await role('manager');
  await waitFor("!!document.querySelector('#sign-inspector') && !document.querySelector('#sign-inspector').disabled", 'v1.13 切回工程管家可签现场核查人');
  await signAndConfirmOnsiteByUi('主流程');
  ok((await evaluate('B18.quote.totals(B18.store.get()).total')) === 1080, '确认后 1080');
  ok((await evaluate('B18.quote.totals(B18.store.get()).pendingCount')) === 3, '确认后仍 3 项待核查');
  ok((await evaluate('document.body.innerText')).includes('1,080'), '现场页显示 1,080');
  ok(await evaluate('!document.querySelector(\'[data-action="confirm-onsite"]\')'), '确认按钮已消失');
  const firstBuild = await evaluate('JSON.stringify({order:B18.store.get().order,build:B18.store.get().build})');
  await evaluate('B18.actions.confirmOnsite(); B18.actions.confirmOnsite();');
  const againBuild = await evaluate('JSON.stringify({order:B18.store.get().order,build:B18.store.get().build})');
  ok(firstBuild === againBuild && (await evaluate('B18.quote.totals(B18.store.get()).total')) === 1080, '重复确认幂等：订单与施工单只生成一次');
  ok((await evaluate('B18.store.get().order.total')) === 960, '下单金额保持 960 冻结（确认后暂估 1,080 不回写订单）');
  ok((await evaluate('B18.store.get().build.orderCode')) === (await evaluate('B18.store.get().order.code')), '施工单挂订单号');
  ok(/^SG-\d{8}-\d{4}$/.test(await evaluate('B18.store.get().build.code')), '施工单号 SG-YYYYMMDD-NNNN');
  ok((await evaluate('document.body.innerText')).includes('去签合同'), '现场确认页出现去签合同入口');
  // v1.9.1：已确认态——流程卡全完成、确认摘要（核查单 / 施工单 / 确认人 / 时间）、双方确认清单、没有可点的「撤回重出」
  ok((await evaluate("document.querySelector('[data-onsite-flow]').getAttribute('data-stage')")) === 'done', 'v1.9.1 确认后流程卡 data-stage=done');
  ok((await evaluate("document.querySelector('[data-onsite-flow]').innerText")).includes('去签合同') && (await evaluate("document.querySelector('[data-onsite-flow]').innerText")).includes('已更新 ¥1,080'), 'v1.9.1 确认后首屏流程卡：已更新 ¥1,080 + 去签合同');
  const confMeta = await evaluate("(document.querySelector('[data-onsite-confirmed-meta]')||{innerText:''}).innerText.replace(/\\s+/g,' ')");
  ok(confMeta.includes('核查单号') && confMeta.includes('HC-') && confMeta.includes('施工单号') && confMeta.includes('SG-') && confMeta.includes('确认人') && confMeta.includes('双方确认时间'), 'v1.9.1 确认摘要：核查单号 / 施工单号 / 确认人 / 双方确认时间', confMeta);
  ok(await evaluate("document.querySelectorAll('[data-sign-status]').length === 4 && document.querySelectorAll('[data-sign-status].is-done').length === 4"), 'v1.9.1 双方确认状态清单 4 项全部已确认（业主 / 核查人 / 已说明 / 确认并更新报价）');
  ok((await evaluate("document.querySelector('[data-sign-status=\"confirm\"]').innerText")).includes('¥960 → ¥1,080'), 'v1.9.1 确认状态清单写出报价 ¥960 → ¥1,080');
  ok(await evaluate("document.querySelectorAll('[data-action=\"revoke-onsite-report\"]').length === 0 && document.querySelectorAll('[data-action=\"issue-onsite-report\"]').length === 0"), 'v1.9.1 已确认后没有「撤回重出」/「出具核查单」按钮');
  const reportCardTxt = await evaluate("document.querySelector('[data-onsite-report]').innerText.replace(/\\s+/g,' ')");
  ok(reportCardTxt.includes('核查单号') && reportCardTxt.includes('HC-') && reportCardTxt.includes('调整前 ¥960 → 调整后 ¥1,080') && reportCardTxt.includes('确认人'), 'v1.9.1 现场核查单：核查单号 / 出具人 / 调整前后报价 / 确认人', reportCardTxt.slice(0, 200));
  await shot('07-onsite-done');

  // v1.6：现场确认 → 合同签订（业务员生成 → 客户签甲方 → 业务员签乙方 → 合同生效才进施工）
  await click('[data-action="go-build"]', '去签合同');
  await waitFor("location.hash==='#/contract'", 'route contract');
  await waitFor("document.querySelector('.contract-page')", 'contract rendered');
  ok((await evaluate('document.body.innerText')).includes('待生成合同'), '合同屏初始为待生成合同');
  ok(await evaluate('document.querySelector("[data-action=\\"create-contract\\"]").disabled === true'), '工程管家不能生成合同（按钮禁用）');
  ok((await evaluate('document.querySelector("[data-contract-sheet]").innerText')).includes('生成后自动编号'), '未生成前显示合同草稿预览');
  await shot('07b-contract-draft');
  await role('sales');
  await waitFor("document.querySelector('[data-action=\"create-contract\"]').disabled === false", 'sales can create contract');
  await click('[data-action="create-contract"]', '装修业务员：生成合同');
  await waitFor("B18.store.get().contract !== null", 'contract created');
  ok(/^HT-\d{8}-\d{4}$/.test(await evaluate('document.querySelector("[data-contract-code]").innerText')), '合同编号 HT-YYYYMMDD-NNNN');
  ok((await evaluate('B18.store.get().contract.amount')) === 960, '合同价款 = 下单冻结金额 960');
  ok((await evaluate('document.querySelector("[data-contract-sheet]").innerText')).includes('人民币（大写）'), '合同显示金额大写');
  ok((await evaluate('document.querySelector("[data-contract-sheet]").innerText')).includes('玖佰陆拾元整'), '合同大写玖佰陆拾元整');
  ok(await evaluate('document.querySelector("[data-action=\\"sign-owner\\"]").disabled === true && document.querySelector("[data-action=\\"sign-sales\\"]").disabled === false'), '业务员只能签乙方');
  await shot('07c-contract-unsigned');
  await click('[data-action="sign-sales"]', '装修业务员：乙方签字');
  await waitFor("B18.store.get().contract.signB !== null", 'sales signed');
  ok((await evaluate('B18.store.get().contract.status')) === 'draft', '只有乙方签字时合同不生效');
  ok((await evaluate('B18.store.get().step')) === 'onsite', '合同未生效流程仍停在现场核查');
  // 客户签甲方
  await role('customer');
  await waitFor("document.querySelector('[data-action=\"sign-owner\"]').disabled === false", 'customer can sign owner');
  ok(await evaluate('document.querySelector("[data-action=\\"sign-sales\\"]").disabled === true'), '客户不能签乙方');
  await evaluate('document.getElementById("sign-a-agree").click()');
  await click('[data-action="sign-owner"]', '客户：甲方签字');
  await waitFor("B18.store.get().contract.status==='signed'", 'contract signed');
  ok(await evaluate('!!document.querySelector("[data-contract-signed]")'), '合同生效卡出现');
  ok((await evaluate('B18.store.get().step')) === 'updated', '合同生效后流程进入施工阶段');
  ok((await evaluate('document.body.innerText')).includes('合同已生效'), '合同屏显示已生效');
  await shot('07d-contract-signed');
  await role('manager');
  await click('[data-action="go-build"]', '合同生效后进入施工');
  await waitFor("location.hash==='#/build'", 'route build');
  await waitFor("document.querySelector('.build-page') && document.querySelectorAll('[data-buy-row]').length===2", 'build rendered');
  ok((await evaluate('document.querySelector("[data-build-total]").innerText')).includes('1,080'), '施工屏显示已确认金额 1,080');
  const buildText = await evaluate('document.body.innerText');
  ok(buildText.includes('墙面涂料') && buildText.includes('基层修补材料'), '采购项 2 种材料');
  ok(buildText.includes('32 平方米') && buildText.includes('3 平方米'), '采购数量为数值（32 平方米 / 3 平方米）');
  ok(buildText.includes('待采购'), '采购项初始待采购');
  ok((await evaluate('document.querySelector("[data-build-pct]").innerText')).includes('0%'), '初始进度 0%');
  await shot('08-build-purchase');

  // 采购项逐级：待采购 → 已下单 → 已到货 → 已进场（含短少拒验收与补登记）
  await click('[data-buy-order="mat-paint"]', '采购：墙面涂料下单');
  await waitFor("B18.store.get().build.purchase[0].status==='ordered'", 'paint ordered');
  ok((await evaluate('document.body.innerText')).includes('已下单'), '页面显示已下单');
  await setValue('[data-arrived-qty="mat-paint"]', '20');
  await click('[data-buy-receive="mat-paint"]', '采购：涂料到货 20（短少）');
  await waitFor("B18.store.get().build.purchase[0].status==='arrived'", 'paint arrived');
  ok((await evaluate('B18.store.get().build.purchase[0].arrivedQty')) === 20, '登记到货 20 平方米');
  ok(await evaluate('document.querySelector("[data-buy-accept=\\"mat-paint\\"]").disabled === true'), '短少时验收按钮禁用');
  ok((await evaluate('document.body.innerText')).includes('缺 12 平方米'), '页面标出缺 12 平方米');
  ok((await evaluate('document.querySelector("[data-arrived-qty=\\"mat-paint\\"]").value')) === '12', '补登记输入框预填缺口 12');
  await click('[data-buy-receive="mat-paint"]', '采购：补登记到货 12');
  await waitFor("B18.store.get().build.purchase[0].arrivedQty===32", 'paint arrived full');
  ok(await evaluate('document.querySelector("[data-buy-accept=\\"mat-paint\\"]").disabled === false'), '补足后验收按钮可用');
  await click('[data-buy-accept="mat-paint"]', '采购：涂料验收入场');
  await waitFor("B18.store.get().build.purchase[0].status==='accepted'", 'paint accepted');
  ok((await evaluate('document.body.innerText')).includes('已进场 1 / 2'), '采购进度 1 / 2');
  await click('[data-buy-order="mat-repair"]', '采购：修补材料下单');
  await waitFor("B18.store.get().build.purchase[1].status==='ordered'", 'repair ordered');
  await click('[data-buy-receive="mat-repair"]', '采购：修补材料全额到货');
  await waitFor("B18.store.get().build.purchase[1].status==='arrived'", 'repair arrived');
  await click('[data-buy-accept="mat-repair"]', '采购：修补材料验收入场');
  await waitFor("B18.store.get().build.purchase[1].status==='accepted'", 'repair accepted');
  ok((await evaluate('document.body.innerText')).includes('已进场 2 / 2'), '采购进度 2 / 2');
  ok((await evaluate('B18.quote.totals(B18.store.get()).officialTotal')) === 1080, '采购推进不改变报价');
  await shot('09-build-purchased');

  // 节点：12 道标准工序；前序完成 + 本节点采购全部进场才可开工；完成节点推进进度
  await click('[data-build-tab="nodes"]', '切到施工节点页签');
  await waitFor("document.querySelectorAll('[data-node]').length===12", 'nodes rendered');
  ok(await evaluate('document.querySelector("[data-node-start=\\"paint\\"]").disabled === true'), '前序未完成时墙面施工不可开工');
  ok(await evaluate('document.querySelector("[data-node-start=\\"kickoff\\"]").disabled === false'), '开工交底可直接开工');
  await click('[data-node-start="kickoff"]', '节点：开工交底开工');
  await waitFor("B18.store.get().build.nodes[0].status==='doing'", 'kickoff started');
  ok(await evaluate('!!document.querySelector("[data-node-finish=\\"kickoff\\"]")'), '施工中出现完成节点按钮');
  ok((await evaluate('document.querySelectorAll("[data-work-item]").length')) === 4, '开工交底展开 4 个施工项');
  ok(await evaluate('document.querySelector("[data-work-item=\\"kickoff:site\\"]").disabled === false'), '施工中节点的施工项可勾选');
  await click('[data-work-item="kickoff:site"]', '节点：勾选施工项 现场交底');
  await waitFor("B18.store.get().build.nodes[0].doneItems.indexOf('site')>=0", 'work item checked');
  ok((await evaluate('B18.quote.build.view(B18.store.get()).nodes[0].pct')) === 25, '勾选 1 / 4 施工项 → 开工交底 25%');
  await shot('08b-work-items');
  await click('[data-node-finish="kickoff"]', '节点：开工交底完成');
  await waitFor("B18.store.get().build.nodes[0].status==='done'", 'kickoff done');
  await waitFor("document.querySelector('[data-build-pct]').innerText.indexOf('8%')>=0", 'pct 8');
  ok((await evaluate('B18.store.get().build.finishedAt')) === 0, '未全部完成不写完工');
  // v1.11：完成节点后待客户验收 —— 下一道工序被门禁挡住，顶部出现「待您验收」卡与下一步引导
  ok(await evaluate("document.querySelector('[data-node-start=protect]').disabled === true"), 'v1.11 节点：客户未验收时下一道工序不可开工');
  ok((await evaluate("document.querySelector('li[data-node=kickoff]').innerText")).includes('待客户验收'), 'v1.11 节点：徽标显示待客户验收');
  ok(await evaluate("!!document.querySelector('[data-build-accept-queue] [data-accept-node=kickoff]')"), 'v1.11 施工：顶部出现「待您验收」卡（开工交底）');
  ok((await evaluate("document.querySelector('[data-build-next]').innerText")).includes('待您验收'), 'v1.11 施工：下一步引导提示有待验收');
  // 客户角色：点选预设填验收备注 → 确认验收
  await role('customer');
  await waitFor("!!document.querySelector('[data-action=confirm-node-accept][data-node=kickoff]') && !document.querySelector('[data-action=confirm-node-accept][data-node=kickoff]').disabled", 'v1.11 施工：客户可确认验收');
  await evaluate("document.querySelector('[data-accept-note=kickoff]').click()");
  await waitFor("!!document.querySelector('[data-pick-menu] [data-pick-value]')", 'v1.11 施工：验收备注点选菜单弹出');
  ok((await evaluate("document.querySelectorAll('[data-pick-menu] [data-pick-value]').length")) >= 3, 'v1.11 施工：点选菜单列出预设备注');
  const pickNote = await evaluate("document.querySelector('[data-pick-menu] [data-pick-value]').getAttribute('data-pick-value')");
  await click('[data-pick-menu] [data-pick-value]', 'v1.11 施工：点选一条验收备注');
  ok((await evaluate("document.querySelector('[data-accept-note=kickoff]').value")) === pickNote, 'v1.11 施工：点选后写入验收备注输入框');
  await click('[data-action="confirm-node-accept"][data-node="kickoff"]', 'v1.11 施工：客户确认开工交底验收');
  await waitFor("B18.store.get().build.nodes[0].acceptAt>0", 'v1.11 施工：开工交底已客户验收');
  ok((await evaluate('B18.store.get().build.nodes[0].acceptNote')) === pickNote, 'v1.11 施工：验收备注写入 state');
  ok((await evaluate('B18.store.get().build.nodes[0].acceptBy')) === '王女士（演示）', 'v1.11 施工：验收人回落预约联系人');
  ok((await evaluate("!!document.querySelector('[data-accept-node=kickoff]')")) === false, 'v1.11 施工：验收后从待验收队列移除');
  await role('manager');
  await waitFor("document.querySelector('[data-node-start=protect]').disabled === false", 'v1.11 施工：客户验收后成品保护可开工');
  // 依次完成 protect → wood（第 2–7 道）到达 58%，再到墙面施工（第 8 道，等采购已进场）
  await walkNodes(ALL_NODES.slice(1, 7), '节点 v1.6');
  await waitFor("document.querySelector('[data-build-pct]').innerText.indexOf('58%')>=0", 'pct 58');
  ok(await evaluate('document.querySelector("[data-node-start=\\"paint\\"]").disabled === false'), '前序完成 + 采购进场后墙面施工可开工');
  await walkNodes(ALL_NODES.slice(7), '节点 v1.6');
  await waitFor("B18.store.get().build.finishedAt>0", 'finished');
  ok((await evaluate('document.querySelector("[data-build-pct]").innerText')).includes('100%'), '进度 100%');
  ok((await evaluate('document.body.innerText')).includes('已完工'), '页面显示已完工');
  await shot('09b-build-nodes-done');

  await click('[data-build-tab="progress"]', '切到进度页签');
  await waitFor("document.querySelectorAll('.timeline .tl-item').length===12", 'timeline rendered');
  ok((await evaluate('document.querySelectorAll(".timeline .tl-item.is-done").length')) === 12, '时间线 12 个节点全部完成');
  ok((await evaluate('document.body.innerText')).includes('当前没有阻塞项'), '完工后无阻塞项');
  await setValue('#journal-input', '墙面基层清理完成，明天开始涂刷');
  await click('[data-action="add-journal"]', '记录施工日志');
  await waitFor("B18.store.get().journal.length===1", 'journal saved');
  ok((await evaluate('document.querySelectorAll(".journal-list li").length')) === 1, '施工日志列表 1 条');
  await shot('09c-build-progress');
  await send('Page.reload', { ignoreCache: true });
  await waitFor("document.readyState==='complete' && document.querySelector('.build-page, #screen-build')", 'reload build');
  ok((await evaluate('B18.store.get().onsiteConfirmed')) === true, '刷新后现场确认仍在');
  ok((await evaluate('B18.quote.totals(B18.store.get()).total')) === 1080, '刷新后仍是 1,080');
  ok((await evaluate('B18.store.get().build.finishedAt > 0')) === true, '刷新后已完工保留');
  ok((await evaluate('B18.store.get().build.purchase.filter(p=>p.status==="accepted").length')) === 2, '刷新后采购进场状态保留');
  ok((await evaluate('B18.store.get().journal.length')) === 1, '刷新后施工日志保留');
  // 旧链接 #/progress 兼容：渲染施工屏；B18.go('progress') 归一到 #/build
  await goto('#/progress');
  await waitFor("!!document.querySelector('.build-page') && B18.router.current()==='build'", 'old progress alias renders build');
  await evaluate("B18.go('progress')");
  await waitFor("location.hash==='#/build'", 'go progress -> build hash');

  // 更新后的暂估单
  await goto('#/quote');
  await waitFor("document.querySelector('[data-quote-total]')", 'quote updated');
  ok((await evaluate('document.querySelector("[data-quote-total]").innerText')).includes('1,080'), '更新后暂估单 1,080');
  ok((await evaluate('document.querySelectorAll(".b18-table tr.is-pending").length')) === 3, '更新后仍 3 项待核查');
  ok((await evaluate('!!document.querySelector("[data-quote-order]")')) === true, '暂估单显示已下单提示条');
  ok((await evaluate('document.querySelector("[data-quote-order]").innerText')).includes('DD-'), '提示条含订单号');
  ok((await evaluate('document.querySelector("[data-quote-order]").innerText')).includes('960'), '提示条含下单金额 960');
  ok((await evaluate('document.body.innerText')).includes('进入施工'), '已现场确认后主按钮为进入施工');
  ok(!(await evaluate('document.querySelector(".b18-table").innerText')).match(/¥\s*0\b/), '更新后表格无 ¥0');
  await shot('10-quote-updated');
  const pdf = await send('Page.printToPDF', { printBackground: true, preferCSSPageSize: true });
  fs.writeFileSync(path.join(shotDir, 'quote-updated.pdf'), Buffer.from(pdf.data, 'base64'));
  ok(pdf.data.length > 20000, '打印 PDF 生成 (' + Math.round(pdf.data.length * 0.75 / 1024) + ' KB)');

  // 重置回初始
  await click('#reset-demo', '再次重置');
  await waitFor("location.hash==='#/knowledge'", 'reset back to knowledge');
  ok((await evaluate('B18.store.get().onsiteConfirmed')) === false, '重置后现场确认清空');
  ok((await evaluate('B18.quote.totals(B18.store.get()).total')) === 960, '重置后回到 960');

  // v1.1 扩展工作台：模板、项目库、演示小计、历史、配色对比
  await click('[data-open-workspace]', '打开方案抽屉');
  await waitFor("!document.getElementById('workspace-drawer').hidden", 'workspace drawer open');
  ok((await evaluate('document.querySelectorAll("#workspace-drawer .tpl-card").length')) === 6, '方案抽屉 6 个模板');
  await click('#workspace-drawer [data-template="kitchen"]', '切换厨房模板');
  await waitFor("B18.store.get().templateId==='kitchen'", 'template kitchen');
  await waitFor("document.getElementById('mode-banner').hidden===false", 'mode banner');
  ok((await evaluate('document.getElementById("mode-banner").innerText')).includes('厨房局部翻新'), '扩展模板全局提示（模板名）');
  ok((await evaluate('B18.quote.totals(B18.store.get()).pendingCount')) === 8, '厨房模板 8 项待核');
  ok((await evaluate('B18.quote.totals(B18.store.get()).officialTotal')) === 0, '扩展模板 officialTotal=0');
  await goto('#/quote');
  await waitFor("document.querySelector('[data-quote-total]')", 'kitchen quote');
  ok((await evaluate('document.querySelector("[data-quote-total]").innerText')).includes('待核价'), '未填价显示待核价');
  ok(!(await evaluate('document.body.innerText')).match(/¥\s*0\b/), '扩展模板页面无 ¥0');
  ok((await evaluate('document.querySelectorAll("[data-qty]").length')) === 8, '厨房模板 8 个可编辑行');
  await shot('10b-kitchen-quote-pending');
  const wallId = await evaluate('B18.store.get().customItems.find(x=>x.itemId==="wall_paint").id');
  await setValue('[data-qty="' + wallId + '"]', '18'); await sleep(300);
  await setValue('[data-price="' + wallId + '"]', '50'); await sleep(300);
  ok((await evaluate('B18.quote.totals(B18.store.get()).customTotal')) === 900, '填价后演示小计 900');
  ok((await evaluate('document.querySelector("[data-quote-total]").innerText')).includes('900'), '页面主 KPI 900');
  ok(!(await evaluate('document.body.innerText')).match(/¥\s*0\b/), '填价后页面无 ¥0');
  await shot('10c-kitchen-quote-priced');

  await click('[data-open-library]', '打开项目库');
  await waitFor("!document.getElementById('item-picker').hidden", 'picker open');
  ok((await evaluate('document.querySelectorAll("#item-picker .picker-item").length')) >= 3, '项目库有项目');
  await click('[data-picker-cat="floor"]', '地面类');
  await click('[data-picker-add="skirting"]', '加入踢脚线');
  await waitFor("B18.store.get().customItems.length===9", 'custom item added');
  ok((await evaluate('B18.quote.totals(B18.store.get()).pendingCount')) === 8, '新增待核项计入 pending');
  await click('#item-picker [data-picker-close]', '关闭项目库');
  const skirtingId = await evaluate('B18.store.get().customItems.find(x=>x.itemId==="skirting").id');
  await click('[data-remove-item="' + skirtingId + '"]', '移除踢脚线');
  await waitFor("B18.store.get().customItems.length===8", 'custom item removed');

  await goto('#/onsite');
  await waitFor("document.querySelector('[data-action=\"confirm-onsite\"]')", 'kitchen onsite');
  ok((await evaluate('document.body.innerText')).includes('扩展'), '现场页标识扩展模板');
  await role('manager');
  ok((await evaluate('B18.store.get().onsiteReport')) == null, '扩展模板：还没出具核查单');
  await confirmOnsiteByUi('扩展模板');
  await waitFor("B18.store.get().onsiteConfirmed===true", 'kitchen onsiteConfirmed');
  ok((await evaluate('B18.store.get().onsiteReport.quoteAfter')) === (await evaluate('B18.store.get().onsiteReport.quoteBefore')), '扩展模板：出具不自动加 120（quoteAfter = quoteBefore）');
  ok((await evaluate('B18.store.get().customItems.length')) === 8, '扩展模板确认不自动加行');
  ok((await evaluate('B18.quote.totals(B18.store.get()).total')) === 900, '确认后演示合计仍 900');
  ok((await evaluate('B18.store.get().order.total')) === 900, '扩展模板现场确认自动补单：下单金额 900');
  await finishContractByApi();
  await goto('#/build');
  await waitFor("document.body.innerText.indexOf('墙面涂料')>=0", 'kitchen procurement');
  ok((await evaluate('document.body.innerText')).includes('18 平方米'), '采购按 18㎡ 推导（数值数量 + 单位）');
  ok(!(await evaluate('document.body.innerText')).includes('按 18 平方米备料'), '不再显示旧版备料文案');
  ok((await evaluate('document.querySelector("[data-build-total]").innerText')).includes('900'), '施工屏显示已确认金额 900');
  ok((await evaluate('B18.store.get().build.nodes.length')) === 12, '扩展模板也只有 12 道标准工序（未定价的工序不带采购项）');
  ok((await evaluate('B18.store.get().build.purchase.length')) === 1, '待核价项不进采购：只有 1 条采购项');
  await shot('10d-kitchen-build');
  await role('customer');

  await click('[data-open-workspace]', '打开方案抽屉历史');
  await waitFor("!document.getElementById('workspace-drawer').hidden", 'drawer reopen');
  await click('#workspace-drawer [data-ws-tab="history"]', '历史 tab');
  await waitFor("document.querySelectorAll('#workspace-drawer .hist-item').length>=5", 'history list');
  ok((await evaluate('document.getElementById("workspace-drawer").innerText')).includes('切换方案'), '历史含切换方案');
  ok((await evaluate('document.querySelectorAll("#workspace-drawer .hist-item").length')) >= 5, '历史记录 >=5');
  await shot('10e-history');
  await click('#workspace-drawer [data-ws-close]', '关闭抽屉');

  await goto('#/design');
  // v1.3 扩展模板（厨房）配色：先选风格，只显示该风格 5 色；未选风格不铺色卡
  await waitFor("document.querySelectorAll('.style-card').length===5", 'design styles (ext template)');
  ok((await evaluate('document.querySelectorAll(".design-card").length')) === 0, '扩展模板不出官方样例风格');
  ok((await evaluate('document.querySelectorAll(".swatch").length')) === 0, '未选风格不显示色卡');
  ok((await evaluate('document.body.innerText')).includes('还没选风格'), '未选风格给提示');
  await click('.style-card[data-style="cream_wood"]', '选奶油原木风格');
  await waitFor("B18.store.get().styleId==='cream_wood'", 'style cream_wood');
  await waitFor("document.querySelectorAll('#swatch-grid .swatch').length===5", 'cream_wood 5 colors');
  ok((await evaluate('document.querySelector("#swatch-grid").innerText')).includes('暖白'), '只显示奶油原木推荐色（暖白…）');
  ok(!(await evaluate('document.querySelector("#swatch-grid").innerText')).includes('墨绿'), '不含其它风格的墨绿');
  ok((await evaluate('B18.store.get().compareColors.length')) === 3, '选风格后对比条换成该风格前 3 色');
  await click('.swatch[data-color="apricot"]', '对比已满 3 个时再加浅杏');
  ok((await evaluate('B18.store.get().compareColors.length')) === 3, '对比最多 3 个，第 4 个被拒绝');
  ok((await evaluate('B18.store.get().compareColors')).includes('apricot') === false, '浅杏未进入对比');
  await click('.swatch[data-color="oatmeal"]', '移出燕麦白');
  ok((await evaluate('B18.store.get().compareColors')).includes('oatmeal') === false, '燕麦白移出对比');
  await click('.swatch[data-color="apricot"]', '浅杏加入对比');
  ok((await evaluate('B18.store.get().compareColors')).includes('apricot'), '浅杏进入对比');
  ok((await evaluate('B18.store.get().compareColors.length')) === 3, '对比仍是 3 个');
  await click('#swatch-grid [data-set-primary="apricot"]', '设浅杏为主色');
  ok((await evaluate('B18.store.get().scheme')) === 'apricot', '主色=浅杏');
  await shot('10f-design-compare');

  await click('[data-open-workspace]', '打开方案抽屉返回官方');
  await click('#workspace-drawer [data-template="official"]', '切回官方模板');
  await waitFor("B18.store.get().templateId==='official'", 'template official');
  await waitFor("document.getElementById('mode-banner').hidden===true", 'official banner hidden');
  ok((await evaluate('B18.quote.totals(B18.store.get()).officialTotal')) === 960, '切回官方 960');
  await click('#reset-demo', '扩展后重置');
  await waitFor("location.hash==='#/knowledge'", 'ext reset knowledge');

  // v1.2 官方样例行可编辑：待核查行填价、已计价行改数量、单行还原、整份恢复
  await goto('#/quote');
  await waitFor("document.querySelector('[data-qty=\"paint\"]') && document.querySelector('[data-note=\"edge\"]')", 'editable official quote');
  ok((await evaluate('document.querySelector("[data-quote-total]").innerText')).includes('960'), '编辑前官方 960');
  ok((await evaluate('document.querySelectorAll(".b18-table tr.is-pending").length')) === 3, '编辑前 3 项待核查');
  ok((await evaluate('document.querySelectorAll("[data-note]").length')) >= 4, '官方每行都有记录输入');
  ok(await evaluate('!document.querySelector(\'[data-qty="date"]\')'), '可施工日期不参与计价输入');
  await setValue('[data-qty="edge"]', '2'); await sleep(300);
  await setValue('[data-price="edge"]', '50'); await sleep(350);
  ok((await evaluate('B18.quote.totals(B18.store.get()).officialTotal')) === 1060, '官方待核查行填价后 1,060');
  ok((await evaluate('B18.quote.totals(B18.store.get()).officialPending')) === 2, '官方待核查剩 2 项');
  ok((await evaluate('document.querySelector("[data-quote-total]").innerText')).includes('1,060'), '页面主 KPI 1,060');
  ok((await evaluate('document.querySelectorAll(".b18-table tr.is-pending").length')) === 2, '页面 pending 行变 2');
  ok((await evaluate('document.body.innerText')).includes('已修改'), '出现已修改标记');
  ok(await evaluate("!!document.querySelector('[data-reset-official=\"edge\"]')"), '出现单行还原');
  ok(await evaluate("!!document.querySelector('.quote-edit-note')"), '出现官方改写提示');
  ok(!(await evaluate('document.body.innerText')).match(/¥\s*0\b/), '官方改写后无 ¥0');
  await shot('10g-official-edited');
  await click('[data-reset-official="edge"]', '还原窗边起皮行');
  await waitFor('B18.quote.totals(B18.store.get()).officialTotal===960', 'reset edge row');
  ok((await evaluate('B18.quote.totals(B18.store.get()).officialPending')) === 3, '单行还原后 3 项待核查');
  await setValue('[data-qty="paint"]', '40'); await sleep(350);
  ok((await evaluate('B18.quote.totals(B18.store.get()).officialTotal')) === 1200, '官方墙面涂刷改 40㎡ 后 1,200');
  ok((await evaluate('document.querySelector("[data-quote-total]").innerText')).includes('1,200'), '页面主 KPI 1,200');
  await click('.quote-edit-note [data-restore-official]', '恢复整份官方样例');
  await waitFor("location.hash==='#/knowledge'", 'restore official from quote');
  ok((await evaluate('B18.quote.totals(B18.store.get()).officialTotal')) === 960, '整份恢复后官方 960');
  ok((await evaluate('Object.keys(B18.store.get().officialEdits).length')) === 0, '整份恢复后无官方改写');

  // 375 视图：初始态各屏
  await send('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 1, mobile: true });
  for (const id of ['knowledge', 'scope', 'design', 'quote', 'appointment', 'onsite', 'contract', 'build']) {
    await goto('#/' + id);
    await sleep(200);
    await checkNoOverflow('375 初始 ' + id);
  }
  await click('[data-open-workspace]', '375 打开方案抽屉');
  await waitFor("!document.getElementById('workspace-drawer').hidden", '375 drawer open');
  await checkNoOverflow('375 方案抽屉');
  await click('#workspace-drawer [data-ws-close]', '375 关闭方案抽屉');
  await evaluate("B18.actions.switchTemplate('kitchen')");
  for (const id of ['scope', 'design', 'quote', 'onsite', 'build']) {
    await goto('#/' + id);
    await sleep(200);
    await checkNoOverflow('375 扩展 ' + id);
  }
  await goto('#/quote');
  await shot('14-mobile-kitchen-quote');
  await click('[data-open-library]', '375 打开项目库');
  await waitFor("!document.getElementById('item-picker').hidden", '375 picker open');
  await checkNoOverflow('375 项目库抽屉');
  await click('#item-picker [data-picker-close]', '375 关闭项目库');
  await evaluate('B18.actions.restoreOfficialSample()');
  await shot('11-mobile-quote-empty');
  // 375 视图：完成态
await evaluate("(function(){ B18.store.reset(); B18.session.role='customer'; B18.actions.selectScheme('grey'); B18.actions.generateEstimate(); B18.actions.bookAppointment({date:'2026-12-29',slot:'上午 9:00–12:00',address:'昆明市五华区演示路 18 号（演示）',contact:'王女士（演示）',note:''}); (function(){var B=window.B18;if(B.store.get().onsiteConfirmed)return true;var s=B.store.get();var official=B.quote.isOfficialTemplate(s);B.session.role='manager';B.catalog.ONSITE_CHECKS.forEach(function(c){if(!official&&c.officialOnly)return;var v=(B.store.get().onsiteChecks&&B.store.get().onsiteChecks[c.id])||{};if(!v.status)B.actions.setOnsiteCheck(c.id,{status:'ok'});});B.actions.issueOnsiteReport();B.session.role='customer';B.actions.setOnsiteSign({owner:'王女士',agreed:true});B.session.role='manager';B.actions.setOnsiteSign({inspector:'张工'});B.actions.confirmOnsite();return B.store.get().onsiteConfirmed===true;})(); B18.session.role='sales'; B18.actions.createContract(); B18.session.role='customer'; B18.actions.signContract('owner',{name:'王女士',agree:true}); B18.session.role='sales'; B18.actions.signContract('sales',{name:'李顾问'}); B18.setRole('manager'); ['mat-paint','mat-repair'].forEach(function(id){B18.actions.orderPurchase(id);B18.actions.receivePurchase(id);B18.actions.acceptPurchase(id);}); ['kickoff','protect','demolish','mep','waterproof','masonry','wood','paint','cabinet','install','clean','final'].forEach(function(id){B18.actions.startNode(id);B18.actions.finishNode(id);B18.session.role='customer';B18.actions.confirmNodeAccept(id,{});B18.session.role='manager';}); })()");
  await sleep(150);
  for (const id of ['scope', 'design', 'quote', 'appointment', 'onsite', 'contract', 'build']) {
    await goto('#/' + id);
    await sleep(200);
    await checkNoOverflow('375 完成态 ' + id);
  }
  for (const tab of ['purchase', 'nodes', 'progress']) {
    await goto('#/build');
    await click('[data-build-tab="' + tab + '"]', '375 施工页签 ' + tab);
    await sleep(180);
    await checkNoOverflow('375 施工页签 ' + tab);
  }
  await shot('12-mobile-build-done');
  await goto('#/quote');
  await shot('13-mobile-quote-updated');


  /* ================= v1.2 五屏增强验收：咨询 / 配色 / 预约 / 现场核查 / 更新 ================= */
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1100, deviceScaleFactor: 1, mobile: false });
  await evaluate('B18.actions.resetDemo()');
  await goto('#/knowledge');
  await waitFor("document.querySelectorAll('.consult-q').length===3 && document.querySelectorAll('.consult-chip').length===9", 'knowledge consult panel');
  ok((await evaluate('document.querySelectorAll(".qa-q").length')) === 4, '咨询：默认仍是 4 题一组');
  ok((await evaluate('document.querySelector("#qa-search") !== null')), '咨询：搜索框存在');
  await click('[data-consult="residents"][data-value="yes"]', '咨询：有人居住');
  await waitFor("B18.store.get().consult.answers.residents==='yes'", 'consult residents saved');
  await click('[data-consult="floor"][data-value="keep"]', '咨询：保留木地板');
  await click('[data-consult="deadline"][data-value="friday"]', '咨询：周五前');
  await waitFor("Object.keys(B18.store.get().consult.answers).length===3", 'consult 3 answers');
  ok((await evaluate('document.getElementById("consult-count").innerText')).includes('3 / 3'), '咨询：已答 3 / 3');
  const consultText = await evaluate('document.getElementById("consult-result").innerText');
  ok(consultText.includes('木地板按原样保留') && consultText.includes('周五前'), '咨询：按固定规则生成需求摘要');
  ok(consultText.includes('32 平方米 × 30 元 = 960 元'), '咨询：摘要保留官方口径');
  ok((await evaluate('document.querySelectorAll("#consult-result [data-consult-q]").length')) >= 1, '咨询：摘要给出建议先看的问题');
  await shot('20-consult-summary');
  await click('#consult-result [data-consult-q]', '咨询：打开建议问题');
  await waitFor("B18.store.get().learned.includes(4)", 'learned includes 4');
  ok((await evaluate('document.getElementById("qa-answer-title").innerText')).includes('木地板'), '咨询：跳到对应问题');
  ok((await evaluate('document.querySelector(".qa-group[data-group=\\"1\\"]").classList.contains("is-active")')), '咨询：分组切到工艺与保护');
  ok((await evaluate('document.getElementById("qa-learned").innerText')).includes('已读 1 / 12'), '咨询：已读进度 1 / 12');
  ok(await evaluate("!!document.querySelector('.qa-q[data-q=\"4\"] .qa-q-read')"), '咨询：已读题目标记');
  await setValue('#qa-search', '1,080');
  await waitFor("document.getElementById('qa-search-status').innerText.indexOf('找到')>=0", 'search status');
  ok((await evaluate('document.getElementById("qa-search-status").innerText')).includes('找到'), '咨询：搜索状态显示命中数');
  ok((await evaluate('document.getElementById("qa-list").innerText')).includes('1,080'), '咨询：搜索结果含 1,080 问题');
  ok((await evaluate('document.querySelectorAll(".qa-q").length')) >= 1, '咨询：搜索有结果');
  await setValue('#qa-search', 'zzzz没有这个题');
  await waitFor("!!document.querySelector('.qa-empty')", 'search empty state');
  ok((await evaluate('document.querySelectorAll(".qa-q").length')) === 0, '咨询：搜索无结果时无问题项');
  ok((await evaluate('document.querySelector(".qa-empty").innerText')).includes('没有找到'), '咨询：无结果提示');
  await click('[data-qa-clear]', '咨询：清除搜索');
  await waitFor("document.querySelectorAll('.qa-q').length===4", 'search cleared');
  ok((await evaluate('B18.store.get().learned.includes(4)')) === true, '咨询：已读在下一次查询仍在');
  await shot('21-consult-search');
  await evaluate('B18.actions.resetDemo()');

  // 配色工作室：明度 / 收藏 / 色彩参数 / 相近色 / 复制
  await goto('#/design');
  await waitFor("document.querySelectorAll('.style-card').length===6 && document.querySelectorAll('.design-card').length===2", 'design v12 (style → color)');
  ok((await evaluate('document.querySelectorAll(".swatch").length')) === 0, '配色：默认只显示官方样例风格的 2 张配色卡');
  // v1.3：先选风格；「查看全部 16 色」展开后才进入原来的色库筛选（官方 2 + 演示 14 = 16）
  await click('[data-toggle-all-colors]', '配色：查看全部 16 色');
  await waitFor("document.querySelectorAll('#swatch-grid .swatch').length===16", 'library 16');
  ok((await evaluate('document.querySelector("#swatch-count").innerText')).includes('16 / 16'), '配色：全部色库 16 / 16');
  ok(await evaluate('!!document.querySelector("#swatch-grid .swatch[data-color=\\"cream\\"]") && !!document.querySelector("#swatch-grid .swatch[data-color=\\"sage\\"]")'), '配色：全部色库含官方 2 色与演示 14 色');
  ok((await evaluate('document.querySelectorAll(".light-tab").length')) === 4, '配色：4 个明度筛选');
  await click('.light-tab[data-light="deep"]', '配色：筛选深色');
  await waitFor("document.querySelectorAll('.swatch').length===3", 'light deep -> 3');
  ok((await evaluate('document.querySelectorAll(".swatch").length')) === 3, '配色：深色 3 张');
  await click('.light-tab[data-light="all"]', '配色：全部明度');
  await click('.family-tab[data-family="cool"]', '配色：冷调');
  await waitFor("document.querySelectorAll('.swatch').length===2", 'family cool -> 2');
  ok((await evaluate('document.querySelectorAll(".swatch").length')) === 2, '配色：冷调 2 张');
  await click('.family-tab[data-family="all"]', '配色：全部色系');
  await waitFor("document.querySelectorAll('.swatch').length===16", 'family all -> 16');
  await setValue('#color-search', '豆绿');
  await waitFor("document.querySelectorAll('.swatch').length===1", 'color search 豆绿');
  ok((await evaluate('document.querySelector(".swatch").innerText')).includes('豆绿'), '配色：按名字搜索');
  await setValue('#color-search', '');
  await waitFor("document.querySelectorAll('.swatch').length===16", 'color search cleared');
  await click('.swatch-fav[data-fav="sage"]', '配色：收藏鼠尾草绿');
  await waitFor("B18.store.get().favorites.includes('sage')", 'favorite saved');
  await click('[data-fav-only]', '配色：只看收藏');
  await waitFor("document.querySelectorAll('.swatch').length===1", 'fav only -> 1');
  ok((await evaluate('document.querySelector(".swatch").innerText')).includes('鼠尾草绿'), '配色：只看收藏只剩收藏色');
  await click('[data-fav-only]', '配色：取消只看收藏');
  await waitFor("document.querySelectorAll('.swatch').length===16", 'fav only off -> 16');
  await click('.swatch[data-color="sage"]', '配色：鼠尾草绿加入对比');
  await waitFor("B18.store.get().compareColors.includes('sage')", 'sage in compare');
  ok((await evaluate('document.querySelectorAll(".compare-params").length')) >= 3, '配色：对比卡显示色值/明度');
  await click('[data-set-primary="sage"]', '配色：设为主色');
  await waitFor("B18.store.get().scheme==='sage'", 'scheme sage');
  const metricsText = await evaluate('document.querySelector(".design-insight").innerText');
  ok(metricsText.includes('#A9BFA7') && metricsText.includes('HSL') && metricsText.includes('明度'), '配色：色彩参数显示');
  ok(metricsText.includes('自然'), '配色：颜色冷暖/色系描述');
  ok((await evaluate('document.querySelectorAll(".similar-chip").length')) >= 1, '配色：同色系相近色推荐');
  await click('[data-copy-palette]', '配色：复制配色卡');
  await waitFor("document.getElementById('toast').className.indexOf('is-visible')>=0", 'copy toast');
  ok((await evaluate('document.getElementById("toast").innerText')).includes('配色卡'), '配色：复制配色卡反馈');
  await shot('22-design-metrics');
  await click('.swatch-fav[data-fav="sage"]', '配色：取消收藏');
  await waitFor("B18.store.get().favorites.length===0", 'favorite removed');
  await click('[data-toggle-all-colors]', '配色：收起全部色库');
  await waitFor("document.querySelectorAll('.design-card').length===2 && document.querySelectorAll('.swatch').length===0", 'back to official style cards');
  ok((await evaluate('document.querySelector("[data-toggle-all-colors]").innerText')).includes('查看全部 16 色'), '配色：收起后按钮回到「查看全部 16 色」');
  await evaluate('B18.actions.resetDemo()');

  // 预约：快捷日期 / 房屋情况 / 预约编号 / 时间线 / 准备清单 / 日历 / 取消
  await goto('#/appointment');
  await waitFor("document.querySelector('#appointment-form')", 'appointment v12 form');
  ok((await evaluate('document.querySelectorAll(".quick-date").length')) === 7, '预约：7 个快捷日期');
  const qd = await evaluate('document.querySelectorAll(".quick-date")[2].getAttribute("data-quick-date")');
  await click('.quick-date:nth-child(3)', '预约：点快捷日期');
  ok((await evaluate('document.querySelector("[name=\\"date\\"]").value')) === qd, '预约：快捷日期写入 date 输入框');
  ok((await evaluate('document.querySelectorAll(".quick-date.is-active").length')) === 1, '预约：快捷日期高亮唯一');
  ok(await evaluate("!!document.querySelector('[name=\"houseType\"]') && !!document.querySelector('[name=\"area\"]') && !!document.querySelector('[name=\"residents\"]') && !!document.querySelector('[name=\"deadline\"]') && !!document.querySelector('[name=\"keepFloor\"]') && !!document.querySelector('[name=\"phone\"]')"), '预约：房屋情况与手机号字段存在');
  await click('input[name="slot"]', '预约：选时段');
  await setValue('[name="address"]', '昆明市五华区演示路 18 号 3 栋 501（演示）');
  await setValue('[name="contact"]', '王女士（演示）');
  await setValue('[name="phone"]', '123');
  await click('#appt-submit', '预约：手机号不合法时提交');
  await waitFor("!document.querySelector('[data-err=\"phone\"]').hidden", 'phone error visible');
  ok((await evaluate('B18.store.get().appointment')) === null, '预约：手机号不合法被拦截');
  const demoPhone = ['138', '0013', '8000'].join('');
  await setValue('[name="phone"]', demoPhone);
  await setValue('[name="houseType"]', 'living');
  await setValue('[name="area"]', '60');
  await setValue('[name="residents"]', 'yes');
  await setValue('[name="deadline"]', 'friday');
  await evaluate('document.querySelector(\'[name="keepFloor"]\').click()');
  await setValue('[name="note"]', '保留木地板，希望周五前完工（仅记录诉求）');
  await click('#appt-submit', '预约：提交完整表单');
  await waitFor("B18.store.get().appointment !== null && !!document.getElementById('appt-code')", 'appointment v12 success');
  ok(/^YY-\d{8}-\d{4}$/.test(await evaluate('document.getElementById("appt-code").innerText')), '预约：预约编号 YY-YYYYMMDD-NNNN');
  ok((await evaluate('B18.store.get().appointment.phone')) === demoPhone, '预约：手机号去掉空格后保存');
  ok((await evaluate('B18.store.get().appointment.area')) === 60, '预约：面积保存为数字');
  ok((await evaluate('B18.store.get().appointment.keepFloor')) === true, '预约：保留木地板选项保存');
  ok((await evaluate('document.querySelectorAll(".appt-timeline .appt-tl-item").length')) === 4, '预约：4 步进度时间线');
  ok((await evaluate('document.querySelectorAll(".appt-timeline .is-done").length')) === 1, '预约：已提交为完成态');
  const apptBody = await evaluate('document.body.innerText');
  ok(apptBody.includes('客厅墙面翻新') && apptBody.includes('60 平方米') && apptBody.includes('周五前'), '预约：成功卡显示房屋情况');
  ok((await evaluate('document.querySelectorAll(".prep-item").length')) === 5, '预约：5 项上门前准备');
  await click('.prep-item[data-prep="floor"]', '预约：勾选准备项');
  await waitFor("B18.store.get().apptPrep.includes('floor')", 'prep saved');
  ok((await evaluate('document.body.innerText')).includes('已准备 1 / 5'), '预约：准备进度 1 / 5');
  await click('#appt-ics', '预约：添加到日历');
  await waitFor("document.getElementById('toast').innerText.indexOf('日历')>=0", 'ics toast');
  ok((await evaluate('document.getElementById("toast").innerText')).includes('日历'), '预约：日历文件生成反馈');
  await shot('23-appointment-v12');
  await click('#appt-cancel', '预约：取消第一下');
  ok((await evaluate('document.getElementById("appt-cancel").getAttribute("data-armed")')) === '1', '预约：取消需二次确认');
  ok((await evaluate('B18.store.get().appointment')) !== null, '预约：第一下不取消');
  await click('#appt-cancel', '预约：取消第二下');
  await waitFor("B18.store.get().appointment===null && !!document.querySelector('#appointment-form')", 'appointment cancelled');
  ok((await evaluate('document.querySelectorAll(".quick-date").length')) === 7, '预约：取消后回到表单');
  await evaluate('B18.actions.resetDemo()');

  // 现场核查：清单 / 实测录入 / 实时演算 / 备注 / 改写 / 还原
  await goto('#/onsite');
  await waitFor("document.querySelectorAll('[data-onsite-checks] .onsite-check').length===8 && !!document.getElementById('onsite-repair-qty')", 'onsite v12 pending');
  await role('manager');
  ok((await evaluate('document.getElementById("onsite-repair-qty").value')) === '3', '现场：默认面积 3');
  ok((await evaluate('document.getElementById("onsite-repair-price").value')) === '40', '现场：默认单价 40');
  ok((await evaluate('document.querySelectorAll(".onsite-sketch").length')) === 2, '现场：2 张示意图（非实拍）');
  await setValue('#onsite-repair-qty', '4');
  await waitFor("document.getElementById('onsite-repair-subtotal').innerText.indexOf('160')>=0", 'live subtotal 160');
  ok((await evaluate('document.getElementById("onsite-after-total").innerText')).includes('1,120'), '现场：4×40 实时合计 1,120');
  ok((await evaluate('document.getElementById("onsite-delta").innerText')).includes('+160'), '现场：实时增量 +160');
  await setValue('#onsite-repair-price', '50');
  await waitFor("document.getElementById('onsite-repair-subtotal').innerText.indexOf('200')>=0", 'live subtotal 200');
  ok((await evaluate('document.getElementById("onsite-after-total").innerText')).includes('1,160'), '现场：4×50 实时合计 1,160');
  ok((await evaluate('document.getElementById("onsite-delta").innerText')).includes('+200'), '现场：实时增量 +200');
  await setValue('#onsite-repair-qty', '0');
  ok((await evaluate('document.getElementById("onsite-repair-subtotal").innerText')) === '待填写', '现场：面积为 0 时显示待填写');
  ok((await evaluate('document.getElementById("onsite-after-total").innerText')) === '—', '现场：非法输入不显示合计');
  await setValue('#onsite-repair-qty', '4');
  await setValue('#onsite-repair-price', '50');
  await setValue('#onsite-note-input', '窗边受潮，先铲除再修补');
  await shot('24-onsite-measure');
  // v1.9：出具核查单（带 4㎡ × 50 与备注）→ 双方确认 → 更新报价
  await issueOnsiteByUi('v1.2 现场');
  ok((await evaluate('B18.store.get().onsiteReport.repair.qty')) === 4 && (await evaluate('B18.store.get().onsiteReport.repair.price')) === 50, '核查单快照记录 4㎡ × 50 元');
  ok((await evaluate('B18.store.get().onsiteReport.quoteBefore')) === 960 && (await evaluate('B18.store.get().onsiteReport.quoteAfter')) === 1160, '核查单预览：960 → 1,160');
  ok((await evaluate('B18.quote.totals(B18.store.get()).officialTotal')) === 960, '出具后报价仍 960');
  await signAndConfirmOnsiteByUi('v1.2 现场');
  await waitFor("B18.store.get().onsiteConfirmed===true", 'onsite confirmed v12');
  ok((await evaluate('B18.quote.totals(B18.store.get()).officialTotal')) === 1160, '现场：4㎡ × 50 → 1,160');
  ok((await evaluate('B18.store.get().officialEdits.repair.qty')) === 4, '现场：改写写入 officialEdits.repair');
  ok((await evaluate('B18.store.get().onsiteNote')).includes('窗边受潮'), '现场：补充备注保存');
  const onsiteText = await evaluate('document.body.innerText');
  ok(onsiteText.includes('1,160') && onsiteText.includes('4 平方米 × 50 元'), '现场：确认页显示实测口径');
  ok(onsiteText.includes('窗边受潮') && onsiteText.includes('已修改'), '现场：确认页显示备注与已修改提示');
  ok((await evaluate('document.querySelectorAll(".onsite-check-list--mini .check-row.is-done").length')) === 2, '现场：确认清单 2 项已确认');
  ok(await evaluate('!document.querySelector(\'[data-action="confirm-onsite"]\')'), '现场：确认后按钮消失');
  await shot('25-onsite-measured');
  await role('customer');
  await evaluate("B18.actions.resetOfficialItem('repair')");
  await waitFor("B18.quote.totals(B18.store.get()).officialTotal===1080", 'onsite repair reset to 3x40');
  ok((await evaluate('B18.quote.totals(B18.store.get()).officialPending')) === 3, '现场：还原后仍 3 项待核查');
  await evaluate('B18.actions.resetDemo()');

  // v1.4 施工：采购项逐级（待采购 → 已下单 → 已到货 → 已进场）→ 节点门禁 → 进度 → 完工 → 日志 → 刷新
  await evaluate("(function(){B18.actions.resetDemo();B18.actions.selectScheme('cream');B18.actions.generateEstimate();B18.actions.bookAppointment({date:'2026-12-29',slot:'上午 9:00–12:00',address:'昆明市五华区演示路 18 号（演示）',contact:'王女士（演示）',note:''});(function(){var B=window.B18;if(B.store.get().onsiteConfirmed)return true;var s=B.store.get();var official=B.quote.isOfficialTemplate(s);B.session.role='manager';B.catalog.ONSITE_CHECKS.forEach(function(c){if(!official&&c.officialOnly)return;var v=(B.store.get().onsiteChecks&&B.store.get().onsiteChecks[c.id])||{};if(!v.status)B.actions.setOnsiteCheck(c.id,{status:'ok'});});B.actions.issueOnsiteReport();B.session.role='customer';B.actions.setOnsiteSign({owner:'王女士',agreed:true});B.session.role='manager';B.actions.setOnsiteSign({inspector:'张工'});B.actions.confirmOnsite();return B.store.get().onsiteConfirmed===true;})();B18.session.role='sales';B18.actions.createContract();B18.session.role='customer';B18.actions.signContract('owner',{name:'王女士',agree:true});B18.session.role='sales';B18.actions.signContract('sales',{name:'李顾问'});B18.setRole('manager');})()");
  await sleep(150);
  await goto('#/build');
  await waitFor("document.querySelectorAll('[data-buy-row]').length===2", 'build v14 purchase');
  ok((await evaluate('document.body.innerText')).includes('已进场 0 / 2'), '施工：采购进度 0 / 2');
  ok((await evaluate('B18.store.get().build.purchase.every(p=>p.status==="todo")')) === true, '施工：2 项采购初始待采购');
  ok((await evaluate('B18.actions.acceptPurchase("mat-paint").ok')) === false, '施工：越级验收被拒绝');
  await click('[data-buy-order="mat-paint"]', '施工：墙面涂料下单');
  await waitFor("B18.store.get().build.purchase[0].status==='ordered'", 'paint ordered');
  ok((await evaluate('document.body.innerText')).includes('已下单'), '施工：页面显示已下单');
  await setValue('[data-arrived-qty="mat-paint"]', '20');
  await click('[data-buy-receive="mat-paint"]', '施工：登记到货 20（短少）');
  await waitFor("B18.store.get().build.purchase[0].status==='arrived'", 'paint arrived short');
  ok((await evaluate('B18.store.get().build.purchase[0].arrivedQty')) === 20, '施工：登记到货 20 平方米');
  ok(await evaluate('document.querySelector("[data-buy-accept=\\"mat-paint\\"]").disabled === true'), '施工：缺料时验收按钮禁用');
  ok((await evaluate('document.body.innerText')).includes('缺 12 平方米'), '施工：标出缺 12 平方米');
  ok((await evaluate('document.querySelector("[data-arrived-qty=\\"mat-paint\\"]").value')) === '12', '施工：补登记输入框预填缺口 12');
  await click('[data-buy-receive="mat-paint"]', '施工：补登记到货 12');
  await waitFor("B18.store.get().build.purchase[0].arrivedQty===32", 'paint arrived full');
  ok(await evaluate('document.querySelector("[data-buy-accept=\\"mat-paint\\"]").disabled === false'), '施工：补足后验收按钮可用');
  await click('[data-buy-accept="mat-paint"]', '施工：涂料验收入场');
  await waitFor("B18.store.get().build.purchase[0].status==='accepted'", 'paint accepted');
  ok((await evaluate('document.body.innerText')).includes('已进场 1 / 2'), '施工：采购进度 1 / 2');
  await click('[data-buy-order="mat-repair"]', '施工：修补材料下单');
  await waitFor("B18.store.get().build.purchase[1].status==='ordered'", 'repair ordered');
  await click('[data-buy-receive="mat-repair"]', '施工：修补材料全额到货');
  await waitFor("B18.store.get().build.purchase[1].status==='arrived'", 'repair arrived');
  await click('[data-buy-accept="mat-repair"]', '施工：修补材料验收入场');
  await waitFor("B18.store.get().build.purchase[1].status==='accepted'", 'repair accepted');
  ok((await evaluate('document.body.innerText')).includes('已进场 2 / 2'), '施工：采购进度 2 / 2');
  ok((await evaluate('B18.quote.totals(B18.store.get()).officialTotal')) === 1080, '施工：采购推进不改变报价');
  await shot('26-build-procurement');

  await click('[data-build-tab="nodes"]', '施工：切到节点页签');
  await waitFor("document.querySelectorAll('[data-node]').length===12", 'nodes v14');
  ok(await evaluate('document.querySelector("[data-node-start=\\"paint\\"]").disabled === true'), '施工：前序未完成时墙面施工不可开工');
  ok(await evaluate('document.querySelector("[data-node-start=\\"kickoff\\"]").disabled === false'), '施工：开工交底可直接开工');
  await walkNodes(ALL_NODES.slice(0, 7), '施工 v1.6');
  await waitFor("document.querySelector('[data-build-pct]').innerText.indexOf('58%')>=0", 'pct 58');
  ok((await evaluate('B18.store.get().build.finishedAt')) === 0, '施工：未全部完成不写完工');
  ok(await evaluate('document.querySelector("[data-node-start=\\"paint\\"]").disabled === false'), '施工：前序完成 + 采购进场后墙面施工可开工');
  await walkNodes(ALL_NODES.slice(7), '施工 v1.6');
  await waitFor("B18.store.get().build.finishedAt>0", 'finished v14');
  ok((await evaluate('document.querySelector("[data-build-pct]").innerText')).includes('100%'), '施工：进度 100%');
  ok((await evaluate('document.body.innerText')).includes('已完工'), '施工：页面显示已完工');
  await shot('27-build-nodes-done');

  await click('[data-build-tab="progress"]', '施工：切到进度页签');
  await waitFor("document.querySelectorAll('.timeline .tl-item').length===12", 'timeline v14');
  ok((await evaluate('document.querySelectorAll(".timeline .tl-item.is-done").length')) === 12, '施工：时间线 12 个节点全部完成');
  ok((await evaluate('document.body.innerText')).includes('当前没有阻塞项'), '施工：完工后无阻塞项');
  await setValue('#journal-input', '墙面基层清理完成，明天开始涂刷');
  await click('[data-action="add-journal"]', '施工：记录施工日志');
  await waitFor("B18.store.get().journal.length===1", 'journal saved v14');
  ok((await evaluate('document.querySelectorAll(".journal-list li").length')) === 1, '施工：施工日志列表 1 条');
  await shot('28-build-progress-journal');
  await send('Page.reload', { ignoreCache: true });
  await waitFor("document.readyState==='complete' && !!document.querySelector('.build-page')", 'reload build v14');
  await click('[data-build-tab="progress"]', '刷新后切到进度页签');
  await waitFor("document.querySelectorAll('.journal-list li').length===1", 'journal after reload v14');
  ok((await evaluate('B18.store.get().build.purchase.filter(p=>p.status==="accepted").length')) === 2, '施工：刷新后采购进场状态保留');
  ok((await evaluate('B18.store.get().build.finishedAt > 0')) === true, '施工：刷新后已完工保留');
  ok((await evaluate('B18.store.get().journal.length')) === 1, '施工：刷新后施工日志保留');

  // 375 视图：新组件无横向溢出（咨询摘要 / 配色参数）
  await send('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 1, mobile: true });
  await goto('#/knowledge');
  await sleep(200);
  await checkNoOverflow('375 v1.2 咨询摘要');
  await goto('#/design');
  await sleep(200);
  await checkNoOverflow('375 v1.2 配色参数');
  await evaluate('B18.actions.resetDemo()');

  /* ================= v1.3 验收：改造范围（整屋 / 局部·整间重做 / 只改一部分）+ 风格 → 配色 ================= */
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1100, deviceScaleFactor: 1, mobile: false });
  await evaluate('B18.actions.resetDemo()');
  await goto('#/knowledge');
  await waitFor("document.querySelectorAll('.step').length===8 && document.querySelectorAll('.flow-list li').length===5", 'v13 knowledge');
  ok((await evaluate('document.querySelector("#screen-knowledge .know-cta a[href=\\"#/scope\\"]").innerText')).includes('改造范围'), '首页主 CTA 指向范围屏');

  // 范围屏：默认整屋全改 · 轻改 · 半包
  await click('#screen-knowledge .know-cta a[href="#/scope"]', '首页 → 范围');
  await waitFor("location.hash==='#/scope'", 'route scope v13');
  await waitFor("document.querySelector('[data-scope-apply]')", 'scope wizard');
  ok((await evaluate('document.querySelector(".scope-summary-title").innerText')) === '整屋全改 · 轻改 · 半包', '范围：默认整屋全改·轻改·半包');
  ok((await evaluate('document.querySelector(".scope-summary-pricing").innerText')).includes('按施工面积'), '范围：整屋按施工面积计价');
  ok((await evaluate('document.querySelector(".scope-summary-count").innerText')).includes('清单 8 项'), '范围：轻改 8 项清单');
  const sum0 = await evaluate('document.querySelector(".scope-summary").innerText');
  ok(sum0.includes('600–800') && sum0.includes('1000–1500'), '范围：半包 / 全包演示参考区间');
  ok(sum0.includes('wangshifu-repair') && sum0.includes('不参与合计'), '范围：参考区间标注出处与不进合计');
  ok((await evaluate('B18.store.get().scope')) === null, '范围：未点生成前不写 state.scope');
  ok((await evaluate('getComputedStyle(document.querySelector(\'[data-scope-panel="whole"]\')).display')) !== 'none', '范围：默认显示整屋面板');
  ok((await evaluate('getComputedStyle(document.querySelector(\'[data-scope-panel="partial"]\')).display')) === 'none', '范围：默认隐藏局部面板');
  await click('[data-scope-level="standard"]', '范围：标准');
  ok((await evaluate('document.querySelector(".scope-summary-title").innerText')) === '整屋全改 · 标准 · 半包', '范围：摘要跟着切到标准');
  ok((await evaluate('document.querySelector(".scope-summary-count").innerText')).includes('清单 10 项'), '范围：标准 10 项（含厨卫整间重做）');
  await click('[data-scope-level="deep"]', '范围：深度');
  await click('[data-scope-pack="full"]', '范围：全包');
  ok((await evaluate('document.querySelector(".scope-summary-title").innerText')) === '整屋全改 · 深度 · 全包', '范围：深度·全包');
  ok((await evaluate('document.querySelector(".scope-summary-count").innerText')).includes('清单 11 项'), '范围：深度 11 项（含水电全改）');
  ok((await evaluate('document.querySelector(".scope-summary").innerText')).includes('8,000–15,000'), '范围：深度带水电参考区间');
  await shot('30-scope-whole');
  await click('[data-scope-level="standard"]', '范围：选回标准');
  await click('[data-scope-pack="half"]', '范围：选回半包');
  await click('[data-scope-apply]', '范围：生成整屋清单');
  await waitFor("B18.store.get().templateId==='scope' && B18.store.get().scope && B18.store.get().scope.level==='standard'", 'scope applied');
  await waitFor("location.hash==='#/design'", 'scope → design');
  ok((await evaluate('B18.store.get().step')) === 'scope', '范围：生成后 step=scope');
  ok((await evaluate('B18.store.get().customItems.length')) === 10, '范围：生成 10 项清单');
  ok((await evaluate('B18.store.get().customItems.every(x=>x.price===null && x.origin==="scope")')) === true, '范围：生成项单价为空、来源 scope');
  ok((await evaluate('B18.quote.totals(B18.store.get()).total')) === 0 && (await evaluate('B18.quote.totals(B18.store.get()).pendingCount')) === 10, '范围：未填价合计为 0、10 项待核价');
  ok((await evaluate('document.getElementById("mode-banner").innerText')).includes('整屋全改 · 标准 · 半包'), '范围：全局提示条显示范围标签');
  await waitFor("document.querySelectorAll('.style-card').length===5", 'scope design styles');
  ok(await evaluate('!document.querySelector(".style-card[data-style=\\"official\\"]")'), '范围：清单不出官方样例风格');
  ok((await evaluate('document.querySelectorAll(".swatch").length')) === 0, '范围：未选风格不出色卡');
  ok((await evaluate('document.body.innerText')).includes('还没选风格'), '范围：未选风格给提示');
  await click('.style-card[data-style="cream_wood"]', '范围：选奶油原木风格');
  await waitFor("B18.store.get().styleId==='cream_wood'", 'scope style cream_wood');
  await waitFor("document.querySelectorAll('#swatch-grid .swatch').length===5", 'cream_wood 5 colors (scope)');
  ok((await evaluate('document.querySelector("#swatch-grid").innerText')).includes('暖白') && (await evaluate('document.querySelector("#swatch-grid").innerText')).includes('奶咖'), '风格：只显示奶油原木推荐色');
  ok(!(await evaluate('document.querySelector("#swatch-grid").innerText')).includes('墨绿'), '风格：不含其它风格的墨绿');
  await click('[data-toggle-all-colors]', '风格：查看全部 16 色');
  await waitFor("document.querySelectorAll('#swatch-grid .swatch').length===16", 'scope library 16');
  ok((await evaluate('document.querySelector("#swatch-count").innerText')).includes('16 / 16'), '风格：展开全部色库 16 / 16');
  ok(await evaluate('!!document.querySelector("#swatch-grid .swatch[data-color=\\"cream\\"]") && !!document.querySelector("#swatch-grid .swatch[data-color=\\"ink_green\\"]")'), '风格：色库含官方米白与墨绿');
  await click('.family-tab[data-family="cool"]', '风格：色库冷调');
  await waitFor("document.querySelectorAll('#swatch-grid .swatch').length===2", 'scope library cool 2');
  await click('.family-tab[data-family="all"]', '风格：色库全部');
  await waitFor("document.querySelectorAll('#swatch-grid .swatch').length===16", 'scope library all 16');
  await click('[data-toggle-all-colors]', '风格：收起全部色库');
  await waitFor("document.querySelectorAll('#swatch-grid .swatch').length===5", 'back to cream_wood 5');
  ok((await evaluate('document.querySelector("[data-toggle-all-colors]").innerText')).includes('查看全部 16 色'), '风格：收起后按钮回到查看全部 16 色');
  await click('#swatch-grid [data-set-primary="milk_coffee"]', '范围：奶咖设为主色');
  await waitFor("B18.store.get().scheme==='milk_coffee'", 'scope scheme milk_coffee');
  ok((await evaluate('document.querySelector(".design-summary").innerText')).includes('10 项'), '范围：配色页摘要显示清单 10 项');
  await shot('31-design-scope');
  await click('[data-confirm]', '范围：用奶咖生成暂估单');
  await waitFor("location.hash==='#/quote'", 'scope quote');
  await waitFor("document.querySelector('[data-quote-total]')", 'scope quote rendered');
  const qtext = await evaluate('document.body.innerText');
  ok(qtext.includes('整屋全改 · 标准 · 半包') && qtext.includes('按施工面积（㎡）') && qtext.includes('奶油原木') && qtext.includes('奶咖'), '暂估单：顶部范围摘要（范围 / 计价 / 风格 / 主色）');
  ok(qtext.includes('参考区间') && qtext.includes('不参与合计') && qtext.includes('wangshifu-repair'), '暂估单：显示参考区间与出处');
  ok((await evaluate('document.querySelector("[data-quote-total]").innerText')).includes('待核价'), '暂估单：未填价主 KPI 显示待核价');
  ok(!(await evaluate('document.body.innerText')).match(/¥\s*0\b/), '暂估单：范围清单无 ¥0');
  ok((await evaluate('document.querySelectorAll(".b18-table tr.is-pending").length')) === 10, '暂估单：10 行待核价');
  ok((await evaluate('document.body.innerText')).includes('DEMO-EXT-SCOPE'), '暂估单：单号标注扩展范围');
  ok((await evaluate('B18.quote.totals(B18.store.get()).total')) === 0 && (await evaluate('B18.quote.totals(B18.store.get()).hasPriced')) === false, '暂估单：参考区间不进合计');
  await shot('32-scope-quote');

  // 回范围屏看结果 → 重新选择范围 → 局部改 · 只改一部分
  await goto('#/scope');
  await waitFor("document.querySelector('[data-scope-edit]')", 'scope result view');
  const rtext = await evaluate('document.body.innerText');
  ok(rtext.includes('整屋全改 · 标准 · 半包') && rtext.includes('10 项 · 单价待核价'), '范围结果页：标题与计数');
  ok(rtext.includes('计价方式：按施工面积（㎡）'), '范围结果页：计价方式');
  ok(rtext.includes('风格：奶油原木'), '范围结果页：显示已选风格');
  ok(rtext.includes('下一步：选风格配色'), '范围结果页：下一步入口');
  await shot('33-scope-result');
  await click('[data-scope-edit]', '范围：重新选择范围');
  await waitFor("document.querySelector('[data-scope-kind]')", 'scope wizard again');
  await click('[data-scope-kind="partial"]', '范围：局部改');
  ok((await evaluate('getComputedStyle(document.querySelector(\'[data-scope-panel="whole"]\')).display')) === 'none', '范围：切到局部改后隐藏整屋面板');
  ok((await evaluate('document.querySelectorAll("[data-scope-extent]").length')) === 2, '范围：局部改显示整间重做 / 只改一部分两个选项');
  ok((await evaluate('document.querySelector(".scope-summary-title").innerText')) === '局部改 · 厨房 · 整间重做', '范围：局部改默认厨房整间重做');
  ok((await evaluate('document.querySelector(".scope-summary-pricing").innerText')).includes('按间'), '范围：厨房整间重做按间计价');
  ok((await evaluate('document.querySelector(".scope-summary-count").innerText')).includes('清单 1 项'), '范围：整间重做 1 项');
  ok((await evaluate('document.querySelector(".scope-summary").innerText')).includes('1.2 万–2 万'), '范围：厨卫局改参考区间');
  await click('[data-scope-room="living"]', '范围：客厅');
  ok((await evaluate('document.querySelector(".scope-summary-title").innerText')) === '局部改 · 客厅 · 整间重做', '范围：客厅整间重做');
  await click('[data-scope-extent="part"]', '范围：只改一部分');
  ok(await evaluate('document.querySelector("[data-scope-apply]").disabled'), '范围：没勾项目时不能生成');
  ok((await evaluate('document.querySelectorAll(".scope-part").length')) === 8, '范围：客厅 8 个可勾项目');
  await click('[data-scope-part="wall_paint"]', '范围：勾只刷墙面');
  await waitFor("!document.querySelector('[data-scope-apply]').disabled", 'scope apply enabled');
  ok((await evaluate('document.querySelector(".scope-summary-title").innerText')).includes('只改一部分（只刷墙面）'), '范围：只改一部分摘要');
  await shot('34-scope-part');
  await click('[data-scope-apply]', '范围：生成局部改清单');
  await waitFor("B18.store.get().scope && B18.store.get().scope.extent==='part'", 'scope part applied');
  // v1.7：局部改不经过风格配色屏，生成清单后直接落到暂估单
  await waitFor("location.hash==='#/quote'", 'v1.7 part → quote（跳过风格配色）');
  ok(true, 'v1.7 范围：局部改生成清单后直达暂估单（不经过 #/design）');
  ok((await evaluate('B18.store.get().customItems.length')) === 1 && (await evaluate('B18.store.get().customItems[0].name')) === '墙面涂刷', '范围：局部改生成 1 项墙面涂刷');
  ok((await evaluate('B18.store.get().styleId')) === 'cream_wood', '范围：换范围保留演示风格偏好');
  ok((await evaluate('B18.store.get().scheme')) === 'milk_coffee', '范围：换范围保留主色');
  ok((await evaluate('B18.store.get().scope.pricing')) === 'item', '范围：只改一部分按项计价');
  await waitFor("document.querySelector('[data-quote-total]')", 'part quote');
  // 步骤条 7 步、没有风格配色；上一步指向范围
  const partSteps = await evaluate('Array.from(document.querySelectorAll("#stepper .step-label")).map(function(x){return x.innerText;})');
  ok(partSteps.length === 7 && partSteps.indexOf('风格配色') < 0 && partSteps.join('|') === '咨询|范围|暂估|预约|现场核查|合同|施工', 'v1.7 局部改：顶部 7 步，没有「风格配色」', partSteps);
  ok((await evaluate('document.querySelector("#stepper .step.is-active .step-label").innerText')) === '暂估', 'v1.7 局部改：当前高亮「暂估」');
  ok((await evaluate('document.querySelector("#stepper .step.is-active .step-num").innerText')) === '3', 'v1.7 局部改：暂估是第 3 步');
  const prevQ = await evaluate('(function(){var a=document.querySelector("[data-b18-pager] [data-pager=\\"prev\\"]");return a?{href:a.getAttribute("href"),text:a.innerText}:null;})()');
  ok(prevQ && prevQ.href === '#/scope' && prevQ.text.indexOf('范围') >= 0, 'v1.7 局部改：暂估单上一步指向「范围」（不是风格配色）', prevQ);
  // 暂估单不出现任何配色 / 风格入口，即使 state 里保留着之前整屋选过的风格与主色
  ok(await evaluate('!document.querySelector(".quote-scheme-strip") && !document.querySelector(".quote-scheme-warn")'), 'v1.7 局部改暂估单：无主色条 / 无「建议先选配色」提示');
  ok(await evaluate('!document.querySelector(".quote-page [data-go=\\"design\\"]")'), 'v1.7 局部改暂估单：没有去选配色 / 更换配色入口');
  ok((await evaluate('document.querySelectorAll(".quote-scope-strip .quote-scope-cell").length')) === 2, 'v1.7 局部改暂估单：范围摘要只剩改造范围 + 计价方式');
  ok((await evaluate('document.querySelector(".quote-scope-strip").innerText')).includes('改范围') && !(await evaluate('document.querySelector(".quote-scope-strip").innerText')).includes('换风格'), 'v1.7 局部改暂估单：范围摘要链接改「改范围」');
  ok((await evaluate('document.querySelectorAll(".quote-meta-grid > div").length')) === 2 && !(await evaluate('document.querySelector(".quote-meta-grid").innerText')).includes('配色'), 'v1.7 局部改暂估单：表头信息去掉「配色」一格');
  ok((await evaluate('document.querySelector(".quote-page .eyebrow").innerText')).includes('03 · 旧改预算'), 'v1.7 局部改暂估单：页签步骤号 03');
  const ptext = await evaluate('document.querySelector(".quote-page").innerText');
  ok(ptext.includes('局部改 · 客厅 · 只改一部分（只刷墙面）') && ptext.includes('按项 / 按㎡ / 按处'), '暂估单：局部改范围标签与计价方式');
  ok(!ptext.includes('配色') && !ptext.includes('风格') && !ptext.includes('奶油原木') && !ptext.includes('奶咖'), 'v1.7 局部改暂估单：整页不出现配色 / 风格 / 旧主色');
  ok((await evaluate('document.querySelectorAll(".b18-table tr.is-pending").length')) === 1, '暂估单：只改一部分 1 行待核价');
  ok(await evaluate('!document.querySelector(".quote-ref-card")'), '暂估单：只改一部分无参考区间卡片');
  await shot('35-part-quote');
  // 手输 #/design 也回不到风格配色：重定向到暂估单
  await goto('#/design');
  await waitFor("location.hash==='#/quote'", 'v1.7 局部改：手输 #/design 被送回 #/quote');
  ok(true, 'v1.7 局部改：#/design 重定向到 #/quote');
  await waitFor("document.querySelector('[data-quote-total]')", 'part quote after redirect');
  // 范围结果页：主按钮是「去暂估单」，不显示风格徽标
  await goto('#/scope');
  await waitFor("document.querySelector('[data-scope-edit]')", 'scope result partial');
  const sres = await evaluate('document.querySelector(".scope-result-card").innerText');
  ok(sres.includes('下一步：去暂估单') && !sres.includes('选风格配色') && !sres.includes('风格：奶油原木'), 'v1.7 局部改范围结果页：主按钮去暂估单、不显示旧风格');
  ok(await evaluate('!!document.querySelector(".scope-result-card a.b18-btn-primary[href=\\"#/quote\\"]") && !document.querySelector(".scope-result-card a[href=\\"#/design\\"]")'), 'v1.7 局部改范围结果页：没有 #/design 链接');
  await click('.scope-result-card a.b18-btn-primary', 'v1.7 局部改：下一步去暂估单');
  await waitFor("location.hash==='#/quote'", 'scope result → quote');
  await waitFor("document.querySelector('[data-quote-total]')", 'part quote again');
  const partId = await evaluate('B18.store.get().customItems[0].id');
  await setValue('[data-qty="' + partId + '"]', '30'); await sleep(250);
  await setValue('[data-price="' + partId + '"]', '50'); await sleep(300);
  ok((await evaluate('B18.quote.totals(B18.store.get()).customTotal')) === 1500, '范围清单：填演示单价后小计 1,500');
  ok((await evaluate('document.querySelector("[data-quote-total]").innerText')).includes('1,500'), '范围清单：页面主 KPI 1,500');
  ok(!(await evaluate('document.querySelector(".quote-page").innerText')).match(/¥\s*0\b/), '范围清单：填价后页面无 ¥0');
  await role('customer');
  await click('#quote-go-appointment', 'v1.7 局部改：确认下单并预约');
  await waitFor("location.hash==='#/appointment'", 'v1.7 局部改：生成暂估单并进预约');
  ok((await evaluate('!!B18.store.get().order && B18.store.get().order.total === 1500')) && (await evaluate('B18.store.get().step')) === 'estimate', 'v1.7 局部改：生成暂估单并下单冻结 1,500');

  // 方案抽屉入口：6 个模板 + 按改造范围选择
  await evaluate('B18.actions.resetDemo()');
  await goto('#/knowledge');
  await click('[data-open-workspace]', '打开方案抽屉 v13');
  await waitFor("!document.getElementById('workspace-drawer').hidden", 'drawer open v13');
  ok((await evaluate('document.querySelectorAll("#workspace-drawer .tpl-card").length')) === 6, '方案抽屉：仍是 6 个方案模板（隐藏模板不列卡片）');
  ok(await evaluate('!!document.querySelector("#workspace-drawer [data-ws-scope]")'), '方案抽屉：有「按改造范围选择」入口');
  await click('#workspace-drawer [data-ws-scope]', '抽屉：按改造范围选择');
  await waitFor("location.hash==='#/scope'", 'drawer → scope');
  ok((await evaluate('document.getElementById("workspace-drawer").hidden')) === true, '方案抽屉：点入口后关闭');
  await waitFor("document.querySelector('[data-scope-apply]')", 'scope wizard from drawer');
  ok((await evaluate('document.querySelector(".scope-summary-title").innerText')) === '整屋全改 · 轻改 · 半包', '方案抽屉：进来是默认范围向导');

  // 375 视图：范围向导 / 范围结果 / 风格配色 / 范围暂估单
  await send('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 1, mobile: true });
  await evaluate('B18.actions.resetDemo()');
  await goto('#/scope');
  await sleep(200);
  await checkNoOverflow('375 v1.3 范围向导');
  await shot('36-mobile-scope');
  await evaluate("B18.actions.applyScope({kind:'whole',level:'deep',pack:'full'})");
  await sleep(250);
  ok(await evaluate('!!document.querySelector("[data-scope-edit]")'), '375 v1.3 范围结果页渲染');
  await checkNoOverflow('375 v1.3 范围结果');
  await goto('#/design');
  await waitFor("document.querySelectorAll('.style-card').length===5", '375 v1.3 design styles');
  await sleep(200);
  await checkNoOverflow('375 v1.3 风格卡');
  await click('.style-card[data-style="midcentury"]', '375 v1.3 选复古中古');
  await waitFor("document.querySelectorAll('#swatch-grid .swatch').length===5", '375 v1.3 5 colors');
  await sleep(200);
  await checkNoOverflow('375 v1.3 风格配色');
  await click('[data-toggle-all-colors]', '375 v1.3 展开全部 16 色');
  await waitFor("document.querySelectorAll('#swatch-grid .swatch').length===16", '375 v1.3 library 16');
  await checkNoOverflow('375 v1.3 全部色库');
  await goto('#/quote');
  await sleep(250);
  await checkNoOverflow('375 v1.3 范围暂估单');
  await shot('37-mobile-scope-quote');
  await evaluate('B18.actions.resetDemo()');

  /* ================= v1.5 验收：全屏上一步 / 多步回退 + 现场核查扩展 + 施工进度扩展 ================= */
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1100, deviceScaleFactor: 1, mobile: false });
  await evaluate('B18.actions.resetDemo()');
  await goto('#/knowledge');
  await sleep(200);

  // 1) 每屏统一「上一步 / 回退」：固定 7 屏顺序，第一屏不显示上一步
  const v15Screens = [
    ['knowledge', '咨询', null],
    ['scope', '范围', 'knowledge'],
    ['design', '风格配色', 'scope'],
    ['quote', '暂估', 'design'],
    ['appointment', '预约', 'quote'],
    ['onsite', '现场核查', 'appointment'],
    ['contract', '合同', 'onsite'],
    ['build', '施工', 'contract']
  ];
  for (const [id, label, prev] of v15Screens) {
    await goto('#/' + id);
    await sleep(160);
    ok(await evaluate('!!document.querySelector(".screen [data-b18-pager]")'), 'v1.5 ' + id + ' 有统一的上一步 / 回退条');
    if (prev) {
      const got = await evaluate('(function(){var a=document.querySelector("[data-b18-pager] [data-pager=\\"prev\\"]");return a?{href:a.getAttribute("href"),text:a.innerText}:null;})()');
      ok(got && got.href === '#/' + prev && got.text.indexOf('上一步') >= 0 && got.text.indexOf(label) < 0, 'v1.5 ' + id + ' 上一步指向 ' + prev, got);
    } else {
      ok(await evaluate('!document.querySelector("[data-b18-pager] [data-pager=\\"prev\\"]") && !!document.querySelector(".b18-pager-hint")'), 'v1.5 首页不显示上一步，显示第 1 步提示');
    }
    ok(await evaluate('document.querySelector("[data-b18-pager] [data-action=\\"undo\\"]").disabled === true'), 'v1.5 ' + id + ' 初始无可回退操作');
  }

  // 2) 操作后回退：按钮可用 → 点击还原 → 刷新后仍可回退
  await goto('#/design');
  await waitFor("document.querySelectorAll('.design-card').length===2", 'v15 design cards');
  await click('.design-card[data-scheme="cream"]', 'v1.5 选米白');
  await waitFor("B18.store.get().scheme==='cream'", 'v15 scheme cream');
  ok(await evaluate('document.querySelector("[data-b18-pager] [data-action=\\"undo\\"]").disabled === false'), 'v1.5 操作后回退按钮可用');
  ok((await evaluate('document.querySelector("[data-b18-pager] [data-action=\\"undo\\"]").innerText')).includes('回退：'), 'v1.5 回退按钮显示将回退的操作');
  await click('[data-b18-pager] [data-action="undo"]', 'v1.5 点回退');
  await waitFor("B18.store.get().scheme===null", 'v15 undo scheme');
  ok((await evaluate('document.getElementById("toast").innerText')).includes('已回退'), 'v1.5 回退后提示已回退');
  ok(await evaluate('document.querySelector("[data-b18-pager] [data-action=\\"undo\\"]").disabled === true'), 'v1.5 回退到空栈后按钮禁用');
  await click('.design-card[data-scheme="cream"]', 'v1.5 再选一次米白');
  await waitFor("B18.store.get().scheme==='cream'", 'v15 scheme cream again');
  await send('Page.reload', { ignoreCache: true });
  await waitFor("document.readyState==='complete' && !!document.querySelector('[data-b18-pager]')", 'v15 reload design');
  await sleep(200);
  ok(await evaluate('document.querySelector("[data-b18-pager] [data-action=\\"undo\\"]").disabled === false'), 'v1.5 刷新后回退栈仍在');
  await click('[data-b18-pager] [data-action="undo"]', 'v1.5 刷新后回退');
  await waitFor("B18.store.get().scheme===null", 'v15 undo after reload');
  ok(true, 'v1.5 刷新后回退生效：scheme 回到 null');

  // 3) 现场核查扩展：现场信息 / 8 行核查表 / 实测 / 待整改 / 双方确认 / 打印核查单
  await evaluate('B18.actions.resetDemo()');
  await goto('#/onsite');
  await waitFor("document.querySelectorAll('[data-onsite-checks] .onsite-check').length===8", 'v15 onsite checklist');
  await role('manager');
  ok(await evaluate('!!document.querySelector("[data-onsite-info]")'), 'v1.5 现场：现场信息卡（日期 / 天气 / 人员 / 可施工日期）');
  ok(await evaluate('!!document.querySelector("#onsite-date") && !!document.querySelector("#onsite-weather") && !!document.querySelector("#onsite-people") && !!document.querySelector("#onsite-start-date")'), 'v1.5 现场：4 个现场信息字段');
  ok((await evaluate('document.querySelectorAll("[data-onsite-checks] .onsite-check .check-opt").length')) === 32, 'v1.5 现场：8 行 × 4 个结论按钮');
  await setValue('#onsite-date', '2026-12-28');
  await setValue('#onsite-weather', 'sunny');
  await setValue('#onsite-people', '王女士、李工');
  await setValue('#onsite-start-date', '2027-01-04');
  await waitFor("B18.store.get().onsiteInfo.weather==='sunny' && B18.store.get().onsiteInfo.startDate==='2027-01-04' && B18.store.get().onsiteInfo.people==='王女士、李工'", 'v15 onsite info saved');
  ok((await evaluate('document.getElementById("onsite-weather").value')) === 'sunny', 'v1.5 现场：天气回显 sunny');

  await click('[data-check-id="paint"] [data-check-status="ok"]', 'v1.5 现场：墙面涂刷记「正常」');
  await waitFor("B18.store.get().onsiteChecks && B18.store.get().onsiteChecks.paint && B18.store.get().onsiteChecks.paint.status==='ok'", 'v15 check paint ok');
  ok(await evaluate('document.querySelector("[data-check-id=\\"paint\\"] [data-check-status=\\"ok\\"]").classList.contains("is-active")'), 'v1.5 现场：核查结论按钮高亮');
  await click('[data-check-id="door"] [data-check-status="fix"]', 'v1.5 现场：入户门记「需处理」');
  await waitFor("B18.store.get().onsiteChecks.door && B18.store.get().onsiteChecks.door.status==='fix'", 'v15 check door fix');
  await setValue('[data-check-note="door"]', '门套松动');
  await waitFor("B18.store.get().onsiteChecks.door.note==='门套松动'", 'v15 check note');
  ok((await evaluate('document.querySelector("[data-onsite-checks] .onsite-block-head .b18-badge").innerText')).includes('2 / 8'), 'v1.5 现场：已记录 2 / 8 项');

  await setValue('#measure-name', '踢脚线长度');
  await setValue('#measure-qty', '12.5');
  await setValue('#measure-unit', '米');
  await setValue('#measure-note', '客厅与走廊');
  await click('[data-action="add-measure"]', 'v1.5 现场：添加实测');
  await waitFor("B18.store.get().onsiteMeasures.length===1", 'v15 measure added');
  ok((await evaluate('document.querySelector("[data-onsite-measures] .measure-row").innerText')).includes('12.5 米'), 'v1.5 现场：实测行显示 12.5 米');

  await setValue('#issue-title', '窗边基层受潮');
  await setValue('#issue-place', '客厅窗边');
  await setValue('#issue-level', 'important');
  await setValue('#issue-note', '铲到基层后重做');
  await click('[data-action="add-issue"]', 'v1.5 现场：记录待整改问题');
  await waitFor("B18.store.get().onsiteIssues.length===1", 'v15 issue added');
  ok((await evaluate('document.querySelector("[data-onsite-issues] .issue-row").innerText')).includes('窗边基层受潮'), 'v1.5 现场：待整改列表显示问题');
  await click('[data-onsite-issues] [data-issue-toggle]', 'v1.5 现场：标记已整改');
  await waitFor("B18.store.get().onsiteIssues[0].status==='fixed'", 'v15 issue fixed');
  await click('[data-onsite-issues] [data-issue-toggle]', 'v1.5 现场：重新打开');
  await waitFor("B18.store.get().onsiteIssues[0].status==='open'", 'v15 issue reopened');

  // v1.9：还没出具核查单 → 不能签字、出具核查单按钮禁用（还差 6 项结论）
  ok(await evaluate('document.getElementById("sign-owner").disabled === true && document.getElementById("sign-inspector").disabled === true'), 'v1.5 现场：未出具核查单前签字字段禁用');
  ok(await evaluate('document.querySelector("[data-action=\\"issue-onsite-report\\"]").disabled === true'), 'v1.5 现场：核查表还差 6 项，出具核查单禁用');
  ok((await evaluate('document.body.innerText')).includes('还有 6 项核查表未记录结论'), 'v1.5 现场：写出还差几项结论');
  ok(await evaluate('!!document.querySelector("[data-print-onsite]") && !!document.querySelector("[data-onsite-report]")'), 'v1.5 现场：可打印核查单存在');
  const onsitePdf = await send('Page.printToPDF', { printBackground: true });
  ok(!!(onsitePdf && onsitePdf.data && onsitePdf.data.length > 10000), 'v1.5 现场：核查单可打印（printToPDF 成功）');
  await shot('40-v15-onsite');

  // 现场确认 → 施工单默认计划起点 = 可施工日期；实测 / 待整改保留
  await evaluate("(function(){B18.session.role='customer';B18.actions.selectScheme('cream');B18.actions.generateEstimate();B18.actions.bookAppointment({date:'2026-12-29',slot:'上午 9:00–12:00',address:'昆明市五华区演示路 18 号（演示）',contact:'王女士（演示）',note:''});B18.setRole('manager');})()");
  await goto('#/onsite');
  await waitFor("!!document.querySelector('[data-action=\"confirm-onsite\"]')", 'v15 onsite confirm ready');
  ok((await evaluate('document.querySelectorAll("[data-onsite-checks] .onsite-check.is-set").length')) === 2, 'v1.5 现场：核查结论在确认前保留');
  await issueOnsiteByUi('v1.5 现场');
  ok((await evaluate('B18.store.get().onsiteReport.checks.length')) === 8, 'v1.5 现场：核查单快照 8 项结论（2 项原记录 + 6 项一键正常）');
  await signAndConfirmOnsiteByUi('v1.5 现场');
  await waitFor("B18.store.get().onsiteConfirmed===true && !!B18.store.get().build", 'v15 onsite confirmed');
  ok((await evaluate('B18.store.get().build.nodes[0].planStart')) === '2027-01-04', 'v1.5 现场：可施工日期决定施工单默认计划起点');
  ok((await evaluate('B18.store.get().onsiteMeasures.length')) === 1 && (await evaluate('B18.store.get().onsiteIssues.length')) === 1, 'v1.5 现场：确认后实测与待整改保留');
  ok((await evaluate('document.querySelectorAll(".onsite-check-list--mini .check-row.is-done").length')) === 2, 'v1.5 现场：确认页仍显示 2 项已确认');
  await shot('40b-v15-onsite-confirmed');
  await finishContractByApi();

  // 4) 施工进度扩展：采购进场 → 开工 → 甘特 / S 曲线 / 进度填报 / 计划日期 / 日报 / 材料 / 成本 / 验收
  await evaluate("['mat-paint','mat-repair'].forEach(function(id){B18.actions.orderPurchase(id);B18.actions.receivePurchase(id);B18.actions.acceptPurchase(id);})");
  await goto('#/build');
  await waitFor("document.querySelectorAll('[data-build-tab]').length===3 && !!document.querySelector('.build-page')", 'v15 build rendered');
  ok((await evaluate(`B18.store.get().build.purchase.filter(function(p){return p.status==='accepted';}).length`)) === 2, 'v1.5 施工：2 项采购已验收入场');
  await click('[data-build-tab="nodes"]', 'v1.5 施工：节点页签');
  await waitFor("document.querySelectorAll('[data-node]').length===12", 'v15 build nodes');
  await click('[data-node-start="kickoff"]', 'v1.5 施工：开工交底开工');
  await waitFor("B18.store.get().build.nodes[0].status==='doing'", 'v15 kickoff doing');
  await click('[data-build-tab="progress"]', 'v1.5 施工：进度页签');
  await waitFor("!!document.querySelector('[data-build-now]') && document.querySelectorAll('.gantt-row[data-gantt-node]').length===12", 'v15 progress rendered');
  ok(await evaluate('!!document.querySelector(".curve-svg polyline.curve-plan")'), 'v1.5 施工：S 曲线有 SVG 计划线');
  ok((await evaluate('document.querySelectorAll(".gantt-row[data-gantt-node] .gantt-plan").length')) === 12, 'v1.5 施工：甘特图 12 个计划条');
  ok((await evaluate('document.querySelectorAll(".gantt-row[data-gantt-node] .gantt-actual").length')) === 1, 'v1.5 施工：开工节点有实际条');
  ok((await evaluate('document.querySelectorAll("[data-plan-start]").length')) === 12 && (await evaluate('document.querySelectorAll("[data-plan-end]").length')) === 12, 'v1.5 施工：12 个节点都有计划开始 / 完成日期输入');
  ok((await evaluate('document.querySelector("[data-build-now]").innerText')).includes('开工交底'), 'v1.5 施工：当前阶段显示开工交底');
  ok((await evaluate('document.querySelector("[data-build-curve]").innerText')).includes('计划'), 'v1.5 施工：S 曲线文案显示实际 / 计划对比');
  ok((await evaluate('document.querySelector("[data-build-issues] .issue-row") !== null')), 'v1.5 施工：进度页签列出现场待整改');

  await setValue('#progress-pct', '60');
  await setValue('#progress-note', '成品保护铺设完成');
  await click('[data-action="report-progress"]', 'v1.5 施工：填报节点进度 60%');
  await waitFor("B18.store.get().build.nodes[0].progress===60", 'v15 progress 60');
  await waitFor("document.querySelector('[data-build-pct]').innerText.indexOf('5%')>=0", 'v15 pct 5');
  ok((await evaluate('document.querySelectorAll(".progress-log li").length')) >= 2, 'v1.5 施工：进度记录列出开工与填报');
  ok((await evaluate('document.querySelector("[data-build-now]").innerText')).includes('60%'), 'v1.5 施工：当前阶段显示 60%');
  ok((await evaluate('document.querySelector(\'.gantt-row[data-gantt-node="kickoff"] .gantt-actual i\').style.width')) === '60%', 'v1.5 施工：甘特实际条按节点进度填充 60%');

  await setValue('[data-plan-start="paint"]', localDate(2));
  await waitFor("B18.store.get().build.nodes[7].planStart === " + JSON.stringify(localDate(2)), 'v15 plan start changed');
  await setValue('[data-plan-end="paint"]', localDate(6));
  await waitFor("B18.store.get().build.nodes[7].planEnd === " + JSON.stringify(localDate(6)), 'v15 plan end changed');
  ok((await evaluate('B18.store.get().build.nodes[7].planStart')) !== (await evaluate('B18.store.get().build.nodes[0].planStart')), 'v1.5 施工：计划日期可改并写回施工单');

  await setValue('#report-trade', '油漆工');
  await setValue('#report-workers', '2');
  await setValue('#report-equipment', '1');
  await setValue('#report-work', '成品保护铺设完成');
  await setValue('#report-issue', '无');
  await click('[data-action="add-report"]', 'v1.5 施工：保存施工日报');
  await waitFor("B18.store.get().build.reports.length===1", 'v15 daily report');
  ok((await evaluate('document.querySelectorAll(".report-list li").length')) === 1, 'v1.5 施工：日报列表 1 条');
  ok((await evaluate('B18.quote.build.view(B18.store.get()).cost.laborDays')) === 2, 'v1.5 施工：日报累计 2 工日');

  await setValue('#use-qty', '12');
  await click('[data-action="add-use"]', 'v1.5 施工：登记材料消耗 12');
  await waitFor("B18.store.get().build.materialUses.length===1", 'v15 material use');
  ok((await evaluate('B18.quote.build.view(B18.store.get()).materialSummary[0].used')) === 12, 'v1.5 施工：材料已消耗 12');
  ok((await evaluate('document.querySelector("[data-material-row=\\"mat-paint\\"]").innerText')).includes('12 平方米'), 'v1.5 施工：材料消耗表显示已消耗 12 平方米');

  await setValue('#rate-labor', '300');
  await setValue('#rate-equipment', '200');
  await setValue('[data-rate-material="mat-paint"]', '50');
  await click('[data-action="save-rates"]', 'v1.5 施工：保存人材机单价');
  await waitFor("B18.store.get().build.rates.labor===300 && B18.store.get().build.rates.equipment===200", 'v15 rates saved');
  ok((await evaluate('B18.store.get().build.rates.material["mat-paint"]')) === 50, 'v1.5 施工：材料单价写入');
  const costTxt = await evaluate('document.querySelector("[data-build-cost]").innerText');
  ok(costTxt.includes('1,400') && costTxt.includes('130%'), 'v1.5 施工：成本 2×300 + 1×200 + 12×50 = 1,400，占预算 130%', costTxt);

  await click('[data-build-tab="nodes"]', 'v1.5 施工：回到节点页签');
  await waitFor("!!document.querySelector('[data-node-finish=\"kickoff\"]')", 'v15 kickoff finish btn');
  await click('[data-node-finish="kickoff"]', 'v1.5 施工：完成开工交底');
  await waitFor("B18.store.get().build.nodes[0].status==='done'", 'v15 kickoff done');
  // v1.11：这一节点是页面点完成的，先由客户确认验收，walkNodes 才能开始下一道工序
  const kacc = await evaluate('(function(){B18.session.role="customer";var r=B18.actions.confirmNodeAccept("kickoff",{});B18.session.role="manager";B18.__render();return !!(r&&r.ok);})()');
  if (!kacc) throw new Error('v1.5 kickoff accept failed');
  await sleep(160);
  await walkNodes(ALL_NODES.slice(1), 'v1.5 施工：');
  await waitFor("B18.store.get().build.finishedAt>0", 'v15 finished');
  await click('[data-build-tab="progress"]', 'v1.5 施工：进度页签（完工）');
  await waitFor("!!document.querySelector('#accept-by')", 'v15 accept form');
  ok((await evaluate('document.querySelector("[data-build-now]").innerText')).includes('全部节点已完成'), 'v1.5 施工：当前阶段显示全部节点已完成');

  await click('[data-build-issues] [data-issue-toggle]', 'v1.5 施工：标记现场问题已整改');
  await waitFor("B18.store.get().onsiteIssues[0].status==='fixed'", 'v15 build issue fixed');
  ok((await evaluate('document.querySelector("[data-build-issues] .issue-row").innerText')).includes('已整改'), 'v1.5 施工：进度页签的待整改状态同步');

  // v1.11 竣工验收两段：工程管家提交申请 → 客户在顶部「竣工验收」卡确认
  await setValue('#accept-by', '张工');
  await setValue('#accept-note', '全部工序完成，申请竣工验收');
  await click('[data-action="accept-build"]', 'v1.11 施工：提交竣工验收申请');
  await waitFor("B18.store.get().build.acceptAppliedAt>0", 'v15 accept applied');
  ok((await evaluate('B18.store.get().build.acceptedAt')) === 0, 'v1.11 施工：提交申请后 acceptedAt 仍为 0，等待客户确认');
  ok(await evaluate("!!document.querySelector('[data-accept-final][data-accept-state=applied]')"), 'v1.11 施工：顶部出现待客户确认的竣工验收卡');
  ok((await evaluate('document.querySelector("[data-build-next]").innerText')).includes('竣工验收'), 'v1.11 施工：下一步引导提示竣工验收待确认');
  await role('customer');
  await waitFor("!!document.querySelector('[data-action=confirm-build-accept]')", 'v1.11 施工：客户可确认竣工验收');
  await setValue('[data-accept-final-note]', '同意验收');
  await click('[data-action="confirm-build-accept"]', 'v1.11 施工：客户确认竣工验收');
  await waitFor("B18.store.get().build.acceptedAt>0", 'v15 accepted');
  ok((await evaluate('B18.store.get().build.acceptedBy')) === '王女士（演示）', 'v1.11 施工：竣工验收人回落预约联系人');
  ok((await evaluate('B18.store.get().build.acceptConfirmNote')) === '同意验收', 'v1.11 施工：客户确认备注写入 state');
  ok((await evaluate('document.querySelector("[data-build-accept]").innerText')).includes('客户已确认验收'), 'v1.5 施工：显示已验收');
  ok((await evaluate('document.querySelector("[data-build-accept]").innerText')).includes('王女士'), 'v1.5 施工：显示验收人');
  ok(await evaluate("!!document.querySelector('[data-accept-final][data-accept-state=accepted]')"), 'v1.11 施工：顶部竣工验收卡显示客户已确认');

  // 回退竣工验收：先回到「已提交待客户确认」，再回到「未提交」
  await role('manager');
  await click('[data-b18-pager] [data-action="undo"]', 'v1.5 施工：回退客户确认竣工验收');
  await waitFor("B18.store.get().build.acceptedAt===0", 'v15 undo accept');
  ok((await evaluate('B18.store.get().build.acceptAppliedAt')) > 0, 'v1.11 施工：回退一步回到「已提交待客户确认」');
  await click('[data-b18-pager] [data-action="undo"]', 'v1.5 施工：回退竣工验收申请');
  await waitFor("B18.store.get().build.acceptAppliedAt===0", 'v15 undo apply');
  ok(await evaluate('!!document.querySelector("#accept-by")'), 'v1.5 施工：回退后验收表单恢复');

  // 刷新后进度数据保留
  await send('Page.reload', { ignoreCache: true });
  await waitFor("document.readyState==='complete' && !!document.querySelector('.build-page')", 'v15 reload build');
  await click('[data-build-tab="progress"]', 'v1.5 施工：刷新后进度页签');
  await waitFor("!!document.querySelector('.gantt-row[data-gantt-node]') && document.querySelectorAll('.progress-log li').length>=3", 'v15 progress after reload');
  ok((await evaluate('B18.store.get().build.nodes[7].planStart')) === localDate(2), 'v1.5 施工：刷新后计划日期保留');
  ok((await evaluate('B18.store.get().build.materialUses.length')) === 1, 'v1.5 施工：刷新后材料消耗保留');
  ok((await evaluate('B18.store.get().build.reports.length')) === 1, 'v1.5 施工：刷新后施工日报保留');
  ok((await evaluate('B18.store.get().build.rates.labor')) === 300, 'v1.5 施工：刷新后单价保留');
  ok((await evaluate('document.querySelector("[data-build-curve]").innerText')).includes('实际'), 'v1.5 施工：刷新后 S 曲线仍渲染');
  await shot('41-v15-build-progress');

  // 375 视图：v1.5 新增的进度页签与现场核查无横向溢出
  await send('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 1, mobile: true });
  await sleep(250);
  await checkNoOverflow('375 v1.5 施工进度');
  await shot('42-v15-build-progress-mobile');
  await goto('#/onsite');
  await waitFor("document.querySelectorAll('[data-onsite-checks] .onsite-check').length===8", 'v15 mobile onsite');
  await sleep(200);
  await checkNoOverflow('375 v1.5 现场核查');
  await shot('43-v15-onsite-mobile');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1100, deviceScaleFactor: 1, mobile: false });
  await evaluate('B18.actions.resetDemo()');

  /* ================= v1.6 验收：界面三修 + 角色条 + 合同 / 12 工序 ================= */
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1100, deviceScaleFactor: 1, mobile: false });
  await evaluate('B18.actions.resetDemo()');
  await goto('#/knowledge');
  await sleep(200);
  // 角色条：3 个按钮，点击切换（本地演示模式）
  ok((await evaluate('document.querySelectorAll("#role-bar .role-btn").length')) === 3, 'v1.6 角色条：3 个演示角色按钮');
  ok((await evaluate('document.querySelector("#role-bar .role-btn.is-active").getAttribute("data-role")')) === 'customer', 'v1.6 角色条：默认高亮客户');
  await click('#role-bar [data-role="sales"]', 'v1.6 角色条：切到装修业务员');
  ok((await evaluate('B18.session.role')) === 'sales' && (await evaluate('document.querySelector("#role-bar .role-btn.is-active").getAttribute("data-role")')) === 'sales', 'v1.6 角色条：点击后切到装修业务员并重绘');
  ok((await evaluate('document.getElementById("toast").innerText')).includes('已切换角色'), 'v1.6 角色条：切换提示');
  await click('#role-bar [data-role="manager"]', 'v1.6 角色条：切到工程管家');
  ok((await evaluate('B18.session.role')) === 'manager', 'v1.6 角色条：切到工程管家');
  await click('#role-bar [data-role="customer"]', 'v1.6 角色条：切回客户');
  ok((await evaluate('B18.session.role')) === 'customer', 'v1.6 角色条：切回客户');

  // 暂估单：数量 / 单价 / 小计三列垂直居中对齐（中心差 ≤ 1px）
  await goto('#/quote');
  await waitFor("document.querySelectorAll('.quote-cell-line').length>=4", 'v16 quote alignment');
  const align = await evaluate("(function(){var tr=document.querySelector('.b18-table tbody tr');var els=tr.querySelectorAll('.quote-cell-line');var cs=[];for(var i=0;i<els.length;i++){var r=els[i].getBoundingClientRect();cs.push(r.top+r.height/2);}return {n:els.length,min:Math.min.apply(null,cs),max:Math.max.apply(null,cs)};})()");
  ok(align.n >= 3 && (align.max - align.min) <= 1, 'v1.6 暂估单：数量 / 单价 / 小计三列垂直居中对齐（' + align.n + ' 列，偏差 ' + (align.max - align.min).toFixed(2) + 'px）', align);

  // 范围屏：主按钮米白底 + 品牌绿字（不再和品牌绿卡片同色）
  await goto('#/scope');
  await waitFor("!!document.querySelector('.scope-summary .b18-btn-primary')", 'v16 scope cta');
  const cta = await evaluate("(function(){var el=document.querySelector('.scope-summary .b18-btn-primary');var cs=getComputedStyle(el);return {bg:cs.backgroundColor,fg:cs.color};})()");
  ok(cta.bg === 'rgb(255, 253, 249)', 'v1.6 范围屏：主按钮米白底（' + cta.bg + '）', cta);
  ok(cta.fg === 'rgb(38, 75, 63)', 'v1.6 范围屏：主按钮品牌绿字（' + cta.fg + '）', cta);

  // 375 视图：合同屏（未生成 / 已生效）与施工节点页签无横向溢出
  await send('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 1, mobile: true });
  await goto('#/contract');
  await sleep(200);
  await checkNoOverflow('375 v1.6 合同门禁');
  await goto('#/build');
  await sleep(200);
  await checkNoOverflow('375 v1.6 施工门禁');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1100, deviceScaleFactor: 1, mobile: false });
  await evaluate('B18.actions.resetDemo()');

  /* ================= v1.7 验收：局部改跳过风格配色 / 暂估单底部对齐 / 预约时间合并 ================= */
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1100, deviceScaleFactor: 1, mobile: false });
  await evaluate('B18.actions.resetDemo()');
  await role('customer');
  // 1) 全新局部改（没选过风格、没选过主色）：范围 → 暂估单 → 下单预约
  await goto('#/scope');
  await waitFor("document.querySelector('[data-scope-apply]')", 'v17 scope wizard');
  await click('[data-scope-kind="partial"]', 'v17 局部改');
  ok((await evaluate('document.querySelector("[data-scope-apply]").innerText')).includes('去暂估单'), 'v1.7 范围：局部改主按钮文案「生成清单，去暂估单 →」');
  await click('[data-scope-apply]', 'v17 生成局部改清单（厨房整间重做）');
  await waitFor("location.hash==='#/quote' && !!document.querySelector('[data-quote-total]')", 'v17 fresh partial → quote');
  ok((await evaluate('B18.store.get().scheme')) === null && (await evaluate('B18.store.get().styleId')) === null, 'v1.7 局部改（全新）：没有选过风格 / 主色');
  ok((await evaluate('document.querySelectorAll("#stepper .step").length')) === 7, 'v1.7 局部改（全新）：步骤条 7 步');
  ok((await evaluate('document.querySelector(".quote-page").innerText')).includes('待核价') && !(await evaluate('document.querySelector(".quote-page").innerText')).includes('配色'), 'v1.7 局部改（全新）：暂估单待核价、无配色字样');
  const fprev = await evaluate('(function(){var a=document.querySelector("[data-b18-pager] [data-pager=\\"prev\\"]");return a?{href:a.getAttribute("href"),text:a.innerText}:null;})()');
  ok(fprev && fprev.href === '#/scope' && fprev.text.indexOf('范围') >= 0, 'v1.7 局部改（全新）：暂估单上一步指向「范围」', fprev);
  await shot('50-v17-part-quote-fresh');
  // 375：局部改暂估单无横向溢出
  await send('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 1, mobile: true });
  await sleep(250);
  await checkNoOverflow('375 v1.7 局部改暂估单');
  await shot('51-v17-part-quote-mobile');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1100, deviceScaleFactor: 1, mobile: false });
  await role('customer');
  // v1.10：暂估合计 ¥0 不能下单（局部改清单的单价留空）→ 留在暂估单并写明原因；填上单价后下单成功
  await click('#quote-go-appointment', 'v17 没选配色：合计 ¥0 点确认下单');
  await sleep(350);
  ok(await evaluate("location.hash === '#/quote'"), 'v1.10：暂估合计 ¥0 时不下单、留在暂估单');
  ok(await evaluate('!B18.store.get().order'), 'v1.10：合计 ¥0 没有生成订单');
  ok((await evaluate('document.getElementById("quote-error").innerText')).includes('暂估合计为 ¥0'), 'v1.10：暂估单写明「暂估合计为 ¥0」原因');
  const fItem = await evaluate('B18.store.get().customItems.filter(function(x){return Number(x.qty)>0})[0].id');
  await setValue('[data-price="' + fItem + '"]', '80'); await sleep(350);
  const fTotal = await evaluate('B18.quote.totals(B18.store.get()).total');
  ok(fTotal > 0, 'v1.10：给清单第一项填单价 80 后暂估合计 > 0（' + fTotal + '）');
  await click('#quote-go-appointment', 'v17 没选配色：填价后确认下单并预约');
  await waitFor("location.hash==='#/appointment'", 'v17 fresh partial → appointment');
  ok((await evaluate('!!B18.store.get().order && B18.store.get().order.total === ' + fTotal)) && (await evaluate('B18.store.get().step')) === 'estimate', 'v1.7 局部改（全新）：没选配色也能生成暂估单、填价下单并进预约');
  ok((await evaluate('B18.store.get().appointment')) === null, 'v1.7 局部改（全新）：页面已到预约屏');
  // v1.10：0 元订单（老数据）在暂估单显示「当前暂估 + 更新下单金额」按钮；点一下把下单金额 0 → 当前暂估，单号不变
  await evaluate("B18.store.patch({ order: { code: 'DD-20261228-1053', at: Date.now(), total: 0 } })");
  await goto('#/quote');
  await waitFor("!!document.querySelector('[data-refresh-order]')", 'v1.10 zero order refresh button');
  const zeroNote = await evaluate('document.querySelector("[data-quote-order]").innerText');
  ok(zeroNote.includes('¥0') && zeroNote.includes('当前暂估') && zeroNote.includes('更新下单金额'), 'v1.10：0 元订单提示条：下单金额 ¥0 + 当前暂估 + [更新下单金额]', zeroNote);
  await click('[data-refresh-order]', 'v1.10 更新下单金额');
  await waitFor('B18.store.get().order.total === ' + fTotal, 'v1.10 order total refreshed');
  ok(true, 'v1.10：点「更新下单金额」→ 下单金额 0 → ' + fTotal);
  ok((await evaluate('B18.store.get().order.code')) === 'DD-20261228-1053', 'v1.10：更新下单金额不改单号');
  ok(await evaluate("!document.querySelector('[data-refresh-order]')"), 'v1.10：补价后按钮消失（只对 0 元订单开放）');
  // 整屋全改仍走 8 步（含风格配色）
  await evaluate('B18.actions.resetDemo()');
  await role('customer');
  await goto('#/scope');
  await waitFor("document.querySelector('[data-scope-apply]')", 'v17 scope wizard 2');
  ok((await evaluate('document.querySelector("[data-scope-apply]").innerText')).includes('去选风格'), 'v1.7 范围：整屋全改主按钮仍是「生成清单，去选风格 →」');
  await click('[data-scope-apply]', 'v17 整屋全改生成清单');
  await waitFor("location.hash==='#/design' && B18.store.get().templateId==='scope'", 'v17 whole → design');
  ok((await evaluate('document.querySelectorAll("#stepper .step").length')) === 8, 'v1.7 整屋全改：仍走 8 步含风格配色');
  ok((await evaluate('document.querySelector("#stepper .step.is-active .step-label").innerText')) === '风格配色', 'v1.7 整屋全改：当前高亮「风格配色」');

  // 2) 暂估单明细行：右侧控件向下对齐到左侧第二行的备注输入框
  await evaluate("(function(){B18.actions.resetDemo();B18.session.role='customer';B18.actions.selectScheme('cream');B18.actions.generateEstimate();})()");
  await goto('#/quote');
  await waitFor("document.querySelectorAll('.quote-note-input').length >= 4", 'v17 quote bottom align');
  const alignOfficial = await evaluate("(function(){var row=document.querySelector('.quote-row--official');var g=function(el){var r=el.getBoundingClientRect();return {top:r.top,bottom:r.bottom};};return {note:g(row.querySelector('.quote-note-input')),qty:g(row.querySelector('.quote-input--qty')),unit:g(row.querySelector('.quote-select')),price:g(row.querySelector('.quote-price-edit .quote-input')),amt:g(row.querySelector('.quote-cell-line .quote-pending-text, .quote-cell-line .quote-amount')),st:g(row.querySelector('.quote-status-inner')),name:g(row.querySelector('.quote-item-name'))};})()");
  const offBottoms = [alignOfficial.qty.bottom, alignOfficial.unit.bottom, alignOfficial.price.bottom, alignOfficial.amt.bottom, alignOfficial.st.bottom];
  const offDiff = Math.max.apply(null, offBottoms.map(function(b){return Math.abs(b - alignOfficial.note.bottom);}));
  ok(offDiff <= 1.5, 'v1.7 暂估单（官方行）：数量 / 单位 / 单价 / 小计 / 状态底边与备注输入框底边对齐（偏差 ' + offDiff.toFixed(2) + 'px）', alignOfficial);
  ok(alignOfficial.qty.top > alignOfficial.name.top + 8, 'v1.7 暂估单（官方行）：右侧控件在第二行（低于项目名）', alignOfficial);
  // 范围 / 自定义行同样向下对齐
  await evaluate("B18.actions.resetDemo();B18.session.role='customer';B18.actions.applyScope({kind:'partial',room:'bedroom',extent:'redo'})");
  await goto('#/quote');
  await waitFor("!!document.querySelector('.quote-row--library')", 'v17 custom row');
  const alignCustom = await evaluate("(function(){var row=document.querySelector('.quote-row--library');var g=function(el){var r=el.getBoundingClientRect();return {top:r.top,bottom:r.bottom};};return {note:g(row.querySelector('.quote-note-input')),qty:g(row.querySelector('.quote-input--qty')),unit:g(row.querySelector('.quote-select')),price:g(row.querySelector('.quote-price-edit .quote-input')),amt:g(row.querySelector('.quote-cell-line .quote-pending-text, .quote-cell-line .quote-amount')),st:g(row.querySelector('.quote-status-inner')),name:g(row.querySelector('.quote-item-name'))};})()");
  const cusBottoms = [alignCustom.qty.bottom, alignCustom.unit.bottom, alignCustom.price.bottom, alignCustom.amt.bottom, alignCustom.st.bottom];
  const cusDiff = Math.max.apply(null, cusBottoms.map(function(b){return Math.abs(b - alignCustom.note.bottom);}));
  ok(cusDiff <= 1.5, 'v1.7 暂估单（范围行）：数量 / 单位 / 单价 / 小计 / 状态底边与备注输入框底边对齐（偏差 ' + cusDiff.toFixed(2) + 'px）', alignCustom);
  ok(alignCustom.qty.top > alignCustom.name.top + 8, 'v1.7 暂估单（范围行）：右侧控件在第二行（低于项目名）', alignCustom);
  await shot('52-v17-quote-bottom-align');

  // 3) 预约：日期 + 时段合成一块「上门时间」，手机号单独一行在其下方
  await evaluate('B18.actions.resetDemo()');
  await role('customer');
  await goto('#/appointment');
  await waitFor("!!document.querySelector('[data-appt-time]') && !!document.querySelector('#appt-date')", 'v17 appointment form');
  const apptLayout = await evaluate("(function(){var form=document.querySelector('#appointment-form');var time=form.querySelector('[data-appt-time]');var phone=form.querySelector('[data-appt-phone]');var addr=form.querySelector('#appt-address').closest('.b18-field');var date=form.querySelector('#appt-date');var slots=time.querySelectorAll('input[name=\"slot\"]');var sg=time.querySelector('.slot-group');var gr=function(el){var r=el.getBoundingClientRect();return {top:r.top,bottom:r.bottom,left:r.left,right:r.right,width:r.width,height:r.height};};var kids=Array.prototype.slice.call(form.children);return {timeLabel:time.querySelector('label').innerText,sublabel:(time.querySelector('.appt-sublabel')||{innerText:''}).innerText,dateInTime:time.contains(date),slotsInTime:slots.length,slotsTotal:form.querySelectorAll('input[name=\"slot\"]').length,slotsAfterDate:gr(sg).top>=gr(date).bottom-1,phoneInTime:time.contains(form.querySelector('#appt-phone')),phoneFieldW:gr(phone).width,formW:gr(form).width,addrW:gr(addr).width,timeBottom:gr(time).bottom,phoneTop:gr(phone).top,phoneBottom:gr(phone).bottom,addrTop:gr(addr).top,timeIdx:kids.indexOf(time),phoneIdx:kids.indexOf(phone),addrIdx:kids.indexOf(addr),slotCols:getComputedStyle(sg).gridTemplateColumns.split(' ').length};})()");
  ok(apptLayout.timeLabel.indexOf('上门时间') >= 0 && apptLayout.sublabel.indexOf('上门时段') >= 0, 'v1.7 预约：「上门时间」一块内含日期与上门时段', apptLayout);
  ok(apptLayout.dateInTime && apptLayout.slotsInTime === 3 && apptLayout.slotsTotal === 3, 'v1.7 预约：日期输入与 3 个时段按钮都在同一个「上门时间」字段里', apptLayout);
  ok(apptLayout.slotsAfterDate, 'v1.7 预约：时段按钮排在日期输入下方', apptLayout);
  ok(!apptLayout.phoneInTime && apptLayout.phoneIdx === apptLayout.timeIdx + 1 && apptLayout.addrIdx === apptLayout.phoneIdx + 1, 'v1.7 预约：手机号单独一个字段，紧跟在「上门时间」下方、地址上方', apptLayout);
  ok(apptLayout.phoneTop >= apptLayout.timeBottom - 1 && apptLayout.phoneBottom <= apptLayout.addrTop + 1, 'v1.7 预约：手机号与上门时间上下排列（不并排）', apptLayout);
  ok(Math.abs(apptLayout.phoneFieldW - apptLayout.formW) <= 1.5 && Math.abs(apptLayout.addrW - apptLayout.formW) <= 1.5, 'v1.7 预约：手机号独占一整行（与地址同宽）', apptLayout);
  ok(apptLayout.slotCols === 3, 'v1.7 预约：桌面端 3 个时段按钮排成一行', apptLayout);
  await shot('53-v17-appointment');
  // 仍然能选日期 / 时段、填手机号并提交预约
  const demoPhone17 = ['138', '0013', '8000'].join('');
  await setValue('#appt-date', localTomorrow());
  await sleep(150);
  await click('input[name="slot"]', 'v17 预约：选时段');
  await setValue('[name="address"]', '昆明市五华区演示路 18 号（演示填写）');
  await setValue('[name="contact"]', '访客');
  await setValue('[name="phone"]', demoPhone17);
  await click('#appt-submit', 'v17 预约：提交');
  await waitFor("!!B18.store.get().appointment", 'v17 appointment saved');
  ok((await evaluate('B18.store.get().appointment.slot')) === '上午 9:00–12:00' && (await evaluate('B18.store.get().appointment.phone')) === demoPhone17, 'v1.7 预约：选日期 + 时段 + 手机号提交仍正常保存');
  await send('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 1, mobile: true });
  await evaluate('B18.actions.resetDemo()');
  await goto('#/appointment');
  await waitFor("!!document.querySelector('[data-appt-time]')", 'v17 appointment mobile');
  await sleep(250);
  await checkNoOverflow('375 v1.7 预约表单');
  await shot('54-v17-appointment-mobile');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1100, deviceScaleFactor: 1, mobile: false });
  await evaluate('B18.actions.resetDemo()');

  // v1.9.1：v1.8 旧记录（已现场确认、但没有核查单快照）——不出现「未出具」徽标，也不出现「出具核查单」/「撤回重出」按钮
  await role('customer');
  await evaluate("(function(){B18.actions.selectScheme('cream');B18.actions.generateEstimate();B18.actions.bookAppointment({date:'2026-12-29',slot:'上午 9:00–12:00',address:'昆明市五华区演示路 18 号',contact:'王女士',note:''});B18.actions.placeOrder();return true;})()");
  await goto('#/onsite');
  await role('manager');
  await confirmOnsiteByUi('v1.9.1 旧记录前置');
  await evaluate("(function(){var s=JSON.parse(localStorage.getItem(B18.STORAGE_KEY)); delete s.onsiteReport; localStorage.setItem(B18.STORAGE_KEY, JSON.stringify(s)); location.reload(); return true;})()");
  await sleep(500);
  await waitFor("document.readyState==='complete' && !!window.B18 && B18.store.get().onsiteConfirmed===true && !B18.store.get().onsiteReport", 'v191 legacy state loaded');
  await role('manager');
  await goto('#/onsite');
  await waitFor("!!document.querySelector('[data-onsite-flow]')", 'v191 legacy onsite rendered');
  ok((await evaluate("document.querySelector('[data-onsite-flow]').getAttribute('data-stage')")) === 'done', 'v1.9.1 旧记录：流程卡 stage=done');
  ok(await evaluate("document.querySelectorAll('[data-action=\"issue-onsite-report\"]').length === 0 && document.querySelectorAll('[data-action=\"revoke-onsite-report\"]').length === 0"), 'v1.9.1 旧记录：没有「出具核查单」与「撤回重出」按钮');
  ok(!(await evaluate("(document.querySelector('[data-onsite-issue]')||{innerText:''}).innerText")).includes('未出具'), 'v1.9.1 旧记录：② 卡不再显示「未出具」徽标');
  ok((await evaluate("(document.querySelector('[data-onsite-issue]')||{innerText:''}).innerText")).includes('旧记录'), 'v1.9.1 旧记录：② 卡写明「旧记录」');
  await evaluate('B18.actions.resetDemo()');

  /* ================= v1.11 验收：点选预设 / 合同条款可改 / 客户验收与退回 / 下一步引导 ================= */
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1100, deviceScaleFactor: 1, mobile: false });
  await evaluate('B18.actions.resetDemo()');
  await role('customer');
  await goto('#/knowledge');
  await waitFor("document.querySelectorAll('.qa-q').length===4", 'v111 knowledge loaded');
  // 预约页：点选预设（地址 / 联系人 / 备注）——点输入框弹出菜单，选一条直接写入
  await goto('#/appointment');
  await waitFor("!!document.querySelector('#appt-address') && !!document.querySelector('#appt-contact')", 'v111 appointment rendered');
  ok(await evaluate("document.querySelector('#appt-address').classList.contains('pick-input') && !!document.querySelector('#appt-address').closest('[data-pick]')"), 'v1.11 预约：地址输入框换成点选组件');
  await evaluate("document.querySelector('#appt-address').click()");
  await waitFor("!!document.querySelector('[data-pick-menu] [data-pick-value]')", 'v111 pick menu open (address)');
  ok((await evaluate("document.querySelectorAll('[data-pick-menu] [data-pick-value]').length")) >= 3, 'v1.11 预约：地址预设至少 3 条');
  const pickAddr = await evaluate("document.querySelector('[data-pick-menu] [data-pick-value]').getAttribute('data-pick-value')");
  await click('[data-pick-menu] [data-pick-value]', 'v1.11 预约：点选地址');
  ok((await evaluate("document.querySelector('#appt-address').value")) === pickAddr, 'v1.11 预约：点选后地址写入输入框');
  ok((await evaluate("!!document.querySelector('[data-pick-menu]')")) === false, 'v1.11 预约：选中后菜单收起');
  ok((await evaluate("document.querySelector('#appt-contact').value")) === '', 'v1.11 预约：未选的联系人仍为空（点选不是强制）');
  await evaluate("document.querySelector('#appt-contact').click()");
  await waitFor("!!document.querySelector('[data-pick-menu] [data-pick-value]')", 'v111 pick menu open (contact)');
  await click('[data-pick-menu] [data-pick-value]', 'v1.11 预约：点选联系人');
  ok((await evaluate("document.querySelector('#appt-contact').value")).length >= 2, 'v1.11 预约：点选后联系人写入输入框');

  // 一键走到「合同已生效」：官方样例 → 现场确认 → 生成合同 → 改条款 / 补充说明 → 双方签 → 施工
  await evaluate("(function(){B18.actions.resetDemo();B18.actions.selectScheme('cream');B18.actions.generateEstimate();B18.actions.bookAppointment({date:'2026-12-29',slot:'上午 9:00–12:00',address:'昆明市五华区演示路 18 号',contact:'王女士',note:'保留木地板'});var B=window.B18;B.session.role='manager';B.catalog.ONSITE_CHECKS.forEach(function(c){B.actions.setOnsiteCheck(c.id,{status:'ok'});});B.actions.issueOnsiteReport();B.session.role='customer';B.actions.setOnsiteSign({owner:'王女士',agreed:true});B.session.role='manager';B.actions.setOnsiteSign({inspector:'张工'});B.actions.confirmOnsite();B.session.role='sales';B.actions.createContract();var u=B.actions.updateContract({terms:['条款一：验收前请提前一天通知业主','条款二：增项须书面确认'],note:'补充约定：周末不施工。'});return B.store.get().contract.terms.length===2&&u.ok;})()");
  await goto('#/contract');
  await waitFor("!!document.querySelector('[data-contract-terms]')", 'v111 contract rendered');
  ok((await evaluate("document.querySelector('[data-contract-terms]').innerText")).includes('验收前请提前一天通知业主'), 'v1.11 合同：客户合同页显示修改后的条款');
  ok((await evaluate("document.querySelector('[data-contract-terms]').innerText")).includes('增项须书面确认'), 'v1.11 合同：第二条修改后的条款也显示');
  ok((await evaluate("document.querySelector('[data-contract-note]').innerText")).includes('周末不施工'), 'v1.11 合同：客户合同页显示补充说明');
  ok((await evaluate("document.querySelectorAll('[data-contract-terms] li').length")) === 2, 'v1.11 合同：条款条数按修改后的 2 条渲染');
  // 双方签 → 生效
  await evaluate("(function(){B18.session.role='customer';var a=B18.actions.signContract('owner',{name:'王女士',agree:true});B18.session.role='sales';var b=B18.actions.signContract('sales',{name:'李顾问'});B18.setRole('manager');return a.ok&&b.ok;})()");
  await waitFor("B18.store.get().contract.status==='signed'", 'v111 contract signed');

  // 施工：采购进场 → 开工 → 完成 → 客户验收（先在节点页签看门禁）
  await evaluate("['mat-paint','mat-repair'].forEach(function(id){B18.actions.orderPurchase(id);B18.actions.receivePurchase(id);B18.actions.acceptPurchase(id);})");
  await goto('#/build');
  await waitFor("!!document.querySelector('.build-page') && document.querySelectorAll('[data-build-tab]').length===3", 'v111 build rendered');
  await click('[data-build-tab="nodes"]', 'v1.11 施工：节点页签');
  await waitFor("document.querySelectorAll('[data-node]').length===12", 'v111 build nodes');
  await click('[data-node-start="kickoff"]', 'v1.11 施工：开工交底开工');
  await waitFor("B18.store.get().build.nodes[0].status==='doing'", 'v111 kickoff doing');
  await click('[data-node-finish="kickoff"]', 'v1.11 施工：完成开工交底');
  await waitFor("B18.store.get().build.nodes[0].status==='done'", 'v111 kickoff done');
  ok(await evaluate("document.querySelector('[data-node-start=protect]').disabled === true"), 'v1.11 节点：完成后未客户验收 → 下一道工序不可开工');
  ok((await evaluate("document.querySelector('li[data-node=kickoff]').innerText")).includes('待客户验收'), 'v1.11 节点：徽标显示「已完成 · 待客户验收」');
  ok(await evaluate("!!document.querySelector('[data-build-accept-queue] [data-accept-node=kickoff]')"), 'v1.11 客户：顶部出现「待您验收」卡');
  ok((await evaluate("document.querySelector('[data-build-next]').innerText")).includes('待您验收'), 'v1.11 客户：下一步引导条提示有待验收');
  // 客户退回：不写原因被拦下；写了原因 → 节点回到施工中
  await role('customer');
  await waitFor("!!document.querySelector('[data-action=reject-node-accept][data-node=kickoff]')", 'v111 reject btn');
  await click('[data-action="reject-node-accept"][data-node="kickoff"]', 'v1.11 客户：未填原因点退回返工');
  ok((await evaluate('B18.store.get().build.nodes[0].status')) === 'done', 'v1.11 客户：没写退回原因不生效');
  ok((await evaluate('B18.store.get().build.nodes[0].acceptAt')) === 0, 'v1.11 客户：驳回后仍未验收');
  await setValue('[data-accept-note="kickoff"]', '交底记录不完整，请补充');
  await click('[data-action="reject-node-accept"][data-node="kickoff"]', 'v1.11 客户：填写原因后退回返工');
  await waitFor("B18.store.get().build.nodes[0].status==='doing'", 'v111 kickoff rejected to doing');
  ok((await evaluate('B18.store.get().build.nodes[0].rejectNote')) === '交底记录不完整，请补充', 'v1.11 客户：退回原因写入 state');
  ok((await evaluate('B18.store.get().build.nodes[0].doneAt')) === 0, 'v1.11 客户：退回后 doneAt 清零');
  ok((await evaluate("!!document.querySelector('[data-action=confirm-node-accept][data-node=kickoff]')")) === false, 'v1.11 客户：退回后该节点离开待验收队列');
  // 工程管家返工 → 完成 → 客户重新验收（点选预设填备注 → 确认）
  await role('manager');
  await waitFor("!!document.querySelector('[data-node-finish=kickoff]') && !document.querySelector('[data-node-finish=kickoff]').disabled", 'v111 rework finish btn');
  ok((await evaluate("document.querySelector('li[data-node=kickoff]').innerText")).includes('客户退回原因'), 'v1.11 节点：显示客户退回原因');
  ok((await evaluate("document.querySelector('[data-node-start=protect]').disabled === true")), 'v1.11 节点：退回返工中，下一道仍不可开工');
  await click('[data-node-finish="kickoff"]', 'v1.11 施工：返工后再次完成开工交底');
  await waitFor("B18.store.get().build.nodes[0].status==='done'", 'v111 kickoff done again');
  await role('customer');
  await waitFor("!!document.querySelector('[data-action=confirm-node-accept][data-node=kickoff]')", 'v111 accept again');
  await evaluate("document.querySelector('[data-accept-note=kickoff]').click()");
  await waitFor("!!document.querySelector('[data-pick-menu] [data-pick-value]')", 'v111 pick menu (accept note)');
  const pickAccNote = await evaluate("document.querySelector('[data-pick-menu] [data-pick-value]').getAttribute('data-pick-value')");
  await click('[data-pick-menu] [data-pick-value]', 'v1.11 客户：点选验收备注');
  await click('[data-action="confirm-node-accept"][data-node="kickoff"]', 'v1.11 客户：确认验收');
  await waitFor("B18.store.get().build.nodes[0].acceptAt>0", 'v111 kickoff accepted');
  ok((await evaluate('B18.store.get().build.nodes[0].acceptNote')) === pickAccNote, 'v1.11 客户：点选备注写入验收记录');
  ok((await evaluate('B18.store.get().build.nodes[0].acceptBy')) === '王女士', 'v1.11 客户：验收人默认取预约联系人');
  ok((await evaluate('B18.store.get().build.nodes[0].rejectNote')) === '', 'v1.11 客户：重新验收后清掉退回原因');
  ok(await evaluate("!!document.querySelector('[data-accept-node=kickoff]') === false"), 'v1.11 客户：验收后移出待验收队列');
  await role('manager');
  await waitFor("document.querySelector('[data-node-start=protect]').disabled === false", 'v111 protect enabled after accept');

  // 把余下 11 道工序走完 → 提交竣工验收申请 → 客户确认（顶部「竣工验收」卡）
  await walkNodes(ALL_NODES.slice(1), 'v1.11 施工');
  await waitFor("B18.store.get().build.finishedAt>0", 'v111 finished');
  await click('[data-build-tab="progress"]', 'v1.11 施工：进度页签');
  await waitFor("!!document.querySelector('#accept-by') && !document.querySelector('#accept-by').disabled", 'v111 accept submit form');
  ok((await evaluate('B18.store.get().build.acceptAppliedAt')) === 0, 'v1.11 施工：提交前没有竣工验收申请');
  await setValue('#accept-by', '张工');
  await setValue('#accept-note', '全部工序完成，申请竣工验收');
  await click('[data-action="accept-build"]', 'v1.11 施工：提交竣工验收申请');
  await waitFor("B18.store.get().build.acceptAppliedAt>0", 'v111 accept applied');
  ok((await evaluate('B18.store.get().build.acceptedAt')) === 0, 'v1.11 施工：提交申请后 acceptedAt 仍为 0（等客户确认）');
  ok((await evaluate("document.querySelector('[data-build-accept]').innerText")).includes('等待客户确认'), 'v1.11 施工：进度页签显示等待客户确认');
  await role('customer');
  await waitFor("!!document.querySelector('[data-accept-final][data-accept-state=applied]')", 'v111 final accept card');
  ok((await evaluate("document.querySelector('[data-build-next]').innerText")).includes('竣工验收'), 'v1.11 客户：下一步引导条提示竣工验收待确认');
  // 先退回一次，再确认
  await click('[data-action="reject-build-accept"]', 'v1.11 客户：未填原因退回竣工验收');
  ok((await evaluate('B18.store.get().build.acceptAppliedAt')) > 0, 'v1.11 客户：没写原因不能退回竣工验收');
  await setValue('[data-accept-final-note]', '现场还有一处修补未完成');
  await click('[data-action="reject-build-accept"]', 'v1.11 客户：填写原因退回竣工验收');
  await waitFor("B18.store.get().build.acceptAppliedAt===0", 'v111 final accept rejected');
  ok((await evaluate('B18.store.get().build.acceptRejectNote')) === '现场还有一处修补未完成', 'v1.11 客户：退回竣工验收原因写入 state');
  ok((await evaluate("document.querySelector('[data-accept-final]').getAttribute('data-accept-state')")) === 'pending-submit', 'v1.11 客户：退回后顶部竣工验收卡回到「等待工程管家提交申请」');
  // 工程管家重新提交 → 客户确认
  await role('manager');
  await waitFor("!!document.querySelector('#accept-by')", 'v111 resubmit form');
  await setValue('#accept-by', '张工');
  await setValue('#accept-note', '已整改，重新申请竣工验收');
  await click('[data-action="accept-build"]', 'v1.11 施工：重新提交竣工验收申请');
  await waitFor("B18.store.get().build.acceptAppliedAt>0", 'v111 accept re-applied');
  await role('customer');
  await waitFor("!!document.querySelector('[data-action=confirm-build-accept]')", 'v111 confirm final btn');
  await setValue('[data-accept-final-note]', '同意验收');
  await click('[data-action="confirm-build-accept"]', 'v1.11 客户：确认竣工验收');
  await waitFor("B18.store.get().build.acceptedAt>0", 'v111 build accepted');
  ok((await evaluate('B18.store.get().build.acceptedBy')) === '王女士', 'v1.11 客户：竣工验收人取预约联系人');
  ok((await evaluate('B18.store.get().build.acceptConfirmNote')) === '同意验收', 'v1.11 客户：确认备注写入 state');
  ok(await evaluate("!!document.querySelector('[data-accept-final][data-accept-state=accepted]')"), 'v1.11 客户：顶部显示客户已确认竣工验收');
  ok((await evaluate("document.querySelector('[data-build-next]').innerText")).includes('已由客户确认'), 'v1.11 客户：下一步引导条显示已验收');
  await shot('60-v111-build-accepted');
  await evaluate('B18.actions.resetDemo()');
  await goto('#/knowledge');
  await sleep(200);

  // ===== v1.12：暂估单单价列演示预设（▾ 点选直接填单价） =====
  await evaluate('B18.actions.resetDemo()');
  await goto('#/quote');
  await waitFor("!!document.querySelector('.quote-table [data-price=\"paint\"]')", 'v1.12 官方样例暂估单渲染');
  ok(await evaluate("!!document.querySelector('[data-row-id=\"paint\"] .quote-price-edit [data-pick-btn]')"), 'v1.12 官方样例单价列带 ▾ 预设按钮');
  await evaluate("document.querySelector('[data-row-id=\"paint\"] .quote-price-edit [data-pick-btn]').click()");
  await waitFor("!!document.querySelector('[data-pick-menu] [data-pick-value]')", 'v1.12 单价预设菜单弹出');
  const priceOpts = await evaluate("Array.prototype.map.call(document.querySelectorAll('[data-pick-menu] [data-pick-value]'),function(b){return b.getAttribute('data-pick-value')+'|'+b.textContent;})");
  ok(priceOpts.length >= 4, 'v1.12 墙面涂刷预设菜单 ≥4 条演示单价', priceOpts);
  ok(priceOpts.indexOf('35|35 元/㎡') >= 0, 'v1.12 菜单项 = 纯数字 value + 带单位文案「35 元/㎡」', priceOpts);
  ok(await evaluate("!!document.querySelector('[data-pick-menu] .pick-opt.is-current[data-pick-value=\"30\"]')"), 'v1.12 当前单价 30 在菜单中高亮');
  await evaluate("document.querySelector('[data-pick-menu] [data-pick-value=\"35\"]').click()");
  await waitFor("B18.store.get().officialEdits && B18.store.get().officialEdits.paint && B18.store.get().officialEdits.paint.price===35", 'v1.12 选 35 → 写入官方改写');
  await waitFor("(document.querySelector('[data-price=\"paint\"]')||{}).value==='35'", 'v1.12 单价输入框回填 35');
  ok((await evaluate("document.querySelector('[data-quote-total]').textContent")).includes('1,120'), 'v1.12 32㎡ × 35 = ¥1,120 合计同步更新');
  ok((await evaluate("document.querySelector('[data-row-id=\"paint\"] .quote-amount').textContent")).includes('1,120'), 'v1.12 行小计 ¥1,120');
  ok(await evaluate("!!document.querySelector('[data-restore-official]')"), 'v1.12 选预设后出现「恢复整份官方样例」');
  // 选完预设仍可手打
  await setValue('[data-price="paint"]', '36');
  await waitFor("B18.store.get().officialEdits.paint.price===36", 'v1.12 选过预设后仍可手动输入单价');
  ok((await evaluate("document.querySelector('[data-quote-total]').textContent")).includes('1,152'), 'v1.12 手打 36 → 32 × 36 = ¥1,152');
  // 还原官方样例：回到 960，预设按钮还在
  await evaluate("B18.actions.resetOfficialItem('paint')");
  await waitFor("document.querySelector('[data-quote-total]').textContent.includes('960')", 'v1.12 还原官方样例 960');
  ok(await evaluate("!!document.querySelector('[data-row-id=\"paint\"] .quote-price-edit [data-pick-btn]')"), 'v1.12 还原后预设按钮仍在');
  // 扩展模板：局部改 · 卧室 · 整间重做（6 行全是待核价）
  await evaluate('B18.actions.resetDemo()');
  await evaluate("B18.actions.applyScope({kind:'partial',room:'bedroom',extent:'redo'})");
  await goto('#/quote');
  await waitFor("document.querySelectorAll('.quote-table [data-price]').length===6", 'v1.12 卧室整间重做暂估单 6 行');
  ok((await evaluate("document.querySelectorAll('.quote-price-edit [data-pick-btn]').length")) === 6, 'v1.12 6 行单价都带 ▾ 预设');
  ok((await evaluate("document.querySelector('.quote-table [data-price]').placeholder")) === '待填', 'v1.12 选预设前单价显示待填');
  await evaluate("document.querySelector('.quote-table [data-price]').parentNode.querySelector('[data-pick-btn]').click()");
  await waitFor("!!document.querySelector('[data-pick-menu] [data-pick-value]')", 'v1.12 扩展行单价预设菜单弹出');
  const extOpts = await evaluate("Array.prototype.map.call(document.querySelectorAll('[data-pick-menu] [data-pick-value]'),function(b){return b.getAttribute('data-pick-value')+'|'+b.textContent;})");
  ok(extOpts.indexOf('40|40 元/㎡') >= 0, 'v1.12 卧室墙面预设含「40 元/㎡」', extOpts);
  await evaluate("document.querySelector('[data-pick-menu] [data-pick-value=\"40\"]').click()");
  await waitFor("B18.store.get().customItems[0].price===40", 'v1.12 扩展行选 40 → 写入 customItems[0].price');
  await waitFor("(document.querySelector('.quote-table [data-price]')||{}).value==='40'", 'v1.12 扩展行单价回填 40');
  ok((await evaluate("document.querySelector('[data-quote-total]').textContent")).includes('960'), 'v1.12 24㎡ × 40 = ¥960 暂估合计');
  ok((await evaluate("document.querySelector('.quote-table [data-row-id] .quote-amount').textContent")).includes('960'), 'v1.12 行小计 ¥960');
  ok((await evaluate("document.querySelector('.quote-check-head .b18-badge').textContent")).trim() === '5 项', 'v1.12 待核价从 6 项变 5 项');
  // 不同项目各有自己的预设单位：室内门翻新（扇）
  await evaluate("(function(){var rows=document.querySelectorAll('.quote-table tr[data-row-id]');for(var i=0;i<rows.length;i++){if(rows[i].textContent.indexOf('室内门翻新')>=0){rows[i].querySelector('.quote-price-edit [data-pick-btn]').click();break;}}})()");
  await waitFor("!!document.querySelector('[data-pick-menu] [data-pick-value]')", 'v1.12 室内门单价预设菜单弹出');
  const doorOpts = await evaluate("Array.prototype.map.call(document.querySelectorAll('[data-pick-menu] [data-pick-value]'),function(b){return b.getAttribute('data-pick-value')+'|'+b.textContent;})");
  ok(doorOpts.indexOf('200|200 元/扇') >= 0, 'v1.12 室内门翻新预设带自己的单位「200 元/扇」', doorOpts);
  await evaluate("document.body.click()");
  await waitFor("!document.querySelector('[data-pick-menu]')", 'v1.12 点空白处关闭菜单');
  // 375px 窄屏：整页不横向溢出（表格在自己的容器里横向滚动）
  await send('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 1, mobile: true });
  await sleep(250);
  const mQuote = await evaluate('({sw:document.documentElement.scrollWidth, iw:window.innerWidth})');
  ok(mQuote.sw <= mQuote.iw, 'v1.12 375px 暂估单无整页横向溢出', mQuote);
  ok((await evaluate("(function(){var w=document.querySelector('.quote-table-wrap');return w.scrollWidth>=w.clientWidth;})()")), 'v1.12 375px 表格容器可横向滚动');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1100, deviceScaleFactor: 1, mobile: false });
  await evaluate('B18.actions.resetDemo()');
  await goto('#/knowledge');
  await sleep(200);

  ok(consoleErrors.length === 0, '控制台无错误', consoleErrors);
}

try {
  await main();
  console.log('\n' + checks + ' checks, ' + failures + ' failed');
} catch (err) {
  failures += 1;
  console.error('\nE2E ABORTED: ' + (err && err.stack || err));
  console.error('consoleErrors:', consoleErrors);
  console.error('externalRequests:', externalRequests);
} finally {
  try { if (ws) ws.close(); } catch (e) {}
  try { chromeProc.kill(); } catch (e) {}
  await sleep(300);
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) {}
  process.exitCode = failures ? 1 : 0;
}

'use strict';

// B18 演示后端 API（v1.7）：
//   公开（共用访客）：/api/health · /api/guest/state · /api/guest/sync · /api/guest/actions
//   员工（管理系统）：/api/auth/* · /api/actions · /api/orders · /api/orders/:id · /api/summary · /api/accounts · /api/events
const engine = require('./engine');
const auth = require('./auth');

function json(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body)
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (c) => { raw += c; if (raw.length > 5e6) req.destroy(); });
    req.on('end', () => { try { resolve(raw ? JSON.parse(raw) : {}); } catch (err) { resolve({}); } });
    req.on('error', () => resolve({}));
  });
}

function createApi(db) {
  function currentUser(req) {
    const cookies = auth.parseCookies(req.headers.cookie || '');
    return auth.userByToken(db, cookies[auth.COOKIE]);
  }
  function ownOrder(user) {
    let row = db.prepare('SELECT * FROM orders WHERE owner_id = ? ORDER BY id LIMIT 1').get(user.id);
    if (!row) {
      const now = Date.now();
      const info = db.prepare('INSERT INTO orders(code, owner_id, storage_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(null, user.id, '{}', now, now);
      row = db.prepare('SELECT * FROM orders WHERE id = ?').get(Number(info.lastInsertRowid));
    }
    return row;
  }
  // v1.7：共用访客 = users 表里 role = 'customer' 的那一行（seed 保证存在；缺了就补一个不可登录的占位）。
  function guestUser() {
    let row = db.prepare("SELECT id, username, role, name FROM users WHERE role = 'customer' ORDER BY id LIMIT 1").get();
    if (!row) {
      const info = db.prepare('INSERT INTO users(username, password_hash, salt, role, name, created_at) VALUES (?, ?, ?, ?, ?, ?)').run('guest', '!locked', 'locked', 'customer', '访客', Date.now());
      row = { id: Number(info.lastInsertRowid), username: 'guest', role: 'customer', name: '访客' };
    }
    return row;
  }
  function loadOrder(user, idParam) {
    if (user.role === 'customer') return ownOrder(user);
    const id = Number(idParam);
    if (!id) return null;
    return db.prepare('SELECT * FROM orders WHERE id = ?').get(id) || null;
  }
  function saveOrder(orderId, storageJson, code) {
    db.prepare('UPDATE orders SET code = ?, storage_json = ?, updated_at = ? WHERE id = ?').run(code || null, storageJson, Date.now(), orderId);
  }
  function addEvent(orderId, user, action) {
    db.prepare('INSERT INTO events(order_id, actor, role, action, at) VALUES (?, ?, ?, ?, ?)').run(orderId, user.username, user.role, String(action || '').slice(0, 60), Date.now());
  }
  function statePayload(row, user) {
    const a = engine.analyze(row.storage_json);
    if (!a) return { ok: false, error: '订单状态损坏。' };
    return { ok: true, id: row.id, owner: user && user.role === 'customer', code: a.summary.code, state: a.state, undo: a.undo };
  }
  function orderList() {
    const rows = db.prepare('SELECT o.id, o.code, o.storage_json, o.updated_at, o.created_at, u.name AS customer, u.username AS customer_username FROM orders o LEFT JOIN users u ON u.id = o.owner_id ORDER BY o.updated_at DESC, o.id DESC').all();
    const out = [];
    rows.forEach((r) => {
      const a = engine.analyze(r.storage_json);
      if (!a) return;
      out.push(Object.assign({ id: r.id, customer: r.customer || r.customer_username || '—', createdAt: r.created_at, updatedAt: r.updated_at }, a.summary));
    });
    return out;
  }

  async function handle(req, res, url) {
    const p = url.pathname;
    const method = req.method || 'GET';

    // v1.10：版本随时从已加载引擎里读（与 assets/js/contract.js 的 B18.version 同源），并带 engineAt（脚本最近一次重编译的毫秒时间戳），
    // 方便核对「页面版本 = 接口引擎版本」，也能看出热重载是否生效。
    if (p === '/api/health') { json(res, 200, { ok: true, name: 'b18-jiugai-yun', version: engine.version(), engineAt: engine.loadedAt() }); return true; }

    if (p === '/api/auth/login' && method === 'POST') {
      const body = await readBody(req);
      const r = auth.login(db, body.username, body.password);
      if (!r) { json(res, 401, { ok: false, error: '账号或密码不对。' }); return true; }
      res.setHeader('Set-Cookie', auth.cookieHeader(r.token));
      json(res, 200, { ok: true, user: r.user });
      return true;
    }
    if (p === '/api/auth/logout' && method === 'POST') {
      const cookies = auth.parseCookies(req.headers.cookie || '');
      auth.logout(db, cookies[auth.COOKIE]);
      res.setHeader('Set-Cookie', auth.clearCookieHeader());
      json(res, 200, { ok: true });
      return true;
    }

    // ---- v1.7 客户系统 ↔ 共用访客：免登录，忽略任何 Cookie（员工在同一浏览器登录了管理系统也不影响客户系统） ----
    if (p === '/api/guest/state' && method === 'GET') {
      const guest = guestUser();
      json(res, 200, statePayload(ownOrder(guest), guest));
      return true;
    }
    if (p === '/api/guest/sync' && method === 'POST') {
      const body = await readBody(req);
      const action = String(body.action || '');
      if (!engine.can('customer', action)) { json(res, 403, { ok: false, error: engine.deny('customer', action) }); return true; }
      const guest = guestUser();
      const row = ownOrder(guest);
      const norm = engine.normalize(body.state);
      const undo = body.undo ? (typeof body.undo === 'string' ? body.undo : JSON.stringify(body.undo)) : null;
      saveOrder(row.id, JSON.stringify({ state: JSON.stringify(norm.state), undo: undo }), norm.code);
      addEvent(row.id, guest, action);
      json(res, 200, { ok: true, code: norm.code });
      return true;
    }
    if (p === '/api/guest/actions' && method === 'POST') {
      const body = await readBody(req);
      const action = String(body.action || '');
      if (!engine.can('customer', action)) { json(res, 403, { ok: false, error: engine.deny('customer', action) }); return true; }
      const guest = guestUser();
      const row = ownOrder(guest);
      const r = engine.runAction(row.storage_json, 'customer', action, body.args);
      if (r.ok && r.storage) {
        let code = null;
        try { code = r.state && r.state.order ? r.state.order.code : null; } catch (err) {}
        saveOrder(row.id, r.storage, code);
        addEvent(row.id, guest, action);
      }
      json(res, 200, { ok: r.ok, error: r.error, result: r.result, state: r.state, undo: r.undo, id: row.id });
      return true;
    }

    const user = currentUser(req);
    if (p === '/api/auth/me') {
      if (!user) { json(res, 401, { ok: false, error: '未登录。' }); return true; }
      json(res, 200, { ok: true, user });
      return true;
    }
    if (!user) { json(res, 401, { ok: false, error: '未登录。' }); return true; }

    // 管理系统：服务端在同构引擎上执行动作（服务端权威）
    if (p === '/api/actions' && method === 'POST') {
      const body = await readBody(req);
      const action = String(body.action || '');
      if (!engine.can(user.role, action)) { json(res, 403, { ok: false, error: engine.deny(user.role, action) }); return true; }
      const row = loadOrder(user, body.id);
      if (!row) { json(res, 404, { ok: false, error: '没有找到订单。' }); return true; }
      const r = engine.runAction(row.storage_json, user.role, action, body.args);
      if (r.ok && r.storage) {
        let code = null;
        try { code = r.state && r.state.order ? r.state.order.code : null; } catch (err) {}
        saveOrder(row.id, r.storage, code);
        addEvent(row.id, user, action);
      }
      json(res, 200, { ok: r.ok, error: r.error, result: r.result, state: r.state, undo: r.undo, id: row.id });
      return true;
    }

    if (user.role === 'customer') { json(res, 403, { ok: false, error: '仅员工账号可用。' }); return true; }

    if (p === '/api/orders' && method === 'GET') {
      json(res, 200, { ok: true, orders: orderList() });
      return true;
    }
    const om = /^\/api\/orders\/(\d+)$/.exec(p);
    if (om && method === 'GET') {
      const row = db.prepare('SELECT * FROM orders WHERE id = ?').get(Number(om[1]));
      if (!row) { json(res, 404, { ok: false, error: '没有找到订单。' }); return true; }
      const payload = statePayload(row, user);
      const a = engine.analyze(row.storage_json);
      json(res, 200, Object.assign({}, payload, { summary: a ? a.summary : null }));
      return true;
    }
    if (p === '/api/summary' && method === 'GET') {
      const list = orderList();
      const s = { orders: list.length, pendingAppointments: 0, pendingContracts: 0, inProgress: 0, accepted: 0, lateNodes: 0, totalAmount: 0 };
      list.forEach((o) => {
        if (o.appointment && o.appointment.status !== 'confirmed' && !o.onsiteConfirmed) s.pendingAppointments += 1;
        if (o.onsiteConfirmed && (!o.contract || o.contract.status !== 'signed')) s.pendingContracts += 1;
        if (o.contract && o.contract.status === 'signed' && o.build && !o.build.acceptedAt) s.inProgress += 1;
        if (o.build && o.build.acceptedAt) s.accepted += 1;
        if (o.build) s.lateNodes += o.build.late || 0;
        s.totalAmount += Number(o.amount) || 0;
      });
      s.totalAmount = Math.round(s.totalAmount * 100) / 100;
      json(res, 200, { ok: true, summary: s, orders: list });
      return true;
    }
    // v1.8：可派工的上门人员（员工里的工程管家 / 装修业务员），给管理系统的「安排上门人员」下拉用
    if (p === '/api/staff' && method === 'GET') {
      const staff = db.prepare("SELECT username, role, name FROM users WHERE role IN ('manager', 'sales') ORDER BY CASE role WHEN 'manager' THEN 0 ELSE 1 END, id").all();
      json(res, 200, { ok: true, staff });
      return true;
    }
    if (p === '/api/accounts' && method === 'GET') {
      if (user.role !== 'admin') { json(res, 403, { ok: false, error: '仅管理员可查看账号。' }); return true; }
      // 只列独立员工账号；共用访客不是员工账号，不出现在账号表里
      const users = db.prepare("SELECT id, username, role, name, created_at FROM users WHERE role != 'customer' ORDER BY id").all();
      json(res, 200, { ok: true, accounts: users });
      return true;
    }
    if (p === '/api/events' && method === 'GET') {
      const rows = db.prepare('SELECT e.id, e.order_id, e.actor, e.role, e.action, e.at, o.code FROM events e LEFT JOIN orders o ON o.id = e.order_id ORDER BY e.id DESC LIMIT 30').all();
      json(res, 200, { ok: true, events: rows });
      return true;
    }

    json(res, 404, { ok: false, error: '没有这个接口。' });
    return true;
  }

  return { handle };
}

module.exports = { createApi };


(function () {
  'use strict';

  // 旧改云 · 管理系统「纯静态演示模式」的接口适配器。
  // 背景：GitHub Pages / file:// 这类静态托管没有 /api 后端，admin.js 直接 POST /api/auth/login 会拿到 404 HTML，
  // 于是报「服务返回了无法识别的内容。」。这里做两件事：
  //   1) 探测同源 /api/health：可达 → 原样 fetch，行为与 Node 后端完全一致；
  //   2) 不可达 → 在浏览器里用同一套前端引擎（roles / catalog / contract / data / calc / store / actions）执行登录与动作，
  //      订单状态与客户系统「本地演示模式」共用 localStorage（B18.STORAGE_KEY），所以用户在客户页做的进度，管理端能看到；
  //      登录会话与操作动态存在单独的 meta 键里（只属于本机浏览器，换一台设备不会同步）。
  // 注意：这不是安全边界——纯静态演示没有服务端，所有校验都在浏览器里；真正的角色/接口复核仍只在 Node 后端里。
  var B18 = window.B18;
  var META_KEY = 'b18.admin.local.v1';
  var DEMO_PASSWORD = 'b18demo';
  var ORDER_ID = 1;
  var GUEST_NAME = '访客';
  // 与 server/seed.js 的 USERS 对齐（id 依次为 2/3/4；id 1 是共用访客 guest）
  var ACCOUNTS = [
    { id: 2, username: 'sales', role: 'sales', name: '李顾问' },
    { id: 3, username: 'manager', role: 'manager', name: '张工' },
    { id: 4, username: 'admin', role: 'admin', name: '管理员' }
  ];
  // 与 server/api.js 的 /api/staff 顺序一致：工程管家在前，装修业务员在后
  var STAFF = [
    { username: 'manager', role: 'manager', name: '张工' },
    { username: 'sales', role: 'sales', name: '李顾问' }
  ];

  var mode = null;

  /* ---------- 模式探测：有后端走后端，没后端走本地 ---------- */
  function obviousStatic() {
    try {
      if (location.protocol === 'file:' || location.protocol === 'data:') return true;
      // GitHub Pages 不可能有 /api 后端，直接判定，省掉一次必然 404 的探测请求
      if (/(^|\.)github\.io$/i.test(location.hostname || '')) return true;
    } catch (err) {}
    return false;
  }
  function probe() {
    if (obviousStatic()) return Promise.resolve('local');
    if (typeof fetch !== 'function') return Promise.resolve('local');
    return fetch('/api/health', { method: 'GET', credentials: 'same-origin', cache: 'no-store' }).then(function (res) {
      if (!res || !res.ok) return 'local';
      return res.json().then(function (j) { return j && j.ok === true ? 'server' : 'local'; }, function () { return 'local'; });
    }).catch(function () { return 'local'; });
  }
  var ready = probe().then(function (m) { mode = m; return m; });
  var readyCallbacks = [];
  ready.then(function (m) { readyCallbacks.splice(0).forEach(function (fn) { try { fn(m); } catch (err) {} }); });

  // 有后端时与 admin.js 原来的 call() 完全一致（含「无法识别的内容」兜底文案）。
  function fetchCall(method, path, body) {
    var init = { method: method, credentials: 'same-origin', headers: {} };
    if (body !== undefined) { init.headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(body); }
    return fetch(path, init).then(function (res) {
      return res.text().then(function (txt) {
        var data = {};
        try { data = txt ? JSON.parse(txt) : {}; } catch (err) { data = { ok: false, error: '服务返回了无法识别的内容。' }; }
        return { status: res.status, body: data || {} };
      });
    }).catch(function () {
      return { status: 0, body: { ok: false, error: '连接不到后端服务，请确认已执行 npm start。' } };
    });
  }

  /* ---------- 本地 meta：登录会话 / 账号创建时间 / 操作动态 ---------- */
  function loadMeta() {
    try {
      var raw = window.localStorage.getItem(META_KEY);
      var o = raw ? JSON.parse(raw) : null;
      if (o && typeof o === 'object') {
        if (!Array.isArray(o.events)) o.events = [];
        if (!o.createdAt) o.createdAt = Date.now();
        if (typeof o.session !== 'string') o.session = '';
        if (!o.nextEventId) o.nextEventId = o.events.length ? (Number(o.events[o.events.length - 1].id) || o.events.length) + 1 : 1;
        return o;
      }
    } catch (err) {}
    return { createdAt: Date.now(), events: [], nextEventId: 1, session: '' };
  }
  function saveMeta(m) {
    try { window.localStorage.setItem(META_KEY, JSON.stringify(m)); } catch (err) {}
  }
  function findAccount(username) {
    var name = String(username || '').trim();
    for (var i = 0; i < ACCOUNTS.length; i++) if (ACCOUNTS[i].username === name) return ACCOUNTS[i];
    return null;
  }
  function publicUser(a) { return { id: a.id, username: a.username, role: a.role, name: a.name }; }
  function currentUser(m) {
    if (!m.session) return null;
    var a = findAccount(m.session);
    return a ? publicUser(a) : null;
  }
  function addEvent(m, user, action, code) {
    var ev = {
      id: m.nextEventId || 1, order_id: ORDER_ID, actor: user.username, role: user.role,
      action: String(action || '').slice(0, 60), at: Date.now(), code: code || null
    };
    m.nextEventId = ev.id + 1;
    m.events = (m.events || []).concat([ev]).slice(-60);
    saveMeta(m);
  }

  /* ---------- 同构引擎：把 localStorage 里的状态同步进 B18.store ---------- */
  // 客户系统（index.html）和管理系统（admin.html）是两个页面；用户在客户页改完状态后回到管理页，
  // 内存里的 current 可能落后于 localStorage。每次读/写前对一下原文，不一致就 applyServer 重新接管。
  function syncState() {
    try {
      var raw = window.localStorage.getItem(B18.STORAGE_KEY);
      if (raw === null) return B18.store.get();
      if (raw !== JSON.stringify(B18.store.get())) {
        var undoRaw = window.localStorage.getItem(B18.STORAGE_KEY + '.undo');
        B18.store.applyServer(JSON.parse(raw), undoRaw || null);
      }
    } catch (err) {}
    return B18.store.get();
  }

  // 与 server/engine.js 的 analyze() 同构：列表 / 工作台 KPI / 订单详情都用这些派生字段。
  function analyze(s) {
    var view = s.build ? B18.quote.build.view(s) : null;
    var totals = B18.quote.totals(s);
    var current = '';
    var late = 0;
    var progress = 0;
    if (view) {
      progress = view.pct;
      var doing = view.nodes.filter(function (n) { return n.status === 'doing'; })[0];
      var firstTodo = view.nodes.filter(function (n) { return n.status !== 'done'; })[0];
      current = doing ? doing.name : (firstTodo ? firstTodo.name : '已完工');
      late = view.nodes.filter(function (n) { return n.lateDays > 0; }).length;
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
        onsite: (function () {
          var r = s.onsiteReport || null;
          var g = s.onsiteSign || {};
          var owner = !!(g.owner && String(g.owner).trim());
          var inspector = !!(g.inspector && String(g.inspector).trim());
          var agreed = g.agreed === true;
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

  function orderRows(m) {
    var a = analyze(syncState());
    var row = Object.assign({ id: ORDER_ID, customer: GUEST_NAME, createdAt: m.createdAt, updatedAt: a.state.updatedAt || m.createdAt }, a.summary);
    return [row];
  }
  function summarize(rows) {
    var s = { orders: rows.length, pendingAppointments: 0, pendingContracts: 0, inProgress: 0, accepted: 0, lateNodes: 0, totalAmount: 0 };
    rows.forEach(function (o) {
      if (o.appointment && o.appointment.status !== 'confirmed' && !o.onsiteConfirmed) s.pendingAppointments += 1;
      if (o.onsiteConfirmed && (!o.contract || o.contract.status !== 'signed')) s.pendingContracts += 1;
      if (o.contract && o.contract.status === 'signed' && o.build && !o.build.acceptedAt) s.inProgress += 1;
      if (o.build && o.build.acceptedAt) s.accepted += 1;
      if (o.build) s.lateNodes += o.build.late || 0;
      s.totalAmount += Number(o.amount) || 0;
    });
    s.totalAmount = Math.round(s.totalAmount * 100) / 100;
    return s;
  }

  /* ---------- 本地接口：与 server/api.js 的返回结构逐字段对齐 ---------- */
  function ok(status, body) { return { status: status, body: body }; }
  function localHandle(method, path, body) {
    body = body && typeof body === 'object' ? body : {};
    var m = loadMeta();

    if (path === '/api/auth/login' && method === 'POST') {
      var acct = findAccount(body.username);
      if (!acct || String(body.password == null ? '' : body.password) !== DEMO_PASSWORD) return ok(401, { ok: false, error: '账号或密码不对。' });
      m.session = acct.username;
      saveMeta(m);
      return ok(200, { ok: true, user: publicUser(acct) });
    }
    if (path === '/api/auth/logout' && method === 'POST') {
      m.session = '';
      saveMeta(m);
      return ok(200, { ok: true });
    }

    var user = currentUser(m);
    if (path === '/api/auth/me') {
      if (!user) return ok(401, { ok: false, error: '未登录。' });
      return ok(200, { ok: true, user: user });
    }
    if (!user) return ok(401, { ok: false, error: '未登录。' });

    if (path === '/api/actions' && method === 'POST') {
      var action = String(body.action || '');
      var args = Array.isArray(body.args) ? body.args : [];
      // 与 server/engine.js 的 can() 对齐：动作必须真实存在，且 roles 放行（admin 对员工动作放行，客户动作不放行）
      var fn = B18.actions && B18.actions[action];
      if (typeof fn !== 'function') return ok(200, { ok: false, error: '没有这个动作：' + action });
      if (!B18.roles || !B18.roles.can(user.role, action)) {
        return ok(403, { ok: false, error: '此操作需由「' + (B18.roles ? B18.roles.need(action) : '相应角色') + '」完成（当前角色：' + (B18.roles ? B18.roles.label(user.role) : user.role) + '）' });
      }
      if (Number(body.id) !== ORDER_ID) return ok(404, { ok: false, error: '没有找到订单。' });
      syncState();
      B18.session.role = user.role;
      B18.session.username = user.username;
      B18.session.name = user.name;
      var result;
      try { result = fn.apply(null, args); } catch (err) {
        return ok(200, { ok: false, error: '动作执行失败：' + (err && err.message ? err.message : err), state: B18.store.get(), undo: B18.store.undoInfo(), id: ORDER_ID });
      }
      var done = !!(result && result.ok !== false);
      if (!done) {
        return ok(200, { ok: false, error: result && result.error ? result.error : '操作失败。', result: result, state: B18.store.get(), undo: B18.store.undoInfo(), id: ORDER_ID });
      }
      var st = B18.store.get();
      var code = st && st.order ? (st.order.code || null) : null;
      addEvent(m, user, action, code);
      return ok(200, { ok: true, result: result, state: st, undo: B18.store.undoInfo(), id: ORDER_ID });
    }

    if (path === '/api/summary' && method === 'GET') {
      var rows = orderRows(loadMeta());
      return ok(200, { ok: true, summary: summarize(rows), orders: rows });
    }
    var om = /^\/api\/orders\/(\d+)$/.exec(path);
    if (om && method === 'GET') {
      if (Number(om[1]) !== ORDER_ID) return ok(404, { ok: false, error: '没有找到订单。' });
      var a = analyze(syncState());
      return ok(200, { ok: true, id: ORDER_ID, owner: false, code: a.summary.code, state: a.state, undo: a.undo, summary: a.summary });
    }
    if (path === '/api/staff' && method === 'GET') {
      return ok(200, { ok: true, staff: STAFF.map(function (s) { return { username: s.username, role: s.role, name: s.name }; }) });
    }
    if (path === '/api/accounts' && method === 'GET') {
      if (user.role !== 'admin') return ok(403, { ok: false, error: '仅管理员可查看账号。' });
      return ok(200, { ok: true, accounts: ACCOUNTS.map(function (x) { return { id: x.id, username: x.username, role: x.role, name: x.name, created_at: m.createdAt }; }) });
    }
    if (path === '/api/events' && method === 'GET') {
      var list = (m.events || []).slice().sort(function (x, y) { return (Number(y.id) || 0) - (Number(x.id) || 0); }).slice(0, 30);
      return ok(200, { ok: true, events: list });
    }
    return ok(404, { ok: false, error: '没有这个接口。' });
  }

  window.B18.adminLocal = {
    // admin.js 的 call() 统一走这里；返回 Promise<{ status, body }>
    call: function (method, path, body) {
      return ready.then(function (m) {
        if (m === 'server') return fetchCall(method, path, body);
        return localHandle(method, path, body);
      });
    },
    isLocal: function () { return mode === 'local'; },
    mode: function () { return mode; },
    ready: function (cb) {
      if (typeof cb !== 'function') return Promise.resolve(mode);
      if (mode) cb(mode); else readyCallbacks.push(cb);
      return Promise.resolve(mode);
    }
  };
})();

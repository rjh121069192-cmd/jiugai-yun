(function () {
  'use strict';

  // v1.7 客户系统的联机接线：
  // - 静态托管（file:// / GitHub Pages）探测不到 /api/health → 本地演示模式（localStorage + 页头角色切换），行为与 v1.5 一致。
  // - 通过 node server/server.js 打开 → 联机访客模式：客户系统是免登录的共用「访客」，没有登录卡；
  //   进入时 GET /api/guest/state 载入共用订单；之后每次动作本地同步执行成功后，防抖 150ms 把 state 推到
  //   POST /api/guest/sync（服务端按客户角色复核动作并归一化落库）；403 时 toast 并重新拉取访客状态回滚。
  var B18 = window.B18;

  var api = { mode: 'local', user: null, id: null, _wrapped: false, _syncTimer: 0, _lastAction: '' };

  function req(method, url, body, timeoutMs) {
    return new Promise(function (resolve) {
      var ctrl = typeof AbortController === 'function' ? new AbortController() : null;
      var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, timeoutMs || 6000) : null;
      var opts = { method: method, headers: {}, credentials: 'same-origin' };
      if (ctrl) opts.signal = ctrl.signal;
      if (body !== undefined) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
      fetch(url, opts).then(function (r) {
        return r.json().catch(function () { return null; }).then(function (j) { return { status: r.status, json: j }; });
      }).then(function (out) {
        if (timer) clearTimeout(timer);
        resolve(out);
      }).catch(function () {
        if (timer) clearTimeout(timer);
        resolve({ status: 0, json: null });
      });
    });
  }

  function applyUser(user) {
    api.user = user;
    B18.session.mode = 'server';
    B18.session.role = user.role;
    B18.session.name = user.name || user.username;
    B18.session.username = user.username;
  }

  // 共用访客身份：不登录，固定一个 guest / customer；所有浏览器打开客户系统看到的都是这一份订单。
  function guestIdentity() {
    return { username: 'guest', role: 'customer', name: '访客' };
  }

  function loadState() {
    return req('GET', '/api/guest/state', undefined, 6000).then(function (r) {
      if (r.status === 200 && r.json && r.json.ok) {
        api.id = r.json.id;
        applyUser(guestIdentity());
        B18.store.applyServer(r.json.state, r.json.undo);
        return true;
      }
      return false;
    });
  }

  function reloadState() {
    return loadState().then(function (ok) { if (ok && typeof B18.__render === 'function') B18.__render(); return ok; });
  }

  function pushSync() {
    var undoRaw = null;
    try { undoRaw = window.localStorage.getItem(B18.STORAGE_KEY + '.undo'); } catch (err) {}
    req('POST', '/api/guest/sync', { action: api._lastAction, state: B18.store.get(), undo: undoRaw }, 8000).then(function (r) {
      if (r.status === 403) {
        if (B18.ui) B18.ui.toast((r.json && r.json.error) || '当前角色不能执行这个操作', 'error');
        reloadState();
      } else if (r.status === 0) {
        if (B18.ui) B18.ui.toast('后端连接失败，本次修改尚未同步', 'error');
      }
    });
  }

  api.scheduleSync = function (action) {
    api._lastAction = action;
    if (api._syncTimer) clearTimeout(api._syncTimer);
    api._syncTimer = setTimeout(function () { api._syncTimer = 0; pushSync(); }, 150);
  };

  // 包一层 B18.actions：不改动任何同步调用点，动作成功后自动把最新 state 同步给服务端。
  function wrapActions() {
    if (api._wrapped) return;
    api._wrapped = true;
    Object.keys(B18.actions).forEach(function (name) {
      var orig = B18.actions[name];
      B18.actions[name] = function () {
        var res = orig.apply(null, arguments);
        if (!res || res.ok !== false) api.scheduleSync(name);
        return res;
      };
    });
  }

  function startUi(done) {
    // 页头角色条渲染「访客 · 客户（共用）」；之后交给 app.js 正常启动（绑定全局事件 + 首屏渲染）
    done();
  }

  // 载入失败（后端不可达 / 接口异常）时的错误卡，带重试；不再有登录表单。
  function showLoadError(done, message) {
    var root = document.getElementById('screen-root');
    if (!root) { done(); return; }
    var stepper = document.getElementById('stepper');
    if (stepper) stepper.innerHTML = '';
    var roleBar = document.getElementById('role-bar');
    if (roleBar) roleBar.hidden = true;
    document.title = '访客 · 旧改云';
    root.innerHTML =
      '<section class="screen"><div class="b18-page login-page"><div class="b18-card login-card">' +
        '<p class="eyebrow">旧改云 · 客户系统</p>' +
        '<h1>访客界面暂时打不开</h1>' +
        '<p class="b18-hint">' + B18.ui.esc(message || '连接不到后端服务，请确认已执行 npm start。') + '</p>' +
        '<div class="login-demo-row">' +
          '<button type="button" class="b18-btn b18-btn-primary b18-btn-sm" id="guest-retry">重试</button>' +
          '<a class="b18-btn b18-btn-ghost b18-btn-sm" href="/admin.html">员工去管理系统</a>' +
        '</div>' +
      '</div></div></section>';
    var retry = document.getElementById('guest-retry');
    if (retry) retry.addEventListener('click', function () {
      retry.disabled = true;
      loadState().then(function (ok) {
        if (ok) startUi(done);
        else { retry.disabled = false; showLoadError(done); }
      });
    });
  }

  api.init = function (done) {
    api.mode = 'local';
    if (location.protocol !== 'http:' && location.protocol !== 'https:') { done(); return; }
    // 只有同源提供 /api/health 才进入联机模式；静态托管（GitHub Pages）探测失败 → 本地演示模式
    req('GET', '/api/health', undefined, 1500).then(function (h) {
      if (!h.json || !h.json.ok) { done(); return; }
      api.mode = 'server';
      B18.session.mode = 'server';
      wrapActions();
      loadState().then(function (ok) {
        if (ok) startUi(done);
        else showLoadError(done);
      });
    });
  };

  api.req = req;
  B18.api = api;
})();

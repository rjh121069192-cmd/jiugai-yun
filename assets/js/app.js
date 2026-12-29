(function () {
  'use strict';

  var B18 = window.B18;
  var ui = B18.ui;
  var root = document.getElementById('screen-root');
  var stepper = document.getElementById('stepper');
  var lastScreen = null;

  function screenDef(id) {
    for (var i = 0; i < B18.SCREEN_LIST.length; i++) {
      if (B18.SCREEN_LIST[i].id === id) return B18.SCREEN_LIST[i];
    }
    return B18.SCREEN_LIST[0];
  }

  function stepIndex(step) {
    var i = B18.STEP_ORDER.indexOf(step);
    return i < 0 ? 0 : i;
  }

  function truncate(s, n) {
    s = String(s == null ? '' : s);
    return s.length > n ? s.slice(0, n) + '…' : s;
  }

  // v1.5：每屏统一注入「← 上一步：<上一屏>」+「↺ 回退」（多步撤销）。
  // v1.7：上一步按 screensFor(state) 的顺序取（局部改没有「风格配色」屏）；knowledge 是第一屏，不渲染 prev。
  function renderPager(section, id, state) {
    var list = B18.screensFor ? B18.screensFor(state) : B18.SCREEN_LIST;
    var idx = -1;
    for (var k = 0; k < list.length; k++) { if (list[k].id === id) { idx = k; break; } }
    var prev = idx > 0 ? list[idx - 1] : null;
    var info = B18.store.undoInfo();
    var html = '<div class="b18-pager no-print" data-b18-pager>' +
      (prev
        ? '<a class="b18-pager-btn b18-pager-prev" data-pager="prev" href="#/' + prev.id + '">← 上一步：' + ui.esc(prev.label) + '</a>'
        : '<span class="b18-pager-hint">第 1 步 · ' + ui.esc(screenDef(id).label) + '</span>') +
      '<button type="button" class="b18-pager-btn b18-pager-undo" data-action="undo"' + (info.depth ? '' : ' disabled') + '>' +
        '<span class="b18-pager-undo-ico" aria-hidden="true">↺</span>' +
        '<span class="b18-pager-undo-text">' + (info.depth ? '回退：' + ui.esc(truncate(info.label, 24)) : '暂无可回退') + '</span>' +
        (info.depth > 1 ? '<span class="b18-pager-depth">可回退 ' + info.depth + ' 步</span>' : '') +
      '</button>' +
    '</div>';
    section.insertAdjacentHTML('afterbegin', html);
  }

  function renderStepper(activeId, state) {
    if (!stepper) return;
    // v1.7：局部改少一屏，完成态改按 STEP_ORDER 排名比较（不能再用数组下标，否则少一屏后错位）。
    var list = B18.screensFor ? B18.screensFor(state) : B18.SCREEN_LIST;
    var doneIdx = stepIndex(state.step);
    var html = '';
    list.forEach(function (item, i) {
      var active = item.id === activeId;
      var done = stepIndex(item.step) <= doneIdx && !active;
      var cls = 'step' + (active ? ' is-active' : '') + (done ? ' is-done' : '');
      html += '<a class="' + cls + '" href="#/' + item.id + '"' + (active ? ' aria-current="page"' : '') + '>' +
        '<span class="step-num">' + (done ? '✓' : (i + 1)) + '</span>' +
        '<span class="step-label">' + ui.esc(item.label) + '</span>' +
        '</a>';
      if (i < list.length - 1) html += '<span class="step-line" aria-hidden="true"></span>';
    });
    stepper.innerHTML = html;
  }

  // v1.6：角色条。本地演示模式可切换角色（客户 / 装修业务员 / 工程管家）；联机模式显示登录用户，不提供切换。
  function renderRoleBar() {
    var bar = document.getElementById('role-bar');
    if (!bar || !B18.roles) return;
    var sess = B18.session || {};
    if (sess.mode === 'server') {
      bar.hidden = false;
      var shared = sess.username === 'guest' || sess.role === 'customer';
      bar.innerHTML = '<span class="role-bar-cap">' + (shared ? '当前身份' : '当前登录') + '</span><span class="role-current">' + ui.esc(sess.name || sess.username || '') + ' · ' + ui.esc(B18.roles.label(sess.role)) + (shared ? '（共用）' : '') + '</span>';
      return;
    }
    bar.hidden = false;
    var cur = B18.roles.ROLE_BY_ID[sess.role] || B18.roles.ROLES[0];
    bar.innerHTML = '<span class="role-bar-cap">当前角色</span>' +
      '<div class="role-switch" role="group" aria-label="切换演示角色">' +
      B18.roles.ROLES.map(function (r) {
        var on = r.id === sess.role;
        return '<button type="button" class="role-btn' + (on ? ' is-active' : '') + '" data-role="' + r.id + '" aria-pressed="' + on + '" title="' + ui.esc(r.desc) + '">' + ui.esc(r.name) + '</button>';
      }).join('') +
      '</div>' +
      '<span class="role-desc">' + ui.esc(cur.desc) + '</span>';
  }

  function renderModeBanner(state) {
    var banner = document.getElementById('mode-banner');
    if (!banner) return;
    var id = state.templateId || 'official';
    var tpl = B18.catalog.TEMPLATE_BY_ID[id];
    if (id !== 'official' && tpl) {
      // 按「改造范围」生成的清单显示范围标签（整屋全改 / 局部改 …），其余模板仍显示模板名。
      var label = typeof B18.scopeLabel === 'function' ? B18.scopeLabel(state) : tpl.name;
      banner.hidden = false;
      banner.innerHTML = '<div class="mode-banner-inner"><span class="mode-dot"></span>' +
        '<span><b>' + ui.esc(label) + '</b>　数量为示例、单价待填</span>' +
        '<button class="mode-banner-btn" type="button" data-restore-official>回到官方样例</button></div>';
      return;
    }
    var extra = state.customItems ? state.customItems.length : 0;
    var edited = state.officialEdits ? Object.keys(state.officialEdits).length : 0;
    if (extra > 0 || edited > 0) {
      var bits = [];
      if (edited > 0) bits.push('官方样例已手动修改 ' + edited + ' 行');
      if (extra > 0) bits.push('已添加 ' + extra + ' 个扩展项');
      var tail = edited > 0
        ? '　官方样例已手动修改，非原始数据；扩展项单独计'
        : '　官方样例小计不变，扩展项单独计';
      banner.hidden = false;
      banner.innerHTML = '<div class="mode-banner-inner"><span class="mode-dot"></span>' +
        '<span><b>' + bits.join(' · ') + '</b>' + tail + '</span>' +
        '<button class="mode-banner-btn" type="button" data-restore-official>恢复官方样例</button></div>';
      return;
    }
    banner.hidden = true;
    banner.innerHTML = '';
  }

  function render() {
    var id = B18.router.current();
    var def = screenDef(id);
    var state = B18.store.get();
    var screen = B18.screens[id];
    // v1.7：局部改不选风格配色。手输 #/design 或旧链接进来时直接送去暂估单。
    if (id === 'design' && B18.isPartialScope && B18.isPartialScope(state)) { B18.go('quote'); return; }

    root.innerHTML = '';
    var section = document.createElement('section');
    section.className = 'screen screen-' + id;
    section.id = 'screen-' + id;
    root.appendChild(section);

    var api = {
      get state() { return B18.store.get(); },
      go: B18.go,
      actions: B18.actions,
      quote: B18.quote,
      ui: ui,
      config: B18,
      catalog: B18.catalog,
      picker: B18.itemPicker
    };

    renderStepper(id, state);
    renderRoleBar();
    renderModeBanner(state);
    document.title = def.title + ' · 旧改云';

    try {
      if (screen && typeof screen.render === 'function') {
        screen.render(section, api);
        // v1.11：启用点选预设（assets/js/pick.js）；已绑定过就走 ensureDocBound 的空操作
        if (B18.pick && typeof B18.pick.bind === 'function') B18.pick.bind(section);
      } else {
        section.innerHTML = '<div class="b18-card"><p>模块加载中：' + ui.esc(id) + '</p></div>';
      }
    } catch (err) {
      console.error('[B18] render failed:', id, err);
      section.innerHTML = '<div class="b18-card b18-note">页面出了点问题，请点右上角「重置」后重试。</div>';
    }

    renderPager(section, id, state);

    if (lastScreen !== id) {
      lastScreen = id;
      window.scrollTo(0, 0);
    }
  }

  function bindGlobal() {
    document.addEventListener('click', function (e) {
      // v1.6：本地演示模式切换角色（只改会话，不改流程状态，也不进回退栈）
      var roleBtn = e.target.closest ? e.target.closest('[data-role]') : null;
      if (roleBtn) {
        e.preventDefault();
        var rid = roleBtn.getAttribute('data-role');
        if (B18.session.mode !== 'server' && rid !== B18.session.role) {
          B18.setRole(rid);
          ui.toast('已切换角色：' + B18.roles.label(rid));
        }
        return;
      }
      var undoBtn = e.target.closest ? e.target.closest('[data-action="undo"]') : null;
      if (undoBtn) {
        e.preventDefault();
        if (undoBtn.disabled) return;
        var res = B18.actions.undo();
        if (res && res.ok) ui.toast('已回退：' + res.label + (res.remaining ? '（还可回退 ' + res.remaining + ' 步）' : ''));
        else ui.toast((res && res.error) || '没有可回退的操作。', 'error');
        return;
      }
      var restore = e.target.closest ? e.target.closest('[data-restore-official]') : null;
      if (restore) {
        e.preventDefault();
        B18.actions.restoreOfficialSample();
        B18.go('knowledge');
        ui.toast('已恢复官方样例');
        return;
      }
      var reset = e.target.closest ? e.target.closest('[data-reset-demo]') : null;
      if (!reset) return;
      e.preventDefault();
      B18.actions.resetDemo();
      B18.go('knowledge');
      ui.toast('已重置为初始状态');
    });
    window.addEventListener('hashchange', render);
    var btn = document.getElementById('reset-demo');
    if (btn) btn.setAttribute('type', 'button');
    if (B18.workspace && typeof B18.workspace.init === 'function') B18.workspace.init();
  }

  B18.__render = render;
  B18.__onRouteSame = function () { render(); };

  function start() {
    bindGlobal();
    render();
    if (B18.store && typeof B18.store.subscribe === 'function') {
      B18.store.subscribe(render);
    }
  }

  function boot() {
    if (!location.hash || !B18.router.parse()) {
      if (history.replaceState) history.replaceState(null, '', '#/knowledge');
      else location.hash = '#/knowledge';
    }
    // v1.6：有后端（/api/health 可达）就先登录再渲染；静态托管 / file:// 直接本地演示模式。
    if (B18.api && typeof B18.api.init === 'function') B18.api.init(start);
    else start();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();

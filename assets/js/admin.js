/* 旧改云 · B18 v1.8 管理系统（admin.html）
   纯静态页面 + 同源 /api/*：登录态是 HttpOnly Cookie，只有独立员工账号（sales / manager / admin）能登录；
   客户系统是免登录的共用访客，不在管理系统登录。按钮的 disabled 只是界面提示，
   真正的权限由服务端 /api/actions（员工）/ /api/guest/sync（访客）用同一套 roles.js 复核（越权返回 403）。 */
(function () {
  'use strict';

  var root = document.getElementById('admin-root');
  var toastEl = document.getElementById('admin-toast');

  var ROLE_LABEL = { customer: '客户', sales: '装修业务员', manager: '工程管家', admin: '管理员' };
  var STEP_LABEL = { inquiry: '咨询中', scope: '已定范围', design: '已出配色', estimate: '已出暂估单', appointment: '已预约', onsite: '已现场核查', contract: '已签合同', updated: '已进施工' };
  var NAV = [
    { id: 'dashboard', label: '工作台' },
    { id: 'appointments', label: '预约确认' },
    { id: 'contracts', label: '合同签订' },
    { id: 'sites', label: '工地进度' },
    { id: 'materials', label: '材料与成本' },
    { id: 'accounts', label: '账号与角色' }
  ];
  // 与 assets/js/roles.js 的 ACTIONS 对齐（管理端只放员工动作，甲方签字在客户系统）。
  // v1.10：管理员可代行装修业务员 / 工程管家的全部业务动作 —— 每个员工动作列表都带 'admin'；
  // 客户专属动作（配色 / 暂估 / 下单 / 预约 / 合同甲方）不在管理端，也不给 admin。
  var STAFF = ['manager', 'admin'];
  var STAFF_SALES = ['sales', 'admin'];
  var CAN = {
    confirmAppointment: ['sales', 'admin'],
    createContract: STAFF_SALES,
    signContract: STAFF_SALES,
    confirmOnsite: STAFF,
    issueOnsiteReport: STAFF,
    revokeOnsiteReport: STAFF,
    markOnsiteChecksOk: STAFF,
    setOnsiteSign: STAFF,
    setOnsiteInfo: STAFF, setOnsiteCheck: STAFF,
    addSiteMeasure: STAFF, removeSiteMeasure: STAFF, addSiteIssue: STAFF, setSiteIssueStatus: STAFF, removeSiteIssue: STAFF,
    orderPurchase: STAFF,
    receivePurchase: STAFF,
    acceptPurchase: STAFF,
    startNode: STAFF,
    finishNode: STAFF,
    toggleWorkItem: STAFF,
    acceptBuild: STAFF,
    reportNodeProgress: STAFF, setNodePlan: STAFF,
    addDailyReport: STAFF, removeDailyReport: STAFF,
    addMaterialUse: STAFF, removeMaterialUse: STAFF, setBuildRates: STAFF, addJournal: STAFF,
    // v1.11：节点备注 / 已录入事项修改（工程管家）；合同草稿修改 / 撤回（装修业务员）
    setNodeNote: STAFF, updateSiteMeasure: STAFF, updateSiteIssue: STAFF, updateDailyReport: STAFF,
    updateMaterialUse: STAFF, updateJournal: STAFF, updateContract: STAFF_SALES, revokeContract: STAFF_SALES,
    undo: ['sales', 'manager', 'admin']
  };
  var ACTION_LABEL = {
    selectScheme: '选择配色', setPrimaryColor: '设置主色', toggleCompareColor: '对比配色', toggleFavorite: '收藏配色',
    selectStyle: '选择风格', applyScope: '确定改造范围', saveConsult: '提交咨询', markLearned: '标记已学',
    generateEstimate: '生成暂估单', switchTemplate: '切换模板', restoreOfficialSample: '恢复官方样例',
    addLibraryItem: '添加项目', updateItem: '调整明细', updateCustomItem: '调整自定义项', resetOfficialItem: '还原官方行',
    removeCustomItem: '删除自定义项', placeOrder: '提交订单', refreshOrder: '更新下单金额', bookAppointment: '提交预约', cancelAppointment: '取消预约',
    toggleApptPrep: '预约准备', confirmAppointment: '确定预约', confirmOnsite: '双方确认并更新报价', createContract: '生成合同',
    issueOnsiteReport: '出具核查单', revokeOnsiteReport: '撤回核查单', markOnsiteChecksOk: '核查表一键标正常',
    signContract: '签署合同', orderPurchase: '采购下单', receivePurchase: '登记到货', acceptPurchase: '验收入场',
    startNode: '开始工序', finishNode: '完成工序', toggleWorkItem: '勾选施工项', addJournal: '施工日志',
    setOnsiteInfo: '现场信息', setOnsiteCheck: '现场核查项', addSiteMeasure: '现场实测', removeSiteMeasure: '删除实测',
    addSiteIssue: '登记待整改', setSiteIssueStatus: '整改状态', removeSiteIssue: '删除整改项', setOnsiteSign: '双方确认',
    reportNodeProgress: '填报进度', setNodePlan: '调整节点计划', addDailyReport: '施工日报', removeDailyReport: '删除日报',
    addMaterialUse: '材料消耗', removeMaterialUse: '删除材料消耗', setBuildRates: '设置单价', acceptBuild: '提交竣工验收',
    confirmNodeAccept: '客户节点验收', rejectNodeAccept: '客户退回节点验收', confirmBuildAccept: '客户确认竣工验收', rejectBuildAccept: '客户退回竣工验收',
    setNodeNote: '节点备注', updateSiteMeasure: '修改现场实测', updateSiteIssue: '修改待整改', updateDailyReport: '修改施工日报',
    updateMaterialUse: '修改材料消耗', updateJournal: '修改施工日志', updateContract: '修改合同', revokeContract: '撤回合同',
    undo: '回退上一步', resetDemo: '重置演示'
  };
  var PURCHASE_LABEL = { todo: '待下单', ordered: '已下单', arrived: '已到货', accepted: '已验收入场' };
  var NODE_LABEL = { todo: '未开始', doing: '施工中', done: '已完成' };
  // v1.8：预约详情里把预约屏存的稳定 id 翻成中文（与 assets/js/screens/appointment.js 的选项一致）。
  var HOUSE_TYPE_LABEL = { living: '客厅墙面翻新', whole: '整屋翻新', kitchen: '厨房局部', bath: '卫生间局部', other: '其他' };
  var RESIDENTS_LABEL = { yes: '有人居住', no: '空置', sometimes: '偶尔居住' };
  var DEADLINE_LABEL = { friday: '周五前', twoweeks: '两周内', flexible: '时间灵活' };
  var PREP_LABEL = {
    floor: '给木地板铺好保护垫（或收起易刮蹭物品）', passage: '清出门口到墙边的通道', belongings: '收好易碎与贵重物品',
    window: '拍下窗边起皮的位置，方便现场对照', contact: '保持电话畅通，留意上门时段'
  };
  // 权限矩阵是静态说明；真实判定在 roles.js（客户系统）与服务端 /api/actions。
  var MATRIX = [
    ['咨询、改造范围、风格配色、暂估单、下单', '✓', '—', '—', '—'],
    ['提交 / 取消预约、预约准备', '✓', '—', '—', '—'],
    ['确定预约（再次确认）', '—', '✓', '—', '✓'],
    ['安排 / 改派上门人员', '—', '✓', '—', '✓'],
    ['现场核查记录（信息 / 核查表 / 实测 / 整改）', '—', '—', '✓', '✓'],
    ['出具 / 撤回核查单、双方确认并更新报价', '—', '—', '✓', '✓'],
    ['合同甲方签字', '✓', '—', '—', '—'],
    ['生成合同、合同乙方签字', '—', '✓', '—', '✓'],
    ['采购下单 / 登记到货 / 验收入场', '—', '—', '✓', '✓'],
    ['开始工序 / 完成节点、勾选施工项', '—', '—', '✓', '✓'],
    ['进度填报 / 节点计划 / 施工日报 / 材料消耗 / 单价 / 提交竣工验收', '—', '—', '✓', '✓'],
    ['逐节点验收 / 退回，确认或退回竣工验收', '✓', '—', '—', '—'],
    ['节点备注 / 修改已录入的实测、待整改、日报、消耗、日志', '—', '—', '✓', '✓'],
    ['修改 / 撤回合同草稿（生效后冻结）', '—', '✓', '—', '✓'],
    ['回退上一步', '✓', '✓', '✓', '✓'],
    ['查看全部订单、汇总与动态', '—', '✓', '✓', '✓'],
    ['账号与角色管理', '—', '—', '—', '✓']
  ];

  // 页面状态：所有数据来自 /api/*，这里只缓存当前渲染所需的最小集合。
  var S = {
    user: null, view: 'dashboard', detailId: 0,
    orders: [], summary: null, events: [],
    detail: null, detailError: '',
    accounts: null, accountsError: '',
    staff: [], staffError: '',
    loaded: false, busy: false
  };

  /* ---------- 小工具 ---------- */
  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function fmtTime(ts) {
    if (!ts) return '—';
    var d = new Date(Number(ts));
    if (isNaN(d.getTime())) return '—';
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  function fmtMoney(n) {
    var v = Number(n);
    if (!isFinite(v)) v = 0;
    return '¥' + v.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  function roleName(r) { return ROLE_LABEL[r] || r || '—'; }
  function can(action) {
    var list = CAN[action];
    if (!list) return true;
    return !!S.user && list.indexOf(S.user.role) >= 0;
  }
  function why(action) { return '仅「' + (CAN[action] || []).map(roleName).join(' / ') + '」可操作'; }
  // 返回 button 的 disabled / title 属性串：角色不对显示角色原因，角色对但前置条件不满足显示条件原因。
  function dis(action, extraReason) {
    if (!can(action)) return ' disabled title="' + esc(why(action)) + '"';
    if (extraReason) return ' disabled title="' + esc(extraReason) + '"';
    return '';
  }
  function catalogNode(id) {
    var c = window.B18 && window.B18.catalog ? window.B18.catalog : null;
    return c && c.BUILD_NODES ? c.BUILD_NODES[id] || null : null;
  }
  function nodeName(id) { var m = catalogNode(id); return m ? m.name : id; }

  var toastTimer = 0;
  var jumpTimer = 0;
  function toast(msg, kind) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.className = 'admin-toast is-on' + (kind === 'error' ? ' is-error' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.className = 'admin-toast'; }, 3200);
  }

  /* ---------- HTTP（同源 Cookie 自动带上） ---------- */
  function call(method, path, body) {
    // 纯静态托管（GitHub Pages / file://）没有 /api 后端：交给 admin-local.js 用同构引擎 + localStorage 在浏览器里执行；
    // 同源有后端（npm start）时 admin-local.js 会把请求原样 fetch 出去，返回结构与下面的 fetch 分支一致。
    if (window.B18 && window.B18.adminLocal && typeof window.B18.adminLocal.call === 'function') {
      return window.B18.adminLocal.call(method, path, body);
    }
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

  /* ---------- 登录页 ---------- */
  // 演示账号共用同一个密码；点下方角色按钮只把账号和密码填进输入框，登录仍走表单提交。
  var DEMO_PASSWORD = 'b18demo';
  function localMode() {
    return !!(window.B18 && window.B18.adminLocal && window.B18.adminLocal.isLocal && window.B18.adminLocal.isLocal());
  }
  function renderLogin(msg) {
    root.innerHTML =
      '<div class="admin-login">' +
        '<form id="admin-login-form" class="admin-login-card" autocomplete="off" novalidate>' +
          '<div class="admin-login-brand"><span class="admin-logo" aria-hidden="true">旧</span><div><strong>旧改云 · 管理系统</strong><small>装修业务员 / 工程管家 / 管理员登录</small></div></div>' +
          '<label class="admin-field"><span>账号</span><input class="admin-input" id="admin-username" name="username" autocomplete="username" placeholder="sales / manager / admin"></label>' +
          '<label class="admin-field"><span>密码</span><input class="admin-input" id="admin-password" name="password" type="password" autocomplete="current-password" placeholder="演示密码 b18demo"></label>' +
          '<p class="admin-error" data-admin-error role="alert"' + (msg ? '' : ' hidden') + '>' + esc(msg || '') + '</p>' +
          '<button class="admin-btn admin-btn-primary admin-btn-block" type="submit" data-admin-login>登录管理系统</button>' +
          '<div class="admin-demo"><span>演示账号 · 密码 b18demo（点下方角色自动填入）</span><div class="admin-demo-row">' +
            '<button type="button" class="admin-demo-btn" data-admin-user="sales">装修业务员 · 李顾问</button>' +
            '<button type="button" class="admin-demo-btn" data-admin-user="manager">工程管家 · 张工</button>' +
            '<button type="button" class="admin-demo-btn" data-admin-user="admin">管理员</button>' +
          '</div></div>' +
          (localMode() ? '<p class="admin-mode-note" data-admin-mode-note>纯静态演示模式：当前页面没有后端服务，登录与操作都在本机浏览器完成；数据保存在这台设备的浏览器里，并与客户系统「本地演示」共用同一份订单。</p>' : '') +
          '<a class="admin-back-link" href="index.html">← 返回客户系统</a>' +
        '</form>' +
      '</div>';
  }

  function setLoginError(msg) {
    var el = root.querySelector('[data-admin-error]');
    if (el) { el.textContent = msg || ''; el.hidden = !msg; }
  }

  function logout() {
    call('POST', '/api/auth/logout', {}).then(function () {
      S.user = null; S.detail = null; S.detailId = 0; S.accounts = null; S.accountsError = '';
      S.orders = []; S.events = []; S.summary = null; S.staff = []; S.staffError = ''; S.loaded = false;
      if (location.hash) history.replaceState(null, '', location.pathname + location.search);
      renderLogin('');
    });
  }

  function handleExpired() {
    S.user = null; S.detail = null; S.detailId = 0; S.accounts = null;
    renderLogin('登录已过期，请重新登录。');
  }

  function doLogin(username, password) {
    return call('POST', '/api/auth/login', { username: username, password: password }).then(function (r) {
      if (r.status === 200 && r.body && r.body.ok && r.body.user) {
        S.user = r.body.user;
        S.accounts = null; S.accountsError = ''; S.detail = null; S.detailId = 0; S.loaded = false;
        render();
        return afterLogin();
      }
      setLoginError((r.body && r.body.error) || '登录失败，请重试。');
      return undefined;
    });
  }

  /* ---------- 数据加载 ---------- */
  function loadAll() {
    return Promise.all([call('GET', '/api/summary'), call('GET', '/api/events'), call('GET', '/api/staff')]).then(function (rs) {
      if (rs[0].status === 401 || rs[1].status === 401 || rs[2].status === 401) { handleExpired(); return false; }
      if (rs[0].status === 200 && rs[0].body.ok) { S.summary = rs[0].body.summary || {}; S.orders = rs[0].body.orders || []; }
      if (rs[1].status === 200 && rs[1].body.ok) { S.events = rs[1].body.events || []; }
      // v1.8：上门人员候选（工程管家 / 装修业务员），给预约详情的派工下拉用
      if (rs[2].status === 200 && rs[2].body.ok) { S.staff = rs[2].body.staff || []; S.staffError = ''; }
      else { S.staff = []; S.staffError = (rs[2].body && rs[2].body.error) || '无法读取上门人员。'; }
      S.loaded = true;
      return true;
    });
  }

  function loadDetail(id) {
    return call('GET', '/api/orders/' + id).then(function (r) {
      if (r.status === 401) { handleExpired(); return; }
      if (r.status !== 200 || !r.body.ok) {
        S.detail = null; S.detailError = (r.body && r.body.error) || '没有找到订单。';
      } else {
        S.detail = { id: r.body.id, state: r.body.state, summary: r.body.summary || null, undo: r.body.undo || null };
        S.detailError = '';
      }
      if ((S.view === 'sites' || S.view === 'appointments') && S.detailId === id && S.user) render();
    });
  }

  function loadAccounts() {
    return call('GET', '/api/accounts').then(function (r) {
      if (r.status === 401) { handleExpired(); return; }
      if (r.status === 200 && r.body.ok) { S.accounts = r.body.accounts || []; S.accountsError = ''; }
      else { S.accounts = null; S.accountsError = (r.body && r.body.error) || '无法读取账号列表。'; }
      if (S.view === 'accounts' && S.user) render();
    });
  }

  /* ---------- 路由：#/dashboard · #/appointments[/<id>] · #/contracts · #/sites[/<id>] · #/materials · #/accounts ---------- */
  function parseRoute() {
    var h = String(location.hash || '').replace(/^#\/?/, '');
    var parts = h.split('/');
    var view = parts[0] || 'dashboard';
    var known = NAV.map(function (n) { return n.id; });
    if (known.indexOf(view) < 0) view = 'dashboard';
    var id = (view === 'sites' || view === 'appointments') && parts[1] ? Number(parts[1]) || 0 : 0;
    return { view: view, id: id };
  }

  function applyRoute() {
    if (!S.user) return Promise.resolve();
    var r = parseRoute();
    S.view = r.view;
    S.detailId = r.id;
    if ((r.view === 'sites' || r.view === 'appointments') && r.id) {
      if (S.detail && S.detail.id !== r.id) S.detail = null;
      S.detailError = '';
      render();
      return loadDetail(r.id);
    }
    if (r.view === 'accounts' && S.user.role === 'admin') {
      render();
      return loadAccounts();
    }
    render();
    return Promise.resolve();
  }

  function afterLogin() {
    return loadAll().then(function (ok) { if (ok) return applyRoute(); return undefined; });
  }

  // 动作成功后：刷新汇总 / 动态，若在详情页则重拉该订单（服务端权威状态）。
  function refresh() {
    return loadAll().then(function (ok) {
      if (!ok) return undefined;
      if ((S.view === 'sites' || S.view === 'appointments') && S.detailId) return loadDetail(S.detailId).then(function () { if (S.user) render(); });
      if (S.user) render();
      return undefined;
    });
  }

  /* ---------- 动作（全部走 /api/actions，服务端在同构引擎上执行） ---------- */
  function runAction(id, action, args, okMsg) {
    if (S.busy) return;
    S.busy = true;
    render();
    call('POST', '/api/actions', { id: id, action: action, args: args || [] }).then(function (r) {
      S.busy = false;
      if (r.status === 401) { handleExpired(); return; }
      if (!r.body || r.body.ok !== true) {
        toast((r.body && r.body.error) || '操作失败。', 'error');
        if (S.user) render();
        return;
      }
      toast(okMsg || '已完成。', 'ok');
      refresh();
    });
  }

  function onAction(btn) {
    if (btn.disabled) return;
    var action = btn.getAttribute('data-action');
    var id = Number(btn.getAttribute('data-id')) || S.detailId || 0;
    var nodeId = btn.getAttribute('data-node') || '';
    var itemId = btn.getAttribute('data-item') || '';
    var pid = btn.getAttribute('data-purchase') || '';
    if (!id) return;
    if (action === 'confirmAppointment') {
      // v1.8：预约详情页里必须选中上门人员（下拉 value = 角色|姓名），连同当前登录人姓名一起交给服务端
      var sel = document.getElementById('admin-appt-assignee');
      var raw = sel ? String(sel.value || '') : '';
      var cut = raw.indexOf('|');
      var roleVal = cut > 0 ? raw.slice(0, cut) : '';
      var nameVal = cut > 0 ? raw.slice(cut + 1) : '';
      if (!roleVal || !nameVal) { toast('请选择上门人员。', 'error'); if (sel) sel.focus(); return; }
      var curAppt = (S.detail && S.detail.state && S.detail.state.appointment) || null;
      var wasConfirmed = !!(curAppt && curAppt.status === 'confirmed');
      runAction(id, 'confirmAppointment', [{ name: S.user.name, assignee: nameVal, assigneeRole: roleVal }], (wasConfirmed ? '已安排上门人员：' : '已确定预约并安排上门：') + nameVal + (roleVal === 'manager' ? '（工程管家）' : '（装修业务员）'));
      return;
    }
    if (action === 'createContract') { runAction(id, 'createContract', [], '合同已生成。'); return; }
    if (action === 'signContract') { runAction(id, 'signContract', ['sales', { name: S.user.name }], '乙方已签字。'); return; }
    if (action === 'undo') { runAction(id, 'undo', [], '已回退上一步。'); return; }
    if (action === 'issueOnsiteReport') {
      // v1.10：把管理端录入的修补面积 / 单价 / 备注一起交给 issueOnsiteReport（只有官方模板会用到修补）
      var iopts = { by: S.user.name || S.user.username };
      var rqEl = document.getElementById('admin-repair-qty');
      var rpEl = document.getElementById('admin-repair-price');
      var noteEl = document.getElementById('admin-onsite-note');
      if (rqEl && rqEl.value !== '') iopts.repairQty = rqEl.value;
      if (rpEl && rpEl.value !== '') iopts.repairPrice = rpEl.value;
      if (noteEl && noteEl.value.trim()) iopts.note = noteEl.value.trim();
      runAction(id, 'issueOnsiteReport', [iopts], '已出具核查单，等待双方确认。');
      return;
    }
    if (action === 'addSiteMeasure') {
      var mName = document.getElementById('admin-measure-name');
      var mQty = document.getElementById('admin-measure-qty');
      var mUnit = document.getElementById('admin-measure-unit');
      var mNote = document.getElementById('admin-measure-note');
      if (mName && !mName.value.trim()) { toast('请填写实测项目名称。', 'error'); mName.focus(); return; }
      if (mQty && mQty.value.trim() === '') { toast('请填写实测数量。', 'error'); mQty.focus(); return; }
      runAction(id, 'addSiteMeasure', [{ name: mName ? mName.value.trim() : '', qty: mQty ? mQty.value.trim() : '', unit: mUnit ? mUnit.value : '', note: mNote ? mNote.value.trim() : '' }], '已添加现场实测。');
      return;
    }
    if (action === 'removeSiteMeasure') { runAction(id, 'removeSiteMeasure', [btn.getAttribute('data-measure') || ''], '已删除实测记录。'); return; }
    if (action === 'addSiteIssue') {
      var iTitle = document.getElementById('admin-issue-title');
      if (iTitle && !iTitle.value.trim()) { toast('请填写问题描述。', 'error'); iTitle.focus(); return; }
      var iPlace = document.getElementById('admin-issue-place');
      var iLevel = document.getElementById('admin-issue-level');
      var iNote = document.getElementById('admin-issue-note');
      runAction(id, 'addSiteIssue', [{ title: iTitle ? iTitle.value.trim() : '', place: iPlace ? iPlace.value.trim() : '', level: iLevel ? iLevel.value : 'normal', note: iNote ? iNote.value.trim() : '' }], '已登记待整改问题。');
      return;
    }
    if (action === 'setSiteIssueStatus') { runAction(id, 'setSiteIssueStatus', [btn.getAttribute('data-issue') || '', btn.getAttribute('data-status') || ''], '已更新整改状态。'); return; }
    if (action === 'removeSiteIssue') { runAction(id, 'removeSiteIssue', [btn.getAttribute('data-issue') || ''], '已删除待整改问题。'); return; }
    if (action === 'reportNodeProgress') {
      var pctEl = document.querySelector('[data-node-progress="' + nodeId + '"]');
      var pnoteEl = document.querySelector('[data-node-progress-note="' + nodeId + '"]');
      runAction(id, 'reportNodeProgress', [nodeId, pctEl ? pctEl.value.trim() : '', pnoteEl ? pnoteEl.value.trim() : ''], '已填报进度。');
      return;
    }
    if (action === 'setNodePlan') {
      var psEl = document.querySelector('[data-node-plan-start="' + nodeId + '"]');
      var peEl = document.querySelector('[data-node-plan-end="' + nodeId + '"]');
      runAction(id, 'setNodePlan', [nodeId, psEl ? psEl.value : '', peEl ? peEl.value : ''], '已保存节点计划。');
      return;
    }
    if (action === 'addDailyReport') {
      var rep = {};
      ['date', 'weather', 'trade', 'workers', 'equipment', 'work', 'issue'].forEach(function (k) {
        var el = document.getElementById('admin-report-' + k);
        if (el) rep[k] = el.value;
      });
      runAction(id, 'addDailyReport', [rep], '已保存施工日报。');
      return;
    }
    if (action === 'removeDailyReport') { runAction(id, 'removeDailyReport', [btn.getAttribute('data-report') || ''], '已删除施工日报。'); return; }
    if (action === 'addMaterialUse') {
      var usePur = document.getElementById('admin-use-purchase');
      var useDate = document.getElementById('admin-use-date');
      var useQty = document.getElementById('admin-use-qty');
      runAction(id, 'addMaterialUse', [{ purchaseId: usePur ? usePur.value : '', date: useDate ? useDate.value : '', qty: useQty ? useQty.value.trim() : '' }], '已登记材料消耗。');
      return;
    }
    if (action === 'removeMaterialUse') { runAction(id, 'removeMaterialUse', [btn.getAttribute('data-use') || ''], '已删除材料消耗记录。'); return; }
    if (action === 'setBuildRates') {
      var patchRates = {};
      var laborEl = document.getElementById('admin-rate-labor');
      var equipEl = document.getElementById('admin-rate-equipment');
      if (laborEl) patchRates.labor = laborEl.value.trim();
      if (equipEl) patchRates.equipment = equipEl.value.trim();
      var matRates = {};
      Array.prototype.forEach.call(document.querySelectorAll('[data-rate-purchase]'), function (el) {
        matRates[el.getAttribute('data-rate-purchase')] = el.value.trim();
      });
      if (Object.keys(matRates).length) patchRates.material = matRates;
      runAction(id, 'setBuildRates', [patchRates], '已保存人材机单价。');
      return;
    }
    if (action === 'addJournal') {
      var jEl = document.getElementById('admin-journal-text');
      if (jEl && !jEl.value.trim()) { toast('请先写这条日志的内容。', 'error'); jEl.focus(); return; }
      runAction(id, 'addJournal', [jEl ? jEl.value.trim() : ''], '已记录施工日志。');
      return;
    }
    if (action === 'revokeOnsiteReport') { runAction(id, 'revokeOnsiteReport', [], '已撤回核查单，可修改后重新出具。'); return; }
    if (action === 'markOnsiteChecksOk') { runAction(id, 'markOnsiteChecksOk', [], '未记录项已标为「正常」。'); return; }
    if (action === 'confirmOnsite') { runAction(id, 'confirmOnsite', [], '双方确认完成：已更新报价并生成施工单。'); return; }
    if (action === 'startNode') { runAction(id, 'startNode', [nodeId], '已开始施工：' + nodeName(nodeId)); return; }
    if (action === 'finishNode') { runAction(id, 'finishNode', [nodeId], '已完成节点：' + nodeName(nodeId)); return; }
    if (action === 'toggleWorkItem') { runAction(id, 'toggleWorkItem', [nodeId, itemId], '已更新施工项。'); return; }
    if (action === 'orderPurchase') { runAction(id, 'orderPurchase', [pid], '已下单。'); return; }
    if (action === 'receivePurchase') { runAction(id, 'receivePurchase', [pid], '已登记到货。'); return; }
    if (action === 'acceptPurchase') { runAction(id, 'acceptPurchase', [pid], '已验收入场。'); return; }
    if (action === 'acceptBuild') {
      var byEl = document.getElementById('admin-accept-by');
      var noteEl = document.getElementById('admin-accept-note');
      var by = byEl ? byEl.value.trim() : '';
      if (!by) { toast('请填写提交人。', 'error'); if (byEl) byEl.focus(); return; }
      runAction(id, 'acceptBuild', [{ by: by, note: noteEl ? noteEl.value.trim() : '' }], '已提交竣工验收申请，等待客户确认。');
      return;
    }
    /* ----- v1.11：已录入事项的修改（行内 details 表单，按 data-edit-* 取值） ----- */
    if (action === 'updateSiteMeasure') {
      var mid = btn.getAttribute('data-measure') || '';
      var mPatch = {};
      var mn = document.querySelector('[data-edit-measure-name="' + mid + '"]');
      var mq = document.querySelector('[data-edit-measure-qty="' + mid + '"]');
      var mu = document.querySelector('[data-edit-measure-unit="' + mid + '"]');
      var mo = document.querySelector('[data-edit-measure-note="' + mid + '"]');
      if (mn) mPatch.name = mn.value;
      if (mq) mPatch.qty = mq.value;
      if (mu) mPatch.unit = mu.value;
      if (mo) mPatch.note = mo.value;
      runAction(id, 'updateSiteMeasure', [mid, mPatch], '已保存实测修改。');
      return;
    }
    if (action === 'updateSiteIssue') {
      var iid = btn.getAttribute('data-issue') || '';
      var iPatch = {};
      var it1 = document.querySelector('[data-edit-issue-title="' + iid + '"]');
      var ip1 = document.querySelector('[data-edit-issue-place="' + iid + '"]');
      var il1 = document.querySelector('[data-edit-issue-level="' + iid + '"]');
      var in1 = document.querySelector('[data-edit-issue-note="' + iid + '"]');
      if (it1) iPatch.title = it1.value;
      if (ip1) iPatch.place = ip1.value;
      if (il1) iPatch.level = il1.value;
      if (in1) iPatch.note = in1.value;
      runAction(id, 'updateSiteIssue', [iid, iPatch], '已保存待整改问题修改。');
      return;
    }
    if (action === 'updateDailyReport') {
      var rid = btn.getAttribute('data-report') || '';
      var rPatch = {};
      ['date', 'weather', 'trade', 'workers', 'equipment', 'work', 'issue'].forEach(function (k) {
        var el = document.querySelector('[data-edit-report-' + k + '="' + rid + '"]');
        if (el) rPatch[k] = el.value;
      });
      runAction(id, 'updateDailyReport', [rid, rPatch], '已保存日报修改。');
      return;
    }
    if (action === 'updateMaterialUse') {
      var uid = btn.getAttribute('data-use') || '';
      var uPatch = {};
      var ud = document.querySelector('[data-edit-use-date="' + uid + '"]');
      var uq = document.querySelector('[data-edit-use-qty="' + uid + '"]');
      if (ud) uPatch.date = ud.value;
      if (uq) uPatch.qty = uq.value;
      runAction(id, 'updateMaterialUse', [uid, uPatch], '已保存材料消耗修改。');
      return;
    }
    if (action === 'updateJournal') {
      var ji = btn.getAttribute('data-index') || '';
      var jt = document.querySelector('[data-edit-journal="' + ji + '"]');
      runAction(id, 'updateJournal', [Number(ji), jt ? jt.value : ''], '已保存施工日志修改。');
      return;
    }
    if (action === 'saveContractEdit') { saveContractEdit(id); return; }
    if (action === 'revokeContract') { runAction(id, 'revokeContract', [], '已撤回合同，可修改现场确认内容后重新生成。'); return; }
  }

  /* ---------- 公共片段 ---------- */
  function topBar() {
    var nav = NAV.map(function (n) {
      return '<a class="admin-nav-item' + (S.view === n.id ? ' is-active' : '') + '" href="#/' + n.id + '" data-nav="' + n.id + '">' + esc(n.label) + '</a>';
    }).join('');
    return '<header class="admin-top"><div class="admin-top-inner">' +
      '<a class="admin-brand" href="#/dashboard"><strong>旧改云</strong><span>管理系统</span></a>' +
      '<nav class="admin-nav" aria-label="管理导航">' + nav + '</nav>' +
      '<div class="admin-user"><span class="admin-user-name" data-admin-user-name>' + esc(S.user.name || S.user.username) + '</span>' +
      '<span class="admin-role-badge" data-admin-role="' + esc(S.user.role) + '">' + esc(roleName(S.user.role)) + '</span>' +
      (localMode() ? '<span class="admin-mode-badge" data-admin-mode>纯静态演示</span>' : '') +
      '<button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-logout>退出</button></div>' +
      '</div></header>';
  }

  function pageHead(title, sub) {
    return '<div class="admin-pagehead"><h1>' + esc(title) + '</h1>' + (sub ? '<p>' + esc(sub) + '</p>' : '') + '</div>';
  }

  function eventsHtml() {
    if (!S.events.length) return '<p class="admin-empty">暂无动态。</p>';
    return '<ul class="admin-feed">' + S.events.map(function (e) {
      return '<li><time>' + esc(fmtTime(e.at)) + '</time>' +
        '<span class="admin-feed-actor">' + esc(e.actor === 'guest' ? '访客' : (e.actor || '—')) + '（' + esc(roleName(e.role)) + '）</span>' +
        '<span>' + esc(ACTION_LABEL[e.action] || e.action || '—') + '</span>' +
        '<span class="admin-feed-code">' + esc(e.code || '—') + '</span></li>';
    }).join('') + '</ul>';
  }

  function findOrder(id) {
    var hit = null;
    S.orders.forEach(function (o) { if (o.id === id) hit = o; });
    return hit;
  }

  function signMark(ok) { return ok ? '<span class="admin-sign is-ok">已签</span>' : '<span class="admin-sign">待签</span>'; }

  /* ---------- 工作台 ---------- */
  function kpi(label, value, hint, tone) {
    return '<div class="admin-kpi' + (tone ? ' ' + tone : '') + '"><span class="admin-kpi-label">' + esc(label) + '</span>' +
      '<strong class="admin-kpi-value">' + esc(value) + '</strong>' +
      (hint ? '<span class="admin-kpi-hint">' + esc(hint) + '</span>' : '') + '</div>';
  }

  function dashboardHtml() {
    var s = S.summary || {};
    var kpis = '<div class="admin-kpis">' +
      kpi('待确认预约', s.pendingAppointments || 0, '由装修业务员 / 管理员确认并安排上门', s.pendingAppointments ? 'is-warn' : '') +
      kpi('待签合同', s.pendingContracts || 0, '现场确认后生成并签署') +
      kpi('在建工地', s.inProgress || 0, '合同生效后进入施工') +
      kpi('已验收', s.accepted || 0, '竣工验收完成') +
      kpi('逾期工序', s.lateNodes || 0, '超过计划结束日', s.lateNodes ? 'is-danger' : '') +
    '</div>';

    var todos = [];
    S.orders.forEach(function (o) {
      var a = o.appointment;
      if (!o.onsiteConfirmed) {
        if (a && a.status === 'confirmed' && !a.assignee) {
          todos.push({ tag: '待安排上门', tone: 'is-pending', who: o.customer, text: '预约已确定 · ' + (a.date || '') + ' ' + (a.slot || '') + ' · 待安排上门人员', href: '#/appointments/' + o.id, link: '去安排' });
        } else if (a && a.status === 'confirmed') {
          todos.push({ tag: '待现场核查', tone: 'is-brand', who: o.customer, text: '预约已确定 · ' + (a.date || '') + ' ' + (a.slot || '') + ' · 上门：' + (a.assignee || '') + (a.assigneeRole ? '（' + roleName(a.assigneeRole) + '）' : ''), href: '#/sites/' + o.id, link: '去核查' });
        } else if (a) {
          todos.push({ tag: '预约待确认', tone: 'is-pending', who: o.customer, text: (a.date || '') + ' ' + (a.slot || '') + ' · ' + (a.address || ''), href: '#/appointments', link: '去确认' });
        }
      } else if (!o.contract) {
        todos.push({ tag: '待生成合同', tone: 'is-pending', who: o.customer, text: '现场核查已确认 · 等待装修业务员生成合同', href: '#/contracts', link: '去生成' });
      } else if (o.contract.status !== 'signed') {
        todos.push({ tag: '合同待签', tone: 'is-pending', who: o.customer, text: o.contract.code + ' · ' + (o.contract.hasA ? '甲方已签' : '甲方待签') + ' / ' + (o.contract.hasB ? '乙方已签' : '乙方待签'), href: '#/contracts', link: '去签署' });
      } else if (o.build && !o.build.acceptedAt) {
        todos.push({ tag: o.build.finishedAt ? '待竣工验收' : '在建工地', tone: 'is-brand', who: o.customer, text: (o.build.current || '') + ' · ' + o.build.pct + '%' + (o.build.late ? ' · 逾期 ' + o.build.late + ' 道工序' : ''), href: '#/sites/' + o.id, link: '看工地' });
      }
    });
    var todoHtml = todos.length
      ? '<ul class="admin-todos">' + todos.map(function (t) {
          return '<li class="admin-todo"><span class="admin-badge ' + t.tone + '">' + esc(t.tag) + '</span>' +
            '<span class="admin-todo-who">' + esc(t.who) + '</span>' +
            '<span class="admin-todo-text">' + esc(t.text) + '</span>' +
            '<a class="admin-link" href="' + t.href + '">' + esc(t.link) + ' →</a></li>';
        }).join('') + '</ul>'
      : '<p class="admin-empty">当前没有待办。</p>';

    return pageHead('工作台', '待办按流程顺序排：预约确认 → 现场核查 → 合同签订 → 施工工序 → 竣工验收') +
      kpis +
      '<div class="admin-grid-2">' +
        '<section class="admin-card" data-dashboard-todos><h3>待办事项 <span class="admin-count">' + todos.length + '</span></h3>' + todoHtml + '</section>' +
        '<section class="admin-card"><h3>最近动态</h3>' + eventsHtml() + '</section>' +
      '</div>';
  }

  /* ---------- 预约确认 ---------- */
  function appointmentAssigneeText(o) {
    var a = o.appointment;
    if (!a) return '—';
    if (a.assignee) return esc(a.assignee) + (a.assigneeRole ? ' · ' + esc(roleName(a.assigneeRole)) : '');
    if (o.onsiteConfirmed || a.status === 'confirmed') return '<span class="admin-muted">待安排</span>';
    return '—';
  }

  function appointmentStatusBadge(o) {
    var a = o.appointment;
    if (!a) return '<span class="admin-badge">未提交预约</span>';
    if (o.onsiteConfirmed) return '<span class="admin-badge is-ok">已上门核查</span>';
    if (a.status === 'confirmed') return '<span class="admin-badge is-brand">已确定预约 · 待现场核查</span>';
    return '<span class="admin-badge is-pending">待确认</span>';
  }

  function houseTypeName(v) { return HOUSE_TYPE_LABEL[v] || v || '—'; }
  function residentsName(v) { return RESIDENTS_LABEL[v] || v || '—'; }
  function deadlineName(v) { return DEADLINE_LABEL[v] || v || '—'; }

  function appointmentsHtml() {
    var rows = S.orders.map(function (o) {
      var a = o.appointment;
      var ops;
      if (!a) {
        ops = '<span class="admin-muted">—</span>';
      } else if (o.onsiteConfirmed) {
        ops = '<a class="admin-link" href="#/appointments/' + o.id + '">查看详情</a> <a class="admin-link" href="#/sites/' + o.id + '">查看工地</a>';
      } else if (a.status === 'confirmed') {
        ops = '<a class="admin-btn admin-btn-primary admin-btn-sm" href="#/appointments/' + o.id + '">' + (a.assignee ? '查看 · 改派' : '安排上门') + '</a> <a class="admin-link" href="#/sites/' + o.id + '">查看工地</a>';
      } else {
        ops = '<a class="admin-btn admin-btn-primary admin-btn-sm" href="#/appointments/' + o.id + '">查看 · 确定预约</a>';
      }
      var hint = a && !o.onsiteConfirmed && a.status === 'confirmed' && !a.assignee ? ' <span class="admin-muted">待安排上门人员</span>' : '';
      return '<tr data-appt-row="' + o.id + '" data-appt-status="' + esc(!a ? 'none' : (o.onsiteConfirmed ? 'onsite' : a.status)) + '">' +
        '<td>' + esc(o.customer) + '</td>' +
        '<td class="admin-mono">' + esc(a ? (a.code || '—') : '—') + '</td>' +
        '<td>' + esc(a ? ((a.date || '—') + ' ' + (a.slot || '')) : '—') + '</td>' +
        '<td>' + esc(a ? (a.address || '—') : '—') + '</td>' +
        '<td>' + esc(a ? (a.contact || '—') : '—') + '</td>' +
        '<td data-appt-assignee-cell>' + appointmentAssigneeText(o) + '</td>' +
        '<td>' + appointmentStatusBadge(o) + hint + '</td>' +
        '<td class="admin-ops">' + ops + '</td>' +
        '</tr>';
    }).join('');
    return pageHead('预约确认', '客户提交预约后由装修业务员或管理员「确定预约」并安排上门人员；工程管家上门核查后，再来本系统确认现场核查。') +
      '<section class="admin-card admin-table-wrap"><table class="admin-table" data-appt-table><thead><tr><th>客户</th><th>预约编号</th><th>预约时间</th><th>地址</th><th>联系人</th><th>上门人员</th><th>状态</th><th>操作</th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="8" class="admin-empty">暂无订单。</td></tr>') +
      '</tbody></table></section>';
  }

  // v1.8：预约详情（#/appointments/<订单id>）——完整预约信息 + 确定预约 / 安排 / 改派上门人员。
  function appointmentDetailHtml() {
    var back = '<p class="admin-backline"><a class="admin-link" href="#/appointments">← 返回预约确认</a></p>';
    if (S.detailError) {
      return back + '<section class="admin-card"><p class="admin-notice is-error">' + esc(S.detailError) + '</p></section>';
    }
    if (!S.detail || S.detail.id !== S.detailId) return back + '<p class="admin-empty">正在加载预约详情…</p>';
    var st = S.detail.state || {};
    var id = S.detail.id;
    var o = findOrder(id) || {};
    var a = st.appointment;
    var customer = o.customer || '访客';
    if (!a) {
      return back + '<div class="admin-detail-head"><div><h1>预约详情</h1><p>客户「' + esc(customer) + '」还没有提交预约。</p></div></div>' +
        '<section class="admin-card" data-appt-card="empty"><p class="admin-notice">客户提交预约后，这里会显示完整预约信息，并可确定预约、安排上门人员。</p></section>';
    }
    var onsite = st.onsiteConfirmed === true;
    var badge = onsite ? '<span class="admin-badge is-ok" data-appt-detail-status="onsite">已上门核查</span>'
      : a.status === 'confirmed' ? '<span class="admin-badge is-brand" data-appt-detail-status="confirmed">已确定预约 · 待现场核查</span>'
      : '<span class="admin-badge is-pending" data-appt-detail-status="pending">待确认</span>';

    var info = '<dl class="admin-kv">' +
      '<dt>预约编号</dt><dd class="admin-mono">' + esc(a.code || '—') + '</dd>' +
      '<dt>上门时间</dt><dd data-appt-detail-time>' + esc((a.date || '—') + ' ' + (a.slot || '')) + '</dd>' +
      '<dt>上门人员</dt><dd data-appt-detail-assignee>' + appointmentAssigneeText({ appointment: a, onsiteConfirmed: onsite }) + '</dd>' +
      '<dt>提交时间</dt><dd>' + esc(fmtTime(a.createdAt)) + '</dd>' +
      '<dt>确定预约</dt><dd>' + (a.status === 'confirmed' ? esc(a.confirmedBy || '—') + ' · ' + esc(fmtTime(a.confirmedAt)) : '<span class="admin-muted">待确认</span>') + '</dd>' +
      '<dt>安排上门</dt><dd>' + (a.assignee ? esc(a.assignedBy || '—') + ' · ' + esc(fmtTime(a.assignedAt)) : '<span class="admin-muted">未安排</span>') + '</dd>' +
      '</dl>';

    var areaText = a.area === null || a.area === undefined || a.area === '' ? '<span class="admin-muted">未填</span>' : esc(a.area) + ' 平方米';
    var prepIds = (st.apptPrep || []).filter(function (x) { return !!PREP_LABEL[x]; });
    var prepHtml = prepIds.length
      ? '<ul class="admin-prep-list">' + prepIds.map(function (x) { return '<li>' + esc(PREP_LABEL[x]) + '</li>'; }).join('') + '</ul>'
      : '<span class="admin-muted">未勾选</span>';
    var contact = '<dl class="admin-kv">' +
      '<dt>联系人</dt><dd>' + esc(a.contact || '—') + '</dd>' +
      '<dt>手机号</dt><dd>' + (a.phone ? esc(a.phone) : '<span class="admin-muted">未填</span>') + '</dd>' +
      '<dt>上门地址</dt><dd>' + esc(a.address || '—') + '</dd>' +
      '<dt>备注</dt><dd>' + (a.note ? esc(a.note) : '<span class="admin-muted">无</span>') + '</dd>' +
      '<dt>房屋类型</dt><dd>' + esc(houseTypeName(a.houseType)) + '</dd>' +
      '<dt>房屋面积</dt><dd>' + areaText + '</dd>' +
      '<dt>居住状态</dt><dd>' + esc(residentsName(a.residents)) + '</dd>' +
      '<dt>木地板</dt><dd>' + (a.keepFloor ? '要保留（现场按原样保护）' : '未要求保留') + '</dd>' +
      '<dt>期望完工</dt><dd>' + esc(deadlineName(a.deadline)) + '</dd>' +
      '</dl>' +
      '<h4 class="admin-subhead">客户勾选的上门前准备</h4>' + prepHtml;

    var dispatch;
    if (onsite) {
      dispatch = '<p class="admin-okline"><span class="admin-badge is-ok">已上门核查</span> 现场核查已确认，预约信息只读。</p>';
    } else if (!can('confirmAppointment')) {
      dispatch = '<p class="admin-muted">' + esc(why('confirmAppointment')) + '。现场核查请到 <a class="admin-link" href="#/sites/' + id + '">工地详情</a> 操作。</p>';
    } else {
      var hasCurrent = false;
      var opts = S.staff.map(function (stf) {
        var sel = a.assignee === stf.name && a.assigneeRole === stf.role;
        if (sel) hasCurrent = true;
        return '<option value="' + esc(stf.role + '|' + stf.name) + '"' + (sel ? ' selected' : '') + '>' + esc(stf.name + ' · ' + roleName(stf.role)) + '</option>';
      }).join('');
      if (a.assignee && !hasCurrent) {
        opts = '<option value="' + esc((a.assigneeRole || 'manager') + '|' + a.assignee) + '" selected>' + esc(a.assignee + (a.assigneeRole ? ' · ' + roleName(a.assigneeRole) : '')) + '</option>' + opts;
      }
      var noStaff = !S.staff.length;
      var label = a.status !== 'confirmed' ? '确定预约并安排上门' : (a.assignee ? '改派上门人员' : '安排上门人员');
      var disAttr = (S.busy || noStaff) ? ' disabled' : '';
      var title = noStaff ? ' title="暂无可派工人员（需员工账号里的工程管家或装修业务员）"' : '';
      dispatch = (S.staffError ? '<p class="admin-notice is-error">' + esc(S.staffError) + '</p>' : '') +
        '<div class="admin-form-row admin-appt-dispatch">' +
          '<label class="admin-field admin-field-inline" for="admin-appt-assignee">上门人员（工程管家 / 装修业务员）' +
            '<select class="admin-input" id="admin-appt-assignee" data-appt-assignee' + disAttr + title + '>' + (opts || '<option value="">暂无可派工人员</option>') + '</select>' +
          '</label>' +
          '<button type="button" class="admin-btn admin-btn-primary" data-action="confirmAppointment" data-id="' + id + '"' + disAttr + title + '>' + label + '</button>' +
        '</div>' +
        '<p class="admin-muted">' + (a.status !== 'confirmed'
          ? '确定预约后状态变为「已确定预约 · 待现场核查」，由选中的上门人员上门；现场核查确认仍由工程管家在系统登记。'
          : '现场核查确认前可以改派上门人员；现场核查确认仍由工程管家在系统登记。') + '</p>';
    }

    var apptNext = (a.status === 'confirmed' && !onsite)
      ? '<p class="admin-next-line" data-appt-next>下一步：由安排的上门人员上门做现场核查，工程管家在 <a class="admin-link" href="#/sites/' + id + '">工地进度 · 现场核查</a> 录入核查结论并出具核查单。</p>'
      : '';
    return back +
      '<div class="admin-detail-head"><div><h1>预约详情 <span class="admin-detail-code">' + esc(a.code || '') + '</span></h1>' +
      '<p>客户：' + esc(customer) + ' · 流程阶段：' + esc(STEP_LABEL[st.step] || st.step || '—') + '</p></div>' + badge + '</div>' +
      '<div class="admin-detail-grid">' +
        '<section class="admin-card" data-appt-card="info"><h3>预约信息</h3>' + info + '</section>' +
        '<section class="admin-card" data-appt-card="contact"><h3>联系与地址</h3>' + contact + '</section>' +
      '</div>' +
      '<section class="admin-card" data-appt-card="dispatch"><h3>预约处理</h3>' + dispatch + apptNext + '</section>';
  }

  /* ---------- 合同签订 ---------- */
  function contractSignCell(o) {
    if (!o.contract) return '—';
    return '甲方 ' + signMark(o.contract.hasA) + '　乙方 ' + signMark(o.contract.hasB);
  }

  function contractOps(o) {
    var c = o.contract;
    if (!o.onsiteConfirmed) return '<span class="admin-muted">未到签约环节 · 待现场核查确认</span>';
    if (!c) {
      return '<button type="button" class="admin-btn admin-btn-primary admin-btn-sm" data-action="createContract" data-id="' + o.id + '"' + dis('createContract') + '>生成合同</button>';
    }
    if (c.status === 'signed') return '<a class="admin-link" href="#/sites/' + o.id + '">查看合同</a>';
    var parts = [];
    if (!c.hasB) parts.push('<button type="button" class="admin-btn admin-btn-primary admin-btn-sm" data-action="signContract" data-id="' + o.id + '"' + dis('signContract') + '>乙方签字</button>');
    if (!c.hasA) parts.push('<span class="admin-muted">甲方待客户在客户系统签字</span>');
    parts.push('<a class="admin-link" href="#/sites/' + o.id + '">查看</a>');
    return parts.join(' ');
  }

  function contractsHtml() {
    var rows = S.orders.map(function (o) {
      var c = o.contract;
      var badge = '—';
      if (!o.onsiteConfirmed) badge = '—';
      else if (!c) badge = '<span class="admin-badge is-pending">待生成</span>';
      else if (c.status === 'signed') badge = '<span class="admin-badge is-ok">已生效</span>';
      else badge = '<span class="admin-badge is-pending">待签署</span>';
      return '<tr data-contract-row="' + o.id + '" data-contract-status="' + esc(!o.onsiteConfirmed ? 'blocked' : (c ? c.status : 'none')) + '">' +
        '<td>' + esc(o.customer) + '</td>' +
        '<td class="admin-mono">' + esc(c ? c.code : '—') + '</td>' +
        '<td class="admin-num">' + (c ? fmtMoney(c.amount) : '—') + '</td>' +
        '<td>' + (c ? esc(c.days + ' 天') : '—') + '</td>' +
        '<td>' + contractSignCell(o) + '</td>' +
        '<td>' + badge + '</td>' +
        '<td class="admin-ops">' + contractOps(o) + '</td>' +
        '</tr>';
    }).join('');
    return pageHead('合同签订', '现场核查确认后由装修业务员生成合同；客户在客户系统签甲方，装修业务员在本系统签乙方，两方签完合同生效。') +
      '<section class="admin-card admin-table-wrap"><table class="admin-table" data-contract-table><thead><tr><th>客户</th><th>合同号</th><th>金额</th><th>工期</th><th>签署</th><th>状态</th><th>操作</th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="7" class="admin-empty">暂无订单。</td></tr>') +
      '</tbody></table></section>';
  }

  /* ---------- 工地进度（列表） ---------- */
  function sitesHtml() {
    var rows = S.orders.map(function (o) {
      var b = o.build;
      var cur = '—';
      var prog = '—';
      var late = '—';
      var st;
      if (!b) {
        st = o.onsiteConfirmed ? '<span class="admin-badge">待签合同后进场</span>' : '<span class="admin-badge">未启动</span>';
      } else {
        cur = b.current || '—';
        prog = '<div class="admin-bar" aria-hidden="true"><i style="width:' + Math.max(0, Math.min(100, b.pct || 0)) + '%"></i></div><span class="admin-pct">' + (b.pct || 0) + '%</span>';
        late = b.late ? '<span class="admin-badge is-danger">' + b.late + ' 道逾期</span>' : '<span class="admin-muted">无</span>';
        if (b.acceptedAt) st = '<span class="admin-badge is-ok">已验收</span>';
        else if (b.finishedAt) st = '<span class="admin-badge is-brand">已完工 · 待验收</span>';
        else st = '<span class="admin-badge is-brand">施工中</span>';
      }
      return '<tr data-site-row="' + o.id + '">' +
        '<td>' + esc(o.customer) + '</td>' +
        '<td class="admin-mono">' + esc(b ? b.code : '—') + '</td>' +
        '<td>' + esc(cur) + '</td>' +
        '<td>' + prog + '</td>' +
        '<td>' + late + '</td>' +
        '<td>' + st + '</td>' +
        '<td class="admin-ops"><a class="admin-link" href="#/sites/' + o.id + '" data-open-site="' + o.id + '">查看</a></td>' +
        '</tr>';
    }).join('');
    return pageHead('工地进度', '12 道标准工序：开工交底 → 成品保护 → 主体拆改 → 水电改造 → 防水工程 → 泥瓦铺贴 → 木工工程 → 墙面施工 → 定制安装 → 主材安装 → 开荒保洁 → 竣工验收。') +
      '<section class="admin-card admin-table-wrap"><table class="admin-table" data-site-table><thead><tr><th>客户</th><th>施工单号</th><th>当前工序</th><th>进度</th><th>逾期</th><th>状态</th><th>操作</th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="7" class="admin-empty">暂无订单。</td></tr>') +
      '</tbody></table></section>';
  }

  /* ---------- 材料与成本 ---------- */
  function materialsHtml() {
    var rows = S.orders.map(function (o) {
      var cost = o.cost;
      var b = o.build;
      if (!b || !cost) {
        return '<tr data-material-row="' + o.id + '"><td>' + esc(o.customer) + '</td><td colspan="7" class="admin-muted">未生成施工单（现场核查确认后才有成本数据）</td></tr>';
      }
      return '<tr data-material-row="' + o.id + '">' +
        '<td>' + esc(o.customer) + '</td>' +
        '<td class="admin-num">' + fmtMoney(cost.budget) + '</td>' +
        '<td class="admin-num">' + fmtMoney(cost.laborCost) + '</td>' +
        '<td class="admin-num">' + fmtMoney(cost.materialCost) + '</td>' +
        '<td class="admin-num">' + fmtMoney(cost.equipmentCost) + '</td>' +
        '<td class="admin-num"><strong>' + fmtMoney(cost.totalCost) + '</strong></td>' +
        '<td class="admin-num">' + (b.purchaseAccepted || 0) + ' / ' + (b.purchaseTotal || 0) + '</td>' +
        '<td class="admin-ops"><a class="admin-link" href="#/sites/' + o.id + '">查看</a></td>' +
        '</tr>';
    }).join('');
    return pageHead('材料与成本', '预算 = 下单金额；人工 / 材料 / 设备成本按工程管家在施工页填写的单价与用量实时汇总。') +
      '<section class="admin-card admin-table-wrap"><table class="admin-table" data-material-table><thead><tr><th>客户</th><th class="admin-num">预算</th><th class="admin-num">人工</th><th class="admin-num">材料</th><th class="admin-num">设备</th><th class="admin-num">已发生成本</th><th class="admin-num">采购进场</th><th>操作</th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="8" class="admin-empty">暂无订单。</td></tr>') +
      '</tbody></table></section>';
  }

  /* ---------- 账号与角色 ---------- */
  function matrixHtml() {
    var head = '<tr><th>环节 / 动作</th><th>访客（客户）</th><th>装修业务员</th><th>工程管家</th><th>管理员</th></tr>';
    var body = MATRIX.map(function (r) {
      var cells = [1, 2, 3, 4].map(function (i) {
        return '<td class="' + (r[i] === '✓' ? 'is-yes' : 'is-no') + '">' + esc(r[i]) + '</td>';
      }).join('');
      return '<tr><td>' + esc(r[0]) + '</td>' + cells + '</tr>';
    }).join('');
    return '<section class="admin-card admin-table-wrap"><h3>角色权限矩阵</h3>' +
      '<table class="admin-table admin-matrix" data-role-matrix><thead>' + head + '</thead><tbody>' + body + '</tbody></table>' +
      '<p class="admin-muted">v1.10：管理员可代行装修业务员 / 工程管家的全部业务动作（另管账号），但客户动作（配色 / 暂估 / 下单 / 预约 / 合同甲方签字）仍只由客户系统访客完成；服务端 /api/actions 按登录角色复核（roles.js：管理员对员工动作放行，客户动作不放行）。访客在客户系统免登录下单、预约与签合同甲方，动作走 /api/guest/sync，按「客户」角色复核。</p></section>';
  }

  function accountsHtml() {
    var h = '';
    if (S.user.role === 'admin') {
      if (S.accountsError) {
        h = '<section class="admin-card"><p class="admin-notice is-error">' + esc(S.accountsError) + '</p></section>';
      } else if (!S.accounts) {
        h = '<section class="admin-card"><p class="admin-empty">正在加载账号…</p></section>';
      } else {
        var rows = S.accounts.map(function (a) {
          return '<tr data-account-row="' + esc(a.username) + '"><td class="admin-mono">' + esc(a.username) + '</td><td>' + esc(a.name) + '</td><td><span class="admin-badge ' + (a.role === 'admin' ? 'is-brand' : 'is-ok') + '">' + esc(roleName(a.role)) + '</span></td><td>' + esc(fmtTime(a.created_at)) + '</td></tr>';
        }).join('');
        h = '<section class="admin-card admin-table-wrap"><h3>账号列表 <span class="admin-count">' + S.accounts.length + '</span></h3>' +
          '<table class="admin-table" data-account-table><thead><tr><th>账号</th><th>姓名</th><th>角色</th><th>创建时间</th></tr></thead><tbody>' + rows + '</tbody></table></section>';
      }
    } else {
      h = '<section class="admin-card"><p class="admin-notice">仅管理员可查看全部账号。当前登录：' + esc(roleName(S.user.role)) + ' · ' + esc(S.user.name || S.user.username) + '。</p></section>';
    }
    return pageHead('账号与角色', '管理系统只保留独立员工账号（装修业务员 / 工程管家 / 管理员）；客户系统是免登录的共用访客，不占账号。') + h + matrixHtml();
  }

  /* ---------- 工地详情（现场核查 / 合同 / 12 工序 / 采购 / 竣工验收） ---------- */
  function nodePct(n) {
    if (n.status === 'done') return 100;
    if (n.status !== 'doing') return 0;
    var meta = catalogNode(n.id) || {};
    var items = meta.items || [];
    var doneMap = {};
    (n.doneItems || []).forEach(function (x) { doneMap[x] = true; });
    var d = 0;
    items.forEach(function (it) { if (doneMap[it.id]) d += 1; });
    var itemsPct = items.length ? Math.round(d / items.length * 100) : 0;
    return Math.max(0, Math.min(99, Math.max(Math.round(Number(n.progress) || 0), itemsPct)));
  }

  // 与 calc.js 的 vnode.ready 同口径：上一道工序完成 + 客户已验收 + 本工序的采购项全部验收入场。
  function nodeBlockReason(st, idx) {
    var nodes = st.build.nodes;
    var n = nodes[idx];
    if (idx > 0 && nodes[idx - 1].status !== 'done') return '等「' + nodes[idx - 1].name + '」完成';
    // v1.11：上一道工序完成了但客户还没确认验收 → 下一道工序仍不能开工
    if (idx > 0 && !(Number(nodes[idx - 1].acceptAt) > 0)) return '等客户确认「' + nodes[idx - 1].name + '」验收';
    var waiting = (st.build.purchase || []).filter(function (p) { return p.nodeId === n.id && p.status !== 'accepted'; });
    if (waiting.length) return '等 ' + waiting.map(function (p) { return p.material || p.id; }).join('、') + ' 进场';
    return '';
  }

  /* ---------- v1.9：现场核查单（出具 → 双方确认 → 更新报价） ---------- */
  function onsiteCheckStats(st) {
    var rows = (window.B18 && window.B18.catalog && window.B18.catalog.ONSITE_CHECKS) || [];
    var official = !st.templateId || st.templateId === 'official';
    var list = rows.filter(function (c) { return official || !c.officialOnly; });
    var done = 0;
    var missing = [];
    list.forEach(function (c) {
      var v = st.onsiteChecks && st.onsiteChecks[c.id];
      if (v && v.status) done += 1; else missing.push(c.name);
    });
    return { done: done, total: list.length, missing: missing };
  }

  // ---------- v1.10：管理端现场核查录入区（只在未出具、未确认时渲染；出具后锁定，撤回重出后可改） ----------
  function catList(name) {
    var c = window.B18 && window.B18.catalog ? window.B18.catalog : null;
    return (c && c[name]) || [];
  }

  // v1.11：点选预设输入框（assets/js/pick.js）；admin.html 在 admin.js 之前加载 pick.js。
  function pfield(o) { return window.B18.pick.field(o); }

  function ymdToday() {
    var d = new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function onsiteEditorHtml(st, id) {
    var info = st.onsiteInfo || {};
    var official = !st.templateId || st.templateId === 'official';
    var rows = catList('ONSITE_CHECKS').filter(function (c) { return official || !c.officialOnly; });
    var statusOpts = catList('ONSITE_CHECK_STATUS').filter(function (x) { return x[0] !== ''; });
    var weatherOpts = catList('ONSITE_WEATHER');
    var units = catList('UNITS');
    var levels = catList('ISSUE_LEVELS');
    var checks = st.onsiteChecks || {};
    var done = 0;
    rows.forEach(function (c) { if (checks[c.id] && checks[c.id].status) done += 1; });
    var h = '<div class="onsite-edit" data-onsite-editor>';

    // 1) 现场信息
    var weatherSel = weatherOpts.map(function (w) {
      return '<option value="' + esc(w[0]) + '"' + ((info.weather || '') === w[0] ? ' selected' : '') + '>' + esc(w[1]) + '</option>';
    }).join('');
    h += '<div class="admin-subhead">现场信息</div>' +
      '<div class="admin-form-row">' +
        '<label class="admin-field admin-field-inline"><span>核查日期</span><input class="admin-input" type="date" data-onsite-info="date" value="' + esc(info.date || '') + '"></label>' +
        '<label class="admin-field admin-field-inline"><span>天气</span><select class="admin-input" data-onsite-info="weather">' + weatherSel + '</select></label>' +
        '<label class="admin-field admin-field-inline admin-grow"><span>在场人员</span>' + pfield({ className: 'admin-input', value: info.people || '', maxlength: 40, placeholder: '例：张工、业主（可点选）', presets: 'onsitePeople', attrs: 'data-onsite-info="people" aria-label="在场人员"' }) + '</label>' +
        '<label class="admin-field admin-field-inline"><span>可施工日期</span><input class="admin-input" type="date" data-onsite-info="startDate" value="' + esc(info.startDate || '') + '"></label>' +
      '</div>';

    // 2) 核查表：本模板每一行三态（正常 / 需处理 / 不涉及）+ 备注。change 即保存（setOnsiteCheck）。
    h += '<div class="admin-subhead">核查表 <span class="admin-count" data-onsite-check-count>已记录 ' + done + ' / ' + rows.length + '</span></div>' +
      '<div class="admin-checks">' + rows.map(function (c) {
        var v = checks[c.id] || {};
        var radios = statusOpts.map(function (o) {
          return '<label class="admin-radio"><input type="radio" name="onsite-check-' + esc(c.id) + '" value="' + esc(o[0]) + '" data-onsite-check="' + esc(c.id) + '"' + (v.status === o[0] ? ' checked' : '') + '><span>' + esc(o[1]) + '</span></label>';
        }).join('');
        return '<div class="admin-check-row" data-onsite-check-row="' + esc(c.id) + '">' +
          '<div class="admin-check-name"><strong>' + esc(c.name) + '</strong>' + (c.sub ? '<small>' + esc(c.sub) + '</small>' : '') + '</div>' +
          '<div class="admin-check-opts">' + radios + '</div>' +
          pfield({ className: 'admin-input admin-check-note', value: v.note || '', maxlength: 80, placeholder: '备注（选填，点选或手写，≤80 字）', presets: 'checkNote', attrs: 'data-onsite-check-note="' + esc(c.id) + '" aria-label="' + esc(c.name) + ' 备注"' }) +
        '</div>';
      }).join('') + '</div>';

    // 3) 现场实测
    var measures = st.onsiteMeasures || [];
    h += '<div class="admin-subhead">现场实测 <span class="admin-count" data-onsite-measure-count>' + measures.length + ' / 12</span></div>' +
      (measures.length
        ? '<ul class="admin-mini-list" data-onsite-measure-list>' + measures.map(function (m) {
            var mUnits = units.map(function (u) { return '<option value="' + esc(u) + '"' + (u === m.unit ? ' selected' : '') + '>' + esc(u) + '</option>'; }).join('');
            return '<li data-onsite-measure="' + esc(m.id) + '"><span><strong>' + esc(m.name) + '</strong> ' + esc(m.qty) + ' ' + esc(m.unit) + (m.note ? ' · ' + esc(m.note) : '') + '</span>' +
              '<span class="admin-mini-ops">' +
                '<details class="admin-row-edit"><summary>修改</summary><div class="admin-form-row">' +
                  pfield({ className: 'admin-input', value: m.name, maxlength: 20, placeholder: '实测项目', presets: 'measureName', attrs: 'data-edit-measure-name="' + esc(m.id) + '" aria-label="实测项目"' }) +
                  '<input class="admin-input admin-edit-num" type="number" step="0.01" min="0" value="' + esc(m.qty) + '" data-edit-measure-qty="' + esc(m.id) + '" aria-label="实测数量">' +
                  '<select class="admin-input admin-edit-unit" data-edit-measure-unit="' + esc(m.id) + '" aria-label="实测单位">' + mUnits + '</select>' +
                  pfield({ className: 'admin-input', value: m.note || '', maxlength: 60, placeholder: '备注', presets: 'measureNote', attrs: 'data-edit-measure-note="' + esc(m.id) + '" aria-label="实测备注"' }) +
                  '<button type="button" class="admin-btn admin-btn-primary admin-btn-sm" data-action="updateSiteMeasure" data-id="' + id + '" data-measure="' + esc(m.id) + '"' + dis('updateSiteMeasure') + '>保存</button>' +
                '</div></details>' +
                '<button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-action="removeSiteMeasure" data-id="' + id + '" data-measure="' + esc(m.id) + '">删除</button>' +
              '</span></li>';
          }).join('') + '</ul>'
        : '<p class="admin-muted">还没有实测记录（选填，最多 12 条）。</p>') +
      '<div class="admin-form-row">' +
        '<label class="admin-field admin-field-inline"><span>实测项目</span>' + pfield({ id: 'admin-measure-name', className: 'admin-input', maxlength: 20, placeholder: '例：墙面粉化面积（可点选）', presets: 'measureName', attrs: 'aria-label="实测项目"' }) + '</label>' +
        '<label class="admin-field admin-field-inline"><span>数量</span><input class="admin-input" id="admin-measure-qty" type="number" step="0.01" min="0" placeholder="0"></label>' +
        '<label class="admin-field admin-field-inline"><span>单位</span><select class="admin-input" id="admin-measure-unit">' + units.map(function (u) { return '<option value="' + esc(u) + '">' + esc(u) + '</option>'; }).join('') + '</select></label>' +
        '<label class="admin-field admin-field-inline admin-grow"><span>备注</span>' + pfield({ id: 'admin-measure-note', className: 'admin-input', maxlength: 60, placeholder: '选填（可点选）', presets: 'measureNote', attrs: 'aria-label="实测备注"' }) + '</label>' +
        '<button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-action="addSiteMeasure" data-id="' + id + '">＋ 添加实测</button>' +
      '</div>';

    // 4) 待整改
    var issues = st.onsiteIssues || [];
    var levelLabel = {};
    levels.forEach(function (l) { levelLabel[l[0]] = l[1]; });
    h += '<div class="admin-subhead">待整改问题 <span class="admin-count" data-onsite-issue-count>' + issues.length + ' / 10</span></div>' +
      (issues.length
        ? '<ul class="admin-mini-list" data-onsite-issue-list>' + issues.map(function (it) {
            var fixed = it.status === 'fixed';
            var iLevels = levels.map(function (l) { return '<option value="' + esc(l[0]) + '"' + (l[0] === it.level ? ' selected' : '') + '>' + esc(l[1]) + '</option>'; }).join('');
            return '<li data-onsite-issue="' + esc(it.id) + '" data-onsite-issue-state="' + (fixed ? 'fixed' : 'open') + '"><span><strong>' + esc(it.title) + '</strong> · ' + esc(levelLabel[it.level] || it.level || '一般') + (it.place ? ' · ' + esc(it.place) : '') + (it.note ? ' · ' + esc(it.note) : '') + ' · <em>' + (fixed ? '已整改' : '待整改') + '</em></span>' +
              '<span class="admin-mini-ops">' +
                '<details class="admin-row-edit"><summary>修改</summary><div class="admin-form-row">' +
                  pfield({ className: 'admin-input', value: it.title, maxlength: 40, placeholder: '问题描述', presets: 'issueTitle', attrs: 'data-edit-issue-title="' + esc(it.id) + '" aria-label="问题描述"' }) +
                  pfield({ className: 'admin-input', value: it.place || '', maxlength: 30, placeholder: '位置', presets: 'issuePlace', attrs: 'data-edit-issue-place="' + esc(it.id) + '" aria-label="位置"' }) +
                  '<select class="admin-input admin-edit-unit" data-edit-issue-level="' + esc(it.id) + '" aria-label="问题级别">' + iLevels + '</select>' +
                  pfield({ className: 'admin-input', value: it.note || '', maxlength: 120, placeholder: '备注', presets: 'issueNote', attrs: 'data-edit-issue-note="' + esc(it.id) + '" aria-label="备注"' }) +
                  '<button type="button" class="admin-btn admin-btn-primary admin-btn-sm" data-action="updateSiteIssue" data-id="' + id + '" data-issue="' + esc(it.id) + '"' + dis('updateSiteIssue') + '>保存</button>' +
                '</div></details>' +
                '<button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-action="setSiteIssueStatus" data-id="' + id + '" data-issue="' + esc(it.id) + '" data-status="' + (fixed ? 'open' : 'fixed') + '">' + (fixed ? '重新打开' : '标为已整改') + '</button>' +
                '<button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-action="removeSiteIssue" data-id="' + id + '" data-issue="' + esc(it.id) + '">删除</button>' +
              '</span></li>';
          }).join('') + '</ul>'
        : '<p class="admin-muted">还没有待整改问题（选填，最多 10 条）。</p>') +
      '<div class="admin-form-row">' +
        '<label class="admin-field admin-field-inline admin-grow"><span>问题描述</span>' + pfield({ id: 'admin-issue-title', className: 'admin-input', maxlength: 40, placeholder: '例：卫生间门口墙皮起鼓（可点选）', presets: 'issueTitle', attrs: 'aria-label="问题描述"' }) + '</label>' +
        '<label class="admin-field admin-field-inline"><span>位置</span>' + pfield({ id: 'admin-issue-place', className: 'admin-input', maxlength: 30, placeholder: '选填（可点选）', presets: 'issuePlace', attrs: 'aria-label="位置"' }) + '</label>' +
        '<label class="admin-field admin-field-inline"><span>级别</span><select class="admin-input" id="admin-issue-level">' + levels.map(function (l) { return '<option value="' + esc(l[0]) + '">' + esc(l[1]) + '</option>'; }).join('') + '</select></label>' +
        '<label class="admin-field admin-field-inline admin-grow"><span>备注</span>' + pfield({ id: 'admin-issue-note', className: 'admin-input', maxlength: 120, placeholder: '选填（可点选）', presets: 'issueNote', attrs: 'aria-label="备注"' }) + '</label>' +
        '<button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-action="addSiteIssue" data-id="' + id + '">＋ 添加待整改</button>' +
      '</div>';

    // 5) 官方样例：修补面积 / 单价（只算预览，出具后进核查单；双方确认后才改报价）
    if (official) {
      var rep0 = (st.officialEdits && st.officialEdits.repair) || {};
      var rq = rep0.qty != null && isFinite(Number(rep0.qty)) && Number(rep0.qty) > 0 ? Number(rep0.qty) : 3;
      var rp = rep0.price != null && isFinite(Number(rep0.price)) && Number(rep0.price) > 0 ? Number(rep0.price) : 40;
      h += '<div class="admin-subhead">报价调整（官方样例）</div>' +
        '<div class="admin-form-row">' +
          '<label class="admin-field admin-field-inline"><span>修补面积（㎡）</span><input class="admin-input" id="admin-repair-qty" type="number" step="0.01" min="0" value="' + esc(rq) + '"></label>' +
          '<label class="admin-field admin-field-inline"><span>修补单价（元）</span><input class="admin-input" id="admin-repair-price" type="number" step="0.01" min="0" value="' + esc(rp) + '"></label>' +
          '<span class="admin-repair-preview" id="admin-repair-preview" data-repair-preview>¥' + esc(String(rq)) + ' × ' + esc(String(rp)) + ' = ' + fmtMoney(Math.round(rq * rp * 100) / 100) + '（出具后进核查单，双方确认才改价）</span>' +
        '</div>';
    }
    h += '<div class="admin-form-row">' +
      '<label class="admin-field admin-field-inline admin-grow"><span>核查单备注（选填，≤200 字）</span>' + pfield({ id: 'admin-onsite-note', className: 'admin-input', maxlength: 200, value: st.onsiteNote || '', placeholder: '例：墙面局部返潮，已与业主说明（可点选）', presets: 'onsiteNote', attrs: 'aria-label="核查单备注"' }) + '</label>' +
      '</div>';
    h += '<p class="admin-muted">以上内容在「出具核查单」后锁定为快照；改成「需处理」的核查项只写进核查单，不影响报价。出具后要改，先「撤回重出」。</p>';
    h += '</div>';
    return h;
  }

  function onsiteCardHtml(st, id) {
    var build = st.build || null;
    if (st.onsiteConfirmed) {
      var sign = st.onsiteSign || {};
      var doneReport = st.onsiteReport || null;
      return '<p class="admin-okline"><span class="admin-badge is-ok">已确认</span> 现场核查已确认' +
        (sign.owner ? ' · 业主签字：' + esc(sign.owner) : '') + (sign.inspector ? ' · 核查人：' + esc(sign.inspector) : '') + '</p>' +
        (doneReport ? '<p class="admin-muted">核查单 ' + esc(doneReport.code) + ' · 报价 ' + fmtMoney(doneReport.quoteBefore) + ' → ' + fmtMoney(doneReport.quoteAfter) +
          (doneReport.confirmedAt ? ' · 双方确认 ' + esc(doneReport.confirmedBy || '工程管家') + ' ' + esc(fmtTime(doneReport.confirmedAt)) : '') + '</p>' : '') +
        '<p class="admin-muted">现场核查后已生成施工单' + (build ? ' ' + esc(build.code) + ' · ' + (build.nodes || []).length + ' 道标准工序' : '') + '。</p>';
    }
    var appt = st.appointment;
    var hint;
    if (!appt) hint = '客户还没有提交预约，无法进行现场核查。';
    else if (appt.status !== 'confirmed') hint = '预约已提交但还未由装修业务员确定（' + (appt.date || '') + ' ' + (appt.slot || '') + '）。确定预约后再上门核查。';
    else hint = '预约已确定（' + (appt.date || '') + ' ' + (appt.slot || '') + (appt.assignee ? ' · 上门人员：' + appt.assignee + (appt.assigneeRole ? '（' + roleName(appt.assigneeRole) + '）' : '') : ' · 上门人员待安排') + '），请工程管家上门核查、出具核查单，双方确认后更新报价并生成施工单。';

    var report = st.onsiteReport || null;
    var sign2 = st.onsiteSign || {};
    var stats = onsiteCheckStats(st);
    var html = '<p class="admin-muted">' + esc(hint) + '</p>';
    if (!report) {
      // v1.10：未出具前在管理端直接录入（现场信息 / 核查表结论 + 备注 / 实测 / 待整改 / 官方修补预览）
      html += onsiteEditorHtml(st, id);
      html += '<p class="admin-okline"><span class="admin-badge" data-onsite-stage="draft">未出具核查单</span> 核查结论 ' + esc(stats.done) + ' / ' + esc(stats.total) + ' 项 · 实测 ' + esc((st.onsiteMeasures || []).length) + ' 条 · 待整改 ' + esc((st.onsiteIssues || []).length) + ' 条</p>';
      if (stats.missing.length) html += '<p class="admin-muted">待记录结论：' + esc(stats.missing.slice(0, 4).join('、')) + (stats.missing.length > 4 ? ' 等' : '') + '</p>';
      var issueReason = stats.missing.length ? ('还有 ' + stats.missing.length + ' 项核查表待记录结论：' + stats.missing.slice(0, 3).join('、')) : '';
      html += '<div class="admin-form-row">' +
        '<button type="button" class="admin-btn admin-btn-primary" data-action="issueOnsiteReport" data-id="' + id + '"' + dis('issueOnsiteReport', issueReason) + '>出具核查单</button>' +
        (stats.missing.length ? '<button type="button" class="admin-btn" data-action="markOnsiteChecksOk" data-id="' + id + '"' + dis('markOnsiteChecksOk') + '>未记录项全部标为正常</button>' : '') +
      '</div>';
      if (issueReason) html += '<p class="admin-reason">' + esc(issueReason) + '</p>';
      if (!can('issueOnsiteReport')) html += '<p class="admin-muted">' + esc(why('issueOnsiteReport')) + '。</p>';
      return html;
    }
    html += '<p class="admin-okline"><span class="admin-badge is-brand" data-onsite-stage="issued">已出具 · 待双方确认</span> 核查单 <span class="admin-mono" data-onsite-report-code>' + esc(report.code) + '</span></p>' +
      '<p class="admin-muted">核查结论 ' + esc(stats.done + ' / ' + stats.total) + ' 项 · 实测 ' + esc((report.measures || []).length) + ' 条 · 待整改 ' + esc((report.issues || []).length) + ' 条 · 报价 ' +
      fmtMoney(report.quoteBefore) + ' → ' + fmtMoney(report.quoteAfter) + ' · 出具人 ' + esc(report.issuedBy || '工程管家') + ' · ' + esc(fmtTime(report.issuedAt)) + '</p>';
    var signDisabled = !can('setOnsiteSign');
    html += '<div class="admin-form-row">' +
      '<label class="admin-field admin-field-inline"><span>业主 / 委托人</span><input class="admin-input" data-onsite-sign="owner" maxlength="30" value="' + esc(sign2.owner || '') + '" placeholder="' + esc((appt && appt.contact) || '姓名') + '"' + (signDisabled ? ' disabled' : '') + '></label>' +
      '<label class="admin-field admin-field-inline"><span>现场核查人</span><input class="admin-input" data-onsite-sign="inspector" maxlength="30" value="' + esc(sign2.inspector || '') + '" placeholder="' + esc(S.user && S.user.role === 'manager' ? (S.user.name || '张工') : '例如：张工') + '"' + (signDisabled ? ' disabled' : '') + '></label>' +
      '<label class="admin-field admin-field-inline"><input type="checkbox" data-onsite-sign="agreed"' + (sign2.agreed === true ? ' checked' : '') + (signDisabled ? ' disabled' : '') + '><span>已说明</span></label>' +
    '</div>';
    var reasons = [];
    if (!sign2.owner) reasons.push('待业主 / 委托人确认');
    if (!sign2.inspector) reasons.push('待现场核查人确认');
    if (sign2.agreed !== true) reasons.push('未勾选「已说明」');
    html += '<div class="admin-form-row">' +
      '<button type="button" class="admin-btn admin-btn-primary" data-action="confirmOnsite" data-id="' + id + '"' + dis('confirmOnsite', reasons.length ? ('双方确认未完成：' + reasons.join('、')) : '') + '>双方确认并更新报价</button>' +
      '<button type="button" class="admin-btn admin-btn-ghost" data-action="revokeOnsiteReport" data-id="' + id + '"' + dis('revokeOnsiteReport') + '>撤回重出</button>' +
    '</div>';
    if (reasons.length) html += '<p class="admin-reason">双方确认未完成：' + esc(reasons.join('、')) + '</p>';
    if (signDisabled) html += '<p class="admin-muted">' + esc(why('setOnsiteSign')) + '填写双方确认。</p>';
    return html;
  }

  // ---------- v1.10：⑥ 施工记录（合同生效后可写；与客户系统 build.js 同一批动作：日报 / 消耗 / 单价 / 日志） ----------
  function recordsHtml(st, id, unlocked) {
    var b = st.build || {};
    var LOCK = '合同双方签署生效后解锁';
    var ro = unlocked ? '' : ' disabled';
    function act(action) { return unlocked ? dis(action) : ' disabled title="' + esc(LOCK) + '"'; }
    var h = '<h3>⑥ 施工记录 <span class="admin-count">日报 / 消耗 / 单价 / 日志</span></h3>' +
      (unlocked ? '' : '<p class="admin-reason">' + esc(LOCK) + '；以下内容当前只读。</p>');

    // 施工日报
    var reports = b.reports || [];
    var rw = catList('REPORT_WEATHER');
    var rwLabel = {};
    rw.forEach(function (x) { rwLabel[x[0]] = x[1]; });
    h += '<div class="admin-subhead">施工日报 <span class="admin-count" data-report-count>' + reports.length + '</span></div>' +
      (reports.length
        ? '<ul class="admin-mini-list" data-report-list>' + reports.map(function (r) {
            var rwSel = rw.map(function (x) { return '<option value="' + esc(x[0]) + '"' + ((r.weather || 'other') === x[0] ? ' selected' : '') + '>' + esc(x[1]) + '</option>'; }).join('');
            var rid = esc(r.id);
            return '<li data-report="' + rid + '"><span><strong>' + esc(r.date || '') + '</strong> · ' + esc(rwLabel[r.weather] || r.weather || '') + ' · ' + esc(r.trade || '施工') + ' · ' + esc(r.workers) + ' 人' + (Number(r.equipment) ? ' · 设备 ' + esc(r.equipment) + ' 台班' : '') + ' · ' + esc(r.work || '') + (r.issue ? ' · 问题：' + esc(r.issue) : '') + '</span>' +
              '<span class="admin-mini-ops">' +
                '<details class="admin-row-edit"><summary>修改</summary><div class="admin-form-row">' +
                  '<input class="admin-input" type="date" data-edit-report-date="' + rid + '" value="' + esc(r.date || '') + '"' + ro + ' aria-label="日报日期">' +
                  '<select class="admin-input admin-edit-unit" data-edit-report-weather="' + rid + '"' + ro + ' aria-label="天气">' + rwSel + '</select>' +
                  pfield({ className: 'admin-input', value: r.trade || '', maxlength: 20, placeholder: '工种', presets: 'reportTrade', attrs: 'data-edit-report-trade="' + rid + '"' + ro + ' aria-label="工种"' }) +
                  '<input class="admin-input admin-edit-num" type="number" min="0" max="99" step="1" data-edit-report-workers="' + rid + '" value="' + esc(r.workers) + '"' + ro + ' aria-label="人数">' +
                  '<input class="admin-input admin-edit-num" type="number" min="0" max="99" step="0.1" data-edit-report-equipment="' + rid + '" value="' + esc(r.equipment) + '"' + ro + ' aria-label="设备台班">' +
                  pfield({ className: 'admin-input', value: r.work || '', maxlength: 200, placeholder: '今日完成', presets: 'reportWork', attrs: 'data-edit-report-work="' + rid + '"' + ro + ' aria-label="今日完成"' }) +
                  pfield({ className: 'admin-input', value: r.issue || '', maxlength: 120, placeholder: '问题', presets: 'reportIssue', attrs: 'data-edit-report-issue="' + rid + '"' + ro + ' aria-label="问题"' }) +
                  '<button type="button" class="admin-btn admin-btn-primary admin-btn-sm" data-action="updateDailyReport" data-id="' + id + '" data-report="' + rid + '"' + act('updateDailyReport') + '>保存</button>' +
                '</div></details>' +
                '<button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-action="removeDailyReport" data-id="' + id + '" data-report="' + rid + '"' + act('removeDailyReport') + '>删除</button>' +
              '</span></li>';
          }).join('') + '</ul>'
        : '<p class="admin-muted">还没有施工日报。</p>') +
      '<div class="admin-form-row">' +
        '<label class="admin-field admin-field-inline"><span>日期</span><input class="admin-input" type="date" id="admin-report-date" value="' + esc(ymdToday()) + '"' + ro + '></label>' +
        '<label class="admin-field admin-field-inline"><span>天气</span><select class="admin-input" id="admin-report-weather"' + ro + '>' + rw.map(function (x) { return '<option value="' + esc(x[0]) + '">' + esc(x[1]) + '</option>'; }).join('') + '</select></label>' +
        '<label class="admin-field admin-field-inline"><span>工种</span>' + pfield({ id: 'admin-report-trade', className: 'admin-input', maxlength: 20, placeholder: '例：水电（可点选）', presets: 'reportTrade', attrs: 'aria-label="工种"' + ro }) + '</label>' +
        '<label class="admin-field admin-field-inline"><span>人数</span><input class="admin-input" id="admin-report-workers" type="number" min="0" max="99" step="1" placeholder="0"' + ro + '></label>' +
        '<label class="admin-field admin-field-inline"><span>设备台班</span><input class="admin-input" id="admin-report-equipment" type="number" min="0" max="99" step="0.1" placeholder="0"' + ro + '></label>' +
        '<label class="admin-field admin-field-inline admin-grow"><span>今日完成</span>' + pfield({ id: 'admin-report-work', className: 'admin-input', maxlength: 200, placeholder: '例：完成客餐厅墙面找平（可点选）', presets: 'reportWork', attrs: 'aria-label="今日完成"' + ro }) + '</label>' +
        '<label class="admin-field admin-field-inline admin-grow"><span>问题（选填）</span>' + pfield({ id: 'admin-report-issue', className: 'admin-input', maxlength: 120, placeholder: '可点选', presets: 'reportIssue', attrs: 'aria-label="问题"' + ro }) + '</label>' +
        '<button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-action="addDailyReport" data-id="' + id + '"' + act('addDailyReport') + '>保存日报</button>' +
      '</div>';

    // 材料消耗（只能对已验收入场的采购项登记）
    var uses = b.materialUses || [];
    var purName = {};
    (b.purchase || []).forEach(function (x) { purName[x.id] = x.material || x.id; });
    var accepted = (b.purchase || []).filter(function (x) { return x.status === 'accepted'; });
    h += '<div class="admin-subhead">材料消耗 <span class="admin-count" data-use-count>' + uses.length + '</span></div>' +
      (uses.length
        ? '<ul class="admin-mini-list" data-use-list>' + uses.map(function (u) {
            var uid = esc(u.id);
            return '<li data-use="' + uid + '"><span><strong>' + esc(u.date || '') + '</strong> · ' + esc(purName[u.purchaseId] || u.purchaseId) + ' · ' + esc(u.qty) + '</span>' +
              '<span class="admin-mini-ops">' +
                '<details class="admin-row-edit"><summary>修改</summary><div class="admin-form-row">' +
                  '<input class="admin-input" type="date" data-edit-use-date="' + uid + '" value="' + esc(u.date || '') + '"' + ro + ' aria-label="消耗日期">' +
                  '<input class="admin-input admin-edit-num" type="number" step="0.01" min="0" data-edit-use-qty="' + uid + '" value="' + esc(u.qty) + '"' + ro + ' aria-label="消耗数量">' +
                  '<button type="button" class="admin-btn admin-btn-primary admin-btn-sm" data-action="updateMaterialUse" data-id="' + id + '" data-use="' + uid + '"' + act('updateMaterialUse') + '>保存</button>' +
                '</div></details>' +
                '<button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-action="removeMaterialUse" data-id="' + id + '" data-use="' + uid + '"' + act('removeMaterialUse') + '>删除</button>' +
              '</span></li>';
          }).join('') + '</ul>'
        : '<p class="admin-muted">还没有材料消耗记录。</p>') +
      '<div class="admin-form-row">' +
        '<label class="admin-field admin-field-inline"><span>采购项（已进场）</span><select class="admin-input" id="admin-use-purchase"' + ro + '>' +
          (accepted.length ? accepted.map(function (x) { return '<option value="' + esc(x.id) + '">' + esc(x.material || x.id) + '（' + esc(x.qty) + ' ' + esc(x.unit) + '）</option>'; }).join('') : '<option value="">暂无可登记消耗的已进场采购项</option>') +
        '</select></label>' +
        '<label class="admin-field admin-field-inline"><span>消耗日期</span><input class="admin-input" type="date" id="admin-use-date" value="' + esc(ymdToday()) + '"' + ro + '></label>' +
        '<label class="admin-field admin-field-inline"><span>数量</span><input class="admin-input" id="admin-use-qty" type="number" step="0.01" min="0" placeholder="0"' + ro + '></label>' +
        '<button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-action="addMaterialUse" data-id="' + id + '"' + act('addMaterialUse') + '>登记消耗</button>' +
      '</div>';

    // 人材机单价
    var rates = b.rates || {};
    var rmat = rates.material || {};
    h += '<div class="admin-subhead">人材机单价 <span class="admin-count">元</span></div>' +
      '<div class="admin-form-row">' +
        '<label class="admin-field admin-field-inline"><span>人工单价</span><input class="admin-input" id="admin-rate-labor" type="number" step="0.01" min="0" value="' + esc(rates.labor == null ? '' : rates.labor) + '"' + ro + '></label>' +
        '<label class="admin-field admin-field-inline"><span>设备单价</span><input class="admin-input" id="admin-rate-equipment" type="number" step="0.01" min="0" value="' + esc(rates.equipment == null ? '' : rates.equipment) + '"' + ro + '></label>' +
        (b.purchase || []).map(function (x) {
          return '<label class="admin-field admin-field-inline"><span>' + esc(x.material || x.id) + ' 材料单价</span><input class="admin-input" type="number" step="0.01" min="0" data-rate-purchase="' + esc(x.id) + '" value="' + esc(rmat[x.id] == null ? '' : rmat[x.id]) + '"' + ro + '></label>';
        }).join('') +
        '<button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-action="setBuildRates" data-id="' + id + '"' + act('setBuildRates') + '>保存单价</button>' +
      '</div>';

    // 施工日志
    var journal = st.journal || [];
    h += '<div class="admin-subhead">施工日志 <span class="admin-count" data-journal-count>' + journal.length + '</span></div>' +
      (journal.length
        ? '<ul class="admin-mini-list" data-journal-list>' + journal.map(function (j, ji) {
            return '<li data-journal-index="' + ji + '"><span><strong>' + esc(fmtTime(j.at)) + '</strong> · ' + esc(j.text || '') + '</span>' +
              '<span class="admin-mini-ops"><details class="admin-row-edit"><summary>修改</summary><div class="admin-form-row">' +
                pfield({ className: 'admin-input', value: j.text || '', maxlength: 200, placeholder: '日志内容', presets: 'journal', attrs: 'data-edit-journal="' + ji + '"' + ro + ' aria-label="日志内容"' }) +
                '<button type="button" class="admin-btn admin-btn-primary admin-btn-sm" data-action="updateJournal" data-id="' + id + '" data-index="' + ji + '"' + act('updateJournal') + '>保存</button>' +
              '</div></details></span></li>';
          }).join('') + '</ul>'
        : '<p class="admin-muted">还没有施工日志。</p>') +
      '<div class="admin-form-row">' +
        '<label class="admin-field admin-field-inline admin-grow"><span>日志内容（≤200 字）</span>' + pfield({ id: 'admin-journal-text', className: 'admin-input', maxlength: 200, placeholder: '例：水电开槽完成，已拍照留存（可点选）', presets: 'journal', attrs: 'aria-label="日志内容"' + ro }) + '</label>' +
        '<button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-action="addJournal" data-id="' + id + '"' + act('addJournal') + '>记录日志</button>' +
      '</div>';
    return h;
  }

  // ---------- v1.10：流程阶段（按实际状态派生，客户系统 / 管理端同一份 state） ----------
  function stageLabel(st) {
    var b = st.build || null;
    var c = st.contract || null;
    if (b && b.acceptedAt) return '已验收';
    if (b && b.finishedAt) return '已完工 · 待验收';
    if (c && c.status === 'signed') return '施工中';
    if (c) return '合同待签';
    if (st.onsiteConfirmed) return '待生成合同';
    if (st.onsiteReport) return '已出具 · 待双方确认';
    if (st.appointment && st.appointment.status === 'confirmed') return '待现场核查';
    if (st.appointment) return '预约待确认';
    if (st.order) return '已下单 · 待预约';
    return STEP_LABEL[st.step] || st.step || '—';
  }

  // 详情页头的 4 步条：现场核查 → 合同签订 → 采购施工 → 竣工验收（is-done / is-current / is-todo）
  function flowHtml(st) {
    var b = st.build || null;
    var c = st.contract || null;
    var signed = !!(c && c.status === 'signed');
    var done1 = st.onsiteConfirmed === true;
    var done2 = signed;
    var done3 = !!(b && (b.finishedAt || b.acceptedAt));
    var done4 = !!(b && b.acceptedAt);
    function li(key, name, done, cur, jump) {
      var cls = done ? 'is-done' : (cur ? 'is-current' : 'is-todo');
      return '<li data-flow-step="' + key + '" data-flow-jump="' + jump + '" class="' + cls + '" title="跳到「' + name + '」"><span class="admin-flow-idx">' + (done ? '✓' : '') + '</span><span>' + name + '</span></li>';
    }
    return '<ol class="admin-flow" data-admin-flow>' +
      li('onsite', '现场核查', done1, !done1, 'onsite') +
      li('contract', '合同签订', done2, done1 && !done2, 'contract') +
      li('build', '采购施工', done3, signed && !done3, 'nodes') +
      li('accept', '竣工验收', done4, !!(b && b.finishedAt && !b.acceptedAt), 'accept') +
      '</ol>';
  }

  /* ---------- v1.11：合同条款 / 合同草稿修改 / 节点验收 / 下一步引导 ---------- */

  // 与 calc.js 的 contractTerms 同文案（admin.html 不加载 calc.js，旧合同没有 terms 时用这份默认条款展示与编辑）。
  function defaultContractTerms(pendingCount) {
    return [
      '本合同价款为现场确认后的暂估确认价，不含 ' + pendingCount + ' 项仍待核查项目；待核查项目经现场确认后另行签订补充协议，多退少补。',
      '施工过程中如需增项、减项或变更材料，须经甲乙双方书面确认（含本系统内的变更记录）后方可施工，据实结算。',
      '因不可抗力、业主原因或现场条件变化导致工期延误的，工期相应顺延，双方应及时书面确认。',
      '工程所用材料以双方确认的采购清单为准（材料名 × 数量 × 单位），进场验收入场后方可使用。',
      '12 道标准工序全部完成并竣工验收后，双方办理交接；保修期与保修范围按国家相关规定及双方约定执行。'
    ];
  }

  function contractTermsOf(c) {
    return (Array.isArray(c.terms) && c.terms.length) ? c.terms : defaultContractTerms(Number(c.pendingCount) || 0);
  }

  function contractTermsHtml(c) {
    var terms = contractTermsOf(c);
    return '<div class="admin-contract-terms" data-contract-terms>' +
      '<div class="admin-subhead">合同条款 <span class="admin-count">' + terms.length + ' 条</span></div>' +
      '<ol class="admin-terms">' + terms.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ol>' +
      (c.note ? '<p class="admin-muted" data-contract-note>补充说明：' + esc(c.note) + '</p>' : '') +
    '</div>';
  }

  // 合同草稿修改表单：只提交有改动的字段；改日期没改天数时由服务端按日期差重算工期。
  function contractEditHtml(c, id) {
    if (!can('updateContract')) return '<p class="admin-muted">' + esc(why('updateContract')) + '修改合同草稿。</p>';
    var terms = contractTermsOf(c).slice();
    var pays = (c.payPlan || []).slice();
    var payRows = '';
    for (var i = 0; i < 4; i++) {
      var p = pays[i] || { name: '', pct: '' };
      payRows += '<div class="admin-form-row admin-pay-edit" data-contract-pay-row="' + i + '">' +
        '<label class="admin-field admin-field-inline"><span>第 ' + (i + 1) + ' 期名称</span><input class="admin-input" data-contract-pay="name" data-orig="' + esc(p.name || '') + '" value="' + esc(p.name || '') + '" maxlength="20" placeholder="空行忽略"></label>' +
        '<label class="admin-field admin-field-inline"><span>比例 %</span><input class="admin-input admin-edit-num" type="number" step="0.01" min="0" max="100" data-contract-pay="pct" data-orig="' + esc(p.pct == null ? '' : p.pct) + '" value="' + esc(p.pct == null ? '' : p.pct) + '"></label>' +
      '</div>';
    }
    var termRows = terms.map(function (t, i) {
      return '<label class="admin-field admin-contract-term-field"><span>第 ' + (i + 1) + ' 条（≤200 字，清空即删除这条）</span>' +
        '<textarea class="admin-input admin-textarea" rows="2" maxlength="200" data-contract-term="' + i + '" data-orig="' + esc(t) + '">' + esc(t) + '</textarea></label>';
    }).join('');
    function fld(key, label, value, maxlength, presets, extra) {
      return '<label class="admin-field admin-field-inline' + (extra || '') + '"><span>' + label + '</span>' +
        pfield({ className: 'admin-input', value: value == null ? '' : value, maxlength: maxlength || 0, presets: presets, attrs: 'data-contract-field="' + key + '" data-orig="' + esc(value == null ? '' : value) + '" aria-label="' + label + '"' }) + '</label>';
    }
    return '<details class="admin-details admin-contract-edit" data-contract-edit><summary>修改合同（草稿可改；生效后冻结）</summary>' +
      '<div class="admin-form-row">' +
        fld('partyA', '甲方', c.partyA, 30) +
        fld('partyB', '乙方', c.partyB, 60) +
      '</div>' +
      '<div class="admin-form-row">' +
        fld('address', '工程地址', c.address, 160, 'contractAddress', ' admin-grow') +
        fld('contentLabel', '工程内容', c.contentLabel, 80, '', ' admin-grow') +
      '</div>' +
      '<div class="admin-form-row">' +
        '<label class="admin-field admin-field-inline"><span>合同金额（元）</span><input class="admin-input admin-edit-num" type="number" step="0.01" min="0.01" data-contract-field="amount" data-orig="' + esc(c.amount) + '" value="' + esc(c.amount) + '"></label>' +
        '<label class="admin-field admin-field-inline"><span>计划开始</span><input class="admin-input" type="date" data-contract-field="startDate" data-orig="' + esc(c.startDate || '') + '" value="' + esc(c.startDate || '') + '"></label>' +
        '<label class="admin-field admin-field-inline"><span>计划结束</span><input class="admin-input" type="date" data-contract-field="endDate" data-orig="' + esc(c.endDate || '') + '" value="' + esc(c.endDate || '') + '"></label>' +
        '<label class="admin-field admin-field-inline"><span>工期（天）</span><input class="admin-input admin-edit-num" type="number" step="1" min="1" max="365" data-contract-field="days" data-orig="' + esc(c.days) + '" value="' + esc(c.days) + '"></label>' +
      '</div>' +
      '<div class="admin-form-row">' +
        fld('note', '补充说明（≤200 字）', c.note || '', 200, 'contractNote', ' admin-grow') +
      '</div>' +
      '<div class="admin-subhead">付款节点（1–4 期，比例合计 100%）</div>' + payRows +
      '<div class="admin-subhead">合同条款（1–8 条）</div>' + termRows +
      '<div class="admin-form-row">' +
        '<button type="button" class="admin-btn admin-btn-primary admin-btn-sm" data-action="saveContractEdit" data-id="' + id + '"' + dis('updateContract') + '>保存修改</button>' +
        '<button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-action="revokeContract" data-id="' + id + '"' + dis('revokeContract') + '>撤回重签</button>' +
        '<span class="admin-muted">撤回会清空合同（含已签的甲方 / 乙方签字），回到「待生成合同」。</span>' +
      '</div>' +
    '</details>';
  }

  // 收集合同修改表单：只把「和原值不同」的字段放进 patch。
  function saveContractEdit(id) {
    var patch = {};
    ['partyA', 'partyB', 'address', 'contentLabel', 'amount', 'days', 'startDate', 'endDate', 'note'].forEach(function (k) {
      var el = document.querySelector('#admin-root [data-contract-field="' + k + '"]');
      if (!el) return;
      if (el.value !== (el.getAttribute('data-orig') || '')) patch[k] = el.value;
    });
    var payChanged = false;
    Array.prototype.forEach.call(document.querySelectorAll('#admin-root [data-contract-pay]'), function (el) {
      if (el.value !== (el.getAttribute('data-orig') || '')) payChanged = true;
    });
    if (payChanged) {
      var names = document.querySelectorAll('#admin-root [data-contract-pay="name"]');
      var pcts = document.querySelectorAll('#admin-root [data-contract-pay="pct"]');
      var plan = [];
      Array.prototype.forEach.call(names, function (nel, i) {
        var nm = nel.value.trim();
        var pctEl = pcts[i];
        var pv = pctEl ? String(pctEl.value).trim() : '';
        if (!nm && pv === '') return;
        plan.push({ name: nm, pct: pv });
      });
      patch.payPlan = plan;
    }
    var termChanged = false;
    Array.prototype.forEach.call(document.querySelectorAll('#admin-root [data-contract-term]'), function (el) {
      if (el.value !== (el.getAttribute('data-orig') || '')) termChanged = true;
    });
    if (termChanged) {
      var terms = [];
      Array.prototype.forEach.call(document.querySelectorAll('#admin-root [data-contract-term]'), function (el) {
        var tv = el.value.trim();
        if (tv) terms.push(tv);
      });
      patch.terms = terms;
    }
    if (!Object.keys(patch).length) { toast('没有修改任何内容。', 'info'); return; }
    runAction(id, 'updateContract', [patch], '合同修改已保存。');
  }

  function nodeBadgeHtml(n) {
    if (n.status === 'done') {
      if (Number(n.acceptAt) > 0) return '<span class="admin-badge is-ok" data-node-accept="accepted">客户已验收</span>';
      return '<span class="admin-badge is-brand" data-node-accept="waiting">已完成 · 待客户验收</span>';
    }
    if (n.status === 'doing') return '<span class="admin-badge is-brand" data-node-accept="doing">施工中</span>';
    return '<span class="admin-badge" data-node-accept="todo">未开始</span>';
  }

  // 详情页头下的「下一步」引导条：按当前状态给出该点的按钮 / 该去哪。
  function nextStepOf(st, id) {
    var b = st.build || null;
    var c = st.contract || null;
    var appt = st.appointment || null;
    function out(kind, text, jump, jumpLabel, href, hrefLabel) {
      return { kind: kind, text: text, jump: jump || '', jumpLabel: jumpLabel || '', href: href || '', hrefLabel: hrefLabel || '' };
    }
    if (b && Number(b.acceptedAt) > 0) return out('accepted', '已竣工验收（' + (b.acceptedBy || b.acceptBy || '客户') + ' 已确认），可查看材料与成本。', 'records', '查看材料与成本');
    if (b && Number(b.acceptAppliedAt) > 0) {
      if (b.acceptRejectNote) return out('rejected', '客户退回竣工验收：' + b.acceptRejectNote + '。整改后重新提交竣工验收。', 'accept', '去重新提交');
      return out('submitted', '已提交竣工验收申请，等待客户在客户系统（施工 → 进度 → 竣工验收）确认。', '', '');
    }
    if (c && c.status !== 'signed') {
      if (!c.signB) return out('contract-sign', '合同草稿：先由装修业务员做乙方签字，之后请客户在客户系统（合同）签甲方。', 'contract', '去乙方签字');
      return out('contract-owner', '乙方已签，等待客户在客户系统（合同 → 双方签署）签甲方。', 'contract', '查看合同');
    }
    if (st.onsiteConfirmed && !c) return out('contract-create', '现场核查已确认：由装修业务员生成合同。', 'contract', '去生成合同');
    if (!st.onsiteConfirmed) {
      if (st.onsiteReport) return out('onsite-confirm', '核查单 ' + st.onsiteReport.code + ' 已出具：双方确认并更新报价。', 'onsite', '去双方确认');
      var stats = onsiteCheckStats(st);
      if (stats.missing.length) return out('onsite-record', '录入现场核查结论（还差 ' + stats.missing.length + ' 项）：' + stats.missing.slice(0, 3).join('、') + (stats.missing.length > 3 ? ' 等' : '') + '。', 'onsite', '去录入核查结论');
      return out('onsite-issue', '核查结论已记录完整：出具核查单。', 'onsite', '去出具核查单');
    }
    if (appt && appt.status !== 'confirmed') return out('appointment', '预约还未由装修业务员确定（' + (appt.date || '') + ' ' + (appt.slot || '') + '）。', '', '', '#/appointments/' + id, '去预约确认');
    if (!b) return out('onsite', '预约已确定：工程管家上门做现场核查并录入结论。', 'onsite', '去现场核查');
    if (b.finishedAt) {
      var accWait = (b.nodes || []).filter(function (n) { return n.status === 'done' && !(Number(n.acceptAt) > 0); });
      if (accWait.length) return out('accept-wait', '全部工序已完成，等待客户在客户系统（施工 → 节点 / 进度 → 待您验收）确认最后 ' + accWait.length + ' 道工序的验收：' + accWait.map(function (n) { return n.name; }).join('、') + '。', '', '');
      var accTodo = (b.nodes || []).filter(function (n) { return !(Number(n.acceptAt) > 0); });
      if (!accTodo.length) return out('accept-ready', '全部 ' + (b.nodes || []).length + ' 道工序已由客户验收：提交竣工验收，等待客户确认。', 'accept', '提交竣工验收');
    }
    var doing = (b.nodes || []).filter(function (n) { return n.status === 'doing'; });
    if (doing.length) return out('build-doing', '施工中「' + doing[0].name + '」：勾选施工项、填报进度，完成后点「完成节点」交客户验收。', 'nodes', '去施工节点');
    var doneWait = (b.nodes || []).filter(function (n) { return n.status === 'done' && !(Number(n.acceptAt) > 0); });
    if (doneWait.length) return out('accept-wait', '等待客户在客户系统（施工 → 节点 / 进度 → 待您验收）确认验收：' + doneWait.map(function (n) { return n.name; }).join('、') + '。', '', '');
    var readyTodo = [];
    (b.nodes || []).forEach(function (n, idx) {
      if (n.status === 'todo' && !nodeBlockReason(st, idx)) readyTodo.push(n);
    });
    if (readyTodo.length) return out('build-ready', '可以开始「' + readyTodo[0].name + '」：到施工节点页签点「开始施工」。', 'nodes', '去开始施工');
    var pendingBuy = (b.purchase || []).filter(function (p) { return p.status !== 'accepted'; });
    if (pendingBuy.length) return out('purchase', '采购项还有 ' + pendingBuy.length + ' 项未进场：采购下单 → 登记到货 → 验收入场。', 'purchase', '去采购进场');
    return out('build', '按施工节点顺序推进：开始施工 → 勾选施工项 / 填报进度 → 完成节点。', 'nodes', '去施工节点');
  }

  function nextStepHtml(st, id) {
    var step = nextStepOf(st, id);
    return '<div class="admin-next" data-admin-next data-next-kind="' + esc(step.kind) + '">' +
      '<span class="admin-next-cap">下一步</span>' +
      '<span class="admin-next-text" data-next-text>' + esc(step.text) + '</span>' +
      (step.jump ? '<button type="button" class="admin-btn admin-btn-primary admin-btn-sm" data-next-jump="' + esc(step.jump) + '">' + esc(step.jumpLabel || '去处理') + ' →</button>' : '') +
      (step.href ? '<a class="admin-btn admin-btn-primary admin-btn-sm" href="' + esc(step.href) + '">' + esc(step.hrefLabel || '去处理') + ' →</a>' : '') +
    '</div>';
  }

  // 跳到详情页里的某张卡（data-card），并高亮约 2 秒。
  function jumpToCard(card) {
    var el = document.querySelector('#admin-root [data-card="' + card + '"]');
    if (!el) return;
    if (el.scrollIntoView) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    Array.prototype.forEach.call(document.querySelectorAll('#admin-root .is-guide-target'), function (x) { x.classList.remove('is-guide-target'); });
    el.classList.add('is-guide-target');
    clearTimeout(jumpTimer);
    jumpTimer = setTimeout(function () { el.classList.remove('is-guide-target'); }, 2200);
  }

  function detailHtml() {
    var back = '<a class="admin-back" href="#/sites">← 返回工地进度</a>';
    if (S.detailError) return '<section class="admin-card">' + back + '<p class="admin-notice is-error">' + esc(S.detailError) + '</p></section>';
    if (!S.detail) return '<section class="admin-card">' + back + '<p class="admin-empty">正在加载订单…</p></section>';

    var d = S.detail;
    var st = d.state || {};
    var id = d.id;
    var o = findOrder(id) || {};
    var name = o.customer || '客户';
    var c = st.contract || null;
    var build = st.build || null;
    // 与客户系统 build.js 的门禁一致：现场确认 → 合同双方签署生效 → 才解锁施工与采购操作。
    var unlocked = !!(c && c.status === 'signed');
    var LOCK = '合同双方签署生效后解锁';

    // v1.10：流程阶段按实际状态派生 + 4 步进度条 + 「↺ 回退上一步」（/api/actions 的 undo，前后端共用同一份 undo 栈）
    var stage = stageLabel(st);
    var undo = d.undo || null;
    var undoDepth = undo && Number(undo.depth) > 0 ? Number(undo.depth) : 0;
    var undoText = undoDepth ? ('（' + esc(String(undo.label || '').slice(0, 20)) + '）') : '';
    var undoAttr = !undoDepth ? ' disabled title="没有可回退的操作"' : (can('undo') ? '' : ' disabled title="' + esc(why('undo')) + '"');
    var head = '<div class="admin-detail-head"><div>' +
      '<h1>' + esc(name) + ' <span class="admin-detail-code" data-detail-code>' + esc((st.order && st.order.code) || '未下单') + '</span></h1>' +
      '<p>流程阶段：<strong data-detail-stage>' + esc(stage) + '</strong> · 下单金额：' + fmtMoney(st.order ? st.order.total : 0) +
      (build ? ' · 施工进度：' + (o.build ? o.build.pct : 0) + '%' : '') + '</p>' +
      flowHtml(st) +
      '</div>' +
      '<div class="admin-detail-ops"><button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-action="undo" data-id="' + id + '"' + undoAttr + '>↺ 回退上一步' + undoText + '</button></div>' +
      '</div>';
    // v1.11：详情页头下的「下一步」引导条（按状态派生该点的按钮 / 该去哪）
    head += nextStepHtml(st, id);

    // ① 现场核查（v1.9：未出具 → 已出具 · 待双方确认 → 双方确认并更新报价）
    var onsite = onsiteCardHtml(st, id);

    // ② 合同
    var contractHtml;
    if (!st.onsiteConfirmed) {
      contractHtml = '<p class="admin-muted">现场核查确认后，由装修业务员生成合同（金额冻结为下单金额）。</p>';
    } else if (!c) {
      contractHtml = '<p class="admin-muted">现场核查已确认。等待装修业务员生成合同。</p>' +
        '<button type="button" class="admin-btn admin-btn-primary" data-action="createContract" data-id="' + id + '"' + dis('createContract') + '>生成合同</button>';
    } else {
      var pay = (c.payPlan || []).map(function (p) {
        return '<span class="admin-pay">' + esc(p.name) + ' ' + esc(p.pct) + '% · ' + fmtMoney(p.amount) + '</span>';
      }).join('');
      var detailRows = (c.rows || []).map(function (r) {
        return '<tr><td>' + esc(r.name) + '</td><td class="admin-num">' + esc(r.qty) + ' ' + esc(r.unit) + '</td><td class="admin-num">' + fmtMoney(r.price) + '</td><td class="admin-num">' + fmtMoney(r.amount) + '</td></tr>';
      }).join('');
      var signBtn = '';
      if (c.status !== 'signed' && !c.signB) {
        signBtn = ' <button type="button" class="admin-btn admin-btn-primary admin-btn-sm" data-action="signContract" data-id="' + id + '"' + dis('signContract') + '>乙方签字</button>';
      }
      contractHtml = '<dl class="admin-kv">' +
        '<dt>合同编号</dt><dd class="admin-mono">' + esc(c.code) + '</dd>' +
        '<dt>合同金额</dt><dd>' + fmtMoney(c.amount) + ' <span class="admin-muted">' + esc(c.amountUpper || '') + '</span></dd>' +
        '<dt>工期</dt><dd>' + esc(c.days) + ' 天 · ' + esc(c.startDate || '—') + ' 至 ' + esc(c.endDate || '—') + '</dd>' +
        '<dt>甲方</dt><dd>' + esc(c.partyA || '—') + ' · ' + (c.signA ? '<span class="admin-sign is-ok">已签</span> ' + esc(c.signA.name) + ' ' + esc(fmtTime(c.signA.at)) : '<span class="admin-sign">待客户在客户系统签字</span>') + '</dd>' +
        '<dt>乙方</dt><dd>' + esc(c.partyB || '—') + ' · ' + (c.signB ? '<span class="admin-sign is-ok">已签</span> ' + esc(c.signB.name) + ' ' + esc(fmtTime(c.signB.at)) : '<span class="admin-sign">待装修业务员签字</span>') + signBtn + '</dd>' +
        '<dt>状态</dt><dd>' + (c.status === 'signed'
          ? '<span class="admin-badge is-ok" data-contract-state="signed">已生效</span> ' + esc(fmtTime(c.signedAt))
          : '<span class="admin-badge is-pending" data-contract-state="draft">待签署</span>') + '</dd>' +
        '<dt>付款节点</dt><dd class="admin-pays">' + (pay || '—') + '</dd>' +
        '</dl>' +
        (detailRows ? '<details class="admin-details"><summary>合同明细（' + (c.rows || []).length + ' 行）</summary><div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>项目</th><th class="admin-num">数量</th><th class="admin-num">单价</th><th class="admin-num">金额</th></tr></thead><tbody>' + detailRows + '</tbody></table></div></details>' : '') +
        contractTermsHtml(c) +
        (c.status === 'signed'
          ? '<p class="admin-muted" data-contract-locked>合同已生效，不能修改。</p>'
          : contractEditHtml(c, id));
    }

    // ③ 12 道标准工序（含施工项勾选）
    var nodesHtml = '';
    if (!build) {
      nodesHtml = '<h3>③ 施工工序</h3><p class="admin-muted">现场核查确认后生成施工单；合同双方签署生效后开始施工。</p>';
    } else {
      var nodes = build.nodes || [];
      var doneCount = nodes.filter(function (n) { return n.status === 'done'; }).length;
      nodesHtml = '<h3>③ 施工工序 <span class="admin-count" data-node-count>' + doneCount + ' / ' + nodes.length + '</span>' +
        '<span class="admin-count">总体进度 ' + ((o.build && o.build.pct) || 0) + '%</span></h3>' +
        (unlocked ? '' : '<p class="admin-note">合同双方签署生效后才解锁「开始施工 / 施工项 / 采购 / 竣工验收」；当前可预览工序。</p>') +
        '<ol class="admin-nodes">' + nodes.map(function (n, idx) {
          var meta = catalogNode(n.id) || {};
          var items = meta.items || [];
          var pct = nodePct(n);
          var reason = n.status === 'todo' ? (unlocked ? nodeBlockReason(st, idx) : LOCK) : '';
          var ops = '';
          if (n.status === 'todo') {
            ops = '<button type="button" class="admin-btn admin-btn-primary admin-btn-sm" data-action="startNode" data-id="' + id + '" data-node="' + esc(n.id) + '"' + dis('startNode', reason) + '>开始施工</button>';
          } else if (n.status === 'doing') {
            ops = '<button type="button" class="admin-btn admin-btn-primary admin-btn-sm" data-action="finishNode" data-id="' + id + '" data-node="' + esc(n.id) + '"' + dis('finishNode', unlocked ? '' : LOCK) + '>完成节点</button>';
          }
          var doneMap = {};
          (n.doneItems || []).forEach(function (x) { doneMap[x] = true; });
          var doneItemsCount = 0;
          var itemsHtml = items.map(function (it) {
            var done = n.status === 'done' || (n.status === 'doing' && doneMap[it.id] === true);
            if (done) doneItemsCount += 1;
            var clickable = n.status === 'doing' && unlocked && can('toggleWorkItem');
            var title = '';
            if (!clickable) {
              if (n.status === 'todo') title = '先开始该工序';
              else if (n.status === 'done') title = '该工序已完成';
              else if (!unlocked) title = LOCK;
              else title = why('toggleWorkItem');
            }
            return '<button type="button" class="admin-work-item' + (done ? ' is-done' : '') + '" data-work="' + esc(n.id) + ':' + esc(it.id) + '"' +
              (clickable
                ? ' data-action="toggleWorkItem" data-id="' + id + '" data-node="' + esc(n.id) + '" data-item="' + esc(it.id) + '"'
                : ' disabled title="' + esc(title) + '"') +
              '><span class="admin-work-box" aria-hidden="true">' + (done ? '✓' : '') + '</span>' + esc(it.name) + '</button>';
          }).join('');
          return '<li class="admin-node is-' + esc(n.status) + '" data-node="' + esc(n.id) + '" data-node-status="' + esc(n.status) + '">' +
            '<div class="admin-node-head">' +
              '<span class="admin-node-idx">' + (idx + 1) + '</span>' +
              '<strong class="admin-node-name">' + esc(n.name) + '</strong>' +
              nodeBadgeHtml(n) +
              '<span class="admin-node-plan">' + esc((n.planStart || '—') + ' ~ ' + (n.planEnd || '—')) + '</span>' +
              '<span class="admin-node-pct">' + pct + '%</span>' +
              '<span class="admin-node-ops">' + ops + '</span>' +
            '</div>' +
            '<div class="admin-node-bar"><i style="width:' + pct + '%"></i></div>' +
            '<div class="admin-work-items">' + itemsHtml + '<span class="admin-work-count">' + doneItemsCount + ' / ' + items.length + '</span></div>' +
            (n.note ? '<p class="admin-node-note" data-node-note-text="' + esc(n.id) + '">节点备注：' + esc(n.note) + '</p>' : '') +
            (Number(n.acceptAt) > 0 ? '<p class="admin-node-acceptinfo" data-node-accepted="' + esc(n.id) + '">客户已验收：' + esc(n.acceptBy || '业主') + ' · ' + esc(fmtTime(n.acceptAt)) + (n.acceptNote ? ' · ' + esc(n.acceptNote) : '') + '</p>' : '') +
            (n.status === 'done' && !(Number(n.acceptAt) > 0) ? '<p class="admin-node-waiting" data-node-waiting="' + esc(n.id) + '">已完工，等待客户在客户系统（施工 → 节点 / 进度 → 待您验收）确认验收。</p>' : '') +
            (n.rejectNote && n.status !== 'done' ? '<p class="admin-reason" data-node-reject="' + esc(n.id) + '">客户退回原因：' + esc(n.rejectNote) + '</p>' : '') +
            (reason ? '<p class="admin-reason">还不能开始：' + esc(reason) + '</p>' : '') +
            '<div class="admin-node-form admin-node-note-form">' +
              '<label class="admin-field admin-field-inline admin-grow"><span>节点备注（≤200 字，可清空）</span>' +
                pfield({ className: 'admin-input', value: n.note || '', maxlength: 200, placeholder: '给这道工序留个备注（可点选）', presets: 'nodeNote', attrs: 'data-node-note="' + esc(n.id) + '" aria-label="节点备注"' + (unlocked ? dis('setNodeNote') : ' disabled') }) +
              '</label>' +
              '<button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-action="setNodeNote" data-id="' + id + '" data-node="' + esc(n.id) + '"' + (unlocked ? dis('setNodeNote') : ' disabled title="' + esc(LOCK) + '"') + '>保存备注</button>' +
            '</div>' +
            (unlocked && n.status === 'doing'
              ? '<div class="admin-node-form" data-node-progress-form="' + esc(n.id) + '">' +
                  '<label class="admin-field admin-field-inline"><span>进度 %（1–99）</span><input class="admin-input" type="number" min="1" max="99" step="1" data-node-progress="' + esc(n.id) + '" placeholder="例：40"></label>' +
                  '<label class="admin-field admin-field-inline admin-grow"><span>进度说明</span><input class="admin-input" data-node-progress-note="' + esc(n.id) + '" maxlength="120" placeholder="选填"></label>' +
                  '<button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-action="reportNodeProgress" data-id="' + id + '" data-node="' + esc(n.id) + '">填报进度</button>' +
                '</div>'
              : '') +
            (unlocked
              ? '<details class="admin-node-plan-edit"><summary>调整节点计划</summary><div class="admin-form-row">' +
                  '<label class="admin-field admin-field-inline"><span>计划开始</span><input class="admin-input" type="date" data-node-plan-start="' + esc(n.id) + '" value="' + esc(n.planStart || '') + '"></label>' +
                  '<label class="admin-field admin-field-inline"><span>计划结束</span><input class="admin-input" type="date" data-node-plan-end="' + esc(n.id) + '" value="' + esc(n.planEnd || '') + '"></label>' +
                  '<button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" data-action="setNodePlan" data-id="' + id + '" data-node="' + esc(n.id) + '">保存计划</button>' +
                '</div></details>'
              : '') +
            '</li>';
        }).join('') + '</ol>';
    }

    // ④ 采购项（材料采购 → 登记到货 → 验收入场；对应工序的采购项全部进场后才能开始该工序）
    var purchaseHtml = '';
    if (build) {
      var purchases = build.purchase || [];
      var accepted = purchases.filter(function (p) { return p.status === 'accepted'; }).length;
      var prow = purchases.map(function (p) {
        var ops;
        if (p.status === 'todo') ops = '<button type="button" class="admin-btn admin-btn-primary admin-btn-sm" data-action="orderPurchase" data-id="' + id + '" data-purchase="' + esc(p.id) + '"' + dis('orderPurchase', unlocked ? '' : LOCK) + '>下单</button>';
        else if (p.status === 'ordered') ops = '<button type="button" class="admin-btn admin-btn-primary admin-btn-sm" data-action="receivePurchase" data-id="' + id + '" data-purchase="' + esc(p.id) + '"' + dis('receivePurchase', unlocked ? '' : LOCK) + '>登记到货</button>';
        else if (p.status === 'arrived') ops = '<button type="button" class="admin-btn admin-btn-primary admin-btn-sm" data-action="acceptPurchase" data-id="' + id + '" data-purchase="' + esc(p.id) + '"' + dis('acceptPurchase', unlocked ? '' : LOCK) + '>验收入场</button>';
        else ops = '<span class="admin-badge is-ok">已进场</span>';
        var qtyText = esc(p.qty) + ' ' + esc(p.unit);
        if (p.arrivedQty != null && Number(p.arrivedQty) !== Number(p.qty)) qtyText += ' <span class="admin-muted">（已到 ' + esc(p.arrivedQty) + '）</span>';
        return '<tr data-purchase-row="' + esc(p.id) + '">' +
          '<td>' + esc(p.material || p.id) + '</td>' +
          '<td class="admin-num">' + qtyText + '</td>' +
          '<td>' + esc(nodeName(p.nodeId)) + '</td>' +
          '<td><span class="admin-badge ' + (p.status === 'accepted' ? 'is-ok' : (p.status === 'todo' ? '' : 'is-brand')) + '" data-purchase-status="' + esc(p.status) + '">' + esc(PURCHASE_LABEL[p.status] || p.status) + '</span></td>' +
          '<td class="admin-ops">' + ops + '</td>' +
          '</tr>';
      }).join('');
      purchaseHtml = '<h3>④ 采购项 <span class="admin-count" data-purchase-count>已进场 ' + accepted + ' / ' + purchases.length + '</span></h3>' +
        (purchases.length
          ? '<div class="admin-table-wrap"><table class="admin-table" data-purchase-table><thead><tr><th>材料</th><th class="admin-num">数量</th><th>所属工序</th><th>状态</th><th>操作</th></tr></thead><tbody>' + prow + '</tbody></table></div>'
          : '<p class="admin-muted">本单没有采购项。</p>');
    }

    // ⑤ 竣工验收
    var acceptHtml = '';
    if (build) {
      var accNodes = build.nodes || [];
      var accWaiting = accNodes.filter(function (n) { return n.status === 'done' && !(Number(n.acceptAt) > 0); });
      var accNotYet = accNodes.filter(function (n) { return n.status !== 'done'; });
      var accUnaccepted = accNodes.filter(function (n) { return !(Number(n.acceptAt) > 0); });
      var accAccepted = Number(build.acceptedAt) > 0;
      var accApplied = Number(build.acceptAppliedAt) > 0;
      // v1.11 状态：todo（工序未完）/ waiting-nodes（完成但还有节点等客户验收）/ ready（可提交）/
      //          submitted（已提交待客户确认，可改再提交）/ rejected（客户退回，可整改后重新提交）/ accepted（客户已确认）
      var accState = accAccepted ? 'accepted' : (accApplied ? (build.acceptRejectNote ? 'rejected' : 'submitted') : (build.finishedAt ? (accUnaccepted.length ? 'waiting-nodes' : 'ready') : 'todo'));
      acceptHtml = '<h3>⑤ 竣工验收 <span class="admin-count" data-accept-state="' + accState + '">' + ({ todo: '工序未完成', 'waiting-nodes': '待客户逐节点验收', ready: '可提交验收申请', submitted: '已提交 · 待客户确认', rejected: '客户已退回', accepted: '客户已确认' }[accState]) + '</span></h3>';
      if (accState === 'todo') {
        acceptHtml += '<p class="admin-muted">全部 ' + accNodes.length + ' 道工序完成、且每道工序都由客户确认验收后，才能提交竣工验收（还有 ' + accNotYet.length + ' 道未完成）。</p>';
      } else if (accState === 'waiting-nodes') {
        acceptHtml += '<p class="admin-muted">工序已全部完成（' + esc(fmtTime(build.finishedAt)) + '），还有 ' + accUnaccepted.length + ' 道工序等待客户确认验收，齐了才能提交竣工验收：</p>' +
          '<ul class="admin-mini-list" data-accept-waiting>' + accUnaccepted.map(function (n) {
            return '<li data-accept-waiting-node="' + esc(n.id) + '"><span><strong>' + esc(n.name) + '</strong> · ' + (n.status === 'done' ? '已完成 · 待客户验收' : '未完成') + '</span></li>';
          }).join('') + '</ul>' +
          '<p class="admin-muted">请客户在客户系统 → 施工 → 节点 / 进度 → 「待您验收」里逐项确认。</p>';
      } else if (accState === 'accepted') {
        acceptHtml += '<p class="admin-okline" data-accept-accepted><span class="admin-badge is-ok">客户已确认</span> ' + esc(build.acceptedBy || build.acceptBy || '') + ' · ' + esc(fmtTime(build.acceptedAt)) + ((build.acceptConfirmNote || build.acceptNote) ? ' · ' + esc(build.acceptConfirmNote || build.acceptNote) : '') + '</p>' +
          (build.acceptBy ? '<p class="admin-muted">验收申请：' + esc(build.acceptBy) + ' · ' + esc(fmtTime(build.acceptAppliedAt)) + (build.acceptNote ? ' · ' + esc(build.acceptNote) : '') + '</p>' : '');
      } else {
        if (accState === 'rejected') {
          acceptHtml += '<p class="admin-reason" data-accept-reject-note>客户退回竣工验收：' + esc(build.acceptRejectNote) + '</p>';
        } else if (accState === 'submitted') {
          acceptHtml += '<p class="admin-muted">已于 ' + esc(fmtTime(build.acceptAppliedAt)) + ' 由 ' + esc(build.acceptBy || '') + ' 提交，等待客户在客户系统（施工 → 进度 → 竣工验收）确认；客户确认前可以改备注重新提交。</p>';
        } else {
          acceptHtml += '<p class="admin-muted">全部 ' + accNodes.length + ' 道工序已完成并由客户逐项验收（' + esc(fmtTime(build.finishedAt)) + '）。提交竣工验收后由客户在客户系统确认。</p>';
        }
        var accLock = can('acceptBuild') ? '' : ' disabled';
        acceptHtml += '<div class="admin-form-row">' +
            '<label class="admin-field admin-field-inline"><span>提交人</span>' + pfield({ id: 'admin-accept-by', className: 'admin-input', maxlength: 30, value: build.acceptBy || (S.user && S.user.name) || '', placeholder: '验收申请人', presets: ['张工', '李顾问', '管理员'], attrs: 'aria-label="提交人"' + accLock }) + '</label>' +
            '<label class="admin-field admin-field-inline admin-grow"><span>申请备注（≤120 字）</span>' + pfield({ id: 'admin-accept-note', className: 'admin-input', maxlength: 120, value: build.acceptNote || '', placeholder: '选填（可点选）', presets: 'acceptNote', attrs: 'aria-label="申请备注"' + accLock }) + '</label>' +
            '<button type="button" class="admin-btn admin-btn-primary" data-action="acceptBuild" data-id="' + id + '"' + dis('acceptBuild') + '>' + (accApplied ? '重新提交竣工验收' : '提交竣工验收') + '</button>' +
          '</div>';
      }
    }

    return back + head +
      '<div class="admin-detail-grid">' +
        '<section class="admin-card" data-card="onsite"><h3>① 现场核查</h3>' + onsite + '</section>' +
        '<section class="admin-card" data-card="contract"><h3>② 合同签订</h3>' + contractHtml + '</section>' +
      '</div>' +
      '<section class="admin-card" data-card="nodes">' + nodesHtml + '</section>' +
      (build ? '<section class="admin-card" data-card="records">' + recordsHtml(st, id, unlocked) + '</section>' : '') +
      (build
        ? '<div class="admin-detail-grid">' +
            '<section class="admin-card" data-card="purchase">' + purchaseHtml + '</section>' +
            '<section class="admin-card" data-card="accept">' + acceptHtml + '</section>' +
          '</div>'
        : '');
  }

  /* ---------- 渲染 ---------- */
  function viewHtml() {
    if (S.view === 'appointments') return S.detailId ? appointmentDetailHtml() : appointmentsHtml();
    if (S.view === 'contracts') return contractsHtml();
    if (S.view === 'sites') return S.detailId ? detailHtml() : sitesHtml();
    if (S.view === 'materials') return materialsHtml();
    if (S.view === 'accounts') return accountsHtml();
    return dashboardHtml();
  }

  function render() {
    if (!S.user) return;
    if (window.B18 && window.B18.pick) window.B18.pick.close();
    root.innerHTML = topBar() + '<main class="admin-main" id="admin-main">' + viewHtml() + '</main>';
  }

  /* ---------- 事件（委托到 #admin-root，整页重绘后依然有效） ---------- */
  root.addEventListener('submit', function (ev) {
    var form = ev.target;
    if (!form || form.id !== 'admin-login-form') return;
    ev.preventDefault();
    var u = document.getElementById('admin-username');
    var p = document.getElementById('admin-password');
    var username = u ? u.value.trim() : '';
    var password = p ? p.value : '';
    if (!username || !password) { setLoginError('请输入账号和密码。'); return; }
    setLoginError('');
    doLogin(username, password);
  });

  root.addEventListener('click', function (ev) {
    var jt = ev.target && ev.target.closest ? ev.target : null;
    if (jt && root.contains(jt)) {
      var nj = jt.closest('[data-next-jump]');
      if (nj) { jumpToCard(nj.getAttribute('data-next-jump')); return; }
      var fj = jt.closest('[data-flow-jump]');
      if (fj) { jumpToCard(fj.getAttribute('data-flow-jump')); return; }
    }
    var btn = ev.target && ev.target.closest ? ev.target.closest('button') : null;
    if (!btn || !root.contains(btn)) return;
    if (btn.hasAttribute('data-logout')) { logout(); return; }
    if (btn.hasAttribute('data-admin-user')) {
      // 点角色按钮 = 填入演示账号和密码，不自动提交；用户检查/修改后自己点「登录管理系统」。
      var demoUser = btn.getAttribute('data-admin-user');
      var uEl = document.getElementById('admin-username');
      var pEl = document.getElementById('admin-password');
      if (uEl) uEl.value = demoUser;
      if (pEl) pEl.value = DEMO_PASSWORD;
      var demoBtns = root.querySelectorAll('.admin-demo-btn');
      for (var di = 0; di < demoBtns.length; di++) {
        demoBtns[di].classList.toggle('is-active', demoBtns[di] === btn);
      }
      setLoginError('');
      return;
    }
    if (btn.hasAttribute('data-action')) onAction(btn);
  });

  // 表单 change 提交（服务端 /api/actions 复核角色）：v1.9 的双方确认字段；v1.10 的现场信息 / 核查表结论 / 核查表备注。
  function sendAction(action, args, okMsg) {
    if (!S.user || S.busy || !S.detailId) return;
    S.busy = true;
    call('POST', '/api/actions', { id: S.detailId, action: action, args: args || [] }).then(function (r) {
      S.busy = false;
      if (r.status === 401) { handleExpired(); return; }
      if (!r.body || r.body.ok !== true) {
        toast((r.body && r.body.error) || '保存失败。', 'error');
        if (S.user) render();
        return;
      }
      if (okMsg) toast(okMsg, 'ok');
      refresh();
    });
  }

  // 官方样例的修补预览：纯前端计算，不写状态、不发请求（出具核查单时才带给 issueOnsiteReport）。
  function updateRepairPreview() {
    var q = document.getElementById('admin-repair-qty');
    var pr = document.getElementById('admin-repair-price');
    var out = document.getElementById('admin-repair-preview');
    if (!q || !pr || !out) return;
    var qty = Number(q.value), price = Number(pr.value);
    if (!isFinite(qty) || qty <= 0 || !isFinite(price) || price <= 0) { out.textContent = '修补面积与单价需要是大于 0 的数字'; return; }
    out.textContent = '¥' + qty + ' × ' + price + ' = ' + fmtMoney(Math.round(qty * price * 100) / 100) + '（出具后进核查单，双方确认才改价）';
  }

  root.addEventListener('change', function (ev) {
    var el = ev.target;
    if (!el || !el.getAttribute) return;
    if (!S.user || !S.detailId) return;
    if (el.id === 'admin-repair-qty' || el.id === 'admin-repair-price') { updateRepairPreview(); return; }
    if (S.busy) return;
    var signKey = el.getAttribute('data-onsite-sign');
    if (signKey) {
      var patch = {};
      if (signKey === 'agreed') patch.agreed = el.checked === true; else patch[signKey] = el.value;
      sendAction('setOnsiteSign', [patch], '');
      return;
    }
    var infoKey = el.getAttribute('data-onsite-info');
    if (infoKey) {
      var p2 = {};
      p2[infoKey] = el.value;
      sendAction('setOnsiteInfo', [p2], '');
      return;
    }
    var checkId = el.getAttribute('data-onsite-check');
    if (checkId) { sendAction('setOnsiteCheck', [checkId, { status: el.value }], ''); return; }
    var noteId = el.getAttribute('data-onsite-check-note');
    if (noteId) { sendAction('setOnsiteCheck', [noteId, { note: el.value }], ''); return; }
    var nodeNoteId = el.getAttribute('data-node-note');
    if (nodeNoteId) { sendAction('setNodeNote', [nodeNoteId, el.value], ''); return; }
  });

  window.addEventListener('hashchange', function () {
    if (!S.user) return;
    applyRoute();
  });

  function boot() {
    if (window.B18 && window.B18.pick) window.B18.pick.bind(root);
    // 模式探测是异步的：探测为本地模式后补一次登录卡重绘，把「纯静态演示模式」说明显示出来（用户已经看到错误提示时不打断）。
    if (window.B18 && window.B18.adminLocal && typeof window.B18.adminLocal.ready === 'function') {
      window.B18.adminLocal.ready(function (mode) {
        if (mode !== 'local' || S.user) return;
        if (!root.querySelector('#admin-login-form')) return;
        var err = root.querySelector('[data-admin-error]');
        if (err && !err.hidden) return;
        renderLogin('');
      });
    }
    call('GET', '/api/auth/me').then(function (r) {
      if (r.status === 200 && r.body && r.body.ok && r.body.user) {
        S.user = r.body.user;
        render();
        afterLogin();
        return;
      }
      renderLogin('');
    });
  }

  boot();
})();

(function () {
  'use strict';

  var B18 = window.B18;

  var ICON_CHECK = '<svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true"><path d="M4.5 10.4l3.4 3.3 7.6-7.4" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  var ARROW = '<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><path d="M4 10h11M11 5.5 15.5 10 11 14.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  // 屏内页签（不写路由、不写 state）：「采购 · 进场」「施工节点」「进度」。
  // 默认：还有采购项没进场时看采购，否则看节点；切页签后重渲染会保留。
  var activeTab = null;
  var activeTabCode = '';
  var TABS = ['purchase', 'nodes', 'progress'];

  function tabOf(view) {
    // 换了施工单（重新现场确认 / 重置后再确认）就不沿用上一张单的页签。
    if (activeTabCode !== view.code) { activeTab = null; activeTabCode = view.code; }
    if (activeTab && TABS.indexOf(activeTab) >= 0) return activeTab;
    var pending = view.purchase.some(function (p) { return p.status !== 'accepted'; });
    return pending ? 'purchase' : 'nodes';
  }

  var BUY_STATUS = {
    todo: { label: '待采购', cls: 'b18-badge-pending' },
    ordered: { label: '已下单', cls: 'b18-badge-info' },
    arrived: { label: '已到货', cls: 'b18-badge-clay' },
    accepted: { label: '已进场', cls: 'b18-badge-ok' }
  };

  var NODE_STATUS = {
    todo: { label: '未开始', cls: 'b18-badge-pending' },
    doing: { label: '施工中', cls: 'b18-badge-clay' },
    done: { label: '已完成', cls: 'b18-badge-ok' }
  };

  // v1.11：done 分两段 —— 已完成待客户验收 / 客户已验收。
  function nodeStatusText(n) {
    if (n.status === 'todo') return n.ready ? '可开工' : '未开始';
    if (n.status === 'doing') return '施工中';
    if (n.status === 'done') return Number(n.acceptAt) > 0 ? '客户已验收' : '已完成 · 待客户验收';
    return NODE_STATUS[n.status] ? NODE_STATUS[n.status].label : n.status;
  }

  function nodeStatusCls(n) {
    if (n.status === 'todo') return n.ready ? 'b18-badge-info' : 'b18-badge-pending';
    if (n.status === 'doing') return 'b18-badge-clay';
    if (n.status === 'done') return Number(n.acceptAt) > 0 ? 'b18-badge-ok' : 'b18-badge-pending';
    return NODE_STATUS[n.status] ? NODE_STATUS[n.status].cls : 'b18-badge-info';
  }

  // v1.6：角色守卫（施工屏的操作全部由工程管家完成）。返回 true 才可操作。
  function canManage(api) {
    return !!(api.config.roles && api.config.roles.can(api.config.session.role, 'startNode'));
  }

  function roleHint(api) {
    if (canManage(api)) return '';
    return '<p class="b18-hint role-hint">当前角色：' + api.ui.esc(api.config.roles.currentLabel()) + ' · 本页操作由工程管家完成（本地演示可在页头切换角色）。</p>';
  }

  // 期望完工只读：官方样例用「可施工日期」那行的记录（如 周五前，未确认）；扩展模板用预约里填的期望完工。
  function finishHint(state, api) {
    if (api.quote.isOfficialTemplate(state)) {
      var rows = api.quote.rows(state);
      for (var i = 0; i < rows.length; i++) {
        if (rows[i].id === 'date' && rows[i].note) return '期望完工：' + rows[i].note;
      }
      return '';
    }
    if (state.appointment && state.appointment.deadline) return '期望完工：' + state.appointment.deadline;
    return '';
  }

  function bind(root, api) {
    if (B18.pick && typeof B18.pick.bind === 'function') B18.pick.bind(root);
    Array.prototype.forEach.call(root.querySelectorAll('[data-build-tab]'), function (btn) {
      btn.addEventListener('click', function () {
        activeTab = btn.getAttribute('data-build-tab');
        if (typeof B18.__render === 'function') B18.__render();
      });
    });
    Array.prototype.forEach.call(root.querySelectorAll('[data-action="go-onsite"]'), function (btn) {
      btn.addEventListener('click', function () { api.go('onsite'); });
    });
    Array.prototype.forEach.call(root.querySelectorAll('[data-action="go-quote"]'), function (btn) {
      btn.addEventListener('click', function () { api.go('quote'); });
    });
    Array.prototype.forEach.call(root.querySelectorAll('[data-action="go-contract"]'), function (btn) {
      btn.addEventListener('click', function () { api.go('contract'); });
    });
    Array.prototype.forEach.call(root.querySelectorAll('[data-buy-order]'), function (btn) {
      btn.addEventListener('click', function () {
        var res = api.actions.orderPurchase(btn.getAttribute('data-buy-order'));
        if (res && res.ok) api.ui.toast('已下单');
        else if (res && res.error) api.ui.toast(res.error, 'error');
      });
    });
    Array.prototype.forEach.call(root.querySelectorAll('[data-buy-receive]'), function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-buy-receive');
        var input = root.querySelector('[data-arrived-qty="' + id + '"]');
        var res = api.actions.receivePurchase(id, input ? input.value : undefined);
        if (res && res.ok) api.ui.toast('已到货');
        else if (res && res.error) api.ui.toast(res.error, 'error');
      });
    });
    Array.prototype.forEach.call(root.querySelectorAll('[data-buy-accept]'), function (btn) {
      btn.addEventListener('click', function () {
        var res = api.actions.acceptPurchase(btn.getAttribute('data-buy-accept'));
        if (res && res.ok) api.ui.toast('已验收入场');
        else if (res && res.error) api.ui.toast(res.error, 'error');
      });
    });
    Array.prototype.forEach.call(root.querySelectorAll('[data-node-start]'), function (btn) {
      btn.addEventListener('click', function () {
        var res = api.actions.startNode(btn.getAttribute('data-node-start'));
        if (res && res.ok) api.ui.toast('已开始施工');
        else if (res && res.error) api.ui.toast(res.error, 'error');
      });
    });
    Array.prototype.forEach.call(root.querySelectorAll('[data-node-finish]'), function (btn) {
      btn.addEventListener('click', function () {
        var res = api.actions.finishNode(btn.getAttribute('data-node-finish'));
        if (res && res.ok) api.ui.toast(res.finished ? '已完工' : '节点已完成');
        else if (res && res.error) api.ui.toast(res.error, 'error');
      });
    });
    var journalBtn = root.querySelector('[data-action="add-journal"]');
    if (journalBtn) {
      journalBtn.addEventListener('click', function () {
        var input = root.querySelector('#journal-input');
        var res = api.actions.addJournal(input ? input.value : '');
        if (res && res.ok) api.ui.toast('施工日志已记录');
        else api.ui.toast((res && res.error) || '日志保存失败', 'error');
      });
    }

    /* ----- v1.5：进度页签的操作 ----- */
    function onAll(sel, ev, fn) {
      Array.prototype.forEach.call(root.querySelectorAll(sel), function (el) {
        el.addEventListener(ev, function () { fn(el); });
      });
    }
    // 计划日期：两个 date 输入一起读，交给 actions 校验（格式、起止、90 天上限、−30…+120 范围）。
    // 校验失败时 store 不变，但输入框已经被改了值，所以手动重渲染把界面拉回存储状态。
    onAll('[data-plan-start], [data-plan-end]', 'change', function (el) {
      var id = el.getAttribute('data-plan-start') || el.getAttribute('data-plan-end');
      var a = root.querySelector('[data-plan-start="' + id + '"]');
      var b = root.querySelector('[data-plan-end="' + id + '"]');
      var res = api.actions.setNodePlan(id, a ? a.value : '', b ? b.value : '');
      if (res && res.ok) api.ui.toast('计划日期已更新');
      else {
        api.ui.toast((res && res.error) || '计划日期保存失败', 'error');
        if (typeof B18.__render === 'function') B18.__render();
      }
    });
    var rpBtn = root.querySelector('[data-action="report-progress"]');
    if (rpBtn) {
      rpBtn.addEventListener('click', function () {
        var nodeEl = root.querySelector('#progress-node');
        var pctEl = root.querySelector('#progress-pct');
        var noteEl = root.querySelector('#progress-note');
        resToast(api, api.actions.reportNodeProgress(nodeEl ? nodeEl.value : '', pctEl ? pctEl.value : '', noteEl ? noteEl.value : ''), '进度已记录');
      });
    }
    function fieldVal(sel) {
      var el = root.querySelector(sel);
      return el ? el.value : '';
    }
    var reportBtn = root.querySelector('[data-action="add-report"]');
    if (reportBtn) {
      reportBtn.addEventListener('click', function () {
        var res = api.actions.addDailyReport({
          date: fieldVal('#report-date'), weather: fieldVal('#report-weather'), trade: fieldVal('#report-trade'),
          workers: fieldVal('#report-workers'), equipment: fieldVal('#report-equipment'),
          work: fieldVal('#report-work'), issue: fieldVal('#report-issue')
        });
        resToast(api, res, '施工日报已保存');
      });
    }
    onAll('[data-report-remove]', 'click', function (el) {
      resToast(api, api.actions.removeDailyReport(el.getAttribute('data-report-remove')), '已删除日报');
    });
    var useBtn = root.querySelector('[data-action="add-use"]');
    if (useBtn) {
      useBtn.addEventListener('click', function () {
        var res = api.actions.addMaterialUse({ purchaseId: fieldVal('#use-purchase'), qty: fieldVal('#use-qty'), date: fieldVal('#use-date') });
        resToast(api, res, '已登记材料消耗');
      });
    }
    onAll('[data-use-remove]', 'click', function (el) {
      resToast(api, api.actions.removeMaterialUse(el.getAttribute('data-use-remove')), '已删除消耗记录');
    });
    var ratesBtn = root.querySelector('[data-action="save-rates"]');
    if (ratesBtn) {
      ratesBtn.addEventListener('click', function () {
        var laborEl = root.querySelector('#rate-labor');
        var equEl = root.querySelector('#rate-equipment');
        var material = {};
        Array.prototype.forEach.call(root.querySelectorAll('[data-rate-material]'), function (el) {
          material[el.getAttribute('data-rate-material')] = el.value;
        });
        var res = api.actions.setBuildRates({ labor: laborEl ? laborEl.value : '', equipment: equEl ? equEl.value : '', material: material });
        resToast(api, res, '单价已保存');
      });
    }
    var acceptBtn = root.querySelector('[data-action="accept-build"]');
    if (acceptBtn) {
      acceptBtn.addEventListener('click', function () {
        var res = api.actions.acceptBuild({ by: fieldVal('#accept-by'), note: fieldVal('#accept-note') });
        resToast(api, res, '已提交竣工验收申请，等待客户确认');
      });
    }
    onAll('[data-issue-toggle]', 'click', function (el) {
      var id = el.getAttribute('data-issue-toggle');
      var cur = null;
      (api.state.onsiteIssues || []).forEach(function (x) { if (x.id === id) cur = x; });
      if (!cur) { api.ui.toast('没有找到这条现场问题。', 'error'); return; }
      var next = cur.status === 'fixed' ? 'open' : 'fixed';
      resToast(api, api.actions.setSiteIssueStatus(id, next), next === 'fixed' ? '已标记为已整改' : '已重新打开');
    });
    onAll('[data-issue-remove]', 'click', function (el) {
      resToast(api, api.actions.removeSiteIssue(el.getAttribute('data-issue-remove')), '已删除现场问题');
    });
    onAll('[data-work-item]', 'click', function (el) {
      var parts = String(el.getAttribute('data-work-item') || '').split(':');
      resToast(api, api.actions.toggleWorkItem(parts[0], parts[1]), '施工项已更新');
    });

    /* ----- v1.11：客户验收（逐节点 + 竣工验收）与下一步引导 ----- */
    Array.prototype.forEach.call(root.querySelectorAll('[data-action="confirm-node-accept"]'), function (btn) {
      btn.addEventListener('click', function () {
        var nid = btn.getAttribute('data-node');
        var noteEl = root.querySelector('[data-accept-note="' + nid + '"]');
        var res = api.actions.confirmNodeAccept(nid, { note: noteEl ? noteEl.value : '' });
        if (res && res.ok) api.ui.toast('已确认验收');
        else api.ui.toast((res && res.error) || '验收失败', 'error');
      });
    });
    Array.prototype.forEach.call(root.querySelectorAll('[data-action="reject-node-accept"]'), function (btn) {
      btn.addEventListener('click', function () {
        var nid = btn.getAttribute('data-node');
        var noteEl = root.querySelector('[data-accept-note="' + nid + '"]');
        var note = noteEl ? noteEl.value.trim() : '';
        if (!note) { api.ui.toast('退回返工需要先写明原因（填在验收备注里）。', 'error'); if (noteEl) noteEl.focus(); return; }
        var res = api.actions.rejectNodeAccept(nid, { note: note });
        if (res && res.ok) api.ui.toast('已退回返工');
        else api.ui.toast((res && res.error) || '退回失败', 'error');
      });
    });
    var cba = root.querySelector('[data-action="confirm-build-accept"]');
    if (cba) cba.addEventListener('click', function () {
      var noteEl = root.querySelector('[data-accept-final-note]');
      var res = api.actions.confirmBuildAccept({ note: noteEl ? noteEl.value : '' });
      if (res && res.ok) api.ui.toast('已确认竣工验收');
      else api.ui.toast((res && res.error) || '确认失败', 'error');
    });
    var rba = root.querySelector('[data-action="reject-build-accept"]');
    if (rba) rba.addEventListener('click', function () {
      var noteEl = root.querySelector('[data-accept-final-note]');
      var note = noteEl ? noteEl.value.trim() : '';
      if (!note) { api.ui.toast('退回竣工验收需要先写明原因（填在验收备注里）。', 'error'); if (noteEl) noteEl.focus(); return; }
      var res = api.actions.rejectBuildAccept({ note: note });
      if (res && res.ok) api.ui.toast('已退回竣工验收申请');
      else api.ui.toast((res && res.error) || '退回失败', 'error');
    });
    Array.prototype.forEach.call(root.querySelectorAll('[data-build-next-jump]'), function (btn) {
      btn.addEventListener('click', function () {
        var target = root.querySelector(btn.getAttribute('data-build-next-jump'));
        if (target && target.scrollIntoView) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    });
  }

  // v1.6：施工门禁 —— 未现场确认 → 去现场核查；已现场确认未签合同 → 去合同；合同生效才显示施工单。
  function renderGate(root, api) {
    var ui = api.ui;
    var state = api.state;
    activeTab = null;
    activeTabCode = '';
    var onsiteDone = state.onsiteConfirmed === true && !!state.build;
    var signed = !!(state.contract && state.contract.status === 'signed');
    var badge = !state.order ? '尚未下单' : (!onsiteDone ? '已下单 · 待现场确认' : '已现场确认 · 待签合同');
    var title = !onsiteDone ? '现场确认后，生成施工单' : '先签合同，再进施工';
    var hint = !onsiteDone
      ? '施工单在「确认现场核查结果」那一刻生成：采购项从已确认的报价行派生，12 道标准工序按顺序排好。'
      : '合同由装修业务员在现场确认后生成，客户签甲方、业务员签乙方；合同生效后才能进入施工。';
    var btn = !onsiteDone
      ? '<button class="b18-btn b18-btn-primary" type="button" data-action="go-onsite">去现场确认 ' + ARROW + '</button>'
      : '<button class="b18-btn b18-btn-primary" type="button" data-action="go-contract">去签合同 ' + ARROW + '</button>';
    root.innerHTML =
      '<div class="b18-page build-page">' +
        '<header class="b18-page-head build-head">' +
          '<div>' +
            '<p class="eyebrow">08 · 施工</p>' +
            '<h1>' + title + '</h1>' +
            '<p class="lede">下单 → 现场确认 → 合同签订 → 施工：采购项（柜子、瓷砖、涂料…）进场，12 道工序依次开工，进度推进，最后完工。</p>' +
          '</div>' +
          '<span class="b18-badge b18-badge-info build-gate-badge">' + badge + '</span>' +
        '</header>' +
        '<section class="b18-card build-gate" aria-labelledby="build-gate-title">' +
          '<h2 class="b18-section-title" id="build-gate-title">还没有施工单</h2>' +
          '<p class="b18-hint">' + hint + '</p>' +
          '<div class="b18-actions build-gate-actions">' +
            btn +
            '<button class="b18-btn b18-btn-ghost" type="button" data-action="go-quote">看暂估单</button>' +
          '</div>' +
        '</section>' +
      '</div>';
    bind(root, api);
  }

  function buyRowHtml(p, nodeNames, ui, canBuy) {
    var lock = canBuy ? '' : ' disabled';
    var st = BUY_STATUS[p.status] || BUY_STATUS.todo;
    var qtyText = p.qty + ' ' + (p.unit || '项');
    var stateHtml = '<span class="b18-badge ' + st.cls + '">' + st.label + '</span>';
    var act = '';
    if (p.status === 'todo') {
      act = '<button class="b18-btn b18-btn-sm b18-btn-primary" type="button" data-buy-order="' + ui.esc(p.id) + '"' + lock + '>下单</button>';
    } else if (p.status === 'ordered') {
      act = '<div class="buy-receive">' +
        '<label class="sr-only" for="arrived-' + ui.esc(p.id) + '">到货数量（' + ui.esc(p.unit) + '）</label>' +
        '<input class="b18-input buy-input" id="arrived-' + ui.esc(p.id) + '" data-arrived-qty="' + ui.esc(p.id) + '" type="number" inputmode="decimal" min="0" step="any" value="' + ui.esc(p.qty) + '">' +
        '<span class="buy-unit">' + ui.esc(p.unit) + '</span>' +
        '<button class="b18-btn b18-btn-sm b18-btn-primary" type="button" data-buy-receive="' + ui.esc(p.id) + '"' + lock + '>登记到货</button>' +
      '</div>';
    } else if (p.status === 'arrived') {
      var arrived = p.arrivedQty == null ? '' : ('实到 ' + p.arrivedQty + ' ' + ui.esc(p.unit));
      var short = p.shortfall > 0 ? '<span class="buy-short">缺 ' + ui.esc(p.shortfall) + ' ' + ui.esc(p.unit) + '，补足后才能验收</span>' : '';
      // 短少时允许分批补到：输入本次补到的数量（已按剩余缺口预填），累计不能超过采购量。
      var more = p.shortfall > 0
        ? '<div class="buy-receive buy-receive--more">' +
            '<label class="sr-only" for="more-' + ui.esc(p.id) + '">本次补到数量（' + ui.esc(p.unit) + '）</label>' +
            '<input class="b18-input buy-input" id="more-' + ui.esc(p.id) + '" data-arrived-qty="' + ui.esc(p.id) + '" type="number" inputmode="decimal" min="0" step="any" max="' + ui.esc(p.shortfall) + '" value="' + ui.esc(p.shortfall) + '">' +
            '<span class="buy-unit">' + ui.esc(p.unit) + '</span>' +
            '<button class="b18-btn b18-btn-sm b18-btn-ghost" type="button" data-buy-receive="' + ui.esc(p.id) + '"' + lock + '>补登记到货</button>' +
          '</div>'
        : '';
      act = '<div class="buy-arrived">' +
        '<span class="buy-arrived-qty b18-num">' + arrived + '</span>' + short + more +
        '<button class="b18-btn b18-btn-sm b18-btn-primary" type="button" data-buy-accept="' + ui.esc(p.id) + '"' + (p.shortfall > 0 || !canBuy ? ' disabled' : '') + '>验收入场</button>' +
      '</div>';
    } else {
      act = '<span class="buy-ok">' + ICON_CHECK + ' 已进场 · ' + ui.esc(ui.when(p.acceptedAt)) + '</span>';
    }
    return '<li class="buy-row buy-row--' + ui.esc(p.status) + '" data-buy-row="' + ui.esc(p.id) + '">' +
      '<div class="buy-main">' +
        '<span class="buy-material">' + ui.esc(p.material) + '</span>' +
        '<span class="buy-sub">用于「' + ui.esc(nodeNames[p.nodeId] || p.nodeId) + '」 · 来源：' + ui.esc(p.source || '报价行') + '</span>' +
      '</div>' +
      '<div class="buy-qty b18-num">' + ui.esc(qtyText) + '</div>' +
      '<div class="buy-state">' + stateHtml + '</div>' +
      '<div class="buy-act">' + act + '</div>' +
    '</li>';
  }

  function purchasePanel(view, ui, manage) {
    var nodeNames = {};
    view.nodes.forEach(function (n) { nodeNames[n.id] = n.name; });
    var list = view.purchase.map(function (p) { return buyRowHtml(p, nodeNames, ui, manage); }).join('');
    return '<section class="b18-card build-panel" data-build-panel="purchase" role="tabpanel" aria-label="采购 · 进场">' +
      '<div class="build-panel-head">' +
        '<h2 class="b18-section-title">采购 · 进场</h2>' +
        '<span class="b18-badge ' + (view.accepted === view.purchaseTotal ? 'b18-badge-ok' : 'b18-badge-pending') + '">已进场 ' + view.accepted + ' / ' + view.purchaseTotal + '</span>' +
      '</div>' +
      '<p class="b18-hint">采购项由已确认的报价行（材料名 × 数量）派生，不进金额。状态逐级推进：待采购 → 已下单 → 已到货 → 已进场；实到少于采购量时标「缺」，补足后才能验收。</p>' +
      (view.purchase.length
        ? '<ul class="buy-list">' + list + '</ul>'
        : '<p class="b18-hint build-empty-line">这份施工单没有已定价的采购项：先回暂估单给项目填好数量与单价，再现场确认。</p>') +
    '</section>';
  }

  function nodeNeedsHtml(nodeId, view, ui) {
    var items = view.purchase.filter(function (p) { return p.nodeId === nodeId; });
    if (!items.length) return '';
    var ok = items.filter(function (p) { return p.status === 'accepted'; }).length;
    return '<p class="node-needs">需要 ' + ui.esc(items.map(function (p) { return p.material + ' ' + p.qty + ' ' + p.unit; }).join('、')) + ' · 已进场 ' + ok + ' / ' + items.length + '</p>';
  }

  function workItemsHtml(n, ui, manage) {
    if (n.status === 'todo' || !n.items || !n.items.length) return '';
    var lis = n.items.map(function (it) {
      var cls = 'work-item' + (it.done ? ' is-done' : '');
      var dis = (n.status === 'done' || !manage) ? ' disabled' : '';
      return '<li><button class="' + cls + '" type="button" data-work-item="' + ui.esc(n.id + ':' + it.id) + '" aria-pressed="' + (it.done ? 'true' : 'false') + '"' + dis + '>' +
        '<span class="work-item-box" aria-hidden="true">' + (it.done ? '✓' : '') + '</span><span>' + ui.esc(it.name) + '</span></button></li>';
    }).join('');
    return '<ul class="work-items" aria-label="' + ui.esc(n.name) + ' 施工项">' + lis + '</ul>' +
      '<p class="work-items-count">施工项 ' + n.itemsDone + ' / ' + n.itemsTotal + ' · 节点进度 ' + n.pct + '%</p>';
  }

  function nodesPanel(view, ui, manage) {
    var rows = view.nodes.map(function (n, i) {
      var act = '';
      if (n.status === 'todo') {
        var btnLabel = n.ready ? '开始施工' : '未满足开工条件';
        act = '<button class="b18-btn b18-btn-sm ' + (n.ready ? 'b18-btn-primary' : 'b18-btn-ghost') + '" type="button" data-node-start="' + ui.esc(n.id) + '"' + ((n.ready && manage) ? '' : ' disabled') + '>' + btnLabel + '</button>';
      } else if (n.status === 'doing') {
        act = '<button class="b18-btn b18-btn-sm b18-btn-primary" type="button" data-node-finish="' + ui.esc(n.id) + '"' + (manage ? '' : ' disabled') + '>完成节点</button>';
      } else {
        act = '<span class="node-done">' + ICON_CHECK + ' 完成于 ' + ui.esc(ui.when(n.doneAt)) + '</span>';
      }
      var timeBits = [];
      if (n.startedAt) timeBits.push('开始 ' + ui.when(n.startedAt));
      if (n.doneAt) timeBits.push('完成 ' + ui.when(n.doneAt));
      if (n.acceptAt) timeBits.push('客户验收 ' + ui.when(n.acceptAt));
      return '<li class="node-row node-row--' + ui.esc(n.status) + (n.ready ? ' node-row--ready' : '') + '" data-node="' + ui.esc(n.id) + '">' +
        '<span class="node-seq b18-num">' + (i + 1 < 10 ? '0' : '') + (i + 1) + '</span>' +
        '<div class="node-main">' +
          '<div class="node-head"><span class="node-name">' + ui.esc(n.name) + '</span><span class="b18-badge ' + nodeStatusCls(n) + '">' + ui.esc(nodeStatusText(n)) + '</span></div>' +
          nodeNeedsHtml(n.id, view, ui) +
          (n.reasons.length ? '<p class="node-reasons">' + ui.esc(n.reasons.join('；')) + '</p>' : '') +
          (timeBits.length ? '<p class="node-time">' + ui.esc(timeBits.join(' · ')) + '</p>' : '') +
          (n.note ? '<p class="node-note">节点备注：' + ui.esc(n.note) + '</p>' : '') +
          (n.accepted ? '<p class="node-accepted">客户已验收：' + ui.esc(n.acceptBy || '业主') + (n.acceptNote ? ' · ' + ui.esc(n.acceptNote) : '') + '</p>' : '') +
          (n.rejectNote && n.status !== 'done' ? '<p class="node-rejected">客户退回原因：' + ui.esc(n.rejectNote) + '</p>' : '') +
          workItemsHtml(n, ui, manage) +
        '</div>' +
        '<div class="node-act">' + act + '</div>' +
      '</li>';
    }).join('');
    var todoWaiting = view.nodes.filter(function (n) { return n.status === 'todo' && !n.ready; }).length;
    var hint = view.finishedAt
      ? '全部节点已完成，施工单已完工。'
      : (todoWaiting ? '「未开始」的节点还缺条件：等采购项进场，或等前一个节点完成。采购项在「采购 · 进场」页签推进。' : '当前可开工的节点已标「可开工」，点「开始施工」→「完成节点」推进。');
    return '<section class="b18-card build-panel" data-build-panel="nodes" role="tabpanel" aria-label="施工节点">' +
      '<div class="build-panel-head">' +
        '<h2 class="b18-section-title">施工节点</h2>' +
        '<span class="b18-badge ' + (view.finishedAt ? 'b18-badge-ok' : 'b18-badge-info') + '">已完成 ' + view.done + ' / ' + view.total + '</span>' +
      '</div>' +
      '<ol class="node-list">' + rows + '</ol>' +
      '<p class="b18-hint">' + ui.esc(hint) + '</p>' +
    '</section>';
  }

/* ---------- v1.5：进度页签（当前阶段 / 甘特 / S 曲线 / 进度填报 / 日报 / 材料 / 成本 / 验收） ---------- */

  function ymdToday(api) {
    return (api.quote && api.quote.build && api.quote.build.ymd) ? api.quote.build.ymd() : '';
  }

  function resToast(api, res, okMsg) {
    if (res && res.ok) api.ui.toast(okMsg);
    else api.ui.toast((res && res.error) || '操作失败', 'error');
  }

  function catLabel(list, id) {
    for (var i = 0; i < (list || []).length; i++) if (list[i][0] === id) return list[i][1];
    return '';
  }

  // 当前阶段 / 下一步 / 预计完工：当前 = 施工中的节点，没有则取第一个未完成节点。
  function nowBlock(view, ui) {
    var nodes = view.nodes;
    var cur = null;
    var i;
    for (i = 0; i < nodes.length; i++) if (nodes[i].status === 'doing') { cur = nodes[i]; break; }
    if (!cur) for (i = 0; i < nodes.length; i++) if (nodes[i].status !== 'done') { cur = nodes[i]; break; }
    var curIdx = cur ? nodes.indexOf(cur) : -1;
    var next = null;
    for (i = curIdx + 1; i < nodes.length; i++) if (nodes[i].status !== 'done') { next = nodes[i]; break; }
    var expected = '';
    if (view.finishedAt) {
      expected = B18.quote.build.ymd(view.finishedAt);
    } else {
      nodes.forEach(function (n) { if (n.status !== 'done' && n.planEnd && (!expected || n.planEnd > expected)) expected = n.planEnd; });
      if (!expected) nodes.forEach(function (n) { if (n.planEnd && n.planEnd > expected) expected = n.planEnd; });
    }
    var lateCount = nodes.filter(function (n) { return n.lateDays > 0; }).length;
    var curText = cur ? (ui.esc(cur.name) + ' · ' + cur.pct + '%') : (view.finishedAt ? '全部节点已完成' : '—');
    var curSub = cur ? (cur.status === 'doing' ? '施工中' : '待开始') : (view.acceptedAt ? '已竣工验收' : (view.finishedAt ? '待竣工验收' : ''));
    var nextText = next ? ui.esc(next.name) : (view.finishedAt ? '竣工验收' : '—');
    var nextSub = next ? (next.ready ? '可开工' : ui.esc(next.reasons.join('；'))) : (view.acceptedAt ? '已完成' : (view.finishedAt ? '待登记' : ''));
    return '<div class="now-grid" data-build-now>' +
      '<div class="now-cell"><span class="now-cap">当前阶段</span><strong class="now-val">' + curText + '</strong><span class="now-sub">' + curSub + '</span></div>' +
      '<div class="now-cell"><span class="now-cap">下一步</span><strong class="now-val">' + nextText + '</strong><span class="now-sub">' + nextSub + '</span></div>' +
      '<div class="now-cell"><span class="now-cap">' + (view.finishedAt ? '实际完工' : '预计完工') + '</span><strong class="now-val b18-num">' + ui.esc(expected || '待排计划') + '</strong><span class="now-sub">' + (view.finishedAt ? (view.acceptedAt ? '已验收' : '待验收') : (lateCount ? lateCount + ' 个节点逾期' : '按计划进行')) + '</span></div>' +
    '</div>';
  }

  var GANTT_COL = 22;

  // 甘特图：固定列宽 22px/天，外层横向滚动；计划条 + 实际条（实际条内填充 = 节点 pct）+ 今日竖线。
  // 复杂度 O(节点数 × 天数) 只在节点行数上拼字符串，天数最多 150 列（buildView 已截断）。
  function ganttBlock(view, ui) {
    var g = view.gantt;
    var n = g.days.length;
    var width = n * GANTT_COL;
    var todayLeft = g.todayIndex >= 0 ? g.todayIndex * GANTT_COL : -1;
    function clampIdx(v) { return v < 0 ? -1 : (v > n - 1 ? n - 1 : v); }
    function todayLine() {
      return todayLeft >= 0 ? '<span class="gantt-today" style="left:' + todayLeft + 'px"></span>' : '';
    }
    var head = '';
    for (var i = 0; i < n; i++) {
      var lab = '';
      if (i === 0 || i === n - 1 || i % 7 === 0) lab = g.days[i].slice(5);
      head += '<span class="gantt-day' + (i === g.todayIndex ? ' is-today' : '') + '" style="left:' + (i * GANTT_COL) + 'px;width:' + GANTT_COL + 'px">' + (lab ? ui.esc(lab) : '') + '</span>';
    }
    var headRow = '<li class="gantt-row gantt-row--head"><span class="gantt-name">节点 · 日期</span><div class="gantt-track" style="width:' + width + 'px">' + head + todayLine() + '</div></li>';
    var rows = g.rows.map(function (r) {
      var plan = '';
      var actual = '';
      if (r.planFrom >= 0 && r.planTo >= r.planFrom) {
        var pf = clampIdx(r.planFrom);
        var pt = clampIdx(r.planTo);
        if (pt >= pf) plan = '<span class="gantt-plan" style="left:' + (pf * GANTT_COL) + 'px;width:' + ((pt - pf + 1) * GANTT_COL) + 'px"></span>';
      }
      if (r.status === 'done' && r.actualFrom >= 0 && r.actualTo >= 0) {
        var df = clampIdx(r.actualFrom);
        var dt = clampIdx(r.actualTo >= r.actualFrom ? r.actualTo : r.actualFrom);
        if (dt >= df) actual = '<span class="gantt-actual" style="left:' + (df * GANTT_COL) + 'px;width:' + ((dt - df + 1) * GANTT_COL) + 'px"><i style="width:100%"></i></span>';
      } else if (r.status === 'doing' && r.actualFrom >= 0) {
        var sf = clampIdx(r.actualFrom);
        var st = g.todayIndex >= sf ? clampIdx(g.todayIndex) : sf;
        if (st >= sf) actual = '<span class="gantt-actual" style="left:' + (sf * GANTT_COL) + 'px;width:' + ((st - sf + 1) * GANTT_COL) + 'px"><i style="width:' + r.pct + '%"></i></span>';
      }
      return '<li class="gantt-row" data-gantt-node="' + ui.esc(r.id) + '" data-gantt-pct="' + r.pct + '">' +
        '<span class="gantt-name">' + ui.esc(r.name) + '<em class="gantt-pct">' + r.pct + '%</em></span>' +
        '<div class="gantt-track" style="width:' + width + 'px">' + plan + actual + todayLine() + '</div>' +
      '</li>';
    }).join('');
    var legend = '<div class="gantt-legend">' +
      '<span class="gantt-lg gantt-lg--plan"><i></i>计划</span>' +
      '<span class="gantt-lg gantt-lg--actual"><i></i>实际（填充 = 节点进度）</span>' +
      '<span class="gantt-lg gantt-lg--today"><i></i>今日' + (g.todayIndex >= 0 ? ' ' + ui.esc(g.days[g.todayIndex]) : '') + '</span>' +
    '</div>';
    var planRows = view.nodes.map(function (nd) {
      var actualTxt = nd.actualStart ? ('实际 ' + nd.actualStart + (nd.actualEnd ? ' → ' + nd.actualEnd : ' → 进行中')) : '尚未开始';
      var flag = nd.lateDays > 0
        ? '<span class="plan-late">逾期 ' + nd.lateDays + ' 天</span>'
        : '<span class="plan-ok">' + (nd.status === 'done' ? '按计划完成' : '正常') + '</span>';
      return '<li class="plan-row" data-plan-row="' + ui.esc(nd.id) + '">' +
        '<span class="plan-name">' + ui.esc(nd.name) + '</span>' +
        '<label class="plan-field"><span>计划开始</span><input class="b18-input plan-date" type="date" data-plan-start="' + ui.esc(nd.id) + '" value="' + ui.esc(nd.planStart) + '"></label>' +
        '<label class="plan-field"><span>计划完成</span><input class="b18-input plan-date" type="date" data-plan-end="' + ui.esc(nd.id) + '" value="' + ui.esc(nd.planEnd) + '"></label>' +
        '<span class="plan-meta b18-num">' + nd.planDays + ' 天</span>' +
        '<span class="plan-meta">' + ui.esc(actualTxt) + '</span>' +
        flag +
      '</li>';
    }).join('');
    return '<div class="gantt-wrap" data-build-gantt>' +
      '<div class="gantt-scroll"><ul class="gantt">' + headRow + rows + '</ul></div>' +
      legend +
      '<ul class="plan-list">' + planRows + '</ul>' +
      '<p class="b18-hint">计划日期可改：单节点 1–90 天，日期范围在施工单生成日 −30 天到 +120 天之间；改完立即重排甘特图与 S 曲线。</p>' +
    '</div>';
  }

  // S 曲线：内联 SVG（viewBox 640×220），计划线 / 实际线 / 今日竖线 / 0-50-100% 网格。
  function curveBlock(view, ui) {
    var c = view.curve;
    var n = c.dates.length;
    var L = 44, R = 620, T = 16, B = 180;
    function x(i) { return n <= 1 ? L : L + (R - L) * i / (n - 1); }
    function y(p) { return B - (B - T) * (Math.max(0, Math.min(100, p)) / 100); }
    function pts(arr) {
      var out = '';
      for (var i = 0; i < n; i++) {
        if (arr[i] == null) continue;
        out += (out ? ' ' : '') + x(i).toFixed(1) + ',' + y(arr[i]).toFixed(1);
      }
      return out;
    }
    var grid = '';
    [0, 50, 100].forEach(function (p) {
      grid += '<line x1="' + L + '" y1="' + y(p) + '" x2="' + R + '" y2="' + y(p) + '" class="curve-grid"/>' +
        '<text x="' + (L - 6) + '" y="' + (y(p) + 4) + '" class="curve-axis" text-anchor="end">' + p + '%</text>';
    });
    var todayX = (n === view.gantt.days.length && view.gantt.todayIndex >= 0) ? x(view.gantt.todayIndex) : null;
    var planPts = pts(c.plan);
    var actPts = pts(c.actual);
    var trend = c.delta > 0 ? '领先 ' + c.delta + '%' : (c.delta < 0 ? '落后 ' + Math.abs(c.delta) + '%' : '与计划持平');
    var cls = c.delta > 0 ? 'is-ahead' : (c.delta < 0 ? 'is-behind' : '');
    return '<div class="curve-wrap" data-build-curve>' +
      '<div class="curve-head"><span class="curve-now ' + cls + '">实际 ' + c.actualToday + '% · 计划 ' + c.planToday + '% · ' + trend + '</span></div>' +
      '<div class="curve-scroll"><svg class="curve-svg" viewBox="0 0 640 220" role="img" aria-label="计划与实际进度 S 曲线">' +
        grid +
        '<line x1="' + L + '" y1="' + T + '" x2="' + L + '" y2="' + B + '" class="curve-axis-line"/>' +
        '<line x1="' + L + '" y1="' + B + '" x2="' + R + '" y2="' + B + '" class="curve-axis-line"/>' +
        (todayX != null ? '<line x1="' + todayX.toFixed(1) + '" y1="' + T + '" x2="' + todayX.toFixed(1) + '" y2="' + B + '" class="curve-today"/>' : '') +
        '<polyline class="curve-plan" points="' + planPts + '"/>' +
        (actPts ? '<polyline class="curve-actual" points="' + actPts + '"/>' : '') +
        '<text x="' + (L + 4) + '" y="' + (B + 20) + '" class="curve-axis">' + ui.esc(c.dates[0] || '') + '</text>' +
        '<text x="' + (R - 4) + '" y="' + (B + 20) + '" class="curve-axis" text-anchor="end">' + ui.esc(c.dates[n - 1] || '') + '</text>' +
      '</svg></div>' +
      '<div class="curve-legend"><span class="curve-lg curve-lg--plan"><i></i>计划累计</span><span class="curve-lg curve-lg--actual"><i></i>实际累计</span><span class="curve-lg curve-lg--today"><i></i>今日</span></div>' +
    '</div>';
  }

  // 节点进度填报：只列施工中的节点；1–99 整数；做到 100% 走「完成节点」。
  function progressBlock(view, ui) {
    var doing = view.nodes.filter(function (n) { return n.status === 'doing'; });
    var opts = doing.map(function (n) { return '<option value="' + ui.esc(n.id) + '">' + ui.esc(n.name) + '（当前 ' + n.pct + '%）</option>'; }).join('');
    var form = doing.length
      ? '<div class="build-form-grid">' +
          '<label class="build-field"><span>施工节点</span><select class="b18-input" id="progress-node">' + opts + '</select></label>' +
          '<label class="build-field"><span>当前完成（1–99%）</span><input class="b18-input" id="progress-pct" type="number" inputmode="numeric" min="1" max="99" step="1" placeholder="如 60"></label>' +
          '<label class="build-field build-field--wide"><span>说明（选填）</span><input class="b18-input" id="progress-note" type="text" maxlength="120" placeholder="如 墙面基层清理完成，阴角找平"></label>' +
          '<button class="b18-btn b18-btn-sm b18-btn-primary" type="button" data-action="report-progress">填报进度</button>' +
        '</div>'
      : '<p class="b18-hint">先在「施工节点」页签点「开始施工」，再回来填报节点进度。</p>';
    var list = view.entries.length
      ? '<ol class="progress-log">' + view.entries.map(function (e) {
          return '<li class="progress-log-item progress-log-item--' + ui.esc(e.type) + '"><span class="progress-log-time">' + ui.esc(ui.when(e.at)) + '</span><span class="progress-log-text">' + ui.esc(e.text) + '</span></li>';
        }).join('') + '</ol>'
      : '<p class="b18-hint">还没有进度记录。</p>';
    return '<div data-build-report>' + form + list + '</div>';
  }

  // 现场待整改（onsiteIssues）：施工阶段能直接标记整改 / 重新打开 / 删除。
  function buildIssuesBlock(state, ui) {
    var list = Array.isArray(state.onsiteIssues) ? state.onsiteIssues : [];
    var map = { normal: '一般', important: '重要', urgent: '紧急' };
    if (!list.length) return '<p class="b18-hint">现场核查没有记录待整改问题。</p>';
    return '<ul class="issue-list build-issue-list">' + list.map(function (it) {
      var fixed = it.status === 'fixed';
      return '<li class="issue-row' + (fixed ? ' is-fixed' : '') + '" data-issue-id="' + ui.esc(it.id) + '">' +
        '<span class="issue-level issue-level--' + ui.esc(it.level) + '">' + ui.esc(map[it.level] || '一般') + '</span>' +
        '<div class="issue-main">' +
          '<strong class="issue-title">' + ui.esc(it.title) + '</strong>' +
          '<span class="issue-meta">' + ui.esc([it.place, fixed ? '已整改' : '待整改'].filter(Boolean).join(' · ')) + '</span>' +
          (it.note ? '<span class="issue-note">' + ui.esc(it.note) + '</span>' : '') +
        '</div>' +
        '<div class="issue-acts">' +
          '<button class="b18-btn b18-btn-sm ' + (fixed ? 'b18-btn-ghost' : 'b18-btn-primary') + '" type="button" data-issue-toggle="' + ui.esc(it.id) + '">' + (fixed ? '重新打开' : '标记已整改') + '</button>' +
          '<button class="b18-btn b18-btn-sm b18-btn-ghost" type="button" data-issue-remove="' + ui.esc(it.id) + '">删除</button>' +
        '</div>' +
      '</li>';
    }).join('') + '</ul>';
  }

  function dailyBlock(view, ui, api, today) {
    var weathers = api.catalog.REPORT_WEATHER || [];
    var wmap = {};
    weathers.forEach(function (w) { wmap[w[0]] = w[1]; });
    var opts = weathers.map(function (w) { return '<option value="' + ui.esc(w[0]) + '">' + ui.esc(w[1]) + '</option>'; }).join('');
    var list = view.reports.length
      ? '<ul class="report-list">' + view.reports.map(function (r) {
          return '<li class="report-item" data-report-id="' + ui.esc(r.id) + '">' +
            '<div class="report-top"><strong class="b18-num">' + ui.esc(r.date) + '</strong>' +
              '<span class="report-tag">' + ui.esc(wmap[r.weather] || r.weather) + '</span>' +
              '<span class="report-tag">' + ui.esc(r.trade || '施工') + '</span>' +
              '<span class="report-tag b18-num">' + r.workers + ' 人</span>' +
              (r.equipment ? '<span class="report-tag b18-num">' + r.equipment + ' 台班</span>' : '') +
              '<button class="report-del" type="button" data-report-remove="' + ui.esc(r.id) + '" aria-label="删除这条日报">删除</button></div>' +
            '<p class="report-work">' + ui.esc(r.work) + '</p>' +
            (r.issue ? '<p class="report-issue">问题：' + ui.esc(r.issue) + '</p>' : '') +
          '</li>';
        }).join('') + '</ul>'
      : '<p class="b18-hint">还没有施工日报。</p>';
    return '<div data-build-daily>' +
      '<div class="build-form-grid">' +
        '<label class="build-field"><span>日期</span><input class="b18-input" id="report-date" type="date" value="' + ui.esc(today) + '"></label>' +
        '<label class="build-field"><span>天气</span><select class="b18-input" id="report-weather">' + opts + '</select></label>' +
        '<label class="build-field"><span>工种</span>' + B18.pick.field({ id: 'report-trade', className: 'b18-input', maxlength: 20, placeholder: '如 油漆工（可点选）', presets: 'reportTrade', attrs: 'aria-label="工种"' }) + '</label>' +
        '<label class="build-field"><span>出勤人数</span><input class="b18-input" id="report-workers" type="number" inputmode="numeric" min="0" max="99" step="1" placeholder="0–99"></label>' +
        '<label class="build-field"><span>设备台班</span><input class="b18-input" id="report-equipment" type="number" min="0" max="99" step="0.5" placeholder="选填"></label>' +
        '<label class="build-field build-field--wide"><span>今日完成</span>' + B18.pick.field({ id: 'report-work', className: 'b18-input', maxlength: 200, placeholder: '今日完成的施工内容（必填，可点选）', presets: 'reportWork', attrs: 'aria-label="今日完成"' }) + '</label>' +
        '<label class="build-field build-field--wide"><span>问题 / 备注（选填）</span>' + B18.pick.field({ id: 'report-issue', className: 'b18-input', maxlength: 120, placeholder: '遇到的问题或需要协调的事项（可点选）', presets: 'reportIssue', attrs: 'aria-label="问题 / 备注"' }) + '</label>' +
        '<button class="b18-btn b18-btn-sm b18-btn-primary" type="button" data-action="add-report">保存日报</button>' +
      '</div>' + list +
    '</div>';
  }

  // 材料消耗：只有已验收入场的采购项才能登记消耗，累计不能超过采购量（actions 里校验）。
  function materialsBlock(view, ui, today) {
    var sum = view.materialSummary;
    var byId = {};
    sum.forEach(function (m) { byId[m.id] = m; });
    var table = sum.length
      ? '<div class="table-scroll"><table class="use-table"><thead><tr><th>材料</th><th>采购量</th><th>进场</th><th>已消耗</th><th>剩余</th></tr></thead><tbody>' +
          sum.map(function (m) {
            return '<tr data-material-row="' + ui.esc(m.id) + '"><th scope="row">' + ui.esc(m.material) + '</th>' +
              '<td class="b18-num">' + ui.esc(m.qty) + ' ' + ui.esc(m.unit) + '</td>' +
              '<td>' + (m.accepted ? '<span class="b18-badge b18-badge-ok">已进场</span>' : '<span class="b18-badge b18-badge-pending">未进场</span>') + '</td>' +
              '<td class="b18-num">' + ui.esc(m.used) + ' ' + ui.esc(m.unit) + '</td>' +
              '<td class="b18-num">' + ui.esc(m.left) + ' ' + ui.esc(m.unit) + '</td></tr>';
          }).join('') + '</tbody></table></div>'
      : '<p class="b18-hint">这份施工单没有采购项。</p>';
    var accepted = view.purchase.filter(function (p) { return p.status === 'accepted'; });
    var opts = accepted.map(function (p) {
      var m = byId[p.id];
      return '<option value="' + ui.esc(p.id) + '">' + ui.esc(p.material) + '（剩 ' + (m ? m.left : p.qty) + ' ' + ui.esc(p.unit) + '）</option>';
    }).join('');
    var form = accepted.length
      ? '<div class="build-form-grid">' +
          '<label class="build-field"><span>采购项</span><select class="b18-input" id="use-purchase">' + opts + '</select></label>' +
          '<label class="build-field"><span>消耗数量</span><input class="b18-input" id="use-qty" type="number" inputmode="decimal" min="0" step="any" placeholder="如 12"></label>' +
          '<label class="build-field"><span>日期</span><input class="b18-input" id="use-date" type="date" value="' + ui.esc(today) + '"></label>' +
          '<button class="b18-btn b18-btn-sm b18-btn-primary" type="button" data-action="add-use">登记消耗</button>' +
        '</div>'
      : '<p class="b18-hint">采购项验收入场后才能登记材料消耗（到「采购 · 进场」页签推进）。</p>';
    var uses = view.materialUses.length
      ? '<ul class="use-list">' + view.materialUses.map(function (u) {
          var m = byId[u.purchaseId];
          return '<li class="use-item" data-use-id="' + ui.esc(u.id) + '">' +
            '<span class="use-date b18-num">' + ui.esc(u.date) + '</span>' +
            '<span class="use-name">' + ui.esc(m ? m.material : u.purchaseId) + '</span>' +
            '<span class="use-qty b18-num">' + ui.esc(u.qty) + ' ' + ui.esc(m ? m.unit : '') + '</span>' +
            '<button class="report-del" type="button" data-use-remove="' + ui.esc(u.id) + '" aria-label="删除这条消耗记录">删除</button></li>';
        }).join('') + '</ul>'
      : '<p class="b18-hint">还没有材料消耗记录。</p>';
    return '<div data-build-materials>' + table + form + uses + '</div>';
  }

  // 人材机与成本：单价全部由使用者填写，未填的不计成本（列入 missingRates），不编造价格。
  function costBlock(view, ui) {
    var c = view.cost;
    var materialRows = view.materialSummary.map(function (m) {
      var v = view.rates.material[m.id];
      return '<label class="rate-field"><span>' + ui.esc(m.material) + '（元/' + ui.esc(m.unit) + '）</span>' +
        '<input class="b18-input rate-input" type="number" inputmode="decimal" min="0" step="any" data-rate-material="' + ui.esc(m.id) + '" value="' + (v == null ? '' : ui.esc(v)) + '" placeholder="未填"></label>';
    }).join('');
    var missing = c.missingRates.length
      ? '<p class="cost-missing">未填单价：' + ui.esc(c.missingRates.join('、')) + '（填了单价才计入成本）</p>'
      : '';
    var parts = '人工 ' + ui.money(c.laborCost) + ' · 设备 ' + ui.money(c.equipmentCost) + ' · 材料 ' + ui.money(c.materialCost);
    return '<div data-build-cost>' +
      '<div class="cost-stats">' +
        '<div class="cost-stat"><span class="cost-cap">人工</span><strong class="b18-num">' + ui.esc(c.laborDays) + '</strong><span class="cost-unit">工日</span></div>' +
        '<div class="cost-stat"><span class="cost-cap">设备</span><strong class="b18-num">' + ui.esc(c.equipmentShifts) + '</strong><span class="cost-unit">台班</span></div>' +
        '<div class="cost-stat"><span class="cost-cap">材料消耗</span><strong class="b18-num">' + view.materialUses.length + '</strong><span class="cost-unit">条</span></div>' +
      '</div>' +
      '<div class="rate-grid">' +
        '<label class="rate-field"><span>人工单价（元/工日）</span><input class="b18-input rate-input" id="rate-labor" type="number" inputmode="decimal" min="0" step="any" value="' + (view.rates.labor == null ? '' : ui.esc(view.rates.labor)) + '" placeholder="未填"></label>' +
        '<label class="rate-field"><span>设备单价（元/台班）</span><input class="b18-input rate-input" id="rate-equipment" type="number" inputmode="decimal" min="0" step="any" value="' + (view.rates.equipment == null ? '' : ui.esc(view.rates.equipment)) + '" placeholder="未填"></label>' +
        materialRows +
      '</div>' +
      '<div class="cost-actions"><button class="b18-btn b18-btn-sm b18-btn-ghost" type="button" data-action="save-rates">保存单价</button><span class="cost-note">单价自行填写，留空不计入成本。</span></div>' +
      '<div class="cost-summary">' +
        '<div class="cost-cell"><span class="cost-cap">下单金额（预算）</span><strong class="b18-num">' + ui.money(c.budget) + '</strong></div>' +
        '<div class="cost-cell"><span class="cost-cap">已发生成本</span><strong class="b18-num">' + ui.money(c.totalCost) + '</strong></div>' +
        '<div class="cost-cell"><span class="cost-cap">剩余</span><strong class="b18-num cost-rest' + (c.remaining < 0 ? ' is-over' : '') + '">' + ui.money(c.remaining) + '</strong></div>' +
        '<div class="cost-cell"><span class="cost-cap">成本占预算</span><strong class="b18-num">' + c.usedPct + '%</strong></div>' +
      '</div>' +
      '<p class="cost-parts">' + ui.esc(parts) + '</p>' + missing +
    '</div>';
  }

  // v1.11：竣工验收两段 —— 工程管家「提交竣工验收」（要求 12 道工序全部完成且客户逐项验收）→ 客户在顶部「竣工验收」卡确认 / 退回。
  function acceptBlock(view, ui) {
    var body;
    var waitingNodes = view.nodes.filter(function (n) { return !(Number(n.acceptAt) > 0); });
    if (!view.finishedAt) {
      body = '<p class="b18-hint">全部节点完成后（施工单完工）可提交竣工验收；每道工序完成时都要先由客户在页面顶部「待您验收」确认。</p>';
    } else if (view.acceptedAt) {
      body = '<p class="accept-done">' + ICON_CHECK + ' 客户已确认验收 · ' + ui.esc(view.acceptedBy || view.acceptBy || '') + ' · ' + ui.esc(ui.when(view.acceptedAt)) + ((view.acceptConfirmNote || view.acceptNote) ? ' · ' + ui.esc(view.acceptConfirmNote || view.acceptNote) : '') + '</p>';
    } else if (waitingNodes.length) {
      body = '<p class="b18-hint">全部工序已完成，但还有 ' + waitingNodes.length + ' 道工序等待客户确认验收：' + ui.esc(waitingNodes.map(function (n) { return n.name; }).join('、')) + '。客户在页面顶部「待您验收」逐项确认后，才能提交竣工验收。</p>';
    } else if (Number(view.acceptAppliedAt) > 0) {
      body = '<p class="b18-hint">已于 ' + ui.esc(ui.when(view.acceptAppliedAt)) + ' 由 ' + ui.esc(view.acceptBy || '工程管家') + ' 提交竣工验收申请，等待客户确认。' + (view.acceptRejectNote ? ' 客户退回原因：' + ui.esc(view.acceptRejectNote) : '') + '</p>' +
        '<div class="build-form-grid">' +
          '<label class="build-field"><span>提交人</span>' + B18.pick.field({ id: 'accept-by', className: 'b18-input', value: view.acceptBy || '', maxlength: 30, placeholder: '姓名', presets: ['张工', '李顾问', '管理员'], attrs: 'aria-label="提交人"' }) + '</label>' +
          '<label class="build-field build-field--wide"><span>申请备注（选填）</span>' + B18.pick.field({ id: 'accept-note', className: 'b18-input', value: view.acceptNote || '', maxlength: 120, placeholder: '如 全部工序完成，申请竣工验收（可点选）', presets: 'acceptNote', attrs: 'aria-label="申请备注"' }) + '</label>' +
          '<button class="b18-btn b18-btn-sm b18-btn-primary" type="button" data-action="accept-build">重新提交竣工验收</button>' +
        '</div>';
    } else {
      body = '<div class="build-form-grid">' +
          '<label class="build-field"><span>提交人</span>' + B18.pick.field({ id: 'accept-by', className: 'b18-input', maxlength: 30, placeholder: '姓名（可点选）', presets: ['张工', '李顾问', '管理员'], attrs: 'aria-label="提交人"' }) + '</label>' +
          '<label class="build-field build-field--wide"><span>申请备注（选填）</span>' + B18.pick.field({ id: 'accept-note', className: 'b18-input', maxlength: 120, placeholder: '如 全部工序完成，申请竣工验收（可点选）', presets: 'acceptNote', attrs: 'aria-label="申请备注"' }) + '</label>' +
          '<button class="b18-btn b18-btn-sm b18-btn-primary" type="button" data-action="accept-build">提交竣工验收</button>' +
        '</div>';
    }
    return '<div data-build-accept>' + body + '</div>';
  }

  /* ---------- v1.11：客户验收（顶部「待您验收」+ 竣工验收确认）与下一步引导 ---------- */
  // 新卡放在 [data-build-panel] 之外：非工程管家时面板内控件会被统一 disabled，而验收按钮正是给客户点的。
  function topAcceptHtml(state, view, api) {
    var ui = api.ui;
    var role = api.config.session.role;
    var isCustomer = api.config.roles.can(role, 'confirmNodeAccept');
    var queue = view.acceptQueue || [];
    var applied = Number(view.acceptAppliedAt) > 0;
    var accepted = Number(view.acceptedAt) > 0;
    var h = '';
    if (queue.length) {
      h += '<section class="b18-card build-accept-queue" data-build-accept-queue aria-label="待您验收">' +
        '<div class="build-panel-head">' +
          '<h2 class="b18-section-title">待您验收（' + queue.length + ' 项）</h2>' +
          '<span class="b18-badge b18-badge-pending">客户确认</span>' +
        '</div>' +
        '<p class="b18-hint">' + (isCustomer
          ? '工程管家已完成以下工序：现场查看后在验收备注里填写意见，点「确认验收」进入下一道工序；有问题点「退回返工」并写明原因（工程管家返工后会重新请你验收）。'
          : '当前角色：' + ui.esc(api.config.roles.currentLabel()) + ' · 验收由客户在客户系统确认（本地演示可在页头切到「客户」）。') + '</p>' +
        '<ul class="accept-queue">' + queue.map(function (n) {
          var nid = ui.esc(n.id);
          return '<li class="accept-queue-item" data-accept-node="' + nid + '">' +
            '<div class="accept-queue-head"><strong>' + ui.esc(n.name) + '</strong><span class="accept-queue-time">完成 ' + ui.esc(ui.when(n.doneAt)) + '</span></div>' +
            (n.note ? '<p class="accept-queue-note">节点备注：' + ui.esc(n.note) + '</p>' : '') +
            (n.rejectNote ? '<p class="accept-queue-reject">上次退回：' + ui.esc(n.rejectNote) + '（返工完成后请重新验收）</p>' : '') +
            '<div class="accept-queue-form">' +
              B18.pick.field({ className: 'b18-input', value: '', maxlength: 120, placeholder: '验收备注（选填，退回时必填；可点选）', presets: 'customerAcceptNote', attrs: 'data-accept-note="' + nid + '" aria-label="' + ui.esc(n.name) + ' 验收备注"' + (isCustomer ? '' : ' disabled') }) +
              '<button class="b18-btn b18-btn-sm b18-btn-primary" type="button" data-action="confirm-node-accept" data-node="' + nid + '"' + (isCustomer ? '' : ' disabled') + '>确认验收</button>' +
              '<button class="b18-btn b18-btn-sm b18-btn-ghost" type="button" data-action="reject-node-accept" data-node="' + nid + '"' + (isCustomer ? '' : ' disabled') + '>退回返工</button>' +
            '</div>' +
          '</li>';
        }).join('') + '</ul>' +
      '</section>';
    }
    if (accepted) {
      h += '<section class="b18-card build-accept-final is-done" data-accept-final data-accept-state="accepted" aria-label="竣工验收">' +
        '<div class="build-panel-head"><h2 class="b18-section-title">竣工验收</h2><span class="b18-badge b18-badge-ok">客户已确认</span></div>' +
        '<p class="accept-done">' + ICON_CHECK + ' ' + ui.esc(view.acceptedBy || view.acceptBy || '客户') + ' · ' + ui.esc(ui.when(view.acceptedAt)) + (view.acceptConfirmNote ? ' · ' + ui.esc(view.acceptConfirmNote) : '') + '</p>' +
      '</section>';
    } else if (applied) {
      var submitter = view.acceptBy || '工程管家';
      h += '<section class="b18-card build-accept-final" data-accept-final data-accept-state="applied" aria-label="竣工验收">' +
        '<div class="build-panel-head"><h2 class="b18-section-title">竣工验收</h2><span class="b18-badge b18-badge-pending">待客户确认</span></div>' +
        '<p class="b18-hint">' + ui.esc(submitter) + ' 于 ' + ui.esc(ui.when(view.acceptAppliedAt)) + ' 提交竣工验收申请' + (view.acceptNote ? '：' + ui.esc(view.acceptNote) : '。') + '</p>' +
        (view.acceptRejectNote ? '<p class="accept-queue-reject">上次退回：' + ui.esc(view.acceptRejectNote) + '</p>' : '') +
        (isCustomer
          ? '<div class="accept-queue-form">' +
              B18.pick.field({ className: 'b18-input', value: '', maxlength: 120, placeholder: '竣工验收确认备注（选填，退回时必填；可点选）', presets: 'customerAcceptNote', attrs: 'data-accept-final-note aria-label="竣工验收备注"' }) +
              '<button class="b18-btn b18-btn-sm b18-btn-primary" type="button" data-action="confirm-build-accept">确认竣工验收</button>' +
              '<button class="b18-btn b18-btn-sm b18-btn-ghost" type="button" data-action="reject-build-accept">退回竣工验收</button>' +
            '</div>'
          : '<p class="b18-hint">当前角色：' + ui.esc(api.config.roles.currentLabel()) + ' · 竣工验收由客户确认（本地演示可在页头切到「客户」）。</p>') +
      '</section>';
    } else if (view.finishedAt && !queue.length) {
      h += '<section class="b18-card build-accept-final" data-accept-final data-accept-state="pending-submit" aria-label="竣工验收">' +
        '<p class="b18-hint">全部 ' + view.total + ' 道工序已完成并逐项验收，等待工程管家提交竣工验收申请。</p>' +
      '</section>';
    }
    return h;
  }

  // 跳转引导条：告诉当前该做什么、点哪里；客户有待验收 → 去验收 ↓ 滚到待您验收卡。
  function buildNextHtml(state, view, api) {
    var ui = api.ui;
    var queue = view.acceptQueue || [];
    var applied = Number(view.acceptAppliedAt) > 0;
    var accepted = Number(view.acceptedAt) > 0;
    var text = '';
    var jump = '';
    var jumpLabel = '';
    if (queue.length) { text = '有 ' + queue.length + ' 项工序待您验收：' + queue.map(function (n) { return n.name; }).join('、') + '。'; jump = '[data-build-accept-queue]'; jumpLabel = '去验收 ↓'; }
    else if (accepted) { text = '竣工验收已由客户确认，工程结项。'; }
    else if (applied) { text = '竣工验收申请已提交，等待客户确认。'; jump = '[data-accept-final]'; jumpLabel = '查看竣工验收 ↓'; }
    else if (view.finishedAt) { text = '全部工序已完成并逐项验收，等待工程管家提交竣工验收申请。'; jump = '[data-build-panel="progress"]'; jumpLabel = '去进度页签 ↓'; }
    else {
      var doing = view.nodes.filter(function (n) { return n.status === 'doing'; });
      var ready = view.nodes.filter(function (n) { return n.status === 'todo' && n.ready; });
      if (doing.length) text = '施工中：' + doing[0].name + '（' + doing[0].pct + '%），完成后点「完成节点」交客户验收。';
      else if (ready.length) text = '下一步可以开始「' + ready[0].name + '」。';
      else text = '按施工节点顺序推进：采购进场 → 开始施工 → 完成节点 → 客户验收。';
    }
    return '<div class="build-next" data-build-next data-build-next-kind="' + (queue.length ? 'accept' : (applied ? 'final' : (accepted ? 'done' : 'build'))) + '">' +
      '<span class="build-next-cap">下一步</span>' +
      '<span class="build-next-text" data-build-next-text>' + ui.esc(text) + '</span>' +
      (jump ? '<button class="b18-btn b18-btn-sm b18-btn-primary" type="button" data-build-next-jump="' + jump + '">' + ui.esc(jumpLabel) + '</button>' : '') +
    '</div>';
  }

  function progressPanel(state, view, ui, api) {
    var today = ymdToday(api);
    var blockers = view.nodes.filter(function (n) { return n.status === 'todo' && n.reasons.length; });
    var blockerHtml = blockers.length
      ? '<ul class="blocker-list">' + blockers.map(function (n) {
          return '<li><strong>' + ui.esc(n.name) + '</strong><span>' + ui.esc(n.reasons.join('；')) + '</span></li>';
        }).join('') + '</ul>'
      : '<p class="b18-hint">当前没有阻塞项。</p>';
    var timeline = view.nodes.map(function (n, i) {
      var cls = n.status === 'done' ? 'is-done' : (n.status === 'doing' ? 'is-current' : (n.ready ? 'is-ready' : 'is-pending'));
      var status = nodeStatusText(n);
      var when = [];
      if (n.startedAt) when.push('开始 ' + ui.when(n.startedAt));
      if (n.doneAt) when.push('完成 ' + ui.when(n.doneAt));
      return '<li class="tl-item ' + cls + '">' +
        '<span class="tl-dot" aria-hidden="true">' + (n.status === 'done' ? ICON_CHECK : (i + 1)) + '</span>' +
        '<div class="tl-body">' +
          '<div class="tl-head"><span class="tl-title">' + ui.esc(n.name) + '</span><span class="tl-status">' + ui.esc(status) + '</span></div>' +
          (when.length ? '<div class="tl-time">' + ui.esc(when.join(' · ')) + '</div>' : '') +
          (n.note ? '<div class="tl-time tl-note">节点备注：' + ui.esc(n.note) + '</div>' : '') +
          (n.accepted ? '<div class="tl-time tl-accept">客户已验收：' + ui.esc(n.acceptBy || '业主') + (n.acceptNote ? ' · ' + ui.esc(n.acceptNote) : '') + '</div>' : '') +
          (n.rejectNote && n.status !== 'done' ? '<div class="tl-time tl-reject">客户退回原因：' + ui.esc(n.rejectNote) + '</div>' : '') +
        '</div>' +
      '</li>';
    }).join('');
    var journal = Array.isArray(state.journal) ? state.journal : [];
    var journalHtml = journal.length
      ? '<ul class="journal-list">' + journal.slice().reverse().map(function (j) {
          return '<li><span class="journal-time">' + ui.esc(ui.when(j.at)) + '</span><span class="journal-text">' + ui.esc(j.text) + '</span></li>';
        }).join('') + '</ul>'
      : '<p class="b18-hint">还没有施工日志。</p>';
    return '<section class="b18-card build-panel build-panel--progress" data-build-panel="progress" role="tabpanel" aria-label="进度">' +
      '<div class="build-panel-head">' +
        '<h2 class="b18-section-title">进度</h2>' +
        '<span class="b18-badge ' + (view.finishedAt ? 'b18-badge-ok' : 'b18-badge-info') + '">已完成 ' + view.done + ' / ' + view.total + ' 个节点 · ' + view.pct + '%</span>' +
      '</div>' +
      '<div class="prog-bar prog-bar--lg" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + view.pct + '" aria-label="施工进度"><span style="width:' + view.pct + '%"></span></div>' +
      (view.finishedAt ? '<p class="build-done-note">' + ICON_CHECK + ' 已完工 · ' + ui.esc(ui.when(view.finishedAt)) + '</p>' : '') +
      '<h3 class="build-sub-title">当前阶段</h3>' + nowBlock(view, ui) +
      '<h3 class="build-sub-title">计划与甘特图</h3>' + ganttBlock(view, ui) +
      '<h3 class="build-sub-title">计划 vs 实际（S 曲线）</h3>' + curveBlock(view, ui) +
      '<h3 class="build-sub-title">节点进度填报</h3>' + progressBlock(view, ui) +
      '<h3 class="build-sub-title">节点时间线</h3>' +
      '<ol class="timeline build-timeline">' + timeline + '</ol>' +
      '<h3 class="build-sub-title">阻塞项</h3>' + blockerHtml +
      '<h3 class="build-sub-title">现场待整改</h3><div data-build-issues>' + buildIssuesBlock(state, ui) + '</div>' +
      '<h3 class="build-sub-title">施工日报</h3>' + dailyBlock(view, ui, api, today) +
      '<h3 class="build-sub-title">材料消耗</h3>' + materialsBlock(view, ui, today) +
      '<h3 class="build-sub-title">人材机与成本</h3>' + costBlock(view, ui) +
      '<h3 class="build-sub-title">竣工验收</h3>' + acceptBlock(view, ui) +
      '<h3 class="build-sub-title">施工日志</h3>' +
      '<div class="build-journal">' +
        '<label class="sr-only" for="journal-input">施工日志</label>' +
        B18.pick.field({ id: 'journal-input', className: 'b18-input', maxlength: 200, placeholder: '记录今天的施工进展（≤200 字，可点选）', presets: 'journal', attrs: 'aria-label="施工日志"' }) +
        '<button class="b18-btn b18-btn-sm b18-btn-primary" type="button" data-action="add-journal">记录日志</button>' +
      '</div>' +
      journalHtml +
    '</section>';
  }

  function renderMain(root, api) {
    var ui = api.ui;
    var state = api.state;
    var view = api.quote.build.view(state);
    var tab = tabOf(view);
    var t = api.quote.totals(state);
    var hint = finishHint(state, api);
    var tabsHtml = '' +
      '<button type="button" role="tab" class="build-tab' + (tab === 'purchase' ? ' is-active' : '') + '" data-build-tab="purchase" aria-selected="' + (tab === 'purchase') + '">采购 · 进场 <span class="build-tab-n">' + view.accepted + ' / ' + view.purchaseTotal + '</span></button>' +
      '<button type="button" role="tab" class="build-tab' + (tab === 'nodes' ? ' is-active' : '') + '" data-build-tab="nodes" aria-selected="' + (tab === 'nodes') + '">施工节点 <span class="build-tab-n">' + view.done + ' / ' + view.total + '</span></button>' +
      '<button type="button" role="tab" class="build-tab' + (tab === 'progress' ? ' is-active' : '') + '" data-build-tab="progress" aria-selected="' + (tab === 'progress') + '">进度 <span class="build-tab-n">' + view.pct + '%</span></button>';
    var manage = canManage(api);
    var panel = tab === 'purchase' ? purchasePanel(view, ui, manage)
      : (tab === 'nodes' ? nodesPanel(view, ui, manage) : progressPanel(state, view, ui, api));

    root.innerHTML =
      '<div class="b18-page build-page">' +
        '<header class="b18-page-head build-head">' +
          '<div>' +
            '<p class="eyebrow">07 · 施工</p>' +
            '<h1>施工：采购进场，节点推进</h1>' +
            '<p class="lede">现场确认后生成施工单：采购项进场 → 节点开工 → 进度推进 → 完工。</p>' +
          '</div>' +
          '<div class="build-meta">' +
            '<span class="build-meta-chip">施工单 <b>' + ui.esc(view.code) + '</b></span>' +
            '<span class="build-meta-chip">订单 <b>' + ui.esc(view.orderCode || '—') + '</b></span>' +
            '<span class="build-meta-chip">已确认 <b class="b18-num" data-build-total>' + ui.esc(ui.money(t.total)) + '</b></span>' +
            (hint ? '<span class="build-meta-chip build-meta-chip--muted">' + ui.esc(hint) + '</span>' : '') +
          '</div>' +
        '</header>' +

        buildNextHtml(state, view, api) +
        topAcceptHtml(state, view, api) +

        '<section class="b18-card build-progress-card" aria-label="施工进度">' +
          '<div class="build-progress-top">' +
            '<div class="build-progress-main"><span class="build-progress-cap">施工进度</span><strong class="build-progress-pct b18-num" data-build-pct>' + view.pct + '%</strong></div>' +
            '<span class="build-progress-detail">已完成 ' + view.done + ' / ' + view.total + ' 个节点 · 已进场 ' + view.accepted + ' / ' + view.purchaseTotal + ' 项</span>' +
            (view.finishedAt ? '<span class="b18-badge b18-badge-ok">已完工</span>' : '') +
          '</div>' +
          '<div class="prog-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + view.pct + '" aria-label="施工进度"><span style="width:' + view.pct + '%"></span></div>' +
        '</section>' +

        '<div class="build-tabs" role="tablist" aria-label="施工视图">' + tabsHtml + '</div>' +
        roleHint(api) +
        panel +
      '</div>';

    if (!manage) {
      Array.prototype.forEach.call(root.querySelectorAll('[data-build-panel] button, [data-build-panel] input, [data-build-panel] select, [data-build-panel] textarea'), function (el) {
        el.disabled = true;
        el.title = '由工程管家操作';
      });
    }

    bind(root, api);
  }

  B18.screens.build = {
    id: 'build',
    render: function (root, api) {
      var state = api.state;
      if (state.onsiteConfirmed === true && state.build && state.contract && state.contract.status === 'signed') renderMain(root, api);
      else renderGate(root, api);
    }
  };
})();
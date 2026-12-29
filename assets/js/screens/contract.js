(function () {
  'use strict';

  var B18 = window.B18;

  var ICON_CHECK = '<svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true"><path d="M4.5 10.4l3.4 3.3 7.6-7.4" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  var ARROW = '<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><path d="M4 10h11M11 5.5 15.5 10 11 14.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  // v1.6：合同默认条款（v1.11 起合同生成时快照进 contract.terms、可修改；旧合同没有 terms 时回落到这里）。
  function terms(pendingCount) {
    return [
      '本合同价款为现场确认后的暂估确认价，不含 ' + pendingCount + ' 项仍待核查项目；待核查项目经现场确认后另行签订补充协议，多退少补。',
      '施工过程中如需增项、减项或变更材料，须经甲乙双方书面确认（含本系统内的变更记录）后方可施工，据实结算。',
      '因不可抗力、业主原因或现场条件变化导致工期延误的，工期相应顺延，双方应及时书面确认。',
      '工程所用材料以双方确认的采购清单为准（材料名 × 数量 × 单位），进场验收入场后方可使用。',
      '12 道标准工序全部完成并竣工验收后，双方办理交接；保修期与保修范围按国家相关规定及双方约定执行。'
    ];
  }

  function planOf(amount) {
    var plan = [['签约款', 30], ['开工款', 30], ['中期款', 30], ['尾款', 10]];
    var out = [];
    var used = 0;
    plan.forEach(function (p, i) {
      var amt = i === plan.length - 1 ? Math.round((amount - used) * 100) / 100 : Math.round(amount * p[1]) / 100;
      used = Math.round((used + amt) * 100) / 100;
      out.push({ name: p[0], pct: p[1], amount: amt });
    });
    return out;
  }

  // 合同预览（尚未生成合同时的实时草稿，字段与 actions.createContract 冻结的完全一致）。
  function draft(state, api) {
    var view = api.quote.build.view(state);
    var nodes = view ? view.nodes : [];
    var days = 0;
    nodes.forEach(function (n) { days += n.planDays || 0; });
    var amount = Math.round(Number(state.order && state.order.total || 0) * 100) / 100;
    var rows = api.quote.rows(state).filter(function (r) { return r.status !== 'pending' && Number(r.amount) > 0; }).map(function (r) {
      return { name: r.item || r.name, qty: Number(r.qty) || 0, unit: r.unit || '', price: Number(r.price) || 0, amount: Math.round(Number(r.amount) * 100) / 100 };
    });
    var pendingCount = api.quote.totals(state).pendingCount;
    return {
      code: '生成后自动编号', at: 0,
      partyA: (state.onsiteSign && state.onsiteSign.owner) || (state.appointment && state.appointment.contact) || '业主',
      partyB: '旧改云南家居科技有限公司',
      address: (state.appointment && state.appointment.address) || '',
      contentLabel: api.config.scopeLabel(state),
      amount: amount, amountUpper: api.quote.moneyUpper(amount),
      days: days, startDate: nodes.length ? nodes[0].planStart : '', endDate: nodes.length ? nodes[nodes.length - 1].planEnd : '',
      payPlan: planOf(amount), rows: rows, pendingCount: pendingCount,
      terms: (api.quote.contractTerms ? api.quote.contractTerms(pendingCount) : terms(pendingCount)), note: '',
      signA: null, signB: null, status: 'draft', signedAt: 0
    };
  }

  // v1.11：优先用合同里保存的条款（管理端可修改）；旧合同没有 terms 时回落到默认 5 条。
  function contractTerms(c) {
    return (Array.isArray(c.terms) && c.terms.length) ? c.terms : terms(c.pendingCount);
  }

  function sheetHtml(c, ui) {
    var rowsHtml = c.rows.length
      ? '<div class="table-scroll"><table class="contract-rows"><thead><tr><th>项目</th><th>数量</th><th>单价</th><th>小计</th></tr></thead><tbody>' +
          c.rows.map(function (r) {
            return '<tr><td>' + ui.esc(r.name) + '</td><td class="b18-num">' + ui.esc(r.qty) + ' ' + ui.esc(r.unit) + '</td><td class="b18-num">' + ui.money(r.price) + '</td><td class="b18-num">' + ui.money(r.amount) + '</td></tr>';
          }).join('') + '</tbody></table></div>'
      : '<p class="b18-hint">本合同没有已定价项目。</p>';
    var payHtml = c.payPlan.map(function (p) {
      return '<li><span class="pay-name">' + ui.esc(p.name) + '</span><span class="pay-pct b18-num">' + p.pct + '%</span><strong class="b18-num">' + ui.money(p.amount) + '</strong></li>';
    }).join('');
    var signA = c.signA ? ui.esc(c.signA.name) + ' · ' + ui.esc(ui.when(c.signA.at)) : '待签署';
    var signB = c.signB ? ui.esc(c.signB.name) + ' · ' + ui.esc(ui.when(c.signB.at)) : '待签署';
    return '<section class="b18-card contract-sheet" data-contract-sheet aria-label="合同">' +
      '<div class="contract-sheet-head">' +
        '<div><p class="contract-brand">旧改云 · 旧房免拆翻新</p><h2>旧房免拆翻新施工合同</h2></div>' +
        '<div class="contract-no"><span>合同编号</span><strong class="b18-num" data-contract-code>' + ui.esc(c.code) + '</strong></div>' +
      '</div>' +
      '<dl class="contract-parties">' +
        '<div><dt>甲方（发包方 / 业主）</dt><dd>' + ui.esc(c.partyA) + '</dd></div>' +
        '<div><dt>乙方（承包方）</dt><dd>' + ui.esc(c.partyB) + '</dd></div>' +
        '<div class="is-wide"><dt>工程地址</dt><dd>' + ui.esc(c.address || '未填写') + '</dd></div>' +
        '<div class="is-wide"><dt>工程内容</dt><dd>' + ui.esc(c.contentLabel) + '</dd></div>' +
      '</dl>' +
      '<h3 class="contract-sub">一、工程价款</h3>' +
      '<p class="contract-amount">合同价款 <strong class="b18-num">' + ui.money(c.amount) + '</strong><span class="contract-upper">人民币（大写）：' + ui.esc(c.amountUpper) + '</span></p>' +
      rowsHtml +
      '<p class="contract-pending">不含 ' + ui.esc(c.pendingCount) + ' 项仍待核查项目；核查确认后另行签订补充协议。</p>' +
      '<h3 class="contract-sub">二、工期</h3>' +
      '<p class="contract-term">计划工期 ' + ui.esc(c.startDate || '—') + ' 至 ' + ui.esc(c.endDate || '—') + '，共 <strong class="b18-num">' + ui.esc(c.days) + '</strong> 天（按 12 道标准工序顺延，可逐工序调整计划日期）。</p>' +
      '<h3 class="contract-sub">三、付款节点</h3>' +
      '<ul class="contract-pay">' + payHtml + '</ul>' +
      '<h3 class="contract-sub">四、其他约定</h3>' +
      '<ol class="contract-terms" data-contract-terms>' + contractTerms(c).map(function (t) { return '<li>' + ui.esc(t) + '</li>'; }).join('') + '</ol>' +
      (c.note ? '<p class="contract-note" data-contract-note>补充说明：' + ui.esc(c.note) + '</p>' : '') +
      '<div class="contract-signs">' +
        '<div><span>甲方（签字）</span><strong>' + signA + '</strong></div>' +
        '<div><span>乙方（盖章 / 签字）</span><strong>' + signB + '</strong></div>' +
      '</div>' +
    '</section>';
  }

  function signHtml(state, c, api) {
    var ui = api.ui;
    var can = function (action) { return api.config.roles.can(api.config.session.role, action); };
    var who = ui.esc(api.config.roles.currentLabel());
    if (c.status === 'signed') {
      return '<section class="b18-card contract-signed" data-contract-signed>' +
        '<p class="contract-signed-line">' + ICON_CHECK + ' 合同已生效 · ' + ui.esc(ui.when(c.signedAt)) + '</p>' +
        '<div class="b18-actions contract-signed-actions">' +
          '<button class="b18-btn b18-btn-primary" type="button" data-action="go-build">进入施工 ' + ARROW + '</button>' +
          '<button class="b18-btn b18-btn-ghost" type="button" data-action="print-contract">打印合同</button>' +
        '</div>' +
        '<p class="b18-hint">当前角色：' + who + ' · 合同已生效，价款与条款已冻结。</p>' +
      '</section>';
    }
    var disA = can('signContract') && api.config.session.role === 'customer' ? '' : ' disabled';
    var disB = api.config.session.role === 'sales' ? '' : ' disabled';
    return '<section class="b18-card contract-sign-card no-print" data-contract-sign>' +
      '<h2 class="b18-section-title">双方签署</h2>' +
      '<div class="contract-sign-grid">' +
        '<div class="contract-sign-box">' +
          '<h3>甲方（客户）签字</h3>' +
          '<label class="sr-only" for="sign-a-name">甲方签字姓名</label>' +
          '<input class="b18-input" id="sign-a-name" type="text" maxlength="30" value="' + ui.esc(c.partyA) + '" placeholder="业主姓名"' + disA + '>' +
          '<label class="contract-agree"><input type="checkbox" id="sign-a-agree"' + disA + '> 已阅读并同意合同条款</label>' +
          '<button class="b18-btn b18-btn-primary" type="button" data-action="sign-owner"' + disA + '>' + (c.signA ? '甲方已签（可重签）' : '甲方签字') + '</button>' +
        '</div>' +
        '<div class="contract-sign-box">' +
          '<h3>乙方（装修业务员）签字</h3>' +
          '<label class="sr-only" for="sign-b-name">乙方签字姓名</label>' +
          '<input class="b18-input" id="sign-b-name" type="text" maxlength="30" value="' + ui.esc((api.config.session.name || '装修业务员')) + '" placeholder="业务员姓名"' + disB + '>' +
          '<button class="b18-btn b18-btn-primary" type="button" data-action="sign-sales"' + disB + '>' + (c.signB ? '乙方已签（可重签）' : '乙方签字') + '</button>' +
        '</div>' +
      '</div>' +
      '<p class="b18-hint">当前角色：' + who + ' · 甲方签字由客户完成，乙方签字由装修业务员完成；两方都签后合同生效，施工解锁。</p>' +
    '</section>';
  }

  function bind(root, api) {
    var btn = root.querySelector('[data-action="create-contract"]');
    if (btn) btn.addEventListener('click', function () {
      var res = api.actions.createContract();
      if (res && res.ok) api.ui.toast('合同已生成：' + res.code);
      else api.ui.toast((res && res.error) || '合同生成失败', 'error');
    });
    var b1 = root.querySelector('[data-action="sign-owner"]');
    if (b1) b1.addEventListener('click', function () {
      var nameEl = root.querySelector('#sign-a-name');
      var agreeEl = root.querySelector('#sign-a-agree');
      var res = api.actions.signContract('owner', { name: nameEl ? nameEl.value : '', agree: !!(agreeEl && agreeEl.checked) });
      if (res && res.ok) api.ui.toast(res.signed ? '合同已生效' : '甲方签字已保存，等待乙方签字');
      else api.ui.toast((res && res.error) || '甲方签字失败', 'error');
    });
    var b2 = root.querySelector('[data-action="sign-sales"]');
    if (b2) b2.addEventListener('click', function () {
      var nameEl = root.querySelector('#sign-b-name');
      var res = api.actions.signContract('sales', { name: nameEl ? nameEl.value : '' });
      if (res && res.ok) api.ui.toast(res.signed ? '合同已生效' : '乙方签字已保存，等待甲方签字');
      else api.ui.toast((res && res.error) || '乙方签字失败', 'error');
    });
    var pb = root.querySelector('[data-action="print-contract"]');
    if (pb) pb.addEventListener('click', function () { window.print(); });
    var gb = root.querySelector('[data-action="go-build"]');
    if (gb) gb.addEventListener('click', function () { api.go('build'); });
    var goOnsite = root.querySelector('[data-action="go-onsite"]');
    if (goOnsite) goOnsite.addEventListener('click', function () { api.go('onsite'); });
    var goQuote = root.querySelector('[data-action="go-quote"]');
    if (goQuote) goQuote.addEventListener('click', function () { api.go('quote'); });
  }

  function render(root, api) {
    var ui = api.ui;
    var state = api.state;
    var canSales = api.config.roles.can(api.config.session.role, 'createContract');

    var inner;
    if (!(state.onsiteConfirmed === true && state.build)) {
      inner =
        '<section class="b18-card contract-gate">' +
          '<h2 class="b18-section-title">先完成现场核查，再签合同</h2>' +
          '<p class="b18-hint">现场核查确认后生成施工单（12 道标准工序），之后由装修业务员拟定合同、双方签署，合同生效才能进入施工。</p>' +
          '<div class="b18-actions">' +
            '<button class="b18-btn b18-btn-primary" type="button" data-action="go-onsite">去现场核查 ' + ARROW + '</button>' +
            '<button class="b18-btn b18-btn-ghost" type="button" data-action="go-quote">看暂估单</button>' +
          '</div>' +
        '</section>';
    } else if (!state.contract) {
      var d = draft(state, api);
      inner = sheetHtml(d, ui) +
        '<section class="b18-card contract-create no-print">' +
          '<h2 class="b18-section-title">生成合同</h2>' +
          '<p class="b18-hint">合同由装修业务员根据现场确认后的报价与施工计划生成；生成时冻结合同价款、已定价明细、工期与付款节点。</p>' +
          '<button class="b18-btn b18-btn-primary" type="button" data-action="create-contract"' + (canSales ? '' : ' disabled') + '>生成合同（装修业务员）' + ARROW + '</button>' +
          '<p class="b18-hint">当前角色：' + ui.esc(api.config.roles.currentLabel()) + (canSales ? '' : ' · 切到装修业务员后可生成') + '</p>' +
        '</section>';
    } else {
      inner = sheetHtml(state.contract, ui) + signHtml(state, state.contract, api);
      if (state.contract.status !== 'signed') {
        inner += '<section class="b18-card contract-tools no-print"><button class="b18-btn b18-btn-ghost b18-btn-sm" type="button" data-action="print-contract">打印合同预览</button></section>';
      }
    }

    var badge = !(state.onsiteConfirmed === true && state.build)
      ? '<span class="b18-badge b18-badge-info">待现场确认</span>'
      : (!state.contract
        ? '<span class="b18-badge b18-badge-pending">待生成合同</span>'
        : (state.contract.status === 'signed'
          ? '<span class="b18-badge b18-badge-ok">已生效</span>'
          : '<span class="b18-badge b18-badge-pending">待签署</span>'));

    root.innerHTML =
      '<div class="b18-page contract-page">' +
        '<header class="b18-page-head contract-head">' +
          '<div>' +
            '<p class="eyebrow">07 · 合同签订</p>' +
            '<h1>合同签订：价、期、款写清楚</h1>' +
            '<p class="lede">现场确认后的报价与 12 道工序计划会写进合同：合同价款 = 下单金额（冻结）、工期按工序顺延、付款分 签约 / 开工 / 中期 / 尾款 四笔。</p>' +
          '</div>' +
          badge +
        '</header>' +
        inner +
      '</div>';
    bind(root, api);
  }

  B18.screens.contract = { id: 'contract', render: render };
})();

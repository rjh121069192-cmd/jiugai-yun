(function () {
  'use strict';

  var B18 = window.B18;

  var ICON_CHECK = '<svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true"><path d="M4.5 10.4l3.4 3.3 7.6-7.4" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  var ICON_ARROW = '<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><path d="M4 10h11M11 5.5 15.5 10 11 14.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  // v1.9：出具核查单之前的「修补面积 / 单价 / 现场补充」草稿。store 每次动作都会整屏重渲染，
  // 不把草稿记下来，点一下核查结论就会把刚填的 4㎡ × 50 打回默认 3㎡ × 40。
  // 草稿按「预约编号 + 模板」归属，换预约 / 换模板 / 重置演示后自动失效。
  var draftRepair = { key: '', qty: '', price: '', note: '' };
  function draftKeyOf(state) {
    return ((state.appointment && state.appointment.code) || '') + '|' + (state.templateId || 'official');
  }

  // v1.4：现场确认时间写在施工单 build.at 上（旧 progress 数组已废弃）。
  function verifiedAtOf(state) {
    return state && state.build && state.build.at ? state.build.at : 0;
  }

  function bind(root, api) {
    function each(selector, fn) { Array.prototype.forEach.call(root.querySelectorAll(selector), fn); }

    // v1.9：① 现场记录 → ② 工程管家出具核查单（带面积 / 单价 / 补充备注）→ ③ 双方确认 → 更新报价。
    // v1.9.1：首屏「核查流程」卡与下方明细卡各有一份按钮，这里全量绑定（querySelectorAll），点哪个都走同一套动作。
    each('[data-action="issue-onsite-report"]', function (btn) {
      btn.addEventListener('click', function () {
        var opts = {};
        var qtyEl = root.querySelector('#onsite-repair-qty');
        var priceEl = root.querySelector('#onsite-repair-price');
        var noteEl = root.querySelector('#onsite-note-input');
        if (qtyEl && priceEl) { opts.repairQty = qtyEl.value; opts.repairPrice = priceEl.value; }
        if (noteEl) opts.note = noteEl.value;
        opts.by = (api.config.session && api.config.session.name) || api.config.roles.currentLabel();
        var res = api.actions.issueOnsiteReport(opts);
        if (res && res.ok) api.ui.toast('已出具核查单 ' + (res.code || '') + '，请双方确认');
        else if (res && res.error) api.ui.toast(res.error, 'error');
      });
    });
    each('[data-action="revoke-onsite-report"]', function (btn) {
      btn.addEventListener('click', function () {
        var res = api.actions.revokeOnsiteReport();
        if (res && res.ok) api.ui.toast('已撤回核查单，可修改后重新出具');
        else if (res && res.error) api.ui.toast(res.error, 'error');
      });
    });
    each('[data-action="mark-checks-ok"]', function (btn) {
      btn.addEventListener('click', function () {
        var res = api.actions.markOnsiteChecksOk();
        if (res && res.ok) api.ui.toast(res.filled ? '已把 ' + res.filled + ' 项未记录结论标为「正常」' : '核查表已全部有结论');
        else if (res && res.error) api.ui.toast(res.error, 'error');
      });
    });
    each('[data-action="confirm-onsite"]', function (btn) {
      btn.addEventListener('click', function () {
        var official = api.quote.isOfficialTemplate(api.state);
        var res = api.actions.confirmOnsite();
        if (res && res.ok) {
          // store 变化后 app 会同步重渲染到「已确认」态，这里只负责反馈。
          var t = api.quote.totals(api.state);
          api.ui.toast(official ? '双方确认完成，已更新报价：' + api.ui.money(t.officialTotal) + '（演示）' : '双方确认完成，现场核查已确认（演示）');
        } else if (res && res.error) {
          api.ui.toast(res.error, 'error');
        }
      });
    });
    each('[data-action="open-onsite-picker"]', function (btn) {
      btn.addEventListener('click', function () {
        if (api.picker && typeof api.picker.open === 'function') api.picker.open({ from: 'onsite' });
      });
    });
    each('[data-action="go-build"]', function (btn) { btn.addEventListener('click', function () { api.go('contract'); }); });
    each('[data-action="go-quote"]', function (btn) { btn.addEventListener('click', function () { api.go('quote'); }); });
    // 流程卡里的「去填核查表 ↓ / 去 ③ 双方确认 ↓」只滚动定位并聚焦标题，不改状态。
    each('[data-scroll-to]', function (btn) {
      btn.addEventListener('click', function () {
        var el = document.getElementById(btn.getAttribute('data-scroll-to'));
        if (!el) return;
        if (el.scrollIntoView) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        try { el.setAttribute('tabindex', '-1'); el.focus({ preventScroll: true }); } catch (err) {}
      });
    });

    // 现场实测录入：面积 / 单价改动时即时重算「本次新增小计」与「确认后合计」，不写状态。
    var qtyInput = root.querySelector('#onsite-repair-qty');
    var priceInput = root.querySelector('#onsite-repair-price');
    var noteInput = root.querySelector('#onsite-note-input');
    if (qtyInput && priceInput) {
      var sync = function () {
        draftRepair = { key: draftKeyOf(api.state), qty: qtyInput.value, price: priceInput.value, note: noteInput ? noteInput.value : '' };
        updateLivePreview(root, api);
      };
      qtyInput.addEventListener('input', sync);
      priceInput.addEventListener('input', sync);
      if (noteInput) noteInput.addEventListener('input', sync);
      updateLivePreview(root, api);
    } else if (noteInput) {
      // 扩展模板没有修补面积 / 单价，只记备注草稿（同样防重渲染丢输入）。
      noteInput.addEventListener('input', function () {
        draftRepair = { key: draftKeyOf(api.state), qty: '', price: '', note: noteInput.value };
      });
    }

    // v1.5：现场核查表结论 / 备注、现场信息、双方确认 —— change / click 时写状态（app 订阅后重渲染）。
    Array.prototype.forEach.call(root.querySelectorAll('[data-check]'), function (btn) {
      btn.addEventListener('click', function () {
        var res = api.actions.setOnsiteCheck(btn.getAttribute('data-check'), { status: btn.getAttribute('data-check-status') });
        if (res && res.ok === false) api.ui.toast(res.error || '保存失败', 'error');
      });
    });
    Array.prototype.forEach.call(root.querySelectorAll('[data-check-note]'), function (inp) {
      inp.addEventListener('change', function () {
        api.actions.setOnsiteCheck(inp.getAttribute('data-check-note'), { note: inp.value });
      });
    });
    Array.prototype.forEach.call(root.querySelectorAll('[data-onsite-info-field]'), function (el) {
      el.addEventListener('change', function () {
        var patch = {};
        patch[el.getAttribute('data-onsite-info-field')] = el.value;
        var res = api.actions.setOnsiteInfo(patch);
        if (res && res.ok === false) api.ui.toast(res.error || '保存失败', 'error');
      });
    });
    Array.prototype.forEach.call(root.querySelectorAll('[data-onsite-sign-field]'), function (el) {
      el.addEventListener('change', function () {
        var key = el.getAttribute('data-onsite-sign-field');
        var patch = {};
        if (key === 'agreed') patch.agreed = el.checked === true; else patch[key] = el.value;
        var res = api.actions.setOnsiteSign(patch);
        if (res && res.ok === false) api.ui.toast(res.error || '保存签字失败', 'error');
      });
    });
    var addMeasureBtn = root.querySelector('[data-action="add-measure"]');
    if (addMeasureBtn) {
      addMeasureBtn.addEventListener('click', function () {
        var val = function (id) { var el = root.querySelector('#' + id); return el ? el.value : ''; };
        var res = api.actions.addSiteMeasure({ name: val('measure-name'), qty: val('measure-qty'), unit: val('measure-unit') || '项', note: val('measure-note') });
        if (res && res.ok) api.ui.toast('已添加现场实测');
        else if (res && res.error) api.ui.toast(res.error, 'error');
      });
    }
    Array.prototype.forEach.call(root.querySelectorAll('[data-measure-remove]'), function (btn) {
      btn.addEventListener('click', function () {
        var res = api.actions.removeSiteMeasure(btn.getAttribute('data-measure-remove'));
        if (res && res.ok) api.ui.toast('已移除实测记录');
        else if (res && res.error) api.ui.toast(res.error, 'error');
      });
    });
    var addIssueBtn = root.querySelector('[data-action="add-issue"]');
    if (addIssueBtn) {
      addIssueBtn.addEventListener('click', function () {
        var val = function (id) { var el = root.querySelector('#' + id); return el ? el.value : ''; };
        var res = api.actions.addSiteIssue({ title: val('issue-title'), place: val('issue-place'), level: val('issue-level') || 'normal', note: val('issue-note') });
        if (res && res.ok) api.ui.toast('已记录待整改问题');
        else if (res && res.error) api.ui.toast(res.error, 'error');
      });
    }
    Array.prototype.forEach.call(root.querySelectorAll('[data-issue-toggle]'), function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-issue-toggle');
        var cur = null;
        (api.state.onsiteIssues || []).forEach(function (x) { if (x.id === id) cur = x; });
        if (!cur) return;
        var res = api.actions.setSiteIssueStatus(id, cur.status === 'fixed' ? 'open' : 'fixed');
        if (res && res.ok) api.ui.toast(cur.status === 'fixed' ? '已重新打开' : '已标记为已整改');
        else if (res && res.error) api.ui.toast(res.error, 'error');
      });
    });
    Array.prototype.forEach.call(root.querySelectorAll('[data-issue-remove]'), function (btn) {
      btn.addEventListener('click', function () {
        var res = api.actions.removeSiteIssue(btn.getAttribute('data-issue-remove'));
        if (res && res.ok) api.ui.toast('已删除现场问题');
        else if (res && res.error) api.ui.toast(res.error, 'error');
      });
    });
    var printOnsiteBtn = root.querySelector('[data-print-onsite]');
    if (printOnsiteBtn) printOnsiteBtn.addEventListener('click', function () { window.print(); });
  }

  // 只改页面上的预览数字；真正的合计在确认时由 confirmOnsite() 按输入重算并写入状态。
  function updateLivePreview(root, api) {
    var qtyEl = root.querySelector('#onsite-repair-qty');
    var priceEl = root.querySelector('#onsite-repair-price');
    if (!qtyEl || !priceEl) return;
    var qty = Number(qtyEl.value);
    var price = Number(priceEl.value);
    var qtyOk = qtyEl.value !== '' && isFinite(qty) && qty > 0;
    var priceOk = priceEl.value !== '' && isFinite(price) && price > 0;
    var valid = qtyOk && priceOk;
    qtyEl.classList.toggle('is-invalid', !qtyOk);
    priceEl.classList.toggle('is-invalid', !priceOk);
    var before = api.quote.totals(api.state).officialTotal;
    var amount = valid ? Math.round(qty * price * 100) / 100 : null;
    var set = function (id, text) {
      var el = root.querySelector('#' + id);
      if (el) el.textContent = text;
    };
    set('onsite-repair-subtotal', amount === null ? '待填写' : api.ui.money(amount));
    set('onsite-after-total', amount === null ? '—' : api.ui.money(before + amount));
    set('onsite-delta', amount === null ? '—' : '+' + amount + ' 元');
    // 顶部「现场记录单」上的数量 / 单价 / 小计 / 计价方式跟着实测录入一起变，避免同屏两个口径。
    set('onsite-metric-qty', qtyOk ? String(Math.round(qty * 100) / 100) : '待填');
    set('onsite-metric-price', priceOk ? String(Math.round(price * 100) / 100) : '待填');
    set('onsite-metric-sum', amount === null ? '待填写' : api.ui.money(amount));
    set('onsite-metric-way', amount === null ? '待填写' : (Math.round(qty * 100) / 100) + ' 平方米 × ' + (Math.round(price * 100) / 100) + ' 元 / 平方米');
    set('onsite-measure-hint', !valid
      ? '面积和单价都要大于 0，才能确认。'
      : ((Math.round(qty * 100) / 100 === 3 && Math.round(price * 100) / 100 === 40)
          ? '默认口径：3 平方米 × 40 元 = 120 元'
          : '按现场实测重算；确认后会写入「官方改写」，标「已修改」并可还原。'));
  }

  /* ---------- v1.5：现场核查扩展区（信息 / 核查表 / 实测 / 待整改 / 双方确认 / 可打印核查单） ---------- */

  function checkLabel(api, status) {
    var out = '待记录';
    (api.catalog.ONSITE_CHECK_STATUS || []).forEach(function (o) { if (o[0] === (status || '')) out = o[1]; });
    return out;
  }

  function infoCardHtml(state, api) {
    var ui = api.ui;
    var locked = !!state.onsiteReport;
    var dis = locked ? ' disabled' : '';
    var info = state.onsiteInfo || { date: '', weather: '', people: '', startDate: '' };
    var appt = state.appointment || {};
    var dateVal = info.date || appt.date || '';
    var weatherOpts = (api.catalog.ONSITE_WEATHER || []).map(function (o) {
      return '<option value="' + ui.esc(o[0]) + '"' + ((info.weather || '') === o[0] ? ' selected' : '') + '>' + ui.esc(o[1]) + '</option>';
    }).join('');
    return '<article class="b18-card onsite-info" data-onsite-info aria-labelledby="onsite-info-title">' +
      '<div class="onsite-block-head">' +
        '<h2 class="b18-section-title" id="onsite-info-title">现场信息</h2>' +
        '<span class="b18-badge b18-badge-info">' + (appt.code ? '预约 ' + ui.esc(appt.code) : '现场记录') + '</span>' +
      '</div>' +
      '<div class="onsite-info-grid">' +
        '<div class="b18-field"><label for="onsite-date">核查日期</label><input class="b18-input" id="onsite-date" type="date" data-onsite-info-field="date" value="' + ui.esc(dateVal) + '"' + dis + '></div>' +
        '<div class="b18-field"><label for="onsite-weather">天气</label><select class="b18-input" id="onsite-weather" data-onsite-info-field="weather"' + dis + '>' + weatherOpts + '</select></div>' +
        '<div class="b18-field"><label for="onsite-people">在场人员</label>' + B18.pick.field({ id: 'onsite-people', className: 'b18-input', value: info.people || '', maxlength: 40, placeholder: '例如：业主、工长、设计师（可点选）', presets: 'onsitePeople', attrs: 'data-onsite-info-field="people" aria-label="在场人员"' + dis }) + '</div>' +
        '<div class="b18-field"><label for="onsite-start-date">可施工日期 <span class="opt">选填 · 施工单默认计划从这天起</span></label><input class="b18-input" id="onsite-start-date" type="date" data-onsite-info-field="startDate" value="' + ui.esc(info.startDate) + '"' + dis + '></div>' +
      '</div>' +
      (appt.address ? '<p class="b18-hint onsite-info-addr">上门地址：' + ui.esc(appt.address) + (appt.contact ? ' · 联系人：' + ui.esc(appt.contact) : '') + '</p>' : '') +
    '</article>';
  }

  function checklistHtml(state, api, official) {
    var ui = api.ui;
    var locked = !!state.onsiteReport;
    var rows = (api.catalog.ONSITE_CHECKS || []).filter(function (c) { return official || !c.officialOnly; });
    var filled = 0;
    var body = rows.map(function (c) {
      var v = (state.onsiteChecks && state.onsiteChecks[c.id]) || { status: '', note: '' };
      if (v.status) filled += 1;
      var opts = (api.catalog.ONSITE_CHECK_STATUS || []).map(function (o) {
        var active = (v.status || '') === o[0];
        var cls = 'check-opt' + (active ? ' is-active' : '') + (active && o[0] === 'fix' ? ' is-fix' : '');
        return '<button type="button" class="' + cls + '" data-check="' + ui.esc(c.id) + '" data-check-status="' + ui.esc(o[0]) + '" aria-pressed="' + (active ? 'true' : 'false') + '"' + (locked ? ' disabled' : '') + '>' + ui.esc(o[1]) + '</button>';
      }).join('');
      return '<li class="onsite-check' + (v.status ? ' is-set' : '') + (v.status === 'fix' ? ' is-fix' : '') + '" data-check-id="' + ui.esc(c.id) + '">' +
        '<div class="onsite-check-main"><strong>' + ui.esc(c.name) + '</strong><small>' + ui.esc(c.sub) + '</small></div>' +
        '<div class="onsite-check-opts" role="group" aria-label="' + ui.esc(c.name) + ' 核查结论">' + opts + '</div>' +
        B18.pick.field({ className: 'b18-input onsite-check-note', value: v.note || '', maxlength: 80, placeholder: '备注（选填，可点选）', presets: 'checkNote', attrs: 'data-check-note="' + ui.esc(c.id) + '" aria-label="' + ui.esc(c.name) + ' 备注"' + (locked ? ' disabled' : '') }) +
      '</li>';
    }).join('');
    return '<article class="b18-card onsite-checks" data-onsite-checks aria-labelledby="onsite-checks-title">' +
      '<div class="onsite-block-head">' +
        '<h2 class="b18-section-title" id="onsite-checks-title">① 现场核查表</h2>' +
        '<span class="b18-badge b18-badge-info">已记录 ' + filled + ' / ' + rows.length + ' 项</span>' +
        (locked ? '<span class="b18-badge b18-badge-pending">已出具 · 已锁定</span>' : '<button type="button" class="b18-btn b18-btn-sm b18-btn-ghost" data-action="mark-checks-ok">未记录项全部标为正常</button>') +
      '</div>' +
      '<ul class="onsite-check-table">' + body + '</ul>' +
      '<p class="b18-hint">结论只作现场记录（正常 / 需处理 / 不涉及）；不影响报价合计——报价只在暂估单与官方修补实测里改。</p>' +
    '</article>';
  }

  function measuresHtml(state, api) {
    var ui = api.ui;
    var locked = !!state.onsiteReport;
    var list = state.onsiteMeasures || [];
    var rows = list.length ? list.map(function (m) {
      return '<li class="measure-row" data-measure-id="' + ui.esc(m.id) + '">' +
        '<span class="measure-name">' + ui.esc(m.name) + '</span>' +
        '<span class="measure-qty b18-num">' + ui.esc(m.qty + ' ' + m.unit) + '</span>' +
        (m.note ? '<span class="measure-note">' + ui.esc(m.note) + '</span>' : '') +
        '<button class="b18-textlink measure-remove" type="button" data-measure-remove="' + ui.esc(m.id) + '"' + (locked ? ' disabled' : '') + '>移除</button>' +
      '</li>';
    }).join('') : '<li class="measure-empty b18-hint">还没有实测记录。例如踢脚线长度、门洞宽、窗台石长度。</li>';
    var units = (api.catalog.UNITS || []).map(function (u) { return '<option value="' + ui.esc(u) + '">' + ui.esc(u) + '</option>'; }).join('');
    return '<article class="b18-card onsite-measures" data-onsite-measures aria-labelledby="onsite-measures-title">' +
      '<div class="onsite-block-head">' +
        '<h2 class="b18-section-title" id="onsite-measures-title">现场实测记录</h2>' +
        '<span class="b18-badge b18-badge-info">' + list.length + ' / 12 条</span>' +
      '</div>' +
      '<ul class="measure-list">' + rows + '</ul>' +
      '<div class="onsite-inline-form measure-form">' +
        '<label class="sr-only" for="measure-name">实测项目</label>' + B18.pick.field({ id: 'measure-name', className: 'b18-input', maxlength: 20, placeholder: '项目（可点选，如 踢脚线长度）', presets: 'measureName', attrs: 'aria-label="实测项目"' + (locked ? ' disabled' : '') }) +
        '<label class="sr-only" for="measure-qty">数量</label><input class="b18-input b18-num measure-qty-input" id="measure-qty" type="number" min="0.01" step="0.01" inputmode="decimal" placeholder="数量"' + (locked ? ' disabled' : '') + '>' +
        '<label class="sr-only" for="measure-unit">单位</label><select class="b18-input measure-unit-select" id="measure-unit"' + (locked ? ' disabled' : '') + '>' + units + '</select>' +
        '<label class="sr-only" for="measure-note">备注</label>' + B18.pick.field({ id: 'measure-note', className: 'b18-input', maxlength: 60, placeholder: '备注（选填，可点选）', presets: 'measureNote', attrs: 'aria-label="备注"' + (locked ? ' disabled' : '') }) +
        '<button class="b18-btn b18-btn-sm b18-btn-primary" type="button" data-action="add-measure"' + (locked ? ' disabled' : '') + '>添加实测</button>' +
      '</div>' +
      '<p class="b18-hint">多条实测只作现场记录，不进报价合计、不生成采购项。</p>' +
    '</article>';
  }

  function issueRowHtml(i, ui, levels, locked) {
    var levelLabel = '一般';
    (levels || []).forEach(function (l) { if (l[0] === i.level) levelLabel = l[1]; });
    var fixed = i.status === 'fixed';
    return '<li class="issue-row ' + (fixed ? 'issue-row--fixed' : 'issue-row--open') + '" data-issue-id="' + ui.esc(i.id) + '">' +
      '<div class="issue-main"><strong>' + ui.esc(i.title) + '</strong>' +
        '<span class="issue-meta">' + (i.place ? ui.esc(i.place) + ' · ' : '') + '<span class="issue-level">' + ui.esc(levelLabel) + '</span>' + (i.note ? ' · ' + ui.esc(i.note) : '') + '</span>' +
      '</div>' +
      '<span class="b18-badge ' + (fixed ? 'b18-badge-ok' : 'b18-badge-pending') + '">' + (fixed ? '已整改' : '待整改') + '</span>' +
      '<button class="b18-btn b18-btn-sm b18-btn-ghost issue-toggle" type="button" data-issue-toggle="' + ui.esc(i.id) + '"' + (locked ? ' disabled' : '') + '>' + (fixed ? '重新打开' : '标记已整改') + '</button>' +
      '<button class="b18-textlink issue-remove" type="button" data-issue-remove="' + ui.esc(i.id) + '"' + (locked ? ' disabled' : '') + '>删除</button>' +
    '</li>';
  }

  function issuesHtml(state, api) {
    var ui = api.ui;
    var locked = !!state.onsiteReport;
    var list = state.onsiteIssues || [];
    var levels = api.catalog.ISSUE_LEVELS || [];
    var rows = list.length ? list.map(function (i) { return issueRowHtml(i, ui, levels, locked); }).join('')
      : '<li class="issue-empty b18-hint">还没有待整改问题。现场发现的问题记在这里，施工时可逐个标记已整改。</li>';
    var levelOpts = (api.catalog.ISSUE_LEVELS || []).map(function (l) { return '<option value="' + ui.esc(l[0]) + '">' + ui.esc(l[1]) + '</option>'; }).join('');
    return '<article class="b18-card onsite-issues" data-onsite-issues aria-labelledby="onsite-issues-title">' +
      '<div class="onsite-block-head">' +
        '<h2 class="b18-section-title" id="onsite-issues-title">待整改问题</h2>' +
        '<span class="b18-badge ' + (list.some(function (x) { return x.status !== 'fixed'; }) ? 'b18-badge-pending' : 'b18-badge-info') + '">' + list.length + ' / 10 条</span>' +
      '</div>' +
      '<ul class="issue-list">' + rows + '</ul>' +
      '<div class="onsite-inline-form issue-form">' +
        '<label class="sr-only" for="issue-title">问题描述</label>' + B18.pick.field({ id: 'issue-title', className: 'b18-input', maxlength: 40, placeholder: '问题（可点选，如 窗边基层受潮）', presets: 'issueTitle', attrs: 'aria-label="问题描述"' + (locked ? ' disabled' : '') }) +
        '<label class="sr-only" for="issue-place">位置</label>' + B18.pick.field({ id: 'issue-place', className: 'b18-input issue-place-input', maxlength: 30, placeholder: '位置（可点选）', presets: 'issuePlace', attrs: 'aria-label="位置"' + (locked ? ' disabled' : '') }) +
        '<label class="sr-only" for="issue-level">等级</label><select class="b18-input issue-level-select" id="issue-level"' + (locked ? ' disabled' : '') + '>' + levelOpts + '</select>' +
        '<label class="sr-only" for="issue-note">备注</label>' + B18.pick.field({ id: 'issue-note', className: 'b18-input', maxlength: 120, placeholder: '备注（选填，可点选）', presets: 'issueNote', attrs: 'aria-label="备注"' + (locked ? ' disabled' : '') }) +
        '<button class="b18-btn b18-btn-sm b18-btn-primary" type="button" data-action="add-issue"' + (locked ? ' disabled' : '') + '>记录问题</button>' +
      '</div>' +
      '<p class="b18-hint">待整改问题不改金额，也不阻塞开工；进入施工后可在「进度」页签逐个标记已整改。</p>' +
    '</article>';
  }

  function missingCheckNames(state, api, official) {
    var out = [];
    (api.catalog.ONSITE_CHECKS || []).forEach(function (c) {
      if (!official && c.officialOnly) return;
      var v = (state.onsiteChecks && state.onsiteChecks[c.id]) || {};
      if (!v.status) out.push(c.name);
    });
    return out;
  }

  // v1.9.1：首屏「核查流程」卡。原来「出具核查单」在页面 y≈3164px（现场信息 / 8 行核查表 / 实测录入 / 待整改之后），
  // 首屏看不到；这里把 4 步状态与「当前该点的按钮」顶到页头下面，动作仍走 build() 里绑定的同一批 data-action。
  function flowRoleHint(api, action) {
    var roles = api.config.roles;
    var need = roles && roles.need ? roles.need(action) : '工程管家';
    if (api.config.session && api.config.session.mode === 'server') {
      return '由' + need + '在管理系统（/admin.html）操作；客户系统是共用访客，只能填写业主 / 委托人与已说明。';
    }
    return '由' + need + '操作（本地演示可在页头切换角色）。';
  }

  function flowCardHtml(state, api, official) {
    var ui = api.ui;
    var report = state.onsiteReport || null;
    var confirmed = state.onsiteConfirmed === true;
    var sign = state.onsiteSign || {};
    var role = api.config.session.role;
    var canIssue = api.config.roles.can(role, 'issueOnsiteReport');
    var canConfirm = api.config.roles.can(role, 'confirmOnsite');
    var checks = (api.catalog.ONSITE_CHECKS || []).filter(function (c) { return official || !c.officialOnly; });
    var missing = missingCheckNames(state, api, official);
    var doneCount = checks.length - missing.length;
    var ownerSigned = !!sign.owner;
    var inspectorSigned = !!sign.inspector;
    var agreed = sign.agreed === true;
    var signMissing = [];
    if (!ownerSigned) signMissing.push('待业主 / 委托人确认');
    if (!inspectorSigned) signMissing.push('待现场核查人确认');
    if (!agreed) signMissing.push('未勾选「已说明」');
    var signedAll = !!report && signMissing.length === 0;

    var stage = 'record';
    if (confirmed) stage = 'done';
    else if (!report) stage = missing.length ? 'record' : 'report';
    else stage = signedAll ? 'confirm' : 'sign';

    // ④ 更新报价：已出具按核查单快照；未出具按当前合计 + 默认 / 已改写修补预估（与 ② 卡同口径）。
    var before, after;
    if (report) { before = report.quoteBefore; after = report.quoteAfter; }
    else {
      before = api.quote.totals(state).total;
      after = before;
      if (official) {
        var e = (state.officialEdits && state.officialEdits.repair) || {};
        var q = Number(e.qty) > 0 ? Number(e.qty) : 3;
        var p = Number(e.price) > 0 ? Number(e.price) : 40;
        after = Math.round((before + Math.round(q * p * 100) / 100) * 100) / 100;
      }
    }
    var delta = Math.round((after - before) * 100) / 100;
    var quoteDetail = confirmed
      ? '已更新 ' + ui.money(after)
      : (ui.money(before) + ' → ' + ui.money(after) + (delta > 0 ? '（+' + delta + ' 元，确认后生效）' : '（不改变合计）'));

    var step1Class = stage === 'record' ? 'current' : 'done';
    var step1Detail = '已记录 ' + doneCount + ' / ' + checks.length + ' 项' + (missing.length ? '（还差 ' + missing.length + ' 项）' : '');
    var step2Class = stage === 'record' ? 'todo' : (stage === 'report' ? 'current' : 'done');
    var step2Detail = report
      ? ('<span data-onsite-flow-code>' + ui.esc(report.code) + '</span> · ' + (confirmed ? '已确认' : '已出具 · 待双方确认'))
      : (confirmed ? '旧记录（无核查单）' : '未出具');
    var step3Class = (stage === 'record' || stage === 'report') ? 'todo' : (stage === 'sign' ? 'current' : 'done');
    var step3Detail = !report
      ? '出具核查单后填写'
      : (signedAll
        ? '已确认 · ' + ui.esc((sign.owner || '') + ' / ' + (sign.inspector || ''))
        : '待确认：' + ui.esc(signMissing.join('、')));
    var step4Class = stage === 'confirm' ? 'current' : (stage === 'done' ? 'done' : 'todo');

    function step(key, num, title, detail, cls) {
      return '<li class="onsite-flow-step is-' + cls + '" data-flow-step="' + key + '">' +
        '<span class="onsite-flow-num" aria-hidden="true">' + num + '</span>' +
        '<span class="onsite-flow-copy"><strong>' + ui.esc(title) + '</strong><small>' + detail + '</small></span>' +
      '</li>';
    }

    var action = '';
    var why = '';
    if (stage === 'record') {
      why = '还有 ' + missing.length + ' 项核查表未记录结论：' + missing.slice(0, 4).join('、') + (missing.length > 4 ? ' 等' : '');
      if (!canIssue) why += '；' + flowRoleHint(api, 'issueOnsiteReport');
      action = '<button class="b18-btn b18-btn-primary" type="button" data-flow-action data-action="issue-onsite-report" disabled>出具核查单</button>' +
        (canIssue ? '<button class="b18-btn b18-btn-ghost" type="button" data-action="mark-checks-ok">未记录项全部标为正常</button>' : '') +
        '<button class="b18-btn b18-btn-ghost" type="button" data-scroll-to="onsite-checks-title">去填核查表 ↓</button>';
    } else if (stage === 'report') {
      if (!canIssue) why = flowRoleHint(api, 'issueOnsiteReport');
      action = '<button class="b18-btn b18-btn-primary" type="button" data-flow-action data-action="issue-onsite-report"' + (canIssue ? '' : ' disabled') + '>出具核查单</button>' +
        '<button class="b18-btn b18-btn-ghost" type="button" data-scroll-to="onsite-issue-title">查看核查内容 ↓</button>';
    } else if (stage === 'sign') {
      why = '双方确认未完成：' + signMissing.join('、');
      if (!canConfirm) why += '；' + flowRoleHint(api, 'confirmOnsite');
      action = '<button class="b18-btn b18-btn-primary" type="button" data-flow-action data-action="confirm-onsite" disabled>双方确认并更新报价</button>' +
        '<button class="b18-btn b18-btn-ghost" type="button" data-scroll-to="onsite-sign-title">去 ③ 双方确认 ↓</button>';
    } else if (stage === 'confirm') {
      if (!canConfirm) why = flowRoleHint(api, 'confirmOnsite');
      action = '<button class="b18-btn b18-btn-primary" type="button" data-flow-action data-action="confirm-onsite"' + (canConfirm ? '' : ' disabled') + '>双方确认并更新报价</button>' +
        '<button class="b18-btn b18-btn-ghost" type="button" data-scroll-to="onsite-sign-title">查看双方确认 ↓</button>';
    } else {
      action = '<button class="b18-btn b18-btn-primary" type="button" data-flow-action data-action="go-build">去签合同 ' + ICON_ARROW + '</button>' +
        '<button class="b18-btn b18-btn-ghost" type="button" data-action="go-quote">查看更新后的暂估单</button>';
    }

    var stageLabel = {
      record: '① 现场核查', report: '② 待出具核查单', sign: '③ 待双方确认', confirm: '③ 待确认并更新报价', done: '已完成 · 已更新报价'
    }[stage];
    return '<section class="b18-card onsite-flowcard" data-onsite-flow data-stage="' + stage + '" aria-labelledby="onsite-flow-title">' +
      '<div class="onsite-flow-head">' +
        '<h2 class="b18-section-title" id="onsite-flow-title">核查流程</h2>' +
        '<span class="b18-badge ' + (stage === 'done' ? 'b18-badge-ok' : 'b18-badge-info') + '">' + ui.esc(stageLabel) + '</span>' +
      '</div>' +
      '<ol class="onsite-flow-steps">' +
        step('record', '1', '① 现场核查', step1Detail, step1Class) +
        step('report', '2', '② 出具核查内容', step2Detail, step2Class) +
        step('sign', '3', '③ 双方确认', step3Detail, step3Class) +
        step('quote', '4', '④ 更新报价', quoteDetail, step4Class) +
      '</ol>' +
      '<div class="onsite-flow-action">' + action + (why ? '<p class="b18-hint onsite-flow-why" data-flow-why>' + ui.esc(why) + '</p>' : '') + '</div>' +
    '</section>';
  }

  // v1.9 第②步：出具核查内容。未出具：显示核查结论 / 实测 / 整改 / 报价调整预览与「出具核查单」；
  // 已出具：显示 HC 单号 / 出具人 / 时间，锁定后续修改，只留「撤回重出」。
  function issueCardHtml(state, api, official) {
    var ui = api.ui;
    var report = state.onsiteReport || null;
    var role = api.config.session.role;
    var canIssue = api.config.roles.can(role, 'issueOnsiteReport');
    var missing = missingCheckNames(state, api, official);
    // v1.8 旧记录：已确认但没有核查单快照 —— 不能补出具，也不要再显示「未出具」徽标和按钮。
    if (!report && state.onsiteConfirmed) {
      return '<section class="b18-card onsite-issue" data-onsite-issue aria-labelledby="onsite-issue-title">' +
        '<div class="onsite-block-head"><h2 class="b18-section-title" id="onsite-issue-title">② 出具核查内容</h2><span class="b18-badge b18-badge-ok">旧记录</span></div>' +
        '<p class="b18-hint">旧记录：本次现场核查在 v1.9 之前已确认，没有核查单快照，无法补出具。要按新流程重走一遍，请用页头「重置」或「回退」。</p>' +
      '</section>';
    }
    var before, after;
    if (report) {
      before = report.quoteBefore; after = report.quoteAfter;
    } else {
      before = api.quote.totals(state).total;
      after = before;
      if (official) {
        var e = (state.officialEdits && state.officialEdits.repair) || {};
        var q = Number(e.qty) > 0 ? Number(e.qty) : 3;
        var p = Number(e.price) > 0 ? Number(e.price) : 40;
        after = Math.round((before + Math.round(q * p * 100) / 100) * 100) / 100;
      }
    }
    var delta = Math.round((after - before) * 100) / 100;
    var moneyLine = ui.money(before) + ' → ' + ui.money(after) + (delta > 0 ? '（+' + delta + ' 元）' : '（不改变合计）');
    var rows = (api.catalog.ONSITE_CHECKS || []).filter(function (c) { return official || !c.officialOnly; });
    var doneCount = rows.length - missing.length;
    var dateLine = report ? (report.date || '未填写') : ((state.onsiteInfo && state.onsiteInfo.date) || (state.appointment && state.appointment.date) || '未填写');
    var facts = '<ul class="onsite-issue-facts">' +
      '<li><span>核查结论</span><strong>' + (missing.length ? '已记录 ' + doneCount + ' / ' + rows.length + ' 项，还有 ' + missing.length + ' 项待记录' : '已记录全部 ' + rows.length + ' 项') + '</strong></li>' +
      '<li><span>实测记录</span><strong>' + ui.esc((state.onsiteMeasures || []).length) + ' 条</strong></li>' +
      '<li><span>待整改问题</span><strong>' + ui.esc((state.onsiteIssues || []).length) + ' 条</strong></li>' +
      '<li><span>报价调整</span><strong data-onsite-quote-preview>' + ui.esc(moneyLine) + '</strong></li>' +
      '<li><span>核查日期</span><strong>' + ui.esc(dateLine) + '</strong></li>' +
      '</ul>';
    var body;
    if (report) {
      var metaLine = '<p class="b18-hint onsite-issue-meta">核查单 <strong data-onsite-report-code>' + ui.esc(report.code) + '</strong> · 出具人 ' + ui.esc(report.issuedBy || '工程管家') + (report.issuedAt ? ' · ' + ui.esc(ui.when(report.issuedAt) || '') : '') + '</p>';
      if (state.onsiteConfirmed) {
        // 已确认：核查单与双方签字锁定，不再显示「撤回重出」（点了也只会报「已确认，不能撤回」）。
        body = metaLine + facts +
          '<p class="b18-hint">已确认：核查内容与双方签字已锁定，不能再撤回或修改。</p>';
      } else {
        body = metaLine + facts +
          '<p class="b18-hint">核查内容已锁定：核查结论、实测、待整改与报价调整以这张核查单为准。修改需先撤回重出（会清空双方签字）。</p>' +
          '<button class="b18-btn b18-btn-sm b18-btn-ghost" type="button" data-action="revoke-onsite-report"' + (canIssue ? '' : ' disabled') + '>撤回重出</button>' +
          (canIssue ? '' : '<p class="b18-hint">' + ui.esc(flowRoleHint(api, 'revokeOnsiteReport')) + '</p>');
      }
    } else {
      var why = '';
      if (missing.length) why += '还有 ' + missing.length + ' 项核查表未记录结论：' + missing.slice(0, 4).join('、') + (missing.length > 4 ? ' 等' : '') + '。';
      if (!canIssue) why += (why ? ' ' : '') + flowRoleHint(api, 'issueOnsiteReport');
      body = facts +
        '<p class="b18-hint">核对现场记录无误后由工程管家出具核查单。出具只生成核查单与报价预览，不改报价；双方确认后才更新报价并生成施工单。</p>' +
        '<button class="b18-btn b18-btn-primary" type="button" data-action="issue-onsite-report"' + (missing.length || !canIssue ? ' disabled' : '') + '>出具核查单</button>' +
        (why ? '<p class="b18-hint onsite-issue-why" data-onsite-issue-why>' + ui.esc(why) + '</p>' : '');
    }
    var badge = report
      ? '<span class="b18-badge ' + (state.onsiteConfirmed ? 'b18-badge-ok' : 'b18-badge-pending') + '" data-onsite-issue-state="issued">' + (state.onsiteConfirmed ? '已确认' : '已出具 · 待双方确认') + '</span>'
      : '<span class="b18-badge b18-badge-info" data-onsite-issue-state="none">未出具</span>';
    return '<section class="b18-card onsite-issue" data-onsite-issue aria-labelledby="onsite-issue-title">' +
      '<div class="onsite-block-head"><h2 class="b18-section-title" id="onsite-issue-title">② 出具核查内容</h2>' + badge + '</div>' +
      body +
    '</section>';
  }

  function signHtml(state, api) {
    var ui = api.ui;
    var sign = state.onsiteSign || { owner: '', inspector: '', agreed: false };
    var appt = state.appointment || {};
    var report = state.onsiteReport || null;
    var confirmed = state.onsiteConfirmed === true;
    var role = api.config.session.role;
    var canConfirm = api.config.roles.can(role, 'confirmOnsite');
    var canSign = api.config.roles.can(role, 'setOnsiteSign');
    var editable = !!report && !confirmed && canSign;
    var editableAny = !!report && !confirmed;
    var ownerDis = editable ? '' : ' disabled';
    var inspectorDis = editable && role !== 'customer' ? '' : ' disabled';
    var reasons = [];
    if (!confirmed) {
      if (!report) reasons.push('未出具核查单：请先由工程管家出具核查内容');
      else {
        if (!sign.owner) reasons.push('待业主 / 委托人确认');
        if (!sign.inspector) reasons.push('待现场核查人确认');
        if (sign.agreed !== true) reasons.push('未勾选「已说明」');
      }
      if (!canConfirm) reasons.push('仅工程管家可操作（当前角色：' + api.config.roles.currentLabel() + '）');
    }
    var badge = confirmed
      ? '<span class="b18-badge b18-badge-ok">已确认</span>'
      : (report ? '<span class="b18-badge b18-badge-pending">待双方确认</span>' : '<span class="b18-badge b18-badge-info">待出具核查单</span>');

    // v1.9.1：双方确认状态清单 —— 每一方是否已签、签字人、签字时间；以及「确认并更新报价」的经办人与时间。
    function statusRow(key, label, done, valueHtml) {
      return '<li class="' + (done ? 'is-done' : 'is-todo') + '" data-sign-status="' + key + '">' +
        '<span>' + ui.esc(label) + '</span><strong>' + valueHtml + '</strong></li>';
    }
    var ownerText = sign.owner ? (ui.esc(sign.owner) + (sign.ownerAt ? ' · ' + ui.esc(ui.when(sign.ownerAt) || '') : '')) : '待确认';
    var inspectorText = sign.inspector ? (ui.esc(sign.inspector) + (sign.inspectorAt ? ' · ' + ui.esc(ui.when(sign.inspectorAt) || '') : '')) : '待确认';
    var confirmText = (report && report.confirmedAt)
      ? ui.esc((report.confirmedBy || '工程管家') + (ui.when(report.confirmedAt) ? ' · ' + ui.when(report.confirmedAt) : '') + ' · ' + ui.money(report.quoteBefore) + ' → ' + ui.money(report.quoteAfter))
      : '待完成';
    var statusList = '<ul class="onsite-sign-status" data-onsite-sign-status>' +
      statusRow('owner', '业主 / 委托人', !!sign.owner, ownerText) +
      statusRow('inspector', '现场核查人', !!sign.inspector, inspectorText) +
      statusRow('agreed', '已说明', sign.agreed === true, sign.agreed === true ? '已勾选' : '未勾选') +
      statusRow('confirm', '确认并更新报价', !!(report && report.confirmedAt), confirmText) +
    '</ul>';

    var intro = confirmed
      ? '双方确认已完成，报价与施工单已生成。'
      : (editableAny
        ? '业主 / 委托人在客户系统确认（或由工程管家现场代填）；现场核查人由工程管家填写姓名，再勾选已说明。'
        : '工程管家出具核查单后，才能填写双方确认。');
    var formHtml = '';
    if (!confirmed) {
      formHtml = '<div class="onsite-sign-grid">' +
        '<div class="b18-field"><label for="sign-owner">业主 / 委托人</label>' + B18.pick.field({ id: 'sign-owner', className: 'b18-input', value: sign.owner || '', maxlength: 30, placeholder: (appt.contact || '姓名') + '（可点选）', presets: [appt.contact, '业主', '业主委托人'].filter(Boolean), attrs: 'data-onsite-sign-field="owner" aria-label="业主 / 委托人"' + ownerDis }) + '</div>' +
        '<div class="b18-field"><label for="sign-inspector">现场核查人</label>' + B18.pick.field({ id: 'sign-inspector', className: 'b18-input', value: sign.inspector || '', maxlength: 30, placeholder: '例如：旧改云现场工程师（可点选）', presets: ['张工', '李顾问', '旧改云现场工程师'], attrs: 'data-onsite-sign-field="inspector" aria-label="现场核查人"' + inspectorDis }) + '</div>' +
      '</div>' +
      '<label class="onsite-agree"><input type="checkbox" id="sign-agreed" data-onsite-sign-field="agreed"' + (sign.agreed ? ' checked' : '') + (editable ? '' : ' disabled') + '> 已向业主 / 委托人说明本次确认内容、仍待核查项与后续流程</label>' +
      '<button class="b18-btn b18-btn-primary b18-btn-block onsite-confirm-btn" type="button" data-action="confirm-onsite"' + (reasons.length ? ' disabled' : '') + '>双方确认并更新报价</button>' +
      (reasons.length ? '<ul class="onsite-block-reasons" data-onsite-confirm-reasons>' + reasons.map(function (r) { return '<li>' + ui.esc(r) + '</li>'; }).join('') + '</ul>' : '');
    }
    return '<article class="b18-card onsite-sign" data-onsite-sign aria-labelledby="onsite-sign-title">' +
      '<div class="onsite-block-head">' +
        '<h2 class="b18-section-title" id="onsite-sign-title">③ 双方确认</h2>' +
        badge +
      '</div>' +
      '<p class="b18-hint">' + ui.esc(intro) + '</p>' +
      statusList +
      formHtml +
    '</article>';
  }

  function reportHtml(state, api, official) {
    var ui = api.ui;
    var info = state.onsiteInfo || {};
    var appt = state.appointment || {};
    var sign = state.onsiteSign || {};
    var totals = api.quote.totals(state);
    var checks = (api.catalog.ONSITE_CHECKS || []).filter(function (c) { return official || !c.officialOnly; });
    var checksHtml = checks.map(function (c) {
      var v = (state.onsiteChecks && state.onsiteChecks[c.id]) || { status: '', note: '' };
      return '<li><span>' + ui.esc(c.name) + '</span><b>' + ui.esc(checkLabel(api, v.status)) + '</b>' + (v.note ? '<em>' + ui.esc(v.note) + '</em>' : '') + '</li>';
    }).join('');
    var measures = (state.onsiteMeasures || []).map(function (m) {
      return '<li><span>' + ui.esc(m.name) + '</span><b>' + ui.esc(m.qty + ' ' + m.unit) + '</b>' + (m.note ? '<em>' + ui.esc(m.note) + '</em>' : '') + '</li>';
    }).join('') || '<li class="report-empty">暂无实测记录</li>';
    var issues = (state.onsiteIssues || []).map(function (i) {
      return '<li><span>' + ui.esc(i.title) + '</span><b>' + (i.status === 'fixed' ? '已整改' : '待整改') + '</b>' + (i.place ? '<em>' + ui.esc(i.place) + '</em>' : '') + '</li>';
    }).join('') || '<li class="report-empty">暂无待整改问题</li>';
    var weatherLabel = '未填';
    (api.catalog.ONSITE_WEATHER || []).forEach(function (w) { if (w[0] === (info.weather || '')) weatherLabel = w[1]; });
    var report = state.onsiteReport || null;
    var when = report && report.confirmedAt ? ui.when(report.confirmedAt) : (state.build && state.build.at ? ui.when(state.build.at) : '');
    var moneyLine;
    if (report) {
      // v1.9.1：核查单上的报价写「调整前 → 调整后」，不再只写暂估合计。
      var diff = Math.round((report.quoteAfter - report.quoteBefore) * 100) / 100;
      moneyLine = '调整前 ' + ui.money(report.quoteBefore) + ' → 调整后 ' + ui.money(report.quoteAfter) +
        (diff > 0 ? '（+' + diff + ' 元）' : '（不改变合计）') +
        (state.onsiteConfirmed ? ' · 已确认' : ' · 待双方确认');
    } else {
      moneyLine = official
        ? '暂估合计 ' + ui.money(totals.officialTotal) + '（仍待核查 ' + totals.officialPending + ' 项不计入）'
        : (totals.hasPriced ? '合计 ' + ui.money(totals.total) + '（待核价 ' + totals.pendingCount + ' 项不计入）' : '待核价（' + totals.pendingCount + ' 项未填价）');
    }
    return '<section class="b18-card onsite-report" data-onsite-report aria-labelledby="onsite-report-title">' +
      '<div class="onsite-report-head">' +
        '<div><p class="eyebrow">旧改云 · 实地记录</p><h2 id="onsite-report-title">现场核查单</h2></div>' +
        '<div class="onsite-report-actions no-print"><button class="b18-btn b18-btn-sm b18-btn-ghost" type="button" data-print-onsite>打印核查单</button></div>' +
      '</div>' +
      '<dl class="onsite-report-meta">' +
        '<div><dt>核查单号</dt><dd data-onsite-report-meta="code">' + ui.esc(report ? report.code : '未出具') + '</dd></div>' +
        '<div><dt>出具人</dt><dd>' + ui.esc(report ? (report.issuedBy || '工程管家') : '—') + '</dd></div>' +
        '<div><dt>出具时间</dt><dd>' + ui.esc(report && report.issuedAt ? (ui.when(report.issuedAt) || '') : '—') + '</dd></div>' +
        '<div><dt>订单号</dt><dd>' + ui.esc(state.build && state.build.orderCode ? state.build.orderCode : (appt.code || '待生成')) + '</dd></div>' +
        '<div><dt>上门地址</dt><dd>' + ui.esc(appt.address || '未填写') + '</dd></div>' +
        '<div><dt>联系人</dt><dd>' + ui.esc(appt.contact || '未填写') + '</dd></div>' +
        '<div><dt>核查日期</dt><dd>' + ui.esc(info.date || appt.date || '未填写') + '</dd></div>' +
        '<div><dt>天气</dt><dd>' + ui.esc(weatherLabel) + '</dd></div>' +
        '<div><dt>在场人员</dt><dd>' + ui.esc(info.people || '未填写') + '</dd></div>' +
        '<div><dt>可施工日期</dt><dd>' + ui.esc(info.startDate || '未定') + '</dd></div>' +
        '<div><dt>报价</dt><dd>' + ui.esc(moneyLine) + '</dd></div>' +
      '</dl>' +
      '<h3>核查表</h3><ul class="report-list">' + checksHtml + '</ul>' +
      '<h3>现场实测</h3><ul class="report-list">' + measures + '</ul>' +
      '<h3>待整改问题</h3><ul class="report-list">' + issues + '</ul>' +
      '<div class="onsite-report-sign">' +
        '<div><span>业主 / 委托人（签字时间）</span><b>' + ui.esc((sign.owner || appt.contact || '未填写') + (sign.owner && sign.ownerAt ? ' · ' + (ui.when(sign.ownerAt) || '') : '')) + '</b></div>' +
        '<div><span>现场核查人（签字时间）</span><b>' + ui.esc((sign.inspector || '未填写') + (sign.inspector && sign.inspectorAt ? ' · ' + (ui.when(sign.inspectorAt) || '') : '')) + '</b></div>' +
        '<div><span>说明确认</span><b>' + (sign.agreed ? '已确认' : '未确认') + '</b></div>' +
        '<div><span>确认人</span><b>' + ui.esc(report && report.confirmedBy ? report.confirmedBy : '尚未确认') + '</b></div>' +
        '<div><span>确认时间</span><b>' + ui.esc(when || '尚未确认') + '</b></div>' +
      '</div>' +
      '<p class="onsite-report-foot">本单为现场记录，不构成最终结算；金额以暂估单与现场确认后的报价为准。</p>' +
    '</section>';
  }

  function extrasHtml(state, api, official, opts) {
    var o = opts || {};
    var html = '';
    if (o.info !== false) html += infoCardHtml(state, api);
    if (o.checklist !== false) html += checklistHtml(state, api, official);
    html += measuresHtml(state, api);
    html += issuesHtml(state, api);
    if (o.issue !== false) html += issueCardHtml(state, api, official);
    html += signHtml(state, api);
    if (o.report !== false) html += reportHtml(state, api, official);
    return html;
  }

  function renderPending(root, api) {
    var ui = api.ui;
    var state = api.state;
    var report = state.onsiteReport || null;
    var useDraft = !report && draftRepair.key === draftKeyOf(state);
    var repQty = report && report.repair ? report.repair.qty : (useDraft && draftRepair.qty !== '' ? draftRepair.qty : 3);
    var repPrice = report && report.repair ? report.repair.price : (useDraft && draftRepair.price !== '' ? draftRepair.price : 40);
    var repNote = report ? (report.note || '') : (useDraft ? draftRepair.note : '');
    var lockAttr = report ? ' disabled' : '';
    var before = api.quote.totals(state);
    // 用同一个计算函数计算「确认后」的口径，避免在页面里写死 1,080。
    var afterState = Object.assign({}, state, { onsiteConfirmed: true });
    if (report && report.repair) {
      afterState.officialEdits = Object.assign({}, state.officialEdits || {}, { repair: { qty: report.repair.qty, price: report.repair.price } });
    }
    var after = api.quote.totals(afterState);
    var procurement = api.quote.procurement(afterState);
    var delta = after.officialTotal - before.officialTotal;
    var customRows = api.quote.rows(state).filter(function (r) { return r.source !== 'official'; });
    var customPriced = customRows.filter(function (r) { return r.status !== 'pending'; }).length;
    var extraBlock = '';
    if (customRows.length) {
      extraBlock =
        '<div class="b18-card b18-card--soft onsite-extra">' +
          '<div class="onsite-extra-copy">' +
            '<p class="onsite-extra-label">扩展项（演示填写）</p>' +
            '<p class="onsite-extra-title">' + ui.esc(customRows.length) + ' 项 · ' +
              (customPriced ? '已定价 ' + ui.esc(customPriced) + ' 项 / 演示小计 ' + ui.esc(ui.money(before.customTotal)) : '待核价') +
            '</p>' +
            '<p class="b18-hint">扩展项单独计入演示小计，不改变官方样例的 960 → 1,080。</p>' +
          '</div>' +
          '<button class="b18-btn b18-btn-sm b18-btn-ghost" type="button" data-action="open-onsite-picker">＋ 添加现场新增项</button>' +
        '</div>';
    }

    root.innerHTML =
      '<div class="b18-page onsite-page">' +
        '<header class="b18-page-head onsite-head">' +
          '<div>' +
            '<p class="eyebrow">06 · 现场核查</p>' +
            '<h1>把现场记录，变成可核对的价格</h1>' +
            '<p class="lede">只需确认现场记录，报价、采购与进度一起更新。未核查的项目仍然不写 0 元。</p>' +
          '</div>' +
          '<span class="onsite-head-tip">' + ICON_CHECK + ' 现场记录 · 演示预填</span>' +
        '</header>' +
        flowCardHtml(state, api, true) +

        '<div class="onsite-layout">' +
          '<div class="onsite-main">' +
            '<article class="b18-card onsite-record" aria-labelledby="onsite-record-title">' +
              '<div class="onsite-record-top">' +
                '<span class="onsite-kicker">现场记录单 · 阶段 2</span>' +
                '<span class="b18-badge b18-badge-pending">待确认 · 演示预填</span>' +
              '</div>' +
              '<div class="onsite-record-body">' +
                '<h2 class="onsite-flow" id="onsite-record-title">' +
                  '<span class="onsite-flow-from">窗边起皮</span>' +
                  '<span class="onsite-flow-arrow" aria-hidden="true">→</span>' +
                  '<span class="onsite-flow-to">基层局部修补</span>' +
                '</h2>' +
                '<p class="onsite-record-sub">现场打开检查后新增的额外工序，按实际修补面积计价。</p>' +

                '<div class="onsite-metrics">' +
                  '<div class="onsite-metric">' +
                    '<span class="onsite-metric-label">数量</span>' +
                    '<span class="onsite-metric-value"><span id="onsite-metric-qty">' + ui.esc(repQty) + '</span><span class="onsite-metric-unit">平方米</span></span>' +
                  '</div>' +
                  '<div class="onsite-metric">' +
                    '<span class="onsite-metric-label">单价</span>' +
                    '<span class="onsite-metric-value">¥<span id="onsite-metric-price">' + ui.esc(repPrice) + '</span><span class="onsite-metric-unit">元 / 平方米</span></span>' +
                  '</div>' +
                  '<div class="onsite-metric onsite-metric--sum">' +
                    '<span class="onsite-metric-label">小计 · 额外工序</span>' +
                    '<span class="onsite-metric-value" id="onsite-metric-sum">' + ui.esc(ui.money(120)) + '</span>' +
                  '</div>' +
                '</div>' +

                '<dl class="onsite-meta">' +
                  '<div class="onsite-meta-item">' +
                    '<dt>记录来源</dt>' +
                    '<dd>已完成现场检查，未采购</dd>' +
                  '</div>' +
                  '<div class="onsite-meta-item">' +
                    '<dt>计价方式</dt>' +
                    '<dd id="onsite-metric-way">3 平方米 × 40 元 / 平方米</dd>' +
                  '</div>' +
                  '<div class="onsite-meta-item onsite-meta-item--wide">' +
                    '<dt>记录口径</dt>' +
                    '<dd>组委会模拟资料 · 第 2 阶段记录</dd>' +
                  '</div>' +
                '</dl>' +
              '</div>' +
            '</article>' +

            infoCardHtml(state, api) +
            checklistHtml(state, api, true) +

            '<article class="b18-card onsite-measure" aria-labelledby="onsite-measure-title">' +
              '<div class="onsite-block-head">' +
                '<h2 class="b18-section-title" id="onsite-measure-title">现场实测录入</h2>' +
                '<span class="b18-badge b18-badge-info">官方默认 3 平方米 × 40 元</span>' +
              '</div>' +
              '<div class="onsite-measure-grid">' +
                '<div class="b18-field">' +
                  '<label for="onsite-repair-qty">修补面积（平方米）</label>' +
                  '<input class="b18-input b18-num" id="onsite-repair-qty" type="number" min="0.01" step="0.01" inputmode="decimal" value="' + ui.esc(repQty) + '"' + lockAttr + '>' +
                '</div>' +
                '<div class="b18-field">' +
                  '<label for="onsite-repair-price">单价（元 / 平方米）</label>' +
                  '<input class="b18-input b18-num" id="onsite-repair-price" type="number" min="0.01" step="0.01" inputmode="decimal" value="' + ui.esc(repPrice) + '"' + lockAttr + '>' +
                '</div>' +
                '<div class="onsite-measure-sum" aria-live="polite">' +
                  '<span>本次新增小计</span>' +
                  '<strong class="b18-num" id="onsite-repair-subtotal">' + ui.esc(ui.money(120)) + '</strong>' +
                  '<small id="onsite-measure-hint">默认口径：3 平方米 × 40 元 = 120 元</small>' +
                '</div>' +
              '</div>' +
              '<div class="onsite-sketch-row" aria-label="现场示意图">' +
                '<figure class="onsite-sketch">' +
                  '<svg viewBox="0 0 220 120" role="img" aria-label="窗边起皮范围示意"><rect x="4" y="6" width="212" height="108" rx="8" fill="#faf6ee" stroke="#d3c5b1"/><rect x="150" y="22" width="46" height="76" rx="2" fill="#eef1f4" stroke="#9aa7b1" stroke-width="2"/><path d="M150 60h46M173 22v76" stroke="#9aa7b1" stroke-width="1.5"/><path d="M110 28c14 8 18 22 12 34s4 22-8 34" fill="none" stroke="#b9653f" stroke-width="2" stroke-dasharray="5 4"/><text x="14" y="26" font-size="11" fill="#7c7266">墙面</text><text x="14" y="104" font-size="11" fill="#7c7266">起皮范围 · 示意</text></svg>' +
                  '<figcaption>窗边起皮范围 · 示意（非实拍）</figcaption>' +
                '</figure>' +
                '<figure class="onsite-sketch">' +
                  '<svg viewBox="0 0 220 120" role="img" aria-label="基层局部修补范围示意"><rect x="4" y="6" width="212" height="108" rx="8" fill="#faf6ee" stroke="#d3c5b1"/><rect x="150" y="22" width="46" height="76" rx="2" fill="#eef1f4" stroke="#9aa7b1" stroke-width="2"/><rect x="108" y="30" width="34" height="60" rx="4" fill="#e7efe9" stroke="#2f5c4d" stroke-width="2" stroke-dasharray="4 3"/><text x="14" y="26" font-size="11" fill="#7c7266">基层局部修补</text><text x="14" y="104" font-size="11" fill="#7c7266">3 平方米 · 示意</text></svg>' +
                  '<figcaption>基层局部修补 3㎡ · 示意（非实拍）</figcaption>' +
                '</figure>' +
              '</div>' +
              '<div class="b18-field onsite-note-field">' +
                '<label for="onsite-note-input">现场记录补充 <span class="opt">选填 · 最多 200 字</span></label>' +
                '<textarea class="b18-textarea" id="onsite-note-input" maxlength="200" placeholder="例如：窗边起皮约 3 平方米，基层受潮，先局部铲除再修补"' + lockAttr + '>' + ui.esc(repNote) + '</textarea>' +
              '</div>' +
            '</article>' +

            '<p class="b18-note onsite-scope-note">' +
              '<strong>本次只确认「基层局部修补 3 平方米 × 40 元」。</strong>' +
              '窗边起皮的整体处理范围、木地板保护费与可施工日期仍需确认，仍为待核查项，不计入本次合计。' +
            '</p>' +
            extraBlock +
            extrasHtml(state, api, true, { info: false, checklist: false, report: false }) +
          '</div>' +

          '<aside class="b18-card onsite-impact" aria-labelledby="onsite-impact-title">' +
            '<p class="onsite-impact-eyebrow">确认前先看清</p>' +
            '<h2 id="onsite-impact-title">确认后会发生什么</h2>' +
            '<div class="impact-list">' +
              '<div class="impact-row">' +
                '<span class="impact-icon" aria-hidden="true">1</span>' +
                '<div>' +
                  '<div class="impact-label">报价合计</div>' +
                  '<div class="impact-value impact-price">' +
                    '<span class="impact-old">' + ui.esc(ui.money(before.officialTotal)) + '</span>' +
                    '<span class="impact-to" aria-hidden="true">→</span>' +
                    '<span class="impact-new" id="onsite-after-total">' + ui.esc(ui.money(after.officialTotal)) + '</span>' +
                    '<span class="impact-delta" id="onsite-delta">+' + ui.esc(delta) + ' 元</span>' +
                  '</div>' +
                '</div>' +
              '</div>' +
              '<div class="impact-row">' +
                '<span class="impact-icon" aria-hidden="true">2</span>' +
                '<div>' +
                  '<div class="impact-label">采购清单</div>' +
                  '<div class="impact-value">生成 ' + ui.esc(procurement.length) + ' 项 <small>· 未采购，不含规格与单价</small></div>' +
                '</div>' +
              '</div>' +
              '<div class="impact-row">' +
                '<span class="impact-icon" aria-hidden="true">3</span>' +
                '<div>' +
                  '<div class="impact-label">施工进度</div>' +
                  '<div class="impact-value">已核查 <small>→</small> 待采购</div>' +
                '</div>' +
              '</div>' +
            '</div>' +
            '<p class="b18-hint onsite-impact-foot">核查流程：工程管家在下方「② 出具核查内容」出具核查单 → 双方在「③ 双方确认」签字 → 工程管家点「双方确认并更新报价」，报价才会变。</p>' +
            '<p class="b18-hint onsite-impact-foot">确认后仍可回看现场记录；3 项待核查不会因此变成已解决。</p>' +
            '<p class="b18-hint onsite-impact-foot">本页为现场记录演示，不构成真实报价或施工承诺。</p>' +
          '</aside>' +
        '</div>' +
        reportHtml(state, api, true) +
      '</div>';

    bind(root, api);
  }

  function renderConfirmed(root, api) {
    var ui = api.ui;
    var state = api.state;
    var report = state.onsiteReport || null;
    var totals = api.quote.totals(state);
    var rows = api.quote.rows(state);
    var paint = null;
    var repair = null;
    rows.forEach(function (row) {
      if (row.id === 'paint') paint = row;
      if (row.id === 'repair') repair = row;
    });
    var procurement = api.quote.procurement(state);
    var verifiedAt = verifiedAtOf(state) ? ui.when(verifiedAtOf(state)) : '';
    var customRows = rows.filter(function (r) { return r.source !== 'official'; });
    var customPriced = customRows.filter(function (r) { return r.status !== 'pending'; }).length;
    var extraBlock = '';
    if (customRows.length) {
      extraBlock =
        '<div class="b18-card b18-card--soft onsite-extra onsite-extra--confirmed">' +
          '<div class="onsite-extra-copy">' +
            '<p class="onsite-extra-label">扩展项（演示填写）</p>' +
            '<p class="onsite-extra-title">' + ui.esc(customRows.length) + ' 项 · ' +
              (customPriced ? '已定价 ' + ui.esc(customPriced) + ' 项 / 演示小计 ' + ui.esc(ui.money(totals.customTotal)) : '待核价') +
            '</p>' +
            '<p class="b18-hint">扩展项单独计入演示小计，不影响上方官方样例合计；待核价项不计入。</p>' +
          '</div>' +
          '<button class="b18-btn b18-btn-sm b18-btn-ghost" type="button" data-action="open-onsite-picker">＋ 添加现场新增项</button>' +
        '</div>';
    }

    root.innerHTML =
      '<div class="b18-page onsite-page onsite-page--confirmed">' +
        '<header class="b18-page-head onsite-head">' +
          '<div>' +
            '<p class="eyebrow">06 · 现场核查</p>' +
            '<h1>现场核查已确认，报价已更新</h1>' +
            '<p class="lede">现场记录已写入，报价、采购清单与施工进度一起更新。</p>' +
          '</div>' +
          '<span class="b18-badge b18-badge-ok onsite-confirmed-badge">' + ICON_CHECK + ' 现场核查已确认</span>' +
        '</header>' +
        flowCardHtml(state, api, true) +

        '<div class="onsite-success-grid">' +
          '<section class="b18-card b18-card--brand onsite-result" aria-labelledby="onsite-result-label">' +
            '<div>' +
              '<p class="onsite-result-label" id="onsite-result-label">更新后两项合计 · 暂估</p>' +
              '<p class="onsite-result-amount">' + ui.esc(ui.money(totals.officialTotal)) + '</p>' +
              '<p class="onsite-result-sub">墙面涂刷 + 基层局部修补；不含尚未核价的项目。</p>' +
              '<div class="onsite-result-breakdown">' +
                '<span class="onsite-result-chip">墙面涂刷 <strong>' + ui.esc(ui.money(paint ? paint.amount : 960)) + '</strong></span>' +
                '<span class="onsite-result-chip">基层局部修补 <strong>' + ui.esc(ui.money(repair ? repair.amount : 120)) + '</strong></span>' +
              '</div>' +
            '</div>' +
            '<div class="onsite-result-foot">' +
              '<p>其余 ' + ui.esc(totals.officialPending) + ' 项待核查仍不计入：窗边起皮整体处理范围、木地板保护费、可施工日期（周五前未确认）。</p>' +
              '<p>本页为演示口径，不构成最终报价或施工承诺。</p>' +
            '</div>' +
          '</section>' +

          '<section class="b18-card onsite-detail" aria-labelledby="onsite-detail-title">' +
            '<div class="onsite-detail-head">' +
              '<h2 id="onsite-detail-title">本次确认的现场记录</h2>' +
              '<span class="b18-badge b18-badge-ok">已核查</span>' +
            '</div>' +
            '<div class="onsite-detail-record">' +
              '<div class="onsite-detail-name">窗边起皮 → 基层局部修补</div>' +
              '<div class="onsite-detail-formula">' + ui.esc(repair ? repair.qty : 3) + ' 平方米 × ' + ui.esc(repair ? repair.price : 40) + ' 元 / 平方米 = <strong>' + ui.esc(ui.money(repair ? repair.amount : 120)) + '</strong></div>' +
              '<p class="b18-hint">记录来源：已完成现场检查，未采购</p>' +
              (state.onsiteNote ? '<p class="onsite-verified-note">现场补充：' + ui.esc(state.onsiteNote) + '</p>' : '') +
              (repair && repair.edited ? '<p class="onsite-verified-note">面积为现场实测改写（演示），标「已修改」，可回暂估单还原官方 3 平方米 × 40 元。</p>' : '') +
            '</div>' +
            '<ul class="onsite-check-list onsite-check-list--mini">' +
              '<li class="check-row is-done"><span class="check-ico" aria-hidden="true">✓</span><div class="check-main"><strong>墙面涂刷</strong><small>' + ui.esc(paint ? (paint.qty + ' 平方米 × ' + paint.price + ' 元 = ' + ui.money(paint.amount)) : '32 平方米 × 30 元 = 960 元') + '</small></div><span class="b18-badge b18-badge-ok">已确认</span></li>' +
              '<li class="check-row is-done"><span class="check-ico" aria-hidden="true">✓</span><div class="check-main"><strong>基层局部修补</strong><small>' + ui.esc(repair ? (repair.qty + ' 平方米 × ' + repair.price + ' 元 = ' + ui.money(repair.amount)) : '3 平方米 × 40 元 = 120 元') + '</small></div><span class="b18-badge b18-badge-ok">已确认</span></li>' +
              '<li class="check-row"><span class="check-ico" aria-hidden="true">?</span><div class="check-main"><strong>窗边起皮整体处理范围 · 木地板保护 · 可施工日期</strong><small>仍待确认 ' + ui.esc(totals.officialPending) + ' 项，不计入合计</small></div><span class="b18-badge b18-badge-pending">仍待确认</span></li>' +
            '</ul>' +
            '<div class="onsite-detail-grid">' +
              '<div class="onsite-detail-tile">' +
                '<span class="onsite-detail-tile-label">采购清单</span>' +
                '<strong>已生成 ' + ui.esc(procurement.length) + ' 项</strong>' +
                '<span>状态：待采购</span>' +
              '</div>' +
              '<div class="onsite-detail-tile">' +
                '<span class="onsite-detail-tile-label">施工进度</span>' +
                '<strong>已核查 → 待采购</strong>' +
                '<span>下一步：签订合同，合同生效后进入施工</span>' +
              '</div>' +
            '</div>' +
            '<ul class="onsite-confirmed-meta" data-onsite-confirmed-meta>' +
              '<li><span>核查单号</span><strong>' + ui.esc(report ? report.code : '旧记录（无核查单）') + '</strong></li>' +
              '<li><span>施工单号</span><strong>' + ui.esc(state.build && state.build.code ? state.build.code : '—') + '</strong></li>' +
              '<li><span>确认人</span><strong>' + ui.esc(report && report.confirmedBy ? report.confirmedBy : '—') + '</strong></li>' +
              '<li><span>双方确认时间</span><strong>' + ui.esc(report && report.confirmedAt ? (ui.when(report.confirmedAt) || '') : (verifiedAt || '—')) + '</strong></li>' +
            '</ul>' +
            (verifiedAt ? '<p class="onsite-verified-time">确认时间：' + ui.esc(verifiedAt) + '</p>' : '') +
          '</section>' +
        '</div>' +

        extraBlock +
        extrasHtml(state, api, true, {}) +

        '<div class="b18-card b18-card--soft onsite-next">' +
          '<div>' +
            '<h2 class="b18-section-title">下一步：签订合同</h2>' +
            '<p class="b18-hint">合同由装修业务员生成并双方签署；合同生效后进入施工：采购项逐项下单、到货、验收入场，12 道工序依次推进。</p>' +
          '</div>' +
          '<div class="b18-actions onsite-next-actions">' +
            '<button class="b18-btn b18-btn-primary" type="button" data-action="go-build">去签合同 ' + ICON_ARROW + '</button>' +
            '<button class="b18-btn b18-btn-ghost" type="button" data-action="go-quote">查看更新后的暂估单</button>' +
          '</div>' +
        '</div>' +
      '</div>';

    bind(root, api);
  }

  /* ---------- 扩展模板：现场核查 ---------- */

  function templateOf(api, state) {
    var tpl = (api.catalog && api.catalog.TEMPLATE_BY_ID && api.catalog.TEMPLATE_BY_ID[state.templateId]) || { name: '扩展模板', desc: '' };
    // 按「改造范围」生成的清单：现场页标题用范围标签（整屋全改 · 轻改 · 半包 等）。
    if (state.scope && state.scope.label && api.config && typeof api.config.scopeLabel === 'function') {
      return Object.assign({}, tpl, { name: api.config.scopeLabel(state) });
    }
    return tpl;
  }

  function scopeListHtml(rows, ui) {
    if (!rows.length) return '<li class="ext-empty-line">还没有项目。点击「添加现场新增项」或回到暂估单从项目库添加。</li>';
    return rows.map(function (row) {
      var pending = row.status === 'pending';
      return '<li class="ext-scope-row' + (pending ? ' is-pending' : '') + '">' +
        '<div class="ext-scope-main">' +
          '<span class="ext-scope-name">' + ui.esc(row.name) + '</span>' +
          (row.note ? '<span class="ext-scope-note">' + ui.esc(row.note) + '</span>' : '') +
        '</div>' +
        '<div class="ext-scope-qty">' + (row.qty != null ? ui.esc(row.qty + ' ' + (row.unit || '')) : '数量待填') + '</div>' +
        '<div class="ext-scope-status">' + (pending
          ? '<span class="b18-badge b18-badge-pending">待核价</span>'
          : '<span class="b18-badge b18-badge-ok">演示填写</span><span class="ext-scope-amount">' + ui.esc(ui.money(row.amount)) + '</span>') +
        '</div>' +
      '</li>';
    }).join('');
  }

  function onsiteItemsHtml(state, ui) {
    var items = (state.customItems || []).filter(function (x) { return x.origin === 'onsite'; });
    if (!items.length) return '<p class="b18-hint">还没有现场新增项。可从项目库添加；加入后回暂估单填写数量与演示单价，未填写前按待核价处理。</p>';
    return '<ul class="ext-onsite-list">' + items.map(function (x) {
      var priced = x.qty != null && x.price != null && Number(x.qty) > 0 && Number(x.price) > 0;
      return '<li><span class="ext-onsite-name">' + ui.esc(x.name) + '</span>' +
        '<span class="ext-onsite-meta">' + ui.esc((x.qty == null ? '数量待填' : x.qty) + ' ' + (x.unit || '')) + '</span>' +
        (priced ? '<span class="b18-badge b18-badge-ok">演示填写 ' + ui.esc(ui.money(Number(x.qty) * Number(x.price))) + '</span>'
          : '<span class="b18-badge b18-badge-pending">待核价</span>') + '</li>';
    }).join('') + '</ul>';
  }

  function renderExtensionPending(root, api) {
    var ui = api.ui;
    var state = api.state;
    var report = state.onsiteReport || null;
    var lockAttr = report ? ' disabled' : '';
    var repNote = report ? (report.note || '') : (draftRepair.key === draftKeyOf(state) ? draftRepair.note : '');
    var tpl = templateOf(api, state);
    var rows = api.quote.rows(state);
    var totals = api.quote.totals(state);
    var pendingCount = rows.filter(function (r) { return r.status === 'pending'; }).length;
    var pricedCount = rows.length - pendingCount;
    var summary = totals.hasPriced ? ui.money(totals.total) : '待核价';

    root.innerHTML =
      '<div class="b18-page onsite-page onsite-page--ext">' +
        '<header class="b18-page-head onsite-head">' +
          '<div>' +
            '<p class="eyebrow">06 · 现场核查 · 扩展模板</p>' +
            '<h1>现场记录（演示模板）</h1>' +
            '<p class="lede">扩展模板不会自动注入官方样例的基层局部修补；现场新增项按待核价进入清单，填写数量与演示单价后才计入演示合计。</p>' +
          '</div>' +
          '<span class="onsite-head-tip">扩展模板 · ' + ui.esc(tpl.name) + '</span>' +
        '</header>' +
        flowCardHtml(state, api, false) +

        '<div class="onsite-layout">' +
          '<div class="onsite-main">' +
            '<article class="b18-card onsite-record" aria-labelledby="onsite-ext-record-title">' +
              '<div class="onsite-record-top">' +
                '<span class="onsite-kicker">当前模板 · ' + ui.esc(tpl.name) + '</span>' +
                '<span class="b18-badge b18-badge-pending">扩展模板 · 演示</span>' +
              '</div>' +
              '<div class="onsite-record-body">' +
                '<h2 class="onsite-ext-title" id="onsite-ext-record-title">先看范围，再确认现场记录</h2>' +
                '<p class="onsite-record-sub">' + ui.esc(tpl.desc || '') + '</p>' +
                '<div class="onsite-ext-stats">' +
                  '<div class="onsite-ext-stat"><span>当前范围</span><strong>' + ui.esc(rows.length) + '<small> 项</small></strong></div>' +
                  '<div class="onsite-ext-stat"><span>已定价 · 演示填写</span><strong>' + ui.esc(pricedCount) + '<small> 项</small></strong></div>' +
                  '<div class="onsite-ext-stat"><span>待核价</span><strong>' + ui.esc(pendingCount) + '<small> 项</small></strong></div>' +
                '</div>' +
                '<h3 class="onsite-ext-subtitle">当前模板范围</h3>' +
                '<ul class="ext-scope-list">' + scopeListHtml(rows, ui) + '</ul>' +
              '</div>' +
            '</article>' +

            '<section class="b18-card b18-card--soft onsite-ext-onsite" aria-labelledby="onsite-ext-onsite-title">' +
              '<div class="onsite-extra-head">' +
                '<div><p class="onsite-extra-label">现场新增</p><h2 class="onsite-ext-subtitle" id="onsite-ext-onsite-title">现场新增项</h2></div>' +
                '<button class="b18-btn b18-btn-sm b18-btn-ghost" type="button" data-action="open-onsite-picker">＋ 添加现场新增项</button>' +
              '</div>' +
              onsiteItemsHtml(state, ui) +
              '<p class="b18-hint">数量与演示单价请回暂估单填写；未填写前不生成采购项，也不计入演示合计。</p>' +
            '</section>' +

            '<section class="b18-card b18-card--soft onsite-note-card">' +
              '<div class="b18-field onsite-note-field">' +
                '<label for="onsite-note-input">现场记录补充 <span class="opt">选填 · 最多 200 字</span></label>' +
                '<textarea class="b18-textarea" id="onsite-note-input" maxlength="200" placeholder="例如：现场查看后未新增修补项，窗边范围仍需复查"' + lockAttr + '>' + ui.esc(repNote) + '</textarea>' +
              '</div>' +
            '</section>' +

            '<p class="b18-note onsite-scope-note">' +
              '<strong>为什么这里没有 1,080 元？</strong> 1,080 元只属于官方样例「保留木地板的客厅」。扩展模板只带项目范围与示例数量，单价全部为空并标「待核价」；页面固定提示「非组委会数据」。' +
            '</p>' +
            extrasHtml(state, api, false, { report: false }) +
          '</div>' +

          '<aside class="b18-card onsite-impact" aria-labelledby="onsite-ext-impact-title">' +
            '<p class="onsite-impact-eyebrow">确认前先看清</p>' +
            '<h2 id="onsite-ext-impact-title">确认后会发生什么</h2>' +
            '<div class="impact-list">' +
              '<div class="impact-row">' +
                '<span class="impact-icon" aria-hidden="true">1</span>' +
                '<div><div class="impact-label">演示合计</div>' +
                '<div class="impact-value impact-price"><span class="impact-new">' + ui.esc(summary) + '</span>' +
                '<span class="impact-delta">不自动加 120 元</span></div>' +
                '<span class="b18-hint">当前已定价 ' + ui.esc(pricedCount) + ' 项 / 待核价 ' + ui.esc(pendingCount) + ' 项</span></div>' +
              '</div>' +
              '<div class="impact-row">' +
                '<span class="impact-icon" aria-hidden="true">2</span>' +
                '<div><div class="impact-label">采购清单</div>' +
                '<div class="impact-value">按已定价项目推导 <small>· 未采购，不含规格与单价</small></div>' +
                '<span class="b18-hint">待核价项目不会进入采购清单。</span></div>' +
              '</div>' +
              '<div class="impact-row">' +
                '<span class="impact-icon" aria-hidden="true">3</span>' +
                '<div><div class="impact-label">施工进度</div>' +
                '<div class="impact-value">已核查 <small>→</small> 待采购</div>' +
                '<span class="b18-hint">进度为演示登记，非工地实时监控。</span></div>' +
              '</div>' +
            '</div>' +
            '<p class="b18-hint onsite-impact-foot">核查流程：工程管家在下方「② 出具核查内容」出具核查单 → 双方在「③ 双方确认」签字 → 工程管家点「双方确认并更新报价」（扩展模板不改变演示合计）。</p>' +
            '<p class="b18-hint onsite-impact-foot">确认后仍可回看现场记录；待核价项不会变成已定价。</p>' +
            '<p class="b18-hint onsite-impact-foot">本页为扩展模板演示，不构成真实报价或施工承诺。</p>' +
          '</aside>' +
        '</div>' +
        reportHtml(state, api, false) +
      '</div>';

    bind(root, api);
  }

  function renderExtensionConfirmed(root, api) {
    var ui = api.ui;
    var state = api.state;
    var report = state.onsiteReport || null;
    var tpl = templateOf(api, state);
    var totals = api.quote.totals(state);
    var rows = api.quote.rows(state);
    var procurement = api.quote.procurement(state);
    var pendingCount = totals.pendingCount;
    var pricedCount = rows.filter(function (r) { return r.status !== 'pending'; }).length;
    var summary = totals.hasPriced ? ui.money(totals.total) : '待核价';
    var verifiedAt = verifiedAtOf(state) ? ui.when(verifiedAtOf(state)) : '';

    root.innerHTML =
      '<div class="b18-page onsite-page onsite-page--ext onsite-page--confirmed">' +
        '<header class="b18-page-head onsite-head">' +
          '<div>' +
            '<p class="eyebrow">06 · 现场核查 · 扩展模板</p>' +
            '<h1>现场核查已确认（演示模板）</h1>' +
            '<p class="lede">扩展模板的现场记录已确认；不会自动加入官方样例的 3㎡ × 40 元，演示合计只随已填写数量和演示单价的项目变化。</p>' +
          '</div>' +
          '<span class="b18-badge b18-badge-ok onsite-confirmed-badge">' + ICON_CHECK + ' 现场核查已确认</span>' +
        '</header>' +
        flowCardHtml(state, api, false) +

        '<div class="onsite-success-grid">' +
          '<section class="b18-card b18-card--brand onsite-result" aria-labelledby="onsite-ext-result-label">' +
            '<div>' +
              '<p class="onsite-result-label" id="onsite-ext-result-label">演示合计（价格由填写者确定）</p>' +
              '<p class="onsite-result-amount">' + ui.esc(summary) + '</p>' +
              '<p class="onsite-result-sub">' + (totals.hasPriced
                ? '含 ' + ui.esc(pendingCount) + ' 项待核价未计入；演示单价来自填写者输入，非企业报价。'
                : '全部项目仍为待核价：请回暂估单填写数量与演示单价。') + '</p>' +
              '<div class="onsite-result-breakdown">' +
                '<span class="onsite-result-chip">已定价 <strong>' + ui.esc(pricedCount) + ' 项</strong></span>' +
                '<span class="onsite-result-chip">待核价 <strong>' + ui.esc(pendingCount) + ' 项</strong></span>' +
                '<span class="onsite-result-chip">官方自动新增 <strong>0 项</strong></span>' +
              '</div>' +
            '</div>' +
            '<div class="onsite-result-foot">' +
              '<p>扩展模板不自动注入官方样例的基层局部修补；采购清单只按已定价项目推导。</p>' +
              '<p>本页为演示口径，不构成最终报价或施工承诺。</p>' +
            '</div>' +
          '</section>' +

          '<section class="b18-card onsite-detail" aria-labelledby="onsite-ext-detail-title">' +
            '<div class="onsite-detail-head">' +
              '<h2 id="onsite-ext-detail-title">本次确认的现场记录</h2>' +
              '<span class="b18-badge b18-badge-ok">已核查</span>' +
            '</div>' +
            '<div class="onsite-detail-record">' +
              '<div class="onsite-detail-name">现场记录 · ' + ui.esc(tpl.name) + '</div>' +
              '<div class="onsite-detail-formula">模板范围 ' + ui.esc(rows.length) + ' 项 · 已定价 ' + ui.esc(pricedCount) + ' 项</div>' +
              '<p class="b18-hint">记录来源：' + ui.esc(tpl.badge || '扩展模板') + ' · 演示。</p>' +
              (state.onsiteNote ? '<p class="onsite-verified-note">现场补充：' + ui.esc(state.onsiteNote) + '</p>' : '') +
            '</div>' +
            '<div class="onsite-detail-grid">' +
              '<div class="onsite-detail-tile">' +
                '<span class="onsite-detail-tile-label">采购清单</span>' +
                '<strong>' + (procurement.length ? '可推导 ' + ui.esc(procurement.length) + ' 项' : '暂无可推导采购项') + '</strong>' +
                '<span>' + (procurement.length ? '状态：待采购' : '全部待核价或未定价') + '</span>' +
              '</div>' +
              '<div class="onsite-detail-tile">' +
                '<span class="onsite-detail-tile-label">施工进度</span>' +
                '<strong>已核查 → 待采购</strong>' +
                '<span>下一步：签订合同，合同生效后进入施工</span>' +
              '</div>' +
            '</div>' +
            '<ul class="onsite-confirmed-meta" data-onsite-confirmed-meta>' +
              '<li><span>核查单号</span><strong>' + ui.esc(report ? report.code : '旧记录（无核查单）') + '</strong></li>' +
              '<li><span>施工单号</span><strong>' + ui.esc(state.build && state.build.code ? state.build.code : '—') + '</strong></li>' +
              '<li><span>确认人</span><strong>' + ui.esc(report && report.confirmedBy ? report.confirmedBy : '—') + '</strong></li>' +
              '<li><span>双方确认时间</span><strong>' + ui.esc(report && report.confirmedAt ? (ui.when(report.confirmedAt) || '') : (verifiedAt || '—')) + '</strong></li>' +
            '</ul>' +
            (verifiedAt ? '<p class="onsite-verified-time">确认时间：' + ui.esc(verifiedAt) + '</p>' : '') +
          '</section>' +
        '</div>' +

        '<div class="b18-card b18-card--soft onsite-extra onsite-extra--confirmed">' +
          '<div class="onsite-extra-copy">' +
            '<p class="onsite-extra-label">现场新增项</p>' +
            '<p class="onsite-extra-title">' + ui.esc((state.customItems || []).filter(function (x) { return x.origin === 'onsite'; }).length) + ' 项</p>' +
            '<p class="b18-hint">可在确认后继续从项目库添加；新增项按待核价加入清单，需回暂估单填写数量与演示单价。</p>' +
          '</div>' +
          '<button class="b18-btn b18-btn-sm b18-btn-ghost" type="button" data-action="open-onsite-picker">＋ 添加现场新增项</button>' +
        '</div>' +
        extrasHtml(state, api, false, {}) +

        '<div class="b18-card b18-card--soft onsite-next">' +
          '<div>' +
            '<h2 class="b18-section-title">下一步：签订合同</h2>' +
            '<p class="b18-hint">扩展模板的采购项只来自已定价项目；未填写数量或单价的项目不会生成采购项。</p>' +
          '</div>' +
          '<div class="b18-actions onsite-next-actions">' +
            '<button class="b18-btn b18-btn-primary" type="button" data-action="go-build">去签合同 ' + ICON_ARROW + '</button>' +
            '<button class="b18-btn b18-btn-ghost" type="button" data-action="go-quote">查看更新后的暂估单</button>' +
          '</div>' +
        '</div>' +
      '</div>';

    bind(root, api);
  }

  B18.screens.onsite = {
    id: 'onsite',
    render: function (root, api) {
      var official = api.quote.isOfficialTemplate(api.state);
      if (official) {
        if (api.state.onsiteConfirmed === true) renderConfirmed(root, api);
        else renderPending(root, api);
      } else {
        if (api.state.onsiteConfirmed === true) renderExtensionConfirmed(root, api);
        else renderExtensionPending(root, api);
      }
    }
  };
})();

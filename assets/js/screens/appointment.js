(function () {
  'use strict';

  var B18 = window.B18;
  var SLOTS = ['上午 9:00–12:00', '下午 14:00–17:00', '傍晚 17:30–19:30'];

  // 仅在屏内使用的选项文案：值是写进状态与 form 的稳定 id。
  var HOUSE_TYPES = [ { v: 'living', label: '客厅墙面翻新' }, { v: 'whole', label: '整屋翻新' }, { v: 'kitchen', label: '厨房局部' }, { v: 'bath', label: '卫生间局部' }, { v: 'other', label: '其他' } ];
  var RESIDENTS = [ { v: 'yes', label: '有人居住' }, { v: 'no', label: '空置' }, { v: 'sometimes', label: '偶尔居住' } ];
  var DEADLINES = [ { v: 'friday', label: '周五前' }, { v: 'twoweeks', label: '两周内' }, { v: 'flexible', label: '时间灵活' } ];
  var PREP_ITEMS = [
    { id: 'floor', label: '给木地板铺好保护垫（或收起易刮蹭物品）' },
    { id: 'passage', label: '清出门口到墙边的通道' },
    { id: 'belongings', label: '收好易碎与贵重物品' },
    { id: 'window', label: '拍下窗边起皮的位置，方便现场对照' },
    { id: 'contact', label: '保持电话畅通，留意上门时段' }
  ];

  // 仅用于「修改预约」的屏内视图切换，不写入演示状态。
  var editingExisting = false;

  function pad(n) {
    return n < 10 ? '0' + n : '' + n;
  }

  function dateStamp(offsetDays) {
    var d = new Date();
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() + offsetDays);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function formatDateCN(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
    if (!m) return iso || '—';
    var d = new Date(+m[1], +m[2] - 1, +m[3]);
    var wd = ['日', '一', '二', '三', '四', '五', '六'][d.getDay()];
    return m[1] + ' 年 ' + (+m[2]) + ' 月 ' + (+m[3]) + ' 日 · 周' + wd;
  }

  function quickDates() {
    var out = [];
    var base = new Date();
    base.setHours(12, 0, 0, 0);
    for (var k = 1; k <= 7; k++) {
      var d = new Date(base);
      d.setDate(d.getDate() + k);
      var wd = ['日', '一', '二', '三', '四', '五', '六'][d.getDay()];
      out.push({
        iso: d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()),
        top: k === 1 ? '明天' : (k === 2 ? '后天' : '周' + wd),
        sub: (d.getMonth() + 1) + '/' + d.getDate()
      });
    }
    return out;
  }

  function fieldError(form, name) {
    return form.querySelector('[data-err="' + name + '"]');
  }

  function setError(form, name, message) {
    var err = fieldError(form, name);
    if (err) {
      err.textContent = message || '';
      err.hidden = !message;
    }
    var inputs = form.querySelectorAll('[name="' + name + '"]');
    Array.prototype.forEach.call(inputs, function (input) {
      input.classList.toggle('has-error', !!message);
      if (message) input.setAttribute('aria-invalid', 'true');
      else input.removeAttribute('aria-invalid');
    });
  }

  function clearErrors(form) {
    Array.prototype.forEach.call(form.querySelectorAll('.b18-field-error'), function (el) {
      el.textContent = '';
      el.hidden = true;
    });
    Array.prototype.forEach.call(form.querySelectorAll('.has-error'), function (el) {
      el.classList.remove('has-error');
      el.removeAttribute('aria-invalid');
    });
  }

  function showGeneralError(form, message) {
    var box = form.querySelector('#appt-form-error');
    if (!box) return;
    box.textContent = message || '';
    box.hidden = !message;
  }

  function readAndValidate(form, minDate) {
    var dateEl = form.querySelector('[name="date"]');
    var slotEl = form.querySelector('input[name="slot"]:checked');
    var addressEl = form.querySelector('[name="address"]');
    var contactEl = form.querySelector('[name="contact"]');
    var noteEl = form.querySelector('[name="note"]');
    var phoneEl = form.querySelector('[name="phone"]');
    var houseEl = form.querySelector('[name="houseType"]');
    var areaEl = form.querySelector('[name="area"]');
    var residentsEl = form.querySelector('[name="residents"]');
    var keepFloorEl = form.querySelector('[name="keepFloor"]');
    var deadlineEl = form.querySelector('[name="deadline"]');
    var errors = {};

    var date = dateEl ? dateEl.value.trim() : '';
    var slot = slotEl ? slotEl.value : '';
    var address = addressEl ? addressEl.value.trim() : '';
    var contact = contactEl ? contactEl.value.trim() : '';
    var note = noteEl ? noteEl.value.trim() : '';
    var phone = phoneEl ? phoneEl.value.replace(/[\s-]/g, '') : '';
    var houseType = houseEl ? houseEl.value : '';
    var areaRaw = areaEl ? areaEl.value.trim() : '';
    var area = areaRaw === '' ? null : Number(areaRaw);
    var residents = residentsEl ? residentsEl.value : '';
    var keepFloor = !!(keepFloorEl && keepFloorEl.checked);
    var deadline = deadlineEl ? deadlineEl.value : '';

    if (!date) errors.date = '请选择上门日期。';
    else if (date < minDate) errors.date = '请选择明天及之后的日期。';
    if (!slot) errors.slot = '请选择一个上门时段。';
    if (!address) errors.address = '请填写上门地址。';
    if (!contact) errors.contact = '请填写联系人。';
    if (phone && !/^1[3-9]\d{9}$/.test(phone)) errors.phone = '手机号格式不对：请填 11 位手机号，或留空。';
    if (area !== null && (!isFinite(area) || area <= 0 || area > 2000)) errors.area = '面积请填 0–2000 之间的数字，或留空。';

    return {
      errors: errors,
      values: {
        date: date, slot: slot, address: address, contact: contact, note: note,
        phone: phone, houseType: houseType, area: areaRaw === '' ? null : area,
        residents: residents, keepFloor: keepFloor, deadline: deadline
      }
    };
  }

  function headerHtml(state, api, showSuccess) {
    var ui = api.ui;
    var total = api.quote.totals(state).total;
    return '' +
      '<header class="b18-page-head appointment-head">' +
        '<div>' +
          '<p class="eyebrow">05 · 预约上门</p>' +
          '<h1>预约现场核查</h1>' +
          '<p class="lede">' + (showSuccess
            ? '预约已记下。接下来由工作人员上门核查，再把现场记录带回报价单。'
            : '先约一个方便的时间，让工作人员上门看看墙皮、地板保护与可施工日期。') + '</p>' +
        '</div>' +
        '<div class="appointment-head-side">' +
          '<span class="appointment-head-kicker">当前暂估</span>' +
          '<strong class="appointment-head-amount b18-num">' + ui.money(total) + '</strong>' +
          '<span class="b18-hint">现场核查后更新</span>' +
        '</div>' +
      '</header>';
  }

  function asideStepsHtml() {
    return '' +
      '<aside class="appointment-aside">' +
        '<section class="b18-card b18-card--soft appointment-steps-card">' +
          '<h2 class="b18-section-title">预约之后会发生什么</h2>' +
          '<ol class="appointment-steps">' +
            '<li>' +
              '<span class="appointment-step-num" aria-hidden="true">1</span>' +
              '<div><strong>上门核查</strong><p>看窗边起皮范围、木地板保护与可施工日期。</p></div>' +
            '</li>' +
            '<li>' +
              '<span class="appointment-step-num" aria-hidden="true">2</span>' +
              '<div><strong>录入现场记录</strong><p>例如确认基层局部修补 3 平方米 × 40 元 = 120 元。</p></div>' +
            '</li>' +
            '<li>' +
              '<span class="appointment-step-num" aria-hidden="true">3</span>' +
              '<div><strong>更新暂估单</strong><p>960 元 + 120 元 = 1,080 元，并生成采购清单与进度。</p></div>' +
            '</li>' +
          '</ol>' +
        '</section>' +
        '<section class="b18-card b18-card--clay appointment-note-card">' +
          '<p class="appointment-note-label">口径提醒</p>' +
          '<p>暂估 960 元不含窗边起皮、木地板保护与可施工日期确认；现场核查后才更新，不承诺最终价或工期。</p>' +
        '</section>' +
      '</aside>';
  }

  function formHtml(state, api, minDate) {
    var ui = api.ui;
    var esc = ui.esc;
    var appt = state.appointment || {};
    var isEdit = !!state.appointment;
    var slotOptions = SLOTS.map(function (slot) {
      var checked = appt.slot === slot ? ' checked' : '';
      return '' +
        '<label class="slot-option">' +
          '<input type="radio" name="slot" value="' + esc(slot) + '"' + checked + '>' +
          '<span>' + esc(slot) + '</span>' +
        '</label>';
    }).join('');

    function selectHtml(name, id, options, current, placeholder) {
      return '<select class="b18-select" id="' + id + '" name="' + name + '">' +
        '<option value="">' + placeholder + '</option>' +
        options.map(function (o) {
          return '<option value="' + esc(o.v) + '"' + (current === o.v ? ' selected' : '') + '>' + esc(o.label) + '</option>';
        }).join('') +
      '</select>';
    }

    var quick = quickDates().map(function (q) {
      var active = appt.date === q.iso;
      return '<button class="quick-date' + (active ? ' is-active' : '') + '" type="button" data-quick-date="' + esc(q.iso) + '" aria-pressed="' + (active ? 'true' : 'false') + '">' +
        '<strong>' + esc(q.top) + '</strong><small class="b18-num">' + esc(q.sub) + '</small></button>';
    }).join('');

    return '' +
      '<div class="appointment-layout">' +
        '<section class="b18-card appointment-form-card">' +
          '<div class="appointment-card-head">' +
            '<div>' +
              '<h2 class="b18-section-title">' + (isEdit ? '修改预约信息' : '预约信息') + '</h2>' +
              '<p class="b18-hint">带 <span class="req">*</span> 为必填；信息仅保存在本机浏览器。</p>' +
            '</div>' +
            '<span class="b18-badge b18-badge-info">演示预约</span>' +
          '</div>' +
          '<form id="appointment-form" class="appointment-form" novalidate>' +
            // v1.7：日期与上门时段合成一块「上门时间」；手机号从时段右侧移出，单独占一行。
            '<div class="b18-field appt-time-field" data-appt-time>' +
              '<label for="appt-date">上门时间 <span class="req">*</span></label>' +
              '<div class="quick-dates" role="group" aria-label="快捷选择日期">' + quick + '</div>' +
              '<input class="b18-input" type="date" id="appt-date" name="date" min="' + minDate + '" value="' + esc(appt.date || '') + '">' +
              '<p class="b18-field-error" data-err="date" hidden></p>' +
              '<p class="appt-sublabel" id="appt-slot-label">上门时段 <span class="req">*</span></p>' +
              '<div class="slot-group" role="radiogroup" aria-labelledby="appt-slot-label">' + slotOptions + '</div>' +
              '<p class="b18-field-error" data-err="slot" hidden></p>' +
            '</div>' +
            '<div class="b18-field appt-phone-field" data-appt-phone>' +
              '<label for="appt-phone">手机号 <span class="opt">选填</span></label>' +
              '<input class="b18-input" type="tel" id="appt-phone" name="phone" inputmode="numeric" maxlength="11" autocomplete="tel" ' +
                'placeholder="11 位手机号（演示填写）" value="' + esc(appt.phone || '') + '">' +
              '<p class="b18-field-error" data-err="phone" hidden></p>' +
            '</div>' +

            '<div class="b18-field">' +
              '<label for="appt-address">上门地址 <span class="req">*</span></label>' +
              B18.pick.field({ id: 'appt-address', className: 'b18-input', value: appt.address || '', maxlength: 120, placeholder: '例如：昆明市五华区 XX 小区 3 栋 501（可点选）', presets: 'contractAddress', attrs: 'name="address" autocomplete="street-address" aria-label="上门地址"' }) +
              '<p class="b18-field-error" data-err="address" hidden></p>' +
            '</div>' +

            '<div class="appointment-form-grid appointment-form-grid--contact">' +
              '<div class="b18-field">' +
                '<label for="appt-contact">联系人 <span class="req">*</span></label>' +
                B18.pick.field({ id: 'appt-contact', className: 'b18-input', value: appt.contact || '', maxlength: 40, placeholder: '如：王女士（可点选）', presets: ['王女士', '李先生', '张先生', '陈女士', '刘女士'], attrs: 'name="contact" autocomplete="name" aria-label="联系人"' }) +
                '<p class="b18-field-error" data-err="contact" hidden></p>' +
              '</div>' +
              '<div class="b18-field">' +
                '<label for="appt-note">备注 <span class="opt">选填</span></label>' +
                B18.pick.field({ id: 'appt-note', className: 'b18-input', value: appt.note || '', maxlength: 300, placeholder: '例如：保留木地板，希望周五前完工（可点选）', presets: 'appointmentNote', attrs: 'name="note" aria-label="备注"' }) +
              '</div>' +
            '</div>' +

            '<fieldset class="appt-house">' +
              '<legend>房屋情况 <span class="opt">选填 · 帮工作人员提前准备</span></legend>' +
              '<div class="appointment-form-grid">' +
                '<div class="b18-field">' +
                  '<label for="appt-house-type">房屋类型</label>' +
                  selectHtml('houseType', 'appt-house-type', HOUSE_TYPES, appt.houseType || '', '请选择（选填）') +
                '</div>' +
                '<div class="b18-field">' +
                  '<label for="appt-area">房屋面积（平方米）</label>' +
                  '<input class="b18-input" type="number" id="appt-area" name="area" min="1" max="2000" step="1" inputmode="decimal" placeholder="如 60（选填）" value="' + esc(appt.area == null ? '' : appt.area) + '">' +
                  '<p class="b18-field-error" data-err="area" hidden></p>' +
                '</div>' +
                '<div class="b18-field">' +
                  '<label for="appt-residents">居住状态</label>' +
                  selectHtml('residents', 'appt-residents', RESIDENTS, appt.residents || '', '请选择（选填）') +
                '</div>' +
                '<div class="b18-field">' +
                  '<label for="appt-deadline">期望完工</label>' +
                  selectHtml('deadline', 'appt-deadline', DEADLINES, appt.deadline || '', '请选择（选填）') +
                '</div>' +
              '</div>' +
              '<label class="appt-check"><input type="checkbox" name="keepFloor" value="keep"' + (appt.keepFloor ? ' checked' : '') + '><span>木地板要保留（按原样保护，保护费用待现场核查确认）</span></label>' +
            '</fieldset>' +

            '<p class="b18-field-error appointment-form-error" id="appt-form-error" role="alert" hidden></p>' +

            '<div class="appointment-form-foot">' +
              '<p class="b18-hint">演示预约，不会真实上门服务；信息只保存在本机浏览器。</p>' +
              '<div class="appointment-form-actions">' +
                (isEdit ? '<button type="button" class="b18-btn b18-btn-ghost" id="appt-cancel-edit">取消修改</button>' : '') +
                '<button type="submit" class="b18-btn b18-btn-primary" id="appt-submit">' + (isEdit ? '保存修改（演示）' : '提交预约（演示）') + ' →</button>' +
              '</div>' +
            '</div>' +
          '</form>' +
        '</section>' +
        asideStepsHtml() +
      '</div>';
  }

  function timelineHtml(state, appt, ui) {
    var done = state.onsiteConfirmed === true;
    var confirmed = appt.status === 'confirmed';
    var reportIssued = !done && !!state.onsiteReport;
    var steps = [
      { name: '已提交', desc: '预约信息已记录', state: 'done', time: ui.when(appt.createdAt) || '' },
      { name: confirmed ? '已确认' : '待确认', desc: done ? '已进入现场核查' : (confirmed ? '已确认 · ' + (appt.confirmedBy || '装修业务员') : '等待装修业务员确认时段'), state: (done || confirmed) ? 'done' : 'current', time: '' },
      { name: '上门核查', desc: done ? '已完成现场核查' : (reportIssued ? '已出具核查单 · 待双方确认' : '按预约日期上门'), state: (done || reportIssued) ? 'done' : (confirmed ? 'current' : 'pending'), time: '' },
      { name: '更新报价', desc: done ? '报价已更新为 1,080 元口径' : (reportIssued ? '双方确认后更新暂估单' : '核查后更新暂估单'), state: (done || reportIssued) ? 'current' : 'pending', time: '' }
    ];
    return '<ol class="appt-timeline" aria-label="预约进度">' + steps.map(function (st) {
      return '<li class="appt-tl-item is-' + st.state + '">' +
        '<span class="appt-tl-dot" aria-hidden="true">' + (st.state === 'done' ? '✓' : '') + '</span>' +
        '<div class="appt-tl-body"><strong>' + ui.esc(st.name) + '</strong>' +
          '<small>' + ui.esc(st.desc) + '</small>' +
          (st.time ? '<em class="b18-num">' + ui.esc(st.time) + '</em>' : '') +
        '</div>' +
      '</li>';
    }).join('') + '</ol>';
  }

  function prepHtml(state, ui) {
    var done = Array.isArray(state.apptPrep) ? state.apptPrep : [];
    var set = {};
    done.forEach(function (id) { set[id] = true; });
    var items = PREP_ITEMS.map(function (it) {
      var on = !!set[it.id];
      return '<li><button class="prep-item' + (on ? ' is-on' : '') + '" type="button" data-prep="' + ui.esc(it.id) + '" aria-pressed="' + (on ? 'true' : 'false') + '">' +
        '<span class="prep-box" aria-hidden="true">' + (on ? '✓' : '') + '</span>' +
        '<span>' + ui.esc(it.label) + '</span>' +
      '</button></li>';
    }).join('');
    return '<section class="b18-card b18-card--soft appt-prep" aria-labelledby="appt-prep-title">' +
      '<div class="appt-prep-head"><h2 class="b18-section-title" id="appt-prep-title">上门前准备清单</h2>' +
      '<span class="b18-badge b18-badge-info">已准备 ' + done.filter(function (id) { return PREP_ITEMS.some(function (x) { return x.id === id; }); }).length + ' / ' + PREP_ITEMS.length + '</span></div>' +
      '<ul class="prep-list">' + items + '</ul>' +
      '<p class="b18-hint">只在本机打勾记录，不会通知任何工作人员。</p>' +
    '</section>';
  }

  function slotTimes(slot) {
    var m = String(slot || '').match(/(\d{1,2}):(\d{2}).*?(\d{1,2}):(\d{2})/);
    if (!m) return null;
    return { start: pad(+m[1]) + ':' + m[2], end: pad(+m[3]) + ':' + m[4] };
  }

  function buildIcs(appt) {
    var d = String(appt.date || '').replace(/-/g, '');
    var t = slotTimes(appt.slot);
    var start = d + 'T' + (t ? t.start.replace(':', '') : '0900') + '00';
    var end = d + 'T' + (t ? t.end.replace(':', '') : '1200') + '00';
    function clean(s) { return String(s == null ? '' : s).replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;'); }
    var desc = '预约编号 ' + (appt.code || '') + '｜旧改云演示预约，不会真实上门。';
    return [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//B18//jiugai-yun demo//CN',
      'CALSCALE:GREGORIAN',
      'BEGIN:VEVENT',
      'UID:' + clean(appt.code || 'b18-demo') + '@b18.demo',
      'DTSTAMP:' + new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z'),
      'DTSTART;TZID=Asia/Shanghai:' + start,
      'DTEND;TZID=Asia/Shanghai:' + end,
      'SUMMARY:' + clean('旧改云 · 现场核查（演示预约）'),
      'LOCATION:' + clean(appt.address || ''),
      'DESCRIPTION:' + clean(desc),
      'END:VEVENT',
      'END:VCALENDAR'
    ].join('\r\n');
  }

  function downloadIcs(appt) {
    try {
      var blob = new Blob([buildIcs(appt)], { type: 'text/calendar;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = 'jiugai-appointment-' + (appt.date || 'demo') + '.ics';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function () { try { URL.revokeObjectURL(url); } catch (e) {} }, 1000);
      return true;
    } catch (e) { return false; }
  }

  function successHtml(state, api) {
    var ui = api.ui;
    var esc = ui.esc;
    var appt = state.appointment || {};
    var done = state.onsiteConfirmed === true;
    var note = appt.note ? esc(appt.note) : '<span class="appt-empty">未填写</span>';
    var submitted = ui.when(appt.createdAt) || '—';
    var houseType = '';
    HOUSE_TYPES.forEach(function (o) { if (o.v === appt.houseType) houseType = o.label; });
    var residents = '';
    RESIDENTS.forEach(function (o) { if (o.v === appt.residents) residents = o.label; });
    var deadline = '';
    DEADLINES.forEach(function (o) { if (o.v === appt.deadline) deadline = o.label; });

    var extraRows = '';
    if (houseType) extraRows += '<div><dt>房屋类型</dt><dd>' + esc(houseType) + '</dd></div>';
    if (appt.area != null) extraRows += '<div><dt>面积</dt><dd>' + esc(appt.area) + ' 平方米</dd></div>';
    if (residents) extraRows += '<div><dt>居住状态</dt><dd>' + esc(residents) + '</dd></div>';
    if (deadline) extraRows += '<div><dt>期望完工</dt><dd>' + esc(deadline) + ' <span class="opt">仅记录诉求</span></dd></div>';
    if (appt.keepFloor) extraRows += '<div><dt>木地板</dt><dd>保留原样（保护费用待核）</dd></div>';
    if (appt.phone) extraRows += '<div><dt>手机号</dt><dd>' + esc(appt.phone) + '</dd></div>';

    // v1.13：核查单已出具（onsiteReport 非空、还没完成双方确认）—— 业主 / 委托人在客户系统要能进现场核查页签「业主 / 委托人」并勾选「已说明」。
    var report = state.onsiteReport || null;
    var reportIssued = !done && !!report;

    var nextCard = done
      ? '' +
        '<section class="b18-card b18-card--brand appointment-next-card">' +
          '<p class="appointment-next-cap">进度回顾</p>' +
          '<h2>现场核查已完成</h2>' +
          '<ul class="appointment-next-list">' +
            '<li><span class="appointment-next-tag">已更新</span><div><strong>暂估单 1,080 元</strong><p>960 元 + 基层局部修补 120 元。</p></div></li>' +
            '<li><span class="appointment-next-tag">待采购</span><div><strong>采购项 2 项</strong><p>墙面涂料、基层修补材料，均标「待采购」。</p></div></li>' +
            '<li><span class="appointment-next-tag">仍待确认</span><div><strong>3 项</strong><p>窗边起皮范围、木地板保护费、可施工日期。</p></div></li>' +
          '</ul>' +
          '<p class="appointment-next-note">点击下方按钮进入施工，查看采购项与施工节点。</p>' +
        '</section>'
      : '' +
        '<section class="b18-card b18-card--brand appointment-next-card">' +
          '<p class="appointment-next-cap">下一步</p>' +
          '<h2>' + (reportIssued ? '核查单已出具，待双方确认' : '现场记录会改什么？') + '</h2>' +
          '<ul class="appointment-next-list">' +
            '<li><span class="appointment-next-tag">新增</span><div><strong>基层局部修补</strong><p>3 平方米 × 40 元 = 120 元（额外工序，示例记录）</p></div></li>' +
            '<li><span class="appointment-next-tag">更新</span><div><strong>暂估单</strong><p>960 元 → 1,080 元，并生成待采购清单与进度。</p></div></li>' +
            '<li><span class="appointment-next-tag">仍待确认</span><div><strong>3 项</strong><p>窗边起皮范围、木地板保护费、可施工日期。</p></div></li>' +
          '</ul>' +
          '<p class="appointment-next-note">' + (reportIssued
            ? '请业主 / 委托人在现场核查页填写姓名并勾选「已说明」，工程管家确认后更新报价。'
            : '装修业务员点「确定预约」后，由工程管家上门核查并录入现场记录。') + '</p>' +
        '</section>';

    // v1.6：预约状态 pending → confirmed（业务员「确定预约」）→ 工程管家上门核查；现场确认后去签合同。
    var confirmed = appt.status === 'confirmed';
    var canSales = api.config.roles.can(api.config.session.role, 'confirmAppointment');
    var canManager = api.config.roles.can(api.config.session.role, 'confirmOnsite');
    // v1.13：已出具核查单后，业主 / 委托人在客户系统也可进现场核查页（能签业主 + 勾选已说明；「双方确认并更新报价」仍只给工程管家）。
    var canSign = api.config.roles.can(api.config.session.role, 'setOnsiteSign');
    var canEnterOnsite = canManager || (reportIssued && canSign);
    var primary = done
      ? '<button class="b18-btn b18-btn-primary" type="button" data-go="contract">去签合同 →</button>'
      : (confirmed
        ? '<button class="b18-btn b18-btn-primary" type="button" id="appt-to-onsite"' + (canEnterOnsite ? '' : ' disabled') + '>开始现场核查 →</button>'
        : '<button class="b18-btn b18-btn-primary" type="button" id="appt-confirm"' + (canSales ? '' : ' disabled') + '>确定预约</button>');
    var assigneeText = appt.assignee ? (appt.assignee + (appt.assigneeRole ? '（' + (appt.assigneeRole === 'manager' ? '工程管家' : '装修业务员') + '）' : '')) : '待安排';
    var roleLine = done
      ? ''
      : '<p class="b18-hint appointment-role-hint">当前角色：' + esc(api.config.roles.currentLabel()) + ' · ' + (confirmed
          ? (reportIssued
              ? '核查单 ' + esc(report.code || '') + ' 已出具 · 待双方确认：业主 / 委托人在现场核查页填写姓名并勾选「已说明」，工程管家再确认并更新报价'
              : '上门人员：' + esc(assigneeText) + ' · 现场核查由工程管家出具核查单，双方确认后更新报价')
          : '「确定预约」由装修业务员或管理员操作') + '（本地演示可在页头切换角色）。</p>';

    return '' +
      '<div class="appointment-layout">' +
        '<div class="appointment-main">' +
        '<section class="b18-card appointment-success-card">' +
          '<div class="appointment-success-top">' +
            '<span class="appointment-check" aria-hidden="true">' +
              '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">' +
                '<path d="M4 12.5l5 5L20 6.5"/>' +
              '</svg>' +
            '</span>' +
            '<div>' +
              '<span class="b18-badge b18-badge-ok">已预约 · 演示</span>' +
              '<h2>预约已记下</h2>' +
              '<p class="b18-hint">接下来由工作人员上门核查，再把现场记录带回报价单。</p>' +
            '</div>' +
            (appt.code ? '<div class="appt-code"><span>预约编号</span><strong class="b18-num" id="appt-code">' + esc(appt.code) + '</strong></div>' : '') +
          '</div>' +

          timelineHtml(state, appt, ui) +

          '<dl class="appointment-summary">' +
            '<div><dt>上门日期</dt><dd>' + esc(formatDateCN(appt.date)) + '</dd></div>' +
            '<div><dt>时段</dt><dd>' + esc(appt.slot) + '</dd></div>' +
            '<div class="is-wide"><dt>上门地址</dt><dd>' + esc(appt.address) + '</dd></div>' +
            '<div><dt>联系人</dt><dd>' + esc(appt.contact) + '</dd></div>' +
            '<div><dt>提交时间</dt><dd>' + esc(submitted) + '</dd></div>' +
            extraRows +
            '<div class="is-wide"><dt>备注</dt><dd>' + note + '</dd></div>' +
          '</dl>' +

          '<div class="appointment-expected">' +
            '<span class="b18-badge b18-badge-pending">待确认</span>' +
            '<span>期望完工：周五前（仅记录诉求，现场核查后更新）</span>' +
          '</div>' +

          roleLine +
          '<div class="b18-actions appointment-success-actions no-print">' +
            primary +
            '<button class="b18-btn" type="button" id="appt-edit">修改预约</button>' +
            '<button class="b18-btn" type="button" id="appt-ics">添加到日历（.ics）</button>' +
            '<button class="b18-textlink" type="button" data-go="quote">返回暂估单</button>' +
            '<button class="b18-textlink appt-cancel-link" type="button" id="appt-cancel">取消预约</button>' +
          '</div>' +
          '<p class="b18-hint appointment-privacy">演示预约，不会真实上门服务；信息只保存在本机浏览器。</p>' +
        '</section>' +
        prepHtml(state, ui) +
        '</div>' +
        '<aside class="appointment-aside">' +
          nextCard +
          '<section class="b18-card b18-card--soft appointment-tip">' +
            '<p class="b18-hint">' + (done
              ? '现场核查已确认，当前暂估合计为 1,080 元；窗边起皮、木地板保护与可施工日期仍为待核查项。'
              : '现场核查前，暂估合计固定为 ¥960；不会把未检查项目写成 0 元或免费。') + '</p>' +
          '</section>' +
        '</aside>' +
      '</div>';
  }

  function bindForm(root, api, minDate) {
    var form = root.querySelector('#appointment-form');
    if (!form) return;

    // 快捷日期：只改 date 输入框并高亮，真正的校验与提交仍走同一条 readAndValidate。
    var dateEl = form.querySelector('[name="date"]');
    Array.prototype.forEach.call(form.querySelectorAll('[data-quick-date]'), function (btn) {
      btn.addEventListener('click', function () {
        if (!dateEl) return;
        dateEl.value = btn.getAttribute('data-quick-date');
        Array.prototype.forEach.call(form.querySelectorAll('[data-quick-date]'), function (b) {
          var on = b === btn;
          b.classList.toggle('is-active', on);
          b.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        setError(form, 'date', '');
      });
    });
    if (dateEl) {
      dateEl.addEventListener('change', function () {
        Array.prototype.forEach.call(form.querySelectorAll('[data-quick-date]'), function (b) {
          var on = b.getAttribute('data-quick-date') === dateEl.value;
          b.classList.toggle('is-active', on);
          b.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
      });
    }

    form.addEventListener('submit', function (event) {
      event.preventDefault();
      clearErrors(form);
      showGeneralError(form, '');

      var checked = readAndValidate(form, minDate);
      var names = Object.keys(checked.errors);
      if (names.length) {
        names.forEach(function (name) { setError(form, name, checked.errors[name]); });
        var first = form.querySelector('.has-error');
        if (first && typeof first.focus === 'function') first.focus();
        return;
      }

      var wasEditing = editingExisting;
      editingExisting = false;
      var result = api.actions.bookAppointment(checked.values);
      if (result && result.ok === false) {
        editingExisting = wasEditing;
        showGeneralError(form, result.error || '预约信息不完整，请检查后重试。');
        api.ui.toast(result.error || '预约信息不完整。', 'error');
        return;
      }
      api.ui.toast('预约已记录（演示）' + (result && result.code ? ' · ' + result.code : ''));
    });

    var cancel = root.querySelector('#appt-cancel-edit');
    if (cancel) {
      cancel.addEventListener('click', function () {
        editingExisting = false;
        api.go('appointment');
      });
    }
  }

  function bindSuccess(root, api) {
    Array.prototype.forEach.call(root.querySelectorAll('[data-go]'), function (btn) {
      btn.addEventListener('click', function () {
        api.go(btn.getAttribute('data-go'));
      });
    });

    var toOnsite = root.querySelector('#appt-to-onsite');
    if (toOnsite) {
      toOnsite.addEventListener('click', function () {
        api.go('onsite');
      });
    }

    // v1.6：确定预约（装修业务员）→ appointment.status='confirmed'
    var confirmBtn = root.querySelector('#appt-confirm');
    if (confirmBtn) {
      confirmBtn.addEventListener('click', function () {
        var res = api.actions.confirmAppointment();
        if (res && res.ok) api.ui.toast('已确定预约');
        else api.ui.toast((res && res.error) || '操作失败', 'error');
      });
    }

    var edit = root.querySelector('#appt-edit');
    if (edit) {
      edit.addEventListener('click', function () {
        editingExisting = true;
        api.go('appointment');
      });
    }

    // 上门前准备清单：打勾写入 state.apptPrep（只在本机）。
    Array.prototype.forEach.call(root.querySelectorAll('[data-prep]'), function (btn) {
      btn.addEventListener('click', function () {
        var res = api.actions.toggleApptPrep(btn.getAttribute('data-prep'));
        if (res && !res.ok) api.ui.toast(res.error || '操作失败。', 'error');
      });
    });

    var ics = root.querySelector('#appt-ics');
    if (ics) {
      ics.addEventListener('click', function () {
        var ok = downloadIcs(api.state.appointment || {});
        api.ui.toast(ok ? '已生成日历文件（.ics · 演示预约）' : '日历文件生成失败', ok ? undefined : 'error');
      });
    }

    // 取消预约：第一下只把按钮切成确认态，第二下才真的清空（避免误触）。
    var cancelBtn = root.querySelector('#appt-cancel');
    if (cancelBtn) {
      cancelBtn.addEventListener('click', function () {
        if (cancelBtn.getAttribute('data-armed') !== '1') {
          cancelBtn.setAttribute('data-armed', '1');
          cancelBtn.textContent = '再点一次，确认取消预约';
          return;
        }
        api.actions.cancelAppointment();
        api.ui.toast('预约已取消（演示）');
      });
    }
  }

  B18.screens.appointment = {
    id: 'appointment',
    render: function (root, api) {
      var state = api.state;
      if (!state.appointment) editingExisting = false;

      var showSuccess = !!state.appointment && !editingExisting;
      var minDate = dateStamp(1);

      root.innerHTML = '' +
        '<div class="b18-page appointment-page">' +
          headerHtml(state, api, showSuccess) +
          (showSuccess ? successHtml(state, api) : formHtml(state, api, minDate)) +
        '</div>';

      if (showSuccess) bindSuccess(root, api);
      else bindForm(root, api, minDate);
    }
  };
})();

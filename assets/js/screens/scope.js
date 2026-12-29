(function () {
  'use strict';

  var B18 = window.B18;

  // 屏内向导草稿（未应用前）；应用后结果看 state.scope。
  var FORM = { kind: 'whole', level: 'light', pack: 'half', room: 'kitchen', extent: 'redo', parts: [] };
  var editing = false;

  function byId(list, id) {
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  function refsHtml(api, refs) {
    var esc = api.ui.esc;
    var byIdMap = api.catalog.REF_RANGE_BY_ID;
    var list = (refs || []).map(function (id) { return byIdMap[id]; }).filter(Boolean);
    if (!list.length) return '';
    return '<p class="scope-refs-source">' + esc(api.catalog.REF_RANGE_SOURCE) + '</p>' +
      '<ul class="scope-ref-list">' + list.map(function (r) {
        return '<li><span class="scope-ref-label">' + esc(r.label) + '</span>' +
          '<strong class="b18-num">' + esc(r.value) + '</strong>' +
          '<small>' + esc(r.note) + '</small></li>';
      }).join('') + '</ul>';
  }

  function summarize(api) {
    var cat = api.catalog.SCOPES;
    if (FORM.kind === 'whole') {
      var lv = byId(cat.whole.levels, FORM.level);
      var pk = byId(cat.whole.packs, FORM.pack);
      if (!lv || !pk) return { valid: false, hint: '请选择翻新程度与承包方式。' };
      return {
        valid: true, label: '整屋全改 · ' + lv.name + ' · ' + pk.name, pricing: 'area',
        refs: lv.refs, count: lv.items.length, hint: '整屋按施工面积（㎡）计价；清单数量按 90㎡ 两室一厅示例。'
      };
    }
    var room = byId(cat.partial.rooms, FORM.room);
    if (!room) return { valid: false, hint: '请选择空间。' };
    if (FORM.extent === 'redo') {
      return {
        valid: true, label: '局部改 · ' + room.name + ' · 整间重做', pricing: (room.id === 'kitchen' || room.id === 'bath') ? 'room' : 'item',
        refs: room.redo.refs, count: room.redo.items.length,
        hint: (room.id === 'kitchen' || room.id === 'bath') ? '厨卫整间重做按「间」计价，清单 1 间；单价待填。' : '整间重做按示例清单计价，单价待填。'
      };
    }
    if (!FORM.parts.length) {
      return { valid: false, label: '局部改 · ' + room.name + ' · 只改一部分', pricing: 'item', refs: [], count: 0, hint: '「只改一部分」至少勾 1 个项目。' };
    }
    var labels = [];
    FORM.parts.forEach(function (id) { var p = byId(room.parts, id); if (p) labels.push(p.label); });
    var short = labels.slice(0, 2).join('、') + (labels.length > 2 ? ' 等 ' + labels.length + ' 项' : '');
    return {
      valid: true, label: '局部改 · ' + room.name + ' · 只改一部分（' + short + '）', pricing: 'item',
      refs: [], count: FORM.parts.length, hint: '只改一部分按项 / 按㎡ / 按处计价，单价由填写者或现场核查确定。'
    };
  }

  function buildSel() {
    if (FORM.kind === 'whole') return { kind: 'whole', level: FORM.level, pack: FORM.pack };
    return { kind: 'partial', room: FORM.room, extent: FORM.extent, parts: FORM.extent === 'part' ? FORM.parts.slice() : [] };
  }

  function headerHtml(api) {
    var esc = api.ui.esc;
    return '<header class="b18-page-head scope-head">' +
      '<div>' +
        '<p class="eyebrow">02 · 改造范围</p>' +
        '<h1>先定改造范围，<br>再谈风格与价格。</h1>' +
        '<p class="lede">旧改先分「整屋全改 / 局部改」；局部改再分「整间重做」和「只改一部分」。计价口径按 ㎡ / 间 / 处 / 项，参考区间仅供参考、不进合计。</p>' +
      '</div>' +
      '<span class="b18-badge b18-badge-info">' + esc('官方样例 960 → 1,080 不变') + '</span>' +
    '</header>';
  }

  function officialCardHtml(state, api) {
    var esc = api.ui.esc;
    var official = api.quote.isOfficialTemplate(state);
    return '<section class="b18-card scope-official' + (official ? ' is-current' : '') + '" aria-label="官方样例">' +
      '<div class="scope-official-copy">' +
        '<span class="b18-badge b18-badge-ok">官方样例</span>' +
        '<strong>保留木地板的客厅</strong>' +
        '<small>7 条案例记录 · 32㎡ × 30 元 = 960 元 → 现场确认 3㎡ × 40 元 = 1,080 元 · 3 项待核查</small>' +
      '</div>' +
      '<button class="b18-btn b18-btn-sm ' + (official ? 'b18-btn-primary' : 'b18-btn-ghost') + '" type="button" data-scope-official>' +
        (official ? '保持官方样例 · 去选风格配色 →' : '用官方样例 · 去选风格配色 →') +
      '</button>' +
    '</section>';
  }

  function wizardHtml(state, api) {
    var esc = api.ui.esc;
    var cat = api.catalog.SCOPES;
    var sum = summarize(api);
    var whole = cat.whole, partial = cat.partial;
    var room = byId(partial.rooms, FORM.room) || partial.rooms[0];

    var kindBtns =
      '<button class="scope-kind' + (FORM.kind === 'whole' ? ' is-on' : '') + '" type="button" role="radio" aria-checked="' + (FORM.kind === 'whole' ? 'true' : 'false') + '" data-scope-kind="whole">' +
        '<strong>整屋全改</strong><small>' + esc('整套一起改：墙顶面、门与开关灯具起步，按程度再加厨卫与水电。') + '</small></button>' +
      '<button class="scope-kind' + (FORM.kind === 'partial' ? ' is-on' : '') + '" type="button" role="radio" aria-checked="' + (FORM.kind === 'partial' ? 'true' : 'false') + '" data-scope-kind="partial">' +
        '<strong>局部改</strong><small>' + esc('只动一个空间：整间重做，或只改其中几项。') + '</small></button>';

    var wholePanel =
      '<div class="scope-q scope-panel" data-scope-panel="whole"' + (FORM.kind === 'whole' ? '' : ' hidden') + '>' +
        '<p class="scope-q-title"><span>2</span>翻新程度</p>' +
        '<div class="scope-opts">' + whole.levels.map(function (lv) {
          return '<button class="scope-opt' + (FORM.level === lv.id ? ' is-on' : '') + '" type="button" data-scope-level="' + esc(lv.id) + '" aria-pressed="' + (FORM.level === lv.id ? 'true' : 'false') + '">' +
            '<strong>' + esc(lv.name) + '</strong><small>' + esc(lv.desc) + '</small></button>';
        }).join('') + '</div>' +
        '<p class="scope-q-title"><span>3</span>承包方式</p>' +
        '<div class="scope-opts scope-opts--2">' + whole.packs.map(function (pk) {
          return '<button class="scope-opt' + (FORM.pack === pk.id ? ' is-on' : '') + '" type="button" data-scope-pack="' + esc(pk.id) + '" aria-pressed="' + (FORM.pack === pk.id ? 'true' : 'false') + '">' +
            '<strong>' + esc(pk.name) + '</strong><small>' + esc(pk.desc) + '</small></button>';
        }).join('') + '</div>' +
      '</div>';

    var partsHtml = '';
    if (FORM.extent === 'part') {
      partsHtml = '<div class="scope-parts">' +
        '<p class="scope-q-title"><span>4</span>勾选要改的项目（至少 1 项）</p>' +
        '<div class="scope-part-grid">' + room.parts.map(function (p) {
          var on = FORM.parts.indexOf(p.id) >= 0;
          return '<button class="scope-part' + (on ? ' is-on' : '') + '" type="button" data-scope-part="' + esc(p.id) + '" aria-pressed="' + (on ? 'true' : 'false') + '">' +
            '<span class="scope-part-box" aria-hidden="true">' + (on ? '✓' : '') + '</span>' + esc(p.label) + '</button>';
        }).join('') + '</div>' +
      '</div>';
    }

    var partialPanel =
      '<div class="scope-q scope-panel" data-scope-panel="partial"' + (FORM.kind === 'partial' ? '' : ' hidden') + '>' +
        '<p class="scope-q-title"><span>2</span>选空间</p>' +
        '<div class="scope-opts scope-opts--4">' + partial.rooms.map(function (r) {
          return '<button class="scope-opt scope-opt--room' + (FORM.room === r.id ? ' is-on' : '') + '" type="button" data-scope-room="' + esc(r.id) + '" aria-pressed="' + (FORM.room === r.id ? 'true' : 'false') + '">' +
            '<strong>' + esc(r.name) + '</strong></button>';
        }).join('') + '</div>' +
        '<p class="scope-q-title"><span>3</span>改到什么程度</p>' +
        '<div class="scope-kind-grid">' +
          '<button class="scope-kind' + (FORM.extent === 'redo' ? ' is-on' : '') + '" type="button" data-scope-extent="redo" aria-pressed="' + (FORM.extent === 'redo' ? 'true' : 'false') + '">' +
            '<strong>整间重做</strong><small>这个空间整体重做' + (room.id === 'kitchen' || room.id === 'bath' ? '（按间计价，含拆旧 / 防水 / 贴砖 / 洁具）' : '（按示例清单）') + '</small></button>' +
          '<button class="scope-kind' + (FORM.extent === 'part' ? ' is-on' : '') + '" type="button" data-scope-extent="part" aria-pressed="' + (FORM.extent === 'part' ? 'true' : 'false') + '">' +
            '<strong>只改一部分</strong><small>只做其中几项：只刷墙面、只换台面、只做美缝…</small></button>' +
        '</div>' +
        partsHtml +
      '</div>';

    return '' +
      '<div class="b18-page scope-page">' +
        headerHtml(api) +
        officialCardHtml(state, api) +
        '<div class="scope-layout">' +
          '<section class="b18-card scope-wizard" aria-labelledby="scope-wizard-title">' +
            '<p class="scope-q-title scope-q-title--first" id="scope-wizard-title"><span>1</span>改造范围</p>' +
            '<div class="scope-kind-grid" role="radiogroup" aria-label="改造范围">' + kindBtns + '</div>' +
            wholePanel +
            partialPanel +
          '</section>' +
          '<aside class="b18-card b18-card--brand scope-summary" aria-live="polite">' +
            '<p class="scope-summary-eyebrow">将要生成的清单</p>' +
            '<h2 class="scope-summary-title" id="scope-summary-title">' + esc(sum.label || '先选改造范围') + '</h2>' +
            '<p class="scope-summary-pricing">计价方式：' + esc(api.catalog.PRICING_LABELS[sum.pricing] || '—') + '</p>' +
            '<p class="scope-summary-count">' + (sum.valid ? ('清单 ' + sum.count + ' 项 · 单价待核价') : '') + '</p>' +
            (sum.refs && sum.refs.length ? '<div class="scope-summary-refs">' + refsHtml(api, sum.refs) + '</div>' : '') +
            '<button class="b18-btn b18-btn-primary b18-btn-block scope-apply-btn" type="button" data-scope-apply' + (sum.valid ? '' : ' disabled') + '>' + (FORM.kind === 'partial' ? '生成清单，去暂估单 →' : '生成清单，去选风格 →') + '</button>' +
            '<p class="scope-summary-hint">' + esc(sum.valid ? sum.hint : (sum.hint || '请先把范围选完整。')) + '</p>' +
            '<p class="scope-summary-note">清单只带入示例数量，单价为空=待核价；不写 0 元，不代表企业报价。</p>' +
          '</aside>' +
        '</div>' +
      '</div>';
  }

  function resultHtml(state, api) {
    var esc = api.ui.esc;
    var sc = state.scope;
    var pricing = api.catalog.PRICING_LABELS[sc.pricing] || '';
    var partial = !!(api.config.isPartialScope && api.config.isPartialScope(state));
    var rows = api.quote.rows(state).filter(function (r) { return r.source !== 'official'; });
    return '' +
      '<div class="b18-page scope-page">' +
        headerHtml(api) +
        '<section class="b18-card scope-result-card" aria-labelledby="scope-result-title">' +
          '<div class="scope-result-top">' +
            '<div>' +
              '<p class="eyebrow">当前改造范围</p>' +
              '<h2 class="scope-result-title" id="scope-result-title">' + esc(sc.label) + '</h2>' +
              '<p class="scope-result-meta">' +
                '<span class="b18-badge b18-badge-info">' + esc('计价方式：' + pricing) + '</span>' +
                '<span class="b18-badge b18-badge-pending">' + esc(rows.length + ' 项 · 单价待核价') + '</span>' +
                (!partial && api.config.styleLabel(state) ? '<span class="b18-badge b18-badge-ok">风格：' + esc(api.config.styleLabel(state)) + '</span>' : '') +
              '</p>' +
            '</div>' +
            '<div class="b18-actions scope-result-actions">' +
              (partial
                ? '<a class="b18-btn b18-btn-primary" href="#/quote">下一步：去暂估单 →</a>'
                : '<a class="b18-btn b18-btn-primary" href="#/design">下一步：选风格配色 →</a>') +
              '<button class="b18-btn b18-btn-ghost" type="button" data-scope-edit>重新选择范围</button>' +
              (partial ? '' : '<a class="b18-btn b18-btn-ghost" href="#/quote">看暂估单</a>') +
            '</div>' +
          '</div>' +
          '<ul class="scope-item-list">' + rows.map(function (r) {
            return '<li><span class="scope-item-name">' + esc(r.name) + '</span>' +
              '<span class="scope-item-qty b18-num">' + esc(r.qty + ' ' + r.unit) + '</span>' +
              '<span class="scope-item-state">' + (r.status === 'pending' ? '待核价' : api.ui.money(r.amount)) + '</span></li>';
          }).join('') + '</ul>' +
          '<p class="b18-hint">清单已带入暂估单：数量是示例、单价为空=待核价，不写 0 元；填写数量和单价后才计入合计。</p>' +
        '</section>' +
        (sc.refs && sc.refs.length
          ? '<section class="b18-card b18-card--soft scope-ref-card">' + refsHtml(api, sc.refs) + '</section>'
          : '') +
      '</div>';
  }

  function paint(root, api) {
    var state = api.state;
    var hasScope = !!(state.scope && state.templateId === 'scope');
    if (hasScope && !editing) {
      root.innerHTML = resultHtml(state, api);
      var editBtn = root.querySelector('[data-scope-edit]');
      if (editBtn) {
        editBtn.addEventListener('click', function () {
          editing = true;
          var sc = state.scope || {};
          FORM.kind = sc.kind || 'whole';
          FORM.level = sc.level || 'light';
          FORM.pack = sc.pack || 'half';
          FORM.room = sc.room || 'kitchen';
          FORM.extent = sc.extent || 'redo';
          FORM.parts = (sc.parts || []).slice();
          paint(root, api);
        });
      }
      return;
    }

    root.innerHTML = wizardHtml(state, api);

    function repaint() { paint(root, api); }
    Array.prototype.forEach.call(root.querySelectorAll('[data-scope-kind]'), function (btn) {
      btn.addEventListener('click', function () { FORM.kind = btn.getAttribute('data-scope-kind'); repaint(); });
    });
    Array.prototype.forEach.call(root.querySelectorAll('[data-scope-level]'), function (btn) {
      btn.addEventListener('click', function () { FORM.level = btn.getAttribute('data-scope-level'); repaint(); });
    });
    Array.prototype.forEach.call(root.querySelectorAll('[data-scope-pack]'), function (btn) {
      btn.addEventListener('click', function () { FORM.pack = btn.getAttribute('data-scope-pack'); repaint(); });
    });
    Array.prototype.forEach.call(root.querySelectorAll('[data-scope-room]'), function (btn) {
      btn.addEventListener('click', function () {
        FORM.room = btn.getAttribute('data-scope-room');
        var room = byId(api.catalog.SCOPES.partial.rooms, FORM.room);
        if (room) FORM.parts = FORM.parts.filter(function (id) { return !!byId(room.parts, id); });
        repaint();
      });
    });
    Array.prototype.forEach.call(root.querySelectorAll('[data-scope-extent]'), function (btn) {
      btn.addEventListener('click', function () { FORM.extent = btn.getAttribute('data-scope-extent'); repaint(); });
    });
    Array.prototype.forEach.call(root.querySelectorAll('[data-scope-part]'), function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-scope-part');
        var i = FORM.parts.indexOf(id);
        if (i >= 0) FORM.parts.splice(i, 1); else FORM.parts.push(id);
        repaint();
      });
    });

    var applyBtn = root.querySelector('[data-scope-apply]');
    if (applyBtn) {
      applyBtn.addEventListener('click', function () {
        var res = api.actions.applyScope(buildSel());
        if (res && res.ok) {
          editing = false;
          // v1.7：局部改不经过风格配色屏，生成清单后直接去暂估单；整屋全改照旧去选风格。
          api.ui.toast('已生成清单：' + res.label);
          api.go(FORM.kind === 'partial' ? 'quote' : 'design');
        } else {
          api.ui.toast((res && res.error) || '请先把范围选完整。', 'error');
        }
      });
    }
    var officialBtn = root.querySelector('[data-scope-official]');
    if (officialBtn) {
      officialBtn.addEventListener('click', function () {
        var res = api.actions.applyScope({ kind: 'official' });
        if (res && res.ok) {
          editing = false;
          api.ui.toast('已切到官方样例：960 → 1,080');
          api.go('design');
        }
      });
    }
  }

  B18.screens.scope = {
    id: 'scope',
    render: function (root, api) {
      var state = api.state;
      if (!(state.scope && state.templateId === 'scope')) {
        // 没有范围（初始 / 重置 / 换回官方）时回到默认向导，不带上次的草稿选择。
        editing = false;
        FORM = { kind: 'whole', level: 'light', pack: 'half', room: 'kitchen', extent: 'redo', parts: [] };
      }
      paint(root, api);
    }
  };
})();

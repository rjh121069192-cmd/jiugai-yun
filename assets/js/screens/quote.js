(function () {
  'use strict';

  var B18 = window.B18;

  var OFFICIAL_STATUS = {
    estimated: { label: '已暂估', cls: 'b18-badge-info' },
    confirmed: { label: '现场确认', cls: 'b18-badge-ok' },
    pending: { label: '待核查', cls: 'b18-badge-pending' }
  };
  var CUSTOM_STATUS = {
    estimated: { label: '已计价', cls: 'b18-badge-clay' },
    pending: { label: '待核价', cls: 'b18-badge-pending' }
  };

  function text(v) {
    return v === null || v === undefined ? '' : String(v);
  }

  function statusOf(row) {
    var map = row.source === 'official' ? OFFICIAL_STATUS : CUSTOM_STATUS;
    return map[row.status] || map.pending;
  }

  function unitOptions(units, current, esc) {
    var list = units.slice();
    if (current && list.indexOf(current) < 0) list.push(current);
    return (current ? '' : '<option value="" selected>待选</option>') + list.map(function (u) {
      return '<option value="' + esc(u) + '"' + (u === current ? ' selected' : '') + '>' + esc(u) + '</option>';
    }).join('');
  }

  function noteInput(row, ui, name) {
    return '<input class="quote-note-input" type="text" maxlength="80" data-note="' + ui.esc(row.id) + '" value="' + ui.esc(text(row.note)) + '" placeholder="记录 / 备注" aria-label="记录：' + ui.esc(name) + '">';
  }

  // v1.6：单元格内容统一放进 30px 高的 flex 行，和项目名首行逐像素对齐（不依赖行盒基线）。
  function qtyUnitCell(row, units, ui, name) {
    return '<td class="num quote-edit-cell">' +
      '<div class="quote-cell-line"><span class="quote-edit-pair">' +
        '<input class="quote-input b18-num quote-input--qty" type="number" min="0.01" step="any" inputmode="decimal" data-qty="' + ui.esc(row.id) + '" value="' + ui.esc(text(row.qty)) + '" placeholder="待核" aria-label="数量：' + ui.esc(name) + '">' +
        '<select class="quote-select" data-unit="' + ui.esc(row.id) + '" aria-label="单位：' + ui.esc(name) + '">' + unitOptions(units, row.unit, ui.esc) + '</select>' +
      '</span></div>' +
    '</td>';
  }

  var UNIT_SHORT = { '平方米': '㎡', '米': '米', '处': '处', '块': '块', '扇': '扇', '套': '套', '个': '个', '组': '组', '间': '间', '项': '项', '种': '种' };

  // v1.12：单价预设 → pick 菜单的 { value, label } 列表。value 必须是纯数字字符串（number 输入框只认数字）；
  // 按 row.itemId 取 catalog.PRICE_PRESETS，没有预设的项目（例如旧数据缺 itemId）退回普通数字输入框。
  function pricePresetList(row) {
    var defs = B18.catalog.PRICE_PRESETS || {};
    var def = row && row.itemId ? defs[row.itemId] : null;
    if (!def || !Array.isArray(def.prices) || !def.prices.length || !B18.pick || typeof B18.pick.field !== 'function') return [];
    var unit = UNIT_SHORT[def.unit] || def.unit || '';
    return def.prices.map(function (p) {
      return { value: String(p), label: Number(p).toLocaleString('zh-CN') + ' 元' + (unit ? '/' + unit : '') };
    });
  }

  function priceCell(row, ui, name, placeholder) {
    var attrs = 'min="0.01" step="any" inputmode="decimal" data-price="' + ui.esc(row.id) + '" aria-label="单价：' + ui.esc(name) + '"';
    var list = pricePresetList(row);
    var control;
    if (list.length) {
      // 点右侧 ▾ 弹出该项目的演示单价；选中 → 写回 number 输入框 → input + change 冒泡 → onEditChange → updateItem → 重算合计。
      control = B18.pick.field({
        className: 'quote-input b18-num quote-price-input',
        type: 'number',
        value: text(row.price),
        placeholder: placeholder,
        presets: list,
        attrs: attrs + ' title="点右侧 ▾ 选演示预设单价（非组委会报价），也可直接输入"'
      });
    } else {
      control = '<input class="quote-input b18-num quote-price-input" type="number" ' + attrs + ' value="' + ui.esc(text(row.price)) + '" placeholder="' + ui.esc(placeholder) + '">';
    }
    return '<td class="num quote-edit-cell">' +
      '<div class="quote-cell-line"><span class="quote-price-edit"><span class="quote-yen" aria-hidden="true">¥</span>' + control + '</span></div>' +
    '</td>';
  }

  function officialRowHtml(row, units, ui) {
    var pending = row.status === 'pending';
    var st = statusOf(row);
    var name = row.item || row.name;
    var pricingEditable = row.id !== 'date';
    var editBadge = row.edited ? '<span class="b18-badge b18-badge-clay quote-edited-badge">已修改</span>' : '';
    var resetBtn = row.edited ? '<button class="quote-reset-row" type="button" data-reset-official="' + ui.esc(row.id) + '" aria-label="还原：' + ui.esc(name) + '">还原</button>' : '';
    return '<tr class="quote-row quote-row--official quote-row--' + ui.esc(row.status) + (pending ? ' is-pending' : '') + (row.edited ? ' is-edited' : '') + '" data-row-id="' + ui.esc(row.id) + '">' +
      '<td class="item-name">' +
        '<div class="quote-name-row"><span class="quote-item-name">' + ui.esc(name) + '</span>' + editBadge + '</div>' +
        noteInput(row, ui, name) +
      '</td>' +
      (pricingEditable
        ? qtyUnitCell(row, units, ui, name) + priceCell(row, ui, name, '待核')
        : '<td class="num"><span class="quote-pending-text">—</span></td><td class="num"><span class="quote-pending-text">—</span></td>') +
      '<td class="num"><div class="quote-cell-line">' + (pending ? '<span class="quote-pending-text">—</span>' : '<span class="b18-num quote-amount">' + ui.money(row.amount) + '</span>') + '</div></td>' +
      '<td class="quote-status-cell"><div class="quote-status-inner"><span class="b18-badge ' + st.cls + '">' + st.label + '</span>' + resetBtn + '</div></td>' +
    '</tr>';
  }

  function customRowHtml(row, units, ui) {
    var pending = row.status === 'pending';
    var st = statusOf(row);
    var name = row.item || row.name;
    return '<tr class="quote-row quote-row--library quote-row--' + ui.esc(row.status) + (pending ? ' is-pending is-pending-custom' : '') + '" data-row-id="' + ui.esc(row.id) + '">' +
      '<td class="item-name">' +
        '<div class="quote-name-row"><span class="quote-item-name">' + ui.esc(name) + '</span></div>' +
        noteInput(row, ui, name) +
      '</td>' +
      qtyUnitCell(row, units, ui, name) +
      priceCell(row, ui, name, '待填') +
      '<td class="num"><div class="quote-cell-line">' + (pending ? '<span class="quote-pending-text">—</span>' : '<span class="b18-num quote-amount">' + ui.money(row.amount) + '</span>') + '</div></td>' +
      '<td class="quote-status-cell"><div class="quote-status-inner">' +
        '<span class="b18-badge ' + st.cls + '">' + st.label + '</span>' +
        '<button class="quote-remove" type="button" data-remove-item="' + ui.esc(row.id) + '" aria-label="移除项目：' + ui.esc(name) + '">移除</button>' +
      '</div></td>' +
    '</tr>';
  }

  function rowsHtml(rows, units, ui) {
    return rows.map(function (row) {
      return row.source === 'official' ? officialRowHtml(row, units, ui) : customRowHtml(row, units, ui);
    }).join('');
  }

  function breakdownHtml(rows, totals, ui, officialMode) {
    var html = '';
    if (officialMode) {
      rows.filter(function (r) { return r.source === 'official' && r.status !== 'pending'; }).forEach(function (row) {
        var prefix = row.status === 'confirmed' ? '+' : '';
        html += '<div class="quote-breakdown-row' + (row.status === 'confirmed' ? ' quote-plus' : '') + '">' +
          '<span>' + ui.esc(row.item || row.name) + '</span>' +
          '<span class="b18-num">' + prefix + ui.money(row.amount) + '</span>' +
        '</div>';
      });
      html += '<div class="quote-breakdown-row is-pending"><span>官方待核查</span><span>' + totals.officialPending + ' 项 · 不计入</span></div>';
      if (totals.hasCustom) {
        var customPending = Math.max(0, totals.pendingCount - totals.officialPending);
        html += '<div class="quote-breakdown-row quote-extra-row"><span>扩展项</span><span class="b18-num">' + (totals.hasPriced ? '+' + ui.money(totals.customTotal) : '待核价') + '</span></div>';
        if (totals.hasPriced) {
          html += '<div class="quote-breakdown-row quote-grand-row"><span>合计</span><span class="b18-num">' + ui.money(totals.total) + '</span></div>';
        }
        if (customPending > 0) {
          html += '<div class="quote-breakdown-row is-pending"><span>扩展待核价</span><span>' + customPending + ' 项 · 不计入</span></div>';
        }
      }
      return html;
    }

    rows.filter(function (r) { return r.status !== 'pending'; }).forEach(function (row) {
      html += '<div class="quote-breakdown-row">' +
        '<span>' + ui.esc(row.item || row.name) + '</span>' +
        '<span class="b18-num">' + ui.money(row.amount) + '</span>' +
      '</div>';
    });
    html += '<div class="quote-breakdown-row is-pending"><span>待核价项目</span><span>' + totals.pendingCount + ' 项 · 不计入</span></div>';
    return html;
  }

  function pendingListHtml(rows, ui) {
    var pending = rows.filter(function (r) { return r.status === 'pending'; });
    if (!pending.length) return '<p class="b18-hint">暂无待核查项。</p>';
    var shown = pending.slice(0, 5);
    var html = '<ul class="quote-check-list">' + shown.map(function (row) {
      var official = row.source === 'official';
      return '<li>' +
        '<div class="quote-check-copy">' +
          '<strong>' + ui.esc(row.item || row.name) + '</strong>' +
          '<span>' + ui.esc(row.note || (official ? '待现场查看' : '填写数量和单价后计入合计')) + '</span>' +
        '</div>' +
        '<span class="b18-badge b18-badge-pending">' + (official ? '待核查' : '待核价') + '</span>' +
      '</li>';
    }).join('') + '</ul>';
    if (pending.length > shown.length) {
      html += '<p class="b18-hint">另有 ' + (pending.length - shown.length) + ' 项待核价，见上方明细表。</p>';
    }
    return html;
  }

  function schemeStripHtml(state, api) {
    // v1.7：局部改不选风格配色，整条主色提示都不出现（哪怕 state 里保留着之前整屋选过的配色）。
    if (api.config.isPartialScope && api.config.isPartialScope(state)) return '';
    var esc = api.ui.esc;
    var scheme = state.scheme && B18.SCHEMES[state.scheme] ? B18.SCHEMES[state.scheme] : null;
    if (scheme) {
      return '' +
        '<div class="quote-scheme-strip">' +
          '<span class="quote-swatch" style="background:' + esc(scheme.wall) + '" aria-hidden="true"></span>' +
          '<span class="quote-scheme-copy">当前主色：<strong>' + esc(scheme.name) + '</strong>' +
            '<span class="quote-scheme-en">' + esc(scheme.en) + '</span>' +
          '</span>' +
          '<button class="b18-textlink" type="button" data-go="design">更换配色</button>' +
        '</div>';
    }
    return '' +
      '<div class="b18-note quote-scheme-warn">' +
        '<span><strong>建议先选一版配色。</strong> 暂估单仍可查看；生成暂估单并预约前，需要先选定一版主色。</span>' +
        '<button class="b18-btn b18-btn-sm b18-btn-primary" type="button" data-go="design">去选配色 →</button>' +
      '</div>';
  }

  // v1.3：按「改造范围」生成的清单，在暂估单顶部带一条范围摘要（范围 / 计价方式 / 风格 / 主色）。
  function scopeStripHtml(state, api) {
    if (!state.scope || api.quote.isOfficialTemplate(state)) return '';
    var esc = api.ui.esc;
    var sc = state.scope;
    var pricing = api.catalog.PRICING_LABELS[sc.pricing] || '—';
    var partial = !!(api.config.isPartialScope && api.config.isPartialScope(state));
    var styleName = api.config.styleLabel ? api.config.styleLabel(state) : '';
    var scheme = state.scheme && B18.SCHEMES[state.scheme] ? B18.SCHEMES[state.scheme] : null;
    return '<div class="quote-scope-strip" aria-label="改造范围摘要">' +
      '<div class="quote-scope-cell"><span>改造范围</span><strong>' + esc(sc.label) + '</strong></div>' +
      '<div class="quote-scope-cell"><span>计价方式</span><strong>' + esc(pricing) + '</strong></div>' +
      (partial ? '' :
        '<div class="quote-scope-cell"><span>风格</span><strong>' + esc(styleName || '未选') + '</strong></div>' +
        '<div class="quote-scope-cell"><span>主色</span><strong>' + (scheme ? esc(scheme.name) : '未选') + '</strong></div>') +
      '<button class="b18-textlink" type="button" data-go="scope">' + (partial ? '改范围' : '改范围 / 换风格') + '</button>' +
    '</div>';
  }

  // 参考区间：只读文字提示，不进表、不进 calc、不进合计。
  function refsCardHtml(state, api) {
    if (!state.scope || api.quote.isOfficialTemplate(state)) return '';
    var esc = api.ui.esc;
    var map = api.catalog.REF_RANGE_BY_ID || {};
    var list = (state.scope.refs || []).map(function (id) { return map[id]; }).filter(Boolean);
    if (!list.length) return '';
    return '<section class="b18-card b18-card--soft quote-ref-card no-print" aria-label="参考区间">' +
      '<div class="quote-ref-head"><p class="eyebrow">参考区间 · 不进合计</p>' +
      '<span class="b18-badge b18-badge-info">仅作文字参考</span></div>' +
      '<ul class="quote-ref-list">' + list.map(function (r) {
        return '<li><span class="quote-ref-label">' + esc(r.label) + '</span>' +
          '<strong class="b18-num">' + esc(r.value) + '</strong>' +
          '<small>' + esc(r.note) + '</small></li>';
      }).join('') + '</ul>' +
      '<p class="b18-hint">' + esc(api.catalog.REF_RANGE_SOURCE) + '</p>' +
    '</section>';
  }

  B18.screens.quote = {
    id: 'quote',
    render: function (root, api) {
      var ui = api.ui;
      var esc = ui.esc;
      var state = api.state;
      var officialMode = api.quote.isOfficialTemplate(state);
      var partial = !!(api.config.isPartialScope && api.config.isPartialScope(state));
      // 页签步骤号按实际屏序算：局部改跳过「风格配色」后暂估单是第 3 步。
      var flow = api.config.screensFor ? api.config.screensFor(state) : api.config.SCREEN_LIST;
      var stepNo = 1;
      for (var si = 0; si < flow.length; si++) { if (flow[si].id === 'quote') { stepNo = si + 1; break; } }
      stepNo = (stepNo < 10 ? '0' : '') + stepNo;
      var tpl = api.catalog.TEMPLATE_BY_ID[state.templateId || 'official'] || api.catalog.TEMPLATE_BY_ID.official;
      // 按范围生成的清单用范围标签当案例名（整屋全改 · 轻改 · 半包 …），其它模板仍是模板名。
      var caseName = api.config.scopeLabel ? api.config.scopeLabel(state) : tpl.name;
      var rows = api.quote.rows(state);
      var totals = api.quote.totals(state);
      var done = state.onsiteConfirmed === true;
      var scheme = state.scheme && B18.SCHEMES[state.scheme] ? B18.SCHEMES[state.scheme] : null;
      var customPending = officialMode ? Math.max(0, totals.pendingCount - totals.officialPending) : totals.pendingCount;
      var stateLabel = officialMode ? (done ? '现场核查后 · 已更新' : '核查前 · 暂估') : '';
      var stateBadge = officialMode ? (done ? 'b18-badge-ok' : 'b18-badge-pending') : 'b18-badge-info';
      var addLibraryLabel = (!officialMode || (state.customItems && state.customItems.length)) ? '＋ 从项目库添加项目' : '＋ 添加项目';
      var hasOfficialEdits = totals.hasOfficialEdits === true;
      var editNoteHtml = (officialMode && hasOfficialEdits)
        ? '<div class="b18-note quote-edit-note no-print" role="status">' +
            '<span><strong>官方样例已被手动修改；</strong>当前数字为手动修改后的值，不是原始记录。</span>' +
            '<button class="b18-btn b18-btn-sm b18-btn-ghost" type="button" data-restore-official>恢复整份官方样例</button>' +
          '</div>'
        : '';

      // v1.4：先下单（冻结订单号与金额）→ 预约/现场确认 → 进入施工。已现场确认则直接进施工屏。
      var order = state.order || null;
      var buildReady = done && state.build;
      var primaryAction;
      if (buildReady) {
        primaryAction = '<button class="b18-btn b18-btn-primary b18-btn-block" type="button" data-go="build">进入施工 →</button>';
      } else if (order) {
        primaryAction = '<button class="b18-btn b18-btn-primary b18-btn-block" type="button" id="quote-go-appointment">预约现场核查 →</button>';
      } else {
        primaryAction = '<button class="b18-btn b18-btn-primary b18-btn-block" type="button" id="quote-go-appointment">' + (officialMode ? '确认下单 →' : '确认下单并预约 →') + '</button>';
      }
      // v1.10：0 元订单（扩展模板单价留空就下了单）在这里补价：填好单价后可把下单金额更新为当前暂估。
      var orderNote;
      if (order) {
        var orderZero = !(Number(order.total) > 0);
        orderNote = '<p class="b18-note quote-order-note" data-quote-order><span>订单 <strong>' + esc(order.code) + '</strong></span><span>下单金额 <strong class="b18-num">' + esc(ui.money(order.total)) + '</strong></span>' +
          (orderZero
            ? (totals.total > 0
              ? '<span>当前暂估 <strong class="b18-num">' + esc(ui.money(totals.total)) + '</strong></span><button class="b18-btn b18-btn-sm b18-btn-primary" type="button" data-refresh-order>更新下单金额</button>'
              : '<span>下单金额是 ¥0：给下面的项目填上单价后，可在这里更新下单金额。</span>')
            : '') +
          '</p>';
      } else {
        orderNote = '';
      }

      // 官方样例被全部清空时也不能显示 ¥0：未核价项目按「待核查」口径展示。
      var officialBlank = officialMode && !(totals.officialTotal > 0);
      var totalKpi = officialMode ? (officialBlank ? '待核查' : ui.money(totals.officialTotal)) : (totals.hasPriced ? ui.money(totals.total) : '待核价');
      var totalCap = officialMode
        ? (hasOfficialEdits ? ((done ? '现场核查后 · ' : '') + '官方样例暂估 · 已修改') : (done ? '现场核查后 · 官方样例暂估' : '官方样例暂估 · 核查前'))
        : '暂估合计';
      var totalNote = officialMode
        ? (hasOfficialEdits ? '官方样例经手动修改，非原始记录，可恢复。' : '') +
          '不含 ' + totals.officialPending + ' 项待核查费用，核查后更新。' + (customPending > 0 ? ' 另有 ' + customPending + ' 项扩展待核价。' : '')
        : '数量为示例，单价待填；未填价项目不计入。';
      var totalKpiClass = 'quote-total b18-num' + (officialBlank || (!officialMode && !totals.hasPriced) ? ' quote-total--pending' : '');

      var tableHtml;
      if (!officialMode && rows.length === 0) {
        tableHtml = '<div class="quote-empty">' +
          '<strong>还没有项目</strong>' +
          '<p>当前是空白方案，从项目库添加一个项目开始；单价可稍后填写。</p>' +
          '<button class="b18-btn b18-btn-primary b18-btn-sm" type="button" data-open-library>＋ 从项目库添加项目</button>' +
        '</div>';
      } else {
        var hasEditable = rows.length > 0;
        tableHtml = '<p class="quote-scroll-hint" aria-hidden="true">表格可左右滑动查看全部列 →</p>' +
          '<div class="b18-table-wrap quote-table-wrap">' +
            '<table class="b18-table quote-table' + (hasEditable ? ' quote-table--editable' : '') + '">' +
              '<caption class="sr-only">' + (officialMode ? 'B18 案例暂估单明细' : '暂估单明细') + '</caption>' +
              '<thead><tr>' +
                '<th scope="col">项目</th>' +
                '<th scope="col" class="num">数量</th>' +
                '<th scope="col" class="num">单价</th>' +
                '<th scope="col" class="num">小计</th>' +
                '<th scope="col">状态</th>' +
              '</tr></thead>' +
              '<tbody>' + rowsHtml(rows, api.catalog.UNITS, ui) + '</tbody>' +
            '</table>' +
          '</div>';
      }

      var versionHtml = '';
      if (officialMode && done && !hasOfficialEdits) {
        versionHtml = '<section class="b18-card b18-card--soft quote-version-card no-print" aria-label="报价版本对比">' +
          '<p class="eyebrow">版本对比</p>' +
          '<div class="quote-version-flow">' +
            '<div><span>v1 核查前</span><strong>¥960</strong></div>' +
            '<span class="quote-version-arrow" aria-hidden="true">→</span>' +
            '<div><span>v2 核查后</span><strong>¥1,080</strong></div>' +
            '<span class="quote-version-plus">+¥120</span>' +
          '</div>' +
          '<p class="b18-hint">新增基层局部修补 3 平方米 × 40 元 = 120 元；其余 3 项待核查仍不计入。</p>' +
        '</section>';
      }

      root.innerHTML = '' +
        '<div class="b18-page quote-page">' +
          '<header class="b18-page-head quote-page-head">' +
            '<div>' +
              '<p class="eyebrow">' + stepNo + ' · 旧改预算</p>' +
              '<div class="quote-title-row">' +
                '<h1>暂估单</h1>' +
                (officialMode ? '<span class="b18-badge ' + stateBadge + '">' + esc(stateLabel) + '</span>' : '') +
                (officialMode && done ? '<span class="b18-badge b18-badge-ok">已核查</span>' : '') +
                (!officialMode ? '<span class="b18-badge b18-badge-info">' + esc(caseName) + '</span>' : '') +
              '</div>' +
              '<p class="lede">' + (officialMode
                ? '先把能算的算清楚，把还没看的单独列出来。暂估不是最终价，核查后才会更新。'
                : '数量为示例，单价待填；未填价项目一律待核价，不写 0 元。') + '</p>' +
            '</div>' +
            '<div class="quote-policy" aria-label="报价口径"><span class="quote-policy-dot" aria-hidden="true"></span><span>未检查项目不写 0 元</span></div>' +
          '</header>' +

          scopeStripHtml(state, api) + schemeStripHtml(state, api) + editNoteHtml +

          '<div class="quote-toolbar no-print">' +
            '<div class="quote-toolbar-copy">' +
              '<span class="quote-toolbar-kicker">项目库</span>' +
              '<span class="b18-hint">' + (officialMode
                ? '官方样例 7 条可手动改写，改动会标「已修改」并可还原；也可追加扩展项目，单价留空即待核价；点单价右侧 ▾ 可选演示预设（非组委会报价）。'
                : '数量为示例，单价留空即待核价，填写后计入合计；点单价右侧 ▾ 可选演示预设（非组委会报价）。') + '</span>' +
            '</div>' +
            '<button class="b18-btn b18-btn-sm b18-btn-ghost" type="button" data-open-library>' + esc(addLibraryLabel) + '</button>' +
          '</div>' +

          '<div class="quote-layout">' +
            '<section class="b18-card quote-sheet" aria-labelledby="quote-sheet-title">' +
              '<div class="quote-print-only">' +
                '<strong>旧改云 · 免拆翻新在线估价</strong>' +
                '<span>暂估单' + (hasOfficialEdits ? ' · 已手动修改' : '') + '</span>' +
              '</div>' +
              '<div class="quote-sheet-head">' +
                '<div>' +
                  '<div class="quote-brandline"><span class="quote-logo">旧改云</span><span class="quote-doc">暂估单</span></div>' +
                  '<p class="b18-hint" id="quote-sheet-title">' + (officialMode
                    ? '案例：保留木地板的客厅 · 净墙面 32 平方米'
                    : esc(caseName) + ' · 数量为示例，单价待填') + '</p>' +
                '</div>' +
                '<div class="quote-sheet-meta">' +
                  '<span>单号：' + (officialMode ? 'DEMO-B18-001' : 'DEMO-EXT-' + esc(String(tpl.id).toUpperCase())) + '</span>' +
                  '<span>状态：' + (officialMode ? (done ? '现场核查后 · 已更新' : '核查前 · 暂估') : (done ? '现场核查后' : '待核价')) + '</span>' +
                '</div>' +
              '</div>' +

              '<div class="quote-meta-grid' + (partial ? ' quote-meta-grid--partial' : '') + '">' +
                '<div><span>案例</span><strong>' + esc(caseName) + '</strong></div>' +
                (partial ? '' : '<div><span>配色</span><strong>' + (scheme ? esc(scheme.name) : '未选择') + '</strong></div>') +
                '<div><span>' + (officialMode ? '官方待核查' : '待核价') + '</span><strong>' + (officialMode ? totals.officialPending : totals.pendingCount) + ' 项</strong></div>' +
              '</div>' +

              tableHtml +

              '<p class="quote-print-foot">' + (officialMode
                ? (hasOfficialEdits ? '官方样例经手动修改，非原始记录。' : '') + '暂估金额不构成最终报价或结算承诺。'
                : '数量为示例，单价待填，不构成报价或承诺。') + '</p>' +
            '</section>' +

            '<aside class="quote-aside">' +
              '<section class="b18-card b18-card--brand quote-total-card" aria-label="暂估合计">' +
                '<p class="quote-total-cap">' + esc(totalCap) + '</p>' +
                '<div class="' + totalKpiClass + '" data-quote-total>' + esc(totalKpi) + '</div>' +
                '<p class="quote-total-note">' + esc(totalNote) + '</p>' +
                '<div class="quote-breakdown">' + breakdownHtml(rows, totals, ui, officialMode) + '</div>' +
                '<p class="quote-inline-error" id="quote-error" role="alert" hidden></p>' +
                orderNote +
                '<div class="quote-actions no-print">' +
                  primaryAction +
                  '<div class="quote-actions-row">' +
                    '<button class="b18-btn b18-btn-ghost b18-btn-sm" type="button" data-print-quote>打印暂估单</button>' +
                    (partial ? '' : '<button class="b18-textlink" type="button" data-go="design">' + (scheme ? '返回看配色' : '去选配色') + '</button>') +
                  '</div>' +
                '</div>' +
                '<p class="quote-disclaimer">' + (officialMode
                  ? '不承诺按暂估价结算；未核价项目不显示 0 元。'
                  : '暂估金额不构成最终报价，以现场核查后的报价为准。') + '</p>' +
              '</section>' +

              versionHtml +

              '<section class="b18-card b18-card--soft quote-check-card" aria-labelledby="quote-check-title">' +
                '<div class="quote-check-head">' +
                  '<h2 class="b18-section-title" id="quote-check-title">' + (officialMode ? '待核查清单' : '待核价清单') + '</h2>' +
                  '<span class="b18-badge b18-badge-pending">' + (officialMode ? totals.officialPending : totals.pendingCount) + ' 项</span>' +
                '</div>' +
                pendingListHtml(officialMode ? rows.filter(function (r) { return r.source === 'official'; }) : rows, ui) +
                '<p class="b18-hint">' + (officialMode
                  ? '核查后，未核价项才进入报价；在此之前不写 0 元，也不写成免费。'
                  : '填好数量和单价后计入合计；在此之前显示待核价，不写 0 元。') + '</p>' +
              '</section>' +
            '</aside>' +
          '</div>' +
          refsCardHtml(state, api) +
        '</div>';

      Array.prototype.forEach.call(root.querySelectorAll('[data-go]'), function (btn) {
        btn.addEventListener('click', function () { api.go(btn.getAttribute('data-go')); });
      });

      Array.prototype.forEach.call(root.querySelectorAll('[data-open-library]'), function (btn) {
        btn.addEventListener('click', function () {
          if (api.picker && typeof api.picker.open === 'function') api.picker.open({ from: 'quote' });
        });
      });

      var printBtn = root.querySelector('[data-print-quote]');
      if (printBtn) printBtn.addEventListener('click', function () { window.print(); });

      Array.prototype.forEach.call(root.querySelectorAll('[data-remove-item]'), function (btn) {
        btn.addEventListener('click', function () {
          var id = btn.getAttribute('data-remove-item');
          var res = api.actions.removeCustomItem(id);
          if (res && res.ok === false) api.ui.toast(res.error || '移除失败', 'error');
          else api.ui.toast('已移除扩展项目');
        });
      });

      Array.prototype.forEach.call(root.querySelectorAll('[data-reset-official]'), function (btn) {
        btn.addEventListener('click', function () {
          var id = btn.getAttribute('data-reset-official');
          var row = rows.filter(function (r) { return r.id === id; })[0];
          var res = api.actions.resetOfficialItem(id);
          if (res && res.ok === false) api.ui.toast(res.error || '还原失败', 'error');
          else api.ui.toast('已还原官方样例：' + (row ? (row.item || row.name) : id));
        });
      });

      function onEditChange(e) {
        var t = e.target;
        var id = t.getAttribute('data-qty') || t.getAttribute('data-price') || t.getAttribute('data-unit') || t.getAttribute('data-note');
        if (!id) return;
        var patch = {};
        if (t.hasAttribute('data-qty')) patch.qty = t.value;
        else if (t.hasAttribute('data-price')) patch.price = t.value;
        else if (t.hasAttribute('data-unit')) patch.unit = t.value;
        else if (t.hasAttribute('data-note')) patch.note = t.value;
        var res = api.actions.updateItem(id, patch);
        if (res && res.ok === false) {
          api.ui.toast(res.error || '更新失败', 'error');
          tabQuoteRerender();
        }
      }

      function tabQuoteRerender() {
        if (typeof B18.__render === 'function') B18.__render();
      }

      Array.prototype.forEach.call(root.querySelectorAll('[data-qty],[data-price],[data-unit],[data-note]'), function (el) {
        el.addEventListener('change', onEditChange);
      });

      var appointmentBtn = root.querySelector('#quote-go-appointment');
      var errorBox = root.querySelector('#quote-error');

      function showInlineError(message) {
        // v1.10：generateEstimate / placeOrder 可能触发整屏重绘，这里每次重新取当前的 #quote-error（旧引用已脱离 DOM）
        var box = document.getElementById('quote-error') || errorBox;
        if (!box) return;
        box.textContent = message || '请先完成上一步。';
        box.hidden = false;
      }

      var refreshOrderBtn = root.querySelector('[data-refresh-order]');
      if (refreshOrderBtn) {
        refreshOrderBtn.addEventListener('click', function () {
          var refreshed = api.actions.refreshOrder();
          if (refreshed && refreshed.ok === false) {
            showInlineError(refreshed.error || '更新下单金额失败。');
            api.ui.toast(refreshed.error || '更新下单金额失败。', 'error');
            return;
          }
          api.ui.toast('下单金额已更新为 ' + ui.money(refreshed.total), 'ok');
          tabQuoteRerender();
        });
      }

      if (appointmentBtn) {
        appointmentBtn.addEventListener('click', function () {
          var result = api.actions.generateEstimate();
          if (result && result.ok === false) {
            showInlineError(result.error);
            api.ui.toast(result.error || '请先选择配色。', 'error');
            return;
          }
          // 下单幂等：已下过单（order 存在）时 placeOrder 直接返回原单号，不重复生成。
          if (!B18.store.get().order) {
            var placed = api.actions.placeOrder();
            if (placed && placed.ok === false) {
              showInlineError(placed.error || '下单失败，请重试。');
              api.ui.toast(placed.error || '下单失败，请重试。', 'error');
              return;
            }
          }
          api.go('appointment');
        });
      }
    }
  };
})();

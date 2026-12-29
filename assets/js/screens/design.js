(function () {
  'use strict';

  var B18 = window.B18;
  var activeFamily = 'all';
  var activeLight = 'all';   // all | light | mid | deep
  var onlyFav = false;
  var colorQuery = '';
  var allColorsOpen = false; // 「查看全部 16 色」：展开 = 全部色库，收起 = 当前风格的 3–5 色
  var lastStyleKey = null;   // 换风格 / 换模板 / 重置后自动收起全部色库

  var LIGHT_LABELS = { all: '全部明度', light: '浅', mid: '中', deep: '深' };

  function familyName(api, id) {
    var list = api.catalog.COLOR_FAMILIES;
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i].name;
    return id;
  }

  // 把 #rrggbb 转成 {h,s,l}（h 0–360，s/l 0–100）。只做展示用的颜色参数，不参与计价。
  function hslOf(hex) {
    var m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
    if (!m) return null;
    var n = parseInt(m[1], 16);
    var r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
    var mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    var h = 0, s = 0, l = (mx + mn) / 2;
    if (mx !== mn) {
      var d = mx - mn;
      s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
      h = mx === r ? ((g - b) / d + (g < b ? 6 : 0)) : (mx === g ? ((b - r) / d + 2) : ((r - g) / d + 4));
      h /= 6;
    }
    return { h: Math.round(h * 360), s: Math.round(s * 100), l: Math.round(l * 100) };
  }

  function rgbOf(hex) {
    var m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
    if (!m) return '';
    var n = parseInt(m[1], 16);
    return ((n >> 16) & 255) + ', ' + ((n >> 8) & 255) + ', ' + (n & 255);
  }

  function lightBand(l) {
    if (l >= 76) return 'light';
    if (l < 60) return 'deep';
    return 'mid';
  }

  // 冷暖按色系 + HSL 饱和度推断，只用于挑选时的参考描述。
  function toneOf(c, hsl) {
    if (c.family === 'warm') return '暖调';
    if (c.family === 'cool') return '冷调';
    if (c.family === 'natural') return '自然';
    return hsl && hsl.s >= 15 ? '暖中性' : '中性';
  }

  function metricHtml(c) {
    var hsl = hslOf(c.wall) || { h: 0, s: 0, l: 0 };
    return '<div class="design-metrics">' +
      '<div><span>色值</span><strong class="b18-num">' + String(c.wall).toUpperCase() + '</strong></div>' +
      '<div><span>RGB</span><strong class="b18-num">' + rgbOf(c.wall) + '</strong></div>' +
      '<div><span>HSL</span><strong class="b18-num">' + hsl.h + '° / ' + hsl.s + '% / ' + hsl.l + '%</strong></div>' +
      '<div><span>明度</span><strong>' + hsl.l + '% · ' + LIGHT_LABELS[lightBand(hsl.l)] + '</strong></div>' +
      '<div><span>冷暖</span><strong>' + toneOf(c, hsl) + '</strong></div>' +
      '<div><span>色系</span><strong>' + familyName({ catalog: B18.catalog }, c.family) + '</strong></div>' +
    '</div>';
  }

  function paletteText(state, byId) {
    var ids = (state.compareColors || []).filter(function (id) { return !!byId[id]; });
    var primary = state.scheme && byId[state.scheme] ? state.scheme : ids[0];
    var lines = ['旧改云 · 配色卡（预置配色示意，非实拍）'];
    var styleName = B18.styleLabel ? B18.styleLabel(state) : '';
    if (styleName) lines.push('风格：' + styleName);
    if (primary) lines.push('主色：' + byId[primary].name + ' ' + byId[primary].wall);
    var others = ids.filter(function (id) { return id !== primary; }).map(function (id) { return byId[id].name + ' ' + byId[id].wall; });
    if (others.length) lines.push('对比：' + others.join('、'));
    lines.push('选色不改变工程量与价格；演示色卡不代表真实涂料色号。');
    return lines.join('\n');
  }

  function copyText(text) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        return navigator.clipboard.writeText(text).then(function () { return true; }).catch(function () { return legacyCopy(text); });
      }
    } catch (e) {}
    return Promise.resolve(legacyCopy(text));
  }

  function legacyCopy(text) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-1000px';
      document.body.appendChild(ta);
      ta.select();
      var ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch (e) { return false; }
  }

  function render(root, api) {
    var ui = api.ui;
    var esc = ui.esc;
    var state = api.state;
    var catalog = api.catalog;
    var colors = catalog.COLORS;
    var byId = catalog.COLOR_BY_ID;
    var families = catalog.COLOR_FAMILIES;
    var styleById = catalog.STYLE_BY_ID;
    var officialOrder = ['cream', 'grey'];
    var isOfficialTpl = api.quote.isOfficialTemplate(state);
    // 有效风格：state.styleId 优先；官方模板未选风格时等价于「官方样例」风格。
    var effectiveStyleId = state.styleId && styleById[state.styleId] ? state.styleId : (isOfficialTpl ? 'official' : null);
    var style = effectiveStyleId ? styleById[effectiveStyleId] : null;
    var styleKey = (effectiveStyleId || 'none') + '|' + (isOfficialTpl ? 'o' : 'e');
    if (styleKey !== lastStyleKey) { lastStyleKey = styleKey; allColorsOpen = false; }
    var libraryOpen = !!(style && allColorsOpen);
    var primary = state.scheme && byId[state.scheme] ? byId[state.scheme] : null;
    var compareIds = (state.compareColors || []).filter(function (id) { return !!byId[id]; }).slice(0, 3);
    var compareSet = {};
    compareIds.forEach(function (id) { compareSet[id] = true; });
    var favorites = Array.isArray(state.favorites) ? state.favorites : [];
    var favSet = {};
    favorites.forEach(function (id) { favSet[id] = true; });

    if (activeFamily !== 'all' && !families.some(function (f) { return f.id === activeFamily; })) activeFamily = 'all';

    function matchesFilters(c) {
      if (activeFamily !== 'all' && c.family !== activeFamily) return false;
      var hsl = hslOf(c.wall) || { l: 0 };
      if (activeLight !== 'all' && lightBand(hsl.l) !== activeLight) return false;
      if (onlyFav && !favSet[c.id]) return false;
      var q = String(colorQuery || '').trim().toLowerCase();
      if (q) {
        var hay = (c.name + ' ' + c.en + ' ' + c.note + ' ' + c.desc + ' ' + c.wall).toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    }

    // 单张色卡：风格推荐色与全部色库共用（.swatch-card / .swatch / data-color / data-set-primary / data-fav）。
    function swatchHtml(c) {
      var inCompare = !!compareSet[c.id];
      var isPrimary = primary && primary.id === c.id;
      var fav = !!favSet[c.id];
      var hsl = hslOf(c.wall);
      return '<div class="swatch-card' + (isPrimary ? ' is-primary' : '') + (inCompare ? ' is-compared' : '') + '">' +
        '<button class="swatch" type="button" data-color="' + esc(c.id) + '" aria-pressed="' + (inCompare ? 'true' : 'false') + '" aria-label="' + (inCompare ? '移出对比：' : '加入对比：') + esc(c.name) + '">' +
          '<span class="swatch-dot" style="background:' + esc(c.wall) + '"></span>' +
          '<span class="swatch-text"><strong>' + esc(c.name) + '</strong><small>' + esc(c.note) + '</small>' +
            '<span class="swatch-params b18-num">' + esc(String(c.wall).toUpperCase()) + ' · 明度 ' + hsl.l + '%</span></span>' +
          '<span class="swatch-state">' + (inCompare ? '对比中 ✓' : '＋ 对比') + '</span>' +
        '</button>' +
        '<div class="swatch-foot">' +
          '<button class="swatch-primary" type="button" data-set-primary="' + esc(c.id) + '"' + (isPrimary ? ' aria-pressed="true"' : '') + '>' + (isPrimary ? '当前主色 ✓' : '设为主色') + '</button>' +
          '<button class="swatch-fav' + (fav ? ' is-on' : '') + '" type="button" data-fav="' + esc(c.id) + '" aria-pressed="' + (fav ? 'true' : 'false') + '" aria-label="' + (fav ? '取消收藏：' : '收藏色卡：') + esc(c.name) + '">' + (fav ? '★ 已收藏' : '☆ 收藏') + '</button>' +
        '</div>' +
      '</div>';
    }

    // ---------- 第一步：风格卡 ----------
    // 官方样例风格只在官方模板下出现；扩展模板（按范围 / 厨房 / 出租 / 空白）只列 5 个演示风格。
    var visibleStyles = catalog.STYLES.filter(function (s) { return s.id !== 'official' || isOfficialTpl; });
    var styleCards = visibleStyles.map(function (s) {
      var on = effectiveStyleId === s.id;
      var dots = s.colors.map(function (cid) {
        var c = byId[cid];
        return c ? '<i style="background:' + esc(c.wall) + '" aria-hidden="true"></i>' : '';
      }).join('');
      return '<button class="style-card' + (on ? ' is-on' : '') + '" type="button" data-style="' + esc(s.id) + '" aria-pressed="' + (on ? 'true' : 'false') + '">' +
        '<span class="style-card-top">' +
          '<span class="style-card-name">' + esc(s.name) + '</span>' +
          (s.id === 'official' ? '<span class="b18-badge b18-badge-ok">官方</span>' : '') +
          '<span class="style-dots" aria-hidden="true">' + dots + '</span>' +
        '</span>' +
        '<span class="style-card-tag">' + esc(s.tagline) + '</span>' +
        '<span class="style-card-desc">' + esc(s.desc) + '</span>' +
        '<span class="style-card-fit">适合：' + esc(s.fit) + ' · ' + s.colors.length + ' 色</span>' +
      '</button>';
    }).join('');

    // ---------- 第二步：配色（只显示当前风格的 3–5 色；可展开全部 16 色） ----------
    var officialCards = officialOrder.map(function (id) {
      var c = byId[id];
      var isSelected = primary && primary.id === id;
      var hsl = hslOf(c.wall);
      return '<button class="design-card' + (isSelected ? ' is-selected' : '') + '" type="button"' +
        ' role="radio" aria-checked="' + (isSelected ? 'true' : 'false') + '" data-scheme="' + esc(id) + '">' +
        '<span class="design-figure">' +
          '<img src="' + esc(c.img) + '" alt="' + esc(c.name) + '配色示意：保留木地板的客厅" loading="lazy" width="1280" height="854">' +
          '<span class="design-chip" aria-hidden="true">' + (isSelected ? '当前主色 ✓' : '设为主色') + '</span>' +
          '<span class="design-colorbar" aria-hidden="true"><i style="background:' + esc(c.wall) + '"></i><i style="background:#c8a37b"></i><i style="background:#6f5b47"></i></span>' +
        '</span>' +
        '<span class="design-meta">' +
          '<span class="design-meta-top">' +
            '<span><span class="design-en">' + esc(c.en) + ' · 官方样例</span><span class="design-name">' + esc(c.name) + '</span></span>' +
            '<span class="design-dot" aria-hidden="true"></span>' +
          '</span>' +
          '<span class="design-desc">' + esc(c.desc) + '</span>' +
          '<span class="design-params b18-num">' + esc(String(c.wall).toUpperCase()) + ' · 明度 ' + hsl.l + '% · ' + toneOf(c, hsl) + '</span>' +
        '</span>' +
      '</button>';
    }).join('');

    var colorsEyebrow = '第二步 · 选配色';
    var colorsTitle = '先选风格，再看颜色';
    var colorsBadge = '';
    var colorsBody = '';
    var colorsHint = '';
    var toggleBtn = '';

    if (style) {
      toggleBtn = '<button class="b18-btn b18-btn-sm b18-btn-ghost design-all-toggle" type="button" data-toggle-all-colors aria-expanded="' + (libraryOpen ? 'true' : 'false') + '">' +
        (libraryOpen ? '收起，只看「' + esc(style.name) + '」配色' : '查看全部 16 色') + '</button>';
    }

    if (!style) {
      colorsBadge = '<span class="b18-badge b18-badge-info">未选风格</span>';
      colorsBody = '<div class="design-pick-hint b18-note"><span><strong>还没选风格。</strong> 先在上方选一个风格（官方模板可选「官方样例」，扩展清单只有 5 个演示风格）；选定后这里只显示该风格的 3–5 个推荐颜色，也可以再展开全部 16 色。</span></div>';
    } else if (libraryOpen) {
      var familyTabs = '<button class="family-tab' + (activeFamily === 'all' ? ' is-active' : '') + '" type="button" role="tab" aria-selected="' + (activeFamily === 'all' ? 'true' : 'false') + '" data-family="all">全部</button>' +
        families.map(function (f) {
          return '<button class="family-tab' + (activeFamily === f.id ? ' is-active' : '') + '" type="button" role="tab" aria-selected="' + (activeFamily === f.id ? 'true' : 'false') + '" data-family="' + esc(f.id) + '">' + esc(f.name) + '</button>';
        }).join('');
      var lightTabs = ['all', 'light', 'mid', 'deep'].map(function (k) {
        return '<button class="light-tab' + (activeLight === k ? ' is-active' : '') + '" type="button" role="tab" aria-selected="' + (activeLight === k ? 'true' : 'false') + '" data-light="' + k + '">' + LIGHT_LABELS[k] + '</button>';
      }).join('');
      var initialList = colors.filter(matchesFilters);
      colorsEyebrow = '全部配色库 · 16 色';
      colorsTitle = '官方 2 色 + 演示 14 色，按色系挑';
      colorsBadge = '<span class="b18-badge b18-badge-info" id="swatch-count">显示 ' + initialList.length + ' / 16 色</span>';
      colorsBody =
        '<div class="design-controls">' +
          '<div class="family-tabs" role="tablist" aria-label="色系筛选">' + familyTabs + '</div>' +
          '<div class="light-tabs" role="tablist" aria-label="明度筛选">' + lightTabs + '</div>' +
          '<button class="fav-toggle' + (onlyFav ? ' is-active' : '') + '" type="button" data-fav-only aria-pressed="' + (onlyFav ? 'true' : 'false') + '">★ 只看收藏（' + favorites.length + '）</button>' +
          '<label class="color-search" for="color-search">' +
            '<input id="color-search" type="search" autocomplete="off" placeholder="搜颜色名或色值，如 豆绿 / #c9d4bd" value="' + esc(colorQuery) + '">' +
          '</label>' +
        '</div>' +
        '<div class="swatch-grid" id="swatch-grid">' + initialList.map(swatchHtml).join('') + '</div>';
      colorsHint = '全部 16 色 = 官方 2 色 + 演示 14 色；16 色均为预置配色示意，不代表真实涂料色号。点色卡加入对比，点「设为主色」再写入方案；★ 收藏只保存在本机浏览器。';
    } else if (style.id === 'official') {
      colorsEyebrow = '官方样例 · 米白 / 浅灰';
      colorsTitle = '组委会样例的两版配色';
      colorsBadge = '<span class="b18-badge b18-badge-ok">官方 2 色</span>';
      colorsBody = '<div class="design-grid" role="radiogroup" aria-label="官方样例配色">' + officialCards + '</div>';
      colorsHint = '官方样例的 2 色沿用组委会口径；不改变 32㎡ × 30 元的暂估。想看其它颜色，点「查看全部 16 色」。';
    } else {
      colorsEyebrow = '「' + style.name + '」推荐配色 · ' + style.colors.length + ' 色';
      colorsTitle = style.tagline;
      colorsBadge = '<span class="b18-badge b18-badge-info" id="swatch-style-count">推荐 ' + style.colors.length + ' 色 / 共 16 色</span>';
      colorsBody = '<div class="swatch-grid style-colors" id="swatch-grid">' +
        style.colors.map(function (cid) { return swatchHtml(byId[cid]); }).join('') + '</div>';
      colorsHint = '只显示「' + style.name + '」的 ' + style.colors.length + ' 个推荐色；点色卡加入对比，点「设为主色」写入方案。想看其它颜色，点「查看全部 16 色」。';
    }

    // 三格对比条
    var compareSlots = '';
    for (var slot = 0; slot < 3; slot++) {
      var cid = compareIds[slot];
      if (!cid) {
        compareSlots += '<div class="compare-slot compare-slot--empty">' +
          '<span class="compare-plus" aria-hidden="true">＋</span>' +
          '<strong>还空一个对比位</strong>' +
          '<p>在上方色卡里点选颜色加入对比（最多 3 色）</p>' +
          '</div>';
        continue;
      }
      var c = byId[cid];
      var isPrimary = primary && primary.id === cid;
      var chsl = hslOf(c.wall);
      compareSlots += '<article class="compare-card' + (isPrimary ? ' is-primary' : '') + '" data-compare="' + esc(cid) + '">' +
        '<figure class="compare-figure">' +
          '<img src="' + esc(c.img) + '" alt="' + esc(c.name) + '配色示意：保留木地板的客厅" loading="lazy" width="1280" height="854">' +
          '<figcaption class="compare-caption"><span class="compare-dot" style="background:' + esc(c.wall) + '"></span>' +
            '<span><strong>' + esc(c.name) + '</strong><small>' + esc(familyName(api, c.family)) + ' · ' + esc(c.wall) + '</small></span>' +
            (c.official ? '<span class="b18-badge b18-badge-ok">官方</span>' : '<span class="b18-badge b18-badge-pending">演示色卡</span>') +
          '</figcaption>' +
        '</figure>' +
        '<div class="compare-params b18-num">' +
          '<span>色值 ' + esc(String(c.wall).toUpperCase()) + '</span>' +
          '<span>明度 ' + chsl.l + '% · ' + LIGHT_LABELS[lightBand(chsl.l)] + '</span>' +
          '<span>' + toneOf(c, chsl) + '</span>' +
        '</div>' +
        '<div class="compare-actions">' +
          '<button class="b18-btn b18-btn-sm ' + (isPrimary ? 'b18-btn-ghost' : 'b18-btn-primary') + '" type="button" data-set-primary="' + esc(cid) + '"' + (isPrimary ? ' aria-pressed="true"' : '') + '>' + (isPrimary ? '当前主色 ✓' : '设为主色') + '</button>' +
          '<button class="compare-remove" type="button" data-remove-compare="' + esc(cid) + '"' + (compareIds.length <= 1 ? ' disabled' : '') + '>移出对比</button>' +
        '</div>' +
      '</article>';
    }

    var current = primary;
    var currentKind = current ? (current.official ? '官方样例' : '演示色卡') : '';

    var similarIds = [];
    if (current) {
      var curHsl = hslOf(current.wall);
      similarIds = colors.filter(function (x) { return x.id !== current.id && x.family === current.family; })
        .map(function (x) { var h = hslOf(x.wall); return { c: x, d: Math.abs(h.l - curHsl.l) + Math.abs(h.h - curHsl.h) / 6 }; })
        .sort(function (a, b) { return a.d - b.d; }).slice(0, 3).map(function (x) { return x.c; });
    }
    var similarHtml = similarIds.map(function (x) {
      var inCmp = !!compareSet[x.id];
      return '<button class="similar-chip' + (inCmp ? ' is-in' : '') + '" type="button" data-add-compare="' + esc(x.id) + '">' +
        '<i style="background:' + esc(x.wall) + '" aria-hidden="true"></i>' + esc(x.name) +
        '<small class="b18-num">' + hslOf(x.wall).l + '%</small>' +
        (inCmp ? '<span class="similar-tag">对比中</span>' : '') +
      '</button>';
    }).join('');

    // 当前方案摘要：官方模板、按范围生成的扩展清单、其它扩展模板三种口径分开写。
    var scopeRows = api.quote.rows(state);
    var scopeTotals = api.quote.totals(state);
    var summaryHint;
    if (!current) {
      summaryHint = '先在风格里挑一版主色；选色不改变工程量，只影响墙面效果与方案记录。';
    } else if (isOfficialTpl) {
      summaryHint = current.official
        ? '确认后进入暂估单：墙面涂刷 32 平方米 × 30 元 = 960 元，另有 3 项待核查，不写 0 元。'
        : '演示色卡，仅作示意；不改变官方工程量与价格，也不代表真实涂料色号。';
    } else if (state.scope) {
      summaryHint = '当前清单 ' + scopeRows.length + ' 项（' + api.config.scopeLabel(state) + '）：数量为示例、单价待核价（' + scopeTotals.pendingCount + ' 项未填价）；确认配色后进入暂估单，不写 0 元。';
    } else {
      summaryHint = '扩展演示模板：数量为示例、单价由填写者确定；未填价项目一律待核价，不写 0 元。';
    }

    root.innerHTML =
      '<div class="b18-page design-page">' +
        '<div class="b18-page-head design-head">' +
          '<div>' +
            '<p class="eyebrow">03 · 风格与配色</p>' +
            '<h1>先选风格，<br class="design-br">再挑颜色。</h1>' +
            '<p class="lede">第一步选风格（官方样例或 5 个演示风格），第二步只显示这个风格的 3–5 个推荐色，也可以展开全部 16 色。只比较墙面颜色；选色不改变工程量与价格。</p>' +
          '</div>' +
          '<span class="b18-badge b18-badge-info">预置配色示意 · 非实拍</span>' +
        '</div>' +

        '<section class="design-section design-styles" aria-labelledby="style-title">' +
          '<div class="design-section-head">' +
            '<div><p class="eyebrow">第一步 · 选风格</p><h2 class="design-section-title" id="style-title">先选风格，再看这一风格的颜色</h2></div>' +
            '<p class="b18-hint">' + (isOfficialTpl
              ? '官方样例模板可选「官方样例」风格（米白 / 浅灰，沿用组委会口径），也可以先试 5 个演示风格。'
              : '当前是扩展清单：只有 5 个演示风格。风格只筛选推荐配色，不改工程量与价格。') + '</p>' +
          '</div>' +
          '<div class="style-grid" role="radiogroup" aria-label="风格">' + styleCards + '</div>' +
        '</section>' +

        '<section class="design-section design-colors" aria-labelledby="colors-title">' +
          '<div class="design-section-head">' +
            '<div><p class="eyebrow">' + esc(colorsEyebrow) + '</p><h2 class="design-section-title" id="colors-title">' + esc(colorsTitle) + '</h2></div>' +
            '<div class="design-pick-side">' + colorsBadge + toggleBtn + (colorsHint ? '<p class="b18-hint">' + esc(colorsHint) + '</p>' : '') + '</div>' +
          '</div>' +
          colorsBody +
        '</section>' +

        '<section class="design-section design-compare" aria-labelledby="compare-title">' +
          '<div class="design-section-head">' +
            '<div><p class="eyebrow">同时对比</p><h2 class="design-section-title" id="compare-title">把想看的颜色放在一起</h2></div>' +
            '<span class="b18-badge" id="compare-count">对比中 ' + compareIds.length + ' / 3</span>' +
          '</div>' +
          '<div class="compare-grid">' + compareSlots + '</div>' +
          '<p class="b18-hint">点上方色卡可加入或移出对比（最多 3 个）；对比只影响预览，点「设为主色」才写入当前方案。</p>' +
        '</section>' +

        '<section class="design-insight b18-card b18-card--soft" aria-labelledby="insight-title">' +
          '<div class="design-section-head">' +
            '<div><p class="eyebrow">色彩参数</p><h2 class="design-section-title" id="insight-title">这一版主色的参数与相近色</h2></div>' +
            '<button class="b18-btn b18-btn-sm b18-btn-ghost" type="button" data-copy-palette>复制配色卡</button>' +
          '</div>' +
          (current
            ? metricHtml(current) +
              '<p class="b18-hint">' + (current.official ? '官方样例配色：' : '演示色卡：') + esc(current.desc) + '（预置示意，非实拍；不改变工程量与价格）</p>' +
              (similarHtml ? '<div class="similar-row"><span class="similar-label">同色系相近色</span>' + similarHtml + '</div>' : '')
            : '<p class="b18-hint">先在风格的推荐色里选一版主色，这里会显示 HEX / RGB / HSL / 明度 / 冷暖，并推荐同色系相近色。</p>') +
        '</section>' +

        '<div class="design-panel b18-card b18-card--soft">' +
          '<div class="design-summary">' +
            '<p class="eyebrow">当前方案</p>' +
            '<h2 class="design-summary-title" id="design-summary-title">' +
              (current
                ? '<span class="summary-swatch" style="background:' + esc(current.wall) + '"></span>' + esc(current.name) +
                  ' <span class="b18-badge ' + (current.official ? 'b18-badge-ok' : 'b18-badge-pending') + '">' + esc(currentKind) + '</span>'
                : '还没有选择主色') + '</h2>' +
            '<p class="b18-hint">' + esc(summaryHint) + '</p>' +
          '</div>' +
          '<div class="b18-actions design-actions">' +
            '<button class="b18-textlink" type="button" data-go="quote">先看暂估单怎么算</button>' +
            '<button class="b18-btn b18-btn-primary" type="button" data-confirm' + (current ? '' : ' disabled') + '>' +
              (current ? '用「' + esc(current.name) + '」生成暂估单 →' : '请先选择主色') +
            '</button>' +
          '</div>' +
        '</div>' +

        '<p class="design-footnote">' +
          '<span class="dot" aria-hidden="true"></span>' +
          '16 张图片均为预置配色示意，非实拍；本次演示不接实时图像生成模型，16 个色卡不代表真实色号。' +
        '</p>' +
      '</div>';

    // ---------- 风格卡：选择后只显示该风格推荐的 3–5 色 ----------
    Array.prototype.forEach.call(root.querySelectorAll('.style-card'), function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-style');
        var res = api.actions.selectStyle(id);
        if (!res || !res.ok) {
          ui.toast((res && res.error) || '选择风格失败，请重试。', 'error');
        } else if (id !== effectiveStyleId && styleById[id]) {
          ui.toast('已选风格：' + styleById[id].name + '（推荐 ' + styleById[id].colors.length + ' 色）');
        }
      });
    });

    var allToggle = root.querySelector('[data-toggle-all-colors]');
    if (allToggle) {
      allToggle.addEventListener('click', function () {
        allColorsOpen = !allColorsOpen;
        // 每次展开全部色库都回到无筛选的 16 色；收起时回到当前风格的推荐色。
        if (allColorsOpen) { activeFamily = 'all'; activeLight = 'all'; onlyFav = false; colorQuery = ''; }
        render(root, api);
      });
    }

    // ---------- 色卡网格：对比 / 主色 / 收藏 ----------
    var swatchGrid = root.querySelector('#swatch-grid');
    var swatchCount = root.querySelector('#swatch-count');

    function bindSwatchButtons() {
      if (!swatchGrid) return;
      Array.prototype.forEach.call(swatchGrid.querySelectorAll('.swatch'), function (btn) {
        btn.addEventListener('click', function () {
          var id = btn.getAttribute('data-color');
          var c2 = byId[id];
          if (!c2) return;
          var wasIn = (api.state.compareColors || []).indexOf(id) >= 0;
          var res = api.actions.toggleCompareColor(id);
          if (res && res.ok) ui.toast((wasIn ? '已移出对比：' : '已加入对比：') + c2.name);
          else ui.toast((res && res.error) || '对比色操作失败。', 'error');
        });
      });
      Array.prototype.forEach.call(swatchGrid.querySelectorAll('[data-set-primary]'), function (btn) {
        btn.addEventListener('click', function (e) {
          e.preventDefault();
          e.stopPropagation();
          var id = btn.getAttribute('data-set-primary');
          var c2 = byId[id];
          if (!c2) return;
          var res = api.actions.selectScheme(id);
          if (res && res.ok) ui.toast('主色已设为：' + c2.name);
          else ui.toast((res && res.error) || '设置失败。', 'error');
        });
      });
      Array.prototype.forEach.call(swatchGrid.querySelectorAll('[data-fav]'), function (btn) {
        btn.addEventListener('click', function (e) {
          e.preventDefault();
          e.stopPropagation();
          var id = btn.getAttribute('data-fav');
          var res = api.actions.toggleFavorite(id);
          if (res && res.ok) ui.toast(res.favorited ? '已收藏：' + byId[id].name : '已取消收藏：' + byId[id].name);
        });
      });
    }

    function syncFilterTabs() {
      Array.prototype.forEach.call(root.querySelectorAll('.family-tab'), function (b) {
        var on = b.getAttribute('data-family') === activeFamily;
        b.classList.toggle('is-active', on);
        b.setAttribute('aria-selected', on ? 'true' : 'false');
      });
      Array.prototype.forEach.call(root.querySelectorAll('.light-tab'), function (b) {
        var on = b.getAttribute('data-light') === activeLight;
        b.classList.toggle('is-active', on);
        b.setAttribute('aria-selected', on ? 'true' : 'false');
      });
      var favBtn = root.querySelector('[data-fav-only]');
      if (favBtn) {
        favBtn.classList.toggle('is-active', onlyFav);
        favBtn.setAttribute('aria-pressed', onlyFav ? 'true' : 'false');
        favBtn.textContent = '★ 只看收藏（' + favorites.length + '）';
      }
    }

    function renderSwatches() {
      if (!swatchGrid) return;
      var list = colors.filter(matchesFilters);
      if (list.length) swatchGrid.innerHTML = list.map(swatchHtml).join('');
      else {
        swatchGrid.innerHTML = '<div class="swatch-empty">' +
          '<strong>没有符合筛选条件的色卡</strong>' +
          '<p>当前筛选：' + esc(activeFamily === 'all' ? '全部色系' : familyName(api, activeFamily)) + ' · ' + esc(LIGHT_LABELS[activeLight]) + (onlyFav ? ' · 只看收藏' : '') + (colorQuery ? ' · 搜索「' + esc(colorQuery) + '」' : '') + '</p>' +
          '<button class="b18-btn b18-btn-sm b18-btn-ghost" type="button" data-reset-color-filters>清除筛选</button>' +
          '</div>';
      }
      if (swatchCount) swatchCount.textContent = '显示 ' + list.length + ' / 16 色';
      bindSwatchButtons();
      var resetBtn = swatchGrid.querySelector('[data-reset-color-filters]');
      if (resetBtn) {
        resetBtn.addEventListener('click', function () {
          activeFamily = 'all'; activeLight = 'all'; onlyFav = false; colorQuery = '';
          var input = root.querySelector('#color-search');
          if (input) input.value = '';
          syncFilterTabs();
          renderSwatches();
        });
      }
    }

    bindSwatchButtons();

    Array.prototype.forEach.call(root.querySelectorAll('.family-tab'), function (btn) {
      btn.addEventListener('click', function () {
        activeFamily = btn.getAttribute('data-family');
        syncFilterTabs();
        renderSwatches();
      });
    });
    Array.prototype.forEach.call(root.querySelectorAll('.light-tab'), function (btn) {
      btn.addEventListener('click', function () {
        activeLight = btn.getAttribute('data-light');
        syncFilterTabs();
        renderSwatches();
      });
    });
    var favToggle = root.querySelector('[data-fav-only]');
    if (favToggle) {
      favToggle.addEventListener('click', function () {
        onlyFav = !onlyFav;
        syncFilterTabs();
        renderSwatches();
      });
    }
    var colorSearch = root.querySelector('#color-search');
    if (colorSearch) {
      colorSearch.addEventListener('input', function () {
        colorQuery = colorSearch.value;
        renderSwatches();
      });
    }

    // ---------- 官方样例两卡：点击设为主色；保留左右方向键切换 ----------
    var cardButtons = Array.prototype.slice.call(root.querySelectorAll('.design-card'));
    cardButtons.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-scheme');
        if (!byId[id]) return;
        var result = api.actions.selectScheme(id);
        if (!result.ok) ui.toast(result.error || '选择失败，请重试。', 'error');
      });
    });
    var officialGroup = root.querySelector('.design-grid');
    if (officialGroup) {
      officialGroup.addEventListener('keydown', function (e) {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft' && e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
        e.preventDefault();
        var currentId = api.state.scheme || officialOrder[0];
        var idx = officialOrder.indexOf(currentId);
        if (idx < 0) idx = 0;
        var step = (e.key === 'ArrowRight' || e.key === 'ArrowDown') ? 1 : -1;
        var nextId = officialOrder[(idx + step + officialOrder.length) % officialOrder.length];
        api.actions.selectScheme(nextId);
        var nextBtn = root.querySelector('.design-card[data-scheme="' + nextId + '"]');
        if (nextBtn) nextBtn.focus();
      });
    }

    // ---------- 对比条：设为主色 / 移出对比（色卡网格里的按钮已在 bindSwatchButtons 绑定） ----------
    Array.prototype.forEach.call(root.querySelectorAll('[data-set-primary]'), function (btn) {
      if (btn.closest && btn.closest('#swatch-grid')) return;
      btn.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        var id = btn.getAttribute('data-set-primary');
        var c2 = byId[id];
        if (!c2) return;
        var res = api.actions.selectScheme(id);
        if (res && res.ok) ui.toast('主色已设为：' + c2.name);
        else ui.toast((res && res.error) || '设置失败。', 'error');
      });
    });
    Array.prototype.forEach.call(root.querySelectorAll('[data-remove-compare]'), function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-remove-compare');
        var res = api.actions.toggleCompareColor(id);
        if (res && !res.ok) ui.toast(res.error || '至少保留一个对比颜色。', 'error');
      });
    });

    // ---------- 相近色：加入对比 ----------
    Array.prototype.forEach.call(root.querySelectorAll('[data-add-compare]'), function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-add-compare');
        var c2 = byId[id];
        if (!c2) return;
        if ((api.state.compareColors || []).indexOf(id) >= 0) { ui.toast('已在对比中：' + c2.name); return; }
        var res = api.actions.toggleCompareColor(id);
        if (res && res.ok) ui.toast('已加入对比：' + c2.name);
        else ui.toast((res && res.error) || '加入对比失败。', 'error');
      });
    });

    // ---------- 复制配色卡 ----------
    var copyBtn = root.querySelector('[data-copy-palette]');
    if (copyBtn) {
      copyBtn.addEventListener('click', function () {
        var text = paletteText(api.state, byId);
        Promise.resolve(copyText(text)).then(function (ok) {
          ui.toast(ok ? '配色卡已复制（' + ((api.state.compareColors || []).length) + ' 色）' : '配色卡复制失败：请手动选择色值', ok ? undefined : 'error');
        });
      });
    }

    var confirmBtn = root.querySelector('[data-confirm]');
    if (confirmBtn) {
      confirmBtn.addEventListener('click', function () {
        var s = api.state.scheme;
        if (!s) {
          ui.toast('先选一版主色，再生成暂估单。', 'error');
          return;
        }
        var r = api.actions.generateEstimate();
        if (!r.ok) { ui.toast(r.error || '生成暂估单失败。', 'error'); return; }
        api.go('quote');
      });
    }

    Array.prototype.slice.call(root.querySelectorAll('[data-go]')).forEach(function (el) {
      el.addEventListener('click', function () { api.go(el.getAttribute('data-go')); });
    });
  }

  B18.screens.design = { id: 'design', render: render };
})();

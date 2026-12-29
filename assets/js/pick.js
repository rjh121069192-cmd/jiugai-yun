(function () {
  'use strict';

  // v1.11：模拟数据的「点选预设」输入框。
  // field() 输出：<span class="pick"><input class="..."><button data-pick-btn>▾</button></span>
  // 点输入框或 ▾ 在页面顶层弹出选项（不嵌在 label 里，避免 label 默认行为干扰）：
  // 选中一条 → 写回 input.value → 派发 change（冒泡）→ 原页面已有的 change 委托（setOnsiteInfo / sendAction 等）自动保存。
  // 仍然可以手打：菜单只是候选，不强制取值。
  var B18 = window.B18 = window.B18 || {};

  var seq = 0;
  var openInput = null;   // 当前展开菜单对应的 input
  var menuEl = null;      // 顶层菜单（单个，复用）
  var docBound = false;   // document 级事件只绑一次

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function presets(name) {
    var c = B18.catalog;
    return (c && c.PRESETS && Array.isArray(c.PRESETS[name])) ? c.PRESETS[name] : [];
  }

  // o: { id?, value?, attrs?, presets?: name|string[], placeholder?, className?, maxlength?, type? }
  // attrs 原样拼到 <input> 上（例如 data-onsite-info="people"、disabled、aria-label），保持既有 id / data-* 选择器可用。
  function field(o) {
    o = o || {};
    var name = typeof o.presets === 'string' ? o.presets : '';
    var inlineList = Array.isArray(o.presets) ? JSON.stringify(o.presets) : '';
    var id = o.id || ('pick-' + (++seq));
    var val = o.value == null ? '' : String(o.value);
    var cls = 'pick-input' + (o.className ? ' ' + o.className : '');
    var type = o.type || 'text';
    return '<span class="pick" data-pick' + (name ? ' data-pick-preset="' + esc(name) + '"' : '') + (inlineList ? ' data-pick-list="' + esc(inlineList) + '"' : '') + '>' +
      '<input class="' + esc(cls) + '" id="' + esc(id) + '" type="' + esc(type) + '" autocomplete="off"' +
        (o.maxlength ? ' maxlength="' + Number(o.maxlength) + '"' : '') +
        (o.placeholder ? ' placeholder="' + esc(o.placeholder) + '"' : '') +
        ' value="' + esc(val) + '"' +
        (o.attrs ? ' ' + o.attrs : '') + '>' +
      '<button type="button" class="pick-btn" data-pick-btn tabindex="-1" aria-label="展开预设选项" title="点选预设">▾</button>' +
      '</span>';
  }

  function close() {
    if (menuEl && menuEl.parentNode) menuEl.parentNode.removeChild(menuEl);
    menuEl = null;
    if (openInput) { try { openInput.classList.remove('is-picking'); } catch (err) {} }
    openInput = null;
  }

  // v1.12：选项可以是字符串，也可以是 { value, label }（例如单价预设：value 是写进输入框的纯数字，label 是带单位的菜单文案）。
  function normalize(list) {
    var out = [];
    (Array.isArray(list) ? list : []).forEach(function (it) {
      if (it === null || it === undefined || it === '') return;
      if (typeof it === 'object') {
        if (it.value === null || it.value === undefined || it.value === '') return;
        out.push({ value: String(it.value), label: (it.label === null || it.label === undefined) ? String(it.value) : String(it.label) });
      } else {
        out.push({ value: String(it), label: String(it) });
      }
    });
    return out;
  }

  function listOf(input) {
    var wrap = input.closest ? input.closest('[data-pick]') : null;
    if (!wrap) return [];
    var inlineList = wrap.getAttribute('data-pick-list');
    if (inlineList) {
      try { var arr = JSON.parse(inlineList); return normalize(arr); } catch (err) { return []; }
    }
    return normalize(presets(wrap.getAttribute('data-pick-preset') || ''));
  }

  function placeMenu(input) {
    if (!menuEl) return;
    var r = input.getBoundingClientRect();
    var vw = window.innerWidth || document.documentElement.clientWidth || 360;
    var vh = window.innerHeight || document.documentElement.clientHeight || 640;
    var w = Math.min(Math.max(r.width, 200), vw - 16);
    var left = Math.min(Math.max(8, r.left), Math.max(8, vw - w - 8));
    menuEl.style.width = w + 'px';
    menuEl.style.left = left + 'px';
    // 放下面放得下就放下，否则翻到上面
    var below = vh - r.bottom - 16;
    if (below < 140 && r.top > below) {
      menuEl.style.maxHeight = Math.max(120, Math.min(260, r.top - 12)) + 'px';
      menuEl.style.top = 'auto';
      menuEl.style.bottom = (vh - r.top + 4) + 'px';
    } else {
      menuEl.style.bottom = 'auto';
      menuEl.style.top = (r.bottom + 4) + 'px';
      menuEl.style.maxHeight = Math.max(120, Math.min(260, below)) + 'px';
    }
  }

  function open(input) {
    var list = listOf(input);
    if (!list.length) return;
    if (input.disabled || input.readOnly) return;
    if (openInput === input) { close(); return; }
    close();
    menuEl = document.createElement('div');
    menuEl.className = 'pick-menu';
    menuEl.setAttribute('role', 'listbox');
    menuEl.setAttribute('data-pick-menu', '');
    var current = String(input.value || '').trim();
    menuEl.innerHTML = list.map(function (t) {
      return '<button type="button" role="option" class="pick-opt' + (t.value === current ? ' is-current' : '') + '" data-pick-value="' + esc(t.value) + '">' + esc(t.label) + '</button>';
    }).join('');
    document.body.appendChild(menuEl);
    openInput = input;
    input.classList.add('is-picking');
    placeMenu(input);
  }

  function choose(btn) {
    if (!openInput) return;
    var input = openInput;
    var val = btn.getAttribute('data-pick-value');
    if (val == null) return;
    close();
    input.value = val;
    // 派发 input + change（冒泡）→ 各屏已有的 change 委托（admin: sendAction / 客户系统: setOnsiteInfo 等）自动保存。
    try { input.dispatchEvent(new Event('input', { bubbles: true })); } catch (err) {}
    try { input.dispatchEvent(new Event('change', { bubbles: true })); } catch (err) {}
  }

  function ensureDocBound() {
    if (docBound) return;
    docBound = true;
    document.addEventListener('click', function (ev) {
      var t = ev.target;
      if (!t || !t.closest) return;
      var opt = t.closest('[data-pick-value]');
      if (opt) { ev.preventDefault(); choose(opt); return; }
      var btn = t.closest('[data-pick-btn]');
      if (btn) {
        ev.preventDefault();
        var wrap = btn.closest('[data-pick]');
        var input0 = wrap ? wrap.querySelector('input') : null;
        if (input0) open(input0);
        return;
      }
      var input = t.closest('input.pick-input');
      if (input) { open(input); return; }
      if (openInput) close();
    });
    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape' && openInput) close();
    });
    window.addEventListener('scroll', function () { if (openInput) close(); }, true);
    window.addEventListener('resize', function () { if (openInput) close(); });
  }

  // 绑定 = 启用 document 级委托（只绑一次）。整页 innerHTML 重绘后依然有效。
  function bind(root) {
    ensureDocBound();
    if (root) root.__b18PickBound = true;
  }

  B18.pick = { field: field, bind: bind, close: close, presets: presets };
})();

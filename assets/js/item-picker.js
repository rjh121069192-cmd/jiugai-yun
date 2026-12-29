(function () {
  'use strict';

  var B18 = window.B18;
  var overlay = null;
  var activeCat = 'walls';
  var from = 'quote';

  function esc(s) { return B18.ui.esc(s); }

  function ensure() {
    if (overlay) return overlay;
    overlay = document.createElement('div');
    overlay.id = 'item-picker';
    overlay.className = 'sheet-overlay';
    overlay.hidden = true;
    overlay.setAttribute('role', 'presentation');
    overlay.innerHTML = '<aside class="sheet-panel picker-panel" role="dialog" aria-modal="true" aria-labelledby="picker-title">' +
      '<div class="sheet-head">' +
        '<div><p class="eyebrow">项目库 · 扩展演示</p><h2 class="sheet-title" id="picker-title">添加项目</h2></div>' +
        '<button class="sheet-close" type="button" data-picker-close aria-label="关闭项目库">关闭 ×</button>' +
      '</div>' +
      '<p class="sheet-note">选中后按「待核价」加入当前清单；回到暂估单填写数量与演示单价后，才计入演示小计。扩展项目不改变官方样例的 960 / 1,080。</p>' +
      '<div class="picker-cats" id="picker-cats" role="tablist" aria-label="项目分类"></div>' +
      '<div class="picker-grid" id="picker-grid"></div>' +
      '<p class="sheet-foot">项目名称、单位与做法标签仅作演示；数量为示例，单价由填写者输入，非企业报价。</p>' +
      '</aside>';
    document.body.appendChild(overlay);

    overlay.addEventListener('click', function (e) {
      if (e.target === overlay) { close(); return; }
      var closeBtn = e.target.closest('[data-picker-close]');
      if (closeBtn) { close(); return; }
      var cat = e.target.closest('[data-picker-cat]');
      if (cat) { activeCat = cat.getAttribute('data-picker-cat'); render(); return; }
      var add = e.target.closest('[data-picker-add]');
      if (add) {
        var id = add.getAttribute('data-picker-add');
        var res = B18.actions.addLibraryItem(id, { from: from });
        if (res && res.ok) {
          var item = B18.catalog.ITEM_BY_ID[id];
          B18.ui.toast('已加入：' + (item ? item.name : '项目') + '（待核价）');
          add.textContent = '已加入 ✓';
          add.disabled = true;
        } else {
          B18.ui.toast((res && res.error) || '加入失败', 'error');
        }
      }
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && overlay && !overlay.hidden) close();
    });
    return overlay;
  }

  function render() {
    ensure();
    var cats = B18.catalog.CATEGORIES.map(function (c) {
      var active = c.id === activeCat;
      return '<button type="button" class="picker-cat' + (active ? ' is-active' : '') + '" role="tab" aria-selected="' + (active ? 'true' : 'false') + '" data-picker-cat="' + esc(c.id) + '">' + esc(c.name) + '</button>';
    }).join('');
    var cat = B18.catalog.CATEGORY_BY_ID[activeCat] || B18.catalog.CATEGORIES[0];
    var items = B18.catalog.LIBRARY.filter(function (it) { return it.categoryId === activeCat; });
    var state = B18.store.get();
    var already = {};
    (state.customItems || []).forEach(function (x) { if (x.itemId) already[x.itemId] = true; });
    var grid = items.map(function (it) {
      var added = !!already[it.id];
      return '<div class="picker-item">' +
        '<div class="picker-item-main"><h3>' + esc(it.name) + '</h3>' +
        '<p>' + esc(it.tags.slice(0, 3).join(' · ')) + '</p>' +
        '<span class="picker-unit">默认单位：' + esc(it.defaultUnit) + '</span></div>' +
        '<button type="button" class="b18-btn b18-btn-sm' + (added ? '' : ' b18-btn-primary') + '" data-picker-add="' + esc(it.id) + '"' + (added ? ' disabled' : '') + '>' + (added ? '已加入 ✓' : '＋ 加入') + '</button>' +
        '</div>';
    }).join('');
    overlay.querySelector('#picker-cats').innerHTML = cats;
    overlay.querySelector('#picker-grid').innerHTML = '<p class="picker-hint">' + esc(cat.name) + '：' + esc(cat.hint) + '（' + items.length + ' 项）</p>' + grid;
    var title = overlay.querySelector('#picker-title');
    if (title) title.textContent = from === 'onsite' ? '添加现场新增项' : '添加项目';
  }

  function open(opts) {
    var o = opts || {};
    from = o.from === 'onsite' ? 'onsite' : 'quote';
    activeCat = o.categoryId || 'walls';
    ensure();
    overlay.hidden = false;
    document.body.classList.add('has-sheet');
    render();
    var focusBtn = overlay.querySelector('[data-picker-close]');
    if (focusBtn) focusBtn.focus();
  }

  function close() {
    if (!overlay) return;
    overlay.hidden = true;
    document.body.classList.remove('has-sheet');
  }

  B18.itemPicker = { open: open, close: close };
})();

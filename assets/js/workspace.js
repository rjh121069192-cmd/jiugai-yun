(function () {
  'use strict';

  var B18 = window.B18;
  var overlay = null;
  var isOpen = false;
  var activeTab = 'templates';
  var initialized = false;
  var TYPE_LABEL = {
    template_switched: '方案', color_primary: '配色', item_added: '加项', item_updated: '改价',
    item_removed: '移除', estimate_created: '暂估', appointment_booked: '预约',
    onsite_confirmed: '核查', construction_started: '施工', official_reset: '还原'
  };

  function esc(s) { return B18.ui.esc(s); }

  function ensure() {
    if (overlay) return overlay;
    overlay = document.createElement('div');
    overlay.id = 'workspace-drawer';
    overlay.className = 'sheet-overlay';
    overlay.hidden = true;
    overlay.innerHTML = '<aside class="sheet-panel drawer-panel" role="dialog" aria-modal="true" aria-labelledby="ws-title">' +
      '<div class="sheet-head">' +
        '<div><p class="eyebrow">方案与记录</p><h2 class="sheet-title" id="ws-title">换一个方案看看</h2></div>' +
        '<button class="sheet-close" type="button" data-ws-close aria-label="关闭方案与记录">关闭 ×</button>' +
      '</div>' +
      '<div class="ws-tabs" role="tablist" aria-label="方案与记录">' +
        '<button type="button" class="ws-tab" role="tab" data-ws-tab="templates">方案模板</button>' +
        '<button type="button" class="ws-tab" role="tab" data-ws-tab="history">变更记录</button>' +
      '</div>' +
      '<div class="sheet-body" id="ws-content"></div>' +
      '</aside>';
    document.body.appendChild(overlay);

    overlay.addEventListener('click', function (e) {
      if (e.target === overlay) { close(); return; }
      if (e.target.closest('[data-ws-close]')) { close(); return; }
      var tab = e.target.closest('[data-ws-tab]');
      if (tab) { activeTab = tab.getAttribute('data-ws-tab'); render(); return; }
      var tpl = e.target.closest('[data-template]');
      if (tpl) {
        var id = tpl.getAttribute('data-template');
        var res = B18.actions.switchTemplate(id);
        if (res && res.ok) {
          var t = B18.catalog.TEMPLATE_BY_ID[id];
          B18.ui.toast('已切换方案：' + (t ? t.name : id) + (t && t.isOfficial ? '' : '（演示模板）'));
          close();
        } else {
          B18.ui.toast((res && res.error) || '切换失败', 'error');
        }
        return;
      }
      if (e.target.closest('[data-restore-official-drawer]')) {
        B18.actions.restoreOfficialSample();
        close();
        B18.go('knowledge');
        B18.ui.toast('已恢复官方样例');
        return;
      }
      if (e.target.closest('[data-ws-scope]')) {
        close();
        B18.go('scope');
      }
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && overlay && !overlay.hidden) close();
    });
    var openBtn = document.querySelector('[data-open-workspace]');
    if (openBtn) openBtn.addEventListener('click', function () { open('templates'); });
    return overlay;
  }

  function templateHtml(state) {
    var currentId = state.templateId || 'official';
    // 隐藏模板（如按改造范围生成的 'scope'）不列成卡片，走下面的「按改造范围选择」入口。
    var cards = B18.catalog.TEMPLATES.filter(function (t) { return !t.hidden; }).map(function (t) {
      var current = t.id === currentId;
      var countText = t.isOfficial ? '7 条官方模拟记录' : (t.scope.length ? t.scope.length + ' 个项目 · 示例数量' : '从项目库自由添加');
      return '<button type="button" class="tpl-card' + (current ? ' is-current' : '') + (t.isOfficial ? ' tpl-card--official' : '') + '" data-template="' + esc(t.id) + '" aria-pressed="' + (current ? 'true' : 'false') + '">' +
        '<span class="tpl-top"><span class="tpl-name">' + esc(t.name) + '</span><span class="b18-badge ' + (t.isOfficial ? 'b18-badge-ok' : 'b18-badge-pending') + '">' + esc(t.badge) + '</span></span>' +
        '<span class="tpl-desc">' + esc(t.desc) + '</span>' +
        '<span class="tpl-meta">' + esc(countText) + (t.isOfficial ? '' : ' · 单价待填') + (current ? ' · 当前方案' : '') + '</span>' +
        '</button>';
    }).join('');
      return '<p class="sheet-note">官方样例保持 7 条记录；切到扩展模板只带入“项目范围 + 示例数量”，单价为空并标记「待核价」，填写后计入合计。</p>' +
      '<div class="ws-scope-cta">' +
        '<div class="ws-scope-cta-copy"><strong>按改造范围生成清单</strong><span>整屋全改（轻改 / 标准 / 深度 × 半包 / 全包）或局部改（整间重做 / 只改一部分），数量为示例、单价待核价。</span></div>' +
        '<button type="button" class="b18-btn b18-btn-sm b18-btn-ghost" data-ws-scope>按改造范围选择 →</button>' +
      '</div>' +
      '<div class="tpl-list">' + cards + '</div>' +
      '<div class="ws-restore"><button type="button" class="b18-btn b18-btn-ghost b18-btn-sm" data-restore-official-drawer>恢复官方样例（清空扩展项）</button></div>';
  }

  function historyHtml(state) {
    var list = (state.history || []).slice().reverse();
    if (!list.length) {
      return '<div class="hist-empty"><p>还没有变更记录。</p><p class="b18-hint">从配色、模板切换或添加项目开始，关键动作会记录在这里。</p></div>';
    }
    return '<p class="sheet-note">只记录这台浏览器里的演示动作，最多保留最近 40 条；不包含任何真实客户或订单信息。</p>' +
      '<ol class="hist-list">' + list.map(function (e) {
        return '<li class="hist-item" data-history-type="' + esc(e.type) + '">' +
          '<span class="hist-type">' + esc(TYPE_LABEL[e.type] || '记录') + '</span>' +
          '<span class="hist-text">' + esc(e.text) + '</span>' +
          '<span class="hist-time">' + esc(B18.ui.when(e.at)) + '</span>' +
          '</li>';
      }).join('') + '</ol>';
  }

  function render() {
    ensure();
    var state = B18.store.get();
    var tabs = overlay.querySelectorAll('[data-ws-tab]');
    Array.prototype.forEach.call(tabs, function (b) {
      var on = b.getAttribute('data-ws-tab') === activeTab;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    var host = overlay.querySelector('#ws-content');
    host.innerHTML = activeTab === 'history' ? historyHtml(state) : templateHtml(state);
  }

  function open(tab) {
    ensure();
    activeTab = tab === 'history' ? 'history' : 'templates';
    isOpen = true;
    overlay.hidden = false;
    document.body.classList.add('has-sheet');
    render();
    var focusBtn = overlay.querySelector('[data-ws-close]');
    if (focusBtn) focusBtn.focus();
  }

  function close() {
    if (!overlay) return;
    isOpen = false;
    overlay.hidden = true;
    document.body.classList.remove('has-sheet');
  }

  function init() {
    if (initialized) return;
    initialized = true;
    ensure();
    if (B18.store && typeof B18.store.subscribe === 'function') {
      B18.store.subscribe(function () { if (isOpen) render(); });
    }
  }

  B18.workspace = { init: init, open: open, close: close };
})();

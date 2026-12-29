(function () {
  'use strict';

  var B18 = window.B18;
  var ids = B18.SCREEN_LIST.map(function (s) { return s.id; });

  function parse() {
    var raw = String(location.hash || '').replace(/^#\/?/, '').split('?')[0];
    // 旧链接 #/progress 兼容：v1.4 起「采购与进度」并入施工屏 #/build。
    if (raw === 'progress') raw = 'build';
    return ids.indexOf(raw) >= 0 ? raw : null;
  }

  function go(id) {
    if (id === 'progress') id = 'build';
    if (ids.indexOf(id) < 0) id = 'knowledge';
    var target = '#/' + id;
    if (location.hash === target) {
      if (typeof B18.__onRouteSame === 'function') B18.__onRouteSame();
      return;
    }
    location.hash = target;
  }

  function current() {
    return parse() || 'knowledge';
  }

  B18.go = go;
  B18.router = { parse: parse, current: current, ids: ids };
})();

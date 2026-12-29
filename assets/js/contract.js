(function () {
  'use strict';

  var B18 = window.B18 = window.B18 || {};

  B18.version = '1.11.0';
  B18.STORAGE_KEY = 'b18' + '.demo' + '.v1';

  // 八个屏与进度阶段的固定顺序。屏 id 同时是路由 #/<id>。
  B18.SCREEN_LIST = [
    { id: 'knowledge',   step: 'inquiry',     label: '咨询',     title: '旧改知识问答' },
    { id: 'scope',       step: 'scope',       label: '范围',     title: '改造范围' },
    { id: 'design',      step: 'design',      label: '风格配色', title: '风格与配色' },
    { id: 'quote',       step: 'estimate',    label: '暂估',     title: '暂估单' },
    { id: 'appointment', step: 'appointment', label: '预约',     title: '预约现场核查' },
    { id: 'onsite',      step: 'onsite',      label: '现场核查', title: '现场记录' },
    { id: 'contract',    step: 'contract',    label: '合同',     title: '合同签订' },
    { id: 'build',       step: 'updated',     label: '施工',     title: '施工' }
  ];

  B18.STEP_ORDER = ['inquiry', 'scope', 'design', 'estimate', 'appointment', 'onsite', 'contract', 'updated'];
  B18.STEP_LABELS = {
    inquiry: '咨询中',
    scope: '已定范围',
    design: '已出配色',
    estimate: '已出暂估单',
    appointment: '已预约',
    onsite: '已现场核查',
    contract: '已签合同',
    updated: '已进施工'
  };

  // v1.7：只有范围向导里的「局部改」（整间重做 / 只改一部分）跳过风格配色屏；整屋全改与官方样例照旧。
  B18.isPartialScope = function (state) {
    return !!(state && state.templateId === 'scope' && state.scope && state.scope.kind === 'partial');
  };

  // v1.7：当前状态下实际要走的屏列表（局部改少一屏「风格配色」）。步骤条、上一步都按它取。
  B18.screensFor = function (state) {
    if (!B18.isPartialScope(state)) return B18.SCREEN_LIST;
    return B18.SCREEN_LIST.filter(function (item) { return item.id !== 'design'; });
  };

  // 当前方案名：优先「改造范围」标签（v1.3），没有则回退到模板名。
  B18.scopeLabel = function (state) {
    if (state && state.scope && state.scope.label) return state.scope.label;
    var tpl = B18.catalog && B18.catalog.TEMPLATE_BY_ID ? B18.catalog.TEMPLATE_BY_ID[state && state.templateId ? state.templateId : 'official'] : null;
    return tpl ? tpl.name : '官方样例';
  };

  // 当前风格名：state.styleId 优先；官方模板未选风格时按「官方样例」风格显示。
  B18.styleLabel = function (state) {
    var byId = B18.catalog && B18.catalog.STYLE_BY_ID;
    if (!byId) return '';
    if (state && state.styleId && byId[state.styleId]) return byId[state.styleId].name;
    if (state && (state.templateId === 'official' || !state.templateId)) return byId.official ? byId.official.name : '官方样例';
    return '';
  };

  // 16 色来自 catalog.js（官方 2 色 + 演示 14 色），这里保留旧的 B18.SCHEMES 接口。
  var schemes = {};
  (B18.catalog ? B18.catalog.COLORS : []).forEach(function (c) {
    schemes[c.id] = { id: c.id, name: c.name, en: c.en, desc: c.desc, img: c.img, wall: c.wall, note: c.note, family: c.family, official: c.official === true };
  });
  B18.SCHEMES = schemes;

  B18.DEFAULT_STATE = {
    version: 5,
    templateId: 'official',
    step: 'inquiry',
    scheme: null,
    compareColors: ['cream', 'grey'],
    favorites: [],
    styleId: null,
    scope: null,
    consult: { answers: {}, at: 0 },
    learned: [],
    appointment: null,
    apptPrep: [],
    onsiteConfirmed: false,
    onsiteNote: '',
    onsiteInfo: { date: '', weather: '', people: '', startDate: '' },
    onsiteChecks: {},
    onsiteMeasures: [],
    onsiteIssues: [],
    onsiteSign: { owner: '', inspector: '', agreed: false, ownerAt: 0, inspectorAt: 0 },
    onsiteReport: null,
    journal: [],
    order: null,
    build: null,
    contract: null,
    customItems: [],
    officialEdits: {},
    history: [],
    updatedAt: 0
  };

  // 各屏模块把自己挂到这里：B18.screens.knowledge = { id, render(root, api) }。
  B18.screens = B18.screens || {};
})();

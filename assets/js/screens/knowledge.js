(function () {
  'use strict';

  var B18 = window.B18;

  // 12 个固定问答，分 3 组。答案只引用组委会模拟资料或本演示的扩展规则；
  // 不接大模型，不做自由输入。
  var GROUPS = [
    {
      id: 'cost',
      name: '费用与暂估',
      hint: '960 / 1,080 怎么来的，哪些项目还不能计价',
      items: [
        {
          q: '墙面涂刷 960 元怎么来的？',
          tag: '依据：组委会模拟资料',
          body: '这个客厅的净墙面是 <strong>32 平方米</strong>，基础涂刷每平方米 <strong>30 元</strong>：<br><span class="qa-formula">32 × 30 = 960 元</span><br>它只是上门核查前的<strong>官方样例暂估</strong>，不是最终报价。',
          source: '组委会模拟资料 · 墙面涂刷：32 平方米 × 30 元/平方米，净面积'
        },
        {
          q: '为什么核查后是 1,080 元？',
          tag: '依据：组委会模拟资料',
          body: '现场确认新增<strong>基层局部修补 3 平方米</strong>，每平方米 <strong>40 元</strong>，属于额外工序：<br><span class="qa-formula">3 × 40 = 120 元　·　960 + 120 = 1,080 元</span><br>价格由现场记录更新，不靠预估硬猜。',
          source: '组委会模拟资料 · 基层局部修补：3 平方米 × 40 元，额外工序'
        },
        {
          q: '窗边起皮为什么没算钱？',
          tag: '依据：组委会模拟资料',
          body: '窗边起皮的范围要上门后才看得到，现在只列为<strong>待检查项</strong>：不估价、不写 0 元，也不写成免费。',
          source: '组委会模拟资料 · 窗边起皮：范围待查看'
        },
        {
          q: '这是最终报价吗？',
          tag: '依据：组委会模拟资料',
          body: '<strong>不是。</strong>窗边起皮范围、木地板保护费、可施工日期仍待确认，核查后更新；不承诺按暂估价结算。',
          source: '组委会模拟资料 · 待检查项：窗边起皮 / 木地板 / 期望完工'
        }
      ]
    },
    {
      id: 'craft',
      name: '工艺与保护',
      hint: '木地板、工期、颜色与扩展项目怎么处理',
      items: [
        {
          q: '木地板保留要多少钱？',
          tag: '依据：组委会模拟资料',
          body: '木地板按<strong>原样保留</strong>处理，保护费用需要现场核查后确认。现在的暂估单里不包含这一项。',
          source: '组委会模拟资料 · 木地板：原样保留，保护费用待核'
        },
        {
          q: '周五前能完工吗？',
          tag: '依据：组委会模拟资料',
          body: '“周五前”只是业主的<strong>期望完工时间</strong>，目前未确认。可施工日期同样列为待检查项，现场核查后再排期。',
          source: '组委会模拟资料 · 期望完工：周五前，未确认'
        },
        {
          q: '其他颜色收费吗？',
          tag: '依据：演示规则',
          body: '选色只影响<strong>配色示意与方案记录</strong>，不改变官方样例的工程量与价格。16 色里只有米白、浅灰是官方样例；其余 14 色是<strong>演示色卡</strong>，仅作示意，不代表真实涂料色号，也不作为收费依据。',
          source: '演示规则 · 配色库：官方 2 色 + 演示 14 色；预置示意，非实拍'
        },
        {
          q: '扩展项目怎么计价？',
          tag: '依据：演示规则',
          body: '从项目库加入的扩展项，默认<strong>单价为空 = 待核价</strong>，不计入任何合计。填写数量和<strong>演示单价</strong>后，才进入「扩展项（演示填写）」小计；它<strong>不会改变</strong>官方样例的 960 / 1,080，也不是企业报价。',
          source: '演示规则 · 项目库：25 项演示目录，单价由填写者输入，非组委会数据'
        }
      ]
    },
    {
      id: 'flow',
      name: '流程与预约',
      hint: '预约、现场确认、采购与方案模板',
      items: [
        {
          q: '预约现场核查要填什么？',
          tag: '依据：演示规则',
          body: '填写<strong>上门日期、时段、地址、联系人</strong>，备注选填。演示预约只保存在本机浏览器里，不会真实上门，也不会产生订单或付款。',
          source: '演示规则 · 预约表单：日期 / 时段 / 地址 / 联系人 / 备注'
        },
        {
          q: '现场核查确认什么？',
          tag: '依据：组委会模拟资料',
          body: '官方样例确认一项现场新增：<strong>基层局部修补 3 平方米 × 40 元 = 120 元</strong>；窗边起皮整体范围、木地板保护与可施工日期仍待确认。切换到扩展模板时，不会自动加入这条官方修补。',
          source: '组委会模拟资料 · 阶段 2：基层局部修补 3 平方米 × 40 元；其余 3 项仍待核'
        },
        {
          q: '采购清单怎么来？',
          tag: '依据：演示规则',
          body: '采购清单只由<strong>已确认或已定价</strong>的报价项推导，默认状态「未采购」。规格与用量以现场核算为准；不编规格、品牌和单价。全部待核价时，清单为空并提示“暂无可推导的采购项”。',
          source: '演示规则 · 采购推导：官方样例 2 行；扩展项按 materialName 推导'
        },
        {
          q: '切换方案模板会怎样？',
          tag: '依据：演示规则',
          body: '官方样例保留组委会 7 条记录并锁定 960 / 1,080。另有 4 个扩展模板（卧室、厨房、卫生间干区、出租房整屋）和 1 个空白方案：只带入<strong>项目范围 + 示例数量</strong>，单价为空待填，页面固定提示「非组委会数据」。可随时恢复官方样例。',
          source: '演示规则 · 模板库：1 个官方样例 + 4 个扩展模板 + 1 个空白方案'
        }
      ]
    }
  ];

  // 屏内视图状态放模块级，store 变化触发整屏重渲染时不丢分组、选中题与搜索词。
  var VIEW = { group: 0, flat: 0, query: '' };

  // 咨询助手：三组固定选项，只按规则给口径提示，不做自由输入、不接大模型。
  var CONSULT_QUESTIONS = [
    { key: 'residents', title: '房子现在住人吗？', options: [ { v: 'yes', label: '有人居住' }, { v: 'no', label: '空置' }, { v: 'sometimes', label: '偶尔住' } ] },
    { key: 'floor', title: '木地板要保留吗？', options: [ { v: 'keep', label: '保留原样' }, { v: 'replace', label: '可拆改' }, { v: 'none', label: '没有木地板' } ] },
    { key: 'deadline', title: '期望什么时候完工？', options: [ { v: 'friday', label: '周五前' }, { v: 'twoweeks', label: '两周内' }, { v: 'flexible', label: '时间灵活' } ] }
  ];

  function flatten() {
    var list = [];
    GROUPS.forEach(function (g, gi) {
      g.items.forEach(function (item, ii) {
        list.push({ group: gi, indexInGroup: ii, flat: list.length, item: item, groupName: g.name });
      });
    });
    return list;
  }

  function stripHtml(html) {
    return String(html || '').replace(/<[^>]+>/g, ' ');
  }

  function matchEntry(entry, query) {
    var hay = (entry.item.q + ' ' + stripHtml(entry.item.body) + ' ' + entry.item.tag + ' ' + entry.item.source + ' ' + entry.groupName).toLowerCase();
    var terms = String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
    for (var i = 0; i < terms.length; i++) if (hay.indexOf(terms[i]) < 0) return false;
    return true;
  }

  function consultAdvice(a) {
    var lines = [];
    if (a.floor === 'keep') lines.push('木地板按原样保留：保护费用待现场核查后确认，暂估里不含这一项。');
    else if (a.floor === 'replace') lines.push('木地板可拆改：拆改与新铺装不在官方 7 条模拟记录里，需另行确认口径。');
    else if (a.floor === 'none') lines.push('没有木地板：不涉及木地板保护费，其余待核查项照常现场确认。');
    if (a.residents === 'yes') lines.push('有人居住：要预留家具与通道保护，可施工日期需现场确认。');
    else if (a.residents === 'sometimes') lines.push('偶尔居住：可施工日期与上门时段需现场确认。');
    if (a.deadline === 'friday') lines.push('“周五前”只是期望完工时间，目前未确认，现场核查后再排期。');
    else if (a.deadline === 'twoweeks') lines.push('“两周内”是期望时间，工期要在现场核查后确认。');
    else if (a.deadline === 'flexible') lines.push('时间灵活：仍要等现场核查确认可施工日期。');
    return lines;
  }

  function consultSuggestions(a) {
    var idx = [];
    if (a.floor === 'keep') idx.push(4);
    if (a.deadline === 'friday') idx.push(5);
    if (a.residents === 'yes') idx.push(9);
    if (!idx.length) idx.push(3);
    return idx;
  }

  function render(root, api) {
    var ui = api.ui;
    var esc = ui.esc;
    var state = api.state;
    var all = flatten();
    var learned = Array.isArray(state.learned) ? state.learned : [];
    var learnedSet = {};
    learned.forEach(function (n) { learnedSet[n] = true; });
    var answers = (state.consult && state.consult.answers) || {};
    var answeredCount = Object.keys(answers).length;

    var groupTabs = GROUPS.map(function (g, i) {
      var on = !VIEW.query && i === VIEW.group;
      return '<button class="qa-group' + (on ? ' is-active' : '') + '" type="button" role="tab"' +
        ' id="qa-group-' + i + '" aria-selected="' + (on ? 'true' : 'false') + '"' +
        ' aria-controls="qa-list" data-group="' + i + '" tabindex="' + (on ? '0' : '-1') + '">' +
        esc(g.name) +
      '</button>';
    }).join('');

    // ----- 咨询助手：需求采集 -----
    var consultQuestionsHtml = CONSULT_QUESTIONS.map(function (q, qi) {
      var opts = q.options.map(function (o) {
        var on = answers[q.key] === o.v;
        return '<button class="consult-chip' + (on ? ' is-on' : '') + '" type="button" data-consult="' + esc(q.key) + '" data-value="' + esc(o.v) + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + esc(o.label) + '</button>';
      }).join('');
      return '<fieldset class="consult-q">' +
        '<legend><span class="consult-q-num">Q' + (qi + 1) + '</span>' + esc(q.title) + '</legend>' +
        '<div class="consult-opts">' + opts + '</div>' +
      '</fieldset>';
    }).join('');

    var advice = consultAdvice(answers);
    var suggestions = consultSuggestions(answers);
    var suggestionBtns = suggestions.map(function (flat) {
      var e = all[flat];
      return e ? '<button class="consult-link" type="button" data-consult-q="' + flat + '">' + esc(e.item.q) + ' →</button>' : '';
    }).join('');
    var consultResultHtml;
    if (answeredCount) {
      consultResultHtml =
        '<div class="consult-summary">' +
          '<div class="consult-summary-top">' +
            '<p class="consult-summary-title">需求摘要</p>' +
            '<span class="b18-badge b18-badge-pending">演示规则 · 固定口径</span>' +
          '</div>' +
          '<ul class="consult-advice">' + advice.map(function (line) { return '<li>' + esc(line) + '</li>'; }).join('') + '</ul>' +
          '<p class="consult-base"><strong>官方样例起点：</strong>净墙面 32 平方米 × 30 元 = 960 元；窗边起皮、木地板保护、可施工日期 3 项待核查，不写 0 元。</p>' +
          '<p class="consult-next">建议先看：' + suggestionBtns + '</p>' +
          '<div class="b18-actions consult-actions">' +
            '<a class="b18-btn b18-btn-primary b18-btn-sm" href="#/scope">用这份摘要去定范围 →</a>' +
            '<button class="b18-btn b18-btn-sm b18-btn-ghost" type="button" data-consult-reset>清空回答</button>' +
          '</div>' +
        '</div>';
    } else {
      consultResultHtml = '<p class="consult-empty">回答上面任意问题后，这里会按固定规则给出对应的口径提示，并推荐先看的知识问答。</p>';
    }

    root.innerHTML =
      '<div class="b18-page know-page">' +

        '<section class="know-hero" aria-labelledby="know-title">' +
          '<div class="know-hero-copy">' +
            '<p class="eyebrow">B18 · 旧房免拆翻新在线服务</p>' +
            '<h1 class="know-title" id="know-title">先看效果，<br><em>再谈价格。</em></h1>' +
            '<p class="know-lede">从一间保留木地板的客厅开始：选一版配色，拿到暂估单与待检查项；上门核查后，再让现场记录更新价格、采购与进度。</p>' +
            '<div class="b18-actions know-cta">' +
              '<a class="b18-btn b18-btn-primary" href="#/scope">先选改造范围 <span aria-hidden="true">→</span></a>' +
              '<button class="b18-btn b18-btn-ghost" type="button" data-go="quote">直接看暂估单</button>' +
              '<button class="b18-btn b18-btn-ghost" type="button" data-open-templates>看看方案模板</button>' +
            '</div>' +
            '<ul class="know-promises" aria-label="报价口径">' +
              '<li>未检查的项目不写 0 元</li>' +
              '<li>暂估不等于最终价</li>' +
              '<li>官方样例与扩展演示分开</li>' +
            '</ul>' +
          '</div>' +

          '<aside class="know-case b18-card b18-card--brand" aria-label="本案例摘要">' +
            '<div class="case-top">' +
              '<span class="case-tag">本案例 · 官方样例</span>' +
              '<span class="case-window" aria-hidden="true"><i></i><i></i><i></i></span>' +
            '</div>' +
            '<h2 class="case-title">保留木地板的客厅</h2>' +
            '<dl class="case-list">' +
              '<div><dt>净墙面</dt><dd>32 平方米</dd></div>' +
              '<div><dt>官方配色</dt><dd>2 种 · 米白 / 浅灰</dd></div>' +
              '<div><dt>窗边起皮</dt><dd>范围待查看</dd></div>' +
              '<div><dt>木地板</dt><dd>原样保留</dd></div>' +
              '<div><dt>期望完工</dt><dd>周五前 · 未确认</dd></div>' +
            '</dl>' +
            '<div class="case-price">' +
              '<div><span>核查前暂估</span><small>不含 3 项待核查费用</small></div>' +
              '<strong class="b18-num">¥960</strong>' +
            '</div>' +
            '<p class="case-source">墙面涂刷 30 元/平方米 · 案例记录</p>' +
            '<p class="case-extra">16 色配色库 · 25 项项目库 · 6 个方案模板 · 12 题问答</p>' +
          '</aside>' +
        '</section>' +

        '<section class="know-consult b18-card" aria-labelledby="consult-title">' +
          '<div class="consult-head">' +
            '<div>' +
              '<p class="eyebrow">咨询助手 · 需求采集</p>' +
              '<h2 class="consult-title" id="consult-title">三句话说清你家的情况</h2>' +
              '<p class="b18-hint">按固定规则给出提示，不接大模型、不做自由输入；回答只保存在本机浏览器。</p>' +
            '</div>' +
            '<span class="b18-badge b18-badge-info" id="consult-count">已答 ' + answeredCount + ' / 3</span>' +
          '</div>' +
          '<div class="consult-questions">' + consultQuestionsHtml + '</div>' +
          '<div class="consult-result" id="consult-result">' + consultResultHtml + '</div>' +
        '</section>' +

        '<section class="know-qa b18-card" aria-labelledby="qa-title">' +
          '<div class="qa-head">' +
            '<div>' +
              '<p class="eyebrow">旧改知识问答</p>' +
              '<h2 class="qa-title" id="qa-title">先把钱花在哪，问清楚。</h2>' +
              '<p class="b18-hint">12 个固定问题，分三组；答案只引用模拟资料或演示规则，点选查看口径。</p>' +
            '</div>' +
            '<span class="b18-badge b18-badge-info" id="qa-learned">已读 ' + learned.length + ' / 12</span>' +
          '</div>' +
          '<div class="qa-search-row">' +
            '<label class="qa-search" for="qa-search">' +
              '<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12.4 12.4 17 17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>' +
              '<input id="qa-search" type="search" autocomplete="off" placeholder="搜索 12 个问题：1,080 / 木地板 / 预约 / 待核价" aria-label="搜索知识问答" value="' + esc(VIEW.query) + '">' +
              '<button class="qa-search-clear" type="button" data-qa-clear' + (VIEW.query ? '' : ' hidden') + '>清除</button>' +
            '</label>' +
            '<div class="qa-hotkeys" aria-label="常用搜索词">' +
              '<span class="qa-hotkeys-label">试试</span>' +
              '<button type="button" data-qa-hot="1,080">1,080</button>' +
              '<button type="button" data-qa-hot="木地板">木地板</button>' +
              '<button type="button" data-qa-hot="预约">预约</button>' +
              '<button type="button" data-qa-hot="待核价">待核价</button>' +
            '</div>' +
          '</div>' +
          '<p class="qa-search-status" id="qa-search-status" role="status"></p>' +
          '<div class="qa-groups" role="tablist" aria-label="知识问答分组">' + groupTabs + '</div>' +
          '<div class="qa-layout">' +
            '<div class="qa-list" id="qa-list" role="tablist" aria-label="旧改知识问题" aria-orientation="vertical"></div>' +
            '<div class="qa-answer" id="qa-answer" role="tabpanel" tabindex="0" aria-live="polite">' +
              '<div class="qa-answer-top">' +
                '<span class="qa-answer-kicker" id="qa-kicker"></span>' +
                '<span class="qa-answer-tag" id="qa-answer-tag"></span>' +
              '</div>' +
              '<h3 class="qa-answer-title" id="qa-answer-title"></h3>' +
              '<div class="qa-answer-body" id="qa-answer-body"></div>' +
              '<p class="qa-answer-source" id="qa-answer-source"></p>' +
            '</div>' +
          '</div>' +
        '</section>' +

        '<section class="know-flow" aria-labelledby="flow-title">' +
          '<div class="flow-head">' +
            '<p class="eyebrow">从这里往后</p>' +
            '<h2 class="b18-section-title" id="flow-title">一条 5 分钟能走完的链路</h2>' +
          '</div>' +
          '<ol class="flow-list">' +
            '<li><span class="flow-num">01</span><div><strong>改造范围</strong><small>整屋全改 / 局部改 · 整间重做 / 只改一部分</small></div></li>' +
            '<li><span class="flow-num">02</span><div><strong>风格与配色</strong><small>先选风格，再看 3–5 色 · 可展开 16 色</small></div></li>' +
            '<li><span class="flow-num">03</span><div><strong>暂估与待查</strong><small>32㎡ × 30 元 = ¥960</small></div></li>' +
            '<li><span class="flow-num">04</span><div><strong>预约现场核查</strong><small>待检查项不写 0 元</small></div></li>' +
            '<li><span class="flow-num">05</span><div><strong>现场记录更新</strong><small>新增 3㎡ × 40 元 → ¥1,080</small></div></li>' +
          '</ol>' +
        '</section>' +

      '</div>';

    // ---------- 咨询助手绑定 ----------
    Array.prototype.forEach.call(root.querySelectorAll('[data-consult]'), function (btn) {
      btn.addEventListener('click', function () {
        var key = btn.getAttribute('data-consult');
        var val = btn.getAttribute('data-value');
        var cur = (api.state.consult && api.state.consult.answers) || {};
        var patch = {};
        patch[key] = cur[key] === val ? null : val;
        api.actions.saveConsult(patch);
      });
    });
    var consultReset = root.querySelector('[data-consult-reset]');
    if (consultReset) {
      consultReset.addEventListener('click', function () {
        api.actions.saveConsult({ residents: null, floor: null, deadline: null });
        ui.toast('已清空咨询回答');
      });
    }
    Array.prototype.forEach.call(root.querySelectorAll('[data-consult-q]'), function (btn) {
      btn.addEventListener('click', function () {
        var flat = Number(btn.getAttribute('data-consult-q'));
        var entry = all[flat];
        if (!entry) return;
        VIEW.query = '';
        VIEW.group = entry.group;
        VIEW.flat = flat;
        render(root, api);
        var qa = root.querySelector('.know-qa');
        if (qa && qa.scrollIntoView) qa.scrollIntoView({ block: 'start' });
        api.actions.markLearned(flat);
      });
    });

    // ---------- 问答：分组 / 搜索 / 已读 ----------
    var groupButtons = Array.prototype.slice.call(root.querySelectorAll('.qa-group'));
    var listEl = root.querySelector('#qa-list');
    var answer = root.querySelector('#qa-answer');
    var kicker = root.querySelector('#qa-kicker');
    var tagEl = root.querySelector('#qa-answer-tag');
    var titleEl = root.querySelector('#qa-answer-title');
    var bodyEl = root.querySelector('#qa-answer-body');
    var sourceEl = root.querySelector('#qa-answer-source');
    var searchInput = root.querySelector('#qa-search');
    var searchStatus = root.querySelector('#qa-search-status');
    var clearBtn = root.querySelector('[data-qa-clear]');

    function entriesInGroup(group) {
      return all.filter(function (x) { return x.group === group; });
    }

    function visibleEntries() {
      var q = String(VIEW.query || '').trim().toLowerCase();
      if (!q) return entriesInGroup(VIEW.group);
      return all.filter(function (entry) { return matchEntry(entry, q); });
    }

    function showAnswer(flatIndex) {
      var entry = all[flatIndex];
      if (!entry) return;
      VIEW.flat = flatIndex;
      var item = entry.item;
      kicker.textContent = '第 ' + (entry.group + 1) + ' 组 · 问题 ' + String(flatIndex + 1).padStart(2, '0') + ' / ' + String(all.length).padStart(2, '0') + (learnedSet[flatIndex] ? ' · 已读' : '');
      tagEl.textContent = item.tag;
      tagEl.classList.toggle('is-demo', /演示规则/.test(item.tag));
      titleEl.textContent = item.q;
      bodyEl.innerHTML = item.body;
      sourceEl.textContent = item.source;
      answer.setAttribute('aria-labelledby', 'qa-tab-' + flatIndex);
      Array.prototype.forEach.call(listEl.querySelectorAll('.qa-q'), function (btn) {
        var active = btn.getAttribute('data-q') === String(flatIndex);
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-selected', active ? 'true' : 'false');
        btn.setAttribute('tabindex', active ? '0' : '-1');
      });
    }

    function entryButtonHtml(entry) {
      var item = entry.item;
      var active = entry.flat === VIEW.flat;
      return '<button class="qa-q' + (active ? ' is-active' : '') + (learnedSet[entry.flat] ? ' is-read' : '') + '" type="button" role="tab"' +
        ' id="qa-tab-' + entry.flat + '" aria-selected="' + (active ? 'true' : 'false') + '"' +
        ' aria-controls="qa-answer" tabindex="' + (active ? '0' : '-1') + '" data-q="' + entry.flat + '" data-group-index="' + entry.indexInGroup + '">' +
        '<span class="qa-q-num">' + String(entry.flat + 1).padStart(2, '0') + '</span>' +
        '<span class="qa-q-text">' + esc(item.q) + '</span>' +
        (learnedSet[entry.flat] ? '<span class="qa-q-read">已读</span>' : '<span class="qa-q-group">' + esc(entry.groupName) + '</span>') +
        '<span class="qa-q-arrow" aria-hidden="true">→</span>' +
        '</button>';
    }

    function paint(shouldFocus) {
      var q = String(VIEW.query || '').trim();
      var entries = visibleEntries();
      groupButtons.forEach(function (b, i) {
        var on = !q && i === VIEW.group;
        b.classList.toggle('is-active', on);
        b.setAttribute('aria-selected', on ? 'true' : 'false');
        b.setAttribute('tabindex', on ? '0' : '-1');
      });
      if (searchStatus) searchStatus.textContent = q ? ('搜索「' + q + '」：找到 ' + entries.length + ' 个问题' + (q ? '（跨 3 个分组）' : '')) : '';
      listEl.classList.toggle('is-search', !!q);
      if (!entries.length) {
        listEl.innerHTML = '<div class="qa-empty">' +
          '<strong>没有找到相关的问题</strong>' +
          '<p>只支持这 12 个固定问答的关键词匹配。换一个词试试：</p>' +
          '<div class="qa-empty-keys">' +
            '<button type="button" data-qa-hot="1,080">1,080</button>' +
            '<button type="button" data-qa-hot="木地板">木地板</button>' +
            '<button type="button" data-qa-hot="预约">预约</button>' +
            '<button type="button" data-qa-hot="配色">配色</button>' +
          '</div>' +
        '</div>';
        return;
      }
      if (!entries.some(function (e) { return e.flat === VIEW.flat; })) VIEW.flat = entries[0].flat;
      listEl.innerHTML = entries.map(entryButtonHtml).join('');
      showAnswer(VIEW.flat);
      if (shouldFocus) {
        var activeBtn = listEl.querySelector('.qa-q.is-active');
        if (activeBtn) activeBtn.focus();
      }
    }

    function applyQuery(value) {
      VIEW.query = String(value || '');
      if (searchInput) searchInput.value = VIEW.query;
      if (clearBtn) clearBtn.hidden = !VIEW.query;
      VIEW.flat = -1;
      paint(false);
    }

    if (searchInput) {
      searchInput.addEventListener('input', function () { applyQuery(searchInput.value); });
      searchInput.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') { applyQuery(''); return; }
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          var first = listEl.querySelector('.qa-q');
          if (first) first.focus();
        }
      });
    }
    if (clearBtn) {
      clearBtn.addEventListener('click', function () {
        applyQuery('');
        if (searchInput) searchInput.focus();
      });
    }
    root.addEventListener('click', function (e) {
      var hot = e.target.closest ? e.target.closest('[data-qa-hot]') : null;
      if (!hot) return;
      applyQuery(hot.getAttribute('data-qa-hot'));
      if (searchInput) searchInput.focus();
    });

    groupButtons.forEach(function (btn, i) {
      btn.addEventListener('click', function () {
        VIEW.query = '';
        if (searchInput) searchInput.value = '';
        if (clearBtn) clearBtn.hidden = true;
        VIEW.group = i;
        VIEW.flat = entriesInGroup(i)[0].flat;
        paint(false);
      });
    });

    listEl.addEventListener('click', function (e) {
      var btn = e.target.closest ? e.target.closest('.qa-q') : null;
      if (!btn) return;
      var idx = Number(btn.getAttribute('data-q'));
      VIEW.flat = idx;
      showAnswer(idx);
      Array.prototype.forEach.call(listEl.querySelectorAll('.qa-q'), function (b) {
        var active = b === btn;
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-selected', active ? 'true' : 'false');
        b.setAttribute('tabindex', active ? '0' : '-1');
      });
      api.actions.markLearned(idx);
    });

    listEl.addEventListener('keydown', function (e) {
      var entries = visibleEntries();
      var pos = -1;
      entries.forEach(function (x, i) { if (x.flat === VIEW.flat) pos = i; });
      var next = null;
      if (e.key === 'ArrowDown' || e.key === 'ArrowRight') next = pos + 1;
      else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') next = pos - 1;
      else if (e.key === 'Home') next = 0;
      else if (e.key === 'End') next = entries.length - 1;
      if (next === null) return;
      e.preventDefault();
      if (!entries.length) return;
      next = (next + entries.length) % entries.length;
      VIEW.flat = entries[next].flat;
      paint(true);
      api.actions.markLearned(VIEW.flat);
    });

    var groupWrap = root.querySelector('.qa-groups');
    groupWrap.addEventListener('keydown', function (e) {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      e.preventDefault();
      VIEW.query = '';
      if (searchInput) searchInput.value = '';
      if (clearBtn) clearBtn.hidden = true;
      var next = VIEW.group + ((e.key === 'ArrowRight' || e.key === 'ArrowDown') ? 1 : -1);
      next = (next + GROUPS.length) % GROUPS.length;
      VIEW.group = next;
      VIEW.flat = entriesInGroup(next)[0].flat;
      paint(false);
      groupButtons[next].focus();
    });

    paint(false);

    Array.prototype.slice.call(root.querySelectorAll('[data-go]')).forEach(function (btn) {
      btn.addEventListener('click', function () { api.go(btn.getAttribute('data-go')); });
    });

    var templateBtn = root.querySelector('[data-open-templates]');
    if (templateBtn) {
      templateBtn.addEventListener('click', function () {
        if (B18.workspace && typeof B18.workspace.open === 'function') B18.workspace.open('templates');
      });
    }
  }

  B18.screens.knowledge = { id: 'knowledge', render: render };
})();

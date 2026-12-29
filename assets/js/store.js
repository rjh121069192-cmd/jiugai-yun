(function () {
  'use strict';

  var B18 = window.B18;
  var OFFICIAL_IDS = ['paint', 'edge', 'floor', 'date', 'repair'];
  var listeners = [];
  // 先声明、等下面的常量（CONSULT_OPTIONS 等）初始化完再读存储，避免 read() 用到尚未赋值的 var。
  var current;
  // v1.5 回退栈：最多 20 步，单独存一个 localStorage 键；reset() 清空。
  var UNDO_MAX = 20;
  var UNDO_TTL = 8000;
  var UNDO_KEY = B18.STORAGE_KEY + '.undo';
  var undoStack = [];

  function clone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function has(obj, key) {
    return Object.prototype.hasOwnProperty.call(obj, key);
  }

  function stepRank(step) {
    var i = B18.STEP_ORDER.indexOf(step);
    return i < 0 ? -1 : i;
  }

  function text(v, max) {
    return String(v == null ? '' : v).trim().slice(0, max);
  }

  function cleanAppointment(a) {
    if (!a || typeof a !== 'object') return null;
    var out = {
      date: text(a.date, 20),
      slot: text(a.slot, 40),
      address: text(a.address, 160),
      contact: text(a.contact, 60),
      note: text(a.note, 300),
      phone: text(a.phone, 20),
      houseType: text(a.houseType, 20),
      area: cleanNumber(a.area, false),
      residents: text(a.residents, 12),
      keepFloor: a.keepFloor === true,
      deadline: text(a.deadline, 16),
      code: text(a.code, 24),
      createdAt: Number(a.createdAt) || 0,
      status: a.status === 'confirmed' ? 'confirmed' : 'pending',
      confirmedAt: Number(a.confirmedAt) || 0,
      confirmedBy: text(a.confirmedBy, 30),
      // v1.8：上门人员安排（旧数据缺省为空 = 待安排）
      assignee: text(a.assignee, 30),
      assigneeRole: a.assigneeRole === 'manager' || a.assigneeRole === 'sales' ? a.assigneeRole : '',
      assignedAt: Number(a.assignedAt) || 0,
      assignedBy: text(a.assignedBy, 30)
    };
    return out.date || out.slot || out.address || out.contact ? out : null;
  }

  // 咨询需求采集只认三组固定选项，避免把自由文本或未知值写进状态。
  var CONSULT_OPTIONS = {
    residents: ['yes', 'no', 'sometimes'],
    floor: ['keep', 'replace', 'none'],
    deadline: ['friday', 'twoweeks', 'flexible']
  };
  var APPT_PREP_IDS = ['floor', 'passage', 'belongings', 'window', 'contact'];
  var LEARNED_MAX = 12;

  function cleanConsult(c) {
    var out = { answers: {}, at: 0 };
    if (!c || typeof c !== 'object') return out;
    var a = c.answers && typeof c.answers === 'object' ? c.answers : {};
    Object.keys(CONSULT_OPTIONS).forEach(function (k) {
      if (typeof a[k] === 'string' && CONSULT_OPTIONS[k].indexOf(a[k]) >= 0) out.answers[k] = a[k];
    });
    out.at = Number(c.at) || 0;
    return out;
  }

  function cleanLearned(list) {
    if (!Array.isArray(list)) return [];
    var out = [];
    list.forEach(function (n) {
      var i = Number(n);
      if (i >= 0 && i < LEARNED_MAX && Math.floor(i) === i && out.indexOf(i) < 0) out.push(i);
    });
    return out.sort(function (a, b) { return a - b; });
  }

  function cleanFavorites(list) {
    if (!Array.isArray(list)) return [];
    var out = [];
    list.forEach(function (id) {
      if (typeof id === 'string' && has(B18.SCHEMES, id) && out.indexOf(id) < 0) out.push(id);
    });
    return out.slice(0, 16);
  }

  // ---------- v1.3：风格与改造范围（白名单） ----------
  function cleanStyleId(id) {
    var byId = B18.catalog && B18.catalog.STYLE_BY_ID;
    return typeof id === 'string' && byId && has(byId, id) ? id : null;
  }

  function scopeRefs(list) {
    var byId = B18.catalog && B18.catalog.REF_RANGE_BY_ID;
    var out = [];
    (Array.isArray(list) ? list : []).forEach(function (id) {
      if (typeof id === 'string' && byId && has(byId, id) && out.indexOf(id) < 0) out.push(id);
    });
    return out;
  }

  // 只认 catalog.SCOPES 里存在的枚举；label 由当前选择重新拼，不信任外部字符串。
  function cleanScope(sc) {
    if (!sc || typeof sc !== 'object' || !B18.catalog || !B18.catalog.SCOPES) return null;
    var cat = B18.catalog.SCOPES;
    var at = Number(sc.at) || 0;
    if (sc.kind === 'whole') {
      var lv = null, pk = null;
      cat.whole.levels.forEach(function (l) { if (l.id === sc.level) lv = l; });
      cat.whole.packs.forEach(function (p) { if (p.id === sc.pack) pk = p; });
      if (!lv || !pk) return null;
      return { kind: 'whole', level: lv.id, pack: pk.id, label: '整屋全改 · ' + lv.name + ' · ' + pk.name, pricing: 'area', refs: scopeRefs(lv.refs), at: at };
    }
    if (sc.kind === 'partial') {
      var room = null;
      cat.partial.rooms.forEach(function (r) { if (r.id === sc.room) room = r; });
      if (!room) return null;
      if (sc.extent === 'redo') {
        var pricing = (room.id === 'kitchen' || room.id === 'bath') ? 'room' : 'item';
        return { kind: 'partial', room: room.id, extent: 'redo', parts: [], label: '局部改 · ' + room.name + ' · 整间重做', pricing: pricing, refs: scopeRefs(room.redo.refs), at: at };
      }
      if (sc.extent === 'part') {
        var picked = [];
        (Array.isArray(sc.parts) ? sc.parts : []).forEach(function (id) {
          if (picked.length >= 12 || picked.indexOf(id) >= 0) return;
          var hit = false;
          room.parts.forEach(function (p) { if (p.id === id) hit = true; });
          if (hit) picked.push(id);
        });
        if (!picked.length) return null;
        var labels = [];
        picked.forEach(function (id) {
          room.parts.forEach(function (p) { if (p.id === id) labels.push(p.label); });
        });
        var short = labels.slice(0, 2).join('、') + (labels.length > 2 ? ' 等 ' + labels.length + ' 项' : '');
        return { kind: 'partial', room: room.id, extent: 'part', parts: picked, label: '局部改 · ' + room.name + ' · 只改一部分（' + short + '）', pricing: 'item', refs: [], at: at };
      }
      return null;
    }
    return null;
  }

  function cleanApptPrep(list) {
    if (!Array.isArray(list)) return [];
    var out = [];
    list.forEach(function (id) {
      if (typeof id === 'string' && APPT_PREP_IDS.indexOf(id) >= 0 && out.indexOf(id) < 0) out.push(id);
    });
    return out;
  }

  // v1.4 订单：下单时冻结报价版本（只留单号 / 时间 / 下单金额）。
  function cleanOrder(o) {
    if (!o || typeof o !== 'object') return null;
    var code = text(o.code, 24);
    if (!/^DD-\d{8}-\d{4}$/.test(code)) return null;
    var total = Number(o.total);
    if (!isFinite(total) || total < 0) total = 0;
    return { code: code, at: Number(o.at) || 0, total: Math.round(total * 100) / 100 };
  }

  var BUILD_NODE_STATUS = ['todo', 'doing', 'done'];
  var PURCHASE_STATUS = ['todo', 'ordered', 'arrived', 'accepted'];
  var REPORT_WEATHER_IDS = ['sunny', 'cloudy', 'rain', 'snow', 'other'];
  var ONSITE_CHECK_STATUS = ['', 'ok', 'fix', 'na'];
  var ONSITE_WEATHER_IDS = ['', 'sunny', 'cloudy', 'rain', 'snow', 'other'];
  var ISSUE_LEVELS = ['normal', 'important', 'urgent'];

  // v1.4 / v1.5 施工单：nodes 只认 catalog.BUILD_NODES 里的节点 id（名称与默认工期由目录重算），
  // purchase 只认白名单字段与枚举状态；计划 / 进度填报 / 日报 / 材料消耗 / 单价 / 验收都做白名单清洗。
  // v1.6：合同（合同编号 / 双方 / 金额大写 / 工期 / 付款节点 / 已定价行快照 / 双方签署）。
  function cleanContract(c) {
    if (!c || typeof c !== 'object') return null;
    var code = text(c.code, 24);
    if (!code) return null;
    var signA = null;
    var signB = null;
    if (c.signA && typeof c.signA === 'object' && text(c.signA.name, 30)) signA = { name: text(c.signA.name, 30), at: Number(c.signA.at) || 0 };
    if (c.signB && typeof c.signB === 'object' && text(c.signB.name, 30)) signB = { name: text(c.signB.name, 30), at: Number(c.signB.at) || 0 };
    var signed = !!(signA && signB);
    var payPlan = [];
    (Array.isArray(c.payPlan) ? c.payPlan : []).forEach(function (p) {
      if (!p || typeof p !== 'object' || payPlan.length >= 6) return;
      var name = text(p.name, 20);
      var pct = Number(p.pct);
      if (!name || !isFinite(pct) || pct < 0 || pct > 100) return;
      payPlan.push({ name: name, pct: Math.round(pct * 100) / 100, amount: Math.round((Number(p.amount) || 0) * 100) / 100 });
    });
    var rows = [];
    (Array.isArray(c.rows) ? c.rows : []).forEach(function (r) {
      if (!r || typeof r !== 'object' || rows.length >= 60) return;
      var name = text(r.name, 60);
      if (!name) return;
      var qty = Number(r.qty);
      rows.push({
        name: name, qty: isFinite(qty) ? Math.round(qty * 100) / 100 : 0, unit: text(r.unit, 12),
        price: Math.round((Number(r.price) || 0) * 100) / 100, amount: Math.round((Number(r.amount) || 0) * 100) / 100
      });
    });
    // v1.11：合同条款（1–8 条）与补充说明可修改；旧合同没有 terms 时由渲染端回落到默认 5 条。
    var terms = [];
    (Array.isArray(c.terms) ? c.terms : []).forEach(function (t) {
      if (terms.length >= 8) return;
      var one = text(t, 200);
      if (one) terms.push(one);
    });
    return {
      code: code, at: Number(c.at) || 0,
      partyA: text(c.partyA, 30), partyB: text(c.partyB, 60), address: text(c.address, 160),
      contentLabel: text(c.contentLabel, 80),
      amount: Math.round((Number(c.amount) || 0) * 100) / 100, amountUpper: text(c.amountUpper, 60),
      days: Math.max(0, Math.round(Number(c.days) || 0)),
      startDate: dateOrEmpty(c.startDate), endDate: dateOrEmpty(c.endDate),
      payPlan: payPlan, rows: rows, pendingCount: Math.max(0, Math.round(Number(c.pendingCount) || 0)),
      terms: terms, note: text(c.note, 200),
      signA: signA, signB: signB, status: signed ? 'signed' : 'draft', signedAt: signed ? (Number(c.signedAt) || 0) : 0
    };
  }

  function cleanBuild(b) {
    if (!b || typeof b !== 'object') return null;
    var code = text(b.code, 24);
    if (!code) return null;
    var nodes = [];
    var seenNode = {};
    (Array.isArray(b.nodes) ? b.nodes : []).forEach(function (n) {
      if (!n || typeof n !== 'object') return;
      var id = text(n.id, 20);
      if (id === 'redo') id = 'demolish'; // v1.5 旧节点 id → v1.6 标准工序「主体拆改」
      var meta = B18.catalog && B18.catalog.BUILD_NODES ? B18.catalog.BUILD_NODES[id] : null;
      if (!meta || seenNode[id]) return;
      seenNode[id] = true;
      var status = BUILD_NODE_STATUS.indexOf(n.status) >= 0 ? n.status : 'todo';
      var doneItems = [];
      if (Array.isArray(n.doneItems)) {
        var validItem = {};
        (meta.items || []).forEach(function (it) { validItem[it.id] = true; });
        n.doneItems.forEach(function (x) {
          if (typeof x === 'string' && validItem[x] && doneItems.indexOf(x) < 0 && doneItems.length < 20) doneItems.push(x);
        });
      }
      nodes.push({
        id: id,
        name: meta.name,
        status: status,
        startedAt: Number(n.startedAt) || 0,
        doneAt: Number(n.doneAt) || 0,
        planStart: dateOrEmpty(n.planStart),
        planEnd: dateOrEmpty(n.planEnd),
        progress: status === 'done' ? 100 : (status === 'doing' ? Math.max(0, Math.min(99, Math.round(Number(n.progress) || 0))) : 0),
        doneItems: doneItems,
        // v1.11：节点备注 + 客户验收（acceptAt>0 = 客户已验收；rejectNote = 客户退回原因）
        note: text(n.note, 200),
        acceptAt: Number(n.acceptAt) || 0,
        acceptBy: text(n.acceptBy, 30),
        acceptNote: text(n.acceptNote, 120),
        rejectNote: text(n.rejectNote, 120)
      });
    });
    if (!nodes.length) return null;
    // 先归一化完工时间：finishedAt 是非法字符串时按「未完工」处理，否则会跳过补齐却把完工时间清零。
    var doneAt = Number(b.finishedAt) || 0;
    // v4 → v5：未完工的旧施工单补齐 12 道标准工序（新增工序 todo，计划日期在下面按顺序补）；已完工的保持原节点不变。
    if (!doneAt) {
      B18.catalog.BUILD_NODE_ORDER.forEach(function (id) {
        if (seenNode[id]) return;
        var meta = B18.catalog.BUILD_NODES[id];
        if (!meta) return;
        seenNode[id] = true;
        nodes.push({ id: id, name: meta.name, status: 'todo', startedAt: 0, doneAt: 0, planStart: '', planEnd: '', progress: 0, doneItems: [], note: '', acceptAt: 0, acceptBy: '', acceptNote: '', rejectNote: '' });
      });
    }
    var orderIdx = {};
    B18.catalog.BUILD_NODE_ORDER.forEach(function (id, i) { orderIdx[id] = i; });
    nodes.sort(function (x, y) {
      var ix = orderIdx[x.id] == null ? 99 : orderIdx[x.id];
      var iy = orderIdx[y.id] == null ? 99 : orderIdx[y.id];
      return ix - iy;
    });

    // v3 → v4：旧施工单没有计划日期时，按施工单生成日 + catalog 工期补默认计划；缺失的从上一个节点结束日顺延。
    var cursor = B18.quote.build.ymd(Number(b.at) || Date.now());
    nodes.forEach(function (n) {
      var ps = n.planStart, pe = n.planEnd;
      if (!ps || !pe || B18.quote.build.dayOf(pe) < B18.quote.build.dayOf(ps)) {
        var days = Math.max(1, Number((B18.catalog.BUILD_NODES[n.id] || {}).days) || 1);
        ps = cursor;
        pe = B18.quote.build.addDays(cursor, days - 1);
      }
      n.planStart = ps;
      n.planEnd = pe;
      cursor = B18.quote.build.addDays(pe, 1);
    });

    var purchase = [];
    var seenP = {};
    (Array.isArray(b.purchase) ? b.purchase : []).forEach(function (p) {
      if (!p || typeof p !== 'object') return;
      var id = text(p.id, 80);
      if (!id || seenP[id]) return;
      var qty = Number(p.qty);
      if (!isFinite(qty) || qty <= 0) return;
      var nodeId = text(p.nodeId, 20);
      if (!B18.catalog.BUILD_NODES[nodeId]) return;
      var arrivedQty = p.arrivedQty == null || p.arrivedQty === '' ? null : Number(p.arrivedQty);
      if (arrivedQty !== null && (!isFinite(arrivedQty) || arrivedQty <= 0)) arrivedQty = null;
      seenP[id] = true;
      purchase.push({
        id: id,
        rowId: text(p.rowId, 60),
        material: text(p.material, 60),
        qty: Math.round(qty * 100) / 100,
        unit: text(p.unit, 12),
        nodeId: nodeId,
        source: text(p.source, 60),
        status: PURCHASE_STATUS.indexOf(p.status) >= 0 ? p.status : 'todo',
        orderedAt: Number(p.orderedAt) || 0,
        arrivedAt: Number(p.arrivedAt) || 0,
        acceptedAt: Number(p.acceptedAt) || 0,
        arrivedQty: arrivedQty === null ? null : Math.round(arrivedQty * 100) / 100
      });
    });
    purchase = purchase.slice(0, 60);

    var nodeIds = {}, purchaseIds = {};
    nodes.forEach(function (n) { nodeIds[n.id] = true; });
    purchase.forEach(function (p) { purchaseIds[p.id] = true; });

    var progressEntries = [];
    (Array.isArray(b.progressEntries) ? b.progressEntries : []).forEach(function (e) {
      if (!e || typeof e !== 'object' || progressEntries.length >= 60) return;
      var id = text(e.id, 32);
      var nodeId = text(e.nodeId, 20);
      var pct = Math.round(Number(e.pct));
      if (!id || !nodeIds[nodeId] || !isFinite(pct) || pct < 1 || pct > 99) return;
      progressEntries.push({ id: id, nodeId: nodeId, pct: pct, note: text(e.note, 120), at: Number(e.at) || 0 });
    });

    var reports = [];
    (Array.isArray(b.reports) ? b.reports : []).forEach(function (r) {
      if (!r || typeof r !== 'object' || reports.length >= 60) return;
      var id = text(r.id, 32);
      var work = text(r.work, 200);
      if (!id || !work) return;
      var workers = Math.round(Number(r.workers));
      if (!isFinite(workers) || workers < 0 || workers > 99) workers = 0;
      var equipment = Number(r.equipment);
      if (!isFinite(equipment) || equipment < 0 || equipment > 99) equipment = 0;
      reports.push({
        id: id, date: dateOrEmpty(r.date),
        weather: REPORT_WEATHER_IDS.indexOf(r.weather) >= 0 ? r.weather : 'other',
        trade: text(r.trade, 20), workers: workers,
        equipment: Math.round(equipment * 10) / 10,
        work: work, issue: text(r.issue, 120), at: Number(r.at) || 0
      });
    });

    var materialUses = [];
    (Array.isArray(b.materialUses) ? b.materialUses : []).forEach(function (u) {
      if (!u || typeof u !== 'object' || materialUses.length >= 80) return;
      var id = text(u.id, 32);
      var pid = text(u.purchaseId, 80);
      var qty = Number(u.qty);
      if (!id || !purchaseIds[pid] || !isFinite(qty) || qty <= 0) return;
      materialUses.push({ id: id, purchaseId: pid, qty: Math.round(qty * 100) / 100, date: dateOrEmpty(u.date), at: Number(u.at) || 0 });
    });

    var rates = { labor: null, equipment: null, material: {} };
    if (b.rates && typeof b.rates === 'object') {
      var rl = b.rates.labor === '' || b.rates.labor == null ? NaN : Number(b.rates.labor);
      if (isFinite(rl) && rl >= 0 && rl <= 1000000) rates.labor = Math.round(rl * 100) / 100;
      var re = b.rates.equipment === '' || b.rates.equipment == null ? NaN : Number(b.rates.equipment);
      if (isFinite(re) && re >= 0 && re <= 1000000) rates.equipment = Math.round(re * 100) / 100;
      if (b.rates.material && typeof b.rates.material === 'object') {
        Object.keys(b.rates.material).forEach(function (pid) {
          if (!purchaseIds[pid]) return;
          var v = b.rates.material[pid];
          var n = v === '' || v == null ? NaN : Number(v);
          if (isFinite(n) && n >= 0 && n <= 1000000) rates.material[pid] = Math.round(n * 100) / 100;
        });
      }
    }

    return {
      code: code,
      at: Number(b.at) || 0,
      orderCode: text(b.orderCode, 24),
      nodes: nodes,
      purchase: purchase,
      finishedAt: doneAt,
      progressEntries: progressEntries,
      reports: reports,
      materialUses: materialUses,
      rates: rates,
      // v1.11：竣工验收两段 —— 工程管家提交申请（acceptAppliedAt/acceptBy/acceptNote）→ 客户确认（acceptedAt/acceptedBy/acceptConfirmNote）
      acceptAppliedAt: Number(b.acceptAppliedAt) || 0,
      acceptBy: text(b.acceptBy, 30),
      acceptNote: text(b.acceptNote, 120),
      acceptedAt: Number(b.acceptedAt) || 0,
      acceptedBy: text(b.acceptedBy, 30),
      acceptConfirmNote: text(b.acceptConfirmNote, 120),
      acceptRejectNote: text(b.acceptRejectNote, 120)
    };
  }

  function cleanJournal(list) {
    if (!Array.isArray(list)) return [];
    var out = [];
    list.forEach(function (j) {
      if (!j || typeof j !== 'object') return;
      var t = text(j.text, 200);
      if (!t) return;
      out.push({ at: Number(j.at) || 0, text: t });
    });
    return out.slice(-20);
  }

  // ---------- v1.5：现场核查扩展（白名单清洗） ----------
  function dateOrEmpty(v) {
    var s = text(v, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(s) && B18.quote.build.validYmd(s) ? s : '';
  }

  function cleanOnsiteInfo(o) {
    var out = { date: '', weather: '', people: '', startDate: '' };
    if (!o || typeof o !== 'object') return out;
    out.date = dateOrEmpty(o.date);
    out.weather = ONSITE_WEATHER_IDS.indexOf(o.weather) >= 0 ? o.weather : '';
    out.people = text(o.people, 40);
    out.startDate = dateOrEmpty(o.startDate);
    return out;
  }

  function cleanOnsiteChecks(o) {
    var out = {};
    if (!o || typeof o !== 'object') return out;
    var ids = ((B18.catalog && B18.catalog.ONSITE_CHECKS) || []).map(function (c) { return c.id; });
    ids.forEach(function (id) {
      var v = o[id];
      if (!v || typeof v !== 'object') return;
      var status = ONSITE_CHECK_STATUS.indexOf(v.status) >= 0 ? v.status : '';
      var note = text(v.note, 80);
      if (status || note) out[id] = { status: status, note: note };
    });
    return out;
  }

  function cleanOnsiteMeasures(list) {
    if (!Array.isArray(list)) return [];
    var out = [];
    var seen = {};
    list.forEach(function (m) {
      if (!m || typeof m !== 'object' || out.length >= 12) return;
      var id = text(m.id, 24);
      var name = text(m.name, 20);
      if (!id || !name || seen[id]) return;
      var qty = Number(m.qty);
      if (!isFinite(qty) || qty <= 0 || qty > 1000000) return;
      var unit = text(m.unit, 8);
      if (B18.catalog.UNITS.indexOf(unit) < 0) unit = '项';
      seen[id] = true;
      out.push({ id: id, name: name, qty: Math.round(qty * 100) / 100, unit: unit, note: text(m.note, 60) });
    });
    return out;
  }

  function cleanOnsiteIssues(list) {
    if (!Array.isArray(list)) return [];
    var out = [];
    var seen = {};
    list.forEach(function (i) {
      if (!i || typeof i !== 'object' || out.length >= 10) return;
      var id = text(i.id, 24);
      var title = text(i.title, 40);
      if (!id || !title || seen[id]) return;
      seen[id] = true;
      var status = (i.status === 'fixed' || i.status === 'open') ? i.status : 'open';
      out.push({
        id: id, title: title, place: text(i.place, 30),
        level: ISSUE_LEVELS.indexOf(i.level) >= 0 ? i.level : 'normal',
        note: text(i.note, 120), status: status,
        at: Number(i.at) || 0, fixedAt: status === 'fixed' ? (Number(i.fixedAt) || 0) : 0
      });
    });
    return out;
  }

  function cleanOnsiteSign(o) {
    var out = { owner: '', inspector: '', agreed: false, ownerAt: 0, inspectorAt: 0 };
    if (!o || typeof o !== 'object') return out;
    out.owner = text(o.owner, 30);
    out.inspector = text(o.inspector, 30);
    out.agreed = o.agreed === true;
    out.ownerAt = out.owner ? (Number(o.ownerAt) || 0) : 0;
    out.inspectorAt = out.inspector ? (Number(o.inspectorAt) || 0) : 0;
    return out;
  }

  // v1.9：已出具的现场核查单快照（HC 单号 / 核查结论 / 实测 / 待整改 / 报价调整 / 双方确认时间）。
  // 只认白名单字段与枚举；单号不合格式或没有单号就视为没出具（null）。
  function cleanOnsiteReport(r) {
    if (!r || typeof r !== 'object') return null;
    var code = text(r.code, 24);
    if (!/^HC-\d{8}-\d{4}$/.test(code)) return null;
    var out = {
      code: code, issuedAt: Number(r.issuedAt) || 0, issuedBy: text(r.issuedBy, 30),
      date: dateOrEmpty(r.date),
      weather: ONSITE_WEATHER_IDS.indexOf(r.weather) >= 0 ? r.weather : '',
      people: text(r.people, 40), startDate: dateOrEmpty(r.startDate),
      checks: [], measures: [], issues: [], repair: null,
      quoteBefore: 0, quoteAfter: 0, note: text(r.note, 200),
      confirmedAt: 0, confirmedBy: ''
    };
    var checkIds = ((B18.catalog && B18.catalog.ONSITE_CHECKS) || []).map(function (c) { return c.id; });
    (Array.isArray(r.checks) ? r.checks : []).forEach(function (c) {
      if (!c || typeof c !== 'object' || out.checks.length >= checkIds.length) return;
      if (checkIds.indexOf(c.id) < 0 || ONSITE_CHECK_STATUS.indexOf(c.status) <= 0) return;
      if (out.checks.some(function (x) { return x.id === c.id; })) return;
      out.checks.push({ id: c.id, status: c.status, note: text(c.note, 80) });
    });
    (Array.isArray(r.measures) ? r.measures : []).forEach(function (m) {
      if (!m || typeof m !== 'object' || out.measures.length >= 12) return;
      var qty = Number(m.qty);
      var name = text(m.name, 20);
      if (!name || !isFinite(qty) || qty <= 0 || qty > 1000000) return;
      var unit = text(m.unit, 8);
      if (B18.catalog.UNITS.indexOf(unit) < 0) unit = '项';
      out.measures.push({ name: name, qty: Math.round(qty * 100) / 100, unit: unit, note: text(m.note, 60) });
    });
    (Array.isArray(r.issues) ? r.issues : []).forEach(function (i) {
      if (!i || typeof i !== 'object' || out.issues.length >= 10) return;
      var title = text(i.title, 40);
      if (!title) return;
      out.issues.push({
        title: title, place: text(i.place, 30),
        level: ISSUE_LEVELS.indexOf(i.level) >= 0 ? i.level : 'normal',
        status: i.status === 'fixed' ? 'fixed' : 'open', note: text(i.note, 120)
      });
    });
    if (r.repair && typeof r.repair === 'object') {
      var q = Number(r.repair.qty), p = Number(r.repair.price);
      if (isFinite(q) && q > 0 && q <= 100000 && isFinite(p) && p > 0 && p <= 1000000) {
        q = Math.round(q * 100) / 100; p = Math.round(p * 100) / 100;
        out.repair = { qty: q, price: p, amount: Math.round(q * p * 100) / 100 };
      }
    }
    var qb = Number(r.quoteBefore), qa = Number(r.quoteAfter);
    out.quoteBefore = isFinite(qb) && qb >= 0 ? Math.round(qb * 100) / 100 : 0;
    out.quoteAfter = isFinite(qa) && qa >= 0 ? Math.round(qa * 100) / 100 : out.quoteBefore;
    out.confirmedAt = Number(r.confirmedAt) || 0;
    out.confirmedBy = text(r.confirmedBy, 30);
    return out;
  }

  function cleanNumber(v, allowZero) {
    if (v === null || v === undefined || v === '') return null;
    var n = Number(v);
    if (!isFinite(n) || n < 0 || (!allowZero && n === 0)) return null;
    return n;
  }

  function cleanCustomItems(list) {
    if (!Array.isArray(list)) return [];
    var out = [];
    var seen = {};
    list.forEach(function (c) {
      if (!c || typeof c !== 'object') return;
      var id = text(c.id, 60);
      var name = text(c.name, 60);
      if (!id || !name || seen[id]) return;
      seen[id] = true;
      var qty = cleanNumber(c.qty, false);
      var price = cleanNumber(c.price, false);
      var tags = Array.isArray(c.tags) ? c.tags.map(function (t) { return text(t, 20); }).filter(Boolean).slice(0, 6) : [];
      out.push({
        id: id,
        itemId: text(c.itemId, 60),
        name: name,
        categoryId: text(c.categoryId, 30),
        qty: qty === null ? null : Math.round(qty * 100) / 100,
        unit: text(c.unit, 12),
        price: price === null ? null : Math.round(price * 100) / 100,
        note: text(c.note, 80),
        tags: tags,
        materialName: text(c.materialName, 40),
        origin: text(c.origin, 20) || 'library',
        createdAt: Number(c.createdAt) || 0
      });
    });
    return out.slice(0, 60);
  }

  function cleanCompare(list) {
    if (!Array.isArray(list)) return ['cream', 'grey'];
    var out = [];
    list.forEach(function (id) {
      if (typeof id === 'string' && has(B18.SCHEMES, id) && out.indexOf(id) < 0 && out.length < 3) out.push(id);
    });
    return out.length ? out : ['cream', 'grey'];
  }

  function cleanHistory(list) {
    if (!Array.isArray(list)) return [];
    var out = [];
    list.forEach(function (e) {
      if (!e || typeof e !== 'object') return;
      var t = text(e.type, 30);
      var txt = text(e.text, 160);
      if (!t || !txt) return;
      var item = { type: t, at: Number(e.at) || 0, text: txt };
      if (e.meta && typeof e.meta === 'object') {
        var meta = {};
        if (e.meta.itemId) meta.itemId = text(e.meta.itemId, 60);
        if (e.meta.templateId) meta.templateId = text(e.meta.templateId, 30);
        item.meta = meta;
      }
      out.push(item);
    });
    return out.slice(-40);
  }

  // 官方行的手动修改单独存放，不破坏原始行模板；可随时还原单行或整份官方样例。
  function cleanOfficialEdits(obj) {
    var out = {};
    if (!obj || typeof obj !== 'object') return out;
    OFFICIAL_IDS.forEach(function (id) {
      var e = obj[id];
      if (!e || typeof e !== 'object') return;
      var clean = {};
      if (has(e, 'qty')) clean.qty = e.qty === null || e.qty === '' ? null : cleanNumber(e.qty, false);
      if (has(e, 'price')) clean.price = e.price === null || e.price === '' ? null : cleanNumber(e.price, false);
      if (has(e, 'unit')) clean.unit = text(e.unit, 12);
      if (has(e, 'note')) clean.note = text(e.note, 80);
      if (id === 'date') { delete clean.qty; delete clean.price; delete clean.unit; }
      if (Object.keys(clean).length) out[id] = clean;
    });
    return out;
  }

  // 只认白名单字段，防止 localStorage 里残留的旧数据或未知字段污染状态。
  function normalize(state) {
    var out = clone(B18.DEFAULT_STATE);
    if (!state || typeof state !== 'object') return out;

    var fromVersion = Number(state.version) || 1;
    out.version = 5;
    var templateId = typeof state.templateId === 'string' && has(B18.catalog.TEMPLATE_BY_ID, state.templateId) ? state.templateId : 'official';
    out.templateId = templateId;
    if (B18.STEP_ORDER.indexOf(state.step) >= 0) out.step = state.step;
    if (state.scheme && has(B18.SCHEMES, state.scheme)) out.scheme = state.scheme;
    out.compareColors = has(state, 'compareColors') ? cleanCompare(state.compareColors) : out.compareColors;
    out.appointment = cleanAppointment(state.appointment);
    out.apptPrep = cleanApptPrep(state.apptPrep);
    out.favorites = cleanFavorites(state.favorites);
    out.styleId = cleanStyleId(state.styleId);
    out.consult = cleanConsult(state.consult);
    out.learned = cleanLearned(state.learned);
    out.onsiteConfirmed = state.onsiteConfirmed === true;
    out.onsiteNote = text(state.onsiteNote, 200);
    out.onsiteInfo = cleanOnsiteInfo(state.onsiteInfo);
    out.onsiteChecks = cleanOnsiteChecks(state.onsiteChecks);
    out.onsiteMeasures = cleanOnsiteMeasures(state.onsiteMeasures);
    out.onsiteIssues = cleanOnsiteIssues(state.onsiteIssues);
    out.onsiteSign = cleanOnsiteSign(state.onsiteSign);
    out.onsiteReport = cleanOnsiteReport(state.onsiteReport);
    // 非官方模板不继承 v1 旧版的现场确认状态（v1 只有官方样例字段）。
    if (templateId !== 'official' && fromVersion < 2) out.onsiteConfirmed = false;
    out.journal = cleanJournal(state.journal);
    out.order = cleanOrder(state.order);
    out.build = cleanBuild(state.build);
    out.contract = cleanContract(state.contract);
    if (!out.onsiteConfirmed) out.contract = null;
    out.customItems = cleanCustomItems(state.customItems);
    out.officialEdits = cleanOfficialEdits(state.officialEdits);
    out.history = cleanHistory(state.history);
    // scope 只和隐藏模板 'scope' 成对存在；对不上就退回官方样例。
    out.scope = templateId === 'scope' ? cleanScope(state.scope) : null;
    if (templateId === 'scope' && !out.scope) out.templateId = 'official';
    // v2 → v3：旧 progress / procurement 丢弃；已现场确认的旧状态按新规则重建订单与施工单。
    if (fromVersion < 3 && out.onsiteConfirmed && !out.build) {
      if (!out.order) {
        out.order = { code: B18.quote.build.newCode('DD'), at: Number(state.updatedAt) || Date.now(), total: 0 };
        out.order.total = Math.round((B18.quote.totals(out).total || 0) * 100) / 100;
      }
      out.build = B18.quote.build.makeBuild(out, { orderCode: out.order.code });
    }
    out.updatedAt = Number(state.updatedAt) || 0;
    return out;
  }

  function read() {
    try {
      var raw = window.localStorage.getItem(B18.STORAGE_KEY);
      if (!raw) return normalize(null);
      return normalize(JSON.parse(raw));
    } catch (err) {
      return normalize(null);
    }
  }

  function save() {
    try {
      window.localStorage.setItem(B18.STORAGE_KEY, JSON.stringify(current));
    } catch (err) {
      // 隐私模式或 file:// 限制下 localStorage 可能不可用，演示状态仍保留在内存里。
    }
  }

  function notify() {
    listeners.slice().forEach(function (fn) {
      try { fn(current); } catch (err) { console.error('[B18] store listener failed:', err); }
    });
  }

  function get() {
    return current;
  }

  function sameState(a, b) {
    if (a === b) return true;
    var x = Object.assign({}, a);
    var y = Object.assign({}, b);
    x.updatedAt = 0;
    y.updatedAt = 0;
    return JSON.stringify(x) === JSON.stringify(y);
  }

  // 回退快照：变更前把当前状态深拷贝入栈；同 coalesce 键 8 秒内合并为一步（输入框连续修改不刷屏）。
  function pushUndo(meta) {
    var m = meta || {};
    if (m.undo === false) return;
    var label = text(m.label, 80) || '上一步操作';
    var key = m.coalesce ? String(m.coalesce).slice(0, 60) : '';
    var top = undoStack[undoStack.length - 1];
    if (key && top && top.coalesce === key && Date.now() - top.at < UNDO_TTL) { top.at = Date.now(); return; }
    undoStack.push({ label: label, at: Date.now(), coalesce: key, state: JSON.parse(JSON.stringify(current)) });
    while (undoStack.length > UNDO_MAX) undoStack.shift();
    saveUndo();
  }

  function saveUndo() {
    try {
      if (!undoStack.length) { window.localStorage.removeItem(UNDO_KEY); return; }
      var raw = JSON.stringify({ stack: undoStack });
      while (undoStack.length > 1 && raw.length > 300000) {
        undoStack.shift();
        raw = JSON.stringify({ stack: undoStack });
      }
      window.localStorage.setItem(UNDO_KEY, raw);
    } catch (err) {
      // 本地存储不可用 / 超限时回退栈只在内存里，不影响当前状态。
    }
  }

  function readUndo() {
    undoStack = [];
    try {
      var raw = window.localStorage.getItem(UNDO_KEY);
      if (!raw) return;
      var obj = JSON.parse(raw);
      var list = obj && Array.isArray(obj.stack) ? obj.stack : [];
      list.slice(-UNDO_MAX).forEach(function (it) {
        if (!it || typeof it !== 'object' || !it.state || typeof it.state !== 'object') return;
        undoStack.push({ label: text(it.label, 80) || '上一步操作', at: Number(it.at) || 0, coalesce: text(it.coalesce, 60), state: it.state });
      });
    } catch (err) { undoStack = []; }
  }

  function undoInfo() {
    var top = undoStack[undoStack.length - 1];
    return { depth: undoStack.length, label: top ? top.label : '' };
  }

  // 回退：弹栈还原整份快照（允许 step 回退、onsiteConfirmed 还原）；不做 redo。
  function undo() {
    if (!undoStack.length) return { ok: false, error: '没有可回退的操作。' };
    var entry = undoStack.pop();
    current = normalize(entry.state);
    saveUndo();
    save();
    notify();
    return { ok: true, label: entry.label, remaining: undoStack.length };
  }

  // 普通动作：step 只允许前进，现场确认后不允许回退（回退走 undo() 整份快照）。
  function patch(partial, meta) {
    if (!partial || typeof partial !== 'object') return current;
    var next = Object.assign({}, current);
    Object.keys(partial).forEach(function (key) {
      if (key === 'step') {
        if (stepRank(partial.step) > stepRank(current.step)) next.step = partial.step;
      } else if (key === 'updatedAt' || key === 'version' || key === 'templateId') {
        // 由 store 自己维护，切换模板必须走 replace()。
      } else {
        next[key] = partial[key];
      }
    });
    if (current.onsiteConfirmed) next.onsiteConfirmed = true;
    next.updatedAt = Date.now();
    var normalized = normalize(next);
    if (sameState(normalized, current)) return current;
    pushUndo(meta);
    current = normalized;
    save();
    notify();
    return current;
  }

  // 切换模板/恢复官方样例：允许重置流程状态（step 可回退），由 actions 负责组装完整 next。
  function replace(nextState, meta) {
    if (!nextState || typeof nextState !== 'object') return current;
    var next = Object.assign({}, current, nextState, { updatedAt: Date.now(), version: 5 });
    var normalized = normalize(next);
    if (sameState(normalized, current)) return current;
    pushUndo(meta);
    current = normalized;
    save();
    notify();
    return current;
  }

  // v1.6 联机模式：用服务端返回的 state / undo 接管本地（不进回退栈、不再二次落盘）。
  function applyServer(state, undoRaw) {
    current = normalize(state);
    undoStack = [];
    try {
      if (undoRaw) {
        var obj = typeof undoRaw === 'string' ? JSON.parse(undoRaw) : undoRaw;
        var list = obj && Array.isArray(obj.stack) ? obj.stack : [];
        list.slice(-UNDO_MAX).forEach(function (it) {
          if (!it || typeof it !== 'object' || !it.state) return;
          undoStack.push({ label: text(it.label, 80) || '上一步操作', at: Number(it.at) || 0, coalesce: text(it.coalesce, 60), state: it.state });
        });
      }
    } catch (err) { undoStack = []; }
    save();
    saveUndo();
    notify();
  }

  function reset() {
    current = normalize(null);
    undoStack = [];
    try {
      window.localStorage.removeItem(B18.STORAGE_KEY);
      window.localStorage.removeItem(UNDO_KEY);
    } catch (err) {}
    notify();
    return current;
  }

  function subscribe(fn) {
    if (typeof fn !== 'function') return function () {};
    listeners.push(fn);
    return function () {
      var i = listeners.indexOf(fn);
      if (i >= 0) listeners.splice(i, 1);
    };
  }

  current = read();
  readUndo();

  B18.store = { get: get, patch: patch, replace: replace, reset: reset, subscribe: subscribe, undo: undo, undoInfo: undoInfo, applyServer: applyServer };
})();

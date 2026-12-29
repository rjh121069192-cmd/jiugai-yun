(function () {
  'use strict';

  var B18 = window.B18;

  function isOfficialTemplate(state) {
    return !state || !state.templateId || state.templateId === 'official';
  }

  function numOrNull(v) {
    if (v === null || v === undefined || v === '') return null;
    var n = Number(v);
    return isFinite(n) ? n : null;
  }

  // 官方样例的 7 条模拟记录：墙面涂刷 32㎡×30=960；基层局部修补 3㎡×40=120；
  // 窗边起皮、木地板保护、可施工日期三项未核价，任何阶段都不按 0 元展示。
  function officialRows(state) {
    var list = [
      { id: 'paint', source: 'official', locked: true, itemId: 'wall_paint', categoryId: 'walls', materialName: '墙面涂料', stage: 1, item: '墙面涂刷', name: '墙面涂刷', qty: 32, unit: '平方米', price: 30, amount: 960, status: 'estimated', note: '净面积', tags: ['官方样例'] },
      { id: 'edge', source: 'official', locked: true, itemId: 'edge_peeling', categoryId: 'walls', materialName: '窗边修补材料', stage: 1, item: '窗边起皮', name: '窗边起皮', qty: null, unit: '', price: null, amount: null, status: 'pending', note: '范围待查看', tags: ['官方样例'] },
      { id: 'floor', source: 'official', locked: true, itemId: 'floor_protection', categoryId: 'floor', materialName: '成品保护材料', stage: 1, item: '木地板保护', name: '木地板保护', qty: null, unit: '', price: null, amount: null, status: 'pending', note: '原样保留，保护费用待核', tags: ['官方样例'] },
      { id: 'date', source: 'official', locked: true, itemId: '', categoryId: 'official', materialName: '', stage: 1, item: '可施工日期', name: '可施工日期', qty: null, unit: '', price: null, amount: null, status: 'pending', note: '周五前，未确认', tags: ['官方样例'] }
    ];
    if (state && state.onsiteConfirmed) {
      list.splice(1, 0, { id: 'repair', source: 'official', locked: true, itemId: 'local_repair', categoryId: 'walls', materialName: '基层修补材料', stage: 2, item: '基层局部修补', name: '基层局部修补', qty: 3, unit: '平方米', price: 40, amount: 120, status: 'confirmed', note: '额外工序', tags: ['官方样例'] });
    }
    return applyOfficialEdits(list, state);
  }

  function has(obj, key) {
    return Object.prototype.hasOwnProperty.call(obj, key);
  }

  // 官方行可手动改写：改写只叠加在展示行上，原 7 条模拟记录常量保持不变；
  // 清除某行 override 即还原官方样例。可施工日期只允许改备注，不参与计价。
  function applyOfficialEdits(list, state) {
    var edits = state && state.officialEdits && typeof state.officialEdits === 'object' ? state.officialEdits : {};
    return list.map(function (row) {
      var e = edits[row.id];
      if (!e || typeof e !== 'object') return row;
      var out = Object.assign({}, row);
      out.edited = true;
      if (has(e, 'unit')) out.unit = e.unit == null ? '' : String(e.unit);
      if (has(e, 'note')) out.note = e.note == null ? '' : String(e.note);
      if (row.id === 'date') return out;

      if (has(e, 'qty')) out.qty = e.qty === null || e.qty === '' ? null : Number(e.qty);
      if (has(e, 'price')) out.price = e.price === null || e.price === '' ? null : Number(e.price);
      var priced = out.qty !== null && out.price !== null && isFinite(out.qty) && isFinite(out.price) && out.qty > 0 && out.price > 0;
      out.amount = priced ? Math.round(out.qty * out.price * 100) / 100 : null;
      if (priced) out.status = row.id === 'repair' ? 'confirmed' : 'estimated';
      else out.status = 'pending';
      return out;
    });
  }

  // 扩展行：官方模板下是“追加项目”，非官方模板下是模板范围 + 追加入口。
  // 数量与单价同时为正数才计价；只填一个或为空都算“待核价”，不计入任何合计。
  function customRows(state) {
    if (!state || !Array.isArray(state.customItems)) return [];
    return state.customItems.map(function (ci) {
      var qty = numOrNull(ci.qty);
      var price = numOrNull(ci.price);
      var priced = qty !== null && price !== null && qty > 0 && price > 0;
      var amount = priced ? Math.round(qty * price * 100) / 100 : null;
      return {
        id: ci.id,
        itemId: ci.itemId || '',
        item: ci.name,
        name: ci.name,
        source: 'library',
        locked: false,
        origin: ci.origin || 'library',
        categoryId: ci.categoryId || '',
        qty: qty,
        unit: ci.unit || '',
        price: price,
        amount: amount,
        status: priced ? 'estimated' : 'pending',
        note: ci.note || '',
        tags: Array.isArray(ci.tags) ? ci.tags.slice(0, 6) : [],
        materialName: ci.materialName || ''
      };
    });
  }

  function rows(state) {
    var list = isOfficialTemplate(state) ? officialRows(state) : [];
    return list.concat(customRows(state));
  }

  function totals(state) {
    var official = isOfficialTemplate(state);
    var officialTotal = 0;
    var customTotal = 0;
    var officialPending = 0;
    var pendingCount = 0;
    var hasCustom = false;
    var hasPriced = false;

    rows(state).forEach(function (row) {
      if (row.status === 'pending') {
        pendingCount += 1;
        if (row.source === 'official') officialPending += 1;
        return;
      }
      var amount = Number(row.amount);
      if (!isFinite(amount) || amount <= 0) return;
      if (row.source === 'official') {
        officialTotal += amount;
      } else {
        customTotal += amount;
        hasPriced = true;
      }
    });
    if (!official) {
      officialTotal = 0;
      officialPending = 0;
    }
    hasCustom = rows(state).some(function (r) { return r.source !== 'official'; });
    var hasOfficialEdits = !!(state && state.officialEdits && Object.keys(state.officialEdits).length);
    return {
      officialTotal: Math.round(officialTotal * 100) / 100,
      customTotal: Math.round(customTotal * 100) / 100,
      total: Math.round((officialTotal + customTotal) * 100) / 100,
      officialPending: officialPending,
      pendingCount: pendingCount,
      hasCustom: hasCustom,
      hasPriced: hasPriced,
      hasOfficialEdits: hasOfficialEdits
    };
  }

  // 采购项：由已确认 / 已定价的报价行按 materialName 派生，数量为数值，nodeId 指向施工节点。
  // 待核价的行不生成采购项，也不写 0 元。官方样例的采购项固定为墙面涂料 32㎡、基层修补材料 3㎡。
  function purchaseNode(row) {
    var node = row && row.itemId && B18.catalog.nodeOfItem ? B18.catalog.nodeOfItem(row.itemId) : '';
    return node || 'install';
  }

  function makePurchase(row) {
    return {
      id: 'mat-' + row.id,
      rowId: row.id,
      material: row.materialName || (row.name + '材料'),
      qty: Number(row.qty),
      unit: row.unit || '项',
      nodeId: purchaseNode(row),
      source: row.item || row.name
    };
  }

  function procurement(state) {
    if (!state || !state.onsiteConfirmed) return [];
    var list = rows(state);
    var out = [];

    if (isOfficialTemplate(state)) {
      var paint = list.filter(function (r) { return r.id === 'paint'; })[0];
      var repair = list.filter(function (r) { return r.id === 'repair'; })[0];
      if (paint && paint.status !== 'pending') out.push(makePurchase(paint));
      if (repair && repair.status !== 'pending') out.push(makePurchase(repair));
      list.forEach(function (r) {
        if (r.source !== 'official' || r.status === 'pending' || r.id === 'paint' || r.id === 'repair' || r.id === 'date') return;
        out.push(makePurchase(r));
      });
    }

    list.forEach(function (r) {
      if (r.source === 'official' || r.status === 'pending') return;
      out.push(makePurchase(r));
    });
    return out;
  }

  /* ---------- v1.4 / v1.5：施工（施工单 · 采购项 · 节点 · 计划 · 进度 · 成本） ---------- */

  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function round2(n) { return Math.round(Number(n) * 100) / 100; }
  function clamp01(x) { return x < 0 ? 0 : (x > 1 ? 1 : x); }

  // 单号：前缀-YYYYMMDD-NNNN（与预约号 YY- 同规则）。
  function newCode(prefix, ts) {
    var d = new Date(ts || Date.now());
    return prefix + '-' + d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()) + '-' + String(1000 + (Date.now() % 9000));
  }

  // 本地日期 YYYY-MM-DD（不用 toISOString：那是 UTC，会和本地日期差一天）。
  function ymd(ts) {
    var d = ts == null ? new Date() : new Date(ts);
    if (isNaN(d.getTime())) d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  // 'YYYY-MM-DD' → UTC 天序号（按 UTC 零点算，避免夏令时 / 时区把天数算歪）；非法日期返回 null。
  function dayOf(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s == null ? '' : s));
    if (!m) return null;
    var y = Number(m[1]), mo = Number(m[2]), da = Number(m[3]);
    var t0 = Date.UTC(y, mo - 1, da);
    var d = new Date(t0);
    if (d.getUTCFullYear() !== y || d.getUTCMonth() !== mo - 1 || d.getUTCDate() !== da) return null;
    return Math.round(t0 / 86400000);
  }
  function ymdOfDay(n) {
    var d = new Date(n * 86400000);
    return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
  }
  function validYmd(s) { return dayOf(s) !== null; }
  function addDays(s, n) { var d = dayOf(s); return d === null ? '' : ymdOfDay(d + n); }

  // 节点列表：成品保护 → 有采购项的工种节点（按固定顺序）→ 竣工验收。
  // v1.5：节点带 planStart / planEnd / progress（由 makeBuild / cleanBuild 填默认计划）。
  // v1.6：任何施工单都按目录生成全部 12 道标准工序（含官方样例），节点带 doneItems（已勾选的施工项）。
  function nodesFor(purchaseList) {
    return B18.catalog.BUILD_NODE_ORDER.map(function (id) {
      var meta = B18.catalog.BUILD_NODES[id] || { id: id, name: id };
      return { id: id, name: meta.name, status: 'todo', startedAt: 0, doneAt: 0, planStart: '', planEnd: '', progress: 0, doneItems: [] };
    });
  }

  // 默认计划：从 startYmd（缺省今天）起，按节点顺序与 catalog.BUILD_NODES[id].days 顺延。
  function defaultPlan(nodes, startYmd) {
    var cur = dayOf(startYmd);
    if (cur === null) cur = dayOf(ymd());
    var out = {};
    (nodes || []).forEach(function (n) {
      var meta = B18.catalog.BUILD_NODES[n.id] || {};
      var days = Math.max(1, Number(meta.days) || 1);
      out[n.id] = { planStart: ymdOfDay(cur), planEnd: ymdOfDay(cur + days - 1) };
      cur += days;
    });
    return out;
  }

  // 施工现场单：现场确认后按已定价的清单行生成一次，之后只改状态（不改数量与金额）。
  // v1.5：计划起点 = 现场填写的可施工日期（有效时），否则施工单生成日；默认工期来自目录，可后续调整。
  function makeBuild(state, opts) {
    var o = opts || {};
    var ts = Number(o.at) || Date.now();
    var purchases = procurement(state).map(function (p) {
      return {
        id: p.id, rowId: p.rowId, material: p.material, qty: p.qty, unit: p.unit, nodeId: p.nodeId, source: p.source,
        status: 'todo', orderedAt: 0, arrivedAt: 0, acceptedAt: 0, arrivedQty: null
      };
    });
    var nodes = nodesFor(purchases);
    var startYmd = state && state.onsiteInfo && validYmd(state.onsiteInfo.startDate) ? state.onsiteInfo.startDate : ymd(ts);
    var plan = defaultPlan(nodes, startYmd);
    nodes.forEach(function (n) { n.planStart = plan[n.id].planStart; n.planEnd = plan[n.id].planEnd; n.progress = 0; });
    return {
      code: o.code || newCode('SG', ts),
      at: ts,
      orderCode: o.orderCode || '',
      nodes: nodes,
      purchase: purchases,
      finishedAt: 0,
      progressEntries: [],
      reports: [],
      materialUses: [],
      rates: { labor: null, equipment: null, material: {} },
      acceptAppliedAt: 0,
      acceptedAt: 0,
      acceptBy: '',
      acceptNote: '',
      acceptedBy: '',
      acceptConfirmNote: '',
      acceptRejectNote: ''
    };
  }

  // 采购项视图：多带一个缺料数（已到货但实到 < 采购量时 > 0）。
  function purchaseView(b) {
    return (b.purchase || []).map(function (p) {
      var shortfall = 0;
      if (p.status === 'arrived' && p.arrivedQty != null && p.arrivedQty < p.qty) shortfall = Math.round((p.qty - p.arrivedQty) * 100) / 100;
      return Object.assign({}, p, { shortfall: shortfall });
    });
  }

  function rateOrNull(v) {
    var n = numOrNull(v);
    return n !== null && n >= 0 && n <= 1000000 ? n : null;
  }

  // 施工单视图（v1.5）：节点 ready / 原因 / pct / 计划 / 延期 / 甘特 / S 曲线 / 成本 / 进度记录全部派生，不写存储。
  // 总进度 pct = round(Σ node.pct / 节点数)；没有进度填报时与 v1.4 的 done/total 完全一致（33 / 67 / 100）。
  function buildView(state) {
    if (!state || !state.build) return null;
    var b = state.build;
    var today = ymd();
    var todayDay = dayOf(today);
    var purchase = purchaseView(b);
    var entriesRaw = Array.isArray(b.progressEntries) ? b.progressEntries : [];
    var reportsRaw = Array.isArray(b.reports) ? b.reports : [];
    var usesRaw = Array.isArray(b.materialUses) ? b.materialUses : [];
    var ratesRaw = (b.rates && typeof b.rates === 'object') ? b.rates : {};
    var budget = state.order && isFinite(Number(state.order.total)) ? Math.round(Number(state.order.total) * 100) / 100 : 0;

    var nodes = b.nodes.map(function (n, idx) {
      var reasons = [];
      var prev = idx > 0 ? b.nodes[idx - 1] : null;
      if (n.status === 'todo') {
        if (prev && prev.status !== 'done') reasons.push('等「' + prev.name + '」完成');
        // v1.11：上一道工序完成了但客户还没确认验收 → 下一道工序还不能开工
        else if (prev && !(Number(prev.acceptAt) > 0)) reasons.push('等客户确认「' + prev.name + '」验收');
        var waiting = purchase.filter(function (p) { return p.nodeId === n.id && p.status !== 'accepted'; });
        if (waiting.length) reasons.push('等 ' + waiting.map(function (p) { return p.material; }).join('、') + ' 进场');
      }
      // v1.6：节点进度 = 手动填报 progress 与「已完成施工项 / 总施工项」取高值；done 固定 100，todo 固定 0。
      var meta = B18.catalog.BUILD_NODES[n.id] || {};
      var defItems = meta.items || [];
      var doneMap = {};
      if (Array.isArray(n.doneItems)) n.doneItems.forEach(function (x) { doneMap[x] = true; });
      var items = defItems.map(function (it) {
        return { id: it.id, name: it.name, done: n.status === 'done' || (n.status === 'doing' && doneMap[it.id] === true) };
      });
      var itemsDone = 0;
      items.forEach(function (it) { if (it.done) itemsDone += 1; });
      var itemsPct = items.length ? Math.round(itemsDone / items.length * 100) : 0;
      var manualPct = Math.round(Number(n.progress) || 0);
      var pct = n.status === 'done' ? 100 : (n.status === 'doing' ? Math.max(0, Math.min(99, Math.max(manualPct, itemsPct))) : 0);
      var planStart = n.planStart || '';
      var planEnd = n.planEnd || '';
      var ps = dayOf(planStart), pe = dayOf(planEnd);
      var doneDay = n.doneAt ? dayOf(ymd(n.doneAt)) : null;
      var lateDays = 0;
      if (pe !== null) {
        if (n.status === 'done' && doneDay !== null) lateDays = Math.max(0, doneDay - pe);
        else if (n.status !== 'done') lateDays = Math.max(0, todayDay - pe);
      }
      return {
        id: n.id, name: n.name, status: n.status, ready: n.status === 'todo' && reasons.length === 0,
        reasons: reasons, startedAt: n.startedAt || 0, doneAt: n.doneAt || 0,
        pct: pct, items: items, itemsDone: itemsDone, itemsTotal: items.length,
        planStart: planStart, planEnd: planEnd,
        planDays: (ps !== null && pe !== null) ? Math.max(1, pe - ps + 1) : 0,
        actualStart: n.startedAt ? ymd(n.startedAt) : '',
        actualEnd: n.doneAt ? ymd(n.doneAt) : '',
        lateDays: lateDays, late: lateDays > 0,
        // v1.11：节点备注与客户验收
        note: n.note || '',
        acceptAt: Number(n.acceptAt) || 0, acceptBy: n.acceptBy || '', acceptNote: n.acceptNote || '',
        rejectNote: n.rejectNote || '',
        waitingAccept: n.status === 'done' && !(Number(n.acceptAt) > 0),
        accepted: n.status === 'done' && Number(n.acceptAt) > 0
      };
    });
    var total = nodes.length;
    var done = nodes.filter(function (n) { return n.status === 'done'; }).length;
    var accepted = purchase.filter(function (p) { return p.status === 'accepted'; }).length;
    var sumPct = 0;
    nodes.forEach(function (n) { sumPct += n.pct; });
    var pct = total ? Math.round(sumPct / total) : 0;

    // 甘特范围：计划起止 + 实际起止 + 今天；最多 150 列。
    var cand = [todayDay];
    nodes.forEach(function (n) {
      [n.planStart, n.planEnd, n.actualStart, n.actualEnd].forEach(function (s) { var d = dayOf(s); if (d !== null) cand.push(d); });
    });
    var startDay = Math.min.apply(null, cand);
    var endDay = Math.max.apply(null, cand);
    if (endDay - startDay > 149) endDay = startDay + 149;
    var days = [];
    for (var d = startDay; d <= endDay; d++) days.push(ymdOfDay(d));
    var todayIndex = (todayDay >= startDay && todayDay <= endDay) ? (todayDay - startDay) : -1;

    var ganttRows = nodes.map(function (n) {
      var ps = dayOf(n.planStart), pe = dayOf(n.planEnd);
      var as = dayOf(n.actualStart), ae = dayOf(n.actualEnd);
      return {
        id: n.id, name: n.name, status: n.status, pct: n.pct,
        planFrom: ps === null ? -1 : ps - startDay, planTo: pe === null ? -1 : pe - startDay,
        actualFrom: as === null ? -1 : as - startDay, actualTo: ae === null ? -1 : ae - startDay,
        lateDays: n.lateDays
      };
    });

    // S 曲线：计划按 [planStart, planEnd] 线性累计；实际取当天及以前「最新一条进度填报」或完成日 100，节点等权。
    var planArr = [], actualArr = [];
    for (var di = 0; di < days.length; di++) {
      var day = startDay + di;
      var planSum = 0, actSum = 0;
      for (var k = 0; k < nodes.length; k++) {
        var nd = nodes[k];
        var a = dayOf(nd.planStart), e2 = dayOf(nd.planEnd);
        if (a !== null && e2 !== null && e2 >= a) planSum += clamp01((day - a + 1) / (e2 - a + 1)) * 100;
        if (day <= todayDay) {
          var dd = nd.doneAt ? dayOf(ymd(nd.doneAt)) : null;
          if (nd.status === 'done' && dd !== null && dd <= day) actSum += 100;
          else {
            var latest = 0;
            for (var j = 0; j < entriesRaw.length; j++) {
              var en = entriesRaw[j];
              if (!en || en.nodeId !== nd.id) continue;
              var ed = dayOf(ymd(en.at));
              if (ed !== null && ed <= day) latest = Number(en.pct) || 0;
            }
            actSum += latest;
          }
        }
      }
      planArr.push(total ? Math.round(planSum / total) : 0);
      actualArr.push(day <= todayDay ? (total ? Math.round(actSum / total) : 0) : null);
    }
    var ti = todayIndex >= 0 ? todayIndex : (days.length - 1);
    var planToday = planArr[ti] || 0;
    var actualToday = actualArr[ti] == null ? 0 : actualArr[ti];
    var curve = { dates: days, plan: planArr, actual: actualArr, planToday: planToday, actualToday: actualToday, delta: actualToday - planToday };

    // 人材机消耗与成本对比（单价全部由使用者填写；未填的不计成本，列入 missingRates）
    var laborDays = 0, equipmentShifts = 0;
    reportsRaw.forEach(function (r) { laborDays += Number(r.workers) || 0; equipmentShifts += Number(r.equipment) || 0; });
    laborDays = round2(laborDays); equipmentShifts = round2(equipmentShifts);
    var materialSummary = purchase.map(function (p) {
      var used = 0;
      usesRaw.forEach(function (u) { if (u.purchaseId === p.id) used += Number(u.qty) || 0; });
      used = round2(used);
      return { id: p.id, material: p.material, unit: p.unit, qty: p.qty, accepted: p.status === 'accepted', used: used, left: round2(Math.max(0, p.qty - used)) };
    });
    var materialRateRaw = (ratesRaw.material && typeof ratesRaw.material === 'object') ? ratesRaw.material : {};
    var laborRate = rateOrNull(ratesRaw.labor);
    var equipmentRate = rateOrNull(ratesRaw.equipment);
    var missing = [];
    var laborCost = 0, equipmentCost = 0, materialCost = 0;
    if (laborRate !== null) laborCost = round2(laborDays * laborRate);
    else if (laborDays > 0) missing.push('人工');
    if (equipmentRate !== null) equipmentCost = round2(equipmentShifts * equipmentRate);
    else if (equipmentShifts > 0) missing.push('设备');
    var materialRates = {};
    materialSummary.forEach(function (m) {
      var r = rateOrNull(materialRateRaw[m.id]);
      if (r !== null) materialRates[m.id] = r;
      if (r === null) { if (m.used > 0) missing.push(m.material); return; }
      materialCost += m.used * r;
    });
    materialCost = round2(materialCost);
    var totalCost = round2(laborCost + equipmentCost + materialCost);
    var cost = {
      budget: budget, laborDays: laborDays, equipmentShifts: equipmentShifts,
      laborCost: laborCost, equipmentCost: equipmentCost, materialCost: materialCost,
      totalCost: totalCost, remaining: round2(budget - totalCost),
      usedPct: budget > 0 ? Math.round(totalCost / budget * 100) : 0,
      missingRates: missing,
      hasRates: laborRate !== null || equipmentRate !== null || Object.keys(materialRates).length > 0
    };

    // 进度记录（追加式，最新在前，≤30 条）
    var log = [];
    nodes.forEach(function (n) {
      if (n.startedAt) log.push({ at: n.startedAt, type: 'node_started', text: '开始施工：' + n.name });
      if (n.doneAt) log.push({ at: n.doneAt, type: 'node_done', text: '完成节点：' + n.name });
      if (n.acceptAt) log.push({ at: n.acceptAt, type: 'node_accepted', text: '客户验收：' + n.name + (n.acceptBy ? ' · ' + n.acceptBy : '') });
    });
    if (b.acceptAppliedAt) log.push({ at: b.acceptAppliedAt, type: 'build_accept_applied', text: '提交竣工验收：' + (b.acceptBy || '工程管家') + (b.acceptNote ? ' · ' + b.acceptNote : '') });
    entriesRaw.forEach(function (e) {
      var nm = '';
      nodes.forEach(function (n) { if (n.id === e.nodeId) nm = n.name; });
      log.push({ at: e.at, type: 'node_progress', text: '进度填报：' + (nm || e.nodeId) + ' ' + e.pct + '%' + (e.note ? ' · ' + e.note : '') });
    });
    reportsRaw.forEach(function (r) { log.push({ at: r.at, type: 'daily_report', text: '施工日报 ' + r.date + '：' + (r.trade || '施工') + ' ' + r.workers + ' 人 · ' + r.work }); });
    usesRaw.forEach(function (u) {
      var mm = null;
      materialSummary.forEach(function (m) { if (m.id === u.purchaseId) mm = m; });
      log.push({ at: u.at, type: 'material_use', text: '材料消耗：' + (mm ? mm.material : u.purchaseId) + ' ' + u.qty + (mm ? ' ' + mm.unit : '') });
    });
    if (b.acceptedAt) log.push({ at: b.acceptedAt, type: 'acceptance', text: '客户确认竣工验收：' + (b.acceptedBy || b.acceptBy || '') + ((b.acceptConfirmNote || b.acceptNote) ? ' · ' + (b.acceptConfirmNote || b.acceptNote) : '') });
    log.sort(function (p1, p2) { return (p2.at || 0) - (p1.at || 0); });
    var entries = log.slice(0, 30).map(function (e) { return { at: e.at, type: e.type, text: String(e.text).slice(0, 160) }; });
    var reports = reportsRaw.slice().sort(function (p1, p2) { return (p2.at || 0) - (p1.at || 0); });
    var materialUses = usesRaw.slice().sort(function (p1, p2) { return (p2.at || 0) - (p1.at || 0); });
    var issues = Array.isArray(state.onsiteIssues) ? state.onsiteIssues.slice() : [];

    return {
      code: b.code, at: b.at, orderCode: b.orderCode, finishedAt: b.finishedAt || 0,
      nodes: nodes, purchase: purchase, done: done, total: total, pct: pct,
      accepted: accepted, purchaseTotal: purchase.length,
      gantt: { days: days, todayIndex: todayIndex, rows: ganttRows },
      curve: curve,
      cost: cost,
      entries: entries,
      reports: reports,
      materialUses: materialUses,
      materialSummary: materialSummary,
      issues: issues,
      openIssues: issues.filter(function (x) { return x.status !== 'fixed'; }),
      acceptedAt: Number(b.acceptedAt) || 0,
      acceptBy: b.acceptBy || '',
      acceptNote: b.acceptNote || '',
      // v1.11：节点验收队列 + 竣工验收两段（提交申请 → 客户确认）
      acceptAppliedAt: Number(b.acceptAppliedAt) || 0,
      acceptedBy: b.acceptedBy || (b.acceptedAt ? (b.acceptBy || '') : ''),
      acceptConfirmNote: b.acceptConfirmNote || (b.acceptedAt && !b.acceptedBy ? (b.acceptNote || '') : ''),
      acceptRejectNote: b.acceptRejectNote || '',
      acceptQueue: nodes.filter(function (n) { return n.waitingAccept; }).map(function (n) {
        return { id: n.id, name: n.name, doneAt: n.doneAt, note: n.note, acceptNote: '', rejectNote: n.rejectNote };
      }),
      allNodesAccepted: nodes.length > 0 && nodes.every(function (n) { return Number(n.acceptAt) > 0; }),
      rates: { labor: laborRate, equipment: equipmentRate, material: materialRates }
    };
  }


  // 人民币大写（合同用）：整数部分按 4 位分组转大写，角分另算；0 → 零元整。
  function moneyUpper(v) {
    var n = Math.round((Number(v) || 0) * 100);
    if (!isFinite(n)) n = 0;
    var neg = n < 0;
    if (neg) n = -n;
    var dg = ['零', '壹', '贰', '叁', '肆', '伍', '陆', '柒', '捌', '玖'];
    var u = ['', '拾', '佰', '仟'];
    var big = ['', '万', '亿', '万亿'];
    var fen = n % 100;
    var yuan = (n - fen) / 100;
    function group4(x) {
      var out = '';
      var zero = false;
      for (var i = 3; i >= 0; i--) {
        var d = Math.floor(x / Math.pow(10, i)) % 10;
        if (d === 0) { if (out) zero = true; }
        else { if (zero) { out += '零'; zero = false; } out += dg[d] + u[i]; }
      }
      return out;
    }
    var groups = [];
    var x = yuan;
    while (x > 0) { groups.push(x % 10000); x = Math.floor(x / 10000); }
    var intTxt = '';
    for (var gi = groups.length - 1; gi >= 0; gi--) {
      var g = groups[gi];
      if (g === 0) continue;
      var gs = group4(g);
      if (intTxt && g < 1000) gs = '零' + gs;
      intTxt += gs + big[gi];
    }
    var out = yuan > 0 ? intTxt + '元' : '零元';
    var jiao = Math.floor(fen / 10), f = fen % 10;
    if (fen === 0) out += '整';
    else {
      if (yuan > 0 && jiao === 0) out += '零';
      if (jiao > 0) out += dg[jiao] + '角';
      if (f > 0) out += dg[f] + '分';
      else out += '整';
    }
    return (neg ? '负' : '') + out;
  }

  // v1.11：合同默认条款（生成合同时快照进 contract.terms，之后可在合同草稿里修改；旧合同没有 terms 时渲染端回落到这里）。
  function contractTerms(pendingCount) {
    return [
      '本合同价款为现场确认后的暂估确认价，不含 ' + pendingCount + ' 项仍待核查项目；待核查项目经现场确认后另行签订补充协议，多退少补。',
      '施工过程中如需增项、减项或变更材料，须经甲乙双方书面确认（含本系统内的变更记录）后方可施工，据实结算。',
      '因不可抗力、业主原因或现场条件变化导致工期延误的，工期相应顺延，双方应及时书面确认。',
      '工程所用材料以双方确认的采购清单为准（材料名 × 数量 × 单位），进场验收入场后方可使用。',
      '12 道标准工序全部完成并竣工验收后，双方办理交接；保修期与保修范围按国家相关规定及双方约定执行。'
    ];
  }

  B18.quote = {
    rows: rows,
    totals: totals,
    contractTerms: contractTerms,
    procurement: procurement,
    isOfficialTemplate: isOfficialTemplate,
    moneyUpper: moneyUpper,
    build: {
      newCode: newCode,
      nodesFor: nodesFor,
      makeBuild: makeBuild,
      view: buildView,
      ymd: ymd,
      dayOf: dayOf,
      addDays: addDays,
      validYmd: validYmd,
      defaultPlan: defaultPlan
    }
  };
})();

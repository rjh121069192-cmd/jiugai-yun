(function () {
  'use strict';

  var B18 = window.B18;

  function rank(step) {
    var i = B18.STEP_ORDER.indexOf(step);
    return i < 0 ? 0 : i;
  }

  function maxStep(a, b) {
    return rank(a) >= rank(b) ? a : b;
  }

  function hasScheme(name) {
    return typeof name === 'string' && Object.prototype.hasOwnProperty.call(B18.SCHEMES, name);
  }

  function colorName(id) {
    var c = B18.catalog.COLOR_BY_ID[id];
    return c ? c.name : id;
  }

  function makeEvent(type, text, meta) {
    var e = { type: type, at: Date.now(), text: String(text || '').slice(0, 160) };
    if (meta) e.meta = meta;
    return e;
  }

  function appendEvent(state, evt, coalesce) {
    var h = (state.history || []).slice();
    if (coalesce && h.length && evt.meta && evt.meta.itemId) {
      var last = h[h.length - 1];
      if (last && last.type === evt.type && last.meta && last.meta.itemId === evt.meta.itemId && evt.at - (last.at || 0) < 8000) {
        h[h.length - 1] = evt;
        return h.slice(-40);
      }
    }
    h.push(evt);
    return h.slice(-40);
  }

  // v1.5：每次提交都带上回退标签（事件文案，缺省用显式 label）；coalesce 操作沿用 history 的合并键。
  function commit(partial, evt, coalesce, label) {
    var s = B18.store.get();
    if (evt) partial.history = appendEvent(s, evt, coalesce);
    var key = coalesce && evt ? evt.type + (evt.meta && evt.meta.itemId ? ':' + evt.meta.itemId : '') : '';
    return B18.store.patch(partial, { label: evt ? evt.text : (label || '更新当前步骤'), coalesce: key });
  }

  function selectScheme(name) {
    if (!hasScheme(name)) return { ok: false, error: '请选择一版配色。' };
    var s = B18.store.get();
    if (s.scheme === name) return { ok: true };
    commit(
      { scheme: name, step: maxStep(s.step, 'design') },
      makeEvent('color_primary', '主色：' + colorName(name) + (B18.SCHEMES[name].official ? '（官方样例）' : '（演示色卡）'))
    );
    return { ok: true };
  }

  function toggleCompareColor(colorId) {
    if (!hasScheme(colorId)) return { ok: false, error: '没有这个颜色。' };
    var s = B18.store.get();
    var list = (s.compareColors || []).slice();
    var i = list.indexOf(colorId);
    if (i >= 0) {
      if (list.length <= 1) return { ok: false, error: '至少保留一个对比颜色。' };
      list.splice(i, 1);
    } else {
      if (list.length >= 3) return { ok: false, error: '最多同时对比 3 个颜色，先移除一个再加入。' };
      list.push(colorId);
    }
    B18.store.patch({ compareColors: list }, { label: (i >= 0 ? '对比色：移出 ' : '对比色：加入 ') + colorName(colorId) });
    return { ok: true };
  }

  // 收藏的色卡只影响配色工作室的筛选与显示，不改工程量与价格。
  function toggleFavorite(colorId) {
    if (!hasScheme(colorId)) return { ok: false, error: '没有这个颜色。' };
    var s = B18.store.get();
    var list = (s.favorites || []).slice();
    var i = list.indexOf(colorId);
    if (i >= 0) list.splice(i, 1); else list.push(colorId);
    B18.store.patch({ favorites: list }, { label: (i >= 0 ? '取消收藏：' : '收藏：') + colorName(colorId) });
    return { ok: true, favorited: i < 0 };
  }

  /* ---------- v1.3：风格 → 配色 / 改造范围 ---------- */

  // 选风格只是筛选与推荐：设置 styleId、把对比条换成该风格前 3 色；不改工程量与价格。
  function selectStyle(styleId) {
    var byId = B18.catalog.STYLE_BY_ID;
    var style = byId[styleId];
    if (!style) return { ok: false, error: '没有这个风格。' };
    var s = B18.store.get();
    if (styleId === 'official' && !B18.quote.isOfficialTemplate(s)) {
      return { ok: false, error: '官方样例配色只在官方样例模板下可选。' };
    }
    if (s.styleId === styleId) return { ok: true };
    commit(
      { styleId: styleId, compareColors: style.colors.slice(0, 3), step: maxStep(s.step, 'design') },
      makeEvent('style_selected', '风格：' + style.name + '（推荐 ' + style.colors.length + ' 色）')
    );
    return { ok: true };
  }

  function scopeItemFromDef(def) {
    if (def.code) {
      return {
        itemId: def.code, name: def.name, categoryId: def.categoryId || 'mep',
        qty: def.qty, unit: def.unit || '项', note: def.note || '改造范围 · 示例数量',
        tags: (def.tags || []).slice(0, 6), materialName: def.materialName || (def.name + '材料'), origin: 'scope'
      };
    }
    var lib = B18.catalog.ITEM_BY_ID[def.itemId];
    if (!lib) return null;
    return {
      itemId: lib.id, name: lib.name, categoryId: lib.categoryId,
      qty: def.qty, unit: lib.defaultUnit, note: def.note || '改造范围 · 示例数量',
      tags: lib.tags.slice(0, 4), materialName: lib.materialName, origin: 'scope'
    };
  }

  function makeScopeItems(defs) {
    var stamp = Date.now().toString(36);
    var items = [];
    defs.forEach(function (def, i) {
      var it = scopeItemFromDef(def);
      if (!it) return;
      it.id = 'sc-' + stamp + '-' + (i + 1);
      it.price = null;
      it.createdAt = Date.now();
      items.push(it);
    });
    return items;
  }

  // 按「改造范围」生成清单（数量示例、单价留空=待核价）。切范围等同换方案：清空流程与官方改写。
  // sel: {kind:'official'} | {kind:'whole', level, pack} | {kind:'partial', room, extent:'redo'|'part', parts:[ids]}
  function applyScope(sel) {
    var p = sel || {};
    var s = B18.store.get();
    if (p.kind === 'official') return switchTemplate('official');
    var cat = B18.catalog.SCOPES;
    var scope = null;
    var defs = [];
    if (p.kind === 'whole') {
      var lv = null, pk = null;
      cat.whole.levels.forEach(function (x) { if (x.id === p.level) lv = x; });
      cat.whole.packs.forEach(function (x) { if (x.id === p.pack) pk = x; });
      if (!lv) return { ok: false, error: '请选择翻新程度（轻改 / 标准 / 深度）。' };
      if (!pk) return { ok: false, error: '请选择承包方式（半包 / 全包）。' };
      defs = lv.items;
      scope = { kind: 'whole', level: lv.id, pack: pk.id, parts: [], label: '整屋全改 · ' + lv.name + ' · ' + pk.name, pricing: 'area', refs: lv.refs, at: Date.now() };
    } else if (p.kind === 'partial') {
      var room = null;
      cat.partial.rooms.forEach(function (r) { if (r.id === p.room) room = r; });
      if (!room) return { ok: false, error: '请选择要改的空间（厨房 / 卫生间 / 卧室 / 客厅）。' };
      if (p.extent !== 'redo' && p.extent !== 'part') return { ok: false, error: '请选择整间重做，还是只改一部分。' };
      if (p.extent === 'redo') {
        defs = room.redo.items;
        scope = {
          kind: 'partial', room: room.id, extent: 'redo', parts: [], label: '局部改 · ' + room.name + ' · 整间重做',
          pricing: (room.id === 'kitchen' || room.id === 'bath') ? 'room' : 'item', refs: room.redo.refs, at: Date.now()
        };
      } else {
        var picked = [];
        (Array.isArray(p.parts) ? p.parts : []).forEach(function (id) {
          if (picked.indexOf(id) < 0) picked.push(id);
        });
        var valid = [];
        var labels = [];
        picked.forEach(function (id) {
          room.parts.forEach(function (x) { if (x.id === id) { valid.push(id); labels.push(x.label); } });
        });
        if (!valid.length) return { ok: false, error: '「只改一部分」至少要勾 1 个项目。' };
        valid.forEach(function (id) {
          var part = null;
          room.parts.forEach(function (x) { if (x.id === id) part = x; });
          defs.push({ itemId: part.id, qty: part.qty, note: part.label + ' · 示例数量' });
        });
        var short = labels.slice(0, 2).join('、') + (labels.length > 2 ? ' 等 ' + labels.length + ' 项' : '');
        scope = {
          kind: 'partial', room: room.id, extent: 'part', parts: valid,
          label: '局部改 · ' + room.name + ' · 只改一部分（' + short + '）', pricing: 'item', refs: [], at: Date.now()
        };
      }
    } else {
      return { ok: false, error: '请选择改造范围：整屋全改或局部改。' };
    }

    var items = makeScopeItems(defs);
    if (!items.length) return { ok: false, error: '这个范围没有可生成的清单项。' };
    var hist = appendEvent(s, makeEvent('scope_applied', '改造范围：' + scope.label + '（演示 · 清单 ' + items.length + ' 项，单价待核价）', { templateId: 'scope' }));
    B18.store.replace({
      templateId: 'scope',
      step: 'scope',
      scope: scope,
      // 官方样例风格只属于官方模板；其它风格偏好保留。
      styleId: s.styleId === 'official' ? null : s.styleId,
      appointment: null,
      apptPrep: [],
      onsiteConfirmed: false,
      onsiteNote: '',
      onsiteInfo: { date: '', weather: '', people: '', startDate: '' },
      onsiteChecks: {},
      onsiteMeasures: [],
      onsiteIssues: [],
      onsiteSign: { owner: '', inspector: '', agreed: false },
      onsiteReport: null,
      journal: [],
      order: null,
      build: null,
      customItems: items,
      officialEdits: {},
      history: hist
    }, { label: '切换改造范围：' + scope.label });
    return { ok: true, label: scope.label };
  }

  /* ---------- 咨询：需求采集与已读进度 ---------- */

  var CONSULT_OPTIONS = {
    residents: ['yes', 'no', 'sometimes'],
    floor: ['keep', 'replace', 'none'],
    deadline: ['friday', 'twoweeks', 'flexible']
  };

  // 只接受三组固定选项；传 null / 空串表示清除该题回答。
  function saveConsult(patch) {
    var s = B18.store.get();
    var cur = (s.consult && s.consult.answers) || {};
    var next = {};
    Object.keys(CONSULT_OPTIONS).forEach(function (k) {
      if (typeof cur[k] === 'string' && CONSULT_OPTIONS[k].indexOf(cur[k]) >= 0) next[k] = cur[k];
    });
    Object.keys(patch || {}).forEach(function (k) {
      if (!Object.prototype.hasOwnProperty.call(CONSULT_OPTIONS, k)) return;
      var v = patch[k];
      if (v === null || v === '') { delete next[k]; return; }
      if (typeof v === 'string' && CONSULT_OPTIONS[k].indexOf(v) >= 0) next[k] = v;
    });
    commit({ consult: { answers: next, at: Date.now() } }, null, false, '更新咨询需求');
    return { ok: true, answers: next };
  }

  // 已读问题只记下标（0..11），最多 12 条；不写历史，避免刷屏。
  function markLearned(flat) {
    var n = Number(flat);
    if (!isFinite(n) || Math.floor(n) !== n || n < 0 || n >= 12) return { ok: false };
    var s = B18.store.get();
    var list = (s.learned || []).slice();
    if (list.indexOf(n) >= 0) return { ok: true };
    list.push(n);
    B18.store.patch({ learned: list }, { label: '已读问答：第 ' + (n + 1) + ' 题' });
    return { ok: true };
  }

  /* ---------- 预约：更多字段、编号、上门前准备 ---------- */

  var PHONE_RE = /^1[3-9]\d{9}$/;
  var APPT_PREP_IDS = ['floor', 'passage', 'belongings', 'window', 'contact'];

  function generateEstimate() {
    var s = B18.store.get();
    // v1.7：局部改不选风格配色，不要求已选主色；整屋全改与官方样例仍要先选定一版主色。
    var partial = !!(B18.isPartialScope && B18.isPartialScope(s));
    if (!partial && !s.scheme) return { ok: false, error: '先选择一版配色，再生成暂估单。' };
    var was = rank(s.step) >= rank('estimate');
    var t = B18.quote.totals(s);
    var text = B18.quote.isOfficialTemplate(s)
      ? '生成暂估单：官方样例 ' + t.officialTotal + ' 元，待核 ' + t.officialPending + ' 项'
      : '生成暂估单：演示合计 ' + t.total + ' 元，待核 ' + t.pendingCount + ' 项';
    commit({ step: maxStep(s.step, 'estimate') }, was ? null : makeEvent('estimate_created', text), false, '生成暂估单');
    return { ok: true };
  }

  function bookAppointment(payload) {
    var p = payload || {};
    var date = String(p.date || '').trim();
    var slot = String(p.slot || '').trim();
    var address = String(p.address || '').trim();
    var contact = String(p.contact || '').trim();
    var note = String(p.note || '').trim();
    var phone = String(p.phone == null ? '' : p.phone).replace(/[\s-]/g, '');
    var houseType = String(p.houseType == null ? '' : p.houseType).trim().slice(0, 20);
    var area = p.area === '' || p.area == null ? null : Number(p.area);
    var residents = String(p.residents == null ? '' : p.residents).trim().slice(0, 12);
    var keepFloor = p.keepFloor === true;
    var deadline = String(p.deadline == null ? '' : p.deadline).trim().slice(0, 16);
    if (!date) return { ok: false, error: '请选择上门日期。' };
    if (!slot) return { ok: false, error: '请选择时段。' };
    if (!address) return { ok: false, error: '请填写上门地址。' };
    if (!contact) return { ok: false, error: '请填写联系人。' };
    if (phone && !PHONE_RE.test(phone)) return { ok: false, error: '手机号格式不对：请填 11 位手机号，或留空。' };
    if (area !== null && (!isFinite(area) || area <= 0 || area > 2000)) return { ok: false, error: '房屋面积请填写 0–2000 之间的数字（选填）。' };
    var s = B18.store.get();
    var prev = s.appointment || null;
    var code = (prev && prev.code) || ('YY-' + date.replace(/-/g, '') + '-' + String(1000 + (Date.now() % 9000)));
    commit(
      {
        appointment: {
          date: date, slot: slot, address: address, contact: contact, note: note.slice(0, 300),
          phone: phone, houseType: houseType, area: area, residents: residents, keepFloor: keepFloor, deadline: deadline,
          code: code, createdAt: (prev && prev.createdAt) || Date.now(),
          status: 'pending', confirmedAt: 0, confirmedBy: ''
        },
        step: maxStep(s.step, 'appointment')
      },
      makeEvent('appointment_booked', (prev ? '修改预约（演示）：' : '预约现场核查（演示）：') + date + ' ' + slot + ' · ' + code)
    );
    return { ok: true, code: code };
  }

  function cancelAppointment() {
    var s = B18.store.get();
    if (!s.appointment) return { ok: true };
    commit({ appointment: null, apptPrep: [] }, makeEvent('appointment_cancelled', '取消预约（演示）'));
    return { ok: true };
  }

  function toggleApptPrep(id) {
    if (APPT_PREP_IDS.indexOf(id) < 0) return { ok: false, error: '没有这个准备项。' };
    var s = B18.store.get();
    var list = (s.apptPrep || []).slice();
    var i = list.indexOf(id);
    if (i >= 0) list.splice(i, 1); else list.push(id);
    B18.store.patch({ apptPrep: list }, { label: '上门准备：' + (i >= 0 ? '取消 ' : '勾选 ') + id });
    return { ok: true, checked: i < 0 };
  }

  // v1.9：现场核查三步——① 工程管家录入并出具核查单（issueOnsiteReport，只生成预览，不改报价）
  // → ② 双方确认（setOnsiteSign：业主 / 委托人与现场核查人留名 + 勾选已说明）→ ③ 工程管家确认并更新报价
  // （confirmOnsite：写 officialEdits.repair、生成施工单、报价才变）。缺任何一步都返回 ok:false 并写明缺什么。
  function confirmOnsite() {
    var s = B18.store.get();
    if (s.onsiteConfirmed) return { ok: true };
    var report = s.onsiteReport;
    if (!report) return { ok: false, error: '请先由工程管家出具核查内容，双方确认后再更新报价。' };
    var sign = s.onsiteSign || {};
    var missing = [];
    if (!sign.owner) missing.push('待业主 / 委托人确认');
    if (!sign.inspector) missing.push('待现场核查人确认');
    if (sign.agreed !== true) missing.push('未勾选「已说明」');
    if (missing.length) return { ok: false, error: '双方确认未完成：' + missing.join('、') };

    var official = B18.quote.isOfficialTemplate(s);
    var patch = { onsiteConfirmed: true, step: maxStep(s.step, 'onsite') };
    var historyText;
    if (official) {
      var repair = report.repair || { qty: 3, price: 40, amount: 120 };
      var qty = Number(repair.qty), price = Number(repair.price);
      if (!isFinite(qty) || qty <= 0) return { ok: false, error: '修补面积需要是大于 0 的数字。' };
      if (!isFinite(price) || price <= 0) return { ok: false, error: '修补单价需要是大于 0 的数字。' };
      qty = Math.round(qty * 100) / 100;
      price = Math.round(price * 100) / 100;
      var amount = Math.round(qty * price * 100) / 100;
      if (qty !== 3 || price !== 40) {
        var edits = Object.assign({}, s.officialEdits || {});
        edits.repair = Object.assign({}, edits.repair || {}, { qty: qty, price: price });
        patch.officialEdits = edits;
      }
      historyText = '双方确认 · 更新报价：' + report.quoteBefore + ' → ' + report.quoteAfter + ' · ' + qty + '㎡ × ' + price + ' 元 = ' + amount + ' 元';
    } else {
      historyText = '双方确认 · 更新报价：' + report.quoteBefore + ' → ' + report.quoteAfter + '（扩展模板不自动加价）';
    }
    if (report.note) patch.onsiteNote = report.note;

    // 双方确认 → 施工单：订单缺省时自动补一张；采购项由已定价的清单行派生。
    var probe = Object.assign({}, s, patch, { onsiteConfirmed: true });
    var order = s.order;
    if (!order) {
      // v1.10：还没下单、暂估合计又是 ¥0（扩展模板单价没填）→ 不自动补 0 元订单，先回去填单价。
      var probeTotal = Math.round(B18.quote.totals(probe).total * 100) / 100;
      if (!(probeTotal > 0)) return { ok: false, error: '暂估合计为 ¥0：请先在暂估单给项目填单价（或先确认下单），再做「双方确认并更新报价」。' };
      order = { code: B18.quote.build.newCode('DD'), at: Date.now(), total: probeTotal };
      patch.order = order;
    }
    patch.build = B18.quote.build.makeBuild(probe, { orderCode: order.code });
    patch.onsiteReport = Object.assign({}, report, {
      confirmedAt: Date.now(),
      confirmedBy: (B18.session && B18.session.name) || '工程管家'
    });

    commit(
      patch,
      makeEvent('onsite_confirmed', historyText + ' · 施工单 ' + patch.build.code)
    );
    return { ok: true };
  }

  /* ---------- v1.4：下单 / 施工（采购项 → 进场 → 节点 → 进度） ---------- */

  function cloneBuild(b) {
    return JSON.parse(JSON.stringify(b));
  }

  // 客户下单：冻结当前暂估（单号 DD-YYYYMMDD-NNNN + 下单金额）；重复点击幂等。
  function placeOrder() {
    var s = B18.store.get();
    if (s.order) return { ok: true, code: s.order.code };
    var t = B18.quote.totals(s);
    // v1.10：合计为 ¥0 时不许下单 —— 否则 order.total 冻结成 0，合同金额 / 付款节点 / 采购项全是 0。
    if (!(Number(t.total) > 0)) return { ok: false, error: '暂估合计为 ¥0：请先在暂估单给项目填单价（或加一个已定价的项目），再确认下单。' };
    var code = B18.quote.build.newCode('DD');
    var order = { code: code, at: Date.now(), total: Math.round(t.total * 100) / 100 };
    commit({ order: order }, makeEvent('order_placed', '确认下单：' + code + ' · 暂估 ' + order.total + ' 元'));
    return { ok: true, code: code };
  }

  // v1.10：0 元订单补价。下单时合计为 ¥0（扩展模板的单价留空）的订单，客户在暂估单把单价填好之后，
  // 由客户把下单金额更新为当前暂估；只对「还没有合同、下单金额 ≤ 0」的订单开放，
  // 官方样例「下单 960 冻结、确认后 1,080 不回写」的口径不动。
  function refreshOrder() {
    var s = B18.store.get();
    if (!s.order) return { ok: false, error: '还没有下单，直接点「确认下单」即可。' };
    if (s.contract) return { ok: false, error: '合同已生成，下单金额已冻结，不能再改。' };
    var was = Number(s.order.total) || 0;
    if (was > 0) return { ok: true, code: s.order.code, total: was, unchanged: true };
    var t = B18.quote.totals(s);
    var now = Math.round(Number(t.total) * 100) / 100;
    if (!(now > 0)) return { ok: false, error: '暂估合计还是 ¥0：先在暂估单给项目填单价。' };
    var order = { code: s.order.code, at: s.order.at || Date.now(), total: now };
    commit({ order: order }, makeEvent('order_refreshed', '更新下单金额：¥' + was + ' → ¥' + now + ' · ' + order.code));
    return { ok: true, code: order.code, total: now, from: was };
  }

  function findPurchase(b, id) {
    var item = null;
    b.purchase.forEach(function (p) { if (p.id === id) item = p; });
    return item;
  }

  // 采购项状态机：todo 待采购 → ordered 已下单 → arrived 已到货 → accepted 已进场；只能逐级推进，不可回退。
  function orderPurchase(id) {
    var s = B18.store.get();
    if (!s.build) return { ok: false, error: '现场确认后才会生成施工单。' };
    var b = cloneBuild(s.build);
    var item = findPurchase(b, id);
    if (!item) return { ok: false, error: '没有找到这条采购项。' };
    if (item.status !== 'todo') return { ok: false, error: '「' + item.material + '」已经下过单了。' };
    item.status = 'ordered';
    item.orderedAt = Date.now();
    commit({ build: b }, makeEvent('purchase_ordered', '已下单：' + item.material));
    return { ok: true };
  }

  // arrivedQty：已下单时是本次到货的累计数量（省略 = 采购量全额到货）；
  // 已到货但短少时，再调一次表示「本次补到」，累加到 arrivedQty，补足后验收才放行。
  function receivePurchase(id, arrivedQty) {
    var s = B18.store.get();
    if (!s.build) return { ok: false, error: '现场确认后才会生成施工单。' };
    var b = cloneBuild(s.build);
    var item = findPurchase(b, id);
    if (!item) return { ok: false, error: '没有找到这条采购项。' };
    if (item.status === 'todo') return { ok: false, error: '先下单，再登记到货。' };
    if (item.status === 'accepted') return { ok: false, error: '这条采购项已经验收入场了。' };
    var adding = item.status === 'arrived';
    var raw = arrivedQty;
    if (!adding && (raw === undefined || raw === null || raw === '')) raw = item.qty;
    if (raw === undefined || raw === null || raw === '' || !isFinite(Number(raw))) {
      return { ok: false, error: adding ? '填写本次补到的数量（' + item.unit + '）。' : '到货数量需要是大于 0 的数字。' };
    }
    var qty = Number(raw);
    if (!isFinite(qty) || qty <= 0) {
      return { ok: false, error: adding ? '本次补到的数量需要大于 0。' : '到货数量需要是大于 0 的数字。' };
    }
    qty = Math.round(qty * 100) / 100;
    if (!adding) {
      if (qty > item.qty) return { ok: false, error: '到货数量不能超过采购数量（' + item.qty + ' ' + item.unit + '）。' };
      item.status = 'arrived';
      item.arrivedAt = Date.now();
      item.arrivedQty = qty;
      commit({ build: b }, makeEvent('purchase_arrived', '已到货：' + item.material + ' ' + qty + ' ' + item.unit + (qty < item.qty ? '（缺 ' + (Math.round((item.qty - qty) * 100) / 100) + '）' : '')));
      return { ok: true };
    }
    var have = Number(item.arrivedQty) || 0;
    if (have >= item.qty) return { ok: false, error: '「' + item.material + '」已经到齐了，直接验收入场。' };
    var room = Math.round((item.qty - have) * 100) / 100;
    if (qty > room) return { ok: false, error: '本次补到不能超过还差的 ' + room + ' ' + item.unit + '。' };
    item.arrivedQty = Math.round((have + qty) * 100) / 100;
    item.arrivedAt = Date.now();
    commit({ build: b }, makeEvent('purchase_arrived', '补登记到货：' + item.material + ' +' + qty + ' ' + item.unit + '，累计 ' + item.arrivedQty + ' / ' + item.qty));
    return { ok: true };
  }

  // 验收入场：只有已到货且实到 >= 采购量才通过；通过后所在节点才可能可开工。
  function acceptPurchase(id) {
    var s = B18.store.get();
    if (!s.build) return { ok: false, error: '现场确认后才会生成施工单。' };
    var b = cloneBuild(s.build);
    var item = findPurchase(b, id);
    if (!item) return { ok: false, error: '没有找到这条采购项。' };
    if (item.status === 'todo' || item.status === 'ordered') return { ok: false, error: '先登记到货，再验收入场。' };
    if (item.status === 'accepted') return { ok: false, error: '这条采购项已经验收入场了。' };
    if (item.arrivedQty == null || item.arrivedQty < item.qty) {
      var short = Math.round((item.qty - (item.arrivedQty || 0)) * 100) / 100;
      return { ok: false, error: '到货数量不足（缺 ' + short + ' ' + item.unit + '），不能验收入场。' };
    }
    item.status = 'accepted';
    item.acceptedAt = Date.now();
    commit({ build: b }, makeEvent('purchase_accepted', '已验收入场：' + item.material));
    return { ok: true };
  }

  // 开始施工：前一节点已完成，且本节点全部采购项已进场（ready 由 calc.build.view 派生）。
  function startNode(id) {
    var s = B18.store.get();
    if (!s.build) return { ok: false, error: '现场确认后才会生成施工单。' };
    var view = B18.quote.build.view(s);
    var vnode = null;
    view.nodes.forEach(function (n) { if (n.id === id) vnode = n; });
    if (!vnode) return { ok: false, error: '没有找到这个施工节点。' };
    if (vnode.status !== 'todo') return { ok: false, error: '「' + vnode.name + '」' + (vnode.status === 'doing' ? '已经在施工中。' : '已经完成了。') };
    if (!vnode.ready) return { ok: false, error: '还不能开始「' + vnode.name + '」：' + vnode.reasons.join('；') };
    var b = cloneBuild(s.build);
    b.nodes.forEach(function (n) { if (n.id === id) { n.status = 'doing'; n.startedAt = Date.now(); n.progress = 0; n.doneItems = []; } });
    commit({ build: b }, makeEvent('node_started', '开始施工：' + vnode.name));
    return { ok: true };
  }

  // 完成节点：只能从 doing → done；最后一个节点完成即写 finishedAt（进度 100%）。
  function finishNode(id) {
    var s = B18.store.get();
    if (!s.build) return { ok: false, error: '现场确认后才会生成施工单。' };
    var b = cloneBuild(s.build);
    var node = null;
    b.nodes.forEach(function (n) { if (n.id === id) node = n; });
    if (!node) return { ok: false, error: '没有找到这个施工节点。' };
    if (node.status !== 'doing') return { ok: false, error: node.status === 'done' ? '「' + node.name + '」已经完成了。' : '先开始「' + node.name + '」，再完成它。' };
    node.status = 'done';
    node.doneAt = Date.now();
    node.progress = 100;
    var allDone = b.nodes.every(function (n) { return n.status === 'done'; });
    if (allDone) b.finishedAt = Date.now();
    commit({ build: b }, makeEvent('node_done', '完成节点：' + node.name + (allDone ? ' · 已完工' : '')));
    return { ok: true, finished: allDone };
  }

  function addJournal(text) {
    var s = B18.store.get();
    if (!s.onsiteConfirmed) return { ok: false, error: '确认现场核查后才能记录施工日志。' };
    var t = String(text == null ? '' : text).trim().slice(0, 200);
    if (!t) return { ok: false, error: '请先写这条日志的内容。' };
    var list = (s.journal || []).slice(-19);
    list.push({ at: Date.now(), text: t });
    commit({ journal: list }, makeEvent('journal_added', '施工日志：' + t.slice(0, 60)));
    return { ok: true };
  }

  /* ---------- v1.5：现场核查扩展（信息 / 核查表 / 实测 / 待整改 / 双方确认） ---------- */

  var ONSITE_WEATHER_IDS = ['', 'sunny', 'cloudy', 'rain', 'snow', 'other'];
  var CHECK_STATUS_IDS = ['', 'ok', 'fix', 'na'];
  var REPORT_WEATHER_IDS = ['sunny', 'cloudy', 'rain', 'snow', 'other'];
  var ISSUE_LEVEL_IDS = ['normal', 'important', 'urgent'];
  var CHECK_NAMES = {};
  (B18.catalog.ONSITE_CHECKS || []).forEach(function (c) { CHECK_NAMES[c.id] = c.name; });
  var CHECK_LABELS = { '': '待记录', ok: '正常', fix: '需处理', na: '不涉及' };
  var ISSUE_LEVEL_LABELS = { normal: '一般', important: '重要', urgent: '紧急' };

  function hasKey(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }

  function makeId(prefix, list) {
    var arr = list || [];
    var n = arr.length + 1;
    var id = prefix + '-' + Date.now().toString(36) + '-' + n;
    while (arr.some(function (x) { return x.id === id; })) { n += 1; id = prefix + '-' + Date.now().toString(36) + '-' + n; }
    return id;
  }

  function ymOrEmpty(v) {
    var s = String(v == null ? '' : v).trim();
    if (!s) return '';
    return B18.quote.build.validYmd(s) ? s : null;
  }

  var ONSITE_INFO_LABEL = { date: '核查日期', weather: '天气', people: '在场人员', startDate: '可施工日期' };

  // v1.9：核查单出具后现场记录锁定，改了会使已出具的核查单失真——必须先撤回重出。
  var ONSITE_LOCK_MSG = '核查单已出具，需先撤回重出才能修改。';
  // 出具后、确认前锁定；确认后施工阶段仍可把待整改问题标为已整改（进度页签的原有能力）。
  function onsiteLocked(s) { return !!(s && s.onsiteReport && !s.onsiteConfirmed); }

  function setOnsiteInfo(patch) {
    var p = patch || {};
    var s = B18.store.get();
    if (onsiteLocked(s)) return { ok: false, error: ONSITE_LOCK_MSG };
    var cur = s.onsiteInfo || { date: '', weather: '', people: '', startDate: '' };
    var next = { date: cur.date, weather: cur.weather, people: cur.people, startDate: cur.startDate };
    var touched = [];
    if (Object.prototype.hasOwnProperty.call(p, 'date')) {
      var d = ymOrEmpty(p.date);
      if (d === null) return { ok: false, error: '核查日期格式应为 YYYY-MM-DD。' };
      next.date = d; touched.push('date');
    }
    if (Object.prototype.hasOwnProperty.call(p, 'weather')) {
      if (ONSITE_WEATHER_IDS.indexOf(p.weather) < 0) return { ok: false, error: '没有这个天气选项。' };
      next.weather = p.weather; touched.push('weather');
    }
    if (Object.prototype.hasOwnProperty.call(p, 'people')) {
      next.people = String(p.people == null ? '' : p.people).trim().slice(0, 40); touched.push('people');
    }
    if (Object.prototype.hasOwnProperty.call(p, 'startDate')) {
      var sd = ymOrEmpty(p.startDate);
      if (sd === null) return { ok: false, error: '可施工日期格式应为 YYYY-MM-DD。' };
      next.startDate = sd; touched.push('startDate');
    }
    if (!touched.length) return { ok: true };
    if (next.date === cur.date && next.weather === cur.weather && next.people === cur.people && next.startDate === cur.startDate) return { ok: true };
    B18.store.patch({ onsiteInfo: next }, { label: '现场信息：' + touched.map(function (k) { return ONSITE_INFO_LABEL[k]; }).join('、'), coalesce: 'onsite-info:' + touched.join(',') });
    return { ok: true };
  }

  function setOnsiteCheck(id, patch) {
    if (!CHECK_NAMES[id]) return { ok: false, error: '没有这个核查项。' };
    var s = B18.store.get();
    if (onsiteLocked(s)) return { ok: false, error: ONSITE_LOCK_MSG };
    var cur = (s.onsiteChecks && s.onsiteChecks[id]) || { status: '', note: '' };
    var next = { status: cur.status, note: cur.note };
    var p = patch || {};
    var label = '';
    if (Object.prototype.hasOwnProperty.call(p, 'status')) {
      if (CHECK_STATUS_IDS.indexOf(p.status) < 0) return { ok: false, error: '核查结论只能是 正常 / 需处理 / 不涉及。' };
      next.status = p.status;
      label = '核查结论：' + CHECK_NAMES[id] + ' → ' + CHECK_LABELS[p.status];
    }
    if (Object.prototype.hasOwnProperty.call(p, 'note')) {
      next.note = String(p.note == null ? '' : p.note).trim().slice(0, 80);
      if (!label) label = '核查备注：' + CHECK_NAMES[id];
    }
    if (next.status === cur.status && next.note === cur.note) return { ok: true };
    var all = Object.assign({}, s.onsiteChecks || {});
    if (!next.status && !next.note) delete all[id]; else all[id] = next;
    B18.store.patch({ onsiteChecks: all }, { label: label, coalesce: 'onsite-check:' + id });
    return { ok: true };
  }

  function addSiteMeasure(payload) {
    var p = payload || {};
    var s = B18.store.get();
    if (onsiteLocked(s)) return { ok: false, error: ONSITE_LOCK_MSG };
    var list = (s.onsiteMeasures || []).slice();
    if (list.length >= 12) return { ok: false, error: '现场实测最多记录 12 条。' };
    var name = String(p.name == null ? '' : p.name).trim();
    if (!name) return { ok: false, error: '请填写实测项目名称。' };
    var qty = Number(p.qty);
    if (p.qty === '' || p.qty == null || !isFinite(qty) || qty <= 0 || qty > 1000000) return { ok: false, error: '实测数量需要是大于 0 的数字。' };
    var unit = String(p.unit == null ? '' : p.unit).trim();
    if (B18.catalog.UNITS.indexOf(unit) < 0) unit = '项';
    var item = { id: makeId('om', list), name: name.slice(0, 20), qty: Math.round(qty * 100) / 100, unit: unit, note: String(p.note == null ? '' : p.note).trim().slice(0, 60) };
    list.push(item);
    commit({ onsiteMeasures: list }, makeEvent('site_measure_added', '现场实测：' + item.name + ' ' + item.qty + ' ' + item.unit));
    return { ok: true, id: item.id };
  }

  function removeSiteMeasure(id) {
    var s = B18.store.get();
    if (onsiteLocked(s)) return { ok: false, error: ONSITE_LOCK_MSG };
    var target = null;
    var list = (s.onsiteMeasures || []).filter(function (x) { if (x.id === id) { target = x; return false; } return true; });
    if (!target) return { ok: false, error: '没有找到这条实测记录。' };
    commit({ onsiteMeasures: list }, makeEvent('site_measure_removed', '移除现场实测：' + target.name));
    return { ok: true };
  }

  function addSiteIssue(payload) {
    var p = payload || {};
    var s = B18.store.get();
    if (onsiteLocked(s)) return { ok: false, error: ONSITE_LOCK_MSG };
    var list = (s.onsiteIssues || []).slice();
    if (list.length >= 10) return { ok: false, error: '待整改问题最多记录 10 条。' };
    var title = String(p.title == null ? '' : p.title).trim();
    if (!title) return { ok: false, error: '请填写问题描述。' };
    var level = ISSUE_LEVEL_IDS.indexOf(p.level) >= 0 ? p.level : 'normal';
    var item = {
      id: makeId('oi', list), title: title.slice(0, 40),
      place: String(p.place == null ? '' : p.place).trim().slice(0, 30),
      level: level, note: String(p.note == null ? '' : p.note).trim().slice(0, 120),
      status: 'open', at: Date.now(), fixedAt: 0
    };
    list.push(item);
    commit({ onsiteIssues: list }, makeEvent('site_issue_added', '现场问题：' + item.title + '（' + ISSUE_LEVEL_LABELS[level] + '）'));
    return { ok: true, id: item.id };
  }

  function setSiteIssueStatus(id, status) {
    if (status !== 'open' && status !== 'fixed') return { ok: false, error: '状态只能是待整改或已整改。' };
    var s = B18.store.get();
    if (onsiteLocked(s)) return { ok: false, error: ONSITE_LOCK_MSG };
    var list = (s.onsiteIssues || []).map(function (x) { return Object.assign({}, x); });
    var target = null;
    list.forEach(function (x) { if (x.id === id) target = x; });
    if (!target) return { ok: false, error: '没有找到这条现场问题。' };
    if (target.status === status) return { ok: true };
    target.status = status;
    target.fixedAt = status === 'fixed' ? Date.now() : 0;
    commit({ onsiteIssues: list }, makeEvent(status === 'fixed' ? 'site_issue_fixed' : 'site_issue_reopened', (status === 'fixed' ? '现场问题已整改：' : '现场问题重新打开：') + target.title));
    return { ok: true };
  }

  function removeSiteIssue(id) {
    var s = B18.store.get();
    if (onsiteLocked(s)) return { ok: false, error: ONSITE_LOCK_MSG };
    var target = null;
    var list = (s.onsiteIssues || []).filter(function (x) { if (x.id === id) { target = x; return false; } return true; });
    if (!target) return { ok: false, error: '没有找到这条现场问题。' };
    commit({ onsiteIssues: list }, makeEvent('site_issue_removed', '移除现场问题：' + target.title));
    return { ok: true };
  }

  var ONSITE_SIGN_LABEL = { owner: '业主 / 委托人', inspector: '现场核查人', agreed: '已说明' };

  function emptyOnsiteSign() {
    return { owner: '', inspector: '', agreed: false, ownerAt: 0, inspectorAt: 0 };
  }

  // 当前模板要填的核查表行：官方样例 8 行（含 officialOnly），扩展模板 4 行。
  function onsiteCheckRows(official) {
    return (B18.catalog.ONSITE_CHECKS || []).filter(function (c) { return official || !c.officialOnly; });
  }

  // 官方修补面积 / 单价：优先用官方改写里已保存的值，否则用默认 3㎡ × 40 元。
  function officialRepairDefaults(s) {
    var e = (s.officialEdits && s.officialEdits.repair) || {};
    var qty = e.qty != null && isFinite(Number(e.qty)) && Number(e.qty) > 0 ? Number(e.qty) : 3;
    var price = e.price != null && isFinite(Number(e.price)) && Number(e.price) > 0 ? Number(e.price) : 40;
    return { qty: qty, price: price };
  }

  // v1.9 第②步：工程管家出具核查单。快照锁定当前核查结论 / 实测 / 待整改 / 报价调整，
  // 只生成预览与 HC 单号，不改报价、不生成施工单；旧签字清空等待双方重新确认。
  // options：{ repairQty, repairPrice, note, by } 均可省略。
  function issueOnsiteReport(options) {
    var s = B18.store.get();
    if (s.onsiteConfirmed) return { ok: false, error: '现场核查已确认，不能再修改核查单。' };
    if (s.onsiteReport) return { ok: true, code: s.onsiteReport.code, already: true };
    var official = B18.quote.isOfficialTemplate(s);
    var opts = options && typeof options === 'object' ? options : {};
    var rows = onsiteCheckRows(official);
    var missing = [];
    rows.forEach(function (c) {
      var v = (s.onsiteChecks && s.onsiteChecks[c.id]) || {};
      if (!v.status) missing.push(c.name);
    });
    if (missing.length) {
      return { ok: false, error: '还有 ' + missing.length + ' 项核查表未记录结论：' + missing.slice(0, 4).join('、') + (missing.length > 4 ? ' 等' : '') };
    }
    var repair = null;
    var amount = 0;
    if (official) {
      var defs = officialRepairDefaults(s);
      var qty = opts.repairQty != null && opts.repairQty !== '' ? Number(opts.repairQty) : defs.qty;
      var price = opts.repairPrice != null && opts.repairPrice !== '' ? Number(opts.repairPrice) : defs.price;
      if (!isFinite(qty) || qty <= 0) return { ok: false, error: '修补面积需要是大于 0 的数字。' };
      if (!isFinite(price) || price <= 0) return { ok: false, error: '修补单价需要是大于 0 的数字。' };
      qty = Math.round(qty * 100) / 100;
      price = Math.round(price * 100) / 100;
      amount = Math.round(qty * price * 100) / 100;
      repair = { qty: qty, price: price, amount: amount };
    }
    var totals = B18.quote.totals(s);
    var quoteBefore = Math.round(totals.total * 100) / 100;
    var quoteAfter = official ? Math.round((quoteBefore + amount) * 100) / 100 : quoteBefore;
    var info = s.onsiteInfo || {};
    var appt = s.appointment || {};
    var note = String(opts.note == null ? '' : opts.note).trim().slice(0, 200);
    var by = String(opts.by == null ? '' : opts.by).trim().slice(0, 30) || (B18.session && B18.session.name) || (B18.roles ? B18.roles.currentLabel() : '工程管家');
    var checks = rows.map(function (c) {
      var v = (s.onsiteChecks && s.onsiteChecks[c.id]) || { status: '', note: '' };
      return { id: c.id, status: v.status, note: v.note || '' };
    });
    var measures = (s.onsiteMeasures || []).map(function (m) { return { name: m.name, qty: m.qty, unit: m.unit, note: m.note || '' }; });
    var issues = (s.onsiteIssues || []).map(function (i) { return { title: i.title, place: i.place || '', level: i.level, status: i.status === 'fixed' ? 'fixed' : 'open', note: i.note || '' }; });
    var report = {
      code: B18.quote.build.newCode('HC'),
      issuedAt: Date.now(), issuedBy: by,
      date: info.date || appt.date || '', weather: info.weather || '', people: info.people || '', startDate: info.startDate || '',
      checks: checks, measures: measures, issues: issues, repair: repair,
      quoteBefore: quoteBefore, quoteAfter: quoteAfter, note: note,
      confirmedAt: 0, confirmedBy: ''
    };
    var text = '出具现场核查单：' + report.code + ' · ' + quoteBefore + ' → ' + quoteAfter + (official ? '（待双方确认）' : '（扩展模板 · 不改变演示合计 · 待双方确认）');
    commit({ onsiteReport: report, onsiteSign: emptyOnsiteSign() }, makeEvent('onsite_report_issued', text));
    return { ok: true, code: report.code };
  }

  // 撤回重出：清空已出具的核查单与双方签字，现场记录恢复可编辑（已确认后不允许撤回）。
  function revokeOnsiteReport() {
    var s = B18.store.get();
    if (s.onsiteConfirmed) return { ok: false, error: '现场核查已确认，不能撤回。' };
    if (!s.onsiteReport) return { ok: true };
    commit({ onsiteReport: null, onsiteSign: emptyOnsiteSign() }, makeEvent('onsite_report_revoked', '撤回现场核查单：' + s.onsiteReport.code));
    return { ok: true };
  }

  // 核查表辅助：只给「待记录」的行补「正常」，已填的结论与备注不动。
  function markOnsiteChecksOk() {
    var s = B18.store.get();
    if (onsiteLocked(s)) return { ok: false, error: ONSITE_LOCK_MSG };
    var official = B18.quote.isOfficialTemplate(s);
    var rows = onsiteCheckRows(official);
    var all = Object.assign({}, s.onsiteChecks || {});
    var n = 0;
    rows.forEach(function (c) {
      var cur = all[c.id] || { status: '', note: '' };
      if (!cur.status) { all[c.id] = { status: 'ok', note: cur.note || '' }; n += 1; }
    });
    if (!n) return { ok: true, filled: 0 };
    B18.store.patch({ onsiteChecks: all }, { label: '未记录项全部标为正常（' + n + ' 项）' });
    return { ok: true, filled: n };
  }

  function setOnsiteSign(patch) {
    var p = patch || {};
    var s = B18.store.get();
    if (s.onsiteConfirmed) return { ok: false, error: '现场核查已确认，双方签字已锁定。' };
    if (!s.onsiteReport) return { ok: false, error: '请先由工程管家出具核查内容，再双方确认。' };
    var cur = s.onsiteSign || emptyOnsiteSign();
    var next = { owner: cur.owner || '', inspector: cur.inspector || '', agreed: cur.agreed === true, ownerAt: cur.ownerAt || 0, inspectorAt: cur.inspectorAt || 0 };
    var touched = [];
    var role = B18.session ? B18.session.role : '';
    if (Object.prototype.hasOwnProperty.call(p, 'owner')) { next.owner = String(p.owner == null ? '' : p.owner).trim().slice(0, 30); touched.push('owner'); }
    if (Object.prototype.hasOwnProperty.call(p, 'inspector')) {
      if (role === 'customer') return { ok: false, error: '现场核查人由工程管家填写。' };
      next.inspector = String(p.inspector == null ? '' : p.inspector).trim().slice(0, 30); touched.push('inspector');
    }
    if (Object.prototype.hasOwnProperty.call(p, 'agreed')) { next.agreed = p.agreed === true; touched.push('agreed'); }
    if (!touched.length) return { ok: true };
    if (next.owner === cur.owner && next.inspector === cur.inspector && next.agreed === cur.agreed) return { ok: true };
    if (next.owner) next.ownerAt = cur.owner === next.owner && cur.ownerAt ? cur.ownerAt : Date.now();
    if (next.inspector) next.inspectorAt = cur.inspector === next.inspector && cur.inspectorAt ? cur.inspectorAt : Date.now();
    B18.store.patch({ onsiteSign: next }, { label: '双方确认：' + touched.map(function (k) { return ONSITE_SIGN_LABEL[k]; }).join('、'), coalesce: 'onsite-sign:' + touched.join(',') });
    return { ok: true };
  }

  /* ---------- v1.5：施工计划 / 进度填报 / 日报 / 材料消耗 / 人材机单价 / 验收 ---------- */

  function reportNodeProgress(nodeId, pct, note) {
    var s = B18.store.get();
    if (!s.build) return { ok: false, error: '现场确认后才会生成施工单。' };
    var b = cloneBuild(s.build);
    var node = null;
    b.nodes.forEach(function (n) { if (n.id === nodeId) node = n; });
    if (!node) return { ok: false, error: '没有找到这个施工节点。' };
    if (node.status !== 'doing') return { ok: false, error: node.status === 'todo' ? '先开始「' + node.name + '」，再填报进度。' : '「' + node.name + '」已经完成了。' };
    var v = Number(pct);
    if (pct === '' || pct == null || !isFinite(v) || Math.floor(v) !== v || v < 1 || v > 99) {
      return { ok: false, error: '进度请填 1–99 的整数；做到 100% 请点「完成节点」。' };
    }
    var t = String(note == null ? '' : note).trim().slice(0, 120);
    b.progressEntries = b.progressEntries || [];
    b.progressEntries.push({ id: makeId('pe', b.progressEntries), nodeId: nodeId, pct: v, note: t, at: Date.now() });
    if (b.progressEntries.length > 60) b.progressEntries = b.progressEntries.slice(-60);
    node.progress = v;
    commit({ build: b }, makeEvent('node_progress', '进度填报：' + node.name + ' ' + v + '%' + (t ? ' · ' + t.slice(0, 40) : '')));
    return { ok: true };
  }

  function setNodePlan(nodeId, planStart, planEnd) {
    var s = B18.store.get();
    if (!s.build) return { ok: false, error: '现场确认后才会生成施工单。' };
    var b = cloneBuild(s.build);
    var node = null;
    b.nodes.forEach(function (n) { if (n.id === nodeId) node = n; });
    if (!node) return { ok: false, error: '没有找到这个施工节点。' };
    var ps = String(planStart == null ? '' : planStart).trim();
    var pe = String(planEnd == null ? '' : planEnd).trim();
    if (!B18.quote.build.validYmd(ps) || !B18.quote.build.validYmd(pe)) return { ok: false, error: '计划日期格式应为 YYYY-MM-DD。' };
    var a = B18.quote.build.dayOf(ps), e = B18.quote.build.dayOf(pe);
    if (e < a) return { ok: false, error: '计划完成日期不能早于计划开始日期。' };
    if (e - a + 1 > 90) return { ok: false, error: '单个节点的计划工期不能超过 90 天。' };
    var base = B18.quote.build.dayOf(B18.quote.build.ymd(b.at));
    if (a < base - 30 || e > base + 120) return { ok: false, error: '计划日期需在施工单生成日 −30 天到 +120 天之间。' };
    if (node.planStart === ps && node.planEnd === pe) return { ok: true };
    node.planStart = ps;
    node.planEnd = pe;
    commit({ build: b }, makeEvent('node_plan', '调整计划：' + node.name + ' ' + ps + ' → ' + pe));
    return { ok: true };
  }

  function addDailyReport(payload) {
    var p = payload || {};
    var s = B18.store.get();
    if (!s.build) return { ok: false, error: '现场确认后才会生成施工单。' };
    var date = String(p.date == null ? '' : p.date).trim();
    if (!B18.quote.build.validYmd(date)) return { ok: false, error: '请选择日报日期。' };
    var weather = REPORT_WEATHER_IDS.indexOf(p.weather) >= 0 ? p.weather : 'other';
    var trade = String(p.trade == null ? '' : p.trade).trim().slice(0, 20);
    var workers = Number(p.workers);
    if (p.workers === '' || p.workers == null || !isFinite(workers) || Math.floor(workers) !== workers || workers < 0 || workers > 99) {
      return { ok: false, error: '人数请填 0–99 的整数。' };
    }
    var equipment = (p.equipment === '' || p.equipment == null) ? 0 : Number(p.equipment);
    if (!isFinite(equipment) || equipment < 0 || equipment > 99) return { ok: false, error: '设备台班请填 0–99 的数字。' };
    var work = String(p.work == null ? '' : p.work).trim();
    if (!work) return { ok: false, error: '请填写今日完成的内容。' };
    var b = cloneBuild(s.build);
    b.reports = b.reports || [];
    var item = {
      id: makeId('rp', b.reports), date: date, weather: weather, trade: trade, workers: workers,
      equipment: Math.round(equipment * 10) / 10, work: work.slice(0, 200),
      issue: String(p.issue == null ? '' : p.issue).trim().slice(0, 120), at: Date.now()
    };
    b.reports = b.reports.concat([item]).slice(-60);
    commit({ build: b }, makeEvent('daily_report', '施工日报：' + date + ' · ' + (trade || '施工') + ' ' + workers + ' 人 · ' + work.slice(0, 40)));
    return { ok: true, id: item.id };
  }

  function removeDailyReport(id) {
    var s = B18.store.get();
    if (!s.build) return { ok: false, error: '现场确认后才会生成施工单。' };
    var b = cloneBuild(s.build);
    var target = null;
    b.reports = (b.reports || []).filter(function (r) { if (r.id === id) { target = r; return false; } return true; });
    if (!target) return { ok: false, error: '没有找到这条日报。' };
    commit({ build: b }, makeEvent('daily_report_removed', '删除施工日报：' + target.date));
    return { ok: true };
  }

  function addMaterialUse(payload) {
    var p = payload || {};
    var s = B18.store.get();
    if (!s.build) return { ok: false, error: '现场确认后才会生成施工单。' };
    var date = String(p.date == null ? '' : p.date).trim();
    if (!B18.quote.build.validYmd(date)) return { ok: false, error: '请选择消耗日期。' };
    var b = cloneBuild(s.build);
    var pur = null;
    b.purchase.forEach(function (x) { if (x.id === p.purchaseId) pur = x; });
    if (!pur) return { ok: false, error: '请选择一条采购项。' };
    if (pur.status !== 'accepted') return { ok: false, error: '「' + pur.material + '」还没验收入场，不能登记消耗。' };
    var qty = Number(p.qty);
    if (p.qty === '' || p.qty == null || !isFinite(qty) || qty <= 0) return { ok: false, error: '消耗数量需要是大于 0 的数字。' };
    qty = Math.round(qty * 100) / 100;
    var used = 0;
    (b.materialUses || []).forEach(function (u) { if (u.purchaseId === pur.id) used += Number(u.qty) || 0; });
    used = Math.round(used * 100) / 100;
    var left = Math.round((pur.qty - used) * 100) / 100;
    if (qty > left + 1e-9) return { ok: false, error: '累计消耗不能超过采购量（已用 ' + used + '，剩 ' + left + ' ' + pur.unit + '）。' };
    b.materialUses = b.materialUses || [];
    var item = { id: makeId('mu', b.materialUses), purchaseId: pur.id, qty: qty, date: date, at: Date.now() };
    b.materialUses = b.materialUses.concat([item]).slice(-80);
    commit({ build: b }, makeEvent('material_use', '材料消耗：' + pur.material + ' ' + qty + ' ' + pur.unit));
    return { ok: true, id: item.id };
  }

  function removeMaterialUse(id) {
    var s = B18.store.get();
    if (!s.build) return { ok: false, error: '现场确认后才会生成施工单。' };
    var b = cloneBuild(s.build);
    var target = null;
    b.materialUses = (b.materialUses || []).filter(function (u) { if (u.id === id) { target = u; return false; } return true; });
    if (!target) return { ok: false, error: '没有找到这条消耗记录。' };
    commit({ build: b }, makeEvent('material_use_removed', '删除材料消耗记录'));
    return { ok: true };
  }

  function parseRateValue(v, name) {
    if (v === null || v === undefined || v === '') return { ok: true, value: null };
    var n = Number(v);
    if (!isFinite(n) || n < 0 || n > 1000000) return { ok: false, error: name + '需要是 0–1000000 的数字。' };
    return { ok: true, value: Math.round(n * 100) / 100 };
  }

  function setBuildRates(patch) {
    var p = patch || {};
    var s = B18.store.get();
    if (!s.build) return { ok: false, error: '现场确认后才会生成施工单。' };
    var b = cloneBuild(s.build);
    var cur = b.rates && typeof b.rates === 'object' ? b.rates : { labor: null, equipment: null, material: {} };
    var rates = { labor: cur.labor == null ? null : cur.labor, equipment: cur.equipment == null ? null : cur.equipment, material: Object.assign({}, cur.material || {}) };
    var labels = [];
    if (Object.prototype.hasOwnProperty.call(p, 'labor')) {
      var a = parseRateValue(p.labor, '人工单价');
      if (!a.ok) return a;
      rates.labor = a.value; labels.push('人工');
    }
    if (Object.prototype.hasOwnProperty.call(p, 'equipment')) {
      var c = parseRateValue(p.equipment, '设备单价');
      if (!c.ok) return c;
      rates.equipment = c.value; labels.push('设备');
    }
    if (p.material && typeof p.material === 'object') {
      var keys = Object.keys(p.material);
      for (var i = 0; i < keys.length; i++) {
        var pid = keys[i];
        var exists = b.purchase.some(function (x) { return x.id === pid; });
        if (!exists) return { ok: false, error: '没有找到对应的采购项。' };
        var r = parseRateValue(p.material[pid], '材料单价');
        if (!r.ok) return r;
        if (r.value === null) delete rates.material[pid]; else rates.material[pid] = r.value;
      }
      if (keys.length) labels.push('材料');
    }
    if (!labels.length) return { ok: true };
    b.rates = rates;
    commit({ build: b }, makeEvent('rates_saved', '填写人材机单价：' + labels.join('、')));
    return { ok: true };
  }

  /* ---------- v1.11：客户验收（逐节点 + 竣工验收两段） / 节点备注 ---------- */

  // 验收人姓名：客户填了就用客户的，否则回落到预约联系人 → 现场签字业主 → 「业主」。
  function nodeAcceptName(s, p) {
    var name = String(p && p.name != null ? p.name : '').trim().slice(0, 30);
    if (name) return name;
    return (s.appointment && s.appointment.contact) || (s.onsiteSign && s.onsiteSign.owner) || '业主';
  }

  // 客户确认节点验收：要求节点已完成（doing → done 后待客户验收）；写 acceptAt / acceptBy / acceptNote，清退回原因。
  function confirmNodeAccept(nodeId, payload) {
    var p = payload && typeof payload === 'object' ? payload : {};
    var s = B18.store.get();
    if (!s.build) return { ok: false, error: '现场确认后才会生成施工单。' };
    var b = cloneBuild(s.build);
    var node = null;
    b.nodes.forEach(function (n) { if (n.id === nodeId) node = n; });
    if (!node) return { ok: false, error: '没有找到这个施工节点。' };
    if (node.status !== 'done') return { ok: false, error: '「' + node.name + '」还没完成，完成后才能验收。' };
    if (Number(node.acceptAt) > 0) return { ok: true, already: true };
    node.acceptAt = Date.now();
    node.acceptBy = nodeAcceptName(s, p);
    node.acceptNote = String(p.note == null ? '' : p.note).trim().slice(0, 120);
    node.rejectNote = '';
    commit({ build: b }, makeEvent('node_accepted', '客户验收通过：' + node.name + ' · ' + node.acceptBy + (node.acceptNote ? ' · ' + node.acceptNote : '')));
    return { ok: true };
  }

  // 客户退回节点验收：节点回到施工中（doneAt 清零、进度 80%、施工项清空等待返工）；
  // 已提交的竣工验收申请随节点退回自动失效（返工并重新验收后再提交）。
  function rejectNodeAccept(nodeId, payload) {
    var p = payload && typeof payload === 'object' ? payload : {};
    var s = B18.store.get();
    if (!s.build) return { ok: false, error: '现场确认后才会生成施工单。' };
    var b = cloneBuild(s.build);
    var node = null;
    b.nodes.forEach(function (n) { if (n.id === nodeId) node = n; });
    if (!node) return { ok: false, error: '没有找到这个施工节点。' };
    if (node.status !== 'done') return { ok: false, error: '「' + node.name + '」还没完成，不能退回验收。' };
    if (b.acceptedAt) return { ok: false, error: '竣工验收已经确认，不能再单独退回节点。' };
    var note = String(p.note == null ? '' : p.note).trim();
    if (!note) return { ok: false, error: '退回验收需要写明退回原因。' };
    node.status = 'doing';
    node.doneAt = 0;
    node.progress = 80;
    node.doneItems = [];
    node.acceptAt = 0;
    node.acceptBy = '';
    node.acceptNote = '';
    node.rejectNote = note.slice(0, 120);
    if (b.acceptAppliedAt) { b.acceptAppliedAt = 0; b.acceptBy = ''; b.acceptNote = ''; }
    b.finishedAt = 0;
    commit({ build: b }, makeEvent('node_rejected', '客户退回验收：' + node.name + ' · ' + node.rejectNote));
    return { ok: true };
  }

  // 工程管家提交竣工验收申请（第一段）：全部节点完成、且每道工序都已由客户确认验收。
  // 已被客户退回的申请可以改备注后重新提交。
  function acceptBuild(payload) {
    var p = payload && typeof payload === 'object' ? payload : {};
    var s = B18.store.get();
    if (!s.build) return { ok: false, error: '现场确认后才会生成施工单。' };
    var b = cloneBuild(s.build);
    if (!b.finishedAt) return { ok: false, error: '全部节点完成后才能提交竣工验收。' };
    var waiting = b.nodes.filter(function (n) { return !(Number(n.acceptAt) > 0); });
    if (waiting.length) {
      return { ok: false, error: '还有 ' + waiting.length + ' 道工序等待客户验收：' + waiting.slice(0, 4).map(function (n) { return n.name; }).join('、') + (waiting.length > 4 ? ' 等' : '') + '；请客户先在客户系统逐节点确认验收。' };
    }
    if (Number(b.acceptedAt) > 0) return { ok: false, error: '竣工验收已由客户确认，不能再修改申请。' };
    var by = String(p.by == null ? '' : p.by).trim();
    if (!by) return { ok: false, error: '请填写提交人（验收申请人）。' };
    var again = Number(b.acceptAppliedAt) > 0;
    b.acceptAppliedAt = Date.now();
    b.acceptBy = by.slice(0, 30);
    b.acceptNote = String(p.note == null ? '' : p.note).trim().slice(0, 120);
    b.acceptRejectNote = '';
    commit({ build: b }, makeEvent(again ? 'build_accept_updated' : 'build_accept_applied', (again ? '更新竣工验收申请：' : '提交竣工验收申请：') + b.acceptBy + ' · 待客户确认'));
    return { ok: true };
  }

  // 客户确认竣工验收（第二段）：要求工程管家已提交申请且尚未确认。
  function confirmBuildAccept(payload) {
    var p = payload && typeof payload === 'object' ? payload : {};
    var s = B18.store.get();
    if (!s.build) return { ok: false, error: '现场确认后才会生成施工单。' };
    var b = cloneBuild(s.build);
    if (!(Number(b.acceptAppliedAt) > 0)) return { ok: false, error: '工程管家还没有提交竣工验收申请。' };
    if (Number(b.acceptedAt) > 0) return { ok: true, already: true };
    b.acceptedAt = Date.now();
    b.acceptedBy = nodeAcceptName(s, p);
    b.acceptConfirmNote = String(p.note == null ? '' : p.note).trim().slice(0, 120);
    b.acceptRejectNote = '';
    commit({ build: b }, makeEvent('build_accepted', '客户确认竣工验收：' + b.acceptedBy + (b.acceptConfirmNote ? ' · ' + b.acceptConfirmNote : '')));
    return { ok: true };
  }

  // 客户退回竣工验收申请：清掉申请（可重新提交），写退回原因；acceptedAt 保持 0。
  function rejectBuildAccept(payload) {
    var p = payload && typeof payload === 'object' ? payload : {};
    var s = B18.store.get();
    if (!s.build) return { ok: false, error: '现场确认后才会生成施工单。' };
    var b = cloneBuild(s.build);
    if (!(Number(b.acceptAppliedAt) > 0)) return { ok: false, error: '工程管家还没有提交竣工验收申请。' };
    if (Number(b.acceptedAt) > 0) return { ok: false, error: '竣工验收已经确认，不能再退回。' };
    var note = String(p.note == null ? '' : p.note).trim();
    if (!note) return { ok: false, error: '退回竣工验收需要写明退回原因。' };
    b.acceptAppliedAt = 0;
    b.acceptBy = '';
    b.acceptNote = '';
    b.acceptRejectNote = note.slice(0, 120);
    commit({ build: b }, makeEvent('build_accept_rejected', '客户退回竣工验收：' + b.acceptRejectNote));
    return { ok: true };
  }

  // 节点备注（工程管家 / 管理员）：≤200 字，可清空。
  function setNodeNote(nodeId, note) {
    var s = B18.store.get();
    if (!s.build) return { ok: false, error: '现场确认后才会生成施工单。' };
    var b = cloneBuild(s.build);
    var node = null;
    b.nodes.forEach(function (n) { if (n.id === nodeId) node = n; });
    if (!node) return { ok: false, error: '没有找到这个施工节点。' };
    var t = String(note == null ? '' : note).trim().slice(0, 200);
    if ((node.note || '') === t) return { ok: true };
    node.note = t;
    commit({ build: b }, makeEvent('node_note', '节点备注：' + node.name + (t ? ' · ' + t.slice(0, 40) : '（清空）')));
    return { ok: true };
  }

  /* ---------- v1.11：已录入事项的修改（工程管家 / 管理员；校验口径与新增一致） ---------- */

  // 现场实测修改：可改项目名 / 数量 / 单位 / 备注；核查单已出具未确认时同样锁定。
  function updateSiteMeasure(id, patch) {
    var p = patch && typeof patch === 'object' ? patch : {};
    var s = B18.store.get();
    if (onsiteLocked(s)) return { ok: false, error: ONSITE_LOCK_MSG };
    var list = (s.onsiteMeasures || []).map(function (x) { return Object.assign({}, x); });
    var target = null;
    list.forEach(function (x) { if (x.id === id) target = x; });
    if (!target) return { ok: false, error: '没有找到这条实测记录。' };
    var touched = [];
    if (hasKey(p, 'name')) {
      var name = String(p.name == null ? '' : p.name).trim();
      if (!name) return { ok: false, error: '请填写实测项目名称。' };
      target.name = name.slice(0, 20); touched.push('name');
    }
    if (hasKey(p, 'qty')) {
      var qty = Number(p.qty);
      if (p.qty === '' || p.qty == null || !isFinite(qty) || qty <= 0 || qty > 1000000) return { ok: false, error: '实测数量需要是大于 0 的数字。' };
      target.qty = Math.round(qty * 100) / 100; touched.push('qty');
    }
    if (hasKey(p, 'unit')) {
      var unit = String(p.unit == null ? '' : p.unit).trim();
      if (B18.catalog.UNITS.indexOf(unit) < 0) unit = '项';
      target.unit = unit; touched.push('unit');
    }
    if (hasKey(p, 'note')) { target.note = String(p.note == null ? '' : p.note).trim().slice(0, 60); touched.push('note'); }
    if (!touched.length) return { ok: true };
    commit({ onsiteMeasures: list }, makeEvent('site_measure_updated', '修改现场实测：' + target.name + ' ' + target.qty + ' ' + target.unit));
    return { ok: true };
  }

  // 待整改问题修改：可改描述 / 位置 / 级别 / 备注；整改状态仍走 setSiteIssueStatus。
  function updateSiteIssue(id, patch) {
    var p = patch && typeof patch === 'object' ? patch : {};
    var s = B18.store.get();
    if (onsiteLocked(s)) return { ok: false, error: ONSITE_LOCK_MSG };
    var list = (s.onsiteIssues || []).map(function (x) { return Object.assign({}, x); });
    var target = null;
    list.forEach(function (x) { if (x.id === id) target = x; });
    if (!target) return { ok: false, error: '没有找到这条现场问题。' };
    var touched = [];
    if (hasKey(p, 'title')) {
      var title = String(p.title == null ? '' : p.title).trim();
      if (!title) return { ok: false, error: '请填写问题描述。' };
      target.title = title.slice(0, 40); touched.push('title');
    }
    if (hasKey(p, 'place')) { target.place = String(p.place == null ? '' : p.place).trim().slice(0, 30); touched.push('place'); }
    if (hasKey(p, 'level')) {
      if (ISSUE_LEVEL_IDS.indexOf(p.level) < 0) return { ok: false, error: '问题级别只能是 一般 / 重要 / 紧急。' };
      target.level = p.level; touched.push('level');
    }
    if (hasKey(p, 'note')) { target.note = String(p.note == null ? '' : p.note).trim().slice(0, 120); touched.push('note'); }
    if (!touched.length) return { ok: true };
    commit({ onsiteIssues: list }, makeEvent('site_issue_updated', '修改待整改问题：' + target.title + '（' + ISSUE_LEVEL_LABELS[target.level] + '）'));
    return { ok: true };
  }

  // 施工日报修改：全部字段可选；校验与 addDailyReport 完全一致。
  function updateDailyReport(id, patch) {
    var p = patch && typeof patch === 'object' ? patch : {};
    var s = B18.store.get();
    if (!s.build) return { ok: false, error: '现场确认后才会生成施工单。' };
    var b = cloneBuild(s.build);
    var target = null;
    (b.reports || []).forEach(function (r) { if (r.id === id) target = r; });
    if (!target) return { ok: false, error: '没有找到这条日报。' };
    var touched = [];
    if (hasKey(p, 'date')) {
      var date = String(p.date == null ? '' : p.date).trim();
      if (!B18.quote.build.validYmd(date)) return { ok: false, error: '请选择日报日期。' };
      target.date = date; touched.push('date');
    }
    if (hasKey(p, 'weather')) {
      target.weather = REPORT_WEATHER_IDS.indexOf(p.weather) >= 0 ? p.weather : 'other'; touched.push('weather');
    }
    if (hasKey(p, 'trade')) { target.trade = String(p.trade == null ? '' : p.trade).trim().slice(0, 20); touched.push('trade'); }
    if (hasKey(p, 'workers')) {
      var workers = Number(p.workers);
      if (p.workers === '' || p.workers == null || !isFinite(workers) || Math.floor(workers) !== workers || workers < 0 || workers > 99) {
        return { ok: false, error: '人数请填 0–99 的整数。' };
      }
      target.workers = workers; touched.push('workers');
    }
    if (hasKey(p, 'equipment')) {
      var equipment = (p.equipment === '' || p.equipment == null) ? 0 : Number(p.equipment);
      if (!isFinite(equipment) || equipment < 0 || equipment > 99) return { ok: false, error: '设备台班请填 0–99 的数字。' };
      target.equipment = Math.round(equipment * 10) / 10; touched.push('equipment');
    }
    if (hasKey(p, 'work')) {
      var work = String(p.work == null ? '' : p.work).trim();
      if (!work) return { ok: false, error: '请填写今日完成的内容。' };
      target.work = work.slice(0, 200); touched.push('work');
    }
    if (hasKey(p, 'issue')) { target.issue = String(p.issue == null ? '' : p.issue).trim().slice(0, 120); touched.push('issue'); }
    if (!touched.length) return { ok: true };
    commit({ build: b }, makeEvent('daily_report_updated', '修改施工日报：' + target.date + ' · ' + (target.trade || '施工') + ' ' + target.workers + ' 人 · ' + target.work.slice(0, 40)));
    return { ok: true };
  }

  // 材料消耗修改：可改日期 / 数量；累计（排除本条自身）不能超过采购量，采购项仍须已验收入场。
  function updateMaterialUse(id, patch) {
    var p = patch && typeof patch === 'object' ? patch : {};
    var s = B18.store.get();
    if (!s.build) return { ok: false, error: '现场确认后才会生成施工单。' };
    var b = cloneBuild(s.build);
    var target = null;
    (b.materialUses || []).forEach(function (u) { if (u.id === id) target = u; });
    if (!target) return { ok: false, error: '没有找到这条消耗记录。' };
    var pur = null;
    b.purchase.forEach(function (x) { if (x.id === target.purchaseId) pur = x; });
    if (!pur) return { ok: false, error: '没有找到这条消耗记录对应的采购项。' };
    if (pur.status !== 'accepted') return { ok: false, error: '「' + pur.material + '」还没验收入场，不能登记消耗。' };
    var date = target.date, qty = target.qty;
    var touched = [];
    if (hasKey(p, 'date')) {
      date = String(p.date == null ? '' : p.date).trim();
      if (!B18.quote.build.validYmd(date)) return { ok: false, error: '请选择消耗日期。' };
      touched.push('date');
    }
    if (hasKey(p, 'qty')) {
      qty = Number(p.qty);
      if (p.qty === '' || p.qty == null || !isFinite(qty) || qty <= 0) return { ok: false, error: '消耗数量需要是大于 0 的数字。' };
      qty = Math.round(qty * 100) / 100;
      touched.push('qty');
    }
    if (!touched.length) return { ok: true };
    var used = 0;
    (b.materialUses || []).forEach(function (u) { if (u.id !== id && u.purchaseId === pur.id) used += Number(u.qty) || 0; });
    used = Math.round(used * 100) / 100;
    var left = Math.round((pur.qty - used) * 100) / 100;
    if (qty > left + 1e-9) {
      return { ok: false, error: '累计消耗不能超过采购量（其他记录已用 ' + used + '，本条最多 ' + left + ' ' + pur.unit + '）。' };
    }
    target.date = date; target.qty = qty;
    commit({ build: b }, makeEvent('material_use_updated', '修改材料消耗：' + pur.material + ' ' + qty + ' ' + pur.unit));
    return { ok: true };
  }

  // 施工日志修改：index 为 state.journal 的 0 起下标（与界面列表顺序一致：先记的在前）。
  function updateJournal(index, text) {
    var s = B18.store.get();
    if (!s.onsiteConfirmed) return { ok: false, error: '确认现场核查后才能记录施工日志。' };
    var list = (s.journal || []).map(function (j) { return { at: j.at, text: j.text }; });
    var i = Number(index);
    if (index === '' || index == null || !isFinite(i) || Math.floor(i) !== i || i < 0 || i >= list.length) return { ok: false, error: '没有找到这条施工日志。' };
    var t = String(text == null ? '' : text).trim().slice(0, 200);
    if (!t) return { ok: false, error: '请先写这条日志的内容。' };
    if (list[i].text === t) return { ok: true };
    list[i].text = t;
    commit({ journal: list }, makeEvent('journal_updated', '修改施工日志：' + t.slice(0, 60)));
    return { ok: true };
  }

  /* ---------- v1.6：预约确认 / 合同签订 / 施工项勾选 ---------- */

  // v1.8：确定预约 + 安排 / 改派上门人员（装修业务员或管理员）。
  // payload 可省略（本地演示预约屏 / 旧调用）：只确认、不动上门人员。
  // payload = { name?, assignee?, assigneeRole? }：assignee 为上门人员姓名，assigneeRole 只能是 manager / sales。
  function confirmAppointment(payload) {
    var p = payload && typeof payload === 'object' ? payload : {};
    var s = B18.store.get();
    if (!s.appointment) return { ok: false, error: '还没有提交预约，无法确定预约。' };
    var prev = s.appointment;
    var appt = Object.assign({}, prev);
    var by = String(p.name == null ? '' : p.name).trim().slice(0, 30) || B18.session.name || '装修业务员';
    var assignChanged = false;
    var wantAssign = p.assignee !== undefined && p.assignee !== null && String(p.assignee).trim() !== '';
    if (p.assignee !== undefined && p.assignee !== null && !wantAssign) return { ok: false, error: '请选择上门人员。' };
    if (wantAssign) {
      var an = String(p.assignee).trim().slice(0, 30);
      var ar = String(p.assigneeRole || '');
      if (ar !== 'manager' && ar !== 'sales') return { ok: false, error: '上门人员角色只能是工程管家或装修业务员。' };
      if (prev.assignee !== an || prev.assigneeRole !== ar) assignChanged = true;
      appt.assignee = an;
      appt.assigneeRole = ar;
      if (assignChanged) { appt.assignedAt = Date.now(); appt.assignedBy = by; }
    }
    var newlyConfirmed = prev.status !== 'confirmed';
    if (newlyConfirmed) {
      appt.status = 'confirmed';
      appt.confirmedAt = Date.now();
      appt.confirmedBy = by;
    }
    if (!newlyConfirmed && !assignChanged) return { ok: true };
    var evt;
    if (newlyConfirmed) {
      evt = makeEvent('appointment_confirmed', '确定预约：' + appt.date + ' ' + appt.slot + ' · ' + appt.code + (appt.assignee ? ' · 上门：' + appt.assignee : ''));
    } else {
      evt = makeEvent('appointment_assigned', '安排上门人员：' + appt.assignee + '（' + B18.roles.label(appt.assigneeRole) + '）· ' + appt.code);
    }
    commit({ appointment: appt }, evt);
    return { ok: true };
  }

  // 生成合同：装修业务员在现场确认后生成；金额 = 下单金额，签约时冻结，之后改价不影响合同。
  function createContract() {
    var s = B18.store.get();
    if (!s.onsiteConfirmed || !s.build) return { ok: false, error: '现场核查确认后才能生成合同。' };
    if (s.contract) return { ok: true, code: s.contract.code };
    // v1.10：合同价款 = 下单冻结金额；下单金额还是 ¥0（老数据）时不能生成 0 元合同，先让客户「更新下单金额」。
    if (!(Number(s.order && s.order.total) > 0)) return { ok: false, error: '下单金额为 ¥0，合同价款不能为 0：请先在客户系统暂估单「更新下单金额」，再生成合同。' };
    var view = B18.quote.build.view(s);
    var nodes = view ? view.nodes : [];
    var days = 0;
    var start = nodes.length ? nodes[0].planStart : '';
    var end = nodes.length ? nodes[nodes.length - 1].planEnd : '';
    nodes.forEach(function (n) { days += n.planDays || 0; });
    var amount = Math.round(Number(s.order ? s.order.total : 0) * 100) / 100;
    var plan = [['签约款', 30], ['开工款', 30], ['中期款', 30], ['尾款', 10]];
    var payPlan = [];
    var used = 0;
    plan.forEach(function (p, i) {
      var amt = i === plan.length - 1 ? Math.round((amount - used) * 100) / 100 : Math.round(amount * p[1]) / 100;
      used = Math.round((used + amt) * 100) / 100;
      payPlan.push({ name: p[0], pct: p[1], amount: amt });
    });
    var rows = B18.quote.rows(s).filter(function (r) { return r.status !== 'pending' && Number(r.amount) > 0; }).map(function (r) {
      return { name: r.item || r.name, qty: Number(r.qty) || 0, unit: r.unit || '', price: Number(r.price) || 0, amount: Math.round(Number(r.amount) * 100) / 100 };
    });
    var owner = (s.onsiteSign && s.onsiteSign.owner) || (s.appointment && s.appointment.contact) || '业主';
    var pendingCount = B18.quote.totals(s).pendingCount;
    var contract = {
      code: B18.quote.build.newCode('HT'),
      at: Date.now(),
      partyA: owner,
      partyB: '旧改云南家居科技有限公司',
      address: (s.appointment && s.appointment.address) || '',
      contentLabel: B18.scopeLabel(s),
      amount: amount, amountUpper: B18.quote.moneyUpper(amount),
      days: days, startDate: start, endDate: end,
      payPlan: payPlan, rows: rows, pendingCount: pendingCount,
      // v1.11：合同条款快照 + 补充说明（草稿期可在管理端修改）
      terms: B18.quote.contractTerms(pendingCount), note: '',
      signA: null, signB: null, status: 'draft', signedAt: 0
    };
    commit({ contract: contract }, makeEvent('contract_created', '生成合同：' + contract.code + ' · 合同价款 ' + amount + ' 元'));
    return { ok: true, code: contract.code };
  }

  // 合同签字：side='owner' 甲方（客户）/ 'sales' 乙方（装修业务员）；两方都签 → 合同生效、step=updated。
  function signContract(side, payload) {
    var p = payload || {};
    var s = B18.store.get();
    if (!s.contract) return { ok: false, error: '还没有合同，请先由装修业务员生成合同。' };
    if (s.contract.status === 'signed') return { ok: false, error: '合同已生效，不能重复签署。' };
    var name = String(p.name == null ? '' : p.name).trim().slice(0, 30);
    var c = JSON.parse(JSON.stringify(s.contract));
    if (side === 'owner') {
      if (B18.session.role !== 'customer') return { ok: false, error: '甲方签字需由客户完成（当前角色：' + B18.roles.currentLabel() + '）。' };
      if (p.agree !== true) return { ok: false, error: '请先勾选「已阅读并同意合同条款」。' };
      if (!name) name = c.partyA || '业主';
      c.signA = { name: name, at: Date.now() };
    } else if (side === 'sales') {
      // v1.10：管理员可代行乙方签字（管理员 = 可代行全部员工动作）。
      if (B18.session.role !== 'sales' && B18.session.role !== 'admin') return { ok: false, error: '乙方签字需由装修业务员完成（当前角色：' + B18.roles.currentLabel() + '）。' };
      if (!name) name = B18.session.name || '装修业务员';
      c.signB = { name: name, at: Date.now() };
    } else {
      return { ok: false, error: '没有这个签署方。' };
    }
    if (c.signA && c.signB) { c.status = 'signed'; c.signedAt = Date.now(); }
    commit({ contract: c, step: c.status === 'signed' ? maxStep(s.step, 'updated') : s.step },
      makeEvent(c.status === 'signed' ? 'contract_signed' : 'contract_signed_one',
        (c.status === 'signed' ? '合同生效：' : (side === 'owner' ? '甲方签字：' : '乙方签字：')) + c.code));
    return { ok: true, signed: c.status === 'signed' };
  }

  // v1.11：合同草稿可修改（已生效冻结）。金额变动时同步重算大写与各期付款金额；不改 order.total。
  function contractPayPlan(c, amount) {
    var used = 0;
    (c.payPlan || []).forEach(function (x, i, arr) {
      if (i === arr.length - 1) x.amount = Math.round((amount - used) * 100) / 100;
      else { x.amount = Math.round(amount * x.pct) / 100; used = Math.round((used + x.amount) * 100) / 100; }
    });
  }

  function updateContract(patch) {
    var p = patch && typeof patch === 'object' ? patch : {};
    var s = B18.store.get();
    if (!s.contract) return { ok: false, error: '还没有合同，请先生成合同。' };
    if (s.contract.status === 'signed') return { ok: false, error: '合同已生效，不能修改。' };
    var c = JSON.parse(JSON.stringify(s.contract));
    var changed = [];
    if (hasKey(p, 'partyA')) {
      var pa = String(p.partyA == null ? '' : p.partyA).trim();
      if (!pa) return { ok: false, error: '甲方名称不能为空。' };
      if (pa.length > 30) return { ok: false, error: '甲方名称不能超过 30 个字。' };
      c.partyA = pa; changed.push('甲方');
    }
    if (hasKey(p, 'partyB')) {
      var pb = String(p.partyB == null ? '' : p.partyB).trim();
      if (!pb) return { ok: false, error: '乙方名称不能为空。' };
      if (pb.length > 60) return { ok: false, error: '乙方名称不能超过 60 个字。' };
      c.partyB = pb; changed.push('乙方');
    }
    if (hasKey(p, 'address')) { c.address = String(p.address == null ? '' : p.address).trim().slice(0, 160); changed.push('工程地址'); }
    if (hasKey(p, 'contentLabel')) {
      var cl = String(p.contentLabel == null ? '' : p.contentLabel).trim();
      if (!cl) return { ok: false, error: '工程内容不能为空。' };
      if (cl.length > 80) return { ok: false, error: '工程内容不能超过 80 个字。' };
      c.contentLabel = cl; changed.push('工程内容');
    }
    if (hasKey(p, 'note')) { c.note = String(p.note == null ? '' : p.note).trim().slice(0, 200); changed.push('补充说明'); }
    var amountChanged = false;
    if (hasKey(p, 'amount')) {
      var amt = Number(p.amount);
      if (p.amount === '' || p.amount == null || !isFinite(amt) || amt <= 0 || amt > 10000000) {
        return { ok: false, error: '合同金额需要是大于 0 且不超过 10000000 的数字。' };
      }
      amt = Math.round(amt * 100) / 100;
      if (amt !== c.amount) { c.amount = amt; c.amountUpper = B18.quote.moneyUpper(amt); amountChanged = true; changed.push('合同金额'); }
    }
    var daysGiven = hasKey(p, 'days');
    if (daysGiven) {
      var dd = Number(p.days);
      if (p.days === '' || p.days == null || !isFinite(dd) || Math.floor(dd) !== dd || dd < 1 || dd > 365) {
        return { ok: false, error: '工期请填 1–365 的整数天。' };
      }
      c.days = dd; changed.push('工期');
    }
    var sd = c.startDate, ed = c.endDate;
    var datesGiven = hasKey(p, 'startDate') || hasKey(p, 'endDate');
    if (hasKey(p, 'startDate')) {
      var sdv = String(p.startDate == null ? '' : p.startDate).trim();
      if (!B18.quote.build.validYmd(sdv)) return { ok: false, error: '计划开始日期格式应为 YYYY-MM-DD。' };
      sd = sdv; changed.push('计划开始');
    }
    if (hasKey(p, 'endDate')) {
      var edv = String(p.endDate == null ? '' : p.endDate).trim();
      if (!B18.quote.build.validYmd(edv)) return { ok: false, error: '计划结束日期格式应为 YYYY-MM-DD。' };
      ed = edv; changed.push('计划结束');
    }
    if (datesGiven) {
      if (!sd || !ed) return { ok: false, error: '计划开始与计划结束日期都要填写。' };
      var da = B18.quote.build.dayOf(sd), de = B18.quote.build.dayOf(ed);
      if (de < da) return { ok: false, error: '计划结束日期不能早于计划开始日期。' };
      c.startDate = sd; c.endDate = ed;
      if (!daysGiven) { c.days = de - da + 1; changed.push('工期'); }
    }
    if (hasKey(p, 'payPlan')) {
      var raw = Array.isArray(p.payPlan) ? p.payPlan : null;
      if (!raw || raw.length < 1 || raw.length > 4) return { ok: false, error: '付款节点需要 1–4 期。' };
      var plan = [];
      var pctSum = 0;
      for (var i = 0; i < raw.length; i++) {
        var it = raw[i] || {};
        var nm = String(it.name == null ? '' : it.name).trim();
        if (!nm) return { ok: false, error: '第 ' + (i + 1) + ' 期付款节点缺少名称。' };
        if (nm.length > 20) return { ok: false, error: '付款节点名称不能超过 20 个字。' };
        var pct = Number(it.pct);
        if (it.pct === '' || it.pct == null || !isFinite(pct) || pct <= 0 || pct > 100) {
          return { ok: false, error: '第 ' + (i + 1) + ' 期付款比例需要是大于 0 的数字。' };
        }
        pct = Math.round(pct * 100) / 100;
        pctSum = Math.round((pctSum + pct) * 100) / 100;
        plan.push({ name: nm, pct: pct, amount: 0 });
      }
      if (Math.abs(pctSum - 100) > 0.01) return { ok: false, error: '付款比例合计必须为 100%（现在是 ' + pctSum + '%）。' };
      c.payPlan = plan;
      contractPayPlan(c, c.amount);
      changed.push('付款节点');
    } else if (amountChanged && (c.payPlan || []).length) {
      contractPayPlan(c, c.amount);
    }
    if (hasKey(p, 'terms')) {
      var rawTerms = Array.isArray(p.terms) ? p.terms : null;
      if (!rawTerms || rawTerms.length < 1 || rawTerms.length > 8) return { ok: false, error: '合同条款需要 1–8 条。' };
      var terms = [];
      for (var ti = 0; ti < rawTerms.length; ti++) {
        var tt = String(rawTerms[ti] == null ? '' : rawTerms[ti]).trim();
        if (!tt) return { ok: false, error: '第 ' + (ti + 1) + ' 条合同条款为空，请填写或删掉这一条。' };
        if (tt.length > 200) return { ok: false, error: '第 ' + (ti + 1) + ' 条合同条款超过 200 字。' };
        terms.push(tt);
      }
      c.terms = terms;
      changed.push('合同条款');
    }
    if (!changed.length) return { ok: true, unchanged: true };
    commit({ contract: c }, makeEvent('contract_updated', '修改合同 ' + c.code + '：' + changed.join('、')));
    return { ok: true };
  }

  // 撤回合同草稿：清空合同（含已签的甲方 / 乙方签字），回到「待生成合同」，可修改现场确认内容后重新生成。
  function revokeContract() {
    var s = B18.store.get();
    if (!s.contract) return { ok: false, error: '还没有合同。' };
    if (s.contract.status === 'signed') return { ok: false, error: '合同已生效，不能撤回。' };
    var code = s.contract.code;
    commit({ contract: null }, makeEvent('contract_revoked', '撤回合同：' + code + '（可修改后重新生成）'));
    return { ok: true };
  }

  // 勾选 / 取消施工项：只有施工中的节点可以勾；勾选结果按「已完成施工项 / 总施工项」计入节点进度。
  function toggleWorkItem(nodeId, itemId) {
    var s = B18.store.get();
    if (!s.build) return { ok: false, error: '现场确认后才会生成施工单。' };
    var b = cloneBuild(s.build);
    var node = null;
    b.nodes.forEach(function (n) { if (n.id === nodeId) node = n; });
    if (!node) return { ok: false, error: '没有找到这个施工节点。' };
    if (node.status !== 'doing') return { ok: false, error: node.status === 'done' ? '「' + node.name + '」已经完成了。' : '先开始「' + node.name + '」，再勾选施工项。' };
    var meta = B18.catalog.BUILD_NODES[nodeId] || {};
    var found = null;
    (meta.items || []).forEach(function (it) { if (it.id === itemId) found = it; });
    if (!found) return { ok: false, error: '没有这个施工项。' };
    node.doneItems = Array.isArray(node.doneItems) ? node.doneItems.slice() : [];
    var i = node.doneItems.indexOf(itemId);
    if (i >= 0) node.doneItems.splice(i, 1); else node.doneItems.push(itemId);
    commit({ build: b }, makeEvent('work_item', (i >= 0 ? '取消施工项：' : '完成施工项：') + node.name + ' · ' + found.name));
    return { ok: true, done: i < 0 };
  }

  function undo() {
    return B18.store.undo();
  }

  function buildTemplateItems(template) {
    if (!template || template.isOfficial || !Array.isArray(template.scope)) return [];
    var items = [];
    template.scope.forEach(function (sc, i) {
      var def = B18.catalog.ITEM_BY_ID[sc.itemId];
      if (!def) return;
      items.push({
        id: 'tpl-' + template.id + '-' + (i + 1),
        itemId: def.id,
        name: def.name,
        categoryId: def.categoryId,
        qty: sc.qty,
        unit: def.defaultUnit,
        price: null,
        note: sc.note || '模板示例数量',
        tags: def.tags.slice(0, 4),
        materialName: def.materialName,
        origin: 'template',
        createdAt: Date.now()
      });
    });
    return items;
  }

  function switchTemplate(templateId) {
    var tpl = B18.catalog.TEMPLATE_BY_ID[templateId];
    if (!tpl) return { ok: false, error: '没有这个方案模板。' };
    var s = B18.store.get();
    var customItems = buildTemplateItems(tpl);
    var text = tpl.isOfficial ? '切换方案：' + tpl.name + '（官方样例）' : '切换方案：' + tpl.name + '（扩展模板 · 演示）';
    var hist = appendEvent(s, makeEvent('template_switched', text, { templateId: templateId }));
    B18.store.replace({
      templateId: templateId,
      step: s.scheme ? 'design' : 'inquiry',
      scope: null,
      styleId: null,
      appointment: null,
      apptPrep: [],
      onsiteConfirmed: false,
      onsiteNote: '',
      onsiteInfo: { date: '', weather: '', people: '', startDate: '' },
      onsiteChecks: {},
      onsiteMeasures: [],
      onsiteIssues: [],
      onsiteSign: { owner: '', inspector: '', agreed: false },
      onsiteReport: null,
      journal: [],
      order: null,
      build: null,
      customItems: customItems,
      officialEdits: {},
      history: hist
    }, { label: '切换方案：' + tpl.name });
    return { ok: true };
  }

  function restoreOfficialSample() {
    var s = B18.store.get();
    var hist = appendEvent(s, makeEvent('template_switched', '恢复官方样例：保留木地板的客厅', { templateId: 'official' }));
    var next = Object.assign({}, B18.DEFAULT_STATE, { history: hist, updatedAt: Date.now() });
    B18.store.replace(next, { label: '恢复官方样例' });
    return { ok: true };
  }

  function nextCustomId(s) {
    var n = s.customItems.length + 1;
    var base = 'c-' + Date.now().toString(36) + '-' + n;
    while (s.customItems.some(function (x) { return x.id === base; })) n += 1, base = 'c-' + Date.now().toString(36) + '-' + n;
    return base;
  }

  function addLibraryItem(itemId, opts) {
    var def = B18.catalog.ITEM_BY_ID[itemId];
    if (!def) return { ok: false, error: '项目库里没有这个项目。' };
    var s = B18.store.get();
    var o = opts || {};
    var id = nextCustomId(s);
    var qty = Number.isFinite(Number(o.qty)) && Number(o.qty) > 0 ? Math.round(Number(o.qty) * 100) / 100 : 1;
    var item = {
      id: id,
      itemId: def.id,
      name: def.name,
      categoryId: def.categoryId,
      qty: qty,
      unit: def.defaultUnit,
      price: null,
      note: o.from === 'onsite' ? '现场新增 · 待填单价（演示）' : '项目库添加 · 待填单价（演示）',
      tags: def.tags.slice(0, 4),
      materialName: def.materialName,
      origin: o.from === 'onsite' ? 'onsite' : 'library',
      createdAt: Date.now()
    };
    var list = s.customItems.concat([item]);
    commit({ customItems: list }, makeEvent('item_added', '添加项目：' + def.name + '（待核价）', { itemId: id }));
    return { ok: true, id: id };
  }

  var OFFICIAL_NAMES = { paint: '墙面涂刷', edge: '窗边起皮', floor: '木地板保护', date: '可施工日期', repair: '基层局部修补' };

  // 解析可编辑字段：空 → null；非数字/≤0 拒绝；单位与记录按上限截断。
  function parseEditPatch(patch) {
    var p = patch || {};
    var fields = {};
    if (Object.prototype.hasOwnProperty.call(p, 'qty')) {
      if (p.qty === '' || p.qty === null) fields.qty = null;
      else {
        var q = Number(p.qty);
        if (!isFinite(q) || q <= 0) return { ok: false, error: '数量需要是大于 0 的数字。' };
        fields.qty = Math.round(q * 100) / 100;
      }
    }
    if (Object.prototype.hasOwnProperty.call(p, 'price')) {
      if (p.price === '' || p.price === null) fields.price = null;
      else {
        var pr = Number(p.price);
        if (!isFinite(pr) || pr <= 0) return { ok: false, error: '单价需要是大于 0 的数字。' };
        fields.price = Math.round(pr * 100) / 100;
      }
    }
    if (Object.prototype.hasOwnProperty.call(p, 'unit')) fields.unit = String(p.unit == null ? '' : p.unit).trim().slice(0, 12);
    if (Object.prototype.hasOwnProperty.call(p, 'note')) fields.note = String(p.note == null ? '' : p.note).trim().slice(0, 80);
    return { ok: true, fields: fields };
  }

  function updateEditableItem(id, patch) {
    var s = B18.store.get();
    var idx = -1;
    s.customItems.forEach(function (x, i) { if (x.id === id) idx = i; });
    var p = patch || {};

    if (idx >= 0) {
      var parsed = parseEditPatch(p);
      if (!parsed.ok) return parsed;
      var next = Object.assign({}, s.customItems[idx], parsed.fields);
      var list = s.customItems.slice();
      list[idx] = next;
      var complete = next.qty != null && next.price != null && next.qty > 0 && next.price > 0;
      var text = '调整项目：' + next.name + '（' + (next.qty == null ? '数量待填' : next.qty + ' ' + (next.unit || '项')) + '，' + (next.price == null ? '单价待填' : '单价 ¥' + next.price) + '）' + (complete ? ' · 演示小计' : ' · 待核价');
      commit({ customItems: list }, makeEvent('item_updated', text, { itemId: id }), true);
      return { ok: true };
    }

    if (Object.prototype.hasOwnProperty.call(OFFICIAL_NAMES, id)) {
      if (!B18.quote.isOfficialTemplate(s)) return { ok: false, error: '官方样例行只在官方样例模板里可编辑。' };
      if (id === 'repair' && !s.onsiteConfirmed) return { ok: false, error: '现场核查确认后才可编辑基层局部修补。' };
      if (id === 'date') {
        if (Object.prototype.hasOwnProperty.call(p, 'qty') || Object.prototype.hasOwnProperty.call(p, 'price') || Object.prototype.hasOwnProperty.call(p, 'unit')) {
          return { ok: false, error: '可施工日期只修改记录，不参与计价。' };
        }
      }
      var parsed2 = parseEditPatch(p);
      if (!parsed2.ok) return parsed2;
      if (!Object.keys(parsed2.fields).length) return { ok: true };
      var edits = Object.assign({}, s.officialEdits || {});
      edits[id] = Object.assign({}, edits[id] || {}, parsed2.fields);
      var probe = Object.assign({}, s, { officialEdits: edits });
      var row = B18.quote.rows(probe).filter(function (r) { return r.id === id; })[0];
      var desc = id === 'date'
        ? '记录：' + (row && row.note ? row.note : '待填')
        : (row && row.qty != null ? row.qty + ' ' + (row.unit || '项') : '数量待填') + '，' + (row && row.price != null ? '单价 ¥' + row.price : '单价待填');
      commit({ officialEdits: edits }, makeEvent('item_updated', '调整官方样例：' + OFFICIAL_NAMES[id] + '（' + desc + '）', { itemId: id }), true);
      return { ok: true };
    }
    return { ok: false, error: '没有找到这个可编辑项目。' };
  }

  function resetOfficialItem(id) {
    if (!Object.prototype.hasOwnProperty.call(OFFICIAL_NAMES, id)) return { ok: false, error: '没有找到这个官方样例行。' };
    var s = B18.store.get();
    if (!s.officialEdits || !s.officialEdits[id]) return { ok: true };
    var edits = Object.assign({}, s.officialEdits);
    delete edits[id];
    commit({ officialEdits: edits }, makeEvent('official_reset', '还原官方样例：' + OFFICIAL_NAMES[id], { itemId: id }));
    return { ok: true };
  }

  function removeCustomItem(id) {
    var s = B18.store.get();
    var target = null;
    var list = s.customItems.filter(function (x) {
      if (x.id === id) { target = x; return false; }
      return true;
    });
    if (!target) return { ok: false, error: '没有找到这个可移除项目。' };
    commit({ customItems: list }, makeEvent('item_removed', '移除项目：' + target.name, { itemId: id }));
    return { ok: true };
  }

  function resetDemo() {
    B18.store.reset();
    if (B18.session) B18.session.role = 'customer';
    try { window.localStorage.setItem(B18.STORAGE_KEY + '.role', 'customer'); } catch (err) {}
    return { ok: true };
  }

  // 所有动作统一经过角色守卫：越权直接返回 { ok:false, error }，不改状态。
  function guard(name, fn) {
    return function () {
      if (!B18.roles || !B18.roles.can(B18.session.role, name)) {
        return B18.roles && B18.roles.deny ? B18.roles.deny(name) : { ok: false, error: '当前角色不能执行这个操作。' };
      }
      return fn.apply(null, arguments);
    };
  }

  B18.actions = {
    selectScheme: guard('selectScheme', selectScheme),
    setPrimaryColor: guard('setPrimaryColor', selectScheme),
    toggleCompareColor: guard('toggleCompareColor', toggleCompareColor),
    toggleFavorite: guard('toggleFavorite', toggleFavorite),
    selectStyle: guard('selectStyle', selectStyle),
    applyScope: guard('applyScope', applyScope),
    saveConsult: guard('saveConsult', saveConsult),
    markLearned: guard('markLearned', markLearned),
    generateEstimate: guard('generateEstimate', generateEstimate),
    bookAppointment: guard('bookAppointment', bookAppointment),
    cancelAppointment: guard('cancelAppointment', cancelAppointment),
    toggleApptPrep: guard('toggleApptPrep', toggleApptPrep),
    confirmAppointment: guard('confirmAppointment', confirmAppointment),
    confirmOnsite: guard('confirmOnsite', confirmOnsite),
    issueOnsiteReport: guard('issueOnsiteReport', issueOnsiteReport),
    revokeOnsiteReport: guard('revokeOnsiteReport', revokeOnsiteReport),
    markOnsiteChecksOk: guard('markOnsiteChecksOk', markOnsiteChecksOk),
    placeOrder: guard('placeOrder', placeOrder),
    refreshOrder: guard('refreshOrder', refreshOrder),
    orderPurchase: guard('orderPurchase', orderPurchase),
    receivePurchase: guard('receivePurchase', receivePurchase),
    acceptPurchase: guard('acceptPurchase', acceptPurchase),
    startNode: guard('startNode', startNode),
    finishNode: guard('finishNode', finishNode),
    toggleWorkItem: guard('toggleWorkItem', toggleWorkItem),
    addJournal: guard('addJournal', addJournal),
    setOnsiteInfo: guard('setOnsiteInfo', setOnsiteInfo),
    setOnsiteCheck: guard('setOnsiteCheck', setOnsiteCheck),
    addSiteMeasure: guard('addSiteMeasure', addSiteMeasure),
    removeSiteMeasure: guard('removeSiteMeasure', removeSiteMeasure),
    addSiteIssue: guard('addSiteIssue', addSiteIssue),
    setSiteIssueStatus: guard('setSiteIssueStatus', setSiteIssueStatus),
    removeSiteIssue: guard('removeSiteIssue', removeSiteIssue),
    setOnsiteSign: guard('setOnsiteSign', setOnsiteSign),
    reportNodeProgress: guard('reportNodeProgress', reportNodeProgress),
    setNodePlan: guard('setNodePlan', setNodePlan),
    addDailyReport: guard('addDailyReport', addDailyReport),
    removeDailyReport: guard('removeDailyReport', removeDailyReport),
    addMaterialUse: guard('addMaterialUse', addMaterialUse),
    removeMaterialUse: guard('removeMaterialUse', removeMaterialUse),
    setBuildRates: guard('setBuildRates', setBuildRates),
    acceptBuild: guard('acceptBuild', acceptBuild),
    confirmNodeAccept: guard('confirmNodeAccept', confirmNodeAccept),
    rejectNodeAccept: guard('rejectNodeAccept', rejectNodeAccept),
    confirmBuildAccept: guard('confirmBuildAccept', confirmBuildAccept),
    rejectBuildAccept: guard('rejectBuildAccept', rejectBuildAccept),
    setNodeNote: guard('setNodeNote', setNodeNote),
    updateSiteMeasure: guard('updateSiteMeasure', updateSiteMeasure),
    updateSiteIssue: guard('updateSiteIssue', updateSiteIssue),
    updateDailyReport: guard('updateDailyReport', updateDailyReport),
    updateMaterialUse: guard('updateMaterialUse', updateMaterialUse),
    updateJournal: guard('updateJournal', updateJournal),
    createContract: guard('createContract', createContract),
    signContract: guard('signContract', signContract),
    updateContract: guard('updateContract', updateContract),
    revokeContract: guard('revokeContract', revokeContract),
    undo: guard('undo', undo),
    switchTemplate: guard('switchTemplate', switchTemplate),
    restoreOfficialSample: guard('restoreOfficialSample', restoreOfficialSample),
    addLibraryItem: guard('addLibraryItem', addLibraryItem),
    updateItem: guard('updateItem', updateEditableItem),
    updateCustomItem: guard('updateCustomItem', updateEditableItem),
    resetOfficialItem: guard('resetOfficialItem', resetOfficialItem),
    removeCustomItem: guard('removeCustomItem', removeCustomItem),
    resetDemo: guard('resetDemo', resetDemo)
    };
})();

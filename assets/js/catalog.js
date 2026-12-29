(function () {
  'use strict';

  var B18 = window.B18 = window.B18 || {};

  // 可扩展演示目录：只有项目名称、单位、标签、做法与配色示意。
  // 除标注 official 的条目外，不包含任何企业报价；单价一律由使用者在扩展方案中填写并标“演示”。
  var COLOR_FAMILIES = [
    { id: 'neutral', name: '中性', hint: '米白、浅灰与低饱和中性色' },
    { id: 'warm',    name: '暖调', hint: '奶咖、杏色与陶土色系' },
    { id: 'cool',    name: '冷调', hint: '雾蓝与灰蓝' },
    { id: 'natural', name: '自然', hint: '豆绿、鼠尾草绿与墨绿' }
  ];

  var COLORS = [
    // 官方样例两色（保留原 id，兼容旧状态）
    { id: 'cream', name: '米白', en: 'CREAM', family: 'neutral', official: true, wall: '#efe6d5', note: '温暖、显亮', desc: '暖调米白，柔和提亮，保留木地板的温度感。' },
    { id: 'grey', name: '浅灰', en: 'GREY', family: 'neutral', official: true, wall: '#d7dbd8', note: '冷静、耐看', desc: '低饱和浅灰，安静克制，现代感更强。' },
    // 演示色卡 14 色
    { id: 'warm_white', name: '暖白', en: 'WARM WHITE', family: 'neutral', official: false, wall: '#f6f0e4', note: '柔和、百搭', desc: '比纯白更柔和，适合采光一般的房间。' },
    { id: 'oatmeal', name: '燕麦白', en: 'OATMEAL', family: 'neutral', official: false, wall: '#e7dcc8', note: '低饱和、自然', desc: '带一点灰度的燕麦色，安静耐看。' },
    { id: 'graphite', name: '石墨灰', en: 'GRAPHITE', family: 'neutral', official: false, wall: '#8a8f94', note: '克制、偏冷', desc: '较深的中性灰，适合做单面背景墙。' },
    { id: 'milk_coffee', name: '奶咖', en: 'MILK COFFEE', family: 'warm', official: false, wall: '#d8c2aa', note: '温润、耐脏', desc: '带奶感的浅咖色，和木地板容易协调。' },
    { id: 'apricot', name: '浅杏', en: 'APRICOT', family: 'warm', official: false, wall: '#ecd3b2', note: '明快、偏暖', desc: '比米白更暖一些的杏色，提亮空间。' },
    { id: 'light_camel', name: '浅驼', en: 'LIGHT CAMEL', family: 'warm', official: false, wall: '#d3bea2', note: '沉稳、柔和', desc: '浅驼色增加空间的包裹感，不显沉闷。' },
    { id: 'terracotta', name: '陶土粉', en: 'TERRACOTTA', family: 'warm', official: false, wall: '#dfb4a3', note: '柔和、带一点陶土色', desc: '低饱和陶土粉，暖而不甜腻。' },
    { id: 'dusty_rose', name: '藕粉', en: 'DUSTY ROSE', family: 'warm', official: false, wall: '#d9b7b2', note: '温柔、低饱和', desc: '偏灰的藕粉色，适合卧室或背景墙。' },
    { id: 'cocoa', name: '可可棕', en: 'COCOA', family: 'warm', official: false, wall: '#a98a74', note: '更深的暖棕', desc: '较深的暖棕，建议只做单面墙或局部。' },
    { id: 'mist_blue', name: '雾蓝', en: 'MIST BLUE', family: 'cool', official: false, wall: '#b7cdd7', note: '清爽、安静', desc: '带灰度的浅蓝，清爽不刺眼。' },
    { id: 'gray_blue', name: '灰蓝', en: 'GRAY BLUE', family: 'cool', official: false, wall: '#90a8ba', note: '克制、耐看', desc: '蓝与灰之间，适合书房或客厅背景墙。' },
    { id: 'pea_green', name: '豆绿', en: 'PEA GREEN', family: 'natural', official: false, wall: '#c9d4bd', note: '清新、自然', desc: '浅豆绿带出一点自然气息，配木地板自然。' },
    { id: 'sage', name: '鼠尾草绿', en: 'SAGE', family: 'natural', official: false, wall: '#a9bfa7', note: '低饱和、安静', desc: '灰调的鼠尾草绿，安静耐看。' },
    { id: 'ink_green', name: '墨绿', en: 'INK GREEN', family: 'natural', official: false, wall: '#477064', note: '复古、稳重', desc: '较深的墨绿，适合单面墙或局部点缀。' }
  ].map(function (c) {
    c.img = 'assets/img/room-' + c.id + '.webp';
    return c;
  });

  var CATEGORIES = [
    { id: 'walls', name: '墙顶面', hint: '涂刷、基层修补与线条' },
    { id: 'floor', name: '地面', hint: '木地板、瓷砖与收口' },
    { id: 'doors', name: '门窗', hint: '门扇、门套、五金与窗边' },
    { id: 'cabinets', name: '柜体与台面', hint: '门板、台面与柜体五金' },
    { id: 'mep', name: '水电与设备', hint: '开关、灯具与卫浴五金' }
  ];

  var UNITS = ['平方米', '种', '项', '米', '处', '块', '扇', '套', '个', '组', '间'];

  function item(id, name, categoryId, defaultUnit, tags, materialName, official) {
    return {
      id: id,
      name: name,
      categoryId: categoryId,
      defaultUnit: defaultUnit,
      tags: tags,
      materialName: materialName,
      official: !!official
    };
  }

  var LIBRARY = [
    // 墙顶面
    item('wall_paint', '墙面涂刷', 'walls', '平方米', ['净味面漆', '耐擦洗', '浅色系', '局部修补'], '墙面涂料', true),
    item('ceiling_paint', '顶面涂刷', 'walls', '平方米', ['净味面漆', '白色系', '局部修补'], '顶面涂料'),
    item('wall_base_repair', '墙面基层修补', 'walls', '平方米', ['局部铲除', '防潮底漆', '贴网格布', '找平腻子'], '基层修补材料'),
    item('edge_peeling', '窗边起皮', 'walls', '平方米', ['局部铲补', '贴网格布', '防霉封闭', '窗台密封'], '窗边修补材料', true),
    item('plaster_cornice', '石膏线 / 顶角线', 'walls', '米', ['石膏线', 'PU 线条', '修补接缝', '同色涂刷'], '线条材料'),
    item('wall_moisture', '墙面防潮 / 防霉', 'walls', '平方米', ['防潮底漆', '防霉封闭', '背水面处理', '窗台密封'], '防潮防霉材料'),
    item('local_repair', '基层局部修补', 'walls', '平方米', ['局部铲除', '防潮底漆', '贴网格布', '找平腻子'], '基层修补材料', true),
    // 地面
    item('floor_protection', '木地板保护', 'floor', '平方米', ['原样保护', '成品保护垫', '局部修补'], '成品保护材料', true),
    item('tile_repair', '瓷砖修补', 'floor', '处', ['空鼓修补', '填缝', '釉面修补', '局部换砖'], '瓷砖修补材料'),
    item('tile_laying', '瓷砖铺贴', 'floor', '平方米', ['釉面砖', '仿古砖', '木纹砖', '薄贴'], '瓷砖'),
    item('grout', '美缝', 'floor', '平方米', ['环氧彩砂', '瓷缝剂', '防水美缝', '浅灰色', '深灰色'], '美缝材料'),
    item('skirting', '踢脚线', 'floor', '米', ['瓷砖踢脚线', '木质踢脚线', '更换破损段'], '踢脚线材料'),
    item('threshold_stone', '门槛石', 'floor', '块', ['天然石材', '人造石', '同色收口', '更换破损'], '门槛石'),
    // 门窗
    item('interior_door_renovation', '室内门翻新', 'doors', '扇', ['改色', '贴膜', '烤漆', '门套同色'], '门板改色材料'),
    item('door_replacement', '整门更换', 'doors', '扇', ['实木复合门', '免漆门', '烤漆门', '带门套'], '门扇'),
    item('door_frame', '门套 / 垭口', 'doors', '套', ['同色门套', '局部修补', '更换门套', '线条收口'], '门套材料'),
    item('door_lock_hardware', '门锁五金', 'doors', '套', ['静音锁', '执手锁', '合页更换', '门吸更换'], '门锁五金'),
    item('window_trim_repair', '窗框 / 窗台修补', 'doors', '处', ['密封胶', '窗台板更换', '框体修补', '打胶收边'], '窗框修补材料'),
    // 柜体与台面
    item('cabinet_door_renovation', '橱柜门板翻新', 'cabinets', '扇', ['改色', '贴膜', '更换门板', '同色门套'], '柜门翻新材料'),
    item('countertop_replace', '台面更换', 'cabinets', '米', ['石英石', '岩板', '不锈钢', '同色收口'], '台面材料'),
    item('cabinet_repair', '柜体修补', 'cabinets', '处', ['柜体加固', '封边修补', '更换门铰', '防潮处理'], '柜体修补材料'),
    item('cabinet_hardware', '柜门五金更换', 'cabinets', '套', ['阻尼铰链', '骑马抽', '拉手'], '柜门五金'),
    // 水电与设备
    item('switch_socket_replace', '开关插座更换', 'mep', '个', ['白色面板', '金色面板', '带 USB', '防水盖'], '开关插座'),
    item('light_replace', '灯具更换', 'mep', '套', ['吸顶灯', '筒灯', '线性灯', '同色灯罩'], '灯具'),
    item('bathroom_hardware', '卫浴五金更换', 'mep', '套', ['花洒', '毛巾架', '水龙头', '地漏'], '卫浴五金')
  ];

  // 施工节点：每个项目归属的工序节点（节点顺序固定，见 BUILD_NODE_ORDER / BUILD_NODES）。
  // 采购项由已定价的清单行派生，节点由采购项的 node 归组：只显示有采购项的节点 + 成品保护 + 竣工验收。
  var ITEM_NODE = {
    floor_protection: 'protect',
    tile_repair: 'masonry', tile_laying: 'masonry', grout: 'masonry', skirting: 'masonry', threshold_stone: 'masonry',
    wall_paint: 'paint', ceiling_paint: 'paint', wall_base_repair: 'paint', edge_peeling: 'paint', plaster_cornice: 'paint', wall_moisture: 'paint', local_repair: 'paint',
    interior_door_renovation: 'install', door_replacement: 'install', door_frame: 'install', door_lock_hardware: 'install', window_trim_repair: 'install',
    cabinet_door_renovation: 'install', countertop_replace: 'install', cabinet_repair: 'install', cabinet_hardware: 'install',
    switch_socket_replace: 'install', light_replace: 'install', bathroom_hardware: 'install'
  };
  var PACKAGE_NODE = { kitchen_redo: 'demolish', bath_redo: 'demolish', mep_full_redo: 'mep' };
  LIBRARY.forEach(function (it) { it.node = ITEM_NODE[it.id] || ''; });

  function nodeOfItem(itemId) {
    return ITEM_NODE[itemId] || PACKAGE_NODE[itemId] || '';
  }

  // v1.6：12 道标准工序（主体拆改 → 水电 → 防水 → 泥瓦 → 木工 → 油工 → 主材安装 → 竣工验收）。
  // days = 演示默认工期（日历天），施工单生成时按工序顺序顺延出默认计划，可逐节点改。
  // items = 施工项清单：工程管家在「施工节点」页签逐项勾选，勾选结果计入节点进度。
  var BUILD_NODE_ORDER = ['kickoff', 'protect', 'demolish', 'mep', 'waterproof', 'masonry', 'wood', 'paint', 'cabinet', 'install', 'clean', 'final'];
  var BUILD_NODES = {
    kickoff: { id: 'kickoff', name: '开工交底', days: 1, items: [
      { id: 'site', name: '现场交底' }, { id: 'protect_plan', name: '保护方案' }, { id: 'material_plan', name: '材料进场计划' }, { id: 'schedule', name: '工期确认' }
    ] },
    protect: { id: 'protect', name: '成品保护', days: 1, items: [
      { id: 'floor', name: '地面保护' }, { id: 'door', name: '门窗门套保护' }, { id: 'furniture', name: '成品家具遮盖' }, { id: 'point', name: '水电点位封盖' }
    ] },
    demolish: { id: 'demolish', name: '主体拆改', days: 2, items: [
      { id: 'line', name: '拆除放线' }, { id: 'remove', name: '拆除施工' }, { id: 'trash', name: '垃圾清运' }, { id: 'check', name: '结构安全复核' }
    ] },
    mep: { id: 'mep', name: '水电改造', days: 4, items: [
      { id: 'line', name: '定位放线' }, { id: 'groove', name: '开槽布管' }, { id: 'wire', name: '穿线' }, { id: 'test', name: '打压试验' }, { id: 'accept', name: '隐蔽验收' }
    ] },
    waterproof: { id: 'waterproof', name: '防水工程', days: 3, items: [
      { id: 'base', name: '基层找坡' }, { id: 'coat', name: '防水涂刷' }, { id: 'pond', name: '闭水试验' }, { id: 'accept', name: '防水验收' }
    ] },
    masonry: { id: 'masonry', name: '泥瓦铺贴', days: 3, items: [
      { id: 'wall', name: '墙面基层' }, { id: 'walltile', name: '墙砖铺贴' }, { id: 'floortile', name: '地砖铺贴' }, { id: 'hollow', name: '空鼓检查' }, { id: 'grout', name: '美缝' }
    ] },
    wood: { id: 'wood', name: '木工工程', days: 3, items: [
      { id: 'frame', name: '吊顶龙骨' }, { id: 'board', name: '石膏板安装' }, { id: 'cabinet', name: '柜体基层' }, { id: 'doorframe', name: '门套基层' }, { id: 'accept', name: '木工验收' }
    ] },
    paint: { id: 'paint', name: '墙面施工', days: 3, items: [
      { id: 'strip', name: '基层铲除' }, { id: 'repair', name: '修补找平' }, { id: 'putty', name: '腻子两遍' }, { id: 'sand', name: '打磨' }, { id: 'primer', name: '底漆' }, { id: 'top', name: '面漆' }, { id: 'accept', name: '墙面验收' }
    ] },
    cabinet: { id: 'cabinet', name: '定制安装', days: 2, items: [
      { id: 'measure', name: '复尺下单' }, { id: 'body', name: '柜体安装' }, { id: 'door', name: '柜门五金' }, { id: 'finish', name: '收口' }
    ] },
    install: { id: 'install', name: '主材安装', days: 2, items: [
      { id: 'door', name: '木门安装' }, { id: 'light', name: '灯具安装' }, { id: 'socket', name: '开关插座' }, { id: 'bath', name: '卫浴洁具' }, { id: 'floor', name: '地板与踢脚线' }
    ] },
    clean: { id: 'clean', name: '开荒保洁', days: 1, items: [
      { id: 'dust', name: '清尘' }, { id: 'glass', name: '玻璃清洁' }, { id: 'floor', name: '地面清洁' }, { id: 'trash', name: '垃圾清运' }
    ] },
    final: { id: 'final', name: '竣工验收', days: 1, items: [
      { id: 'self', name: '自检' }, { id: 'fix', name: '整改' }, { id: 'owner', name: '业主验收' }, { id: 'docs', name: '资料移交' }
    ] }
  };

  // v1.5：现场核查表（官方模板 8 行，扩展模板只显示 4 行通用项）；结论只记录，不影响金额。
  var ONSITE_CHECKS = [
    { id: 'paint', name: '墙面涂刷', sub: '32 平方米 · 已计价', officialOnly: true },
    { id: 'repair', name: '基层局部修补', sub: '本次确认 · 按实测面积计价', officialOnly: true },
    { id: 'edge', name: '窗边起皮整体处理范围', sub: '仍待核查 · 仅记录，不改变金额', officialOnly: true },
    { id: 'floor', name: '木地板保护', sub: '仍待核查 · 仅记录，不改变金额', officialOnly: true },
    { id: 'door', name: '入户门与门套', sub: '常规检查 · 只记录', officialOnly: false },
    { id: 'window', name: '窗户开合与密封', sub: '常规检查 · 只记录', officialOnly: false },
    { id: 'plumbing', name: '给排水点位', sub: '常规检查 · 只记录', officialOnly: false },
    { id: 'electric', name: '开关插座与回路', sub: '常规检查 · 只记录', officialOnly: false }
  ];
  var ONSITE_CHECK_STATUS = [['', '待记录'], ['ok', '正常'], ['fix', '需处理'], ['na', '不涉及']];
  var ONSITE_WEATHER = [['', '未填'], ['sunny', '晴'], ['cloudy', '阴'], ['rain', '雨'], ['snow', '雪'], ['other', '其它']];
  var REPORT_WEATHER = [['sunny', '晴'], ['cloudy', '阴'], ['rain', '雨'], ['snow', '雪'], ['other', '其它']];
  var ISSUE_LEVELS = [['normal', '一般'], ['important', '重要'], ['urgent', '紧急']];
  // 模板只给出“演示范围 + 示例数量”；非官方模板的单价一律留空，由使用者以演示填写。
  var TEMPLATES = [
    {
      id: 'official', name: '保留木地板的客厅', badge: '官方样例', isOfficial: true,
      desc: '组委会 7 条模拟记录：32㎡ 墙面涂刷、3 项待核查、现场新增 3㎡ 基层局部修补。',
      scope: []
    },
    {
      id: 'bedroom', name: '卧室轻改', badge: '扩展模板', isOfficial: false,
      desc: '卧室墙顶面、木地板保护、室内门与开关灯具的轻改清单；数量为示例，单价待填。',
      scope: [
        { itemId: 'wall_paint', qty: 24, note: '卧室墙面 · 示例数量' },
        { itemId: 'ceiling_paint', qty: 24, note: '卧室顶面 · 示例数量' },
        { itemId: 'floor_protection', qty: 18, note: '保留木地板 · 示例数量' },
        { itemId: 'interior_door_renovation', qty: 1, note: '室内门 1 扇 · 示例数量' },
        { itemId: 'switch_socket_replace', qty: 4, note: '开关插座 · 示例数量' },
        { itemId: 'light_replace', qty: 1, note: '卧室灯具 · 示例数量' }
      ]
    },
    {
      id: 'kitchen', name: '厨房局部翻新', badge: '扩展模板', isOfficial: false,
      desc: '厨房墙顶面、瓷砖美缝、橱柜门板与台面的局部翻新清单；数量为示例，单价待填。',
      scope: [
        { itemId: 'wall_paint', qty: 18, note: '厨房墙面 · 示例数量' },
        { itemId: 'ceiling_paint', qty: 8, note: '厨房顶面 · 示例数量' },
        { itemId: 'tile_repair', qty: 2, note: '瓷砖修补 · 示例数量' },
        { itemId: 'grout', qty: 12, note: '美缝 · 示例数量' },
        { itemId: 'cabinet_door_renovation', qty: 6, note: '橱柜门板 · 示例数量' },
        { itemId: 'countertop_replace', qty: 3, note: '台面 · 示例数量' },
        { itemId: 'switch_socket_replace', qty: 4, note: '开关插座 · 示例数量' },
        { itemId: 'light_replace', qty: 2, note: '厨房灯具 · 示例数量' }
      ]
    },
    {
      id: 'bath', name: '卫生间干区翻新', badge: '扩展模板', isOfficial: false,
      desc: '卫生间干区防潮、瓷砖修补、美缝与五金更换；数量为示例，单价待填。',
      scope: [
        { itemId: 'wall_moisture', qty: 12, note: '干区墙面 · 示例数量' },
        { itemId: 'ceiling_paint', qty: 5, note: '干区顶面 · 示例数量' },
        { itemId: 'tile_repair', qty: 3, note: '瓷砖修补 · 示例数量' },
        { itemId: 'grout', qty: 10, note: '美缝 · 示例数量' },
        { itemId: 'bathroom_hardware', qty: 1, note: '卫浴五金 · 示例数量' },
        { itemId: 'switch_socket_replace', qty: 2, note: '开关插座 · 示例数量' },
        { itemId: 'light_replace', qty: 1, note: '灯具 · 示例数量' }
      ]
    },
    {
      id: 'rental', name: '出租房整屋轻改', badge: '扩展模板', isOfficial: false,
      desc: '出租房整屋墙顶面、门与开关灯具的轻改清单；数量为示例，单价待填。',
      scope: [
        { itemId: 'wall_paint', qty: 65, note: '整屋墙面 · 示例数量' },
        { itemId: 'ceiling_paint', qty: 40, note: '整屋顶面 · 示例数量' },
        { itemId: 'floor_protection', qty: 50, note: '成品保护 · 示例数量' },
        { itemId: 'interior_door_renovation', qty: 4, note: '室内门 · 示例数量' },
        { itemId: 'switch_socket_replace', qty: 10, note: '开关插座 · 示例数量' },
        { itemId: 'light_replace', qty: 5, note: '灯具 · 示例数量' },
        { itemId: 'skirting', qty: 30, note: '踢脚线 · 示例数量' },
        { itemId: 'local_repair', qty: 5, note: '局部修补 · 示例数量' }
      ]
    },
    {
      id: 'blank', name: '空白方案', badge: '自定义', isOfficial: false,
      desc: '从项目库自由添加，所有项目先以待核价进入；单价由演示填写。',
      scope: []
    },
    {
      // 由「改造范围」生成清单时使用的隐藏模板：不出现在方案抽屉的 6 张卡里，显示名取 state.scope.label。
      id: 'scope', name: '按改造范围生成', badge: '改造范围', isOfficial: false, hidden: true,
      desc: '按「改造范围」生成：数量为示例、单价待填；非组委会数据。',
      scope: []
    }
  ];

  // ---------- v1.3 风格 → 配色 ----------
  // 风格只存颜色 id 的推荐组合，不复制颜色数据；14 个演示色都至少落在一个演示风格里，官方 2 色只在「官方样例」风格里。
  var STYLES = [
    { id: 'official', name: '官方样例', tagline: '米白 / 浅灰', desc: '组委会样例的两版配色；不改变 32㎡ × 30 元的暂估。', fit: '官方 5 分钟主线', colors: ['cream', 'grey'] },
    { id: 'cream_wood', name: '奶油原木', tagline: '暖白 + 奶咖 / 浅杏 / 浅驼', desc: '暖白打底，奶咖或浅杏上墙，浅驼做柜体与软装；和木地板容易协调。', fit: '保留木地板、采光一般、想显亮的客厅', colors: ['warm_white', 'oatmeal', 'milk_coffee', 'apricot', 'light_camel'] },
    { id: 'modern_min', name: '现代简约', tagline: '暖白留白 + 石墨灰 / 雾蓝 / 灰蓝', desc: '大面积暖白留白，单面石墨灰、雾蓝或灰蓝做背景墙；克制耐看。', fit: '喜欢干净线条与冷调单面墙的客厅', colors: ['warm_white', 'oatmeal', 'graphite', 'mist_blue', 'gray_blue'] },
    { id: 'natural_nordic', name: '自然北欧', tagline: '豆绿 / 鼠尾草绿 + 暖白', desc: '豆绿或鼠尾草绿上墙，暖白、燕麦白留白，浅驼收口；配浅木色自然。', fit: '喜欢绿植、浅木家具的自然氛围', colors: ['pea_green', 'sage', 'warm_white', 'oatmeal', 'light_camel'] },
    { id: 'midcentury', name: '复古中古', tagline: '陶土粉 / 藕粉 + 可可棕 / 墨绿', desc: '陶土粉或藕粉打底，可可棕、墨绿做单面墙；复古但不甜腻。', fit: '喜欢中古家具与深色单面墙的家', colors: ['terracotta', 'dusty_rose', 'cocoa', 'ink_green', 'light_camel'] },
    { id: 'quiet_gray', name: '静奢灰调', tagline: '石墨灰 / 灰蓝 + 燕麦白 / 藕粉 / 鼠尾草绿', desc: '灰调为主，燕麦白打底，藕粉或鼠尾草绿做点缀；低调安静。', fit: '偏好灰调、低饱和与安静氛围的家', colors: ['graphite', 'gray_blue', 'oatmeal', 'dusty_rose', 'sage'] }
  ];

  // ---------- v1.3 改造范围 ----------
  // 口径照公开同赛道工程 wangshifu-repair（README 五、报价怎么算）：
  // 整屋全改按施工面积、厨卫整间重做按间、只改一部分按项 / 按㎡ / 按处。
  // 这里的数量全部是示例；单价一律留空（待核价），不写企业报价。
  var WHOLE_LIGHT = [
    { itemId: 'wall_paint', qty: 65, note: '整屋墙面 · 90㎡ 示例' },
    { itemId: 'ceiling_paint', qty: 40, note: '整屋顶面 · 示例' },
    { itemId: 'floor_protection', qty: 50, note: '成品保护 · 示例' },
    { itemId: 'interior_door_renovation', qty: 4, note: '室内门 · 示例' },
    { itemId: 'switch_socket_replace', qty: 10, note: '开关插座 · 示例' },
    { itemId: 'light_replace', qty: 5, note: '灯具 · 示例' },
    { itemId: 'skirting', qty: 30, note: '踢脚线 · 示例' },
    { itemId: 'local_repair', qty: 5, note: '基层局部修补 · 示例' }
  ];
  var KITCHEN_REDO = { code: 'kitchen_redo', name: '厨房整间重做', qty: 1, unit: '间', categoryId: 'mep', materialName: '厨房整装材料', tags: ['整间重做', '拆旧', '防水', '贴砖', '洁具五金'], note: '含拆旧、防水、贴砖、洁具安装 · 示例 1 间' };
  var BATH_REDO = { code: 'bath_redo', name: '卫生间整间重做', qty: 1, unit: '间', categoryId: 'mep', materialName: '卫生间整装材料', tags: ['整间重做', '防水', '贴砖', '洁具五金'], note: '含防水、贴砖、美缝、卫浴五金 · 示例 1 间' };
  var MEP_FULL = { code: 'mep_full_redo', name: '水电全改（老房）', qty: 1, unit: '项', categoryId: 'mep', materialName: '水电改造材料', tags: ['水电全改', '老房', '按项'], note: '看户型和点位数量 · 示例 1 项' };

  var SCOPES = {
    whole: {
      id: 'whole', name: '整屋全改', desc: '整套一起改：墙顶面、门与开关灯具起步，按程度再加厨卫与水电。',
      levels: [
        { id: 'light', name: '轻改', desc: '墙顶面 + 门 + 开关灯具，不拆不改水电', items: WHOLE_LIGHT, refs: ['whole_half', 'whole_full'] },
        { id: 'standard', name: '标准', desc: '轻改 + 厨房、卫生间整间重做', items: WHOLE_LIGHT.concat([KITCHEN_REDO, BATH_REDO]), refs: ['whole_half', 'whole_full', 'whole_total'] },
        { id: 'deep', name: '深度', desc: '标准 + 水电全改', items: WHOLE_LIGHT.concat([KITCHEN_REDO, BATH_REDO, MEP_FULL]), refs: ['whole_half', 'whole_full', 'whole_total', 'mep_redo'] }
      ],
      packs: [
        { id: 'half', name: '半包', desc: '人工 + 辅材，主材自购' },
        { id: 'full', name: '全包', desc: '人工 + 辅材 + 主材' }
      ]
    },
    partial: {
      id: 'partial', name: '局部改', desc: '只动一个空间：整间重做，或只改其中几项。',
      rooms: [
        {
          id: 'kitchen', name: '厨房',
          redo: { label: '厨房整间重做', items: [KITCHEN_REDO], refs: ['kitchen_bath_redo', 'kitchen_6'] },
          parts: [
            { id: 'wall_paint', label: '只刷墙面', qty: 18 },
            { id: 'ceiling_paint', label: '只换顶面', qty: 8 },
            { id: 'cabinet_door_renovation', label: '只换橱柜门板', qty: 6 },
            { id: 'countertop_replace', label: '只换台面', qty: 3 },
            { id: 'grout', label: '只做美缝', qty: 12 },
            { id: 'tile_repair', label: '只补瓷砖', qty: 2 },
            { id: 'cabinet_hardware', label: '只换柜门五金', qty: 2 },
            { id: 'switch_socket_replace', label: '只换开关插座', qty: 4 },
            { id: 'light_replace', label: '只换灯具', qty: 2 }
          ]
        },
        {
          id: 'bath', name: '卫生间',
          redo: { label: '卫生间整间重做', items: [BATH_REDO], refs: ['kitchen_bath_redo'] },
          parts: [
            { id: 'wall_moisture', label: '只做墙面防潮', qty: 12 },
            { id: 'wall_paint', label: '只刷墙面', qty: 12 },
            { id: 'ceiling_paint', label: '只换顶面', qty: 5 },
            { id: 'tile_repair', label: '只补瓷砖', qty: 3 },
            { id: 'grout', label: '只做美缝', qty: 10 },
            { id: 'bathroom_hardware', label: '只换卫浴五金', qty: 1 },
            { id: 'switch_socket_replace', label: '只换开关插座', qty: 2 },
            { id: 'light_replace', label: '只换灯具', qty: 1 }
          ]
        },
        {
          id: 'bedroom', name: '卧室',
          redo: {
            label: '卧室整间重做', refs: [],
            items: [
              { itemId: 'wall_paint', qty: 24, note: '卧室墙面 · 示例' },
              { itemId: 'ceiling_paint', qty: 24, note: '卧室顶面 · 示例' },
              { itemId: 'floor_protection', qty: 18, note: '木地板保护 · 示例' },
              { itemId: 'interior_door_renovation', qty: 1, note: '室内门 · 示例' },
              { itemId: 'switch_socket_replace', qty: 4, note: '开关插座 · 示例' },
              { itemId: 'light_replace', qty: 1, note: '卧室灯具 · 示例' }
            ]
          },
          parts: [
            { id: 'wall_paint', label: '只刷墙面', qty: 24 },
            { id: 'ceiling_paint', label: '只换顶面', qty: 24 },
            { id: 'floor_protection', label: '只做木地板保护', qty: 18 },
            { id: 'interior_door_renovation', label: '只改室内门颜色', qty: 1 },
            { id: 'switch_socket_replace', label: '只换开关插座', qty: 4 },
            { id: 'light_replace', label: '只换灯具', qty: 1 },
            { id: 'skirting', label: '只换踢脚线', qty: 18 }
          ]
        },
        {
          id: 'living', name: '客厅',
          redo: {
            label: '客厅整间重做', refs: ['wall_whole'],
            items: [
              { itemId: 'wall_paint', qty: 30, note: '客厅墙面 · 示例' },
              { itemId: 'ceiling_paint', qty: 20, note: '客厅顶面 · 示例' },
              { itemId: 'floor_protection', qty: 25, note: '木地板保护 · 示例' },
              { itemId: 'interior_door_renovation', qty: 1, note: '室内门 · 示例' },
              { itemId: 'skirting', qty: 20, note: '踢脚线 · 示例' },
              { itemId: 'switch_socket_replace', qty: 6, note: '开关插座 · 示例' },
              { itemId: 'light_replace', qty: 2, note: '客厅灯具 · 示例' }
            ]
          },
          parts: [
            { id: 'wall_paint', label: '只刷墙面', qty: 30 },
            { id: 'ceiling_paint', label: '只换顶面', qty: 20 },
            { id: 'floor_protection', label: '只做木地板保护', qty: 25 },
            { id: 'switch_socket_replace', label: '只换开关插座', qty: 6 },
            { id: 'light_replace', label: '只换灯具', qty: 2 },
            { id: 'skirting', label: '只换踢脚线', qty: 20 },
            { id: 'tile_repair', label: '只补瓷砖', qty: 2 },
            { id: 'grout', label: '只做美缝', qty: 12 }
          ]
        }
      ]
    }
  };

  // 演示参考区间：文字只读、不进 calc、不进 totals。
  var REF_RANGES = [
    { id: 'whole_half', label: '半包（人工 + 辅材，主材自购）', value: '约 600–800 元/㎡', note: '按实际施工面积' },
    { id: 'whole_full', label: '全包（人工 + 辅材 + 主材）', value: '约 1000–1500 元/㎡', note: '看主材档次' },
    { id: 'whole_total', label: '90㎡ 两室一厅整屋翻新', value: '约 8 万–12 万', note: '不砸格局、用成品石膏线可压到 8 万出头' },
    { id: 'kitchen_bath_redo', label: '厨卫整体局改（4–6㎡）', value: '约 1.2 万–2 万元/间', note: '含拆旧、防水、贴砖、洁具安装' },
    { id: 'kitchen_6', label: '6㎡ 厨房整体翻新', value: '约 2 万元起', note: '低于这个价要当心漏项' },
    { id: 'wall_whole', label: '墙面整体翻新（铲墙 + 腻子 + 漆）', value: '约 40–80 元/㎡', note: '常规做法' },
    { id: 'wall_patch', label: '墙面局部修补', value: '按处计价', note: '一周内完工' },
    { id: 'mep_redo', label: '水电全改（老房）', value: '约 8,000–15,000 元', note: '看户型和点位数量' }
  ];
  var REF_RANGE_SOURCE = '参考区间 · 源自公开同赛道工程 wangshifu-repair（西安市场参考区间）· 非旧改云南报价 · 不参与合计 · 以现场核查为准';
  var PRICING_LABELS = { area: '按施工面积（㎡）', room: '按间（元/间）', item: '按项 / 按㎡ / 按处' };

  function byId(list) {
    var map = {};
    list.forEach(function (x) { map[x.id] = x; });
    return map;
  }

  // v1.11：模拟数据的「点选预设」—— 表单里点一下输入框就弹出这些演示文案，选一条直接填入（仍可手打）。
  // 两端共用（index.html 客户系统 + admin.html 管理系统），渲染与交互在 assets/js/pick.js。
  var PRESETS = {
    onsitePeople: ['张工', '张工、业主', '张工、业主、物业', '张工、项目经理', '李顾问、业主'],
    checkNote: ['表面完好，无空鼓开裂', '局部受潮，已与业主说明', '需处理，已拍照留存', '轻微色差，业主接受', '不涉及，未检查'],
    measureName: ['墙面粉化面积', '卫生间闭水面积', '墙面平整度偏差', '地砖空鼓面积', '阴阳角垂直度', '门窗洞口尺寸', '踢脚线长度'],
    measureNote: ['客厅东墙', '卫生间地面', '主卧', '厨房', '阳台', '入户门内侧'],
    issueTitle: ['门口墙皮起鼓', '卫生间门口返潮', '地砖局部空鼓', '开关面板松动', '窗户密封不严', '墙面细微裂缝', '踢脚线脱落'],
    issuePlace: ['入户门', '客厅', '主卧', '次卧', '厨房', '卫生间', '阳台'],
    issueNote: ['待水电改造时一并处理', '已与业主确认，不影响入住', '需材料进场后处理', '已拍照留存'],
    onsiteNote: ['现场已与业主说明，无异议', '局部返潮，已记录并列入待整改', '基层局部修补按 3㎡ 预估，以实测为准', '可施工日期已与业主确认'],
    reportTrade: ['水电工', '泥瓦工', '木工', '油漆工', '安装工', '普工', '综合班组'],
    reportWork: ['完成客餐厅墙面找平', '水电开槽布管完成', '防水涂刷完成，待闭水试验', '墙地砖铺贴完成 80%', '吊顶龙骨安装完成', '柜体安装完成', '墙面腻子打磨完成', '开荒保洁完成'],
    reportIssue: ['无', '等待材料到场', '业主需确认增项', '需调整施工时间', '需协调物业开门'],
    journal: ['开工交底完成，已拍照留存', '水电改造完成，打压试验通过', '防水闭水试验 24 小时无渗漏', '墙地砖铺贴完成', '墙面腻子打磨完成', '柜体安装完成', '竣工验收资料已归档'],
    nodeNote: ['按计划推进', '已完成并自检', '等待材料到场', '需与业主确认增项', '现场已清理', '已拍照留存'],
    acceptNote: ['业主现场确认，无遗留问题', '已整改完成，验收通过', '遗留 1 项，约定 3 日内整改', '按图施工，验收合格'],
    customerAcceptNote: ['验收通过，无异议', '已现场查看，同意进入下一工序', '有问题需要处理'],
    contractAddress: ['昆明市五华区演示路 18 号', '昆明市盘龙区示例小区 3 栋 502', '昆明市官渡区示例花园 6 栋 1201'],
    contractNote: ['补充约定：施工时间 8:30–18:00，周末不施工。', '补充约定：材料进场需提前一天通知业主。', '补充约定：增项超 5% 需业主书面确认。', '补充约定：建筑垃圾由施工方清运至物业指定点。'],
    appointmentNote: ['保留木地板，期望两周内完成', '家里有老人小孩，请做好防尘保护', '需提前一天电话联系', '工作日白天无人，周末在家']
  };

  // v1.12：暂估单「单价」列的演示预设——点单价右侧 ▾ 直接选一条，数字填进单价并重算小计 / 合计（仍可手打任意正数）。
  // 全部是演示单价，非组委会数据、非旧改云南报价。键 = 项目库 itemId 或改造范围整包 code；
  // unit 只用于菜单文案（元/单位），计价仍是「行上的数量 × 工资填的单价」，不读这里。
  var PRICE_PRESETS = {
    // 墙顶面
    wall_paint: { unit: '平方米', prices: [25, 30, 35, 40, 45, 50] },
    ceiling_paint: { unit: '平方米', prices: [25, 30, 35, 40, 45] },
    wall_base_repair: { unit: '平方米', prices: [35, 40, 45, 50, 60] },
    edge_peeling: { unit: '平方米', prices: [30, 40, 50, 60, 80] },
    plaster_cornice: { unit: '米', prices: [12, 15, 18, 20, 25, 30] },
    wall_moisture: { unit: '平方米', prices: [25, 30, 35, 40, 50] },
    local_repair: { unit: '平方米', prices: [30, 35, 40, 45, 50, 60] },
    // 地面
    floor_protection: { unit: '平方米', prices: [5, 8, 10, 12, 15, 20] },
    tile_repair: { unit: '处', prices: [80, 100, 120, 150, 200] },
    tile_laying: { unit: '平方米', prices: [60, 70, 80, 90, 100, 120] },
    grout: { unit: '平方米', prices: [8, 10, 12, 15, 20] },
    skirting: { unit: '米', prices: [10, 15, 20, 25, 30, 40] },
    threshold_stone: { unit: '块', prices: [80, 100, 120, 150, 200] },
    // 门窗
    interior_door_renovation: { unit: '扇', prices: [150, 200, 260, 300, 400, 500] },
    door_replacement: { unit: '扇', prices: [600, 800, 1000, 1200, 1500, 2000] },
    door_frame: { unit: '套', prices: [150, 200, 260, 300, 400] },
    door_lock_hardware: { unit: '套', prices: [60, 80, 100, 150, 200, 300] },
    window_trim_repair: { unit: '处', prices: [80, 100, 150, 200, 300] },
    // 柜体与台面
    cabinet_door_renovation: { unit: '扇', prices: [80, 120, 150, 200, 260, 300] },
    countertop_replace: { unit: '米', prices: [300, 400, 500, 600, 800, 1000] },
    cabinet_repair: { unit: '处', prices: [80, 100, 150, 200, 300] },
    cabinet_hardware: { unit: '套', prices: [50, 80, 100, 150, 200] },
    // 水电与设备
    switch_socket_replace: { unit: '个', prices: [12, 15, 20, 25, 30, 40] },
    light_replace: { unit: '套', prices: [60, 80, 100, 150, 200, 300] },
    bathroom_hardware: { unit: '套', prices: [200, 300, 400, 500, 800, 1000] },
    // 改造范围：整间重做 / 整项（按间、按项）
    kitchen_redo: { unit: '间', prices: [10000, 12000, 15000, 18000, 20000, 25000] },
    bath_redo: { unit: '间', prices: [8000, 10000, 12000, 15000, 18000, 20000] },
    mep_full_redo: { unit: '项', prices: [6000, 8000, 10000, 12000, 15000] }
  };

  B18.catalog = {
    COLOR_FAMILIES: COLOR_FAMILIES,
    COLORS: COLORS,
    COLOR_BY_ID: byId(COLORS),
    CATEGORIES: CATEGORIES,
    CATEGORY_BY_ID: byId(CATEGORIES),
    UNITS: UNITS,
    LIBRARY: LIBRARY,
    ITEM_BY_ID: byId(LIBRARY),
    TEMPLATES: TEMPLATES,
    TEMPLATE_BY_ID: byId(TEMPLATES),
    STYLES: STYLES,
    STYLE_BY_ID: byId(STYLES),
    SCOPES: SCOPES,
    REF_RANGES: REF_RANGES,
    REF_RANGE_BY_ID: byId(REF_RANGES),
    REF_RANGE_SOURCE: REF_RANGE_SOURCE,
    PRICING_LABELS: PRICING_LABELS,
    BUILD_NODE_ORDER: BUILD_NODE_ORDER,
    BUILD_NODES: BUILD_NODES,
    nodeOfItem: nodeOfItem,
    ONSITE_CHECKS: ONSITE_CHECKS,
    ONSITE_CHECK_STATUS: ONSITE_CHECK_STATUS,
    ONSITE_WEATHER: ONSITE_WEATHER,
    REPORT_WEATHER: REPORT_WEATHER,
    ISSUE_LEVELS: ISSUE_LEVELS,
    PRESETS: PRESETS,
    PRICE_PRESETS: PRICE_PRESETS
  };
})();

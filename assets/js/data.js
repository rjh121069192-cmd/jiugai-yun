(function () {
  'use strict';

  var B18 = window.B18;

  // 组委会模拟资料《B18_旧房免拆翻新在线服务_模拟资料.csv》的 7 条记录。
  // 页面与一页说明只引用这 7 条，不另行编造型价。
  B18.data = {
    source: '组委会模拟资料《B18_旧房免拆翻新在线服务_模拟资料.csv》',
    records: [
      { stage: 1, item: '墙面涂刷', qty: 32, unit: '平方米', price: 30, note: '净面积' },
      { stage: 1, item: '配色', qty: 2, unit: '种', price: null, note: '米白与浅灰' },
      { stage: 1, item: '窗边起皮', qty: null, unit: '', price: null, note: '范围待查看' },
      { stage: 1, item: '木地板', qty: null, unit: '', price: null, note: '原样保留，保护费用待核' },
      { stage: 1, item: '期望完工', qty: null, unit: '', price: null, note: '周五前，未确认' },
      { stage: 2, item: '基层局部修补', qty: 3, unit: '平方米', price: 40, note: '额外工序' },
      { stage: 2, item: '施工记录', qty: null, unit: '', price: null, note: '已完成现场检查，未采购' }
    ]
  };
})();

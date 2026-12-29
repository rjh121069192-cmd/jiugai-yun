# B18 演示原型 v1.1 / v1.2 验收记录

验收人：总控（root）  
验收日期：2026-12-28  
验收对象：`F:\ai现代商贸比赛\b18-jiugai-yun`（`main` `ebde99b`，tag `v1.2`）

结论：**v1.1、v1.2 功能与发布验收通过；巡审反馈与最终提交按赛程次日执行。**

## v1.2 增量（官方样例行可编辑）

- 核心提交 `17b7c04`：`officialEdits` 状态、`calc` 官方行叠加改写、`actions.updateItem()` / `resetOfficialItem()`、全局提示条；C 线 `47f67e3`：暂估单官方行与扩展行全部可编辑、已修改徽标、单行还原、整份恢复、打印与移动端适配。
- 可编辑字段：数量、单位、单价、记录；可施工日期只改记录不参与计价；现场确认后的基层局部修补可改；未确认前不可改。
- 官方 `窗边起皮` 2×50 → 官方合计 1,060、待核查 2 项；单行还原回 960/3；`墙面涂刷` 改 40㎡ → 1,200；官方改写后采购数量与行金额联动；整份恢复回官方初始并清空改写。
- 验收：`node tests/calc.test.js` → **23 组、339 条断言通过**；`node tests/e2e.mjs` → **103 条检查通过**（本地 + 线上）；确认态打印 PDF 1 页（未改写/改写后均 1 页）。

## 本轮新增（相对 v1.0）

- 16 色配色工作室（官方 2 + 演示 14，4 个色系；3 格对比、设主色、16 张 webp 预置示意）
- 5 类 25 项项目库（`materialName`、标签、默认单位）；项目库抽屉在暂估单与现场共用
- 6 个方案模板（官方样例 + 卧室 / 厨房 / 卫生间干区 / 出租房整屋 + 空白）
- 官方样例锁定；扩展行数量+演示单价同时为正才进「扩展项（演示填写）」；官方小计保持 960 / 1,080、3 项待核查
- 头部「方案」抽屉：模板切换 + 最近 40 条变更记录；非官方模板全局提示条
- 扩展模板现场确认不自动注入官方 3㎡×40；采购按已定价项目的 `materialName` 推导
- 知识问答 6 题 → 3 组 12 题

## G1 分线验收

| 线 | 提交 | 实际改动文件 | 结果 |
|---|---|---|---|
| 基础（总控） | `01e0c78` | catalog / contract / calc / store / actions / item-picker / workspace / app / index / workspace.css / 16 图 / tests | 21 组 295 断言通过；16 色、25 项、6 模板 |
| B 配色 + 知识 | `9e84578` | screens/design.js、knowledge.js、design.css、knowledge.css | 14 张演示色卡、3 格对比、设主色、12 题 3 组；CDP 实测通过 |
| C 暂估单 | `636e212` | screens/quote.js、quote.css | 官方 960 / 3 pending 保留；项目库加项、扩展行 qty/unit/price/移除、独立小计；打印 1 页 |
| D 现场 + 进度 | `1e21d7c` | screens/onsite.js、progress.js、onsite.css、progress.css | 官方 1,080 回归；扩展模板不自动加 120；采购按 materialName 推导；46 checks 通过 |

合并提交（feat/v1.1）：`ae470ff`（C）、`7135138`（B）、`e35e6c4`（D）、`4544d77`（E2E）。

## G2 自动化验收（通过）

执行：`node tests/calc.test.js` → **23 test groups passed, 339 assertions.**

覆盖：目录 16/4/5/25/6/10；官方 960/1,080 与 3 项待核查；16 色选择与非法色拒绝；对比色 3 上限与 1 下限；官方行锁定；官方+加项不改官方小计；扩展项填写规则与非法值拒绝；删除；切换厨房模板 8 项全待核；扩展模板确认不加 120、采购按 18㎡ 推导；切换回官方/恢复官方样例；v1→v2 迁移；坏存储；刷新恢复；重置。

执行：`node tests/e2e.mjs` → **103 checks, 0 failed**（本地 file://，2026-12-28 实测）
执行：`B18_E2E_URL=https://jamine2024.github.io/b18-jiugai-yun/ node tests/e2e.mjs` → **103 checks, 0 failed**（线上版、无痕 profile 实测）

覆盖：

- 官方 5 分钟主线（知识 → 选米白 → 960 → 预约 → 现场 1,080 → 采购 2 行 → 施工中 → 刷新 → 重置）
- 3 组 12 题切换与「演示规则」标注
- 配色工作室：2 张官方卡、14 个演示色卡、默认 2 格对比；第 4 色被拒绝；豆绿设为主色
- 方案抽屉 6 模板；厨房模板 8 项待核价；全局提示条；无 `¥0`
- 扩展行填 18㎡ × 50 → 演示合计 900；项目库加入踢脚线 → pending 8；移除恢复
- 扩展现场确认不自动加行、演示合计仍 900；进度页采购「墙面涂料 按 18 平方米备料」；历史 ≥5 条
- 切回官方 960；重置
- 375px：6 个初始屏 + 方案抽屉 + 扩展 4 屏 + 项目库抽屉 + 5 个完成态屏全部 `scrollWidth == innerWidth`
- 无站外请求；Console 零错误；官方确认态 `Page.printToPDF` 生成且 pypdf 核对 **1 页**

## G3 发布验收（通过）

- [x] GitHub Pages：<https://jamine2024.github.io/b18-jiugai-yun/> 返回 200，静态资源全部 200
- [x] 线上版 `B18_E2E_URL=... node tests/e2e.mjs` → 见下方线上复跑记录
- [x] README 更新 v1.2（全行可编辑 / 16 色 / 25 项 / 6 模板 / 历史 / 边界 / 测试）
- [x] 一页落地说明 `docs/one-page.html` 更新 v1.2
- [x] 3 分钟备份视频按 v1.1 界面重录：`deliverables/b18-demo-3min.mp4`（180s，1440×900，H.264 + AAC）
- [x] tag `v1.1`（提交 `5d41f0f`）与 GitHub Release（含重录视频附件 5,147,383 字节）
- [x] tag `v1.2`（提交 `ebde99b`）与 GitHub Release：暂估单全行可编辑
- [x] 远端 `main` 已核对包含 v1.2 提交（`ebde99b`）

## G4 封版（按赛程执行）

- [ ] 12-29 10:00 巡审反馈：只改文案与脚本，功能冻结
- [ ] 若巡审改动影响视频，按最终版重录
- [ ] 11:30 前最终提交物核对；12:00 前缓冲

## 口径与红线复核

- [x] 官方样例唯一数字来源仍为组委会 7 条模拟记录；960 / 120 / 1,080 / 3 项待核查 / 2 行采购与 CSV 一致
- [x] 官方原始行来自 7 条模拟记录，可被 `officialEdits` 覆盖并标「已修改」，可还原；扩展行 `source=library`；`totals.officialTotal` 只累计官方行（含演示改写）
- [x] 扩展模板未填价显示「待核价」，从不出现 `¥0`；未编造规格、品牌、单价
- [x] 页面页脚「组委会模拟数据 · 仅作演示」；配色「预置配色示意 · 非实拍」；演示色卡标「不代表真实色号」
- [x] 未使用云南第一家 / 唯一 / 最先进 / 最低价 / 保证不超预算 / 按暂估价结算 / 周五前一定完工等表述
- [x] 未把「计划 2027 年线上运营」写成已上线；AI 能力按实际标注（规则检索、规则暂估、规则推导、预置配色、人工进度登记）

## 交付物清单

| 交付物 | 位置 | 状态 |
|---|---|---|
| 可运行作品 | 仓库根目录 `index.html` | 已交 |
| 在线体验 | https://jamine2024.github.io/b18-jiugai-yun/ | 已发布 |
| 仓库链接与封版版本 | https://github.com/jamine2024/b18-jiugai-yun `v1.1` | 已交 |
| 一页落地说明 | `docs/one-page.html` | 已交 |
| 3 分钟备份视频 | `deliverables/b18-demo-3min.mp4` | 已交 |
| 测试与验收证据 | `tests/calc.test.js`、`tests/e2e.mjs`、`tests/acceptance.md` | 已交 |


---

# v1.2 五屏增强验收记录（feat/v12-sections）

验收日期：2026-12-28  
验收对象：wt-b18-v12-sections（基线 17b7c04，分支 feat/v12-sections）

对照工程（本机已有克隆，只作只读参考，未复制代码）：
- DecorationEngineeringManagementSystem（预算报价 / 装修进度图文记录 / 装饰材料数量与金额）
- wangshifu-repair（预约下单 → 师傅到场 → 诊断报价 → 施工 → 完工 → 保修；含预约单号、进度时间线、评价与准备项）

## 本轮改动文件

- assets/js/contract.js：版本 1.2.0；DEFAULT_STATE 新增 favorites / consult / learned / apptPrep / onsiteNote / procurement / journal
- assets/js/store.js：新字段白名单清洗（cleanConsult / cleanLearned / cleanFavorites / cleanApptPrep / cleanProcurement / cleanJournal）；cleanAppointment 扩到 12 个字段
- assets/js/actions.js：toggleFavorite / saveConsult / markLearned / cancelAppointment / toggleApptPrep；bookAppointment 扩字段与手机号、面积校验并保留预约编号；confirmOnsite(options) 支持实测面积 × 单价与备注；finishConstruction / toggleProcurement / markAllProcurement / addJournal；switchTemplate 清理流程字段
- assets/js/screens/knowledge.js + assets/css/knowledge.css：咨询助手需求采集、全题库搜索、已读进度
- assets/js/screens/design.js + assets/css/design.css：色彩参数（HEX/RGB/HSL/明度/冷暖/色系）、明度筛选、颜色搜索、收藏、相近色推荐、复制配色卡
- assets/js/screens/appointment.js + assets/css/appointment.css：快捷日期、房屋情况字段、预约编号、4 步时间线、上门前准备清单、.ics、取消预约
- assets/js/screens/onsite.js + assets/css/onsite.css：核查清单、现场实测录入与实时演算、2 张 SVG 示意、补充备注、确认后「已确认」清单与改写提示
- assets/js/screens/progress.js + assets/css/progress.css：采购进度条与逐项勾选 / 全部已采购、已完工阶段、施工日志、更新记录
- tests/calc.test.js：新增 11 组断言（34 组 / 464 条）
- tests/e2e.mjs：新增 80 条检查（166 条 / 0 失败）

## 口径复核

- [x] 官方默认主线不变：960 → 确认默认 3㎡ × 40 = 120 → 1,080；3 项待核查始终不计入、不写 ¥0
- [x] 现场实测改成 4㎡ × 50 时：960 + 200 = 1,160，写入 officialEdits.repair（确认页提示已修改），resetOfficialItem('repair') 可回 1,080
- [x] 扩展模板仍不会自动加 120；确认时 confirmOnsite() 不带 options 或 options 不含有效数字时不改写官方数据
- [x] 咨询 / 配色 / 预约 / 采购 / 日志均为本机 localStorage 演示数据；无站外请求、无外部字体脚本
- [x] 未复制参考工程代码；只借鉴其交互结构（预约单号 / 进度阶段 / 采购状态 / 材料推导）

## 自动化结果（2026-12-28 本地 file://）

- node tests/calc.test.js → 34 test groups passed, 464 assertions.
- node tests/e2e.mjs → 166 checks, 0 failed（含原 86 条 + 新 80 条；无外部网络请求；控制台零错误；375px 无横向溢出）


## 发布与线上验收（feat/v12-sections）

- 功能提交：`6a4551b`（v1.2 五屏增强）→ 合并 `origin/main`（7a447f3）后的合并提交 `c9fb70f`。
- 推送：`feat/v12-sections` 与 `main` 均指向 `c9fb70f`（main 为 fast-forward，无强推）。
- 线上复跑：`B18_E2E_URL=https://jamine2024.github.io/b18-jiugai-yun/ node tests/e2e.mjs` → **183 checks, 0 failed**（2026-12-28，GitHub Pages 已切到新版本后实测；无站外请求、控制台零错误）。
- 合并后本地复跑：`node tests/calc.test.js` → 34 组 / 464 条断言；`node tests/e2e.mjs` → 183 条检查，0 失败（含暂估单官方行编辑 17 条 + 五屏增强 80 条）。


---

# v1.3 改造范围 + 风格 → 配色验收记录（feat/v13-scope-style）

验收日期：2026-12-28  
验收对象：wt-b18-v13-scope-style（基线 4b7b9e4，分支 feat/v13-scope-style）

## 本轮改动文件

- assets/js/catalog.js：UNITS 增「间」（11）；新增 6 个风格 STYLES（官方样例 + 奶油原木 / 现代简约 / 自然北欧 / 复古中古 / 静奢灰调，覆盖 14 个演示色）；SCOPES（整屋全改 轻改 / 标准 / 深度 × 半包 / 全包；局部改 厨房 / 卫生间 / 卧室 / 客厅 × 整间重做 / 只改一部分）；8 条演示参考区间 REF_RANGES 与来源 REF_RANGE_SOURCE；PRICING_LABELS；TEMPLATES 追加隐藏模板 `scope`
- assets/js/contract.js：版本 1.3.0；SCREEN_LIST 插入第 2 屏 scope（七屏）；STEP_ORDER / STEP_LABELS 加 scope；DEFAULT_STATE 加 styleId / scope；新增 B18.scopeLabel / B18.styleLabel
- assets/js/store.js：cleanStyleId / cleanScope / scopeRefs 白名单清洗（label 由枚举重拼，refs 由当前枚举重算）；scope 只与 templateId=scope 成对，不成对退回官方
- assets/js/actions.js：selectStyle（校验、官方风格只限官方模板、compareColors 取该风格前 3 色、step→design，不改价格）；applyScope（整屋 / 局部整间重做 / 局部只改一部分 / official；生成 origin=scope、price=null 的清单项；清空预约 / 现场 / 进度 / 官方改写；step→scope）；switchTemplate 清 scope / styleId
- assets/js/screens/scope.js + assets/css/scope.css（新增）：范围向导（官方样例入口、整屋面板、局部面板、只改一部分多选、右侧摘要与参考区间）+ 结果页（范围 / 计价方式 / 清单预览 / 重新选择范围 / 下一步）；无范围时回默认向导
- assets/js/screens/design.js + assets/css/design.css：改为「第一步选风格 → 第二步只看该风格 3–5 色」；未选风格只给提示；「查看全部 16 色」展开原色库（色系 / 明度 / 搜索 / 收藏 / 对比 / 参数 / 相近色 / 复制配色卡全部保留）
- assets/js/screens/quote.js + assets/css/quote.css：顶部范围摘要条（改造范围 / 计价方式 / 风格 / 主色 / 改范围换风格）；演示参考区间只读卡片（不进表、不进合计、no-print）；案例名与单号用范围标签；扩展行来源标「改造范围 · 演示」
- assets/js/screens/onsite.js、progress.js、app.js、workspace.js、knowledge.js：范围标签显示；方案抽屉过滤隐藏模板并加「按改造范围选择 →」入口；首页 CTA 与 5 步链路；七屏眉标编号
- index.html：引入 scope.css / scope.js
- tests/calc.test.js：新增 11 组断言（45 组 / 692 条）
- tests/e2e.mjs：按新流程改写并新增 v1.3 验收（278 条）
- README.md / docs/one-page.html / docs/CREDITS.md：v1.3 说明与参考区间出处

## 口径复核

- [x] 官方口径不变：960 → 确认默认 3㎡ × 40 = 120 → 1,080；3 项待核查不计入、不写 ¥0；进现场确认与采购 2 行不变
- [x] 参考区间只渲染成文字：不在 calc.js / totals / 报价行中出现；固定标注 wangshifu-repair（西安市场参考）、非旧改云南报价、不参与合计、以现场核查为准
- [x] 按范围生成的清单：数量为示例、单价 null = 待核价；未填价前 total=0、hasPriced=false，页面主 KPI 显示「待核价」；填演示单价后才进演示小计
- [x] 配色：先选风格再选色；官方样例风格只在官方模板可选；未选风格不铺色卡；「查看全部 16 色」= 官方 2 + 演示 14；选风格 / 选色不改工程量与价格
- [x] 局部改：厨卫整间重做按「间」计价（unit=间），卧室 / 客厅整间重做为示例清单；只改一部分至少 1 项且只认该空间的合法项（去重）
- [x] 未复制参考工程代码；只参考公开 README 的计价口径与参考区间

## 自动化结果（2026-12-28 本地 file://）

- node tests/calc.test.js → 45 test groups passed, 692 assertions.
- node tests/e2e.mjs → 278 checks, 0 failed（无外部网络请求；控制台零错误；375px 无横向溢出）

## 发布与线上验收（feat/v13-scope-style）

- 功能提交：`866ea41`（v1.3：新增改造范围屏与风格 → 配色，演示参考区间只读不进合计）。
- 推送：`feat/v13-scope-style` 与 `main` 均指向 `866ea41`（main 为 fast-forward，无强推）。
- 线上复跑：`B18_E2E_URL=https://jamine2024.github.io/b18-jiugai-yun/ node tests/e2e.mjs` → **278 checks, 0 failed**（2026-12-28，GitHub Pages 已切到新版本后实测；无站外请求、控制台零错误）。
- 合并后本地复跑：`node tests/calc.test.js` → 45 组 / 692 条断言；`node tests/e2e.mjs` → 278 条检查，0 失败。

---

# v1.4 客户下单 → 现场确认施工单 → 采购进场 → 节点 → 进度 → 完工 验收记录

验收日期：2026-12-28  
验收对象：`F:\ai现代商贸比赛\b18-jiugai-yun`（`main`）

## 本轮改动文件

- assets/js/contract.js：版本 1.4.0；SCREEN_LIST 第 7 屏 progress → build（施工）；STEP_LABELS.updated = 已进施工；DEFAULT_STATE version 3，移除 progress / procurement，新增 order / build
- assets/js/catalog.js：施工节点 BUILD_NODE_ORDER / BUILD_NODES / ITEM_NODE / PACKAGE_NODE / nodeOfItem（25 项全部有归属节点）
- assets/js/calc.js：官方行补 itemId；procurement 输出数值数量 { id, rowId, material, qty, unit, nodeId, source }；新增 B18.quote.build = { newCode, nodesFor, makeBuild, view }
- assets/js/store.js：cleanOrder / cleanBuild 白名单；normalize v3（v1 / v2 → v3：已现场确认的旧状态重建 order / build，旧 progress / procurement 丢弃）；replace version 3
- assets/js/actions.js：新增 placeOrder / orderPurchase / receivePurchase（含短少补登记到货）/ acceptPurchase / startNode / finishNode / addJournal；confirmOnsite 生成订单与施工单；移除 startConstruction / finishConstruction / toggleProcurement / markAllProcurement
- assets/js/screens/build.js + assets/css/build.css（新增）：施工屏三页签（采购 · 进场 / 施工节点 / 进度），引导态、采购项四态、节点门禁与原因、时间线 / 阻塞项 / 施工日志、响应式与打印
- assets/js/screens/quote.js + assets/css/quote.css：主按钮改为 确认下单 → / 预约现场核查 → / 进入施工 →；点击先 generateEstimate 再 placeOrder → appointment；已下单提示条（订单号 + 下单金额）
- assets/js/screens/onsite.js、appointment.js：go-progress → go-build；确认态「下一步：进入施工」；确认时间取 build.at；appointment 待采购 / 进入施工文案
- assets/js/router.js：旧链接 #/progress 兼容到 #/build（parse / go）
- index.html：progress.css / progress.js → build.css / build.js；删除 assets/js/screens/progress.js、assets/css/progress.css
- tests/calc.test.js：51 组 / 956 条断言
- tests/e2e.mjs：325 条检查
- README.md / docs/one-page.html：v1.4 说明

## 口径复核

- [x] 客户下单：placeOrder 冻结 DD-YYYYMMDD-NNNN 与下单金额（= 当时 totals.total），幂等；下单后改价不改订单金额
- [x] 现场确认：confirmOnsite 生成 SG 单 + 3 节点（protect / paint / final）+ 2 采购项（mat-paint 32 平方米、mat-repair 3 平方米，属 paint）；无订单时自动补 DD 单；重复确认幂等
- [x] 采购项状态机：todo → ordered → arrived → accepted，只能逐级推进；越级 / 回退 / 重复 / 非法数量（≤0、>采购量、非数字）返回 ok:false 且不改状态；到货短少标缺、验收被拒（到货数量不足（缺 x 单位）），可补登记到货，补足后才能验收
- [x] 节点门禁：ready = todo 且前一节点 done 且本节点全部采购项 accepted；未满足时 startNode 拒绝并给出原因；finishNode 只能 doing → done；完成节点推进进度 0 → 33% → 67% → 100%，全部完成写 finishedAt
- [x] 扩展范围：只由已定价行派生采购项，节点 = 成品保护 + 有采购项的工种节点（固定顺序）+ 竣工验收；待核价不生成采购项
- [x] 存储：cleanOrder / cleanBuild 白名单；v2 → v3 迁移保留 consult / favorites / appointment / journal，已现场确认重建 order / build
- [x] 旧链接：#/progress 渲染施工屏；B18.go('progress') → #/build

## 自动化结果（2026-12-28 本地 file://）

- node tests/calc.test.js → 51 test groups passed, 956 assertions.
- node tests/e2e.mjs → 325 checks, 0 failed（无外部网络请求；控制台零错误；375px 无横向溢出）

## 发布与线上验收

- 功能提交：`e7ffaf5`（v1.4：客户下单与施工单（采购项进场 → 节点 → 进度 → 完工））。
- 推送：`origin/main` 由 `21fa3ef` fast-forward 到 `e7ffaf5`（`git ls-remote origin refs/heads/main` 与本地 HEAD 一致）。
- 线上复跑：`B18_E2E_URL=https://jamine2024.github.io/b18-jiugai-yun/ node tests/e2e.mjs` → **325 checks, 0 failed**（2026-12-28 20:25；GitHub Pages 已切到新版本：index 引用 build.js / build.css，旧 progress.js 返回 404；无站外请求、控制台零错误）。线上验收用 `e7ffaf5` 的独立 worktree 运行，与 Pages 实际内容一致。
- 提交快照本地复跑（同上 worktree）：`node tests/calc.test.js` → 51 组 / 956 条断言；`node tests/e2e.mjs` → 325 条检查，0 失败。


---

# v1.5 全屏上一步 / 多步回退 + 现场核查扩展 + 施工进度扩展 验收记录

验收日期：2026-12-28  
验收对象：`F:\ai现代商贸比赛\b18-jiugai-yun`（`main`）

## 本轮改动文件

- assets/js/catalog.js：BUILD_NODES 每项加 days（1 / 4 / 4 / 3 / 3 / 2 / 1）；新增 ONSITE_CHECKS（8 行，官方 4 + 通用 4）、ONSITE_CHECK_STATUS、ONSITE_WEATHER、REPORT_WEATHER、ISSUE_LEVELS
- assets/js/contract.js：版本 1.5.0；DEFAULT_STATE version 4，新增 onsiteInfo / onsiteChecks / onsiteMeasures / onsiteIssues / onsiteSign
- assets/js/calc.js：build 段重写 —— 节点带 planStart / planEnd / progress；defaultPlan；view 增 pct（Σnode.pct / total）、lateDays、gantt、curve（S 曲线）、cost（人材机成本）、entries / reports / materialUses / materialSummary / issues
- assets/js/store.js：undo 栈（最多 20 步、8 秒 coalesce、独立存储键 `<STORAGE_KEY>.undo`、刷新保留、reset 清空、无 redo）；patch / replace 同态不通知；cleanBuild 重写（计划 / 进度记录 / 日报 / 材料消耗 / 单价 / 验收白名单）；新增 onsite 清洗；normalize v4；v3 → v4 自动补默认计划
- assets/js/actions.js：setOnsiteInfo / setOnsiteCheck / addSiteMeasure / removeSiteMeasure / addSiteIssue / setSiteIssueStatus / removeSiteIssue / setOnsiteSign；reportNodeProgress / setNodePlan / addDailyReport / removeDailyReport / addMaterialUse / removeMaterialUse / setBuildRates / acceptBuild / undo；切换范围 / 切模板清空 onsite 扩展；confirmOnsite 用可施工日期做默认计划起点
- assets/js/app.js + assets/css/base.css：每屏注入「← 上一步」「↺ 回退」（knowledge 不显示上一步）；全局 undo 点击 + toast
- assets/js/screens/onsite.js + assets/css/onsite.css：现场信息卡、8 行核查表（结论按钮 + 备注）、多条实测、待整改、双方确认、可打印核查单（print 只留核查单）；官方与扩展模板共用
- assets/js/screens/build.js + assets/css/build.css：进度页签扩展（当前阶段 / 甘特图 + 计划日期 / S 曲线 / 进度填报与进度记录 / 现场待整改 / 施工日报 / 材料消耗 / 人材机与成本 / 竣工验收）；保留采购 / 节点页签与 v1.4 的选择器
- tests/calc.test.js：69 组 / 1380 条断言
- tests/e2e.mjs：397 条检查
- README.md / docs/one-page.html：v1.5 说明

## 口径复核

- [x] 官方口径不变：960 → 1,080、3 项待核查、2 采购项、3 节点；没有进度填报时 pct 仍为 0 → 33 → 67 → 100
- [x] 上一步：固定 7 屏顺序（咨询 → 范围 → 风格配色 → 暂估 → 预约 → 现场核查 → 施工），knowledge 不显示上一步；每屏有 `.b18-pager`
- [x] 回退：每次改状态前压入整份快照；最多 20 步；同键 8 秒内合并；刷新后仍可回退；reset 清空；空栈返回 ok:false；可回退现场确认（onsiteConfirmed / order / build / step 一起还原）与切换方案 / 应用范围
- [x] 现场：8 行核查表（官方）/ 4 行（扩展）；实测 ≤12；待整改 ≤10；结论不改报价；切范围清空扩展、确认后保留；可施工日期决定施工单默认计划起点
- [x] 计划：默认按目录工期顺延；单节点 1–90 天、施工单生成日 −30 天到 +120 天；完成早于开始被拒绝；被拒绝的修改不写状态
- [x] 进度：只对「施工中」节点、1–99 整数（100% 走完成节点）；pct = round(Σnode.pct / 节点数)（60% → 20）；延期按「今天或完成日 vs 计划完成日」派生
- [x] 甘特 / S 曲线：最多 150 列；计划线性累计；实际只算今天及以前（未来为 null）
- [x] 日报：日期 / 人数（0–99 整数）/ 今日完成必填；累计工日与台班；材料消耗须已验收入场且累计 ≤ 采购量；单价留空不计成本并入「未填单价」；验收须全部节点完成 + 验收人必填
- [x] 存储：v3 → v4 补默认计划；进度记录 / 日报 / 消耗 / 单价 / 现场扩展白名单清洗；reset 清空回退栈

## 自动化结果（2026-12-28 本地 file://）

- node tests/calc.test.js → 69 test groups passed, 1380 assertions.
- node tests/e2e.mjs → 397 checks, 0 failed（无外部网络请求；控制台零错误；375px 现场核查与施工进度无横向溢出；核查单 Page.printToPDF 成功）

## 发布与线上验收

- 功能提交：`a41d516`（v1.5：全屏上一步 / 多步回退 + 现场核查扩展 + 施工进度扩展）。
- 推送：`origin/main` 由 `f789572` fast-forward 到 `a41d516`（`git ls-remote origin refs/heads/main` 与本地 HEAD 一致）。
- 线上复跑：`B18_E2E_URL=https://jamine2024.github.io/b18-jiugai-yun/ node tests/e2e.mjs` → **397 checks, 0 failed**（2026-12-28；GitHub Pages 已切到 v1.5：`assets/js/contract.js` 返回 1.5.0；无站外请求、控制台零错误）。


# v1.6 合同签订 + 12 道标准工序 + 角色权限 + Node 后端与管理系统 验收记录

验收人：总控（root）  
验收日期：2026-12-28  
验收对象：`F:\ai现代商贸比赛\b18-jiugai-yun`（`main`，功能提交 `7d67a1d`）

## 本轮改动文件

- 新增 admin.html、assets/css/admin.css、assets/js/admin.js：管理系统（登录卡 3 个演示账号快捷登录；工作台 / 预约确认 / 合同签订 / 工地进度 / 材料与成本 / 账号与角色 6 个页签；工地详情含现场确认、合同摘要、12 道工序与施工项勾选、采购下单 → 到货 → 验收入场、竣工验收登记；按钮按登录角色禁用并给出原因；管理员只读；760px 以下单列，375px 无横向溢出）
- 新增 assets/js/screens/contract.js、assets/css/contract.css：第 7 屏「合同签订」（#/contract）
- 新增 assets/js/roles.js：客户 / 装修业务员 / 工程管家 动作白名单与越权文案（管理员只读）
- 新增 assets/js/api.js：联机 / 本地双模式（file:// 或 /api/health 不可达 → 本地演示模式；同源后端可达 → 登录 + /api/state / /api/sync / /api/actions，401 回登录卡）
- 新增 server/server.js、server/db.js、server/auth.js、server/seed.js、server/engine.js、server/api.js、server/data/.gitkeep：零依赖 Node ≥ 22.5 演示后端（node:sqlite 四张表 users / sessions / orders / events；node:vm 同构引擎；HttpOnly 会话 Cookie 7 天；/api/sync 服务端按登录角色复核 + normalize；/api/actions 服务端执行并记流水；/api/summary / /api/orders / /api/orders/:id / /api/accounts / /api/events）
- 新增 package.json、tests/api.test.js、tests/admin.e2e.mjs、docs/backend.md
- assets/js/catalog.js：12 道标准工序（开工交底 → 成品保护 → 主体拆改 → 水电改造 → 防水工程 → 泥瓦铺贴 → 木工工程 → 墙面施工 → 定制安装 → 主材安装 → 开荒保洁 → 竣工验收），默认工期 1 / 1 / 2 / 4 / 3 / 3 / 3 / 3 / 2 / 2 / 1 / 1 天（合计 26 天），每道工序 4–7 个施工项（共 55 个）
- assets/js/contract.js：版本 1.6.0；DEFAULT_STATE version 5，新增 state.contract、state.appointment.status / confirmedAt / confirmedBy、节点 doneItems[]
- assets/js/calc.js：合同视图（大写金额 moneyUpper、明细快照、付款节点 30/30/30/10、条款、工期）；节点 pct = max(手动填报, 已完成施工项 / 总施工项)；view 增合同与工序汇总
- assets/js/store.js：cleanContract 白名单清洗；v4 → v5 未完工施工单自动补 12 道标准工序（旧 id redo → demolish，已完工保持原节点）；cleanBuild 增 doneItems 清洗；修复 finishedAt 非法值时跳过补工序却把完工时间清零的顺序问题
- assets/js/actions.js：setAppointmentConfirm（装修业务员「确定预约」）、generateContract、signContractParty（甲方 / 乙方）、toggleBuildItem（只可勾「施工中」节点）、施工门禁（现场确认 → 合同双方签署生效 → 解锁采购 / 工序 / 施工项 / 验收）、全部动作经角色 guard 复核
- assets/js/app.js + assets/js/screens/appointment.js / onsite.js / build.js / quote.js + assets/css/base.css / quote.css / scope.css / build.css：预约状态按角色切换主按钮（待确认「确定预约」→ 确认后「开始现场核查 →」→ 现场确认后「去签合同 →」）；施工页加合同门禁与施工项勾选；界面三修（暂估单数量 / 单价 / 小计 / 状态同一行垂直居中；范围屏主按钮米白底 + 品牌绿字 #fffdf9 / #264b3f；预约成功卡「确定预约」）
- index.html：引入 roles.js、api.js、screens/contract.js、contract.css，合同屏路由
- tests/calc.test.js：78 组 / 1680 条断言（旧用例加 autoRole 包装自动切角色；v1.6 用例显式断言角色；新增合同 / 12 工序 / 施工项 / 角色 / 迁移等 9 组）
- tests/e2e.mjs：433 条检查（8 步流程、角色切换、合同双方签字、12 工序与施工项、375px 合同与门禁无横向溢出、v1.6 段对齐 / 配色 / 角色条断言；过滤静态托管下 /api/health 404 的预期 network 日志）
- README.md / docs/one-page.html：v1.6 说明与版本标签
- .gitignore：忽略 server/data/*.db 等运行数据

## 口径复核

- [x] 8 屏顺序：咨询 → 范围 → 风格配色 → 暂估 → 预约 → 现场核查 → 合同签订 → 施工；每屏保留「← 上一步」「↺ 回退」
- [x] 预约：客户提交申请为 pending；装修业务员「确定预约」→ confirmed；工程管家「开始现场核查」；客户改约回 pending；按钮按状态 + 当前角色切换
- [x] 现场确认 → step=onsite，生成施工单；合同双方签完（甲方客户 + 乙方装修业务员）signed → step=updated 才解锁施工（采购 / 工序 / 施工项 / 竣工验收）
- [x] 合同：编号 HT-YYYYMMDD-NNNN；价款 = 下单冻结金额（960 → 玖佰陆拾元整）；只快照已定价明细（2 行）；待核查项数量随合同提示；工期按 12 道工序计划顺延（26 天）；付款 30% / 30% / 30% / 10%（288×3 + 96）；5 条固定条款；甲方签字须勾选同意条款；生成后改清单不影响合同金额
- [x] 12 道标准工序固定（官方与扩展模板统一），默认工期合计 26 天、55 个施工项；施工项只在「施工中」可勾选 / 取消；pct = max(手动填报, 已完成施工项 / 总施工项)；done 节点视为全完成
- [x] 角色：越权返回「此操作需由「…」完成（当前角色：…）」且不改状态；本地模式页头角色条可切换，联机模式显示登录人不可切换；管理员只读；undo 所有角色可用
- [x] 后端：/api/sync 服务端按登录角色复核 + normalize 后落库；/api/actions 服务端权威执行并记流水；engine.can 拒绝 roles 未列出的伪造 action 名；未登录 401；admin.html 目录穿越 403；演示账号 customer / sales / manager / admin
- [x] 数据迁移：v4 → v5 无损；v1.5 未完工施工单补 12 道标准工序（protect / paint / final 与 redo → demolish），已完工保持原节点；finishedAt 非法值修复不再清完工时间
- [x] 客户系统本地 / 联机双模式：静态托管（GitHub Pages）无后端时 /api/health 404 → 回落本地演示模式，页面正常
- [x] 界面三修：暂估单四列中心线偏差 ≤ 1px；范围屏主按钮米白底品牌绿字；预约主按钮「确定预约」

## 自动化结果（2026-12-28）

- node tests/calc.test.js → 78 test groups passed, 1680 assertions.
- node tests/api.test.js → 10 test groups passed, 350 assertions.
- node tests/e2e.mjs（本地 file://）→ 433 checks, 0 failed.
- node tests/admin.e2e.mjs（真后端 + Chrome headless，含客户系统联机模式）→ 72 checks, 0 failed.

## 发布与线上验收

- 功能提交：`7d67a1d`（v1.6：合同签订屏 + 12 道标准工序 + 角色权限 + Node 后端与管理系统，38 files，+4655 / −380）。
- 推送：`origin/main` 由 `91de176` fast-forward 到 `7d67a1d`（`git ls-remote origin refs/heads/main` 与本地 HEAD 一致）。
- GitHub Pages 已上线：`assets/js/contract.js` 返回 1.6.0，`admin.html` HTTP 200。
- 线上复跑：`B18_E2E_URL=https://jamine2024.github.io/b18-jiugai-yun/ node tests/e2e.mjs` → **433 checks, 0 failed**（首次 1 条为静态托管下 /api/health 404 的预期 network 日志，已在 e2e 日志过滤中排除后通过）。
- 收尾提交：本验收记录 + e2e 日志过滤，见 `git log` 紧随 `7d67a1d` 的提交。


# v1.7 局部改跳过风格配色 · 暂估单底部对齐 · 预约时间合并 · 员工账号与共用访客分离 验收记录

验收人：总控（root）  
验收日期：2026-12-28  
验收对象：`F:\ai现代商贸比赛\b18-jiugai-yun`（`main`，功能提交 `c4ceeb4`）

## 本轮改动文件

- assets/js/contract.js：版本 1.7.0；新增 `B18.isPartialScope(state)`（templateId=scope 且 scope.kind=partial）与 `B18.screensFor(state)`（局部改过滤掉 design，剩 7 屏）
- assets/js/app.js：步骤条 / 「← 上一步」按 `screensFor(state)` 生成；完成态改按 `STEP_ORDER` 排名比较；局部改访问 `#/design` 重定向 `#/quote`；联机角色条显示「当前身份 访客 · 客户（共用）」
- assets/js/screens/scope.js：局部改主按钮「生成清单，去暂估单 →」、apply 后 `go('quote')`；范围结果页局部改不显示风格徽标、主按钮「下一步：去暂估单 →」、无 `#/design` 链接、不重复「看暂估单」
- assets/js/actions.js：`generateEstimate()` 只对非局部改要求已选 `scheme`（错误文案不变）
- assets/js/screens/quote.js + assets/css/quote.css：局部改隐藏主色条 / 「建议先选配色」/ 范围摘要的风格与主色 / 表头「配色」格 / 「去选配色 · 返回看配色」；摘要链接改「改范围」；页签步骤号按屏序（局部改 03）；可编辑行 td 改底部对齐（`.quote-table--editable td`、`.quote-row--library td`），`.quote-meta-grid--partial`
- assets/js/screens/appointment.js + assets/css/appointment.css：上门日期 + 上门时段合成一块「上门时间 *」（`[data-appt-time]`：快捷日期 → 日期输入 → 虚线分隔的「上门时段」→ 3 个时段按钮）；手机号独立字段 `[data-appt-phone]` 独占一行，位于上门时间下方、上门地址上方；新增 `.appt-sublabel`；字段 id / name 与校验不变
- assets/js/roles.js：客户角色描述改为「整屋全改才选风格配色」
- assets/js/api.js：联机模式改为免登录共用访客 —— `GET /api/guest/state` 载入、`POST /api/guest/sync` 防抖同步；删除登录卡 / showLogin / 员工引导；载入失败显示带「重试」的错误卡
- assets/js/admin.js：删除 `renderCustomerNotice` 与全部 customer 登录分支；账号表只列员工；权限矩阵列改「访客（客户）」；动态流水 guest 显示「访客」；账号页说明改为「独立员工账号 + 免登录共用访客」
- server/seed.js：`USERS` 只留 sales / manager / admin；新增 `GUEST`、`ensureGuest(db)`（v1.6 的 customer / 王女士 原地改为 guest / 访客、不可登录密码散列、订单保留、旧事件 actor → guest、旧客户会话清空、多余客户账号合并后删除；幂等）
- server/auth.js：`STAFF_ROLES = ['sales','manager','admin']`；`login` 与 `userByToken` 拒绝非员工（旧 customer 会话失效）
- server/api.js：新增 `GET /api/guest/state`、`POST /api/guest/sync`、`POST /api/guest/actions`（固定访客订单、按 customer 角色复核、忽略 Cookie）；删除 `/api/state` 与 `/api/sync`；`/api/accounts` 只返回 `role != 'customer'`；`/api/health` 1.7.0
- tests/calc.test.js：80 组 / 1717 条断言（新增 2 组 v1.7：局部改跳过风格配色、偏好保留）
- tests/api.test.js：11 组 / 383 条断言（全面改为员工 3 账号 + 访客 /api/guest/*，新增 v1.6 旧库迁移组）
- tests/e2e.mjs：471 条检查（改写局部改流程并新增 v1.7 段：7 步 / 重定向 / 底部对齐 / 预约合并 / 375px）
- tests/admin.e2e.mjs：79 条检查（员工登录、customer 被拒、3 员工账号表、联机免登录访客、同浏览器员工 Cookie 不影响客户系统）
- README.md、docs/backend.md、docs/one-page.html：v1.7 说明、账号与接口表、版本标签 v1.7；package.json 版本 1.7.0

## 口径复核

- [x] 局部改（整间重做 / 只改一部分）生成清单后直达暂估单，不经过「风格配色」；顶部步骤条 7 步（咨询 / 范围 / 暂估 / 预约 / 现场核查 / 合同 / 施工）、暂估为第 3 步；暂估单上一步指向「范围」；手输 `#/design` 重定向 `#/quote`
- [x] 整屋全改与官方样例照旧 8 步、先选风格配色（范围主按钮「生成清单，去选风格 →」、应用后 `#/design`）
- [x] 局部改暂估单不出现任何配色 / 风格 / 旧主色：无主色条、无「建议先选配色」、范围摘要只剩改造范围 + 计价方式（链接「改范围」）、表头信息 2 格（无「配色」）、无「去选配色 / 返回看配色」、页签步骤号 03；即使 state 保留之前整屋选过的风格与主色也不渲染
- [x] 局部改没选过配色（scheme / styleId 均 null）也能生成暂估单并下单预约；整屋全改 / 官方样例未选配色仍被拒绝（「先选择一版配色，再生成暂估单。」）；偏好保留，切回整屋全改仍可用
- [x] 暂估单明细行底部对齐：官方样例行与范围行的数量输入、单位下拉、单价输入、小计、状态 + 移除整体与左侧第二行备注输入框底边对齐（实测偏差 0.25px，e2e 断言 ≤1.5px），且右侧控件整体低于项目名位于第二行；不可编辑的日期行、打印样式、375px 横向滚动不受影响
- [x] 预约：「上门时间」一块内含日期输入与 3 个时段按钮、时段排在日期输入下方；手机号独立字段紧跟其后、位于地址上方、与地址同宽（独占一行）；选日期 + 时段 + 手机号提交仍正常保存；375px 无横向溢出
- [x] 员工账号独立：/api/auth/login 只接受 sales / manager / admin（密码 b18demo）；customer 与 guest 登录 401；账号表只列 3 个员工（不含 customer / 访客）；权限矩阵「访客（客户）」列；管理端不再出现「当前登录的是客户账号」提示
- [x] 客户系统共用访客：免登录自动进入，无登录卡；`/api/guest/state` 固定共用订单、`/api/guest/sync` 按 customer 角色复核并 normalize、`/api/guest/actions` 服务端执行；访客接口忽略 Cookie（带 sales Cookie 打 guest sync 的 confirmAppointment → 403「当前角色：客户」）；同浏览器登录员工后客户系统刷新仍是访客
- [x] `/api/state` 与 `/api/sync` 已删除（未登录 401、员工登录后 404）；`/api/health` 返回 1.7.0；角色动作白名单未变（越权文案同前）
- [x] v1.6 旧库迁移：customer / 王女士 原地变为 guest / 访客（沿用 id、密码不可校验），订单与状态保留、旧事件 actor → guest、旧客户会话清空、重复 seed 幂等、只预置一张访客订单；新库同样只有 3 员工 + 1 个不可登录访客行

## 自动化结果（2026-12-28，最终提交 c4ceeb4 上重跑）

- node tests/calc.test.js → 80 test groups passed, 1717 assertions.
- node tests/api.test.js → 11 api test groups passed, 383 assertions.
- node tests/e2e.mjs（本地 file://）→ 471 checks, 0 failed.
- node tests/admin.e2e.mjs（真后端 + Chrome headless，含客户系统联机访客模式）→ 79 checks, 0 failed.

## 发布与线上验收

- 功能提交：`c4ceeb4`（v1.7：局部改跳过风格配色 + 暂估单底部对齐 + 预约时间合并 + 员工账号与共用访客分离，22 files，+692 / −340）。
- 推送：`origin/main` 由 `f82d640` fast-forward 到 `c4ceeb4`（`git ls-remote origin refs/heads/main` 与本地 HEAD 一致）。
- GitHub Pages 已上线：`assets/js/contract.js` 返回 1.7.0，`assets/js/api.js` 含 `/api/guest/state`，`admin.html` HTTP 200。
- 线上复跑：`B18_E2E_URL=https://jamine2024.github.io/b18-jiugai-yun/ node tests/e2e.mjs` → **471 checks, 0 failed**（静态托管无后端 → 本地演示模式；无站外请求、控制台零错误）。
- 收尾提交：本验收记录紧随 `c4ceeb4`。


# v1.8 后台预约详情 + 确定预约 + 安排 / 改派上门人员 验收记录

验收人：总控（root）  
验收日期：2026-12-28  
验收对象：`F:\ai现代商贸比赛\b18-jiugai-yun`（`main`，功能提交 `569a2e6`）

## 本轮改动文件

- assets/js/store.js：`cleanAppointment` 增加 `assignee / assigneeRole / assignedAt / assignedBy` 白名单清洗（非法角色清空、安排人截断 30 字、旧数据缺省为空）
- assets/js/actions.js：`confirmAppointment(payload)` 扩展为「确认预约 + 安排 / 改派上门人员」——`payload = { name?, assignee?, assigneeRole? }`；无参调用仍只确认（`confirmedBy` 回落会话姓名或「装修业务员」）；`assignee` 非空 ≤30 字、`assigneeRole` 仅 `manager` / `sales`，非法入参 `ok:false` 不改状态；已确认后可改派，重复同一安排幂等；事件 `appointment_confirmed`（带「· 上门：张工」）与 `appointment_assigned`（「安排上门人员：张工（工程管家）」）
- assets/js/roles.js：`confirmAppointment: ['sales', 'admin']`（其余动作白名单不变，管理员其余仍只读）
- server/engine.js：`analyze` 的 `appointment` 摘要增加 `assignee / assigneeRole`
- server/api.js：新增 `GET /api/staff`（员工登录后返回可派工人员 `role IN ('manager','sales')`，工程管家在前、装修业务员其次，不含管理员 / 访客 / 密码）；`/api/health` 1.8.0
- assets/js/admin.js：`CAN.confirmAppointment` 允许 sales + admin；加载 `/api/staff` 存 `S.staff`；路由支持 `#/appointments/<订单id>`（parseRoute / applyRoute / loadDetail / refresh / viewHtml）；「预约确认」列表加上门人员列与详情入口链接；新增 `appointmentDetailHtml()`（预约信息 / 联系与地址 / 房屋情况 / 上门前准备 / 预约处理派工区）；`onAction` 的 confirmAppointment 读取 `#admin-appt-assignee`（value = `角色|姓名`）并传 `{ name: S.user.name, assignee, assigneeRole }`；工作台 KPI 提示与待办（待安排上门 → 去安排）、工地详情现场核查提示补上门人员；权限矩阵「确定预约」管理员 ✓ + 新增「安排 / 改派上门人员」行
- assets/css/admin.css：预约详情新增 `.admin-backline` / `.admin-subhead` / `.admin-prep-list` / `.admin-appt-dispatch` 样式
- assets/js/contract.js、package.json：版本 1.8.0
- tests/calc.test.js：82 组 / 1778 条断言（新增 2 组 v1.8）
- tests/api.test.js：11 组 / 416 条断言（`/api/staff`、管理员确认 + 安排、业务员改派、幂等、非法入参、403 文案、管理员只读探针调整、版本 1.8.0）
- tests/admin.e2e.mjs：104 条检查（预约详情完整信息、默认张工、确定预约并安排、管理员改派李顾问、375px 预约详情无溢出、权限矩阵新行）
- README.md、docs/backend.md、docs/one-page.html：v1.8 说明、`/api/staff`、`confirmAppointment(payload)`、版本标签 v1.8

## 口径复核

- [x] 后台能查看具体预约信息：列表有「上门人员」列与详情入口；`#/appointments/<id>` 详情页展示预约编号、状态（待确认 / 已确定预约 · 待现场核查 / 已上门核查）、上门时间、上门人员、提交时间、确定预约人 + 时间、安排上门人 + 时间、联系人、手机号、上门地址、备注、房屋类型、房屋面积、居住状态、木地板、期望完工、客户勾选的上门前准备；旧数据缺省显示「未填 / 未勾选」
- [x] 后台能确定预约：业务员李顾问与管理员在详情页均可「确定预约并安排上门」（待确认时按钮文案），确认后 `status=confirmed`、`confirmedBy` 为当前登录人姓名、`confirmedAt` 写入；原 admin 账号「确定预约」按钮禁用的问题解除（列表入口 + 详情按钮均可用），管理员其余业务动作仍只读
- [x] 安排人员上门：上门人员下拉来自 `GET /api/staff`（张工 · 工程管家在前且默认选中，李顾问 · 装修业务员可选）；确认时一并写 `assignee / assigneeRole / assignedAt / assignedBy`；已确认后按钮变「改派上门人员」，现场核查确认前可改派；已上门核查后预约处理区只读
- [x] 角色：`confirmAppointment` 允许 `sales` / `admin`，工程管家调用 403 文案「需由「装修业务员 或 管理员」完成（当前角色：工程管家）」且不改状态；现场核查确认仍只允许工程管家，不受上门人员影响
- [x] 兼容：无参 `confirmAppointment()`（本地演示预约屏 / 旧调用）仍可确认，`confirmedBy` 回落「装修业务员」，上门人员留空 = 待安排，后台可后补安排；客户改约回待确认并清空安排字段；重复同一安排幂等（引擎不追加事件、`/api/actions` 每次成功仍写一条动态）
- [x] 校验：`assignee` 空串 / 空白 / 非法 `assigneeRole`（如 admin / 空）返回 `ok:false` 且不改库；姓名去空格、截断 30 字；`cleanAppointment` 非法角色清空、`assignedBy` 截断 30 字
- [x] 列表 / 工作台 / 工地详情 / 权限矩阵文案同步；`/api/summary` appointment 摘要带 `assignee / assigneeRole`；`/api/health` 1.8.0；`state.version` 保持 5
- [x] 375px 预约详情与派工表单无横向溢出；控制台零错误、无外部请求

## 自动化结果（2026-12-28，最终提交 569a2e6 上重跑）

- node tests/calc.test.js → 82 test groups passed, 1778 assertions.
- node tests/api.test.js → 11 api test groups passed, 416 assertions.
- node tests/e2e.mjs（本地 file://）→ 471 checks, 0 failed.
- node tests/admin.e2e.mjs（真后端 + Chrome headless）→ 104 checks, 0 failed.

## 发布与线上验收

- 功能提交：`569a2e6`（v1.8：后台预约详情 + 确定预约 + 安排 / 改派上门人员（管理员可操作），15 files，+526 / −95）。
- 推送：`origin/main` 由 `b9cbd06` fast-forward 到 `569a2e6`（`git ls-remote origin refs/heads/main` 与本地 HEAD 一致）。
- GitHub Pages 已上线：`assets/js/contract.js` 返回 1.8.0，`assets/js/admin.js` 含 `appointmentDetailHtml`，`admin.html` HTTP 200。
- 线上复跑：`B18_E2E_URL=https://jamine2024.github.io/b18-jiugai-yun/ node tests/e2e.mjs` → **471 checks, 0 failed**（静态托管无后端 → 本地演示模式；无站外请求、控制台零错误）。
- 收尾提交：本验收记录紧随 `569a2e6`。

---

# v1.9 验收记录（2026-12-29）

## 需求

现场核查后要有「出具核查的内容」，双方确认后才更新报价；原来的现场页只有一个「确认核查结果并更新报价」按钮，点下去直接改价，没有出具核查单、没有双方确认，后面「去签合同 →」也到不了。

## 改动范围

- assets/js/actions.js：`issueOnsiteReport(options)`（仅工程管家，要求核查表每行有结论；生成 `state.onsiteReport` 快照、HC 单号、报价预览；不改报价、不生成施工单、清空旧签字）；`confirmOnsite()` 改成只认 `onsiteReport` + 双方确认（业主 / 委托人 + 现场核查人 + 已勾选「已说明」），缺项写进 error；`revokeOnsiteReport()`、`markOnsiteChecksOk()`；`setOnsiteSign(patch)` 先要已出具核查单，客户只能写 `owner / agreed`，写 `inspector` 被拒；出具后、确认前现场信息 / 核查表 / 实测 / 待整改锁定（返回「核查单已出具，需先撤回重出才能修改。」），确认后施工阶段的「标记已整改」保留。
- assets/js/roles.js：新增 `issueOnsiteReport / revokeOnsiteReport / markOnsiteChecksOk`（manager）与 `setOnsiteSign`（manager、customer）；`confirmOnsite` 仍仅 manager；admin 不可操作。
- assets/js/store.js：`cleanOnsiteReport` 白名单（HC 单号格式、已知核查项、状态枚举、长度截断、`repair.amount` 按 qty × price 重算）；`cleanOnsiteSign` 增 `ownerAt / inspectorAt`；`normalize` 接上 `onsiteReport`。
- assets/js/contract.js：`B18.version = '1.9.0'`；`DEFAULT_STATE.onsiteReport = null`，`onsiteSign` 增 `ownerAt / inspectorAt`；`state.version` 仍为 5。
- assets/js/screens/onsite.js（客户系统现场页，官方与扩展模板共用）：未确认时三段——① 现场核查（核查表新增「未记录项全部标为正常」，出具后只读 + 「已出具 · 已锁定」）→ ② 出具核查内容（核查结论 / 实测 / 待整改 / 报价调整预览 + 「出具核查单」；已出具显示 HC 单号 / 出具人 / 时间 / 「已出具 · 待双方确认」+「撤回重出」）→ ③ 双方确认（业主 / 委托人、现场核查人、已说明 + 「双方确认并更新报价」，不可点时按钮下列出原因）；确认后出现「去签合同 →」。出具前的修补面积 / 单价 / 补充备注按「预约编号 + 模板」记草稿，点核查结论重渲染不丢。
- assets/js/screens/appointment.js：预约确认后显示上门人员，并提示「现场核查由工程管家出具核查单，双方确认后更新报价」。
- assets/js/admin.js：工地详情「① 现场核查」卡——未出具（「未出具核查单」+ 核查结论 x / y + [出具核查单] 缺结论禁用并写原因 + [未记录项全部标为正常]）→ 已出具 · 待双方确认（HC 单号 + 摘要 + 业主 / 委托人、现场核查人、已说明字段 change 走 `setOnsiteSign` + [双方确认并更新报价] + [撤回重出]）→ 已确认（确认人 / 时间 / 金额）；顶部流程阶段增「已出具 · 待双方确认」；CAN / ACTION_LABEL / 权限矩阵同步。
- server/engine.js：`summary.onsite = { reportCode, issued, ownerSigned, inspectorSigned, agreed, ready, confirmed }`。
- server/api.js：`/api/health` 1.9.0（`/api/actions` 自动支持新动作；`/api/guest/actions` 只放行访客可用的 `setOnsiteSign`）。
- assets/css/onsite.css：v1.9 三段里 ② / ③ 的列表与原因提示样式。
- README.md、docs/backend.md、docs/one-page.html：v1.9 说明、`issueOnsiteReport / revokeOnsiteReport / setOnsiteSign / confirmOnsite` 口径、`onsite` 摘要、版本 1.9.0。

## 验收点

- [x] 未填全核查表结论不能出具核查单（官方 8 行 / 扩展 4 行），按钮禁用并在下方写出还差几项、哪些项
- [x] 出具核查单：HC-YYYYMMDD-NNNN、核查结论 / 实测 / 待整改 / 报价调整快照；官方 960 → 1,080（3㎡ × 40 元，可改）、扩展模板 quoteAfter = quoteBefore；出具后报价仍 960、不生成施工单、旧签字清空；重复出具幂等
- [x] 出具后现场信息 / 核查表 / 实测 / 待整改锁定（返回「需先撤回重出」）；`revokeOnsiteReport` 清空核查单与双方签字并恢复可编辑；已确认后不能撤回
- [x] 未出具不能签字；缺业主 / 缺核查人 / 未勾选「已说明」时 `confirmOnsite` 返回 ok:false 并逐条列出缺项；客户（访客）只能签 `owner` 与 `agreed`，写 `inspector` 返回「现场核查人由工程管家填写」；客户不能出具 / 确认；管理员不能操作（403）
- [x] 双方齐全后「双方确认并更新报价」：写 `officialEdits.repair`（4㎡ × 45 → 1,140）、`onsiteNote`、`onsiteConfirmed:true`、`onsiteReport.confirmedAt / confirmedBy`、生成施工单；事件「双方确认 · 更新报价：… · 施工单 SG-…」；已确认再次调用幂等
- [x] 客户系统现场页：三段（② 出具核查内容 / ③ 双方确认）、HC 单号、「已出具 · 待双方确认」、原因清单、出具后现场输入禁用；确认后出现「去签合同 →」；扩展模板流程同样通过
- [x] 管理系统工地详情：未出具 → [出具核查单] / [未记录项全部标为正常] → 已出具 · 待双方确认（摘要 + 三个签字字段 + [双方确认并更新报价] / [撤回重出]）→ 已确认；管理员、业务员只读并给原因
- [x] `/api/summary` 每条订单 `onsite` 摘要（reportCode / issued / ownerSigned / inspectorSigned / agreed / ready / confirmed）；访客 `/api/guest/actions` 调 issueOnsiteReport / revokeOnsiteReport / confirmOnsite 403，调 setOnsiteSign 成功
- [x] `cleanOnsiteReport` 白名单：非法单号视为未出具；未知核查项 / 状态 / 字段丢弃；超长截断；repair.amount 重算（4 × 45 = 180）
- [x] 回退：出具 / 撤回 / 签字 / 确认都可整步回退（undo 快照）
- [x] 旧数据 `onsiteConfirmed:true` 且无 `onsiteReport` 按已完成处理；`state.version` 仍为 5
- [x] 375px 现场页无横向溢出；e2e / admin e2e 控制台零错误、无外部请求

## 自动化结果

- node tests/calc.test.js → 86 test groups passed, 1921 assertions.
- node tests/api.test.js → 11 api test groups passed, 481 assertions.
- node tests/e2e.mjs（本地 file://）→ 489 checks, 0 failed.
- node tests/admin.e2e.mjs（真后端 + Chrome headless）→ 110 checks, 0 failed.

## 发布与线上验收

- 功能提交：`9760893`（v1.9：现场核查拆成 出具核查单 → 双方确认 → 更新报价（现场页 / 管理系统 / API / 测试），19 files，+1138 / −174）。
- 推送：`origin/main` 由 `05df3e6` fast-forward 到 `9760893`（`git ls-remote origin refs/heads/main` 与本地 HEAD 一致）。
- GitHub Pages 已上线：`assets/js/contract.js` 返回 `B18.version = '1.9.0'`，含 `onsiteReport`；`assets/js/actions.js` 含 `issueOnsiteReport / revokeOnsiteReport / markOnsiteChecksOk`。
- 线上复跑：`B18_E2E_URL=https://jamine2024.github.io/b18-jiugai-yun/ node tests/e2e.mjs` → **489 checks, 0 failed**（静态托管无后端 → 本地演示模式；含 v1.9 三步流程的断言；无站外请求、控制台零错误）。
- 收尾提交：本验收记录紧随 `9760893`。

---

# v1.9.1 验收记录（2026-12-29）

## 需求

现场核查并出具核查内容、双方确认后才更新报价——v1.9 已经把三步做进状态和门禁，但用户打开现场核查页看不到「出具核查单」、也没有选项，担心双方确认与后续内容不完整。

## 诊断（v1.9 实况）

- 「出具核查单」按钮位于现场页 y≈3164px（1440 宽视口首屏 1100px）：页头往下依次是现场记录单 / 现场信息 / 8 行核查表（683px）/ 现场实测录入 / 实测记录 / 待整改，首屏看不到按钮，也没有流程提示。
- 核查表未填全时按钮默认禁用，原因只写在按钮下方的小字里；没有一眼可见的「怎么才能出具」。
- 已确认页 ② 卡仍渲染可点的「撤回重出」，点了返回「已确认，不能撤回」。
- v1.8 旧记录（`onsiteConfirmed:true` 且无 `onsiteReport`）显示「未出具」徽标 + 可点的「出具核查单」。
- ③ 双方确认只有输入框组 + 一句「确认人 · 时间 · 报价」，已存的 `ownerAt / inspectorAt` 不展示；打印核查单缺核查单号 / 出具人 / 出具时间 / 调整前后报价 / 双方签字时间 / 确认人。

## 改动范围

- assets/js/screens/onsite.js：
  - 新增 `flowCardHtml(state, api, official)`：页头 `</header>` 后插入 `section.b18-card.onsite-flowcard[data-onsite-flow]`，`data-stage = record | report | sign | confirm | done`，4 步 `li[data-flow-step="record|report|sign|quote"]`（现场核查 已记录 x / y → 出具核查内容 未出具 / 已出具 · HC-… → 双方确认 待确认（缺…）/ 已确认 → 更新报价 ¥960 → ¥1,080 / 已更新 ¥1,080）；当前该点的按钮 `[data-flow-action]`（复用 `data-action`），禁用原因 `[data-flow-why]`。未填全给「未记录项全部标为正常」+「去填核查表 ↓」（`[data-scroll-to]` 平滑滚动并聚焦标题，不改状态）；已确认给「去签合同 →」「查看更新后的暂估单」。官方 / 扩展 × 未确认 / 已确认四段渲染都在页头后插入。
  - `flowRoleHint()`：联机（`session.mode === 'server'`）提示由工程管家在管理系统 `/admin.html` 操作、客户系统访客只能填业主 / 委托人与已说明；本地演示提示可在页头切换角色。
  - `bind()` 改为 `each()` = `querySelectorAll` 绑定 `issue-onsite-report / revoke-onsite-report / mark-checks-ok / confirm-onsite / open-onsite-picker / go-build / go-quote`，流程卡与明细卡两处按钮都生效；新增 `[data-scroll-to]`。
  - `issueCardHtml()`：`!report && state.onsiteConfirmed` 旧记录只写「旧记录：本次现场核查在 v1.9 之前已确认，没有核查单快照，无法补出具」，不出「未出具」、不出按钮；`report && confirmed` 只写「已确认：核查内容与双方签字已锁定，不能再撤回或修改」，不出「撤回重出」。
  - `signHtml()`：新增 `ul[data-onsite-sign-status]`，四项 `li[data-sign-status="owner|inspector|agreed|confirm"]`（`is-done` / `is-todo`）——业主 / 委托人、现场核查人 `姓名 · 签字时间`（`ownerAt / inspectorAt`）、已说明 已勾选 / 未勾选、确认并更新报价 `确认人 · 时间 · ¥960 → ¥1,080`；已确认后只显示清单，不再显示输入框与确认按钮。
  - `reportHtml()`（页面与打印单共用）：表头加 核查单号 `[data-onsite-report-meta="code"]` / 出具人 / 出具时间；报价行 `调整前 ¥X → 调整后 ¥Y（+Z 元） · 已确认 / 待双方确认`；签字区双方带签字时间，增「确认人」行，确认时间用 `report.confirmedAt`（旧数据回落 `build.at`）。
  - `renderConfirmed()` / `renderExtensionConfirmed()`：`[data-onsite-confirmed-meta]` 摘要——核查单号 / 施工单号 / 确认人 / 双方确认时间，旧记录写「旧记录（无核查单）」。
- assets/css/onsite.css：v1.9.1 流程卡（4 列步骤条、is-current / is-done、按钮与原因）、双方确认清单、确认摘要样式；900 / 560 断点。
- assets/js/contract.js、package.json、server/api.js：版本 1.9.1（`/api/health` 亦返回 1.9.1）。
- tests/calc.test.js、tests/api.test.js：版本断言 1.9.1。
- tests/e2e.mjs：新增 v1.9.1 断言（流程卡首屏可见 `top < innerHeight`、stage record → sign → done、4 步、首屏按钮禁用与原因、一键标正常 / 去填核查表、双方确认清单 4 项 is-done 且含 `¥960 → ¥1,080`、确认摘要含 HC- / SG- / 确认人 / 双方确认时间、已确认后无 revoke / issue 按钮、打印单含核查单号 / 调整前后 / 确认人、v1.8 旧记录场景 reload 后无 issue / revoke 且不含「未出具」含「旧记录」）。
- README.md、docs/backend.md、docs/one-page.html：v1.9.1 说明与版本号。

## 验收点

- [x] 现场核查页首屏（1440×1100）就能看到「核查流程」卡与当前该点的按钮：1440 宽 top≈422、bottom≈685；375 宽无横向溢出（scrollWidth = 375），卡 left 18 / right 357
- [x] 流程卡阶段流转：核查表未填全 record（出具核查单禁用 + 写明还差几项哪些项 + 未记录项全部标为正常 / 去填核查表 ↓）→ 填全 report（出具核查单可点）→ 已出具 sign（HC 单号、确认按钮禁用、列出待业主 / 委托人确认）→ 双方签齐 confirm → 双方确认并更新报价后 done（已更新 ¥1,080 + 去签合同 + 查看更新后的暂估单）
- [x] ③ 双方确认清单：业主 / 委托人、现场核查人带姓名与签字时间（ownerAt / inspectorAt）、已说明状态、确认并更新报价（确认人 · 时间 · ¥960 → ¥1,080）；已确认后不再渲染输入框与确认按钮
- [x] 已确认页摘要：核查单号、施工单号、确认人、双方确认时间
- [x] 已确认后 ② 卡没有「撤回重出」也没有「出具核查单」；v1.8 旧记录（删除 onsiteReport 后 reload）流程卡 stage=done、无出具 / 撤回按钮、② 卡不含「未出具」且含「旧记录」
- [x] 打印版现场核查单：核查单号、出具人、出具时间、调整前 → 调整后报价（+120 元）、双方签字时间、确认人
- [x] 联机模式提示去 /admin.html 由工程管家操作；本地演示提示页头切换角色
- [x] 业务规则未改：calc 86 组 / 1921 条、api 11 组 / 481 条全部通过；admin.e2e 110 条通过；e2e 控制台零错误、无站外请求

## 自动化结果

- node tests/calc.test.js → 86 test groups passed, 1921 assertions.
- node tests/api.test.js → 11 api test groups passed, 481 assertions.
- node tests/e2e.mjs（本地 file://）→ 509 checks, 0 failed.
- node tests/admin.e2e.mjs（真后端 + Chrome headless）→ 110 checks, 0 failed.

## 发布与线上验收

- 功能提交：`d78704e`（v1.9.1：首屏「核查流程」卡 + 双方确认状态清单 + 已确认摘要与核查单补全，12 files，+377 / −64）。
- 推送：`origin/main` 由 `db6f45c` fast-forward 到 `d78704e`（`git ls-remote origin refs/heads/main` 与本地 HEAD 一致）。
- GitHub Pages 已上线：`assets/js/contract.js` 返回 `B18.version = '1.9.1'`，`assets/js/screens/onsite.js` 含 `onsite-flowcard` 与 `data-onsite-confirmed-meta`，`admin.html` HTTP 200（首次轮询约 50 秒后生效，前 3 次仍为 1.9.0 缓存）。
- 线上复跑：`B18_E2E_URL=https://jamine2024.github.io/b18-jiugai-yun/ node tests/e2e.mjs` → **509 checks, 0 failed**（静态托管无后端 → 本地演示模式；含 v1.9.1 首屏流程卡 / 双方确认清单 / 确认摘要 / 旧记录断言；无站外请求、控制台零错误）。
- 收尾提交：本验收记录紧随 `d78704e`。

---

# v1.10 验收记录（2026-12-29）

## 需求

用户反馈「现场核查还是不能运行，出出具核查单」，并要求：出具核查单后才是合同签订、才有后面的内容；先梳理后面的流程与执行计划，写一份实施手册。

## 诊断（截图 + 线上实测）

- 8787 端口上跑的是 12-28 23:59:37 启动的 v1.8 旧进程（PID 55884）：`server/engine.js` 启动时把 7 个前端脚本编译进 `vm.Script` 缓存，`server/api.js` 的 `/api/health` 版本也是启动时的字符串 → `/api/health` 返回 1.8.0，而磁盘静态文件已是 1.9.1。旧引擎没有 `issueOnsiteReport / revokeOnsiteReport / markOnsiteChecksOk`，`/api/actions` 403「没有这个动作：issueOnsiteReport」—— 任何账号都发不出核查单。
- 截图登录的是「管理员」：`roles.js` 与 `admin.js` 的 CAN 里现场核查类动作只给 `manager`，两个按钮 disabled，页面写「仅『工程管家』可操作。」。
- 管理端工地详情 ① 卡没有录核查内容的界面（`setOnsiteInfo / setOnsiteCheck / addSiteMeasure / addSiteIssue` 在 admin.js 里既无渲染也无 handler）；联机模式客户系统是共用访客（customer），也调不了这些 manager 动作 → 只剩「未记录项全部标为正常」。
- 该订单 `DD-20261228-1053` 的 `templateId = scope`（整屋全改 · 深度 · 全包），5 个 customItems 的 `price` 都是 null → 合计 0；`placeOrder()` 不校验金额就冻结 `order.total = 0` → 合同 0 元、付款节点 0、采购项 0 条。

## 改动范围

- server/engine.js：`ensureFresh()` 按 7 个脚本的 mtimeMs + size 重编译 `vm.Script` 并清空 rolesRef / actionNames（热重载）；导出 `version()`、`loadedAt()`。
- server/api.js：`/api/health` → `{ ok, name, version: engine.version(), engineAt: engine.loadedAt() }`。
- assets/js/roles.js：`can()` 对「列表含 sales 或 manager」的动作给 admin 放行（`staffAction`）；新增 `refreshOrder: ['customer']`。
- assets/js/actions.js：`signContract('sales')` 接受 admin；`placeOrder` 合计 ≤ 0 拒绝；`confirmOnsite` 无订单且合计 ¥0 不再自动补单；`createContract` 下单金额 ¥0 拒绝；新增 `refreshOrder()`（0 元订单补价，单号不变，事件 `order_refreshed`）。
- assets/js/admin.js：CAN 员工动作全部带 admin + 新动作（setOnsiteInfo / setOnsiteCheck / 实测 / 待整改 / 进度 / 计划 / 日报 / 消耗 / 单价 / 日志 / undo）；MATRIX 管理员列改 ✓ + 说明；`onsiteEditorHtml()` 现场核查录入区（现场信息 4 字段、核查表 8 / 4 行三态 + 备注、实测、待整改、官方修补预览、核查单备注）；`sendAction()` change 委托；`issueOnsiteReport` 带 repairQty / repairPrice / note；`onAction` 新分支；`recordsHtml()` ⑥ 施工记录区；节点进度填报 / 节点计划；详情页头 `stageLabel()` / `flowHtml()` 4 步条 / 「↺ 回退上一步」；`loadDetail` 带 undo；`ACTION_LABEL.refreshOrder`。
- assets/js/screens/quote.js：0 元订单提示条 + `[data-refresh-order]`「更新下单金额」；`showInlineError` 每次重新取 `#quote-error`。
- assets/css/admin.css：流程条 / 现场核查录入 / 施工记录 / 回退按钮样式 + 760 断点。
- assets/js/contract.js、package.json：版本 1.10.0；README.md、docs/backend.md、docs/one-page.html 补 v1.10；新增 docs/flow-manual.html（单文件实施手册：10 节、目录高亮、打印隐藏目录）。
- tests：calc 89 组 / 2048 条；api 12 组 / 616 条；e2e 517 条；admin.e2e 134 条。

## 验收点

- [x] 重启后 `/api/health` = `1.10.0`；touch actions.js 后不重启 `engineAt` 变化（热重载生效）
- [x] admin 代行：开始施工 / 采购下单按钮可点；写施工日志；「↺ 回退上一步」撤销；业务员仍被拒（仅「工程管家 / 管理员」可操作）
- [x] 管理端现场核查录入：8 行核查表三态（点「需处理」落库 setOnsiteCheck）、备注、实测 1 / 12、待整改 1 / 10 并可标已整改、官方修补预览 ¥3 × 40 = ¥120.00
- [x] 出具核查单后录入区锁定；摘要含「实测 1 条 · 待整改 1 条」「¥960.00 → ¥1,080.00」+ HC 单号
- [x] 流程阶段派生与 4 步条：待现场核查 →（确认后）待生成合同，onsite ✓ / contract 进行中
- [x] 0 元订单：placeOrder 拒、填单价后可下单、refreshOrder 0 → 合计（单号不变、幂等）、confirmOnsite 不补 0 元单、createContract 拒 0 元合同；客户系统暂估单「更新下单金额」按钮出现 → 点击成功 → 消失
- [x] 暂估 ¥0 点「确认下单并预约」留在暂估单并显示「暂估合计为 ¥0…」原因
- [x] `/api/health` 的 version = contract.js 的 B18.version = package.json.version
- [x] 手册 docs/flow-manual.html：10 节、目录 10 条链接全通、滚动高亮跟随、15.5px 正文、1440 / 375 无横向溢出、打印 PDF 生成 + 打印隐藏目录
- [x] 375px 管理端详情无横向溢出；控制台无错误、无外部请求

## 自动化结果

- node tests/calc.test.js → 89 test groups passed, 2048 assertions.
- node tests/api.test.js → 12 api test groups passed, 616 assertions.
- node tests/e2e.mjs（本地 file://）→ 517 checks, 0 failed.
- node tests/admin.e2e.mjs（真后端 + Chrome headless）→ 134 checks, 0 failed.
- 手册检查（Chrome headless + CDP）→ 14 项通过：标题 / 10 节 / 目录 10 条链接零坏链 / 正文 15.5px / 1440 与 375 无横向溢出 / 滚动到第 4 节目录高亮跟随 / 打印 PDF 899 KB / 打印时隐藏目录。

## 发布与线上验收

- 功能提交：`1c63c9a`（v1.10：引擎按 mtime 热重载 + 管理员代行 + 管理端现场核查录入 / 施工记录 / 回退 + 0 元订单门禁与 refreshOrder + 实施手册，18 files，+1561 / −102）。
- 推送：`origin/main` 由 `db76454` fast-forward 到 `1c63c9a`（`git ls-remote origin refs/heads/main` 与本地 HEAD 一致）。
- 本机 8787：结束 12-28 23:59:37 启动的 v1.8 旧进程（PID 55884）并重新 `node server/server.js` 后，`/api/health` → `{"ok":true,"name":"b18-jiugai-yun","version":"1.10.0","engineAt":1798478709721}`；`fs.utimesSync('assets/js/actions.js')` 后不重启再查，`version` 仍 1.10.0、`engineAt` 变为 1798478713538（热重载生效）。
- GitHub Pages 已上线：`assets/js/contract.js` 返回 `B18.version = '1.10.0'`（前 5 次轮询仍是 1.9.1 缓存，约 60 秒后生效）；`assets/js/roles.js` 含 `staffAction` / `refreshOrder`；`assets/js/admin.js` 含 `onsiteEditorHtml` / `recordsHtml` / `data-admin-flow`；`docs/flow-manual.html` HTTP 200；`admin.html` HTTP 200。
- 线上复跑：`B18_E2E_URL=https://jamine2024.github.io/b18-jiugai-yun/ node tests/e2e.mjs` → **517 checks, 0 failed**（静态托管无后端 → 本地演示模式；含 v1.10 的 ¥0 下单拒绝 + refreshOrder 按钮断言；无站外请求、控制台零错误）。
- 收尾提交：本验收记录紧随 `1c63c9a`。

## v1.11 验收记录（客户验收 / 可修改 / 点选预设 / 下一步引导）

验收对象：`F:\ai现代商贸比赛\b18-jiugai-yun`（`main`，功能提交 `cdd821e`）
版本：1.11.0（`assets/js/contract.js` / `package.json` / `/api/health` 同源）；`state.version` 仍为 5；本机 8787 引擎热重载后 `/api/health` → `{"ok":true,"name":"b18-jiugai-yun","version":"1.11.0"}`。

### 改动范围

- `assets/js/actions.js`：新增 `confirmNodeAccept / rejectNodeAccept / confirmBuildAccept / rejectBuildAccept / setNodeNote / updateSiteMeasure / updateSiteIssue / updateDailyReport / updateMaterialUse / updateJournal / updateContract / revokeContract`；`acceptBuild` 改为「提交竣工验收申请」（要求 12 道工序全部完成且每道 `acceptAt>0`）；`createContract` 写入 `terms`（默认 5 条）与 `note`。全部在同一个 `B18.actions` + `guard()` 角色守卫里，服务端 `/api/actions`、`/api/guest/actions` 同构执行。
- `assets/js/roles.js`：`ACTIONS` 新增客户专属 `confirmNodeAccept / rejectNodeAccept / confirmBuildAccept / rejectBuildAccept`（admin 不可代做）；`setNodeNote / updateSiteMeasure / updateSiteIssue / updateDailyReport / updateMaterialUse / updateJournal` 给 manager（admin 代行）；`updateContract / revokeContract` 给 sales（admin 代行）。
- `assets/js/store.js`：`cleanContract` 白名单加 `terms`（≤8 条、每条 ≤200）/ `note`（≤200）；`cleanBuild` 节点加 `note / acceptAt / acceptBy / acceptNote / rejectNote`，施工单加 `acceptAppliedAt / acceptedBy / acceptConfirmNote / acceptRejectNote`。
- `assets/js/calc.js`：`buildView` 节点加 `note / acceptAt / acceptBy / acceptNote / rejectNote / waitingAccept / accepted`；`todo` 节点上一道已 done 但未验收 → `reasons` 加「等客户确认「X」验收」→ `ready=false`；视图加 `acceptAppliedAt / acceptedBy / acceptConfirmNote / acceptRejectNote / acceptQueue / allNodesAccepted`（旧数据 `acceptedAt>0` 无 `acceptedBy` 回落 `acceptBy`）；导出 `B18.quote.contractTerms`。
- `assets/js/catalog.js`：新增 `PRESETS`（18 组约 80 条演示文案）并导出 `B18.catalog.PRESETS`。
- `assets/js/pick.js`（新文件，两端共用，不进服务端引擎）：`B18.pick.field / bind / close / presets`；点输入框或 ▾ 在页面顶层弹选项（`[data-pick-menu]` → `[data-pick-value]`），点选写回输入框并派发 `input + change`（冒泡）→ 各屏既有 change 委托自动保存；仍可手打；disabled 不弹。
- `assets/js/admin.js`：`CAN / ACTION_LABEL / MATRIX` 补新动作；`onAction` 接线 `setNodeNote / updateSiteMeasure / updateSiteIssue / updateDailyReport / updateMaterialUse / updateJournal / saveContractEdit / revokeContract` 与新的 acceptBuild 文案；`onsiteEditorHtml` 实测 / 待整改行内「修改」details + 点选输入；`recordsHtml` 日报 / 消耗 / 日志行内「修改」+ 点选输入；③ 节点 `data-node-accept` 徽标 / 客户验收信息 / 退回原因 / 节点备注输入（`data-node-note`，change 自动保存 + 保存按钮）；② 合同条款列表 `data-contract-terms` + `data-contract-note` + `data-contract-edit` 修改表单（甲乙方 / 地址 / 内容 / 金额 / 日期 / 工期 / 4 期付款比例 / 条款 textarea / 补充说明；只提交与原值不同的字段）+「撤回重签」；⑤ 竣工验收 `data-accept-state` = todo / waiting-nodes / ready / submitted / rejected / accepted；`data-admin-next` 下一步引导条（`nextStepOf / nextStepHtml / jumpToCard`）+ 4 步条 `data-flow-jump`；预约详情确定后 `data-appt-next` 去工地进度；`nodeBlockReason` 加「等客户确认「X」验收」；`render()` 关闭 pick 弹层，`boot()` 绑定 pick。
- `assets/js/screens/build.js`：顶部新卡（在 `[data-build-panel]` 之外，客户可点）：`data-build-accept-queue`（待您验收：节点 / 完成时间 / 节点备注 / 上次退回 / `[data-accept-note]` 点选验收备注 / `confirm-node-accept` / `reject-node-accept`）、`data-accept-final`（applied / accepted / pending-submit，`[data-accept-final-note]`、`confirm-build-accept` / `reject-build-accept`）、`data-build-next` 引导条（`data-build-next-jump` 滚动）；节点徽标分「已完成 · 待客户验收」「客户已验收」，节点行显示备注 / 验收人 / 退回原因；时间线同步；`acceptBlock` 改两段文案（提交人 / 申请备注 / 等待客户确认 / 全部节点完成但待验收）；`bind()` 绑定验收与跳转并 `B18.pick.bind(root)`；日报 / 日志 / 提交人 / 申请备注改点选输入。
- `assets/js/screens/contract.js`：`contractTerms(c)` 优先用 `c.terms`，旧合同回落默认 5 条；显示 `data-contract-terms` 与 `data-contract-note`；`draft()` 带 `terms / note`。
- `assets/js/screens/onsite.js`：在场人员 / 核查表备注 / 实测项目与备注 / 待整改描述 · 位置 · 备注 / 双方确认姓名改点选输入（id 与 data-* 保持）。
- `assets/js/screens/appointment.js`：上门地址 / 联系人 / 备注改点选输入（`name` 保留）。
- `assets/js/app.js`：每屏 render 后调用 `B18.pick.bind(section)`（document 级委托只绑一次）。
- `assets/css/base.css`：`.pick / .pick-btn / .pick-menu / .pick-opt`（顶层 fixed 菜单、手机不溢出）；`assets/css/build.css`：`.build-next / .build-accept-queue / .accept-queue* / .build-accept-final / .node-note / .node-accepted / .node-rejected / .tl-accept`；`assets/css/admin.css`：`.admin-next / .is-guide-target / .admin-row-edit / .admin-terms / .admin-contract-edit / .admin-node-note* / .admin-flow li[data-flow-jump]`。
- `index.html`（ui.js 之后）、`admin.html`（catalog.js 之后）引入 `assets/js/pick.js`。
- 文档：README、docs/backend.md、docs/one-page.html、docs/flow-manual.html（新增第 11 节 v1.11 增量，目录 11 条）。

### 验收点

- [x] 客户逐节点验收门禁：节点完成（`done` 且 `acceptAt=0`）→ 下一道工序 `ready=false`、管理端 startNode 禁用、原因「等客户确认「X」验收」；客户 `confirmNodeAccept` 写 `acceptAt / acceptBy / acceptNote`（缺省用预约联系人）后才解锁；`rejectNodeAccept` 原因必填、节点回 `doing` / `doneAt=0` / 进度 80% / 施工项清空 / `rejectNote`，返工后再完成可重新验收
- [x] 竣工验收两段：12 道工序未全部验收 → `acceptBuild` 拒绝（「还有 n 道工序等待客户验收：…」）；提交申请写 `acceptAppliedAt / acceptBy / acceptNote` 而 `acceptedAt` 仍为 0；客户 `confirmBuildAccept` 才写 `acceptedAt / acceptedBy / acceptConfirmNote`；客户 `rejectBuildAccept`（原因必填）清申请写 `acceptRejectNote`、可重新提交；客户确认后不能再改申请 / 不能退回；管理员不能代做客户验收动作（403）
- [x] 合同草稿可修改 / 撤回：`updateContract` 金额 → 重算大写与各期付款金额（不改 `order.total`）；只改日期 → 工期按日期差 +1；`payPlan` 合计必须 100%；`terms` 1–8 条非空；`revokeContract` 仅草稿可撤；生效后 `updateContract / revokeContract` 都返回「已生效」
- [x] 已录入事项修改：实测 / 待整改（出具核查单后锁定，撤回后可改）/ 日报 / 消耗（排除自身累计不超采购量）/ 日志 / 节点备注，越权与非法入参不改状态
- [x] 点选预设：18 组预设；点输入框 → 顶级菜单 → 点一条写回输入框并派发 change（管理端节点备注 change 自动保存成功；客户验收备注点选后确认写入 state）；仍可手打；disabled 不弹
- [x] 下一步引导：管理端 `data-admin-next` 按状态派生 + `data-next-jump` 高亮滚动；4 步条 4 个 `data-flow-jump`；预约详情 `data-appt-next`；客户端 `data-build-next`（待您验收 / 待确认竣工验收 / 已确认）
- [x] 375 宽无横向溢出；控制台零错误、无外部请求
- [x] 手册 docs/flow-manual.html（Chrome headless + CDP）：标题 v1.11、11 个章节、目录 11 条链接零坏链、正文 15.5px、1440 / 375 无横向溢出、滚动到第 4 节目录高亮跟随、打印 PDF 1047 KB、打印隐藏目录

### 自动化结果（2026-12-29 本机）

- `node tests/calc.test.js` → **96 test groups passed, 2329 assertions.**（新增 v1.11 六组；既有 v1.4 / v1.5 门禁与验收用例按「客户验收后才可开下一道」改写）
- `node tests/api.test.js` → **12 api test groups passed, 694 assertions.**（施工组走完 12 道工序 + 访客 `/api/guest/actions confirmNodeAccept` + `acceptBuild` 申请 + `confirmBuildAccept` 确认；管理员调客户验收动作 403；管理员代行 updateContract / setNodeNote / updateJournal；持久化校验 acceptedBy / 12 个 acceptAt）
- `node tests/e2e.mjs`（本地 file://）→ **569 checks, 0 failed.**（新增 v1.11 段：预约页地址 / 联系人点选预设；合同条款 / 补充说明修改后在客户合同页渲染；完成节点 → 待您验收卡 + 下一步引导 → 点选验收备注 → 确认 / 退回返工 → 返工 → 重新验收；竣工验收提交 → 退回 → 重新提交 → 客户确认；`walkNodes` 每完成一个节点由客户验收后再开下一道）
- `node tests/admin.e2e.mjs`（真后端 + Chrome headless）→ **153 checks, 0 failed.**（新增：完成后徽标「待客户验收」+ 下一步引导 + 下一道不可开工 → 访客 API 验收后解锁；合同草稿「修改合同」保存补充说明与条款；节点备注点选预设 change 自动保存；⑥ 施工日志行内修改 → 回退先撤修改、再撤节点备注、再撤新增日志）

### 发布与线上验收

- 功能提交：`cdd821e`（v1.11：客户逐节点验收与竣工验收两段 + 合同草稿/已录入事项可改 + 点选预设录入 + 下一步引导（客户系统/管理端），27 files，+2257 / −142）。
- 推送：`origin/main` 由 `dc4f575` fast-forward 到 `cdd821e`（`git ls-remote origin refs/heads/main` = `cdd821e73411d84efd1a41dba4523ac06d5ab5d7` = 本地 HEAD）。
- 本机 8787：引擎按 mtime 热重载，不重启即返回 `{"ok":true,"name":"b18-jiugai-yun","version":"1.11.0","engineAt":1798498937061}`。
- GitHub Pages：轮询 `assets/js/contract.js` → `B18.version = '1.11.0'`、`assets/js/pick.js` HTTP 200（前 7 次轮询仍是 1.10.0 缓存，约 50 秒后生效）。
- 线上复跑：`B18_E2E_URL=https://jamine2024.github.io/b18-jiugai-yun/ node tests/e2e.mjs` → **569 checks, 0 failed**（静态托管无后端 → 本地演示模式；无站外请求、控制台零错误）。
- 收尾提交：本验收记录紧随 `cdd821e`。

### 补充复测（v1.11 第二轮）

- 四套测试再跑一遍：`tests/calc.test.js` 96 组 / 2329 条断言；`tests/api.test.js` 12 组 / 694 条断言；`tests/admin.e2e.mjs` 153 条检查；`tests/e2e.mjs`（本地 file://）569 条检查 —— 全部通过、0 failed。
- 本机 8787 只读冒烟：`/api/health` → `1.11.0`（engineAt 1798498937061）；`assets/js/pick.js` / `screens/build.js` / `admin.js` / `docs/flow-manual.html` / `assets/css/admin.css` / `assets/css/build.css` 均 200；`index.html` 在 ui.js 之后、`admin.html` 在 admin.js 之前引入 pick.js。无头 Chrome 加载 `http://127.0.0.1:8787/#/build`：联机模式、身份 guest/customer、`B18.pick.field` 存在；加载 `/admin.html`：登录卡正常、`B18.pick.field` 存在；控制台除登录页探测 `/api/auth/me` 的预期 401（admin.e2e 同口径忽略）外无错误。
- `docs/one-page.html`（无头 Chrome 离线打开）：含 `v1.11` 与 `1.11.0`、无 U+FFFD、无外链脚本 / 样式（0 个）、1440 宽与 375 宽均无横向溢出。
- GitHub Pages 资源抽样（带时间戳绕过缓存）：`pick.js / admin.js / screens/build.js / actions.js / css/base.css / docs/flow-manual.html / docs/one-page.html` 均 200；`index.html` 与 `admin.html` 均已引入 pick.js；`actions.js` 含 12 个 v1.11 新函数（confirmNodeAccept / rejectNodeAccept / confirmBuildAccept / rejectBuildAccept / updateSiteMeasure / updateSiteIssue / updateDailyReport / updateMaterialUse / updateJournal / setNodeNote / updateContract / revokeContract）；`admin.js` 含 `data-admin-next / data-contract-edit / data-node-accept / data-edit-journal / saveContractEdit / nextStepOf`；`screens/build.js` 含 `data-build-accept-queue / data-accept-final / data-build-next / confirm-node-accept / confirm-build-accept`。
- 本轮复测只改验收记录，不改业务代码。

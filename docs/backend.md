# 旧改云 v1.11.0 · 演示后端与管理系统说明

演示后端在 `server/`，零 npm 依赖，需要 **Node ≥ 22.5**（`node:sqlite`）。它同时托管仓库根目录的静态文件和 `/api/*`：

```powershell
node server/server.js        # 或 npm start
# 客户系统  http://127.0.0.1:8787/            （免登录，自动进入共用「访客」）
# 管理系统  http://127.0.0.1:8787/admin.html   （独立员工账号登录）
```

环境变量：`PORT`（默认 8787）、`HOST`（默认 127.0.0.1）、`B18_DB`（默认 `server/data/b18.db`；`server/data/*.db*` 已加入 `.gitignore`）。

## 账号模型（v1.7：员工独立账号 + 共用访客）

- **管理系统只有独立员工账号**，密码统一 **`b18demo`**（`server/seed.js` 的 `DEMO_PASSWORD`，登录卡上直接写出）。`/api/auth/login` 只接受这三种角色，其余一律 401（`auth.STAFF_ROLES` 同时兜底 `userByToken`，非员工的旧会话立即失效）。
- **客户系统是免登录的共用「访客」**：`users` 表里占一行 `username = 'guest'`、`role = 'customer'`、`name = '访客'`、密码散列是不可校验的 `!locked`，谁也不知道、也登不进这个账号。所有浏览器打开客户系统看到并修改的都是**同一份访客订单**（`orders.owner_id = guest.id`）。没有 `customer` 账号、没有客户注册 / 登录。

| 账号 | 姓名 | 角色 | 登录入口 | 能做什么 |
|---|---|---|---|---|
| `sales` | 李顾问 | 装修业务员 | 管理系统 `/admin.html` | 确定预约 + 安排 / 改派上门人员 / 生成合同 / 合同乙方签字；看全部订单、汇总、动态 |
| `manager` | 张工 | 工程管家 | 管理系统 `/admin.html` | 现场核查 / 采购 / 12 道工序与施工项 / 进度 / 日报 / 材料 / 单价 / 竣工验收；看全部订单、汇总、动态 |
| `admin` | 管理员 | 管理员 | 管理系统 `/admin.html` | 只读：汇总、订单、工地详情、材料与成本、动态、员工账号列表；另可确定预约并安排 / 改派上门人员 |
| （免登录）`guest` | 访客 | 客户 | 客户系统 `/` | 咨询 → 范围（整屋全改选风格配色，局部改跳过）→ 暂估 → 下单 → 预约提交 → 合同甲方签字 |

`seed(db)` 幂等：
- 三个员工账号不存在才插入（`sales` / `manager` / `admin`）。
- 访客：`users` 里已有 `role = 'customer'` 的行就把第一行**原地改造**为 `guest / 访客`（`id` 不变，订单与 `events` 原样保留，旧 `customer` 事件 actor 改成 `guest`）；多出来的客户行先把订单并给访客再删；没有就补插一行 `guest`。旧客户会话全部删除。
- `orders` 里访客没有订单就预置一张空订单（未下单时 `code` 为 null）。
- 因此 v1.6 的本地库（`customer / 王女士` + 名下订单）启动即自动迁移成 v1.7 的共用访客，**不用手工删库**。

## 文件

| 文件 | 作用 |
|---|---|
| `server/server.js` | 入口：静态托管仓库根目录 + `/api/*`；`createServer(db)` 供测试复用 |
| `server/db.js` | `open(file)` → `node:sqlite` `DatabaseSync`，WAL，建 4 张表 |
| `server/auth.js` | `STAFF_ROLES`；`hashPassword(salt, pw) = sha256(salt + ':' + pw)`；`login / userByToken / logout`（只认员工）；`b18_sid` Cookie（HttpOnly / SameSite=Lax / 7 天） |
| `server/seed.js` | `DEMO_PASSWORD`、`USERS`（3 个员工）、`GUEST`、`seed(db)`、`ensureGuest(db)`（含 v1.6 旧库迁移） |
| `server/engine.js` | `node:vm` 同构引擎：`boot / runAction / normalize / analyze / can / deny` |
| `server/api.js` | `createApi(db).handle(req, res, url)`：公开访客路由 + 员工路由 |

## 数据表

```sql
users   (id, username UNIQUE, password_hash, salt, role, name, created_at)
sessions(token PK, user_id, created_at, expires_at)
orders  (id, code, owner_id, storage_json, created_at, updated_at)
events  (id, order_id, actor, role, action, at)
```

- `users`：3 个员工 + 1 个不可登录的访客占位行（`role = 'customer'`）。`/api/accounts` 只返回员工（`role != 'customer'`）。
- `orders.storage_json` = `{"state":"<B18 state 的 JSON 字符串>","undo":"<undo 栈原样 JSON>|null"}`，与浏览器 `localStorage` 的两个键同构；访客的订单只有一份（`owner_id = guest.id`）。
- `events` 是动态流水：`/api/guest/sync`、`/api/guest/actions`、`/api/actions` 每次成功都写一条（访客动作 `actor = 'guest'`、`role = 'customer'`；员工动作 `actor = 用户名`、`role = 角色`），`/api/events` 取最近 30 条并带上订单号 `orders.code`。
- `orders.code` 跟 `state.order.code` 同步写回（`DD-YYYYMMDD-NNNN` 或 null），汇总列表用。

## 接口

所有响应都是 JSON `{ ok, ... }`。v1.7 把接口分成两类：

**公开：共用访客（客户系统，免登录，忽略任何 Cookie）**

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/health` | 匿名：`{ ok:true, name:'b18-jiugai-yun', version, engineAt }`；`version` 取自加载中的引擎 `B18.version`（与 `assets/js/contract.js` 同源，不再手写），`engineAt` 是 7 个前端脚本最近一次重编译的毫秒时间戳（v1.10）；客户系统 `api.js` 用它判断是否联机 |
| GET | `/api/guest/state` | 返回访客共用订单 `{ ok, id, owner:true, code, state, undo:{depth,label} }`；没有订单就建 |
| POST | `/api/guest/sync` | `{ action, state, undo? }`：客户端本地先算好的完整 state，不需要 `id`（固定写访客订单）。服务端先 `engine.can('customer', action)`（403 + 越权文案），再 `normalize(state)` 后落库并记事件（`guest / customer`）；`undo` 原样保存；返回 `{ ok:true, code }` |
| POST | `/api/guest/actions` | `{ action, args }`：服务端以 `customer` 角色在访客订单上 `engine.runAction`（服务端权威执行）。角色不允许 403；业务校验失败 HTTP 200 + `{ ok:false, error }`；成功返回 `{ ok:true, result, state, undo, id }` 并写 events |

**员工：管理系统（需要 `b18_sid` 员工会话，未登录一律 401）**

| 方法 | 路径 | 谁可以 | 说明 |
|---|---|---|---|
| POST | `/api/auth/login` | 匿名 | `{ username, password }` → `{ ok, user }` + `Set-Cookie: b18_sid=…`；账号或密码不对、或不是员工账号 → 401 |
| POST | `/api/auth/logout` | 匿名 | 删除会话 + 清 Cookie（`Max-Age=0`）；旧 Cookie 立刻失效 |
| GET | `/api/auth/me` | 已登录员工 | `{ ok, user:{ id, username, role, name } }` |
| POST | `/api/actions` | 已登录员工 | `{ id, action, args }`：服务端权威执行。角色不允许 403；业务校验失败 HTTP 200 + `{ ok:false, error }`；成功返回 `{ ok:true, result, state, undo, id }` 并写 events。v1.8：`confirmAppointment` 的 `args = [{ name, assignee, assigneeRole }]`（见下） |
| GET | `/api/orders` | 员工 | 全部订单摘要数组（见下） |
| GET | `/api/orders/:id` | 员工 | `{ ok, id, owner, code, state, undo, summary }` |
| GET | `/api/summary` | 员工 | `{ ok, summary:{ orders, pendingAppointments, pendingContracts, inProgress, accepted, lateNodes, totalAmount }, orders }` |
| GET | `/api/staff` | 员工（含管理员） | `{ ok, staff:[{ username, role, name }] }`：可派工的上门人员候选，`role IN ('manager','sales')`，工程管家在前、装修业务员其次（当前 张工、李顾问）；不含管理员 / 访客 / 密码 |
| GET | `/api/accounts` | 仅 `admin` | `{ ok, accounts:[{ id, username, role, name, created_at }] }`：只有 3 个员工（不含访客、不含 `password_hash` / `salt`）；其他角色 403 |
| GET | `/api/events` | 员工 | 最近 30 条动态：`{ id, order_id, actor, role, action, at, code }` |

v1.6 的 `GET /api/state` 与 `POST /api/sync` **已删除**（员工用 `/api/orders/:id`，客户系统用 `/api/guest/*`）：未登录访问返回 401，员工登录后访问落到 404 `没有这个接口。`。

访客接口不读 Cookie：即使同一浏览器已经登录了员工账号（`sales` 等），`/api/guest/state` 仍返回访客订单、`/api/guest/sync` 仍按「客户」角色复核（拿 `confirmAppointment` 这类员工动作打过来是 403），不能借员工 Cookie 提权。
静态托管只允许仓库根目录内的文件（`path.normalize` 后必须仍在 `ROOT` 下，否则 403）。

### 订单摘要 `summary`（`engine.analyze()` 派生）

```text
code, step, amount, updatedAt
appointment: { code, status, date, slot, address, contact } | null
contract:    { code, status, amount, days, hasA, hasB } | null
onsiteConfirmed: boolean
onsite: { reportCode, issued, ownerSigned, inspectorSigned, agreed, ready, confirmed }   // v1.9
build: { code, pct, done, total, current, late, finishedAt, acceptedAt, purchaseAccepted, purchaseTotal } | null
cost:  { budget, totalCost, materialCost, laborCost, equipmentCost } | null
```

`appointment` 摘要 v1.8 起另带 `assignee` / `assigneeRole`（上门人员姓名与角色，未安排为空串）。
`onsite` 摘要 v1.9 起：`reportCode`（HC 单号，未出具为空串）、`issued`（是否已出具核查单）、`ownerSigned / inspectorSigned / agreed`（双方确认三项）、`ready`（已出具且三项齐全，可以「双方确认并更新报价」）、`confirmed`（已确认并更新报价）。

工作台 KPI 口径：`pendingAppointments` = 已提交预约且未确认且未现场确认；`pendingContracts` = 已现场确认且合同未生效；`inProgress` = 合同生效、有施工单、未验收；`accepted` = 已竣工验收；`lateNodes` = 各订单逾期节点数之和；`totalAmount` = 各订单下单金额之和。

## 同构引擎（`server/engine.js`）

后端不重写业务规则，而是用 `node:vm` 把前端同一套脚本装进沙箱：

```
assets/js/catalog.js → contract.js → roles.js → data.js → calc.js → store.js → actions.js
```

- 沙箱里 `window = sandbox`，`localStorage` 用内存对象模拟（`getItem / setItem / removeItem`），读写的是该订单 `storage_json` 里的 `state` 与 `undo` 两个键。
- `runAction(storageJson, role, action, args)`：boot 沙箱 → `B18.session.role = role` → 调 `B18.actions[action](...args)` → 返回 `{ ok, result, error, state, undo, storage }`。越权与业务校验都由前端同一段代码给出，`api.js` 再把 403 / 200 包装成 HTTP。
- `normalize(state)`：boot 沙箱 → 写入 state → 再 boot 让 `store.read()` 走 `normalize` → 返回清洗后的 state 与订单号（`/api/guest/sync` 用）。
- `analyze(storageJson)`：boot 沙箱 → `store.get()` + `calc.build.view(state)` + `calc.totals(state)` → 得 `{ state, undo, view, totals, summary }`。
- `can(role, action)`：先用 `knownAction` 确认 `action` 是 `actions.js` 真实导出的名字（`roles.can()` 对未列出的动作默认放行，供 `undo / resetDemo` 使用；接口层不能把拼错或伪造的动作名放进来），再查 `roles.can()`。
- **v1.10 热重载**：`SCRIPTS` 不再在 `require` 时一次性编译。`ensureFresh()` 在每次 `boot / roles / knownAction` 前用 `fs.statSync` 取 7 个脚本的 mtimeMs + size 拼成签名，和上次不同就重新 `new vm.Script(...)` 并清空 `rolesRef / actionNames`（没变直接返回；每请求 7 次 stat，微秒级）。`engine.version()` 返回已加载引擎的 `B18.version`，`engine.loadedAt()` 返回最近一次重编译的时间戳 —— `/api/health` 用这两个值。之前「页面从磁盘读是新的、引擎还是启动时的旧版」导致 `issueOnsiteReport` 永远 403（没有这个动作），现在改完前端脚本不用重启后端。
- 沙箱里 **没有** `window.B18.session.name` 之类的登录用户信息：`confirmAppointment()` 的 `confirmedBy` 会回落成「装修业务员」，`signContract('sales', { name })` 需要调用方（管理系统）把登录人姓名放进 `args`（`admin.js` 传 `{ name: S.user.name }`）。合同与预约的其余字段（时间、签字、金额）都由引擎写入。

## 角色 × 动作矩阵（`assets/js/roles.js` 的 `ACTIONS`）

| 动作 | 访客（客户角色） | 装修业务员 | 工程管家 | 管理员 |
|---|---|---|---|---|
| `selectScheme` `setPrimaryColor` `toggleCompareColor` `toggleFavorite` `selectStyle` `applyScope` `saveConsult` `markLearned` `generateEstimate` `switchTemplate` `restoreOfficialSample` `addLibraryItem` `updateItem` `updateCustomItem` `resetOfficialItem` `removeCustomItem` `placeOrder` `refreshOrder` `bookAppointment` `cancelAppointment` `toggleApptPrep` | ✓ | — | — | — |
| `confirmAppointment`（确定预约 + 安排 / 改派上门人员） | — | ✓ | — | ✓ |
| `createContract`（生成合同） | — | ✓ | — | — |
| `signContract`（`side='owner'` 仅客户且必须 `agree:true`；`side='sales'` 仅业务员或管理员代签） | ✓ | ✓ | — | ✓ |
| `setOnsiteSign`（v1.9：业主 / 委托人与已说明） | ✓ | — | ✓ | ✓ |
| `confirmOnsite` `issueOnsiteReport` `revokeOnsiteReport` `markOnsiteChecksOk` `setOnsiteInfo` `setOnsiteCheck` `addSiteMeasure` `removeSiteMeasure` `addSiteIssue` `setSiteIssueStatus` `removeSiteIssue` `orderPurchase` `receivePurchase` `acceptPurchase` `startNode` `finishNode` `toggleWorkItem` `addJournal` `reportNodeProgress` `setNodePlan` `addDailyReport` `removeDailyReport` `addMaterialUse` `removeMaterialUse` `setBuildRates` `acceptBuild` | — | — | ✓ | ✓ |
| v1.11 `confirmNodeAccept` `rejectNodeAccept` `confirmBuildAccept` `rejectBuildAccept`（客户验收 / 退回，**管理员也不能代做**） | ✓ | — | — | — |
| v1.11 `setNodeNote` `updateSiteMeasure` `updateSiteIssue` `updateDailyReport` `updateMaterialUse` `updateJournal`（节点备注 / 修改已录入事项） | — | — | ✓ | ✓ |
| v1.11 `updateContract` `revokeContract`（修改 / 撤回合同草稿，生效后冻结） | — | ✓ | — | ✓ |
| `undo` `resetDemo`（未列入 `ACTIONS`，所有角色可用） | ✓ | ✓ | ✓ | ✓ |

v1.8 调整：`confirmAppointment` 允许「装修业务员 或 管理员」（管理员因此可确定预约并安排 / 改派上门人员）。

v1.10 调整（取代 v1.7–v1.9 的「管理员只读」）：`roles.can(role, action)` 里，只要该动作的允许列表含 `sales` 或 `manager`，`admin` 一律放行（`staffAction(list)`）—— 管理员可代行装修业务员与工程管家的全部业务动作；客户专属动作（配色 / 范围 / 暂估 / 下单 / 预约 / `refreshOrder` / 合同甲方）仍只有 `customer`，管理员调 `/api/actions` 会得到 403。`signContract('sales')` 的内部校验也接受 `admin`（`side='owner'` 仍只接受 `customer`）。`/api/guest/actions` 不变：只按 `customer` 复核。流水按真实登录账号记 `actor / role`。

v1.9 调整：现场核查拆成三步，全部走同一个 `actions.js`（前端与后端同构）：

1. `issueOnsiteReport({ repairQty?, repairPrice?, note?, by? })`（仅工程管家）：要求当前模板的核查表每一行都有结论（官方 8 行 / 扩展 4 行）；官方模板读取修补面积 × 单价（省略时用 `officialEdits.repair` 或默认 3㎡ × 40 元，必须 >0）。生成 `state.onsiteReport` 快照（`code` HC-YYYYMMDD-NNNN、`issuedAt / issuedBy`、核查日期 / 天气 / 在场人员 / 可施工日期、`checks[]`、`measures[]`、`issues[]`、`repair {qty,price,amount}|null`、`quoteBefore / quoteAfter`、`note`、`confirmedAt / confirmedBy`），清空 `onsiteSign`；**不改报价、不生成施工单**。重复出具幂等。
2. `setOnsiteSign(patch)`（客户系统访客与工程管家）：必须先有 `onsiteReport`；访客只能写 `owner` 与 `agreed`（写 `inspector` 返回「现场核查人由工程管家填写」）；工程管家三项可写；写 `owner / inspector` 时记 `ownerAt / inspectorAt`；已确认后返回「现场核查已确认，双方签字已锁定」。
3. `confirmOnsite()`（仅工程管家，不再接收旧的可选参数）：未出具 → 「请先由工程管家出具核查内容，双方确认后再更新报价。」；缺业主 / 核查人 / 已说明 → 「双方确认未完成：…」；齐全后写 `officialEdits.repair`（官方）、`onsiteNote = report.note`、`onsiteConfirmed:true`、`onsiteReport.confirmedAt / confirmedBy`、补订单、生成施工单，事件「双方确认 · 更新报价：960 → 1,080 · 3㎡ × 40 元 = 120 元 · 施工单 SG-…」。已确认再次调用幂等。
4. `markOnsiteChecksOk()`（仅工程管家）：把「待记录」的核查项补成「正常」，已填的不动。`revokeOnsiteReport()`（仅工程管家，确认前）撤回核查单并清空双方签字。
5. 出具后、确认前：`setOnsiteInfo / setOnsiteCheck / addSiteMeasure / removeSiteMeasure / addSiteIssue / setSiteIssueStatus / removeSiteIssue` 返回「核查单已出具，需先撤回重出才能修改。」；确认后施工阶段的待整改「标记已整改」不受影响。

v1.10 调整（0 元订单不进合同）：

- `placeOrder()`：当前暂估合计 ≤ 0 直接拒绝（`暂估合计为 ¥0：请先在暂估单给项目填单价…`），不生成订单；
- `confirmOnsite()`：还没下单且合计 ¥0 时不自动补 0 元订单（返回同口径错误）；`createContract()`：下单金额 ¥0 时拒绝生成 0 元合同；
- 新动作 `refreshOrder()`（仅 customer，`/api/guest/actions` 可用、员工 403）：订单存在、无合同、`order.total ≤ 0` 且当前暂估 > 0 → 把 `order.total` 更新为当前暂估（单号与 `order.at` 不变，事件 `order_refreshed`）；`order.total > 0` 时幂等返回 `{ unchanged:true }`，不改官方样例「下单 960 冻结」的口径；
- `signContract('sales')` 接受 admin 代签；`admin.js` 工地详情 ① 卡在未出具前渲染现场核查录入区（`setOnsiteInfo / setOnsiteCheck / addSiteMeasure / removeSiteMeasure / addSiteIssue / setSiteIssueStatus / removeSiteIssue`），③ 节点加进度填报与节点计划，⑥ 施工记录（日报 / 材料消耗 / 单位 / 日志），页头「↺ 回退上一步」走 `undo`，全部仍是 `POST /api/actions`，没有新增接口。

v1.11 调整（客户验收 + 可修改 + 点选预设，全部仍在同一个 `actions.js` 同构引擎里）：

- **客户逐节点验收**：`confirmNodeAccept(nodeId, { name?, note? })`（仅 customer，`/api/guest/actions` 可调，`/api/actions` 管理员 / 员工 403）：节点须 `status === 'done'`；写 `acceptAt / acceptBy / acceptNote`（姓名缺省 → 预约联系人 → 现场签字业主 → 业主），清 `rejectNote`；重复确认幂等 `{ ok:true, already:true }`。`rejectNodeAccept(nodeId, { note })`：note 必填（≤120）；节点回到 `doing`、`doneAt=0`、`progress=80`、`doneItems=[]`、清 accept* 写 `rejectNote`；已提交的竣工验收申请自动失效（`acceptAppliedAt=0`）、`finishedAt=0`；`acceptedAt>0` 后不能单独退回节点。`calc.build.view`：节点 `todo` 时若上一节点已 done 但 `acceptAt=0`，`reasons` 加「等客户确认「X」验收」→ `ready=false` → `startNode` 被挡。
- **竣工验收两段**：`acceptBuild({ by, note })`（manager）改为「提交竣工验收申请」：要求 `finishedAt>0` 且 12 个节点 `acceptAt>0`（否则「还有 n 道工序等待客户验收：…」），写 `acceptAppliedAt / acceptBy / acceptNote`，清 `acceptRejectNote`，`acceptedAt` 保持 0；客户确认前可再次提交覆盖；`acceptedAt>0` 后返回「竣工验收已由客户确认，不能再修改申请。」。`confirmBuildAccept({ name?, note? })`（customer）：要求已提交且未确认 → 写 `acceptedAt / acceptedBy / acceptConfirmNote`。`rejectBuildAccept({ note })`（customer）：note 必填 → 清 `acceptAppliedAt / acceptBy / acceptNote`，写 `acceptRejectNote`。旧数据 `acceptedAt>0` 无 `acceptedBy` 时视图回落 `acceptBy`。
- **合同草稿可修改 / 撤回**：`updateContract(patch)`（sales / admin）：合同存在且 `status !== 'signed'`；可改 `partyA(≤30 非空) / partyB(≤60 非空) / address(≤160) / contentLabel(≤80 非空) / note(≤200) / amount(>0 且 ≤10000000，重算 amountUpper 与各期 payPlan.amount，不改 order.total) / days(1–365) / startDate / endDate(YYYY-MM-DD，结束 ≥ 开始；未给 days 且改了日期时 days=日期差+1) / payPlan(1–4 期 {name≤20, pct>0}，合计 100±0.01，重算各期金额) / terms(1–8 条 trim 非空 ≤200)`；非法入参 `{ok:false,error}` 不改状态；事件 `contract_updated`。`revokeContract()`（sales / admin）：仅草稿 → `contract=null`（含已签的甲方 / 乙方签字），事件 `contract_revoked`；已生效 → 「合同已生效，不能撤回。」。`createContract` 写入 `terms = B18.quote.contractTerms(pendingCount)`（5 条默认条款）与 `note 为空串`。
- **已录入事项修改**（manager / admin）：`updateSiteMeasure(id,{name?,qty?,unit?,note?})`、`updateSiteIssue(id,{title?,place?,level?,note?})`（核查单已出具未确认时同样返回锁定文案）、`updateDailyReport(id,{date?,weather?,trade?,workers?,equipment?,work?,issue?})`、`updateMaterialUse(id,{date?,qty?})`（累计排除本条自身、不能超采购量）、`updateJournal(index,text)`（0 起下标，非空 ≤200）、`setNodeNote(nodeId,note)`（≤200 可清空）。校验口径与对应 add 动作一致。
- **点选预设**：`catalog.js` 新增 `PRESETS`（18 组约 80 条演示文案，两端共用）与 `B18.catalog.PRESETS`；浏览器端新文件 `assets/js/pick.js`（`B18.pick.field / bind / close / presets`），只做 DOM 交互、不参与服务端引擎（`server/engine.js` 的 SCRIPTS 不变）。`index.html` 在 ui.js 之后、`admin.html` 在 catalog.js 之后引入。
- **白名单**：`store.cleanContract` 增 `terms`（≤8 条、每条 ≤200、空串丢弃）与 `note`（≤200）；`store.cleanBuild` 节点增 `note / acceptAt / acceptBy / acceptNote / rejectNote`，施工单增 `acceptAppliedAt / acceptedBy / acceptConfirmNote / acceptRejectNote`（`acceptBy / acceptNote` 复用为提交人 / 申请备注）。`state.version` 仍为 5。

`store.cleanOnsiteReport` 白名单清洗 `state.onsiteReport`（单号格式、已知核查项 id、状态枚举、长度截断、`repair.amount` 按 qty × price 重算）；`cleanOnsiteSign` 增 `ownerAt / inspectorAt`。`state.version` 仍为 5；旧数据 `onsiteConfirmed:true` 且无 `onsiteReport` 的按已完成处理（不补造核查单）。

`confirmAppointment(payload)`（`assets/js/actions.js`）：`payload = { name?, assignee?, assigneeRole? }`。未确认时写 `status:'confirmed' / confirmedAt / confirmedBy`（`name` 优先，否则会话姓名，否则回落「装修业务员」）；传入 `assignee` 时必须非空 ≤30 字且 `assigneeRole` 为 `manager` / `sales`，写入 `assignee / assigneeRole / assignedAt / assignedBy`（非法入参 `{ ok:false, error }` 且不改状态）；已确认后再次调用可改派，重复同一安排幂等；无参调用只确认、不改上门人员（旧数据「待安排」，可后补）。`state.appointment` 新增字段由 `store.cleanAppointment` 白名单清洗（非法角色清空、安排人截断 30 字）。

越权文案：`此操作需由「<need>」完成（当前角色：<label>）`（`roles.deny(action)`）；`need` 取该动作允许角色名用「 或 」连接。访客的「当前角色」仍是「客户」，所以 `POST /api/guest/actions {action:'confirmOnsite'}`（以及 `issueOnsiteReport` / `revokeOnsiteReport` / `markOnsiteChecksOk`）返回 403 `此操作需由「工程管家」完成（当前角色：客户）`；访客可调 `setOnsiteSign`（只能写 `owner` 与 `agreed`）。
`engine.deny` 对未知动作名返回 `没有这个动作：<action>`。

## 客户端双模式（`assets/js/api.js`）

1. **探测**：只有 `http(s)` 页面才 `GET /api/health`（1.5 秒超时）。失败 / `file://` → `B18.api.mode = 'local'`，直接开始渲染（零网络请求，`tests/e2e.mjs` 走这条）。
2. **联机访客模式**（`mode = 'server'`，v1.7）：
   - 没有登录卡：`GET /api/guest/state` 直接载入共用访客订单 → `B18.store.applyServer(state, undo)`，会话记为 `{ mode:'server', role:'customer', name:'访客', username:'guest' }`。载入失败显示带「重试」的错误卡（另有「员工去管理系统」链接）。
   - `wrapActions()` 给 `B18.actions` 的每个方法包一层：原方法返回 `ok !== false` 时 150ms 防抖 `POST /api/guest/sync { action, state, undo }`（`undo` 直接读 `localStorage['<STORAGE_KEY>.undo']` 原样上传，不带 `id`）。
   - 403 → toast 服务端文案 + `reloadState()`（重新 `GET /api/guest/state`）；网络错误 → toast。
   - 页头 `#role-bar` 在联机模式只显示「当前身份 访客 · 客户（共用）」，不提供切换；员工登录了管理系统也不会改变客户系统的访客身份。
3. **本地模式**（静态托管 / `file://`）：`#role-bar` 显示 3 个 `[data-role]` 按钮，点击 `B18.setRole(id)`（写 `<STORAGE_KEY>.role`，只改会话不写 state，触发重渲染）。

## 测试

```powershell
node tests/api.test.js       # 12 组 / 694 条断言：临时 SQLite + 随机端口 + fetch（含 /api/guest/*、/api/staff、预约派工、v1.6 旧库迁移、v1.10 0 元订单与管理员代行全流程）
node tests/admin.e2e.mjs     # 153 条检查：临时 SQLite + 本机 Chrome headless + CDP（预约详情 / 确认 + 安排 / 管理员改派 / 现场核查录入 / 施工记录 / 回退 / 客户系统联机访客模式）
node tests/calc.test.js      # 96 组 / 2329 条断言：预约派工 payload、角色矩阵、合同、施工项、12 道工序、v1.10 0 元订单与管理员代行等纯 Node 断言
node tests/e2e.mjs           # 569 条检查：file:// 本地模式的客户系统全链路（含局部改流程、底部对齐、预约合并、¥0 下单拒绝与 refreshOrder 按钮）
```

## 参考工程（前期在 GitHub 上检索到的同类项目，仅作对照）

- `DecorationEngineeringManagementSystem`：装修工程管理（预算报价 / 进度图文记录 / 装饰材料数量与金额）——v1.2 起就对照过它的交互结构。
- `shuanglong`、`construction_cos`、`zhuangxiu-system`：装修 / 施工管理类工程，只用于流程与字段命名的对照（预约 → 现场 → 合同 → 采购 → 工序 → 进度 → 验收）。
- `wangshifu-repair`：计价口径的公开参考（`REF_RANGES` 只读文字，不进合计）。

本仓库没有复制任何参考工程的代码：后端（4 张表、`/api/guest/*`、`/api/actions` 同构引擎、角色白名单、合同快照、12 道标准工序 + 55 个施工项）都是按本仓库前端的 `roles.js / catalog.js / actions.js` 自写的。

# 克苏鲁冲浪模拟器 · 生存榜与多人挑战接口

经典模式和只有一席的合作正式局由浏览器运行，结束时服务端使用预发凭证、种子和操作记录重放核对。两席及以上的合作局由服务端运行整局，结算后只接受发布意愿。服务器按实际存活的模拟帧数排名，每秒 60 帧。同船成绩按时长降序排列，时长相同时先提交者在前，精确到同一毫秒则按航次创建顺序排列。昵称可以重复。体验模式不上榜。

## 经典服务

Node.js 22.13 或更新版本可直接执行 `node server.mjs`。默认监听 `127.0.0.1:18743`，开发时同时提供 `dist/index.html`。执行 `node --test tests/records.mjs` 会在本机临时端口创建隔离服务，用真实模拟器完成回放、榜单、并发、时钟和重启验证。测试结束后清理临时数据库。

| 环境变量 | 用途 |
| --- | --- |
| `PORT` | 开发与反向代理的本机端口，默认 `18743` |
| `DB_PATH` | SQLite 文件路径，开发默认 `data/records.sqlite`。线上指定发布目录外的持久文件，服务账号需要其父目录的读写权限 |
| `PUBLIC_ORIGIN` | 公开站点的协议与域名，末尾不加斜杠。线上应指定 `https://sc.pangruitao.com` |
| `TRUST_PROXY` | 仅在 Nginx 覆盖 `X-Real-IP` 时设为 `1`，默认按直连地址限流 |

经典服务端只依赖 Node.js 内建模块。每次部署同时更新 `package.json`、`server.mjs`、`server/`、`src/{sim,catalog,galleon,encounters}.js` 和同版客户端。Nginx 以构建目录作为静态根，保持 `/api/` 原路径反向代理至本机端口，设置 `proxy_set_header Host $host` 和 `proxy_set_header X-Real-IP $remote_addr`，请求体上限至少 512 KiB。数据库、源码与运维文件留在静态根之外。

## 经典接口

请求与响应均为同源 JSON，POST 使用 `Content-Type: application/json`。船型标识依次为 `galleon`（三桅战船）、`yacht`（私人游艇）、`kayak`（独木筏）、`speed`（快艇）、`panel`（ROSE 版）、`surf`（冲浪板）、`swim`（自由泳）。两种模式共用同一组标识。

| 请求 | 参数 | 成功响应 |
| --- | --- | --- |
| `GET /api/health` | 无 | `{"ok":true}` |
| `GET /api/board?ship=galleon` | 查询参数 `ship` | `{ship,rows:[{name,ticks}]}`，最多十条 |
| `POST /api/start` | `{ship,rules}` | `{ticket,seed}` |
| `POST /api/finish` | `{ticket,name,ticks,inputs}` | `{ship,rank,name,ticks,rows}`，含该次排名和当前前十 |

1. 发起挑战时从页面的 `<meta name="sc-simulation">` 取出 `content` 作为 `rules`。服务器用四个共享模拟文件的摘要校验版本，旧页面收到 HTTP 409 后应刷新再开始。版本摘要公开，成绩仍须通过回放。开始挑战时使用服务器的种子执行 `createSim(ship,seed,0)`。将航次凭证留在当前页面内存，避免放入地址栏和日志。
2. 每次执行 `step(state,mask)` 前记录变化的 `[state.tick,mask]`，首项帧号必须为 0。掩码按 W、S、A、D、空格分别取 1、2、4、8、16 并按位合并。三桅战船还允许前桅、主桅、后桅操作 32、64、128，只在对应位由 0 变成 1 的帧切换。其余船只仅接受 0–31。暂停期间不推进帧。若第 145 帧前一直左转，此后松手，记录为 `[[0,4],[145,0]]`。
3. 首次 `state.dead` 时封存 `ticks=state.tick`，不追加沉船动画或后续操作。用户自愿提交 1 至 12 字昵称。首字用文字或数字，其余可含普通空格、点、间隔号、短横线与下划线。服务端执行 NFKC 规范化。
4. 服务器用签发时的船型和种子逐帧回放，只有死亡帧完全吻合且现实中已度过相应时间才入榜。丢失响应时用同一凭证和相同提交内容重试，可读取最新排名。更名或更改已登记的记录会返回 409。

未完成航次有效期为两小时，创建新航次时定期清除过期项。一次回放最多 108,000 帧和 32,768 次输入变化，输入帧号严格递增且小于最终帧数。开始请求最多 1 KiB，提交最多 512 KiB。核验工作在独立线程串行执行，最多同时接纳 8 份回放。每个地址每分钟补充 24 次开始、30 次提交和 240 次读榜额度。

失败响应统一为 `{"error":"中文说明"}`。400 表示参数有误，403 表示来源受限，410 表示凭证无效或已过期，422 表示时间或回放未通过，429 和 503 可参考 `Retry-After` 重试。回放能校验航行过程与时间，无法识别自动操舵程序或认证昵称归属。

## 经典持久化与线上验收

`runs` 每航次一行。数据库保存凭证哈希、船型、种子、时间与提交摘要，成功时增加昵称和成绩。服务自身不持久化明文凭证、原始按键或客户端地址。备份使用 SQLite 在线备份或停服后的一致性副本，避免遗漏 WAL 中的事务。

验收优先使用独立测试数据库。在正式榜测试时使用专属随机昵称，保留本次回执和 `SHA-256(ticket)` 的小写十六进制值。清理前仅查这一个凭证哈希，并核对船型、昵称、帧数都与回执一致。清理语句使用绑定参数，在事务中确认恰好影响一行才提交，随后再次查询对应哈希和公开分船榜。不要按昵称批量清理。

```sql
SELECT id, ship, name, ticks FROM runs WHERE token_hash = ?;
DELETE FROM runs WHERE id = ? AND token_hash = ? AND ship = ? AND name = ? AND ticks = ?;
```

## 合作服务 v1

开发时运行 `npm run build` 和 `npm start`，同一端口提供两套接口。部署时 `coop-server.mjs` 监听 127.0.0.1 的 `PORT`（默认 18744），只公开经同源反向代理的 `/coop/v1/`。依赖锁定的 ws、Node.js 内置 SQLite 和 worker_threads，用 `npm run stage` 准备好运行文件。线上 `COOP_DB` 指向独立库，`CLASSIC_DB` 只读。设置 `COOP_DRAIN` 后，指定路径存在时拒绝新匹配。两个服务都要配置 `PUBLIC_ORIGIN`，信任代理时须由代理改写真实地址。

### HTTP

下表路径均相对于 `/coop/v1/`。正文为 JSON。仅单人结算的 `finish` 正文在应用和反向代理均限 1 MiB。其余接口应用层限 2 KiB，代理入口限 4 KiB。版本 `version=1`，规则指纹取页面 `sc-cooperation` 元标签的 content。经典摘要不同。规则过期时重新取页面，不能用新摘要替旧客户端续玩。

| 方法与路径 | 输入与身份 | 成功结果 |
| --- | --- | --- |
| GET health | 无 | ok、rules、version、accepting。维护时 accepting 为 false |
| GET profile | 同浏览器 Cookie | profile 或 null |
| POST profile | 同源，displayName、avatarId、avatarSetVersion | 保存资料，返回规范化的 profile，设置 180 天有效的浏览器标识 |
| POST profile/forget | 同源，空对象 | 清除本浏览器的资料与标识，已发布的成绩保持不变 |
| POST join | 航次密钥，requestId、version、rules、ship、avatarId、avatarSetVersion、displayName | 一次性 ticket、epoch、expiresInMs、rules、version、resuming。接通 WebSocket 后分配资格 |
| POST resume | 原密钥，requestId、version、rules、epoch | 原席位的短效握手票。上个连接失效 |
| GET queue/me | 航次密钥 | 当前状态、批次和排队信息 |
| POST queue/cancel | 航次密钥，epoch、queueId、generation、requestId | 只取消指定排队资格，已入场需先重新确认状态 |
| POST leave | 航次密钥，epoch、requestId | 退出航行，不计该次成绩 |
| POST matches/{matchId}/finish | 持有航次密钥和 X-Voyage 的本机独航者，正文仅有 ticks 与 inputs | 重演成功后保存未发布的结果，返回本人记录和当局名次 |
| GET matches/{matchId}/result | X-Voyage，可附航次密钥看进行中的排名 | 本人结果和当局名单。pending 时等待持久化 |
| GET board?ship=surf&scope=all | 可附 matchId 和 X-Voyage 查询本人 | rows、me、scope 和 version。前十之外也可以查本人名次 |
| POST matches/{matchId}/publish | X-Voyage，requestId 和可选 scope | 仅发布已确认的本人结果。重复请求查回执 |

- 航次密钥由浏览器生成 32 个随机字节，用小写十六进制串放入 `Authorization: Bearer …`。结果凭证由服务端私发，放入 `X-Voyage`。密钥、票和结果凭证均不得出现在网址、公开包、日志或截图里。在线版只在当前标签页的 sessionStorage 暂存恢复信息，两小时后客户端忽略。离线版不访问这些接口。
- 浏览器按操作生成独立的 64 字符随机 requestId。通信中断先查状态，发布结果未知时沿用同一请求编号和 scope。成绩按场次与席位做唯一约束，客户端不能指定分数、死亡时间、身份或名次。
- 头像版本 1，编号 1 到 3 分别是狗、猫和熊猫。用户名沿用经典昵称限制，允许重名，名单用席位区分。按照当前试航的发船周期和空位自动分配。
- `scope=all` 合并经典与合作公开成绩，`scope=rules` 只查当前合作规则。单列经典用原 `/api/board`。榜单只在同一种载具内排序。结算可查未发布的预计名次，历史公开名单始终排除未发布结果。
- 失败响应含 code 和 message。身份无效或来源非法时中止，规则不兼容刷新页面，排队冲突先同步状态。限流及维护时延后重试。无法持久化时不显示发布成功。

资料表 sailors 使用随机浏览器标识的 SHA-256 散列查找。线上 Cookie 为 __Host-sea-sailor，Secure、HttpOnly、SameSite=Strict、Path=/。只用于记住头像和昵称，不代替账号认证。清除 Cookie、切换浏览器或过期后需要重新填写。

### 一人出航

- `localTrial` 是单席试航，仅维护心跳、匹配和倒计时，不上传操纵和海况。增减席位跨过两人门槛时，用新的阶段编号及基线切换试航。断线保留期内的选手仍占席。已开始的多人正式局不因减员切换模拟器。
- 正式开航基线若含 `localSolo`，收到后关闭房间连接。客户端每 12 秒及隐藏或离页时在当前标签页保存进度，恢复时分批重演。无须中途向服务器报告。两小时内提交结算，单次航程最多 216000 步、65536 次输入变化。
- `inputs` 形如 `[[0,1],[60,0]]`，首项从 0 步开始，按步严格递增，连续相同的按键掩码省略。三桅船掩码上限 255，其他上限 31。每项在该步推进前生效。空操作航程提交 `[[0,0]]`。申报步数必须不超过服务端实际经过时间对应的步数加一步，且恰好为首次死亡步。
- SQLite 把航次、凭证摘要、席位、船型、种子及版本绑定。独立工作线程重演完整单席世界，包括补给和命中。相同内容复用结果，不同内容冲突。若未收到结算响应，先读 `result`，仍在校验时稍后再查。仅在未受理时按原内容重试。发布仍需用户主动点击。此校验不保证识别自动驾驶。

### WebSocket

同源连接 `/coop/v1/live`。首帧发送 JSON `{type:"JoinReady",ticket}` 或根据 resuming 改为 `ResumeHello`。握手后只按本连接所属席位处理输入。新连接对齐快照后再发控制。Ping、RequestBaseline、SupplyPing 是小型 JSON 控制消息。帧类型 1 到 4 分别为输入、全员、近船和看台，使用小端序。

| 载荷 | 编码 |
| --- | --- |
| 驾驶输入 | 24 字节，依次为版本、类型、掩码、生命编号各 1 字节，阶段代、输入序号、本地步、已见服务器步、事件水位各 4 字节 |
| 公共帧头 | 32 字节，含类型、船数、自己席位、阶段代、服务器步、已执行输入序号、在航数。驾驶端有位置等校正信息，旁观端有名单和事件水位 |
| 其他船 | 每艘 32 字节，坐标至厘米，含速度、姿态、耐久、部件和船型专用状态。板类与自由泳复用帆船与动力字段编码划水、起身、短潜、同伴和侧倾 |
| 本船附加 | 96 字节，供本地校正。30 艘全员帧为 1056 字节（驾驶）或 992 字节（看台），不含传输开销 |

状态帧用 `src/coop-wire.js` 读写。初始、开航、重生、重连按当前阶段同步。关键事件和基线用有序 JSON，携带公共步和版本，旧帧、旧生命输入及旧阶段事件不得回填。网络异常时请求新基线，重连按最后确认后的 30 秒判定资格。具体规则、备份恢复和测试见[合作说明](docs/cooperation.md)。

### 深海夺珠 Beta

同源 WebSocket `/coop/v1/reef` 仅接受有已保存资料的浏览器。每个浏览器标识最多一席。首人最多等 15 秒，第二人加入后倒数 5 秒，最多 6 人。没有同伴时发送 practice 并关闭。匹配后用 start 指定座位、种子和名单。

开赛后客户端只发 0–31 的十进制文本输入掩码，W/S/A/D/空格占五位。服务器 60 Hz 计算移动、捡珠、碰撞、触须和入账，约 12 Hz 发送 frame，最后一帧 done=true。结算只告知当局成员，不写正式成绩。客户端本地连续绘制海面，按速度和时间修正位置。中途离开视为放弃，不保留重连资格。仅剩一人时服务器发送 local 和完整局面，客户端按原时间独自继续。监控计数 reefWaiting 与 reefMatches 分别反映等候人数和进行中的比赛数。

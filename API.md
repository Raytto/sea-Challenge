# 克苏鲁冲浪模拟器 · 生存榜与多人挑战接口

经典模式与多人挑战的独航阶段由浏览器运行，服务端在结算时重演操作。多人并航时，浏览器按相同的种子和指令重建物理，服务器排序、分配区域权限并分段复核。船只出局时先核验再记分，最后一船转入独航时接续已有进度。公开成绩需要玩家另行选择发布。服务器按实际存活的模拟帧数排名，每秒 60 帧。同船成绩按时长降序排列，时长相同时先提交者在前，精确到同一毫秒则按航次创建顺序排列。昵称可以重复。体验模式不上榜。

## 经典服务

Node.js 22.13 或更新版本可直接执行 `node server.mjs`。默认监听 `127.0.0.1:18743`，开发时同时提供 `dist/index.html`。执行 `node --test tests/records.mjs` 会在本机临时端口创建隔离服务，用真实模拟器完成回放、榜单、并发、时钟和重启验证。测试结束后清理临时数据库。

| 环境变量 | 用途 |
| --- | --- |
| `PORT` | 开发与反向代理的本机端口，默认 `18743` |
| `DB_PATH` | SQLite 文件路径，开发默认 `data/records.sqlite`。线上指定发布目录外的持久文件，服务账号需要其父目录的读写权限 |
| `PUBLIC_ORIGIN` | 公开站点的协议与域名，末尾不加斜杠。线上应指定 `https://sc.pangruitao.com` |
| `TRUST_PROXY` | 仅在 Nginx 覆盖 `X-Real-IP` 时设为 `1`，默认按直连地址限流 |

经典服务端只依赖 Node.js 内建模块。每次部署同时更新 `package.json`、`server.mjs`、`server/`、`src/{sim,tide,catalog,galleon,encounters}.js` 和同版客户端。Nginx 以构建目录作为静态根，保持 `/api/` 原路径反向代理至本机端口，设置 `proxy_set_header Host $host` 和 `proxy_set_header X-Real-IP $remote_addr`，请求体上限至少 512 KiB。数据库、源码与运维文件留在静态根之外。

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

- `localTrial` 为本机试航，独处时只维持匹配心跳。第二席加入后由 `Share` 一次性交接这段帧输入，`sea` 同步原种子、开赛时间和已确认的指令。准备阶段保留剩余倒计时，正式开赛时统一修复。开赛后锁定名单。
- 正式开航基线若含 `localSolo`，收到后关闭房间连接。客户端每 12 秒及隐藏或离页时在当前标签页保存进度，恢复时分批重演。无须中途向服务器报告。两小时内提交结算，单次航程最多 216000 步、65536 次输入变化。
- `inputs` 形如 `[[0,1],[60,0]]`，首项从 0 步开始，按步严格递增，连续相同的按键掩码省略。三桅船掩码上限 255，其他上限 31。每项在该步推进前生效。空操作航程提交 `[[0,0]]`。申报步数必须不超过服务端实际经过时间对应的步数加一步，且恰好为首次死亡步。
- 正式局减至一席后，工作线程先复核共有进度。`carry` 含原航次快照，浏览器从交接步继续。`ticks` 始终是绝对步数，`inputs` 的第一个 0 此时对应快照后第一次操舵。其他已结束席位收到 `Offshore` 并可查 `result`，本地航迹不再公开。
- SQLite 把航次、凭证摘要、席位、船型、种子及版本绑定。独立工作线程从起点或已核验的交接点重演单席世界，包括补给和命中。相同内容复用结果，不同内容冲突。若未收到结算响应，先读 `result`，仍在校验时稍后再查。仅在未受理时按原内容重试。发布仍需用户主动点击。此校验不保证识别自动驾驶。

### WebSocket

同源连接 `/coop/v1/live`。首帧发送 JSON `{type:"JoinReady",ticket}` 或根据 resuming 改为 `ResumeHello`。握手后只按本连接所属席位处理输入。新连接对齐快照后再发控制。Ping、RequestBaseline、SupplyPing 是小型 JSON 控制消息。以下为线上 V1.4 的小端序帧。HTTP 和驾驶输入协议版本仍为 1，共享海面算法与消息使用 `sea.version=2`。

| 载荷 | 编码与约束 |
| --- | --- |
| 驾驶输入 | 24 字节，含掩码、生命、阶段、序号及服务器进度，只能替自己的席位操舵 |
| 指令批次 0xA2 | 11 字节起，阶段 u16、批号与截至步 u32。每次按键变化多 7 字节，即相对步、席位、掩码、输入序号。成员变动、浮木标记或超范围值转有序 JSON |
| 网络质量 0xA3 | 基本 22 字节，含阶段、位置、速度、往返、丢包、上行估计、负载与同意状态。最多附 5 组邻接样本，每组 4 字节 |
| 位置与水面校对 0xA4 | 42 字节。阶段、授权代、路径代、席位、包序、模拟步、平面坐标、速度、水位、两轴水位差、耐久和航向。坐标与水位按厘米，超限时保留 JSON。客户端目的席为 0 时，服务器按已批准的邻居名单分发一次上传 |
| 控制 | `Sea` 中的 `plan`、`banks`、`attack`、`signal` 经同源有序连接送达。私有数字短包由对应连接补回场次 ID，过期阶段和路径不生效。旧的全员、近船和看台船况帧仅用于基线对照 |

`sea` 基线与 `Cut` 传递可重放的操作。连接切换会废弃旧的重建任务。缺批时请求新基线。中继样本只用于核对，不能直接改写物理。重连按最后确认后的 30 秒判定。详见[分区与核验](docs/sea-sync.md)。

### 深海夺珠 Beta

网页使用同源 WebSocket `/coop/v1/reef?sea=2`。只接受已保存资料的浏览器。每个浏览器标识最多一席。首人最多等 15 秒，第二人加入后倒数 5 秒，最多 6 人。没有同伴时发送 `practice` 并关闭。匹配后由 `start` 指定座位、种子、名单、同步版本与场次。旧路径供旧版页面使用，两版分开匹配。

W / S / A / D / 空格占五位，发送 0–31 的十进制文本。海况、攻击与链路管理复用主模式的 `Sea` 消息和短包。服务器只排序玩家输入和离开事件，约每 6 步下发 `cut`。端侧按同一时钟解算。72 秒终局时服务端独立重放，向每位在场玩家发同一份 `frame`。成绩不写入生存榜。离开算放弃，不保留重连席。仅余一人时发送 `carry` 和最后一批指令，关闭连接，在本机接续原分数、掉珠、攻击和计时。监控量 `reefWaiting` 与 `reefMatches` 分别表示等候人数和进行中的比赛数。

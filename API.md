# Sea Challenge 分船生存榜

每次挑战对应一次航行。服务器按实际存活的模拟帧数排名，每秒 60 帧。同船成绩按时长降序排列，时长相同时先提交者在前，精确到同一毫秒则按航次创建顺序排列。昵称可以重复。体验模式不上榜。

## 本地运行

Node.js 22.13 或更新版本可直接执行 `node server.mjs`。默认监听 `127.0.0.1:18743`，开发时同时提供 `dist/index.html`。执行 `node --test tests/records.mjs` 会在本机临时端口创建隔离服务，用真实模拟器完成回放、榜单、并发、时钟和重启验证。测试结束后清理临时数据库。

| 环境变量 | 用途 |
| --- | --- |
| `PORT` | 开发与反向代理的本机端口，默认 `18743` |
| `DB_PATH` | SQLite 文件路径，开发默认 `data/records.sqlite`。线上指定发布目录外的持久文件，服务账号需要其父目录的读写权限 |
| `PUBLIC_ORIGIN` | 公开站点的协议与域名，末尾不加斜杠。线上应指定 `https://sc.pangruitao.com` |
| `TRUST_PROXY` | 仅在 Nginx 覆盖 `X-Real-IP` 时设为 `1`，默认按直连地址限流 |

服务端只依赖 Node.js 内建模块。每次部署同时更新 `package.json`、`server.mjs`、`server/`、`src/{sim,catalog,galleon,encounters}.js` 和同版客户端。Nginx 以构建目录作为静态根，保持 `/api/` 原路径反向代理至本机端口，设置 `proxy_set_header Host $host` 和 `proxy_set_header X-Real-IP $remote_addr`，请求体上限至少 512 KiB。数据库、源码与运维文件留在静态根之外。

## 接口

请求与响应均为同源 JSON，POST 使用 `Content-Type: application/json`。船型标识依次为 `galleon`（三桅战船）、`yacht`（私人游艇）、`kayak`（独木筏）、`speed`（快艇）。

| 请求 | 参数 | 成功响应 |
| --- | --- | --- |
| `GET /api/health` | 无 | `{"ok":true}` |
| `GET /api/board?ship=galleon` | 查询参数 `ship` | `{ship,rows:[{name,ticks}]}`，最多十条 |
| `POST /api/start` | `{ship}` | `{ticket,seed}` |
| `POST /api/finish` | `{ticket,name,ticks,inputs}` | `{ship,rank,name,ticks,rows}`，含该次排名和当前前十 |

1. 开始挑战时使用服务器的种子执行 `createSim(ship,seed,0)`。将航次凭证留在当前页面内存，避免放入地址栏和日志。
2. 每次执行 `step(state,mask)` 前记录变化的 `[state.tick,mask]`，首项帧号必须为 0。掩码按 W、S、A、D、空格分别取 1、2、4、8、16 并按位合并。三桅战船还允许前桅、主桅、后桅操作 32、64、128，只在对应位由 0 变成 1 的帧切换。其余船只仅接受 0–31。暂停期间不推进帧。若第 145 帧前一直左转，此后松手，记录为 `[[0,4],[145,0]]`。
3. 首次 `state.dead` 时封存 `ticks=state.tick`，不追加沉船动画或后续操作。用户自愿提交 1 至 12 字昵称。首字用文字或数字，其余可含普通空格、点、间隔号、短横线与下划线。服务端执行 NFKC 规范化。
4. 服务器用签发时的船型和种子逐帧回放，只有死亡帧完全吻合且现实中已度过相应时间才入榜。丢失响应时用同一凭证和相同提交内容重试，可读取最新排名。更名或更改已登记的记录会返回 409。

未完成航次有效期为两小时，创建新航次时定期清除过期项。一次回放最多 108,000 帧和 32,768 次输入变化，输入帧号严格递增且小于最终帧数。开始请求最多 1 KiB，提交最多 512 KiB。核验工作在独立线程串行执行，最多同时接纳 8 份回放。每个地址每分钟补充 24 次开始、30 次提交和 240 次读榜额度。

失败响应统一为 `{"error":"中文说明"}`。400 表示参数有误，403 表示来源受限，410 表示凭证无效或已过期，422 表示时间或回放未通过，429 和 503 可参考 `Retry-After` 重试。回放能校验航行过程与时间，无法识别自动操舵程序或认证昵称归属。

## 持久化与线上验收

`runs` 每航次一行。数据库保存凭证哈希、船型、种子、时间与提交摘要，成功时增加昵称和成绩。服务自身不持久化明文凭证、原始按键或客户端地址。备份使用 SQLite 在线备份或停服后的一致性副本，避免遗漏 WAL 中的事务。

验收优先使用独立测试数据库。在正式榜测试时使用专属随机昵称，保留本次回执和 `SHA-256(ticket)` 的小写十六进制值。清理前仅查这一个凭证哈希，并核对船型、昵称、帧数都与回执一致。清理语句使用绑定参数，在事务中确认恰好影响一行才提交，随后再次查询对应哈希和公开分船榜。不要按昵称批量清理。

```sql
SELECT id, ship, name, ticks FROM runs WHERE token_hash = ?;
DELETE FROM runs WHERE id = ? AND token_hash = ? AND ship = ? AND name = ? AND ticks = ?;
```

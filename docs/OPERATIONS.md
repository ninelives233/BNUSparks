---
status: current
audience: operator
purpose: deployment backup and recovery source of truth
---

# 运维手册

> 只记录「无法从代码直接推导、但日常运维必需」的事实。本文件不含任何密钥与站点专属地址。

## 部署

- 日常发布：仅由维护者从已审查并合并的固定 commit/tag 运行受控 `deploy.sh`。脚本以归档方式传输应用文件，再执行迁移、缓存表创建、静态收集和 Django 检查。
- 部署参数：`source deploy.sh.template` 后按需导出 `BNUSPARKS_DEPLOY_HOST` / `BNUSPARKS_DEPLOY_ROOT` / `BNUSPARKS_KNOWN_HOSTS`
- 部署后验证：`bash scripts/deploy_verify.sh https://站点域名`
- 各校区使用相同代码 tag，但部署参数、域名、`.env`、数据库、上传目录和备份完全独立。
- 校内下载加速站（见 `docs/ACCELERATOR.md`）**仅适配北京校区内网节点，不具有跨校区普适性**；珠海等未独立部署校内加速节点的校区同步代码时，保持 `.env` 中 `BNUSPARKS_ACCELERATOR_*` 留空、Nginx CSP 保持 `connect-src 'self'` 且 `/api/internal/` 设为 `deny all;` 即可维持单机模式。
- 不从个人功能分支部署，也不把服务器真实配置回传仓库。
- 首次建站：空库 `python3 manage.py migrate` → `createcachetable django_cache` → `collectstatic` → Nginx 用 `deploy/nginx/bnusparks.conf.example` 模板 → gunicorn（Supervisor 以 `www-data` 守护）：
  `gunicorn bnusparks.wsgi:application --env DJANGO_SETTINGS_MODULE=bnusparks.settings_prod --bind 127.0.0.1:8000 --workers 2 --threads 4 --timeout 120`
- Ubuntu 26.04 注意事项：系统默认 `uutils coreutils` 的 `install` 不支持 `/dev/stdin` 作为源文件，远程写入 Nginx 配置应使用 `cat > ... && chmod 644 ...`。

## 生产配置（settings_prod.py）

仓库内为无密钥模板版，真实值全部来自环境变量 / 服务器 `.env`（解析要求 `KEY="值"` 双引号）：

- `SECRET_KEY`：必填（`bnusparks/settings.py` 强制校验）
- `DJANGO_ALLOWED_HOSTS`：必填，逗号分隔；缺省只允许 localhost

### 教务查询网络（已随教室查询废案停用）

教室查询功能已全域禁用，生产 `.env` 保持 `BNUSPARKS_CLASSROOM_TUNNEL_PORT="0"`，无需部署或维护校园网 SSH 反向隧道。

## 定时任务（服务器 `crontab -e`）

```cron
# 每日 03:00 数据库在线备份（python sqlite3 backup API，对运行中的库安全；先写 .part 再原子改名），保留 30 天
0 3 * * * /opt/bnusparks/venv/bin/python -c 'import sqlite3,os,datetime; f="/opt/bnusparks/backups/db_"+datetime.date.today().strftime("\%Y\%m\%d")+".sqlite3"; s=sqlite3.connect("/opt/bnusparks/data/db.sqlite3",timeout=30); d=sqlite3.connect(f+".part"); s.backup(d); d.close(); s.close(); os.replace(f+".part",f); os.chmod(f,0o600)' && find /opt/bnusparks/backups -name "db_*.sqlite3" -mtime +30 -delete

# 每日 04:00 清理部署回滚快照，仅保留最近 10 个
0 4 * * * cd /opt/bnusparks/.deploy-backups && ls -1t | tail -n +11 | xargs -r rm -rf --

# 每日 06:00 问答区「我要提问」点击日报（通知超管 + 问答区版主）
0 6 * * * /opt/bnusparks/venv/bin/python /opt/bnusparks/manage.py qa_daily_report --settings=bnusparks.settings_prod >> /opt/bnusparks/logs/qa_cron.log 2>&1

# 每日 06:10 硬删软删除超过 48h 的问答内容（兜底；漏配会导致只软删不真删）
10 6 * * * /opt/bnusparks/venv/bin/python /opt/bnusparks/manage.py qa_purge --settings=bnusparks.settings_prod >> /opt/bnusparks/logs/qa_cron.log 2>&1
```

## 日志与快照保留

- gunicorn 日志：`/etc/logrotate.d/bnusparks` 每日轮转（超 100M 提前触发），`copytruncate`，压缩保留 14 天。
- journald：`/etc/systemd/journald.conf` 设 `SystemMaxUse=200M`。
- 部署回滚快照：仅保留最近 10 个，由每日 04:00 cron 清理（见上）。

## 资料删除暂存区（trash）

软删除把物理文件移入 `data/trash/`，48h 内可恢复；超期由 `purge_trash` 兜底硬删：

```bash
python3 manage.py purge_trash --settings=bnusparks.settings_prod
```

各删除/恢复端点正常路径已顺带清理，本命令建议按日 cron 兜底。

## 用户交流群二维码

真码含真人头像且每周过期，不进仓库也不随部署包传输；图片和有效期放在服务器 `data/group-qr/`（`group-qr.png` + `expires.txt`），换码无需改代码或发布：

```bash
python3 manage.py set_group_qr /tmp/new-qr.png --expires 2026-12-19 --settings=bnusparks.settings_prod
```

- `--expires` 填微信码上的日期：`YYYY-MM-DD` 当天 0 点起隐藏，也可写 `"YYYY-MM-DD HH:MM"`。
- 过期、缺失或有效期无法解析时，首页轮播与关于页自动隐藏二维码并提示通过邮箱或 GitHub 索取；缓存键取自图片修改时间。
- 生产经现有 `/protected-preview/` 内部转发送图，Nginx 无需改动；确保 `data/group-qr/` 对 gunicorn 运行用户可读。


| 命令 | 用途 |
|---|---|
| `python3 manage.py aggregate_monitoring_events` | 聚合监控埋点（管理后台「运行事件」数据源，按需） |
| `python3 manage.py clean_ghost_materials` | 清理无物理文件的幽灵资料记录 |
| `python3 scripts/clean_stale_data.py` | 清理孤立数据（无主文件/记录） |
| `bash scripts/security-audit.sh` | 服务器只读安全审计（`BNUSPARKS_DEPLOY_HOST` 必填） |
| `python3 manage.py import_pyfa --list-colleges` | 从培养方案 JSON 导入课程（数据文件本地自备） |
| `python3 manage.py cleanup_invalid_courses` | 幂等清理无效课程节点 |

## 数据备份与恢复

- 备份：低峰期 `sqlite3 /opt/bnusparks/data/db.sqlite3 ".backup '/opt/bnusparks/backups/db.sqlite3'"`（在线安全）；`data/materials/` 用户上传文件随机器快照同步
- 恢复：停 gunicorn → 替换 db 文件 → `python3 manage.py migrate --settings=bnusparks.settings_prod` → 启动
- 恢复前确认代码版本、迁移状态和文件备份属于同一站点；不得把一个校区的数据恢复到另一个校区。
- 数据库已经执行的破坏性迁移不能仅靠回退代码撤销，必须使用经过验证的数据恢复方案。

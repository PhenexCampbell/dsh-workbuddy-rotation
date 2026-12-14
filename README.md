# dsh-workbuddy-rotation

> WorkBuddy 账号配额轮换：按请求次数切换账号，附带配置卡与切换日志。

- **版本**：1.0.2
- **类型**：DSH Web 插件（服务端 + 客户端设置卡）
- **镜像**：源码镜像（公开仓库，默认分支 `main`），不含 `node_modules`、备份文件与本机数据

## 功能

- 面板展示各号今日请求、服务时长、今日消耗（网关口径，本地 + API Key 同源）
- 质保列：只显示剩余天数，≤3 天橙字提醒，过保红字
- 支持 WorkBuddy / CodeArts / Loomy 账号用量展示
- WorkBuddy 默认 `enabled=false`（纯统计，不再按请求次数切号）；CodeArts 仍可轮换
- 配置卡：轮换开关、单账号上限、排序与优先级
- 切换日志：记录每次切换的时间、原因与前后账号
- 与网关的 Key / 模型配置互不干扰

## 安装

前置：已安装 DSH，并已接入 WorkBuddy 网关。

1. 把仓库放到本地目录，例如 `D:/plugins/dsh-workbuddy-rotation`
2. 挂到 profile：

   ```bash
   dsh plugin --profile desktop add link:D:/plugins/dsh-workbuddy-rotation
   ```

3. 重启 DSH（安装、更新、卸载后都要重启）。

若 `dsh plugin add` 不接受 `link:` 规格，改为在 `profiles/<profile>/package.json` 的 `dependencies` 里加一行
`"dsh-workbuddy-rotation": "link:D:/plugins/dsh-workbuddy-rotation"`，然后重启 DSH。

## 目录结构

| 路径 | 作用 |
|---|---|
| `package.json` | 插件清单（名称 / 版本 / 入口） |
| `cordis.patch.yml` | DSH（Cordis）插件声明 |
| `lib/index.js` | 服务端逻辑：轮换判定、账号选择、日志落盘 |
| `lib/client.js` | 设置面板 UI |
| `locale/zh.json`、`locale/en.json` | 中英文案 |

## 版本规则

每次内容更新：先升 `package.json` 的 `version`（patch +1），同步本 README 的版本行，再推送到仓库。

## 许可

本仓库未声明开源许可，默认保留所有权利，仅供自用/内部使用。
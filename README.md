# 闪念 Shimmer

闪念是一款本地优先的 Windows 桌面应用，用来记录便签、写笔记和管理录音。可以离线使用，也可以手动同步到坚果云。

## 安装

主分支当前对应 **0.1.37**。在 [0.1.37 的 Windows 构建页](https://github.com/zhulvglos/Shimmer/actions/runs/49193765086#artifacts) 下载 `shimmer-windows-msi`，解压后运行 Windows x64 的 `.msi`。下载 Actions 构建产物可能需要登录 GitHub。如果产物过期，在 [Windows build](../../actions/workflows/windows.yml) 中找主分支最近一次成功构建。

也可以在 [Releases](../../releases) 查看已发布的版本。已有版本可直接覆盖安装。安装包目前未签名，Windows 可能显示 SmartScreen 提示。请从本仓库下载，并核对来源后再运行。

## 功能

- **便签与笔记**支持待办、提醒、标签、收藏、搜索和回收站。笔记支持富文本和粘贴图片，双击缩略图可全屏查看。
- **桌面交互**支持窗口置顶、贴边条和浮贴。主窗口最大化时隐藏贴边条，还原后恢复。
- **录音**支持录制、回放、转写、摘要和实时字幕。在线识别可配置腾讯云极速版或豆包录音文件识别 2.0 标准版。腾讯云实时字幕单独开启，豆包标准版使用用户配置的私有 TOS 桶暂存音频。
- **AI 引擎**支持生成摘要、纪要和推荐标签。启用在线服务时，请求所需的内容会发送到已配置的服务商，可能产生用量或费用。当前版本的本地 Whisper 入口可记录模型位置，离线转写尚未接入。
- **新闻**页面当前使用示例内容，尚未接入实时新闻源。

## 数据与同步

首次启动时可选择自己的数据目录。便签、笔记等保存在 `shimmer.json`，录音默认保存在 `recordings/`，录音索引保存在 `recordings-index/`。录音目录可以在设置中调整。便签和笔记可导入、导出为 Markdown，也可以另行生成账户备份。

从头像菜单登录坚果云时，请使用坚果云邮箱和专用 WebDAV 应用密码。同一个闪念账号在两台电脑上使用相同的坚果云账号和同步空间，再点「立即同步」。账号同步包括便签、笔记、标签、待办、提醒时间、回收站状态和录音。音频、转写和摘要一起同步，单条音频上限为 96 MB。相同记录通常以较新的修改时间为准，时间相同而内容不同时保留冲突副本。同步会传播永久删除。

应用密码和服务密钥由 Windows 凭据管理器按本地账户保存，不随账号数据同步。请把应用数据目录和备份保存在仓库外，也不要把密钥写进便签或笔记后进行云同步。

## 本地开发

准备 Node.js 22、Rust stable、Python 3 及 [Tauri 的 Windows 开发依赖](https://v2.tauri.app/start/prerequisites/)。在仓库根目录运行：

```sh
npm ci
npm run icons
npm run tauri dev
```

`npm run dev` 只启动前端开发服务器。`npm run build` 执行 TypeScript 检查并构建前端。在 Windows 上可运行 `npm run tauri build` 打包 MSI，仓库也提供 Windows Actions 构建。

`src/` 是 React 和 TypeScript 前端，`src-tauri/` 是 Tauri 与 Rust 桌面实现，`scripts/` 包含构建和测试脚本。仓库里的连接测试音频使用合成语音，旧录音兼容测试使用合成音调。

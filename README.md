# 闪念 Shimmer

轻量本地便签、笔记与录音桌面应用。本地优先，可选同步。

> 当前状态：P0 工程骨架。应用壳（顶栏 + 便签 / 笔记 / 录音 / 新闻一级导航 +
> 设置）已就位，三页为占位内容；便签 / 笔记 / 录音的具体功能按
> 第一阶段拆解（P1–P11）陆续实现。

## 技术栈

- Tauri 2 + React 19 + TypeScript + Vite 7
- 富文本编辑器：Tiptap 3（`@tiptap/react` + `@tiptap/starter-kit`）
- 窗口：327×720，最小 326×480，圆角 14

## 数据存储：SQLite（tauri-plugin-sql v2）

- 数据库文件：`qingjian-v1.sqlite3`，放在应用数据目录（随数据目录走，换目录库跟着走）。
- 接入方式：Rust 侧注册官方插件 `tauri-plugin-sql` v2（带 `sqlite` 特性），
  前端用 `@tauri-apps/plugin-sql` v2 的 `Database.load("sqlite:qingjian-v1.sqlite3")`
  打开。没有自己写 SQLite 驱动，也没有走 HTTP 服务。
- `tauri.conf.json` 里 `plugins.sql.preload` 已预载该库，首次启动由插件自动建库；
  建表（便签 / 笔记 / 录音 / 标签 / 设置 / 已推记录）随 P0-2 / P1 落地。

## 本地运行

```bash
npm install
npm run icons    # 生成占位应用图标（正式 LOGO 定稿后替换；CI 里自动跑这一步）
npm run dev      # 前端热更新 + Tauri 桌面窗口（需本机装好 Rust 工具链）
npm run build    # 只构建前端（tsc + vite），不需要 Rust
```

只改前端、不想装 Rust 时，`npm run build` 通过即可；桌面联调与打包走 CI。

## 从 GitHub Actions 下载安装包（Windows）

1. 打开仓库的 **Actions** 页 → 最近一次 **Windows build**（绿灯）→
   底部的 **Artifacts** → 下载 `shimmer-windows-msi`。
2. 解压得到 `.msi`，双击一路“下一步”安装。

## 未签名说明（SmartScreen）

安装包目前**没有代码签名**（签名证书需她定夺后购买，不擅自买）。
首次安装时 Windows 可能会弹 SmartScreen 警告：

> “Windows 已保护你的电脑 / 阻止了无法识别的应用启动”

点 **“更多信息” → “仍要运行”** 即可继续安装。这是未签名安装包的正常提示，
不是病毒或安装包损坏。

## 目录结构

```text
src/                  前端：React 入口与应用壳
src/styles/themes.css 6 套主题变量（星暮紫蓝默认）+ 3 档字号
src-tauri/            Rust 侧：Tauri 2 配置、窗口与 SQLite 插件注册
.github/workflows/   Windows 构建 CI（Rust stable + Node 22 → MSI）
```

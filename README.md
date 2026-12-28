# 闪念 Shimmer

[English](README.en.md)

**贴在桌面边上的 Windows 便签。念头一闪，随手记下。**

展开贴边条，记一条待办，勾完就收起。便签和笔记默认保存在你选的文件夹里，无需登录就能开始用。

A local-first sticky notes app for Windows. Capture a thought in seconds and keep your notes in a folder you choose.

[下载 0.1.47 · Windows x64](https://github.com/zhulvglos/Shimmer/releases/download/v0.1.47/Shimmer-0.1.47-Windows-x64.msi) · [历史版本](https://github.com/zhulvglos/Shimmer/releases) · [反馈问题](https://github.com/zhulvglos/Shimmer/issues)

<a href="./docs/media/demo.gif"><img src="./docs/media/demo.gif" width="480" alt="闪念 Windows 演示：展开窗口、浏览功能、新建便签并勾选待办"></a>

## 它能做什么

- **便签** — 放随手记下的念头和待办。支持勾选、提醒、标签、搜索和回收站。
- **笔记** — 放想长期留着的内容。支持富文本、粘贴图片、标签和收藏，可以用搜索找回。
- **桌面交互** — 支持贴边条、浮贴、窗口置顶和 Windows 全局快捷键。切到其他应用时，也能用快捷键新建便签或打开搜索。
- **录音与 AI** — 支持录制、回放和在线转写。配置自己的服务后，还可使用实时字幕、摘要、纪要和推荐标签。
- **兴趣资讯** — 从 AI、模型、开源、财经、金融、政治和设计七类中，选出想看的领域。

<!-- 使用示例便签，展示 Windows 主窗口和贴边条。
![闪念的便签列表与桌面贴边条](./docs/media/screenshot-desktop.png)
-->

## 功能演示

### 实时字幕

按 `Ctrl + Alt + R` 开始录音，开启实时字幕后，讲话时文字会同步出现。按 `Ctrl + Alt + S` 停止录音。

<img src="./docs/media/live-captions.gif" width="640" alt="闪念实时字幕操作演示">

### 全局搜索

按 `Ctrl + Alt + F` 打开搜索。可搜索便签和笔记的标题、正文与标签，也可以输入部分关键词找匹配项。

<img src="./docs/media/global-search.gif" width="480" alt="闪念全局搜索操作演示">

### 删除与恢复

左滑便签移入回收站。在回收站展开便签即可恢复，也可以勾选后永久删除。

<img src="./docs/media/delete-and-restore.gif" width="480" alt="闪念删除与恢复操作演示">

### AI 推荐标签

在笔记里点击「AI 推荐标签」，把生成的建议添加到笔记。

<img src="./docs/media/ai-tags.gif" width="480" alt="闪念AI 推荐标签操作演示">

### 左侧快捷条与浮贴

把常用笔记固定到左侧快捷条，再以浮贴打开。浮贴可拖动，主窗口收起后也能继续使用。

<img src="./docs/media/sidebar-floating-note.gif" width="480" alt="闪念左侧快捷条与浮贴操作演示">

### 兴趣资讯

在「领域」中选择想看的类别。展开设计资讯，点击「查看原文」可打开 Dezeen 的 MVRDV 建筑报道。

<img src="./docs/media/interest-news.gif" width="640" alt="闪念兴趣资讯操作演示">

## 下载安装

- **系统** — 当前发布的是 Windows x64 安装包，建议使用 Windows 11 x64。Windows 10 暂未单独验证。
- **WebView2** — 闪念需要 Microsoft Edge WebView2 Runtime。电脑已有该组件时可直接安装。缺少时，安装包会尝试联网下载。若下载失败，可先安装 [微软官方 WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/#download-section)，再运行 MSI。

从上方下载 0.1.47 的 Windows x64 `.msi`，双击安装。已有用户可以先退出闪念，再覆盖安装。安装包目前未签名，Windows 可能显示 SmartScreen 提示，请先确认安装包来自本仓库。如果安装器询问是否下载约 3.1 GB 的 Whisper 模型，可先跳过。

## 首次使用

1. 从开始菜单打开「闪念」。在欢迎页点「数据存本地」→「新建数据文件夹」。
2. 选择便于备份的存放位置，也可以选其他盘。确认页面显示的「实际文件夹」，然后点「开始使用」。如果电脑已有闪念数据，在「数据存本地」下选「打开已有的数据文件夹」，指向原来的数据目录。
3. 在「便签」页点「＋」，输入标题和一条待办，内容会自动保存。需要时点方框标记完成。

本地便签和笔记可以离线使用，无需登录。换电脑时若要从坚果云取回已有数据，可在欢迎页选择「从坚果云同步」。

## 录音转写和 AI

- **在线转写** — 在「设置 → 转写引擎」配置自己的腾讯云极速版或豆包录音文件识别 2.0 标准版。实时字幕走腾讯云，需单独开启。豆包标准版使用你配置的私有对象存储暂存音频。
- **摘要、纪要和标签** — 在「设置 → AI 引擎」配置自己的大模型接口，例如火山方舟或腾讯云。这里的配置和语音转写分开。
- **本地 Whisper** — 当前可以下载模型并记录模型位置，离线转写尚未接入。安装时可跳过约 3.1 GB 的模型下载。

启用在线功能时，相关内容会发送到你配置的服务商，可能产生用量或费用，具体以服务商政策为准。

<!-- 使用示例音频，展示回放和转写结果。
![闪念录音的回放控件与转写结果](./docs/media/screenshot-recording.png)
-->

## 数据与同步

- **保存在本机** — 便签和笔记保存在所选目录的 `shimmer.json`，录音默认存放在 `recordings/`。便签和笔记可离线编辑、导入或导出 Markdown，也可生成账户备份。
- **两台电脑之间同步** — 在头像菜单用自己的坚果云邮箱和 WebDAV 应用密码登录。两台电脑使用同一坚果云账号和同步空间，手动点「立即同步」。同步范围包括便签、笔记、标签、提醒、回收站状态和录音。单条录音的同步上限为 96 MB。
- **手机网页同步（测试中）** — 连接闪念同步账号后，可以在手机网页查看和编辑便签、笔记的文字内容。修改先保存在当前设备，点击「同步」后再与另一端交换。手机网页端的图片显示为占位，录音暂未纳入手机同步。

坚果云 WebDAV 应用密码和在线服务密钥由 Windows 凭据管理器保存在本机，不随账户数据同步。

<p align="center">
  <img src="./docs/media/mobile-sync.gif" width="320" alt="闪念 iPhone 网页演示，切换便签、笔记和回收站，并展示笔记编辑入口与手动同步按钮">
</p>

## 作者的话

我不是程序员，建筑出身，后来转做 AI 产品。闪念是我用 AI 辅助、一点点给自己做出来的工具。我想要一个贴在桌面边上、想到什么随手记下、记完就收起来的小东西。后来慢慢加了笔记、录音转写和新闻，我还是每天用它做同一件事：把一闪而过的念头抓下来。

所以它叫「闪念」。英文名 Shimmer，是那一闪的光。Logo 是我自己画的，一个 N 形的莫比乌斯环里，藏着 S 的走势和「闪」字的钩。

如果它也适合你，欢迎试用。遇到问题或有想法，欢迎来提 [Issue](https://github.com/zhulvglos/Shimmer/issues)。觉得有用的话，给个 Star 就是对我最大的鼓励。

## 本地开发

准备 Node.js 22、Rust stable、Python 3，以及 [Tauri 的 Windows 开发依赖](https://v2.tauri.app/start/prerequisites/)。在仓库根目录运行：

```sh
npm ci
npm run icons
npm run tauri dev
```

`src/` 是 React 和 TypeScript 前端，`src-tauri/` 是 Tauri 和 Rust 桌面实现。

<!-- 授权方式确认并添加对应文件后，再展示许可证链接。 -->

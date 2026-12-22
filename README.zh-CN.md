<p align="center">
  <img src="public/open task manager.svg" width="72" alt="Open Task Manager 徽标" />
</p>

<h1 align="center">Open Task Manager</h1>

<p align="center">
  一款快速、开源的进程与性能监视器：沿用 Windows&nbsp;11 任务管理器的布局，
  用 <a href="https://tauri.app">Tauri</a> 和 Rust 重写（而非 Electron），支持 Linux、Windows
  和 macOS。既提供桌面应用，也提供终端界面 <code>otm</code>。
</p>

<p align="center">
  <a href="https://github.com/sabaoongfx/Open-Task-Manager/releases">
    <img src="https://img.shields.io/github/v/release/sabaoongfx/Open-Task-Manager?include_prereleases&label=Download&style=for-the-badge&color=E93233" alt="下载最新版本" />
  </a>
</p>

<p align="center">
  <a href="https://otm.sabaoon.dev/"><strong>otm.sabaoon.dev</strong></a>（官网与在线演示） ·
  <a href="#安装">安装</a> ·
  <a href="#终端界面-otm">终端界面</a> ·
  <a href="#开发">开发</a> ·
  <a href="README.md">English</a>
</p>

> 本文是 [README.md](README.md) 的简体中文翻译。应用界面已汉化：默认跟随系统语言（中文系统显示中文），也可以随时在「设置」页切换 简体中文 / English。

---

<p align="center">
  <img src="docs/screenshot-processes.png" width="80%" alt="进程标签页：分组、可搜索、可排序的进程列表" />
  <br />
  <img src="docs/screenshot-performance.png" width="80%" alt="性能标签页：实时 CPU / 内存 / 磁盘 / 网络图表" />
  <br />
  <img src="docs/screenshot-terminal.png" width="80%" alt="终端界面 otm 的进程标签页" />
</p>

## 它是什么

Open Task Manager 展示你的电脑此刻正在做什么：哪些进程在运行，每个进程占用了多少
CPU、内存和磁盘，以及系统整体 CPU、内存、磁盘和网络活动的实时滚动历史。

它有两种形态，共用同一套 Rust 后端，通过 [`sysinfo`](https://crates.io/crates/sysinfo)
crate 直接从操作系统读取进程与硬件数据：

- **桌面应用**：使用系统 WebView 的原生窗口（不打包 Chromium）。
- **`otm`**：把同样的八个标签页搬进终端界面，适合 SSH 会话、服务器，或者任何生活在
  终端里的人。

没有遥测，没有后台服务。

## 安装

在 Linux 上，每个安装包都会同时装上**两个**应用：桌面应用（应用菜单里的 **Open Task Manager**，
或命令 `open-task-manager`）和终端界面（`otm`）。

### Ubuntu、Debian、Linux Mint、Pop!_OS（apt）

Ubuntu 22.04+ 或 Debian 12+，x86_64。添加一次带签名的软件源：

```bash
sudo curl -fsSL -o /usr/share/keyrings/open-task-manager.asc \
  https://sabaoongfx.github.io/Open-Task-Manager/KEY.asc
sudo tee /etc/apt/sources.list.d/open-task-manager.sources > /dev/null <<'SOURCES'
Types: deb
URIs: https://sabaoongfx.github.io/Open-Task-Manager
Suites: stable
Components: main
Signed-By: /usr/share/keyrings/open-task-manager.asc
SOURCES
sudo apt update && sudo apt install open-task-manager
```

之后照常 `sudo apt upgrade` 就能收到更新。如果你在此格式之前添加过该软件源，请用
`sudo rm /etc/apt/sources.list.d/open-task-manager.list` 删除旧条目，避免 apt 重复列出同一个源。

### Arch Linux、Manjaro、EndeavourOS（pacman）

一个在 Arch 上原生构建的带签名软件源：

```bash
curl -fsSL https://sabaoongfx.github.io/Open-Task-Manager/KEY.asc | sudo pacman-key --add -
sudo pacman-key --lsign-key "Open Task Manager packages"
printf '\n[open-task-manager]\nServer = https://sabaoongfx.github.io/Open-Task-Manager/arch/$arch\n' \
  | sudo tee -a /etc/pacman.conf
sudo pacman -Syu open-task-manager
```

务必使用完整升级（`-Syu`），不要只用 `-Sy`：Arch 不支持部分升级，拿过期的软件包数据库去
安装可能把系统弄坏。之后照常 `sudo pacman -Syu` 即可更新。如果想自己构建（没有自动更新）：
克隆本仓库，`cd packaging/aur/open-task-manager`，然后 `makepkg -si`。
AUR 软件包已准备就绪，等 AUR 账号注册重新开放后就会发布。

### Fedora、openSUSE 及其他发行版

从[最新版本](https://github.com/sabaoongfx/Open-Task-Manager/releases/latest)下载：

以下链接永远指向最新版本（x86_64）：

- 适用于 Fedora 和 openSUSE 的 [`.rpm`](https://github.com/sabaoongfx/Open-Task-Manager/releases/latest/download/Open-Task-Manager-x86_64.rpm)，内含 `otm`：
  `sudo dnf install ./Open-Task-Manager-x86_64.rpm`
- [`.deb`](https://github.com/sabaoongfx/Open-Task-Manager/releases/latest/download/Open-Task-Manager-amd64.deb)，内含 `otm`（在 Debian/Ubuntu 上建议使用上面的
  apt 软件源，以获得自动更新）
- 适用于大多数其他发行版的 [`.AppImage`](https://github.com/sabaoongfx/Open-Task-Manager/releases/latest/download/Open-Task-Manager-x86_64.AppImage)（仅桌面
  应用）。无需安装，但并非完全自包含：它使用系统的图形库和 GTK 库，而且只有安装了
  FUSE 2 才能启动（Ubuntu 22.04+ 上是 `libfuse2` 包）。若没有，可在文件名后加上
  `--appimage-extract-and-run`：

  ```bash
  chmod +x Open-Task-Manager-x86_64.AppImage
  ./Open-Task-Manager-x86_64.AppImage
  ```

### Windows

下载[安装程序（`.exe`）](https://github.com/sabaoongfx/Open-Task-Manager/releases/latest/download/Open-Task-Manager-x64-setup.exe)或
[`.msi`](https://github.com/sabaoongfx/Open-Task-Manager/releases/latest/download/Open-Task-Manager-x64.msi)，两个链接都始终是最新版本。目前尚未
进行代码签名，SmartScreen 可能会弹窗警告：选择 *更多信息 → 仍要运行*。

### macOS

下载适用于 [Apple Silicon（M1 及更新）](https://github.com/sabaoongfx/Open-Task-Manager/releases/latest/download/Open-Task-Manager-aarch64.dmg) 或
[Intel](https://github.com/sabaoongfx/Open-Task-Manager/releases/latest/download/Open-Task-Manager-x64.dmg) 的 `.dmg`，打开后把应用拖进 Applications 即可。目前
尚未公证，首次打开时请右键点击应用并选择 *打开*。

### 只要 `otm`（仅终端）

适合服务器和精简安装环境，不带桌面应用，也不需要 WebView。每个压缩包只有一个 `otm`
可执行文件，始终是最新版本：
[Linux x86_64](https://github.com/sabaoongfx/Open-Task-Manager/releases/latest/download/otm-x86_64-unknown-linux-gnu.tar.gz) ·
[macOS Apple Silicon](https://github.com/sabaoongfx/Open-Task-Manager/releases/latest/download/otm-aarch64-apple-darwin.tar.gz) ·
[macOS Intel](https://github.com/sabaoongfx/Open-Task-Manager/releases/latest/download/otm-x86_64-apple-darwin.tar.gz) ·
[Windows](https://github.com/sabaoongfx/Open-Task-Manager/releases/latest/download/otm-x86_64-pc-windows-msvc.zip)

在 Linux 上，直接在终端里执行：

```bash
curl -fsSL https://github.com/sabaoongfx/Open-Task-Manager/releases/latest/download/otm-x86_64-unknown-linux-gnu.tar.gz | tar xz
sudo install otm-*/otm /usr/local/bin/
```

或者用 Rust 构建：

```bash
cargo install --locked --git https://github.com/sabaoongfx/Open-Task-Manager otm
```

## 功能

### 进程

- **按名称分组**：同一应用的多个实例（例如 `Google Chrome (5)`）会折叠成一行，
  CPU / 内存 / 磁盘为合计值；点击该行或箭头即可展开查看每个实例。
- **应用与后台进程**：与 Windows 任务管理器相同的分类方式，基于常见的服务/守护进程
  名称模式。
- **搜索、排序、选择**：按名称筛选列表，可按任意列排序（名称 / PID / CPU / 内存 / 磁盘），
  点击行即可选中。
- **右键结束任务**：每一行以及展开后的子行都有右键菜单。
- **效率模式**：切换紧凑行高，方便浏览长列表。
- **CPU / 磁盘热力着色**：越繁忙的进程高亮越明显，按当前可见的最繁忙进程相对缩放。

### 性能

- 四个磁贴（**CPU、内存、磁盘、网络**），各自带实时迷你曲线。
- 每个指标有一张更大的详细图表，保留 60 秒滚动历史，每 1.5 秒采样一次。
- 真实硬件信息：CPU 品牌 / 频率 / 核心数、每块磁盘的容量与类型、
  网络接口吞吐量。

### 详细信息与用户

- **详细信息**：扁平、可排序的进程列表，显示每个进程的真实状态和所属用户（通过
  `sysinfo` 获取）。右键可结束任务。
- **用户**：按所属账户分组的进程，显示每个用户的实时 CPU / 内存 / 磁盘合计；
  展开某个用户即可看到其各个进程。

### 启动应用与服务

- **启动应用**：解析自 `/etc/xdg/autostart` 和 `~/.config/autostart` 的真实自启动项，
  支持启用 / 禁用（只更新应用自身的视图，不会改动你真实的自启动配置）。
- **服务**（Linux）：来自系统管理器和用户管理器（`systemctl --user`）的真实 systemd
  单元，带范围、描述和状态。失败的单元排在最前并在标题栏计数，任何类型的单元都会统计
  （失败的 timer 或 mount 也算，不只是 service）。启动 / 停止目前仅作用于界面；见[路线图](#路线图)。

### 磁盘使用情况

类似 WinDirStat 的磁盘占用视图。打开该标签页会立即扫描你的主文件夹；也可以选择驱动器
或输入任意路径来扫描别处。

- **文件夹树**：最大的排在最前，显示大小、占父文件夹的百分比和文件数。
- **文件类型**：每种扩展名占用的空间和文件数；最大的八种会分配颜色。
- **矩形树图**：每个文件是一块按字节数决定大小、按类型着色的色块。悬停查看名称和大小，
  点击可在树中定位，选择某个扩展名可描边显示它的所有文件。
- 右键点击文件夹可以只扫描该文件夹、在文件管理器中打开它，或复制其路径。

大小是在磁盘上实际分配的字节数（即 `du` 报告的数值），硬链接只计一次；扫描与 `du -x`
一样停留在起始文件系统内，因此扫描 `/` 不会跑进 `/proc`、其他驱动器或网络挂载点。
全程只读：不会删除任何东西。

### 应用历史记录

每个应用真实的累计 CPU 时间，从应用启动时开始统计（不跨重启保存），并提供真正可用的
「删除使用历史记录」操作。

### 终端界面（`otm`）

在终端里提供同样的八个标签页，与桌面应用使用完全相同的数据采集：可展开的分组进程、
筛选、排序、带确认提示的结束任务、CPU / 内存 / 磁盘 / 网络的盲文点阵曲线，以及鼠标支持
（点击标签页、表头和行；滚轮滚动）。在程序内按 `?` 查看全部按键绑定；常用按键如下：

| 按键                   | 操作                                 |
| ---------------------- | ------------------------------------ |
| `Tab` / `1`–`8`        | 切换标签页                           |
| `↑↓` / `j k`           | 移动选中项                           |
| `→ ←` / `Enter`        | 展开 / 折叠分组                      |
| `/`                    | 按名称筛选                           |
| `s` / `S`              | 下一个排序列 / 反向排序              |
| `x` / `Delete`         | 结束任务（会先要求确认）             |
| `r`                    | 重置应用历史记录 / 重新加载启动应用与服务 / 重新扫描磁盘使用情况 |
| `o` / `Backspace`      | 磁盘使用情况：扫描选中的文件夹 / 上一级文件夹 |
| `q`                    | 退出                                 |

`otm --interval 1000` 可修改刷新间隔（毫秒，默认 1500，最小 250）。
磁盘使用情况标签页第一次打开时，扫描启动 `otm` 时所在的文件夹（类似 `ncdu`）。
`otm disk [PATH]` 不进入全屏界面，直接执行同样的扫描：打印总量、最大的项目以及最大的
文件类型后退出（路径无法扫描时状态码为 1），因此适合在脚本和纯 SSH 环境里使用。
启动应用和服务在 `otm` 中是只读的：目前没有启用/禁用或启动/停止。

## 路线图

- 让服务（启动/停止）和启动应用（启用/禁用）真正作用于系统，而不只是应用自身的视图。
- 跨重启保存应用历史记录。
- Windows 和 macOS 的已签名安装包。
- 发布到 AUR（软件包已就绪，等待 AUR 账号注册重新开放）。

## 技术栈

| 层次           | 选择                                              |
| -------------- | ------------------------------------------------- |
| 界面           | React 19 + TypeScript，纯 CSS（无框架）           |
| 构建工具       | Vite                                              |
| 桌面外壳       | [Tauri 2](https://tauri.app)                      |
| 终端界面       | [ratatui](https://ratatui.rs) + crossterm         |
| 系统数据       | Rust + [`sysinfo`](https://crates.io/crates/sysinfo) |
| 测试           | [Playwright](https://playwright.dev)、`cargo test` |
| Linux 软件包   | GitHub Pages 上带签名的 apt（`reprepro`）和 pacman（`repo-add`）软件源 |

前端也可以在普通浏览器里独立运行（`npm run dev`），使用生成的模拟快照
（见 `src/mockData.ts`），因此没有 Rust 工具链也能开发界面——只有当应用检测到自己确实
运行在原生外壳中时，才会调用真实的 Tauri 后端。

## 开发

### 前置要求

- [Node.js](https://nodejs.org/) 18+ 和 npm
- [Rust](https://www.rust-lang.org/tools/install)（stable 工具链）：原生应用和 `otm`
  需要；只做前端的话只需要 Node
- Tauri 的平台构建依赖——请参见
  [Tauri 前置要求指南](https://tauri.app/start/prerequisites/)

### 安装依赖

```bash
npm install
```

### 在浏览器中运行（模拟数据，无需 Rust）

```bash
npm run dev
```

在 `http://localhost:1420` 启动 Vite 开发服务器。进程数据是模拟的——适合快速调整布局和样式。

### 作为原生桌面应用运行（真实系统数据）

```bash
npm run tauri dev
```

编译 Rust 后端并打开使用真实 `sysinfo` 数据的原生窗口，前端和后端都支持热重载。

### 运行终端界面（`otm`）

```bash
cargo run -p otm            # 调试构建，真实系统数据
cargo install --path tui    # 或者把本地构建装进 PATH 作为 `otm`
```

只需要 Rust 工具链：不需要 Node，也不需要 WebView。

### 构建发布版二进制

```bash
npm run tauri build
```

安装包输出到 `target/release/bundle/`。Linux 的 `.deb` 和 `.rpm` 也会包含 `otm`
（`beforeBundleCommand` 会在打包前先构建它）。

### 运行测试套件

```bash
npx playwright test        # 前端：浏览器中基于模拟数据运行
cargo test --workspace     # Rust：otm-core，以及用真实数据渲染 otm
```

Playwright 测试套件（`tests/`）在浏览器中基于模拟数据后端驱动应用，覆盖标签页导航、
进程表（分组、搜索、排序、右键菜单、效率模式）和性能图表。Rust 测试覆盖后端，并通过
ratatui 的测试后端渲染 `otm` 的每个标签页。

### 发布流程

1. 更新 `package.json`、根目录 `Cargo.toml` 和 `src-tauri/tauri.conf.json` 里的版本号，
   并在 `packaging/linux/io.github.sabaoongfx.OpenTaskManager.appdata.xml` 中新增一条 `<release>` 记录。
2. 推送一个 `v*` 标签。`release.yaml` 会构建所有安装包和 `otm` 压缩包，生成一个草稿
   GitHub Release。每个文件还会以不带版本号的名字额外上传一份（例如
   `Open-Task-Manager-x64-setup.exe`），这样本 README 和官网上的 `releases/latest/download/…`
   链接永远是最新版本。
3. 发布该草稿。随后 `publish-linux.yaml` 会在 GitHub Pages 上重建带签名的 apt 和 pacman
   软件源，Linux 用户就能通过包管理器收到更新。

## 项目结构

```
src/                  React 前端
  App.tsx             应用主外壳：侧边栏、标签页、进程表、右键菜单
  App.css             全部样式（:root 中的设计变量，适配明暗主题）
  i18n.ts             界面字符串的中英文字典与语言切换
  Settings.tsx        设置页：切换界面语言
  Performance.tsx      性能标签页：磁贴、迷你曲线、大图表
  DiskUsage.tsx       磁盘使用情况标签页：文件夹树、扩展名列表、缓冲矩形树图
  mockData.ts         Tauri 之外使用的确定性模拟快照
  types.ts            快照/进程数据共用的 TypeScript 类型
  icons.tsx, appIcons.tsx   界面图标 + 各应用的品牌图标匹配

core/                 otm-core：全部系统数据采集（sysinfo、systemctl、
                      自启动项、磁盘使用扫描），桌面应用与 TUI 共用

src-tauri/            Tauri 外壳
  src/lib.rs          对 otm-core 的薄层 #[tauri::command] 包装
  tauri.conf.json     窗口大小、打包配置

tui/                  otm：终端界面（ratatui + crossterm）

tests/                Playwright 端到端测试

packaging/            Linux 打包：AUR PKGBUILD、apt 软件源配置、
                      pacman 软件源脚本、桌面入口
.github/workflows/    release.yaml（安装包 + otm），publish-linux.yaml（apt/pacman 软件源）

website/              otm.sabaoon.dev 上的静态站点，内嵌真实构建的应用和真实 otm 渲染截图
docs/                 README 截图
```

## 它是如何与操作系统通信的

前端每 1.5 秒轮询一个 Tauri 命令 `get_snapshot`；`otm` 则以相同间隔直接调用同一个
`otm-core` 函数（`Monitor::snapshot()`）。每次快照会：

1. 通过 `sysinfo` 刷新 CPU、内存、进程、磁盘和网络状态。
2. 根据与上次轮询的差值计算每个进程的磁盘 I/O 速率和系统整体的网络吞吐量。
3. 把所有内容序列化成一个 JSON 快照供前端直接渲染（`otm` 直接使用 Rust 结构体）。

结束任务会调用第二个命令 `kill_process`，传入一个 PID。

磁盘使用情况标签页每次扫描调用一次 `scan_disk`。`otm-core` 用 rayon 并行遍历文件夹，
然后把小于总量 1/10,000 的项目按文件夹折叠成一条「N 个较小项目」，这样即使扫描整个
驱动器也只返回几千个节点而不是几百万个。扫描进行期间，前端会轮询 `disk_scan_progress`
获取实时文件计数，并可通过 `cancel_disk_scan` 停止扫描。

在 Linux 上，进程名来自 `/proc/[pid]/comm`，它们总是小写且常用连字符（例如 `chromium`、
`task-manager`）。后端会把这些名字美化成首字母大写的形式（`Chromium`、`Task Manager`）
——但仅当原始名字中还没有大写字母时才这么做，因此本身已格式化好的名字
（`NetworkManager`、`Xorg`）会原样保留。

## 许可证

[MIT](LICENSE)
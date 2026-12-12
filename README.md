# OneFrame NAS Edition 🎨

一款简洁优雅的图片边框添加工具，为您的照片自动添加精美的底部边框，并智能显示相机 EXIF 信息。

本项目基于原始项目 [OneFrame](https://github.com/IceyVanci/OneFrame) 开发，现已作为**正式开发版本**持续演进：采用纯前端 Web 应用形态（零构建），可通过 Docker 容器化部署在 NAS 上，也支持 Cloudflare Pages 等静态托管，局域网内设备可通过浏览器访问。

本项目已经过渡至以线上部署为主要使用方式，欢迎访问 [iceyvanci.space](https://iceyvanci.space/) 进行使用；Releases 中的 Docker 镜像可能落后于实际版本。

如果你正在使用 **fnOS**，请访问 [AsukaIIV/OneFrame-nas](https://github.com/AsukaIIV/OneFrame-nas) 获取对应的移植版本文件与 `.fpk` 文件，从而使用原生应用的方式在 fnOS 上使用。

欢迎通过 [Issues](https://github.com/IceyVanci/OneFrame-nas/issues) 或其他方式投稿您的图片，作为本项目的预览样片展示；投稿图片将以 **CC BY-NC-SA 4.0** 协议收录于本项目，并随项目进行在线分发。

![Version](https://img.shields.io/badge/version-1.2.7--nas-blue.svg)
![Code License](https://img.shields.io/badge/code-MIT-green.svg)
![Assets License](https://img.shields.io/badge/assets-CC%20BY--NC--SA%204.0-lightgrey.svg)
![Docker](https://img.shields.io/badge/Docker-nginx:alpine-2496ED.svg)

---

## ✨ 功能特性

### 📷 智能 EXIF 读取

- 自动识别相机厂商并显示对应 Logo
- 提取并展示拍摄参数（光圈、快门、ISO、焦距）
- 自动读取拍摄时间和设备型号

### 🎨 边框样式

支持 20 种边框样式：

<details>
<summary>展开查看 Type A–T 样式清单</summary>

- **Type A**：白色下边框 - 可调节边框高度（5%-30%），完整编辑面板
- **Type B**：黑色下边框 - 正方形画布，图片居左，右侧显示参数和 Logo
- **Type C**：横向布局 - Logo 在左侧，参数在右侧，纵向图片自动缩放字体
- **Type D**：横向布局 - Logo 居中，左侧时间+机型，右侧参数+署名
- **Type E**：3:2 纵向 - 顶部 1:1 正方形图片，底部白色区域显示参数，支持拖动裁剪
- **Type F**：画中画 - 上方白色留白 + 中部照片展示区 + 底部文字信息区，字号动态缩放
- **Type G**：画中画 - 白色背景 + 居中 Logo + 日期|参数|机型 + 署名，支持纵向图片自适应
- **Type H**：全画幅叠加 - 照片 100% 填满画布，Logo 和文字叠加在照片底部，支持文字颜色选择
- **Type I**：极简叠加 - 照片 100% 填满画布，Logo 顶部居中，底部仅署名（默认 "OneFrame"），纵向图片字号增大 50%
- **Type J**：署名+三栏参数 - 照片 100% 填满画布，署名+参数行三栏布局（左机型/中参数/右时间），机型含厂商名
- **Type K**：左下角 Logo + 双行文字 - Logo 底部左下角，右侧署名+日期 / 机型+参数，字重区分
- **Type L**：高斯模糊背景 - 照片高斯模糊外框 + 清晰照片居中 + 白色文字
- **Type M**：模糊边框+顶部Logo - 四边模糊背景各5%，清晰照片居中90%，底部署名+参数行
- **Type N**：上下对称边框 - 顶部Logo居中+中部照片+底部参数+署名，混合字重（标签Medium/数值Normal）
- **Type O**：胶片参数+机身大字+底部水印 - 胶片品牌/型号下拉+手输，厂商+机型手动输入，黑色署名水印，纵向白边更窄
- **Type P**：参数布局 - 机型 Semibold + 品牌 Logo + 参数胶囊（快门/ISO/焦距/光圈），照片按原图比例完整显示无裁切
- **Type Q**：简洁布局 - 四边 2.5% 边框自动取图片主色，署名 "Foto by" 叠照片内右下角，署名颜色黑/白/主色可选
- **Type R**：胶片边缘打印 - Pentax 645N 风格黑色胶片底 + 画面窗口 + 右侧竖排橙色参数打印，画布锁定 645 单帧比例
- **Type S**：留白排版 - 白色画布 + 居中正方形照片（82%）+ 左上两行文字 + 右侧竖排日期与倒三角标记 + 右下参数，比例 1:1 / 1:1.35
- **Type T**：满幅无边框 - 照片铺满整张画布 + 左上两行文字 + 右侧竖排日期与倒三角标记 + 右下参数，文字带淡阴影，比例 1:1 / 1:1.35

</details>

### 📝 边框信息编辑

- Logo 显示开关
- 拍摄参数显示开关
- 拍摄时间显示开关
- 支持自定义署名
- 边框颜色和高度自定义
- 文字颜色选择（Type H/I/J）

### 🔒 EXIF 保留

- 导出时自动保留原图 EXIF 信息
- 支持 JPG 高质量输出

### 📁 广泛的相机支持

支持以下相机厂商的 Logo 和信息识别：
Apple、Canon、DJI、Fujifilm、Google、GoPro、Hasselblad、Leica、Lumix、Nikon、Nokia、Olympus、Oneplus、Pentax、Ricoh、Sigma、Sony、Vivo、Xiaomi 等

---

## 🛠 技术架构

| 模块 | 原始方案 | NAS 方案 | 说明 |
|------|----------|----------|------|
| **运行环境** | Electron 28.0 | Nginx + Docker | 纯前端 Web 应用 |
| **前端** | 原生 HTML/CSS/JS | 原生 HTML/CSS/JS | 零构建方案，无需 Node.js |
| **图片预览** | CSS 渲染 | CSS 渲染 | 实时预览边框效果 |
| **EXIF 读取** | exifreader | exifreader | 本地加载，无需 CDN |
| **EXIF 写入** | piexifjs | piexifjs | 保留原图 EXIF 数据 |
| **字体渲染** | opentype.js | opentype.js | 精确字体渲染 |
| **部署** | electron-builder | Docker Compose | 一行命令部署 |
| **文件选择** | Electron 对话框 | `<input type="file">` | 浏览器原生 File API |
| **文件保存** | Electron 对话框 | `<a download>` | 浏览器原生下载 |

---

## 🚀 部署

<details>
<summary>展开查看部署方式（Cloudflare Pages / Docker Compose / 预编译镜像）</summary>

### 环境要求

- **Cloudflare Pages 方式**：仅需 GitHub 账号（浏览器操作，免费）
- **Docker 方式**：Docker + Docker Compose

### 方式一：Cloudflare Pages（推荐 · 免费静态托管）

1. Fork 本仓库到你的 GitHub 账号
2. 登录 [dash.cloudflare.com](https://dash.cloudflare.com) → **Workers & Pages** → **Create** → **Pages** → **Connect to Git**
3. 选择 Fork 的仓库，配置构建设置：

   - **Build command**：留空
   - **Build output directory**：`src/renderer`
4. 点击 **Save and Deploy**
5. 部署完成后会分配 `*.pages.dev` 域名，可在 **Custom domains** 中修改子域名或绑定自定义域名

### 方式二：Docker Compose（NAS 部署）

```bash
# 克隆项目
git clone https://github.com/IceyVanci/OneFrame-nas.git
cd OneFrame-nas

# 构建并启动（后台运行）
docker compose up --build -d
```

### 方式三：使用预编译镜像（无需构建）

从 [GitHub Releases](https://github.com/IceyVanci/OneFrame-nas/releases) 下载预编译镜像文件，无需本地构建：

> 注意：Releases 中的 tar 为各版本发布时的构建产物，**可能落后于仓库最新代码**；需要最新功能请使用方式一/方式二从源码部署。

```bash
# 下载镜像文件（在 Release 页面下载 .tar 文件）
# 导入镜像
docker load -i oneframe-web-v1.2.6-nas.tar

# 运行容器
docker run -d -p 8888:80 --name oneframe-web --restart unless-stopped oneframe-nas-oneframe:latest
```

### 访问（Docker）

在局域网内任何设备的浏览器中访问：

```text
http://<NAS的IP地址>:8888
```

</details>

---

## 📖 使用说明

### 1. 选择边框样式

打开浏览器访问应用后，点击首页的样式卡片；20 种样式（Type A–T）会同时显示在首页图片墙中。

### 2. 选择图片

选择样式后，系统会弹出文件选择器，选择要处理的图片。

### 3. 调整设置

在右侧编辑面板中，您可以：

- 调整边框颜色和高度
- 选择是否显示相机 Logo
- 编辑或自动填充拍摄参数
- 添加自定义署名
- 设置拍摄时间
- 选择文字颜色（Type H）

### 4. 导出图片

点击"保存"或"导出"按钮，图片将自动下载到本地。

---

## ⚙️ 配置说明

### 端口配置

默认端口为 `8888`，可在 `docker-compose.yml` 中修改：

```yaml
ports:
  - "8888:80"  # 修改左侧数字即可
```

### 边框高度

边框高度默认设置为图片短边的 12%，可在 5%-30% 范围内调整。

### Logo 智能适配

- 浅色边框背景：使用原始 Logo
- 深色边框背景：深色 Logo 自动转换为白色

### 支持的 EXIF 字段

- Make: 相机厂商
- Model: 相机型号
- DateTimeOriginal: 拍摄时间
- FNumber: 光圈值
- ExposureTime: 快门速度
- ISOSpeedRatings: ISO 感光度
- FocalLength/FocalLengthIn35mmFilm: 焦距

---

## 📄 许可证

本项目采用**分层许可**：

| 内容 | 许可 | 说明 |
|------|------|------|
| 源代码（`src/**`，不含图片） | [MIT](./LICENSE) | 可自由使用、修改、商用、再分发，保留版权与许可声明即可 |
| 预览样片（`src/renderer/Sample/`、`Sample_backup/`、`Samplearchive/`） | [CC BY-NC-SA 4.0](./LICENSE-ASSETS.md) | **自项目创建起即适用**；署名 · 非商业性 · 相同方式共享，详见[素材许可说明](./LICENSE-ASSETS.md) |
| 第三方组件 | 各自许可 | 见 [THIRD-PARTY-NOTICES.md](./src/renderer/THIRD-PARTY-NOTICES.md) |
| 相机/胶片品牌标识（`logos/`） | 商标 | 仅指示性使用 |

**预览样片作者**：[IceyVanci](https://www.instagram.com/koswopond/) · [Mir](https://www.instagram.com/katyusha_3a15/) · 花花

> 上述作者已授权 IceyVanci 作为这些图片在本项目中使用时的权利代表。
>
> 预览样片自项目创建起即采用 **CC BY-NC-SA 4.0** 授权；早期 README 中笼统的「MIT 许可证」表述属于错误覆盖，仅指向源代码，不构成对预览样片的 MIT 授权。

---

## 📚 相关文档

<details>
<summary>展开查看文档索引（9 个链接）</summary>

- [docs/README.md](./docs/README.md) - **项目完整说明**（架构 / 20 样式 / 统一预览缩放机制 / 开发指南）
- [CHANGELOG.md](./CHANGELOG.md) - 全版本更新日志
- [docs/changelogs/](./docs/changelogs/) - 历史版本记录（v1.00–v1.21：Release 说明 + 详细变更）
- [docs/archive/](./docs/archive/) - 更早归档（迁移指南与历史报告等）
- [docs/release-v1.21-nas.md](./docs/changelogs/release-v1.21-nas.md) - v1.21 Release 说明（预览画布缩放统一）
- [docs/V1.21-NAS_CHANGES.md](./docs/changelogs/V1.21-NAS_CHANGES.md) - v1.21 详细变更（P1–P4 分阶段明细与验证数据）
- [docs/archive/migration-guide.md](./docs/archive/migration-guide.md) - Electron → Docker 移植指南
- [docs/AI_PROJECT_GUIDE.md](./docs/AI_PROJECT_GUIDE.md) - AI 项目认知指南（v1.21 现状）
- [docs/function_analysis.md](./docs/function_analysis.md) - 函数分析文档（v1.21 重构版）

</details>

---

## 🙏 致谢

- [OneFrame](https://github.com/IceyVanci/OneFrame) - 原始 Electron 桌面应用
- [exifreader](https://github.com/mattiasw/ExifReader) - EXIF 信息读取
- [piexifjs](https://github.com/hMatoba/piexifjs) - EXIF 信息写入
- [opentype.js](https://github.com/opentypejs/opentype.js) - 字体渲染
- [Copicseal](https://github.com/copicseal) - 可图匠，部分代码逻辑来自 Copicseal
- [Font Awesome](https://fontawesome.com/) - 图标库
- [MiSans](https://hyperos.mi.com/font) - 小米 MiSans 字体
- [Xiaomi MiMo](https://mimo.xiaomi.com/) - Xiaomi MiMo Orbit-百万亿 Token 创造者激励计划
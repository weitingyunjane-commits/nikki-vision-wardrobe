# macOS Vision OCR Wardrobe Exporter & Outfit Calculator

> **免责声明 / Disclaimer**
>
> - 本项目是一个基于 **macOS 原生 Apple Vision Framework（Swift）** 与 **Node.js** 的离线视频/图片 OCR 文字提取与本地配装计算研究项目，**不包含任何游戏自动化操作、模拟点击、挂机或内存/封包修改代码**。
> - 本项目完全免费开源（MIT License），**严禁用于任何商业用途或收费变现**。
> - 本仓库**不包含**任何第三方游戏素材或上游配装器数据文件；运行时需由使用者自行通过 `update_data.mjs` 从公开上游项目拉取。
> - **权利人通知**：若任何版权方或运营方认为本项目侵犯合法权益，请通过 GitHub Issue 或作者邮箱联系，本项目将在 **24 小时内无条件删除下架**。

---

## 项目简介

本项目利用 macOS 系统内置的 **Apple Vision 本地中文 OCR**（完全离线、**0 AI Token 费用**、无需安装 Python/OpenCV/ffmpeg），将手机衣柜滚动录屏（`.mov` / `.mp4`）或截图文件夹自动识别并转换为标准 `nikkiup2u3` 衣柜导出码，同时支持本地离线计算 17 个主题的配装清单，并提供纯剪贴板的「一键复制助手」方便手动查找。

### 核心特性
- **零第三方依赖**：仅使用 macOS 自带 `swiftc`（AVFoundation + Vision + CoreGraphics）与 Node.js；
- **2× 超清放大识别**：针对手机竖屏小字体在识别前自动 2 倍插值放大，显著降低形近字误识；
- **编号 + 名称双保险匹配**：传入 `--category` 时同时利用卡片官方 3~5 位编号与服饰名交叉校验；
- **100% 离线、0 Token**：不调用任何大语言模型 API，不上传任何用户图片或数据；
- **纯剪贴板复制助手**：`copy_helper.mjs` 仅操作本机剪贴板，每按一次回车自动复制下一件服饰名（含备选），不触碰任何游戏窗口。

---

## 快速开始（macOS）

### 1. 初始化（编译本地 OCR + 拉取公开数据）
确保已安装 [Node.js](https://nodejs.org/)（v18+）与 Xcode Command Line Tools（系统自带 `swiftc`），双击 **`setup.command`** 或在终端运行：

```bash
swiftc -O src/ocr_video.swift -o bin/ocr_video
node update_data.mjs
```

### 2. 从录屏或截图免费导出衣柜
将手机衣柜滚动录屏（`.mov` / `.mp4`）或截图文件夹传到 Mac，运行：

```bash
# 按分类逐个导入并自动合并（推荐，开启编号+名称双保险）
node extract_wardrobe.mjs ~/Desktop/发型.mov --category 发型 --merge
node extract_wardrobe.mjs ~/Desktop/连衣裙.mov --category 连衣裙 --merge

# 如果滑动较快，可调高每秒抽帧率（默认 1.5）
node extract_wardrobe.mjs ~/Desktop/饰品.mov --category 饰品 --fps 2.5 --merge
```

完成后会在 `output/my_wardrobe.txt` 生成标准衣柜导出码，可直接粘贴至在线配装器使用。

### 3. 本地离线计算配装清单
```bash
# 根据 output/my_wardrobe.txt 计算全部 17 个主题配装
node calc_arena.mjs

# 或预览全衣柜理论参考清单
node calc_arena.mjs --all
```

结果输出在 `output/arena_outfits.md` 与 `output/arena_outfits.json`。

### 4. 手动换装一键复制助手（可选）
```bash
node copy_helper.mjs
```
选择主题编号后，每按一次回车自动将下一件服饰名称复制到系统剪贴板（输入 `b1`/`b2`/`b3` 可复制备选），全程不执行任何模拟点击。

---

## 致谢与上游项目

- 衷心感谢开源配装器 **[nikkiup2u3](https://seal100x.github.io/nikkiup2u3/)** 的各位作者与长期维护大佬（`@黑的升华`、原版作者 `ivangift`、衣柜与设计图更新维护 `翡翠`、关卡信息维护 `兔子` 等）十余年来为社区做出的无私贡献！
- 本仓库**不直接分发**其衣柜与关卡数据文件，所有数据均由使用者通过 `update_data.mjs` 从原项目公开地址自行拉取，请严格遵守原项目许可协议。
- 开源协议：[MIT License](./LICENSE)

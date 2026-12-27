#!/bin/zsh
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then
  echo "请先安装 Node.js (https://nodejs.org/) 后再运行本脚本。"
  read -k 1 "?按任意键关闭..."
  exit 1
fi
mkdir -p bin data output config
echo "1/3 正在编译原生 macOS Apple Vision OCR 组件..."
swiftc -O src/ocr_video.swift -o bin/ocr_video || { echo "❌ 编译 ocr_video 失败"; read -k 1 "?按任意键关闭..."; exit 1; }
echo "2/3 正在编译原生 macOS 辅助拖动组件（仅用于可选自动翻页扫衣柜）..."
swiftc -O src/mac_input.swift -o bin/mac_input || { echo "❌ 编译 mac_input 失败"; read -k 1 "?按任意键关闭..."; exit 1; }
echo "3/3 正在从上游公开配装器拉取最新数据..."
node update_data.mjs || { echo "❌ 拉取数据失败"; read -k 1 "?按任意键关闭..."; exit 1; }
echo ""
echo "✅ 初始化全部完成！接下来可以直接双击 auto_scan.command 或 copy_helper.command 使用。"
read -k 1 "?按任意键关闭..."

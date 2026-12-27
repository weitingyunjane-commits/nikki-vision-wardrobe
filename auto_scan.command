#!/bin/zsh
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then
  echo "请先安装 Node.js (https://nodejs.org/) 后再运行。"
  read -k 1 "?按任意键关闭..."
  exit 1
fi
if [ ! -x ./bin/ocr_video ] || [ ! -x ./bin/mac_input ]; then
  echo "尚未初始化，请先双击 setup.command！"
  read -k 1 "?按任意键关闭..."
  exit 1
fi
node auto_scan_wardrobe.mjs
echo ""
read -k 1 "?按任意键关闭..."

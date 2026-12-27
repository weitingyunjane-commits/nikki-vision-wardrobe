#!/bin/zsh
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then
  echo "请先安装 Node.js (https://nodejs.org/) 后再运行。"
  read -k 1 "?按任意键关闭..."
  exit 1
fi
if [ ! -x ./bin/ocr_video ]; then
  echo "尚未初始化，请先双击 setup.command！"
  read -k 1 "?按任意键关闭..."
  exit 1
fi
node wardrobe_menu.mjs
echo ""
read -k 1 "?按任意键关闭..."

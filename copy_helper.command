#!/bin/zsh
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then
  echo "请先安装 Node.js (https://nodejs.org/) 后再运行。"
  read -k 1 "?按任意键关闭..."
  exit 1
fi
node copy_helper.mjs
echo ""
read -k 1 "?按任意键关闭..."

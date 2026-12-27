#!/usr/bin/env node
/**
 * 从公开配装器上游 (seal100x.github.io/nikkiup2u3) 拉取最新静态数据到本地 data/ 目录
 * 注：本仓库不包含上游数据文件，由使用者自行拉取并遵守原项目开源协议。
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, 'data');

const FILES = [
  ['wardrobe.js', 'https://seal100x.github.io/nikkiup2u3_data/wardrobe.js'],
  ['levels.js', 'https://seal100x.github.io/nikkiup2u3_data/levels.js'],
  ['flist.js', 'https://seal100x.github.io/nikkiup2u3_data/flist.js'],
  ['scoring.js', 'https://seal100x.github.io/nikkiup2u3/scoring.js'],
  ['model.js', 'https://seal100x.github.io/nikkiup2u3/model.js'],
  ['tool.js', 'https://seal100x.github.io/nikkiup2u3/tool.js'],
];

async function fetchWithRetry(url, retries = 3) {
  let lastErr;
  for (let i = 1; i <= retries; i++) {
    try {
      const resp = await fetch(url);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      return await resp.text();
    } catch (err) {
      lastErr = err;
      if (i < retries) await new Promise((r) => setTimeout(r, 1000 * i));
    }
  }
  throw lastErr;
}

async function main() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  for (const [name, url] of FILES) {
    process.stdout.write(`正在拉取 ${name} ... `);
    const text = await fetchWithRetry(url);
    fs.writeFileSync(path.join(DATA_DIR, name), text, 'utf8');
    console.log(`✔ (${Math.round(text.length / 1024)} KB)`);
  }
  console.log('\n✅ 最新公开数据拉取完成！');
}

main().catch((err) => {
  console.error('\n❌ 拉取失败:', err.message);
  process.exit(1);
});

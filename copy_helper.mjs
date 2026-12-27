#!/usr/bin/env node
/**
 * 100% 安全的手动换装剪贴板助手（不含任何模拟点击，仅操作本机剪贴板）
 * 选定一个主题后，每按一次回车自动把下一件服饰名称写入剪贴板，方便手动搜索穿戴。
 */

import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUTFITS_PATH = path.join(__dirname, 'output', 'arena_outfits.json');

function copyText(text) {
  if (process.platform === 'darwin') {
    execFileSync('pbcopy', [], { input: text, encoding: 'utf8' });
  } else if (process.platform === 'win32') {
    execFileSync('clip', [], { input: text, encoding: 'utf8' });
  }
}

async function main() {
  if (!fs.existsSync(OUTFITS_PATH)) {
    console.error('尚未生成 output/arena_outfits.json，请先运行: node calc_arena.mjs');
    process.exit(1);
  }
  const themes = JSON.parse(fs.readFileSync(OUTFITS_PATH, 'utf8')).themes || [];
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const ask = (q) => new Promise((r) => rl.question(q, r));

  while (true) {
    console.log('\n=== 一键复制配装助手（纯剪贴板，零自动化操作）===');
    themes.forEach((t, i) => {
      console.log(`  [${String(i + 1).padStart(2)}] ${t.theme.padEnd(10, '　')} (${t.itemCount} 件, 预计裸分 ${t.totalScore})`);
    });
    console.log('  [ q] 退出');

    const input = (await ask('\n请输入主题编号 (1-17) 或 q: ')).trim().toLowerCase();
    if (input === 'q') break;
    const idx = Number(input) - 1;
    if (idx < 0 || idx >= themes.length) {
      console.log('无效编号，请重试。');
      continue;
    }

    const theme = themes[idx];
    console.log(`\n📋 已选择【${theme.theme}】（共 ${theme.itemCount} 件）`);
    console.log('操作方式：每按一次【回车】自动复制下一件名称到剪贴板；输入 b1/b2/b3 可复制备选，输入 q 返回列表。\n');

    for (let i = 0; i < theme.items.length; i++) {
      const it = theme.items[i];
      copyText(it.name);
      const bk = (it.backups || []).map((b) => b.name).join(' / ');
      console.log(`✅ [${i + 1}/${theme.items.length}] 已复制：[${it.category}] ${it.name}${bk ? `  (备选: ${bk})` : ''}`);
      const cmd = (await ask('   回车=下一件 | b1/b2/b3=复制备选 | q=返回: ')).trim().toLowerCase();
      if (cmd === 'q') break;
      if (/^b[1-3]$/.test(cmd) && it.backups && it.backups[Number(cmd[1]) - 1]) {
        const bName = it.backups[Number(cmd[1]) - 1].name;
        copyText(bName);
        console.log(`   🔁 已复制备选「${bName}」`);
        await ask('   贴完后按回车继续...');
      }
    }
  }

  rl.close();
}

main();

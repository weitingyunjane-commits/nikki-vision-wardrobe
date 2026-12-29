#!/usr/bin/env node
/**
 * 100% 安全的手动换装剪贴板助手（不含任何模拟点击，仅操作本机剪贴板）
 *
 * 功能：
 *   - 选定竞技场主题后，每按一次回车自动把下一件服饰名称写入剪贴板
 *   - 缺少顶配时可按 b 顺延切换第二/三/四顶配，或输 b1~b5 跳到指定备选
 *   - 按 d 可将当前未拥有的服饰从本地衣柜剔除，自动顺延到下一备选并在返回后重算 17 主题
 */

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import readline from 'node:readline';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { APP_VERSION, printUpdateNoticeIfAvailable } from './check_update.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, 'data');
const OUTFITS_PATH = path.join(__dirname, 'output', 'arena_outfits.json');
const WARDROBE_PATH = path.join(__dirname, 'output', 'my_wardrobe.txt');
const CALC_SCRIPT = path.join(__dirname, 'calc_arena.mjs');

function copyText(text) {
  if (process.platform === 'darwin') {
    execFileSync('pbcopy', [], { input: text, encoding: 'utf8' });
  } else if (process.platform === 'win32') {
    execFileSync('clip', [], { input: text, encoding: 'utf8' });
  } else {
    try {
      execFileSync('wl-copy', [], { input: text, encoding: 'utf8' });
    } catch {
      execFileSync('xclip', ['-selection', 'clipboard'], { input: text, encoding: 'utf8' });
    }
  }
}

let _wardrobeCtx = null;
function removeFromLocalWardrobe(mainType, id) {
  if (!mainType || !id || !fs.existsSync(WARDROBE_PATH)) return false;
  try {
    const raw = fs.readFileSync(WARDROBE_PATH, 'utf8').trim();
    if (!raw) return false;
    if (!_wardrobeCtx) {
      const ctx = {
        console,
        $: { inArray: (v, a) => (Array.isArray(a) ? a.indexOf(v) : -1) },
        localStorage: {},
        document: { cookie: '' },
        alert: () => {},
      };
      vm.createContext(ctx);
      for (const f of ['tool.js', 'wardrobe.js', 'scoring.js', 'flist.js', 'model.js']) {
        vm.runInContext(fs.readFileSync(path.join(DATA_DIR, f), 'utf8'), ctx);
      }
      _wardrobeCtx = ctx;
    }
    const ctx = _wardrobeCtx;
    if (raw.includes('|')) ctx.loadNew(raw);
    else ctx.load(raw);

    let removed = false;
    for (const c of ctx.clothes) {
      if (c.type.mainType === mainType && String(c.id) === String(id)) {
        if (c.own) {
          c.own = false;
          removed = true;
        }
      }
    }
    if (removed) {
      const mine = ctx.MyClothes();
      mine.filter(ctx.clothes);
      fs.writeFileSync(WARDROBE_PATH, mine.serialize(), 'utf8');
    }
    return removed;
  } catch {
    return false;
  }
}

function loadThemes() {
  if (!fs.existsSync(OUTFITS_PATH)) {
    console.error('尚未生成 output/arena_outfits.json，请先运行: node calc_arena.mjs');
    process.exit(1);
  }
  return JSON.parse(fs.readFileSync(OUTFITS_PATH, 'utf8')).themes || [];
}

function recalcIfNeeded(removedList) {
  if (removedList.length === 0) return;
  console.log(`\n🧹 本次共剔除 ${removedList.length} 件未拥有服饰（${removedList.join('、')}），正在自动重算 17 主题配装...`);
  try {
    execFileSync('node', [CALC_SCRIPT], { stdio: 'inherit' });
  } catch {
    console.log('⚠️ 自动重算失败，稍后可手动运行: node calc_arena.mjs');
  }
}

async function main() {
  let themes = loadThemes();
  await printUpdateNoticeIfAvailable();
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const ask = (q) => new Promise((r) => rl.question(q, r));

  while (true) {
    console.log(`\n=== 一键复制配装助手 v${APP_VERSION}（纯剪贴板，零自动化操作）===`);
    themes.forEach((t, i) => {
      console.log(`  [${String(i + 1).padStart(2)}] ${t.theme.padEnd(10, '　')} (${t.itemCount} 件, 预计裸分 ${t.totalScore})`);
    });
    console.log('  [ q] 退出');

    const input = (await ask('\n请输入主题编号 (1-17) 或 q: ')).trim().toLowerCase();
    if (input === 'q') break;
    const idx = Number(input) - 1;
    if (!Number.isInteger(idx) || idx < 0 || idx >= themes.length) {
      console.log('无效编号，请重试。');
      continue;
    }

    const theme = themes[idx];
    const removedList = [];
    console.log(`\n📋 已选择【${theme.theme}】（共 ${theme.itemCount} 件，预计裸分 ${theme.totalScore}）`);
    if (theme.alternatives && theme.alternatives.length > 0) {
      for (const alt of theme.alternatives) {
        const desc = alt.items.map((x) => `${x.category}「${x.name}」(${x.effectiveScore})`).join(' + ');
        console.log(`   💡 互斥兜底：若缺少顶配 ${alt.replaces}，可改穿 ${desc} (合计 ${alt.totalScore})`);
      }
    }
    console.log('操作说明：回车=下一件 | b=顺延下一备选 | b1~b5=选指定备选 | d=标记未拥有并换下一备选 | r=重复制 | p=上一件 | q=返回\n');

    let i = 0;
    while (i < theme.items.length) {
      const it = theme.items[i];
      const candidates = [
        { name: it.name, id: it.id, score: it.effectiveScore ?? it.score, isPrimary: true },
        ...(it.backups || []).map((b) => ({ name: b.name, id: b.id, score: b.effectiveScore ?? b.score, isPrimary: false })),
      ];
      let candIdx = 0;
      let move = 'next';

      while (true) {
        const cur = candidates[candIdx];
        copyText(cur.name);
        const rankLabel = candIdx === 0 ? '顶配' : `第 ${candIdx + 1} 顶配`;
        const restBackups = candidates
          .slice(1)
          .map((b, bi) => `b${bi + 1}:${b.name}(${b.score})`)
          .join(' / ');
        console.log(
          `✅ [${i + 1}/${theme.items.length}] 已复制 (${rankLabel})：[${it.category}] ${cur.name} (${cur.score})${
            restBackups ? `\n      备选: ${restBackups}` : ''
          }`
        );

        const cmd = (await ask('   回车=下一件 | b/b1~b5=换备选 | d=未拥有剔除并换备选 | p=上一件 | r=重复制 | q=返回: '))
          .trim()
          .toLowerCase();

        if (cmd === '') {
          move = 'next';
          break;
        }
        if (cmd === 'q') {
          move = 'quit';
          break;
        }
        if (cmd === 'p') {
          move = 'prev';
          break;
        }
        if (cmd === 'r') {
          console.log(`   🔁 已重新复制「${cur.name}」`);
          continue;
        }
        if (cmd === 'b') {
          if (candIdx + 1 < candidates.length) {
            candIdx++;
            continue;
          }
          console.log('   ⚠️ 该部位已无更多备选，按回车跳过或输入 p 返回。');
          continue;
        }
        if (/^b[1-9]$/.test(cmd)) {
          const targetIdx = Number(cmd.slice(1));
          if (targetIdx < candidates.length) {
            candIdx = targetIdx;
            continue;
          }
          console.log(`   ⚠️ 没有 ${cmd}（当前共有 ${candidates.length - 1} 个备选）。`);
          continue;
        }
        if (cmd === 'd') {
          const ok = removeFromLocalWardrobe(it.mainType, cur.id);
          if (ok) {
            removedList.push(`${it.category}:${cur.name}`);
            console.log(`   🧹 已从本地衣柜剔除「${cur.name}」`);
          } else {
            console.log(`   ℹ️ 「${cur.name}」未在本地衣柜中找到或已剔除。`);
          }
          if (candIdx + 1 < candidates.length) {
            candIdx++;
            console.log(`   ↪️ 自动顺延到第 ${candIdx + 1} 顶配...`);
            continue;
          }
          console.log('   ⚠️ 该部位已无更多备选，自动跳到下一件。');
          move = 'next';
          break;
        }

        console.log('   ⚠️ 未识别指令，请按回车或输入 b / b1~b5 / d / p / r / q。');
      }

      if (move === 'quit') break;
      if (move === 'prev') {
        i = Math.max(0, i - 1);
      } else {
        i++;
      }
    }

    if (removedList.length > 0) {
      recalcIfNeeded(removedList);
      themes = loadThemes();
    }
  }

  rl.close();
}

main();

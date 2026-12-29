#!/usr/bin/env node
/**
 * 统一交互入口：
 *   - [2] 录屏/截图离线导入（推荐 ⭐ 纯只读、零权限）
 *   - [1] iPhone 镜像自动翻页（不推荐，含安全警告）
 *   - [3] 根据现有衣柜重新计算 17 主题配装（含第二/三顶配）
 *   - [4] 拉取最新上游衣柜与关卡数据并重算
 */

import path from 'node:path';
import readline from 'node:readline';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { APP_VERSION, printUpdateNoticeIfAvailable } from './check_update.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const EXTRACT_SCRIPT = path.join(__dirname, 'extract_wardrobe.mjs');
const AUTO_SCAN_SCRIPT = path.join(__dirname, 'auto_scan_wardrobe.mjs');
const CALC_SCRIPT = path.join(__dirname, 'calc_arena.mjs');
const UPDATE_SCRIPT = path.join(__dirname, 'update_data.mjs');

function unescapeDragPath(raw) {
  let s = raw.trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1);
  }
  // 处理 macOS Finder 拖入终端时对空格、括号、方括号、$、# 等字符的反斜杠转义
  return s.replace(/\\(.)/g, '$1');
}

async function runVideoImportFlow(ask) {
  const cats = ['发型', '连衣裙', '外套', '上装', '下装', '袜子', '鞋子', '饰品', '妆容', '萤光之灵'];
  console.log('\n=== 录屏 / 截图离线导入（纯只读、零权限、0 Token）===');
  console.log('💡 提示：直接把手机录屏 (.mov / .mp4) 或截图文件夹【拖进本终端窗口】再按回车即可！\n');

  let importedAny = false;
  while (true) {
    const rawPath = (await ask('👉 请拖入视频或截图文件夹路径（直接回车或输入 q 结束并算配装）: ')).trim();
    if (!rawPath || rawPath.toLowerCase() === 'q') break;
    const filePath = unescapeDragPath(rawPath);

    console.log('分类编号：1=发型  2=连衣裙  3=外套  4=上装  5=下装  6=袜子  7=鞋子  8=饰品  9=妆容  10=萤光之灵');
    const catIn = (await ask('请输入该视频对应的分类编号 (1~10，直接回车=不限分类/多分类合集): ')).trim();
    const args = [EXTRACT_SCRIPT, filePath, '--merge'];
    if (/^\d+$/.test(catIn)) {
      const idx = Number(catIn) - 1;
      if (idx >= 0 && idx < cats.length) {
        args.push('--category', cats[idx]);
      }
    }

    try {
      execFileSync('node', args, { stdio: 'inherit' });
      importedAny = true;
    } catch {
      console.log('⚠️ 本次导入未成功，请检查路径后重试。');
    }
    console.log('');
  }

  if (importedAny) {
    console.log('\n正在根据你的衣柜自动计算全部 17 个搭配竞技场配装...\n');
    execFileSync('node', [CALC_SCRIPT], { stdio: 'inherit' });
  }
}

async function main() {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const ask = (q) => new Promise((r) => rl.question(q, r));

  console.log('\n========================================================');
  console.log(`  奇迹暖暖 · 衣柜导出与配装工具 v${APP_VERSION}（本地 Vision OCR）`);
  console.log('========================================================');
  await printUpdateNoticeIfAvailable();
  console.log('  [1] iPhone 镜像自动翻页扫衣柜');
  console.log('      ⚠️  不建议开启：需要授予系统「辅助功能 + 录屏」高权限，');
  console.log('          且涉及模拟拖动操作，存在一定安全性与用户协议风险！');
  console.log('');
  console.log('  [2] 录屏 / 截图离线导入（强烈推荐 ⭐ 零权限、纯只读、最安全！）');
  console.log('      把手机录屏拖进窗口即可离线识字，完全不接触游戏进程。');
  console.log('  [3] 根据现有衣柜重新计算 17 主题配装（含第二/三顶配与互斥兜底）');
  console.log('  [4] 拉取上游最新衣柜与关卡数据并重算');
  console.log('  [q] 退出');
  console.log('--------------------------------------------------------\n');

  const choice = (await ask('请选择模式 (默认 2，输入 1 / 2 / 3 / 4 / q): ')).trim().toLowerCase() || '2';

  if (choice === 'q') {
    rl.close();
    return;
  }

  if (choice === '1') {
    console.log('\n⚠️  安全提醒：自动镜像翻页模式会控制鼠标拖动，存在一定安全与协议风险，');
    console.log('   建议优先使用 [2] 录屏离线导入模式。运行中可随时按住【Esc】或晃动鼠标急停。');
    const confirm = (await ask('确认仍要开启「iPhone 镜像自动翻页」？请输入 y 回车继续，其他键取消: ')).trim().toLowerCase();
    rl.close();
    if (confirm !== 'y') {
      console.log('已取消开启自动镜像模式。');
      return;
    }
    execFileSync('node', [AUTO_SCAN_SCRIPT], { stdio: 'inherit' });
    return;
  }

  if (choice === '3') {
    rl.close();
    execFileSync('node', [CALC_SCRIPT], { stdio: 'inherit' });
    return;
  }

  if (choice === '4') {
    rl.close();
    execFileSync('node', [UPDATE_SCRIPT], { stdio: 'inherit' });
    console.log('');
    execFileSync('node', [CALC_SCRIPT], { stdio: 'inherit' });
    return;
  }

  await runVideoImportFlow(ask);
  rl.close();
}

main().catch((err) => {
  console.error('运行出错:', err.message);
  process.exit(1);
});

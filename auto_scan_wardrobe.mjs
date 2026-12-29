#!/usr/bin/env node
/**
 * Mac「iPhone 镜像」自动翻页扫描奇迹暖暖衣柜（免录屏、免费本地 OCR）
 *
 * 用法:
 *   node auto_scan_wardrobe.mjs --calibrate   # 首次使用：校准衣柜区域与拖动起终点（约 15 秒）
 *   node auto_scan_wardrobe.mjs               # 开始自动翻页扫描（可连续扫多个分类）
 *   node auto_scan_wardrobe.mjs --max-pages 300
 *
 * 紧急中止：运行中按住【Esc】键 0.5 秒、晃动鼠标或甩到左上角均可立刻停止！
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import vm from 'node:vm';
import readline from 'node:readline';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, 'data');
const BIN_INPUT = path.join(__dirname, 'bin', 'mac_input');
const BIN_OCR = path.join(__dirname, 'bin', 'ocr_video');
const SCAN_CONFIG_PATH = path.join(__dirname, 'config', 'scan_coords.json');
const WARDROBE_OUT = path.join(__dirname, 'output', 'my_wardrobe.txt');
const CALC_SCRIPT = path.join(__dirname, 'calc_arena.mjs');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function runInput(args) {
  try {
    return execFileSync(BIN_INPUT, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();
  } catch (err) {
    if (err.status === 42) {
      console.error('\n🛑 已触发紧急中止（Esc / 鼠标移开 / 左上角），正在保存已扫描的衣柜...');
      return 'FAILSAFE';
    }
    throw err;
  }
}

function createPrompt() {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const ask = (q) => new Promise((resolve) => rl.question(q, resolve));
  return { rl, ask };
}

function checkPermission() {
  const perm = runInput(['check-perm']);
  if (perm !== 'granted') {
    console.log('⚠️  检测到终端尚未获得 macOS「辅助功能」控制权限！');
    console.log('请先打开：系统设置 → 隐私与安全性 → 辅助功能 → 勾选「终端」，然后重新运行。\n');
    process.exit(1);
  }
}

function loadNikkiContext() {
  for (const f of ['tool.js', 'wardrobe.js', 'scoring.js', 'flist.js', 'model.js']) {
    if (!fs.existsSync(path.join(DATA_DIR, f))) {
      console.error(`❌ 缺少数据文件 data/${f}，请先双击 setup.command 或运行: node update_data.mjs`);
      process.exit(1);
    }
  }
  const ctx = {
    console,
    $: { inArray: (val, arr) => (Array.isArray(arr) ? arr.indexOf(val) : -1) },
    localStorage: {},
    document: { cookie: '' },
    alert: (m) => console.warn('[nikki alert]', m),
  };
  vm.createContext(ctx);
  for (const file of ['tool.js', 'wardrobe.js', 'scoring.js', 'flist.js', 'model.js']) {
    const code = fs.readFileSync(path.join(DATA_DIR, file), 'utf8');
    vm.runInContext(code, ctx, { filename: file });
  }
  return ctx;
}

function normalizeName(s) {
  return s
    .trim()
    .replace(/[·•・∙．.。\-－—–_＿\s★☆♡♥「」『』【】()（）]/g, '')
    .toLowerCase();
}

function levenshtein(a, b) {
  if (Math.abs(a.length - b.length) > 1) return 2;
  const dp = Array.from({ length: a.length + 1 }, (_, i) => i);
  for (let j = 1; j <= b.length; j++) {
    let prev = dp[0];
    dp[0] = j;
    for (let i = 1; i <= a.length; i++) {
      const temp = dp[i];
      dp[i] = a[i - 1] === b[j - 1] ? prev : 1 + Math.min(prev, dp[i], dp[i - 1]);
      prev = temp;
    }
  }
  return dp[a.length];
}

function buildMatcher(allClothes, categoryHint) {
  const exactMap = new Map();
  const normMap = new Map();
  const idMap = new Map(); // Only used when categoryHint is specified!

  for (const c of allClothes) {
    if (categoryHint && c.type.mainType !== categoryHint) continue;
    if (!exactMap.has(c.name)) exactMap.set(c.name, []);
    exactMap.get(c.name).push(c);

    const nk = normalizeName(c.name);
    if (nk.length >= 2) {
      if (!normMap.has(nk)) normMap.set(nk, []);
      normMap.get(nk).push(c);
    }

    if (categoryHint) {
      // Official wardrobe IDs are strings like '001', '016', '1056', '10582'
      idMap.set(String(c.id), c);
      idMap.set(String(Number(c.id)), c);
    }
  }
  const normKeys = Array.from(normMap.keys());

  function matchNameOnly(nameText) {
    const text = nameText.trim();
    if (text.length < 2) return [];
    if (exactMap.has(text)) return exactMap.get(text);
    const nk = normalizeName(text);
    if (nk.length >= 2 && normMap.has(nk)) return normMap.get(nk);
    if (nk.length >= 4 && nk.length <= 12) {
      const hits = [];
      for (const k of normKeys) {
        if (Math.abs(k.length - nk.length) > 1) continue;
        if (levenshtein(nk, k) === 1) hits.push(...normMap.get(k));
      }
      if (hits.length === 1) return hits;
    }
    return [];
  }

  return function matchLine(rawText) {
    const text = rawText.trim();
    if (!text) return [];
    const results = [];

    // 1. Pure 3~5 digit official item ID (when category is known: e.g. "001", "016", "1056", "10582")
    if (categoryHint) {
      // Fix common OCR digit confusions like O/o -> 0
      const cleanDigits = text.replace(/[Oo]/g, '0');
      if (/^\d{3,5}$/.test(cleanDigits)) {
        const hit = idMap.get(cleanDigits) || idMap.get(String(Number(cleanDigits)));
        if (hit) results.push(hit);
        return results;
      }
    }

    // 2. Combined "ID + Name" on same line (e.g. "001 默认粉毛", "1056 幽夜星河")
    const combo = text.match(/^([0-9Oo]{3,5})\s+(.+)$/);
    if (combo) {
      const maybeId = combo[1].replace(/[Oo]/g, '0');
      if (categoryHint) {
        const hit = idMap.get(maybeId) || idMap.get(String(Number(maybeId)));
        if (hit) results.push(hit);
      }
      results.push(...matchNameOnly(combo[2]));
      return results;
    }

    // 3. Pure name line
    if (/^[0-9/%\s:：+·-]+$/.test(text)) return [];
    return matchNameOnly(text);
  };
}

function captureRegionAndOCR(region, tmpPng) {
  const rect = `${region.x},${region.y},${region.w},${region.h}`;
  execFileSync('/usr/sbin/screencapture', ['-x', '-R', rect, tmpPng], { stdio: 'ignore' });
  const stdout = execFileSync(BIN_OCR, [tmpPng], {
    maxBuffer: 20 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'ignore'],
  }).toString('utf8');
  const parsed = JSON.parse(stdout);
  return (parsed.uniqueLines || []).map((l) => l.text);
}

function getLiveIphoneWindow() {
  try {
    const out = execFileSync(BIN_INPUT, ['get-iphone-win'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    const [x, y, w, h] = out.split(',').map(Number);
    if ([x, y, w, h].every((n) => Number.isFinite(n))) return { x, y, w, h };
  } catch {}
  return null;
}

function snapAndAdjustScanConfig(rawConfig) {
  const cfg = JSON.parse(JSON.stringify(rawConfig));
  const savedOrigin = rawConfig.windowOrigin;
  if (savedOrigin) {
    try {
      const res = execFileSync(BIN_INPUT, ['move-iphone-win', String(savedOrigin.x), String(savedOrigin.y)], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim();
      if (res === 'ok') {
        console.log(`📌 已自动将「iPhone 镜像」窗口归位到 (${savedOrigin.x}, ${savedOrigin.y})`);
      }
    } catch {}
  }
  const liveWin = getLiveIphoneWindow();
  if (liveWin && savedOrigin) {
    const dx = liveWin.x - savedOrigin.x;
    const dy = liveWin.y - savedOrigin.y;
    if (dx !== 0 || dy !== 0) {
      console.log(`🔄 检测到窗口相对偏移 (${dx >= 0 ? '+' : ''}${dx}, ${dy >= 0 ? '+' : ''}${dy})，已自动平移扫描区域！`);
      cfg.region.x += dx;
      cfg.region.y += dy;
      cfg.dragFrom.x += dx;
      cfg.dragFrom.y += dy;
      cfg.dragTo.x += dx;
      cfg.dragTo.y += dy;
    }
  }
  return cfg;
}

async function calibrate(ask) {
  console.log('\n=== 自动翻页扫衣柜 · 区域校准（只需 15 秒）===');
  console.log('请先打开 Mac「iPhone 镜像」，进到《奇迹暖暖》的衣柜列表界面，把窗口放好不要动。\n');

  await ask('👉 1/2 请把鼠标移到衣柜列表区域的【左上角】，按回车: ');
  const [x1, y1] = runInput(['pos']).split(',').map(Number);
  console.log(`   ✔ 左上角 = (${x1}, ${y1})\n`);

  await ask('👉 2/2 请把鼠标移到衣柜列表区域的【右下角】，按回车: ');
  const [x2, y2] = runInput(['pos']).split(',').map(Number);
  console.log(`   ✔ 右下角 = (${x2}, ${y2})\n`);

  const left = Math.min(x1, x2);
  const top = Math.min(y1, y2);
  const width = Math.max(80, Math.abs(x2 - x1));
  const height = Math.max(120, Math.abs(y2 - y1));

  // Drag from 75% height up to 30% height (45% of visible list -> every row scanned at least twice!)
  const liveWin = getLiveIphoneWindow();
  const config = {
    region: { x: left, y: top, w: width, h: height },
    dragFrom: { x: Math.round(left + width * 0.5), y: Math.round(top + height * 0.75) },
    dragTo: { x: Math.round(left + width * 0.5), y: Math.round(top + height * 0.30) },
    windowOrigin: liveWin ? { x: liveWin.x, y: liveWin.y } : undefined,
  };

  fs.mkdirSync(path.dirname(SCAN_CONFIG_PATH), { recursive: true });
  fs.writeFileSync(SCAN_CONFIG_PATH, JSON.stringify(config, null, 2), 'utf8');
  console.log(`✅ 校准完成！已保存到 ${SCAN_CONFIG_PATH}`);
  console.log(`   截屏区域: (${left}, ${top}) ${width}x${height}`);
  console.log(`   自动拖动: (${config.dragFrom.x}, ${config.dragFrom.y}) -> (${config.dragTo.x}, ${config.dragTo.y})\n`);
  return config;
}

function saveWardrobe(ctx) {
  const myClothes = ctx.MyClothes();
  myClothes.filter(ctx.clothes);
  fs.mkdirSync(path.dirname(WARDROBE_OUT), { recursive: true });
  fs.writeFileSync(WARDROBE_OUT, myClothes.serialize(), 'utf8');
  return myClothes.size;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes('-h') || args.includes('--help')) {
    console.log(`用法:
  node auto_scan_wardrobe.mjs --calibrate    首次校准衣柜列表区域
  node auto_scan_wardrobe.mjs                开始自动翻页扫描衣柜（支持连续扫多个分类）
  node auto_scan_wardrobe.mjs --max-pages 300`);
    process.exit(0);
  }

  if (!fs.existsSync(BIN_INPUT) || !fs.existsSync(BIN_OCR)) {
    console.error('❌ 缺少本地编译组件 bin/mac_input 或 bin/ocr_video，请先双击 setup.command 初始化！');
    process.exit(1);
  }
  checkPermission();
  const { rl, ask } = createPrompt();

  let config;
  if (args.includes('--calibrate') || !fs.existsSync(SCAN_CONFIG_PATH)) {
    config = await calibrate(ask);
    if (args.includes('--calibrate')) {
      rl.close();
      return;
    }
  } else {
    config = JSON.parse(fs.readFileSync(SCAN_CONFIG_PATH, 'utf8'));
  }

  let maxPages = 2500;
  const mpIdx = args.indexOf('--max-pages');
  if (mpIdx >= 0 && args[mpIdx + 1]) maxPages = Math.max(10, Number(args[mpIdx + 1]) || 2500);

  console.log('正在加载 nikkiup2u3 衣柜库...');
  const ctx = loadNikkiContext();
  if (fs.existsSync(WARDROBE_OUT)) {
    const raw = fs.readFileSync(WARDROBE_OUT, 'utf8').trim();
    if (raw) {
      if (raw.includes('|')) ctx.loadNew(raw);
      else ctx.load(raw);
      let existingCount = 0;
      for (const c of ctx.clothes) if (c.own) existingCount++;
      console.log(`已自动加载并继续合并已有衣柜 (${existingCount} 件)。`);
    }
  }

  const tmpPng = path.join(os.tmpdir(), `nikki_scan_${process.pid}.png`);
  const validCats = ['发型', '连衣裙', '外套', '上装', '下装', '袜子', '鞋子', '饰品', '妆容', '萤光之灵'];

  console.log('\n💡 强烈建议每次扫描都输入分类编号 (1~10)，开启「编号+名字」双保险，准确率接近 100%！');
  console.log('🛑 随时紧急停止方式（任选其一，绝不抢鼠标）：');
  console.log('   1) 按住键盘【Esc】键 0.5 秒');
  console.log('   2) 稍微晃动一下鼠标偏离拖动路线，脚本会自动立刻松手停止\n');

  while (true) {
    console.log('分类编号：1=发型  2=连衣裙  3=外套  4=上装  5=下装  6=袜子  7=鞋子  8=饰品  9=妆容  10=萤光之灵');
    const catInput = (await ask('请输入当前分类编号 (1~10) 或分类名，输入 q=结束并算竞技场: ')).trim();
    if (catInput.toLowerCase() === 'q') break;
    let categoryHint = null;
    if (/^\d+$/.test(catInput)) {
      const idx = Number(catInput) - 1;
      if (idx >= 0 && idx < validCats.length) categoryHint = validCats[idx];
    } else if (validCats.includes(catInput)) {
      categoryHint = catInput;
    }
    if (!categoryHint) {
      console.log('⚠️  未选择具体分类，将仅按名字匹配（容易漏字）；建议输入 1~10！');
    } else {
      console.log(`✔ 已锁定分类【${categoryHint}】，开启「官方编号 + 名称」双保险匹配！`);
    }

    const matchLine = buildMatcher(ctx.clothes, categoryHint);
    console.log('\n👉 3 秒后自动激活「iPhone 镜像」并归位开始翻页扫描...');
    for (let s = 3; s >= 1; s--) {
      process.stdout.write(`\r   倒计时: ${s} 秒... `);
      await sleep(1000);
    }
    try {
      execFileSync('osascript', ['-e', 'tell application "iPhone Mirroring" to activate'], { stdio: 'ignore' });
    } catch {}
    await sleep(300);
    const activeConfig = snapAndAdjustScanConfig(config);
    await sleep(250);
    console.log('\n🚀 开始自动翻页识别...\n');

    let sameStreak = 0;
    let prevSig = '';
    let addedThisRun = 0;

    for (let page = 1; page <= maxPages; page++) {
      let lines;
      try {
        lines = captureRegionAndOCR(activeConfig.region, tmpPng);
      } catch (err) {
        console.error('\n❌ 截屏失败！请在「系统设置 → 隐私与安全性 → 录屏与系统录音」里勾选终端后重试。');
        rl.close();
        process.exit(1);
      }

      const sig = lines.slice().sort().join('|');
      let newlyAdded = 0;
      for (const line of lines) {
        const hits = matchLine(line);
        for (const c of hits) {
          if (!c.own) {
            c.own = true;
            newlyAdded++;
            addedThisRun++;
          }
        }
      }

      process.stdout.write(`\r[第 ${page} 页] 识别 ${lines.length} 条文字 | 本页新增 ${newlyAdded} 件 | 本次累计 +${addedThisRun} 件   `);

      if (sig === prevSig && sig.length > 0) {
        sameStreak++;
        if (sameStreak >= 3) {
          console.log('\n\n✅ 连续 3 页画面无变化，已自动滑到该分类底部！');
          break;
        }
      } else {
        sameStreak = 0;
        prevSig = sig;
      }

      // Smooth drag upwards to scroll down
      const res = runInput([
        'drag',
        String(activeConfig.dragFrom.x),
        String(activeConfig.dragFrom.y),
        String(activeConfig.dragTo.x),
        String(activeConfig.dragTo.y),
        '22',
      ]);
      if (res === 'FAILSAFE') break;
      await sleep(450);
    }

    const totalNow = saveWardrobe(ctx);
    console.log(`💾 已自动保存！当前衣柜总计 ${totalNow} 件 -> ${WARDROBE_OUT}\n`);
  }

  try { fs.unlinkSync(tmpPng); } catch {}
  rl.close();

  const finalTotal = saveWardrobe(ctx);
  if (finalTotal > 0) {
    console.log(`\n🎉 衣柜扫描全部结束（共 ${finalTotal} 件），正在自动计算全部 17 个竞技场顶配...\n`);
    execFileSync('node', [CALC_SCRIPT], { stdio: 'inherit' });
  }
}

main().catch((err) => {
  console.error('运行出错:', err.message);
  process.exit(1);
});

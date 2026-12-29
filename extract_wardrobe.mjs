#!/usr/bin/env node
/**
 * 录屏/截图 -> macOS 原生 Apple Vision 本地中文 OCR -> 生成标准 nikkiup2u3 衣柜导出码
 * 纯只读离线分析，零网络请求、零 AI Token、不触碰游戏进程。
 *
 * 用法:
 *   node extract_wardrobe.mjs <录屏视频或截图文件夹> [更多路径...] [选项]
 *
 * 选项:
 *   --fps 1.5           每秒抽帧数（默认 1.5；滑得快可调到 2.5）
 *   --category 发型     锁定主分类（发型/连衣裙/外套/上装/下装/袜子/鞋子/饰品/妆容/萤光之灵），开启「编号+名称」双保险匹配
 *   --merge             与已有的 output/my_wardrobe.txt 合并（推荐分分类录屏时使用）
 *   --out <path>        自定义输出路径（默认 output/my_wardrobe.txt）
 */

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, 'data');
const BIN_OCR = path.join(__dirname, 'bin', 'ocr_video');
const DEFAULT_OUT = path.join(__dirname, 'output', 'my_wardrobe.txt');
const REPORT_OUT = path.join(__dirname, 'output', 'ocr_report.txt');

function loadNikkiContext() {
  for (const f of ['tool.js', 'wardrobe.js', 'scoring.js', 'flist.js', 'model.js']) {
    if (!fs.existsSync(path.join(DATA_DIR, f))) {
      console.error(`❌ 缺少数据文件 data/${f}，请先运行: node update_data.mjs`);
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
    vm.runInContext(fs.readFileSync(path.join(DATA_DIR, file), 'utf8'), ctx, { filename: file });
  }
  return ctx;
}

function normalizeName(s) {
  return String(s || '')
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

function parseArgs(argv) {
  const inputs = [];
  let fps = '1.5';
  let categoryHint = null;
  let merge = false;
  let outPath = DEFAULT_OUT;

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--fps' && argv[i + 1]) fps = argv[++i];
    else if (a === '--category' && argv[i + 1]) categoryHint = argv[++i];
    else if (a === '--merge') merge = true;
    else if (a === '--out' && argv[i + 1]) outPath = argv[++i];
    else if (a === '-h' || a === '--help') {
      console.log(`用法:
  node extract_wardrobe.mjs <录屏视频或截图文件夹> [更多路径...] [--fps 1.5] [--category 发型] [--merge]

示例:
  node extract_wardrobe.mjs ~/Desktop/发型.mov --category 发型 --merge
  node extract_wardrobe.mjs ~/Desktop/连衣裙.mov --category 连衣裙 --merge`);
      process.exit(0);
    } else {
      inputs.push(a);
    }
  }
  return { inputs, fps, categoryHint, merge, outPath };
}

function main() {
  const { inputs, fps, categoryHint, merge, outPath } = parseArgs(process.argv.slice(2));
  if (inputs.length === 0) {
    console.error('请提供录屏视频或截图文件夹路径！运行 --help 查看示例。');
    process.exit(1);
  }
  if (!fs.existsSync(BIN_OCR)) {
    console.error('未找到编译好的 OCR 程序 bin/ocr_video，请先双击 setup.command 或运行 swiftc -O src/ocr_video.swift -o bin/ocr_video');
    process.exit(1);
  }

  const ctx = loadNikkiContext();
  const allClothes = ctx.clothes;
  console.log(`已加载 ${allClothes.length} 件服饰数据。`);

  const exactMap = new Map();
  const normMap = new Map();
  const idMap = new Map();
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
      idMap.set(String(c.id), c);
      idMap.set(String(Number(c.id)), c);
    }
  }
  const normKeys = Array.from(normMap.keys());

  if (merge && fs.existsSync(outPath)) {
    const existingRaw = fs.readFileSync(outPath, 'utf8').trim();
    if (existingRaw) {
      if (existingRaw.includes('|')) ctx.loadNew(existingRaw);
      else ctx.load(existingRaw);
      let prevCount = 0;
      for (const c of allClothes) if (c.own) prevCount++;
      console.log(`已合并已有衣柜 (${prevCount} 件): ${outPath}`);
    }
  }

  // 记录每条文本的出现次数与纵坐标，便于过滤全屏录屏顶部固定状态栏数字（体力/金币/钻石/收集数）
  const allOcrLines = new Map();
  let totalFrames = 0;
  for (const inputPath of inputs) {
    const resolved = path.resolve(inputPath);
    if (!fs.existsSync(resolved)) {
      console.error(`找不到路径: ${resolved}`);
      process.exit(1);
    }
    console.log(`\n开始本地 Apple Vision OCR 识别: ${resolved} (fps=${fps}) ...`);
    const stdout = execFileSync(BIN_OCR, [resolved, '--fps', fps], {
      maxBuffer: 50 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'inherit'],
    }).toString('utf8');
    const parsed = JSON.parse(stdout);
    const frames = parsed.framesProcessed || 0;
    totalFrames += frames;
    for (const item of parsed.uniqueLines || []) {
      const cy = typeof item.cy === 'number' ? item.cy : 0.5;
      const prev = allOcrLines.get(item.text);
      if (prev) {
        prev.count += item.count;
        prev.maxCy = Math.max(prev.maxCy, cy);
        prev.lastCy = cy;
      } else {
        allOcrLines.set(item.text, { count: item.count, maxCy: cy, lastCy: cy });
      }
    }
  }

  let matchedById = 0;
  let matchedByName = 0;
  let skippedStaticDigits = 0;
  const fuzzyLog = [];
  const ambiguousLog = [];

  function matchNameOnly(nameText) {
    const text = nameText.trim();
    if (text.length < 2) return false;
    if (exactMap.has(text)) {
      const candidates = exactMap.get(text);
      for (const c of candidates) c.own = true;
      if (candidates.length > 1) {
        ambiguousLog.push({ ocr: text, matches: candidates.map((c) => `${c.type.mainType}:${c.id}(${c.name})`) });
      }
      matchedByName++;
      return true;
    }
    const nk = normalizeName(text);
    if (nk.length >= 2 && normMap.has(nk)) {
      const candidates = normMap.get(nk);
      for (const c of candidates) c.own = true;
      if (candidates.length > 1) {
        ambiguousLog.push({ ocr: text, matches: candidates.map((c) => `${c.type.mainType}:${c.id}(${c.name})`) });
      }
      matchedByName++;
      return true;
    }
    // 收紧模糊匹配下限至长度 >= 4，避免 3 字短名（如 小熊·棕 vs 小熊·粉）误判为已拥有
    if (nk.length >= 4 && nk.length <= 12) {
      const hits = [];
      for (const k of normKeys) {
        if (Math.abs(k.length - nk.length) > 1) continue;
        if (levenshtein(nk, k) === 1) hits.push(...normMap.get(k));
      }
      if (hits.length === 1) {
        hits[0].own = true;
        fuzzyLog.push({ ocr: text, matched: hits[0].name, cat: hits[0].type.mainType, id: hits[0].id });
        return true;
      }
    }
    return false;
  }

  for (const [rawText, meta] of allOcrLines.entries()) {
    const text = rawText.trim();
    if (!text) continue;

    if (categoryHint) {
      const cleanDigits = text.replace(/[Oo]/g, '0');
      if (/^\d{3,5}$/.test(cleanDigits)) {
        // 滚动录屏中若纯数字长期静止停留在屏幕顶部状态栏区域 (cy < 0.15 且覆盖 >= 60% 帧)，判定为金币/钻石/体力而非衣服编号
        const isStaticTopBar = totalFrames >= 10 && meta.count >= totalFrames * 0.6 && meta.maxCy < 0.15;
        if (isStaticTopBar) {
          skippedStaticDigits++;
          continue;
        }
        const hit = idMap.get(cleanDigits) || idMap.get(String(Number(cleanDigits)));
        if (hit) {
          hit.own = true;
          matchedById++;
        }
        continue;
      }
    }

    const combo = text.match(/^([0-9Oo]{3,5})\s+(.+)$/);
    if (combo) {
      if (categoryHint) {
        const maybeId = combo[1].replace(/[Oo]/g, '0');
        const hit = idMap.get(maybeId) || idMap.get(String(Number(maybeId)));
        if (hit) {
          hit.own = true;
          matchedById++;
        }
      }
      matchNameOnly(combo[2]);
      continue;
    }

    if (/^[0-9/%\s:：+·-]+$/.test(text)) continue;
    matchNameOnly(text);
  }

  const myClothes = ctx.MyClothes();
  myClothes.filter(allClothes);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, myClothes.serialize(), 'utf8');

  const byCat = {};
  for (const c of allClothes) {
    if (c.own) byCat[c.type.mainType] = (byCat[c.type.mainType] || 0) + 1;
  }

  const report = [
    `=== 本地 Apple Vision OCR 导衣柜报告 ===`,
    `处理帧数: ${totalFrames}`,
    `当前衣柜总件数: ${myClothes.size}`,
    `编号直配: ${matchedById} | 名称精确匹配: ${matchedByName} | 容错模糊匹配: ${fuzzyLog.length} | 同名多部位: ${ambiguousLog.length}${
      skippedStaticDigits > 0 ? ` | 拦截顶部状态栏数字: ${skippedStaticDigits}` : ''
    }`,
    ``,
    `【各分类件数】`,
    ...Object.entries(byCat).map(([k, v]) => `  - ${k}: ${v} 件`),
    ``,
    `【容错模糊匹配清单（建议扫一眼确认，若有误判可在 copy_helper 按 d 剔除）】`,
    ...(fuzzyLog.length ? fuzzyLog.map((x) => `  - "${x.ocr}" -> [${x.cat}:${x.id}] ${x.matched}`) : ['  (无)']),
    ``,
    `【同名多部位（建议分分类导入以避免误勾）】`,
    ...(ambiguousLog.length ? ambiguousLog.map((x) => `  - "${x.ocr}" -> ${x.matches.join(', ')}`) : ['  (无)']),
  ];
  fs.writeFileSync(REPORT_OUT, report.join('\n'), 'utf8');

  console.log('\n' + report.slice(0, 18).join('\n'));
  console.log(`\n✅ 标准 nikkiup2u3 衣柜导出码已保存到: ${outPath}`);
  console.log(`📄 详细匹配与模糊核对报告已保存到: ${REPORT_OUT}`);
}

main();

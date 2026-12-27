#!/usr/bin/env node
/**
 * 本地离线计算全部 17 个搭配竞技场主题的最高分配装（含前 4 名备选）
 *
 * 用法:
 *   node calc_arena.mjs                      # 读取 output/my_wardrobe.txt 计算 17 个主题
 *   node calc_arena.mjs --wardrobe <path>    # 指定衣柜导出码文件
 *   node calc_arena.mjs --all                # 全衣柜理论顶配预览
 */

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, 'data');
const OUT_DIR = path.join(__dirname, 'output');
const DEFAULT_WARDROBE = path.join(OUT_DIR, 'my_wardrobe.txt');
const JSON_OUT = path.join(OUT_DIR, 'arena_outfits.json');
const MD_OUT = path.join(OUT_DIR, 'arena_outfits.md');

function loadNikkiContext() {
  for (const f of ['tool.js', 'wardrobe.js', 'scoring.js', 'flist.js', 'levels.js', 'model.js']) {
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
  for (const file of ['tool.js', 'wardrobe.js', 'scoring.js', 'flist.js', 'levels.js', 'model.js']) {
    vm.runInContext(fs.readFileSync(path.join(DATA_DIR, file), 'utf8'), ctx, { filename: file });
  }
  return ctx;
}

function cloneCart(cart) {
  const copy = {};
  for (const k of Object.keys(cart)) copy[k] = cart[k];
  return copy;
}

function solveTheme(ctx, themeKey, levelObj) {
  const criteria = {
    levelName: themeKey,
    simple: levelObj.weight.simple || 0,
    cute: levelObj.weight.cute || 0,
    active: levelObj.weight.active || 0,
    pure: levelObj.weight.pure || 0,
    cool: levelObj.weight.cool || 0,
    bonus: [],
  };
  if (levelObj.bonus && levelObj.bonus.length) {
    for (const info of levelObj.bonus) {
      const factory = info.replace
        ? ctx.replaceScoreBonusFactory(info.base, info.weight, info.tag)
        : ctx.addScoreBonusFactory(info.base, info.weight, info.tag);
      criteria.bonus.push(factory(criteria));
    }
  }

  const byCategoryNormal = new Map();
  const byCategoryAll = new Map();
  const topCandidatesByCat = new Map();
  for (const c of ctx.clothes) {
    if (!c.own) continue;
    c.calc(criteria);
    if (c.isF || c.sumScore <= 0) continue;
    const cat = c.type.type;
    if (!topCandidatesByCat.has(cat)) topCandidatesByCat.set(cat, []);
    topCandidatesByCat.get(cat).push(c);
    if (!c.pose) {
      if (!byCategoryNormal.has(cat) || c.sumScore > byCategoryNormal.get(cat).sumScore) {
        byCategoryNormal.set(cat, c);
      }
    }
    if (!byCategoryAll.has(cat) || c.sumScore > byCategoryAll.get(cat).sumScore) {
      byCategoryAll.set(cat, c);
    }
  }
  for (const list of topCandidatesByCat.values()) list.sort((a, b) => b.sumScore - a.sumScore);

  let bestScore = -1;
  let bestCart = null;
  const maxAcc = ctx.accCateNum;

  for (const allowPose of [false, true]) {
    const baseMap = allowPose ? byCategoryAll : byCategoryNormal;
    const accCaps = [null];
    for (let k = 4; k <= maxAcc; k++) accCaps.push(k);

    for (const cap of accCaps) {
      ctx.shoppingCart.clear();
      for (const [, item] of baseMap.entries()) {
        if (item.type.mainType !== '饰品') ctx.shoppingCart.put(item);
      }
      const targetN = cap || maxAcc;
      const bestAcc = new Map();
      for (const c of ctx.clothes) {
        if (!c.own || c.type.mainType !== '饰品') continue;
        if (!allowPose && c.pose) continue;
        if (c.isF || c.sumScore <= 0) continue;
        const cat = c.type.type;
        const sc = ctx.accSumScore(c, targetN);
        if (!bestAcc.has(cat) || sc > bestAcc.get(cat).sc) bestAcc.set(cat, { item: c, sc });
      }
      for (const { item } of bestAcc.values()) ctx.shoppingCart.put(item);

      ctx.shoppingCart.validate(criteria, cap || undefined);
      ctx.shoppingCart.calc(criteria);
      const total = ctx.shoppingCart.totalScore.sumScore;
      if (total > bestScore) {
        bestScore = total;
        bestCart = cloneCart(ctx.shoppingCart.cart);
      }
    }
  }

  const catOrder = ctx.category;
  const items = Object.values(bestCart || {})
    .sort((a, b) => catOrder.indexOf(a.type.type) - catOrder.indexOf(b.type.type))
    .map((c) => {
      const backups = (topCandidatesByCat.get(c.type.type) || [])
        .filter((x) => x.name !== c.name && (c.pose || !x.pose))
        .slice(0, 3)
        .map((x) => ({ name: x.name, id: x.id, score: x.sumScore }));
      return {
        category: c.type.type,
        mainType: c.type.mainType,
        name: c.name,
        id: c.id,
        score: c.sumScore,
        pose: !!c.pose,
        backups,
      };
    });

  return { theme: levelObj.name, themeKey, totalScore: bestScore, itemCount: items.length, items };
}

function main() {
  const args = process.argv.slice(2);
  const useAll = args.includes('--all');
  let wardrobePath = DEFAULT_WARDROBE;
  const wIdx = args.indexOf('--wardrobe');
  if (wIdx >= 0 && args[wIdx + 1]) wardrobePath = path.resolve(args[wIdx + 1]);

  const ctx = loadNikkiContext();
  let modeLabel = '';
  if (useAll) {
    for (const c of ctx.clothes) c.own = true;
    modeLabel = `全衣柜理论顶配 (${ctx.clothes.length} 件)`;
  } else {
    if (!fs.existsSync(wardrobePath)) {
      console.error(`未找到衣柜文件: ${wardrobePath}\n请先运行 extract_wardrobe.mjs 导出衣柜，或加 --all 预览全衣柜顶配。`);
      process.exit(1);
    }
    const raw = fs.readFileSync(wardrobePath, 'utf8').trim();
    const mine = raw.includes('|') ? ctx.loadNew(raw) : ctx.load(raw);
    modeLabel = `我的衣柜 (${mine.size} 件)`;
  }
  console.log(`当前模式: ${modeLabel}\n`);

  const results = [];
  for (const name of Object.keys(ctx.competitionsRaw)) {
    const key = '竞技场: ' + name;
    const res = solveTheme(ctx, key, ctx.allThemes[key]);
    results.push(res);
    console.log(`  ✔ ${name.padEnd(10, '　')} 预计裸分: ${String(res.totalScore).padStart(7)}  (${res.itemCount} 件)`);
  }

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const payload = {
    generatedAt: new Date().toISOString(),
    mode: modeLabel,
    version: ctx.lastVersion || 'unknown',
    themes: results,
  };
  fs.writeFileSync(JSON_OUT, JSON.stringify(payload, null, 2), 'utf8');

  const md = [
    `# 搭配竞技场 17 主题配装清单`,
    ``,
    `- **模式**：${modeLabel}`,
    `- **数据版本**：${payload.version}`,
    ``,
  ];
  for (let i = 0; i < results.length; i++) {
    const r = results[i];
    md.push(`## ${i + 1}. ${r.theme}（预计裸分：${r.totalScore}，共 ${r.itemCount} 件）`, '');
    for (const it of r.items) md.push(`- **${it.category}**：\`${it.name}\`（${it.score}）`);
    md.push('');
  }
  fs.writeFileSync(MD_OUT, md.join('\n'), 'utf8');
  console.log(`\n✅ 全部 17 个主题计算完成！清单见: ${MD_OUT}`);
}

main();

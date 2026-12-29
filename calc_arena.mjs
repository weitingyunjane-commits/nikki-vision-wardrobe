#!/usr/bin/env node
/**
 * 本地离线计算全部 17 个搭配竞技场主题的最高分配装（含精确排序的第二/三/四顶配备选 & 互斥部位替代方案）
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

function getEffectiveScore(ctx, c, accCount) {
  return c.type.mainType === '饰品' ? ctx.accSumScore(c, accCount) : c.sumScore;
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

  const skipped = new Set(Array.isArray(ctx.skipCategory) ? ctx.skipCategory : []);
  const byCategoryNormal = new Map();
  const byCategoryAll = new Map();
  const ownedByCat = new Map();

  for (const c of ctx.clothes) {
    if (!c.own) continue;
    const cat = c.type.type;
    if (skipped.has(cat)) continue;
    c.calc(criteria);
    if (c.isF || c.sumScore <= 0) continue;

    if (!ownedByCat.has(cat)) ownedByCat.set(cat, []);
    ownedByCat.get(cat).push(c);

    if (!c.pose) {
      if (!byCategoryNormal.has(cat) || c.sumScore > byCategoryNormal.get(cat).sumScore) {
        byCategoryNormal.set(cat, c);
      }
    }
    if (!byCategoryAll.has(cat) || c.sumScore > byCategoryAll.get(cat).sumScore) {
      byCategoryAll.set(cat, c);
    }
  }

  let bestScore = -1;
  let bestCart = null;
  let bestAccCount = 0;
  const maxAcc = ctx.accCateNum;

  for (const allowPose of [false, true]) {
    const baseMap = allowPose ? byCategoryAll : byCategoryNormal;
    // 枚举全部饰品件数上限：包含 1~3 件（无惩罚 1.0x）到全穿
    const accCaps = [null];
    for (let k = 1; k <= maxAcc; k++) accCaps.push(k);

    for (const cap of accCaps) {
      ctx.shoppingCart.clear();
      for (const [, item] of baseMap.entries()) {
        if (item.type.mainType !== '饰品') ctx.shoppingCart.put(item);
      }
      const targetN = cap || maxAcc;
      const bestAcc = new Map();
      for (const c of ctx.clothes) {
        if (!c.own || c.type.mainType !== '饰品') continue;
        if (skipped.has(c.type.type)) continue;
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
        bestAccCount = ctx.shoppingCart.accNum();
      }
    }
  }

  // 若最终配装保留了「饰品-皮肤」，备选不能推荐会顶掉皮肤的特姿单品；若未穿皮肤，则特姿备选允许入围
  const hasSkin = Boolean(bestCart && bestCart['饰品-皮肤']);
  const allowPoseBackup = !hasSkin;
  const effAccCount = Math.max(1, bestAccCount);

  // 按实际生效分数排序（饰品用 accSumScore，其他用 sumScore）
  function getSortedCandidates(cat) {
    const list = (ownedByCat.get(cat) || []).filter((x) => allowPoseBackup || !x.pose);
    return list.sort((a, b) => {
      const diff = getEffectiveScore(ctx, b, effAccCount) - getEffectiveScore(ctx, a, effAccCount);
      if (diff !== 0) return diff;
      if (b.sumScore !== a.sumScore) return b.sumScore - a.sumScore;
      return Number(a.id) - Number(b.id);
    });
  }

  const catOrder = ctx.category;
  const items = Object.values(bestCart || {})
    .sort((a, b) => catOrder.indexOf(a.type.type) - catOrder.indexOf(b.type.type))
    .map((c) => {
      const isAcc = c.type.mainType === '饰品';
      const effScore = getEffectiveScore(ctx, c, effAccCount);
      const backups = getSortedCandidates(c.type.type)
        .filter((x) => String(x.id) !== String(c.id))
        .slice(0, 5)
        .map((x) => ({
          name: x.name,
          id: x.id,
          score: x.sumScore,
          effectiveScore: getEffectiveScore(ctx, x, effAccCount),
          pose: !!x.pose,
        }));
      return {
        category: c.type.type,
        mainType: c.type.mainType,
        name: c.name,
        id: c.id,
        score: c.sumScore,
        effectiveScore: effScore,
        isAccessory: isAcc,
        pose: !!c.pose,
        backups,
      };
    });

  // 互斥部位跨类兜底方案（如：无顶配连衣裙时可改穿 上装+下装；无手持·双时可改穿 手持·右+左）
  const alternatives = [];
  for (const group of ctx.repelCates || []) {
    const [singleCat, ...pairCats] = group;
    const choseSingle = Boolean(bestCart && bestCart[singleCat]);
    const chosePair = pairCats.some((cat) => Boolean(bestCart && bestCart[cat]));

    if (choseSingle) {
      const pairBest = [];
      let pairTotal = 0;
      for (const cat of pairCats) {
        const top = getSortedCandidates(cat)[0];
        if (top) {
          const eff = getEffectiveScore(ctx, top, effAccCount);
          pairTotal += eff;
          pairBest.push({ category: cat, name: top.name, id: top.id, score: top.sumScore, effectiveScore: eff });
        }
      }
      if (pairBest.length > 0) {
        alternatives.push({
          replaces: singleCat,
          withCategories: pairCats,
          totalScore: pairTotal,
          items: pairBest,
        });
      }
    } else if (chosePair) {
      const top = getSortedCandidates(singleCat)[0];
      if (top) {
        const eff = getEffectiveScore(ctx, top, effAccCount);
        alternatives.push({
          replaces: pairCats.join('+'),
          withCategories: [singleCat],
          totalScore: eff,
          items: [{ category: singleCat, name: top.name, id: top.id, score: top.sumScore, effectiveScore: eff }],
        });
      }
    }
  }

  return {
    theme: levelObj.name,
    themeKey,
    totalScore: bestScore,
    itemCount: items.length,
    accessoryCount: bestAccCount,
    items,
    alternatives,
  };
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
    `- **说明**：饰品分值已按当前饰品数量衰减系数折算有效分；每个部位附前 3 名同部位备选（完整前 5 名备选见 \`arena_outfits.json\`）`,
    ``,
  ];
  for (let i = 0; i < results.length; i++) {
    const r = results[i];
    md.push(`## ${i + 1}. ${r.theme}（预计裸分：${r.totalScore}，共 ${r.itemCount} 件，饰品 ${r.accessoryCount} 件）`, '');
    for (const it of r.items) {
      const scoreText = it.isAccessory ? `有效 ${it.effectiveScore} / 裸分 ${it.score}` : `${it.score}`;
      const bkList = (it.backups || [])
        .slice(0, 3)
        .map((b) => `\`${b.name}\`（${b.effectiveScore ?? b.score}）`)
        .join(' / ');
      md.push(`- **${it.category}**：\`${it.name}\`（${scoreText}）${bkList ? ` ｜ 备选：${bkList}` : ''}`);
    }
    if (r.alternatives && r.alternatives.length > 0) {
      md.push('');
      for (const alt of r.alternatives) {
        const desc = alt.items.map((x) => `${x.category}\`${x.name}\`（${x.effectiveScore}）`).join(' + ');
        md.push(`> 💡 互斥兜底：若缺少顶配 **${alt.replaces}**，可考虑改穿 ${desc}（合计 ${alt.totalScore}）`);
      }
    }
    md.push('');
  }
  fs.writeFileSync(MD_OUT, md.join('\n'), 'utf8');
  console.log(`\n✅ 全部 17 个主题计算完成！清单见: ${MD_OUT}`);
}

main();

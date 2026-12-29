/**
 * 轻量级只读新版本提醒（仅请求 GitHub Releases 公开接口，不上传任何本地数据；离线或超时自动静默跳过）
 * 如需关闭，可设置环境变量：NIKKI_NO_UPDATE_CHECK=1
 */

export const APP_VERSION = '1.1.0';
const REPO = 'weitingyunjane-commits/nikki-vision-wardrobe';
const LATEST_API = `https://api.github.com/repos/${REPO}/releases/latest`;
const LATEST_PAGE = `https://github.com/${REPO}/releases/latest`;

export function compareSemver(a, b) {
  const pa = String(a || '').replace(/^v/i, '').split('.').map((n) => Number.parseInt(n, 10) || 0);
  const pb = String(b || '').replace(/^v/i, '').split('.').map((n) => Number.parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i++) {
    const da = pa[i] || 0;
    const db = pb[i] || 0;
    if (da !== db) return da - db;
  }
  return 0;
}

export async function checkForUpdates({ timeoutMs = 1500 } = {}) {
  if (process.env.NIKKI_NO_UPDATE_CHECK === '1') return null;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const resp = await fetch(LATEST_API, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': `nikki-vision-wardrobe/${APP_VERSION}`,
      },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!resp.ok) return null;
    const data = await resp.json();
    const latestTag = String(data?.tag_name || '').trim();
    if (!latestTag) return null;
    if (compareSemver(latestTag, APP_VERSION) > 0) {
      return {
        current: `v${APP_VERSION}`,
        latest: latestTag.startsWith('v') ? latestTag : `v${latestTag}`,
        url: data?.html_url || LATEST_PAGE,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export async function printUpdateNoticeIfAvailable(opts) {
  const info = await checkForUpdates(opts);
  if (!info) return;
  console.log(`🔔 发现新版本 ${info.latest}（当前 ${info.current}）：${info.url}`);
  console.log('   💡 更新时保留 output/my_wardrobe.txt 即可无缝衔接，无需重扫衣柜。\n');
}

#!/usr/bin/env node
/**
 * sihe-paipan · 四流派合一排盘 CLI
 *
 * 统一入口：给一个出生时间，同时排 八字 / 紫微斗数 / 奇门遁甲 / 六爻 四盘，互相验证。
 *
 * 用法：
 *   node sihe.mjs "1990-06-15 10:30" male "Beijing"          # 四盘齐排
 *   node sihe.mjs --bazi "1990-06-15 10:30" male               # 只排八字
 *   node sihe.mjs --ziwei "1990-06-15 10:30" male              # 只排紫微
 *   node sihe.mjs --qimen "2026-08-06 09:30"                   # 奇门（按时刻起局）
 *   node sihe.mjs --liuyao "2026-08-06 09:30" "问事业"         # 六爻（时间起卦）
 *   node sihe.mjs --all "1990-06-15 10:30" male --longitude 116.4  # 四盘+真太阳时
 *   node sihe.mjs --json "1990-06-15 10:30" male               # JSON 输出
 */
import path from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SKILL_ROOT = path.resolve(HERE, '..');
const require = createRequire(import.meta.url);

// ---- 依赖探测：skill 目录 node_modules 优先，其次 mingli-lab 沙箱 ----
const DEP_CANDIDATES = [
  path.join(SKILL_ROOT, 'node_modules'),
  path.join(SKILL_ROOT, '..', 'node_modules'),
  path.join(process.env.HOME || process.env.USERPROFILE || '', 'WorkBuddy', '2026-08-06-01-12-10', 'mingli-lab', 'node_modules'),
];
let resolved = false;
for (const dir of DEP_CANDIDATES) {
  if (resolved) break;
  try {
    const taibu = require(path.join(dir, 'taibu-core'));
    const iztro = require(path.join(dir, 'iztro'));
    // mingyu-core 主入口依赖 celestine（未随包安装），八字走 /bazi 子路径规避
    const mingyuBazi = require(path.join(dir, 'mingyu-core', 'dist', 'bazi', 'index.js'));
    if (taibu && iztro && mingyuBazi) {
      globalThis.__TAIBU = taibu;
      globalThis.__IZTRO = iztro;
      globalThis.__MINGYU_BAZI = mingyuBazi;
      resolved = true;
    }
  } catch { /* try next */ }
}
if (!resolved) {
  console.error('未找到依赖（taibu-core / iztro / mingyu-core）。');
  console.error(`请在 skill 目录安装：cd "${SKILL_ROOT}" && npm install taibu-core iztro mingyu-core`);
  process.exit(1);
}

const taibu = globalThis.__TAIBU;
const iztro = globalThis.__IZTRO;

// ---- 参数解析 ----
const argv = process.argv.slice(2);
const wantJson = argv.includes('--json') || argv.includes('-j');
const positional = argv.filter(a => !a.startsWith('--'));
const flags = new Map();
for (let i = 0; i < process.argv.length; i++) {
  if (process.argv[i].startsWith('--')) {
    const v = process.argv[i + 1];
    if (v && !v.startsWith('--')) flags.set(process.argv[i].slice(2), v);
    else flags.set(process.argv[i].slice(2), true);
  }
}
const longitude = flags.get('longitude') ? Number(flags.get('longitude')) : null;

function parseBirth(str) {
  const m = String(str).trim().match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T](\d{1,2}):?(\d{0,2}))?/);
  if (!m) return null;
  return { year: +m[1], month: +m[2], day: +m[3], hour: m[4] != null ? +m[4] : 12, minute: m[5] ? +m[5] : 0 };
}
function timeIndex(h) {
  return Math.floor(((h + 1) % 24) / 2);
}
function isoOf(b) {
  return `${b.year}-${String(b.month).padStart(2,'0')}-${String(b.day).padStart(2,'0')}T${String(b.hour).padStart(2,'0')}:${String(b.minute||0).padStart(2,'0')}:00+08:00`;
}

// ---- 四流派排盘 ----
function bazi(b, gender = 'male') {
  const r = globalThis.__MINGYU_BAZI.baziCalculator.calculateBazi({
    year: b.year, month: b.month, day: b.day, timeIndex: timeIndex(b.hour), gender
  });
  const p = r.pillars;
  const dayun = (r.luckInfo?.cycles || []).filter(c => !c.isXiaoyun).map(c => ({
    age: c.age, year: c.year, ganZhi: c.ganZhi, startSolar: c.startSolarTime
  }));
  return {
    label: '八字',
    pillars: [p.year.ganZhi, p.month.ganZhi, p.day.ganZhi, p.hour.ganZhi],
    dayMaster: r.dayMaster.gan,
    tenGods: r.tenGods,
    nayin: r.nayin,
    dayun: dayun.slice(0, 8),
    liunian: (r.liunian || []).slice(0, 10),
    analysis: r.analysis,
  };
}

function ziwei(b, gender = 'male') {
  // 紫微用 iztro 原生（命主/身主字段完整）；真太阳时用 taibu 校正
  const genderZh = gender === 'female' ? '女' : '男';
  let a;
  if (longitude != null) {
    const res = taibu.calculateZiweiDataWithAstrolabe({
      gender, birthYear: b.year, birthMonth: b.month, birthDay: b.day,
      birthHour: b.hour, birthMinute: b.minute || 0, calendarType: 'solar',
      longitude
    });
    a = res.astrolabe;
  } else {
    const dateStr = `${b.year}-${b.month}-${b.day}`;
    a = globalThis.__IZTRO.astro.bySolar(dateStr, timeIndex(b.hour), genderZh, true, 'zh-CN');
  }
  return {
    label: '紫微斗数',
    solarDate: a.solarDate,
    lunarDate: a.lunarDate,
    chineseDate: a.chineseDate,
    time: a.time,
    fiveElementsClass: a.fiveElementsClass,
    mingLord: a.soul,          // iztro: soul=命主
    soulLord: a.body,          // iztro: body=身主
    soulPalaceBranch: a.earthlyBranchOfSoulPalace,   // 命宫地支
    bodyPalaceBranch: a.earthlyBranchOfBodyPalace,   // 身宫地支
    palaces: a.palaces.map(p => ({
      name: p.name,
      earthlyBranch: p.earthlyBranch,
      majorStars: p.majorStars.map(s => `${s.name}(${s.brightness}${s.mutagen ? '·' + s.mutagen : ''})`),
      minorStars: p.minorStars.map(s => s.name),
      adjectiveStars: p.adjectiveStars.map(s => s.name)
    })),
  };
}

async function qimen(b) {
  const r = await taibu.calculateQimen({
    year: b.year, month: b.month, day: b.day, hour: b.hour, minute: b.minute || 0
  });
  return {
    label: '奇门遁甲',
    siZhu: r.siZhu,
    dunType: r.dunType,
    juNumber: r.juNumber,
    yuan: r.yuan,
    xunShou: r.xunShou,
    zhiFu: r.zhiFu,
    zhiShi: r.zhiShi,
    panType: r.panType,
    juMethod: r.juMethod,
    kongWang: r.kongWang,
    yiMa: r.yiMa,
    globalFormations: r.globalFormations,
    palaces: r.palaces.map(p => ({
      palaceIndex: p.palaceIndex, palaceName: p.palaceName, direction: p.direction,
      star: p.star, gate: p.gate, deity: p.deity, heavenStem: p.heavenStem, earthStem: p.earthStem,
      formations: p.formations, isKongWang: p.isKongWang
    })),
  };
}

async function liuyao(b, question = '测事') {
  const r = await taibu.calculateLiuyao({
    question,
    method: 'time',
    yongShenTargets: ['官鬼', '妻财', '子孙', '父母', '兄弟'],
    date: isoOf(b)
  });
  return {
    label: '六爻',
    hexagramName: r.hexagramName,
    hexagramGong: r.hexagramGong,
    hexagramElement: r.hexagramElement,
    changedHexagramName: r.changedHexagramName,
    ganZhiTime: r.ganZhiTime,
    yongShen: r.yongShen,
    fullYaos: (r.fullYaos || []).map(y => ({
      position: y.position, liuQin: y.liuQin, naJia: y.naJia, element: y.element,
      changing: y.changing, yaoCi: y.yaoCi, guaCi: y.guaCi
    })),
  };
}

function fmt(r, indent = '  ') {
  return JSON.stringify(r, null, 2).replace(/\n/g, '\n' + indent);
}

// ---- 主流程 ----
async function main() {
  const mode = flags.get('bazi') ? 'bazi' : flags.get('ziwei') ? 'ziwei' : flags.get('qimen') ? 'qimen' : flags.get('liuyao') ? 'liuyao' : 'all';
  const birthStr = positional[0];
  const genderRaw = positional[1] || 'male';
  const gender = /女|female|f/i.test(genderRaw) ? 'female' : 'male';
  const genderZh = gender === 'female' ? '女' : '男';
  const city = positional[2] || '';
  const q = mode === 'liuyao' ? positional[1] : positional[3] || '测事';

  if (mode === 'qimen') {
    const t = parseBirth(flags.get('qimen') === true ? positional[0] : String(flags.get('qimen')));
    const r = await qimen(t || { year: new Date().getFullYear(), month: new Date().getMonth()+1, day: new Date().getDate(), hour: new Date().getHours(), minute: new Date().getMinutes() });
    console.log(wantJson ? JSON.stringify(r, null, 2) : fmt(r, ''));
    return;
  }
  if (mode === 'liuyao') {
    const t = parseBirth(flags.get('liuyao') === true ? positional[0] : String(flags.get('liuyao')));
    const r = await liuyao(t || { year: new Date().getFullYear(), month: new Date().getMonth()+1, day: new Date().getDate(), hour: new Date().getHours(), minute: new Date().getMinutes() }, q || '测事');
    console.log(wantJson ? JSON.stringify(r, null, 2) : fmt(r, ''));
    return;
  }

  if (!birthStr) {
    console.error('用法：node sihe.mjs "1990-06-15 10:30" male [城市] [--longitude 116.4]');
    console.error('      node sihe.mjs --bazi|--ziwei "1990-06-15 10:30" male');
    console.error('      node sihe.mjs --qimen|--liuyao "2026-08-06 09:30" [问题]');
    process.exit(1);
  }
  const birth = parseBirth(birthStr);

  const out = {};
  if (mode === 'all' || mode === 'bazi') out.bazi = bazi(birth, gender);
  if (mode === 'all' || mode === 'ziwei') out.ziwei = ziwei(birth, gender);
  if (mode === 'all') {
    out.qimen = await qimen(birth);
    out.liuyao = await liuyao(birth, q || '测事');
  }

  if (wantJson) {
    console.log(JSON.stringify({ birth: birthStr, gender, city, longitude, ...out }, null, 2));
    return;
  }

  // 文本输出
  console.log(`【四流派排盘】${birthStr} ${genderZh}${city ? ' · ' + city : ''}${longitude ? ` · 真太阳时经度${longitude}` : ''}`);
  console.log('');
  if (out.bazi) {
    console.log('━━━ 八字 ━━━');
    console.log('四柱：' + out.bazi.pillars.join(' '));
    console.log('日主：' + out.bazi.dayMaster + ' ｜ 十神：年' + out.bazi.tenGods.year + ' 月' + out.bazi.tenGods.month + ' 时' + out.bazi.tenGods.hour);
    console.log('纳音：' + [out.bazi.nayin.year, out.bazi.nayin.month, out.bazi.nayin.day, out.bazi.nayin.hour].join(' '));
    console.log('大运：' + (out.bazi.dayun || []).map(d => `${d.ganZhi}(${d.age}岁)`).join(' '));
    console.log('');
  }
  if (out.ziwei) {
    console.log('━━━ 紫微斗数 ━━━');
    console.log('农历：' + out.ziwei.lunarDate + ' ｜ ' + out.ziwei.chineseDate + ' ｜ ' + out.ziwei.time);
    console.log('五行局：' + out.ziwei.fiveElementsClass + ' ｜ 命主：' + (out.ziwei.mingLord || '—') + ' ｜ 身主：' + (out.ziwei.soulLord || '—'));
    console.log('命宫地支：' + out.ziwei.soulPalaceBranch + ' ｜ 身宫地支：' + out.ziwei.bodyPalaceBranch);
    const ming = out.ziwei.palaces.find(p => p.name === '命宫');
    console.log('命宫：' + (ming && ming.majorStars.length ? ming.majorStars.join(',') : '(无主星，借对宫)'));
    const mig = out.ziwei.palaces.find(p => p.name === '迁移');
    if (ming && !ming.majorStars.length && mig) console.log('  借迁移宫：' + mig.majorStars.join(','));
    console.log('');
  }
  if (out.qimen) {
    console.log('━━━ 奇门遁甲 ━━━');
    const q = out.qimen;
    console.log(`四柱：${q.siZhu.year} ${q.siZhu.month} ${q.siZhu.day} ${q.siZhu.hour}`);
    console.log(`${q.dunType}遁 ${q.juNumber}局 ${q.yuan} ｜ ${q.panType} ｜ ${q.juMethod}`);
    console.log(`旬首：${q.xunShou} ｜ 值符：${q.zhiFu.star}(${q.zhiFu.palace}) ｜ 值使：${q.zhiShi.gate}(${q.zhiShi.palace})`);
    console.log('');
  }
  if (out.liuyao) {
    console.log('━━━ 六爻 ━━━');
    const l = out.liuyao;
    console.log(`本卦：${l.hexagramName}（${l.hexagramGong}宫·${l.hexagramElement}） → 变卦：${l.changedHexagramName || '无'}`);
    console.log(`干支：${l.ganZhiTime.year.gan}${l.ganZhiTime.year.zhi}年 ${l.ganZhiTime.month.gan}${l.ganZhiTime.month.zhi}月 ${l.ganZhiTime.day.gan}${l.ganZhiTime.day.zhi}日 ${l.ganZhiTime.hour.gan}${l.ganZhiTime.hour.zhi}时（${l.ganZhiTime.xun}）`);
    console.log('');
  }
  console.log('（JSON 详情可用 --json 输出）');
}

main().catch(e => { console.error(e.message); process.exit(1); });

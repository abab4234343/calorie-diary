/* 热量日记 — 第 1 期：今日记录 + 食物搜索/详情 + 营养计算
   纯静态，无依赖。数据在 foods.js（由 build_foods_js.py 从 foods.json 生成）。 */
(function () {
  'use strict';

  var FOODS = window.FOODS || [];
  var EXERCISES = window.EXERCISES || [];
  var KNOWLEDGE = window.KNOWLEDGE_ARTICLES || [];
  var COMMUNITY_SEED = window.COMMUNITY_SEED || [];
  var BARCODE_ALIASES = window.BARCODE_ALIASES || [];
  var FOOD_BY_ID = new Map(FOODS.map(function (f) { return [f.id, f]; }));
  var EXERCISE_BY_ID = new Map(EXERCISES.map(function (e) { return [e.id, e]; }));
  var MEALS = ['早餐', '午餐', '晚餐', '加餐'];
  var STORE_KEY = 'foodlog-v1';
  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  // ---------- state ----------
  var SKINS = [
    { id: 'mint', name: '薄荷晨光', desc: '清爽绿 · 默认', colors: ['#0f766e', '#d9f0ea', '#f4f6f4'] },
    { id: 'sakura', name: '樱花奶昔', desc: '温柔粉', colors: ['#c35a7d', '#fae1e9', '#fdf4f7'] },
    { id: 'ocean', name: '海盐汽水', desc: '清爽蓝', colors: ['#1f6f9d', '#d9edf8', '#f1f7fb'] },
    { id: 'sunset', name: '橘子汽水', desc: '元气橙', colors: ['#c06b1b', '#ffecd2', '#fbf4ea'] }
  ];
  function normalizeSkin(v) {
    return SKINS.some(function (s) { return s.id === v; }) ? v : 'mint';
  }
  var state = { goal: 1500, weight: 60, entries: [], workouts: [], macroGoals: null, weightLog: [], skin: 'mint', communityPosts: [], communityLikes: [], customFoods: [] };
  try {
    var raw = localStorage.getItem(STORE_KEY);
    if (raw) {
      var saved = JSON.parse(raw);
      if (saved && typeof saved === 'object') {
        state.goal = Number(saved.goal) > 0 ? Number(saved.goal) : 1500;
        state.weight = Number(saved.weight) > 0 ? Number(saved.weight) : 60;
        state.entries = Array.isArray(saved.entries) ? saved.entries : [];
        state.workouts = Array.isArray(saved.workouts) ? saved.workouts : [];
        state.macroGoals = normalizeMacroGoals(saved.macroGoals);
        state.weightLog = Array.isArray(saved.weightLog) ? saved.weightLog : [];
        state.skin = normalizeSkin(saved.skin);
        state.communityPosts = Array.isArray(saved.communityPosts) ? saved.communityPosts : [];
        state.communityLikes = Array.isArray(saved.communityLikes) ? saved.communityLikes : [];
        state.customFoods = Array.isArray(saved.customFoods) ? saved.customFoods : [];
      }
    }
  } catch (e) { /* localStorage unavailable — still usable in memory */ }
  (state.customFoods || []).forEach(function (f) { if (f && f.id && f.name) FOOD_BY_ID.set(f.id, f); });

  var ui = {
    tab: 'home', query: '', category: '全部', detail: null, pendingMeal: '早餐',
    exQuery: '', exCategory: '全部', exIntensity: '全部', exDetail: null,
    statsPeriod: 'week', communityCat: '全部', communityShowAll: false
  };
  var scanStream = null, scanTimer = null;
  var MASCOT_TIPS = [
    '鼠鼠盯着你的碗呢——吃什么都得记上。',
    '鸡胸肉、鸡蛋、豆腐，蛋白管够，鼠鼠点头。',
    '点开食物能看 USDA 详细营养，钙铁都在里头。',
    '奶茶不是不能喝，先看一眼热量再决定。',
    '记录一时爽，一直记录一直爽。',
    '吃多了就去动一动——「运动」里 81 种运动都标了强度和消耗。'
  ];
  var mascotTip = 0;

  function saveState() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) {}
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function fmt(n) {
    if (n == null || isNaN(n)) return '—';
    var r = Math.round(Number(n) * 10) / 10;
    return (Math.abs(r) >= 100 ? Math.round(r) : r).toLocaleString('zh-CN');
  }

  function num(v) { return typeof v === 'number' && isFinite(v) ? v : null; }

  function todayStr() {
    var d = new Date();
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    return d.getFullYear() + '-' + m + '-' + day;
  }

  function dateToStr(d) {
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    return d.getFullYear() + '-' + m + '-' + day;
  }

  function dateCN(s) {
    var p = String(s || '').split('-');
    return p.length === 3 ? Number(p[1]) + '月' + Number(p[2]) + '日' : s;
  }

  function dateLabel() {
    var d = new Date();
    var wd = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'][d.getDay()];
    return (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + wd;
  }

  function uid() { return 'e' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

  function getPieceInfo(f) {
    var count = num(f.piece_count);
    if (count != null && count > 0) return { count: count, unit: f.piece_unit || '个' };
    var m = String(f.name || '').match(/[（(]\s*(\d+)\s*(个|块|片|串|根|只|碗|杯|瓶|罐|粒|条)\s*[）)]/);
    if (m) return { count: Number(m[1]), unit: m[2] };
    if (f.kcal_per === '颗' || f.kcal_per === '片') return { count: 1, unit: f.kcal_per };
    return null;
  }

  function portionName(f) {
    var pc = getPieceInfo(f);
    if (pc) return '1 ' + pc.unit;
    if (f.kcal_per === '份') return '1 份';
    if (f.kcal_per === '100ml') return '100ml';
    if (f.kcal_per === '100g') return '100g';
    return '1 ' + (f.kcal_per || '份');
  }

  function perText(f) { return f.kcal_per === '份' ? '每份' : '每' + f.kcal_per; }

  function fmtQty(q) { return String(Math.round(Number(q) * 100) / 100); }

  // 返回这种食物的可选份量（每项 = 单价热量的基准）
  function getPortions(f) {
    var out = [];
    var pc = getPieceInfo(f);
    if (pc && pc.count > 1) {
      out.push({ label: '1 ' + pc.unit, kcal: f.kcal / pc.count });
      return out;
    }
    if (num(f.kcal_per_serving) != null && f.kcal_per !== '份') {
      out.push({ label: '整份' + (f.spec ? '（' + f.spec + '）' : ''), kcal: f.kcal_per_serving });
      out.push({ label: portionName(f), kcal: f.kcal });
    } else {
      out.push({ label: portionName(f), kcal: f.kcal });
    }
    return out;
  }

  function sum(arr, fn) { return arr.reduce(function (a, x) { return a + (fn(x) || 0); }, 0); }

  function todayEntries() {
    var t = todayStr();
    return state.entries.filter(function (e) { return e.date === t; });
  }

  function entryKcal(e) { return (Number(e.unitKcal) || 0) * (Number(e.qty) || 0); }

  function todayWorkouts() {
    var t = todayStr();
    return state.workouts.filter(function (e) { return e.date === t; });
  }

  function workoutKcal(e) { return Number(e.kcal) || 0; }

  function exerciseKcalAt(ex, minutes, weight) {
    return Math.round((Number(ex.met) || 0) * (Number(weight) || 60) * (Number(minutes) || 0) / 60);
  }

  function calcExerciseKcal(ex, minutes) {
    return exerciseKcalAt(ex, minutes, state.weight);
  }

  function workoutName(w) {
    var ex = EXERCISE_BY_ID.get(w.exerciseId);
    return w.name || (ex && ex.name) || w.exerciseId;
  }

  function macroTotals(entries) {
    var out = { protein: 0, fat: 0, carbs: 0 };
    entries.forEach(function (e) {
      var f = FOOD_BY_ID.get(e.foodId);
      if (!f) return;
      var eq = Number(e.qty) || 0;
      var uk = Number(e.unitKcal);
      var factor = (isFinite(uk) && uk > 0 && Number(f.kcal) > 0) ? eq * uk / Number(f.kcal) : eq;
      out.protein += (num(f.protein_g) || 0) * factor;
      out.fat += (num(f.fat_g) || 0) * factor;
      out.carbs += (num(f.carbs_g) || 0) * factor;
    });
    return out;
  }

  function normalizeMacroGoals(x) {
    if (!x || typeof x !== 'object') return null;
    var c = Number(x.carbs), p = Number(x.protein), f = Number(x.fat);
    if (!isFinite(c) || !isFinite(p) || !isFinite(f)) return null;
    if (c < 0 || p < 0 || f < 0 || c > 600 || p > 600 || f > 600) return null;
    return { carbs: Math.round(c), protein: Math.round(p), fat: Math.round(f) };
  }

  function macroGoals(goal) {
    if (state.macroGoals) return state.macroGoals;
    return {
      carbs: Math.round(goal * 0.5 / 4),
      protein: Math.round(goal * 0.2 / 4),
      fat: Math.round(goal * 0.3 / 9)
    };
  }

  // ---------- 数据统计：周小结 / 月结 ----------
  function periodRange(period) {
    var now = new Date();
    var end = dateToStr(now);
    var start;
    if (period === 'month') {
      start = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-01';
    } else {
      var d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      var wd = d.getDay();
      d.setDate(d.getDate() - (wd === 0 ? 6 : wd - 1));
      start = dateToStr(d);
    }
    var days = Math.round((new Date(end + 'T00:00:00') - new Date(start + 'T00:00:00')) / 86400000) + 1;
    return { start: start, end: end, days: Math.max(1, days), label: period === 'month' ? '月结' : '周小结', short: period === 'month' ? '本月' : '本周' };
  }

  function logWeightToday(w) {
    var t = todayStr(), hit = null;
    for (var i = 0; i < state.weightLog.length; i++) if (state.weightLog[i].date === t) hit = state.weightLog[i];
    if (hit) hit.weight = w;
    else state.weightLog.push({ date: t, weight: w });
    state.weightLog.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
  }

  function weightStatsFor(r) {
    var wl = (state.weightLog || []).filter(function (x) { return x && x.date && isFinite(Number(x.weight)); })
      .slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    var inside = wl.filter(function (x) { return x.date >= r.start && x.date <= r.end; });
    var before = wl.filter(function (x) { return x.date < r.start; });
    var pts = inside.slice();
    if (before.length && pts.length) pts = [before[before.length - 1]].concat(pts);
    if (pts.length < 2) return { ok: false };
    var first = pts[0], last = pts[pts.length - 1];
    var dd = Math.max(1, Math.round((new Date(last.date + 'T00:00:00') - new Date(first.date + 'T00:00:00')) / 86400000));
    var change = Math.round((Number(first.weight) - Number(last.weight)) * 10) / 10;
    var speed = Math.round(change / dd * 70) / 10;
    return { ok: true, first: first, last: last, change: change, speed: speed };
  }

  function periodStats(period) {
    var r = periodRange(period);
    var es = state.entries.filter(function (e) { return e.date >= r.start && e.date <= r.end; });
    var ws = state.workouts.filter(function (w) { return w.date >= r.start && w.date <= r.end; });
    var intake = sum(es, entryKcal), burn = sum(ws, workoutKcal);
    var minutes = sum(ws, function (w) { return Number(w.minutes) || 0; });
    var daySet = {};
    es.concat(ws).forEach(function (x) { if (x.date) daySet[x.date] = 1; });
    var activeDays = Object.keys(daySet).length;
    var mt = macroTotals(es);
    var macroKcal = mt.carbs * 4 + mt.protein * 4 + mt.fat * 9;
    var pctC = macroKcal ? Math.round(mt.carbs * 4 / macroKcal * 100) : 0;
    var pctP = macroKcal ? Math.round(mt.protein * 4 / macroKcal * 100) : 0;
    var pctF = macroKcal ? Math.round(mt.fat * 9 / macroKcal * 100) : 0;
    var top = {};
    es.forEach(function (e) {
      var f = FOOD_BY_ID.get(e.foodId);
      var n = f ? f.name : (e.name || e.foodId);
      top[n] = (top[n] || 0) + entryKcal(e);
    });
    var topFoods = Object.keys(top).map(function (k) { return [k, top[k]]; }).sort(function (a, b) { return b[1] - a[1]; }).slice(0, 3);
    var mealK = MEALS.map(function (m) { return sum(es.filter(function (e) { return e.meal === m; }), entryKcal); });
    var vegCount = 0;
    es.forEach(function (e) { var f = FOOD_BY_ID.get(e.foodId); if (f && /蔬菜|水果/.test(f.category || '')) vegCount++; });
    var w = weightStatsFor(r);
    return {
      range: r, entries: es, workouts: ws, intake: intake, burn: burn, net: intake - burn,
      avgIntake: intake / r.days, avgBurn: burn / r.days, minutes: minutes, workoutCount: ws.length,
      activeDays: activeDays, macro: mt, macroKcal: macroKcal, pctC: pctC, pctP: pctP, pctF: pctF,
      topFoods: topFoods, mealK: mealK, vegCount: vegCount, weight: w
    };
  }

  function dietAdvice(st) {
    if (!st.entries.length) return '本期还没有饮食记录。去「今日」记几笔，就能看到自己的饮食分析了。';
    var out = [];
    if (st.pctC < 50 || st.pctC > 65) out.push('碳水供能 ' + st.pctC + '%（推荐 50–65%）');
    if (st.pctP < 10 || st.pctP > 20) out.push('蛋白质供能 ' + st.pctP + '%（推荐 10–20%）');
    if (st.pctF < 20 || st.pctF > 30) out.push('脂肪供能 ' + st.pctF + '%（推荐 20–30%）');
    var base = out.length ? '三大营养素比例可优化：' + out.join('，') + '。' : '三大营养素供能比落在推荐范围内（碳水 50–65%、蛋白质 10–20%、脂肪 20–30%）。';
    if (st.avgIntake > state.goal) base += ' 日均摄入比每日目标多 ' + fmt(st.avgIntake - state.goal) + ' kcal。';
    if (!st.vegCount) base += ' 本期蔬菜水果记录偏少，下一餐加一份青菜或水果。';
    return base;
  }

  function renderStats() {
    var st = periodStats(ui.statsPeriod || 'week'), r = st.range, w = st.weight;
    $$('.seg-btn[data-stats-period]').forEach(function (b) { b.classList.toggle('active', b.dataset.statsPeriod === ui.statsPeriod); });
    var summary = (st.entries.length || st.workouts.length)
      ? r.short + '记录了 ' + st.activeDays + ' 天：日均摄入 ' + fmt(st.avgIntake) + ' kcal，运动 ' + fmt(st.minutes) + ' 分钟' +
        (w.ok ? '，' + (w.change >= 0 ? '已减 ' : '已增 ') + Math.abs(w.change).toFixed(1) + ' kg' : '') + '。'
      : r.short + '还没有记录，先从「今日」记一笔吧。';
    var weightValue = w.ok ? Math.abs(w.speed).toFixed(1) + '<small> kg/周</small>' : '—';
    var weightSub = w.ok
      ? (w.change > 0 ? '已减 ' : w.change < 0 ? '已增 ' : '体重持平 ') + Math.abs(w.change).toFixed(1) + ' kg · ' + dateCN(w.first.date) + ' → ' + dateCN(w.last.date)
      : '记两次体重后自动算减重速度';
    var weightBadge = w.ok ? (w.change > 0 ? '<span class="stat-badge">↓</span>' : w.change < 0 ? '<span class="stat-badge">↑</span>' : '') : '';
    var html = '<p class="stats-range">' + dateCN(r.start) + ' – ' + dateCN(r.end) + ' · 共 ' + r.days + ' 天</p>' +
      '<div class="stats-summary"><b>' + r.label + '</b>：' + esc(summary) + '</div>' +
      '<div class="stat-grid">' +
        '<div class="stat-tile"><span class="stat-label">热量摄入</span><span class="stat-value">' + fmt(st.intake) + '<small> kcal</small></span><span class="stat-sub">日均 ' + fmt(st.avgIntake) + ' kcal · 目标 ' + fmt(state.goal) + '</span></div>' +
        '<div class="stat-tile"><span class="stat-label">运动时长</span><span class="stat-value">' + fmt(st.minutes) + '<small> 分钟</small></span><span class="stat-sub">' + st.workoutCount + ' 次 · ' + fmt(st.burn) + ' kcal</span></div>' +
        '<div class="stat-tile' + (w.ok && w.change > 0 ? ' good' : '') + '"><span class="stat-label">减重速度</span><span class="stat-value">' + weightValue + weightBadge + '</span><span class="stat-sub">' + weightSub + '</span></div>' +
        '<div class="stat-tile"><span class="stat-label">记录天数</span><span class="stat-value">' + st.activeDays + '<small> 天</small></span><span class="stat-sub">净摄入 ' + fmt(st.net) + ' kcal</span></div>' +
      '</div>' +
      '<section class="card stats-block"><div class="section-head"><h2>饮食分析</h2><span class="muted">' + r.label + '</span></div>' +
        (st.entries.length ?
          '<div class="macro-row"><div class="macro-head"><span>碳水化合物</span><span><b>' + st.pctC + '%</b> · ' + fmt(st.macro.carbs) + ' g</span></div><div class="bar"><i style="width:' + Math.min(100, st.pctC) + '%"></i></div></div>' +
          '<div class="macro-row"><div class="macro-head"><span>蛋白质</span><span><b>' + st.pctP + '%</b> · ' + fmt(st.macro.protein) + ' g</span></div><div class="bar prot"><i style="width:' + Math.min(100, st.pctP) + '%"></i></div></div>' +
          '<div class="macro-row"><div class="macro-head"><span>脂肪</span><span><b>' + st.pctF + '%</b> · ' + fmt(st.macro.fat) + ' g</span></div><div class="bar fat"><i style="width:' + Math.min(100, st.pctF) + '%"></i></div></div>' +
          '<ul class="diet-list"><li><span>日均热量 / 目标</span><b>' + fmt(st.avgIntake) + ' / ' + fmt(state.goal) + ' kcal</b></li>' +
          '<li><span>餐次分布</span><b>' + MEALS.map(function (m, i) { return m + ' ' + (st.intake ? Math.round(st.mealK[i] / st.intake * 100) : 0) + '%'; }).join(' · ') + '</b></li>' +
          '<li><span>水果蔬菜记录</span><b>' + st.vegCount + ' 条</b></li>' +
          (st.topFoods.length ? '<li><span>吃得最多</span><b>' + st.topFoods.map(function (x) { return esc(x[0]) + ' ' + fmt(x[1]) + ' kcal'; }).join('、') + '</b></li>' : '') +
          '</ul><p class="diet-note">' + esc(dietAdvice(st)) + '</p>'
          : '<p class="muted">本期没有饮食记录，暂无饮食分析。</p>') +
      '</section>' +
      '<section class="card stats-block"><div class="section-head"><h2>减重速度</h2><span class="muted">' + r.short + '</span></div>' +
        (w.ok ? '<p>本期 ' + (w.change > 0 ? '已减 ' : w.change < 0 ? '已增 ' : '保持 ') + '<b>' + Math.abs(w.change).toFixed(1) + ' kg</b>，约 <b>' + Math.abs(w.speed).toFixed(1) + ' kg/周</b>。</p>' : '<p class="muted">还没有足够的体重记录。每次在「我的」保存体重，或直接在下面记：</p>') +
        '<div class="weight-quick"><input id="stats-weight-input" type="number" min="30" max="200" step="0.5" value="' + esc(state.weight) + '" aria-label="今日体重"><span>kg</span><button class="secondary-btn" id="stats-weight-save" type="button">记今日体重</button></div>' +
        '<p class="detail-note">按世界卫生组织建议，每周减 0.5–1 kg 是常见的安全速度。</p>' +
      '</section>';
    $('#stats-content').innerHTML = html;
  }

  // ---------- render: 今日 ----------
  function renderHome() {
    var entries = todayEntries();
    var total = sum(entries, entryKcal);
    var workouts = todayWorkouts();
    var burn = sum(workouts, workoutKcal);
    var net = total - burn;
    var goal = state.goal;
    var pct = Math.max(0, Math.min(100, goal ? net / goal * 100 : 0));

    $('#today-label').textContent = '今天 · ' + dateLabel();
    $('#energy-ring').style.setProperty('--p', pct.toFixed(1));
    $('#energy-total').textContent = fmt(net);
    $('#energy-goal').textContent = fmt(goal);
    $('#energy-rest').textContent = net <= goal
      ? '还可以吃 ' + fmt(goal - net) + ' kcal'
      : '已超出 ' + fmt(net - goal) + ' kcal';
    $('#energy-detail').textContent = '摄入 ' + fmt(total) + ' − 运动 ' + fmt(burn) + ' = 净摄入 ' + fmt(net);
    $('#entry-count').textContent = entries.length + ' 条';
    var mascotLine = $('#mascot-line');
    if (mascotLine) {
      if (!entries.length && !workouts.length) mascotLine.textContent = '今天还没开张，鼠鼠我正盯着你的碗。';
      else if (net < 0) mascotLine.textContent = '净摄入变负了——今天运动量不小，鼠鼠看呆了。';
      else if (net > goal) mascotLine.textContent = '超了 ' + fmt(net - goal) + ' kcal，鼠鼠笑不出来了……';
      else if (net >= goal) mascotLine.textContent = '正好 ' + fmt(goal) + ' kcal，鼠鼠给你盖章。';
      else if (goal - net <= 200) mascotLine.textContent = '只剩 ' + fmt(goal - net) + ' kcal，鼠鼠劝你收手。';
      else mascotLine.textContent = '净摄入 ' + fmt(net) + ' kcal，还剩 ' + fmt(goal - net) + ' kcal。';
    }

    var t = macroTotals(entries), g = macroGoals(goal);
    var rows = [
      ['carbs', '碳水化合物', t.carbs, g.carbs],
      ['prot', '蛋白质', t.protein, g.protein],
      ['fat', '脂肪', t.fat, g.fat]
    ];
    $('#macro-bars').innerHTML = rows.map(function (r) {
      var pc = Math.min(100, r[3] ? r[2] / r[3] * 100 : 0);
      return '<div class="macro-row">' +
        '<div class="macro-head"><span>' + r[1] + '</span><span><b>' + fmt(r[2]) + '</b> / ' + r[3] + ' g</span></div>' +
        '<div class="bar ' + r[0] + (r[2] > r[3] ? ' over' : '') + '"><i style="width:' + pc.toFixed(1) + '%"></i></div>' +
        '</div>';
    }).join('');

    $('#meal-list').innerHTML = MEALS.map(function (meal) {
      var list = entries.filter(function (e) { return e.meal === meal; });
      var mk = sum(list, entryKcal);
      var body = list.length
        ? list.map(function (e) {
            var f = FOOD_BY_ID.get(e.foodId);
            var nm = f ? f.name : (e.name || e.foodId);
            return '<div class="entry" data-entry-id="' + esc(e.id) + '">' +
              '<div><div class="entry-name">' + esc(nm) + '</div>' +
              '<div class="entry-sub">' + esc(e.unitLabel || '') + ' × ' + fmtQty(e.qty) + '</div></div>' +
              '<div class="entry-kcal">' + fmt(entryKcal(e)) + ' kcal ' +
              '<button class="entry-del" type="button" data-del="' + esc(e.id) + '" aria-label="删除这条记录">×</button></div>' +
              '</div>';
          }).join('')
        : '<p class="meal-empty">还没有记录</p>';

      return '<div class="meal-block" data-meal="' + esc(meal) + '">' +
        '<div class="meal-head"><h3>' + meal + '<span class="meal-kcal">' + (mk ? fmt(mk) + ' kcal' : '') + '</span></h3>' +
        '<button class="meal-add" type="button" data-add-meal="' + esc(meal) + '" aria-label="往' + meal + '加食物">＋</button></div>' +
        body + '</div>';
    }).join('');

    $('#workout-summary').textContent = workouts.length
      ? '共 ' + fmt(sum(workouts, function (w) { return Number(w.minutes) || 0; })) + ' 分钟 · ' + fmt(burn) + ' kcal'
      : '今天还没记';
    $('#workout-list').innerHTML = workouts.length
      ? workouts.map(function (w) {
          var ex = EXERCISE_BY_ID.get(w.exerciseId);
          var sub = (Number(w.minutes) || 0) + ' 分钟';
          if (ex) sub += ' · ' + ex.intensity + '强度';
          sub += ' · ' + fmt(w.weight || state.weight) + 'kg';
          return '<div class="entry workout-entry">' +
            '<div><div class="entry-name">' + esc(workoutName(w)) + '</div>' +
            '<div class="entry-sub">' + esc(sub) + '</div></div>' +
            '<div class="entry-kcal">' + fmt(workoutKcal(w)) + ' kcal ' +
            '<button class="entry-del" type="button" data-del-workout="' + esc(w.id) + '" aria-label="删除这条运动">×</button></div>' +
            '</div>';
        }).join('')
      : '<p class="meal-empty">今天还没有运动，去「运动」看看。</p>';

    var qlStatus = $('#quick-log-status');
    if (qlStatus) {
      var wmins = sum(workouts, function (w) { return Number(w.minutes) || 0; });
      qlStatus.textContent = (entries.length || workouts.length)
        ? '今日 ' + entries.length + ' 条 · 运动 ' + fmt(wmins) + ' 分钟'
        : '今天还没记录';
    }
  }

  // ---------- render: 食物搜索 ----------
  var CATEGORIES = ['全部'].concat(Array.from(new Set(allFoods().map(function (f) { return f.category; })).values()));

  function renderChips() {
    $('#category-chips').innerHTML = CATEGORIES.map(function (c) {
      return '<button class="chip' + (ui.category === c ? ' active' : '') + '" type="button" role="tab" data-cat="' + esc(c) + '">' + esc(c) + '</button>';
    }).join('');
  }

  function searchScore(f, q) {
    var terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) return 1;
    var name = (f.name || '').toLowerCase();
    var brand = (f.brand || '').toLowerCase();
    var group = (f.group || '').toLowerCase();
    var cat = (f.category || '').toLowerCase();
    var note = (f.note || '').toLowerCase();
    var s = 0;
    for (var i = 0; i < terms.length; i++) {
      var t = terms[i], ts = 0;
      if (name === t) ts = 120;
      else if (name.indexOf(t) === 0) ts = 90;
      else if (name.indexOf(t) >= 0) ts = 70;
      else if (brand.indexOf(t) >= 0) ts = 45;
      else if (group.indexOf(t) >= 0) ts = 35;
      else if (cat.indexOf(t) >= 0) ts = 25;
      else if (note.indexOf(t) >= 0) ts = 15;
      if (!ts) return 0;
      s += ts;
    }
    return s;
  }

  function allFoods() {
    var seen = {}, out = [];
    FOODS.concat(state.customFoods || []).forEach(function (f) {
      if (!f || !f.id || seen[f.id]) return;
      seen[f.id] = 1; out.push(f);
    });
    return out;
  }

  function getFiltered() {
    var q = ui.query.trim();
    var list = allFoods().filter(function (f) { return ui.category === '全部' || f.category === ui.category; });
    if (q) {
      list = list.map(function (f) { return [f, searchScore(f, q)]; })
        .filter(function (x) { return x[1] > 0; })
        .sort(function (a, b) { return b[1] - a[1]; })
        .map(function (x) { return x[0]; });
    }
    return list;
  }

  function renderFoodList() {
    renderChips();
    var list = getFiltered();
    $('#search-count').textContent = ui.query.trim() || ui.category !== '全部'
      ? '找到 ' + list.length + ' 条'
      : '共 ' + allFoods().length + ' 条 · 点一条看「详细营养成分表」';

    if (!list.length) {
      $('#food-list').innerHTML = '<div class="card" style="text-align:center;color:var(--muted)">找不到「' + esc(ui.query) + '」。<br>换个词试试，比如「米饭」「鸡胸肉」「奶茶」。</div>';
      return;
    }

    $('#food-list').innerHTML = list.map(function (f) {
      var sub = [f.brand, f.spec, f.group].filter(Boolean).join(' · ') || f.category;
      return '<button class="food-item" type="button" data-food-id="' + esc(f.id) + '">' +
        '<span style="min-width:0">' +
          '<span class="food-name">' + esc(f.name) + (f.usda ? '<span class="tag usda">USDA</span>' : '') + '</span>' +
          '<span class="food-sub" style="display:block">' + esc(sub) + '</span>' +
        '</span>' +
        '<span class="food-kcal"><b>' + fmt(f.kcal) + '</b><span>kcal / ' + esc(f.kcal_per) + '</span></span>' +
        '</button>';
    }).join('');
  }

  // ---------- render: 运动 ----------
  var EXERCISE_CATEGORIES = ['全部'].concat(Array.from(new Set(EXERCISES.map(function (e) { return e.category; }))));
  var EXERCISE_INTENSITIES = ['全部', '低', '中', '高'];
  var INTENSITY_DESC = {
    '低': '体感轻松，呼吸平稳，可以正常唱歌说话（< 3.0 MET）。',
    '中': '呼吸明显加快，能说完整句子，但不能唱歌（3.0–5.9 MET）。',
    '高': '呼吸急促，只能说几个字就喘（≥ 6.0 MET）。'
  };

  function intensityClass(v) { return v === '低' ? 'low' : (v === '高' ? 'high' : 'mid'); }

  function renderExerciseChips() {
    $('#exercise-category-chips').innerHTML = EXERCISE_CATEGORIES.map(function (c) {
      return '<button class="chip' + (ui.exCategory === c ? ' active' : '') + '" type="button" role="tab" data-ex-cat="' + esc(c) + '">' + esc(c) + '</button>';
    }).join('');
    $('#exercise-intensity-chips').innerHTML = EXERCISE_INTENSITIES.map(function (v) {
      return '<button class="chip' + (ui.exIntensity === v ? ' active' : '') + '" type="button" role="tab" data-ex-intensity="' + esc(v) + '">' + (v === '全部' ? '全部强度' : v + '强度') + '</button>';
    }).join('');
  }

  function exerciseSearchScore(e, q) {
    var terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) return 1;
    var name = (e.name || '').toLowerCase();
    var cat = (e.category || '').toLowerCase();
    var desc = (e.desc || '').toLowerCase();
    var s = 0;
    for (var i = 0; i < terms.length; i++) {
      var t = terms[i], ts = 0;
      if (name === t) ts = 120;
      else if (name.indexOf(t) === 0) ts = 90;
      else if (name.indexOf(t) >= 0) ts = 70;
      else if (cat.indexOf(t) >= 0) ts = 35;
      else if (desc.indexOf(t) >= 0) ts = 15;
      if (!ts) return 0;
      s += ts;
    }
    return s;
  }

  function getFilteredExercises() {
    var q = ui.exQuery.trim();
    var list = EXERCISES.filter(function (e) {
      return (ui.exCategory === '全部' || e.category === ui.exCategory) &&
        (ui.exIntensity === '全部' || e.intensity === ui.exIntensity);
    });
    if (q) {
      list = list.map(function (e) { return [e, exerciseSearchScore(e, q)]; })
        .filter(function (x) { return x[1] > 0; })
        .sort(function (a, b) { return b[1] - a[1]; })
        .map(function (x) { return x[0]; });
    }
    return list;
  }

  function renderExerciseList() {
    renderExerciseChips();
    var list = getFilteredExercises();
    $('#exercise-count').textContent = ui.exQuery.trim() || ui.exCategory !== '全部' || ui.exIntensity !== '全部'
      ? '找到 ' + list.length + ' 条'
      : '共 ' + EXERCISES.length + ' 条 · 点一条看强度与详细消耗';
    if (!list.length) {
      $('#exercise-list').innerHTML = '<div class="card" style="text-align:center;color:var(--muted)">找不到「' + esc(ui.exQuery) + '」。<br>换个词试试，比如「跑步」「跳绳」「游泳」。</div>';
      return;
    }
    $('#exercise-list').innerHTML = list.map(function (e) {
      return '<button class="food-item exercise-item" type="button" data-exercise-id="' + esc(e.id) + '">' +
        '<span style="min-width:0">' +
          '<span class="food-name">' + esc(e.name) + '<span class="tag intensity-tag ' + intensityClass(e.intensity) + '">' + esc(e.intensity) + '强度</span></span>' +
          '<span class="food-sub" style="display:block">' + esc(e.category) + ' · MET ' + fmt(e.met) + '</span>' +
        '</span>' +
        '<span class="food-kcal"><b>' + fmt(calcExerciseKcal(e, 30)) + '</b><span>kcal / 30 分钟 · ' + fmt(state.weight) + 'kg</span></span>' +
        '</button>';
    }).join('');
  }

  // ---------- detail sheet ----------
  function openDetail(foodId, meal) {
    var f = FOOD_BY_ID.get(foodId);
    if (!f) return;
    ui.exDetail = null;
    ui.detail = { foodId: foodId, portionIndex: getPortions(f).length > 1 ? 0 : 0, qty: 1, meal: meal || ui.pendingMeal || '早餐' };
    if (meal) ui.pendingMeal = meal;
    $('#detail-sheet').innerHTML = detailHTML(f, ui.detail);
    $('#overlay').classList.remove('hidden');
    document.body.style.overflow = 'hidden';
  }

  function closeDetail() {
    ui.detail = null;
    ui.exDetail = null;
    $('#overlay').classList.add('hidden');
    document.body.style.overflow = '';
  }

  // USDA 完整营养表：字段名 / 显示名 / 单位 / NRV 参考值（GB 28050 营养素参考值）
  var NUTRIENT_GROUPS = [
    ['核心营养', [
      ['energy_kcal', '热量', 'kcal', 2000],
      ['protein_g', '蛋白质', 'g', 60],
      ['fat_g', '脂肪', 'g', 60],
      ['saturated_fat_g', '饱和脂肪酸', 'g', 20],
      ['trans_fat_g', '反式脂肪酸', 'g', 0],
      ['monounsaturated_fat_g', '单不饱和脂肪酸', 'g', 0],
      ['polyunsaturated_fat_g', '多不饱和脂肪酸', 'g', 0],
      ['cholesterol_mg', '胆固醇', 'mg', 300],
      ['carbohydrate_g', '碳水化合物', 'g', 300],
      ['sugars_g', '糖', 'g', 0],
      ['fiber_g', '膳食纤维', 'g', 25],
      ['sodium_mg', '钠', 'mg', 2000]
    ]],
    ['矿物质', [
      ['calcium_mg', '钙', 'mg', 800],
      ['iron_mg', '铁', 'mg', 15],
      ['zinc_mg', '锌', 'mg', 15],
      ['magnesium_mg', '镁', 'mg', 330],
      ['phosphorus_mg', '磷', 'mg', 700],
      ['potassium_mg', '钾', 'mg', 2000],
      ['copper_mg', '铜', 'mg', 1.5],
      ['manganese_mg', '锰', 'mg', 4.5],
      ['selenium_ug', '硒', 'μg', 50]
    ]],
    ['维生素', [
      ['vitamin_a_ug', '维生素 A', 'μg RE', 800],
      ['vitamin_c_mg', '维生素 C', 'mg', 100],
      ['vitamin_d_ug', '维生素 D', 'μg', 10],
      ['vitamin_e_mg', '维生素 E', 'mg α-TE', 14],
      ['vitamin_k_ug', '维生素 K', 'μg', 80],
      ['thiamin_mg', '维生素 B1', 'mg', 1.4],
      ['riboflavin_mg', '维生素 B2', 'mg', 1.4],
      ['niacin_mg', '烟酸', 'mg', 15],
      ['pantothenic_acid_mg', '泛酸', 'mg', 5],
      ['vitamin_b6_mg', '维生素 B6', 'mg', 1.4],
      ['folate_dfe_ug', '叶酸', 'μg DFE', 400],
      ['vitamin_b12_ug', '维生素 B12', 'μg', 2.4],
      ['choline_mg', '胆碱', 'mg', 0]
    ]],
    ['其他', [
      ['water_g', '水分', 'g', 0],
      ['alcohol_g', '酒精', 'g', 0],
      ['caffeine_mg', '咖啡因', 'mg', 0]
    ]]
  ];

  function fmtNutr(v) {
    var n = num(v);
    if (n == null) return '—';
    if (n === 0) return '0';
    if (Math.abs(n) < 0.01) return String(n).slice(0, 6);
    if (Math.abs(n) < 1) return String(Math.round(n * 100) / 100);
    return fmt(n);
  }

  function fullNutritionHTML(f) {
    if (!f.usda_detail) return '';
    var count = 0;
    var body = '';
    NUTRIENT_GROUPS.forEach(function (g) {
      var rows = [];
      g[1].forEach(function (r) {
        var v = num(f.usda_detail[r[0]]);
        if (v == null) return;
        count++;
        var pct = r[3] ? Math.round(v / r[3] * 100) + '%' : '—';
        rows.push('<tr><td>' + esc(r[1]) + '</td><td>' + fmtNutr(v) + ' ' + esc(r[2]) + '</td><td>' + pct + '</td></tr>');
      });
      if (rows.length) body += '<tbody><tr class="nutri-group"><th colspan="3">' + g[0] + '</th></tr>' + rows.join('') + '</tbody>';
    });
    var srcLabel = f.data_source || 'USDA';
    return '<details class="nutri-details"><summary><b>查看完整营养表</b> <span class="muted">' + count + ' 项 · ' + srcLabel + ' ' + esc(perText(f)) + '</span></summary>' +
      '<table class="nutri-table nutri-full"><thead><tr><th>营养素</th><th>' + esc(perText(f)) + '</th><th>NRV%</th></tr></thead>' + body + '</table>' +
      '<p class="detail-note">NRV% = 营养素参考值百分比（按 2000 kcal 膳食计）；「—」= 该食物没有这项数据。</p></details>';
  }

  function detailHTML(f, d) {
    var portions = getPortions(f);
    var p = portions[d.portionIndex] || portions[0];
    var qty = Number(d.qty) || 1;
    var calc = (p.kcal || 0) * qty;
    var pc = getPieceInfo(f);
    var byPiece = !!pc;
    var ratio = byPiece ? qty / pc.count : qty;

    var sub = [f.brand, f.category, f.spec, f.group].filter(Boolean).join(' · ');
    var h = '<div class="sheet-top"><div><h2 id="detail-title">' + esc(f.name) + '</h2>' +
      '<p class="detail-sub">' + esc(sub) + '</p></div>' +
      '<button class="sheet-close" type="button" aria-label="关闭">✕</button></div>';

    if (f.image_url) h += '<img class="detail-cover" src="' + esc(f.image_url) + '" alt="" loading="lazy" onerror="this.remove()">';
    h += '<div class="detail-hero"><b>' + fmt(f.kcal) + '</b><span>kcal / ' + esc(f.kcal_per) + '</span></div>';
    if (f.kcal_per_serving != null && f.kcal_per !== '份') h += '<p class="detail-note">' + esc(f.spec || '整份') + ' 整份 = ' + fmt(f.kcal_per_serving) + ' kcal</p>';
    if (f.note) h += '<p class="detail-note">备注：' + esc(f.note) + '</p>';

    // 原表三大项
    var macro = [];
    if (num(f.protein_g) != null) macro.push(['蛋白质', f.protein_g, 'g']);
    if (num(f.fat_g) != null) macro.push(['脂肪', f.fat_g, 'g']);
    if (num(f.carbs_g) != null) macro.push(['碳水化合物', f.carbs_g, 'g']);
    h += '<h3 class="nutri-title">营养成分 <span class="muted">原表 · ' + esc(perText(f)) + '</span></h3>';
    if (macro.length) {
      h += '<table class="nutri-table">' + macro.map(function (r) {
        return '<tr><td>' + r[0] + '</td><td>' + fmt(r[1]) + ' ' + r[2] + '</td></tr>';
      }).join('') + '</table>';
    } else {
      h += '<p class="muted">原表没有这条的三大营养素数据（只有热量）。</p>';
    }
    if (f.alcohol) h += '<p class="detail-note">酒精度：' + esc(f.alcohol) + '</p>';

    // 详细营养（每 100g）
    if (f.off_detail) {
      h += '<h3 class="nutri-title">Open Food Facts 详细营养 <span class="muted">每 100g</span></h3>' +
        '<div class="nutri-block"><p class="usda-desc">来源：<a href="' + esc(f.source_url) + '" target="_blank" rel="noopener">Open Food Facts</a>' +
        ' · 条码 ' + esc(f.barcode) + ' · 志愿者共建数据，可能不全</p>' + fullNutritionHTML(f) + '</div>';
    } else if (f.label_detail) {
      h += '<h3 class="nutri-title">包装标签详细营养 <span class="muted">' + esc(perText(f)) + '</span></h3>' +
        '<div class="nutri-block"><p class="usda-desc">来源：' + esc(f.data_source || '包装标签补录') +
        ' · 条码 ' + esc(f.barcode) + ' · 按包装背面营养成分表录入</p>' + fullNutritionHTML(f) + '</div>';
    } else if (f.data_source === '家常炒菜估算') {
      h += '<h3 class="nutri-title">家常炒菜估算 <span class="muted">1 份约 300g</span></h3>' +
        '<div class="nutri-block"><p class="usda-desc">按常见家常做法估算，含烹调用油；不是检测值，实际随用油量浮动 ±20%。</p></div>';
    } else if (f.data_source === '禽肉估算') {
      h += '<h3 class="nutri-title">禽肉熟食估算 <span class="muted">1 个</span></h3>' +
        '<div class="nutri-block"><p class="usda-desc">按常见禽肉熟食做法估算，含调味/烹调用油；不是检测值，实际随大小和做法浮动 ±20%。</p></div>';
    } else {
      h += '<h3 class="nutri-title">USDA 详细营养 <span class="muted">每 100g</span></h3>';
      if (f.usda) {
        var rows = [
          ['钙', f.calcium_mg, 'mg'], ['铁', f.iron_mg, 'mg'], ['维生素 C', f.vitc_mg, 'mg'],
          ['膳食纤维', f.fiber_g, 'g'], ['钠', f.sodium_mg, 'mg']
        ];
        h += '<div class="nutri-block"><p class="usda-desc">' + esc(f.usda.description || '') +
          ' · ' + esc(f.usda.dataType || '') + ' · fdcId ' + esc(f.usda.fdcId) + '</p>' +
          '<table class="nutri-table"><tbody>' + rows.map(function (r) {
            return '<tr><td>' + r[0] + '</td><td>' + (num(r[1]) != null ? fmt(r[1]) + ' ' + r[2] : '—') + '</td></tr>';
          }).join('') + '</tbody></table>' +
          '<p class="detail-note warn">以上是 USDA 每 100g 标准值，不是这一份的量。</p>' + fullNutritionHTML(f) + '</div>';
      } else {
        h += '<p class="muted">这条还没有 USDA 详细营养。</p>';
      }
    }

    // 份量 & 餐次
    h += '<div class="portion"><h3>吃多少' + (byPiece ? ' <span class="muted">按' + esc(pc.unit) + '算</span>' : '') + '</h3><div class="portion-opts">' + portions.map(function (o, i) {
      return '<button class="portion-opt' + (i === d.portionIndex ? ' active' : '') + '" type="button" data-portion="' + i + '">' +
        esc(o.label) + ' · ' + fmt(o.kcal) + ' kcal</button>';
    }).join('') + '</div>' +
      (byPiece ? '<p class="detail-note piece-hint">' + (pc.count > 1 ? '这一份共 ' + pc.count + ' ' + esc(pc.unit) + '，' : '') + '1 ' + esc(pc.unit) + ' ≈ ' + fmt(f.kcal / pc.count) + ' kcal。在下面填「吃几' + esc(pc.unit) + '」自动算。</p>' : '') +
      '</div>';

    var macroCalc = '';
    if (num(f.protein_g) != null) macroCalc += ' · 蛋白质 <span id="calc-protein">' + fmt(f.protein_g * ratio) + '</span>g';
    if (num(f.fat_g) != null) macroCalc += ' · 脂肪 <span id="calc-fat">' + fmt(f.fat_g * ratio) + '</span>g';
    if (num(f.carbs_g) != null) macroCalc += ' · 碳水 <span id="calc-carbs">' + fmt(f.carbs_g * ratio) + '</span>g';

    var qtyMin = byPiece ? 1 : 0.25;
    var qtyStep = byPiece ? 1 : 0.25;
    h += '<div class="qty-row">' +
      '<button class="qty-btn" type="button" data-qty="-1" aria-label="减少">−</button>' +
      '<input class="qty-input" id="qty-input" type="number" min="' + qtyMin + '" max="99" step="' + qtyStep + '" value="' + qty + '" aria-label="' + (byPiece ? '吃几' + esc(pc.unit) : '份数') + '">' +
      '<button class="qty-btn" type="button" data-qty="1" aria-label="增加">＋</button>' +
      '<span class="calc-line" style="margin:0 0 0 4px">≈ <b id="calc-kcal">' + fmt(calc) + '</b> kcal' + macroCalc + '</span></div>';

    h += '<div class="meal-opts">' + MEALS.map(function (m) {
      return '<button class="meal-opt' + (d.meal === m ? ' active' : '') + '" type="button" data-meal-opt="' + m + '">' + m + '</button>';
    }).join('') + '</div>';

    h += '<button class="primary-btn sheet-add" id="sheet-add" type="button">加入' + d.meal + ' · ' + fmt(calc) + ' kcal</button>';
    return h;
  }

  function refreshDetail() {
    if (!ui.detail) return;
    var f = FOOD_BY_ID.get(ui.detail.foodId);
    if (!f) return;
    $('#detail-sheet').innerHTML = detailHTML(f, ui.detail);
  }

  function addFromDetail() {
    if (!ui.detail) return;
    var f = FOOD_BY_ID.get(ui.detail.foodId);
    var portions = getPortions(f);
    var p = portions[ui.detail.portionIndex] || portions[0];
    var qty = Number(ui.detail.qty) || 1;
    var meal = ui.detail.meal;
    state.entries.push({
      id: uid(), date: todayStr(), meal: meal, foodId: f.id,
      qty: qty, unitKcal: p.kcal, unitLabel: p.label
    });
    saveState();
    closeDetail();
    switchTab('home');
    renderHome();
    showToast('已加入' + meal + ' · ' + fmt(p.kcal * qty) + ' kcal');
  }

  // ---------- 运动详情 & 记录 ----------
  function openExerciseDetail(exerciseId) {
    var e = EXERCISE_BY_ID.get(exerciseId);
    if (!e) return;
    ui.detail = null;
    ui.exDetail = { exerciseId: exerciseId, minutes: 30 };
    $('#detail-sheet').innerHTML = exerciseDetailHTML(e, ui.exDetail);
    $('#overlay').classList.remove('hidden');
    document.body.style.overflow = 'hidden';
  }

  function exerciseDetailHTML(e, d) {
    var minutes = Number(d.minutes) || 30;
    var weight = Number(state.weight) || 60;
    var kcal = exerciseKcalAt(e, minutes, weight);
    var h = '<div class="sheet-top"><div><h2 id="detail-title">' + esc(e.name) + '</h2>' +
      '<p class="detail-sub">' + esc(e.category) + ' · ' + esc(e.intensity) + '强度 · MET ' + fmt(e.met) + '</p></div>' +
      '<button class="sheet-close" type="button" aria-label="关闭">✕</button></div>';

    h += '<div class="detail-hero"><b id="ex-calc-kcal">' + fmt(kcal) + '</b><span id="ex-calc-sub">kcal / ' + fmt(minutes) + ' 分钟 · ' + fmt(weight) + 'kg</span></div>';
    h += '<div class="intensity-box ' + intensityClass(e.intensity) + '"><strong>' + esc(e.intensity) + '强度 · ' + fmt(e.met) + ' MET</strong><p>' + esc(INTENSITY_DESC[e.intensity] || '') + '</p></div>';
    h += '<p class="detail-note">' + esc(e.desc) + '</p>';
    h += '<p class="detail-note">来源：2024 Adult Compendium of Physical Activities · 活动编号 ' + esc(e.compendiumCode) + '</p>';

    h += '<h3 class="nutri-title">消耗参考 <span class="muted">按体重 × 时长</span></h3>';
    h += '<table class="nutri-table"><thead><tr><th>体重</th><th>15 分钟</th><th>30 分钟</th><th>60 分钟</th></tr></thead><tbody>';
    [50, 60, 70, 80].forEach(function (w) {
      h += '<tr><td>' + w + 'kg</td><td>' + fmt(exerciseKcalAt(e, 15, w)) + ' kcal</td><td>' + fmt(exerciseKcalAt(e, 30, w)) + ' kcal</td><td>' + fmt(exerciseKcalAt(e, 60, w)) + ' kcal</td></tr>';
    });
    h += '</tbody></table>';
    h += '<p class="detail-note">估算公式：MET × 体重(kg) × 时长(小时)。这是总消耗（含静息代谢），实际因年龄、体脂、动作效率有 ±10–20% 差异。</p>';

    h += '<div class="portion"><h3>运动多久</h3><div class="portion-opts">' + [15, 30, 45, 60].map(function (m) {
      return '<button class="portion-opt' + (minutes === m ? ' active' : '') + '" type="button" data-ex-min="' + m + '">' + m + ' 分钟</button>';
    }).join('') + '</div></div>';
    h += '<div class="qty-row">' +
      '<button class="qty-btn" type="button" data-ex-step="-5" aria-label="减少 5 分钟">−</button>' +
      '<input class="qty-input" id="ex-minutes-input" type="number" min="1" max="600" step="5" value="' + minutes + '" aria-label="运动分钟数">' +
      '<button class="qty-btn" type="button" data-ex-step="5" aria-label="增加 5 分钟">＋</button>' +
      '<span class="calc-line" style="margin:0 0 0 4px">≈ <b id="ex-calc-kcal2">' + fmt(kcal) + '</b> kcal</span></div>';
    h += '<button class="primary-btn sheet-add" id="sheet-add-exercise" type="button">加入今日运动 · ' + fmt(kcal) + ' kcal</button>';
    return h;
  }

  function refreshExerciseDetail() {
    if (!ui.exDetail) return;
    var e = EXERCISE_BY_ID.get(ui.exDetail.exerciseId);
    if (!e) return;
    $('#detail-sheet').innerHTML = exerciseDetailHTML(e, ui.exDetail);
  }

  function updateExerciseCalc() {
    if (!ui.exDetail) return;
    var e = EXERCISE_BY_ID.get(ui.exDetail.exerciseId);
    if (!e) return;
    var minutes = Number(ui.exDetail.minutes) || 0;
    var kcal = calcExerciseKcal(e, minutes);
    var top = document.querySelector('#ex-calc-kcal');
    if (top) top.textContent = fmt(kcal);
    var bottom = document.querySelector('#ex-calc-kcal2');
    if (bottom) bottom.textContent = fmt(kcal);
    var sub = document.querySelector('#ex-calc-sub');
    if (sub) sub.textContent = 'kcal / ' + fmt(minutes) + ' 分钟 · ' + fmt(state.weight) + 'kg';
    var btn = document.querySelector('#sheet-add-exercise');
    if (btn) btn.textContent = '加入今日运动 · ' + fmt(kcal) + ' kcal';
  }

  function addExerciseFromDetail() {
    if (!ui.exDetail) return;
    var e = EXERCISE_BY_ID.get(ui.exDetail.exerciseId);
    if (!e) return;
    var minutes = Math.max(1, Math.round(Number(ui.exDetail.minutes) || 0));
    var kcal = calcExerciseKcal(e, minutes);
    state.workouts.push({
      id: uid(), date: todayStr(), exerciseId: e.id, name: e.name,
      minutes: minutes, kcal: kcal, weight: state.weight
    });
    saveState();
    closeDetail();
    switchTab('home');
    renderHome();
    showToast('已记运动：' + e.name + ' ' + minutes + ' 分钟 · ' + fmt(kcal) + ' kcal');
  }

  // ---------- toast ----------
  var toastTimer = null;
  function showToast(msg) {
    var t = $('#toast');
    t.textContent = msg;
    t.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.add('hidden'); }, 1800);
  }

  // ---------- tabs ----------
  function switchTab(tab) {
    if (ui.tab === 'scan' && tab !== 'scan') stopScanCamera();
    ui.tab = tab;
    ['home', 'food', 'exercise', 'stats', 'community', 'me', 'skin', 'scan'].forEach(function (x) {
      $('#view-' + x).classList.toggle('hidden', x !== tab);
    });
    var quickDock = $('#quick-log-dock');
    if (quickDock) quickDock.classList.toggle('hidden', tab !== 'home');
    $$('.tabbar .tab').forEach(function (b) { b.classList.toggle('active', b.dataset.tab === tab); });
    if (tab === 'home') renderHome();
    if (tab === 'food') renderFoodList();
    if (tab === 'exercise') renderExerciseList();
    if (tab === 'stats') renderStats();
    if (tab === 'community') renderCommunity();
    if (tab === 'me') renderMe();
    if (tab === 'skin') renderSkinCenter();
    if (tab === 'scan') renderScan();
    window.scrollTo(0, 0);
  }

  function renderMe() {
    $('#goal-input').value = state.goal;
    $('#weight-input').value = state.weight;
    $('#weight-hint').textContent = '当前 ' + state.weight + ' kg。改体重只影响之后的运动消耗估算；已记的记录保留当时体重。';
    var g = macroGoals(state.goal);
    $('#macro-carbs-input').value = g.carbs;
    $('#macro-protein-input').value = g.protein;
    $('#macro-fat-input').value = g.fat;
    var macroKcal = g.carbs * 4 + g.protein * 4 + g.fat * 9;
    $('#macro-goal-hint').textContent = (state.macroGoals ? '自定义目标' : '自动：按每日热量 50% / 20% / 30% 换算') +
      ' · 三大营养素折合约 ' + fmt(macroKcal) + ' kcal（每日目标 ' + fmt(state.goal) + ' kcal）';
    var cs = $('#current-skin-name');
    if (cs) cs.textContent = skinName(state.skin);
  }

  function skinName(id) {
    for (var i = 0; i < SKINS.length; i++) if (SKINS[i].id === id) return SKINS[i].name;
    return '薄荷晨光';
  }

  function applySkin() {
    var id = normalizeSkin(state.skin);
    document.documentElement.setAttribute('data-skin', id);
    var sk = null;
    SKINS.forEach(function (s) { if (s.id === id) sk = s; });
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta && sk) meta.setAttribute('content', sk.colors[0]);
  }

  function renderSkinCenter() {
    $('#skin-grid').innerHTML = SKINS.map(function (s) {
      return '<button class="skin-card' + (s.id === state.skin ? ' active' : '') + '" type="button" data-skin-id="' + s.id + '">' +
        '<div class="skin-preview">' + s.colors.map(function (c) { return '<i style="background:' + c + '"></i>'; }).join('') + '</div>' +
        '<div class="skin-name">' + esc(s.name) + (s.id === state.skin ? '<small>使用中</small>' : '') + '</div>' +
        '<div class="skin-desc">' + esc(s.desc) + '</div></button>';
    }).join('');
  }

  // ---------- 社区 · 每日知识百科 ----------
  function dailyKnowledge() {
    if (!KNOWLEDGE.length) return [];
    var seed = Number(todayStr().replace(/-/g, '')) % KNOWLEDGE.length;
    var out = [];
    for (var i = 0; i < Math.min(3, KNOWLEDGE.length); i++) out.push(KNOWLEDGE[(seed + i * 7) % KNOWLEDGE.length]);
    return out;
  }

  // 社区改为大图卡片：每篇内容配一张本地 SVG 封面。个别文章用更贴题的封面，
  // 其余按分类兜底；所有图片都随站点发布，不依赖外链图床。
  var COMMUNITY_ART_BY_ID = {
    'k-003': 'label', 'k-004': 'bubbletea', 'k-010': 'strength',
    'k-015': 'water', 'k-016': 'sleep', 'p-004': 'community'
  };
  var COMMUNITY_ART_BY_CAT = {
    '饮食': 'diet', '运动': 'exercise', '健康': 'health', '减重': 'weight',
    '营养': 'nutrition', '公告': 'community'
  };
  function communityArt(k) {
    var name = COMMUNITY_ART_BY_ID[k.id] || COMMUNITY_ART_BY_CAT[k.category] || 'community';
    return 'assets/community/cover-' + name + '.svg';
  }
  function communityPostArt(p) {
    return (p.image && String(p.image).trim()) || communityArt(p);
  }

  function renderCommunity() {
    var now = new Date();
    $('#knowledge-date').textContent = '每日更新 · ' + (now.getMonth() + 1) + '月' + now.getDate() + '日';
    var cats = ['全部'];
    KNOWLEDGE.forEach(function (k) { if (cats.indexOf(k.category) < 0) cats.push(k.category); });
    var daily = dailyKnowledge();
    var lead = daily[0];
    var dailyHTML = '<section class="daily-card">' +
      '<div class="section-head"><h2>今日更新</h2><span class="muted">每天 00:00 换一批 · 今日精选</span></div>' +
      (lead ? '<details class="daily-lead"><summary>' +
        '<span class="daily-lead-photo"><img src="' + communityArt(lead) + '" alt=""></span>' +
        '<span class="daily-lead-copy"><span class="kb-cat">' + esc(lead.category) + '</span>' +
          '<b>' + esc(lead.title) + '</b><span class="daily-lead-sum">' + esc(lead.summary) + '</span>' +
          '<span class="daily-read">展开读全文 ↓</span></span></summary>' +
        '<div class="daily-lead-body"><p class="kb-body">' + esc(lead.body) + '</p>' +
          '<p class="kb-source">来源：' + esc(lead.source) + ' · 约 ' + (lead.mins || 2) + ' 分钟</p></div></details>' : '') +
      '<div class="daily-pair">' + daily.slice(1).map(function (k) {
        return '<details class="daily-pick"><summary>' +
          '<span class="daily-pick-photo"><img src="' + communityArt(k) + '" alt=""></span>' +
          '<span class="daily-pick-copy"><span class="kb-cat">' + esc(k.category) + '</span>' +
            '<b>' + esc(k.title) + '</b><span class="kb-summary">' + esc(k.summary) + '</span></span></summary>' +
          '<div class="daily-pick-body"><p class="kb-body">' + esc(k.body) + '</p>' +
            '<p class="kb-source">来源：' + esc(k.source) + ' · 约 ' + (k.mins || 2) + ' 分钟</p></div></details>';
      }).join('') + '</div></section>';
    var list = KNOWLEDGE.filter(function (k) { return ui.communityCat === '全部' || k.category === ui.communityCat; });
    var shown = ui.communityShowAll ? list : list.slice(0, 8);
    var listHTML = '<section class="stats-block"><div class="section-head"><h2>知识百科</h2><span class="muted">共 ' + KNOWLEDGE.length + ' 篇 · 双列图文</span></div>' +
      '<div class="kb-chips">' + cats.map(function (c) {
        return '<button class="kb-chip' + (ui.communityCat === c ? ' active' : '') + '" type="button" data-kb-cat="' + esc(c) + '">' + esc(c) + '</button>';
      }).join('') + '</div>' +
      '<div class="kb-grid">' + shown.map(function (k) {
        return '<details class="kb-item"><summary>' +
          '<span class="kb-cover"><img src="' + communityArt(k) + '" alt="">' +
            '<span class="kb-cover-tag">' + esc(k.category) + '</span></span>' +
          '<span class="kb-copy"><b>' + esc(k.title) + '</b><span class="kb-summary">' + esc(k.summary) + '</span>' +
            '<span class="kb-time">' + (k.mins || 2) + ' 分钟 · 点开看全文</span></span></summary>' +
          '<div class="kb-expanded"><p class="kb-body">' + esc(k.body) + '</p>' +
            '<p class="kb-source">来源：' + esc(k.source) + ' · 约 ' + (k.mins || 2) + ' 分钟</p></div></details>';
      }).join('') + '</div>' +
      (list.length > 8 ? '<button class="community-more" id="community-more" type="button">' +
        (ui.communityShowAll ? '收起，只看前 8 篇 ↑' : '展开全部 ' + list.length + ' 篇 ↓') + '</button>' : '') +
      '</section>';
    var allPosts = COMMUNITY_SEED.concat(state.communityPosts || []);
    allPosts.sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); });
    var postsHTML = '<section class="stats-block"><div class="section-head"><h2>社区分享</h2><span class="muted">' + allPosts.length + ' 条 · 大图分享</span></div>' +
      allPosts.map(function (p) {
        var liked = state.communityLikes.indexOf(p.id) >= 0;
        var likes = (Number(p.likes) || 0) + (liked ? 1 : 0);
        return '<article class="community-post"><div class="post-cover"><img src="' + esc(communityPostArt(p)) + '" alt="">' +
          '<span class="post-cover-tag">' + esc(p.category || '分享') + '</span></div>' +
          '<div class="post-content"><div class="post-head"><span class="post-author"><span class="post-avatar">' + esc((p.author || '匿').slice(0, 1)) + '</span>' +
            '<b>' + esc(p.author || '匿名') + '</b><span> · ' + esc(dateCN(p.date)) + '</span></span>' +
            (p.mine ? '<button class="post-del" type="button" data-del-post="' + esc(p.id) + '">删除</button>' : '') + '</div>' +
          '<div class="post-title">' + esc(p.title) + '</div><p class="post-body">' + esc(p.body) + '</p>' +
          (p.source ? '<p class="kb-source">来源：' + esc(p.source) + '</p>' : '') +
          '<div class="post-actions"><button class="post-like' + (liked ? ' liked' : '') + '" type="button" data-like-post="' + esc(p.id) + '">' + (liked ? '♥' : '♡') + ' ' + likes + '</button></div></div></article>';
      }).join('') + '</section>';
    var uploadHTML = '<section class="card community-upload">' +
      '<div class="section-head"><h2>上传知识</h2><span class="muted">发图文 · 存在本机</span></div>' +
      '<p class="upload-lead">把你的饮食、运动、健康小妙招写成一张图文卡片，分享给社区。</p>' +
      '<input id="community-upload-title" type="text" maxlength="60" placeholder="标题：分享一个饮食 / 运动 / 健康小知识">' +
      '<div class="upload-row"><select id="community-upload-cat" aria-label="分类"><option>饮食</option><option>运动</option><option>健康</option><option>营养</option><option>减重</option></select>' +
      '<input id="community-upload-source" type="text" placeholder="来源（可选）"></div>' +
      '<input id="community-upload-image" type="text" placeholder="封面图片链接（可选，留空自动配图）">' +
      '<textarea id="community-upload-body" rows="3" placeholder="写下你的小知识…"></textarea>' +
      '<button class="primary-btn" id="community-upload-submit" type="button">发布到社区</button>' +
      '<p class="hint">上传内容只保存在这台设备的浏览器里。</p></section>';
    $('#community-content').innerHTML = dailyHTML + listHTML + postsHTML + uploadHTML;
  }

  // ---------- 扫码录入 ----------
  var OFF_API = 'https://world.openfoodfacts.org/api/v2/product/';
  var scanLookupToken = 0;
  var scanLastCode = '';

  function setScanStatus(msg) {
    var el = $('#scan-status');
    if (el) el.textContent = msg;
  }

  function normalizeBarcode(raw) {
    var code = String(raw == null ? '' : raw).replace(/\s+/g, '');
    return /^\d{8,14}$/.test(code) ? code : '';
  }

  function showScanManualForm(code) {
    var form = $('#scan-manual-form');
    if (!form) return;
    form.classList.remove('hidden');
    var toggle = $('#scan-manual-toggle');
    if (toggle) toggle.textContent = '收起补录表单';
    if (code) {
      var c = normalizeBarcode(code);
      if (c && $('#manual-barcode')) $('#manual-barcode').value = c;
    }
    if (form.scrollIntoView) { try { form.scrollIntoView({ block: 'nearest' }); } catch (e) {} }
  }

  function toggleScanManualForm() {
    var form = $('#scan-manual-form');
    if (!form) return;
    if (form.classList.contains('hidden')) showScanManualForm('');
    else {
      form.classList.add('hidden');
      var toggle = $('#scan-manual-toggle');
      if (toggle) toggle.textContent = '＋ 按包装标签补录';
    }
  }

  function manualNum(id) {
    var raw = (($('#' + id) && $('#' + id).value) || '').trim();
    if (raw === '') return null;
    var v = Number(raw);
    return isFinite(v) && v >= 0 ? v : NaN;
  }

  function addUserFoodFromLabel() {
    var code = normalizeBarcode($('#manual-barcode').value);
    var name = ($('#manual-name').value || '').trim();
    var kcal = manualNum('manual-kcal');
    var protein = manualNum('manual-protein'), fat = manualNum('manual-fat'), carbs = manualNum('manual-carbs'), sodium = manualNum('manual-sodium');
    if (!code) { showToast('请输入 8–14 位数字条码'); return; }
    if (!name) { showToast('请填商品名称'); return; }
    if (kcal == null || isNaN(kcal) || kcal <= 0) { showToast('请填每 100g 的能量 kcal'); return; }
    if ([protein, fat, carbs, sodium].some(function (v) { return v !== null && isNaN(v); })) { showToast('营养数字要填 0 或正数'); return; }
    var basis = $('#manual-basis').value === '100ml' ? '100ml' : '100g';
    var id = 'user-' + code;
    var d = { energy_kcal: round1(kcal) };
    if (protein != null) d.protein_g = round1(protein);
    if (fat != null) d.fat_g = round1(fat);
    if (carbs != null) d.carbohydrate_g = round1(carbs);
    if (sodium != null) d.sodium_mg = round1(sodium);
    var f = {
      id: id, name: name, brand: ($('#manual-brand').value || '').trim(), category: '扫码商品', group: '我的补录',
      spec: ($('#manual-spec').value || '').trim() || basis, barcode: code, kcal: round1(kcal), kcal_per: basis,
      protein_g: protein == null ? null : round1(protein), fat_g: fat == null ? null : round1(fat),
      carbs_g: carbs == null ? null : round1(carbs), sodium_mg: sodium == null ? null : round1(sodium),
      data_source: '用户补录 · 包装标签', label_detail: true, usda_detail: d
    };
    state.customFoods = (state.customFoods || []).filter(function (x) { return x.id !== id; });
    state.customFoods.push(f);
    FOOD_BY_ID.set(id, f);
    saveState();
    renderScan();
    setScanStatus('已补录：' + name + ' · ' + fmt(f.kcal) + ' kcal / ' + f.kcal_per);
    showToast('已保存你的补录：' + name);
    $('#scan-manual-form').classList.add('hidden');
    $('#scan-manual-toggle').textContent = '＋ 按包装标签补录';
    openDetail(id);
  }

  function stopScanCamera() {
    if (scanTimer) { clearInterval(scanTimer); scanTimer = null; }
    if (scanStream) {
      try { scanStream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
      scanStream = null;
    }
    scanLastCode = '';
    var v = $('#scan-video');
    if (v) { try { v.pause(); } catch (e) {} v.classList.add('hidden'); v.srcObject = null; }
    var b = $('#scan-camera-btn');
    if (b) b.textContent = '打开摄像头扫描';
  }

  function startScanCamera() {
    if (scanStream) { stopScanCamera(); setScanStatus('已关闭摄像头'); return; }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setScanStatus('这个浏览器打不开摄像头，请在下面手动输入条码。');
      return;
    }
    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false }).then(function (stream) {
      scanStream = stream;
      scanLastCode = '';
      var v = $('#scan-video');
      v.srcObject = stream; v.classList.remove('hidden'); v.play();
      $('#scan-camera-btn').textContent = '关闭摄像头';
      setScanStatus('摄像头已打开，把条码对准取景框…');
      if ('BarcodeDetector' in window) {
        try {
          var bd = new BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'qr_code'] });
          scanTimer = setInterval(function () {
            if (!scanStream) return;
            bd.detect(v).then(function (codes) {
              if (!codes || !codes.length) return;
              var c = normalizeBarcode(codes[0].rawValue);
              if (c && c !== scanLastCode) { scanLastCode = c; scanLookupCode(c); }
            }).catch(function () {});
          }, 500);
        } catch (e) { setScanStatus('自动识别不可用（此浏览器不支持），请用安卓 Chrome 或手动输入条码。'); }
      } else setScanStatus('这个浏览器不支持自动识别。请用安卓 Chrome 打开，或在下面手动输入条码。');
    }).catch(function (err) {
      setScanStatus('打不开摄像头：' + (err && err.message || '请检查权限') + '，可以手动输入条码。');
    });
  }

  function offPickNumber(obj, keys) {
    for (var i = 0; i < keys.length; i++) {
      var raw = obj[keys[i]];
      if (raw === undefined || raw === null || raw === '') continue;
      var v = Number(raw);
      if (isFinite(v)) return v;
    }
    return null;
  }

  function round1(v) { return Math.round(Number(v) * 10) / 10; }

  function buildOffFood(p, code) {
    var n = p.nutriments || {};
    var kcal100 = offPickNumber(n, ['energy-kcal_100g', 'energy-kcal', 'energy-kcal_value']);
    if (kcal100 == null) {
      var kj100 = offPickNumber(n, ['energy-kj_100g', 'energy-kj', 'energy-kj_value', 'energy_100g']);
      if (kj100 != null) kcal100 = kj100 / 4.184;
    }
    var protein = offPickNumber(n, ['proteins_100g', 'proteins']);
    var fat = offPickNumber(n, ['fat_100g', 'fat']);
    var carbs = offPickNumber(n, ['carbohydrates_100g', 'carbohydrates']);
    var fiber = offPickNumber(n, ['fiber_100g', 'fiber']);
    var sugars = offPickNumber(n, ['sugars_100g', 'sugars']);
    var saturated = offPickNumber(n, ['saturated-fat_100g', 'saturated-fat']);
    var trans = offPickNumber(n, ['trans-fat_100g', 'trans-fat']);
    var mono = offPickNumber(n, ['monounsaturated-fat_100g', 'monounsaturated-fat']);
    var poly = offPickNumber(n, ['polyunsaturated-fat_100g', 'polyunsaturated-fat']);
    var cholesterol = offPickNumber(n, ['cholesterol_100g', 'cholesterol']);
    var sodium = offPickNumber(n, ['sodium_100g', 'sodium']);
    var salt = offPickNumber(n, ['salt_100g', 'salt']);
    var servingQty = offPickNumber(p, ['serving_quantity']);
    var kcalServing = offPickNumber(n, ['energy-kcal_serving', 'energy-kcal_serving_value']);
    if (kcalServing == null && kcal100 != null && servingQty != null && servingQty > 0) kcalServing = kcal100 * servingQty / 100;

    var name = String(p.product_name_zh || p.product_name || p.product_name_en || p.generic_name_zh || p.generic_name || ('商品 ' + code)).trim();
    var brand = String(p.brands || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean).join(' · ');
    var spec = String(p.quantity || p.serving_size || '').trim();
    var isLiquid = String(p.nutrition_data_per || '').toLowerCase().indexOf('ml') >= 0;

    var d = {};
    function putD(k, v, mult) {
      if (v != null && isFinite(v)) d[k] = Math.round(v * (mult || 1) * 100) / 100;
    }
    putD('energy_kcal', kcal100);
    putD('protein_g', protein);
    putD('fat_g', fat);
    putD('saturated_fat_g', saturated);
    putD('trans_fat_g', trans);
    putD('monounsaturated_fat_g', mono);
    putD('polyunsaturated_fat_g', poly);
    putD('cholesterol_mg', cholesterol, 1000);
    putD('carbohydrate_g', carbs);
    putD('sugars_g', sugars);
    putD('fiber_g', fiber);
    if (sodium != null) putD('sodium_mg', sodium, 1000);
    else if (salt != null) putD('sodium_mg', salt, 400);
    putD('calcium_mg', offPickNumber(n, ['calcium_100g', 'calcium']), 1000);
    putD('iron_mg', offPickNumber(n, ['iron_100g', 'iron']), 1000);
    putD('magnesium_mg', offPickNumber(n, ['magnesium_100g', 'magnesium']), 1000);
    putD('potassium_mg', offPickNumber(n, ['potassium_100g', 'potassium']), 1000);
    putD('zinc_mg', offPickNumber(n, ['zinc_100g', 'zinc']), 1000);
    putD('vitamin_c_mg', offPickNumber(n, ['vitamin-c_100g', 'vitamin-c']), 1000);

    var f = {
      id: 'off-' + code,
      name: name,
      brand: brand,
      category: '扫码商品',
      group: 'Open Food Facts',
      spec: spec,
      barcode: code,
      kcal: kcal100 == null ? null : round1(kcal100),
      kcal_per: isLiquid ? '100ml' : '100g',
      protein_g: protein == null ? null : round1(protein),
      fat_g: fat == null ? null : round1(fat),
      carbs_g: carbs == null ? null : round1(carbs),
      fiber_g: fiber == null ? null : round1(fiber),
      sodium_mg: sodium != null ? round1(sodium * 1000) : (salt != null ? round1(salt * 400) : null),
      data_source: 'Open Food Facts',
      off_detail: true,
      source_url: 'https://world.openfoodfacts.org/product/' + code,
      image_url: p.image_front_small_url || p.image_front_url || '',
      usda_detail: d
    };
    if (kcalServing != null) f.kcal_per_serving = Math.round(kcalServing);
    return f;
  }

  function rememberOffFood(f) {
    FOOD_BY_ID.set(f.id, f);
    state.customFoods = (state.customFoods || []).filter(function (x) { return x.id !== f.id; });
    state.customFoods.push(f);
    saveState();
  }

  function scanLookupCode(raw) {
    var code = normalizeBarcode(raw);
    if (!code) { setScanStatus('请输入 8–14 位数字条码（如 6928804011142）。'); showToast('请输入 8–14 位数字条码'); return; }

    var hit = null;
    BARCODE_ALIASES.forEach(function (a) { if (a.code === code) hit = a; });
    if (hit) {
      var f0 = FOOD_BY_ID.get(hit.foodId);
      if (!f0) { setScanStatus('条码对应的食物不在了。'); return; }
      stopScanCamera();
      setScanStatus('已识别：' + f0.name + ' · ' + fmt(f0.kcal) + ' kcal / ' + f0.kcal_per + '（演示条码）');
      openDetail(f0.id);
      return;
    }

    var localHit = null;
    allFoods().forEach(function (f) { if (f.barcode === code) localHit = f; });
    if (localHit) {
      stopScanCamera();
      setScanStatus('已识别：' + localHit.name + ' · ' + fmt(localHit.kcal) + ' kcal / ' + localHit.kcal_per + ' · ' + (localHit.data_source || '本地补录'));
      openDetail(localHit.id);
      return;
    }

    var cached = FOOD_BY_ID.get('off-' + code);
    if (cached && cached.off_detail) {
      stopScanCamera();
      setScanStatus('已识别：' + cached.name + ' · ' + fmt(cached.kcal) + ' kcal / ' + cached.kcal_per + ' · 来源 Open Food Facts');
      openDetail(cached.id);
      return;
    }

    var token = ++scanLookupToken;
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 12000);
    setScanStatus('正在查 Open Food Facts 商品库…');
    var fields = 'code,product_name,product_name_zh,product_name_en,generic_name,generic_name_zh,brands,quantity,serving_quantity,serving_size,nutrition_data_per,nutriments,image_front_small_url,image_front_url,categories';
    var url = OFF_API + encodeURIComponent(code) + '.json?fields=' + encodeURIComponent(fields);
    fetch(url, ctrl ? { signal: ctrl.signal } : {})
      .then(function (resp) {
        if (resp.status === 404) return null;
        if (!resp.ok) throw new Error('HTTP ' + resp.status);
        return resp.json();
      })
      .then(function (data) {
        clearTimeout(timer);
        if (token !== scanLookupToken) return;
        if (!data || data.status !== 1 || !data.product) {
          setScanStatus('没找到这个条码：Open Food Facts 也没收录。已展开下方「按包装标签补录」，填一下就能用；也可以直接搜索食物名。');
          showToast('Open Food Facts 没有收录这个条码');
          showScanManualForm(code);
          return;
        }
        var f = buildOffFood(data.product, code);
        rememberOffFood(f);
        stopScanCamera();
        setScanStatus('已识别：' + f.name + ' · ' + fmt(f.kcal) + ' kcal / ' + f.kcal_per + ' · 来源 Open Food Facts');
        showToast('已从 Open Food Facts 找到：' + f.name);
        openDetail(f.id);
      })
      .catch(function () {
        clearTimeout(timer);
        if (token !== scanLookupToken) return;
        setScanStatus('查询 Open Food Facts 失败（网络或跨域）。请稍后重试，也可在下面按包装标签补录。');
        showScanManualForm(code);
      });
  }

  function renderScan() {
    $('#scan-samples').innerHTML = BARCODE_ALIASES.map(function (a) {
      var f = FOOD_BY_ID.get(a.foodId);
      if (!f) return '';
      return '<button class="scan-sample" type="button" data-scan-code="' + a.code + '"><b>' + esc(f.name) + '</b><small>' + a.code + '</small></button>';
    }).join('');
    var localFoods = FOODS.filter(function (f) { return f.barcode; }).concat((state.customFoods || []).filter(function (f) { return f && f.barcode && f.id && f.id.indexOf('user-') === 0; }));
    var localBtn = localFoods.map(function (f) {
      return '<button class="scan-local-sample" type="button" data-scan-code="' + f.barcode + '"><b>' + esc(f.name) + '</b><small>' + f.barcode + ' · ' + (f.id.indexOf('user-') === 0 ? '我的补录' : '包装标签补录') + '</small></button>';
    }).join('');
    if ($('#scan-local-samples')) $('#scan-local-samples').innerHTML = localBtn;
    if (!$('#scan-status').textContent) setScanStatus('扫码或输入条码，自动查 Open Food Facts 商品库');
  }

  // ---------- events ----------
  document.addEventListener('click', function (ev) {
    var el = ev.target.closest ? ev.target.closest('button, .food-item, .exercise-item') : null;
    if (!el) {
      if (ev.target === $('#overlay')) closeDetail();
      return;
    }

    if (el.classList.contains('exercise-item')) { openExerciseDetail(el.dataset.exerciseId); return; }
    if (el.classList.contains('food-item')) { openDetail(el.dataset.foodId); return; }
    if (el.id === 'mascot-btn') {
      $('#mascot-line').textContent = MASCOT_TIPS[mascotTip++ % MASCOT_TIPS.length];
      el.classList.remove('boing'); void el.offsetWidth; el.classList.add('boing');
      return;
    }
    if (el.classList.contains('sheet-close')) { closeDetail(); return; }
    if (el.dataset.exMin != null && ui.exDetail) { ui.exDetail.minutes = Number(el.dataset.exMin); refreshExerciseDetail(); return; }
    if (el.dataset.exStep != null && ui.exDetail) {
      var exMin = (Number(ui.exDetail.minutes) || 30) + Number(el.dataset.exStep);
      if (exMin < 1) exMin = 1;
      if (exMin > 600) exMin = 600;
      ui.exDetail.minutes = exMin;
      refreshExerciseDetail(); return;
    }
    if (el.id === 'sheet-add-exercise') { addExerciseFromDetail(); return; }
    if (el.dataset.portion != null) { ui.detail.portionIndex = Number(el.dataset.portion); refreshDetail(); return; }
    if (el.dataset.qty != null) {
      var qf = FOOD_BY_ID.get(ui.detail.foodId);
      var qstep = getPieceInfo(qf) ? 1 : 0.25;
      var v = Number(ui.detail.qty) || 1;
      v += Number(el.dataset.qty) * qstep;
      if (v < qstep) v = qstep;
      ui.detail.qty = Math.round(v * 100) / 100;
      refreshDetail(); return;
    }
    if (el.dataset.mealOpt != null) { ui.detail.meal = el.dataset.mealOpt; refreshDetail(); return; }
    if (el.id === 'sheet-add') { addFromDetail(); return; }
    if (el.dataset.addMeal != null) {
      ui.pendingMeal = el.dataset.addMeal;
      switchTab('food');
      $('#search-input').focus();
      return;
    }
    if (el.dataset.quickLog === 'food') { switchTab('food'); $('#search-input').focus(); return; }
    if (el.dataset.quickLog === 'exercise') { switchTab('exercise'); $('#exercise-search-input').focus(); return; }
    if (el.id === 'quick-add') { switchTab('food'); $('#search-input').focus(); return; }
    if (el.id === 'scan-entry') { switchTab('scan'); return; }
    if (el.id === 'go-me') { switchTab('me'); return; }
    if (el.id === 'go-exercise') { switchTab('exercise'); $('#exercise-search-input').focus(); return; }
    if (el.id === 'go-skin') { switchTab('skin'); return; }
    if (el.dataset.skinId != null) {
      state.skin = normalizeSkin(el.dataset.skinId); saveState(); applySkin(); renderSkinCenter(); renderMe();
      showToast('已换肤：' + skinName(state.skin)); return;
    }
    if (el.dataset.statsPeriod != null) { ui.statsPeriod = el.dataset.statsPeriod === 'month' ? 'month' : 'week'; renderStats(); return; }
    if (el.dataset.kbCat != null) { ui.communityCat = el.dataset.kbCat; ui.communityShowAll = false; renderCommunity(); return; }
    if (el.id === 'community-more') { ui.communityShowAll = !ui.communityShowAll; renderCommunity(); return; }
    if (el.dataset.likePost != null) {
      var likeId = el.dataset.likePost, li = state.communityLikes.indexOf(likeId);
      if (li >= 0) state.communityLikes.splice(li, 1); else state.communityLikes.push(likeId);
      saveState(); renderCommunity(); return;
    }
    if (el.dataset.delPost != null) {
      state.communityPosts = state.communityPosts.filter(function (p) { return p.id !== el.dataset.delPost; });
      saveState(); renderCommunity(); showToast('已删除'); return;
    }
    if (el.dataset.scanCode != null) { scanLookupCode(el.dataset.scanCode); return; }
    if (el.id === 'scan-camera-btn') { startScanCamera(); return; }
    if (el.id === 'scan-lookup-btn') {
      var scv = ($('#scan-code-input') && $('#scan-code-input').value) || '';
      if (!scv.trim()) showToast('先输入一个条码');
      else scanLookupCode(scv);
      return;
    }
    if (el.id === 'scan-manual-toggle') { toggleScanManualForm(); return; }
    if (el.id === 'scan-manual-submit') { addUserFoodFromLabel(); return; }
    if (el.id === 'stats-weight-save') {
      var swv = Number($('#stats-weight-input').value);
      if (isFinite(swv) && swv >= 30 && swv <= 200) {
        state.weight = Math.round(swv * 10) / 10; logWeightToday(state.weight); saveState(); renderStats(); renderMe(); renderExerciseList();
        showToast('已记录今日体重：' + state.weight + ' kg');
      } else showToast('请输入 30–200 的数字');
      return;
    }
    if (el.id === 'community-upload-submit') {
      var ct = ($('#community-upload-title').value || '').trim(), cb = ($('#community-upload-body').value || '').trim();
      if (!ct || !cb) { showToast('请填写标题和内容'); return; }
      state.communityPosts.unshift({
        id: 'cp' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), author: '我',
        category: $('#community-upload-cat').value || '饮食', date: todayStr(), likes: 0,
        title: ct, body: cb, source: ($('#community-upload-source').value || '').trim(),
        image: ($('#community-upload-image').value || '').trim(), mine: true
      });
      saveState(); renderCommunity(); showToast('已发布到社区');
      return;
    }
    if (el.dataset.del != null) {
      state.entries = state.entries.filter(function (x) { return x.id !== el.dataset.del; });
      saveState(); renderHome(); showToast('已删除'); return;
    }
    if (el.dataset.delWorkout != null) {
      state.workouts = state.workouts.filter(function (x) { return x.id !== el.dataset.delWorkout; });
      saveState(); renderHome(); showToast('已删除运动'); return;
    }
    if (el.dataset.exCat != null) { ui.exCategory = el.dataset.exCat; renderExerciseList(); return; }
    if (el.dataset.exIntensity != null) { ui.exIntensity = el.dataset.exIntensity; renderExerciseList(); return; }
    if (el.classList.contains('chip')) { ui.category = el.dataset.cat; renderFoodList(); return; }
    if (el.id === 'search-clear') { ui.query = ''; $('#search-input').value = ''; renderFoodList(); return; }
    if (el.id === 'exercise-search-clear') { ui.exQuery = ''; $('#exercise-search-input').value = ''; renderExerciseList(); return; }
    if (el.dataset.tab != null) { switchTab(el.dataset.tab); return; }
    if (el.dataset.goal != null) { $('#goal-input').value = el.dataset.goal; return; }
    if (el.id === 'goal-save') {
      var v = Number($('#goal-input').value);
      if (isFinite(v) && v >= 800 && v <= 5000) { state.goal = Math.round(v); saveState(); renderMe(); renderHome(); showToast('已保存：每日 ' + state.goal + ' kcal'); }
      else showToast('请输入 800–5000 的数字');
      return;
    }
    if (el.id === 'macro-goal-save') {
      var mcs = $('#macro-carbs-input').value.trim(), mps = $('#macro-protein-input').value.trim(), mfs = $('#macro-fat-input').value.trim();
      var mc = Number(mcs), mp = Number(mps), mf = Number(mfs);
      if (mcs !== '' && mps !== '' && mfs !== '' && isFinite(mc) && isFinite(mp) && isFinite(mf) &&
          mc >= 0 && mp >= 0 && mf >= 0 && mc <= 600 && mp <= 600 && mf <= 600) {
        state.macroGoals = { carbs: Math.round(mc), protein: Math.round(mp), fat: Math.round(mf) };
        saveState(); renderMe(); renderHome(); showToast('已保存三大营养素目标');
      } else showToast('请输入 0–600 的数字（克）');
      return;
    }
    if (el.id === 'macro-goal-reset') {
      state.macroGoals = null;
      saveState(); renderMe(); renderHome();
      showToast('已恢复：按每日热量自动换算');
      return;
    }
    if (el.id === 'weight-save') {
      var w = Number($('#weight-input').value);
      if (isFinite(w) && w >= 30 && w <= 200) { state.weight = Math.round(w * 10) / 10; logWeightToday(state.weight); saveState(); renderMe(); renderHome(); renderExerciseList(); showToast('已保存：体重 ' + state.weight + ' kg'); }
      else showToast('请输入 30–200 的数字');
      return;
    }
    if (el.id === 'export-btn') {
      var payload = JSON.stringify({ app: 'foodlog', version: 5, exportedAt: new Date().toISOString(), goal: state.goal, weight: state.weight, macroGoals: state.macroGoals, weightLog: state.weightLog, skin: state.skin, communityPosts: state.communityPosts, communityLikes: state.communityLikes, customFoods: state.customFoods, entries: state.entries, workouts: state.workouts }, null, 2);
      var blob = new Blob([payload], { type: 'application/json' });
      var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'foodlog-backup.json';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
      showToast('已导出 foodlog-backup.json'); return;
    }
    if (el.id === 'clear-btn') {
      if (confirm('确定清空全部今日记录和运动？')) { state.entries = []; state.workouts = []; saveState(); renderHome(); showToast('已清空'); }
      return;
    }
  });

  document.addEventListener('input', function (ev) {
    if (ev.target.id === 'search-input') { ui.query = ev.target.value; renderFoodList(); return; }
    if (ev.target.id === 'exercise-search-input') { ui.exQuery = ev.target.value; renderExerciseList(); return; }
    if (ev.target.id === 'ex-minutes-input' && ui.exDetail) {
      var exN = Number(ev.target.value);
      if (isFinite(exN) && exN > 0) { ui.exDetail.minutes = exN; updateExerciseCalc(); }
      return;
    }
    if (ev.target.id === 'qty-input' && ui.detail) {
      var n = Number(ev.target.value);
      if (isFinite(n) && n > 0) {
        var qf = FOOD_BY_ID.get(ui.detail.foodId);
        var qpc = getPieceInfo(qf);
        if (qpc) n = Math.max(1, Math.round(n));
        ui.detail.qty = n;
        var f = qf;
        var p = getPortions(f)[ui.detail.portionIndex] || getPortions(f)[0];
        var b = document.querySelector('#sheet-add');
        if (b) b.textContent = '加入' + ui.detail.meal + ' · ' + fmt(p.kcal * n) + ' kcal';
        var c = document.querySelector('#calc-kcal');
        if (c) c.textContent = fmt(p.kcal * n);
        var qratio = qpc && qpc.count > 1 ? n / qpc.count : n;
        if (num(f.protein_g) != null) { var cp = document.querySelector('#calc-protein'); if (cp) cp.textContent = fmt(f.protein_g * qratio); }
        if (num(f.fat_g) != null) { var cf = document.querySelector('#calc-fat'); if (cf) cf.textContent = fmt(f.fat_g * qratio); }
        if (num(f.carbs_g) != null) { var cc = document.querySelector('#calc-carbs'); if (cc) cc.textContent = fmt(f.carbs_g * qratio); }
      }
      return;
    }
    if (ev.target.id === 'goal-input') { return; }
  });

  document.addEventListener('change', function (ev) {
    if (ev.target.id === 'import-file') {
      var file = ev.target.files && ev.target.files[0];
      if (!file) return;
      var fr = new FileReader();
      fr.onload = function () {
        try {
          var j = JSON.parse(fr.result);
          if (j && (Array.isArray(j.entries) || Array.isArray(j.workouts))) {
            state.entries = Array.isArray(j.entries) ? j.entries : [];
            state.workouts = Array.isArray(j.workouts) ? j.workouts : [];
            if (Number(j.goal) > 0) state.goal = Number(j.goal);
            if (Number(j.weight) > 0) state.weight = Number(j.weight);
            state.macroGoals = normalizeMacroGoals(j.macroGoals);
            if (Array.isArray(j.weightLog)) state.weightLog = j.weightLog;
            if (j.skin) state.skin = normalizeSkin(j.skin);
            if (Array.isArray(j.communityPosts)) state.communityPosts = j.communityPosts;
            if (Array.isArray(j.communityLikes)) state.communityLikes = j.communityLikes;
            if (Array.isArray(j.customFoods)) {
              state.customFoods = j.customFoods;
              state.customFoods.forEach(function (f) { if (f && f.id && f.name) FOOD_BY_ID.set(f.id, f); });
            }
            applySkin(); saveState(); renderHome(); renderMe(); showToast('已导入 ' + state.entries.length + ' 条食物' + (state.workouts.length ? ' + ' + state.workouts.length + ' 条运动' : ''));
          } else showToast('文件格式不对');
        } catch (err) { showToast('文件读不出来'); }
        ev.target.value = '';
      };
      fr.readAsText(file);
    }
  });

  document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape' && (ui.detail || ui.exDetail)) closeDetail(); });

  // ---------- start ----------
  applySkin();
  renderHome();
  renderFoodList();
  renderExerciseList();
  renderMe();
})();

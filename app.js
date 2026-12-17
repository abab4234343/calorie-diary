/* 热量日记 — 第 1 期：今日记录 + 食物搜索/详情 + 营养计算
   纯静态，无依赖。数据在 foods.js（由 build_foods_js.py 从 foods.json 生成）。 */
(function () {
  'use strict';

  var FOODS = window.FOODS || [];
  var EXERCISES = window.EXERCISES || [];
  var FOOD_BY_ID = new Map(FOODS.map(function (f) { return [f.id, f]; }));
  var EXERCISE_BY_ID = new Map(EXERCISES.map(function (e) { return [e.id, e]; }));
  var MEALS = ['早餐', '午餐', '晚餐', '加餐'];
  var STORE_KEY = 'foodlog-v1';
  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  // ---------- state ----------
  var state = { goal: 1500, weight: 60, entries: [], workouts: [], macroGoals: null };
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
      }
    }
  } catch (e) { /* localStorage unavailable — still usable in memory */ }

  var ui = {
    tab: 'home', query: '', category: '全部', detail: null, pendingMeal: '早餐',
    exQuery: '', exCategory: '全部', exIntensity: '全部', exDetail: null
  };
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

  function dateLabel() {
    var d = new Date();
    var wd = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'][d.getDay()];
    return (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + wd;
  }

  function uid() { return 'e' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

  function portionName(f) {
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
      out.protein += (num(f.protein_g) || 0) * (Number(e.qty) || 0);
      out.fat += (num(f.fat_g) || 0) * (Number(e.qty) || 0);
      out.carbs += (num(f.carbs_g) || 0) * (Number(e.qty) || 0);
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
  }

  // ---------- render: 食物搜索 ----------
  var CATEGORIES = ['全部'].concat(Array.from(new Set(FOODS.map(function (f) { return f.category; })).values()));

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

  function getFiltered() {
    var q = ui.query.trim();
    var list = FOODS.filter(function (f) { return ui.category === '全部' || f.category === ui.category; });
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
      : '共 ' + FOODS.length + ' 条 · 点一条看「详细营养成分表」';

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
    return '<details class="nutri-details"><summary><b>查看完整营养表</b> <span class="muted">' + count + ' 项 · USDA 每 100g</span></summary>' +
      '<table class="nutri-table nutri-full"><thead><tr><th>营养素</th><th>每 100g</th><th>NRV%</th></tr></thead>' + body + '</table>' +
      '<p class="detail-note">NRV% = 营养素参考值百分比（按 2000 kcal 膳食计）；「—」= 该食物没有这项数据。</p></details>';
  }

  function detailHTML(f, d) {
    var portions = getPortions(f);
    var p = portions[d.portionIndex] || portions[0];
    var qty = Number(d.qty) || 1;
    var calc = (p.kcal || 0) * qty;

    var sub = [f.brand, f.category, f.spec, f.group].filter(Boolean).join(' · ');
    var h = '<div class="sheet-top"><div><h2 id="detail-title">' + esc(f.name) + '</h2>' +
      '<p class="detail-sub">' + esc(sub) + '</p></div>' +
      '<button class="sheet-close" type="button" aria-label="关闭">✕</button></div>';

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

    // USDA 详细营养（每 100g）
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

    // 份量 & 餐次
    h += '<div class="portion"><h3>吃多少</h3><div class="portion-opts">' + portions.map(function (o, i) {
      return '<button class="portion-opt' + (i === d.portionIndex ? ' active' : '') + '" type="button" data-portion="' + i + '">' +
        esc(o.label) + ' · ' + fmt(o.kcal) + ' kcal</button>';
    }).join('') + '</div></div>';

    var macroCalc = '';
    if (num(f.protein_g) != null) macroCalc += ' · 蛋白质 <span id="calc-protein">' + fmt(f.protein_g * qty) + '</span>g';
    if (num(f.fat_g) != null) macroCalc += ' · 脂肪 <span id="calc-fat">' + fmt(f.fat_g * qty) + '</span>g';
    if (num(f.carbs_g) != null) macroCalc += ' · 碳水 <span id="calc-carbs">' + fmt(f.carbs_g * qty) + '</span>g';

    h += '<div class="qty-row">' +
      '<button class="qty-btn" type="button" data-qty="-1" aria-label="减少">−</button>' +
      '<input class="qty-input" id="qty-input" type="number" min="0.25" max="99" step="0.25" value="' + qty + '" aria-label="份数">' +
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
    ui.tab = tab;
    ['home', 'food', 'exercise', 'me'].forEach(function (x) {
      $('#view-' + x).classList.toggle('hidden', x !== tab);
    });
    $$('.tabbar .tab').forEach(function (b) { b.classList.toggle('active', b.dataset.tab === tab); });
    if (tab === 'home') renderHome();
    if (tab === 'food') renderFoodList();
    if (tab === 'exercise') renderExerciseList();
    if (tab === 'me') renderMe();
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
      var v = Number(ui.detail.qty) || 1;
      v += Number(el.dataset.qty) * 0.25;
      if (v < 0.25) v = 0.25;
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
    if (el.id === 'quick-add') { switchTab('food'); $('#search-input').focus(); return; }
    if (el.id === 'go-me') { switchTab('me'); return; }
    if (el.id === 'go-exercise') { switchTab('exercise'); $('#exercise-search-input').focus(); return; }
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
      if (isFinite(w) && w >= 30 && w <= 200) { state.weight = Math.round(w * 10) / 10; saveState(); renderMe(); renderHome(); renderExerciseList(); showToast('已保存：体重 ' + state.weight + ' kg'); }
      else showToast('请输入 30–200 的数字');
      return;
    }
    if (el.id === 'export-btn') {
      var payload = JSON.stringify({ app: 'foodlog', version: 3, exportedAt: new Date().toISOString(), goal: state.goal, weight: state.weight, macroGoals: state.macroGoals, entries: state.entries, workouts: state.workouts }, null, 2);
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
        ui.detail.qty = n;
        var f = FOOD_BY_ID.get(ui.detail.foodId);
        var p = getPortions(f)[ui.detail.portionIndex] || getPortions(f)[0];
        var b = document.querySelector('#sheet-add');
        if (b) b.textContent = '加入' + ui.detail.meal + ' · ' + fmt(p.kcal * n) + ' kcal';
        var c = document.querySelector('#calc-kcal');
        if (c) c.textContent = fmt(p.kcal * n);
        if (num(f.protein_g) != null) { var cp = document.querySelector('#calc-protein'); if (cp) cp.textContent = fmt(f.protein_g * n); }
        if (num(f.fat_g) != null) { var cf = document.querySelector('#calc-fat'); if (cf) cf.textContent = fmt(f.fat_g * n); }
        if (num(f.carbs_g) != null) { var cc = document.querySelector('#calc-carbs'); if (cc) cc.textContent = fmt(f.carbs_g * n); }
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
            saveState(); renderHome(); renderMe(); showToast('已导入 ' + state.entries.length + ' 条食物' + (state.workouts.length ? ' + ' + state.workouts.length + ' 条运动' : ''));
          } else showToast('文件格式不对');
        } catch (err) { showToast('文件读不出来'); }
        ev.target.value = '';
      };
      fr.readAsText(file);
    }
  });

  document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape' && (ui.detail || ui.exDetail)) closeDetail(); });

  // ---------- start ----------
  renderHome();
  renderFoodList();
  renderExerciseList();
  renderMe();
})();

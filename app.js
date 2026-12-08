(() => {
  'use strict';

  const STORE_KEY = 'poker-dashboard-v1';
  const TPL_KEY = 'poker-dashboard-templates-v1';
  const $ = (id) => document.getElementById(id);

  // ---------- Presets ----------
  const L = (sb, bb, ante, minutes) => ({ type: 'level', sb, bb, ante, minutes });
  const B = (minutes) => ({ type: 'break', minutes });

  function preset(kind) {
    const m = kind === 'turbo' ? 10 : kind === 'deep' ? 30 : 20;
    const bm = kind === 'turbo' ? 5 : 10;
    const base = [
      [100, 200, 0], [200, 400, 0], [300, 600, 0], [400, 800, 800], [500, 1000, 1000], [600, 1200, 1200],
      'B',
      [800, 1600, 1600], [1000, 2000, 2000], [1500, 3000, 3000], [2000, 4000, 4000], [2500, 5000, 5000], [3000, 6000, 6000],
      'B',
      [4000, 8000, 8000], [5000, 10000, 10000], [6000, 12000, 12000], [8000, 16000, 16000], [10000, 20000, 20000],
      [15000, 30000, 30000], [20000, 40000, 40000], [25000, 50000, 50000], [30000, 60000, 60000], [40000, 80000, 80000],
    ];
    if (kind === 'deep') base.unshift([100, 100, 0]);
    return base.map((x) => (x === 'B' ? B(bm) : L(x[0], x[1], x[2], m)));
  }

  // The club's standard setup: used for first-time visitors and as a built-in template.
  const DEFAULT_NAME = 'Strayer Poker Club';
  function defaultStructure() {
    return [
      L(100, 200, 200, 20), L(200, 400, 400, 20), L(300, 600, 600, 20), L(400, 800, 800, 20),
      L(500, 1000, 1000, 20), L(600, 1200, 1200, 20), L(800, 1600, 1600, 20), B(10),
      L(1000, 2000, 2000, 15), L(1500, 3000, 3000, 15), L(2000, 4000, 4000, 15), L(3000, 6000, 6000, 15),
      B(10), L(4000, 8000, 8000, 15), L(5000, 10000, 10000, 15), L(6000, 12000, 12000, 15),
      L(8000, 16000, 16000, 15), B(10), L(10000, 20000, 20000, 15), L(15000, 30000, 30000, 15),
      L(20000, 40000, 40000, 15), L(25000, 50000, 50000, 15),
    ];
  }
  function defaultChips() {
    return [
      { color: '#f3f1ea', name: '白色', value: 100, count: 15 },
      { color: '#d23b30', name: '红色', value: 500, count: 13 },
      { color: '#2d5fd3', name: '蓝色', value: 1000, count: 7 },
      { color: '#2e9a57', name: '绿色', value: 5000, count: 5 },
      { color: '#1c1c1c', name: '黑色', value: 25000, count: 0 },
    ];
  }
  function defaultSettings() {
    return {
      name: DEFAULT_NAME,
      currency: '¥',
      buyIn: 20,
      startStack: 40000,
      rebuyCost: 20,
      rebuyChips: 20000,
      addonCost: 100,
      addonChips: 10000,
      rake: 0,
      guarantee: 0,
      poolOverride: 0,
      payout: { mode: 'auto', rows: [] },
      sound: true,
    };
  }
  function builtinTemplate() {
    const st = defaultSettings();
    delete st.sound;
    return { id: 'builtin-strayer', name: DEFAULT_NAME, builtin: true, config: { settings: st, structure: defaultStructure(), chips: defaultChips() }, createdAt: 0, updatedAt: 0 };
  }

  function defaultState() {
    return {
      settings: defaultSettings(),
      structure: defaultStructure(),
      chips: defaultChips(),
      clock: { level: 0, running: false, endsAt: null, remainingMs: null, startedAt: null, elapsedMs: 0, lastTick: null },
      players: [],
      nextId: 1,
    };
  }

  // ---------- Validation ----------
  // Anything that did not come from this page's own editors is untrusted: an imported file,
  // a #tpl= share link, a template file, or whatever an earlier visit left in localStorage.
  // Validators never mutate their input. They build a NEW object from the fields they checked
  // (unknown keys are dropped) or throw a ValidationError listing every problem found.
  // Limits follow the app's own editors; where an editor has no limit, they are deliberately generous.
  const LIMITS = {
    amount: 1e12,          // any money or chip amount
    minutes: 10000,        // length of one level or break
    levels: 500, chipKinds: 50, players: 5000, payoutRows: 500, templates: 500,
    nameLen: 60,           // title editor and settings form: maxlength 60
    currencyLen: 8,        // forms allow 4; a little slack for multi-unit symbols
    chipNameLen: 40, playerNameLen: 200, tplNameLen: 60,
    time: 8.64e15,         // largest valid JavaScript timestamp
    fileBytes: 2 * 1024 * 1024,
    shareChars: 64 * 1024,
  };
  const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;   // the only format <input type="color"> produces
  const TPL_ID = /^[A-Za-z0-9_-]{1,64}$/;
  const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

  class ValidationError extends Error {
    constructor(errors) { super(errors.join('; ')); this.errors = errors; }
  }
  function kindOf(v) {
    if (v === null) return 'null';
    if (Array.isArray(v)) return '数组';
    if (typeof v === 'number') return String(v);
    if (typeof v === 'string') return `文字 "${v.length > 12 ? v.slice(0, 12) + '…' : v}"`;
    return typeof v;
  }
  // Collects problems instead of stopping at the first one, so the error message can say what to fix.
  function checker() {
    const errors = [];
    const bad = (path, msg) => { if (errors.length < 20) errors.push(`${path} ${msg}`); };
    const c = {
      errors, bad,
      obj(v, path) { if (isObj(v)) return true; bad(path, `应为对象（收到 ${kindOf(v)}）`); return false; },
      arr(v, path, max, min = 0) {
        if (!Array.isArray(v)) { bad(path, `应为列表（收到 ${kindOf(v)}）`); return false; }
        if (v.length < min) { bad(path, `至少需要 ${min} 项`); return false; }
        if (v.length > max) { bad(path, `最多 ${max} 项（收到 ${v.length} 项）`); return false; }
        return true;
      },
      // typeof 'number' rules out strings like "100"; isFinite rules out NaN and Infinity (JSON 1e309 parses to Infinity)
      num(v, path, { min = 0, max = LIMITS.amount, int = false, above = false } = {}) {
        if (typeof v !== 'number' || !Number.isFinite(v)) bad(path, `应为数字（收到 ${kindOf(v)}）`);
        else if (int && !Number.isInteger(v)) bad(path, `应为整数（收到 ${v}）`);
        else if (above ? v <= min : v < min) bad(path, above ? `应大于 ${min}（收到 ${v}）` : `不能小于 ${min}（收到 ${v}）`);
        else if (v > max) bad(path, `不能超过 ${max}（收到 ${v}）`);
        else return v;
        return 0;
      },
      optNum(v, path, opts) { return v == null ? null : c.num(v, path, opts); },
      str(v, path, max, { min = 0 } = {}) {
        if (typeof v !== 'string') bad(path, `应为文字（收到 ${kindOf(v)}）`);
        else if (v.length > max) bad(path, `最长 ${max} 个字符（收到 ${v.length} 个）`);
        else if (v.length < min) bad(path, '不能为空');
        else return v;
        return '';
      },
      bool(v, path) { if (typeof v === 'boolean') return v; bad(path, `应为 true 或 false（收到 ${kindOf(v)}）`); return false; },
      oneOf(v, path, allowed) { if (allowed.includes(v)) return v; bad(path, `应为 ${allowed.join(' / ')} 之一（收到 ${kindOf(v)}）`); return allowed[0]; },
    };
    return c;
  }
  function finish(c, value) {
    if (c.errors.length) throw new ValidationError(c.errors);
    return value;
  }

  function checkSettings(c, raw, path) {
    if (!c.obj(raw, path)) return defaultSettings();
    // fields added by later versions get their defaults; old payoutCustom becomes payout rows
    const s = migrateSettings({ ...defaultSettings(), ...raw });
    const out = {
      name: c.str(s.name, path + '.name', LIMITS.nameLen),
      currency: c.str(s.currency, path + '.currency', LIMITS.currencyLen),
    };
    for (const k of ['buyIn', 'startStack', 'rebuyCost', 'rebuyChips', 'addonCost', 'addonChips']) out[k] = c.num(s[k], `${path}.${k}`);
    out.rake = c.num(s.rake, path + '.rake', { max: 100 });
    out.guarantee = c.num(s.guarantee, path + '.guarantee');
    out.poolOverride = c.num(s.poolOverride, path + '.poolOverride');
    out.payout = { mode: c.oneOf(s.payout.mode, path + '.payout.mode', ['auto', 'percent', 'amount']), rows: [] };
    if (c.arr(s.payout.rows, path + '.payout.rows', LIMITS.payoutRows)) {
      out.payout.rows = s.payout.rows.map((x, i) => c.num(x, `${path}.payout.rows[${i}]`));
    }
    out.sound = c.bool(s.sound, path + '.sound');
    return out;
  }
  function checkStructure(c, raw, path, min) {
    if (!c.arr(raw, path, LIMITS.levels, min)) return [];
    return raw.map((lv, i) => {
      const p = `${path}[${i}]`;
      if (!c.obj(lv, p)) return null;
      const type = c.oneOf(lv.type, p + '.type', ['level', 'break']);
      // same rule as the blind editor, which drops rows with minutes <= 0 on save
      const minutes = c.num(lv.minutes, p + '.minutes', { above: true, max: LIMITS.minutes });
      if (type === 'break') return { type, minutes };
      return { type, sb: c.num(lv.sb, p + '.sb'), bb: c.num(lv.bb, p + '.bb'), ante: c.num(lv.ante ?? 0, p + '.ante'), minutes };
    });
  }
  function checkChips(c, raw, path) {
    if (!c.arr(raw, path, LIMITS.chipKinds)) return [];
    return raw.map((ch, i) => {
      const p = `${path}[${i}]`;
      if (!c.obj(ch, p)) return null;
      if (typeof ch.color !== 'string' || !HEX_COLOR.test(ch.color)) c.bad(p + '.color', `应为 #rrggbb 格式的颜色（收到 ${kindOf(ch.color)}）`);
      return {
        color: ch.color,
        name: c.str(ch.name ?? '', p + '.name', LIMITS.chipNameLen),
        value: c.num(ch.value, p + '.value', { above: true }),
        count: c.num(ch.count ?? 0, p + '.count', { max: 1e6 }),
      };
    });
  }
  function checkPlayers(c, raw, path) {
    if (!c.arr(raw, path, LIMITS.players)) return [];
    const seen = new Set();
    return raw.map((pl, i) => {
      const p = `${path}[${i}]`;
      if (!c.obj(pl, p)) return null;
      const id = c.num(pl.id, p + '.id', { min: 1, max: 1e9, int: true });
      if (seen.has(id)) c.bad(p + '.id', `与其他选手重复（${id}）`);
      seen.add(id);
      const out = {
        id,
        name: c.str(pl.name, p + '.name', LIMITS.playerNameLen, { min: 1 }),
        rebuys: c.num(pl.rebuys ?? 0, p + '.rebuys', { int: true, max: 1e6 }),
        addon: c.bool(pl.addon ?? false, p + '.addon'),
        out: c.bool(pl.out ?? false, p + '.out'),
        place: c.optNum(pl.place, p + '.place', { min: 1, max: LIMITS.players, int: true }),
      };
      if ('outAt' in pl) out.outAt = c.optNum(pl.outAt, p + '.outAt', { max: LIMITS.time });
      return out;
    });
  }
  function checkClock(c, raw, path, levels) {
    if (!c.obj(raw, path)) return defaultState().clock;
    const k = { ...defaultState().clock, ...raw };
    const t = { max: LIMITS.time };
    const out = {
      level: c.num(k.level, path + '.level', { int: true, max: Math.max(0, levels - 1) }),   // cross-field: must point into the structure
      running: c.bool(k.running, path + '.running'),
      endsAt: c.optNum(k.endsAt, path + '.endsAt', t),
      remainingMs: c.optNum(k.remainingMs, path + '.remainingMs', t),
      startedAt: c.optNum(k.startedAt, path + '.startedAt', t),
      // derived from the device clock, which can be moved backwards: allow negative, still finite and bounded
      elapsedMs: c.num(k.elapsedMs, path + '.elapsedMs', { min: -LIMITS.time, max: LIMITS.time }),
      lastTick: c.optNum(k.lastTick, path + '.lastTick', t),
    };
    if (out.running && out.endsAt == null) c.bad(path + '.endsAt', '计时进行中时必须有结束时间');
    return out;
  }
  // A whole tournament: what is kept under STORE_KEY and what "导出 JSON" writes.
  function validateState(raw) {
    const c = checker();
    if (!c.obj(raw, '数据')) return finish(c, null);
    const structure = checkStructure(c, raw.structure, 'structure', 1);
    const players = checkPlayers(c, raw.players, 'players');
    const maxId = players.reduce((m, p) => Math.max(m, p ? p.id : 0), 0);
    let nextId = c.num(raw.nextId ?? maxId + 1, 'nextId', { min: 1, max: 1e9, int: true });
    if (nextId <= maxId) nextId = maxId + 1;   // cross-field: never hand out an id that is already taken
    return finish(c, {
      settings: checkSettings(c, raw.settings, 'settings'),
      structure,
      chips: checkChips(c, raw.chips, 'chips'),
      clock: checkClock(c, raw.clock, 'clock', structure.length),
      players,
      nextId,
    });
  }
  // The reusable part of a template (see snapshotConfig): no players, no clock, no sound switch.
  function checkTemplateConfig(c, raw, path) {
    if (!c.obj(raw, path)) return null;
    const settings = checkSettings(c, raw.settings, path + '.settings');
    delete settings.sound;
    return {
      settings,
      structure: checkStructure(c, raw.structure, path + '.structure', 0),
      chips: raw.chips == null ? [] : checkChips(c, raw.chips, path + '.chips'),
    };
  }
  function checkTemplate(c, t, path) {
    if (!c.obj(t, path)) return null;
    const now = Date.now();
    const id = t.id === undefined ? 't' + now.toString(36) + Math.random().toString(36).slice(2, 6) : t.id;
    if (typeof id !== 'string' || !TPL_ID.test(id)) c.bad(path + '.id', `格式不正确（收到 ${kindOf(id)}）`);
    else if (id === builtinTemplate().id) c.bad(path + '.id', '与内置模板重复');
    return {
      id,
      name: c.str(t.name, path + '.name', LIMITS.tplNameLen, { min: 1 }),
      config: checkTemplateConfig(c, t.config, path + '.config'),
      createdAt: c.num(t.createdAt ?? now, path + '.createdAt', { max: LIMITS.time }),
      updatedAt: c.num(t.updatedAt ?? now, path + '.updatedAt', { max: LIMITS.time }),
    };
  }
  function validateTemplate(t) { const c = checker(); return finish(c, checkTemplate(c, t, '模板')); }
  // Short, readable version of a validation failure for the banner.
  function errText(err) {
    if (!(err instanceof ValidationError)) return '内容无法读取';
    const e = err.errors;
    return e.slice(0, 2).join('；') + (e.length > 2 ? `；等共 ${e.length}${e.length >= 20 ? '+' : ''} 处问题` : '');
  }

  // ---------- Recovery of damaged saved data ----------
  // Damaged data is never thrown away: it is copied to a new, timestamped key first.
  // If that copy cannot be made, the key is "locked" and this session will not overwrite it.
  const locked = new Set();
  const bootWarnings = [];
  function backupRaw(key, raw) {
    try {
      // the same damaged data may already be backed up (an earlier reload, or another tab)
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith(key + '.recovery-') && localStorage.getItem(k) === raw) return k;
      }
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      let bk = `${key}.recovery-${stamp}`;
      for (let n = 2; localStorage.getItem(bk) !== null; n++) bk = `${key}.recovery-${stamp}-${n}`;   // never overwrite an older backup
      localStorage.setItem(bk, raw);
      return localStorage.getItem(bk) === raw ? bk : null;
    } catch (e) { return null; }
  }
  function quarantine(key, raw) {
    const bk = backupRaw(key, raw);
    if (!bk) locked.add(key);
    return bk;
  }

  // ---------- State ----------
  let state = load();
  let lastSave = 0;

  // Older saves are upgraded here before validation. Wrong types are passed through untouched
  // so that the validator reports them instead of them being silently replaced.
  function normalizeLoaded(s) {
    if (!isObj(s)) return s;
    const d = defaultState();
    s = { ...s };
    // a never-used save from an old version is upgraded to the club defaults (real old saves always have a structure list)
    const untouched = Array.isArray(s.structure) && (!isObj(s.settings) || s.settings.name === 'Friday Night Poker') && !(s.players && s.players.length) && !(s.clock && s.clock.startedAt);
    if (untouched) {
      const sound = isObj(s.settings) && s.settings.sound;
      s.settings = { ...d.settings, sound: sound !== false };
      s.structure = d.structure;
      s.chips = d.chips;
    }
    if (Array.isArray(s.structure) && isObj(s.structure[0]) && s.structure[0].sb === 25 && s.structure[0].bb === 50 && s.structure.length === 22 && !s.chips) {
      s.structure = d.structure;
    }
    return {
      settings: s.settings === undefined ? d.settings : s.settings,
      structure: s.structure === undefined || (Array.isArray(s.structure) && !s.structure.length) ? d.structure : s.structure,
      chips: s.chips === undefined || (Array.isArray(s.chips) && !s.chips.length) ? defaultChips() : s.chips,
      clock: s.clock === undefined ? d.clock : s.clock,
      players: s.players === undefined ? [] : s.players,
      nextId: s.nextId,
    };
  }
  function parseState(raw) { return validateState(normalizeLoaded(JSON.parse(raw))); }
  function load() {
    let raw;
    try { raw = localStorage.getItem(STORE_KEY); } catch (e) { return defaultState(); }
    if (!raw) return defaultState();
    try { return parseState(raw); } catch (err) {
      const why = err instanceof ValidationError ? errText(err) : '不是有效的 JSON';
      const bk = quarantine(STORE_KEY, raw);
      bootWarnings.push(bk
        ? `⚠ 本地保存的比赛数据已损坏（${why}）。原数据已备份为「${bk}」，现在使用默认设置。`
        : `⚠ 本地保存的比赛数据已损坏（${why}），且无法备份。为保护原数据，本次的修改不会被保存，请先导出需要的数据。`);
      return defaultState();
    }
  }
  function migrateSettings(st) {
    if (!st.payout || !Array.isArray(st.payout.rows)) st.payout = { mode: 'auto', rows: [] };
    if (st.payoutCustom) {
      const rows = String(st.payoutCustom).split(/[,，\s]+/).map(Number).filter((x) => x > 0);
      if (rows.length && st.payout.mode === 'auto') st.payout = { mode: 'percent', rows };
    }
    delete st.payoutCustom;
    return st;
  }
  function save() {
    lastSave = Date.now();
    if (locked.has(STORE_KEY)) return;   // damaged data that could not be backed up stays untouched
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) { /* ignore */ }
  }

  // ---------- Helpers ----------
  const fmtNum = (n) => Math.round(n).toLocaleString('en-US');
  const fmtPct = (p) => (Math.round(p * 10) / 10).toLocaleString('en-US') + '%';
  const fmtMoney = (n) => state.settings.currency + (Math.round(n * 100) / 100).toLocaleString('en-US', { maximumFractionDigits: 2 });
  // HTML output rules for this file:
  //  * Prefer textContent / DOM nodes; they never interpret markup.
  //  * When a string template goes into innerHTML, EVERY interpolated value goes through esc(),
  //    numbers included (they may come from imported data). esc() is correct for two contexts only:
  //    element text, and attribute values inside double quotes ("..."), which is how every attribute
  //    here is written. It is NOT enough for unquoted attributes, URLs (href/src), inline event
  //    handlers, <script> or CSS; none of those are built from data in this app, and must not be.
  //  * fmtNum / fmtPct return only digits, separators, '%', 'NaN' or '∞', so they are safe in either context.
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const moneyHtml = (n) => esc(fmtMoney(n));   // fmtMoney includes the currency text, which is user data
  // Small DOM builder: string children become text nodes.
  function node(tag, cls, ...kids) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    n.append(...kids);
    return n;
  }
  function fmtTime(ms) {
    const t = Math.max(0, Math.ceil(ms / 1000));
    const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
    return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
  }
  function fmtHMS(ms) {
    const t = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  const levelMs = (i) => (state.structure[i] ? state.structure[i].minutes * 60000 : 0);
  function levelNumber(i) {
    let n = 0;
    for (let k = 0; k <= i && k < state.structure.length; k++) if (state.structure[k].type === 'level') n++;
    return n;
  }
  function describe(lv) {
    if (!lv) return '—';
    if (lv.type === 'break') return `休息 ${lv.minutes} 分钟`;
    return `${fmtNum(lv.sb)} / ${fmtNum(lv.bb)}${lv.ante ? ` (ante ${fmtNum(lv.ante)})` : ''}`;
  }

  // ---------- Clock ----------
  const C = () => state.clock;
  function remaining() {
    const c = C();
    if (c.running && c.endsAt) return c.endsAt - Date.now();
    if (c.remainingMs != null) return c.remainingMs;
    return levelMs(c.level);
  }
  function play() {
    const c = C();
    if (c.running) return;
    if (c.level >= state.structure.length) return;
    c.endsAt = Date.now() + remaining();
    c.running = true;
    c.lastTick = Date.now();
    if (!c.startedAt) c.startedAt = Date.now();
    unlockAudio();
    save(); render();
  }
  function pause() {
    const c = C();
    if (!c.running) return;
    accrueElapsed();
    c.remainingMs = Math.max(0, c.endsAt - Date.now());
    c.running = false; c.endsAt = null;
    save(); render();
  }
  function accrueElapsed() {
    const c = C();
    if (c.running && c.lastTick) {
      const now = Date.now();
      c.elapsedMs += now - c.lastTick;
      c.lastTick = now;
    }
  }
  function goto(i, announce) {
    const c = C();
    i = Math.max(0, Math.min(state.structure.length - 1, i));
    c.level = i;
    c.remainingMs = levelMs(i);
    if (c.running) c.endsAt = Date.now() + c.remainingMs;
    lastWarnLevel = -1;
    if (announce) announceLevel();
    save(); render();
  }
  function adjust(deltaMs) {
    const c = C();
    const r = Math.max(1000, remaining() + deltaMs);
    if (c.running) c.endsAt = Date.now() + r; else c.remainingMs = r;
    save(); render();
  }

  let lastWarnLevel = -1;
  function tick() {
    const c = C();
    if (c.running) {
      accrueElapsed();
      let r = c.endsAt - Date.now();
      if (r <= 60000 && r > 0 && lastWarnLevel !== c.level && state.structure[c.level].minutes > 1) {
        lastWarnLevel = c.level;
        beep([880], 0.15);
      }
      // advance levels (handles long sleeps / closed tab)
      let advanced = false;
      while (r <= 0) {
        if (c.level >= state.structure.length - 1) {
          c.running = false; c.endsAt = null; c.remainingMs = 0;
          save(); render();
          return;
        }
        c.level++;
        c.endsAt += levelMs(c.level);
        r = c.endsAt - Date.now();
        advanced = true;
      }
      if (advanced) { lastWarnLevel = -1; announceLevel(); save(); render(); }
      if (Date.now() - lastSave > 5000) save();
    }
    renderClock();
  }

  // ---------- Sound ----------
  let audioCtx = null;
  function unlockAudio() {
    try {
      if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === 'suspended') audioCtx.resume();
    } catch (e) { /* ignore */ }
  }
  function beep(freqs, dur = 0.25) {
    if (!state.settings.sound) return;
    unlockAudio();
    if (!audioCtx) return;
    let t = audioCtx.currentTime;
    for (const f of freqs) {
      const o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.35, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g).connect(audioCtx.destination);
      o.start(t); o.stop(t + dur + 0.05);
      t += dur * 0.9;
    }
  }
  function announceLevel() {
    const lv = state.structure[C().level];
    const msg = lv.type === 'break' ? `☕ 休息时间 · ${lv.minutes} 分钟` : `Level ${levelNumber(C().level)} · 盲注 ${describe(lv)}`;
    showBanner(msg);
    beep([660, 880, 1100], 0.22);
  }
  let bannerTimer;
  function showBanner(msg, ms = 6000) {
    const b = $('banner');
    b.textContent = msg;
    b.classList.remove('hidden');
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(() => b.classList.add('hidden'), ms);
  }

  // ---------- Money / payouts ----------
  function totals() {
    const s = state.settings, ps = state.players;
    const players = ps.length;
    const active = ps.filter((p) => !p.out).length;
    const rebuys = ps.reduce((a, p) => a + (p.rebuys || 0), 0);
    const addons = ps.filter((p) => p.addon).length;
    const gross = players * s.buyIn + rebuys * s.rebuyCost + addons * s.addonCost;
    const net = gross * (1 - (s.rake || 0) / 100);
    const computed = Math.max(net, s.guarantee || 0);
    const manual = s.poolOverride > 0;
    const pool = manual ? s.poolOverride : computed;
    const chips = players * s.startStack + rebuys * s.rebuyChips + addons * s.addonChips;
    return { players, active, rebuys, addons, entries: players + rebuys, gross, net, computed, manual, pool, chips };
  }
  function autoPercents(entries) {
    if (entries <= 1) return [100];
    if (entries <= 6) return [65, 35];
    if (entries <= 10) return [50, 30, 20];
    if (entries <= 20) return [45, 27, 18, 10];
    if (entries <= 30) return [40, 25, 16, 11, 8];
    if (entries <= 50) return [35, 22, 15, 11, 9, 8];
    if (entries <= 80) return [30, 19, 13, 10, 8, 7, 7, 6];
    return [27, 17, 12, 9, 7.5, 6.5, 5.5, 4.5, 4, 3.5, 3.5];
  }
  // Payout rows for a given config; returns [{place, pct, amt}]
  function computePayouts(cfg, pool, entries) {
    const mode = cfg && cfg.rows && cfg.rows.length ? cfg.mode : 'auto';
    if (mode === 'amount') {
      return cfg.rows.map((a, i) => ({ place: i + 1, amt: a, pct: pool ? (a / pool) * 100 : 0 }));
    }
    const pct = mode === 'percent' ? cfg.rows : autoPercents(entries);
    const amts = pct.map((p) => Math.floor((pool * p) / 100));
    const sum = pct.reduce((a, b) => a + b, 0);
    // round to whole units; when the percents add to 100, the remainder goes to 1st
    if (amts.length && Math.abs(sum - 100) < 1e-6) amts[0] += Math.round(pool - amts.reduce((a, b) => a + b, 0));
    return pct.map((p, i) => ({ place: i + 1, pct: p, amt: amts[i] }));
  }
  function payouts() {
    const t = totals();
    return computePayouts(state.settings.payout, t.pool, t.entries);
  }

  // ---------- Players ----------
  function addPlayer(name) {
    name = String(name || '').trim();
    if (!name) return;
    state.players.push({ id: state.nextId++, name, rebuys: 0, addon: false, out: false, place: null });
  }
  function eliminate(id) {
    const p = state.players.find((x) => x.id === id);
    if (!p || p.out) return;
    const active = state.players.filter((x) => !x.out).length;
    p.out = true; p.place = active; p.outAt = Date.now();
    const left = active - 1;
    if (left === 1) {
      const w = state.players.find((x) => !x.out);
      w.place = 1;
      showBanner(`🏆 冠军：${w.name}`);
      beep([523, 659, 784, 1047], 0.3);
      pause();
    } else {
      showBanner(`${p.name} 出局 · 第 ${p.place} 名`);
    }
  }
  function restore(id) {
    const p = state.players.find((x) => x.id === id);
    if (!p || !p.out) return;
    // players who busted after this one (better place) keep their places; shift those with worse place? Simpler: recompute.
    p.out = false; p.place = null; p.outAt = null;
    recomputePlaces();
  }
  function recomputePlaces() {
    const outs = state.players.filter((x) => x.out).sort((a, b) => (a.outAt || 0) - (b.outAt || 0));
    const n = state.players.length;
    outs.forEach((p, i) => { p.place = n - i; });
    const act = state.players.filter((x) => !x.out);
    state.players.forEach((p) => { if (!p.out) p.place = act.length === 1 ? 1 : null; });
  }

  // ---------- Render ----------
  function render() {
    renderHeader();
    renderStats();
    renderClock();
    renderStructure();
    renderPayouts();
    renderPlayers();
    renderChips();
  }
  function renderHeader() {
    if (!$('tName').isContentEditable) $('tName').textContent = state.settings.name || 'Poker Tournament';
    document.title = (state.settings.name || 'Poker') + ' · Dashboard';
    $('btnSound').textContent = state.settings.sound ? '🔔' : '🔕';
  }
  function renderStats() {
    const t = totals();
    $('sActive').textContent = t.active;
    $('sPlayers').textContent = t.players;
    $('sEntries').textContent = t.entries;
    $('sPool').textContent = fmtMoney(t.pool);
    $('sPoolSub').textContent = t.manual ? '手动设置' : `买入 ${fmtMoney(state.settings.buyIn)}`;
    $('sChips').textContent = fmtNum(t.chips);
    $('sRebuys').textContent = t.rebuys;
    $('sAddons').textContent = t.addons;
    if (t.active > 0) {
      const avg = t.chips / t.active;
      $('sAvg').textContent = fmtNum(avg);
      const lv = currentPlayLevel();
      $('sAvgBB').textContent = lv ? `${(avg / lv.bb).toFixed(1)} BB` : '';
    } else { $('sAvg').textContent = '–'; $('sAvgBB').textContent = ''; }
  }
  function currentPlayLevel() {
    for (let i = C().level; i >= 0; i--) if (state.structure[i] && state.structure[i].type === 'level') return state.structure[i];
    return state.structure.find((x) => x.type === 'level');
  }
  function renderClock() {
    const c = C();
    const lv = state.structure[c.level];
    const r = remaining();
    const total = levelMs(c.level) || 1;
    const t = $('cTime');
    t.textContent = fmtTime(r);
    t.classList.toggle('paused', !c.running && c.startedAt != null);
    t.classList.toggle('warn', r <= 60000 && r > 10000);
    t.classList.toggle('crit', r <= 10000 && c.running);
    $('cBar').style.width = Math.min(100, Math.max(0, (1 - r / total) * 100)) + '%';

    const isBreak = lv && lv.type === 'break';
    $('cLevel').textContent = isBreak ? 'Break · 休息' : `Level ${levelNumber(c.level)}`;
    $('cBlinds').classList.toggle('is-break', isBreak);
    if (isBreak) {
      const nxt = state.structure.slice(c.level + 1).find((x) => x.type === 'level');
      $('cSBBB').textContent = nxt ? `${fmtNum(nxt.sb)} / ${fmtNum(nxt.bb)}` : '—';
      $('cAnte').textContent = nxt && nxt.ante ? fmtNum(nxt.ante) : '–';
    } else if (lv) {
      $('cSBBB').textContent = `${fmtNum(lv.sb)} / ${fmtNum(lv.bb)}`;
      $('cAnte').textContent = lv.ante ? fmtNum(lv.ante) : '–';
    }
    const next = state.structure[c.level + 1];
    $('cNext').textContent = next ? `下一级别：${describe(next)}` : '最后一个级别';

    const btn = $('btnPlay');
    btn.textContent = c.running ? '⏸ 暂停' : (c.startedAt ? '▶ 继续' : '▶ 开始');

    // status pill
    const pill = $('statusPill');
    const t2 = totals();
    pill.className = 'pill';
    if (t2.players > 1 && t2.active === 1) { pill.textContent = '比赛结束'; pill.classList.add('done'); }
    else if (c.running && isBreak) { pill.textContent = '休息中'; pill.classList.add('break'); }
    else if (c.running) { pill.textContent = '进行中'; pill.classList.add('running'); }
    else if (c.startedAt) { pill.textContent = '已暂停'; pill.classList.add('paused'); }
    else pill.textContent = '未开始';

    $('sElapsed').textContent = fmtHMS(c.elapsedMs);
    // time to next break
    let ms = null;
    if (!isBreak) {
      ms = r;
      let found = false;
      for (let i = c.level + 1; i < state.structure.length; i++) {
        if (state.structure[i].type === 'break') { found = true; break; }
        ms += levelMs(i);
      }
      if (!found) ms = null;
    }
    $('sBreak').textContent = isBreak ? '休息中' : ms == null ? '–' : fmtTime(ms);
  }
  function renderStructure() {
    const c = C();
    let html = '<thead><tr><th>级别</th><th>小盲</th><th>大盲</th><th>前注</th><th>时长</th></tr></thead><tbody>';
    let n = 0;
    state.structure.forEach((lv, i) => {
      const cls = ['clickable', i === c.level ? 'current' : i < c.level ? 'past' : '', lv.type === 'break' ? 'brk' : ''].join(' ');
      if (lv.type === 'break') {
        html += `<tr class="${cls}" data-i="${i}"><td>☕ 休息</td><td colspan="3"></td><td>${esc(lv.minutes)}′</td></tr>`;
      } else {
        n++;
        html += `<tr class="${cls}" data-i="${i}"><td>${n}</td><td>${fmtNum(lv.sb)}</td><td>${fmtNum(lv.bb)}</td><td>${lv.ante ? fmtNum(lv.ante) : '–'}</td><td>${esc(lv.minutes)}′</td></tr>`;
      }
    });
    $('structTbl').innerHTML = html + '</tbody>';
    const cur = $('structTbl').querySelector('tr.current');
    if (cur) {
      const wrap = $('structTbl').parentElement;
      wrap.scrollTop = Math.max(0, cur.offsetTop - wrap.clientHeight / 2 + cur.offsetHeight);
    }
  }
  function renderPayouts() {
    const ps = payouts();
    const byPlace = {};
    state.players.forEach((p) => { if (p.place) byPlace[p.place] = p.name; });
    const mode = state.settings.payout.rows.length ? state.settings.payout.mode : 'auto';
    $('paidCount').textContent = `前 ${ps.length} 名获奖 · ${mode === 'auto' ? '自动' : mode === 'percent' ? '自定义 %' : '固定金额'}`;
    let html = '<thead><tr><th>名次</th><th>选手</th><th>%</th><th>奖金</th></tr></thead><tbody>';
    ps.forEach((p) => {
      const name = byPlace[p.place];
      html += `<tr><td>${p.place === 1 ? '🥇' : p.place === 2 ? '🥈' : p.place === 3 ? '🥉' : p.place}</td><td class="${name ? 'winner' : ''}">${name ? esc(name) : '<span class="muted">—</span>'}</td><td>${fmtPct(p.pct)}</td><td>${moneyHtml(p.amt)}</td></tr>`;
    });
    $('payTbl').innerHTML = html + '</tbody>';
  }
  function renderPlayers() {
    const q = $('search').value.trim().toLowerCase();
    const pay = payouts();
    const list = state.players
      .filter((p) => !q || p.name.toLowerCase().includes(q))
      .sort((a, b) => (a.out - b.out) || (a.out ? a.place - b.place : a.id - b.id));
    if (!state.players.length) {
      $('playerList').innerHTML = '<li class="empty">还没有选手，在上面输入名字添加。</li>';
      return;
    }
    const s = state.settings;
    $('playerList').innerHTML = list.map((p) => {
      const prize = p.place && pay[p.place - 1] ? moneyHtml(pay[p.place - 1].amt) : '';
      const tags = (p.rebuys ? `<span class="tag r">R×${esc(p.rebuys)}</span>` : '') + (p.addon ? '<span class="tag a">A</span>' : '');
      const place = p.place ? `#${esc(p.place)}` : '';
      const id = esc(p.id);
      const acts = p.out
        ? `<button class="btn xs" data-act="restore" data-id="${id}" title="撤销出局">↺</button>`
        : `<button class="btn xs" data-act="rebuy" data-id="${id}" title="重购 (${moneyHtml(s.rebuyCost)})">R+</button>`
          + (p.rebuys ? `<button class="btn xs" data-act="unrebuy" data-id="${id}" title="撤销重购">R−</button>` : '')
          + `<button class="btn xs" data-act="addon" data-id="${id}" title="加码 (${moneyHtml(s.addonCost)})">${p.addon ? 'A✓' : 'A'}</button>`
          + `<button class="btn xs danger" data-act="out" data-id="${id}" title="出局">✕</button>`;
      return `<li class="${p.out ? 'out' : ''}"><span class="place">${place}</span><span class="pname">${esc(p.name)}${tags}</span>${prize ? `<span class="prize">${prize}</span>` : ''}<span class="acts">${acts}</span></li>`;
    }).join('') + `<li class="empty" style="justify-content:flex-end"><button class="btn xs ghost danger" data-act="clear">清空所有选手</button></li>`;
  }

  // ---------- Settings dialog ----------
  function openSettings() {
    const f = $('settingsForm');
    const s = state.settings;
    for (const k of ['name', 'currency', 'buyIn', 'startStack', 'rebuyCost', 'rebuyChips', 'addonCost', 'addonChips', 'rake', 'guarantee']) {
      f.elements[k].value = s[k] ?? '';
    }
    $('dlgSettings').showModal();
  }
  $('dlgSettings').addEventListener('close', () => {
    if ($('dlgSettings').returnValue !== 'save') return;
    const f = $('settingsForm');
    const s = state.settings;
    s.name = f.elements.name.value.trim() || 'Poker Tournament';
    s.currency = f.elements.currency.value;
    for (const k of ['buyIn', 'startStack', 'rebuyCost', 'rebuyChips', 'addonCost', 'addonChips', 'rake', 'guarantee']) {
      s[k] = Math.max(0, Number(f.elements[k].value) || 0);
    }
    save(); render();
  });

  // ---------- Blind structure editor ----------
  let draftStructure = [];
  const minChip = () => Math.min(...state.chips.map((c) => c.value).filter((v) => v > 0), Infinity);
  function openStructure() {
    draftStructure = JSON.parse(JSON.stringify(state.structure));
    $('bulkMinutes').value = '';
    renderEditTable();
    $('dlgStruct').showModal();
  }
  function renderEditTable() {
    const tb = $('editTbl').querySelector('tbody');
    const mc = minChip();
    let n = 0;
    tb.innerHTML = draftStructure.map((lv, i) => {
      const isB = lv.type === 'break';
      if (!isB) n++;
      const num = (k) => {
        if (isB) return '<td></td>';
        const bad = lv[k] > 0 && isFinite(mc) && lv[k] % mc !== 0;
        return `<td><input type="number" min="0" step="any" class="${bad ? 'bad' : ''}" title="${bad ? `不是最小筹码 ${esc(mc)} 的整数倍` : ''}" data-i="${i}" data-k="${k}" value="${esc(lv[k])}"></td>`;
      };
      const cur = i === C().level ? ' class="cur-row"' : '';
      return `<tr${cur}><td>${isB ? '☕' : n}</td><td>${isB ? '休息' : '级别'}</td>${num('sb')}${num('bb')}${num('ante')}<td><input type="number" min="1" step="any" data-i="${i}" data-k="minutes" value="${esc(lv.minutes)}"></td>`
        + `<td class="row-btns"><button type="button" class="btn xs" data-ins="${i}" title="在下方插入级别">+</button><button type="button" class="btn xs" data-up="${i}" title="上移">↑</button><button type="button" class="btn xs" data-down="${i}" title="下移">↓</button><button type="button" class="btn xs danger" data-del="${i}" title="删除">✕</button></td></tr>`;
    }).join('');
    const bad = tb.querySelectorAll('input.bad').length;
    $('structWarn').textContent = bad ? `⚠ 有 ${bad} 个数值不是最小筹码（${fmtNum(mc)}）的整数倍，实际无法用筹码支付。` : '';
  }
  function nextLevelAfter(i) {
    const prev = [...draftStructure.slice(0, i + 1)].reverse().find((x) => x.type === 'level') || L(100, 200, 0, 20);
    return L(prev.sb * 2, prev.bb * 2, prev.ante ? prev.bb * 2 : 0, prev.minutes);
  }
  $('editTbl').addEventListener('input', (e) => {
    const el = e.target;
    if (el.dataset.i == null) return;
    const lv = draftStructure[+el.dataset.i];
    const v = Math.max(0, Number(el.value) || 0);
    lv[el.dataset.k] = v;
    const mc = minChip();
    el.classList.toggle('bad', el.dataset.k !== 'minutes' && v > 0 && isFinite(mc) && v % mc !== 0);
  });
  $('editTbl').addEventListener('change', () => renderEditTable());
  $('editTbl').addEventListener('click', (e) => {
    const d = e.target.dataset;
    const swap = (a, b) => { if (b < 0 || b >= draftStructure.length) return; [draftStructure[a], draftStructure[b]] = [draftStructure[b], draftStructure[a]]; };
    if (d.del != null) draftStructure.splice(+d.del, 1);
    else if (d.ins != null) draftStructure.splice(+d.ins + 1, 0, nextLevelAfter(+d.ins));
    else if (d.up != null) swap(+d.up, +d.up - 1);
    else if (d.down != null) swap(+d.down, +d.down + 1);
    else return;
    renderEditTable();
  });
  $('addLevel').onclick = () => { draftStructure.push(nextLevelAfter(draftStructure.length - 1)); renderEditTable(); };
  $('addBreak').onclick = () => { draftStructure.push(B(10)); renderEditTable(); };
  $('presetTurbo').onclick = () => { draftStructure = preset('turbo'); renderEditTable(); };
  $('presetClub').onclick = () => { draftStructure = defaultStructure(); renderEditTable(); };
  $('presetStandard').onclick = () => { draftStructure = preset('standard'); renderEditTable(); };
  $('presetDeep').onclick = () => { draftStructure = preset('deep'); renderEditTable(); };
  $('applyMinutes').onclick = () => {
    const m = Number($('bulkMinutes').value);
    if (!(m > 0)) return;
    draftStructure.forEach((x) => { if (x.type === 'level') x.minutes = m; });
    renderEditTable();
  };
  $('dlgStruct').addEventListener('close', () => {
    if ($('dlgStruct').returnValue !== 'save') return;
    const cleaned = draftStructure.filter((x) => x.minutes > 0);
    if (!cleaned.length) return;
    const changed = JSON.stringify(cleaned) !== JSON.stringify(state.structure);
    state.structure = cleaned;
    if (changed) {
      const c = C();
      if (c.level >= cleaned.length) c.level = cleaned.length - 1;
      // keep remaining time if still within the new duration
      const r = Math.min(remaining(), levelMs(c.level));
      if (c.running) c.endsAt = Date.now() + r; else c.remainingMs = r;
    }
    save(); render();
  });

  // ---------- Chips ----------
  let draftChips = [];
  function sortedChips(list) { return [...list].filter((c) => c.value > 0).sort((a, b) => a.value - b.value); }
  // chip i can be colored up once every blind/ante from `from` onward is a multiple of the next larger chip
  function colorUpStatus(from) {
    const chips = sortedChips(state.chips);
    const vals = [];
    state.structure.slice(from).forEach((x) => { if (x.type === 'level') vals.push(x.sb, x.bb, x.ante); });
    const v = vals.filter((x) => x > 0);
    return chips.map((c, i) => {
      const next = chips[i + 1];
      return { ...c, removable: !!next && v.length > 0 && v.every((x) => x % next.value === 0) };
    });
  }
  function chipSvg(color, size = 44) {
    const edge = isLight(color) ? 'rgba(0,0,0,.35)' : 'rgba(255,255,255,.28)';
    return `<svg width="${size}" height="${size}" viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="20.5" fill="${esc(color)}" stroke="${edge}" stroke-width="1.5"/></svg>`;
  }
  function isLight(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
    if (!m) return false;
    const n = parseInt(m[1], 16);
    return ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000 > 150;
  }
  function renderChips() {
    const st = colorUpStatus(C().level);
    const stack = st.reduce((a, c) => a + c.value * (c.count || 0), 0);
    $('chipList').innerHTML = st.length ? st.map((c) => `
      <div class="chip-row${c.removable ? ' gone' : ''}">
        ${chipSvg(c.color)}
        <div class="chip-txt"><b class="mono">${fmtNum(c.value)}</b><span>${esc(c.name)}${c.removable ? ' · 可 color-up' : ''}</span></div>
        <span class="chip-cnt mono" title="每人起始数量">${c.count ? '×' + esc(c.count) : ''}</span>
      </div>`).join('') : '<div class="empty">还没有设置筹码。</div>';
    const s = state.settings.startStack;
    const inp = $('startStackInput');
    if (document.activeElement !== inp) inp.value = s;
    $('chipNote').innerHTML = !stack ? ''
      : stack === s ? `筹码组合合计 <b class="mono">${fmtNum(stack)}</b> ✓`
      : `<span class="warn-txt">筹码组合合计 ${fmtNum(stack)}，与起始筹码不一致</span>`;
  }
  function openChips() {
    draftChips = JSON.parse(JSON.stringify(state.chips));
    renderChipEdit();
    $('dlgChips').showModal();
  }
  function renderChipEdit() {
    $('chipEditTbl').querySelector('tbody').innerHTML = draftChips.map((c, i) => `
      <tr>
        <td><label class="chip-pick" title="点击修改颜色"><span class="chip-prev">${chipSvg(c.color, 34)}</span><input type="color" data-i="${i}" data-k="color" value="${esc(c.color)}"></label></td>
        <td><input data-i="${i}" data-k="name" value="${esc(c.name)}" maxlength="12"></td>
        <td><input type="number" min="1" step="any" data-i="${i}" data-k="value" value="${esc(c.value)}"></td>
        <td><input type="number" min="0" step="1" data-i="${i}" data-k="count" value="${esc(c.count || 0)}"></td>
        <td class="mono sub-cell">${fmtNum(c.value * (c.count || 0))}</td>
        <td><button type="button" class="btn xs danger" data-del="${i}">✕</button></td>
      </tr>`).join('');
    updateChipTotal();
  }
  function updateChipTotal() {
    const total = draftChips.reduce((a, c) => a + (c.value || 0) * (c.count || 0), 0);
    $('chipTotal').innerHTML = `每人起始筹码合计：<b class="mono">${fmtNum(total)}</b>（当前设置 ${fmtNum(state.settings.startStack)}）`;
    $('chipSync').disabled = !total || total === state.settings.startStack;
    $('chipSync').dataset.total = total;
  }
  $('chipEditTbl').addEventListener('input', (e) => {
    const el = e.target, i = el.dataset.i;
    if (i == null) return;
    const k = el.dataset.k;
    draftChips[+i][k] = k === 'name' || k === 'color' ? el.value : Math.max(0, Number(el.value) || 0);
    const row = el.closest('tr');
    if (k === 'color') row.querySelector('.chip-prev').innerHTML = chipSvg(el.value, 34);
    row.querySelector('.sub-cell').textContent = fmtNum(draftChips[+i].value * (draftChips[+i].count || 0));
    updateChipTotal();
  });
  $('chipEditTbl').addEventListener('click', (e) => {
    const d = e.target.dataset.del;
    if (d == null) return;
    draftChips.splice(+d, 1);
    renderChipEdit();
  });
  $('addChip').onclick = () => {
    const top = sortedChips(draftChips).pop();
    draftChips.push({ color: '#8a4fd6', name: '紫色', value: top ? top.value * 4 : 100, count: 0 });
    renderChipEdit();
  };
  $('resetChips').onclick = () => { draftChips = defaultChips(); renderChipEdit(); };
  $('chipSync').onclick = () => {
    const t = Number($('chipSync').dataset.total);
    if (t > 0) { state.settings.startStack = t; save(); renderStats(); updateChipTotal(); }
  };
  $('dlgChips').addEventListener('close', () => {
    if ($('dlgChips').returnValue !== 'save') return;
    state.chips = draftChips.filter((c) => c.value > 0).sort((a, b) => a.value - b.value);
    save(); render();
  });

  // ---------- Inline title editing ----------
  function editTitle() {
    const h = $('tName');
    if (h.isContentEditable) return;
    h.contentEditable = 'true';
    h.classList.add('editing');
    h.focus();
    const range = document.createRange();
    range.selectNodeContents(h);
    const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(range);
  }
  function finishTitle(commit) {
    const h = $('tName');
    if (!h.isContentEditable) return;
    h.contentEditable = 'false';
    h.classList.remove('editing');
    const v = h.textContent.replace(/\s+/g, ' ').trim().slice(0, 60);
    if (commit && v) { state.settings.name = v; save(); }
    renderHeader();
  }
  $('tName').addEventListener('click', editTitle);
  $('btnEditTitle').addEventListener('click', (e) => { e.preventDefault(); editTitle(); });
  $('tName').addEventListener('keydown', (e) => {
    if (!$('tName').isContentEditable) { if (e.key === 'Enter') { e.preventDefault(); editTitle(); } return; }
    if (e.key === 'Enter') { e.preventDefault(); finishTitle(true); }
    else if (e.key === 'Escape') { e.preventDefault(); finishTitle(false); }
  });
  $('tName').addEventListener('blur', () => finishTitle(true));
  $('tName').addEventListener('paste', (e) => {
    e.preventDefault();
    const t = (e.clipboardData || window.clipboardData).getData('text');
    document.execCommand('insertText', false, t.replace(/\s+/g, ' '));
  });

  // ---------- Templates ----------
  // A template is the reusable setup of a tournament: settings, blind structure, chips, payouts.
  // Only templates that pass validation are ever returned; damaged ones are backed up at boot (checkStoredTemplates).
  function cleanTemplates(arr) {
    return arr.filter((x) => !(isObj(x) && x.builtin)).flatMap((x) => { try { return [validateTemplate(x)]; } catch (e) { return []; } });
  }
  function loadUserTemplates() {
    try { const t = JSON.parse(localStorage.getItem(TPL_KEY) || '[]'); return Array.isArray(t) ? cleanTemplates(t) : []; } catch (e) { return []; }
  }
  function checkStoredTemplates() {
    let raw;
    try { raw = localStorage.getItem(TPL_KEY); } catch (e) { return; }
    if (!raw) return;
    let why = '';
    try {
      const t = JSON.parse(raw);
      if (!Array.isArray(t)) why = '不是模板列表';
      else {
        const n = t.filter((x) => !(isObj(x) && x.builtin)).length - cleanTemplates(t).length;
        if (n) why = `${n} 个模板无效，已隐藏`;
      }
    } catch (e) { why = '不是有效的 JSON'; }
    if (!why) return;
    const bk = quarantine(TPL_KEY, raw);
    bootWarnings.push(bk
      ? `⚠ 已保存的模板有问题（${why}）。原数据已备份为「${bk}」。`
      : `⚠ 已保存的模板有问题（${why}），且无法备份。为保护原数据，本次不会保存模板修改。`);
  }
  function loadTemplates() { return [builtinTemplate(), ...loadUserTemplates()]; }
  function storeTemplates(list) {
    if (locked.has(TPL_KEY)) { showBanner('模板未保存：已保存的模板数据损坏且无法备份，为保护它暂不写入', 10000); return false; }
    try { localStorage.setItem(TPL_KEY, JSON.stringify(list.filter((x) => !x.builtin))); return true; } catch (e) { showBanner('保存失败：浏览器存储不可用'); return false; }
  }
  function snapshotConfig() {
    const st = JSON.parse(JSON.stringify(state.settings));
    delete st.sound;
    return { settings: st, structure: JSON.parse(JSON.stringify(state.structure)), chips: JSON.parse(JSON.stringify(state.chips)) };
  }
  function tplSummary(t) {
    const c = t.config, s = c.settings;
    const levels = c.structure.filter((x) => x.type === 'level');
    const mins = [...new Set(levels.map((x) => x.minutes))];
    const cur = s.currency || '';
    const pay = s.payout && s.payout.rows && s.payout.rows.length ? (s.payout.mode === 'amount' ? '固定金额' : '自定义 %') : '自动分奖';
    return [`买入 ${cur}${fmtNum(s.buyIn)}`, `起始 ${fmtNum(s.startStack)}`, `${levels.length} 级 · ${mins.length === 1 ? mins[0] + ' 分钟' : '时长不一'}`, `${c.chips.length} 种筹码`, pay].join(' · ');
  }
  function fmtDate(ts) {
    const d = new Date(ts);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
  function openTemplates() {
    $('tplName').value = state.settings.name || '';
    renderTemplates();
    $('dlgTpl').showModal();
  }
  function renderTemplates() {
    const list = [builtinTemplate(), ...loadUserTemplates().sort((a, b) => b.updatedAt - a.updatedAt)];
    $('tplList').innerHTML = list.length ? list.map((t) => `
      <li>
        <div class="tpl-main">
          <b>${esc(t.name)}${t.builtin ? ' <span class="tag a">内置</span>' : ''}</b>
          <span class="muted">${esc(tplSummary(t))}</span>
          <span class="muted tpl-date">${t.builtin ? '俱乐部标准设置 · 所有设备都有' : '保存于 ' + esc(fmtDate(t.updatedAt))}</span>
        </div>
        <div class="tpl-acts">
          <button type="button" class="btn sm primary" data-tpl="load" data-id="${esc(t.id)}">使用</button>
          ${t.builtin ? '' : `<button type="button" class="btn sm" data-tpl="update" data-id="${esc(t.id)}" title="用当前设置覆盖这个模板">更新</button>
          <button type="button" class="btn sm" data-tpl="rename" data-id="${esc(t.id)}">重命名</button>`}
          <button type="button" class="btn sm" data-tpl="share" data-id="${esc(t.id)}" title="生成链接，在手机或其他电脑上打开即可导入">分享链接</button>
          ${t.builtin ? '' : `<button type="button" class="btn sm danger" data-tpl="del" data-id="${esc(t.id)}">删除</button>`}
        </div>
      </li>`).join('') : '<li class="empty">还没有模板。把当前的盲注、筹码、买入和奖金设置存成模板，下次比赛一键套用。</li>';
  }
  function applyTemplate(t, fresh) {
    const c = JSON.parse(JSON.stringify(t.config));
    const sound = state.settings.sound;
    state.settings = migrateSettings({ ...defaultState().settings, ...c.settings, sound });
    state.structure = c.structure && c.structure.length ? c.structure : preset('standard');
    state.chips = c.chips && c.chips.length ? c.chips : defaultChips();
    if (fresh) {
      state.clock = defaultState().clock;
      state.players = [];
    } else {
      const k = state.clock;
      if (k.level >= state.structure.length) k.level = state.structure.length - 1;
      const rem = Math.min(remaining(), levelMs(k.level));
      if (k.running) k.endsAt = Date.now() + rem; else k.remainingMs = rem;
    }
    lastWarnLevel = -1;
    save(); render();
  }
  $('tplSaveNew').onclick = () => {
    const name = $('tplName').value.trim() || state.settings.name || '我的模板';
    const list = loadUserTemplates();
    const same = list.find((t) => t.name === name);
    const doSave = () => {
      const now = Date.now();
      if (same) { same.config = snapshotConfig(); same.updatedAt = now; }
      else list.push({ id: 't' + now.toString(36) + Math.random().toString(36).slice(2, 6), name, config: snapshotConfig(), createdAt: now, updatedAt: now });
      if (storeTemplates(list)) { renderTemplates(); showBanner(`已保存模板「${name}」`); }
    };
    if (same) {
      $('dlgTpl').close();
      ask(`已经有名为「${name}」的模板，要覆盖吗？`, '覆盖').then((ok) => { if (ok) doSave(); openTemplates(); });
    } else doSave();
  };
  $('tplList').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-tpl]');
    if (!b) return;
    const list = loadTemplates();
    const t = list.find((x) => x.id === b.dataset.id);
    if (!t) return;
    const act = b.dataset.tpl;
    if (act === 'load') {
      const fresh = $('tplFresh').checked;
      $('dlgTpl').close();
      ask(fresh ? `使用模板「${t.name}」开始新比赛？当前的选手名单和计时会被清空。` : `把模板「${t.name}」的设置套用到当前比赛？（保留选手和计时）`, fresh ? '开始新比赛' : '套用').then((ok) => {
        if (ok) { applyTemplate(t, fresh); showBanner(`已使用模板「${t.name}」`); }
      });
    } else if (act === 'share') {
      $('dlgTpl').close();
      openShare(t);
    } else if (act === 'update') {
      $('dlgTpl').close();
      ask(`用当前的设置覆盖模板「${t.name}」？`, '更新').then((ok) => {
        if (ok) { t.config = snapshotConfig(); t.updatedAt = Date.now(); storeTemplates(list); showBanner(`模板「${t.name}」已更新`); }
        openTemplates();
      });
    } else if (act === 'rename') {
      const li = b.closest('li');
      const main = li.querySelector('.tpl-main b');
      const inp = document.createElement('input');
      inp.value = t.name; inp.maxLength = 40; inp.className = 'tpl-rename';
      main.replaceWith(inp); inp.focus(); inp.select();
      const done = (commit) => {
        const v = inp.value.trim();
        if (commit && v && v !== t.name) { t.name = v; t.updatedAt = Date.now(); storeTemplates(list); }
        renderTemplates();
      };
      inp.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); done(true); } else if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); done(false); } });
      inp.addEventListener('blur', () => done(true));
    } else if (act === 'del') {
      $('dlgTpl').close();
      ask(`删除模板「${t.name}」？`, '删除').then((ok) => {
        if (ok) storeTemplates(list.filter((x) => x.id !== t.id));
        openTemplates();
      });
    }
  });
  // ---------- Share a template as a link (#tpl=...) ----------
  function b64urlEncode(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    bytes.forEach((b) => { bin += String.fromCharCode(b); });
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function b64urlDecode(s) {
    const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
    return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
  }
  function shareUrl(t) {
    const payload = b64urlEncode(JSON.stringify({ v: 1, name: t.name, config: t.config }));
    return `${location.origin}${location.pathname}#tpl=${payload}`;
  }
  let shareTarget = null;
  function openShare(t) {
    shareTarget = t;
    const url = shareUrl(t);
    $('shareTitle').textContent = `分享模板「${t.name}」`;
    $('shareUrl').value = url;
    $('shareNative').hidden = !navigator.share;
    $('shareCopied').textContent = '';
    $('dlgShare').showModal();
  }
  $('shareCopy').onclick = async () => {
    const box = $('shareUrl');
    let ok = false;
    try { await navigator.clipboard.writeText(box.value); ok = true; } catch (e) {
      try { box.focus(); box.select(); ok = document.execCommand('copy'); } catch (e2) { /* ignore */ }
    }
    $('shareCopied').textContent = ok ? '已复制，粘贴发到手机上打开即可' : '复制失败，请长按上面的链接手动复制';
  };
  $('shareNative').onclick = () => {
    if (!navigator.share || !shareTarget) return;
    navigator.share({ title: shareTarget.name, text: `比赛模板：${shareTarget.name}`, url: $('shareUrl').value }).catch(() => {});
  };
  $('tplShareCurrent').onclick = () => {
    $('dlgTpl').close();
    openShare({ name: state.settings.name || '当前设置', config: snapshotConfig() });
  };

  // Opening a #tpl= link imports the template
  let incoming = null;
  function readShareLink(hash) {
    if (hash.length > LIMITS.shareChars) throw new ValidationError(['链接太长']);
    const m = /^#tpl=([A-Za-z0-9_-]+)$/.exec(hash);
    if (!m) throw new ValidationError(['链接格式不正确（可能复制不完整）']);
    let data;
    try { data = JSON.parse(b64urlDecode(m[1])); } catch (e) { throw new ValidationError(['链接内容已损坏（可能复制不完整）']); }
    const c = checker();
    let config = null;
    if (c.obj(data, '链接内容')) {
      if (data.v !== 1) c.bad('链接版本', `不支持（收到 ${kindOf(data.v)}）`);
      config = checkTemplateConfig(c, data.config, 'config');
    }
    finish(c, null);
    const name = typeof data.name === 'string' && data.name.trim() ? data.name.trim().slice(0, 40) : '分享的模板';
    return { name, config };
  }
  function checkIncomingTemplate() {
    if (!location.hash.startsWith('#tpl=')) return;
    const hash = location.hash;
    history.replaceState(null, '', location.pathname + location.search);
    try { incoming = readShareLink(hash); } catch (err) {
      incoming = null;
      showBanner('链接里的模板无法使用：' + errText(err), 10000);
      return;
    }
    document.querySelectorAll('dialog[open]').forEach((d) => d.close());
    $('inName').textContent = incoming.name;
    $('inSummary').textContent = tplSummary(incoming);
    $('dlgIncoming').showModal();
  }
  $('dlgIncoming').addEventListener('close', () => {
    const v = $('dlgIncoming').returnValue;
    if (!incoming || (v !== 'use' && v !== 'save')) { incoming = null; return; }
    const list = loadUserTemplates();
    const now = Date.now();
    const existing = list.find((x) => x.name === incoming.name);
    const t = existing || { id: 't' + now.toString(36) + Math.random().toString(36).slice(2, 6), name: incoming.name, createdAt: now };
    t.config = incoming.config; t.updatedAt = now;
    if (!existing) list.push(t);
    storeTemplates(list);
    if (v === 'use') { applyTemplate(t, true); showBanner(`已导入并使用模板「${t.name}」`); }
    else showBanner(`已保存模板「${t.name}」，可在 📁 模板 里使用`);
    incoming = null;
  });
  window.addEventListener('hashchange', checkIncomingTemplate);

  $('tplExport').onclick = () => {
    const list = loadUserTemplates();
    if (!list.length) { showBanner('还没有模板可以导出'); return; }
    const json = JSON.stringify({ type: 'poker-dashboard-templates', version: 1, templates: list }, null, 2);
    try { navigator.clipboard?.writeText(json).then(() => showBanner('模板已复制到剪贴板，也已下载文件'), () => {}); } catch (e) { /* ignore */ }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    a.download = 'poker-templates.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  $('tplImport').onchange = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      // all or nothing: one bad template rejects the whole file, so the saved list is never half-updated
      if (file.size > LIMITS.fileBytes) throw new ValidationError([`文件太大（上限 ${LIMITS.fileBytes / 1048576} MB）`]);
      let data;
      try { data = JSON.parse(await file.text()); } catch (x) { throw new ValidationError(['不是有效的 JSON 文件']); }
      const raw = Array.isArray(data) ? data : isObj(data) && Array.isArray(data.templates) ? data.templates : null;
      if (!raw) throw new ValidationError([isObj(data) && 'structure' in data ? '这是比赛数据文件，请在 ⚙ 设置 → 导入 JSON 中导入' : '文件里没有模板列表']);
      const c = checker();
      const items = raw.filter((t) => !(isObj(t) && t.builtin));
      const incoming = c.arr(items, '模板列表', LIMITS.templates, 1) ? items.map((t, i) => checkTemplate(c, t, `模板 ${i + 1}`)) : [];
      finish(c, null);
      const list = loadUserTemplates();
      incoming.forEach((t) => {
        const i = list.findIndex((x) => x.id === t.id || x.name === t.name);
        if (i >= 0) list[i] = t; else list.push(t);
      });
      if (!storeTemplates(list)) return;   // storeTemplates already explained why
      renderTemplates();
      showBanner(`已导入 ${incoming.length} 个模板`);
    } catch (err) { showBanner('导入失败：' + errText(err), 10000); }
  };

  // ---------- Starting stack (inline on the chip card) ----------
  function setStartStack(v) {
    v = Math.max(0, Math.round(Number(v) || 0));
    if (!v) { renderChips(); return; }
    const s = state.settings;
    if (s.rebuyChips === s.startStack) s.rebuyChips = v; // keep rebuy = start stack when they matched
    s.startStack = v;
    save(); renderStats(); renderChips();
  }
  $('startStackInput').addEventListener('change', (e) => setStartStack(e.target.value));
  $('startStackInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } });

  // ---------- Buy-in & prize pool editor ----------
  const POOL_FIELDS = ['buyIn', 'rebuyCost', 'addonCost', 'rake', 'guarantee', 'poolOverride'];
  function openPool() {
    const s = state.settings;
    POOL_FIELDS.forEach((k) => { $('pf_' + k).value = s[k] ? s[k] : (k === 'poolOverride' ? '' : 0); });
    $('pf_currency').value = s.currency;
    updatePoolPreview();
    $('dlgPool').showModal();
  }
  function readPoolForm() {
    const o = {};
    POOL_FIELDS.forEach((k) => { o[k] = Math.max(0, Number($('pf_' + k).value) || 0); });
    o.rake = Math.min(100, o.rake);
    o.currency = $('pf_currency').value;
    return o;
  }
  function updatePoolPreview() {
    const saved = { ...state.settings };
    Object.assign(state.settings, readPoolForm());
    const t = totals();
    const s = state.settings;
    const cur = (n) => fmtMoney(n);
    const parts = [`${t.players} 人 × ${cur(s.buyIn)}`];
    if (t.rebuys) parts.push(`${t.rebuys} 次重购 × ${cur(s.rebuyCost)}`);
    if (t.addons) parts.push(`${t.addons} 次加码 × ${cur(s.addonCost)}`);
    // built from DOM nodes: strings passed to node() become text, never markup
    const rows = [node('div', '', `${parts.join(' + ')} = `, node('b', '', cur(t.gross)))];
    if (s.rake) rows.push(node('div', '', `扣除抽水 ${s.rake}% → ${cur(t.net)}`));
    if (s.guarantee && s.guarantee > t.net) rows.push(node('div', '', `低于保底，按保底 ${cur(s.guarantee)}`));
    rows.push(t.manual
      ? node('div', 'pool-final', '奖池（手动）：', node('b', '', cur(t.pool)), ' ', node('span', 'muted', `· 自动计算为 ${cur(t.computed)}`))
      : node('div', 'pool-final', '奖池：', node('b', '', cur(t.pool))));
    $('poolPreview').replaceChildren(...rows);
    Object.assign(state.settings, saved);
  }
  $('dlgPool').addEventListener('input', updatePoolPreview);
  $('pfClearOverride').onclick = () => { $('pf_poolOverride').value = ''; updatePoolPreview(); };
  $('dlgPool').addEventListener('close', () => {
    if ($('dlgPool').returnValue !== 'save') return;
    Object.assign(state.settings, readPoolForm());
    save(); render();
  });

  // ---------- Payout editor ----------
  let draftPay = { mode: 'auto', rows: [] };
  function openPayout() {
    const cur = state.settings.payout;
    draftPay = JSON.parse(JSON.stringify(cur.rows.length ? cur : { mode: 'auto', rows: [] }));
    renderPayEdit();
    $('dlgPayout').showModal();
  }
  function loadAutoInto(mode) {
    const t = totals();
    const auto = computePayouts({ mode: 'auto', rows: [] }, t.pool, t.entries);
    draftPay = { mode, rows: auto.map((r) => (mode === 'amount' ? r.amt : r.pct)) };
  }
  function renderPayEdit() {
    const t = totals();
    const mode = draftPay.mode;
    document.querySelectorAll('#payModes button').forEach((b) => b.classList.toggle('on', b.dataset.mode === mode));
    $('payPool').textContent = `当前奖池 ${fmtMoney(t.pool)} · 报名 ${t.entries}`;
    const calc = mode === 'auto' ? computePayouts({ mode: 'auto', rows: [] }, t.pool, t.entries) : computePayouts(draftPay, t.pool, t.entries);
    $('payEditHead').innerHTML = `<tr><th>名次</th><th>${mode === 'amount' ? '金额' : '比例 %'}</th><th>${mode === 'amount' ? '占奖池' : '金额'}</th><th></th></tr>`;
    $('payEditTbl').querySelector('tbody').innerHTML = calc.map((r, i) => {
      const val = mode === 'auto' ? `<span class="mono">${fmtPct(r.pct)}</span>`
        : `<input type="number" min="0" step="any" data-i="${i}" value="${esc(draftPay.rows[i])}">`;
      const other = mode === 'amount' ? fmtPct(r.pct) : moneyHtml(r.amt);
      return `<tr><td>${r.place}</td><td>${val}</td><td class="mono calc-cell">${other}</td><td>${mode === 'auto' ? '' : `<button type="button" class="btn xs danger" data-del="${i}">✕</button>`}</td></tr>`;
    }).join('');
    $('payRowBtns').hidden = mode === 'auto';
    $('payAutoNote').hidden = mode !== 'auto';
    updatePaySum();
  }
  function updatePaySum() {
    const t = totals();
    const mode = draftPay.mode;
    let msg = '', bad = false;
    if (mode === 'percent') {
      const sum = draftPay.rows.reduce((a, b) => a + b, 0);
      bad = Math.abs(sum - 100) > 1e-6;
      msg = `合计 ${fmtPct(sum)}${bad ? '，应为 100%' : ' ✓'}`;
    } else if (mode === 'amount') {
      const sum = draftPay.rows.reduce((a, b) => a + b, 0);
      bad = Math.abs(sum - t.pool) > 0.005;
      msg = `合计 ${fmtMoney(sum)}${bad ? `，奖池是 ${fmtMoney(t.pool)}（${sum > t.pool ? '超出' : '还剩'} ${fmtMoney(Math.abs(t.pool - sum))}）` : ' ✓ 正好等于奖池'}`;
    }
    $('paySum').textContent = msg;
    $('paySum').classList.toggle('warn-txt', bad);
  }
  $('payModes').addEventListener('click', (e) => {
    const m = e.target.dataset.mode;
    if (!m || m === draftPay.mode) return;
    if (m === 'auto') draftPay = { mode: 'auto', rows: [] };
    else if (draftPay.mode === 'auto' || !draftPay.rows.length) loadAutoInto(m);
    else {
      // convert existing rows between % and amount using the current pool
      const pool = totals().pool;
      const rows = computePayouts(draftPay, pool, totals().entries);
      draftPay = { mode: m, rows: rows.map((r) => (m === 'amount' ? r.amt : Math.round(r.pct * 10) / 10)) };
    }
    renderPayEdit();
  });
  $('payEditTbl').addEventListener('input', (e) => {
    const i = e.target.dataset.i;
    if (i == null) return;
    draftPay.rows[+i] = Math.max(0, Number(e.target.value) || 0);
    const t = totals();
    const r = computePayouts(draftPay, t.pool, t.entries)[+i];
    e.target.closest('tr').querySelector('.calc-cell').textContent = draftPay.mode === 'amount' ? fmtPct(r.pct) : fmtMoney(r.amt);
    updatePaySum();
  });
  $('payEditTbl').addEventListener('click', (e) => {
    const d = e.target.dataset.del;
    if (d == null) return;
    draftPay.rows.splice(+d, 1);
    renderPayEdit();
  });
  $('payAddRow').onclick = () => { draftPay.rows.push(0); renderPayEdit(); };
  $('payFromAuto').onclick = () => { loadAutoInto(draftPay.mode); renderPayEdit(); };
  $('payEven').onclick = () => {
    const n = draftPay.rows.length || 3, t = totals();
    draftPay.rows = Array.from({ length: n }, () => (draftPay.mode === 'amount' ? Math.floor(t.pool / n) : Math.round((100 / n) * 10) / 10));
    renderPayEdit();
  };
  $('dlgPayout').addEventListener('close', () => {
    if ($('dlgPayout').returnValue !== 'save') return;
    const rows = draftPay.rows.filter((x) => x > 0);
    state.settings.payout = draftPay.mode === 'auto' || !rows.length ? { mode: 'auto', rows: [] } : { mode: draftPay.mode, rows };
    save(); render();
  });

  // Enter inside a dialog field should not submit (and close) the dialog
  document.querySelectorAll('dialog').forEach((d) => d.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.matches('input:not([type=checkbox])')) e.preventDefault();
  }));

  // In-page confirm (native confirm/alert are blocked in some sandboxes)
  function ask(msg, okText = '确定') {
    return new Promise((resolve) => {
      const d = $('dlgConfirm');
      $('confirmMsg').textContent = msg;
      $('confirmOk').textContent = okText;
      d.returnValue = '';
      d.addEventListener('close', () => resolve(d.returnValue === 'ok'), { once: true });
      d.showModal();
    });
  }

  $('btnExport').onclick = () => {
    const json = JSON.stringify(state, null, 2);
    try { navigator.clipboard?.writeText(json).then(() => showBanner('数据已复制到剪贴板'), () => {}); } catch (e) { /* ignore */ }
    const blob = new Blob([json], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'poker-tournament.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  $('fileImport').onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    e.target.value = '';
    // 1) check everything on a separate copy; the running tournament is not touched yet
    let next;
    try {
      if (file.size > LIMITS.fileBytes) throw new ValidationError([`文件太大（上限 ${LIMITS.fileBytes / 1048576} MB）`]);
      let data;
      try { data = JSON.parse(await file.text()); } catch (x) { throw new ValidationError(['不是有效的 JSON 文件']); }
      if (isObj(data) && data.type === 'poker-dashboard-templates') throw new ValidationError(['这是模板文件，请在 📁 模板 → 导入 中导入']);
      if (!isObj(data) || !('structure' in data)) throw new ValidationError(['不是比赛数据文件（缺少 structure 盲注结构）']);
      next = validateState(normalizeLoaded(data));
    } catch (err) { showBanner('导入失败：' + errText(err), 10000); return; }
    // 2) swap it in; if drawing it fails for any reason, put the old tournament back
    const prev = state;
    try { state = next; lastWarnLevel = -1; render(); } catch (err) {
      state = prev; render();
      showBanner('导入失败：数据无法显示，已保留原来的比赛', 10000);
      return;
    }
    // 3) only now persist it
    $('dlgSettings').close('cancel');
    save();
    showBanner(locked.has(STORE_KEY) ? '已导入，但本地有无法备份的损坏数据，为保护它本次不会保存' : '已导入数据');
  };

  // ---------- Bulk add ----------
  $('btnBulk').onclick = () => { $('bulkText').value = ''; $('bulkN').value = ''; $('dlgBulk').showModal(); };
  $('dlgBulk').addEventListener('close', () => {
    if ($('dlgBulk').returnValue !== 'ok') return;
    const names = $('bulkText').value.split(/\n/).map((x) => x.trim()).filter(Boolean);
    names.forEach(addPlayer);
    const n = Math.min(500, Number($('bulkN').value) || 0);
    const start = state.players.length;
    for (let i = 1; i <= n; i++) addPlayer(`Player ${start + i}`);
    save(); render();
  });

  // ---------- Events ----------
  $('btnPlay').onclick = () => (C().running ? pause() : play());
  $('btnPrev').onclick = () => goto(C().level - 1, false);
  $('btnNext').onclick = () => goto(C().level + 1, true);
  $('btnPlus').onclick = () => adjust(60000);
  $('btnMinus').onclick = () => adjust(-60000);
  $('btnResetLevel').onclick = () => goto(C().level, false);
  $('btnResetAll').onclick = async () => {
    if (!(await ask('重置整个比赛？将清空计时，并把所有选手恢复为未出局状态（保留选手名单和设置）。', '重置'))) return;
    state.clock = defaultState().clock;
    state.players.forEach((p) => { p.out = false; p.place = null; p.outAt = null; p.rebuys = 0; p.addon = false; });
    save(); render();
  };
  $('btnSettings').onclick = openSettings;
  $('btnTemplates').onclick = openTemplates;
  $('btnEditStruct').onclick = openStructure;
  $('btnEditChips').onclick = openChips;
  $('btnEditPayout').onclick = openPayout;
  $('btnEditPool').onclick = openPool;
  $('btnSound').onclick = () => { state.settings.sound = !state.settings.sound; if (state.settings.sound) beep([880], 0.12); save(); renderHeader(); };
  $('btnFull').onclick = toggleFull;
  function toggleFull() {
    if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
    else document.exitFullscreen?.();
  }
  document.addEventListener('fullscreenchange', () => document.body.classList.toggle('fs', !!document.fullscreenElement));

  $('structTbl').addEventListener('click', (e) => {
    const tr = e.target.closest('tr[data-i]');
    if (!tr) return;
    const i = +tr.dataset.i;
    if (i === C().level) return;
    ask(`跳转到该级别？（${describe(state.structure[i])}）`, '跳转').then((ok) => ok && goto(i, true));
  });

  $('addForm').addEventListener('submit', (e) => {
    e.preventDefault();
    addPlayer($('addName').value);
    $('addName').value = '';
    save(); render();
  });
  $('search').addEventListener('input', renderPlayers);
  $('playerList').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-act]');
    if (!b) return;
    const id = +b.dataset.id;
    const p = state.players.find((x) => x.id === id);
    switch (b.dataset.act) {
      case 'rebuy': p.rebuys = (p.rebuys || 0) + 1; break;
      case 'unrebuy': p.rebuys = Math.max(0, (p.rebuys || 0) - 1); break;
      case 'addon': p.addon = !p.addon; break;
      case 'out': eliminate(id); break;
      case 'restore': restore(id); break;
      case 'clear':
        ask('确定删除所有选手？', '删除').then((ok) => { if (ok) { state.players = []; save(); render(); } });
        return;
    }
    save(); render();
  });

  document.addEventListener('keydown', (e) => {
    if (e.target.matches('input, textarea, select') || e.target.isContentEditable || document.querySelector('dialog[open]')) return;
    if (e.code === 'Space') { e.preventDefault(); C().running ? pause() : play(); }
    else if (e.key === 'ArrowRight') goto(C().level + 1, true);
    else if (e.key === 'ArrowLeft') goto(C().level - 1, false);
    else if (e.key === 'ArrowUp') adjust(60000);
    else if (e.key === 'ArrowDown') adjust(-60000);
    else if (e.key === 'f' || e.key === 'F') toggleFull();
  });
  window.addEventListener('beforeunload', () => { accrueElapsed(); save(); });

  // sync between tabs on the same computer
  window.addEventListener('storage', (e) => {
    if (e.key !== STORE_KEY) return;
    if (!e.newValue) { state = defaultState(); render(); return; }
    // another tab saved: accept it only if it is valid, otherwise keep what this tab has
    try { state = parseState(e.newValue); locked.delete(STORE_KEY); render(); } catch (err) { /* ignore */ }
  });

  // ---------- Boot ----------
  if (C().running && C().lastTick) {
    // tab was closed while running: count closed time as elapsed too
    accrueElapsed();
  }
  checkStoredTemplates();
  render();
  setInterval(tick, 250);
  if (bootWarnings.length) showBanner(bootWarnings.join(' '), 15000);
  checkIncomingTemplate();
})();

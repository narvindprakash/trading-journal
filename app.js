(function () {
  'use strict';
  const { RESULTS, STAGES, heard, dayAmount, guessResult } = window.JOURNAL_WORDS;
  const CONFIG = window.JOURNAL_CONFIG;
  const DEMO = new URLSearchParams(location.search).has('demo');
  const KINDS = ['feel', 'good', 'slip'];
  const $ = (id) => document.getElementById(id);

  /* ---------- Small helpers ---------- */

  // Builds an element. Text always goes in as text, never as HTML.
  function el(tag, props, ...kids) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (k === 'class') node.className = v;
      else if (k === 'style') node.style.cssText = v;
      else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
      else if (v !== false && v != null) node.setAttribute(k, v === true ? '' : v);
    }
    node.append(...kids.flat(Infinity).filter((x) => x != null && x !== false));
    return node;
  }
  const pad = (n) => String(n).padStart(2, '0');
  const isoDate = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const isoTime = (d) => pad(d.getHours()) + ':' + pad(d.getMinutes());
  const toDate = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
  const addDays = (iso, n) => { const d = toDate(iso); d.setDate(d.getDate() + n); return isoDate(d); };
  const monday = (iso) => addDays(iso, -((toDate(iso).getDay() + 6) % 7));
  const niceDate = (iso, o) => toDate(iso).toLocaleDateString('en-IN', o || { weekday: 'short', day: 'numeric', month: 'short' });
  const niceTime = (t) => { const [h, m] = t.split(':').map(Number); return ((h + 11) % 12 + 1) + ':' + pad(m) + (h < 12 ? ' AM' : ' PM'); };
  const money = (n) => (n < 0 ? 'Lost ₹' : 'Made ₹') + Math.abs(n).toLocaleString('en-IN');
  const isGood = (label) => label === 'Good profit' || label === 'Good loss';
  const newId = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12));

  /* ---------- Talking to the script ---------- */

  let pass = null;
  const data = { entries: [], days: {}, rules: {} };

  function passExpires(token) {
    try { return JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).exp * 1000; } catch (e) { return 0; }
  }

  async function call(action, extra) {
    if (DEMO) return { ok: true, entries: [], days: {}, rules: {} };
    if (!pass || passExpires(pass) < Date.now() + 30000) throw Object.assign(new Error('Please sign in again.'), { code: 'signin' });
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 45000);
    let reply;
    try {
      // Plain text keeps this a simple request, which Apps Script can answer.
      const res = await fetch(CONFIG.webAppUrl, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action, token: pass, ...extra }), signal: stop.signal });
      reply = await res.json();
    } catch (e) {
      throw Object.assign(new Error('Could not reach the journal script. Check the internet connection and try again.'), { code: 'network' });
    } finally { clearTimeout(timer); }
    if (!reply.ok) throw Object.assign(new Error(reply.message), { code: reply.code });
    return reply;
  }

  /* ---------- Signing in ---------- */

  let loaded = false;

  function showSignin(text, error) {
    $('app').hidden = true; $('signin').hidden = false;
    $('signinText').textContent = text;
    $('signinError').hidden = !error; $('signinError').textContent = error || '';
  }
  function showApp() { $('signin').hidden = true; $('app').hidden = false; }
  function forgetPass() { pass = null; try { sessionStorage.removeItem('journalPass'); } catch (e) { /* storage is off */ } }

  async function usePass(token) {
    pass = token;
    if (loaded) {                       // Signed in again part-way through: go back to what was on screen.
      keepPass(); showApp(); return;
    }
    showSignin('Opening your journal…');
    $('googleButton').hidden = true;
    try {
      Object.assign(data, await call('load'));
      loaded = true; keepPass(); showApp(); show('entry');
    } catch (e) {
      forgetPass(); $('googleButton').hidden = false;
      showSignin('Sign in to open your journal.', e.message);
    }
  }
  function keepPass() { try { sessionStorage.setItem('journalPass', pass); } catch (e) { /* storage is off */ } }

  function startSignin() {
    if (DEMO) {
      $('demoNote').hidden = false; $('signout').hidden = true; loaded = true; showApp(); show('entry'); return;
    }
    if (!CONFIG.webAppUrl || !CONFIG.clientId) {
      showSignin('Almost there. Add the web app link and the sign-in ID to config.js.'); return;
    }
    const lib = el('script', { src: 'https://accounts.google.com/gsi/client', async: true });
    lib.onerror = () => showSignin('Sign in to open your journal.', 'Google sign-in could not load. Check the internet connection, or turn off the ad blocker for this page.');
    lib.onload = () => {
      google.accounts.id.initialize({ client_id: CONFIG.clientId, callback: (r) => usePass(r.credential), auto_select: true });
      google.accounts.id.renderButton($('googleButton'), { theme: 'outline', size: 'large', text: 'signin_with', width: 260 });
      let saved = null;
      try { saved = sessionStorage.getItem('journalPass'); } catch (e) { /* storage is off */ }
      if (saved && passExpires(saved) > Date.now() + 60000) usePass(saved);
      else google.accounts.id.prompt();
    };
    document.head.append(lib);
  }

  /* ---------- New entry ---------- */

  const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
  const onApple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const canSpeak = !!Speech && !onApple;
  const onPhone = window.matchMedia('(max-width: 700px)').matches;

  const blank = () => ({ id: newId(), text: '', manual: {}, result: null, level: 0, open: -1, more: -1, dayTouched: false, whenTouched: false, saved: false, saving: false });
  let mode = onPhone || !canSpeak ? 'Log' : 'Speak';
  let s = blank();

  const isOn = (i, t) => s.manual[i + t[0]] ?? heard(t[2], s.text);

  function read() {
    const picks = STAGES.map((st, i) => Object.fromEntries(KINDS.map((k) => [k, st[k].filter((t) => isOn(i, t)).map((t) => t[0])])));
    const slips = picks.reduce((n, p) => n + p.slip.length, 0);
    const any = picks.some((p) => KINDS.some((k) => p[k].length));
    return { picks, slips, any, result: s.result ?? guessResult(s.text, slips) };
  }

  // Any change after saving would start from the saved trade, so it is blocked until "Log another trade".
  function change(o) { if (s.saved || s.saving) return; Object.assign(s, o); drawEntry(); }

  function chip(t, i, kind) {
    const on = isOn(i, t), key = i + t[0];
    return el('button', { type: 'button', class: 'chip ' + (kind === 'feel' ? '' : kind + '-tone'), 'aria-pressed': String(on), 'data-key': key, onclick: () => change({ manual: { ...s.manual, [key]: !on } }) }, t[0]);
  }

  function drawEntry() {
    const now = read(), filled = s.text.trim() !== '' || now.any || !!s.result, speak = mode === 'Speak';
    const keep = document.activeElement && document.activeElement.dataset.key;
    const n = String(RESULTS.findIndex((r) => r.label === now.result) + 1);
    const order = now.result && !isGood(now.result) ? ['feel', 'slip', 'good'] : KINDS;

    $('entry').className = 'entry ' + (speak ? 'speak' : 'log');
    $('modes').querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === mode)));

    const results = el('div', { class: 'results' }, RESULTS.map((r) => el('button', { type: 'button', class: r.good ? 'good-tone' : 'slip-tone', 'aria-pressed': String(now.result === r.label), 'data-key': r.label, onclick: () => change({ result: r.label }) }, el('b', {}, r.label), r.sub)));
    const check = isGood(now.result) && now.slips > 0 && el('p', { class: 'error' }, 'You also picked something that went wrong. Did you still follow your plan?');
    const box = $('review');
    box.replaceChildren();

    if (speak && !filled) {
      box.append(el('section', { class: 'card' }, el('h2', {}, 'Not sure what to say? Answer these.'),
        el('ol', { class: 'ask' }, ['How did it end? Did I follow my plan?', 'What was I feeling before entry?', 'What went well, and what went wrong?', 'How do I feel about it now?'].map((q) => el('li', {}, q)))));
    } else if (speak) {
      box.append(el('section', { class: 'card' },
        el('h2', {}, 'How did it end?'),
        !now.result && el('p', { class: 'light' }, 'I could not tell from your words. Pick one.'),
        results, check,
        el('div', {}, el('h2', {}, 'I picked these. Right?'), el('p', { class: 'hint' }, 'Tap one to remove it.')),
        STAGES.map((st, i) => {
          const open = s.open === i;
          const list = order.flatMap((k) => st[k].filter((t) => isOn(i, t) || (open && (!n || n === '0' || t[1].includes(n)))).map((t) => chip(t, i, k)));
          return el('div', { class: 'picked' }, el('h3', {}, st.name), el('div', { class: 'chips' }, list,
            el('button', { type: 'button', class: 'plain', 'data-key': 'add' + i, 'aria-expanded': String(open), 'aria-label': (open ? 'Done adding to ' : 'Add to ') + st.name, onclick: () => change({ open: open ? -1 : i }) }, open ? 'Done' : 'Add')));
        })));
    } else {
      box.append(el('section', { class: 'card' }, el('h2', {}, 'How did it end?'), results, check,
        !now.result && el('p', { class: 'light' }, 'Pick one and I will show the choices that fit.')));
      if (now.result) {
        box.append(el('div', { class: 'stages' }, STAGES.map((st, i) => {
          const more = s.more === i;
          return el('section', { class: 'card' }, el('h2', {}, st.name),
            order.map((k) => {
              const list = st[k].filter((t) => more || t[1].includes(n) || isOn(i, t));
              const title = k === 'good' ? 'What went well' : k === 'slip' ? 'What went wrong' : i === 2 ? 'How I feel now' : 'How I felt';
              return list.length > 0 && el('div', { class: 'group ' + k }, el('h3', {}, title), el('div', { class: 'chips' }, list.map((t) => chip(t, i, k))));
            }),
            el('button', { type: 'button', class: 'plain', 'data-key': 'more' + i, 'aria-expanded': String(more), 'aria-label': (more ? 'Show fewer choices for ' : 'Show all choices for ') + st.name, onclick: () => change({ more: more ? -1 : i }) }, more ? 'Show fewer' : 'Show all'));
        })));
      }
    }

    $('finish').hidden = !now.result;
    $('noteBox').hidden = speak;
    $('levels').replaceChildren(...[1, 2, 3, 4, 5].map((v) => el('button', { type: 'button', class: 'chip', 'aria-label': 'Strength ' + v + ' of 5', 'aria-pressed': String(s.level === v), 'data-key': 'level' + v, onclick: () => change({ level: s.level === v ? 0 : v }) }, String(v))));
    if (!s.whenTouched && !s.saved) setWhen();
    if (!s.dayTouched && !s.saved) {
      const day = speak || s.text ? dayAmount(s.text) : null;
      $('dayAmount').value = day ? Math.abs(day.value).toLocaleString('en-IN') : '';
      $('daySign').value = day ? (day.value < 0 ? 'Lost' : 'Made') : 'Made';
    }
    drawDayHint();
    const locked = s.saved || s.saving;
    ['said', 'note', 'tradeDate', 'tradeTime', 'daySign', 'dayAmount'].forEach((id) => { $(id).disabled = locked; });
    $('mic').disabled = locked;
    $('save').disabled = s.saving;
    $('save').textContent = s.saving ? 'Saving…' : s.saved ? (DEMO ? 'Done. Log another trade' : 'Saved. Log another trade') : 'Save this trade';
    if (keep) { const again = [...document.querySelectorAll('[data-key]')].find((b) => b.dataset.key === keep); if (again) again.focus({ preventScroll: true }); }
  }

  function setWhen() { const d = new Date(); $('tradeDate').value = isoDate(d); $('tradeTime').value = isoTime(d); $('tradeDate').max = isoDate(d); }
  function drawDayHint() {
    const had = data.days[$('tradeDate').value];
    $('dayHint').textContent = had === undefined ? '' : 'Already saved for this day: ' + money(had) + '. A new amount replaces it.';
  }
  function drawRule() {
    const rule = data.rules[monday(isoDate(new Date()))];
    $('ruleNow').textContent = rule ? "This week's rule: " + rule : '';
  }
  function saveError(text) { $('saveError').hidden = !text; $('saveError').textContent = text || ''; }

  async function save() {
    if (s.saving) return;
    if (s.saved) { s = blank(); $('said').value = ''; $('note').value = ''; saveError(''); drawEntry(); window.scrollTo({ top: 0 }); return; }
    stopMic();
    const now = read(), date = $('tradeDate').value, time = $('tradeTime').value;
    if (!s.whenTouched) setWhen();
    if (!date || !time) return saveError('Add the date and time of the trade.');
    if (new Date(date + 'T' + time) > Date.now() + 60000) return saveError('The trade time is in the future. Please check it.');
    const typed = $('dayAmount').value.replace(/[₹,\s]/g, '');
    if (typed && !/^\d+(\.\d+)?$/.test(typed)) return saveError('Write the day amount as a number, such as 4500. Use Made or Lost for the direction.');
    const day = typed ? Number(typed) * ($('daySign').value === 'Lost' ? -1 : 1) : null;
    const said = [s.text.trim(), $('note').value.trim()].filter(Boolean).join('\n');
    const entry = { id: s.id, date: $('tradeDate').value, time: $('tradeTime').value.slice(0, 5), result: now.result, picks: now.picks, strength: s.level, day, said, mode };
    saveError(''); s.saving = true; drawEntry();
    try {
      await call('save', { entry });
      s.saving = false; s.saved = true;
      data.entries.push(entry);
      if (day !== null) data.days[entry.date] = day;
    } catch (e) {
      s.saving = false;
      failed(e, saveError, 'Not saved. ');
    }
    drawEntry();
  }

  // Keeps the screen as it is, so nothing typed is lost.
  function failed(e, say, lead) {
    if (e.code === 'signin' || e.code === 'not_allowed') {
      forgetPass(); say(lead + 'Press the button again now that you are signed in.');
      showSignin('Sign in again to carry on. What you entered is still here.', e.code === 'not_allowed' ? e.message : '');
      $('googleButton').hidden = false;
    }
    else say(lead + e.message);
  }

  /* ---------- Speaking ---------- */

  let rec = null;
  const HINT = canSpeak ? 'Tap the mic and talk. Tap again to stop.' : onApple ? 'Type here, or use the mic on your phone keyboard.' : 'This browser cannot turn speech into text. Use Chrome, or press Win + H to dictate.';
  const micHint = (t) => { $('micHint').textContent = t; };
  function stopMic() { if (rec) rec.stop(); }
  function micOff(hint) { $('mic').classList.remove('on'); $('mic').setAttribute('aria-label', 'Start speaking'); micHint(hint); }
  // Typing takes over at once, so late words from the mic cannot overwrite it.
  function dropMic() { if (!rec) return; const r = rec; rec = null; r.abort(); micOff(HINT); }

  function startMic() {
    if (rec) return stopMic();
    const start = s.text.trim() ? s.text.trim() + ' ' : '', mine = s;
    let problem = '';
    const r = new Speech();
    rec = r;
    r.lang = 'en-IN'; r.continuous = true; r.interimResults = true;
    r.onresult = (e) => {
      if (rec !== r || mine !== s || s.saved || s.saving) return;
      s.text = start + [...e.results].map((x) => x[0].transcript.trim()).join(' ');
      $('said').value = s.text; drawEntry();
    };
    r.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') problem = 'The microphone is blocked. Allow it from the icon beside the web address, then try again.';
      else if (e.error === 'no-speech') problem = 'I did not hear anything. Tap the mic and try again.';
      else if (e.error === 'audio-capture') problem = 'No microphone was found. Check that one is connected.';
      else if (e.error !== 'aborted') problem = 'Speech to text stopped working. Try again, or type instead.';
    };
    r.onend = () => { if (rec !== r) return; rec = null; micOff(problem || HINT); };
    $('mic').classList.add('on'); $('mic').setAttribute('aria-label', 'Stop speaking'); micHint('Listening… Tap again to stop.');
    try { r.start(); } catch (e) { r.onend(); }
  }

  /* ---------- Recent ---------- */

  const newest = (a, b) => (a.date + a.time < b.date + b.time ? 1 : -1);

  function drawRecent() {
    const list = [...data.entries].sort(newest).slice(0, 50), out = [];
    let last = '';
    if (!list.length) out.push(el('section', { class: 'card' }, el('h2', {}, 'No trades yet'), el('p', { class: 'hint' }, 'Trades you save will show here.')));
    for (const e of list) {
      if (e.date !== last) {
        last = e.date;
        out.push(el('div', { class: 'day-title' }, el('h2', {}, niceDate(e.date)), data.days[e.date] !== undefined && el('span', {}, 'Day total: ' + money(data.days[e.date]))));
      }
      const rows = STAGES.map((st, i) => [st.name, KINDS.flatMap((k) => e.picks[i][k]).join(', ')]).filter((r) => r[1]);
      out.push(el('article', { class: 'log-item' },
        el('div', {}, el('div', { class: 'when' }, niceTime(e.time)), el('span', { class: 'pill ' + (isGood(e.result) ? 'good-tone' : 'slip-tone') }, e.result), e.strength > 0 && el('div', { class: 'hint' }, 'Strength ' + e.strength + ' of 5')),
        el('div', {}, el('dl', {}, rows.flatMap(([a, b]) => [el('dt', {}, a), el('dd', {}, b)])), e.said && el('blockquote', {}, e.said))));
    }
    $('viewRecent').replaceChildren(...out);
  }

  /* ---------- My week ---------- */

  let week = monday(isoDate(new Date()));
  const TIMES = [['Before 9 AM', 0, 540], ['9 to 10 AM', 540, 600], ['10 AM to 12', 600, 720], ['12 to 2 PM', 720, 840], ['2 to 3:30 PM', 840, 930], ['3:30 to 6 PM', 930, 1080], ['6 to 9 PM', 1080, 1260], ['After 9 PM', 1260, 1440]];
  const minutes = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };

  function count(list, pick) {
    const n = {};
    list.forEach((e) => pick(e).forEach((label) => { n[label] = (n[label] || 0) + 1; }));
    return Object.entries(n).sort((a, b) => b[1] - a[1]);
  }
  function bars(rows, color) {
    if (!rows.length) return el('p', { class: 'hint' }, 'Nothing logged here this week.');
    const top = Math.max(...rows.map((r) => r[1]));
    return el('div', { class: 'bars' }, rows.slice(0, 6).map(([label, n]) => el('div', { class: 'bar' }, el('span', {}, label), el('div', { class: 'track', 'aria-hidden': 'true' }, el('i', { style: 'width:' + (n / top) * 100 + '%;background:' + color })), el('span', { class: 'n' }, String(n)))));
  }
  const panel = (title, ...kids) => el('section', { class: 'card' }, el('h2', {}, title), kids);

  function drawWeek() {
    const end = addDays(week, 6), list = data.entries.filter((e) => e.date >= week && e.date <= end);
    const kept = list.filter((e) => isGood(e.result)), broke = list.filter((e) => !isGood(e.result));
    const times = TIMES.map(([label, from, to]) => {
      const here = list.filter((e) => minutes(e.time) >= from && minutes(e.time) < to);
      return { label, all: here.length, broke: here.filter((e) => !isGood(e.result)).length };
    }).filter((t) => t.all);
    // Name a time of day only when at least 3 plans were broken and over half of them fall in it.
    const worst = broke.length >= 3 && times.find((t) => t.broke * 2 > broke.length);
    const thisWeek = monday(isoDate(new Date()));
    const go = (n) => { week = addDays(week, n); drawWeek(); };
    const oldest = addDays(thisWeek, -15 * 7);

    const out = [el('div', { class: 'week-head' },
      el('div', {}, el('p', {}, niceDate(week, { day: 'numeric', month: 'short' }) + ' to ' + niceDate(end, { day: 'numeric', month: 'short' }) + ', ' + list.length + (list.length === 1 ? ' trade' : ' trades')),
        el('h2', {}, list.length ? 'I followed my plan in ' + kept.length + ' of ' + list.length + (list.length === 1 ? ' trade.' : ' trades.') + (worst ? ' Most broken plans: ' + worst.label + '.' : '') : 'No trades logged this week.')),
      el('div', { class: 'week-nav' }, el('button', { type: 'button', class: 'plain', disabled: week <= oldest, onclick: () => go(-7) }, 'Earlier week'), el('button', { type: 'button', class: 'plain', disabled: week >= thisWeek, onclick: () => go(7) }, 'Later week')))];

    if (list.length) {
      const before = count(list, (e) => e.picks[0].feel), top = before.length ? before[0][1] : 1;
      out.push(el('div', { class: 'grid2' },
        panel('How my trades ended', el('div', { class: 'quad' }, ['Good profit', 'Bad profit', 'Good loss', 'Bad loss'].map((r) => el('div', { class: isGood(r) ? 'good-tone' : 'slip-tone' }, el('b', {}, String(list.filter((e) => e.result === r).length)), r)))),
        panel('Feeling before entry', before.length ? [
          el('div', { class: 'legend' }, el('span', { style: '--c:#1F5FA8' }, 'Followed plan'), el('span', { style: '--c:#E58A45' }, 'Broke plan')),
          el('div', { class: 'bars' }, before.map(([label, n]) => {
            const ok = kept.filter((e) => e.picks[0].feel.includes(label)).length;
            return el('div', { class: 'bar' }, el('span', {}, label), el('div', { class: 'track', role: 'img', 'aria-label': ok + ' followed the plan, ' + (n - ok) + ' broke it' }, ok > 0 && el('i', { style: 'width:' + (ok / top) * 100 + '%;background:#1F5FA8' }), n - ok > 0 && el('i', { style: 'width:' + ((n - ok) / top) * 100 + '%;background:#E58A45' })), el('span', { class: 'n' }, String(n)));
          }))] : el('p', { class: 'hint' }, 'Nothing logged here this week.')),
        panel('What I did well', bars(count(list, (e) => e.picks.flatMap((p) => p.good)), '#1F5FA8')),
        panel('What went wrong', bars(count(list, (e) => e.picks.flatMap((p) => p.slip)), '#E58A45')),
        panel('How I felt after exit', bars(count(list, (e) => e.picks[2].feel), '#566275')),
        panel('When I broke my plan', el('div', { class: 'bars' }, times.map((t) => el('div', { class: 'bar' }, el('span', {}, t.label), el('div', { class: 'track', 'aria-hidden': 'true' }, el('i', { style: 'width:' + (t.broke / t.all) * 100 + '%;background:#E58A45' })), el('span', { class: 'n' }, t.broke + ' of ' + t.all)))))));
    }

    const next = addDays(week, 7), note = el('p', { role: 'status' }), input = el('input', { id: 'ruleText', type: 'text', maxlength: '300', autocomplete: 'off' });
    input.value = data.rules[next] || '';
    const button = el('button', { type: 'button', class: 'plain', onclick: async () => {
      const text = input.value.trim();
      button.disabled = true; note.textContent = 'Saving…';
      try { await call('rule', { rule: { week: next, text } }); data.rules[next] = text; note.textContent = DEMO ? 'Demo: not saved.' : 'Saved.'; drawRule(); }
      catch (e) { failed(e, (t) => { note.textContent = t; }, 'Not saved. '); }
      button.disabled = false;
    } }, 'Save rule');
    out.push(el('section', { class: 'rule' }, data.rules[week] && el('p', {}, 'My rule this week was: ' + data.rules[week]), el('label', { for: 'ruleText' }, 'One rule for the week of ' + niceDate(next, { day: 'numeric', month: 'short' })), el('div', { class: 'row' }, input, button), note));
    $('viewWeek').replaceChildren(...out);
  }

  /* ---------- Pages ---------- */

  function show(view) {
    stopMic();
    $('viewEntry').hidden = view !== 'entry'; $('viewRecent').hidden = view !== 'recent'; $('viewWeek').hidden = view !== 'week';
    $('views').querySelectorAll('button').forEach((b) => (b.dataset.view === view ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
    if (view === 'entry') { drawRule(); drawEntry(); } else if (view === 'recent') drawRecent(); else drawWeek();
  }

  $('views').addEventListener('click', (e) => { if (e.target.dataset.view) show(e.target.dataset.view); });
  $('modes').addEventListener('click', (e) => { if (e.target.dataset.mode && !s.saving) { stopMic(); mode = e.target.dataset.mode; s.open = s.more = -1; drawEntry(); } });
  $('said').addEventListener('input', () => { dropMic(); s.text = $('said').value; drawEntry(); });
  $('tradeDate').addEventListener('input', () => { s.whenTouched = true; drawDayHint(); });
  $('tradeTime').addEventListener('input', () => { s.whenTouched = true; });
  ['dayAmount', 'daySign'].forEach((id) => $(id).addEventListener('input', () => { s.dayTouched = true; }));
  $('mic').addEventListener('click', startMic);
  $('save').addEventListener('click', save);
  $('signout').addEventListener('click', () => { if (window.google) google.accounts.id.disableAutoSelect(); forgetPass(); location.reload(); });

  window.addEventListener('beforeunload', (e) => { if (!DEMO && loaded && !s.saved && (s.text.trim() || s.result || Object.keys(s.manual).length)) e.preventDefault(); });

  $('mic').hidden = !canSpeak;
  $('speakTab').textContent = canSpeak ? 'Speak' : 'Type';
  $('said').placeholder = canSpeak ? 'Tap the mic and talk, or type here.' : 'Type what happened, in your own words.';
  micHint(HINT);
  startSignin();
})();

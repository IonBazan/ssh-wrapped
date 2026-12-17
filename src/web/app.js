(() => {
  'use strict';

  const DATA = JSON.parse(document.getElementById('wrapped-data').textContent);
  const M = DATA.meta;
  const S = DATA.stats;
  const T = S.totals;

  // ---------- helpers ----------
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const MON = MONTHS.map((m) => m.slice(0, 3));
  const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const fmt = (n) => Math.round(n).toLocaleString('en-US');
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const plural = (n, one, many = one + 's') => (n === 1 ? one : many);
  const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
  const pad = (n) => String(n).padStart(2, '0');
  const dOf = (iso) => new Date(iso + 'T00:00:00Z');
  const dayShort = (iso) => { const d = dOf(iso); return `${MON[d.getUTCMonth()]} ${d.getUTCDate()}`; };
  const dayLong = (iso) => `${dayShort(iso)}, ${dOf(iso).getUTCFullYear()}`;
  const tsDate = (ts) => new Date(ts);
  const tsDay = (ts) => tsDate(ts).toISOString().slice(0, 10);
  const tsTime = (ts, secs) => { const d = tsDate(ts); return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}${secs ? ':' + pad(d.getUTCSeconds()) : ''}`; };
  const ordinal = (n) => n + (n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th');
  const humanGap = (sec) => {
    if (sec < 1) return 'a fraction of a second';
    if (sec < 90) return `${Math.round(sec)} ${plural(Math.round(sec), 'second')}`;
    if (sec < 5400) return `${Math.round(sec / 60)} ${plural(Math.round(sec / 60), 'minute')}`;
    if (sec < 129600) return `${Math.round(sec / 3600)} ${plural(Math.round(sec / 3600), 'hour')}`;
    return `${Math.round(sec / 86400)} days`;
  };
  const shortOrg = (o) => String(o || '').replace(/\s*\((?:[^)]*)\)\s*$/, '').trim();
  const fullYear = S.span && S.span.days >= 300;
  const periodWord = fullYear ? 'this year' : 'in this stretch';
  const year = M.year;
  // All failures came from your own network with your own username: that is typos, not an attack.
  const youHits = S.personalHits.filter((p) => p.kind === 'you').reduce((a, p) => a + p.n, 0);
  const typoMode = S.allLocal && T.attempts > 0 && youHits >= T.attempts * 0.8;

  function hash(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const state = {
    seed: hash(JSON.stringify(T) + (S.span ? S.span.from : '')),
    index: 0,
    mask: false,
    slides: [],
  };
  let rnd = mulberry32(state.seed);
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];

  const maskIp = (ip) => {
    if (!state.mask) return ip;
    if (ip.includes(':')) return ip.split(':').slice(0, 2).join(':') + ':x:x';
    const p = ip.split('.');
    return `${p[0]}.${p[1]}.x.x`;
  };
  const ipHtml = (ip) => `<span class="ip">${esc(maskIp(ip))}</span>`;
  const whereOf = (x) => {
    if (x.local) return 'your own network';
    return [x.org && shortOrg(x.org), x.country].filter(Boolean).map(esc).join(' · ');
  };
  const userHtml = (u) => (u === '' ? '<i>(blank)</i>' : esc(u.trim() === '' ? `"${u}"` : u));

  // Animated element helpers
  let ai = 0;
  const A = (html, cls = '', tag = 'div') => `<${tag} class="a ${cls}" style="--i:${ai++}">${html}</${tag}>`;
  const P = (html, cls = '', tag = 'div') => `<${tag} class="pop ${cls}" style="--i:${ai++}">${html}</${tag}>`;
  const count = (n) => `<span class="count" data-to="${n}">${fmt(n)}</span>`;

  // ---------- slides ----------
  // Each builder returns { theme, html } or null when there is nothing to say.

  function sIntro() {
    const days = S.span ? S.span.days : 0;
    const kicker = T.attempts === 0
      ? pick(['A year in suspicious silence', 'Port 22, unbothered', 'A very quiet year'])
      : fullYear
        ? pick(['A year in unwanted company', 'Twelve months of knocking', 'The year port 22 got popular', 'Your server and its biggest fans'])
        : pick([`${days} days in unwanted company`, `${days} days of uninvited guests`, 'A season in unwanted company']);
    let tag;
    if (T.attempts === 0 && T.successes === 0) tag = pick(['Nobody knocked. Not even you. Is this thing on?', 'Total silence. Either very well hidden or very unpopular.']);
    else if (T.attempts === 0) tag = pick(['Only friendly faces at the door this time. Suspiciously wholesome.', 'Every knock was yours. The internet forgot you exist. Lucky.']);
    else if (typoMode) tag = pick(['No strangers this year. Just you, your keyboard, and the occasional typo.', 'The internet left you alone. Your own fingers did not.']);
    else if (S.allLocal) tag = pick(['No strangers from the internet. The call is coming from inside the house.', 'The internet left you alone. Your own network did not.']);
    else if (T.attempts < 1000) tag = pick(['A few strangers rang the bell. Nobody got invited in for tea.', 'Small crowd, big ambitions, zero logins.']);
    else if (T.attempts < 100000) tag = pick(['port 22: where everybody wants a piece of you, and the answer is always no.', 'Strangers from all over the world, all asking the same question. Same answer every time.']);
    else tag = pick(['The internet really, really wanted in. You really, really did not care.', 'The most popular server nobody was invited to.']);

    const range = S.span
      ? (S.span.from.slice(0, 4) === S.span.to.slice(0, 4) ? `${dayShort(S.span.from)} → ${dayLong(S.span.to)}` : `${dayLong(S.span.from)} → ${dayLong(S.span.to)}`)
      : '';

    // Sparkline of daily activity
    let bars = '';
    const daily = S.daily.length ? S.daily : [];
    if (daily.some((n) => n > 0)) {
      const n = Math.min(34, daily.length);
      const per = daily.length / n;
      const buckets = [];
      for (let i = 0; i < n; i++) {
        let s = 0;
        for (let k = Math.floor(i * per); k < Math.floor((i + 1) * per); k++) s += daily[k];
        buckets.push(s);
      }
      const max = Math.max(...buckets) || 1;
      bars = `<div class="spark">${buckets.map((v, j) => `<i class="gy" style="--j:${j};height:${Math.max(6, (v / max) * 100)}%"></i>`).join('')}</div>`;
    }

    return {
      theme: 'intro',
      html: `<div class="inner">
        ${A(esc(kicker), 'kicker')}
        ${P('SSH', 'mega')}
        ${P('WRAPPED', 'mega l2')}
        ${P(esc(M.label), 'mega l2 accent')}
        <div class="gap-m"></div>
        ${range ? A(esc(range), 'sub', 'div') : ''}
        ${A(esc(tag), 'sub')}
        ${bars}
      </div>`,
    };
  }

  function sHeadline() {
    if (T.attempts === 0) return null;
    const n = fmt(T.attempts);
    let lead;
    if (typoMode) lead = `${n} failed ${plural(T.attempts, 'login')}, and every single one of them was you. ${pick(['Fat fingers of the year.', 'Caps Lock strikes again.'])}`;
    else if (T.breaches) lead = `They knocked ${n} times. You said no to almost every single one.`;
    else if (T.attempts === 1) lead = 'One knock. One "Permission denied". Short story.';
    else lead = pick([
      `They knocked ${n} times. You answered "Permission denied" every single time.`,
      `${n} attempts. ${n} rejections. A flawless record.`,
      `${n} tries at the door. ${n} polite refusals.`,
    ]);

    const secs = S.span ? (S.span.days * 86400) / T.attempts : 0;
    const subs = [];
    if (typoMode) {
      subs.push(T.passwords ? `${fmt(T.passwords)} wrong ${plural(T.passwords, 'password')}. Your keyboard has some explaining to do.` : 'Not even a password involved. Impressive, somehow.');
    } else if (T.passwords > 0) {
      subs.push(pick([
        `${fmt(T.passwords)} passwords were thrown at your door. Not one of them was yours.`,
        `${fmt(T.passwords)} password guesses, and not one of them even close.`,
      ]));
    } else {
      subs.push('Zero passwords guessed, because password logins are off. They are knocking on a wall.');
    }
    if (secs && T.attempts > 50) subs.push(`That is one every ${humanGap(secs)}, around the clock.`);
    if (T.successes > T.attempts) subs.push(`You logged in ${fmt(T.successes)} times yourself. Home advantage.`);

    const chips = [`${fmt(T.uniqueIps)} unique ${plural(T.uniqueIps, 'host')}`];
    if (S.geo && T.countries > 0) chips.push(`${fmt(T.countries)} ${plural(T.countries, 'country', 'countries')}`);
    if (S.allLocal) chips.push('100% local network');
    const succ = T.breaches ? `${T.breaches} ${plural(T.breaches, 'login')} worth a second look` : '0 break-ins · 100% you';

    return {
      theme: 'green',
      html: `<div class="inner">
        ${A(pick(['The headline track', 'Top of the charts', 'Your number one hit']), 'kicker')}
        ${A('FAILED LOGIN<br>ATTEMPTS', 'h1')}
        ${P(count(T.attempts), 'big' + (T.attempts >= 1e6 ? ' md' : ''))}
        ${A(esc(lead), 'lead')}
        ${A(esc(subs.slice(0, 2).join(' ')), 'sub')}
        <div class="chips">${chips.map((c) => A(esc(c), 'chip')).join('')}${A(esc(succ), 'chip' + (T.breaches ? ' warn' : ''))}</div>
      </div>`,
    };
  }

  function sStalkers() {
    const list = S.topIps.slice(0, 5);
    if (list.length < 3 || typoMode) return null;
    const title = pick(['Your greatest hits', 'Frequent flyers', 'The usual suspects', 'Your biggest fans']);
    const subtitle = pick(['(the unwanted remix)', '(nobody asked for an encore)', '(restraining orders pending)']);
    const nets = new Map();
    list.forEach((x) => {
      if (x.ip.includes('.')) {
        const k = x.ip.split('.').slice(0, 3).join('.');
        nets.set(k, (nets.get(k) || 0) + 1);
      }
    });
    const family = Math.max(0, ...nets.values());
    let foot;
    if (list[0].n > 2 * list[1].n) foot = `${maskIp(list[0].ip)} carried this chart on its own. A true solo career.`;
    else if (S.allLocal) foot = 'Every single one of them lives on your own network. Awkward family dinner.';
    else if (family >= 2) foot = `${family} of them live in the same /24. It's a family business.`;
    else foot = pick(['On repeat all year. The encore nobody asked for, and you never gave.', 'Same faces, same lines, same answer: no.']);

    const rows = list.map((x, i) => A(`
      <div class="n">${i + 1}</div>
      <div><div class="t">${ipHtml(x.ip)}</div><div class="m">${whereOf(x) || '&nbsp;'}</div></div>
      <div class="v">${fmt(x.n)}</div>`, 'rank')).join('');

    return {
      theme: 'night',
      html: `<div class="inner top">
        ${A(`Top ${list.length} stalkers ${fullYear ? 'of ' + esc(year) : 'on record'}`, 'kicker')}
        ${A(esc(title), 'h1 sm')}
        ${A(esc(subtitle), 'sub')}
        <div class="ranks">${rows}</div>
        <div class="spacer"></div>
        ${A(esc(foot), 'sub')}
      </div>`,
    };
  }

  const CLOUD = /amazon|google|microsoft|digitalocean|ovh|hetzner|linode|akamai|alibaba|tencent|oracle|vultr|constant company|contabo|huawei|scaleway|kaopu|cloud|hosting|datacenter|data center|server/i;

  function sIsp() {
    const a = S.topAsns[0];
    if (!a) return null;
    const name = shortOrg(a.org) || `AS${a.asn}`;
    const share = pct(a.n, T.attempts);
    const lead = CLOUD.test(a.org || '')
      ? pick(['Rented by the hour, pointed straight at you.', 'Somebody is paying a cloud bill just to bother you.', 'Cloud computing, but make it rude.'])
      : pick(["This one just doesn't give up. Some call it persistence. We call it a restraining order.", 'If persistence were a product, they would be selling it wholesale.']);
    const sub = pick(["Their abuse inbox has been notified. (It hasn't.)", 'Their abuse@ mailbox is probably full anyway.', 'Somewhere, an abuse desk ticket remains unopened.']);
    const runners = S.topAsns.slice(1, 4);
    const size = name.length > 30 ? 'h1 xs' : name.length > 16 ? 'h1 sm' : 'h1';
    return {
      theme: 'red',
      html: `<div class="inner top">
        ${A('Most abusive ISP', 'kicker')}
        ${P(esc(name.toUpperCase().length < 22 ? name.toUpperCase() : name), size)}
        ${A(`${fmt(a.n)} attempts${a.country ? ' · ' + esc(a.country) : ''} · AS${a.asn}`, 'meta')}
        <div class="gap-m"></div>
        ${A(esc(lead), 'lead')}
        ${A(esc(sub + (share >= 25 ? ` That is ${share}% of everything you got.` : '')), 'sub')}
        ${runners.length ? `<div class="runners">${A('Runners-up in obsession', 'cap')}${runners.map((r) => A(`${esc(shortOrg(r.org) || 'AS' + r.asn)} · ${fmt(r.n)}`)).join('')}</div>` : ''}
      </div>`,
    };
  }

  function sIspChart() {
    const list = S.topAsns;
    if (list.length < 5) return null;
    const max = list[0].n;
    const rest = list.slice(1).reduce((s, x) => s + x.n, 0);
    const n0 = shortOrg(list[0].org) || 'AS' + list[0].asn;
    let foot;
    if (list[0].n > rest) foot = `${n0} alone out-spammed every other network on this chart combined.`;
    else if (list[1].n / list[0].n > 0.9) foot = `${n0} and ${shortOrg(list[1].org)} were neck and neck. A photo finish nobody wanted.`;
    else foot = `The top 3 networks sent ${pct(list[0].n + list[1].n + list[2].n, T.attempts)}% of all attempts. Concentrated nonsense.`;
    return {
      theme: 'chart',
      html: `<div class="inner top">
        ${A(`The top ${list.length} chart`, 'kicker')}
        ${A('Most abusive networks', 'h1 xs')}
        ${A(`by failed logins at your door${fullYear ? ', ' + esc(year) : ''}`, 'sub')}
        <div class="hbars compact">${list.map((x, i) => A(`
          <div class="row"><span class="l"><span class="rk${i ? '' : ' first'}">${i + 1}</span>${esc(shortOrg(x.org) || 'AS' + x.asn)}</span><span class="r"${i ? '' : ' style="color:var(--accent)"'}>${fmt(x.n)}</span></div>
          <div class="track"><div class="fill gx${i ? ' dim' : ''}" style="--j:${i};width:${Math.max(1.5, (x.n / max) * 100)}%"></div></div>`, 'hbar')).join('')}
        </div>
        <div class="spacer"></div>
        ${A(esc(foot), 'lead sm')}
      </div>`,
    };
  }

  function sCountries() {
    const list = S.topCountries.slice(0, 6);
    if (list.length < 2) return null;
    const max = list[0].n;
    const top = list[0];
    const share = pct(top.n, T.attempts);
    const foot = share >= 50
      ? `${top.country} alone sent ${share}% of all attempts. Someone over there really likes you.`
      : `${fmt(T.countries)} ${plural(T.countries, 'country', 'countries')} in total took a run at you ${periodWord}.`;
    return {
      theme: 'blue',
      html: `<div class="inner top">
        ${A('Where the knocks come from', 'kicker')}
        ${A(esc(pick(['An international incident', 'Around the world in failed logins', 'Your global fan base'])), 'h1 xs')}
        ${A(esc(pick(['handled entirely by one very tired sshd', 'one server, many passports', 'no visa required, apparently'])), 'sub')}
        <div class="hbars">${list.map((x, i) => A(`
          <div class="row"><span class="l">${esc(x.country)}</span><span class="r">${fmt(x.n)}</span></div>
          <div class="track"><div class="fill gx" style="--j:${i};width:${Math.max(2, (x.n / max) * 100)}%"></div></div>`, 'hbar')).join('')}
        </div>
        <div class="spacer"></div>
        ${A(esc(foot), 'sub')}
      </div>`,
    };
  }

  function sLocal() {
    if (!S.localAttempts) return null;
    const share = pct(S.localAttempts, T.attempts);
    const top = S.topLocal;
    let lead, sub;
    if (typoMode) {
      lead = 'Every failed login came from your own network, with your own username.';
      sub = pick(['That is not an attack, that is a typo habit.', 'A password manager would like a word.']);
    } else if (S.allLocal) {
      lead = 'Every failed login came from a private address. The call is coming from inside the house.';
      sub = pick(['A forgotten script, a confused smart fridge, or a roommate with ambitions. Your move, detective.', 'No botnet needed. Something on your own network is doing this all by itself.']);
    } else {
      lead = `${share < 1 ? 'Less than 1' : share}% of the failed logins came from your own network.`;
      sub = share > 20 ? 'Either you keep forgetting your password or something in the house wants in.' : 'Probably just you, fat-fingering a password. We will not tell anyone.';
    }
    return {
      theme: 'home',
      html: `<div class="inner">
        ${A('Inside job', 'kicker')}
        ${P(count(S.localAttempts), 'big')}
        ${A(`failed ${plural(S.localAttempts, 'login')} from local addresses`, 'h2')}
        <div class="gap-s"></div>
        ${A(esc(lead), 'lead')}
        ${A(esc(sub), 'sub')}
        ${top ? A(`Top suspect: ${ipHtml(top.ip)} · ${fmt(top.n)} ${plural(top.n, 'attempt')}`, 'chip') : ''}
      </div>`,
    };
  }

  function sWorstDay() {
    const w = S.worstDay;
    if (!w || w.n < 10 || !S.span || S.span.days < 3) return null;
    const avg = T.attempts / S.span.days;
    const x = w.n / avg;
    const xs = x >= 10 ? Math.round(x) : Math.round(x * 10) / 10;
    let lead;
    if (x >= 5) lead = `That's ${xs}× your daily average. They didn't drop by, they threw a convention.`;
    else if (x >= 2) lead = `That's ${xs}× your daily average. They didn't drop by, they mobbed the place.`;
    else lead = `Only ${xs}× your daily average. Even their worst day was suspiciously consistent.`;
    const wd = WEEKDAYS[dOf(w.date).getUTCDay()];
    const tail = S.fail2ban && S.fail2ban.bans
      ? 'Your fail2ban earned its dinner that day.'
      : pick(['Your logrotate felt that one.', 'Somewhere a disk quietly filled up a little more.', 'sshd needed a little lie-down afterwards.']);
    const d = dOf(w.date);
    return {
      theme: 'crimson',
      html: `<div class="inner">
        ${A(fullYear ? 'Worst day of the year' : 'Worst day on record', 'kicker')}
        ${P(`${MON[d.getUTCMonth()].toUpperCase()} ${d.getUTCDate()}`, 'mega l2')}
        ${A(String(d.getUTCFullYear()), 'h2 accent')}
        <div class="gap-m"></div>
        ${P(count(w.n), 'big md accent')}
        ${A(`${plural(w.n, 'attempt')} in a single day`, 'lead')}
        <div class="gap-m"></div>
        ${A(esc(lead), 'lead')}
        ${A(esc(`A ${wd}, of all days. ${tail}`), 'sub')}
      </div>`,
    };
  }

  const MONTH_JOKES = {
    0: 'New year, same old root password guesses.',
    1: 'Nothing says love like a few thousand password guesses.',
    3: 'No April Fools here. They were dead serious.',
    6: 'Summer holidays? Not for botnets.',
    9: 'Spooky season, scary amount of knocking.',
    10: 'Black Friday deals on brute force, apparently.',
    11: 'Even the bots got into the festive spirit.',
  };

  function sMonth() {
    const months = S.months.filter((m) => m.n >= 0);
    if (months.length < 2) return sWeekday();
    const sorted = [...months].sort((a, b) => b.n - a.n);
    const w = sorted[0];
    if (w.n === 0) return null;
    const mIdx = +w.month.slice(5) - 1;
    const name = MONTHS[mIdx];
    const max = w.n;
    const shown = months.slice(-12);
    const partial = months.filter((m) => m.partialFrom || m.partialTo).map((m) => {
      const mn = MONTHS[+m.month.slice(5) - 1];
      if (m.partialFrom && m.partialTo) return `${mn} ${ordinal(m.partialFrom)} to ${ordinal(m.partialTo)}`;
      return m.partialFrom ? `${mn} from the ${ordinal(m.partialFrom)}` : `${mn} through the ${ordinal(m.partialTo)}`;
    });
    const second = sorted[1];
    const secondName = second ? MONTHS[+second.month.slice(5) - 1] : '';
    let photo = '';
    if (second && second.n > 0 && second.n === w.n) photo = `${secondName} tied it exactly. A dead heat, nobody wins.`;
    else if (second && second.n > 0 && (w.n - second.n) / w.n < 0.03) photo = `${secondName} lost by just ${fmt(w.n - second.n)} ${plural(w.n - second.n, 'attempt')}. A photo finish.`;
    const lead = typoMode ? pick([`${name} was your clumsiest month. New keyboard?`, `${name}: peak fat-finger season.`]) : pick([
      `${name} was their album era. You kept the whole ${fullYear ? 'year' : 'run'} on "Permission denied" repeat.`,
      `${name}: the world tour nobody bought tickets for.`,
      MONTH_JOKES[mIdx] || `${name} was peak season for people who are not you.`,
    ]);
    return {
      theme: 'purple',
      html: `<div class="inner top">
        ${A('Worst month', 'kicker')}
        ${P(esc(name), name.length > 7 ? 'h1' : 'mega l2')}
        ${A(`${fmt(w.n)} attempts`, 'meta accent')}
        <div class="vbars${shown.length > 6 ? ' dense' : ''}">${shown.map((m, j) => `
          <div class="col${m === w ? ' hi' : ''}">
            <div class="val">${shown.length > 8 ? fmtK(m.n) : fmt(m.n)}</div>
            <div class="bar gy" style="--j:${j * 3};height:${Math.max(1, (m.n / max) * 100)}%"></div>
            <div class="lab">${MON[+m.month.slice(5) - 1]}</div>
          </div>`).join('')}
        </div>
        ${partial.length ? A(`* ${esc(partial.join(' · '))}`, 'note') : ''}
        ${photo ? A(esc(photo), 'sub accent') : ''}
        <div class="spacer"></div>
        ${A(esc(lead), 'lead')}
      </div>`,
    };
  }
  const fmtK = (n) => (n >= 10000 ? Math.round(n / 1000) + 'k' : n >= 1000 ? (n / 1000).toFixed(1).replace('.0', '') + 'k' : String(n));

  const WEEKDAY_JOKES = {
    0: 'Sunday. No rest for the wicked.',
    1: 'Of course it was a Monday.',
    2: 'Tuesday. Nobody has ever had a reason to like Tuesday.',
    3: 'Hump day, but for brute force.',
    4: 'Thursday, the Friday of people with no plans.',
    5: 'Friday. They clearly had no weekend plans either.',
    6: 'Saturday. They chose violence over brunch.',
  };

  function sWeekday() {
    if (!T.attempts || !S.span || S.span.days < 7) return null;
    const max = Math.max(...S.weekdays);
    const w = S.weekdays.indexOf(max);
    const order = [1, 2, 3, 4, 5, 6, 0];
    return {
      theme: 'purple',
      html: `<div class="inner top">
        ${A('Busiest day of the week', 'kicker')}
        ${P(WEEKDAYS[w], 'h1')}
        ${A(`${fmt(max)} attempts`, 'meta accent')}
        <div class="vbars dense">${order.map((d, j) => `
          <div class="col${d === w ? ' hi' : ''}">
            <div class="val">${fmtK(S.weekdays[d])}</div>
            <div class="bar gy" style="--j:${j * 3};height:${Math.max(1, (S.weekdays[d] / (max || 1)) * 100)}%"></div>
            <div class="lab">${WEEKDAYS[d].slice(0, 3)}</div>
          </div>`).join('')}
        </div>
        <div class="spacer"></div>
        ${A(esc(WEEKDAY_JOKES[w]), 'lead')}
      </div>`,
    };
  }

  function sQuiet() {
    const q = S.quietestDay;
    if (!q || !T.attempts || !S.span || S.span.days < 5) return null;
    const d = dOf(q.date);
    let mid, lead;
    if (q.n === 0) {
      mid = A('not a single attempt', 'h2');
      lead = typoMode ? 'A day of flawless typing. Frame it.' : pick(['Nobody came. Not one. Cherish it.', 'A day of perfect silence. Probably a botnet outage somewhere.']);
    } else {
      mid = A(`still managed ${count(q.n)} ${plural(q.n, 'attempt')}`, 'h2');
      lead = pick([
        'Resting? Maybe. Retiring? Never. Even on their slowest day, the spam kept shipping.',
        'Their day off still looked like a busy shift.',
        'The quietest day, which is a generous use of the word quiet.',
      ]);
    }
    const bits = [];
    if (S.months.length >= 3) {
      const inner = S.months.slice(1, -1);
      const qm = (inner.length ? inner : S.months).reduce((a, b) => (b.n < a.n ? b : a));
      bits.push(`Quietest month: ${MONTHS[+qm.month.slice(5) - 1]} ${qm.month.slice(0, 4)} (${fmt(qm.n)} ${plural(qm.n, 'attempt')}).`);
    }
    if (S.zeroDays === 0) bits.push(`Zero days off, a ${fmt(S.streak)}-day unbroken streak of showing up uninvited.`);
    else bits.push(`They took ${fmt(S.zeroDays)} ${plural(S.zeroDays, 'day')} off in total. Longest streak: ${fmt(S.streak)} days in a row.`);
    return {
      theme: 'teal',
      html: `<div class="inner">
        ${A('The quietest day', 'kicker')}
        ${P(`${MON[d.getUTCMonth()].toUpperCase()} ${d.getUTCDate()}`, 'mega l2')}
        ${A(String(d.getUTCFullYear()), 'h2 accent')}
        <div class="gap-m"></div>
        ${mid}
        <div class="gap-m"></div>
        ${A(esc(lead), 'lead')}
        ${A(esc(bits.join(' ')), 'sub')}
      </div>`,
    };
  }

  function sHours() {
    if (T.attempts < 24) return null;
    const h = S.hours;
    const max = Math.max(...h);
    const min = Math.min(...h);
    const peak = h.indexOf(max);
    const quiet = h.indexOf(min);
    let lead;
    if (typoMode) lead = pick(['Your most error-prone hour. Coffee first, password second.', 'Peak typo o\'clock. Maybe log in after breakfast.']);
    else if (peak < 6) lead = pick(["Peak chaos while you sleep. They work the night shift so you don't have to.", 'Most active while you were asleep. Rude.']);
    else if (peak < 12) lead = pick(['Early birds. They get the worm, not the shell.', 'Breakfast and brute force, a classic combo.']);
    else if (peak < 18) lead = pick(['Office hours brute force. Very professional of them.', 'Lunch break? Not for them.']);
    else lead = pick(["Prime time. Forget streaming, they were watching you.", "They don't sleep so you don't have to. Passwords accepted: zero."]);
    const sub = max / Math.max(1, min) < 1.6
      ? 'The curve is basically flat. Bots do not have bedtimes.'
      : `Quietest hour: ${pad(quiet)}:00. Even bots need a coffee break.`;
    const stars = Array.from({ length: 46 }, () => `<i style="left:${(rnd() * 100).toFixed(1)}%;top:${(rnd() * 52).toFixed(1)}%;animation-delay:${(rnd() * 3).toFixed(2)}s;transform:scale(${(0.5 + rnd()).toFixed(2)})"></i>`).join('');
    return {
      theme: 'stars',
      html: `<div class="bg-stars stars">${stars}</div><div class="inner">
        ${A(`The ${pad(peak)}:00 club`, 'kicker')}
        ${P(`${pad(peak)}:00`, 'mega l2')}
        ${A(`${typoMode ? 'peak typo hour' : 'peak chaos'} · ${fmt(max)} attempts`, 'meta accent')}
        <div class="hours">${h.map((v, j) => `<i class="gy${j === peak ? ' hi' : ''}" style="--j:${j};height:${Math.max(3, (v / max) * 100)}%"></i>`).join('')}</div>
        <div class="hours-lab"><span>00</span><span>06</span><span>12</span><span>18</span><span>23</span></div>
        <div class="gap-m"></div>
        ${A(esc(lead), 'lead')}
        ${A(esc(sub) + ' <span class="note">(server time)</span>', 'sub')}
      </div>`,
    };
  }

  const USER_JOKES = {
    root: ['It was never gonna happen.', 'root of all evil, and the most requested track of the year.', 'Aim high, they said.'],
    admin: ['Admin? Bold of them to assume.', 'They asked for the manager.'],
    ubuntu: ['Default usernames, default disappointment.'],
    pi: ['Somebody still thinks you run a Raspberry Pi with default creds.'],
    oracle: ['The oracle did not see this coming. Neither did they.'],
    test: ['Test failed. Successfully.'],
    user: ['"user". Creative.'],
    postgres: ['Wrong door, the database is not taking visitors.'],
    git: ['git push --force your-luck'],
    sol: ['Someone thinks you are running a Solana validator. Are you?'],
    solana: ['Someone thinks you are running a Solana validator. Are you?'],
  };

  function sUsers() {
    const list = S.topUsers;
    if (list.length < 3 || T.attempts < 3) return null;
    const first = list[0];
    const key = (first.user || '').toLowerCase();
    let joke;
    if (first.personal === 'you' && typoMode) joke = 'It was you. It was always you.';
    else if (first.personal === 'you') joke = 'They went for YOUR username first. That is just personal.';
    else if (first.personal === 'host') joke = 'Their favourite guess was your hostname. Points for effort.';
    else joke = pick(USER_JOKES[key] || [`${first.user}? Interesting choice.`, 'Not a great guess, but a popular one.']);
    const personal = [];
    if (typoMode) personal.push('Nobody else even tried. You are your own worst attacker.');
    else if (S.personalHits.some((p) => p.kind === 'you')) personal.push('Yes, they even tried your own username. Personal.');
    if (S.personalHits.some((p) => p.kind === 'host')) personal.push('They tried your hostname as a username too. Cute.');
    if (!personal.length && list.some((u) => ['sol', 'solana', 'validator'].includes((u.user || '').toLowerCase()))) personal.push(USER_JOKES.sol[0]);
    let extra = `${fmt(T.uniqueUsers)} different ${plural(T.uniqueUsers, 'username')} tried in total.`;
    if (S.longestUser && S.longestUser.length >= 14) {
      const lu = S.longestUser.length > 26 ? S.longestUser.slice(0, 24) + '…' : S.longestUser;
      extra += ` Longest: "${lu}" (${S.longestUser.length} characters). Commitment.`;
    }
    const name = first.empty ? '(blank)' : first.user;
    const size = name.length > 12 ? 'h1' : name.length > 6 ? 'mega l2' : 'mega';
    return {
      theme: 'orange',
      html: `<div class="inner top">
        ${A('Most requested username', 'kicker')}
        ${P(userHtml(first.user) || '(blank)', size)}
        ${A(`${fmt(first.n)} ${plural(first.n, 'attempt')} to be it. ${esc(joke)}`, 'sub', 'div')}
        <div class="users">${list.slice(1, 5).map((u, i) => A(`<div class="n">${i + 2}</div><div><b>${userHtml(u.user)}${u.personal ? `<span class="tag">${u.personal === 'you' ? 'yours' : 'host'}</span>` : ''}</b><span>${fmt(u.n)} ${plural(u.n, 'attempt')}</span></div>`, 'u')).join('')}</div>
        <div class="spacer"></div>
        ${personal.length ? A(esc(personal[0]), 'lead sm') : ''}
        ${A(esc(extra), 'note')}
      </div>`,
    };
  }

  function sLoyal() {
    const l = S.loyal;
    if (!l || !S.span || l.days < 3 || S.span.days < 7) return null;
    const every = l.days >= S.span.days;
    const lead = typoMode
      ? `Showed up on ${fmt(l.days)} of ${fmt(S.span.days)} days with the wrong password. That is you, by the way.`
      : every
      ? pick(['Showed up every single day. Perfect attendance. Gold star, wrong school.', 'Not one day missed. Your most dedicated employee, and they do not even work for you.'])
      : `Showed up on ${fmt(l.days)} of ${fmt(S.span.days)} days. ${pick(['Better attendance than most gym members.', 'More consistent than your backups, probably.'])}`;
    return {
      theme: 'gold',
      html: `<div class="inner">
        ${A('Most loyal fan', 'kicker')}
        ${P(ipHtml(l.ip), l.ip.length > 15 ? 'h1 xs' : 'h1 sm')}
        ${A(whereOf(l) || '&nbsp;', 'meta')}
        <div class="gap-m"></div>
        ${P(count(l.days), 'big accent')}
        ${A(`different ${plural(l.days, 'day')}`, 'h2')}
        <div class="gap-m"></div>
        ${A(esc(lead), 'lead')}
        ${A(`${fmt(l.n)} ${plural(l.n, 'attempt')} in total. That's commitment.`, 'sub')}
      </div>`,
    };
  }

  function sDeepCuts() {
    const tiles = [];
    const bm = S.busiestMinute;
    if (bm && bm.n >= 5) tiles.push(`<b>${fmt(bm.n)}</b><span>attempts in a single minute</span><small>${esc(dayShort(tsDay(bm.ts)))} at ${tsTime(bm.ts)}</small>`);
    if (T.scanners > 0) tiles.push(`<b>${fmt(T.scanners)}</b><span>${plural(T.scanners, 'visitor')} who never even said hello</span><small>port scans &amp; drive-bys</small>`);
    if (S.firstAttempt) tiles.push(`<b>${tsTime(S.firstAttempt.ts)}</b><span>first knock ${fullYear ? 'of the year' : 'on record'}</span><small>${esc(dayShort(tsDay(S.firstAttempt.ts)))} · ${S.firstAttempt.user === '' ? 'no username' : 'as ' + esc(S.firstAttempt.user)}</small>`);
    if (T.uniqueUsers > 1) tiles.push(`<b>${fmt(T.uniqueUsers)}</b><span>different usernames tried</span><small>${T.passwords ? fmt(T.passwords / Math.max(1, T.attempts)).replace(/^0$/, '<1') + ' passwords per visit, on average' : 'none of them yours'}</small>`);
    if (T.successes > 0) tiles.push(`<b>${fmt(T.successes)}</b><span>logins that actually worked</span><small>${S.successMethods.publickey ? 'mostly keys, nice' : 'hopefully all you'}</small>`);
    if (tiles.length < 3) return null;
    let foot = '';
    const fa = S.firstAttempt;
    if (fa && fullYear) {
      const d = tsDate(fa.ts);
      if (d.getUTCMonth() === 0 && d.getUTCDate() === 1 && d.getUTCHours() === 0 && d.getUTCMinutes() < 10) foot = "They didn't even wait for the fireworks to end.";
    }
    if (!foot && bm && bm.n >= 60) foot = `That busiest minute works out to ${Math.round((bm.n / 60) * 10) / 10} attempts per second. Somebody bought a faster botnet.`;
    if (!foot) foot = pick(['The stats nobody asked for, lovingly extracted from your auth.log.', 'Rarities, outtakes and things you will never need to know.']);
    return {
      theme: 'mono',
      html: `<div class="inner top">
        ${A('Deep cuts', 'kicker')}
        ${A('The B-sides', 'h1 sm')}
        ${A('(the tracks nobody streams)', 'sub')}
        <div class="gap-s"></div>
        <div class="tiles">${tiles.slice(0, 4).map((t, i) => A(t, 'tile' + (tiles.length === 3 && i === 2 ? ' wide' : ''))).join('')}</div>
        <div class="spacer"></div>
        ${A(esc(foot), 'lead')}
      </div>`,
    };
  }

  function sJail() {
    const f = S.fail2ban;
    if (!f || !f.bans) return null;
    const t = f.top;
    return {
      theme: 'jail',
      html: `<div class="bars-bg"></div><div class="inner">
        ${A('Jail time', 'kicker')}
        ${P(count(f.bans), 'big')}
        ${A(`${plural(f.bans, 'ban')} handed out by fail2ban`, 'h2')}
        <div class="gap-m"></div>
        ${A(`${fmt(f.uniqueIps)} different ${plural(f.uniqueIps, 'address', 'addresses')} got sent to timeout.`, 'lead')}
        ${t && t.n > 1 ? A(`${ipHtml(t.ip)} got locked up ${fmt(t.n)} times and kept coming back. Some people never learn.`, 'sub') : ''}
        ${A(esc(pick(['fail2ban: unpaid, undefeated.', 'Your bouncer worked overtime. No tips.', 'Banned, unbanned, banned again. The circle of life.'])), 'sub')}
      </div>`,
    };
  }

  function sPlotTwist() {
    const b = S.breaches[0];
    if (!b) return null;
    const how = b.method === 'password' ? 'with a password' : b.method === 'publickey' ? 'with an SSH key' : `via ${esc(b.method)}`;
    return {
      theme: 'alert',
      html: `<div class="inner">
        ${A('', 'hazard')}
        <div class="gap-m"></div>
        ${A('Plot twist', 'kicker')}
        ${P('Somebody<br>got in?', 'h1')}
        <div class="gap-m"></div>
        ${A(`${ipHtml(b.ip)} failed ${fmt(b.fails)} times, then logged in as <b class="accent">${esc(b.user)}</b> ${how}.`, 'lead')}
        ${b.country || b.org ? A(whereOf(b), 'meta') : ''}
        ${A(`First seen getting in on ${esc(dayLong(tsDay(b.ts)))} at ${tsTime(b.ts)}.`, 'sub')}
        <div class="gap-m"></div>
        ${A(esc(pick(['Could be you with butter fingers. Could be someone else entirely. Worth a look.', 'Maybe it was you after a long night. Maybe not. Go check.'])), 'lead')}
        ${A('Start with <span class="mono">last</span>, <span class="mono">~/.ssh/authorized_keys</span> and your running processes.', 'sub')}
        ${T.breaches > 1 ? A(`${T.breaches - 1} more like this in the logs.`, 'note') : ''}
        <div class="gap-m"></div>
        ${A('', 'hazard')}
      </div>`,
    };
  }

  function sQuietYear() {
    if (T.attempts > 0) return null;
    const own = T.successes;
    let lead, sub;
    if (own === 0 && !S.span) {
      lead = 'Not a single SSH event in these logs. Not even you.';
      sub = 'Is sshd running? Are these the right logs? Try --journal, or point --file at your auth.log.';
    } else if (own === 0) {
      lead = 'A few connections, zero login attempts. They looked, shrugged, and left.';
      sub = `${fmt(T.scanners)} drive-by ${plural(T.scanners, 'connection')} that never even tried a password.`;
    } else {
      lead = `${fmt(own)} ${plural(own, 'login')}, every single one of them yours. ${pick(['The internet never even noticed you.', 'Wholesome. Suspiciously wholesome.'])}`;
      sub = S.successMethods.password ? 'You still log in with passwords though. Keys are nicer, and they never get typos.' : 'All keys, no drama. This is what peak sysadmin looks like.';
    }
    const chart = S.successHours && own >= 10 ? (() => {
      const max = Math.max(...S.successHours) || 1;
      const peak = S.successHours.indexOf(max);
      return `<div class="hours">${S.successHours.map((v, j) => `<i class="gy${j === peak ? ' hi' : ''}" style="--j:${j};height:${Math.max(3, (v / max) * 100)}%"></i>`).join('')}</div>
        <div class="hours-lab"><span>00</span><span>06</span><span>12</span><span>18</span><span>23</span></div>
        ${A(`Your own peak hour: ${pad(peak)}:00.`, 'sub')}`;
    })() : '';
    return {
      theme: 'calm',
      html: `<div class="inner">
        ${A('The headline track', 'kicker')}
        ${A('FAILED LOGIN<br>ATTEMPTS', 'h1')}
        ${P('0', 'big')}
        ${A(esc(lead), 'lead')}
        ${A(esc(sub), 'sub')}
        ${chart}
      </div>`,
    };
  }

  function sSummary() {
    const tiles = [];
    const add = (n, label) => tiles.push(A(`<b>${typeof n === 'number' ? fmt(n) : esc(n)}</b><span>${esc(label)}</span>`, 'tile'));
    if (T.attempts) {
      add(T.attempts, 'login attempts');
      if (T.passwords) add(T.passwords, 'passwords guessed');
      else add(T.scanners, 'drive-by connections');
      add(T.uniqueIps, 'unique hosts');
      if (S.geo && T.countries) add(T.countries, T.countries === 1 ? 'country' : 'countries');
      else add(T.uniqueUsers, 'usernames tried');
      if (S.geo && T.asns) add(T.asns, 'ISP networks');
      else if (S.fail2ban && S.fail2ban.bans) add(S.fail2ban.bans, 'fail2ban bans');
      else add(T.successes, 'logins by you');
      if (S.span) add(S.span.days, S.zeroDays === 0 ? 'day siege, no gaps' : 'days on watch');
    } else if (T.successes || T.scanners) {
      add(T.successes, 'successful logins');
      add(T.scanners, 'drive-by connections');
      if (S.span) add(S.span.days, 'days on watch');
      add(0, 'break-ins');
    }
    let big;
    if (!T.attempts && !T.successes) big = `${P('0 KNOCKS.', 'h1 accent')}${P('0 WORRIES.', 'h1')}`;
    else if (!T.attempts) big = `${P('0 INTRUDERS.', 'h1 accent')}${P('100% YOU.', 'h1')}`;
    else if (T.breaches) big = `${P(`${T.breaches} ${T.breaches === 1 ? 'SURPRISE' : 'SURPRISES'}.`, 'h1 warn-text')}${P('GO CHECK.', 'h1')}`;
    else big = `${P('0 SUCCESSES.', 'h1 accent')}${P('100% YOU.', 'h1')}`;
    const next = (Number(String(year).slice(0, 4)) || new Date().getFullYear()) + 1;
    let outro = pick([
      `Stay safe, rotate those keys, and here's to a quiet ${next}.`,
      `Keep your keys close and your ports closer. See you in ${next}.`,
      'Same time next year? They will be here. So will you.',
    ]);
    if (!T.attempts && !T.successes) outro = 'If that sounds wrong, check that sshd is actually logging. Otherwise, enjoy the peace.';
    if (T.passwords > 0 && S.successMethods.password) outro += ' PS: you still allow password logins. Maybe do not.';
    const credits = [M.attribution ? `Geo data: ${M.attribution}` : null, 'powered by sshd & spite'].filter(Boolean).join(' · ');
    return {
      theme: 'final',
      html: `<div class="inner">
        ${A('Permission denied: the greatest hits', 'kicker')}
        ${tiles.length ? `<div class="tiles">${tiles.join('')}</div>` : ''}
        <div class="gap-m"></div>
        ${big}
        <div class="gap-m"></div>
        ${A(esc(outro), 'lead')}
        ${A(esc(credits), 'note')}
      </div>`,
    };
  }

  const BUILDERS = [sIntro, sHeadline, sQuietYear, sPlotTwist, sStalkers, sLocal, sIsp, sIspChart, sCountries, sWorstDay, sMonth, sQuiet, sHours, sUsers, sLoyal, sJail, sDeepCuts, sSummary];

  // ---------- rendering ----------
  const slidesEl = document.getElementById('slides');
  const progressEl = document.getElementById('progress');

  function build() {
    rnd = mulberry32(state.seed);
    const built = [];
    for (const b of BUILDERS) {
      ai = 0;
      const s = b();
      if (s) built.push(s);
    }
    const total = built.length;
    slidesEl.innerHTML = built.map((s, i) => `
      <section class="slide t-${s.theme}" data-theme="${s.theme}" aria-label="Slide ${i + 1} of ${total}">
        <div class="bg"></div>
        ${s.html}
        <div class="foot">SSH Wrapped ${esc(M.label)} · ${pad(i + 1)}/${pad(total)}</div>
      </section>`).join('');
    state.slides = [...slidesEl.children];
    state.slides.forEach(fit);
    progressEl.innerHTML = state.slides.map(() => '<i></i>').join('');
    if (state.index >= total) state.index = total - 1;
    show(state.index, true);
  }

  // Safety net: shrink a slide's content if unusual data (very long names etc.) makes it overflow.
  function fit(slide) {
    const inner = slide.querySelector('.inner');
    if (!inner) return;
    inner.style.transform = '';
    const kids = [...inner.children].filter((k) => k.offsetHeight > 0);
    if (!kids.length) return;
    const cs = getComputedStyle(inner);
    const avail = inner.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    const first = kids[0];
    const last = kids[kids.length - 1];
    const used = last.offsetTop + last.offsetHeight - first.offsetTop;
    if (used > avail + 1) {
      const k = Math.max(0.6, (avail / used) * 0.98);
      inner.style.transformOrigin = inner.classList.contains('top') ? '50% 0' : '50% 50%';
      if (inner.classList.contains('top')) inner.style.transformOrigin = `50% ${parseFloat(cs.paddingTop)}px`;
      inner.style.transform = `scale(${k.toFixed(3)})`;
    }
  }
  let resizeTimer;
  window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => state.slides.forEach(fit), 150); });

  function show(i, instant) {
    const n = state.slides.length;
    i = Math.max(0, Math.min(n - 1, i));
    state.index = i;
    state.slides.forEach((el, k) => {
      el.classList.toggle('active', k === i);
      el.classList.toggle('before', k < i);
      if (instant) el.style.transition = 'none';
    });
    if (instant) requestAnimationFrame(() => state.slides.forEach((el) => (el.style.transition = '')));
    [...progressEl.children].forEach((el, k) => {
      el.classList.toggle('done', k < i);
      el.classList.toggle('on', k === i);
    });
    const active = state.slides[i];
    const glow = getComputedStyle(active).getPropertyValue('--accent').trim();
    document.body.style.setProperty('--stage-glow', glow && glow !== '#fff' ? glow : '#22c55e');
    runCounters(active);
    if (history.replaceState) history.replaceState(null, '', '#' + (i + 1));
    if (i > 0) document.getElementById('hint').classList.add('gone');
  }

  function runCounters(slide) {
    const els = slide.querySelectorAll('.count');
    els.forEach((el) => {
      const to = +el.dataset.to;
      if (!to || matchMedia('(prefers-reduced-motion: reduce)').matches) { el.textContent = fmt(to); return; }
      const start = performance.now() + 250;
      const dur = Math.min(1800, 700 + Math.log10(to + 1) * 220);
      el.textContent = '0';
      const tick = (now) => {
        if (!slide.classList.contains('active')) { el.textContent = fmt(to); return; }
        const t = Math.max(0, Math.min(1, (now - start) / dur));
        const e = t === 1 ? 1 : 1 - Math.pow(2, -10 * t);
        el.textContent = fmt(to * e);
        if (t < 1) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
  }

  const next = () => show(state.index + 1);
  const prev = () => show(state.index - 1);

  document.getElementById('tapNext').addEventListener('click', next);
  document.getElementById('tapPrev').addEventListener('click', prev);
  document.getElementById('btnNext').addEventListener('click', next);
  document.getElementById('btnPrev').addEventListener('click', prev);

  let touchX = null, touchY = null;
  const card = document.getElementById('card');
  card.addEventListener('touchstart', (e) => { touchX = e.touches[0].clientX; touchY = e.touches[0].clientY; }, { passive: true });
  card.addEventListener('touchend', (e) => {
    if (touchX === null) return;
    const dx = e.changedTouches[0].clientX - touchX;
    const dy = e.changedTouches[0].clientY - touchY;
    if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) {
      e.preventDefault();
      dx < 0 ? next() : prev();
    }
    touchX = null;
  });

  document.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (['ArrowRight', 'PageDown', ' ', 'Enter'].includes(e.key)) { e.preventDefault(); next(); }
    else if (['ArrowLeft', 'PageUp', 'Backspace'].includes(e.key)) { e.preventDefault(); prev(); }
    else if (e.key === 'Home') show(0);
    else if (e.key === 'End') show(state.slides.length - 1);
    else if (e.key === 'r' || e.key === 'R') remix();
    else if (e.key === 'm' || e.key === 'M') toggleMask();
    else if (e.key === 's' || e.key === 'S') saveCurrent();
    else if (e.key === 'a' || e.key === 'A') saveAll();
  });

  function remix() {
    state.seed = (state.seed + 0x9e3779b9) >>> 0;
    build();
    toast('Fresh jokes, same data');
  }
  function toggleMask() {
    state.mask = !state.mask;
    document.getElementById('btnMask').setAttribute('aria-pressed', String(state.mask));
    build();
    toast(state.mask ? 'IP addresses hidden' : 'IP addresses visible');
  }
  document.getElementById('btnShuffle').addEventListener('click', remix);
  document.getElementById('btnMask').addEventListener('click', toggleMask);

  let toastTimer;
  function toast(msg) {
    const t = document.getElementById('toast');
    t.textContent = msg;
    t.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('on'), 2200);
  }

  // ---------- image export (all in the browser, nothing leaves the device) ----------
  const W = 1080, H = 1920, CW = 360, CH = 640;
  const cssText = document.getElementById('wrapped-css').textContent;

  async function slideToBlob(slide) {
    const clone = slide.cloneNode(true);
    clone.classList.add('active', 'capture');
    clone.classList.remove('before');
    clone.removeAttribute('style');
    clone.style.width = CW + 'px';
    clone.style.height = CH + 'px';
    clone.querySelectorAll('.count').forEach((el) => (el.textContent = fmt(+el.dataset.to)));
    const html = new XMLSerializer().serializeToString(clone);
    const css = cssText.replace(/&/g, '&amp;').replace(/</g, '&lt;');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${CW} ${CH}"><foreignObject x="0" y="0" width="${CW}" height="${CH}"><div xmlns="http://www.w3.org/1999/xhtml" style="width:${CW}px;height:${CH}px;overflow:hidden"><style>${css}</style>${html}</div></foreignObject></svg>`;
    const url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    const img = new Image();
    img.decoding = 'sync';
    img.src = url;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    // Draw twice: some browsers only pick up the embedded font on the second pass.
    ctx.drawImage(img, 0, 0, W, H);
    await new Promise((r) => setTimeout(r, 60));
    ctx.clearRect(0, 0, W, H);
    ctx.drawImage(img, 0, 0, W, H);
    return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob failed'))), 'image/png'));
  }

  const fileBase = `ssh-wrapped-${String(M.label).replace(/[^\w-]+/g, '-')}`;
  const nameFor = (i) => `${fileBase}-${pad(i + 1)}.png`;
  const isTouch = matchMedia('(pointer: coarse)').matches;

  function download(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }

  async function shareFiles(files) {
    if (!isTouch || !navigator.canShare || !navigator.canShare({ files })) return false;
    try {
      await navigator.share({ files, title: 'SSH Wrapped' });
      return true;
    } catch (e) {
      return e && e.name === 'AbortError';
    }
  }

  async function busy(btn, fn) {
    btn.disabled = true;
    try { await fn(); } catch (e) {
      console.error(e);
      toast('Could not create the image in this browser. A screenshot works too!');
    } finally { btn.disabled = false; }
  }

  function saveCurrent() {
    const btn = document.getElementById('btnSave');
    if (btn.disabled) return;
    busy(btn, async () => {
      const i = state.index;
      const blob = await slideToBlob(state.slides[i]);
      const file = new File([blob], nameFor(i), { type: 'image/png' });
      if (!(await shareFiles([file]))) { download(blob, file.name); toast('Saved ' + file.name); }
    });
  }

  function saveAll() {
    const btn = document.getElementById('btnSaveAll');
    if (btn.disabled) return;
    busy(btn, async () => {
      const files = [];
      for (let i = 0; i < state.slides.length; i++) {
        toast(`Rendering ${i + 1} of ${state.slides.length}…`);
        const blob = await slideToBlob(state.slides[i]);
        files.push(new File([blob], nameFor(i), { type: 'image/png' }));
      }
      if (await shareFiles(files)) return;
      const zip = await makeZip(files);
      download(zip, fileBase + '.zip');
      toast(`Saved ${files.length} slides as ${fileBase}.zip`);
    });
  }
  document.getElementById('btnSave').addEventListener('click', saveCurrent);
  document.getElementById('btnSaveAll').addEventListener('click', saveAll);

  // Tiny "store only" zip writer, so no library is needed.
  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();
  const crc32 = (buf) => {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  async function makeZip(files) {
    const parts = [];
    const central = [];
    let offset = 0;
    const now = new Date();
    const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    for (const f of files) {
      const data = new Uint8Array(await f.arrayBuffer());
      const name = new TextEncoder().encode(f.name);
      const crc = crc32(data);
      const local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true);
      local.setUint16(4, 20, true);
      local.setUint16(10, dosTime, true);
      local.setUint16(12, dosDate, true);
      local.setUint32(14, crc, true);
      local.setUint32(18, data.length, true);
      local.setUint32(22, data.length, true);
      local.setUint16(26, name.length, true);
      parts.push(local, name, data);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true);
      c.setUint16(4, 20, true);
      c.setUint16(6, 20, true);
      c.setUint16(12, dosTime, true);
      c.setUint16(14, dosDate, true);
      c.setUint32(16, crc, true);
      c.setUint32(20, data.length, true);
      c.setUint32(24, data.length, true);
      c.setUint16(28, name.length, true);
      c.setUint32(42, offset, true);
      central.push(c, name);
      offset += 30 + name.length + data.length;
    }
    const size = central.reduce((s, p) => s + p.byteLength, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, files.length, true);
    end.setUint16(10, files.length, true);
    end.setUint32(12, size, true);
    end.setUint32(16, offset, true);
    return new Blob([...parts, ...central, end], { type: 'application/zip' });
  }

  // Exposed for automation (e.g. rendering screenshots in a headless browser).
  window.sshWrapped = { show, slideToBlob: (i) => slideToBlob(state.slides[i]), count: () => state.slides.length, remix, toggleMask };

  const fromHash = parseInt(location.hash.slice(1), 10);
  state.index = Number.isFinite(fromHash) ? fromHash - 1 : 0;
  build();
})();

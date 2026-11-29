// Token Radar's dashboard, radar-3. It reads window.RADAR (written beside
// dashboard/ by main.ts) and renders the ranked board, a filterable table, a
// per-protocol detail drawer with the model's own inputs, the protocol's farm
// plan and the token rates of its peers, and the model's own validation. No
// network: every byte it shows is in data.js. The farm steps come from the
// board rows themselves, so the page and board.json carry one plan, not two.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  var state = { q: '', category: 'all', tab: 'pre-token', sort: 'implied', dir: -1, selected: null, watchlist: false };

  var usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd.format(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtShare(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return Math.round(n * 100) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function fmtMult(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return n >= 1 ? n.toFixed(2) + 'x' : n.toFixed(3) + 'x';
  }
  // The model in one function: the page recomputes a row from the snapshot
  // figures and checks the number board.json carries, so the page's code and
  // the board's data are visibly the same arithmetic. The fitted curve is
  // log(mcap) = alpha + beta * log(TVL); growth and maturity are the stated
  // priors, not fitted coefficients.
  function impliedOf(row, model) {
    var base = Math.exp(model.alpha + model.beta * Math.log(row.tvl_usd));
    var growth = Math.min(model.growth_cap, Math.max(model.growth_floor, row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d));
    var growthMult = 1 + (growth / 100) * model.growth_weight;
    var age = row.age_days === null || row.age_days === undefined ? model.unknown_age_days : row.age_days;
    var maturity = model.maturity_floor + (Math.min(Math.max(age, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
    return Math.max(1, Math.round(base * growthMult * maturity));
  }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k === 'html') node.innerHTML = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  function readHash() {
    var hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    var params = new URLSearchParams(hash);
    if (params.get('q')) state.q = params.get('q');
    if (params.get('p')) state.selected = params.get('p');
    if (params.get('category')) state.category = params.get('category');
    if (params.get('w') === '1') state.watchlist = true;
  }
  function writeHash() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.selected) params.set('p', state.selected);
    if (state.watchlist) params.set('w', '1');
    var next = params.toString();
    if (next) window.history.replaceState(null, '', '#' + next);
    else window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }

  function rows() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.watchlist && !r.is_watchlist) return false;
      if (state.category !== 'all' && r.category !== state.category) return false;
      if (!q) return true;
      var hay = [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }
  function sortedRows(list) {
    var key = state.sort;
    return list.slice().sort(function (a, b) {
      var av, bv;
      if (key === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (key === 'growth') { av = a.change_7d === null ? -Infinity : a.change_7d; bv = b.change_7d === null ? -Infinity : b.change_7d; }
      else if (key === 'age') { av = a.age_days === null ? Infinity : a.age_days; bv = b.age_days === null ? Infinity : b.age_days; }
      else { av = a.implied_value_usd; bv = b.implied_value_usd; }
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }

  function header() {
    return el('header', { class: 'top' },
      el('div', { class: 'brand' }, el('span', { class: 'mark' }), el('span', { class: 'brand-name', text: 'Token Radar' })),
      el('div', { class: 'top-meta' },
        el('span', { text: 'Snapshot ' + DATA.as_of }),
        el('span', { text: 'DefiLlama protocol index' }),
        el('span', { text: DATA.model_version + ' model' })
      )
    );
  }

  function lede() {
    return el('section', { class: 'lede' },
      el('div', null,
        el('h1', { text: DATA.watchlist_size + ' watchlist protocols, ranked by implied value' }),
        el('p', { text: 'The watchlist is the floor: every protocol with at least $' + Math.round(DATA.floor_usd / 1e6) + 'M of TVL and no token on record. The early radar adds ' + DATA.early_size + ' pre-token protocols below that floor. Implied value is a model, not a promise: the fitted curve is off by about ' + Math.exp(DATA.validation.loo.median_abs_log_err).toFixed(1) + 'x on a typical protocol, so read it as an order of magnitude.' })
      ),
      el('div', { class: 'facts' },
        el('div', { class: 'fact' }, el('span', { text: 'Watchlist covered' }), el('b', { text: DATA.watchlist_size + ' / ' + DATA.watchlist_size })),
        el('div', { class: 'fact' }, el('span', { text: 'Pre-token rows scored' }), el('b', { text: String(DATA.board_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'Early rows below the floor' }), el('b', { text: String(DATA.early_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'Live-token protocols set aside' }), el('b', { text: String(DATA.live_size) }))
      )
    );
  }

  function controls() {
    var categories = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Other'; }))).sort();
    var search = el('input', { type: 'search', id: 'q', placeholder: 'Search name, category or chain', value: state.q, 'aria-label': 'Search the board' });
    search.addEventListener('input', function () { state.q = search.value; writeHash(); render(); });
    var select = el('select', { id: 'category', 'aria-label': 'Filter by category' },
      el('option', { value: 'all', text: 'All categories' }),
      categories.map(function (c) { return el('option', { value: c, text: c, selected: c === state.category ? 'selected' : null }); })
    );
    select.addEventListener('change', function () { state.category = select.value; writeHash(); render(); });
    var watch = el('button', { type: 'button', class: 'toggle', 'aria-pressed': state.watchlist ? 'true' : 'false', text: 'Watchlist only', onclick: function () { state.watchlist = !state.watchlist; writeHash(); render(); } });
    var pre = el('button', { type: 'button', 'aria-pressed': state.tab === 'pre-token' ? 'true' : 'false', text: 'Pre-token', onclick: function () { state.tab = 'pre-token'; render(); } });
    var live = el('button', { type: 'button', 'aria-pressed': state.tab === 'live' ? 'true' : 'false', text: 'Live token', onclick: function () { state.tab = 'live'; render(); } });
    return el('div', { class: 'controls' },
      el('div', { class: 'field' }, el('label', { for: 'q', text: 'Search' }), search),
      el('div', { class: 'field' }, el('label', { for: 'category', text: 'Category' }), select),
      el('div', { class: 'field' }, el('span', { class: 'sub', text: 'Scope' }), watch),
      el('div', { class: 'field' }, el('span', { class: 'sub', text: 'Token status' }), el('div', { class: 'tabs' }, pre, live)),
      el('span', { class: 'count', text: state.tab === 'pre-token' ? rows().length + ' rows shown' : DATA.live.length + ' live-token protocols' })
    );
  }

  function sortHeader(key, label) {
    return el('th', { scope: 'col' },
      el('button', { type: 'button', onclick: function () { if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = -1; } render(); } },
        label,
        state.sort === key ? el('span', { 'aria-hidden': 'true', text: state.dir < 0 ? ' v' : ' ^' }) : null
      )
    );
  }

  function boardTable() {
    var list = sortedRows(rows());
    if (list.length === 0) {
      return el('div', { class: 'panel' }, el('div', { class: 'empty' },
        el('h2', { text: 'No protocol matches that filter' }),
        el('p', { text: 'Clear the search or pick another category to see the board again.' }),
        el('button', { class: 'button primary', type: 'button', text: 'Clear filters', onclick: function () { state.q = ''; state.category = 'all'; state.watchlist = false; writeHash(); render(); } })
      ));
    }
    var max = list[0].implied_value_usd || 1;
    var tbody = el('tbody');
    list.forEach(function (r) {
      var growth = r.change_7d === null ? 'n/a' : fmtPct(r.change_7d);
      var growthClass = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      var tr = el('tr', {
        'data-selected': state.selected === r.slug ? 'true' : 'false',
        tabindex: '0',
        onclick: function () { openDetail(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } }
      },
        el('td', { class: 'num', text: String(r.rank) }),
        el('td', null, el('div', { class: 'name' },
          el('b', { text: r.name }),
          el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') + (r.is_watchlist ? ' · watchlist' : '') })
        )),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + growthClass, text: growth }),
        el('td', { class: 'num', text: fmtAge(r.age_days) }),
        el('td', null, el('div', { class: 'implied' },
          el('div', { class: 'bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(3, Math.round((r.implied_value_usd / max) * 100)) + '%' })),
          el('span', { class: 'num', text: fmtUsd(r.implied_value_usd) })
        )),
        el('td', null, el('span', { class: 'status', text: 'no token' }))
      );
      tbody.appendChild(tr);
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: 'Pre-token protocols, strongest implied value first. Select a row for its model and farm plan.' }),
          el('thead', null, el('tr', null,
            sortHeader('implied', 'Rank'),
            sortHeader('name', 'Protocol'),
            sortHeader('tvl', 'TVL'),
            sortHeader('growth', '7d'),
            sortHeader('age', 'Age'),
            sortHeader('implied', 'Implied value'),
            el('th', { scope: 'col', text: 'Token' })
          )),
          tbody
        )
      )
    );
  }

  function liveTable() {
    var tbody = el('tbody');
    DATA.live.forEach(function (r) {
      tbody.appendChild(el('tr', null,
        el('td', { class: 'num', text: 'live' }),
        el('td', null, el('div', { class: 'name' }, el('b', { text: r.name }), el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') }))),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + (r.change_7d !== null && r.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(r.change_7d) }),
        el('td', { class: 'num', text: fmtUsd(r.mcap_usd) }),
        el('td', null, el('span', { class: 'status', text: 'already trades' }))
      ));
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: 'Token live: these protocols already trade, so their market cap is a fact, not a model. They are set aside from the pre-token ranking.' }),
          el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Status' }), el('th', { scope: 'col', text: 'Protocol' }), el('th', { scope: 'col', text: 'TVL' }), el('th', { scope: 'col', text: '7d' }), el('th', { scope: 'col', text: 'Market cap' }), el('th', { scope: 'col', text: 'Token' }))),
          tbody
        )
      )
    );
  }

  // The fitted curve against the protocols it was fitted on: an inline SVG
  // scatter of the same 128 (log TVL, log mcap) points the fit uses, with the
  // fitted curve overlaid. All coordinates are computed from DATA.model, so
  // the chart and the equation above are the same fit.
  function fitChart() {
    var m = DATA.model;
    var pts = m.fit_points || [];
    if (!pts.length) return null;
    var W = 560, H = 320, L = 56, R = 16, T = 12, B = 40;
    var pw = W - L - R, ph = H - T - B;
    var xs = pts.map(function (p) { return p.log_tvl; });
    var ys = pts.map(function (p) { return p.log_mcap; });
    var xMin = Math.min.apply(null, xs) - 0.3, xMax = Math.max.apply(null, xs) + 0.3;
    var yMin = Math.min.apply(null, ys) - 0.5, yMax = Math.max.apply(null, ys) + 0.5;
    function X(v) { return (L + (v - xMin) / (xMax - xMin) * pw).toFixed(1); }
    function Y(v) { return (T + ph - (v - yMin) / (yMax - yMin) * ph).toFixed(1); }
    var xTicks = [[5e6, '$5M'], [5e7, '$50M'], [5e8, '$500M'], [5e9, '$5B']];
    var yTicks = [[1e6, '$1M'], [1e7, '$10M'], [1e8, '$100M'], [1e9, '$1B'], [1e10, '$10B']];
    var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Scatter of the fitted protocols with the fitted curve">';
    xTicks.forEach(function (t) {
      var lv = Math.log(t[0]);
      if (lv < xMin || lv > xMax) return;
      s += '<line x1="' + X(lv) + '" y1="' + T + '" x2="' + X(lv) + '" y2="' + (T + ph) + '" class="grid"/>';
      s += '<text x="' + X(lv) + '" y="' + (T + ph + 16) + '" class="tick" text-anchor="middle">' + t[1] + '</text>';
    });
    yTicks.forEach(function (t) {
      var lv = Math.log(t[0]);
      if (lv < yMin || lv > yMax) return;
      s += '<line x1="' + L + '" y1="' + Y(lv) + '" x2="' + (L + pw) + '" y2="' + Y(lv) + '" class="grid"/>';
      s += '<text x="' + (L - 8) + '" y="' + (+Y(lv) + 4) + '" class="tick" text-anchor="end">' + t[1] + '</text>';
    });
    s += '<text x="' + (L + pw / 2) + '" y="' + (H - 6) + '" class="tick" text-anchor="middle">TVL, log scale</text>';
    s += '<text x="14" y="' + (T + ph / 2) + '" class="tick" text-anchor="middle" transform="rotate(-90 14 ' + (T + ph / 2) + ')">Market cap, log scale</text>';
    pts.forEach(function (p) {
      s += '<circle cx="' + X(p.log_tvl) + '" cy="' + Y(p.log_mcap) + '" r="3" class="point"/>';
    });
    var d = '';
    for (var i = 0; i <= 40; i++) {
      var lv = xMin + (xMax - xMin) * i / 40;
      d += (i === 0 ? 'M' : 'L') + X(lv) + ' ' + Y(m.alpha + m.beta * lv);
    }
    s += '<path d="' + d + '" class="curve"/>';
    s += '</svg>';
    return el('figure', { class: 'fit-chart' },
      el('div', { html: s }),
      el('figcaption', { class: 'sub', text: 'Each dot is one of the ' + m.fit_n + ' token-bearing protocols the curve was fitted on. The line is log(mcap) = ' + m.alpha.toFixed(3) + ' + ' + m.beta.toFixed(3) + ' x log(TVL).' })
    );
  }

  function modelPanel() {
    var m = DATA.model;
    var v = DATA.validation;
    var looX = Math.exp(v.loo.median_abs_log_err).toFixed(1);
    var splitX = Math.exp(v.age_split.median_abs_log_err).toFixed(1);
    var split2X = Math.exp(v.age_split_2.median_abs_log_err).toFixed(1);
    var starterX = Math.exp(v.starter.median_abs_log_err).toFixed(1);
    return el('section', { class: 'panel model' },
      el('h2', { text: 'How implied value is computed' }),
      el('p', { class: 'sub', text: 'Every row is scored by one fitted curve, not a hardcoded multiple and not a list of names. The market does not price TVL linearly: in this snapshot the median market-cap/TVL ratio falls as TVL rises, so the model fits a log-log curve to the ' + m.fit_n + ' protocols that already trade, then adjusts each row by its seven-day growth and how long it has run with no token.' }),
      el('div', { class: 'formula' },
        'log(mcap) = ' + m.alpha.toFixed(3) + ' + ' + m.beta.toFixed(3) + ' x log(TVL)   ·   R\u00b2 = ' + m.r2.toFixed(3) + ', fit on ' + m.fit_n + ' token-bearing protocols'
      ),
      el('div', { class: 'formula' },
        'implied = round( exp(' + m.alpha.toFixed(3) + ' + ' + m.beta.toFixed(3) + ' x log(tvl_usd)) x (1 + clamp(change_7d, ' + m.growth_floor + ', ' + m.growth_cap + ') / 100 x ' + m.growth_weight + ') x (' + m.maturity_floor + ' + min(age_days, ' + m.maturity_days + ') / ' + m.maturity_days + ' x ' + m.maturity_range + ') )'
      ),
      el('p', { class: 'sub', text: 'Growth and maturity are small stated priors, not fitted coefficients: fitting them as extra regressors made the held-out error worse, and the fitted growth coefficient came out negative, which is noise. An unlisted age uses ' + m.unknown_age_days + ' days. The early radar is every pre-token protocol below the watchlist floor, by TVL, and the live-token protocols are set aside with their market caps shown.' }),
      el('h3', { text: 'Why a curve, not a flat multiple' }),
      el('table', { class: 'bins' },
        el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'TVL' }), el('th', { scope: 'col', text: 'Protocols that trade' }), el('th', { scope: 'col', text: 'Median mcap / TVL' }))),
        el('tbody', null, m.bins.map(function (b) {
          return el('tr', null, el('td', { class: 'num', text: b.label }), el('td', { class: 'num', text: String(b.n) }), el('td', { class: 'num', text: fmtMult(b.median_multiple) }));
        }))
      ),
      el('h3', { text: 'The fitted curve against the protocols it was fitted on' }),
      fitChart(),
      el('h3', { text: 'Validation, computed from the snapshot at every run' }),
      el('div', { class: 'valid' },
        el('div', null, el('span', { text: 'Leave-one-out (n=' + v.loo.n + ')' }), el('b', { class: 'num', text: 'median error ' + looX + 'x · within 2x ' + Math.round(v.loo.within_2x * 100) + '% · within 3x ' + Math.round(v.loo.within_3x * 100) + '%' })),
        el('div', null, el('span', { text: 'Walk-forward (fit before 2025, test after; n=' + v.age_split.test_n + ')' }), el('b', { class: 'num', text: 'median error ' + splitX + 'x · within 2x ' + Math.round(v.age_split.within_2x * 100) + '% · within 3x ' + Math.round(v.age_split.within_3x * 100) + '%' })),
        el('div', null, el('span', { text: 'Walk-forward (fit before 2024, test after; n=' + v.age_split_2.test_n + ')' }), el('b', { class: 'num', text: 'median error ' + split2X + 'x · within 2x ' + Math.round(v.age_split_2.within_2x * 100) + '% · within 3x ' + Math.round(v.age_split_2.within_3x * 100) + '%' })),
        el('div', null, el('span', { text: 'Starter baseline, flat 0.25x multiple (n=' + v.starter.n + ')' }), el('b', { class: 'num', text: 'median error ' + starterX + 'x · within 2x ' + Math.round(v.starter.within_2x * 100) + '%' }))
      ),
      el('p', { class: 'sub', text: 'The fit is weak: a typical prediction is off by about ' + looX + 'x, and only about a third land within 2x of the real market cap. That is what the data says, and it is why implied value is an order of magnitude, not a price. The curve still beats the flat multiple on the same protocols (' + starterX + 'x), and it beats it again on protocols listed after the fit was made — on the 2025 split (' + splitX + 'x) and on the 2024 split (' + split2X + 'x).' }),
      el('h3', { text: 'Farm plans, sized by implied value' }),
      el('p', { class: 'sub', text: 'Each row carries a six-step costed farm plan, and the plan scales with the protocol\'s implied value — the same number the row is ranked on — in four bands. A large opportunity justifies a larger, longer position; a small one gets a smaller, more conservative plan. The bands are set on implied value, not TVL, because the old TVL tiers ($50/$100/$150/$250 at $100M/$1B/$5B) almost never differentiated: no protocol in this snapshot reaches $5B of TVL, so 199 of 226 rows shared one $50 plan. The new bands fire on every row.' }),
      el('table', { class: 'bins' },
        el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Implied value' }), el('th', { scope: 'col', text: 'Capital' }), el('th', { scope: 'col', text: 'Weekly action' }), el('th', { scope: 'col', text: 'Hold' }), el('th', { scope: 'col', text: 'Gas to set up' }))),
        el('tbody', null, [
          ['Large, $20M+', '$400', '$40', '90 days', '~$12'],
          ['Mid, $10M–$20M', '$250', '$25', '60 days', '~$8'],
          ['Standard, $5M–$10M', '$150', '$15', '45 days', '~$6'],
          ['Small, under $5M', '$75', '$10', '30 days', '~$4']
        ].map(function (r) {
          return el('tr', null, r.map(function (c) { return el('td', { class: 'num', text: c }); }));
        }))
      ),
      el('p', { class: 'sub', text: 'The hold is the longer of the band\'s base and the age rule (60 days under six months, 45 under a year, 30 after that), so a young protocol is held longer whatever its size. The action itself still depends on the category — lending, DEX, bridge, staking and the rest each get their own step — and only the capital, weekly amount, hold and gas scale with size.' })
    );
  }

  var dialog = el('dialog', { class: 'detail', id: 'detail', 'aria-labelledby': 'detail-title' });
  dialog.addEventListener('close', function () { state.selected = null; writeHash(); });

  function openDetail(slug) {
    var row = DATA.rows.filter(function (r) { return r.slug === slug; })[0];
    if (!row) return;
    state.selected = slug;
    writeHash();
    dialog.textContent = '';
    var steps = row.farm_steps || [];
    dialog.appendChild(el('div', { class: 'detail-head' },
      el('div', null,
        el('span', { class: 'brand-name', text: 'Rank ' + row.rank + ' of ' + DATA.board_size + (row.is_watchlist ? ' · watchlist' : ' · early radar') }),
        el('h2', { id: 'detail-title', text: row.name }),
        el('p', { class: 'sub', text: (row.category || 'Other') + ' on ' + (row.chains && row.chains.length ? row.chains.join(', ') : 'an unnamed chain') })
      ),
      el('button', { class: 'close', type: 'button', 'aria-label': 'Close details', text: 'Close', onclick: function () { dialog.close(); } })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Implied value' }),
      el('div', { class: 'equation' },
        el('div', null, el('span', { text: 'TVL' }), el('b', { class: 'num', text: fmtUsd(row.tvl_usd) })),
        el('div', null, el('span', { text: 'Peer multiple at this TVL' }), el('b', { class: 'num', text: fmtMult(row.peer_multiple) })),
        el('div', null, el('span', { text: 'Fitted base value' }), el('b', { class: 'num', text: fmtUsd(row.base_value_usd) })),
        el('div', null, el('span', { text: 'Seven-day growth' }), el('b', { class: 'num', text: fmtPct(row.change_7d) })),
        el('div', null, el('span', { text: 'Age with no token' }), el('b', { class: 'num', text: fmtAge(row.age_days) })),
        el('div', null, el('span', { text: 'Growth multiplier' }), el('b', { class: 'num', text: row.growth_multiplier.toFixed(3) })),
        el('div', null, el('span', { text: 'Maturity multiplier' }), el('b', { class: 'num', text: row.maturity_multiplier.toFixed(3) })),
        el('div', null, el('span', { text: 'Implied value' }), el('b', { class: 'num', text: fmtUsd(row.implied_value_usd) }))
      ),
      el('p', { class: 'sub', text: 'Model ' + DATA.model_version + ': the same fitted curve scores every protocol. The page recomputes this row as ' + fmtUsd(impliedOf(row, DATA.model)) + (impliedOf(row, DATA.model) === row.implied_value_usd ? ', the same number board.json carries.' : ', which differs from the board: the data would be stale.') + ' This is an estimate, not a price.' })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Do its peers have a token?' }),
      el('div', { class: 'equation' },
        el('div', null, el('span', { text: 'In this category' }), el('b', { class: 'num', text: fmtShare(row.token_rate_category) + ' record a token' })),
        el('div', null, el('span', { text: 'At this age' }), el('b', { class: 'num', text: fmtShare(row.token_rate_age) + ' record a token' }))
      ),
      el('p', { class: 'sub', text: 'A cross-sectional share across the snapshot, not a prediction: it says how often protocols like this one already trade, not whether or when this one will issue a token.' })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Farm plan' }),
      el('ol', { class: 'steps' }, steps.map(function (s) {
        var at = s.indexOf(' Cost: ');
        var action = at >= 0 ? s.slice(0, at) : s;
        var tail = at >= 0 ? s.slice(at + 1) : '';
        return el('li', null, el('b', { text: action }), el('span', { class: 'cost', text: tail }));
      }))
    ));
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
  }

  function render() {
    app.textContent = '';
    var shell = el('div', { class: 'shell' });
    shell.appendChild(header());
    shell.appendChild(lede());
    shell.appendChild(controls());
    shell.appendChild(state.tab === 'pre-token' ? boardTable() : liveTable());
    if (state.tab === 'pre-token') shell.appendChild(modelPanel());
    app.appendChild(shell);
    app.setAttribute('aria-busy', 'false');
    if (!dialog.isConnected) app.appendChild(dialog);
    if (state.selected) openDetail(state.selected);
  }

  readHash();
  render();
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && dialog.open) dialog.close();
  });
})();

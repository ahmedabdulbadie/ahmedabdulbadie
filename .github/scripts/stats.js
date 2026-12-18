// Builds the streak SVG card from GitHub's GraphQL API.
// Runs inside actions/github-script with the default GITHUB_TOKEN.
const fs = require('fs');
const path = require('path');

const THEMES = {
  dark: { bg: '#0d1117', edge: '#0d1117', title: '#a78bfa', text: '#c9d1d9', muted: '#8b949e', accent: '#a78bfa', fire: '#ff6b6b', line: '#30363d' },
  light: { bg: '#ffffff', edge: '#d0d7de', title: '#7c3aed', text: '#24292f', muted: '#57606a', accent: '#7c3aed', fire: '#e5534b', line: '#d0d7de' },
};
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const num = (n) => Number(n).toLocaleString('en-US');
const fmtDate = (d) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

module.exports = async ({ github, core, login, outDir }) => {
  const base = await github.graphql(`query($login:String!){
    user(login:$login){
      name login
      followers{ totalCount }
      repositories(ownerAffiliations: OWNER, privacy: PUBLIC, first: 100){ totalCount nodes{ stargazerCount } }
      contributionsCollection{
        totalCommitContributions totalPullRequestContributions totalIssueContributions
        restrictedContributionsCount contributionYears
        contributionCalendar{ totalContributions }
      }
    }}`, { login });
  const u = base.user;
  const cc = u.contributionsCollection;
  const stars = u.repositories.nodes.reduce((a, r) => a + r.stargazerCount, 0);

  // Every contribution day across all years, for the streak card.
  const days = [];
  for (const y of cc.contributionYears) {
    const r = await github.graphql(`query($login:String!,$from:DateTime!,$to:DateTime!){
      user(login:$login){ contributionsCollection(from:$from,to:$to){
        contributionCalendar{ weeks{ contributionDays{ date contributionCount } } } } } }`,
      { login, from: `${y}-01-01T00:00:00Z`, to: `${y}-12-31T23:59:59Z` });
    for (const w of r.user.contributionsCollection.contributionCalendar.weeks)
      for (const d of w.contributionDays) days.push(d);
  }
  const today = new Date().toISOString().slice(0, 10);
  const seen = new Map();
  for (const d of days) if (d.date <= today) seen.set(d.date, d.contributionCount);
  const sorted = [...seen.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  const total = sorted.reduce((a, [, c]) => a + c, 0);
  const first = sorted.find(([, c]) => c > 0);

  let longest = { len: 0, start: null, end: null }, run = { len: 0, start: null };
  for (const [date, c] of sorted) {
    if (c > 0) { if (!run.len) run.start = date; run.len++; if (run.len > longest.len) longest = { len: run.len, start: run.start, end: date }; }
    else run = { len: 0, start: null };
  }
  // Current streak: count back from today; a quiet today doesn't break it yet.
  let i = sorted.length - 1;
  if (i >= 0 && sorted[i][0] === today && sorted[i][1] === 0) i--;
  let cur = { len: 0, start: null, end: i >= 0 ? sorted[i][0] : null };
  while (i >= 0 && sorted[i][1] > 0) { cur.len++; cur.start = sorted[i][0]; i--; }

  const updated = fmtDate(today);
  const font = `font-family="'Segoe UI', Ubuntu, 'Helvetica Neue', Sans-Serif"`;

  // Streak card: total on the left, current streak in a ring in the middle, longest on the right.
  const short = (d) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  const range = (s, e) => (!s ? 'No streak yet' : s === e ? fmtDate(s)
    : s.slice(0, 4) === e.slice(0, 4) ? `${short(s)} – ${fmtDate(e)}` : `${fmtDate(s)} – ${fmtDate(e)}`);
  const W = 495, H = 205, cx = 247.5, cy = 78, r = 40;
  const circ = (2 * Math.PI * r).toFixed(1);
  const side = (x, value, label, sub, cls) => `<g class="fade ${cls}">
    <text x="${x}" y="84" class="big" text-anchor="middle">${num(value)}</text>
    <text x="${x}" y="118" class="label" text-anchor="middle">${esc(label)}</text>
    <text x="${x}" y="140" class="sub" text-anchor="middle">${esc(sub)}</text>
  </g>`;
  const card = (C) => `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" ${font}>
  <style>
    .big{fill:${C.text};font-size:28px;font-weight:700}
    .label{fill:${C.title};font-size:14px;font-weight:600}
    .sub{fill:${C.muted};font-size:12px}
    .cur{fill:${C.fire};font-size:15px;font-weight:700}
    .fade{opacity:0;animation:fade .6s ease-in forwards}
    .d1{animation-delay:.2s}.d2{animation-delay:.5s}.d3{animation-delay:.8s}
    .ring{stroke-dasharray:${circ};stroke-dashoffset:${circ};animation:draw 1.2s ease-out .3s forwards}
    @keyframes fade{to{opacity:1}}
    @keyframes draw{to{stroke-dashoffset:0}}
  </style>
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#7c3aed"/><stop offset="1" stop-color="${C.title}"/>
    </linearGradient>
  </defs>
  <rect x=".5" y=".5" width="${W - 1}" height="${H - 1}" rx="12" fill="${C.bg}" stroke="${C.edge}"/>
  <line x1="165" y1="38" x2="165" y2="150" stroke="${C.line}"/>
  <line x1="330" y1="38" x2="330" y2="150" stroke="${C.line}"/>
  ${side(82.5, total, 'Total Contributions', first ? `${fmtDate(first[0])} – Present` : '', 'd1')}
  <g>
    <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${C.line}" stroke-width="5"/>
    <circle class="ring" cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="url(#g)" stroke-width="5" stroke-linecap="round" transform="rotate(-90 ${cx} ${cy})"/>
    <rect x="${cx - 16}" y="${cy - r - 18}" width="32" height="32" fill="${C.bg}"/>
    <path transform="translate(${cx - 15.6} ${cy - r - 22}) scale(1.3)" fill="${C.fire}" d="M12 1c1.2 3.6-1.2 6-2.4 7.8C8.2 10.6 7.6 12.4 7.6 14.2a4.4 4.4 0 0 0 8.8 0c0-1.4-.6-2.8-1.4-3.8.1 1.4-.5 2.6-1.6 3.2.4-3-.9-6.2-1.4-12.6z"/>
    <g class="fade d2">
      <text x="${cx}" y="${cy + 10}" class="big" text-anchor="middle">${num(cur.len)}</text>
      <text x="${cx}" y="${cy + r + 30}" class="cur" text-anchor="middle">Current Streak</text>
      <text x="${cx}" y="${cy + r + 50}" class="sub" text-anchor="middle">${esc(range(cur.start, cur.end))}</text>
    </g>
  </g>
  ${side(412.5, longest.len, 'Longest Streak', range(longest.start, longest.end), 'd3')}
  <text x="${W - 14}" y="${H - 10}" fill="${C.muted}" font-size="9" text-anchor="end" opacity=".7">Updated ${updated}</text>
</svg>
`;

  fs.mkdirSync(outDir, { recursive: true });
  for (const [name, C] of Object.entries(THEMES)) {
    fs.writeFileSync(path.join(outDir, `streak-${name}.svg`), card(C));
  }
  core.info(`total=${total} lastYear=${cc.contributionCalendar.totalContributions} current=${cur.len} longest=${longest.len} private=${cc.restrictedContributionsCount}`);
};

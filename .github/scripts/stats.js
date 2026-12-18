// Builds two SVG cards (stats + streak) from GitHub's GraphQL API.
// Runs inside actions/github-script with the default GITHUB_TOKEN.
const fs = require('fs');
const path = require('path');

const C = { bg: '#0d1117', title: '#a78bfa', text: '#c9d1d9', muted: '#8b949e', accent: '#a78bfa', fire: '#ff6b6b', line: '#30363d' };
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

  // Stats card
  const rows = [
    ['Contributions (last year)', cc.contributionCalendar.totalContributions],
    ['Commits (last year)', cc.totalCommitContributions],
    ['Pull requests (last year)', cc.totalPullRequestContributions],
    ['Issues (last year)', cc.totalIssueContributions],
    ['Public repositories', u.repositories.totalCount],
    ['Stars earned', stars],
    ['Followers', u.followers.totalCount],
  ];
  const statsSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="420" height="230" viewBox="0 0 420 230" ${font}>
  <rect x="0.5" y="0.5" width="419" height="229" rx="10" fill="${C.bg}" stroke="${C.line}"/>
  <text x="24" y="38" fill="${C.title}" font-size="18" font-weight="600">${esc(u.name || u.login)}'s GitHub Stats</text>
  ${rows.map(([k, v], n) => `<text x="24" y="${70 + n * 21}" fill="${C.text}" font-size="14">${esc(k)}</text>
  <text x="396" y="${70 + n * 21}" fill="${C.accent}" font-size="14" font-weight="700" text-anchor="end">${num(v)}</text>`).join('\n  ')}
  <text x="396" y="218" fill="${C.muted}" font-size="10" text-anchor="end">Updated ${updated}</text>
</svg>
`;

  // Streak card
  const col = (x, value, label, sub, color) => `<text x="${x}" y="88" fill="${color}" font-size="30" font-weight="700" text-anchor="middle">${num(value)}</text>
  <text x="${x}" y="118" fill="${C.text}" font-size="14" font-weight="600" text-anchor="middle">${esc(label)}</text>
  <text x="${x}" y="140" fill="${C.muted}" font-size="11" text-anchor="middle">${esc(sub)}</text>`;
  const range = (s, e) => (s ? (s === e ? fmtDate(s) : `${fmtDate(s)} – ${fmtDate(e)}`) : 'No streak yet');
  const streakSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="495" height="230" viewBox="0 0 495 230" ${font}>
  <rect x="0.5" y="0.5" width="494" height="229" rx="10" fill="${C.bg}" stroke="${C.line}"/>
  <line x1="165" y1="40" x2="165" y2="170" stroke="${C.line}"/>
  <line x1="330" y1="40" x2="330" y2="170" stroke="${C.line}"/>
  ${col(82, total, 'Total Contributions', first ? `${fmtDate(first[0])} – Present` : '', C.accent)}
  ${col(247, cur.len, 'Current Streak', range(cur.start, cur.end), C.fire)}
  ${col(412, longest.len, 'Longest Streak', range(longest.start, longest.end), C.accent)}
  <text x="471" y="218" fill="${C.muted}" font-size="10" text-anchor="end">Updated ${updated}</text>
</svg>
`;

  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'stats.svg'), statsSvg);
  fs.writeFileSync(path.join(outDir, 'streak.svg'), streakSvg);
  core.info(`total=${total} lastYear=${cc.contributionCalendar.totalContributions} current=${cur.len} longest=${longest.len} private=${cc.restrictedContributionsCount}`);
};

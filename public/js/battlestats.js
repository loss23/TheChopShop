// Battle results, tournament brackets and the leaderboard: pure functions over Firestore data, shared by the
// battles page and profiles. Everything is derived from entries + votes, so nobody can write a fake result.
export const DAY = 86400000;

// ---------- one-off battles ----------
export function battlePhase(b, now = Date.now()) {
  if (b.mode === '1v1' && !b.accepted) return now < b.entryEnd ? 'pending' : 'expired';
  return now < b.entryEnd ? 'entries' : now < b.voteEnd ? 'voting' : 'done';
}
const atMs = x => (x && (x.toMillis ? x.toMillis() : x.seconds * 1000)) || 0;
// winners of a finished battle (ties share the win); entries/votes for that battle only
export function battleWinners(entries, votes) {
  const tally = new Map(); for (const v of votes) tally.set(v.entry, (tally.get(v.entry) || 0) + 1);
  const top = Math.max(0, ...entries.map(e => tally.get(e.by) || 0));
  return top ? entries.filter(e => (tally.get(e.by) || 0) === top).map(e => e.by) : [];
}

// ---------- tournaments ----------
// timeline: sign-ups until signupEnd, then each round = roundLen of entries + voteLen of voting
export const roundsOf = t => Math.round(Math.log2(t.size));
export const roundStart = (t, r) => t.signupEnd + r * (t.roundLen + t.voteLen);
export const roundVoteStart = (t, r) => roundStart(t, r) + t.roundLen;
export const roundEnd = (t, r) => roundStart(t, r) + t.roundLen + t.voteLen;
export const tournamentEnd = t => roundEnd(t, roundsOf(t) - 1);
export function tPhase(t, now = Date.now()) {
  if (now < t.signupEnd) return { phase: 'signup' };
  for (let r = 0; r < roundsOf(t); r++) {
    if (now < roundVoteStart(t, r)) return { phase: 'entries', round: r };
    if (now < roundEnd(t, r)) return { phase: 'voting', round: r };
  }
  return { phase: 'done' };
}
const hash = s => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
// standard bracket order for seeds 1..S (1 v S, then the halves mirror), e.g. S=8 -> 1,8,4,5,2,7,3,6
function seedOrder(S) { let o = [1]; while (o.length < S) { const n = o.length * 2 + 1; o = o.flatMap(s => [s, n - s]); } return o; }
// the bracket as rounds of matches: { a, b, entryA, entryB, votesA, votesB, winner, decided, why }
export function bracket(t, signups, entries, votes, now = Date.now()) {
  // the first `size` sign-ups get in (by time), seeded by a fixed shuffle so nobody picks their spot
  const ins = [...signups].sort((x, y) => atMs(x.at) - atMs(y.at) || (x.by < y.by ? -1 : 1)).slice(0, t.size);
  const seeds = ins.map(s => s.by).sort((a, b) => hash(t.id + a) - hash(t.id + b));
  if (seeds.length < 2) return { players: seeds, rounds: [], champion: seeds.length === 1 && now >= t.signupEnd ? seeds[0] : null, size: 0 };
  let S = 2; while (S < seeds.length) S *= 2;
  const slots = seedOrder(S).map(n => seeds[n - 1] || null);   // missing seeds = byes
  const R = Math.round(Math.log2(S)), off = roundsOf(t) - R;     // a small field skips the early rounds
  const rounds = []; let cur = slots;
  for (let k = 0; k < R; k++) {
    const r = k + off, matches = [];
    for (let m = 0; m < cur.length; m += 2) {
      const a = cur[m], b = cur[m + 1], mi = m / 2, ended = now >= roundEnd(t, r), votingOpen = now >= roundVoteStart(t, r);
      const ea = a && entries.find(e => e.round === r && e.by === a), eb = b && entries.find(e => e.round === r && e.by === b);
      const vs = votes.filter(v => v.round === r && v.match === mi), va = vs.filter(v => v.entry === a).length, vb = vs.filter(v => v.entry === b).length;
      let winner = null, why = '';
      if (a && !b) { winner = a; why = 'bye'; } else if (b && !a) { winner = b; why = 'bye'; }
      else if (a && b && (ended || (!ea || !eb) && votingOpen)) {
        if (ea && !eb) { winner = a; why = 'no-show'; } else if (eb && !ea) { winner = b; why = 'no-show'; }
        else if (!ea && !eb) { winner = a; why = 'both no-show'; }
        else if (va !== vb) { winner = va > vb ? a : b; why = 'votes'; }
        else { winner = atMs(ea.at) <= atMs(eb.at) ? a : b; why = 'tie: earlier entry'; }
      }
      matches.push({ round: r, match: mi, a, b, entryA: ea || null, entryB: eb || null, votesA: va, votesB: vb, winner, decided: !!winner && (why === 'bye' || ended || why.includes('no-show')), why });
    }
    rounds.push(matches);
    cur = matches.map(x => x.decided ? x.winner : null);
    if (cur.some(x => x === null) && k < R - 1) {   // later rounds: show the slots that are known so far
      for (let kk = k + 1; kk < R; kk++) {
        const rr = kk + off, ms = [];
        for (let m = 0; m < cur.length; m += 2) ms.push({ round: rr, match: m / 2, a: cur[m], b: cur[m + 1], entryA: null, entryB: null, votesA: 0, votesB: 0, winner: null, decided: false, why: '' });
        rounds.push(ms); cur = ms.map(() => null);
      }
      break;
    }
  }
  const final = rounds.length === R ? rounds[R - 1][0] : null;
  return { players: seeds, rounds, champion: final && final.decided ? final.winner : null, size: S, offset: off };
}
// who still has to post this round, and which match a user is in
export function matchOf(br, round, uid) { for (const ms of br.rounds) for (const m of ms) if (m.round === round && (m.a === uid || m.b === uid)) return m; return null; }

// ---------- leaderboard ----------
export const POINTS = { battleWin: 3, battleEntry: 1, matchWin: 2, title: 10 };
export function seasonOf(ms) { const d = new Date(ms); return `${d.getUTCFullYear()} Q${Math.floor(d.getUTCMonth() / 3) + 1}`; }
// battles + their entries/votes, tournaments + bracket data -> per-user totals (optionally within a season)
export function leaderboard({ battles = [], bEntries = [], bVotes = [], tournaments = [], tData = {} }, { season = null, now = Date.now() } = {}) {
  const P = new Map(), get = uid => { if (!P.has(uid)) P.set(uid, { uid, points: 0, wins: 0, entries: 0, matchWins: 0, titles: 0, name: '' }); return P.get(uid); };
  const inSeason = ms => !season || seasonOf(ms) === season;
  for (const b of battles) {
    if (battlePhase(b, now) !== 'done' || !inSeason(b.voteEnd)) continue;
    const es = bEntries.filter(e => e.battle === b.id), vs = bVotes.filter(v => v.battle === b.id);
    for (const e of es) { const p = get(e.by); p.entries++; p.points += POINTS.battleEntry; p.name = p.name || e.byName || ''; }
    for (const w of battleWinners(es, vs)) { const p = get(w); p.wins++; p.points += POINTS.battleWin; }
  }
  for (const t of tournaments) {
    const d = tData[t.id]; if (!d) continue;
    const br = bracket(t, d.signups, d.entries, d.votes, now), nm = uid => (d.signups.find(x => x.by === uid) || {}).byName || '';
    for (const ms of br.rounds) for (const m of ms) if (m.decided && m.a && m.b && m.why !== 'both no-show' && inSeason(roundEnd(t, m.round))) { const p = get(m.winner); p.matchWins++; p.points += POINTS.matchWin; p.name = p.name || nm(m.winner); }
    if (br.champion && inSeason(tournamentEnd(t))) { const p = get(br.champion); p.titles++; p.points += POINTS.title; p.name = p.name || nm(br.champion); }
  }
  return [...P.values()].filter(p => p.points > 0).sort((a, b) => b.points - a.points || b.wins + b.titles - (a.wins + a.titles) || b.matchWins - a.matchWins);
}

import {
  loadTeams,
  saveTeamRosterOverride,
  resetAllRosterOverrides,
  computeTeamRatings,
  get2KTier,
  filterTeamsCatalog,
  getAllSeasonYears,
  getFranchiseGroups,
  getRostersForFranchiseOrdered
} from './data/rosters.js';
import {
  createGameSession,
  simulateFullGame,
  simulateMatchupLab
} from './engine/simulator.js';
import {
  getTournamentPresets,
  createTournament,
  createHistoricalSeasonPlayoffs,
  getNextSeriesGameTeams,
  applyGameResultToMatch,
  simulateNextMatchGame,
  simulateEntireSeries,
  simulateCurrentRound,
  simulateEntireTournament
} from './engine/tournament.js';

const DREAM_MATCHUPS = [
  { label: "'95-'96 Bulls (72-10) vs '15-'16 Warriors (73-9)", away: 'hist-1996-chi', home: 'hist-2016-gsw' },
  { label: "'85-'86 Celtics vs '86-'87 Showtime Lakers", away: 'hist-1986-bos', home: 'hist-1987-lal' },
  { label: "'00-'01 Shaq/Kobe Lakers vs '16-'17 KD Warriors", away: 'hist-2001-lal', home: 'hist-2017-gsw' },
  { label: "2027 East vs West All-Stars", away: 'as-east', home: 'as-west' },
  { label: "90's All-Stars vs 10's All-Stars", away: 'as-90s', home: 'as-10s' },
  { label: "'27 Spurs (98 Wemby) vs '95-'96 Bulls (99 MJ)", away: 'cur-sas', home: 'hist-1996-chi' },
  { label: "'70-'71 Kareem Bucks vs '61-'62 Wilt Warriors", away: 'hist-1971-mil', home: 'hist-1962-phw' },
  { label: "'46-'47 Philadelphia Warriors vs '23-'24 Celtics", away: 'hist-1947-phw', home: 'hist-2024-bos' }
];

const SEASON_YEARS = getAllSeasonYears();
const FRANCHISE_GROUPS = getFranchiseGroups();

const state = {
  teams: loadTeams(),
  activeTab: 'game',
  yearSortOrder: 'asc', // 'asc' = 1946-47 -> 2026-27 in order | 'desc' = 2026-27 -> 1946-47

  // Single Game tab state (Step 1: Franchise -> Step 2: Year/Roster in order)
  awayFranchise: 'CHI',
  awayFilterMode: 'all', // 'all' | 'classic' | 'champ'
  awayTeamId: 'hist-1996-chi',

  homeFranchise: 'GSW',
  homeFilterMode: 'all',
  homeTeamId: 'hist-2016-gsw',

  neutralSite: false,
  liveSession: null,
  gameSnapshot: null,
  liveTimer: null,
  liveSpeedMs: 280,
  livePaused: false,
  pbpFilter: 'all',
  activeTournamentHook: null,

  // Tournament tab state
  selectedPresetId: 'classic-2k-32',
  replaySeasonYear: 1996,
  replayBestOf: 7,
  customMode: false,
  customSize: 16,
  customBestOf: 7,
  customReseed: true,
  customFranchise: 'CHI',
  customFilterMode: 'all',
  customSearch: '',
  customSelectedIds: new Set(['as-east', 'as-west', 'as-60s', 'as-70s', 'as-80s', 'as-90s', 'as-00s', 'as-10s']),
  tournamentBestOf: 7,
  tournament: null,

  // Matchup Lab state (Step 1: Franchise -> Step 2: Year/Roster in order)
  labAwayFranchise: 'CHI',
  labHomeFranchise: 'GSW',
  labAwayId: 'hist-1996-chi',
  labHomeId: 'hist-2016-gsw',
  labGames: 100,
  labNeutral: true,
  labResult: null,

  // Rosters tab state (Step 1: Franchise -> Step 2: Year/Roster list in order)
  rosterFranchise: 'CHI',
  rosterFilterMode: 'all',
  rosterSearch: '',
  selectedRosterTeamId: 'hist-1996-chi'
};

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getTeam(id) {
  return state.teams.find((t) => t.id === id) || state.teams[0];
}

function getFranchiseCodeForTeam(team) {
  if (!team) return 'CHI';
  if (team.eraType === 'allstar') return 'ALLSTAR';
  return team.lineageCode || team.code || 'CHI';
}

function renderOvrBadge(ovr) {
  const tier = get2KTier(Number(ovr));
  return `<span class="ovr-badge ${tier.cls}" title="${tier.label}">${ovr}</span>`;
}

function renderEraPill(team) {
  if (team.eraType === 'alltime') return `<span class="era-pill alltime">All-Time</span>`;
  if (team.eraType === 'allstar') return `<span class="era-pill allstar">${esc(team.eraLabel)}</span>`;
  if (team.eraType === 'classic') return `<span class="era-pill classic">${esc(team.eraLabel)}</span>`;
  if (team.eraType === 'yearly') return `<span class="era-pill yearly">${esc(team.eraLabel)}</span>`;
  return `<span class="era-pill current">Current '27</span>`;
}

/**
 * Render Step-1 Franchise Dropdown (<optgroup> for 30 NBA Franchises A-Z + Special Groups)
 */
function renderFranchiseSelectOptions(selectedCode) {
  const nbaOpts = FRANCHISE_GROUPS.franchises.map((f) => {
    const extra = f.subLabel.startsWith('incl.') ? ` (${f.subLabel})` : '';
    return `<option value="${f.code}" ${selectedCode === f.code ? 'selected' : ''}>${esc(f.label)}${esc(extra)}</option>`;
  }).join('');

  const specialOpts = FRANCHISE_GROUPS.special.map((s) =>
    `<option value="${s.code}" ${selectedCode === s.code ? 'selected' : ''}>${esc(s.label)}</option>`
  ).join('');

  return `
    <optgroup label="30 NBA Franchises (A–Z)">
      ${nbaOpts}
    </optgroup>
    <optgroup label="All-Stars &amp; Vintage Leagues">
      ${specialOpts}
    </optgroup>
  `;
}

/**
 * Format a single roster row label inside Step-2 Year Dropdown so years read cleanly in order!
 */
function formatOrderedRosterOptionLabel(t) {
  if (t.eraType === 'alltime') {
    return `★ All-Time — ${t.fullName} [${t.overall} OVR]`;
  }
  if (t.eraType === 'current') {
    return `2026-27 (Current) — ${t.fullName} [${t.overall} OVR]`;
  }
  if (t.eraType === 'allstar') {
    return `${t.fullName} [${t.overall} OVR]`;
  }
  const rec = t.record ? ` (${t.record})` : '';
  const tags = `${t.isChampion ? ' 🏆 Champ' : ''}${t.isClassic ? ' ★ 2K Classic' : ''}`;
  // Year FIRST so scanning down the list shows 1946-47, 1947-48, 1948-49 ... 2026-27 in crystal-clear alignment!
  return `${t.seasonLabel} — ${t.name}${rec}${tags} [${t.overall} OVR]`;
}

/**
 * Build Step-2 Year/Roster <optgroup> HTML for a given franchise in chronological order
 */
function buildOrderedYearSelectHtml(franchiseCode, selectedTeamId, filterMode = 'all') {
  const { alltimeTeam, currentTeam, seasons } = getRostersForFranchiseOrdered(state.teams, franchiseCode, {
    sortOrder: state.yearSortOrder,
    filterMode
  });

  if (franchiseCode === 'ALLSTAR') {
    const allIds = seasons.map((t) => t.id);
    const validId = allIds.includes(selectedTeamId) ? selectedTeamId : (seasons[0]?.id || selectedTeamId);
    const opts = seasons.map((t) =>
      `<option value="${t.id}" ${t.id === validId ? 'selected' : ''}>${esc(formatOrderedRosterOptionLabel(t))}</option>`
    ).join('');
    return { validId, html: opts, count: seasons.length };
  }

  // Ensure selectedTeamId belongs to this franchise's available options; if not, pick best default (Current or All-Time or first season)
  const validPool = [];
  if (alltimeTeam && filterMode !== 'champ') validPool.push(alltimeTeam);
  if (currentTeam && filterMode === 'all') validPool.push(currentTeam);
  for (const s of seasons) {
    if (!validPool.some((x) => x.id === s.id)) validPool.push(s);
  }

  let validId = selectedTeamId;
  if (!validPool.some((t) => t.id === validId)) {
    // Default to Current '27 or highest classic/season in that franchise
    validId = (filterMode === 'all' && currentTeam?.id) || seasons[seasons.length - 1]?.id || alltimeTeam?.id || state.teams[0].id;
  }

  let featuredHtml = '';
  if (filterMode !== 'champ' && (alltimeTeam || currentTeam)) {
    const featItems = [];
    if (currentTeam) {
      featItems.push(`<option value="${currentTeam.id}" ${currentTeam.id === validId ? 'selected' : ''}>● 2026-27 Current — ${esc(currentTeam.fullName)} [${currentTeam.overall} OVR]</option>`);
    }
    if (alltimeTeam) {
      featItems.push(`<option value="${alltimeTeam.id}" ${alltimeTeam.id === validId ? 'selected' : ''}>★ All-Time Legends — ${esc(alltimeTeam.fullName)} [${alltimeTeam.overall} OVR]</option>`);
    }
    featuredHtml = `<optgroup label="Featured Franchise Rosters">${featItems.join('')}</optgroup>`;
  }

  const dirLabel = state.yearSortOrder === 'asc' ? 'Oldest → Newest' : 'Newest → Oldest';
  const seasonOpts = seasons.map((t) =>
    `<option value="${t.id}" ${t.id === validId ? 'selected' : ''}>${esc(formatOrderedRosterOptionLabel(t))}</option>`
  ).join('');

  const seasonsGroupHtml = `<optgroup label="Season-by-Season History (${seasons.length} Years • ${dirLabel})">${seasonOpts}</optgroup>`;

  return {
    validId,
    html: featuredHtml + seasonsGroupHtml,
    count: seasons.length + (alltimeTeam && filterMode !== 'champ' ? 1 : 0)
  };
}

function stopLiveTimer() {
  if (state.liveTimer) {
    clearInterval(state.liveTimer);
    state.liveTimer = null;
  }
}

/* ============================================================================
   SVG FULL-COURT HARDWOOD SHOT CHART RENDERER (LIGHT MODE)
   ============================================================================ */
function renderFullCourtShotChartSvg(shots, awayTeam, homeTeam) {
  const markers = shots.slice(-260).map((s) => {
    const cx = s.side === 'away'
      ? Math.round((s.x / 50) * 470 + 18)
      : Math.round(982 - (s.x / 50) * 470);
    const cy = Math.round((s.y / 100) * 468 + 16);
    const color = s.side === 'away'
      ? awayTeam.color
      : (homeTeam.color === awayTeam.color && homeTeam.altColor !== '#111111' && homeTeam.altColor !== '#FFFFFF' ? homeTeam.altColor : homeTeam.color);

    if (s.made) {
      return `<circle cx="${cx}" cy="${cy}" r="5.5" fill="${color}" stroke="#ffffff" stroke-width="1.5" opacity="0.94">
        <title>${esc(s.player)} (${s.quarter <= 4 ? 'Q' + s.quarter : 'OT'} ${s.clock}) - MADE ${s.pts}PT</title>
      </circle>`;
    }
    return `<g opacity="0.65">
      <title>${esc(s.player)} (${s.quarter <= 4 ? 'Q' + s.quarter : 'OT'} ${s.clock}) - MISSED ${s.pts}PT</title>
      <line x1="${cx - 4}" y1="${cy - 4}" x2="${cx + 4}" y2="${cy + 4}" stroke="${color}" stroke-width="2" />
      <line x1="${cx + 4}" y1="${cy - 4}" x2="${cx - 4}" y2="${cy + 4}" stroke="${color}" stroke-width="2" />
    </g>`;
  }).join('');

  return `
    <svg class="court-svg" viewBox="0 0 1000 500" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="woodGrad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#f6deb9" />
          <stop offset="50%" stop-color="#efd0a1" />
          <stop offset="100%" stop-color="#f6deb9" />
        </linearGradient>
      </defs>
      <rect x="0" y="0" width="1000" height="500" rx="14" fill="url(#woodGrad)" />
      <rect x="18" y="16" width="964" height="468" fill="none" stroke="rgba(15,23,42,0.42)" stroke-width="2.5" />

      <line x1="500" y1="16" x2="500" y2="484" stroke="rgba(15,23,42,0.38)" stroke-width="2" />
      <circle cx="500" cy="250" r="62" fill="rgba(225,29,72,0.08)" stroke="rgba(15,23,42,0.42)" stroke-width="2" />
      <text x="500" y="256" text-anchor="middle" fill="rgba(15,23,42,0.55)" font-family="Chakra Petch, sans-serif" font-weight="700" font-size="22">2K27</text>

      <rect x="18" y="170" width="190" height="160" fill="rgba(255,255,255,0.28)" stroke="rgba(15,23,42,0.38)" stroke-width="2" />
      <circle cx="208" cy="250" r="60" fill="none" stroke="rgba(15,23,42,0.35)" stroke-width="2" />
      <path d="M 18 52 L 140 52 A 230 230 0 0 1 140 448 L 18 448" fill="none" stroke="rgba(15,23,42,0.44)" stroke-width="2.2" />
      <circle cx="62" cy="250" r="9" fill="none" stroke="#e11d48" stroke-width="3" />

      <rect x="792" y="170" width="190" height="160" fill="rgba(255,255,255,0.28)" stroke="rgba(15,23,42,0.38)" stroke-width="2" />
      <circle cx="792" cy="250" r="60" fill="none" stroke="rgba(15,23,42,0.35)" stroke-width="2" />
      <path d="M 982 52 L 860 52 A 230 230 0 0 0 860 448 L 982 448" fill="none" stroke="rgba(15,23,42,0.44)" stroke-width="2.2" />
      <circle cx="938" cy="250" r="9" fill="none" stroke="#e11d48" stroke-width="3" />

      <text x="115" y="38" fill="#1e293b" font-size="13" font-weight="700">${esc(awayTeam.shortName)} SHOTS (● Made / ✕ Miss)</text>
      <text x="885" y="38" text-anchor="end" fill="#1e293b" font-size="13" font-weight="700">${esc(homeTeam.shortName)} SHOTS</text>

      ${markers}
    </svg>
  `;
}

/* ============================================================================
   SHARED BOX SCORE TABLE RENDERER
   ============================================================================ */
function renderBoxScoreCard(sideData) {
  const { team, totals, players } = sideData;
  const sortedPlayers = [...players].sort((a, b) => (b.secPlayed - a.secPlayed) || (b.pts - a.pts));

  const rows = sortedPlayers.map((p) => {
    const fgStr = `${p.fgm}-${p.fga}`;
    const tpStr = `${p.tpm}-${p.tpa}`;
    const ftStr = `${p.ftm}-${p.fta}`;
    const pmStr = p.plusMinus > 0 ? `+${p.plusMinus}` : `${p.plusMinus}`;
    return `
      <tr>
        <td>
          <strong>${esc(p.name)}</strong>
          <span style="color:var(--text-2);font-size:0.72rem;margin-left:5px;">${p.pos}</span>
          ${p.takeover ? '<span title="2K Takeover" style="margin-left:4px;">🔥</span>' : ''}
        </td>
        <td>${renderOvrBadge(p.ovr)}</td>
        <td>${p.min}</td>
        <td style="font-weight:800;color:var(--text-0);">${p.pts}</td>
        <td>${p.reb}</td>
        <td>${p.ast}</td>
        <td>${p.stl}</td>
        <td>${p.blk}</td>
        <td>${p.tov}</td>
        <td>${p.pf}</td>
        <td>${fgStr}</td>
        <td>${tpStr}</td>
        <td>${ftStr}</td>
        <td>${p.oreb}</td>
        <td style="font-weight:600;color:${p.plusMinus > 0 ? '#15803d' : p.plusMinus < 0 ? '#dc2626' : 'var(--text-2)'};">${pmStr}</td>
      </tr>
    `;
  }).join('');

  return `
    <div class="card">
      <div class="section-title">
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
          <span class="color-dot" style="background:${team.color};width:14px;height:14px;"></span>
          <span>${esc(team.fullName)} — Box Score</span>
          ${renderEraPill(team)}
        </div>
        <span style="font-size:0.8rem;color:var(--text-1);">
          FG ${totals.fgPct}% • 3PT ${totals.tpPct}% • FT ${totals.ftPct}%
        </span>
      </div>
      <div class="table-scroll">
        <table class="box-table">
          <thead>
            <tr>
              <th>Player</th><th>OVR</th><th>MIN</th><th>PTS</th><th>REB</th><th>AST</th><th>STL</th><th>BLK</th><th>TOV</th><th>PF</th><th>FG</th><th>3PT</th><th>FT</th><th>OREB</th><th>+/-</th>
            </tr>
          </thead>
          <tbody>
            ${rows}
            <tr class="totals-row">
              <td>TEAM TOTALS</td>
              <td>${team.overall}</td>
              <td>240</td>
              <td>${totals.pts}</td>
              <td>${totals.reb}</td>
              <td>${totals.ast}</td>
              <td>${totals.stl}</td>
              <td>${totals.blk}</td>
              <td>${totals.tov}</td>
              <td>${totals.pf}</td>
              <td>${totals.fgm}-${totals.fga} (${totals.fgPct}%)</td>
              <td>${totals.tpm}-${totals.tpa} (${totals.tpPct}%)</td>
              <td>${totals.ftm}-${totals.fta} (${totals.ftPct}%)</td>
              <td>${totals.oreb}</td>
              <td>—</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  `;
}

/* ============================================================================
   TAB 1: PLAY NOW (STEP 1: SELECT TEAM -> STEP 2: SELECT YEAR IN ORDER)
   ============================================================================ */
function renderTeamPickerCard(side) {
  const isAway = side === 'away';
  const franchiseCode = isAway ? state.awayFranchise : state.homeFranchise;
  const filterMode = isAway ? state.awayFilterMode : state.homeFilterMode;
  const rawTeamId = isAway ? state.awayTeamId : state.homeTeamId;

  const built = buildOrderedYearSelectHtml(franchiseCode, rawTeamId, filterMode);
  if (isAway) state.awayTeamId = built.validId;
  else state.homeTeamId = built.validId;

  const team = getTeam(built.validId);

  const starters = team.players.slice(0, 5).map((pl) => `
    <div class="starter-row">
      <div class="starter-left">
        <span class="pos-tag">${pl.pos}</span>
        <div>
          <div style="font-weight:600;color:var(--text-0);">${esc(pl.name)}</div>
          <div class="starter-arch">${esc(pl.archetype)}</div>
        </div>
      </div>
      ${renderOvrBadge(pl.ovr)}
    </div>
  `).join('');

  const benchNames = team.players.slice(5, 10).map((p) => `${p.name} (${p.ovr})`).join(' • ');

  return `
    <div class="team-picker-card" style="border-top: 3px solid ${team.color};">
      <div class="team-picker-header">
        <span class="side-tag">${isAway ? 'Away Team' : 'Home Team'}</span>
        ${franchiseCode !== 'ALLSTAR' ? `
          <div class="filter-pills" data-side-mode="${side}">
            <button class="filter-pill ${filterMode === 'all' ? 'active' : ''}" data-fmode="all">All Years</button>
            <button class="filter-pill ${filterMode === 'classic' ? 'active' : ''}" data-fmode="classic">2K Classics</button>
            <button class="filter-pill ${filterMode === 'champ' ? 'active' : ''}" data-fmode="champ">🏆 Champs</button>
          </div>
        ` : ''}
      </div>

      <div class="picker-step-box">
        <div class="picker-step-label">
          <span>1. Select Team / Franchise</span>
          <span style="color:var(--accent);">30 Franchises + All-Stars</span>
        </div>
        <select class="team-select" id="${side}FranchiseSelect">
          ${renderFranchiseSelectOptions(franchiseCode)}
        </select>
      </div>

      <div class="picker-step-box">
        <div class="picker-step-label">
          <span>2. Select Year / Roster (${built.count})</span>
          <button class="filter-pill toggle-year-order-btn" title="Flip chronological year direction">
            ⇅ ${state.yearSortOrder === 'asc' ? '1947 → 2027' : '2027 → 1947'}
          </button>
        </div>
        <select class="team-select" id="${side}TeamSelect">
          ${built.html}
        </select>
      </div>

      <div class="team-banner" style="background: linear-gradient(135deg, ${team.color}1f, #f8fafc);">
        <div class="team-crest" style="background:${team.color};">${esc(team.code)}</div>
        <div class="team-banner-info">
          <div style="display:flex;align-items:center;gap:7px;margin-bottom:2px;flex-wrap:wrap;">
            ${renderEraPill(team)}
            <span style="font-size:0.72rem;color:var(--text-2);">${esc(team.arena)}</span>
          </div>
          <h3>${esc(team.fullName)}</h3>
          <div class="team-rating-row">
            <span>OVR <strong>${team.overall}</strong></span>
            <span>OFF <strong>${team.offense}</strong></span>
            <span>DEF <strong>${team.defense}</strong></span>
            ${team.record ? `<span>REC <strong>${esc(team.record)}</strong></span>` : ''}
          </div>
        </div>
        ${renderOvrBadge(team.overall)}
      </div>

      <div class="starters-mini">${starters}</div>
      <div style="margin-top:8px;font-size:0.71rem;color:var(--text-2);line-height:1.35;">
        <strong>Key Bench:</strong> ${esc(benchNames || 'Deep Rotation')}
      </div>
    </div>
  `;
}

function renderGameOutcomeSection() {
  const snap = state.gameSnapshot;
  if (!snap) {
    return `
      <div class="card" style="text-align:center;padding:38px 20px;">
        <h3 style="font-family:var(--font-display);font-size:1.35rem;margin-bottom:8px;">Ready for Tip-Off</h3>
        <p style="color:var(--text-2);max-width:660px;margin:0 auto;">
          Select any Team above and pick any Year from 1946–47 to 2026–27 (or All-Time / All-Stars) to simulate a full 48-minute NBA game!
        </p>
      </div>
    `;
  }

  const away = snap.away;
  const home = snap.home;
  const numPeriods = Math.max(4, away.quarterScores.length);
  const qHeaders = [];
  for (let i = 0; i < numPeriods; i++) {
    qHeaders.push(`<th>${i < 4 ? `Q${i + 1}` : `OT${i - 3}`}</th>`);
  }

  const qCells = (arr) => {
    const out = [];
    for (let i = 0; i < numPeriods; i++) {
      out.push(`<td>${arr[i] !== undefined ? arr[i] : '—'}</td>`);
    }
    return out.join('');
  };

  const renderFive = (sideObj) => {
    const five = sideObj.players.filter((p) => p.onCourt).slice(0, 5);
    return five.map((p) => `
      <div class="court-player-tile ${p.takeover ? 'takeover' : ''}">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:3px;">
          <span class="pos-tag">${p.pos}</span>
          <span style="font-weight:700;color:var(--accent);">${p.pts} PTS</span>
        </div>
        <div style="font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(p.name)}</div>
        <div style="font-size:0.68rem;color:var(--text-2);">${p.reb} REB • ${p.ast} AST</div>
        ${p.takeover ? '<span class="takeover-tag">🔥 TAKEOVER</span>' : ''}
        <div class="stamina-bar" title="Stamina ${Math.round(p.stamina)}%">
          <div class="stamina-fill" style="width:${Math.round(p.stamina)}%;background:${p.stamina > 65 ? '#16a34a' : p.stamina > 45 ? '#eab308' : '#ef4444'};"></div>
        </div>
      </div>
    `).join('');
  };

  const filteredPbp = snap.playByPlay.filter((ev) => {
    if (state.pbpFilter === 'highlights') return ev.highlight;
    if (state.pbpFilter === 'scoring') return ['fg_made', 'three_made', 'and1', 'freethrow', 'period_end', 'final'].includes(ev.type);
    return true;
  }).slice(-160).reverse();

  const pbpHtml = filteredPbp.map((ev) => {
    const borderCol = ev.side === 'away' ? away.team.color : ev.side === 'home' ? home.team.color : '#f59e0b';
    const pLbl = ev.period <= 4 ? `Q${ev.period}` : `OT${ev.period - 4}`;
    return `
      <div class="pbp-item ${ev.highlight ? 'highlight' : ''}" style="border-left-color:${borderCol};">
        <span class="pbp-clock">${pLbl} ${ev.clock}</span>
        <span class="pbp-score">${ev.awayScore} - ${ev.homeScore}</span>
        <span>${esc(ev.text)}</span>
      </div>
    `;
  }).join('');

  const potgHtml = snap.potg ? `
    <div class="potg-card">
      <div style="display:flex;align-items:center;gap:14px;">
        <div class="team-crest" style="background:${snap.potg.teamColor};width:58px;height:58px;">⭐</div>
        <div>
          <div style="font-size:0.73rem;font-weight:800;text-transform:uppercase;color:var(--accent);letter-spacing:0.08em;">
            NBA 2K27 Player of the Game • ${esc(snap.potg.teamName)}
          </div>
          <h3 style="font-family:var(--font-display);font-size:1.45rem;">${esc(snap.potg.name)} <span style="font-size:0.9rem;color:var(--text-1);">(${snap.potg.pos} • ${snap.potg.ovr} OVR)</span></h3>
          <div style="font-size:0.78rem;color:var(--text-1);">
            ${snap.potg.fgm}-${snap.potg.fga} FG • ${snap.potg.tpm}-${snap.potg.tpa} 3PT • ${snap.potg.ftm}-${snap.potg.fta} FT • ${snap.potg.min} MIN • Game Score ${snap.potg.gameScore}
          </div>
        </div>
      </div>
      <div class="potg-stats">
        <div class="potg-stat"><span class="val">${snap.potg.pts}</span><span class="lbl">PTS</span></div>
        <div class="potg-stat"><span class="val">${snap.potg.reb}</span><span class="lbl">REB</span></div>
        <div class="potg-stat"><span class="val">${snap.potg.ast}</span><span class="lbl">AST</span></div>
        <div class="potg-stat"><span class="val">${snap.potg.stl}</span><span class="lbl">STL</span></div>
        <div class="potg-stat"><span class="val">${snap.potg.blk}</span><span class="lbl">BLK</span></div>
      </div>
    </div>
  ` : '';

  const liveBar = !snap.finished ? `
    <div class="live-controls-bar">
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button class="btn btn-primary btn-sm" id="livePauseResumeBtn">${state.livePaused ? '▶ Resume Broadcast' : '⏸ Pause'}</button>
        <button class="btn btn-sm" id="liveStepBtn">⏭ +1 Possession</button>
        <button class="btn btn-sm" id="liveSimQuarterBtn">⏩ Finish Quarter</button>
        <button class="btn btn-crimson btn-sm" id="liveSimEndBtn">⚡ Sim to Final Buzzer</button>
      </div>
      <div class="speed-group">
        <span style="font-size:0.75rem;color:var(--text-2);">Sim Speed:</span>
        <button class="btn btn-sm ${state.liveSpeedMs === 650 ? 'btn-primary' : ''}" data-speed="650">1x</button>
        <button class="btn btn-sm ${state.liveSpeedMs === 280 ? 'btn-primary' : ''}" data-speed="280">4x</button>
        <button class="btn btn-sm ${state.liveSpeedMs === 95 ? 'btn-primary' : ''}" data-speed="95">12x</button>
        <button class="btn btn-sm ${state.liveSpeedMs === 30 ? 'btn-primary' : ''}" data-speed="30">30x</button>
      </div>
    </div>
  ` : (state.activeTournamentHook ? `
    <div class="live-controls-bar">
      <span style="color:var(--accent);font-weight:700;">✔ Tournament Series Game Completed &amp; Recorded!</span>
      <button class="btn btn-primary btn-sm" id="returnToBracketBtn">🏆 Return to Tournament Bracket</button>
    </div>
  ` : '');

  return `
    <div class="scoreboard-card">
      <div class="scoreboard-main">
        <div class="sb-team away">
          <div class="team-crest" style="background:${away.team.color};width:62px;height:62px;font-size:1.15rem;">${esc(away.team.code)}</div>
          <div>
            ${renderEraPill(away.team)}
            <h2 style="font-family:var(--font-display);font-size:1.35rem;margin-top:3px;">${esc(away.team.fullName)}</h2>
            <div style="font-size:0.76rem;color:var(--text-2);">FG ${away.totals.fgPct}% • 3PT ${away.totals.tpPct}% • REB ${away.totals.reb}</div>
          </div>
          <div class="sb-score ${snap.finished && snap.winnerSide === 'away' ? 'winner' : ''}">${away.score}</div>
        </div>

        <div class="sb-center">
          <div class="clock-pill">${esc(snap.periodLabel)} ${snap.finished ? '' : `• ${snap.clock}`}</div>
          <table class="quarter-table">
            <thead>
              <tr><th>TEAM</th>${qHeaders.join('')}<th>T</th></tr>
            </thead>
            <tbody>
              <tr><td class="q-team">${esc(away.team.shortName)}</td>${qCells(away.quarterScores)}<td style="font-weight:800;">${away.score}</td></tr>
              <tr><td class="q-team">${esc(home.team.shortName)}</td>${qCells(home.quarterScores)}<td style="font-weight:800;">${home.score}</td></tr>
            </tbody>
          </table>
          <div style="font-size:0.72rem;color:var(--text-2);">
            ${esc(snap.meta.arena)} • Lead Changes: ${snap.meta.leadChanges} • Ties: ${snap.meta.timesTied}
          </div>
        </div>

        <div class="sb-team home">
          <div class="sb-score ${snap.finished && snap.winnerSide === 'home' ? 'winner' : ''}">${home.score}</div>
          <div>
            ${renderEraPill(home.team)}
            <h2 style="font-family:var(--font-display);font-size:1.35rem;margin-top:3px;">${esc(home.team.fullName)}</h2>
            <div style="font-size:0.76rem;color:var(--text-2);">FG ${home.totals.fgPct}% • 3PT ${home.totals.tpPct}% • REB ${home.totals.reb}</div>
          </div>
          <div class="team-crest" style="background:${home.team.color};width:62px;height:62px;font-size:1.15rem;">${esc(home.team.code)}</div>
        </div>
      </div>
      ${liveBar}
    </div>

    ${potgHtml}

    <div class="oncourt-grid">
      <div class="card" style="padding:13px;">
        <div style="font-size:0.76rem;font-weight:700;text-transform:uppercase;color:var(--text-2);margin-bottom:8px;">
          ${esc(away.team.displayName)} — On-Court Lineup ${snap.possessionSide === 'away' && !snap.finished ? '🏀' : ''}
        </div>
        <div class="oncourt-five">${renderFive(away)}</div>
      </div>
      <div class="card" style="padding:13px;">
        <div style="font-size:0.76rem;font-weight:700;text-transform:uppercase;color:var(--text-2);margin-bottom:8px;">
          ${esc(home.team.displayName)} — On-Court Lineup ${snap.possessionSide === 'home' && !snap.finished ? '🏀' : ''}
        </div>
        <div class="oncourt-five">${renderFive(home)}</div>
      </div>
    </div>

    <div class="arena-detail-grid">
      <div class="card">
        <div class="section-title">
          <span>2K27 Hardwood Shot Chart (${snap.shots.length} FGA)</span>
          <span style="font-size:0.73rem;color:var(--text-2);">Max Lead: ${esc(away.team.shortName)} +${snap.meta.biggestLeadAway} / ${esc(home.team.shortName)} +${snap.meta.biggestLeadHome}</span>
        </div>
        <div class="court-svg-wrap">
          ${renderFullCourtShotChartSvg(snap.shots, away.team, home.team)}
        </div>
      </div>

      <div class="card">
        <div class="section-title">
          <span>Play-by-Play Broadcast (${snap.playByPlay.length} Plays)</span>
          <div class="filter-pills" id="pbpFilterGroup">
            <button class="filter-pill ${state.pbpFilter === 'all' ? 'active' : ''}" data-pbp="all">All Plays</button>
            <button class="filter-pill ${state.pbpFilter === 'scoring' ? 'active' : ''}" data-pbp="scoring">Scoring</button>
            <button class="filter-pill ${state.pbpFilter === 'highlights' ? 'active' : ''}" data-pbp="highlights">Highlights</button>
          </div>
        </div>
        <div class="pbp-list">${pbpHtml}</div>
      </div>
    </div>

    <div class="box-grid">
      ${renderBoxScoreCard(away)}
      ${renderBoxScoreCard(home)}
    </div>
  `;
}

function renderGameTab() {
  const container = document.getElementById('tab-game');
  const chipsHtml = DREAM_MATCHUPS.map((m) => `
    <button class="chip ${state.awayTeamId === m.away && state.homeTeamId === m.home ? 'active' : ''}" data-away="${m.away}" data-home="${m.home}">
      ${esc(m.label)}
    </button>
  `).join('');

  container.innerHTML = `
    <div class="featured-bar">
      <span class="featured-label">⚡ Iconic Matchups:</span>
      ${chipsHtml}
      <button class="chip" id="randomMatchupChip">🎲 Random History Matchup</button>
    </div>

    <div class="matchup-setup-grid">
      ${renderTeamPickerCard('away')}

      <div class="card matchup-center-controls">
        <div class="vs-emblem">VS</div>
        <button class="btn btn-primary" id="instantSimBtn" style="padding:12px 16px;font-size:0.93rem;">
          ⚡ Instant Full-Game Sim
        </button>
        <button class="btn btn-crimson" id="watchLiveSimBtn" style="padding:11px 16px;font-size:0.9rem;">
          📺 Watch Live Play-by-Play
        </button>
        <div style="display:flex;gap:8px;justify-content:center;">
          <button class="btn btn-sm" id="swapTeamsBtn">⇄ Swap Home/Away</button>
          <button class="btn btn-sm" id="sendToLabBtn">📊 Run 100x in Lab</button>
        </div>
        <label class="toggle-row">
          <input type="checkbox" id="neutralSiteToggle" ${state.neutralSite ? 'checked' : ''} />
          <span>Neutral Court (No Home Boost)</span>
        </label>
      </div>

      ${renderTeamPickerCard('home')}
    </div>

    <div id="gameOutcomeMount">
      ${renderGameOutcomeSection()}
    </div>
  `;

  bindGameTabEvents();
}

function startLiveLoop() {
  stopLiveTimer();
  state.liveTimer = setInterval(() => {
    if (state.livePaused || !state.liveSession) return;
    const done = state.liveSession.stepPossession();
    state.gameSnapshot = state.liveSession.getSnapshot();
    if (done) {
      stopLiveTimer();
      if (state.activeTournamentHook && state.tournament) {
        applyGameResultToMatch(state.tournament, state.activeTournamentHook.matchId, state.gameSnapshot);
      }
    }
    const mount = document.getElementById('gameOutcomeMount');
    if (mount) {
      mount.innerHTML = renderGameOutcomeSection();
      bindLiveControls();
    }
  }, state.liveSpeedMs);
}

function bindLiveControls() {
  document.getElementById('livePauseResumeBtn')?.addEventListener('click', () => {
    state.livePaused = !state.livePaused;
    document.getElementById('gameOutcomeMount').innerHTML = renderGameOutcomeSection();
    bindLiveControls();
  });

  document.getElementById('liveStepBtn')?.addEventListener('click', () => {
    if (!state.liveSession) return;
    state.livePaused = true;
    const done = state.liveSession.stepPossession();
    state.gameSnapshot = state.liveSession.getSnapshot();
    if (done && state.activeTournamentHook && state.tournament) {
      stopLiveTimer();
      applyGameResultToMatch(state.tournament, state.activeTournamentHook.matchId, state.gameSnapshot);
    }
    document.getElementById('gameOutcomeMount').innerHTML = renderGameOutcomeSection();
    bindLiveControls();
  });

  document.getElementById('liveSimQuarterBtn')?.addEventListener('click', () => {
    if (!state.liveSession) return;
    state.gameSnapshot = state.liveSession.runToQuarterEnd();
    if (state.gameSnapshot.finished) {
      stopLiveTimer();
      if (state.activeTournamentHook && state.tournament) {
        applyGameResultToMatch(state.tournament, state.activeTournamentHook.matchId, state.gameSnapshot);
      }
    }
    document.getElementById('gameOutcomeMount').innerHTML = renderGameOutcomeSection();
    bindLiveControls();
  });

  document.getElementById('liveSimEndBtn')?.addEventListener('click', () => {
    if (!state.liveSession) return;
    stopLiveTimer();
    state.gameSnapshot = state.liveSession.runToEnd();
    if (state.activeTournamentHook && state.tournament) {
      applyGameResultToMatch(state.tournament, state.activeTournamentHook.matchId, state.gameSnapshot);
    }
    document.getElementById('gameOutcomeMount').innerHTML = renderGameOutcomeSection();
    bindLiveControls();
  });

  document.querySelectorAll('[data-speed]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.liveSpeedMs = Number(btn.dataset.speed);
      startLiveLoop();
      document.getElementById('gameOutcomeMount').innerHTML = renderGameOutcomeSection();
      bindLiveControls();
    });
  });

  document.querySelectorAll('#pbpFilterGroup [data-pbp]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.pbpFilter = btn.dataset.pbp;
      document.getElementById('gameOutcomeMount').innerHTML = renderGameOutcomeSection();
      bindLiveControls();
    });
  });

  document.getElementById('returnToBracketBtn')?.addEventListener('click', () => {
    state.activeTournamentHook = null;
    switchTab('tournament');
  });
}

function bindGameTabEvents() {
  document.querySelectorAll('.featured-bar .chip[data-away]').forEach((chip) => {
    chip.addEventListener('click', () => {
      stopLiveTimer();
      state.activeTournamentHook = null;
      const aTeam = getTeam(chip.dataset.away);
      const hTeam = getTeam(chip.dataset.home);
      state.awayFranchise = getFranchiseCodeForTeam(aTeam);
      state.homeFranchise = getFranchiseCodeForTeam(hTeam);
      state.awayFilterMode = 'all';
      state.homeFilterMode = 'all';
      state.awayTeamId = aTeam.id;
      state.homeTeamId = hTeam.id;
      renderGameTab();
    });
  });

  document.getElementById('randomMatchupChip')?.addEventListener('click', () => {
    stopLiveTimer();
    state.activeTournamentHook = null;
    const a = state.teams[Math.floor(Math.random() * state.teams.length)];
    let b = state.teams[Math.floor(Math.random() * state.teams.length)];
    if (b.id === a.id) b = state.teams[(state.teams.indexOf(a) + 17) % state.teams.length];
    state.awayFranchise = getFranchiseCodeForTeam(a);
    state.homeFranchise = getFranchiseCodeForTeam(b);
    state.awayFilterMode = 'all';
    state.homeFilterMode = 'all';
    state.awayTeamId = a.id;
    state.homeTeamId = b.id;
    renderGameTab();
  });

  document.querySelectorAll('[data-side-mode]').forEach((grp) => {
    const side = grp.dataset.sideMode;
    grp.querySelectorAll('[data-fmode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (side === 'away') state.awayFilterMode = btn.dataset.fmode;
        else state.homeFilterMode = btn.dataset.fmode;
        renderGameTab();
      });
    });
  });

  document.querySelectorAll('.toggle-year-order-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.yearSortOrder = state.yearSortOrder === 'asc' ? 'desc' : 'asc';
      renderGameTab();
    });
  });

  document.getElementById('awayFranchiseSelect')?.addEventListener('change', (e) => {
    state.awayFranchise = e.target.value;
    state.awayFilterMode = 'all';
    renderGameTab();
  });
  document.getElementById('homeFranchiseSelect')?.addEventListener('change', (e) => {
    state.homeFranchise = e.target.value;
    state.homeFilterMode = 'all';
    renderGameTab();
  });

  document.getElementById('awayTeamSelect')?.addEventListener('change', (e) => {
    state.awayTeamId = e.target.value;
    renderGameTab();
  });
  document.getElementById('homeTeamSelect')?.addEventListener('change', (e) => {
    state.homeTeamId = e.target.value;
    renderGameTab();
  });

  document.getElementById('swapTeamsBtn')?.addEventListener('click', () => {
    [state.awayTeamId, state.homeTeamId] = [state.homeTeamId, state.awayTeamId];
    [state.awayFranchise, state.homeFranchise] = [state.homeFranchise, state.awayFranchise];
    [state.awayFilterMode, state.homeFilterMode] = [state.homeFilterMode, state.awayFilterMode];
    renderGameTab();
  });

  document.getElementById('neutralSiteToggle')?.addEventListener('change', (e) => {
    state.neutralSite = e.target.checked;
  });

  document.getElementById('sendToLabBtn')?.addEventListener('click', () => {
    state.labAwayFranchise = state.awayFranchise;
    state.labHomeFranchise = state.homeFranchise;
    state.labAwayId = state.awayTeamId;
    state.labHomeId = state.homeTeamId;
    state.labResult = simulateMatchupLab(getTeam(state.labAwayId), getTeam(state.labHomeId), state.labGames, state.labNeutral);
    switchTab('lab');
  });

  document.getElementById('instantSimBtn')?.addEventListener('click', () => {
    stopLiveTimer();
    state.activeTournamentHook = null;
    state.liveSession = null;
    state.gameSnapshot = simulateFullGame(getTeam(state.awayTeamId), getTeam(state.homeTeamId), {
      neutralSite: state.neutralSite
    });
    document.getElementById('gameOutcomeMount').innerHTML = renderGameOutcomeSection();
    bindLiveControls();
  });

  document.getElementById('watchLiveSimBtn')?.addEventListener('click', () => {
    stopLiveTimer();
    state.activeTournamentHook = null;
    state.livePaused = false;
    state.liveSession = createGameSession(getTeam(state.awayTeamId), getTeam(state.homeTeamId), {
      neutralSite: state.neutralSite
    });
    state.gameSnapshot = state.liveSession.getSnapshot();
    document.getElementById('gameOutcomeMount').innerHTML = renderGameOutcomeSection();
    bindLiveControls();
    startLiveLoop();
  });

  bindLiveControls();
}

/* ============================================================================
   TAB 2: INTERACTIVE TOURNAMENT BRACKET MODE (ORGANIZED TEAM -> YEAR PICKER)
   ============================================================================ */
function ensureDefaultTournament() {
  if (state.tournament) return;
  const presets = getTournamentPresets(state.teams);
  const p = presets.find((x) => x.id === state.selectedPresetId) || presets[0];
  state.tournamentBestOf = p.defaultBestOf;
  state.tournament = createTournament({
    name: p.name,
    teams: p.teams,
    bracketSize: p.bracketSize,
    bestOf: p.defaultBestOf
  });
}

function renderTournamentLeaders(tourn) {
  const players = Object.values(tourn.playerStats).filter((p) => p.gp > 0);
  if (players.length === 0) return '';

  const ranked = players
    .map((p) => ({
      ...p,
      ppg: p.pts / p.gp,
      rpg: p.reb / p.gp,
      apg: p.ast / p.gp,
      spg: p.stl / p.gp,
      bpg: p.blk / p.gp,
      fgPct: p.fga > 0 ? ((p.fgm / p.fga) * 100).toFixed(1) : '0.0'
    }))
    .sort((a, b) => b.ppg - a.ppg)
    .slice(0, 12);

  const rows = ranked.map((p, idx) => `
    <tr>
      <td>#${idx + 1} <strong>${esc(p.name)}</strong> <span style="color:var(--text-2);font-size:0.72rem;">(${esc(p.teamShort)})</span></td>
      <td>${renderOvrBadge(p.ovr)}</td>
      <td>${p.gp}</td>
      <td style="font-weight:800;color:var(--accent);">${p.ppg.toFixed(1)}</td>
      <td>${p.rpg.toFixed(1)}</td>
      <td>${p.apg.toFixed(1)}</td>
      <td>${p.spg.toFixed(1)}</td>
      <td>${p.bpg.toFixed(1)}</td>
      <td>${p.pts}</td>
      <td>${p.fgPct}%</td>
    </tr>
  `).join('');

  return `
    <div class="card" style="margin-top:18px;">
      <div class="section-title">
        <span>🏅 Tournament Statistical Leaders (PPG)</span>
        <span style="font-size:0.78rem;color:var(--text-2);">Click any played series card above to inspect individual Game Box Scores</span>
      </div>
      <div class="table-scroll">
        <table class="box-table">
          <thead>
            <tr>
              <th>Player</th><th>OVR</th><th>GP</th><th>PPG</th><th>RPG</th><th>APG</th><th>SPG</th><th>BPG</th><th>TOT PTS</th><th>FG%</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    </div>
  `;
}

function renderTournamentTab() {
  ensureDefaultTournament();
  const container = document.getElementById('tab-tournament');
  const presets = getTournamentPresets(state.teams);
  const tourn = state.tournament;

  const presetCards = presets.map((pr) => `
    <div class="preset-card ${!state.customMode && state.selectedPresetId === pr.id ? 'selected' : ''}" data-preset="${pr.id}">
      <div>
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:5px;">
          <span class="era-pill alltime">${pr.teams.length} Teams</span>
          <span style="font-size:0.72rem;color:var(--text-2);">Best of ${pr.defaultBestOf}</span>
        </div>
        <h4>${esc(pr.name)}</h4>
        <p style="margin-top:4px;">${esc(pr.desc)}</p>
      </div>
    </div>
  `).join('');

  const replayYearOpts = SEASON_YEARS.map((y) =>
    `<option value="${y.year}" ${state.replaySeasonYear === y.year ? 'selected' : ''}>${y.label} NBA Season</option>`
  ).join('');

  const customBuilderHtml = state.customMode ? (() => {
    const ordered = getRostersForFranchiseOrdered(state.teams, state.customFranchise, {
      sortOrder: state.yearSortOrder,
      filterMode: state.customFilterMode
    });
    let list = [];
    if (ordered.alltimeTeam && state.customFilterMode !== 'champ') list.push(ordered.alltimeTeam);
    for (const s of ordered.seasons) {
      if (!list.some((x) => x.id === s.id)) list.push(s);
    }
    if (state.customSearch.trim()) {
      const q = state.customSearch.trim().toLowerCase();
      list = list.filter((t) =>
        t.fullName.toLowerCase().includes(q) ||
        (t.seasonLabel && t.seasonLabel.includes(q)) ||
        t.players.some((p) => p.name.toLowerCase().includes(q))
      );
    }

    const items = list.map((t) => {
      const checked = state.customSelectedIds.has(t.id);
      const label = t.eraType === 'alltime'
        ? `★ All-Time ${t.name}`
        : t.eraType === 'current'
          ? `2026-27 ${t.name} (Current)`
          : t.eraType === 'allstar'
            ? t.fullName
            : `${t.seasonLabel} ${t.name}${t.isChampion ? ' 🏆' : ''}${t.isClassic ? ' ★' : ''}`;
      return `
        <div class="team-check-item ${checked ? 'checked' : ''}" data-toggle-team="${t.id}">
          <span class="color-dot" style="background:${t.color};"></span>
          <span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${esc(t.fullName)}">${esc(label)}</span>
          <span style="font-size:0.7rem;color:var(--text-2);">${t.overall}</span>
        </div>
      `;
    }).join('');

    const selectedPills = [...state.customSelectedIds].map((id) => {
      const t = getTeam(id);
      return `<span class="chip active" data-toggle-team="${t.id}" title="Click to remove">${esc(t.displayName)} ✕</span>`;
    }).join('');

    return `
      <div class="card" style="margin-bottom:18px;border-color:#f59e0b;">
        <div class="section-title">
          <span>🛠 Custom Tournament Builder (${state.customSelectedIds.size} / ${state.customSize} Teams Selected)</span>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button class="btn btn-sm" id="customAutoFillClassicsBtn">✨ Fill w/ Top 2K Classics</button>
            <button class="btn btn-sm" id="customAutoFillCurrentBtn">🏀 Fill w/ Current '27</button>
            <button class="btn btn-sm" id="customClearBtn">Clear</button>
          </div>
        </div>

        <div style="display:flex;gap:12px;flex-wrap:wrap;align-items:center;margin-bottom:10px;">
          <label style="font-size:0.8rem;">Bracket Size:
            <select id="customSizeSelect" class="team-select" style="width:auto;display:inline-block;margin:0 0 0 6px;padding:6px 10px;">
              ${[4, 8, 16, 32, 64].map((sz) => `<option value="${sz}" ${state.customSize === sz ? 'selected' : ''}>${sz} Teams</option>`).join('')}
            </select>
          </label>
          <label style="font-size:0.8rem;">Series Format:
            <select id="customBestOfSelect" class="team-select" style="width:auto;display:inline-block;margin:0 0 0 6px;padding:6px 10px;">
              <option value="1" ${state.customBestOf === 1 ? 'selected' : ''}>Single Elimination (Best of 1)</option>
              <option value="3" ${state.customBestOf === 3 ? 'selected' : ''}>Best of 3</option>
              <option value="5" ${state.customBestOf === 5 ? 'selected' : ''}>Best of 5</option>
              <option value="7" ${state.customBestOf === 7 ? 'selected' : ''}>NBA Playoffs (Best of 7)</option>
            </select>
          </label>
          <label style="font-size:0.8rem;display:flex;align-items:center;gap:6px;">
            <input type="checkbox" id="customReseedCheck" ${state.customReseed ? 'checked' : ''} />
            <span>Seed by 2K27 OVR</span>
          </label>
        </div>

        <div style="display:grid;grid-template-columns:1.2fr auto auto 1fr;gap:8px;align-items:center;margin-bottom:8px;">
          <select id="customFranchiseSelect" class="subfilter-select" style="padding:8px 10px;">
            ${renderFranchiseSelectOptions(state.customFranchise)}
          </select>
          <div class="filter-pills" id="customModePills">
            <button class="filter-pill ${state.customFilterMode === 'all' ? 'active' : ''}" data-cmode="all">All Years</button>
            <button class="filter-pill ${state.customFilterMode === 'classic' ? 'active' : ''}" data-cmode="classic">2K Classics</button>
            <button class="filter-pill ${state.customFilterMode === 'champ' ? 'active' : ''}" data-cmode="champ">🏆 Champs</button>
          </div>
          <button class="filter-pill" id="customFlipOrderBtn">⇅ ${state.yearSortOrder === 'asc' ? '1947 → 2027' : '2027 → 1947'}</button>
          <input type="search" id="customSearchInput" class="subfilter-select" placeholder="Filter year or player..." value="${esc(state.customSearch)}" />
        </div>

        <div class="custom-team-picker-grid">${items}</div>

        ${selectedPills ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px;">${selectedPills}</div>` : ''}

        <button class="btn btn-primary" id="launchCustomTournBtn" ${state.customSelectedIds.size < 3 ? 'disabled' : ''}>
          🏆 Create &amp; Launch Custom Bracket (${state.customSelectedIds.size} Teams)
        </button>
      </div>
    `;
  })() : '';

  const championHtml = tourn.champion ? `
    <div class="champion-banner">
      <div style="display:flex;align-items:center;gap:16px;">
        <div class="team-crest" style="background:${tourn.champion.team.color};width:70px;height:70px;font-size:1.5rem;">🏆</div>
        <div>
          <div style="font-size:0.78rem;font-weight:800;color:var(--accent);letter-spacing:0.08em;text-transform:uppercase;">
            NBA 2K27 Tournament Champions (Seed #${tourn.champion.seed})
          </div>
          <h2 style="font-family:var(--font-display);font-size:1.9rem;">${esc(tourn.champion.team.fullName)}</h2>
          <div style="font-size:0.84rem;color:var(--text-1);">
            Team OVR ${tourn.champion.team.overall} • ${esc(tourn.name)} (Best of ${tourn.bestOf})
          </div>
        </div>
      </div>
      ${tourn.mvp ? `
        <div style="background:rgba(255,255,255,0.85);padding:12px 18px;border-radius:12px;border:1px solid #f59e0b;">
          <div style="font-size:0.7rem;font-weight:800;color:var(--accent);text-transform:uppercase;">Finals / Tournament MVP</div>
          <div style="font-family:var(--font-display);font-size:1.25rem;font-weight:700;">${esc(tourn.mvp.name)} (${tourn.mvp.ovr} OVR)</div>
          <div style="font-size:0.8rem;color:var(--text-1);">${tourn.mvp.ppg} PPG • ${tourn.mvp.rpg} RPG • ${tourn.mvp.apg} APG (${tourn.mvp.gp} GP)</div>
        </div>
      ` : ''}
    </div>
  ` : '';

  const roundsHtml = tourn.rounds.map((round) => {
    const matchesHtml = round.matches.map((m) => {
      const renderSlot = (entry, wins, isWinner, isLoser) => {
        if (!entry) {
          return `<div class="match-slot"><span style="color:var(--text-2);font-style:italic;">TBD / Bye</span><span>—</span></div>`;
        }
        return `
          <div class="match-slot ${isWinner ? 'winner' : ''} ${isLoser ? 'loser' : ''}">
            <div class="slot-left">
              <span class="seed-num">#${entry.seed}</span>
              <span class="color-dot" style="background:${entry.team.color};"></span>
              <span class="slot-name" title="${esc(entry.team.fullName)} (${entry.team.overall} OVR)">${esc(entry.team.displayName)}</span>
            </div>
            <span class="slot-wins">${m.isBye ? 'BYE' : (m.bestOf === 1 && m.games[0] ? (m.games[0].awayTeam.id === entry.team.id ? m.games[0].awayScore : m.games[0].homeScore) : wins)}</span>
          </div>
        `;
      };

      const topWon = m.completed && m.winner === m.top;
      const botWon = m.completed && m.winner === m.bottom;
      const canPlay = !m.completed && m.top && m.bottom;

      return `
        <div class="match-card">
          ${renderSlot(m.top, m.topWins, topWon, botWon)}
          ${renderSlot(m.bottom, m.bottomWins, botWon, topWon)}
          <div class="match-actions">
            ${canPlay ? `
              <button class="btn btn-primary btn-sm" data-sim-game="${m.id}">Sim G${m.games.length + 1}</button>
              ${m.bestOf > 1 ? `<button class="btn btn-sm" data-sim-series="${m.id}">Sim Series</button>` : ''}
              <button class="btn btn-crimson btn-sm" data-watch-match="${m.id}" title="Watch next game live!">📺 Live</button>
            ` : ''}
            ${m.games.length > 0 ? `
              <button class="btn btn-sm" data-inspect-match="${m.id}" style="margin-left:auto;">📋 Box (${m.games.length}G)</button>
            ` : (m.isBye ? `<span style="font-size:0.68rem;color:var(--text-2);">Round 1 Seed Bye</span>` : `<span style="font-size:0.68rem;color:var(--text-2);">Awaiting Matchup</span>`)}
          </div>
        </div>
      `;
    }).join('');

    return `
      <div class="bracket-round-col">
        <div class="bracket-round-header">${esc(round.name)}</div>
        <div class="bracket-round-matches">${matchesHtml}</div>
      </div>
    `;
  }).join('');

  container.innerHTML = `
    <div class="preset-grid">
      ${presetCards}
      <div class="preset-card ${state.customMode ? 'selected' : ''}" id="openCustomBuilderCard">
        <div>
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:5px;">
            <span class="era-pill allstar">Custom Builder</span>
            <span style="font-size:0.72rem;color:var(--text-2);">4 to 64 Teams</span>
          </div>
          <h4>🛠 Build Your Own Custom Bracket</h4>
          <p style="margin-top:4px;">Select any Franchise and pick rosters by Year in order (1946–47 to 2026–27)!</p>
        </div>
      </div>
    </div>

    <div class="card" style="margin-bottom:18px;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px;">
      <div>
        <div style="font-family:var(--font-display);font-weight:700;font-size:0.98rem;">🕰 Replay Any Single NBA Season Playoffs (1946–47 through 2026–27)</div>
        <div style="font-size:0.78rem;color:var(--text-2);">Pick any season in NBA history to generate a real seeded Playoff Bracket with that exact year's teams &amp; rosters!</div>
      </div>
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
        <select id="replaySeasonYearSelect" class="subfilter-select" style="width:auto;padding:8px 12px;">${replayYearOpts}</select>
        <select id="replayBestOfSelect" class="subfilter-select" style="width:auto;padding:8px 12px;">
          <option value="7" ${state.replayBestOf === 7 ? 'selected' : ''}>Best of 7</option>
          <option value="5" ${state.replayBestOf === 5 ? 'selected' : ''}>Best of 5</option>
          <option value="3" ${state.replayBestOf === 3 ? 'selected' : ''}>Best of 3</option>
          <option value="1" ${state.replayBestOf === 1 ? 'selected' : ''}>Best of 1</option>
        </select>
        <button class="btn btn-primary btn-sm" id="launchSeasonReplayBtn" style="padding:8px 14px;">🏀 Launch Season Playoffs</button>
      </div>
    </div>

    ${customBuilderHtml}

    <div class="card" style="margin-bottom:18px;">
      <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px;">
        <div>
          <h2 style="font-family:var(--font-display);font-size:1.35rem;">${esc(tourn.name)}</h2>
          <div style="font-size:0.8rem;color:var(--text-2);">
            ${tourn.teamCount} Teams • Best of ${tourn.bestOf} Series
          </div>
        </div>

        <div style="display:flex;align-items:center;gap:9px;flex-wrap:wrap;">
          <label style="font-size:0.78rem;color:var(--text-1);">Series Length:
            <select id="activeTournBestOf" class="team-select" style="width:auto;display:inline-block;margin:0 0 0 5px;padding:6px 10px;font-size:0.8rem;">
              <option value="1" ${tourn.bestOf === 1 ? 'selected' : ''}>Best of 1</option>
              <option value="3" ${tourn.bestOf === 3 ? 'selected' : ''}>Best of 3</option>
              <option value="5" ${tourn.bestOf === 5 ? 'selected' : ''}>Best of 5</option>
              <option value="7" ${tourn.bestOf === 7 ? 'selected' : ''}>Best of 7</option>
            </select>
          </label>
          <button class="btn" id="simRoundBtn" ${tourn.champion ? 'disabled' : ''}>⏩ Sim Current Round</button>
          <button class="btn btn-primary" id="simAllTournBtn" ${tourn.champion ? 'disabled' : ''}>⚡ Sim Entire Tournament</button>
          <button class="btn" id="resetTournBtn">↺ Reset Bracket</button>
        </div>
      </div>
    </div>

    ${championHtml}

    <div class="card">
      <div class="bracket-viewport">
        <div class="bracket-columns">${roundsHtml}</div>
      </div>
    </div>

    ${renderTournamentLeaders(tourn)}
  `;

  bindTournamentEvents();
}

function openSeriesInspectorModal(matchId) {
  let match = null;
  for (const r of state.tournament.rounds) {
    const f = r.matches.find((m) => m.id === matchId);
    if (f) { match = f; break; }
  }
  if (!match || match.games.length === 0) return;

  let selectedGameIdx = match.games.length - 1;

  function renderModalInner() {
    const g = match.games[selectedGameIdx];
    const gameTabs = match.games.map((gm, idx) => `
      <button class="btn btn-sm ${idx === selectedGameIdx ? 'btn-primary' : ''}" data-gidx="${idx}">
        Game ${gm.gameNumber}: ${esc(gm.awayTeam.shortName)} ${gm.awayScore} - ${gm.homeScore} ${esc(gm.homeTeam.shortName)}
      </button>
    `).join('');

    const modalEl = document.getElementById('modalContent');
    modalEl.innerHTML = `
      <h2 style="font-family:var(--font-display);font-size:1.4rem;margin-bottom:6px;">
        #${match.top.seed} ${esc(match.top.team.fullName)} (${match.topWins}) vs #${match.bottom.seed} ${esc(match.bottom.team.fullName)} (${match.bottomWins})
      </h2>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin:12px 0 18px;">
        ${gameTabs}
      </div>
      ${g.fullResult.potg ? `
        <div style="margin-bottom:14px;padding:10px 14px;border-radius:10px;background:#fffbeb;border:1px solid #f59e0b;font-size:0.85rem;">
          ⭐ <strong>Game ${g.gameNumber} MVP:</strong> ${esc(g.fullResult.potg.name)} (${esc(g.fullResult.potg.teamShort)}) —
          <strong>${g.fullResult.potg.pts} PTS, ${g.fullResult.potg.reb} REB, ${g.fullResult.potg.ast} AST, ${g.fullResult.potg.stl} STL, ${g.fullResult.potg.blk} BLK</strong>
        </div>
      ` : ''}
      <div class="box-grid">
        ${renderBoxScoreCard(g.fullResult.away)}
        ${renderBoxScoreCard(g.fullResult.home)}
      </div>
    `;

    modalEl.querySelectorAll('[data-gidx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedGameIdx = Number(btn.dataset.gidx);
        renderModalInner();
      });
    });
  }

  document.getElementById('modalOverlay').classList.remove('hidden');
  renderModalInner();
}

function bindTournamentEvents() {
  const presets = getTournamentPresets(state.teams);

  document.querySelectorAll('.preset-card[data-preset]').forEach((card) => {
    card.addEventListener('click', () => {
      state.customMode = false;
      state.selectedPresetId = card.dataset.preset;
      const p = presets.find((x) => x.id === state.selectedPresetId);
      state.tournamentBestOf = p.defaultBestOf;
      state.tournament = createTournament({
        name: p.name,
        teams: p.teams,
        bracketSize: p.bracketSize,
        bestOf: p.defaultBestOf
      });
      renderTournamentTab();
    });
  });

  document.getElementById('replaySeasonYearSelect')?.addEventListener('change', (e) => {
    state.replaySeasonYear = Number(e.target.value);
  });
  document.getElementById('replayBestOfSelect')?.addEventListener('change', (e) => {
    state.replayBestOf = Number(e.target.value);
  });
  document.getElementById('launchSeasonReplayBtn')?.addEventListener('click', () => {
    state.customMode = false;
    state.selectedPresetId = '';
    state.tournament = createHistoricalSeasonPlayoffs(state.teams, state.replaySeasonYear, state.replayBestOf);
    renderTournamentTab();
  });

  document.getElementById('openCustomBuilderCard')?.addEventListener('click', () => {
    state.customMode = !state.customMode;
    renderTournamentTab();
  });

  document.getElementById('customSizeSelect')?.addEventListener('change', (e) => {
    state.customSize = Number(e.target.value);
    if (state.customSelectedIds.size > state.customSize) {
      state.customSelectedIds = new Set([...state.customSelectedIds].slice(0, state.customSize));
    }
    renderTournamentTab();
  });
  document.getElementById('customBestOfSelect')?.addEventListener('change', (e) => {
    state.customBestOf = Number(e.target.value);
  });
  document.getElementById('customReseedCheck')?.addEventListener('change', (e) => {
    state.customReseed = e.target.checked;
  });
  document.getElementById('customFranchiseSelect')?.addEventListener('change', (e) => {
    state.customFranchise = e.target.value;
    renderTournamentTab();
  });
  document.querySelectorAll('#customModePills [data-cmode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.customFilterMode = btn.dataset.cmode;
      renderTournamentTab();
    });
  });
  document.getElementById('customFlipOrderBtn')?.addEventListener('click', () => {
    state.yearSortOrder = state.yearSortOrder === 'asc' ? 'desc' : 'asc';
    renderTournamentTab();
  });
  document.getElementById('customSearchInput')?.addEventListener('input', (e) => {
    state.customSearch = e.target.value;
    const pos = e.target.selectionStart;
    renderTournamentTab();
    const el = document.getElementById('customSearchInput');
    if (el) { el.focus(); el.setSelectionRange(pos, pos); }
  });

  document.querySelectorAll('[data-toggle-team]').forEach((el) => {
    el.addEventListener('click', () => {
      const id = el.dataset.toggleTeam;
      if (state.customSelectedIds.has(id)) {
        state.customSelectedIds.delete(id);
      } else if (state.customSelectedIds.size < state.customSize) {
        state.customSelectedIds.add(id);
      }
      renderTournamentTab();
    });
  });
  document.getElementById('customAutoFillClassicsBtn')?.addEventListener('click', () => {
    const pool = state.teams.filter((t) => t.isClassic).sort((a, b) => b.overall - a.overall);
    for (const t of pool) {
      if (state.customSelectedIds.size >= state.customSize) break;
      state.customSelectedIds.add(t.id);
    }
    renderTournamentTab();
  });
  document.getElementById('customAutoFillCurrentBtn')?.addEventListener('click', () => {
    const pool = state.teams.filter((t) => t.eraType === 'current').sort((a, b) => b.overall - a.overall);
    for (const t of pool) {
      if (state.customSelectedIds.size >= state.customSize) break;
      state.customSelectedIds.add(t.id);
    }
    renderTournamentTab();
  });
  document.getElementById('customClearBtn')?.addEventListener('click', () => {
    state.customSelectedIds.clear();
    renderTournamentTab();
  });
  document.getElementById('launchCustomTournBtn')?.addEventListener('click', () => {
    const picked = [...state.customSelectedIds].map((id) => getTeam(id));
    state.tournament = createTournament({
      name: `Custom ${picked.length}-Team NBA 2K27 Showdown`,
      teams: picked,
      bracketSize: state.customSize,
      bestOf: state.customBestOf,
      reseed: state.customReseed
    });
    state.customMode = false;
    renderTournamentTab();
  });

  document.getElementById('activeTournBestOf')?.addEventListener('change', (e) => {
    const newBestOf = Number(e.target.value);
    const currentTeams = state.tournament.rounds[0].matches
      .flatMap((m) => [m.top?.team, m.bottom?.team])
      .filter(Boolean);
    state.tournament = createTournament({
      name: state.tournament.name,
      teams: currentTeams,
      bracketSize: state.tournament.bracketSize,
      bestOf: newBestOf,
      reseed: false
    });
    renderTournamentTab();
  });

  document.getElementById('simRoundBtn')?.addEventListener('click', () => {
    simulateCurrentRound(state.tournament);
    renderTournamentTab();
  });
  document.getElementById('simAllTournBtn')?.addEventListener('click', () => {
    simulateEntireTournament(state.tournament);
    renderTournamentTab();
  });
  document.getElementById('resetTournBtn')?.addEventListener('click', () => {
    const currentTeams = state.tournament.rounds[0].matches
      .flatMap((m) => [m.top?.team, m.bottom?.team])
      .filter(Boolean);
    state.tournament = createTournament({
      name: state.tournament.name,
      teams: currentTeams,
      bracketSize: state.tournament.bracketSize,
      bestOf: state.tournament.bestOf,
      reseed: false
    });
    renderTournamentTab();
  });

  document.querySelectorAll('[data-sim-game]').forEach((btn) => {
    btn.addEventListener('click', () => {
      simulateNextMatchGame(state.tournament, btn.dataset.simGame);
      renderTournamentTab();
    });
  });
  document.querySelectorAll('[data-sim-series]').forEach((btn) => {
    btn.addEventListener('click', () => {
      simulateEntireSeries(state.tournament, btn.dataset.simSeries);
      renderTournamentTab();
    });
  });
  document.querySelectorAll('[data-inspect-match]').forEach((btn) => {
    btn.addEventListener('click', () => {
      openSeriesInspectorModal(btn.dataset.inspectMatch);
    });
  });
  document.querySelectorAll('[data-watch-match]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const matchId = btn.dataset.watchMatch;
      let match = null;
      for (const r of state.tournament.rounds) {
        const f = r.matches.find((m) => m.id === matchId);
        if (f) { match = f; break; }
      }
      if (!match || !match.top || !match.bottom) return;
      const { awayEntry, homeEntry } = getNextSeriesGameTeams(match);

      stopLiveTimer();
      state.awayFranchise = getFranchiseCodeForTeam(awayEntry.team);
      state.homeFranchise = getFranchiseCodeForTeam(homeEntry.team);
      state.awayFilterMode = 'all';
      state.homeFilterMode = 'all';
      state.awayTeamId = awayEntry.team.id;
      state.homeTeamId = homeEntry.team.id;
      state.neutralSite = match.bestOf === 1;
      state.activeTournamentHook = { matchId };
      state.livePaused = false;
      state.liveSession = createGameSession(awayEntry.team, homeEntry.team, {
        neutralSite: state.neutralSite
      });
      state.gameSnapshot = state.liveSession.getSnapshot();
      switchTab('game');
      startLiveLoop();
    });
  });
}

/* ============================================================================
   TAB 3: WHO WOULD WIN? (TEAM -> ORDERED YEAR PICKER)
   ============================================================================ */
function renderLabTab() {
  const container = document.getElementById('tab-lab');

  const awayBuilt = buildOrderedYearSelectHtml(state.labAwayFranchise, state.labAwayId, 'all');
  state.labAwayId = awayBuilt.validId;
  const homeBuilt = buildOrderedYearSelectHtml(state.labHomeFranchise, state.labHomeId, 'all');
  state.labHomeId = homeBuilt.validId;

  const awayTeam = getTeam(state.labAwayId);
  const homeTeam = getTeam(state.labHomeId);

  if (!state.labResult) {
    state.labResult = simulateMatchupLab(awayTeam, homeTeam, state.labGames, state.labNeutral);
  }
  const res = state.labResult;

  const renderAvgTable = (team, avgs) => `
    <div class="card">
      <div class="section-title">
        <span>${esc(team.fullName)} — Per-Game Averages (${res.numGames} Sims)</span>
        ${renderOvrBadge(team.overall)}
      </div>
      <div class="table-scroll">
        <table class="box-table">
          <thead>
            <tr><th>Player</th><th>POS</th><th>OVR</th><th>PPG</th><th>RPG</th><th>APG</th><th>SPG</th><th>BPG</th><th>FG%</th><th>3P%</th></tr>
          </thead>
          <tbody>
            ${avgs.map((p) => `
              <tr>
                <td><strong>${esc(p.name)}</strong></td>
                <td>${p.pos}</td>
                <td>${renderOvrBadge(p.ovr)}</td>
                <td style="font-weight:800;color:var(--text-0);">${p.ppg}</td>
                <td>${p.rpg}</td>
                <td>${p.apg}</td>
                <td>${p.spg}</td>
                <td>${p.bpg}</td>
                <td>${p.fgPct}%</td>
                <td>${p.tpPct}%</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  const favoredTeam = res.awayWins >= res.homeWins ? awayTeam : homeTeam;
  const favoredPct = res.awayWins >= res.homeWins ? res.awayWinPct : res.homeWinPct;

  container.innerHTML = `
    <div class="card" style="margin-bottom:18px;">
      <div class="section-title">
        <span>📊 Who Would Win? — Select Team &amp; Year in Order</span>
        <button class="filter-pill" id="labFlipYearOrderBtn">⇅ Year Order: ${state.yearSortOrder === 'asc' ? '1947 → 2027' : '2027 → 1947'}</button>
      </div>
      <div style="display:grid;grid-template-columns:1fr auto 1fr auto;gap:12px;align-items:end;flex-wrap:wrap;">
        <div>
          <div style="font-size:0.72rem;font-weight:700;color:var(--text-2);margin-bottom:4px;">TEAM A — 1. FRANCHISE &amp; 2. YEAR</div>
          <select id="labAwayFranchiseSelect" class="subfilter-select" style="margin-bottom:6px;padding:8px 10px;">
            ${renderFranchiseSelectOptions(state.labAwayFranchise)}
          </select>
          <select id="labAwaySelect" class="team-select" style="margin-bottom:0;">${awayBuilt.html}</select>
        </div>

        <div style="padding-bottom:10px;font-family:var(--font-display);font-weight:700;color:var(--accent-red);">VS</div>

        <div>
          <div style="font-size:0.72rem;font-weight:700;color:var(--text-2);margin-bottom:4px;">TEAM B — 1. FRANCHISE &amp; 2. YEAR</div>
          <select id="labHomeFranchiseSelect" class="subfilter-select" style="margin-bottom:6px;padding:8px 10px;">
            ${renderFranchiseSelectOptions(state.labHomeFranchise)}
          </select>
          <select id="labHomeSelect" class="team-select" style="margin-bottom:0;">${homeBuilt.html}</select>
        </div>

        <div style="display:flex;gap:8px;align-items:center;">
          <select id="labCountSelect" class="team-select" style="width:auto;margin-bottom:0;">
            <option value="25" ${state.labGames === 25 ? 'selected' : ''}>25 Full Games</option>
            <option value="100" ${state.labGames === 100 ? 'selected' : ''}>100 Full Games</option>
            <option value="250" ${state.labGames === 250 ? 'selected' : ''}>250 Full Games</option>
          </select>
          <button class="btn btn-primary" id="runLabBtn">⚡ Simulate ${state.labGames}x</button>
        </div>
      </div>
      <label style="display:inline-flex;align-items:center;gap:7px;margin-top:10px;font-size:0.8rem;color:var(--text-1);">
        <input type="checkbox" id="labNeutralCheck" ${state.labNeutral ? 'checked' : ''} />
        <span>Neutral Arena (Disable Home-Court Advantage for pure roster vs roster test)</span>
      </label>
    </div>

    <div class="card" style="margin-bottom:18px;">
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;">
        <div>
          <div style="font-size:0.76rem;text-transform:uppercase;color:var(--accent);font-weight:800;">Simulation Verdict (${res.numGames} Full 48-Min Games)</div>
          <h2 style="font-family:var(--font-display);font-size:1.65rem;">
            ${esc(favoredTeam.fullName)} Win ${favoredPct}% of Matchups
          </h2>
        </div>
        <div style="text-align:right;">
          <div style="font-size:0.75rem;color:var(--text-2);">AVERAGE FINAL SCORE</div>
          <div style="font-family:var(--font-display);font-size:1.45rem;font-weight:700;">
            ${esc(awayTeam.shortName)} ${res.avgAwayScore} — ${res.avgHomeScore} ${esc(homeTeam.shortName)}
          </div>
        </div>
      </div>

      <div class="prob-bar-outer">
        <div class="prob-seg" style="width:${Math.max(8, Number(res.awayWinPct))}%;background:${awayTeam.color};">
          ${esc(awayTeam.shortName)} ${res.awayWins}W (${res.awayWinPct}%)
        </div>
        <div class="prob-seg" style="width:${Math.max(8, Number(res.homeWinPct))}%;background:${homeTeam.color === awayTeam.color ? '#334155' : homeTeam.color};">
          ${esc(homeTeam.shortName)} ${res.homeWins}W (${res.homeWinPct}%)
        </div>
      </div>

      <div style="display:flex;gap:22px;flex-wrap:wrap;font-size:0.82rem;color:var(--text-1);">
        <span><strong>Overtime Games:</strong> ${res.otGames} / ${res.numGames}</span>
        ${res.closestGame ? `<span><strong>Closest Thriller:</strong> ${esc(awayTeam.shortName)} ${res.closestGame.awayScore} - ${res.closestGame.homeScore} ${esc(homeTeam.shortName)} (POTG: ${esc(res.closestGame.potg)})</span>` : ''}
        ${res.blowoutGame ? `<span><strong>Biggest Blowout:</strong> ${esc(awayTeam.shortName)} ${res.blowoutGame.awayScore} - ${res.blowoutGame.homeScore} ${esc(homeTeam.shortName)} (+${res.blowoutGame.margin})</span>` : ''}
      </div>
    </div>

    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(460px,1fr));gap:16px;">
      ${renderAvgTable(awayTeam, res.awayAverages)}
      ${renderAvgTable(homeTeam, res.homeAverages)}
    </div>
  `;

  const rerun = () => {
    const ab = buildOrderedYearSelectHtml(state.labAwayFranchise, state.labAwayId, 'all');
    state.labAwayId = ab.validId;
    const hb = buildOrderedYearSelectHtml(state.labHomeFranchise, state.labHomeId, 'all');
    state.labHomeId = hb.validId;
    state.labResult = simulateMatchupLab(getTeam(state.labAwayId), getTeam(state.labHomeId), state.labGames, state.labNeutral);
    renderLabTab();
  };

  document.getElementById('labFlipYearOrderBtn')?.addEventListener('click', () => {
    state.yearSortOrder = state.yearSortOrder === 'asc' ? 'desc' : 'asc';
    renderLabTab();
  });
  document.getElementById('labAwayFranchiseSelect')?.addEventListener('change', (e) => { state.labAwayFranchise = e.target.value; rerun(); });
  document.getElementById('labHomeFranchiseSelect')?.addEventListener('change', (e) => { state.labHomeFranchise = e.target.value; rerun(); });
  document.getElementById('labAwaySelect')?.addEventListener('change', (e) => { state.labAwayId = e.target.value; rerun(); });
  document.getElementById('labHomeSelect')?.addEventListener('change', (e) => { state.labHomeId = e.target.value; rerun(); });
  document.getElementById('labCountSelect')?.addEventListener('change', (e) => { state.labGames = Number(e.target.value); renderLabTab(); });
  document.getElementById('labNeutralCheck')?.addEventListener('change', (e) => { state.labNeutral = e.target.checked; rerun(); });
  document.getElementById('runLabBtn')?.addEventListener('click', rerun);
}

/* ============================================================================
   TAB 4: 1,792-TEAM ROSTER DATABASE (SELECT TEAM -> ORDERED YEARS LIST)
   ============================================================================ */
function openPlayerEditorModal(teamId, playerId) {
  const team = getTeam(teamId);
  const playerIdx = team.players.findIndex((p) => p.id === playerId);
  if (playerIdx === -1) return;
  const pl = team.players[playerIdx];

  const ratingLabels = [
    ['inside', 'Inside Scoring'],
    ['mid', 'Mid-Range Shot'],
    ['three', '3-Point Shot'],
    ['ft', 'Free Throw %'],
    ['play', 'Playmaking & Pass'],
    ['perD', 'Perimeter Defense'],
    ['intD', 'Interior Defense'],
    ['stl', 'Steal'],
    ['blk', 'Block'],
    ['oreb', 'Offensive Rebound'],
    ['dreb', 'Defensive Rebound'],
    ['ath', 'Athleticism & Speed'],
    ['clutch', 'Clutch & IQ']
  ];

  const tradeTeamOptions = state.teams
    .filter((t) => t.id !== team.id && ['current', 'alltime', 'allstar', 'classic'].includes(t.eraType))
    .sort((a, b) => a.fullName.localeCompare(b.fullName))
    .map((t) => `<option value="${t.id}">${esc(t.fullName)} (${esc(t.eraLabel)})</option>`)
    .join('');

  const modalEl = document.getElementById('modalContent');
  modalEl.innerHTML = `
    <div style="display:flex;align-items:center;gap:14px;margin-bottom:14px;">
      <div class="team-crest" style="background:${team.color};width:58px;height:58px;">#${pl.jersey}</div>
      <div>
        ${renderEraPill(team)}
        <h2 style="font-family:var(--font-display);font-size:1.5rem;margin-top:3px;">${esc(pl.name)} <span style="font-size:0.95rem;color:var(--text-2);">(${pl.pos} • ${esc(team.fullName)})</span></h2>
        <div style="font-size:0.82rem;color:var(--text-1);">${esc(pl.archetype)} • ${pl.badges || 15} 2K27 Badges</div>
      </div>
    </div>

    <div class="input-slider-grid">
      <div class="slider-field" style="border:1px solid #f59e0b;">
        <div style="display:flex;justify-content:space-between;"><strong>Overall 2K27 Rating</strong><strong id="val-ovr">${pl.ovr}</strong></div>
        <input type="range" min="65" max="99" value="${pl.ovr}" data-edit-field="ovr" />
      </div>
      <div class="slider-field">
        <div style="display:flex;justify-content:space-between;"><strong>Target Rotation Minutes</strong><strong id="val-targetMin">${pl.targetMin}m</strong></div>
        <input type="range" min="0" max="42" value="${pl.targetMin}" data-edit-field="targetMin" />
      </div>
      ${ratingLabels.map(([key, label]) => `
        <div class="slider-field">
          <div style="display:flex;justify-content:space-between;"><span>${label}</span><strong id="val-${key}">${pl.ratings[key]}</strong></div>
          <input type="range" min="25" max="99" value="${pl.ratings[key]}" data-edit-rating="${key}" />
        </div>
      `).join('')}
    </div>

    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;margin-top:20px;padding-top:16px;border-top:1px solid var(--border);">
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
        <span style="font-size:0.8rem;color:var(--text-2);">Trade / Move Player To:</span>
        <select id="tradeDestSelect" class="team-select" style="width:auto;margin-bottom:0;padding:6px 10px;font-size:0.8rem;">
          ${tradeTeamOptions}
        </select>
        <button class="btn btn-sm" id="executeTradeBtn">⇄ Move to Team</button>
      </div>
      <button class="btn btn-primary" id="savePlayerEditsBtn">💾 Save 2K27 Player Ratings</button>
    </div>
  `;

  document.getElementById('modalOverlay').classList.remove('hidden');

  modalEl.querySelectorAll('[data-edit-field]').forEach((inp) => {
    inp.addEventListener('input', () => {
      const f = inp.dataset.editField;
      document.getElementById(`val-${f}`).textContent = f === 'targetMin' ? `${inp.value}m` : inp.value;
    });
  });
  modalEl.querySelectorAll('[data-edit-rating]').forEach((inp) => {
    inp.addEventListener('input', () => {
      document.getElementById(`val-${inp.dataset.editRating}`).textContent = inp.value;
    });
  });

  document.getElementById('savePlayerEditsBtn')?.addEventListener('click', () => {
    pl.ovr = Number(modalEl.querySelector('[data-edit-field="ovr"]').value);
    pl.targetMin = Number(modalEl.querySelector('[data-edit-field="targetMin"]').value);
    modalEl.querySelectorAll('[data-edit-rating]').forEach((inp) => {
      pl.ratings[inp.dataset.editRating] = Number(inp.value);
    });
    Object.assign(team, computeTeamRatings(team.players));
    saveTeamRosterOverride(team.id, team.players);
    document.getElementById('modalOverlay').classList.add('hidden');
    renderRostersTab();
  });

  document.getElementById('executeTradeBtn')?.addEventListener('click', () => {
    if (team.players.length <= 6) {
      alert('A team must keep at least 6 active players.');
      return;
    }
    const destId = document.getElementById('tradeDestSelect').value;
    const destTeam = getTeam(destId);
    const [moved] = team.players.splice(playerIdx, 1);
    destTeam.players.push({ ...moved, id: `${moved.id}-${Date.now()}` });
    destTeam.players.sort((a, b) => b.ovr - a.ovr);

    Object.assign(team, computeTeamRatings(team.players));
    Object.assign(destTeam, computeTeamRatings(destTeam.players));
    saveTeamRosterOverride(team.id, team.players);
    saveTeamRosterOverride(destTeam.id, destTeam.players);

    state.rosterFranchise = getFranchiseCodeForTeam(destTeam);
    state.selectedRosterTeamId = destTeam.id;
    document.getElementById('modalOverlay').classList.add('hidden');
    renderRostersTab();
  });
}

function renderRostersTab() {
  const container = document.getElementById('tab-rosters');

  let sidebarTeams = [];
  if (state.rosterSearch.trim()) {
    // Global search across all 1,792 rosters ordered by year!
    sidebarTeams = filterTeamsCatalog(state.teams, { query: state.rosterSearch })
      .sort((a, b) => {
        const ya = a.seasonYear || 9999;
        const yb = b.seasonYear || 9999;
        return state.yearSortOrder === 'asc' ? ya - yb : yb - ya;
      });
  } else {
    const ordered = getRostersForFranchiseOrdered(state.teams, state.rosterFranchise, {
      sortOrder: state.yearSortOrder,
      filterMode: state.rosterFilterMode
    });
    if (ordered.currentTeam && state.rosterFilterMode !== 'champ') sidebarTeams.push(ordered.currentTeam);
    if (ordered.alltimeTeam && state.rosterFilterMode !== 'champ') sidebarTeams.push(ordered.alltimeTeam);
    for (const s of ordered.seasons) {
      if (!sidebarTeams.some((x) => x.id === s.id)) sidebarTeams.push(s);
    }
  }

  const activeTeam = sidebarTeams.find((t) => t.id === state.selectedRosterTeamId) || sidebarTeams[0] || state.teams[0];
  if (activeTeam) state.selectedRosterTeamId = activeTeam.id;

  const shownTeams = sidebarTeams.slice(0, 300);

  const teamButtons = shownTeams.map((t) => {
    const titleStr = t.eraType === 'alltime'
      ? `★ ${t.fullName}`
      : t.eraType === 'current'
        ? `● 2026-27 ${t.fullName} (Current)`
        : t.eraType === 'allstar'
          ? t.fullName
          : `${t.seasonLabel} — ${t.name}`;
    return `
      <button class="team-list-btn ${t.id === activeTeam?.id ? 'active' : ''}" data-rteam="${t.id}">
        <div style="display:flex;align-items:center;gap:9px;min-width:0;">
          <span class="color-dot" style="background:${t.color};width:11px;height:11px;"></span>
          <div style="min-width:0;">
            <div style="font-weight:700;font-size:0.84rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(titleStr)}</div>
            <div style="font-size:0.69rem;color:var(--text-2);">${esc(t.eraLabel)} • OFF ${t.offense} / DEF ${t.defense}</div>
          </div>
        </div>
        ${renderOvrBadge(t.overall)}
      </button>
    `;
  }).join('');

  const playerCards = activeTeam ? activeTeam.players.map((p, idx) => `
    <div class="player-card" data-edit-player="${p.id}">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
        <div>
          <div style="display:flex;align-items:center;gap:6px;">
            <span class="pos-tag">${p.pos}</span>
            <span style="font-size:0.72rem;color:var(--text-2);">#${p.jersey} ${idx < 5 ? '• Starter' : '• Rotation'} (${p.targetMin}m)</span>
          </div>
          <h4 style="font-family:var(--font-display);font-size:1.1rem;margin-top:3px;">${esc(p.name)}</h4>
          <div style="font-size:0.74rem;color:var(--accent);">${esc(p.archetype)}</div>
        </div>
        ${renderOvrBadge(p.ovr)}
      </div>

      <div class="attr-mini-grid">
        <div class="attr-pill"><span>INS</span><strong>${p.ratings.inside}</strong></div>
        <div class="attr-pill"><span>MID</span><strong>${p.ratings.mid}</strong></div>
        <div class="attr-pill"><span>3PT</span><strong>${p.ratings.three}</strong></div>
        <div class="attr-pill"><span>PLY</span><strong>${p.ratings.play}</strong></div>
        <div class="attr-pill"><span>PER D</span><strong>${p.ratings.perD}</strong></div>
        <div class="attr-pill"><span>INT D</span><strong>${p.ratings.intD}</strong></div>
        <div class="attr-pill"><span>REB</span><strong>${Math.max(p.ratings.oreb, p.ratings.dreb)}</strong></div>
        <div class="attr-pill"><span>ATH</span><strong>${p.ratings.ath}</strong></div>
        <div class="attr-pill"><span>CLT</span><strong>${p.ratings.clutch}</strong></div>
      </div>
    </div>
  `).join('') : '';

  container.innerHTML = `
    <div class="rosters-layout">
      <div class="card">
        <div class="section-title">
          <span>2K27 Rosters (${sidebarTeams.length})</span>
          <button class="btn btn-sm" id="resetDefaultRostersBtn" title="Restore official NBA 2K27 ratings">↺ Reset</button>
        </div>

        <div class="picker-step-box">
          <div class="picker-step-label">
            <span>1. Select Team / Franchise</span>
          </div>
          <select id="rosterFranchiseSelect" class="team-select">
            ${renderFranchiseSelectOptions(state.rosterFranchise)}
          </select>
        </div>

        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:8px;flex-wrap:wrap;">
          <div class="filter-pills" id="rosterFilterModeGroup">
            <button class="filter-pill ${state.rosterFilterMode === 'all' ? 'active' : ''}" data-rfmode="all">All Years</button>
            <button class="filter-pill ${state.rosterFilterMode === 'classic' ? 'active' : ''}" data-rfmode="classic">2K Classics</button>
            <button class="filter-pill ${state.rosterFilterMode === 'champ' ? 'active' : ''}" data-rfmode="champ">🏆 Champs</button>
          </div>
          <button class="filter-pill" id="rosterFlipOrderBtn">⇅ ${state.yearSortOrder === 'asc' ? '1947 → 2027' : '2027 → 1947'}</button>
        </div>

        <input type="search" id="rosterSearchInput" class="search-input" placeholder="Or search any player/year across all teams..." value="${esc(state.rosterSearch)}" style="margin-bottom:10px;" />

        <div class="team-list-scroll">
          ${teamButtons}
        </div>
      </div>

      <div>
        ${activeTeam ? `
          <div class="card" style="margin-bottom:16px;background:linear-gradient(135deg, ${activeTeam.color}20, #ffffff);">
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:14px;">
              <div style="display:flex;align-items:center;gap:14px;">
                <div class="team-crest" style="background:${activeTeam.color};width:64px;height:64px;font-size:1.25rem;">${esc(activeTeam.code)}</div>
                <div>
                  ${renderEraPill(activeTeam)}
                  <h2 style="font-family:var(--font-display);font-size:1.65rem;margin-top:3px;">${esc(activeTeam.fullName)}</h2>
                  <div style="font-size:0.82rem;color:var(--text-1);">
                    Overall <strong>${activeTeam.overall}</strong> • Offense <strong>${activeTeam.offense}</strong> • Defense <strong>${activeTeam.defense}</strong> ${activeTeam.record ? `• Record <strong>${esc(activeTeam.record)}</strong>` : ''} • ${esc(activeTeam.arena)}
                  </div>
                </div>
              </div>
              <div style="display:flex;gap:8px;flex-wrap:wrap;">
                <button class="btn btn-primary btn-sm" id="playWithTeamAwayBtn">🏀 Set as Away Team</button>
                <button class="btn btn-sm" id="playWithTeamHomeBtn">🏠 Set as Home Team</button>
              </div>
            </div>
          </div>

          <div style="font-size:0.78rem;color:var(--text-2);margin-bottom:10px;">
            💡 Click any player card below to inspect or customize all 13 NBA 2K27 ratings, rotation minutes, or trade players.
          </div>

          <div class="player-cards-grid">${playerCards}</div>
        ` : '<div class="card">No matching teams or players found.</div>'}
      </div>
    </div>
  `;

  document.getElementById('rosterFranchiseSelect')?.addEventListener('change', (e) => {
    state.rosterFranchise = e.target.value;
    state.rosterSearch = '';
    renderRostersTab();
  });

  document.querySelectorAll('#rosterFilterModeGroup [data-rfmode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.rosterFilterMode = btn.dataset.rfmode;
      renderRostersTab();
    });
  });

  document.getElementById('rosterFlipOrderBtn')?.addEventListener('click', () => {
    state.yearSortOrder = state.yearSortOrder === 'asc' ? 'desc' : 'asc';
    renderRostersTab();
  });

  const searchEl = document.getElementById('rosterSearchInput');
  searchEl?.addEventListener('input', (e) => {
    state.rosterSearch = e.target.value;
    const pos = e.target.selectionStart;
    renderRostersTab();
    const nextInput = document.getElementById('rosterSearchInput');
    if (nextInput) {
      nextInput.focus();
      nextInput.setSelectionRange(pos, pos);
    }
  });

  document.querySelectorAll('[data-rteam]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedRosterTeamId = btn.dataset.rteam;
      renderRostersTab();
    });
  });

  document.querySelectorAll('[data-edit-player]').forEach((card) => {
    card.addEventListener('click', () => {
      openPlayerEditorModal(activeTeam.id, card.dataset.editPlayer);
    });
  });

  document.getElementById('playWithTeamAwayBtn')?.addEventListener('click', () => {
    state.awayFranchise = getFranchiseCodeForTeam(activeTeam);
    state.awayFilterMode = 'all';
    state.awayTeamId = activeTeam.id;
    switchTab('game');
  });
  document.getElementById('playWithTeamHomeBtn')?.addEventListener('click', () => {
    state.homeFranchise = getFranchiseCodeForTeam(activeTeam);
    state.homeFilterMode = 'all';
    state.homeTeamId = activeTeam.id;
    switchTab('game');
  });
  document.getElementById('resetDefaultRostersBtn')?.addEventListener('click', () => {
    resetAllRosterOverrides();
    state.teams = loadTeams();
    renderRostersTab();
  });
}

/* ============================================================================
   NAVIGATION & INITIALIZATION
   ============================================================================ */
function switchTab(tabName) {
  state.activeTab = tabName;
  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tabName);
  });
  document.querySelectorAll('.tab-panel').forEach((panel) => {
    panel.classList.toggle('active', panel.id === `tab-${tabName}`);
  });

  if (tabName === 'game') renderGameTab();
  else if (tabName === 'tournament') renderTournamentTab();
  else if (tabName === 'lab') renderLabTab();
  else if (tabName === 'rosters') renderRostersTab();
}

document.querySelectorAll('.nav-btn').forEach((btn) => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

document.getElementById('brandHome')?.addEventListener('click', () => switchTab('game'));

document.getElementById('modalCloseBtn')?.addEventListener('click', () => {
  document.getElementById('modalOverlay').classList.add('hidden');
});
document.getElementById('modalOverlay')?.addEventListener('click', (e) => {
  if (e.target.id === 'modalOverlay') {
    document.getElementById('modalOverlay').classList.add('hidden');
  }
});

// Auto-simulate '95-'96 Bulls (72-10) vs '15-'16 Warriors (73-9) on load!
state.gameSnapshot = simulateFullGame(getTeam(state.awayTeamId), getTeam(state.homeTeamId), {
  neutralSite: true
});
renderGameTab();

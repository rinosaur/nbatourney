import { FRANCHISES } from './teams-meta.js';
import { CURRENT_ROSTERS } from './current-rosters.js';
import { ALLTIME_ROSTERS } from './alltime-rosters.js';
import { ALLSTAR_TEAMS } from './allstar-rosters.js';
import { HISTORICAL_DATA } from './historical-seasons-data.js';

const STORAGE_KEY = 'nba2k27_custom_rosters_v3';

function deriveArchetype(pos, r) {
  const shooter = r.three >= 84;
  const slasher = r.inside >= 87 && r.ath >= 84;
  const playmaker = r.play >= 84;
  const perLock = r.perD >= 86 || r.stl >= 86;
  const rimLock = r.intD >= 86 || r.blk >= 86;
  const glass = r.oreb >= 86 || r.dreb >= 88;

  if (shooter && playmaker && slasher) return '3-Level Scoring Maestro';
  if (perLock && shooter) return '2-Way 3PT Specialist';
  if (rimLock && shooter) return '2-Way Stretch Rim Protector';
  if (rimLock && glass) return 'Defensive Glass Anchor';
  if (slasher && perLock) return '2-Way Slashing Lockdown';
  if (playmaker && shooter) return 'Shot-Creating Playmaker';
  if (playmaker) return 'Floor General';
  if (shooter) return 'Sharpshooter';
  if (slasher) return pos === 'C' || pos === 'PF' ? 'Paint Finisher' : 'Slashing Scorer';
  if (glass) return 'Glass Cleaner';
  if (r.mid >= 84) return 'Mid-Range Shot Maker';
  return pos === 'C' || pos === 'PF' ? 'Interior Rotation Big' : '2-Way Rotation Wing';
}

/**
 * Compute team Offense, Defense, and Overall 2K27 ratings weighted by rotation minutes
 */
export function computeTeamRatings(players) {
  const sorted = [...players].sort((a, b) => b.targetMin - a.targetMin);
  let totalMin = 0;
  let offSum = 0;
  let defSum = 0;
  let ovrSum = 0;

  for (const pl of sorted) {
    const w = Math.max(2, pl.targetMin || 10);
    const r = pl.ratings;
    const off = (
      Math.max(r.inside, r.mid, r.three) * 0.42 +
      ((r.inside + r.mid + r.three) / 3) * 0.25 +
      r.play * 0.20 +
      r.oreb * 0.05 +
      r.clutch * 0.08
    );
    const def = (
      Math.max(r.perD, r.intD) * 0.44 +
      ((r.perD + r.intD) / 2) * 0.22 +
      ((r.stl + r.blk) / 2) * 0.16 +
      r.dreb * 0.18
    );
    offSum += off * w;
    defSum += def * w;
    ovrSum += Number(pl.ovr) * w;
    totalMin += w;
  }

  const top1 = Number(sorted[0]?.ovr) || 80;
  const top2 = Number(sorted[1]?.ovr) || 78;
  const starBoost = Math.max(0, ((top1 - 85) * 0.35) + ((top2 - 83) * 0.22));

  const offense = Math.min(99, Math.round(offSum / totalMin + starBoost + 4));
  const defense = Math.min(99, Math.round(defSum / totalMin + starBoost * 0.6 + 5));
  const overall = Math.min(99, Math.round((ovrSum / totalMin) * 0.55 + ((offense + defense) / 2) * 0.45 + starBoost * 0.5));

  return { offense, defense, overall };
}

function formatSeasonSpan(endYear) {
  const startYear = endYear - 1;
  return `${startYear}-${String(endYear).slice(-2)}`;
}

function formatShortSeason(endYear) {
  return `'${String(endYear - 1).slice(-2)}-'${String(endYear).slice(-2)}`;
}

/**
 * Build the complete 1,792-team NBA 2K27 catalog:
 * - 30 Current NBA 2K27 Teams (2026-27 Season)
 * - 30 All-Time Franchise Legends Teams
 * - 8 All-Star & Decade All-Star Teams (East, West, 60's, 70's, 80's, 90's, 00's, 10's)
 * - 1,724 Historical NBA/BAA Single-Season Rosters (Every Team Every Year from 1946-47 to 2025-26, including 138 Official 2K Classic Teams!)
 */
export function buildDefaultTeams() {
  const teams = [];

  // 1. Current 2026-27 NBA 2K27 Teams (30)
  for (const f of FRANCHISES) {
    const currentPlayers = (CURRENT_ROSTERS[f.code] || []).map((pl, idx) => ({
      ...pl,
      ovr: Number(pl.ovr),
      ratings: { ...pl.ratings },
      starter: idx < 5
    }));
    const currentRatings = computeTeamRatings(currentPlayers);
    teams.push({
      id: `cur-${f.code.toLowerCase()}`,
      code: f.code,
      lineageCode: f.code,
      seasonYear: 2027,
      seasonLabel: '2026-27',
      isClassic: false,
      isChampion: false,
      isYearly: true,
      eraType: 'current',
      eraLabel: '2026-27 Current',
      city: f.city,
      name: f.name,
      fullName: `${f.city} ${f.name}`,
      displayName: `${f.city} ${f.name}`,
      shortName: `${f.code} '27`,
      conf: f.conf,
      div: f.div,
      color: f.color,
      altColor: f.altColor,
      arena: f.arena,
      ...currentRatings,
      players: currentPlayers
    });
  }

  // 2. All-Time Franchise Legends Teams (30)
  for (const f of FRANCHISES) {
    const alltimePlayers = (ALLTIME_ROSTERS[f.code] || []).map((pl, idx) => ({
      ...pl,
      ovr: Number(pl.ovr),
      ratings: { ...pl.ratings },
      starter: idx < 5
    }));
    const alltimeRatings = computeTeamRatings(alltimePlayers);
    teams.push({
      id: `all-${f.code.toLowerCase()}`,
      code: f.code,
      lineageCode: f.code,
      seasonYear: null,
      seasonLabel: 'All-Time',
      isClassic: false,
      isChampion: false,
      isYearly: false,
      eraType: 'alltime',
      eraLabel: 'All-Time Franchise',
      city: f.city,
      name: f.name,
      fullName: `All-Time ${f.city} ${f.name}`,
      displayName: `All-Time ${f.name}`,
      shortName: `AT ${f.code}`,
      conf: f.conf,
      div: f.div,
      color: f.color,
      altColor: f.altColor,
      arena: `${f.arena} (Legends Court)`,
      ...alltimeRatings,
      players: alltimePlayers
    });
  }

  // 3. All-Stars & Decade All-Stars (8)
  for (const ast of ALLSTAR_TEAMS) {
    const asPlayers = ast.players.map((pl, idx) => ({
      ...pl,
      ovr: Number(pl.ovr),
      ratings: { ...pl.ratings },
      starter: idx < 5
    }));
    const asRatings = computeTeamRatings(asPlayers);
    teams.push({
      ...ast,
      lineageCode: 'ALLSTAR',
      seasonYear: null,
      seasonLabel: 'All-Star',
      isClassic: false,
      isChampion: false,
      isYearly: false,
      ...asRatings,
      players: asPlayers
    });
  }

  // 4. Every Historical NBA/BAA Team from Every Year (1946-47 through 2025-26 = 1,724 rosters, 138 tagged as 2K Classics)
  const posList = HISTORICAL_DATA.pos;
  for (const row of HISTORICAL_DATA.teams) {
    const [yr, abbr, lineageCode, teamFullName, w, l, color, altColor, conf, arena, isClassicNum, isChampNum, rawPlayers] = row;
    const isClassic = isClassicNum === 1;
    const isChampion = isChampNum === 1;
    const span = formatSeasonSpan(yr);
    const shortYr = formatShortSeason(yr);

    const players = rawPlayers.map((rp, idx) => {
      const [name, posIdx, ovr, inside, mid, three, ft, play, perD, intD, stl, blk, oreb, dreb, ath, clutch, targetMin] = rp;
      const pos = posList[posIdx] || 'SF';
      const ratings = { inside, mid, three, ft, play, perD, intD, stl, blk, oreb, dreb, ath, clutch };
      const badges = Math.max(0, Math.round((ovr - 72) * 1.6 + (clutch > 90 ? 5 : 0)));
      return {
        id: `h-${yr}-${abbr.toLowerCase()}-${idx}`,
        name,
        pos,
        jersey: ((idx * 7 + yr) % 55) + 1,
        ovr,
        archetype: deriveArchetype(pos, ratings),
        era: span,
        badges,
        targetMin,
        starter: idx < 5,
        ratings
      };
    });

    const teamRatings = computeTeamRatings(players);
    const record = `${w}-${l}`;
    const champBadge = isChampion ? ' 🏆' : '';

    teams.push({
      id: `hist-${yr}-${abbr.toLowerCase()}`,
      code: abbr,
      lineageCode,
      seasonYear: yr,
      seasonLabel: span,
      record,
      wins: w,
      losses: l,
      isClassic,
      isChampion,
      isYearly: true,
      eraType: isClassic ? 'classic' : 'yearly',
      eraLabel: isClassic ? `2K Classic (${record})${champBadge}` : `${span} Season (${record})${champBadge}`,
      city: span,
      name: teamFullName,
      fullName: `${span} ${teamFullName}`,
      displayName: `${shortYr} ${teamFullName}`,
      shortName: `${String(yr).slice(-2)} ${abbr}`,
      conf,
      div: isClassic ? '2K Classic' : `${Math.floor((yr - 1) / 10) * 10}s NBA`,
      color,
      altColor,
      arena,
      ...teamRatings,
      players
    });
  }

  return teams;
}

/**
 * Filter teams across all 6 modes:
 * - 'all' (1,792 teams)
 * - 'current' (30 Current 2026-27 teams)
 * - 'alltime' (30 All-Time Franchise teams)
 * - 'allstar' (8 East/West & 60's-10's All-Star teams)
 * - 'classic' (138 Official NBA 2K27 Classic & Championship teams)
 * - 'yearly' (All 1,754 single-season NBA rosters from 1946-47 through 2026-27!)
 */
export function filterTeamsCatalog(teams, { era = 'all', seasonYear = 'all', franchise = 'all', query = '' } = {}) {
  const q = query.trim().toLowerCase();
  return teams.filter((t) => {
    if (era === 'current' && t.eraType !== 'current') return false;
    if (era === 'alltime' && t.eraType !== 'alltime') return false;
    if (era === 'allstar' && t.eraType !== 'allstar') return false;
    if (era === 'classic' && !t.isClassic) return false;
    if (era === 'yearly' && !t.isYearly) return false;

    if (seasonYear !== 'all' && Number(seasonYear) > 0) {
      if (t.seasonYear !== Number(seasonYear)) return false;
    }

    if (franchise !== 'all') {
      if (t.lineageCode !== franchise && t.code !== franchise) return false;
    }

    if (q) {
      const hitTeam = t.fullName.toLowerCase().includes(q) ||
        t.displayName.toLowerCase().includes(q) ||
        t.code.toLowerCase().includes(q) ||
        (t.seasonLabel && t.seasonLabel.toLowerCase().includes(q));
      if (hitTeam) return true;
      return t.players.some((p) => p.name.toLowerCase().includes(q));
    }
    return true;
  });
}

export function getAllSeasonYears() {
  const yrs = [];
  for (let y = 2027; y >= 1947; y--) {
    yrs.push({ year: y, label: formatSeasonSpan(y) });
  }
  return yrs;
}

/**
 * Cleanly organized Franchise / Group choices for the Step-1 Team Selector
 */
export function getFranchiseGroups() {
  const nba30 = [...FRANCHISES]
    .sort((a, b) => `${a.city} ${a.name}`.localeCompare(`${b.city} ${b.name}`))
    .map((f) => {
      const historyHint = {
        ATL: 'St. Louis / Milwaukee Hawks',
        BKN: 'New Jersey / New York Nets',
        CHA: 'Hornets / Bobcats',
        DET: 'Fort Wayne Pistons',
        GSW: 'Philadelphia / SF Warriors',
        HOU: 'San Diego Rockets',
        LAC: 'Buffalo Braves / SD Clippers',
        LAL: 'Minneapolis Lakers',
        MEM: 'Vancouver Grizzlies',
        NOP: 'New Orleans Hornets',
        OKC: 'Seattle SuperSonics',
        PHI: 'Syracuse Nationals',
        SAC: 'Royals / KC Kings',
        UTA: 'New Orleans Jazz',
        WAS: 'Washington / Baltimore Bullets'
      }[f.code];
      return {
        code: f.code,
        label: `${f.city} ${f.name}`,
        subLabel: historyHint ? `incl. ${historyHint}` : `${f.conf}ern Conference`,
        color: f.color
      };
    });

  return {
    special: [
      { code: 'ALLSTAR', label: '⭐ All-Stars & Decade All-Stars (60s–10s, East/West)', subLabel: '8 All-Star Rosters', color: '#e11d48' },
      { code: 'DEF', label: '🏛 Vintage BAA / Early NBA Teams (1946–1955)', subLabel: 'Stags, Capitols, Bombers & more', color: '#1e3a8a' }
    ],
    franchises: nba30
  };
}

/**
 * Return all rosters belonging to a selected Franchise (or Special Group) sorted cleanly by Year in order!
 * sortOrder: 'desc' (2026-27 -> 1946-47) or 'asc' (1946-47 -> 2026-27)
 */
export function getRostersForFranchiseOrdered(teams, franchiseCode, { sortOrder = 'desc', filterMode = 'all' } = {}) {
  if (franchiseCode === 'ALLSTAR') {
    const decadeRank = {
      'as-east': 1,
      'as-west': 2,
      'as-60s': 3,
      'as-70s': 4,
      'as-80s': 5,
      'as-90s': 6,
      'as-00s': 7,
      'as-10s': 8
    };
    const list = teams
      .filter((t) => t.eraType === 'allstar')
      .sort((a, b) => (decadeRank[a.id] || 99) - (decadeRank[b.id] || 99));
    return { featured: [], seasons: sortOrder === 'asc' ? list : list };
  }

  const matching = teams.filter((t) => t.lineageCode === franchiseCode);
  const alltimeTeam = matching.find((t) => t.eraType === 'alltime') || null;
  const currentTeam = matching.find((t) => t.eraType === 'current') || null;

  let yearly = matching.filter((t) => t.isYearly);
  if (filterMode === 'classic') {
    yearly = yearly.filter((t) => t.isClassic || t.eraType === 'current');
  } else if (filterMode === 'champ') {
    yearly = yearly.filter((t) => t.isChampion);
  }

  yearly.sort((a, b) => {
    const ya = a.seasonYear || 0;
    const yb = b.seasonYear || 0;
    if (ya !== yb) {
      return sortOrder === 'asc' ? ya - yb : yb - ya;
    }
    return a.fullName.localeCompare(b.fullName);
  });

  const featured = [];
  if (alltimeTeam && filterMode !== 'champ') featured.push(alltimeTeam);
  if (currentTeam && filterMode === 'classic') {
    // Current is already in yearly when filterMode === 'classic'
  }

  return {
    alltimeTeam,
    currentTeam,
    featured,
    seasons: yearly
  };
}

export function loadTeams() {
  const defaults = buildDefaultTeams();
  if (typeof localStorage === 'undefined') return defaults;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const overrides = JSON.parse(raw);
    if (!overrides || typeof overrides !== 'object') return defaults;

    return defaults.map((team) => {
      const customPlayers = overrides[team.id];
      if (!Array.isArray(customPlayers) || customPlayers.length < 5) return team;
      const ratings = computeTeamRatings(customPlayers);
      return {
        ...team,
        ...ratings,
        players: customPlayers
      };
    });
  } catch {
    return defaults;
  }
}

export function saveTeamRosterOverride(teamId, players) {
  if (typeof localStorage === 'undefined') return;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const overrides = raw ? JSON.parse(raw) : {};
    overrides[teamId] = players;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(overrides));
  } catch {
    // Ignore storage quota errors
  }
}

export function resetAllRosterOverrides() {
  if (typeof localStorage === 'undefined') return;
  localStorage.removeItem(STORAGE_KEY);
}

/**
 * Return 2K27 Gem Tier class & label for any Overall rating
 */
export function get2KTier(ovr) {
  if (ovr >= 99) return { cls: 'tier-dm', label: 'Dark Matter' };
  if (ovr >= 96) return { cls: 'tier-go', label: 'Galaxy Opal' };
  if (ovr >= 92) return { cls: 'tier-pd', label: 'Pink Diamond' };
  if (ovr >= 88) return { cls: 'tier-d', label: 'Diamond' };
  if (ovr >= 84) return { cls: 'tier-amy', label: 'Amethyst' };
  if (ovr >= 80) return { cls: 'tier-ruby', label: 'Ruby' };
  if (ovr >= 76) return { cls: 'tier-sap', label: 'Sapphire' };
  return { cls: 'tier-em', label: 'Emerald' };
}

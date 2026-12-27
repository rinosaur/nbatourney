import { FRANCHISES } from './teams-meta.js';
import { CURRENT_ROSTERS } from './current-rosters.js';
import { ALLTIME_ROSTERS } from './alltime-rosters.js';
import { ALLSTAR_TEAMS } from './allstar-rosters.js';

const STORAGE_KEY = 'nba2k27_custom_rosters_v2';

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

  // Star power boost (in basketball, top-2 superstars disproportionately lift team ceiling)
  const top1 = Number(sorted[0]?.ovr) || 80;
  const top2 = Number(sorted[1]?.ovr) || 78;
  const starBoost = Math.max(0, ((top1 - 85) * 0.35) + ((top2 - 83) * 0.22));

  const offense = Math.min(99, Math.round(offSum / totalMin + starBoost + 4));
  const defense = Math.min(99, Math.round(defSum / totalMin + starBoost * 0.6 + 5));
  const overall = Math.min(99, Math.round((ovrSum / totalMin) * 0.55 + ((offense + defense) / 2) * 0.45 + starBoost * 0.5));

  return { offense, defense, overall };
}

/**
 * Build the complete 68-team NBA 2K27 catalog:
 * - 30 Current NBA 2K27 Teams (2026-27 Season)
 * - 30 All-Time Franchise Teams
 * - 8 All-Star & Decade All-Star Teams (East, West, 60's, 70's, 80's, 90's, 00's, 10's)
 */
export function buildDefaultTeams() {
  const teams = [];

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
      ...asRatings,
      players: asPlayers
    });
  }

  return teams;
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

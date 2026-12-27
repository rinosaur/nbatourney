import { simulateFullGame } from './simulator.js';

/**
 * Generate standard NCAA/NBA seeded bracket order for power-of-2 size N (4, 8, 16, 32, 64)
 * Ensures Seed 1 vs Seed N, Seed 2 vs Seed N-1 meet only in the Finals!
 */
export function buildSeededOrder(size) {
  let seeds = [1, 2];
  while (seeds.length < size) {
    const next = [];
    const sum = seeds.length * 2 + 1;
    for (const s of seeds) {
      next.push(s, sum - s);
    }
    seeds = next;
  }
  return seeds; // 1-based seed indices
}

function getRoundName(numMatchesInRound, roundIndex, totalRounds) {
  if (numMatchesInRound === 1) return 'NBA 2K27 Championship Finals';
  if (numMatchesInRound === 2) return 'Semifinals (Final Four)';
  if (numMatchesInRound === 4) return 'Quarterfinals (Elite Eight)';
  if (numMatchesInRound === 8) return 'Round of 16';
  if (numMatchesInRound === 16) return 'Round of 32';
  if (numMatchesInRound === 32) return 'Round of 64';
  return `Round ${roundIndex + 1} of ${totalRounds}`;
}

/**
 * Built-in Tournament Presets
 */
export function getTournamentPresets(allTeams) {
  const current = allTeams.filter((t) => t.eraType === 'current').sort((a, b) => b.overall - a.overall);
  const alltime = allTeams.filter((t) => t.eraType === 'alltime').sort((a, b) => b.overall - a.overall);
  const allstars = allTeams.filter((t) => t.eraType === 'allstar').sort((a, b) => b.overall - a.overall);

  return [
    {
      id: 'allstar-decades-8',
      name: 'All-Stars & Decades Clash (8 Teams)',
      desc: 'East & West All-Stars battle the 60\'s, 70\'s, 80\'s, 90\'s, 00\'s & 10\'s All-Star squads!',
      bracketSize: 8,
      defaultBestOf: 7,
      teams: allstars.slice(0, 8)
    },
    {
      id: 'current-playoffs-16',
      name: '2026-27 NBA Playoffs (16 Teams)',
      desc: 'Top 16 Current NBA 2K27 rosters battle for the Larry O\'Brien Trophy.',
      bracketSize: 16,
      defaultBestOf: 7,
      teams: current.slice(0, 16)
    },
    {
      id: 'alltime-legends-16',
      name: 'All-Time Legends Championship (16 Teams)',
      desc: 'Top 16 greatest franchise rosters in NBA 2K27 history.',
      bracketSize: 16,
      defaultBestOf: 7,
      teams: alltime.slice(0, 16)
    },
    {
      id: 'current-vs-alltime-32',
      name: 'Current vs. All-Time Mega Clash (32 Teams)',
      desc: 'Top 16 Current 2026-27 squads take on Top 16 All-Time Franchise dynasties.',
      bracketSize: 32,
      defaultBestOf: 5,
      teams: [...alltime.slice(0, 16), ...current.slice(0, 16)].sort((a, b) => b.overall - a.overall)
    },
    {
      id: 'all-30-current',
      name: 'Every Current 2K27 Team Gauntlet (All 30 Teams)',
      desc: 'All 30 Current NBA 2K27 rosters (#1 & #2 seeds earn Round 1 Byes).',
      bracketSize: 32,
      defaultBestOf: 5,
      teams: current
    },
    {
      id: 'all-30-alltime',
      name: 'Every All-Time Franchise Gauntlet (All 30 Teams)',
      desc: 'All 30 All-Time Franchise rosters (#1 & #2 seeds earn Round 1 Byes).',
      bracketSize: 32,
      defaultBestOf: 7,
      teams: alltime
    },
    {
      id: 'ultimate-64',
      name: 'Ultimate 64-Team 2K27 Universe Madness',
      desc: '64 squads combining All-Time Franchises, Decade All-Stars, and Current 2K27 contenders!',
      bracketSize: 64,
      defaultBestOf: 1,
      teams: [...allTeams].sort((a, b) => b.overall - a.overall).slice(0, 64)
    }
  ];
}

/**
 * Create a full tournament state object
 * Supports 4, 8, 16, 32, or 64 bracket slots (automatically grants Round 1 byes if teams.length < bracketSize, e.g. 30 teams in 32 bracket!)
 */
export function createTournament({ name, teams, bracketSize, bestOf = 7, reseed = true }) {
  const validSizes = [4, 8, 16, 32, 64];
  const size = validSizes.find((s) => s >= teams.length) || 64;
  const finalSize = bracketSize && bracketSize >= teams.length ? bracketSize : size;
  const winsNeeded = Math.ceil(bestOf / 2);

  const orderedTeams = reseed
    ? [...teams].sort((a, b) => (b.overall - a.overall) || (b.offense - a.offense))
    : [...teams];

  const seededEntries = orderedTeams.slice(0, finalSize).map((team, idx) => ({
    seed: idx + 1,
    team
  }));

  const seedSlots = buildSeededOrder(finalSize);
  const totalRounds = Math.log2(finalSize);
  const rounds = [];

  // Build Round 1
  const round1Matches = [];
  for (let i = 0; i < seedSlots.length; i += 2) {
    const sA = seedSlots[i];
    const sB = seedSlots[i + 1];
    const entryA = seededEntries[sA - 1] || null;
    const entryB = seededEntries[sB - 1] || null;

    const isBye = Boolean((entryA && !entryB) || (!entryA && entryB));
    const autoWinner = isBye ? (entryA || entryB) : null;

    round1Matches.push({
      id: `r0-m${i / 2}`,
      roundIndex: 0,
      matchIndex: i / 2,
      bestOf,
      winsNeeded,
      top: entryA,
      bottom: entryB,
      topWins: isBye && entryA ? winsNeeded : 0,
      bottomWins: isBye && entryB ? winsNeeded : 0,
      isBye,
      completed: isBye,
      winner: autoWinner,
      games: []
    });
  }

  rounds.push({
    roundIndex: 0,
    name: getRoundName(round1Matches.length, 0, totalRounds),
    matches: round1Matches
  });

  // Build subsequent rounds
  for (let r = 1; r < totalRounds; r++) {
    const prevMatches = rounds[r - 1].matches;
    const numMatches = prevMatches.length / 2;
    const matches = [];
    for (let m = 0; m < numMatches; m++) {
      const feederTop = prevMatches[m * 2];
      const feederBottom = prevMatches[m * 2 + 1];
      matches.push({
        id: `r${r}-m${m}`,
        roundIndex: r,
        matchIndex: m,
        bestOf,
        winsNeeded,
        top: feederTop.winner || null,
        bottom: feederBottom.winner || null,
        topWins: 0,
        bottomWins: 0,
        isBye: false,
        completed: false,
        winner: null,
        games: []
      });
    }
    rounds.push({
      roundIndex: r,
      name: getRoundName(numMatches, r, totalRounds),
      matches
    });
  }

  return {
    id: `tourn-${Date.now()}`,
    name: name || 'NBA 2K27 Championship Tournament',
    bracketSize: finalSize,
    teamCount: seededEntries.length,
    bestOf,
    winsNeeded,
    rounds,
    champion: null,
    mvp: null,
    playerStats: {} // Cumulative tournament stats keyed by `${teamId}::${playerId}`
  };
}

function recordGameIntoTournamentStats(tournament, gameResult) {
  for (const sideKey of ['away', 'home']) {
    const sideData = gameResult[sideKey];
    const team = sideData.team;
    for (const pl of sideData.players) {
      if (pl.secPlayed <= 0 && pl.pts === 0 && pl.reb === 0 && pl.ast === 0) continue;
      const key = `${team.id}::${pl.id}`;
      if (!tournament.playerStats[key]) {
        tournament.playerStats[key] = {
          key,
          playerId: pl.id,
          name: pl.name,
          pos: pl.pos,
          ovr: pl.ovr,
          teamId: team.id,
          teamName: team.displayName,
          teamShort: team.shortName,
          teamColor: team.color,
          gp: 0,
          pts: 0,
          reb: 0,
          ast: 0,
          stl: 0,
          blk: 0,
          fgm: 0,
          fga: 0,
          tpm: 0,
          tpa: 0
        };
      }
      const st = tournament.playerStats[key];
      st.gp += 1;
      st.pts += pl.pts;
      st.reb += pl.reb;
      st.ast += pl.ast;
      st.stl += pl.stl;
      st.blk += pl.blk;
      st.fgm += pl.fgm;
      st.fga += pl.fga;
      st.tpm += pl.tpm;
      st.tpa += pl.tpa;
    }
  }
}

function computeTournamentMVP(tournament) {
  if (!tournament.champion) return null;
  const champTeamId = tournament.champion.team.id;
  const champPlayers = Object.values(tournament.playerStats).filter((p) => p.teamId === champTeamId && p.gp > 0);
  if (champPlayers.length === 0) return null;

  champPlayers.sort((a, b) => {
    const scoreA = (a.pts + a.reb * 1.15 + a.ast * 1.45 + a.stl * 2.0 + a.blk * 1.8) / a.gp;
    const scoreB = (b.pts + b.reb * 1.15 + b.ast * 1.45 + b.stl * 2.0 + b.blk * 1.8) / b.gp;
    return scoreB - scoreA;
  });

  const best = champPlayers[0];
  return {
    ...best,
    ppg: (best.pts / best.gp).toFixed(1),
    rpg: (best.reb / best.gp).toFixed(1),
    apg: (best.ast / best.gp).toFixed(1),
    spg: (best.stl / best.gp).toFixed(1),
    bpg: (best.blk / best.gp).toFixed(1)
  };
}

function propagateWinner(tournament, roundIndex, matchIndex, winnerEntry) {
  const nextRound = tournament.rounds[roundIndex + 1];
  if (!nextRound) {
    tournament.champion = winnerEntry;
    tournament.mvp = computeTournamentMVP(tournament);
    return;
  }
  const nextMatchIndex = Math.floor(matchIndex / 2);
  const nextMatch = nextRound.matches[nextMatchIndex];
  if (matchIndex % 2 === 0) {
    nextMatch.top = winnerEntry;
  } else {
    nextMatch.bottom = winnerEntry;
  }
}

/**
 * Determine Home vs Away according to NBA 2-2-1-1-1 playoff format (higher seed has home-court advantage)
 */
export function getNextSeriesGameTeams(match) {
  const gameNum = match.games.length + 1; // 1-indexed
  const higherIsTop = match.top.seed <= match.bottom.seed;
  const higherEntry = higherIsTop ? match.top : match.bottom;
  const lowerEntry = higherIsTop ? match.bottom : match.top;

  let higherAtHome = true;
  if (match.bestOf === 7) {
    higherAtHome = [1, 2, 5, 7].includes(gameNum);
  } else if (match.bestOf === 5) {
    higherAtHome = [1, 2, 5].includes(gameNum);
  } else if (match.bestOf === 3) {
    higherAtHome = [1, 3].includes(gameNum);
  }

  return {
    gameNum,
    awayEntry: higherAtHome ? lowerEntry : higherEntry,
    homeEntry: higherAtHome ? higherEntry : lowerEntry
  };
}

/**
 * Apply an externally simulated game result (e.g. from Live Watch mode!) to a tournament series matchup
 */
export function applyGameResultToMatch(tournament, matchId, gameResult) {
  let targetMatch = null;
  for (const r of tournament.rounds) {
    const found = r.matches.find((m) => m.id === matchId);
    if (found) {
      targetMatch = found;
      break;
    }
  }
  if (!targetMatch || targetMatch.completed || !targetMatch.top || !targetMatch.bottom) return null;

  const winnerTeamId = gameResult.winnerTeam.id;
  if (winnerTeamId === targetMatch.top.team.id) {
    targetMatch.topWins += 1;
  } else {
    targetMatch.bottomWins += 1;
  }

  targetMatch.games.push({
    gameNumber: targetMatch.games.length + 1,
    awayTeam: gameResult.away.team,
    homeTeam: gameResult.home.team,
    awayScore: gameResult.away.score,
    homeScore: gameResult.home.score,
    periodLabel: gameResult.periodLabel,
    potg: gameResult.potg,
    fullResult: gameResult
  });

  recordGameIntoTournamentStats(tournament, gameResult);

  if (targetMatch.topWins >= targetMatch.winsNeeded) {
    targetMatch.completed = true;
    targetMatch.winner = targetMatch.top;
    propagateWinner(tournament, targetMatch.roundIndex, targetMatch.matchIndex, targetMatch.top);
  } else if (targetMatch.bottomWins >= targetMatch.winsNeeded) {
    targetMatch.completed = true;
    targetMatch.winner = targetMatch.bottom;
    propagateWinner(tournament, targetMatch.roundIndex, targetMatch.matchIndex, targetMatch.bottom);
  }

  return targetMatch;
}

/**
 * Simulate the next single game in a specific bracket series
 */
export function simulateNextMatchGame(tournament, matchId) {
  let targetMatch = null;
  for (const r of tournament.rounds) {
    const found = r.matches.find((m) => m.id === matchId);
    if (found) {
      targetMatch = found;
      break;
    }
  }
  if (!targetMatch || targetMatch.completed || !targetMatch.top || !targetMatch.bottom) return null;

  const { awayEntry, homeEntry } = getNextSeriesGameTeams(targetMatch);
  const result = simulateFullGame(awayEntry.team, homeEntry.team, {
    neutralSite: targetMatch.bestOf === 1
  });
  applyGameResultToMatch(tournament, matchId, result);
  return result;
}

/**
 * Simulate an entire series until one team clinches
 */
export function simulateEntireSeries(tournament, matchId) {
  let lastResult = null;
  let safety = 0;
  while (safety < 15) {
    const res = simulateNextMatchGame(tournament, matchId);
    if (!res) break;
    lastResult = res;
    safety++;
  }
  return lastResult;
}

/**
 * Simulate the earliest incomplete round in the tournament
 */
export function simulateCurrentRound(tournament) {
  for (const round of tournament.rounds) {
    const active = round.matches.filter((m) => !m.completed && m.top && m.bottom);
    if (active.length > 0) {
      for (const m of active) {
        simulateEntireSeries(tournament, m.id);
      }
      return round;
    }
  }
  return null;
}

/**
 * Simulate the entire remaining tournament to crown the NBA 2K27 Champion
 */
export function simulateEntireTournament(tournament) {
  let safety = 0;
  while (!tournament.champion && safety < 10) {
    const r = simulateCurrentRound(tournament);
    if (!r) break;
    safety++;
  }
  return tournament;
}

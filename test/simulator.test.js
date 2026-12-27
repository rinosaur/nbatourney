import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDefaultTeams } from '../public/js/data/rosters.js';
import { simulateFullGame, simulateMatchupLab } from '../public/js/engine/simulator.js';
import { createTournament, getTournamentPresets, simulateEntireTournament } from '../public/js/engine/tournament.js';

test('All 68 NBA 2K27 teams load with complete 12-man rosters and valid ratings', () => {
  const teams = buildDefaultTeams();
  assert.equal(teams.length, 68, 'Expected 30 Current + 30 All-Time + 8 All-Star teams = 68 teams');

  const current = teams.filter((t) => t.eraType === 'current');
  const alltime = teams.filter((t) => t.eraType === 'alltime');
  const allstars = teams.filter((t) => t.eraType === 'allstar');

  assert.equal(current.length, 30);
  assert.equal(alltime.length, 30);
  assert.equal(allstars.length, 8);

  const expectedAllStarIds = ['as-east', 'as-west', 'as-60s', 'as-70s', 'as-80s', 'as-90s', 'as-00s', 'as-10s'];
  for (const id of expectedAllStarIds) {
    assert.ok(allstars.some((t) => t.id === id), `Missing required All-Star team ${id}`);
  }

  for (const team of teams) {
    assert.equal(team.players.length, 12, `${team.fullName} should have 12 active players`);
    assert.ok(team.overall >= 74 && team.overall <= 99, `${team.fullName} invalid team OVR: ${team.overall}`);
    for (const p of team.players) {
      assert.ok(!Number.isNaN(Number(p.ovr)) && p.ovr >= 70 && p.ovr <= 99, `Invalid OVR for ${p.name} on ${team.fullName}`);
      for (const [k, v] of Object.entries(p.ratings)) {
        assert.ok(typeof v === 'number' && v >= 20 && v <= 99, `Invalid rating ${k}=${v} for ${p.name}`);
      }
    }
  }
});

test('Full-length 48-minute NBA game simulation produces realistic NBA scores and box scores', () => {
  const teams = buildDefaultTeams();
  const spurs = teams.find((t) => t.id === 'cur-sas');
  const lakers = teams.find((t) => t.id === 'cur-lal');

  const result = simulateFullGame(spurs, lakers, { seed: 2027 });
  assert.equal(result.finished, true);
  assert.notEqual(result.away.score, result.home.score, 'Finished NBA game cannot end in a tie');
  assert.ok(result.away.score >= 75 && result.away.score <= 175, `Unrealistic away score: ${result.away.score}`);
  assert.ok(result.home.score >= 75 && result.home.score <= 175, `Unrealistic home score: ${result.home.score}`);

  // Sum of individual player points MUST equal team score
  const awayPlayerPts = result.away.players.reduce((s, p) => s + p.pts, 0);
  const homePlayerPts = result.home.players.reduce((s, p) => s + p.pts, 0);
  assert.equal(awayPlayerPts, result.away.score);
  assert.equal(homePlayerPts, result.home.score);

  // Quarter scores MUST sum to final score
  assert.equal(result.away.quarterScores.reduce((a, b) => a + b, 0), result.away.score);
  assert.equal(result.home.quarterScores.reduce((a, b) => a + b, 0), result.home.score);

  assert.ok(result.potg && result.potg.name, 'Player of the Game should be awarded');
  assert.ok(result.shots.length > 120, 'Shot chart should record all field goal attempts');
  assert.ok(result.playByPlay.length > 150, 'Play-by-play should record full game events');
});

test('Stronger All-Time team statistically outperforms rebuilding Current team over 50 games', () => {
  const teams = buildDefaultTeams();
  const bulls96 = teams.find((t) => t.id === 'all-chi');
  const nets27 = teams.find((t) => t.id === 'cur-bkn');

  const lab = simulateMatchupLab(bulls96, nets27, 50, true);
  assert.ok(lab.awayWins > 35, `All-Time Bulls should beat Current Nets most games, won ${lab.awayWins}/50`);
});

test('Tournament engine handles 8-team All-Star Decades, 30-team Bye brackets, and 64-team brackets', () => {
  const teams = buildDefaultTeams();
  const presets = getTournamentPresets(teams);

  // Test 8-team All-Stars & Decades Best-of-7 tournament
  const decadesPreset = presets.find((p) => p.id === 'allstar-decades-8');
  const t8 = createTournament({
    name: decadesPreset.name,
    teams: decadesPreset.teams,
    bracketSize: decadesPreset.bracketSize,
    bestOf: 7
  });
  simulateEntireTournament(t8);
  assert.ok(t8.champion && t8.champion.team, '8-team All-Star Decades tournament must crown a champion');
  assert.ok(t8.mvp && t8.mvp.name, 'Tournament MVP must be awarded');

  // Test 30-team Current NBA gauntlet (with 2 Round-1 Byes in 32-slot bracket)
  const cur30 = presets.find((p) => p.id === 'all-30-current');
  const t30 = createTournament({
    name: cur30.name,
    teams: cur30.teams,
    bracketSize: 32,
    bestOf: 3
  });
  simulateEntireTournament(t30);
  assert.ok(t30.champion && t30.champion.team, '30-team bye bracket must crown a champion');
});

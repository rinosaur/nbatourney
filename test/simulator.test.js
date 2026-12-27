import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDefaultTeams,
  filterTeamsCatalog,
  getFranchiseGroups,
  getRostersForFranchiseOrdered
} from '../public/js/data/rosters.js';
import { simulateFullGame, simulateMatchupLab } from '../public/js/engine/simulator.js';
import {
  createTournament,
  createHistoricalSeasonPlayoffs,
  getTournamentPresets,
  simulateEntireTournament
} from '../public/js/engine/tournament.js';

test('All 1,792 NBA teams load across every single NBA year (1947-2027), 2K Classics, All-Time, and All-Stars', () => {
  const teams = buildDefaultTeams();
  assert.equal(teams.length, 1792, `Expected 1,792 total rosters, got ${teams.length}`);

  const current = filterTeamsCatalog(teams, { era: 'current' });
  const alltime = filterTeamsCatalog(teams, { era: 'alltime' });
  const allstars = filterTeamsCatalog(teams, { era: 'allstar' });
  const classics = filterTeamsCatalog(teams, { era: 'classic' });
  const yearly = filterTeamsCatalog(teams, { era: 'yearly' });

  assert.equal(current.length, 30);
  assert.equal(alltime.length, 30);
  assert.equal(allstars.length, 8);
  assert.equal(classics.length, 138);
  assert.equal(yearly.length, 1754);

  // Verify every single NBA/BAA season from 1947 through 2027 is present!
  for (let yr = 1947; yr <= 2027; yr++) {
    const seasonTeams = filterTeamsCatalog(teams, { era: 'yearly', seasonYear: yr });
    assert.ok(seasonTeams.length >= 8, `Missing teams for NBA season ${yr} (found ${seasonTeams.length})`);
  }

  for (const team of teams) {
    assert.ok(team.players.length >= 7 && team.players.length <= 15, `${team.fullName} invalid roster size: ${team.players.length}`);
    assert.ok(team.overall >= 70 && team.overall <= 99, `${team.fullName} invalid team OVR: ${team.overall}`);
  }
});

test("Classic '95-'96 Bulls vs '15-'16 Warriors full-length game and 1946-47 BAA game simulate cleanly", () => {
  const teams = buildDefaultTeams();
  const bulls96 = teams.find((t) => t.id === 'hist-1996-chi');
  const warriors16 = teams.find((t) => t.id === 'hist-2016-gsw');
  const phw47 = teams.find((t) => t.id === 'hist-1947-phw');
  const bos47 = teams.find((t) => t.id === 'hist-1947-bos');

  assert.ok(bulls96 && warriors16 && phw47 && bos47);

  const g1 = simulateFullGame(bulls96, warriors16, { seed: 9616 });
  assert.equal(g1.finished, true);
  assert.equal(g1.away.players.reduce((s, p) => s + p.pts, 0), g1.away.score);
  assert.equal(g1.home.players.reduce((s, p) => s + p.pts, 0), g1.home.score);

  const g2 = simulateFullGame(phw47, bos47, { seed: 1947 });
  assert.equal(g2.finished, true);
  assert.notEqual(g2.away.score, g2.home.score);
});

test('Stronger 1995-96 Bulls statistically outperform 1995-96 expansion Grizzlies over 40 games', () => {
  const teams = buildDefaultTeams();
  const bulls96 = teams.find((t) => t.id === 'hist-1996-chi');
  const van96 = teams.find((t) => t.id === 'hist-1996-van');

  const lab = simulateMatchupLab(bulls96, van96, 40, true);
  assert.ok(lab.awayWins >= 30, `1995-96 Bulls should dominate 1995-96 Grizzlies, won ${lab.awayWins}/40`);
});

test('Tournament engine runs 32-Team 2K Classics bracket and single-season historical playoffs replay (1986 & 1947)', () => {
  const teams = buildDefaultTeams();
  const presets = getTournamentPresets(teams);

  const classicPreset = presets.find((p) => p.id === 'classic-2k-32');
  const tc = createTournament({
    name: classicPreset.name,
    teams: classicPreset.teams,
    bracketSize: classicPreset.bracketSize,
    bestOf: 3
  });
  simulateEntireTournament(tc);
  assert.ok(tc.champion && tc.mvp);

  const playoffs1986 = createHistoricalSeasonPlayoffs(teams, 1986, 5);
  simulateEntireTournament(playoffs1986);
  assert.ok(playoffs1986.champion && playoffs1986.mvp);

  const playoffs1947 = createHistoricalSeasonPlayoffs(teams, 1947, 3);
  simulateEntireTournament(playoffs1947);
  assert.ok(playoffs1947.champion);
});

test('Team chooser organizes all 30 franchises A-Z and orders every franchise season chronologically', () => {
  const teams = buildDefaultTeams();
  const groups = getFranchiseGroups();
  assert.equal(groups.franchises.length, 30);

  for (const f of groups.franchises) {
    const asc = getRostersForFranchiseOrdered(teams, f.code, { sortOrder: 'asc' });
    assert.ok(asc.alltimeTeam, `Missing All-Time team for ${f.code}`);
    assert.ok(asc.currentTeam, `Missing Current team for ${f.code}`);
    assert.ok(asc.seasons.length >= 20, `Expected full season history for ${f.code}`);

    for (let i = 1; i < asc.seasons.length; i++) {
      assert.ok(
        asc.seasons[i].seasonYear >= asc.seasons[i - 1].seasonYear,
        `Out-of-order ascending years for ${f.code}: ${asc.seasons[i - 1].seasonYear} then ${asc.seasons[i].seasonYear}`
      );
    }

    const desc = getRostersForFranchiseOrdered(teams, f.code, { sortOrder: 'desc' });
    for (let i = 1; i < desc.seasons.length; i++) {
      assert.ok(
        desc.seasons[i].seasonYear <= desc.seasons[i - 1].seasonYear,
        `Out-of-order descending years for ${f.code}: ${desc.seasons[i - 1].seasonYear} then ${desc.seasons[i].seasonYear}`
      );
    }
  }
});

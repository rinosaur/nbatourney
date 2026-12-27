/**
 * NBA 2K27 Full-Length Possession-by-Possession Game Simulation Engine
 *
 * Simulates every possession across four 12-minute NBA quarters (2,880 seconds)
 * plus unlimited 5-minute Overtime periods if tied.
 *
 * Every outcome is driven directly by the 5-on-5 on-court players' 2K27 ratings:
 * - Coaching rotations & stamina/fatigue management based on targetMin & athleticism
 * - Usage weighting from offensive skills, playmaking, hot streak ("Takeover"), and clutch rating
 * - Shot zone selection (Rim/Paint, Mid-Range, 3-Point) tailored to player tendencies
 * - Positional defender matchups + help rim protection (perD, intD, blk, stl)
 * - Turnovers & live-ball steals leading to fastbreak dunks/threes
 * - Shooting fouls, And-1s, bonus free throws, and realistic FT% from ratings.ft
 * - Offensive vs Defensive Rebound battles weighted by oreb vs dreb
 * - Assist attribution weighted by teammates' playmaking rating
 * - Shot chart coordinates (half-court normalized x, y) for live court visualization
 */

const POS_ORDER = ['PG', 'SG', 'SF', 'PF', 'C'];

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function createRng(seed) {
  if (seed === undefined || seed === null) {
    return Math.random;
  }
  let s = seed >>> 0;
  return function mulberry32() {
    s += 0x6D2B79F5;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function formatClock(secRemaining) {
  const s = Math.max(0, Math.ceil(secRemaining));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

function weightedPick(items, weights, rng) {
  let total = 0;
  for (let i = 0; i < weights.length; i++) total += Math.max(0.0001, weights[i]);
  let roll = rng() * total;
  for (let i = 0; i < items.length; i++) {
    roll -= Math.max(0.0001, weights[i]);
    if (roll <= 0) return items[i];
  }
  return items[items.length - 1];
}

function initPlayerBox(player, idx) {
  return {
    id: player.id,
    name: player.name,
    pos: player.pos,
    jersey: player.jersey,
    ovr: Number(player.ovr),
    archetype: player.archetype,
    starter: idx < 5,
    targetMin: player.targetMin || (idx < 5 ? 33 : 15),
    ratings: player.ratings,
    // Live state
    onCourt: idx < 5,
    stamina: 100,
    streak: 0, // >= 3 triggers 2K Takeover!
    takeover: false,
    // Box score stats
    secPlayed: 0,
    pts: 0,
    reb: 0,
    oreb: 0,
    dreb: 0,
    ast: 0,
    stl: 0,
    blk: 0,
    tov: 0,
    pf: 0,
    fgm: 0,
    fga: 0,
    tpm: 0,
    tpa: 0,
    ftm: 0,
    fta: 0,
    plusMinus: 0
  };
}

/**
 * Select optimal 5-man lineup respecting target minutes, stamina, foul trouble, and clutch time
 */
function updateLineup(rosterStats, period, secLeftInPeriod, scoreDiff, totalElapsedSec) {
  const isClutch = (period >= 4 && secLeftInPeriod <= 330 && Math.abs(scoreDiff) <= 16) || period > 4;
  const totalRegSec = Math.max(2880, totalElapsedSec + secLeftInPeriod);
  const foulLimit = period === 1 ? 2 : period === 2 ? 3 : period === 3 ? 4 : 5;

  // Recover stamina for bench players slightly between checks
  const scored = rosterStats.map((pl) => {
    const fouledOut = pl.pf >= 6;
    if (fouledOut) return { pl, score: -9999 };

    const desiredShare = (pl.targetMin * 60) / 2880;
    const expectedSecSoFar = desiredShare * totalElapsedSec;
    const minuteDeficit = (expectedSecSoFar - pl.secPlayed) / 60; // positive if under-played

    let score = pl.ovr * 1.35 + minuteDeficit * 4.5 + (pl.stamina - 70) * 0.48;

    if (isClutch) {
      // Best 5 closing lineup!
      score = pl.ovr * 2.4 + pl.ratings.clutch * 0.65 + (pl.targetMin >= 26 ? 22 : 0) + (pl.stamina - 60) * 0.2;
    } else if (pl.pf >= foulLimit) {
      score -= 32; // Sit players in early foul trouble
    }

    if (pl.stamina < 48 && !isClutch) {
      score -= 28;
    }

    // Small continuity bonus so players don't flicker in/out every 20 seconds
    if (pl.onCourt) score += 4.5;

    return { pl, score };
  });

  scored.sort((a, b) => b.score - a.score);

  // Pick 5 players while trying to maintain reasonable positional balance (at least 1 guard & 1 big)
  const chosen = [];
  const pool = scored.filter((x) => x.score > -5000);

  const guards = pool.filter((x) => x.pl.pos === 'PG' || x.pl.pos === 'SG');
  const bigs = pool.filter((x) => x.pl.pos === 'C' || x.pl.pos === 'PF');

  if (guards.length > 0) chosen.push(guards[0].pl);
  if (bigs.length > 0 && !chosen.includes(bigs[0].pl)) chosen.push(bigs[0].pl);

  for (const item of pool) {
    if (chosen.length >= 5) break;
    if (!chosen.includes(item.pl)) {
      chosen.push(item.pl);
    }
  }

  // Fallback if massive foul-outs happened
  if (chosen.length < 5) {
    for (const item of scored) {
      if (chosen.length >= 5) break;
      if (!chosen.includes(item.pl)) chosen.push(item.pl);
    }
  }

  for (const pl of rosterStats) {
    pl.onCourt = chosen.includes(pl);
  }
}

/**
 * Assign each offensive player a primary defender on the court by position sorting
 */
function matchDefenders(offFive, defFive) {
  const sortPos = (arr) => [...arr].sort((a, b) => POS_ORDER.indexOf(a.pos) - POS_ORDER.indexOf(b.pos));
  const oSorted = sortPos(offFive);
  const dSorted = sortPos(defFive);
  const map = new Map();
  for (let i = 0; i < oSorted.length; i++) {
    map.set(oSorted[i].id, dSorted[i] || dSorted[0]);
  }
  return map;
}

/**
 * Generate normalized half-court shot chart coordinates:
 * x in [4, 96] (baseline to halfcourt width), y in [6, 94] (sideline to sideline)
 * Basket is at x = 10, y = 50 (left basket for Away, mirrored on UI or side-specific)
 */
function generateShotCoords(zone, rng) {
  if (zone === 'rim') {
    const angle = (rng() - 0.5) * Math.PI * 0.95;
    const r = 2 + rng() * 9;
    return {
      x: Math.round(clamp(10 + Math.cos(angle) * r, 5, 22)),
      y: Math.round(clamp(50 + Math.sin(angle) * r * 1.15, 32, 68))
    };
  }
  if (zone === 'mid') {
    const angle = (rng() - 0.5) * Math.PI * 0.92;
    const r = 15 + rng() * 14;
    return {
      x: Math.round(clamp(10 + Math.cos(angle) * r, 9, 36)),
      y: Math.round(clamp(50 + Math.sin(angle) * r * 1.35, 16, 84))
    };
  }
  // 3PT arc + corners
  const cornerRoll = rng();
  if (cornerRoll < 0.24) {
    const top = rng() < 0.5;
    return {
      x: Math.round(8 + rng() * 10),
      y: top ? Math.round(7 + rng() * 4) : Math.round(89 + rng() * 4)
    };
  }
  const angle = (rng() - 0.5) * Math.PI * 0.78;
  const r = 34 + rng() * 5;
  return {
    x: Math.round(clamp(10 + Math.cos(angle) * r, 18, 46)),
    y: Math.round(clamp(50 + Math.sin(angle) * r * 1.22, 10, 90))
  };
}

function addPoints(offTeamState, defTeamState, offFive, defFive, pts) {
  offTeamState.score += pts;
  offTeamState.quarterScores[offTeamState.quarterScores.length - 1] += pts;
  for (const p of offFive) p.plusMinus += pts;
  for (const p of defFive) p.plusMinus -= pts;
}

/**
 * Create a step-by-step live game session OR run instantaneously to completion.
 */
export function createGameSession(awayTeam, homeTeam, options = {}) {
  const rng = createRng(options.seed);
  const neutralSite = Boolean(options.neutralSite);
  const homeCourtBoost = neutralSite ? 0 : 1.35; // Slight realistic NBA home-court edge (~54-56% equal teams)

  const awayState = {
    team: awayTeam,
    side: 'away',
    score: 0,
    quarterScores: [0],
    teamFoulsInPeriod: 0,
    timeouts: 7,
    players: awayTeam.players.map((pl, idx) => initPlayerBox(pl, idx))
  };

  const homeState = {
    team: homeTeam,
    side: 'home',
    score: 0,
    quarterScores: [0],
    teamFoulsInPeriod: 0,
    timeouts: 7,
    players: homeTeam.players.map((pl, idx) => initPlayerBox(pl, idx))
  };

  let period = 1;
  let secRemaining = 720; // 12:00
  let totalElapsedSec = 0;
  let subCheckTimer = 0;
  let finished = false;
  let possessionSide = rng() < 0.5 ? 'away' : 'home'; // Opening tip!

  const playByPlay = [];
  const shots = []; // { side, player, quarter, clock, zone, pts, made, x, y }
  const scoreTimeline = [{ t: 0, period: 1, away: 0, home: 0 }];
  let leadChanges = 0;
  let timesTied = 1;
  let lastLeader = null;
  let biggestLeadAway = 0;
  let biggestLeadHome = 0;

  // Opening Jump Ball using starting centers' athleticism + block/height proxy
  const awayCenter = awayState.players.find((p) => p.pos === 'C') || awayState.players[4];
  const homeCenter = homeState.players.find((p) => p.pos === 'C') || homeState.players[4];
  const tipProbAway = (awayCenter.ratings.ath + awayCenter.ratings.blk) /
    (awayCenter.ratings.ath + awayCenter.ratings.blk + homeCenter.ratings.ath + homeCenter.ratings.blk);
  possessionSide = rng() < tipProbAway ? 'away' : 'home';

  playByPlay.push({
    id: 1,
    period: 1,
    clock: '12:00',
    type: 'tipoff',
    side: possessionSide,
    awayScore: 0,
    homeScore: 0,
    text: `Tip-off at ${neutralSite ? 'Neutral Arena' : homeTeam.arena}! ${possessionSide === 'away' ? awayCenter.name : homeCenter.name} wins the opening jump ball for ${possessionSide === 'away' ? awayTeam.shortName : homeTeam.shortName}.`
  });

  function pushEvent(type, side, text, highlight = false) {
    playByPlay.push({
      id: playByPlay.length + 1,
      period,
      clock: formatClock(secRemaining),
      type,
      side,
      highlight,
      awayScore: awayState.score,
      homeScore: homeState.score,
      text
    });
  }

  function trackScoreMeta() {
    const diff = homeState.score - awayState.score;
    if (diff > biggestLeadHome) biggestLeadHome = diff;
    if (-diff > biggestLeadAway) biggestLeadAway = -diff;

    if (homeState.score === awayState.score) {
      timesTied++;
    } else {
      const currentLeader = homeState.score > awayState.score ? 'home' : 'away';
      if (lastLeader && lastLeader !== currentLeader) {
        leadChanges++;
      }
      lastLeader = currentLeader;
    }

    scoreTimeline.push({
      t: Math.round(totalElapsedSec),
      period,
      away: awayState.score,
      home: homeState.score
    });
  }

  function advanceTime(dt) {
    const actualDt = Math.min(secRemaining, dt);
    secRemaining -= actualDt;
    totalElapsedSec += actualDt;
    subCheckTimer += actualDt;

    for (const st of [awayState, homeState]) {
      for (const pl of st.players) {
        if (pl.onCourt) {
          pl.secPlayed += actualDt;
          // Stamina drain inversely proportional to athleticism
          const drainRate = (0.046 - (pl.ratings.ath - 75) * 0.00055);
          pl.stamina = clamp(pl.stamina - actualDt * Math.max(0.025, drainRate), 28, 100);
        } else {
          pl.stamina = clamp(pl.stamina + actualDt * 0.11, 28, 100);
        }
      }
    }
  }

  function shootFreeThrows(shooter, count, offState, defState, offFive, defFive) {
    let madeCount = 0;
    let lastMade = false;
    const fatiguePenalty = shooter.stamina < 60 ? (60 - shooter.stamina) * 0.18 : 0;
    const ftPct = clamp((shooter.ratings.ft - fatiguePenalty) / 100, 0.42, 0.97);

    for (let i = 0; i < count; i++) {
      shooter.fta += 1;
      const made = rng() < ftPct;
      lastMade = made;
      if (made) {
        shooter.ftm += 1;
        shooter.pts += 1;
        madeCount += 1;
        addPoints(offState, defState, offFive, defFive, 1);
      }
    }
    if (madeCount > 0) trackScoreMeta();
    return { madeCount, lastMade };
  }

  function resolveRebound(offFive, defFive) {
    // NBA average DREB% is ~75%, modified by on-court oreb vs dreb ratings
    let oSum = 0;
    let dSum = 0;
    const oWeights = offFive.map((p) => {
      const w = Math.pow(p.ratings.oreb / 70, 2.15) * (0.85 + p.ratings.ath / 400);
      oSum += w;
      return w;
    });
    const dWeights = defFive.map((p) => {
      const w = Math.pow(p.ratings.dreb / 70, 2.0) * (0.85 + p.ratings.ath / 400);
      dSum += w;
      return w;
    });

    const orebProb = clamp(0.235 * (oSum / Math.max(0.5, dSum)), 0.12, 0.38);
    if (rng() < orebProb) {
      const rebber = weightedPick(offFive, oWeights, rng);
      rebber.oreb += 1;
      rebber.reb += 1;
      return { offensive: true, player: rebber };
    }
    const rebber = weightedPick(defFive, dWeights, rng);
    rebber.dreb += 1;
    rebber.reb += 1;
    return { offensive: false, player: rebber };
  }

  /**
   * Simulate exactly ONE possession (or period boundary). Returns true when game ends.
   */
  function stepPossession(isSecondChance = false) {
    if (finished) return true;

    // Period transition check
    if (secRemaining <= 0.05) {
      if (period < 4 || awayState.score === homeState.score) {
        const prevLabel = period <= 4 ? `Q${period}` : `OT${period - 4}`;
        pushEvent('period_end', 'neutral', `End of ${prevLabel}: ${awayTeam.shortName} ${awayState.score}, ${homeTeam.shortName} ${homeState.score}.`, true);

        period += 1;
        secRemaining = period <= 4 ? 720 : 300; // 12 min quarters, 5 min OT
        awayState.quarterScores.push(0);
        homeState.quarterScores.push(0);
        awayState.teamFoulsInPeriod = 0;
        homeState.teamFoulsInPeriod = 0;

        // Quarter-break rest boost
        const restBoost = period === 3 ? 28 : 14;
        for (const st of [awayState, homeState]) {
          for (const pl of st.players) {
            pl.stamina = clamp(pl.stamina + restBoost, 35, 100);
          }
        }

        updateLineup(awayState.players, period, secRemaining, awayState.score - homeState.score, totalElapsedSec);
        updateLineup(homeState.players, period, secRemaining, homeState.score - awayState.score, totalElapsedSec);

        const nextLabel = period <= 4 ? `Quarter ${period}` : `Overtime ${period - 4}`;
        pushEvent('period_start', 'neutral', `Start of ${nextLabel}!`, period > 4);
        return false;
      } else {
        finished = true;
        const winner = awayState.score > homeState.score ? awayTeam : homeTeam;
        pushEvent('final', awayState.score > homeState.score ? 'away' : 'home',
          `FINAL BUZZER! ${winner.fullName} defeat ${winner === awayTeam ? homeTeam.fullName : awayTeam.fullName}, ${awayState.score}-${homeState.score}!`,
          true
        );
        return true;
      }
    }

    // Periodic coach substitution check (~every 75 seconds of game clock)
    if (subCheckTimer >= 75) {
      subCheckTimer = 0;
      updateLineup(awayState.players, period, secRemaining, awayState.score - homeState.score, totalElapsedSec);
      updateLineup(homeState.players, period, secRemaining, homeState.score - awayState.score, totalElapsedSec);
    }

    const offState = possessionSide === 'away' ? awayState : homeState;
    const defState = possessionSide === 'away' ? homeState : awayState;
    const offFive = offState.players.filter((p) => p.onCourt);
    const defFive = defState.players.filter((p) => p.onCourt);
    const isClutch = (period >= 4 && secRemaining <= 180 && Math.abs(awayState.score - homeState.score) <= 10) || period > 4;

    // Possession clock duration (faster pace for high-athleticism/playmaking lineups or second-chance resets)
    const avgPace = offFive.reduce((acc, p) => acc + (p.ratings.ath + p.ratings.play) / 2, 0) / 5;
    const paceFactor = (avgPace - 82) * 0.08; // positive = quicker possessions
    let possDuration = isSecondChance
      ? (5 + rng() * 8)
      : clamp(10.2 + rng() * 9.6 - paceFactor, 6.5, 23.5);

    if (secRemaining < possDuration) {
      possDuration = secRemaining;
    }
    advanceTime(possDuration);

    const defMatchups = matchDefenders(offFive, defFive);
    const rimProtector = [...defFive].sort((a, b) => (b.ratings.intD + b.ratings.blk) - (a.ratings.intD + a.ratings.blk))[0];
    const primaryBallHandler = [...offFive].sort((a, b) => b.ratings.play - a.ratings.play)[0];

    // 1. Choose primary offensive initiator/finisher weighted by star usage, offensive skill, takeover, and clutch
    const usageWeights = offFive.map((pl) => {
      const r = pl.ratings;
      const bestOff = Math.max(r.inside, r.mid, r.three);
      const meanOff = (r.inside + r.mid + r.three) / 3;
      let u = Math.pow((bestOff * 0.55 + meanOff * 0.25 + r.play * 0.20) / 72, 3.15);
      if (pl.takeover) u *= 1.32;
      if (isClutch) u *= Math.pow(r.clutch / 82, 2.2);
      if (pl.stamina < 55) u *= 0.84;
      return u;
    });

    const actor = weightedPick(offFive, usageWeights, rng);
    const defender = defMatchups.get(actor.id) || defFive[0];
    const courtEdge = offState.side === 'home' ? homeCourtBoost : -homeCourtBoost * 0.35;

    // 2. Check for Turnover / Live-Ball Steal (~12.2% base NBA TOV rate, scaled by ball-handling vs defense)
    const teamHandling = primaryBallHandler.ratings.play * 0.45 + actor.ratings.play * 0.55;
    const defStealPressure = defender.ratings.stl * 0.55 + defender.ratings.perD * 0.25 +
      (defFive.reduce((s, p) => s + p.ratings.stl, 0) / 5) * 0.20;
    const tovProb = clamp(0.118 + (defStealPressure - teamHandling) * 0.0014, 0.065, 0.195);

    if (rng() < tovProb) {
      actor.tov += 1;
      actor.streak = Math.min(0, actor.streak - 1);
      actor.takeover = false;

      // Was it a live-ball steal (~60% of turnovers)?
      if (rng() < clamp(0.54 + (defStealPressure - 75) * 0.005, 0.40, 0.74)) {
        const stealWeights = defFive.map((p) => Math.pow(p.ratings.stl / 65, 2.3) * (p.id === defender.id ? 2.1 : 1));
        const thief = weightedPick(defFive, stealWeights, rng);
        thief.stl += 1;
        pushEvent('steal', defState.side,
          `${thief.name} picks ${actor.name}'s pocket! Turnover ${offState.team.shortName}.`,
          thief.stl >= 3
        );
      } else {
        pushEvent('turnover', offState.side,
          `${actor.name} loses control out of bounds — ${offState.team.shortName} turnover.`
        );
      }
      possessionSide = defState.side;
      return false;
    }

    // 3. Non-shooting foul check (puts team closer to bonus, or 2 FTs if in bonus!)
    const nonShootFoulProb = 0.042;
    if (rng() < nonShootFoulProb) {
      defender.pf += 1;
      defState.teamFoulsInPeriod += 1;
      if (defState.teamFoulsInPeriod >= 5) {
        const { madeCount, lastMade } = shootFreeThrows(actor, 2, offState, defState, offFive, defFive);
        pushEvent('freethrow', offState.side,
          `Bonus foul on ${defender.name}. ${actor.name} hits ${madeCount} of 2 free throws.`
        );
        if (!lastMade && secRemaining > 1) {
          const reb = resolveRebound(offFive, defFive);
          if (reb.offensive) {
            pushEvent('oreb', offState.side, `${reb.player.name} skies for the offensive rebound off the missed FT!`);
            return stepPossession(true);
          }
        }
        possessionSide = defState.side;
        return false;
      }
    }

    // 4. Shot Zone Selection (Rim/Paint vs Mid-Range vs 3-Point) driven by player's real 2K ratings
    const r = actor.ratings;
    const wRim = Math.pow(Math.max(40, r.inside) / 70, 2.8) * (actor.pos === 'C' ? 1.35 : 1.0) * (isSecondChance ? 1.55 : 1.0);
    const wMid = Math.pow(Math.max(30, r.mid) / 78, 3.1) * 0.52;
    const wThree = r.three < 56 ? 0.015 : Math.pow(r.three / 74, 3.65) * 1.12;

    const zone = weightedPick(['rim', 'mid', 'three'], [wRim, wMid, wThree], rng);
    const ptsValue = zone === 'three' ? 3 : 2;
    const coords = generateShotCoords(zone, rng);

    // 5. Shooting Foul Check (highest on rim drives/post-ups, moderate on mid, rare on 3s)
    const foulDrawBase = zone === 'rim'
      ? 0.165 + (r.inside + r.ath - 160) * 0.0012
      : zone === 'mid'
        ? 0.068
        : 0.024;
    const drewShootingFoul = rng() < clamp(foulDrawBase, 0.018, 0.25);

    // 6. Block Check (if not fouled)
    if (!drewShootingFoul && zone !== 'three') {
      const blocker = (zone === 'rim' && rng() < 0.75) ? rimProtector : defender;
      const blkRating = blocker.ratings.blk * 0.72 + blocker.ratings.intD * 0.28;
      const blkProb = zone === 'rim'
        ? clamp(0.068 + (blkRating - r.inside * 0.46 - r.ath * 0.38) * 0.0021, 0.015, 0.165)
        : clamp(0.020 + (defender.ratings.blk - 70) * 0.001, 0.005, 0.055);

      if (rng() < blkProb) {
        actor.fga += 1;
        blocker.blk += 1;
        shots.push({
          side: offState.side,
          player: actor.name,
          quarter: period,
          clock: formatClock(secRemaining),
          zone,
          pts: ptsValue,
          made: false,
          blocked: true,
          x: coords.x,
          y: coords.y
        });

        const reb = resolveRebound(offFive, defFive);
        pushEvent('block', defState.side,
          `REJECTED BY ${blocker.name.toUpperCase()}! Swats ${actor.name}'s ${zone === 'rim' ? 'layup attempt' : 'jumper'}; ${reb.player.name} corrals the loose ball.`,
          true
        );
        if (reb.offensive && secRemaining > 1.5) {
          return stepPossession(true);
        }
        possessionSide = defState.side;
        return false;
      }
    }

    // 7. Shot Make Probability Calculation
    const fatigueDrop = actor.stamina < 62 ? (62 - actor.stamina) * 0.22 : 0;
    const takeoverBoost = actor.takeover ? 4.5 : actor.streak <= -3 ? -2.2 : 0;
    const clutchDelta = isClutch ? (r.clutch - 82) * 0.22 : 0;
    // Good floor spacing & playmaking boosts teammate shot quality
    const spacingAvg = offFive.reduce((s, p) => s + p.ratings.three, 0) / 5;
    const playmakingCreation = (primaryBallHandler.ratings.play - 80) * 0.16 + (spacingAvg - 76) * 0.12;

    let makeProb = 0.45;
    if (zone === 'rim') {
      const offSkill = r.inside * 0.78 + r.ath * 0.22 + takeoverBoost + clutchDelta + courtEdge + playmakingCreation - fatigueDrop;
      const defContest = defender.ratings.intD * 0.42 + rimProtector.ratings.intD * 0.43 + rimProtector.ratings.blk * 0.15;
      makeProb = clamp(0.615 + (offSkill - defContest) * 0.0046, 0.40, 0.82);
    } else if (zone === 'mid') {
      const offSkill = r.mid * 0.86 + r.play * 0.14 + takeoverBoost + clutchDelta + courtEdge + playmakingCreation * 0.8 - fatigueDrop;
      const defContest = defender.ratings.perD * 0.75 + defender.ratings.intD * 0.25;
      makeProb = clamp(0.435 + (offSkill - defContest) * 0.0042, 0.26, 0.62);
    } else {
      const offSkill = r.three * 0.90 + r.play * 0.10 + takeoverBoost * 0.85 + clutchDelta + courtEdge + playmakingCreation - fatigueDrop;
      const defContest = defender.ratings.perD * 0.88 + defender.ratings.ath * 0.12;
      makeProb = clamp(0.362 + (offSkill - defContest) * 0.0036, 0.21, 0.51);
    }

    if (drewShootingFoul) {
      defender.pf += 1;
      defState.teamFoulsInPeriod += 1;
      // And-1 chance (~24% on rim fouls, ~12% on mid, ~5% on 3PT fouls scaled by makeProb)
      const andOneProb = makeProb * (zone === 'rim' ? 0.36 : zone === 'mid' ? 0.22 : 0.12);
      if (rng() < andOneProb) {
        // AND-ONE!
        actor.fga += 1;
        actor.fgm += 1;
        if (zone === 'three') {
          actor.tpa += 1;
          actor.tpm += 1;
        }
        actor.pts += ptsValue;
        actor.streak = Math.max(1, actor.streak + 1);
        if (actor.streak >= 3) actor.takeover = true;
        addPoints(offState, defState, offFive, defFive, ptsValue);
        trackScoreMeta();

        shots.push({
          side: offState.side,
          player: actor.name,
          quarter: period,
          clock: formatClock(secRemaining),
          zone,
          pts: ptsValue,
          made: true,
          x: coords.x,
          y: coords.y
        });

        // Possible assist on And-1
        const teammates = offFive.filter((p) => p.id !== actor.id);
        let astText = '';
        if (teammates.length > 0 && rng() < 0.52) {
          const passer = weightedPick(teammates, teammates.map((p) => Math.pow(p.ratings.play / 65, 2.8)), rng);
          passer.ast += 1;
          astText = ` (AST: ${passer.name})`;
        }

        const { madeCount, lastMade } = shootFreeThrows(actor, 1, offState, defState, offFive, defFive);
        pushEvent('and1', offState.side,
          `AND-ONE! ${actor.name} finishes through ${defender.name}'s foul${astText} and ${madeCount === 1 ? 'converts the bonus FT!' : 'misses the bonus FT.'}`,
          true
        );

        if (!lastMade && secRemaining > 1) {
          const reb = resolveRebound(offFive, defFive);
          if (reb.offensive) {
            return stepPossession(true);
          }
        }
        possessionSide = defState.side;
        return false;
      } else {
        // Missed through foul -> goes to line for 2 or 3 FTs (does not count as FGA in NBA rules!)
        const { madeCount, lastMade } = shootFreeThrows(actor, ptsValue, offState, defState, offFive, defFive);
        pushEvent('freethrow', offState.side,
          `Shooting foul on ${defender.name}. ${actor.name} goes ${madeCount}-for-${ptsValue} at the line.`
        );
        if (!lastMade && secRemaining > 1) {
          const reb = resolveRebound(offFive, defFive);
          if (reb.offensive) {
            pushEvent('oreb', offState.side, `${reb.player.name} grabs the offensive board off the missed free throw!`);
            return stepPossession(true);
          }
        }
        possessionSide = defState.side;
        return false;
      }
    }

    // Standard Field Goal Attempt
    actor.fga += 1;
    if (zone === 'three') actor.tpa += 1;
    const made = rng() < makeProb;

    shots.push({
      side: offState.side,
      player: actor.name,
      quarter: period,
      clock: formatClock(secRemaining),
      zone,
      pts: ptsValue,
      made,
      x: coords.x,
      y: coords.y
    });

    if (made) {
      actor.fgm += 1;
      if (zone === 'three') actor.tpm += 1;
      actor.pts += ptsValue;
      actor.streak = Math.max(1, actor.streak + 1);
      const justActivatedTakeover = !actor.takeover && actor.streak >= 3;
      if (actor.streak >= 3) actor.takeover = true;

      addPoints(offState, defState, offFive, defFive, ptsValue);
      trackScoreMeta();

      // Assist Attribution (~62% of NBA made FGs are assisted; higher on 3s & rim cuts, lower on high-playmaker iso mids)
      const teammates = offFive.filter((p) => p.id !== actor.id);
      const teamPlaySum = teammates.reduce((s, p) => s + p.ratings.play, 0) / Math.max(1, teammates.length);
      const isoTendency = (actor.ratings.play - 80) * 0.005;
      const astProb = clamp(
        (zone === 'three' ? 0.74 : zone === 'rim' ? 0.59 : 0.45) + (teamPlaySum - 75) * 0.004 - isoTendency,
        0.28,
        0.86
      );

      let astText = '';
      if (teammates.length > 0 && rng() < astProb) {
        const passer = weightedPick(teammates, teammates.map((p) => Math.pow(p.ratings.play / 65, 3.0)), rng);
        passer.ast += 1;
        astText = ` (assist: ${passer.name})`;
      }

      const shotDesc = zone === 'three'
        ? (rng() < 0.45 ? 'drains a deep three-pointer' : 'buries the catch-and-shoot triple')
        : zone === 'mid'
          ? (rng() < 0.5 ? 'nails the pull-up mid-range jumper' : 'hits the turnaround fadeaway')
          : (actor.ratings.ath >= 87 && rng() < 0.52 ? 'throws down a thunderous slam' : 'finishes crafty at the rim');

      const takeoverTag = justActivatedTakeover ? ' [2K TAKEOVER ACTIVATED]' : '';
      pushEvent(
        zone === 'three' ? 'three_made' : 'fg_made',
        offState.side,
        `${actor.name} ${shotDesc}${astText}!${takeoverTag}`,
        zone === 'three' || isClutch || justActivatedTakeover
      );

      possessionSide = defState.side;
      return false;
    } else {
      // Missed Field Goal -> Rebound Battle
      actor.streak = Math.min(0, actor.streak - 1);
      if (actor.streak <= -1) actor.takeover = false;

      const reb = resolveRebound(offFive, defFive);
      const zoneWord = zone === 'three' ? 'three-pointer' : zone === 'mid' ? 'mid-range jumper' : 'driving layup';

      if (reb.offensive && secRemaining > 1.5) {
        pushEvent('oreb', offState.side,
          `${actor.name} misses the ${zoneWord}; ${reb.player.name} crashes the glass for the offensive rebound!`
        );
        return stepPossession(true);
      } else {
        pushEvent('miss', offState.side,
          `${actor.name} misses the ${zoneWord}; defensive rebound ${reb.player.name}.`
        );
        possessionSide = defState.side;
        return false;
      }
    }
  }

  function computeTeamTotals(st) {
    const t = {
      pts: st.score,
      reb: 0,
      oreb: 0,
      dreb: 0,
      ast: 0,
      stl: 0,
      blk: 0,
      tov: 0,
      pf: 0,
      fgm: 0,
      fga: 0,
      tpm: 0,
      tpa: 0,
      ftm: 0,
      fta: 0
    };
    for (const p of st.players) {
      t.reb += p.reb;
      t.oreb += p.oreb;
      t.dreb += p.dreb;
      t.ast += p.ast;
      t.stl += p.stl;
      t.blk += p.blk;
      t.tov += p.tov;
      t.pf += p.pf;
      t.fgm += p.fgm;
      t.fga += p.fga;
      t.tpm += p.tpm;
      t.tpa += p.tpa;
      t.ftm += p.ftm;
      t.fta += p.fta;
    }
    t.fgPct = t.fga > 0 ? ((t.fgm / t.fga) * 100).toFixed(1) : '0.0';
    t.tpPct = t.tpa > 0 ? ((t.tpm / t.tpa) * 100).toFixed(1) : '0.0';
    t.ftPct = t.fta > 0 ? ((t.ftm / t.fta) * 100).toFixed(1) : '0.0';
    return t;
  }

  function computePlayerOfTheGame() {
    const winningState = awayState.score >= homeState.score ? awayState : homeState;
    let best = null;
    let bestGmSc = -999;

    for (const st of [awayState, homeState]) {
      const winBonus = st === winningState ? 5.5 : 0;
      for (const p of st.players) {
        // John Hollinger Game Score formula + win bonus
        const gmSc = p.pts + 0.4 * p.fgm - 0.7 * p.fga - 0.4 * (p.fta - p.ftm) +
          0.7 * p.oreb + 0.3 * p.dreb + p.stl + 0.7 * p.ast + 0.7 * p.blk - 0.4 * p.pf - p.tov + winBonus;
        if (gmSc > bestGmSc) {
          bestGmSc = gmSc;
          best = {
            ...p,
            min: Math.round(p.secPlayed / 60),
            teamId: st.team.id,
            teamName: st.team.fullName,
            teamShort: st.team.shortName,
            teamColor: st.team.color,
            gameScore: Number((gmSc - winBonus).toFixed(1))
          };
        }
      }
    }
    return best;
  }

  function getSnapshot() {
    return {
      finished,
      period,
      periodLabel: finished
        ? (period > 4 ? `FINAL/${period - 4 > 1 ? `${period - 4}` : ''}OT` : 'FINAL')
        : (period <= 4 ? `Q${period}` : `OT${period - 4}`),
      clock: formatClock(secRemaining),
      secRemaining,
      possessionSide,
      away: {
        team: awayTeam,
        score: awayState.score,
        quarterScores: [...awayState.quarterScores],
        teamFouls: awayState.teamFoulsInPeriod,
        totals: computeTeamTotals(awayState),
        players: awayState.players.map((p) => ({
          ...p,
          min: Math.round(p.secPlayed / 60)
        }))
      },
      home: {
        team: homeTeam,
        score: homeState.score,
        quarterScores: [...homeState.quarterScores],
        teamFouls: homeState.teamFoulsInPeriod,
        totals: computeTeamTotals(homeState),
        players: homeState.players.map((p) => ({
          ...p,
          min: Math.round(p.secPlayed / 60)
        }))
      },
      meta: {
        leadChanges,
        timesTied,
        biggestLeadAway,
        biggestLeadHome,
        arena: neutralSite ? '2K27 Championship Neutral Court' : homeTeam.arena
      },
      potg: finished ? computePlayerOfTheGame() : null,
      winnerSide: finished ? (awayState.score > homeState.score ? 'away' : 'home') : null,
      winnerTeam: finished ? (awayState.score > homeState.score ? awayTeam : homeTeam) : null,
      playByPlay,
      shots,
      scoreTimeline
    };
  }

  function runToQuarterEnd() {
    const startPeriod = period;
    let safety = 0;
    while (!finished && period === startPeriod && safety < 400) {
      stepPossession(false);
      safety++;
    }
    return getSnapshot();
  }

  function runToEnd() {
    let safety = 0;
    while (!finished && safety < 2000) {
      stepPossession(false);
      safety++;
    }
    return getSnapshot();
  }

  return {
    stepPossession,
    runToQuarterEnd,
    runToEnd,
    getSnapshot
  };
}

/**
 * Convenience function to simulate a full 48-minute (+OT) NBA 2K27 game immediately
 */
export function simulateFullGame(awayTeam, homeTeam, options = {}) {
  const session = createGameSession(awayTeam, homeTeam, options);
  return session.runToEnd();
}

/**
 * Run an N-game Monte Carlo matchup laboratory between two teams to find true win probability & average player lines
 */
export function simulateMatchupLab(awayTeam, homeTeam, numGames = 100, neutralSite = false) {
  let awayWins = 0;
  let homeWins = 0;
  let awayPtsTotal = 0;
  let homePtsTotal = 0;
  let otGames = 0;
  let closestGame = null;
  let blowoutGame = null;

  const awayPlayerTotals = new Map();
  const homePlayerTotals = new Map();

  for (const p of awayTeam.players) awayPlayerTotals.set(p.id, { name: p.name, pos: p.pos, ovr: p.ovr, pts: 0, reb: 0, ast: 0, stl: 0, blk: 0, fgm: 0, fga: 0, tpm: 0, tpa: 0 });
  for (const p of homeTeam.players) homePlayerTotals.set(p.id, { name: p.name, pos: p.pos, ovr: p.ovr, pts: 0, reb: 0, ast: 0, stl: 0, blk: 0, fgm: 0, fga: 0, tpm: 0, tpa: 0 });

  for (let g = 0; g < numGames; g++) {
    // Alternate home/away if not neutral so comparison is fair, or respect home court if requested
    const result = simulateFullGame(awayTeam, homeTeam, { neutralSite });
    if (result.winnerSide === 'away') awayWins++;
    else homeWins++;

    awayPtsTotal += result.away.score;
    homePtsTotal += result.home.score;
    if (result.period > 4) otGames++;

    const margin = Math.abs(result.away.score - result.home.score);
    if (!closestGame || margin < closestGame.margin) {
      closestGame = { margin, awayScore: result.away.score, homeScore: result.home.score, potg: result.potg?.name };
    }
    if (!blowoutGame || margin > blowoutGame.margin) {
      blowoutGame = { margin, awayScore: result.away.score, homeScore: result.home.score, potg: result.potg?.name };
    }

    for (const pl of result.away.players) {
      const acc = awayPlayerTotals.get(pl.id);
      if (acc) {
        acc.pts += pl.pts; acc.reb += pl.reb; acc.ast += pl.ast; acc.stl += pl.stl; acc.blk += pl.blk;
        acc.fgm += pl.fgm; acc.fga += pl.fga; acc.tpm += pl.tpm; acc.tpa += pl.tpa;
      }
    }
    for (const pl of result.home.players) {
      const acc = homePlayerTotals.get(pl.id);
      if (acc) {
        acc.pts += pl.pts; acc.reb += pl.reb; acc.ast += pl.ast; acc.stl += pl.stl; acc.blk += pl.blk;
        acc.fgm += pl.fgm; acc.fga += pl.fga; acc.tpm += pl.tpm; acc.tpa += pl.tpa;
      }
    }
  }

  const formatAvgs = (map) => [...map.values()]
    .map((x) => ({
      ...x,
      ppg: (x.pts / numGames).toFixed(1),
      rpg: (x.reb / numGames).toFixed(1),
      apg: (x.ast / numGames).toFixed(1),
      spg: (x.stl / numGames).toFixed(1),
      bpg: (x.blk / numGames).toFixed(1),
      fgPct: x.fga > 0 ? ((x.fgm / x.fga) * 100).toFixed(1) : '0.0',
      tpPct: x.tpa > 0 ? ((x.tpm / x.tpa) * 100).toFixed(1) : '0.0'
    }))
    .sort((a, b) => Number(b.ppg) - Number(a.ppg));

  return {
    numGames,
    awayWins,
    homeWins,
    awayWinPct: ((awayWins / numGames) * 100).toFixed(1),
    homeWinPct: ((homeWins / numGames) * 100).toFixed(1),
    avgAwayScore: (awayPtsTotal / numGames).toFixed(1),
    avgHomeScore: (homePtsTotal / numGames).toFixed(1),
    otGames,
    closestGame,
    blowoutGame,
    awayAverages: formatAvgs(awayPlayerTotals),
    homeAverages: formatAvgs(homePlayerTotals)
  };
}

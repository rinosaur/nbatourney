// Official metadata for all 30 NBA franchises (used for both Current 2K27 and All-Time 2K27 teams)
export const FRANCHISES = [
  // EASTERN CONFERENCE - ATLANTIC
  { code: 'BOS', city: 'Boston', name: 'Celtics', conf: 'East', div: 'Atlantic', color: '#007A33', altColor: '#BA9653', arena: 'TD Garden' },
  { code: 'BKN', city: 'Brooklyn', name: 'Nets', conf: 'East', div: 'Atlantic', color: '#2A2E35', altColor: '#FFFFFF', arena: 'Barclays Center' },
  { code: 'NYK', city: 'New York', name: 'Knicks', conf: 'East', div: 'Atlantic', color: '#006BB6', altColor: '#F58426', arena: 'Madison Square Garden' },
  { code: 'PHI', city: 'Philadelphia', name: '76ers', conf: 'East', div: 'Atlantic', color: '#006BB6', altColor: '#ED174C', arena: 'Wells Fargo Center' },
  { code: 'TOR', city: 'Toronto', name: 'Raptors', conf: 'East', div: 'Atlantic', color: '#CE1141', altColor: '#A1A1A4', arena: 'Scotiabank Arena' },

  // EASTERN CONFERENCE - CENTRAL
  { code: 'CHI', city: 'Chicago', name: 'Bulls', conf: 'East', div: 'Central', color: '#CE1141', altColor: '#111111', arena: 'United Center' },
  { code: 'CLE', city: 'Cleveland', name: 'Cavaliers', conf: 'East', div: 'Central', color: '#860038', altColor: '#FDBB30', arena: 'Rocket Arena' },
  { code: 'DET', city: 'Detroit', name: 'Pistons', conf: 'East', div: 'Central', color: '#C8102E', altColor: '#1D42BA', arena: 'Little Caesars Arena' },
  { code: 'IND', city: 'Indiana', name: 'Pacers', conf: 'East', div: 'Central', color: '#002D62', altColor: '#FDBB30', arena: 'Gainbridge Fieldhouse' },
  { code: 'MIL', city: 'Milwaukee', name: 'Bucks', conf: 'East', div: 'Central', color: '#00471B', altColor: '#EEE1C6', arena: 'Fiserv Forum' },

  // EASTERN CONFERENCE - SOUTHEAST
  { code: 'ATL', city: 'Atlanta', name: 'Hawks', conf: 'East', div: 'Southeast', color: '#E03A3E', altColor: '#C1D32F', arena: 'State Farm Arena' },
  { code: 'CHA', city: 'Charlotte', name: 'Hornets', conf: 'East', div: 'Southeast', color: '#00788C', altColor: '#1D1160', arena: 'Spectrum Center' },
  { code: 'MIA', city: 'Miami', name: 'Heat', conf: 'East', div: 'Southeast', color: '#98002E', altColor: '#F9A01B', arena: 'Kaseya Center' },
  { code: 'ORL', city: 'Orlando', name: 'Magic', conf: 'East', div: 'Southeast', color: '#0077C0', altColor: '#C4CED4', arena: 'Kia Center' },
  { code: 'WAS', city: 'Washington', name: 'Wizards', conf: 'East', div: 'Southeast', color: '#002B5C', altColor: '#E31837', arena: 'Capital One Arena' },

  // WESTERN CONFERENCE - NORTHWEST
  { code: 'DEN', city: 'Denver', name: 'Nuggets', conf: 'West', div: 'Northwest', color: '#0E2240', altColor: '#FEC524', arena: 'Ball Arena' },
  { code: 'MIN', city: 'Minnesota', name: 'Timberwolves', conf: 'West', div: 'Northwest', color: '#0C2340', altColor: '#78BE20', arena: 'Target Center' },
  { code: 'OKC', city: 'Oklahoma City', name: 'Thunder', conf: 'West', div: 'Northwest', color: '#007AC1', altColor: '#EF3B24', arena: 'Paycom Center' },
  { code: 'POR', city: 'Portland', name: 'Trail Blazers', conf: 'West', div: 'Northwest', color: '#E03A3E', altColor: '#C4CED4', arena: 'Moda Center' },
  { code: 'UTA', city: 'Utah', name: 'Jazz', conf: 'West', div: 'Northwest', color: '#3E2680', altColor: '#79A3DC', arena: 'Delta Center' },

  // WESTERN CONFERENCE - PACIFIC
  { code: 'GSW', city: 'Golden State', name: 'Warriors', conf: 'West', div: 'Pacific', color: '#1D428A', altColor: '#FFC72C', arena: 'Chase Center' },
  { code: 'LAC', city: 'LA', name: 'Clippers', conf: 'West', div: 'Pacific', color: '#C8102E', altColor: '#1D428A', arena: 'Intuit Dome' },
  { code: 'LAL', city: 'Los Angeles', name: 'Lakers', conf: 'West', div: 'Pacific', color: '#552583', altColor: '#FDB927', arena: 'Crypto.com Arena' },
  { code: 'PHX', city: 'Phoenix', name: 'Suns', conf: 'West', div: 'Pacific', color: '#1D1160', altColor: '#E56020', arena: 'Footprint Center' },
  { code: 'SAC', city: 'Sacramento', name: 'Kings', conf: 'West', div: 'Pacific', color: '#5A2D81', altColor: '#63727A', arena: 'Golden 1 Center' },

  // WESTERN CONFERENCE - SOUTHWEST
  { code: 'DAL', city: 'Dallas', name: 'Mavericks', conf: 'West', div: 'Southwest', color: '#00538C', altColor: '#B8C4CA', arena: 'American Airlines Center' },
  { code: 'HOU', city: 'Houston', name: 'Rockets', conf: 'West', div: 'Southwest', color: '#CE1141', altColor: '#C4CED4', arena: 'Toyota Center' },
  { code: 'MEM', city: 'Memphis', name: 'Grizzlies', conf: 'West', div: 'Southwest', color: '#5D76A9', altColor: '#12173F', arena: 'FedExForum' },
  { code: 'NOP', city: 'New Orleans', name: 'Pelicans', conf: 'West', div: 'Southwest', color: '#0C2340', altColor: '#C8102E', arena: 'Smoothie King Center' },
  { code: 'SAS', city: 'San Antonio', name: 'Spurs', conf: 'West', div: 'Southwest', color: '#272B30', altColor: '#C4CED4', arena: 'Frost Bank Center' }
];

/**
 * Helper to create a detailed NBA 2K27 player entry
 * stats array order:
 * [inside, mid, three, ft, play, perD, intD, stl, blk, oreb, dreb, ath, clutch, targetMin]
 */
export function p(name, pos, jersey, ovr, archetype, stats, era = '') {
  const [inside, mid, three, ft, play, perD, intD, stl, blk, oreb, dreb, ath, clutch, targetMin] = stats;
  const badges = Math.max(0, Math.round((ovr - 72) * 1.6 + (clutch > 90 ? 6 : 0)));
  return {
    id: `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${ovr}-${pos.toLowerCase()}`,
    name,
    pos,
    jersey,
    ovr,
    archetype,
    era,
    badges,
    targetMin,
    ratings: {
      inside,
      mid,
      three,
      ft,
      play,
      perD,
      intD,
      stl,
      blk,
      oreb,
      dreb,
      ath,
      clutch
    }
  };
}

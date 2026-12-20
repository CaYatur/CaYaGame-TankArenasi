/* Tank Arenası: oyun verisi. Sınıflar, güçlendiriciler, kipler ve haritalar. */
(function (root) {
  'use strict';
  var TA = root.TA || (root.TA = {});

  var TILE = 40;
  /** Karo türleri. */
  var T = { FLOOR: 0, STEEL: 1, BRICK: 2, CRATE: 3, WATER: 4, BUSH: 5 };
  var TILE_HP = { 2: 4, 3: 1 };
  /** Mermiyi durduran karolar ve tankı durduran karolar. */
  var BULLET_SOLID = [false, true, true, true, false, false];
  var TANK_SOLID = [false, true, true, true, true, false];

  /**
   * Tank sınıfları. hız px/sn, dönüş rad/sn, ateş aralığı sn, mermi hızı px/sn.
   * Değerler testlerle ve botlarla dengelendi: hiçbir sınıf her durumda üstün değil.
   */
  var CLASSES = {
    scout: {
      id: 'scout', hp: 70, speed: 178, turn: 5.6, radius: 14, fire: 0.24, bulletSpeed: 440, damage: 15, bulletR: 3.6,
      bounces: 1, wallDamage: 1, recoil: 2, ability: 'dash', abilityCd: 5, color: 0,
    },
    striker: {
      id: 'striker', hp: 100, speed: 140, turn: 4.3, radius: 15, fire: 0.5, bulletSpeed: 410, damage: 25, bulletR: 4.6,
      bounces: 1, wallDamage: 1, recoil: 3, ability: 'salvo', abilityCd: 7,
    },
    bastion: {
      id: 'bastion', hp: 165, speed: 106, turn: 3.0, radius: 18, fire: 0.82, bulletSpeed: 360, damage: 42, bulletR: 6.5,
      bounces: 0, wallDamage: 3, recoil: 5, ability: 'shield', abilityCd: 9, splash: 34,
    },
    ricochet: {
      id: 'ricochet', hp: 100, speed: 138, turn: 4.0, radius: 15, fire: 0.44, bulletSpeed: 480, damage: 25, bulletR: 4.2,
      bounces: 3, wallDamage: 1, recoil: 2, ability: 'mine', abilityCd: 6, maxMines: 3, bounceBoost: 0.25,
    },
  };
  var CLASS_IDS = ['scout', 'striker', 'bastion', 'ricochet'];

  /** Güçlendiriciler: süre sn (0 = anında). */
  var POWERUPS = {
    repair: { id: 'repair', time: 0, heal: 55 },
    speed: { id: 'speed', time: 8, mult: 1.45 },
    rapid: { id: 'rapid', time: 8, mult: 0.5 },
    spread: { id: 'spread', time: 8 },
    bounce: { id: 'bounce', time: 10, add: 2 },
    shield: { id: 'shield', time: 4 },
    heavy: { id: 'heavy', time: 8, mult: 1.5 },
  };
  var POWERUP_IDS = ['repair', 'speed', 'rapid', 'spread', 'bounce', 'shield', 'heavy'];

  var MODES = {
    ffa: { id: 'ffa', teams: false, limits: [10, 15, 25], defLimit: 15, time: 300 },
    team: { id: 'team', teams: true, limits: [20, 30, 50], defLimit: 30, time: 360 },
    zone: { id: 'zone', teams: true, limits: [60, 100, 150], defLimit: 100, time: 420 },
    waves: { id: 'waves', teams: true, coop: true, limits: [0], defLimit: 0, time: 0 },
  };
  var MODE_IDS = ['ffa', 'team', 'zone', 'waves'];

  var DIFFICULTY = {
    easy: { react: 0.55, aimErr: 0.26, lead: 0.2, bank: false, dodge: 0.15, fireRate: 1.6, sight: 7 },
    normal: { react: 0.32, aimErr: 0.12, lead: 0.7, bank: false, dodge: 0.45, fireRate: 1.15, sight: 10 },
    hard: { react: 0.16, aimErr: 0.05, lead: 1, bank: true, dodge: 0.8, fireRate: 1, sight: 14 },
  };

  /**
   * Haritalar: sol yarı (15 sütun) yazılır, sağ yarı aynalanarak üretilir; iki takım için eşit olsun.
   * # çelik (kırılmaz, mermi seker)  B tuğla (kırılır)  C sandık (kırılır, güçlendirici düşürebilir)
   * ~ su (tank geçemez, mermi geçer)  * çalı (içindeki tank görünmez)  . zemin
   * R kırmızı takım doğuş noktası (aynada mavi)  P güçlendirici noktası  Z bölge işareti
   */
  var MAP_SRC = {
    foundry: {
      id: 'foundry', theme: 'foundry',
      left: [
        '###############',
        '#R...*...#.....',
        '#.R..*...#..C..',
        '#...##.......BB',
        '#*..##..BBB....',
        '#*......B......',
        '#....C..B..##..',
        '###.....P..##..',
        '#...BB.........',
        '#...BB..##..C.Z',
        '#...BB..##..C..',
        '#...BB.........',
        '###.....P..##..',
        '#....C..B..##..',
        '#*......B......',
        '#*..##..BBB....',
        '#...##.......BB',
        '#.R..*...#..C..',
        '#R...*...#.....',
        '###############',
      ],
    },
    canyon: {
      id: 'canyon', theme: 'canyon',
      left: [
        '###############',
        '#R..**.....#...',
        '#...**..#..#..P',
        '#.......#......',
        '#..BBB..#...**.',
        '#..B.......#**.',
        '#..B..~~...#...',
        '#.....~~.......',
        '#R.......BBB...',
        '###..C...B...Z.',
        '###..C...B.....',
        '#R.......BBB...',
        '#.....~~.......',
        '#..B..~~...#...',
        '#..B.......#**.',
        '#..BBB..#...**.',
        '#.......#......',
        '#...**..#..#..P',
        '#R..**.....#...',
        '###############',
      ],
    },
    harbor: {
      id: 'harbor', theme: 'harbor',
      left: [
        '###############',
        '#R.....C...#...',
        '#..##.....#.P..',
        '#..##..BB......',
        '#......BB..CC..',
        '#~~~~.~~~~~..~~',
        '#...........*..',
        '#.R..BB.....*..',
        '#....BB..##....',
        '#.C......##..Z.',
        '#.C......##....',
        '#....BB..##....',
        '#.R..BB.....*..',
        '#...........*..',
        '#~~~~.~~~~~..~~',
        '#......BB..CC..',
        '#..##..BB......',
        '#..##.....#.P..',
        '#R.....C...#...',
        '###############',
      ],
    },
    mirror: {
      id: 'mirror', theme: 'mirror',
      left: [
        '###############',
        '#R............#',
        '#..#....#......',
        '#.....P.....#..',
        '#..#....#....C.',
        '#.........##...',
        '#.##..#........',
        '#......*..#..C.',
        '#R.#...*.......',
        '#..#.....##..Z.',
        '#..#.....##....',
        '#R.#...*.......',
        '#......*..#..C.',
        '#.##..#........',
        '#.........##...',
        '#..#....#....C.',
        '#.....P.....#..',
        '#..#....#......',
        '#R............#',
        '###############',
      ],
    },
  };
  var MAP_IDS = ['foundry', 'canyon', 'harbor', 'mirror'];

  /** Sol yarıdan tam haritayı üretir: karo dizisi, doğuş ve güçlendirici noktaları, bölge merkezi. */
  function buildMap(id) {
    var src = MAP_SRC[id] || MAP_SRC.foundry;
    var rows = src.left.map(function (l) {
      var right = l.split('').reverse().map(function (c) { return c === 'R' ? 'b' : c; }).join('');
      return l + right;
    });
    var h = rows.length, w = rows[0].length;
    var tiles = new Uint8Array(w * h);
    var spawns = [[], []]; var pads = []; var zx = 0, zy = 0, zn = 0;
    for (var y = 0; y < h; y++) {
      for (var x = 0; x < w; x++) {
        var c = rows[y][x]; var i = y * w + x; var cx = (x + 0.5) * TILE, cy = (y + 0.5) * TILE;
        var t = T.FLOOR;
        if (c === '#') t = T.STEEL; else if (c === 'B') t = T.BRICK; else if (c === 'C') t = T.CRATE;
        else if (c === '~') t = T.WATER; else if (c === '*') t = T.BUSH;
        else if (c === 'R') spawns[0].push({ x: cx, y: cy, a: 0 });
        else if (c === 'b') spawns[1].push({ x: cx, y: cy, a: Math.PI });
        else if (c === 'P') pads.push({ x: cx, y: cy });
        else if (c === 'Z') { zx += cx; zy += cy; zn++; }
        tiles[i] = t;
      }
    }
    return {
      id: src.id, theme: src.theme, w: w, h: h, rows: rows, tiles: tiles, spawns: spawns, pads: pads,
      zone: zn ? { x: zx / zn, y: zy / zn, r: 78 } : { x: w * TILE / 2, y: h * TILE / 2, r: 78 },
      width: w * TILE, height: h * TILE,
    };
  }

  /** Görsel kimlik: CaYaDev kırmızısı ve lacivert. Herkes-tek kipinde her oyuncuya ayrı renk. */
  var COLORS = {
    team: ['#ef4444', '#60a5fa'],
    teamDark: ['#7f1d1d', '#1e3a8a'],
    ffa: ['#ef4444', '#60a5fa', '#34d399', '#fbbf24', '#c084fc', '#f472b6', '#22d3ee', '#fb923c'],
    ffaDark: ['#7f1d1d', '#1e3a8a', '#065f46', '#78350f', '#581c87', '#831843', '#155e75', '#7c2d12'],
  };

  var ACHIEVEMENTS = ['first-blood', 'first-win', 'ricochet-kill', 'wall-breaker', 'triple', 'untouchable', 'wave-5', 'wave-10', 'all-classes', 'online-win', 'zone-hold', 'collector'];

  TA.D = {
    TILE: TILE, T: T, TILE_HP: TILE_HP, BULLET_SOLID: BULLET_SOLID, TANK_SOLID: TANK_SOLID,
    CLASSES: CLASSES, CLASS_IDS: CLASS_IDS, POWERUPS: POWERUPS, POWERUP_IDS: POWERUP_IDS,
    MODES: MODES, MODE_IDS: MODE_IDS, DIFFICULTY: DIFFICULTY, MAP_SRC: MAP_SRC, MAP_IDS: MAP_IDS,
    buildMap: buildMap, COLORS: COLORS, ACHIEVEMENTS: ACHIEVEMENTS,
  };
  if (typeof module === 'object' && module.exports) module.exports = TA;
})(typeof window !== 'undefined' ? window : globalThis);

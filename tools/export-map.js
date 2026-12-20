'use strict';
// Haritayı kapak üreticisi (make-art.py) için JSON olarak yazar: node tools/export-map.js foundry > foundry.json
const TA = require('../js/util.js'); require('../js/data.js');
const m = TA.D.buildMap(process.argv[2] || 'foundry');
process.stdout.write(JSON.stringify({ w: m.w, h: m.h, tiles: Array.from(m.tiles), sp: m.spawns, pads: m.pads, zone: m.zone }));

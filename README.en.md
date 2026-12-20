Player guide: [ABOUT.en.md](ABOUT.en.md) · [ABOUT.tr.md](ABOUT.tr.md)

# Tank Arena

Fast top-down tank battles. Shells bounce off steel walls, bricks and crates break, bushes hide you. Play alone against bots, team up with friends, or join online rooms for up to 8 players.

## Highlights

- **4 tank classes:** Scout (fastest, dash), Striker (balanced, five-shell salvo), Bastion (heavy armor, splash damage, shield), Ricochet (shells bounce three times and hit harder after every bounce, mines).
- **7 power-ups:** repair, speed, rapid fire, triple shot, extra bounce, shield, heavy shells.
- **A living arena:** bouncy steel walls, breakable bricks and crates (crates may drop power-ups), water that stops tanks but not shells, bushes that hide whoever is inside. Two shells that meet destroy each other.
- **4 maps:** Foundry, Red Canyon, Harbor, Mirror Hall. All mirrored so both teams get the same layout.
- **4 modes:** Free for all, Team battle, Zone control, and Wave defense against ever-harder bot waves (solo or co-op).
- **AI bots:** three difficulty levels. They find paths, lead their shots, dodge, blast through walls; hard bots bank shots off walls. Bots fill empty seats in online rooms.
- **Online:** up to 8 players, room codes and invite links, join a running match. If the host leaves, the match carries on with the next player without stopping.
- **Controls:** keyboard + mouse, gamepad and touch twin-sticks.
- **Leaderboards and 12 achievements**, with stats saved to the cloud when signed in.
- **Accessibility:** adjustable screen shake, a reduce-motion option (follows your system setting), an aim line, Turkish and English.

## Controls

| | Keyboard + mouse | Gamepad | Touch |
|---|---|---|---|
| Drive | WASD / arrow keys | Left stick | Left half of the screen |
| Aim | Mouse (no mouse: Q / E) | Right stick | Right half of the screen |
| Fire | Left click / Space | Right trigger | Push the right stick all the way |
| Ability | Right click / Shift / F | Left trigger / A | Ability button |
| Scoreboard | Tab | Select | |
| Pause | Esc / P | Start | ❚❚ button |

## For developers

The game is plain static files with no dependencies and no build step: `index.html`, `js/`, `css/`, `locales/`, `assets/`. On game.cayadev.com the SDK comes from the site itself (`/sdk/v1/cayagame.js`).

**Running locally**

1. Copy `public/sdk/v1/cayagame.js` from the GameCaYaDev-System repository into this repository's `sdk/v1/` folder (the folder is in `.gitignore`).
2. Serve the repository root with any local server: `npx serve .` or `python -m http.server`.
3. To try multiplayer, open the game in two tabs and press **Play online** in both: the SDK creates a room between tabs of the same browser.

Without the SDK the game falls back to its own small stand-in (`js/offline.js`) and runs single player only.

**Tests** (Node 20+):

```
npm test
```

The suite checks map symmetry and reachability, the simulation (collisions, bounces, breakable walls, shields, mines, modes, snapshots), the bots, the multiplayer layer (host hand-over and late joins against a fake room server), translations and `cayagame.json`, and plays the page flow end to end in a fake browser. With `sdk/v1/cayagame.js` present it also runs a two-tab online match. If `GAMECAYADEV_PATH` points at a GameCaYaDev-System checkout, `cayagame.json` also goes through the site's own validator.

**Layout**

| File | Job |
|---|---|
| `js/sim.js` | Game world: movement, shells, bounces, damage, power-ups, modes, snapshots |
| `js/bot.js` | Bots: A* pathfinding, target choice, dodging, bank shots |
| `js/net.js` | Multiplayer: host-authoritative simulation, client prediction and interpolation, host hand-over |
| `js/render.js` | Canvas drawing, particles, screen shake |
| `js/audio.js` | Sounds generated with WebAudio |
| `js/input.js` | Keyboard, mouse, gamepad, touch |
| `js/main.js` | Menus, sessions, HUD, achievements, saving |
| `tools/make-art.py` | Generates the cover, icons and default avatar |

All graphics and sounds are generated in code. Typeface: [Geist](https://vercel.com/font) (Vercel, SIL Open Font License 1.1, `assets/fonts/OFL-Geist.txt`).

## License

MIT. See the `LICENSE` file.

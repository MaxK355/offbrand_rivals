# NULLPOINT

A browser-based, first-person arena shooter built around 1v1 player-vs-player combat. The first playable build ships with **one beginner-friendly map (RELAY-9)** and **one four-slot loadout**, with an authoritative Node.js server handling movement validation, hit detection, health, ammo, grenades, scoring, round resets, and match flow.

## Play it

```bash
cd temu_rivals
npm install
npm start
```

Open **http://localhost:8787**.

To play PvP, open the game in a second browser tab (or a second browser), choose **CREATE PRIVATE ROOM** in the first tab, copy the invite link from the pre-match screen, and open it in the second tab. Quick Match also pairs you with the next open public room.

RELAY-9 is a 1v1 map with exactly two spawn points. Matches are **first to 5**. Every elimination ends the round immediately; if nobody is eliminated, a round lasts **1:30** and the player with **more health** wins it (equal health is decided randomly). After a short round-end banner, **both players reset to their spawn points** with full health and loadout, while the round wins carry over. The first player to 5 round wins takes the match.

### Playing over the internet

With the server running, start a Cloudflare Quick Tunnel:

```bash
cloudflared tunnel --url http://localhost:8787
```

Open the generated `https://<random>.trycloudflare.com` address, then use **Create Private Room** and copy the invite link. Invite links automatically use whichever address you opened the game from, so the public tunnel URL is shared correctly. Quick tunnels are temporary: the link works only while both the server and the tunnel process are running.

### Playing across devices on the same network

The server listens on all interfaces (`0.0.0.0`). Open the game on the host machine using its LAN address, for example `http://192.168.1.20:8787`, then copy the invite link from that page. Anyone on the same network can open it. Set `PORT` to change the port:

```bash
PORT=9000 npm start
```

## Controls

| Input | Action |
| --- | --- |
| `W A S D` | Move |
| Mouse | Aim |
| Left mouse | Fire / use current slot |
| Right mouse | Hold to focus aim / scope (guns) |
| `E` | Toggle scope on/off (trackpad friendly, guns only) |
| `Shift` | Sprint |
| `Space` | Jump |
| `R` | Reload |
| `1`–`4` / mouse wheel | Primary, secondary, melee, utility |
| `C` | Slide (ground burst with a short cooldown; downhill ramp slides accelerate and last longer) |
| `F` | Quick melee — briefly swaps to fists, punches, then swaps back (double jump works while fists are out) |
| `G` | Quick grenade — throws without switching slots (unlimited grenades, 30s cooldown) |
| `Tab` | Scoreboard |
| `M` | Mute audio |
| `V` | Start / stop the in-game recorder |
| `Esc` | Release mouse / pause |

## Recording your match

NULLPOINT has a built-in match recorder, so you don't need an external screen recorder (which also tends to steal the mouse while you're playing):

- Open the pause screen (`Esc`) and click **● START RECORDING [V]** — or while playing with the mouse captured, just press **`V`** (no need to release the mouse).
- The first time, Chrome asks you to **share this tab**; pick **This Tab** and click Share. The tab is recorded with the full HUD, scoreboards, round banners and game audio. The **MIC ON/OFF** toggle (on by default) mixes your microphone into the clip too.
- While recording, a red **● REC 0:00 · MIC** chip ticks in the top-right corner. Press **`V`** again (or click the button on the pause screen, or Chrome's own "Stop sharing") to stop.
- The clip downloads automatically as `nullpoint-YYYYMMDD-HHMMSS.webm` in your Downloads folder. Open it in Chrome/Edge, QuickTime (with a WebM-capable player), VLC, or upload it to YouTube.

Notes: the recorder uses the browser's tab-capture API, which works best in desktop **Chrome or Edge**. If tab capture isn't available the game falls back to recording the WebGL view only, without the HUD. Recording captures the whole tab as you see it, including the invite code and room code on the pause card if you open it, so close the pause card before doing anything you wouldn't want in the video.

## The first build

- **Map — RELAY-9**: a bright, block-built 1v1 arena styled after the reference screenshots: warm brown grid blocks with cream cross-studs and white caps, white perimeter walls with blue light strips, a sunny sky with clouds, and a sandy grid floor. It has exactly two spawn points, wide spawn walls that break the direct spawn-to-spawn sightline, a compact **20×20m** arena with a **4×3m, 5.2m-high** high-ground platform — the same height as the spawn walls — flanked by **pillars at the same 5.2m height**, and a **steep standalone ramp** on the right of each spawn that sits against the right-hand map boundary, rises to 5.2m, and stops short of the high ground. The gap requires a running jump or the fists double jump. Two low cover blocks sit on the flanks. The ramp is not connected to the deck — you jump the gap (the fists double jump makes it easy). There is no text on the map. Layout data lives in `shared/map.js`; the same boxes and ramps drive server collision and client rendering.
- **Loadout** (weapon stats follow the Rivals stat cards; distances in studs are converted at 1 stud = 0.28 m, spread from degrees):
  1. **Primary — choose AR-9 Assault Rifle or BR-3 Burst Rifle in the menu** (saved in the browser):
     - **AR-9 Assault Rifle** — automatic, **20 + 100** rounds, 0.10s cooldown, 1.56s reload, 0.65s equip. **12 → 6** body damage over **50 → 150 studs** (14 → 42m), **15 → 7.5** critical (headshot). 1.0° hip spread, 0° scoped. Move speed **−10%**.
     - **BR-3 Burst Rifle** — matte-black rifle with carry-handle rear aperture, ribbed handguard, triangular front sight and curved magazine. **3-round burst** 0.08s apart, 0.60s cooldown after the last shot of a burst, **12 + 60** rounds, 1.60s reload, 0.75s equip. **20 → 10** body damage over **60 → 200 studs** (16.8 → 56m), **25 → 12.5** critical. 2.0° hip spread, 1.0° scoped. Move speed **−10%**. Click for one burst or hold to keep bursting.
  2. **P9 Handgun** — semi-automatic, **13 + 91** rounds, 0.13s cooldown, 1.06s reload, 0.20s equip. **12 → 6** body damage over **50 → 100 studs** (14 → 28m), **15 → 6** critical. 0.5° spread. Normal move speed.
  3. **Fists** — flat 30 damage per punch (body or head, no one-shot head bonus), and they grant a double jump while equipped. **F** instantly equips the fists, punches, holds them briefly so a double jump is possible, then switches back to the previous slot. The double jump redirects momentum using the movement keys relative to the cursor (or straight ahead if no movement key is held).
  4. **Frag Grenade** — **unlimited** bouncing grenades gated only by a **30-second cooldown**, dealing a flat **75 damage** to enemies inside the **3.5m** blast radius (walls still block the explosion). Grenades **boost everyone in range, including you**, with the same impulse magnitude anywhere in the blast radius, and never damage the thrower. **G** throws one without switching slots.

Ammo is finite: each gun starts with a full magazine plus its reserve (shown on the HUD as `mag / reserve`), reloading draws rounds from the reserve, and an empty reserve leaves that gun dry. Both players start with **150 health**, and every round reset restores health, magazines and reserves.
- **PvP flow**: quick match or private room, 1v1, countdown, live rounds, round-end banner and spawn reset after every elimination, result screen at 5 round wins, and automatic rematch. Leaving mid-match returns the room to waiting.
- **Feel**: client-side movement prediction and server reconciliation, viewmodel recoil/sway/reload animations, muzzle-origin tracers (centered only when scoped), tan AR-9 or black BR-3 burst rifle / black handgun / dark fists with green sleeves / green grenade viewmodels, hitmarkers, killfeed, scoreboard, damage/shield feedback, procedural textures, synthesized Web Audio sound effects, and no external art or audio assets.

## Project layout

```
shared/       constants, weapons, map geometry, deterministic movement/raycast/grenade physics
server/       authoritative room simulation
server.js     HTTP static server + WebSocket transport + room routing
public/       Three.js client: world, viewmodel, player models, effects, audio, HUD, game loop
test/         physics, room simulation, and WebSocket integration tests
```

## Development

```bash
npm test       # node --test test/*.test.js
npm run dev    # restart the server when server-side files change
```

The client has no build step: `server.js` serves `public/`, `shared/`, and the installed Three.js module directly.

### Adding another map or loadout

Maps are described as axis-aligned boxes plus spawn points in `shared/map.js`; collision and rendering both read that data. Add a map registry/selector and pass the chosen map through the room lifecycle to support multiple maps. Loadouts and weapon tuning live in `shared/weapons.js`, with authoritative fire/reload logic in `server/game.js`.

## Notes

- Desktop browser with WebGL and pointer lock is required. Mobile/touch input is not implemented.
- RELAY-9 supports one 1v1 match per room (two spawn points).
- The prototype trusts the client for aim direction and movement input, but the server validates fire rate, ammo, reload timing, damage, scoring, and round state. A production version would add server-side movement validation with a lag-compensated hit model.
- There is no persistent progression, accounts, or anti-cheat yet.

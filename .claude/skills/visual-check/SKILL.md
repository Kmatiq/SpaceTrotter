---
name: visual-check
description: Take real pictures of SpaceTrotter from a headless browser, to see how a change looks, compare before and after, find ugly spots, check the menus on phone, Fold and desktop, or prove that the game still starts. Use it for every change to the graphics, shaders, camera, planets, weather, sky, cities or menus, before saying that something works or looks good, and whenever someone asks for a screenshot, comparison picture, README media or "how does it look now", even if they do not say "test".
---

# Visual check

Code that compiles can still look wrong. This game has no automatic tests, so a picture you have looked at is the test.

## Quick use

```bash
npx vite --port 5173 --strictPort &                       # in the background; 5173 is needed for the 3D cities
node .claude/skills/visual-check/scripts/shoot.cjs .claude/skills/visual-check/scenes/quick.json out/after
```

Allow about 45 seconds per scene, so run it in the background and keep working. Then open the PNG files and look at them. The last line of the output must say `no errors`; shader mistakes only show up there. (Messages that are normal on a test server are already left out.)

| File in `scenes/` | What it covers |
| --- | --- |
| `quick.json` | 3 scenes: does it start, do Earth, the Moon and Jupiter look right |
| `space.json` | planets, moons and the Milky Way from space |
| `ground.json` | low flight and ground on Earth, the Moon and Mars |
| `ui.json` | the menus on desktop, phone and Fold (inner and narrow front screen) |

Options: `--only alps,io` picks scenes by name, `--size 640x360` is faster, `--query "&nog3d"` adds switches to the address, `--url` points to another server. Leave `--jobs` at 1 on a cloud machine: drawing without a graphics card already uses every processor core, and two browsers at once got stuck in tests.

## Before and after

1. Build the old version into its own folder and keep it: `npx vite build --outDir /tmp/before`. Serve it on another port. Pictures from a frozen build cannot change halfway through.
2. Take the same scenes from both, into two folders.
3. `node .claude/skills/visual-check/scripts/pair.cjs out/before out/after out/pairs` puts them side by side (needs ffmpeg).

Judge like a stranger would: what looks fake first? Write down what you see, not what the code should do.

## Is it heavier than before?

```bash
node .claude/skills/visual-check/scripts/cost.cjs .claude/skills/visual-check/scenes/quick.json <address of the old build> <address of the new build>
```

It draws the same scenes in both and prints the time per frame and the ratio. Only the ratio means something here. Space scenes are cheap and low flight over mountains is the worst case, so always include one of those. Add `--phone 1` to measure what a touch screen draws, which is less. Above about x1.3, look for savings before showing it to players with phones.

## Would Firefox take it?

```bash
node .claude/skills/visual-check/scripts/firefox-check.cjs <address of the build>
```

Firefox reads shaders with its own program, which refuses some things that Chrome allows. This runs the game's shader text through that program and prints `fine` or the mistake with its place. Do it after every change to WGSL. It says nothing about speed or about Safari.

## Make a scene

```json
{ "name": "matterhorn", "date": "2026-06-20T08:00:00Z", "body": "earth", "lat": 46.03, "lon": 7.8, "alt": 950, "pitch": -4, "head": 235, "weather": "clear" }
{ "name": "io", "tele": ["io", 2.3, 0.6, 0.1] }
```

- **Heights are in game metres, and the game is a 1:5 model.** `alt: 2000` is 10 km in reality; `80000` is the height of the space station. This is the mistake that is easiest to make.
- `tele` = body, distance in body radii, angle from the point under the Sun (radians), height angle, tilt. 0 to 0.7 shows the day side.
- `sun: {"elev": 10, "side": "am"}` turns the clock until the Sun stands 10 degrees up in the morning (or `pm`). Low Sun shows shapes best on the Moon and Mars.
- `weather`: `clear`, `cloudy`, `rain`, `snow`, `storm`. `js`: any extra line to run in the page.
- `day: 1` turns the clock until the space station is over the day side; then `"tele": ["iss", 3.4, 0.7, 0.35]` looks at it.
- `ui`: `true`, `"phone"`, `"fold"` (inner screen of a folding phone) or `"cover"` (its narrow front screen, 344 wide) keeps the menus in the picture. After any change to buttons or on-screen text, look at all of them: the front screen breaks first.
- The script loads all maps with drawing switched off, which is fast, and then draws only the last `minF` frames (3). `quiet` (seconds without downloads) and `max` (longest wait in seconds, 60) decide when loading is over. If ground looks blurry, raise `max` first.
- Give each scene its own date when light, clouds or the turn of a planet matter. Without one it uses 20 June 2026, 12:00 UTC. For before and after pictures use the same list for both versions: Saturn from two lists once showed two different seasons.

## Things that will fool you

- **There is no graphics card in a cloud machine.** One frame takes seconds, so the pictures are right but say nothing about speed. Speed must be tested on a real device: menu, then the built-in benchmark.
- **A normal page screenshot of the game is black.** Use `spaceroam.capture()`; `shoot.cjs` already does.
- **Do not edit `src/` while pictures are being taken from the dev server.** The page reloads itself in the middle. Use a frozen build if you want to keep working.
- **The photo cities only load at `localhost:5173` and on the real site**, because the Cesium key is locked to those addresses, only in daylight, and below about 12 km. They need 3 to 7 minutes here to become sharp (`"max": 420`). The free plan has 1,000 city loads a month for everybody, so use `--query "&nog3d"` whenever the photo city is not what you are testing.
- **The space stations are missing on a test server**, because the tracking service does not answer browsers there. `shoot.cjs` fetches the data itself when a scene names a station.
- **A scene that worked can fail because of the weather.** Clouds are real and change every day; use a fixed date, and `weather` for low flight.

## The game's own commands

Everything is on `window.spaceroam`. The most useful: `flyTo(body, lat, lon, alt, pitch, head)`, `teleport(body, radii, az, el, pitch)`, `view()`, `setDate(iso)`, `setWeather(name, now)`, `setExposure(n)`, `goPlace(k)`, `tourStart(k)`, `skyTrip(i)`, `capture()`, `frame`, `stats`, `startBenchmark()`. Search for `tourStart:` in `src/SpaceTrotter.jsx` to see them all.

Address switches: `?headless` (no sound, no waiting for a click), `&nog3d`, `&noosm`, `&nocity`, `&noshadow`, `&at=…` (a shared view).

---
name: planet-data
description: Real maps, photos, heights and live data for SpaceTrotter - which free NASA, ESA, JAXA, USGS and weather sources work in a browser, their addresses, licences and credits, how sharp they are, and how to add a new world or data layer to the game. Use it whenever a planet, moon, asteroid, cloud, star map, landing site, elevation, texture, satellite image, licence, credit line, quota or "is this real?" question comes up, when a map does not load, and before inventing a texture or drawing a surface with noise.
---

# Planet data

The game's promise is that what you see is real. This skill keeps that promise cheap: every address in `references/sources.json` has been called and answered with the right kind of file, and the script below checks it again.

## Check that the sources are alive

```bash
node .claude/skills/planet-data/scripts/check_sources.mjs          # everything, about 2 seconds
node .claude/skills/planet-data/scripts/check_sources.mjs live     # only what the game uses today
```

Run this first when something "does not load". `!` marks trouble. "Readable from our page" must be *yes*: without that permission (CORS) a browser may download a picture but the game cannot use it.

`references/sources.json` lists for each source: address, deepest zoom, licence, credit and warnings. `use` is `live` (in the game), `tested` (tried in a test version) or `idea` (loads, but nobody has built it).

## Choose a source

1. **Real colour photo**, whole world, one consistent look.
2. **Real grey photo** plus careful colour from a coarser colour map.
3. **Radar or height colours** only when labelled as such. Venus's orange radar map is not what eyes would see.
4. **Generated** surface when nothing exists (most small moons, all exoplanets). Keep it plain, and mark the info card `generated`. Never add a dramatic feature that is not there.

Check a new map in four ways: is longitude 0 where the game expects it (find a known crater), is north up, is any part empty (often the poles), and is the brightness the same as the map it replaces or blends with?

## Licences: what matters for this game

- **NASA, USGS and NOAA** material is free to use, with credit. Do not use the NASA logo or suggest that NASA supports the game.
- **The sharp Earth photo (Sentinel-2 cloudless 2023) is non-commercial only.** The game may not earn money while it uses that layer. Only the 2016 layer is free for everything.
- **Google's 3D cities** come through a free Cesium account: 1,000 loads per month for all players together, and logos must stay visible. Loading a city counts even if the player leaves at once.
- **EUMETSAT, OpenStreetMap, Open-Meteo, City of Helsinki**: credit must be shown.

Every source needs a line in the game's "Data & credits" window and in the table in `README.md`. Add them in the same commit as the data.

## Add a world with a tiled map

1. Put the address in `TSRC` and its deepest zoom in `TZM`. The index is the new "kind".
2. Give it free rows in the tile numbering (see `space-graphics`, `references/shader-map.md`), in `want()` and in the shader's `albedo()`.
3. Set `surface.maps` for the world in the data at the top of the file, and give it a number in `packStatic`, row 12.
4. Switch off the invented craters, cracks and spots for that world where a photo exists.
5. Say in the info card where the picture is from.
6. Look at it from space and from low down with `visual-check`, then fly from one to the other.

## Be a good guest

These servers are public and free. A visitor should cause a few hundred requests, not thousands.

- **Never start a download when there is no place to put it.** Once, a test version asked for 600 tiles a second because more tiles were wanted than fit in memory: each one was thrown away and asked for again. Count requests after a change: they must stop when the camera stands still.
- Ask for tiles only for worlds that are bigger than a few pixels on the screen.
- Ask CelesTrak at most once every two hours, and never on a timer that runs in a background tab.
- Ship small, unchanging pictures (Milky Way, Jupiter) with the game instead of loading them from NASA each time.

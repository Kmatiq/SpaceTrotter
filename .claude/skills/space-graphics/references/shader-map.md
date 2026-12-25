# Shader map

Search for these names in `src/SpaceTrotter.jsx`.

## Shader functions

| Name | What it does |
| --- | --- |
| `ray`, `zdep` | pixel to view direction; depth (reversed: near = 1, far = 0, no far limit) |
| `ecl` | sunlight left during an eclipse |
| `vn`, `fbm` | smooth noise with slopes; several layers of it. `OCM` caps the number of layers |
| `tfind`, `tsel` | find a map tile on the graphics card; falls back to a coarser one |
| `elev`, `relief`, `albedo`, `nlight` | real height on Earth; real height on Moon and Mars; photo colour; city lights |
| `terr` | height, slope and extras for one point on any world |
| `cloud`, `wxS`, `storm` | cloud cover from the live satellite picture, local weather and cyclones |
| `odL`, `sunT`, `atmo` | air towards the Sun; sunlight colour after the air; the haze and sky itself |
| `gasCol` | Jupiter, Saturn, Uranus, Neptune, Venus |
| `ringD` | how dense the rings are at a distance from the planet |
| `aur` | aurora |
| `fsB` | draws a world, using all of the above |
| `vsC` + `fsC`, `vsP` + `fsP` | simple buildings; Google photo cities |
| `shad` | Sun shadows of buildings |
| `fsS` (`mp`, `snrm`) | ship, stations, rocks, landmarks, built from simple shapes |
| `fsSky`, `star`, `gxDisk` | sky, stars, galaxies |
| `ssao`, `fsPost` | dark corners; glow, weather on the lens, brightness curve |

## Numbers for the whole frame (`struct G`, filled in JavaScript as `gF[...]`)

`vp` camera matrix, `rt` / `up` / `fw` camera directions (`.w` = tangent of half the view angle), `res` size and 1/size, `sun` position and size, `sc` colour and strength, `mi` = time, warp, exposure, size of one pixel as an angle, `fx.z` = quality 0 to 1, `oA` / `oB` = Earth and Moon for eclipses, `wA` to `wD` = local weather.

## Numbers for each world (`Body.d`, 16 rows of 4)

| Row | Content |
| --- | --- |
| 0 | centre (relative to the camera), radius |
| 1 | -, -, light strength, kind |
| 2 | rotation |
| 3 to 7 | surface colours; `.w` = sea level, height, pattern size, ice caps, extra |
| 8 to 10 | craters, bands, big spot, city lights |
| 11 | thickness of the air (in radii), haze, haze direction, cloud cover |
| 12 | colour strength of the air (red, green, blue); `.w` = which real map: 0 none, 1 Earth, 2 Moon, 3 Mars, 4 Mercury |
| 13, 14 | ring from, to, strength, box size; ring colour, shine |
| 15 | cloud speed, -, cloud height, - |

They are written once per world in `packStatic`, and the moving ones every frame.

## Map tiles

One texture with 256 layers of 256 x 256 pixels holds every map. A tile is found by a number: `(kind << 30) | (zoom << 26) | (row << 13) | column`.

| Kind | Content |
| --- | --- |
| 0 | Earth photo |
| 1 | Earth height |
| 2 | Moon photo (rows from 0), Mercury (rows from 2048), Moon height (rows from 4096) |
| 3 | Mars photo (rows from 0), Mars height (rows from 4096), Earth city lights (zoom field 8 and up) |

`TSRC` = the addresses, `TZM` = deepest zoom, `tiles()` decides what to load, `tileLoad` loads it, `hashRebuild` tells the graphics card. Free rows for more worlds: kind 2 from 2304, in blocks of 256.

Moon, Mars and Mercury maps start at 180 degrees west and count towards the east. On moons that always show the same face, longitude 0 points at the planet.

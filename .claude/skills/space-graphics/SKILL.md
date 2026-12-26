---
name: space-graphics
description: How to make SpaceTrotter look more real without making it slow - where every part of the renderer lives in src/SpaceTrotter.jsx, how its WGSL shaders and data buffers fit together, the traps that cost hours, what already looks good or fake, and which improvement gives the most "wow" for the least work. Use it for anything about graphics, shaders, WebGPU, WGSL, planets, mountains, clouds, sky, sunset, atmosphere, water, stars, Milky Way, rings, lighting, shadows, anti-aliasing, blur, flicker, popping, frame rate or "make it look better", also when only one small visual thing should change.
---

# Space graphics

One rule has beaten every clever trick in this project: **everything made from real photos and measurements looks great, everything made from random noise looks fake.** Before writing a noise function, look in the `planet-data` skill for a real picture of the thing.

The second rule: look at the result (`visual-check` skill). Most graphics bugs here were invisible in the code.

## How a frame is made

Everything is in `src/SpaceTrotter.jsx`. The line numbers move, so search for the names. `references/shader-map.md` lists every part, the numbers each shader receives, and which slots are free.

1. `fsSky`: stars, Milky Way, galaxies, constellation lines.
2. `fsB`: one shader for all round worlds. It shoots a ray at the ball, walks along the ray to find mountains, colours the ground from map tiles, then adds clouds, rings and air.
3. `fsC` (simple buildings), `fsP` (Google photo cities), `fsS` (ship, stations, rocks and landmark models).
4. `fsPost`: glow, speed effects, rain, brightness curve (ACES), corners darkened.

The Sun is at the origin of the maths, but all positions sent to the graphics card are relative to the camera. Numbers on the graphics card have only 7 digits, so never add a planet-sized number to a metre-sized one there.

## Traps

- **1:5 world.** Game metres are a fifth of real metres on Earth. The numbers a player sees are turned back into real ones by `realTo` and `realK`, so never print a game metre. Heights in the shaders are in planet radii: one real metre = `1.57e-7` in truth, but mountains are drawn with `3.1e-7` per metre, twice as tall, because flat-looking mountains disappoint.
- **`//` inside the one-line shader text** swallows the rest of that line. Put comments only at the end of a line.
- **Shader mistakes do not stop the program.** The picture just stays black. The message is only in the browser console.
- **`const` before use.** `createEngine` is one long function. A setting that reads something declared further down crashes the whole game at start ("Cannot access … before initialization").
- **New texture or number in a shader** needs four places: the WGSL declaration, the layout (`bgl0`), the bind group (`bg0`), and the code that fills it. A bind group must be rebuilt when its texture is replaced.
- **Sharp near, simple far.** Pass the size of one pixel on the ground (`fp`) to every pattern and stop adding detail finer than that. Otherwise the picture crawls and flickers when you fly.
- **Repeating grain** (a crosshatch on the sea or on Venus) comes from starting every ray at a jittered place with too few steps. Use less jitter from far away or more steps, not blur.
- **Dirty ridges.** Dashes in the sky above far mountains are rays that skimmed along a ridge until their steps ran out: let the last steps grow. A thin dark line along a ridge is the slope just behind it, which faces away from the eye: bend that normal back towards the viewer.
- **Rings of different brightness on a planet seen from far away.** The search for the ground may stop a fraction of a pixel above it. From far away that is higher than Mars' dust layer, so some rings lose their haze. Work out the haze and the sunlight down to the exact ground, but keep the point for shading and shadows just above it: a point a hair below lies in its own shadow, and slopes get black dots.
- **A pale, washed-out Mars.** Dust is not air: it throws light forward. With the Sun behind you it hardly veils the ground, so do not give it the scattering of air when the camera is in space.
- **A thin straight line across the ground that never moves** is the edge between two height tiles. Every tile is read and smoothed on its own, and a filter that repeats the edge pixel ends too high or too low on a slope: on Mars that made false cliffs of up to 2.9 km. Let the slope go on past the edge instead (mirror through the edge pixel), when you smooth and when you read the outer half pixel.
- **Code that never runs can still cost.** One extra search step inside an `if` made a flat city 1.4 times slower on a machine without a graphics card, although the step was only for hills. So the ground shader exists twice: `override HILL` is true only in the copy used among hills with photo blocks (`hillP`, made in the background). Always time a place your change is not meant for as well, several times and alone: single timings here differ by a third.
- **Rings of small dark dots on open ground** are not in the ground colour or the shadows: the corner darkening after it (`ssao`) reads the depth, and the search for the ground stops up to a third of a pixel too early. Write the exact distance (`tS+gE`) into the depth.
- **A map of heights has a scale and a ceiling.** NASA's grey Mars map looks like it covers the whole planet, but it runs from -7,090 to +7,127 m and is cut off flat above that. With a guessed scale the plains were twice too steep and Olympus Mons was a table. Check at least ten known places before you trust a scale, and look at how many pixels sit at exactly 0 or 255. The volcano tops now come from `public/mars/tops.dat` (made by `planet-data/scripts/mars_tops.py`).
- **Holes in mountains under Google's 3D blocks** had three causes at once: our own ground was a flat plain at sea level as soon as one block was on screen; a block was chosen for its shape but refused for its blurry photo, so its place stayed empty for ever; and distances were counted to the real height although mountains are drawn twice as high, so near blocks counted as far. In hilly country our own mountains now stand a little below the blocks (`sink`), they are only worked out beyond the distance up to which the blocks cover everything (`gap`), and a block that is too blurry is replaced by its children. What counts as hilly comes from our own height tiles (`eRise`: more than 350 m of rise within 15 km); the photo blocks cannot tell, they have towers, spikes and undersides that hang a kilometre too low. Flat cities skip all this. To see where our own ground shows, colour it pink where `push` is between .2 and .5.
- **Slow cities with holes** came from the order of loading, not from the network. The rules in `srcFrame` now: a block whose photo would be too coarse to show (`poor`) is not even asked for; first cover all the ground in view, nearest first, then sharpen what looks blurriest (`sharp`); a block on screen stays until its replacement is loaded (`df`, `sf`); the city opens only when the ground around you is covered (`S.show`), until then the satellite picture stays; and when the graphics budget is full, stop (`S.full`) instead of loading, throwing away and loading again. While the autopilot flies, the view at its destination is loaded first (`apGoal`). Unpacking runs in worker threads (`photoPrep`, which must not use anything from outside itself). London went from about 23 seconds to 3 until there were no holes within 3 km.
- **What "infinitely far away" really means:** a backdrop written with depth 0 or nearly 0 loses against everything, also against the Moon on the other side of Earth, which then shines through the ground. Our ground under the photo blocks is therefore written just behind the far side of Earth, and always farther than the blocks reach.
- **Every new name or marker on the screen needs `occluded()`**, also the special ones (chosen target, arrows): planets and stations were hidden behind Earth, the chosen target was not.

## Numbers from nature

Tune light with measured values first and taste second. Every time these were guessed, something else had to be bent to hide it.

| What | Value |
| --- | --- |
| Sunlight above the air (red, green, blue) | `1, 0.96, 0.9`: nearly white. A yellow Sun makes snow cream and deserts orange. |
| Earth's air, straight up (how much light it scatters away) | `0.046, 0.108, 0.265` |
| Ozone, straight up (light it swallows) | `0.010, 0.028, 0.001`. Without it, low suns turn green. Up to 1.5 times this looks good, 3 times turns the whole Earth violet. |
| Light that bounces more than once | must be added, or noon skies turn teal and stars show at midday |
| How bright things are | fresh snow 0.8, thick cloud 0.75, desert 0.35, Mars 0.2, forest 0.05 to 0.1, Moon 0.12, sea 0.05 |
| Exposure | cameras in orbit expose for the clouds: about 0.65 of the setting used near the ground. Otherwise clouds become flat white shapes and the sea turns pale. |
| Shadows on the Moon | almost black and grey, never blue: there is no sky |

When a picture looks wrong, read a few pixels as numbers and compare them with a real photo of the same view. The eye forgives a colour cast much longer than a number does.

## What it costs

The game must stay smooth on a phone. The heavy part is work per pixel: `fsB` fills the whole screen when you fly low.

- Count before and after with `work.cjs` from the `visual-check` skill. A stopwatch on a machine without a graphics card gives wrong answers. More than about 1.3 times the old cost needs a good reason, or a switch that only turns it on for strong machines (`g.fx.z` is 1 for high quality and 0 for low).
- **First remove work that nobody sees.** When a real picture replaces a drawn pattern, the drawing is often still calculated and then covered. Found here: 23 layers of noise per pixel for a painted Milky Way under NASA's star map, city lights in full daylight, drawn clouds under the cloud photo, drawn land under the satellite photo. An `if` around each of them gives the same picture for less.
- Costs a lot: every extra step along the ground ray or the air ray, a map lookup per step, `atan2`/`tan`/`log` per step, several layers of noise.
- Costs almost nothing: a ready-made picture (one lookup replaces hundreds of noise calculations), sums done once per frame in JavaScript, anything per corner point instead of per pixel.
- The game lowers its resolution by itself when it gets slow, so "slow" shows up as "blurry" on weak machines.

## Order of work: most wow for the least effort

1. Real pictures instead of noise: clouds, Jupiter, Io, Europa, Ganymede, Milky Way.
2. A correct sky: light that bounces more than once, plus ozone. This gives blue noons and pink sunsets, and no stars at noon.
3. Mountains with their real shape: use the fine height maps for the shape, not only for the shading.
4. Smooth edges (FXAA) and mipmaps, so that details far away do not flicker.
5. The same haze on cities as on the ground behind them.
6. Shadows from mountains when the Sun is low.
A test version with 1 to 6 is on the branch `ccr-421b84c3-yxzmwq`, for as long as it is not part of `main`. Take code from there instead of starting again.

7. Later, each a bigger job: ground as a real 3D mesh instead of a ray walk (faster and sharper), clouds you can fly through, rocks and small craters near the ground on the Moon and Mars, water with waves, real 3D models for stations and rovers (`blender-models` skill).

## Skip

- Rewriting in another engine. Godot, for example, still exports to the web with the older WebGL 2 only.
- Ray-traced reflections, film grain, lens dirt, stronger glow. They cost much and do not make a planet look more real.
- Invented surface detail on worlds that have been photographed. For worlds nobody has photographed well, keep it plain and say so in the info card.

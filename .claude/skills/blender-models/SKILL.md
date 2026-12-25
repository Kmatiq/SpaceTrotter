---
name: blender-models
description: Turn free or home-made 3D models into small files for SpaceTrotter with Blender - NASA's real space station, rovers, lunar module, telescopes and probes, the player's ship and cockpit, rocks, landing sites, plus rendered pictures and trailers. Contains a tested script that shrinks a 44 MB NASA model to 3 MB in under half a minute without opening Blender's window. Use it whenever someone mentions Blender, a 3D model, GLB, glTF, FBX, OBJ, a spaceship, cockpit, rover, lander, satellite, station, asteroid mesh, low poly, too many triangles, or asks what Blender could do for the game.
---

# Blender models

Planets come from photos and need no models. **Things that people built** do: the space station, rovers, landers, the ship you fly. Today the game draws those from simple shapes in the shader. Real models are the largest step up in close-up realism, and NASA gives them away.

## Shrink a model

```bash
blender -b --factory-startup -P .claude/skills/blender-models/scripts/shrink_glb.py -- in.glb out.glb --tris 36000 --tex 512 --quality 70 --png preview.png
```

It joins everything, merges faces that lie in one plane, throws away loose bits too small to see (bolts, handles), removes triangles from the rest, makes one part per material, shrinks the pictures and saves one `.glb`. Thin flat parts such as solar panels are kept as they are, because "fewer triangles" would make them vanish. It prints the triangle count, the measurements and how much of the surface is left, with a line that starts with `LOOK` when a material lost a lot. `--png` renders a preview: **look at it**, and then look at the model in the game too. `--turn 180` turns the model so that its front points the right way.

Tested with Blender 5.3 on NASA's space station: 247,525 triangles and 44.5 MB became 35,932 triangles and 3.3 MB in 8 seconds, with all solar panels in place.

No Blender? On Linux it needs no installation: unpack `blender-…-linux-x64.tar.xz` from `https://download.blender.org/release/` and run it from there. On Windows the program is `"C:\Program Files\Blender Foundation\Blender 5.3\blender.exe"`.

## Budgets

| Model | Triangles | Pictures | File |
| --- | --- | --- | --- |
| Space station, ship seen from outside | 30,000 | 512 px | under 4 MB |
| Rover, lander, telescope | 15,000 | 512 px | under 2 MB |
| Cockpit (always on screen) | 20,000 | 1024 px | under 3 MB |
| Rock, used hundreds of times | 300, 80 and 20 (three sizes) | 256 px, shared | under 0.2 MB |

One material is one draw command, so join materials where possible: under 30 for a station, 3 for a rover. Put files in `public/models/` and load them only when the player comes near (60 km for the station), never at the start.

## Rules for the game

- One Blender unit is one metre. Y is up in the exported file; the script takes care of that.
- The front of a ship or station points to `-Z` in the exported file.
- Textured colour only. The game lights the model itself with the real Sun and light from the planet below, so do not bake shadows from a lamp into the colour. Soft dark corners (ambient occlusion) are fine.
- Model things only as they really are. Say in the info card where the model is from, for example "Model: NASA".

## Where to get real ones

`references/nasa-models.md` lists direct links that were checked. NASA writes that all of these "are free to download and use"; give credit and do not use the NASA logo. For rocks, Poly Haven (CC0) has scanned ones.

## Other good uses of Blender

- **Hero places.** Real height maps from orbit (see `planet-data`: USGS catalogue) become a detailed mesh for one famous spot, such as Hadley Rille with the Apollo 15 lander standing in it.
- **A cockpit** with real depth: model it, bake soft shadows, export.
- **Trailer and cover pictures**: here heavy rendering costs nothing, because nobody has to run it live.

Not worth it: planets, clouds, stars, and cities. The game has the real ones.

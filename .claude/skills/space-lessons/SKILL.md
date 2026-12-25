---
name: space-lessons
description: Write and check everything the game teaches - info cards for planets and moons, short texts about places and landing sites, guided tours, quiz questions and school missions, in plain English or Swedish - with the exact formats the code expects, rules for getting facts right, what works for learning, and a tested script that finds broken places and tours. Use it whenever facts, texts, tours, info cards, "did you know", education, school, teachers, lessons, quizzes, missions, badges, narration, translation to Swedish or another language, or a new place on a planet come up, even for one sentence.
---

# Teaching while flying

The game's idea is: *you are there, and what you see is real.* A text has one job: to make the player look at something in front of them and understand it. A paragraph that would fit in any encyclopedia is in the wrong place.

## How to write one

1. **Point at something visible.** "The dark patch on the left is lava that cooled 3.5 billion years ago", not "The Moon has maria".
2. **One idea per text.** A second idea is a second stop.
3. **Compare with something known.** "As deep as four Grand Canyons" beats "7 km".
4. **Say what is special instead of using words like amazing.** The checker marks those words.
5. **Write for a clever twelve-year-old.** Short sentences. Explain a hard word the first time.
6. **Say when nobody knows, or when the game shows something made up.** Info cards have a field for this (`real` or `generated`). Honest gaps make the rest believable.

Lengths that fit a phone: tour stop up to 260 characters, place text 420, info card 520.

### Example

Weak: "Olympus Mons is an amazing volcano on Mars and the largest in the Solar System."
Good: "You are looking at a volcano as wide as Poland. Its slope is so gentle that if you stood on it, you could not see the top: it is behind the horizon."

## Getting it right

- Take numbers from a primary source: NASA (`science.nasa.gov`, `nssdc.gsfc.nasa.gov/planetary/factsheet`), ESA, USGS place names (`planetarynames.wr.usgs.gov`), IAU. Not from memory: small errors in moons, sizes and dates are what readers of a public launch notice first.
- Some numbers change: how many moons, how many exoplanets, which missions are active. Look these up again each time and write them so that they age well ("more than 270 moons").
- Landing sites and craters: check the position on the map picture, not only in a table, because the game puts the player exactly there (`visual-check` can take the picture).
- Say in the commit message where each new fact comes from.
- **Numbers on screen are real, the model is not.** Height, speed and distance are shown in true kilometres (`realTo`, `realK`, `fmtD`, `fmtV`), while the worlds in the code are 5.3 times smaller and stand much closer together. Never copy a game metre from the code or from `view().alt` into a text. Mountains are drawn 2 times too high on Earth and Mars, 1.5 times on the Moon; the credits box says so.

## Formats (all in `src/SpaceTrotter.jsx`)

| What | Where | Shape |
| --- | --- | --- |
| Place | `PLACES` | `Name\|lat\|lon\|kind\|rank\|height in m`, separated by `;`. Kinds: `c` city, `m` mountain, `s` sea, `o` ocean, `x` feature, `l` landing site, `h` world wonder, `n` natural wonder. Rank 1 is seen from furthest away. A 7th field `km away,km up` sets the viewing spot for one place (Olympus Mons is 600 km wide and needs one). |
| Text for a place | `SIGHT` | `'Name': 'text'`, the name exactly as in `PLACES` |
| Info card | `INFO` | diameter, gravity, day, year, temperature, moons, atmosphere, `'real'` or `'generated'`, text. `''` hides a row. |
| Tour | `TOURS` | `{ name, desc, stops: [{ p: 'Place', t: 'text' }, { b: 'jupiter', t: 'text' }] }` |

Names are drawn from a small letter picture, so they use only plain letters: `Malaren`, not `Mälaren`. Texts can use any letters.

Then check:

```bash
node .claude/skills/space-lessons/scripts/check_lessons.mjs
```

It reads the real lists out of the game and reports places without a position, names that appear twice, tour stops that do not exist, missing texts, and texts that are too long.

## From watching to learning

Space apps are often good to look at but give no goal, and beginners do not know where to start. Three small shapes fix that, and fit what the game already has:

- **Look, guess, check.** Ask before telling: "Which side of the Moon has more craters?" Then fly there. The answer is seen, not read.
- **Missions of five minutes.** One question, two or three stops, one badge in the passport. "Why is it winter in Sweden when it is summer in Australia?": set the date to June, fly to both, look at the Sun's height.
- **A link for the teacher.** Every view has a share link (`?at=…`), so a lesson can be a list of five links.

Swedish schools, physics (Lgr 22): years 1-3 cover "Solsystemets himlakroppar och deras rörelser. Människan i rymden", years 4-6 "Hur dag, natt, årstider och år kan förklaras utifrån rörelser hos solsystemets himlakroppar". Date, Sun height, night side and seasons in the game are correct, so these work as they are. Check skolverket.se for the current wording before you quote it.

## Swedish and other languages

The game is in English only today. If a language is added, keep all texts of one language in one list next to the English one, use the same keys, and fall back to English when a text is missing, so that a half-finished translation never shows an empty card. Translate the idea, not the words. Useful Swedish terms: orbit = omloppsbana, landing site = landningsplats, atmosphere = atmosfär, dwarf planet = dvärgplanet, solar eclipse = solförmörkelse, aurora = norrsken, rover = strövare, lander = landare.

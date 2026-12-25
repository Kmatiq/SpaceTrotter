# SpaceTrotter

**The real Solar System in your browser, in about 220 KB.**

Fly your own ship from orbit down to street level: real satellite imagery and terrain, real 3D cities, planets
where they are today, 900 real stars and other galaxies. No install, no account. It runs on phones too.

**▶ Play: https://kmatiq.github.io/SpaceTrotter/** · [Download as one file](https://kmatiq.github.io/SpaceTrotter/spacetrotter.html) (576 KB, double-click to play)

<p align="center"><img src="docs/media/manhattan_dive.gif" width="49%" alt="Diving from space down to Manhattan as a thunderstorm rolls in"> <img src="docs/media/paris_orbit.gif" width="49%" alt="Flying around the Eiffel Tower in photorealistic 3D at golden hour"></p>

<p align="center">
  <img src="docs/screenshots/paris_3d.jpg" width="49%" alt="Paris in photorealistic 3D at golden hour">
  <img src="docs/screenshots/nyc_3d.jpg" width="49%" alt="Manhattan in photorealistic 3D">
  <img src="docs/screenshots/typhoon.jpg" width="49%" alt="Typhoon Champi near the Philippines on 20 October 2026, from real satellite clouds">
  <img src="docs/screenshots/nyc_storm.jpg" width="49%" alt="A thunderstorm with a lightning strike over Manhattan">
  <img src="docs/screenshots/earth_orbit.jpg" width="49%" alt="Earth from orbit">
  <img src="docs/screenshots/eclipse.jpg" width="49%" alt="Total solar eclipse over Burgos, Spain, 12 August 2026">
  <img src="docs/screenshots/saturn.jpg" width="49%" alt="Saturn and its rings">
  <img src="docs/screenshots/aurora.jpg" width="49%" alt="Live northern lights and constellations over Tromsø">
</p>

## Tiny

The whole game (engine, shaders, UI and data) is **one 584 KB JavaScript file, 220 KB gzipped**. Everything you see is
either generated on the GPU (WebGPU) or streamed as open data while you fly. Only two things are stored with the game:
a star map of the Milky Way (1.7 MB, 0.4 MB on phones) and NASA's space station model (3.3 MB, loaded when you get near).

## What you can do

- Fly anywhere from orbit to the ground, with real day, night, sunsets and city lights.
- Explore 3D buildings worldwide, Helsinki's detailed city model, 10 famous landmarks, and sun shadows.
- See photorealistic 3D cities (Google) by day, in more than 2,500 cities.
- Open an info card for any world, sight, constellation, star or galaxy: real facts, live numbers (distance, light-time,
  sunrise and sunset), and the sights one tap away.
- Take guided tours, search for places, and look up constellations from a dark spot on Earth.
- Collect passport stamps and badges.
- Stand in Spain for the total solar eclipse of 12 August 2026 (and other eclipses) at the right minute.
- See tonight's real northern and southern lights (live NOAA forecast).
- See today's real clouds, hurricanes and thunderstorms (live satellite data, with lightning on the night side), or the weather on any date since 2021.
- Spot this year's hurricanes and typhoons by name on the globe, following their real tracks (GDACS), and fly over them.
- Make it rain, snow or storm where you are (or clear the sky), or see the real weather on the ground right now (Open-Meteo).
- Fly up to the ISS, Tiangong and Hubble where they are right now (live orbits).
- Warp to other stars and galaxies.
- Use photo mode.

**Controls:** WASD + mouse (`F` supercruise, `/` find, `N` map, `Y` time speed, `K` pause time, `P` photo, `H` help). The clock
(top left) runs in real time; tap it to speed time up or pick any date. On phones: a stick on the
left, look on the right, and slide the thumb on BOOST, UP or DOWN to steer at the same time. The menu has look speed and
flipped up/down.

## Data sources

| Data | Source | Licence |
| --- | --- | --- |
| Earth imagery | [Sentinel-2 cloudless 2023](https://s2maps.eu), EOX / Copernicus | CC BY-NC-SA 4.0 |
| Earth terrain | [AWS Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) (Mapzen Terrarium) | open data |
| Night lights | [NASA Black Marble](https://earthdata.nasa.gov/) (GIBS) | NASA, public |
| Moon / Mars imagery and heights | [NASA Moon Trek](https://trek.nasa.gov/moon/) (LRO) / [Mars Trek](https://trek.nasa.gov/mars/) (Viking, MOLA); volcano tops from the [MOLA grid](https://pds-geosciences.wustl.edu/missions/mgs/megdr.html) (`public/mars`) | NASA, public |
| Mercury imagery | [NASA Mercury Trek](https://trek.nasa.gov/mercury/) (MESSENGER MDIS) | NASA, public |
| Buildings worldwide | [Cesium OSM Buildings](https://cesium.com/platform/cesium-ion/content/cesium-osm-buildings/) via Cesium ion | © OpenStreetMap contributors, ODbL |
| Photorealistic 3D cities | [Google Photorealistic 3D Tiles](https://developers.google.com/maps/documentation/tile/3d-tiles) via Cesium ion | © Google and data providers |
| Helsinki 3D model and aerial photo | [City of Helsinki](https://kartta.hel.fi) | CC BY 4.0 |
| Planet positions | NASA/JPL approximate planetary positions (Standish) | public |
| Clouds (daily photo) | [NASA GIBS / Worldview](https://earthdata.nasa.gov/) (VIIRS on NOAA-20 and NOAA-21) | NASA, public |
| Milky Way | [NASA's Scientific Visualization Studio, Deep Star Maps 2020](https://svs.gsfc.nasa.gov/4851); Gaia DR2: ESA/Gaia/DPAC | NASA, public |
| Jupiter | [Cassini map PIA07782](https://photojournal.jpl.nasa.gov/catalog/PIA07782), NASA/JPL/Space Science Institute | NASA, public |
| Io, Europa, Ganymede | [NASA Trek](https://trek.nasa.gov/) (Galileo, Voyager; USGS) | NASA, public |
| Moon and Mars close up | JAXA/SELENE Kaguya; [CTX mosaic](https://murray-lab.caltech.edu/CTX/), NASA/JPL/MSSS/Murray Lab | public, credit asked |
| Space station 3D model | [NASA 3D Resources](https://science.nasa.gov/3d-resources/) | free to use |
| Big moons, axis tilts | [JPL satellite mean elements](https://ssd.jpl.nasa.gov/sats/elem/), IAU WGCCRE poles | public |
| Clouds and storms (live, every 3 h, archive from 2021) | [EUMETSAT](https://view.eumetsat.int) geostationary-ring IR 10.8 µm cloud map (Meteosat, GOES, Himawari) | © EUMETSAT |
| Tropical storm names and tracks | [GDACS](https://www.gdacs.org) (European Commission JRC and UN OCHA), tracks from JTWC and NOAA NHC | GDACS terms of use |
| Local weather on the ground (live) | [Open-Meteo](https://open-meteo.com) | CC BY 4.0 |
| Aurora forecast (live) | [NOAA SWPC OVATION](https://www.swpc.noaa.gov/products/aurora-30-minute-forecast) | public |
| ISS, Tiangong, Hubble orbits (live) | [CelesTrak](https://celestrak.org) | free to use |
| Stars | [HYG database v4.1](https://github.com/astronexus/HYG-Database) | CC BY-SA |
| Constellation lines | [d3-celestial](https://github.com/ofrohn/d3-celestial) | BSD-3-Clause |
| Draco decoder (Helsinki tiles) | [Google Draco](https://github.com/google/draco) | Apache-2.0 |

Credits for streamed data are shown on screen while that data is visible. The Earth imagery and the free Cesium
ion plan are for **non-commercial use**.

## Develop

```bash
npm install
npm run dev     # http://localhost:5173
npm run build   # dist/ + dist/spacetrotter.html (single file)
```

Almost everything lives in `src/SpaceTrotter.jsx`. URL flags: `?nog3d`, `?noosm`, `?nocity`, `?noshadow`.

## Licence

The code is under the [MIT licence](LICENSE). Streamed data keeps its own licence (see the table above).

// SpaceTrotter — real-time procedural Solar System flight sim. Pure WebGPU, single React component.
// Floating origin (f64 CPU → camera-relative f32 GPU), reversed-Z infinite depth, quaternion 6DoF,
// one spherical-body uber-shader + one SDF uber-shader, zero per-frame JS allocations in engine code.
import { useEffect, useRef, useState } from 'react';

/* ============================== STAR SYSTEM REGISTRY ============================== */
// Declarative schema: { id, name, scale, star, spawn, bodies[] }.  Body types: planet | moon | belt | comet.
// radius: Earth radii (mapped through scale.radius*r^radiusExp); orbit.au (mapped au*au^auExp) or orbit.pr (parent radii).
// surface/atmosphere/rings are pure uniform data consumed by the uber-shader — no per-body shader code exists.
export const STAR_SYSTEMS = {};
export const registerStarSystem = (def) => (STAR_SYSTEMS[def.id] = def);

registerStarSystem({
  id: 'sol', name: 'Sol',
  scale: { radius: 1.2e6, radiusExp: 1, au: 4e9, auExp: 0.55, lightRef: 4e9, lightExp: 0.5 }, // real size ratios, compressed distances
  star: { id: 'sun', name: 'Sun', fact: 'Holds 99.8% of the Solar System\'s mass.', radius: 109, color: [0.92, 0.88, 0.825], intensity: 40, corona: 1 },
  spawn: { near: 'earth', dist: 3.2 },
  bodies: [
    { id: 'mercury', name: 'Mercury', fact: 'A day on Mercury lasts longer than its year.', type: 'planet', radius: 0.383, orbit: { au: 0.39, period: 700, inc: 7, phase: 1.1 }, spin: { period: 900, tilt: 0.03 },
      surface: { c: [[0.45, 0.42, 0.39], [0.3, 0.29, 0.28], 0, 0, 0], scale: 2.2, height: 0.003, craters: 0.6, craterScale: 9, mix: 0.7, seed: 3, maps: 'mercury' } },
    { id: 'venus', name: 'Venus', fact: 'Hot enough at the surface to melt lead.', type: 'planet', radius: 0.95, orbit: { au: 0.72, period: 1100, inc: 3.4, phase: 2.6 }, spin: { period: -2000, tilt: 177 },
      surface: { gas: 1, c: [[0.9, 0.78, 0.52], [0.72, 0.6, 0.38], 0, [0.95, 0.9, 0.75], 0], bands: { amt: 0.35, freq: 7, turb: 4, speed: 0.004 } },
      atmosphere: { height: 0.05, rayleigh: [0.25, 0.2, 0.1], mie: 0.35, g: 0.7 } },
    { id: 'earth', name: 'Earth', fact: 'The only known world with life - and with you.', type: 'planet', radius: 1, orbit: { au: 1, period: 1500, phase: 0.4 }, spin: { period: 600, tilt: 23.4 },
      surface: { c: [[0.07, 0.15, 0.04], [0.33, 0.26, 0.15], [0.004, 0.025, 0.08], [0.85, 0.88, 0.93], 0], ocean: 0.03, scale: 1.7, height: 0.006, mix: 0.35, caps: 0.86, lights: 1, specular: 1, seed: 7, maps: 'earth' },
      atmosphere: { height: 0.025, rayleigh: [0.046, 0.108, 0.265], mie: 0.025, g: 0.8, clouds: 0.38, cloudHeight: 0.0035, cloudSpeed: 0.02 } },
    { id: 'luna', name: 'Moon', fact: 'Always shows the same face to Earth.', type: 'moon', parent: 'earth', radius: 0.273, orbit: { pr: 14, period: 400, inc: 5, phase: 2 }, spin: { period: 400, tilt: 1.5 },
      surface: { c: [[0.44, 0.43, 0.42], [0.17, 0.17, 0.18], 0, 0, 0], scale: 1.6, height: 0.003, craters: 0.55, craterScale: 8, mix: 1.8, seed: 11, maps: 'moon' } },
    { id: 'iss', name: 'ISS', fact: 'The International Space Station: 400 km up, crewed since 2000.', type: 'station', parent: 'earth', size: 55, norad: 25544, model: 0 },
    { id: 'tiangong', name: 'Tiangong', fact: "China's space station, crewed since 2021.", type: 'station', parent: 'earth', size: 30, norad: 48274, model: 1 },
    { id: 'hubble', name: 'Hubble', fact: 'Space telescope since 1990. Its mirror is 2.4 m across.', type: 'station', parent: 'earth', size: 8, norad: 20580, model: 2 },
    { id: 'mars', name: 'Mars', fact: 'Home to Olympus Mons, 2.5x taller than Everest.', type: 'planet', radius: 0.532, orbit: { au: 1.52, period: 2100, inc: 1.8, phase: 4.1 }, spin: { period: 620, tilt: 25 },
      surface: { c: [[0.46, 0.18, 0.07], [0.24, 0.11, 0.06], 0, [0.92, 0.9, 0.86], 0], scale: 2, height: 0.007, craters: 0.35, craterScale: 7, mix: 1.1, caps: 0.9, seed: 5, maps: 'mars' },
      atmosphere: { height: 0.018, rayleigh: [0.13, 0.084, 0.047], mie: 0.05, g: 0.65 } },
    { id: 'belt', type: 'belt', inner: 2.2, outer: 3.3, count: 2000, thickness: 0.035, color: [0.36, 0.32, 0.28] },
    { id: 'jupiter', name: 'Jupiter', fact: 'Its Great Red Spot is wider than Earth.', type: 'planet', radius: 11.2, orbit: { au: 5.2, period: 4200, inc: 1.3, phase: 5.3 }, spin: { period: 260, tilt: 3.1 },
      surface: { gas: 1, c: [[0.82, 0.72, 0.57], [0.52, 0.33, 0.2], 0, [0.93, 0.88, 0.78], [0.72, 0.27, 0.13]], bands: { amt: 1, freq: 19, turb: 2.4, speed: 0.01 }, spot: { lat: -22, lon: 40, size: 0.13, amt: 1 }, pic: 20 },
      atmosphere: { height: 0.012, rayleigh: [0.03, 0.05, 0.09], mie: 0.02, g: 0.7 } },
    { id: 'io', name: 'Io', fact: 'The most volcanic body in the Solar System.', type: 'moon', parent: 'jupiter', radius: 0.286, orbit: { pr: 4.2, period: 300, phase: 1 }, spin: { period: 300 },
      surface: { c: [[0.86, 0.78, 0.36], [0.78, 0.55, 0.24], 0, 0, [0.22, 0.1, 0.04]], scale: 2, height: 0.002, accent: -1, mix: 0.8, seed: 2, maps: 'io' } },
    { id: 'europa', name: 'Europa', fact: 'An ocean of liquid water hides under the ice.', type: 'moon', parent: 'jupiter', radius: 0.245, orbit: { pr: 6.2, period: 480, phase: 3.3 }, spin: { period: 480 },
      surface: { c: [[0.84, 0.8, 0.72], [0.7, 0.62, 0.5], 0, 0, [0.42, 0.22, 0.1]], scale: 1.5, height: 0.0008, accent: 0.9, craters: 0.05, craterScale: 6, mix: 0.6, seed: 9, maps: 'europa' } },
    { id: 'ganymede', name: 'Ganymede', fact: 'The largest moon - bigger than Mercury.', type: 'moon', parent: 'jupiter', radius: 0.413, orbit: { pr: 9, period: 760, phase: 5 }, spin: { period: 760 },
      surface: { c: [[0.52, 0.48, 0.43], [0.3, 0.27, 0.24], 0, 0, [0.62, 0.6, 0.57]], scale: 1.8, height: 0.002, accent: 0.4, craters: 0.4, craterScale: 8, mix: 1.2, seed: 13, maps: 'ganymede' } },
    { id: 'saturn', name: 'Saturn', fact: 'Light enough to float in a giant bathtub.', type: 'planet', radius: 9.45, orbit: { au: 9.5, period: 6000, inc: 2.5, phase: 0.9 }, spin: { period: 280, tilt: 26.7 },
      surface: { gas: 1, c: [[0.88, 0.74, 0.46], [0.7, 0.54, 0.29], 0, [0.94, 0.82, 0.55], 0], bands: { amt: 0.6, freq: 24, turb: 1.3, speed: 0.008 } },
      atmosphere: { height: 0.012, rayleigh: [0.04, 0.05, 0.07], mie: 0.03, g: 0.7 },
      rings: { inner: 1.24, outer: 2.272, opacity: 0.97, color: [0.9, 0.82, 0.7] } },
    { id: 'titan', name: 'Titan', fact: 'Rains liquid methane onto hydrocarbon seas.', type: 'moon', parent: 'saturn', radius: 0.404, orbit: { pr: 9.5, period: 900, inc: 0.3, phase: 2.2 }, spin: { period: 900 },
      surface: { c: [[0.5, 0.36, 0.16], [0.36, 0.26, 0.12], 0, 0, 0], scale: 1.5, height: 0.002, mix: 1, seed: 4 },
      atmosphere: { height: 0.12, rayleigh: [0.3, 0.17, 0.06], mie: 0.6, g: 0.72 } },
    { id: 'uranus', name: 'Uranus', fact: 'Rolls around the Sun tipped on its side.', type: 'planet', radius: 4.0, orbit: { au: 19.2, period: 8000, inc: 0.8, phase: 3.7 }, spin: { period: -340, tilt: 97.8 },
      surface: { gas: 1, c: [[0.6, 0.84, 0.88], [0.52, 0.77, 0.83], 0, [0.7, 0.9, 0.92], 0], bands: { amt: 0.12, freq: 14, turb: 0.8, speed: 0.006 } },
      atmosphere: { height: 0.03, rayleigh: [0.02, 0.05, 0.06], mie: 0.01, g: 0.7 },
      rings: { inner: 1.63, outer: 2.01, opacity: 0.9, color: [0.3, 0.3, 0.32] } },
    { id: 'neptune', name: 'Neptune', fact: 'Winds here top 2,000 km/h.', type: 'planet', radius: 3.88, orbit: { au: 30, period: 10000, inc: 1.8, phase: 5.9 }, spin: { period: 320, tilt: 28 },
      surface: { gas: 1, c: [[0.47, 0.72, 0.9], [0.4, 0.65, 0.86], 0, [0.62, 0.82, 0.95], [0.3, 0.5, 0.74]], bands: { amt: 0.16, freq: 12, turb: 1.2, speed: 0.012 }, spot: { lat: -20, lon: 120, size: 0.07, amt: 0.4 } },
      atmosphere: { height: 0.03, rayleigh: [0.02, 0.05, 0.1], mie: 0.01, g: 0.7 } },
    { id: 'triton', name: 'Triton', fact: 'Orbits backwards - a captured dwarf planet.', type: 'moon', parent: 'neptune', radius: 0.212, orbit: { pr: 8, period: 600, inc: 157, phase: 1 }, spin: { period: 600 },
      surface: { c: [[0.76, 0.72, 0.69], [0.62, 0.5, 0.45], 0, [0.85, 0.8, 0.78], 0], scale: 1.8, height: 0.0015, craters: 0.15, craterScale: 7, caps: 0.6, mix: 1, seed: 21 } },
    { id: 'halley', name: "Halley's Comet", fact: 'Last seen in 1986, back in 2061. Right now it is out past Neptune.', type: 'comet', size: 4000 },
  ],
});

// ---- landmarks: Name|lat|lon|kind|rank|elevation(m). kind: c city, m mountain, s sea, o ocean, x feature, l landing site. ASCII names (HUD atlas).
export const PLACES = {
  earth: 'Stockholm|59.33|18.07|c|1;Gothenburg|57.71|11.97|c|2;Malmo|55.6|13|c|3;Oslo|59.91|10.75|c|1;Bergen|60.39|5.32|c|2;Copenhagen|55.68|12.57|c|1;Aarhus|56.16|10.2|c|3;Helsinki|60.17|24.94|c|1;Tampere|61.5|23.76|c|3;Reykjavik|64.15|-21.94|c|2;' +
    'London|51.51|-0.13|c|1;Manchester|53.48|-2.24|c|2;Birmingham|52.48|-1.9|c|3;Edinburgh|55.95|-3.19|c|2;Dublin|53.35|-6.26|c|1;Paris|48.86|2.35|c|1;Marseille|43.3|5.37|c|2;Lyon|45.76|4.84|c|2;Madrid|40.42|-3.7|c|1;Barcelona|41.39|2.17|c|1;Valencia|39.47|-0.38|c|3;' +
    'Lisbon|38.72|-9.14|c|1;Porto|41.15|-8.61|c|2;Berlin|52.52|13.4|c|1;Hamburg|53.55|9.99|c|2;Munich|48.14|11.58|c|2;Amsterdam|52.37|4.9|c|1;Rotterdam|51.92|4.48|c|3;Brussels|50.85|4.35|c|1;Antwerp|51.22|4.4|c|3;Luxembourg|49.61|6.13|c|3;' +
    'Zurich|47.38|8.54|c|2;Bern|46.95|7.45|c|2;Geneva|46.2|6.14|c|2;Vienna|48.21|16.37|c|1;Graz|47.07|15.44|c|3;Rome|41.9|12.5|c|1;Milan|45.46|9.19|c|1;Naples|40.85|14.27|c|2;Athens|37.98|23.73|c|1;Thessaloniki|40.64|22.94|c|2;' +
    'Warsaw|52.23|21.01|c|1;Krakow|50.06|19.94|c|2;Prague|50.08|14.44|c|1;Brno|49.2|16.61|c|3;Bratislava|48.15|17.11|c|2;Budapest|47.5|19.04|c|1;Bucharest|44.43|26.1|c|1;Cluj-Napoca|46.77|23.6|c|3;Sofia|42.7|23.32|c|1;Belgrade|44.79|20.45|c|1;' +
    'Zagreb|45.81|15.98|c|2;Split|43.51|16.44|c|3;Ljubljana|46.06|14.51|c|2;Sarajevo|43.86|18.41|c|2;Podgorica|42.44|19.26|c|3;Tirana|41.33|19.82|c|2;Skopje|42|21.43|c|2;Pristina|42.66|21.17|c|3;Tallinn|59.44|24.75|c|2;Riga|56.95|24.11|c|2;Vilnius|54.69|25.28|c|2;' +
    'Kyiv|50.45|30.52|c|1;Kharkiv|49.99|36.23|c|2;Odesa|46.48|30.73|c|2;Minsk|53.9|27.57|c|1;Chisinau|47.01|28.86|c|2;Moscow|55.76|37.62|c|1;Saint Petersburg|59.93|30.34|c|1;Istanbul|41.01|28.98|c|1;Ankara|39.93|32.86|c|1;Valletta|35.9|14.51|c|3;Nicosia|35.17|33.36|c|3;' +
    'New York|40.71|-74.01|c|1;Washington|38.91|-77.04|c|2;Chicago|41.88|-87.63|c|1;Los Angeles|34.05|-118.24|c|1;San Francisco|37.77|-122.42|c|2;Toronto|43.65|-79.38|c|1;Mexico City|19.43|-99.13|c|1;Bogota|4.71|-74.07|c|2;Lima|-12.05|-77.04|c|2;' +
    'Sao Paulo|-23.55|-46.63|c|1;Rio de Janeiro|-22.91|-43.17|c|1;Buenos Aires|-34.6|-58.38|c|1;Cairo|30.04|31.24|c|1;Lagos|6.52|3.38|c|1;Nairobi|-1.29|36.82|c|2;Johannesburg|-26.2|28.05|c|1;Cape Town|-33.92|18.42|c|2;Dubai|25.2|55.27|c|1;Tehran|35.69|51.39|c|2;' +
    'Delhi|28.61|77.21|c|1;Mumbai|19.08|72.88|c|1;Beijing|39.9|116.41|c|1;Shanghai|31.23|121.47|c|1;Hong Kong|22.32|114.17|c|2;Tokyo|35.68|139.69|c|1;Seoul|37.57|126.98|c|1;Bangkok|13.76|100.5|c|2;Singapore|1.35|103.82|c|1;Jakarta|-6.21|106.85|c|2;' +
    'Sydney|-33.87|151.21|c|1;Melbourne|-37.81|144.96|c|2;Auckland|-36.85|174.76|c|2;' +
    'Lofoten Islands|68.2|13.9|n|2|400;Geirangerfjord|62.11|7.09|n|2;Thingvellir|64.26|-21.13|n|2|100;Iguazu Falls|-25.69|-54.44|n|1|200;Victoria Falls|-17.92|25.86|n|1|900;Uluru|-25.345|131.036|n|1|860;Great Barrier Reef|-18.29|147.7|x|1;Ha Long Bay|20.91|107.18|n|2;' +
    'Eiffel Tower|48.8583|2.2945|h|1|35;Statue of Liberty|40.6892|-74.0445|h|1;Big Ben|51.5007|-0.1246|h|1;Burj Khalifa|25.1972|55.2744|h|1;Golden Gate Bridge|37.8199|-122.4783|h|1;Stockholm City Hall|59.3275|18.0543|h|2;' +
    'Pyramids of Giza|29.979|31.134|h|1|60;Petra|30.329|35.444|h|2|900;Taj Mahal|27.175|78.042|h|1|170;Great Wall of China|40.359|116.02|h|1|800;Colosseum|41.89|12.492|h|1|30;Machu Picchu|-13.163|-72.545|h|1|2430;Chichen Itza|20.683|-88.569|h|2|30;Christ the Redeemer|-22.952|-43.211|h|2|700;' +
    'Abisko|68.35|18.82|d|3|400;La Palma Observatory|28.76|-17.89|d|2|2400;Mauna Kea|19.82|-155.47|d|2|4207;Atacama Desert|-24.63|-70.4|d|2|2600;Lake Tekapo|-44|170.48|d|3|710;' +
    'Mont Blanc|45.83|6.86|m|1|4806;Matterhorn|45.98|7.66|m|1|4478;Kebnekaise|67.9|18.52|m|2|2097;Galdhopiggen|61.64|8.31|m|2|2469;Ben Nevis|56.8|-5|m|2|1345;Etna|37.75|14.99|m|1|3357;Vesuvius|40.82|14.43|m|2|1281;Mount Olympus|40.09|22.36|m|2|2917;' +
    'Elbrus|43.35|42.44|m|1|5642;Zugspitze|47.42|10.99|m|2|2962;Grossglockner|47.07|12.69|m|2|3798;Teide|28.27|-16.64|m|2|3715;Mount Everest|27.99|86.93|m|1|8849;K2|35.88|76.51|m|1|8611;Kilimanjaro|-3.07|37.35|m|1|5895;Denali|63.07|-151.01|m|1|6190;' +
    'Aconcagua|-32.65|-70.01|m|1|6961;Mount Fuji|35.36|138.73|m|1|3776;Grand Canyon|36.1|-112.1|x|1;Sahara|23|13|s|1;Amazon Rainforest|-3|-60|s|1;Himalaya|28.5|84|s|1;The Alps|46.5|9.5|s|1;' +
    'Atlantic Ocean|30|-40|o|1;Pacific Ocean|0|-150|o|1;Indian Ocean|-20|80|o|1;Arctic Ocean|86|0|o|1;Southern Ocean|-62|20|o|1;Mediterranean Sea|35|18|s|1;Baltic Sea|58|20|s|1;North Sea|56|3|s|1;Black Sea|43|35|s|1;Norwegian Sea|68|3|s|1;' +
    'Caspian Sea|42|51|s|1;Red Sea|20|38|s|1;Adriatic Sea|43|15|s|2;Aegean Sea|39|25|s|2;English Channel|50.2|-1|s|2;Bay of Biscay|45|-5|s|2;Gulf of Bothnia|62|20|s|2;Caribbean Sea|15|-75|s|1',
  luna: 'Apollo 11|0.67|23.47|l|1;Apollo 12|-3.01|-23.42|l|2;Apollo 14|-3.65|-17.47|l|2;Apollo 15|26.13|3.63|l|2;Apollo 16|-8.97|15.5|l|2;Apollo 17|20.19|30.77|l|2;Tycho|-43.31|-11.36|x|1;Copernicus|9.62|-20.08|x|1;Kepler|8.12|-38.01|x|2;' +
    'Aristarchus|23.7|-47.4|x|2;Plato|51.6|-9.4|x|2;Clavius|-58.4|-14.4|x|2;Sea of Tranquility|8.5|31.4|s|1;Sea of Serenity|28|17.5|s|1;Sea of Rains|32.8|-15.6|s|1;Ocean of Storms|18.4|-57.4|s|1;Sea of Crises|17|59.1|s|1;Sea of Clouds|-21.3|-16.6|s|2;' +
    'Apennine Mountains|18.9|-3.7|x|2;Lunar South Pole|-89|0|x|1;Tsiolkovskiy|-20.4|129.1|x|2;Mare Orientale|-19.4|-92.8|s|2',
  mercury: 'Caloris Basin|31|166|x|1;Hokusai (bright rays)|57.8|16.8|x|1;Rachmaninoff|27.6|57.6|x|2;Kuiper|-11.3|-31.5|x|2;Beethoven|-20.3|-124.2|x|2',
  mars: 'Olympus Mons|18.65|-133.8|x|1|21200|460,90;Valles Marineris|-13.9|-59.2|s|1|-2600;Gale Crater (Curiosity)|-5.4|137.8|l|1|-1700;Jezero (Perseverance)|18.44|77.45|l|1|-2570;Viking 1|22.27|-47.95|l|2|-3630;Opportunity|-1.95|-5.53|l|2|-1390;Zhurong|25.1|109.9|l|2|-4110;' +
    'Hellas Basin|-42.4|70.5|s|1|-6070;Tharsis Volcanoes|1.57|-112.58|s|1|12700;Elysium Mons|25.02|147.21|x|2|14000;North Polar Cap|87|0|s|1|-2880;Syrtis Major|8.4|69.5|s|2|1700',
};
// ---- star catalogue: id|Name|RA deg|Dec deg|distance ly|class|radius (Sun=1)|fact|known planets (name:au:radius Earth:r|g, comma separated)
export const STARS = ('sol|Sol|0|0|0|G|1|Home.|;' +
  'proxima|Proxima Centauri|217.43|-62.68|4.24|M|0.15|The closest star to the Sun.|Proxima d:0.029:0.8:r,Proxima b:0.0485:1.07:r;' +
  'alphacen|Alpha Centauri A|219.9|-60.83|4.37|G|1.22|A near twin of the Sun, 4.4 light-years away.|;' +
  'barnard|Barnards Star|269.45|4.69|5.96|M|0.19|The fastest-moving star across our sky.|;' +
  'wolf359|Wolf 359|164.12|7.01|7.86|M|0.16|A faint, flaring red dwarf.|;' +
  'sirius|Sirius|101.29|-16.72|8.6|A|1.71|The brightest star in Earths night sky.|;' +
  'eeri|Epsilon Eridani|53.23|-9.46|10.5|K|0.74|A young star wrapped in dust belts.|Epsilon Eridani b:3.5:11:g;' +
  'ross128|Ross 128|176.94|0.8|11|M|0.2|A quiet red dwarf with a temperate world.|Ross 128 b:0.05:1.1:r;' +
  'procyon|Procyon|114.83|5.22|11.5|F|2.05|The Little Dog star, with a white dwarf companion.|;' +
  'tauceti|Tau Ceti|26.02|-15.94|11.9|G|0.79|A calm, Sun-like neighbour.|;' +
  'altair|Altair|297.7|8.87|16.7|A|1.8|Spins so fast it bulges at the equator.|;' +
  'gl581|Gliese 581|229.86|-7.72|20.5|M|0.3|A red dwarf with a family of super-Earths.|Gliese 581 e:0.029:1.3:r,Gliese 581 b:0.041:4:g,Gliese 581 c:0.073:1.6:r;' +
  'vega|Vega|279.23|38.78|25|A|2.4|Once the pole star, and will be again.|;' +
  'fomalhaut|Fomalhaut|344.41|-29.62|25|A|1.84|Ringed by a vast belt of icy debris.|;' +
  'pollux|Pollux|116.33|28.03|33.8|K|8.8|An orange giant with a giant planet.|;' +
  'arcturus|Arcturus|213.92|19.18|36.7|K|25.4|An old orange giant, brightest in the north.|;' +
  'trappist1|TRAPPIST-1|346.62|-5.04|40.7|M|0.12|Seven Earth-sized worlds around a tiny star.|TRAPPIST-1 b:0.0115:1.12:r,TRAPPIST-1 c:0.0158:1.1:r,TRAPPIST-1 d:0.0223:0.79:r,TRAPPIST-1 e:0.0293:0.92:r,TRAPPIST-1 f:0.0385:1.05:r,TRAPPIST-1 g:0.0469:1.13:r,TRAPPIST-1 h:0.0619:0.76:r;' +
  'capella|Capella|79.17|46|42.9|G|12|Four stars posing as one.|;' +
  '51peg|51 Pegasi|344.37|20.77|50.6|G|1.15|Home of the first planet found around a Sun-like star.|51 Pegasi b:0.052:11:g;' +
  'aldebaran|Aldebaran|68.98|16.51|65|K|44|The red eye of Taurus.|;' +
  'regulus|Regulus|152.09|11.97|79|B|3.1|The heart of the Lion.|;' +
  'spica|Spica|201.3|-11.16|250|B|7.5|A hot blue binary in Virgo.|;' +
  'canopus|Canopus|95.99|-52.7|310|F|71|The second-brightest star in the sky.|;' +
  'polaris|Polaris|37.95|89.26|433|F|37.5|The North Star.|;' +
  'betelgeuse|Betelgeuse|88.79|7.41|550|M|500|A red supergiant that will one day explode.|;' +
  'antares|Antares|247.35|-26.43|550|M|500|A red supergiant, rival of Mars.|;' +
  'rigel|Rigel|78.63|-8.2|860|B|79|A blue supergiant, Orions brightest.|;' +
  'kepler452|Kepler-452|296|44.28|1800|G|1.1|Its planet is often called Earths cousin.|Kepler-452 b:1.05:1.6:r;' +
  'deneb|Deneb|310.36|45.28|2600|A|200|One of the most luminous stars known.|').split(';').map((e) => { const f = e.split('|'), K = Math.PI / 180, ra = +f[2] * K, de = +f[3] * K, ob = 23.44 * K;
    const x = Math.cos(de) * Math.cos(ra), y = Math.cos(de) * Math.sin(ra), z = Math.sin(de), ye = y * Math.cos(ob) + z * Math.sin(ob), ze = -y * Math.sin(ob) + z * Math.cos(ob);
    return { id: f[0], name: f[1], ly: +f[4], cls: f[5], rad: +f[6], fact: f[7], planets: f[8], p: [x * +f[4], ze * +f[4], -ye * +f[4]] }; }); // ecliptic frame, game y = ecliptic north
// ---- famous constellations (lines + label points from d3-celestial by Olaf Frohn, BSD-3-Clause): id|name|label RA|label Dec|fact|polylines of RA,Dec (deg)
const CONST_DATA = 'Ori|Orion|84|13|Orion, the hunter. Betelgeuse in his shoulder is a red supergiant, Rigel in his foot a blue one.|91.89,14.77 88.6,20.28 90.98,20.14 92.98,14.21 90.6,9.65 88.79,7.41 81.28,6.35 73.72,10.15;74.64,1.71 73.56,2.44 72.8,5.61 72.46,6.96 72.65,8.9 73.72,10.15 74.09,13.51 76.14,15.4 77.42,15.6;78.63,-8.2 81.12,-2.4 83,-0.3 81.28,6.35 83.78,9.93 88.79,7.41 85.19,-1.94 86.94,-9.67;85.19,-1.94 84.05,-1.2 83,-0.3#UMa|Ursa Major|165|48|Ursa Major, the Great Bear. Its seven brightest stars form the Big Dipper.|183.86,57.03 165.93,61.75 165.46,56.38 178.46,53.69 183.86,57.03 193.51,55.96 200.98,54.93 206.89,49.31;178.46,53.69 176.51,47.78 169.62,33.09 169.55,31.53;176.51,47.78 167.42,44.5 155.58,41.5;167.42,44.5 154.27,42.91;165.93,61.75 142.88,63.06 127.57,60.72 147.75,59.04 165.46,56.38;165.46,56.38 148.03,54.06 143.21,51.68 134.8,48.04;135.91,47.16 143.21,51.68#UMi|Ursa Minor|226.5|68|Ursa Minor, the Little Bear. Polaris, the North Star, is the tip of its tail.|236.01,77.79 244.38,75.76 230.18,71.83 222.68,74.16 236.01,77.79 251.49,82.04 263.05,86.59 37.95,89.26#Cas|Cassiopeia|354|55.5|Cassiopeia, the queen. Her five bright stars form a W.|28.6,63.67 21.45,60.24 14.18,60.72 10.13,56.54 2.29,59.15#Cyg|Cygnus|307.5|50|Cygnus, the swan, flies along the Milky Way. Deneb marks its tail.|318.23,30.23 311.55,33.97 305.56,40.26 296.24,45.13 292.43,51.73 289.28,53.37;310.36,45.28 305.56,40.26 299.08,35.08 292.68,27.96#Lyr|Lyra|279|30|Lyra, the lyre. Vega, 25 light-years away, is one of the brightest stars in the sky.|281.19,37.61 281.09,39.61 279.23,38.78 281.19,37.61 283.63,36.9 284.74,32.69 282.52,33.36 281.19,37.61#Aql|Aquila|291|8|Aquila, the eagle. Altair, Vega and Deneb form the Summer Triangle.|296.56,10.61 297.7,8.87 298.83,6.41 302.83,-0.82 298.12,1.01 291.37,3.11 286.35,13.86 297.7,8.87 291.37,3.11 286.56,-4.88#Sco|Scorpius|249|-38|Scorpius, the scorpion. Red Antares, its heart, is hundreds of times wider than the Sun.|239.71,-26.11 240.08,-22.62 241.36,-19.81;240.08,-22.62 245.3,-25.59 247.35,-26.43 248.97,-28.22 252.54,-34.29 252.97,-38.05 253.65,-42.36 258.04,-43.24 264.33,-43 266.9,-40.13 265.62,-39.03 263.4,-37.1#Sgr|Sagittarius|292.5|-34|Sagittarius, the archer. The centre of our galaxy lies in this direction.|274.41,-36.76 276.04,-34.38 275.25,-29.83 276.99,-25.42 273.44,-21.06;290.66,-44.46 290.97,-40.62 285.65,-29.88 281.41,-26.99 276.99,-25.42;298.82,-41.87 299.93,-35.28 298.96,-26.3 294.18,-24.88 291.32,-24.51 288.89,-25.26 283.82,-26.3 281.41,-26.99 275.25,-29.83 271.45,-30.42 276.04,-34.38 285.65,-29.88 286.74,-27.67 283.82,-26.3 286.17,-21.74 287.44,-21.02 289.41,-18.95 290.42,-17.85 290.43,-15.96;286.17,-21.74 284.43,-21.11 283.54,-22.74 283.82,-26.3#Leo|Leo|159|15|Leo, the lion. Regulus marks its heart.|152.09,11.97 151.83,16.76 154.99,19.84 168.53,20.52 177.26,14.57 168.56,15.43 152.09,11.97;154.99,19.84 154.17,23.42 148.19,26.01 146.46,23.77#Gem|Gemini|107.25|23.5|Gemini, the twins: the bright stars Castor and Pollux.|93.72,22.51 95.74,22.51 100.98,25.13 107.78,30.25 113.65,31.89 116.33,28.03 113.98,26.9 110.03,21.98 106.03,20.57 99.43,16.4 101.32,12.9;110.03,21.98 109.52,16.54#Tau|Taurus|54|15|Taurus, the bull. Red Aldebaran is its eye; the Pleiades cluster rides on its back.|84.41,21.14 68.98,16.51 67.17,15.87 64.95,15.63 65.73,17.54 67.15,19.18 81.57,28.61;64.95,15.63 60.17,12.49 51.79,9.73 60.79,5.99;51.79,9.73 51.2,9.03 54.22,0.4#Vir|Virgo|199.5|-4|Virgo, the maiden. Spica is its brightest star.|176.46,6.53 177.67,1.76 184.98,-0.67 190.42,-1.45 197.49,-5.54 201.3,-11.16 214,-6 220.77,-5.66;195.54,10.96 193.9,3.4 190.42,-1.45;197.49,-5.54 203.67,-0.6 210.41,1.54 221.56,1.89#Aqr|Aquarius|337.5|-5|Aquarius, the water bearer, one of the twelve signs of the zodiac.|311.92,-9.5 313.16,-8.98 322.89,-5.57 331.45,-0.32 335.41,-1.39 337.21,-0.02 338.84,-0.12 343.15,-7.58 349.48,-9.18 347.36,-21.17;322.89,-5.57 331.61,-13.87;331.45,-0.32 334.21,-7.78;337.21,-0.02 336.32,1.38;350.74,-20.1 349.48,-9.18 355.44,-17.82#Ari|Aries|42|22|Aries, the ram, one of the twelve signs of the zodiac.|42.5,27.26 31.79,23.46 28.66,20.81 28.38,19.29#Cnc|Cancer|128.25|27|Cancer, the crab. Faint, but it holds the Beehive star cluster.|134.62,11.86 131.17,18.15 130.82,21.47 131.67,28.77;131.17,18.15 124.13,9.19#Lib|Libra|231|-26|Libra, the scales, one of the twelve signs of the zodiac.|226.02,-25.28 222.72,-16.04 229.25,-9.38 233.88,-14.79 234.26,-28.14 234.66,-29.78;222.72,-16.04 233.88,-14.79#Cap|Capricornus|315|-22|Capricornus, the sea goat, one of the twelve signs of the zodiac.|304.41,-12.51 305.25,-14.78 307.22,-17.81 311.52,-25.27 312.96,-26.92 321.67,-22.41 326.76,-16.13 325.02,-16.66 320.56,-16.83 316.49,-17.23 304.41,-12.51#Psc|Pisces|19.5|15|Pisces, the fishes, one of the twelve signs of the zodiac.|18.44,24.58 17.92,30.09 19.87,27.26 18.44,24.58 17.86,21.03 22.87,15.35 26.35,9.16 30.51,2.76 28.39,3.19 25.36,5.49 22.55,6.14 18.43,7.58 15.74,7.89 12.17,7.59 359.83,6.86 354.99,5.63 351.99,6.38 350.09,5.38 349.29,3.28 351.73,1.26 355.51,1.78 356.6,3.49 354.99,5.63;349.29,3.28 345.97,3.82#CMa|Canis Major|97.5|-26|Canis Major, the great dog. Sirius is the brightest star in the night sky.|95.67,-17.96 101.29,-16.72 105.76,-23.83 107.1,-26.39 105.43,-27.93 104.66,-28.97 95.08,-30.06;111.02,-29.3 107.1,-26.39;101.29,-16.72 104.03,-17.05 105.94,-15.63 103.55,-12.04 104.03,-17.05#CMi|Canis Minor|109.5|5|Canis Minor, the little dog. Procyon is only 11.5 light-years away.|114.83,5.22 111.79,8.29#Peg|Pegasus|334.5|16|Pegasus, the winged horse. Its Great Square is an autumn landmark.|332.5,33.18 340.75,30.22 345.94,28.08 2.1,29.09 3.31,15.18 346.19,15.21 341.67,12.17 340.37,10.83 332.55,6.2 326.05,9.88;346.19,15.21 345.94,28.08 342.5,24.6 341.63,23.57 331.75,25.35 326.16,25.64#And|Andromeda|0.75|43|Andromeda, the princess. The Andromeda Galaxy, 2.5 million light-years away, is visible here.|30.97,42.33 17.43,35.62 9.83,30.86 2.1,29.09;14.3,23.42 11.83,24.27 9.64,29.31 9.83,30.86 9.22,33.72 354.53,43.27 345.48,42.33;354.53,43.27 355.1,44.33 354.39,46.46;17.43,35.62 14.19,38.5 12.45,41.08 17.38,47.24 24.5,48.63;355.1,44.33 356.51,46.42#Per|Perseus|66|45|Perseus, the hero. Algol, the demon star, dims every 2.9 days.|56.08,32.29 58.53,31.88 59.74,35.79 59.46,40.01 56.3,42.58 55.73,47.79 54.12,48.19 51.08,49.86 46.2,53.51 42.67,55.9 43.56,52.76 47.27,49.61 47.37,44.86 47.04,40.96 47.82,39.61 46.29,38.84 44.69,39.66 44.92,41.03 47.04,40.96;61.65,50.35 63.72,48.41 62.17,47.71 55.73,47.79;47.27,49.61 41.05,49.23 25.92,50.69#Aur|Auriga|82.5|37|Auriga, the charioteer. Capella is its brightest star.|89.88,44.95 79.17,46 76.63,41.23 74.25,33.17 81.57,28.61 89.93,37.21 89.88,44.95 89.88,54.28 79.17,46 75.49,43.82 75.62,41.08#Boo|Bootes|223.5|35|Bootes, the herdsman. Orange Arcturus is the brightest star of the northern sky.|206.82,17.46 208.67,18.4 213.92,19.18 217.96,30.37 218.02,38.31 225.49,40.39 228.88,33.31 221.25,27.07 213.92,19.18 220.29,13.73;218.02,38.31 214.1,46.09 213.37,51.79 216.3,51.85 214.1,46.09#Her|Hercules|253.5|35|Hercules, the hero. It holds the great globular cluster M13.|245.48,19.15 247.56,21.49 250.32,31.6 250.72,38.92 248.53,42.44 244.94,46.31 242.19,44.93 238.17,42.45;250.32,31.6 255.07,30.93;250.72,38.92 258.76,36.81;269.06,37.25 260.92,37.15 258.76,36.81 255.07,30.93 258.76,24.84 266.61,27.72 269.44,29.25 271.89,28.76;258.66,14.39 247.56,21.49#Dra|Draco|268.5|64|Draco, the dragon, coils around the north celestial pole.|268.38,56.87 269.15,51.49 262.61,52.3 263.07,55.17 268.38,56.87 288.14,67.66 275.19,71.34 257.2,65.71 246,61.51 240.47,58.57 231.23,58.97 211.1,64.38 188.37,69.79 172.85,69.33;275.19,71.34 275.26,72.73;288.14,67.66 297.04,70.27#Cru|Crux|193.5|-62|Crux, the Southern Cross: the smallest constellation, and a guide to the south.|191.93,-59.69 183.79,-58.75;186.65,-63.1 187.79,-57.11#Cen|Centaurus|199.5|-40|Centaurus, the centaur. Alpha Centauri is the nearest star system, 4.4 light-years away.|170.25,-54.49 182.09,-50.72 187.01,-50.23 190.38,-48.96 204.97,-53.47 208.88,-47.29 207.4,-42.47 207.38,-41.69 211.67,-36.37 218.88,-42.16 224.79,-42.1;207.38,-41.69 200.15,-36.71;219.9,-60.84 204.97,-53.47 210.96,-60.37;187.01,-50.23 182.91,-52.37 172.94,-59.44#Car|Carina|144|-66|Carina, the keel. Canopus is the second-brightest star in the night sky.|99.44,-43.2 95.99,-52.7 138.3,-69.72 153.43,-70.04 160.74,-64.39 158.01,-61.69 154.27,-61.33 139.27,-59.28 125.63,-59.51 119.19,-52.98 122.38,-47.34 131.18,-54.71 139.27,-59.28;160.74,-64.39 166.64,-62.42 167.14,-61.95 168.15,-60.32 167.15,-58.98 163.37,-58.85 158.01,-61.69#Cep|Cepheus|337.5|71|Cepheus, the king. Delta Cephei gave its name to the Cepheid stars that measure cosmic distances.|307.4,62.99 311.32,61.84 319.64,62.59 325.88,58.78 333.76,57.04 332.71,58.2 337.29,58.42 342.42,66.2 354.84,77.63 322.17,70.56 319.64,62.59;322.17,70.56 342.42,66.2#CrB|Corona Borealis|238.5|32|Corona Borealis, the northern crown.|233.23,31.36 231.96,29.11 233.67,26.71 235.69,26.3 237.4,26.07 239.4,26.88 240.36,29.85#Del|Delphinus|309|6|Delphinus, the dolphin.|308.3,11.3 309.39,14.6 309.91,15.91 311.66,16.12 310.86,15.07 309.39,14.6';
export const CONSTELLATIONS = CONST_DATA.split('#').map((e) => { const f = e.split('|'), K = Math.PI / 180, ob = 23.4393 * K;
  const dir = (ra, de) => { const x = Math.cos(de * K) * Math.cos(ra * K), y = Math.cos(de * K) * Math.sin(ra * K), z = Math.sin(de * K); return [x, -y * Math.sin(ob) + z * Math.cos(ob), -(y * Math.cos(ob) + z * Math.sin(ob))]; }; // equatorial -> game (ecliptic) frame, as the stars
  return { id: f[0], name: f[1], fact: f[4], ra: +f[2], dec: +f[3], lab: dir(+f[2], +f[3]), lines: f[5].split(';').map((l) => l.split(' ').map((p) => { const q = p.split(','); return dir(+q[0], +q[1]); })) }; });
// ---- reference frames. Game frame = ecliptic J2000 with y = ecliptic north (game x = equinox, game z = -ecliptic y).
const OBL = 23.4393 * Math.PI / 180;
const eq2game = (v) => [v[0], -v[1] * Math.sin(OBL) + v[2] * Math.cos(OBL), -(v[1] * Math.cos(OBL) + v[2] * Math.sin(OBL))];
const GXB = [[-0.0548755604, -0.8734370902, -0.4838350155], [0.4941094279, -0.44482963, 0.7469822445], [-0.867666149, -0.1980763734, 0.4559837762]]; // galactic l=0, l=90, NGP in equatorial J2000
const gal2game = (v) => eq2game([0, 1, 2].map((k) => v[0] * GXB[0][k] - v[2] * GXB[1][k] + v[1] * GXB[2][k])); // galaxy frame (x to GC, y = NGP, -z = l90) -> game
const GM = [gal2game([1, 0, 0]), gal2game([0, 1, 0]), gal2game([0, 0, 1])]; // columns of galaxy->game
const toGame = (v) => [0, 1, 2].map((k) => v[0] * GM[0][k] + v[1] * GM[1][k] + v[2] * GM[2][k]);
const toGal = (v) => GM.map((c) => c[0] * v[0] + c[1] * v[1] + c[2] * v[2]);
const eqv = (ra, de) => { const K = Math.PI / 180; return [Math.cos(de * K) * Math.cos(ra * K), Math.cos(de * K) * Math.sin(ra * K), Math.sin(de * K)]; };
const diskN = (ra, de, pa, inc) => { const K = Math.PI / 180, d = eqv(ra, de), N = [-Math.sin(de * K) * Math.cos(ra * K), -Math.sin(de * K) * Math.sin(ra * K), Math.cos(de * K)], E = [-Math.sin(ra * K), Math.cos(ra * K), 0];
  const m = [0, 1, 2].map((k) => Math.cos(pa * K) * N[k] + Math.sin(pa * K) * E[k]), c = [m[1] * d[2] - m[2] * d[1], m[2] * d[0] - m[0] * d[2], m[0] * d[1] - m[1] * d[0]];
  return toGal(eq2game([0, 1, 2].map((k) => Math.cos(inc * K) * d[k] + Math.sin(inc * K) * c[k]))); }; // real disk orientation from position angle + inclination
// ---- Local Group: galactic l/b + distance from the Sun -> galaxy-frame positions (ly). Sun sits 26,000 ly from the Milky Way's centre.
const SUN_G = [-26000, 65, 0];
const gdir = (l, b) => { const K = Math.PI / 180; return [Math.cos(b * K) * Math.cos(l * K), Math.sin(b * K), -Math.cos(b * K) * Math.sin(l * K)]; };
const gnorm = (v) => { const l = Math.hypot(v[0], v[1], v[2]); return v.map((x) => x / l); };
export const GALAXIES = [ // id, name, l, b, distance ly, radius ly, arm pitch (0 = irregular), inclination to our line of sight, fact, arrival star name
  ['milkyway', 'Milky Way', 0, 0, 0, 52000, 0.22, 0, 'Our home: a barred spiral of some 200 billion stars.', 'Sol'],
  ['lmc', 'Large Magellanic Cloud', 280.5, -32.9, 163000, 7000, 0, [80.89, -69.76, 170, 35], 'A satellite galaxy, visible to the naked eye from the south.', 'Tarantula Reach'],
  ['smc', 'Small Magellanic Cloud', 302.8, -44.3, 203000, 3500, 0, [13.19, -72.83, 45, 60], 'A small irregular galaxy torn by the Milky Way and the LMC.', 'Hydri Drift'],
  ['m31', 'Andromeda Galaxy', 121.2, -21.6, 2540000, 110000, 0.2, [10.685, 41.269, 38, 77], 'The nearest large galaxy; it will merge with ours in about 4.5 billion years.', 'Andromeda Prime'],
  ['m33', 'Triangulum Galaxy', 133.6, -31.3, 2730000, 30000, 0.32, [23.462, 30.66, 23, 55], 'A loose spiral and the third-largest member of the Local Group.', 'Triangulum Vane'],
].map(([id, name, l, b, d, R, pitch, ori, fact, sn]) => {
  const dir = gdir(l, b), p = id === 'milkyway' ? [0, 0, 0] : [SUN_G[0] + dir[0] * d, SUN_G[1] + dir[1] * d, SUN_G[2] + dir[2] * d];
  const n = ori ? gnorm(diskN(...ori)) : [0, 1, 0];
  return { id, name, p, n, R, pitch, fact, sn, ly: d };
});
const f3 = (v) => v.map((x) => (+x).toFixed(3)).join(',');
const GX_WGSL = `fn gxAll(ro:vec3f,rd:vec3f,sky:f32)->vec3f{var e=vec3f(0.);
${GALAXIES.map((G) => `{let c=vec3f(${f3(G.p)});let v=c-ro;let dl=length(v);if(sky<.5||(dl>${(G.R * 1.6).toFixed(1)}&&dot(rd,v/dl)>cos(atan(${(G.R * 1.3).toFixed(1)}/dl)))){e+=gxDisk(ro,rd,c,vec3f(${f3(G.n)}),${G.R.toFixed(1)},${G.pitch.toFixed(3)});}}`).join('')}
return e;}`;
// ---- HYG v4.1 (astronexus, CC BY-SA): every star brighter than magnitude 4.5 with a known distance (911). Name|RA deg|Dec deg|ly|class|radius
const HYG = 'Sirius|101.29|-16.72|8.6|A|2.2;Canopus|95.99|-52.70|309.2|F|92;Arcturus|213.92|19.18|36.7|K|18;Rigil Kentaurus|219.91|-60.83|4.3|G|1.3;Vega|279.23|38.78|25.0|A|3.2;Capella|79.17|46.00|42.8|M|36;Rigel|78.63|-8.20|862.8|B|33;Procyon|114.83|5.22|11.5|F|2.1;Achernar|24.43|-57.24|139.4|B|4.8;Betelgeuse|88.79|7.41|497.9|M|3.5e+02;Hadar|210.96|-60.37|392.0|B|12;Altair|297.70|8.87|16.7|A|1.5;Acrux|186.65|-63.10|322.0|B|9.5;Aldebaran|68.98|16.51|66.6|K|22;Spica|201.30|-11.16|249.7|B|6.7;Antares|247.35|-26.43|553.7|M|3e+02;Pollux|116.33|28.03|33.8|K|9.7;Fomalhaut|344.41|-29.62|25.1|A|1.9;Mimosa|191.93|-59.69|278.5|B|6.6;Deneb|310.36|45.28|1411.9|A|1e+02;Toliman|219.91|-60.84|4.3|K|1.1;Regulus|152.09|11.97|79.3|B|1.8;Adhara|104.66|-28.97|405.2|B|8.5;Castor|113.65|31.89|50.9|A|3.2;Gacrux|187.79|-57.11|88.6|M|37;Shaula|263.40|-37.10|571.2|B|11;Bellatrix|81.28|6.35|252.4|B|5;Elnath|81.57|28.61|133.9|B|2.6;Miaplacidus|138.30|-69.72|113.2|A|6.9;Alnilam|84.05|-1.20|1976.7|B|38;Alnair|332.06|-46.96|101.0|B|1.9;Alnitak|85.19|-1.94|736.2|O|2.6;Gamma2 Velorum|122.38|-47.34|1117.0|G|1.5e+02;Alioth|193.51|55.96|82.6|A|4.8;Mirfak|51.08|49.86|506.5|F|50;Kaus Australis|276.04|-34.38|143.3|B|2.6;Dubhe|165.93|61.75|122.9|F|12;Wezen|107.10|-26.39|1606.7|F|1.5e+02;Alkaid|206.89|49.31|103.9|B|1.9;Avior|125.63|-59.51|605.1|K|1.3e+02;Sargas|264.33|-43.00|300.3|F|29;Menkalinan|89.88|44.95|81.1|A|4.4;Atria|252.17|-69.03|390.6|K|79;Alhena|99.43|16.40|109.3|A|5.9;Alsephina|131.18|-54.71|80.6|A|4.3;Peacock|306.41|-56.74|178.8|B|3.1;Polaris|37.95|89.26|432.6|F|39;Mirzam|95.67|-17.96|492.7|B|8.3;Alphard|141.90|-8.66|180.3|K|35;Hamal|31.79|23.46|65.8|K|13;Algieba|154.99|19.84|130.1|K|25;Diphda|10.90|-17.99|96.3|K|18;Nunki|283.82|-26.30|227.8|B|3.7;Menkent|211.67|-36.37|58.8|K|11;Alpheratz|2.10|29.09|97.0|B|1.6;Mirach|17.43|35.62|197.4|M|66;Saiph|86.94|-9.67|647.1|B|10;Kochab|222.68|74.16|130.9|K|25;Tiaki|340.67|-46.88|177.0|M|59;Rasalhague|263.73|12.56|48.6|A|2.4;Algol|47.04|40.96|89.9|B|1.4;Almach|30.97|42.33|393.0|B|6.3;Denebola|177.26|14.57|35.9|A|1.8;Cih|14.18|60.72|549.1|B|8.6;Gamma Centauri|190.38|-48.96|130.1|A|6.2;Naos|120.90|-40.00|1083.6|O|3;Aspidiske|139.27|-59.28|765.6|A|36;Alphecca|233.67|26.71|75.0|A|3.5;Suhail|137.00|-43.43|544.5|K|95;Mizar|200.98|54.93|85.8|A|4;Sadr|305.56|40.26|1832.3|F|1.5e+02;Schedar|10.13|56.54|228.2|K|40;Eltanin|269.15|51.49|154.3|K|27;Mintaka|83.00|-0.30|692.5|O|1.9;Caph|2.29|59.15|54.7|F|4.3;Epsilon Centauri|204.97|-53.47|427.5|B|6.3;Dschubba|240.08|-22.62|491.2|B|7.2;Larawag|252.54|-34.29|63.7|K|11;Alpha Lupi|220.48|-47.39|464.6|B|6.8;Eta Centauri|218.88|-42.16|305.7|B|4.4;Merak|165.46|56.38|79.7|A|3.6;Izar|221.25|27.07|202.6|A|9;Enif|326.05|9.88|689.5|K|1.1e+02;Kappa Scorpii|265.62|-39.03|483.2|B|6.8;Ankaa|6.57|-42.31|84.7|K|14;Phecda|178.46|53.69|83.2|A|3.6;Sabik|257.59|-15.72|88.4|A|3.8;Scheat|345.94|28.08|196.0|M|55;Aludra|111.02|-29.30|1988.8|B|27;Alderamin|319.64|62.59|49.0|A|2.1;Markeb|140.53|-55.01|572.2|B|7.7;Aljanah|311.55|33.97|72.7|K|11;Markab|346.19|15.21|133.3|B|1.8;Menkar|45.57|4.09|249.2|M|67;Zeta Ophiuchi|249.29|-10.57|366.1|O|0.88;Zeta Centauri|208.89|-47.29|381.9|B|5;Zosma|168.53|20.52|58.4|A|2.4;Acrab|241.36|-19.81|404.2|B|5.2;Arneb|83.18|-17.82|2218.7|F|1.5e+02;Delta Centauri|182.09|-50.72|415.0|B|5.3;Gienah|183.95|-17.54|153.6|B|2;Ascella|285.65|-29.88|88.2|A|3.5;Zubeneschamali|229.25|-9.38|185.1|B|2.3;Unukalhai|236.07|6.43|74.0|K|11;Sheratan|28.66|20.81|58.7|A|2.3;Phact|84.91|-34.07|261.3|B|3.2;Mahasim|89.93|37.21|165.6|A|6.4;Kraz|188.60|-23.40|145.7|G|13;Ruchbah|21.45|60.24|99.4|A|3.8;Muphrid|208.67|18.40|37.2|G|3.3;Beta Lupi|224.63|-43.13|382.8|B|4.7;Hassaleh|74.25|33.17|493.4|K|70;Mu Velorum|161.69|-49.42|117.2|G|10;Alpha Muscae|189.30|-69.14|315.4|B|3.8;Lesath|262.69|-37.30|576.2|B|7;Pi Puppis|109.29|-37.10|807.3|K|1.1e+02;Kaus Media|275.25|-29.83|347.7|K|49;Tarazed|296.56|10.61|394.9|K|55;Yed Prior|243.59|-3.69|171.1|M|42;Athebyne|246.00|61.51|92.1|G|7.9;Theta Carinae|160.74|-64.39|455.5|B|5.4;Porrima|190.42|-1.45|38.1|F|2.4;Hatysa|83.86|-5.91|2329.7|O|5.1;Iota Centauri|200.15|-36.71|58.8|A|2.2;Zubenelgenubi|222.72|-16.04|75.8|A|2.8;Cebalrai|265.87|4.57|81.8|K|11;Cursa|76.96|-5.09|89.4|A|3.3;Kornephoros|247.56|21.49|139.1|G|12;Rasalgethi|258.66|14.39|359.6|M|87;Imai|183.79|-58.75|345.1|B|4;Rastaban|262.61|52.30|380.1|G|32;Gamma Lupi|233.79|-41.17|420.8|B|4.9;Nihal|82.06|-20.76|160.4|G|13;Zeta Herculis|250.32|31.60|35.0|F|2.1;Beta Hydri|6.42|-77.25|24.3|G|2;Paikauhale|248.97|-28.22|474.1|B|5.4;Kaus Borealis|276.99|-25.42|78.2|K|10;Algenib|3.31|15.18|391.5|B|4.5;Tureis|121.89|-24.30|63.5|F|3.9;Beta Trianguli Australis|238.79|-63.43|40.4|F|2.5;Zeta Persei|58.53|31.88|751.5|B|8.6;Beta Arae|261.32|-55.53|645.9|K|85;Alpha Arae|262.96|-49.88|267.3|B|3;Alcyone|56.87|24.11|403.2|B|4.6;Vindemiatrix|195.54|10.96|109.6|G|8.9;Deneb Algedi|326.76|-16.13|38.7|A|1.4;Castor B|113.65|31.89|51.5|A|1.8;Alpha Hydri|29.69|-61.57|71.8|F|4.3;Fawaris|296.24|45.13|165.0|B|1.9;Tejat|95.74|22.51|231.6|M|54;Gamma Trianguli Australis|229.73|-68.68|183.9|A|6.4;Alpha Tucanae|334.63|-60.26|199.7|K|26;Acamar|44.57|-40.30|161.2|A|5.6;Albaldah|287.44|-21.02|509.6|F|30;Gomeisa|111.79|8.29|161.7|B|1.8;Cor Caroli|194.01|38.32|114.8|A|4;Fang|239.71|-26.11|585.6|B|6.5;Epsilon Persei|59.46|40.01|638.3|B|7.1;Alniyat|245.30|-25.59|696.9|B|7.7;Sadalsuud|322.89|-5.57|537.3|G|43;Gamma Persei|46.20|53.51|243.2|G|19;Upsilon Carinae|146.78|-65.07|1436.8|A|49;Matar|340.75|30.22|214.3|G|17;Tau Puppis|102.48|-50.61|182.0|K|23;Algorab|187.47|-16.52|86.9|B|0.94;Sadalmelik|331.45|-0.32|523.5|G|41;Zaurak|59.51|-13.51|203.3|M|45;Tianguan|84.41|21.14|445.0|B|4.8;Ras Elased Australis|146.46|23.77|246.7|G|19;Alnasl|271.45|-30.42|96.9|K|12;Gamma Hydrae|199.73|-23.17|133.8|G|10;Iota1 Scorpii|266.90|-40.13|1929.9|F|1.1e+02;Okab|286.35|13.86|83.0|A|2.7;Beta Trianguli|32.39|34.99|126.9|A|4.2;Psi Ursae Majoris|167.42|44.50|144.5|K|18;Pherkad|230.18|71.83|486.8|A|16;Xamidimura|252.97|-38.05|501.0|B|5.3;Aldhanab|328.48|-37.36|211.1|B|2.2;Delta Persei|55.73|47.79|516.1|B|5.4;Furud|95.08|-30.06|362.4|B|3.8;Omicron2 Canis Majoris|105.76|-23.83|2764.0|B|29;Epsilon Corvi|182.53|-22.62|317.9|K|39;Almaaz|75.49|43.82|2131.7|F|1.2e+02;Beta Muscae|191.57|-68.11|341.5|B|3.5;Seginus|218.02|38.31|86.8|A|2.8;Albireo|292.68|27.96|434.3|K|52;Dabih|305.25|-14.78|326.8|A|11;Mebsuta|100.98|25.13|845.0|A|27;Tania Australis|155.58|41.50|230.3|M|49;Altais|288.14|67.66|97.4|G|7.2;Eta Sagittarii|274.41|-36.76|145.9|M|30;Zeta Hydrae|133.85|5.95|167.2|G|12;Nu Hydrae|162.41|-16.19|143.7|K|17;Lambda Centauri|173.95|-63.02|419.8|B|4.2;Alpha Indi|309.39|-47.29|98.3|K|11;Wazn|87.74|-35.77|87.2|K|10;Talitha|134.80|48.04|47.3|A|1.5;Zeta Arae|254.66|-55.99|486.1|K|56;Sarin|258.76|24.84|75.1|A|2.3;Kappa Centauri|224.79|-42.10|383.3|B|3.8;Alpha Lyncis|140.26|34.39|203.1|M|42;HD 82668|142.81|-57.03|238.9|K|27;Pi Herculis|258.76|36.81|376.6|K|43;Nu Puppis|99.44|-43.20|371.5|B|3.6;Theta Ursae Majoris|143.22|51.68|44.0|F|2.3;Aldhibah|257.20|65.71|328.5|B|3.2;Phi Sagittarii|281.41|-26.99|239.3|B|2.3;Haedus|76.63|41.23|243.4|B|2.4;Alpha Circini|220.63|-64.98|54.0|F|2.8;Tabit|72.46|6.96|26.3|F|1.4;Epsilon Leporis|76.37|-22.37|213.3|K|24;Kappa Ophiuchi|254.42|9.38|91.5|K|10;Fuyue|267.46|-37.04|125.8|K|14;Zeta Cygni|318.23|30.23|143.1|G|9.8;Errai|354.84|77.63|46.0|K|5.1;Delta Lupi|230.34|-40.65|883.9|B|8.4;Yed Posterior|244.58|-4.69|106.4|G|7.3;Eta Serpentis|275.33|-2.90|60.5|K|6.7;Alfirk|322.16|70.56|685.2|B|6.5;Alpha Pictoris|102.05|-61.94|96.6|A|2.8;Theta Aquilae|302.83|-0.82|286.4|B|2.7;Sigma Puppis|112.31|-43.30|193.7|K|21;Pi Hydrae|211.59|-26.68|101.0|K|11;Brachium|226.02|-25.28|288.4|M|56;Sulafat|284.74|32.69|620.1|B|5.8;Gamma Hydri|56.81|-74.24|214.0|M|41;Delta Andromedae|9.83|30.86|105.5|K|11;Theta Ophiuchi|260.50|-25.00|436.0|B|4.1;Skat|343.66|-15.82|160.6|A|4.7;Mu Leporis|78.23|-16.21|185.9|B|1.7;Omega Carinae|153.43|-70.04|341.9|B|3.2;Edasich|231.23|58.97|101.2|K|11;Alpha Doradus|68.50|-55.04|168.6|A|4.8;HD 91465|158.01|-61.69|483.2|B|4.4;Propus|93.72|22.51|384.6|M|73;Gamma Arae|261.35|-56.38|1113.2|B|10;Rho Persei|46.29|38.84|307.7|M|58;Megrez|183.86|57.03|80.5|A|2.3;Eta Scorpii|258.04|-43.24|73.5|F|3.6;Nu Ophiuchi|269.76|-9.77|150.7|K|16;Tau Sagittarii|286.74|-27.67|121.6|K|13;Alpha Reticuli|63.61|-62.47|161.6|G|11;Chertan|168.56|15.43|165.1|A|4.7;Azmidi|117.32|-24.86|1199.1|G|78;Segin|28.60|63.67|411.8|B|3.7;Eta Orionis|81.12|-2.40|976.5|B|8.8;Alzirr|101.32|12.90|58.7|F|2.8;Muscida|127.57|60.72|179.1|G|12;Delta Aquilae|291.37|3.11|50.6|F|2.4;Epsilon Lupi|230.67|-44.69|512.0|B|4.6;Ashlesha|131.69|6.42|129.3|G|8.2;Heze|203.67|-0.60|74.1|A|2;Meissa|83.78|9.93|1098.2|O|1.8;HD 89388|154.27|-61.33|657.6|K|67;Minelauva|193.90|3.40|198.4|M|36;Zeta Cephei|332.71|58.20|836.3|K|86;Chamukuy|67.17|15.87|150.4|A|4.1;Gamma Phoenicis|22.09|-43.32|233.6|K|24;Lambda Tauri|60.17|12.49|483.9|B|4.2;Nu Centauri|207.38|-41.69|436.6|B|3.8;Zeta Lupi|228.07|-52.10|117.3|G|7.4;Eta Cephei|311.32|61.84|46.5|K|4.7;Homam|340.37|10.83|204.4|B|1.8;Mothallah|28.27|29.58|63.3|F|2.9;Eta Lupi|240.03|-38.40|441.9|B|3.8;Mu Herculis|266.61|27.72|27.1|G|1.7;Beta Pavonis|311.24|-66.20|135.1|A|3.7;HD 79351|137.74|-58.97|446.8|B|3.9;Adhafera|154.17|23.42|274.1|F|13;Lambda Aquilae|286.56|-4.88|123.7|B|1.1;Tania Borealis|154.27|42.91|137.5|A|3.7;Achird|12.27|57.82|19.4|G|1.2;Eta Ceti|17.15|-10.18|123.9|K|12;Chi Carinae|119.19|-52.98|454.9|B|3.9;Delta Bootis|228.88|33.31|121.8|G|7.5;Kaffaljidhma|40.83|3.24|79.6|A|2.1;Mu Centauri|207.40|-42.47|505.7|B|4.3;Eta Leonis|151.83|16.76|1269.1|A|33;Eta Herculis|250.72|38.92|108.6|G|6.6;Tau Ceti|26.02|-15.94|11.9|G|0.72;Nganurganity|105.43|-27.93|1120.8|K|1.1e+02;Alula Borealis|169.62|33.09|399.2|K|39;Nekkar|225.49|40.39|225.2|G|14;Alpha Telescopii|276.74|-45.97|277.8|B|2.3;Epsilon Gruis|342.14|-51.32|128.9|A|3.4;Kappa Canis Majoris|102.46|-32.51|658.9|B|5.5;Wasat|110.03|21.98|60.5|F|2.7;Iota Cephei|342.42|66.20|115.3|K|11;Gamma Sagittae|299.69|19.49|258.4|K|25;Sadalbari|342.50|24.60|106.1|M|18;Rana|55.81|-9.76|29.5|K|2.9;Subra|145.29|9.89|130.3|A|3.4;Phi Velorum|149.22|-54.57|1591.0|B|13;Sheliak|282.52|33.36|962.1|A|25;Xi2 Sagittarii|284.43|-21.11|365.2|G|22;Biham|332.55|6.20|92.3|A|2.4;Gamma Virginis|190.41|-1.45|38.6|F|1.7;Ain|67.15|19.18|146.7|K|14;Tarf|124.13|9.19|303.4|K|29;Xi Hydrae|173.25|-31.86|129.6|G|7.7;Mu Serpentis|237.41|-3.43|169.6|A|4.4;Xi Serpentis|264.40|-15.40|105.3|F|4.6;Upsilon4 Eridani|64.47|-33.80|177.9|B|1.5;Zeta Leporis|86.74|-14.82|70.5|A|1.8;Iota Lupi|214.85|-46.06|338.0|B|2.8;Chi Draconis|275.26|72.73|26.3|F|1.1;Delta Pavonis|302.18|-66.18|19.9|G|1.2;Iota Ceti|4.86|-8.82|274.5|K|26;Phi Eridani|34.13|-51.51|153.7|B|1.3;Delta Crateris|169.84|-14.78|185.7|K|18;Pipirima|253.08|-38.02|474.1|B|3.9;Kappa Geminorum|116.11|24.40|141.4|G|8.2;Alkaphrah|135.91|47.16|358.4|A|9.1;Rho Bootis|217.96|30.37|160.1|K|15;Phi1 Lupi|230.45|-36.26|275.0|K|26;Lambda Geminorum|109.52|16.54|100.9|A|2.5;Algedi|304.51|-12.54|105.8|G|6.1;Nembus|24.50|48.63|177.2|K|17;Tau Orionis|79.40|-6.84|494.2|B|4;Gamma Leporis|86.12|-22.45|29.1|F|1.2;Zavijava|177.67|1.76|35.6|F|1.5;Ginan|185.34|-60.40|229.8|K|22;Theta Ceti|21.01|-8.18|113.8|K|11;Theta Geminorum|103.20|33.96|189.1|A|4.7;Omicron Velorum|130.07|-52.92|493.4|B|4;Psi Velorum|142.68|-40.47|61.4|F|2.6;Upsilon Librae|234.26|-28.14|223.7|K|21;Delta Arae|262.77|-60.68|197.9|B|1.6;Bharani|42.50|27.26|165.6|B|1.3;Omicron Tauri|51.20|9.03|291.0|G|17;Lambda Hydrae|152.65|-12.35|112.5|K|10;Delta Muscae|195.57|-71.55|90.9|K|8.4;Eta Pavonis|266.43|-64.72|352.2|K|33;Alpherg|22.87|15.35|349.6|G|20;Atlas|57.29|24.05|382.4|B|3;HD 63032|116.31|-37.97|1132.5|K|1e+02;Zeta2 Scorpii|253.65|-42.36|132.3|K|12;Omicron Andromedae|345.48|42.33|686.6|B|5.5;Lambda Muscae|176.40|-66.73|127.2|A|3.1;Rotanev|309.39|14.60|100.9|F|4.2;Prima Hyadum|64.95|15.63|161.5|G|9.1;23 Ursae Majoris|142.88|63.06|77.7|F|3.2;Beta Serpentis|236.55|15.42|155.1|A|3.8;Theta Arae|271.66|-50.09|813.4|B|6.4;Zeta1 Aquarii|337.21|-0.02|91.9|F|3.8;Nusakan|231.96|29.11|111.8|F|4.6;Tau Librae|234.66|-29.78|366.9|B|2.9;Thuban|211.10|64.38|303.1|A|7.3;Beta Indi|313.70|-58.45|611.9|K|55;Pi4 Orionis|72.80|5.61|1052.1|B|8.1;Alpha Pyxidis|130.90|-33.19|879.1|B|6.8;Delta Sagittae|296.85|18.53|594.1|M|95;88 Aquarii|347.36|-21.17|270.7|K|24;Fulu|9.24|53.90|593.0|B|4.6;Chi Eridani|28.99|-51.61|58.2|G|3.2;Saclateni|75.62|41.08|785.9|K|70;HD 84810|146.31|-62.51|1560.6|G|86;Taiyangshou|176.51|47.78|183.6|K|16;Nashira|325.02|-16.66|157.0|A|3.8;Tau4 Eridani|49.88|-21.76|304.5|M|48;Xi Herculis|269.44|29.25|136.8|K|12;Gamma Piscium|349.29|3.28|138.0|G|7.6;Pi5 Orionis|73.56|2.44|1342.2|B|10;Eta Leporis|89.10|-14.17|48.5|F|2;HD 64440|118.05|-40.58|352.6|G|19;Epsilon Serpentis|237.70|4.48|70.4|A|1.7;72 Ophiuchi|271.84|9.56|86.9|A|2.1;Alshain|298.83|6.41|44.7|G|2.4;Ran|53.23|-9.46|10.5|K|0.92;Electra|56.22|24.11|404.7|B|3.1;Delta Aurigae|89.88|54.28|126.0|K|11;Xi Cygni|316.23|43.93|842.8|K|74;Xi Tauri|51.79|9.73|209.1|B|1.6;109 Virginis|221.56|1.89|134.5|A|3.2;Grumium|268.38|56.87|112.5|K|9.9;Nu Octantis|325.37|-77.39|69.1|K|6.1;Lambda Aquarii|343.15|-7.58|385.1|M|60;Baten Kaitos|27.87|-10.34|235.0|K|21;Gamma Herculis|245.48|19.15|192.6|A|4.5;Tau Cygni|318.70|38.05|66.3|F|2.7;HD 78004|136.04|-47.10|299.5|K|26;Gamma Ophiuchi|266.97|2.71|102.8|A|2.4;Beta Doradus|83.41|-62.49|1006.7|F|40;Delta Leporis|87.83|-20.88|113.7|G|6.1;Beta Monocerotis|97.20|-7.03|676.7|B|5;Omicron Sagittarii|286.17|-21.74|142.1|K|12;Iota2 Cygni|292.43|51.73|121.3|A|2.8;Alpha Lacertae|337.82|50.28|102.6|A|2.4;Miram|42.67|55.90|879.1|K|76;Nu Persei|56.30|42.58|556.6|F|22;Secunda Hyadum|65.73|17.54|155.6|G|8.3;Sigma Orionis|84.69|-2.60|1072.9|O|1.5;Beta Volantis|126.43|-66.14|107.5|K|9.3;Eta Arae|252.45|-59.04|299.2|K|26;Sualocin|309.91|15.91|253.8|B|1.9;Zeta Capricorni|321.67|-22.41|385.5|G|21;Iota Pegasi|331.75|25.35|38.2|F|1.5;Gamma2 Volantis|107.19|-70.50|139.8|G|7.4;Iota Geminorum|111.43|27.80|120.4|G|6.4;Upsilon Ursae Majoris|147.75|59.04|116.2|F|4.6;HD 94510|163.37|-58.85|95.0|K|8.1;Zeta Bootis|220.29|13.73|175.7|A|4;Albali|311.92|-9.50|207.7|A|4.8;Misam|47.37|44.86|112.7|K|9.6;Praecipua|163.33|34.21|94.9|K|8.1;Dalim|48.02|-28.99|46.4|F|1.8;HD 61555|114.71|-26.80|346.6|B|2.5;Delta Serpentis|233.70|10.54|228.1|F|8.9;Kappa Cygni|289.28|53.37|124.2|K|11;31 Cygni|303.41|46.74|883.9|K|75;Theemin|68.89|-30.56|213.9|G|11;HD 90853|156.97|-58.74|1342.2|F|52;Gamma Coronae Borealis|235.69|26.30|146.1|A|3.3;Lambda Andromedae|354.39|46.46|86.1|G|4.5;Alrescha|30.51|2.76|150.6|A|3.4;38 Lyncis|139.71|36.80|124.8|A|2.8;Giausar|172.85|69.33|333.2|M|50;Marfik|247.73|1.98|173.1|A|3.9;Iota Herculis|264.87|46.01|454.9|B|3.3;Mu Hydrae|156.52|-16.84|234.1|K|20;Phi Centauri|209.57|-42.10|525.2|B|3.8;Alpha Apodis|221.97|-79.04|446.8|K|37;Beta Reticuli|56.05|-64.81|97.4|K|8.1;Atik|56.08|32.29|1120.8|B|8;Theta1 Tauri|67.14|15.96|154.4|G|8;HD 76728|133.76|-60.64|319.8|B|2.3;HD 92139|159.33|-48.23|87.5|A|2;Gamma Muscae|188.12|-72.13|324.9|B|2.3;Omicron Herculis|271.89|28.76|338.0|B|2.4;Epsilon Draconis|297.04|70.27|148.0|G|7.6;Alpha Horologii|63.50|-42.29|115.0|K|9.5;Beta Pictoris|86.82|-51.07|63.4|A|1.4;Delta Columbae|95.53|-33.44|234.0|G|12;HD 88955|153.68|-42.12|101.4|A|2.3;Kappa Draconis|188.37|69.79|490.5|B|3.5;Tau Centauri|189.43|-48.54|131.2|A|2.9;Gamma Serpentis|239.11|15.66|36.7|F|1.4;109 Herculis|275.92|21.77|118.9|K|9.9;Alpha Scuti|278.80|-8.24|199.1|K|17;Mu Andromedae|14.19|38.50|129.7|A|2.9;Sceptrum|69.55|-14.30|109.9|K|9.1;Epsilon Columbae|82.80|-35.47|263.2|K|22;Delta Trianguli Australis|243.86|-63.69|607.4|G|31;Gamma Apodis|248.36|-78.90|156.3|K|13;Theta Herculis|269.06|37.25|753.2|K|62;Sadachbia|335.41|-1.39|163.7|A|3.6;Maia|56.46|24.37|383.3|B|2.7;HD 75063|131.51|-46.04|1853.2|A|41;Upsilon1 Centauri|209.67|-44.80|427.5|B|3;Mu Virginis|220.77|-5.66|59.6|F|2.2;Iklil|239.22|-29.21|472.0|B|3.3;Eta Aquilae|298.12|1.01|1382.0|F|52;Epsilon Phoenicis|2.35|-45.75|144.2|K|12;Mesarthim|28.38|19.29|164.1|A|3.6;Rasalas|148.19|26.01|124.1|K|10;Kappa1 Lupi|227.98|-48.74|180.0|B|1.3;Iota Gruis|347.59|-45.25|183.2|K|15;Azha|44.11|-8.90|136.5|K|11;Theta Hydrae|138.59|2.31|113.5|B|0.8;Zaniah|184.98|-0.67|265.4|A|5.8;Eta Cygni|299.08|35.08|134.9|K|11;Ukdah|144.96|-1.14|263.2|K|21;Pi Centauri|170.25|-54.49|357.6|B|2.5;HD 117440|202.76|-39.41|906.0|G|45;Nu Tauri|60.79|5.99|116.9|A|2.5;HD 71155|126.42|-3.91|122.3|A|2.6;Sigma Centauri|187.01|-50.23|411.8|B|2.9;Pi Lupi|226.28|-47.05|443.1|B|3.1;Zubenelhakrabi|233.88|-14.79|163.2|K|13;Tau Herculis|244.94|46.31|307.4|B|2.1;Epsilon Herculis|255.07|30.93|155.0|A|3.3;Rho1 Sagittarii|290.42|-17.85|127.0|F|4.7;Kitalpha|318.96|5.25|190.3|G|9.4;Kappa Phoenicis|6.55|-43.68|77.7|A|1.7;Delta Phoenicis|22.81|-49.07|142.1|K|11;Tau Persei|43.56|52.76|254.2|G|13;Nu Eridani|69.08|-3.35|675.3|B|4.6;Zeta Volantis|115.46|-72.61|141.0|K|11;Omega1 Scorpii|241.70|-20.67|471.3|B|3.2;67 Ophiuchi|270.16|2.93|1230.8|B|8.5;Wurren|17.10|-55.25|298.7|B|2;Alpha Monocerotis|115.31|-9.55|147.8|K|12;Asellus Australis|131.17|18.15|130.6|K|10;Nu Cygni|314.29|41.17|374.5|A|8;50 Cassiopeiae|30.86|72.42|157.1|A|3.3;Nu2 Canis Majoris|99.17|-19.26|64.4|K|5.1;Zeta Ursae Majoris|200.98|54.92|78.8|A|1.7;48 Persei|62.17|47.71|476.8|B|3.2;Eta Columbae|89.79|-42.82|472.0|K|37;HD 76943|135.16|41.78|52.4|F|1.9;HD 79447|137.82|-62.32|542.7|B|3.7;Arkab Prior|290.66|-44.46|313.6|B|2.1;Rukbat|290.97|-40.62|181.8|B|1.2;32 Cygni|303.87|47.71|1058.9|K|84;98 Aquarii|350.74|-20.10|163.4|K|13;Beemim|66.01|-34.02|296.2|K|23;Nu Aurigae|87.87|39.15|230.3|K|18;Delta Volantis|109.21|-67.96|737.9|F|27;Beta Pyxidis|130.03|-35.31|416.0|G|20;Rho Centauri|182.91|-52.37|378.8|B|2.6;Chi Lupi|237.74|-33.63|195.2|B|1.3;Epsilon Pavonis|300.15|-72.91|105.1|A|2.2;Delta1 Gruis|337.32|-43.50|309.4|G|15;Lambda Pegasi|341.63|23.57|365.2|G|18;Menkib|59.74|35.79|1244.9|O|1.5;Rho Cygni|323.50|45.59|123.6|G|6;Upsilon Ceti|30.00|-21.08|292.8|K|23;Gamma Monocerotis|93.71|-6.27|497.9|K|39;HD 90589|156.10|-74.03|52.9|F|1.9;Alcor|201.31|54.99|81.7|A|1.7;Gamma Tucanae|349.36|-58.24|75.2|F|2.7;Alpha Volantis|135.61|-66.40|124.9|A|2.6;Iota Leonis|170.98|10.53|77.2|F|2.7;Jabbah|243.00|-19.46|474.1|B|3.2;Phi Persei|25.92|50.69|718.4|B|4.8;Mu Eridani|71.38|-3.25|521.8|B|3.5;Mekbuda|106.03|20.57|1376.2|G|66;Omega Canis Majoris|108.70|-26.77|911.1|B|6;HD 129116|220.49|-37.79|339.0|B|2.2;Theta Draconis|240.47|58.57|68.6|F|2.4;Gamma2 Normae|244.96|-50.16|128.8|G|6.1;Zeta Pavonis|280.76|-71.43|218.5|K|17;41 Cygni|307.35|30.37|769.2|F|27;Gamma Pyxidis|132.63|-27.71|207.3|K|16;Alchiba|182.10|-24.73|48.7|F|1.7;Epsilon Aquilae|284.91|15.07|154.9|K|12;12 Aquilae|285.42|-5.74|143.9|K|11;Gamma Trianguli|34.33|33.85|112.3|A|2.3;Beta Camelopardalis|75.85|60.44|872.1|G|41;Iota Cancri|131.67|28.76|331.1|G|16;Mu1 Crucis|193.65|-57.18|414.4|B|2.7;70 Ophiuchi|271.36|2.50|16.6|K|1.3;Aldulfin|308.30|11.30|330.5|B|2.2;Omega Piscium|359.83|6.86|104.3|F|3.7;Beid|62.97|-6.84|121.7|F|4.2;Nu Virginis|176.46|6.53|293.8|M|40;Theta Bootis|216.30|51.85|47.4|F|1.7;Eta Aquarii|338.84|-0.12|167.9|B|1.1;Iota Persei|47.27|49.61|34.4|G|1.6;Alpha Chamaeleontis|124.63|-76.92|63.8|F|2.2;HD 74772|131.10|-42.65|228.9|G|11;Sigma Leonis|170.28|6.03|220.1|B|1.4;Upsilon Bootis|207.37|15.80|263.5|K|20;Psi Centauri|215.14|-37.89|258.9|A|5.3;Rho Lupi|219.47|-49.43|316.0|B|2.1;Tau2 Aquarii|342.40|-13.59|317.6|K|24;Omicron2 Orionis|74.09|13.51|185.9|K|14;Upsilon Geminorum|113.98|26.90|270.9|K|20;Gamma Crateris|171.22|-17.68|82.3|A|1.7;Epsilon Muscae|184.39|-67.96|301.4|M|40;Zeta Crucis|184.61|-64.00|357.6|B|2.3;HD 129456|220.91|-35.17|209.5|K|16;Epsilon1 Arae|254.90|-53.16|360.8|K|27;Syrma|214.00|-6.00|72.5|F|2.5;Lambda Lupi|227.21|-45.28|776.6|B|5;Beta Circini|229.38|-58.80|99.7|A|2;Delta Cephei|337.29|58.42|865.1|G|40;Zeta Andromedae|11.83|24.27|189.2|K|14;Delta Hydri|35.44|-68.66|139.7|A|2.8;Delta Ceti|39.87|0.33|649.7|B|4.2;Tau3 Eridani|45.60|-23.62|88.6|A|1.8;Theta Canis Majoris|103.55|-12.04|260.7|K|19;HD 83183|143.61|-59.23|1325.8|B|8.5;Alkes|164.94|-18.30|159.2|K|12;13 Lyrae|283.83|43.95|298.1|M|40;Theta Capricorni|316.49|-17.23|162.2|A|3.2;1 Pegasi|320.52|19.80|155.8|K|12;Phi2 Orionis|84.23|9.29|117.5|G|5.4;Gudja|237.18|18.14|381.9|M|50;Titawin|24.20|41.41|44.0|F|1.5;Theta Persei|41.05|49.23|36.3|F|1.2;HD 63922|117.31|-46.37|1647.3|B|10;Zeta Telescopii|277.21|-49.07|126.2|G|5.8;Beta Coronae Australis|287.51|-39.34|474.1|K|35;Iota Eridani|40.17|-39.86|150.6|K|11;Muliphein|105.94|-15.63|441.9|B|2.8;HD 73634|129.41|-42.99|1822.1|A|36;Zhang|147.87|-14.85|263.9|G|12;Gamma Chamaeleontis|158.87|-78.61|417.6|M|55;HD 102350|176.63|-61.18|389.7|G|18;Epsilon Trianguli Australis|234.18|-66.32|201.7|K|15;Meridiana|287.37|-37.90|125.3|A|2.5;Zeta Gruis|345.22|-52.75|108.9|G|4.9;Epsilon Hydri|39.90|-68.27|151.8|B|0.96;Mu Persei|63.72|48.41|901.0|G|41;Mu Orionis|90.60|9.65|154.9|A|3;Omicron Virginis|181.30|8.73|163.2|G|7.4;Iota Sagittarii|298.82|-41.87|181.8|K|13;Omega Capricorni|312.96|-26.92|842.8|K|62;Delta2 Gruis|337.44|-43.75|330.1|M|43;29 Orionis|80.99|-7.81|157.3|G|7.1;Nu Geminorum|97.24|20.21|544.5|B|3.4;Theta Librae|238.46|-16.73|168.5|K|12;Psi Capricorni|311.52|-25.27|47.9|F|1.6;Beta Octantis|341.52|-81.38|149.3|A|2.9;Iota Piscium|354.99|5.63|44.7|F|1.5;5 Tauri|52.72|12.94|342.2|K|25;Merope|56.58|23.95|380.1|B|2.4;Delta Hydrae|129.41|5.70|160.4|A|3.1;Eta Crucis|181.72|-64.61|64.4|F|2.1;Theta Coronae Borealis|233.23|31.36|375.3|B|2.3;Epsilon Coronae Borealis|239.40|26.88|221.4|K|16;Kappa Pegasi|326.16|25.65|111.6|F|3.7;1 Lacertae|333.99|37.75|621.2|K|45;Delta Monocerotis|107.97|-0.49|384.2|A|7.4;Rho Herculis|260.92|37.15|393.4|B|2.4;Kappa Andromedae|355.10|44.33|168.4|B|1;1 Geminorum|91.03|23.26|155.1|G|6.9;Rho Geminorum|112.28|31.78|58.9|F|1.9;44 Ophiuchi|261.59|-24.18|83.2|A|1.6;HD 24160|57.36|-36.20|209.9|G|9.3;Ancha|334.21|-7.78|187.4|G|8.3;Kang|213.22|-10.27|254.8|K|18;Xuange|214.10|46.09|99.0|A|1.9;HD 149447|249.09|-35.26|342.6|K|24;Epsilon Cephei|333.76|57.04|85.4|F|2.8;Epsilon Piscis Austrini|340.16|-27.04|486.8|B|3;2 Centauri|207.36|-34.45|183.0|M|23;110 Herculis|281.42|20.55|62.7|F|2;32 Orionis|82.70|5.95|302.8|B|1.8;11 Puppis|119.21|-22.88|521.8|F|17;Beta Leonis Minoris|156.97|36.71|153.9|G|6.7;Sigma Herculis|248.53|42.44|314.8|B|1.9;Xi Pegasi|341.67|12.17|53.2|F|1.7;Delta Piscis Austrini|343.99|-32.54|154.1|G|6.7;HD 21291|52.27|59.94|1941.4|B|12;Kappa1 Tauri|66.34|22.29|153.9|A|2.9;Epsilon Ursae Minoris|251.49|82.04|304.0|G|13;Theta Cephei|307.40|62.99|136.5|A|2.6;Gamma Pavonis|321.61|-65.37|30.2|F|0.97;16 Persei|42.65|38.32|120.8|F|3.9;Tau6 Eridani|56.71|-23.25|57.5|F|1.8;HD 64760|118.33|-48.10|1655.6|B|10;Theta Lupi|241.65|-36.80|414.4|B|2.5;Chi Ophiuchi|246.76|-18.46|525.2|B|3.2;Phi Draconis|275.19|71.34|302.8|A|5.7;Beta Scuti|281.79|-4.75|916.2|G|40;Lambda Pavonis|283.05|-62.19|1430.5|B|8.6;Delta2 Lyrae|283.63|36.90|736.2|M|92;52 Cygni|311.42|30.72|201.1|K|14;Sigma Cygni|319.35|39.39|2886.3|B|17;Phi Aquarii|348.58|-6.05|202.1|M|25;Zeta Tucanae|5.01|-64.87|28.0|F|0.89;Sigma Geminorum|115.83|28.88|125.1|K|8.7;Beta Comae Berenices|197.97|27.88|29.8|G|1.3;1 Centauri|206.42|-33.04|63.3|F|2;Tau Virginis|210.41|1.54|224.9|A|4.2;Phi Herculis|242.19|44.93|204.0|B|1.2;Beta Apodis|250.77|-77.52|157.0|K|11;Gamma Coronae Australis|286.60|-37.06|56.4|F|1.8;Pi2 Cygni|326.70|49.31|1105.6|B|6.6;HD 5848|17.18|86.26|280.2|K|19;Kappa Eridani|36.75|-47.70|508.0|B|3;Pi Ceti|41.03|-13.86|393.0|B|2.3;Beta Chamaeleontis|184.59|-79.31|298.4|B|1.8;Chara|188.44|41.36|27.5|G|1.2;HD 148703|247.85|-34.70|554.7|B|3.3;Omicron Serpentis|265.35|-12.88|173.2|A|3.2;Psi1 Aquarii|348.97|-9.09|149.8|K|10;Kappa Tucanae|18.94|-68.88|68.3|F|2.2;Lambda Persei|61.65|50.35|421.9|A|7.8;88 Tauri|68.91|10.16|156.2|A|2.9;58 Persei|69.17|41.26|797.4|G|34;Lambda Eridani|77.29|-8.75|811.3|B|4.8;Alsciaukat|125.71|43.19|382.4|K|26;HD 111968|193.36|-40.18|148.6|A|2.7;5 Ursae Minoris|216.88|75.70|358.8|K|25;Phi Andromedae|17.38|47.24|716.8|B|4.2;Torcular|26.35|9.16|279.5|K|19;82 G. Eri|49.98|-43.07|19.7|G|0.84;Tau5 Eridani|53.45|-21.63|293.3|B|1.7;Gamma Doradus|64.01|-51.49|66.7|F|2.1;Acubens|134.62|11.86|188.3|A|3.5;HD 159433|264.14|-38.64|165.8|G|7;95 Herculis|270.38|21.60|417.1|G|18;Kurhah|330.95|64.63|96.5|A|1.8;Epsilon Piscium|15.74|7.89|181.8|K|12;Mu Ceti|41.24|10.11|84.1|F|2.6;Mu Tauri|63.88|8.89|455.5|B|2.7;90 Tauri|69.54|12.51|153.6|A|2.8;Tau Tauri|70.56|22.96|398.2|B|2.3;Xi2 Centauri|196.73|-49.91|467.3|B|2.8;Mu Lupi|229.63|-47.88|335.6|B|2;Arkab Posterior|290.80|-44.80|134.2|F|4.2;Gamma2 Delphini|311.66|16.12|126.3|K|8.6;Theta Piscium|351.99|6.38|148.5|K|10;Upsilon Tauri|66.58|22.81|153.8|A|2.8;HD 81817|144.27|81.33|994.4|K|68;Alpha Antliae|156.79|-31.07|366.1|K|25;45 Ophiuchi|261.84|-29.87|111.6|F|3.5;33 Cygni|303.35|56.57|159.3|A|2.9;Iota Capricorni|320.56|-16.83|196.7|G|8.3;Pi2 Pegasi|332.50|33.18|263.0|F|8.2;Theta Gruis|346.72|-43.52|131.9|F|4.1;10 Tauri|54.22|0.40|45.5|F|1.4;Lambda Leporis|79.89|-13.18|851.6|B|5;HD 92449|159.83|-55.60|840.6|G|35;Beta Hydrae|178.23|-33.91|309.7|A|5.6;Zeta Ursae Minoris|236.01|77.79|369.0|A|6.7;Phi Ophiuchi|247.78|-16.61|243.6|G|10;Iota Aquarii|331.61|-13.87|175.2|B|1;Beta Piscis Austrini|337.88|-32.35|142.8|A|2.6;Iota Andromedae|354.53|43.27|499.5|B|2.9;Alpha Sculptoris|14.65|-29.36|776.6|B|4.5;Xi2 Ceti|37.04|8.46|193.1|B|1.1;Taygeta|56.30|24.47|409.2|B|2.4;HD 24071|57.15|-37.62|165.5|A|3;Delta3 Tauri|66.37|17.93|148.5|A|2.7;Pi Aurigae|89.98|45.94|751.5|M|90;Eta Hydrae|130.81|3.40|586.6|B|3.4;54 Leonis|163.90|24.75|286.9|A|5.2;Upsilon Leonis|174.24|-0.82|181.5|G|7.6;HD 102776|177.42|-63.79|595.2|B|3.5;Eta Corvi|188.02|-16.20|59.6|F|1.8;HD 125288|215.08|-56.39|1226.2|B|7.1;Alpha1 Capricorni|304.41|-12.51|569.2|G|24;HD 74375|130.15|-59.76|1443.2|B|8.3;Delta Octantis|216.73|-83.67|299.0|K|20;Alkalurops|231.12|37.38|113.1|F|3.5;Omega2 Scorpii|241.85|-20.87|290.7|G|12;71 Aquilae|309.58|-1.11|337.3|G|14;Psi Persei|54.12|48.19|583.5|B|3.4;54 Eridani|70.11|-19.67|368.5|M|44;119 Tauri|83.05|18.59|1792.1|M|2.1e+02;Kappa Aurigae|93.84|29.50|177.0|G|7.3;12 Hydrae|131.59|-13.55|245.0|G|10;Alterf|142.93|22.97|329.1|K|22;Theta1 Crucis|180.76|-63.31|235.0|A|4.2;Diadem|197.50|17.53|58.1|F|1.8;3 Centauri|207.96|-32.99|343.7|B|2;Omicron Lupi|222.91|-43.58|404.2|B|2.3;Nu Serpentis|260.21|-12.85|203.2|A|3.6;Gamma Canis Minoris|112.04|8.93|318.2|K|21;HD 111915|193.28|-48.94|294.4|K|20;Tau2 Lupi|216.55|-45.38|319.1|A|5.7;Guniibuu|258.84|-26.60|19.4|K|1.3;Pi Pavonis|272.14|-63.67|130.0|A|2.3;Kappa Lyrae|274.97|36.06|251.7|K|17;Alula Australis|169.55|31.53|34.0|G|1.4;Pi Andromedae|9.22|33.72|598.5|B|3.4;Epsilon Andromedae|9.64|29.31|163.8|G|6.7;Theta Cassiopeiae|17.78|55.15|133.6|A|2.4;Delta Doradus|86.19|-65.74|149.6|A|2.7;Xi1 Canis Majoris|97.96|-23.42|1382.0|B|7.9;Theta Chamaeleontis|125.16|-77.48|155.3|K|10;HD 80230|139.05|-57.54|488.3|M|58;HD 83446|144.21|-49.36|105.4|A|1.9;Upsilon2 Centauri|210.43|-45.60|1269.1|F|39;Omega Lupi|234.51|-42.57|218.6|K|14;Sigma Ophiuchi|261.63|4.14|901.0|K|60;Zeta1 Lyrae|281.19|37.61|156.1|A|2.8;111 Herculis|281.76|18.18|94.2|A|1.7;9 Pegasi|326.13|17.35|926.6|G|38;5 Lacertae|337.38|47.71|1647.3|M|1.9e+02;Botein|47.91|19.73|169.7|K|11;Pi2 Orionis|72.65|8.90|224.5|A|4;HD 47306|98.74|-52.98|1364.7|B|7.7;15 Lyncis|104.32|58.42|178.3|G|7.3;Epsilon Volantis|121.98|-68.62|562.3|B|3.2;Rho Hydrae|132.11|5.84|354.1|A|6.3;Gamma Comae Berenices|186.73|28.27|167.3|K|11;2 Lupi|229.46|-30.15|325.8|K|21;Yildun|263.05|86.59|172.1|A|3;Xi Pavonis|275.81|-61.49|468.6|M|55;Theta Lyrae|289.09|38.13|832.0|K|55;Iota Piscis Austrini|326.24|-33.03|204.2|B|1.2;Beta1 Tucanae|7.89|-62.96|135.1|B|0.76;Eta Phoenicis|10.84|-57.46|246.3|A|4.3;Xi1 Ceti|33.25|8.85|383.3|G|16;Sigma Persei|52.64|48.00|359.6|K|24;37 Tauri|61.17|22.08|187.1|K|12;Omega Eridani|73.22|-5.45|235.0|A|4.1;Kappa Leporis|78.31|-12.94|728.0|B|4.1;Gamma Columbae|89.38|-35.28|869.7|B|4.9;Iota Canis Majoris|104.03|-17.05|2508.9|B|14;Zeta Monocerotis|122.15|-2.98|1058.9|G|43;Chi Centauri|211.51|-41.18|510.4|B|2.9;Iota Aquilae|294.18|-1.29|391.1|B|2.2;30 Piscium|0.49|-6.01|432.0|M|50;Kappa Columbae|94.14|-35.14|182.5|G|7.4;Tau Canis Majoris|109.68|-24.95|2992.3|O|3.1;HD 95370|165.04|-42.23|196.2|A|3.4;102 Herculis|272.19|20.81|916.2|B|5.2;Theta1 Sagittarii|299.93|-35.28|518.5|B|2.9;Theta Virginis|197.49|-5.54|315.7|A|5.5;Kappa Cephei|302.22|77.71|314.8|B|1.8;99 Aquarii|351.51|-20.64|283.4|K|18;Beta Sculptoris|353.24|-37.82|174.0|B|0.97;Psi Phoenicis|28.41|-46.30|341.9|M|39;HD 23475|57.38|65.53|795.5|M|92;Phi1 Orionis|83.71|9.49|1087.2|B|6.1;Chi1 Orionis|88.60|20.28|28.3|G|1.1;Epsilon Monocerotis|95.94|4.59|122.3|A|2.1;HD 66141|120.57|2.33|254.0|K|16;31 Leonis|151.98|10.00|295.4|K|19;110 Virginis|225.73|2.09|195.4|K|13;Iota Ophiuchi|253.50|10.17|245.2|B|1.4;Xi Ophiuchi|260.25|-21.11|56.6|F|1.7;Sham|295.02|18.01|425.2|G|17;Beta Sagittae|295.26|17.48|439.6|G|18;Theta Indi|319.97|-53.45|98.8|A|1.7;Eta Andromedae|14.30|23.42|229.7|G|9.1;Omicron Puppis|117.02|-25.94|1418.1|B|7.9;16 Puppis|122.26|-19.25|465.3|B|2.6;Kappa Pavonis|284.24|-67.23|500.2|F|15;Delta Indi|329.48|-54.99|188.1|F|5.6;HD 50337|102.46|-53.62|544.5|G|22;Tau Geminorum|107.78|30.25|321.0|K|21;HD 125823|215.76|-39.51|457.4|B|2.5;Maasym|262.68|26.11|369.4|K|24;Nu Herculis|269.63|30.19|860.6|F|25;Upsilon Cygni|319.48|34.90|642.0|B|3.5;Pi Cephei|346.97|75.39|246.7|G|9.8;Psi2 Aquarii|349.48|-9.18|401.7|B|2.2;Gamma Sculptoris|349.71|-32.53|182.2|K|12;Nu Orionis|91.89|14.77|516.1|B|2.8;Nu3 Canis Majoris|99.47|-18.24|421.4|K|27;HD 56096|108.38|-44.64|208.9|M|24;27 Canis Majoris|108.56|-26.35|1734.9|B|9.5;HD 69142|123.51|-40.35|298.4|K|19;60 Leonis|165.58|20.18|126.8|A|2.2;58 Hydrae|222.57|-27.96|331.1|K|21;Lambda Serpentis|236.61|7.35|39.5|G|1.6;68 Ophiuchi|270.44|1.31|292.5|A|5;Beta Lacertae|335.89|52.23|170.0|G|6.7;Alkarab|351.34|23.40|170.4|F|5;Pi Eridani|56.54|-12.10|481.1|M|54;Keid|63.82|-7.65|16.3|K|1;7 Camelopardalis|74.32|53.75|371.9|A|6.3;Aladfar|288.44|39.15|1387.9|B|7.6;62 Sagittarii|300.66|-27.71|448.6|M|51;39 Cygni|305.97|32.19|249.9|K|16;Delta Delphini|310.86|15.07|223.2|A|3.8;3 Aquarii|311.93|-5.03|585.6|M|66;7 Ceti|3.66|-18.93|447.4|M|50;Delta Piscium|12.17|7.59|311.2|K|20;Epsilon Reticuli|64.12|-59.30|59.5|K|3.8;Alpha Caeli|70.14|-41.86|65.8|F|1.9;2 Lyncis|94.91|59.01|156.6|A|2.7;HD 60532|113.51|-22.30|82.5|F|2.4;HD 68553|122.84|-39.62|1698.7|K|1.1e+02;HD 70060|124.64|-36.66|93.4|A|1.6;Sigma Lupi|218.15|-50.46|575.2|B|3.1;Anser|292.18|24.66|297.3|M|33;Nu Piscium|25.36|5.49|363.2|K|23;Beta Fornacis|42.27|-32.41|172.7|G|6.7;Iota Leporis|78.07|-11.87|231.8|B|1.3;Xi Orionis|92.98|14.21|607.4|B|3.3;Minchir|129.69|3.34|372.7|K|23;HD 77258|135.02|-41.25|210.4|F|6.1;HD 91942|158.90|-57.56|1177.5|K|74;Delta2 Chamaeleontis|161.45|-80.54|350.7|B|1.9;Phi Leonis|169.17|-3.65|184.2|A|3.1;Omega Ophiuchi|248.03|-21.47|168.6|A|2.8;Tau Draconis|288.89|73.36|146.4|K|9.2;Mu Aquilae|293.52|7.38|107.6|K|6.8;Iota Cassiopeiae|37.27|67.40|132.9|A|2.2;32 Eridani|58.57|-2.95|313.0|G|12;Rho Orionis|78.32|2.86|350.0|K|22;15 Ursae Majoris|137.22|51.60|94.0|A|1.6;Beta Crateris|167.91|-22.83|340.1|A|5.7;HD 105382|182.02|-50.66|438.4|B|2.4;Epsilon Normae|246.80|-47.55|530.3|B|2.9;Gamma Piscis Austrini|343.13|-32.88|215.4|A|3.6;Tau1 Eridani|41.28|-18.57|46.4|F|1.3;HD 20644|50.08|29.05|542.7|K|34;Pi6 Orionis|74.64|1.71|945.4|K|59;Lambda Canis Majoris|97.04|-32.58|423.6|B|2.3;HD 65818|119.56|-49.24|959.3|B|5.2;HD 78791|136.29|-72.60|400.7|F|11;Kappa Leonis|141.16|26.18|201.3|K|13;26 Ursae Majoris|143.71|52.05|262.2|A|4.4;HD 102964|177.79|-45.17|433.1|K|27;Sigma Bootis|218.67|29.75|51.6|F|1.5;16 Librae|224.30|-4.35|87.7|F|2.5;Delta Equulei|318.62|10.01|60.3|F|1.7;Lambda Gruis|331.53|-39.54|242.1|M|27;Omicron Cassiopeiae|11.18|48.28|702.9|B|3.8;Gamma Reticuli|60.22|-62.16|469.3|M|52;71 Tauri|66.59|15.62|160.1|F|4.6;18 Monocerotis|101.97|2.41|368.1|K|23;Alpha Sextantis|151.98|-0.37|283.4|A|4.7;Gamma Circini|230.84|-59.32|448.6|B|2.4;Psi Ophiuchi|246.03|-20.04|199.5|K|12;Fumalsamakah|345.97|3.82|408.2|B|2.2;86 Aquarii|346.67|-23.74|216.3|G|8.3;48 Cassiopeiae|30.49|70.91|115.0|A|1.9;Upsilon1 Eridani|68.38|-29.77|127.1|K|7.9;30 Geminorum|101.00|13.23|288.9|K|18;HD 55892|108.14|-46.76|69.9|F|2;HD 64503|118.16|-38.86|648.4|B|3.4;21 Leonis Minoris|151.86|35.24|92.1|A|1.5;Pi1 Bootis|220.18|16.42|305.7|B|1.6;Theta Cygni|294.11|50.22|59.8|F|1.7;24 Capricorni|316.78|-25.01|456.2|K|28;Mu1 Cygni|326.04|28.74|72.5|F|2.1;Lambda Piscium|355.51|1.78|106.6|A|1.8;Omega2 Aquarii|355.68|-14.54|148.5|B|0.79;Epsilon Tucanae|359.98|-65.58|373.2|B|2;Omega Orionis|84.80|4.12|1382.0|B|7.3;Gamma Pictoris|87.46|-56.17|176.8|K|11;HD 75311|131.68|-56.77|605.1|B|3.2;HD 89890|155.23|-56.04|1148.4|B|6.1;93 Leonis|177.00|20.22|232.6|A|3.8;Tau Bootis|206.82|17.46|50.9|F|1.4;23 Vulpeculae|303.94|27.81|338.7|K|21;Nu Aquarii|317.40|-11.37|159.3|G|6.1;36 Capricorni|322.18|-21.81|171.1|K|11;Mu Piscis Austrini|332.10|-32.99|135.8|A|2.2;HD 211073|333.47|39.71|482.5|K|30;11 Lacertae|340.13|44.28|332.8|K|20';
{ const K = Math.PI / 180, ob = 23.44 * K, vec = (ra, de) => [Math.cos(de * K) * Math.cos(ra * K), Math.cos(de * K) * Math.sin(ra * K), Math.sin(de * K)];
  const cur = STARS.map((st) => { const l = Math.hypot(...st.p) || 1; return [st.p[0] / l, st.p[1] / l, st.p[2] / l, st.ly]; });
  HYG.split(';').forEach((e, i) => { const f = e.split('|'), v = vec(+f[1], +f[2]), ly = +f[3], ye = v[1] * Math.cos(ob) + v[2] * Math.sin(ob), ze = -v[1] * Math.sin(ob) + v[2] * Math.cos(ob), d = [v[0], ze, -ye];
    if (cur.some((c) => c[0] * d[0] + c[1] * d[1] + c[2] * d[2] > 0.99998 && Math.abs(c[3] - ly) < ly * 0.25)) return; // already in the curated list (with facts / exoplanets)
    STARS.push({ id: 'hyg' + i, name: f[0], ly, cls: f[4], rad: +f[5], fact: 'A real ' + f[4] + '-class star, ' + (ly < 100 ? ly.toFixed(1) : Math.round(ly)) + ' light-years from the Sun.', planets: '', p: [d[0] * ly, d[1] * ly, d[2] * ly] }); }); }
GALAXIES.slice(1).forEach((G) => STARS.push({ id: G.id, name: G.name, ly: G.ly, cls: 'G', rad: 1, fact: G.fact, planets: '', sn: G.sn, gal: 1, p: toGame([G.p[0] - SUN_G[0], G.p[1] - SUN_G[1], G.p[2] - SUN_G[2]]) }));
{ let h = 1234567; const rnd = () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909)) >>> 0) / 4294967296;
  const SY = ['ka', 'ren', 'vos', 'tha', 'mir', 'el', 'dor', 'ian', 'ze', 'lu', 'qua', 'nox', 'ar', 'is', 'ves', 'tor', 'ae', 'syl', 'gan', 'or', 'phe', 'ry', 'un', 'cas'], ARM = ['Perseus', 'Sagittarius', 'Scutum-Centaurus', 'Norma'];
  const R0 = GALAXIES[0].R, sp = GALAXIES[0].pitch, CL = 'MMMMKKKGGFFAB';
  for (let i = 0; i < 150; i++) { const r = 0.06 + rnd() * 0.85, arm = Math.floor(rnd() * 2), a = Math.log(r + 0.03) / sp + arm * Math.PI + (rnd() - 0.5) * 0.5, x = r * Math.cos(a), y = r * Math.sin(a);
    const gp = [-y * R0 - SUN_G[0], (rnd() - 0.5) * 600 - SUN_G[1], -x * R0 - SUN_G[2]], ly = Math.hypot(...gp); if (ly < 3000) continue;
    let nm = ''; for (let k = 0, n = 2 + Math.floor(rnd() * 2); k < n; k++) nm += SY[Math.floor(rnd() * SY.length)]; nm = nm[0].toUpperCase() + nm.slice(1);
    const cls = CL[Math.floor(rnd() * CL.length)]; STARS.push({ id: 'gx' + i, name: nm, ly, cls, rad: cls === 'M' ? 0.3 + rnd() * 0.4 : 0.7 + rnd() * 2, fact: 'A distant star in the ' + ARM[(arm * 2 + Math.floor(rnd() * 2)) % 4] + ' arm, ' + Math.round(ly).toLocaleString('en') + ' light-years away. Its planets are generated.', planets: '', gp, far: 1, p: toGame(gp) }); } }
const GXM_W = `const GXM=mat3x3f(${GM.map((c, i) => f3([GM[0][i], GM[1][i], GM[2][i]])).join(',')});const GNP=vec3f(${f3(GM[1])});const GCD=vec3f(${f3(GM[0])});`; // game->galaxy rotation, real galactic pole + centre for the sky band
const SCOL = { O: [0.62, 0.72, 1], B: [0.7, 0.8, 1], A: [0.86, 0.9, 1], F: [1, 0.96, 0.88], G: [1, 0.85, 0.66], K: [1, 0.7, 0.45], M: [1, 0.5, 0.3] };
const ROCKY = [ // generated-world palettes
  { c: [[0.55, 0.4, 0.25], [0.35, 0.24, 0.15], 0, 0, 0], craters: 0.3, craterScale: 7, mix: 1.1, height: 0.005 },
  { c: [[0.85, 0.88, 0.92], [0.6, 0.66, 0.75], 0, 0, 0], craters: 0.25, craterScale: 8, mix: 0.9, height: 0.003 },
  { c: [[0.12, 0.1, 0.09], [0.05, 0.04, 0.04], 0, 0, [0.6, 0.12, 0.02]], accent: -1.5, craters: 0.3, craterScale: 6, mix: 1, height: 0.004 },
  { c: [[0.12, 0.2, 0.08], [0.5, 0.45, 0.4], [0.01, 0.05, 0.07], [0.9, 0.92, 0.95], 0], ocean: 0.25, mix: 0.6, caps: 0.8, specular: 1, height: 0.005, atm: 1 },
  { c: [[0.44, 0.43, 0.42], [0.17, 0.17, 0.18], 0, 0, 0], craters: 0.55, craterScale: 8, mix: 1.8, height: 0.003 },
  { c: [[0.46, 0.18, 0.07], [0.24, 0.11, 0.06], 0, [0.92, 0.9, 0.86], 0], craters: 0.35, craterScale: 7, mix: 1.1, caps: 0.9, height: 0.007, atm: 2 }];
const GAS = [[[0.82, 0.72, 0.57], [0.52, 0.33, 0.2], 0, [0.93, 0.88, 0.78], [0.72, 0.27, 0.13]], [[0.5, 0.65, 0.85], [0.25, 0.38, 0.6], 0, [0.8, 0.88, 0.95], 0],
  [[0.55, 0.8, 0.78], [0.3, 0.5, 0.52], 0, [0.85, 0.95, 0.93], 0], [[0.75, 0.55, 0.62], [0.42, 0.3, 0.45], 0, [0.9, 0.8, 0.85], [0.95, 0.85, 0.5]]];
function starDef(st) { // a full star-system definition: real planets where known, otherwise generated (seeded by the star's name, so it never changes)
  let h = 2166136261; for (const ch of st.id) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); const rnd = () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909)) >>> 0) / 4294967296;
  const sr = 109 * st.rad, rm = 1.2e6 * sr, amin = Math.pow((5 * rm) / 4e9, 1 / 0.55), bodies = [], N = (s) => (st.sn || st.name) + ' ' + s;
  const addPlanet = (id, name, au, r, gas, fact) => { const k = bodies.length, per = Math.max(240, 1500 * Math.pow(au / Math.max(amin, 0.01), 0.4) * (0.6 + rnd()));
    const b = { id, name, fact, type: 'planet', radius: r, orbit: { au, period: per, phase: rnd() * 6.28, inc: (rnd() - 0.5) * 6 }, spin: { period: 300 + rnd() * 600, tilt: rnd() * 30 } };
    if (gas) { b.surface = { gas: 1, c: GAS[Math.floor(rnd() * GAS.length)], bands: { amt: 0.6 + rnd() * 0.4, freq: 10 + rnd() * 12, turb: 2 + rnd() * 2, speed: 0.01 } };
      if (rnd() < 0.5) b.surface.spot = { lat: (rnd() - 0.5) * 60, lon: rnd() * 360, size: 0.08 + rnd() * 0.06, amt: 0.8 }; b.atmosphere = { height: 0.014, rayleigh: [0.04, 0.05, 0.08], mie: 0.02, g: 0.7 };
      if (rnd() < 0.35) b.rings = { inner: 1.35, outer: 2.1 + rnd() * 0.6, opacity: 0.6, color: [0.75, 0.72, 0.68] }; }
    else { const P = ROCKY[Math.floor(rnd() * ROCKY.length)]; b.surface = { ...P, scale: 1.6 + rnd() * 1.2, seed: Math.floor(rnd() * 90) }; delete b.surface.atm;
      if (P.atm === 1) b.atmosphere = { height: 0.03, rayleigh: [0.06, 0.13, 0.3], mie: 0.03, g: 0.8, clouds: 0.5, cloudHeight: 0.004, cloudSpeed: 0.03 };
      if (P.atm === 2) b.atmosphere = { height: 0.018, rayleigh: [0.05, 0.03, 0.018], mie: 0.04, g: 0.65 }; }
    bodies.push(b); return k; };
  if (st.planets) st.planets.split(',').forEach((e, i) => { const f = e.split(':'); addPlanet(st.id + '-' + i, f[0], Math.max(+f[1], amin * (1 + i * 0.35)), +f[2], f[3] === 'g', 'A real, confirmed exoplanet.'); });
  else { const n = 2 + Math.floor(rnd() * 5); let a = Math.max(0.3, amin) * (1 + rnd() * 0.5);
    for (let i = 0; i < n; i++) { const gas = a > amin * 4 + 1.5 ? rnd() < 0.7 : rnd() < 0.15; const k = addPlanet(st.id + '-' + i, N(String.fromCharCode(98 + i)), a, gas ? 4 + rnd() * 8 : 0.4 + rnd() * 1.3, gas, 'An uncharted world, generated for this star.');
      if (gas) for (let m = 0, nm = Math.floor(rnd() * 3); m < nm; m++) bodies.push({ id: st.id + '-' + i + 'm' + m, name: bodies[k].name + ' ' + 'IVX'.split('')[m], fact: 'A moon of ' + bodies[k].name + '.', type: 'moon', parent: bodies[k].id, radius: 0.2 + rnd() * 0.25,
        orbit: { pr: 3 + m * 2.5 + rnd(), period: 300 + rnd() * 300, phase: rnd() * 6.28 }, spin: { period: 400 }, surface: { ...ROCKY[[1, 4, 2][m % 3]], scale: 1.8, seed: Math.floor(rnd() * 90) } });
      a *= 1.6 + rnd() * 0.7; } }
  const sp = bodies.find((b) => b.type === 'planet' && b.radius < 2) || bodies[0];
  return { id: st.id, name: st.name, scale: { radius: 1.2e6, radiusExp: 1, au: 4e9, auExp: 0.55, lightRef: 4e9 * Math.max(1, Math.sqrt(st.rad)), lightExp: 0.5 },
    star: { id: st.id + '-star', name: st.sn || st.name, fact: st.gal ? 'A star in the ' + st.name + '.' : st.fact, radius: sr, color: SCOL[st.cls], intensity: st.cls === 'M' && st.rad < 1 ? 26 : st.rad > 5 ? 55 : 40, corona: 1 },
    spawn: { near: sp.id, dist: 3.4 }, bodies };
}
// JPL "Approximate Positions of the Planets" (Standish), J2000 elements + rates per century: a, e, I, L, long. perihelion, long. node
// IAU north poles (RA, Dec at J2000) -> real axis tilts; and the big moons on JPL mean elements (epoch 2000-01-01.5; u0 = arg. of perijove + mean anomaly, node, incl. in deg; sidereal period in days),
// in their planet's equatorial (Laplace) frame. Sources: IAU WGCCRE 2015; JPL SSD planetary satellite mean elements.
const POLES = { mercury: [281.01, 61.41, 329.5469, 6.1385025], venus: [272.76, 67.16, 160.2, -1.4813688], mars: [317.68, 52.89, 176.63, 350.89198226], jupiter: [268.05, 64.49, 284.95, 870.536], saturn: [40.58, 83.54, 38.9, 810.7939024],
  uranus: [257.31, -15.18, 203.81, -501.1600928], neptune: [299.36, 43.46, 249.978, 541.1397757] }; // RA, Dec of the pole; prime meridian W = W0 + rate * days since J2000
const MOONS = { io: [20.0, 0, 0, 1.769137786], europa: [30.4, 184.0, 0.5, 3.551181], ganymede: [163.1, 58.5, 0.2, 7.15455296], titan: [90.0, 78.6, 0.3, 15.945421], triton: [63.0, 177.7, 157.3, 5.876854] };
const eqDir = (ra, de) => { const a = ra * Math.PI / 180, d = de * Math.PI / 180; return [Math.cos(d) * Math.cos(a), Math.cos(d) * Math.sin(a), Math.sin(d)]; };
const JPL = { mercury: [0.38709927, 3.7e-7, 0.20563593, 1.906e-5, 7.00497902, -0.00594749, 252.2503235, 149472.67411175, 77.45779628, 0.16047689, 48.33076593, -0.12534081],
  venus: [0.72333566, 3.9e-6, 0.00677672, -4.107e-5, 3.39467605, -0.0007889, 181.9790995, 58517.81538729, 131.60246718, 0.00268329, 76.67984255, -0.27769418],
  earth: [1.00000261, 5.62e-6, 0.01671123, -4.392e-5, -1.531e-5, -0.01294668, 100.46457166, 35999.37244981, 102.93768193, 0.32327364, 0, 0],
  mars: [1.52371034, 1.847e-5, 0.0933941, 7.882e-5, 1.84969142, -0.00813131, -4.55343205, 19140.30268499, -23.94362959, 0.44441088, 49.55953891, -0.29257343],
  jupiter: [5.202887, -0.00011607, 0.04838624, -0.00013253, 1.30439695, -0.00183714, 34.39644051, 3034.74612775, 14.72847983, 0.21252668, 100.47390909, 0.20469106],
  saturn: [9.53667594, -0.0012506, 0.05386179, -0.00050991, 2.48599187, 0.00193609, 49.95424423, 1222.49362201, 92.59887831, -0.41897216, 113.66242448, -0.28867794],
  uranus: [19.18916464, -0.00196176, 0.04725744, -4.397e-5, 0.77263783, -0.00242939, 313.23810451, 428.48202785, 170.9542763, 0.40805281, 74.01692503, 0.04240589],
  halley: [17.834, 0, 0.96714, 0, 162.26, 0, 236.16, 477.97, 169.75, 0, 58.42, 0], // 1P/Halley, perihelion 1986-02-09
  neptune: [30.06992276, 0.00026291, 0.00859048, 5.105e-5, 1.77004347, 0.00035372, -55.12002969, 218.45945325, 44.96476227, -0.32241464, 131.78422574, -0.00508664] };
/* Guided tours (tourist mode). Each stop is a landmark name from PLACES (p) or a body id (b), with a short story. */
/* Sky events: name | where & when | what to look at (sun = solar eclipse, moon = lunar eclipse, else a body id) | moment of greatest eclipse (UTC) | site lat, lon, elevation m | totality (s) */
export const SKY_EVENTS = [
  ['Total solar eclipse', '12 Aug 2026 - Burgos, Spain, totality at sunset', 'sun', '2026-08-12T18:28:00Z', 42.34, -3.7, 860, 100],
  ['Total solar eclipse', '12 Aug 2026 - Reykjavik, Iceland', 'sun', '2026-08-12T17:48:00Z', 64.15, -21.94, 30, 60],
  ['Total solar eclipse', '2 Aug 2027 - Luxor, Egypt, over 6 minutes dark', 'sun', '2027-08-02T10:07:00Z', 25.69, 32.64, 80, 380],
  ['Total solar eclipse', '8 Apr 2024 - Dallas, USA', 'sun', '2024-04-08T18:42:00Z', 32.78, -96.8, 140, 231],
  ['Total lunar eclipse', '31 Dec 2028 - Tokyo, a red Moon for New Year', 'moon', '2028-12-31T16:52:00Z', 35.68, 139.69, 40],
  ['Total lunar eclipse', '3 Mar 2026 - Honolulu', 'moon', '2026-03-03T11:33:00Z', 21.31, -157.86, 10],
  ['Total lunar eclipse', '7 Sep 2025 - New Delhi', 'moon', '2025-09-07T18:11:00Z', 28.61, 77.21, 216],
  ['Great conjunction', '21 Dec 2020 - Jupiter and Saturn side by side, London', 'jupiter', '2020-12-21T16:45:00Z', 51.5, -0.13, 20],
];
/* Body facts (NASA fact sheets): diameter | surface gravity | day | year/orbit | temperature | moons | atmosphere | surface data | about. '' = not shown. */
export const INFO = {
  sun: ['1,392,700 km', '274 m/s² (28 g)', '25 days at the equator', '230 million years around the galaxy', '5,500 °C surface, 15 million °C core', '8 planets', 'Hot plasma, mostly hydrogen and helium', '',
    'A middle-aged yellow dwarf star, 4.6 billion years old. It holds 99.8% of the Solar System\'s mass and turns 4 million tonnes of matter into light every second. Its light takes 8 minutes 20 seconds to reach Earth.'],
  mercury: ['4,879 km', '3.7 m/s² (0.38 g)', '176 Earth days (sunrise to sunrise)', '88 days', '−180 °C to 430 °C', 'none', 'Almost none', 'real',
    'The smallest planet and the closest to the Sun. It turns so slowly that one solar day lasts two of its years. Its surface is covered in craters, long cliffs from when the planet shrank as it cooled, and the huge Caloris impact basin. The map is NASA MESSENGER\'s global mosaic.'],
  venus: ['12,104 km', '8.9 m/s² (0.90 g)', '117 Earth days, turning backwards', '225 days', '464 °C, day and night', 'none', '96% carbon dioxide, 92x Earth\'s pressure, sulphuric-acid clouds', 'generated',
    'Almost Earth\'s twin in size, but a runaway greenhouse made it the hottest planet. The surface is hidden under permanent clouds; Soviet Venera landers survived there for up to two hours. What you see are the cloud tops.'],
  earth: ['12,742 km', '9.81 m/s² (1 g)', '24 hours', '365.25 days', '15 °C on average', '1', '78% nitrogen, 21% oxygen', 'real',
    'The only world known to have life, and liquid water on its surface. Here you fly over real satellite imagery (Sentinel-2), real terrain, real 3D buildings and the real night lights of its cities.'],
  luna: ['3,474 km', '1.62 m/s² (0.17 g)', '29.5 days (one lunar month)', '27.3 days around Earth', '−173 °C to 127 °C', '', 'None', 'real',
    'Earth\'s only natural satellite, probably formed from debris when a Mars-sized body hit the young Earth. Twelve people walked here between 1969 and 1972. Imagery and heights come from NASA\'s Lunar Reconnaissance Orbiter.'],
  mars: ['6,779 km', '3.71 m/s² (0.38 g)', '24 h 37 min', '687 days', '−63 °C on average', '2 (Phobos and Deimos)', '95% carbon dioxide, under 1% of Earth\'s pressure', 'real',
    'A cold desert with the biggest volcano (Olympus Mons) and the longest canyon (Valles Marineris) in the Solar System. Rivers and lakes once flowed here. Imagery is from NASA\'s Viking orbiters, heights from the MOLA laser altimeter.'],
  jupiter: ['139,820 km', '24.8 m/s² (2.5 g)', '9 h 56 min', '11.9 years', '−110 °C at the cloud tops', '95+', 'Hydrogen and helium', 'real',
    'The largest planet: more than twice the mass of all the other planets together. The Great Red Spot is a storm wider than Earth that has raged for at least 190 years. The map is from NASA\'s Cassini, which flew past in December 2000.'],
  io: ['3,643 km', '1.80 m/s² (0.18 g)', '1.8 days (same face to Jupiter)', '1.8 days around Jupiter', '−130 °C, lava up to 1,600 °C', '', 'Very thin sulphur dioxide', 'real',
    'The most volcanic body in the Solar System, with over 400 active volcanoes, heated by Jupiter\'s tides. Its position is real (JPL); the map comes from NASA\'s Galileo and Voyager.'],
  europa: ['3,122 km', '1.31 m/s² (0.13 g)', '3.6 days (same face to Jupiter)', '3.6 days around Jupiter', '−160 °C', '', 'Trace oxygen', 'real',
    'An icy shell over a global ocean with about twice the water of Earth\'s oceans. One of the best places to look for life beyond Earth. NASA\'s Europa Clipper arrives in 2030.'],
  ganymede: ['5,268 km', '1.43 m/s² (0.15 g)', '7.2 days (same face to Jupiter)', '7.2 days around Jupiter', '−163 °C', '', 'Trace oxygen', 'real',
    'The largest moon in the Solar System, bigger than Mercury, and the only moon with its own magnetic field. ESA\'s JUICE probe arrives in 2031.'],
  saturn: ['116,460 km', '10.4 m/s² (1.07 g)', '10 h 33 min', '29.4 years', '−140 °C at the cloud tops', '270+', 'Hydrogen and helium', 'generated',
    'Less dense than water. Its rings are 280,000 km wide but mostly only about 10 metres thick, made of ice chunks from dust grains to houses. Seen from Earth they slowly tip open and shut: edge-on in 2025, wide open around 2032.'],
  titan: ['5,150 km', '1.35 m/s² (0.14 g)', '16 days (same face to Saturn)', '16 days around Saturn', '−179 °C', '', '95% nitrogen, 1.5x Earth\'s pressure', 'generated',
    'The only moon with a thick atmosphere, and the only place besides Earth with liquid seas on its surface: of methane and ethane. ESA\'s Huygens landed here in 2005; NASA\'s Dragonfly drone is due to arrive in 2034.'],
  uranus: ['50,724 km', '8.9 m/s² (0.90 g)', '17 h 14 min, turning backwards', '84 years', '−195 °C', '28+', 'Hydrogen, helium, methane', 'generated',
    'An ice giant that rolls around the Sun on its side, tilted 98 degrees, so each pole gets 42 years of sunlight and then 42 years of night. Only Voyager 2 has visited, in 1986.'],
  neptune: ['49,244 km', '11.2 m/s² (1.14 g)', '16 h 6 min', '165 years', '−200 °C', '16', 'Hydrogen, helium, methane', 'generated',
    'The windiest planet, with gusts over 2,000 km/h. It was found in 1846 by mathematics, from the way it pulled on Uranus, before anyone saw it. Voyager 2 flew past in 1989.'],
  triton: ['2,707 km', '0.78 m/s² (0.08 g)', '5.9 days (same face to Neptune)', '5.9 days around Neptune, backwards', '−235 °C', '', 'Very thin nitrogen', 'generated',
    'Orbits backwards, so it was probably a dwarf planet captured from the Kuiper belt. Voyager 2 saw geysers of nitrogen shooting 8 km high. One of the coldest surfaces ever measured.'],
  halley: ['about 15 x 8 km (nucleus)', '', '2.2 days', '76 years', '', '', 'A coma and tail when near the Sun', 'generated',
    'The most famous comet, seen and recorded every 76 years since at least 240 BC. ESA\'s Giotto flew 600 km from its nucleus in 1986. Next closest to the Sun on 28 July 2061.'],
  iss: ['109 m wide, 420 tonnes', '', '', '92 minutes around Earth', '', '', '', 'live',
    'The largest thing humans have built in space, crewed without a break since November 2000. It circles Earth 16 times a day at 28,000 km/h. Its position here comes live from tracking data (CelesTrak).'],
  tiangong: ['about 55 m, 100 tonnes', '', '', '91 minutes around Earth', '', '', '', 'live',
    'China\'s space station, assembled from 2021 to 2022 and crewed by teams of three. Its position comes live from tracking data (CelesTrak).'],
  hubble: ['13.2 m long, 11 tonnes', '', '', '95 minutes around Earth', '', '', '', 'live',
    'Launched in 1990 and repaired five times by astronauts, Hubble has made over 1.6 million observations, from the age of the universe to planets around other stars. Its position comes live from tracking data (CelesTrak).'],
};
/* About texts for sights (by name). Cities get a card built from live numbers and tour stories instead. */
export const SIGHT = {
  'Apollo 11': 'First people on another world: Neil Armstrong and Buzz Aldrin landed the Eagle here on 20 July 1969 and spent 21 hours on the surface. Their flag, footprints and a laser reflector are still there.',
  'Apollo 12': 'Landed in November 1969 within walking distance of the robotic Surveyor 3 probe; the crew brought parts of it back to Earth.',
  'Apollo 14': 'Alan Shepard, America\'s first astronaut, landed here in 1971 and hit two golf balls across the Fra Mauro highlands.',
  'Apollo 15': 'The first mission with the Lunar Roving Vehicle (1971), at the foot of the Apennine Mountains beside the winding Hadley Rille.',
  'Apollo 16': 'The only landing in the Moon\'s central highlands (1972). The crew drove 27 km and found the area was not volcanic, as had been expected.',
  'Apollo 17': 'The last crewed landing so far (December 1972). Geologist Harrison Schmitt found orange volcanic glass in the Taurus-Littrow valley.',
  'Tycho': 'A young crater, about 108 million years old and 86 km wide. Its bright rays stretch over 1,500 km and are easy to see from Earth at full moon.',
  'Copernicus': 'A 93 km crater with terraced walls and central peaks, about 800 million years old. Often called the Monarch of the Moon.',
  'Kepler': 'A 31 km crater surrounded by a bright splash of rays across the Ocean of Storms.',
  'Aristarchus': 'The brightest large feature on the Moon, a 40 km crater bright enough to see by earthshine on the dark side.',
  'Plato': 'A 101 km crater with a flat, dark floor of hardened lava, on the north shore of the Sea of Rains.',
  'Clavius': 'One of the largest craters on the near side (225 km), with a curving chain of smaller craters on its floor. In 2020 a telescope detected water molecules here.',
  'Sea of Tranquility': 'A dark plain of ancient lava, where Apollo 11 landed. The maria are what we see as the face of the Man in the Moon.',
  'Sea of Serenity': 'A round lava-filled basin about 670 km across. Apollo 17 landed on its eastern edge.',
  'Sea of Rains': 'Mare Imbrium, the largest impact basin on the near side, about 1,100 km across, formed about 3.9 billion years ago.',
  'Ocean of Storms': 'The largest dark plain on the Moon, about 2,500 km across. Apollo 12, Luna 9 and China\'s Chang\'e 5 landed here.',
  'Sea of Crises': 'An isolated dark oval near the eastern limb, easy to spot with binoculars. The Soviet Luna 24 brought soil back from here in 1976.',
  'Sea of Clouds': 'A lava plain in the southern near side, with the 110 km long Straight Wall cliff on its eastern edge.',
  'Apennine Mountains': 'A 600 km mountain range forming the rim of the Imbrium basin, with peaks up to 5 km above the plain.',
  'Lunar South Pole': 'Craters here never see sunlight and hold water ice. India\'s Chandrayaan-3 landed nearby in 2023, and NASA\'s Artemis astronauts are planned to land in this region.',
  'Tsiolkovskiy': 'A 185 km crater on the far side, with a dark lava floor and a bright central peak, rare on the far side. You can never see it from Earth.',
  'Mare Orientale': 'A giant bullseye of rings 930 km across on the Moon\'s western edge, one of the youngest and best-kept large impact basins.',
  'Caloris Basin': 'One of the largest impact basins in the Solar System, about 1,550 km across. The impact was so strong that it broke up the ground on the opposite side of Mercury.',
  'Hokusai (bright rays)': 'A 114 km crater with bright rays reaching more than 4,000 km across Mercury, among the longest ray systems known.',
  'Rachmaninoff': 'A 290 km double-ring basin with some of the youngest volcanic plains on Mercury.',
  'Kuiper': 'A 62 km crater, one of the brightest features on Mercury, named after astronomer Gerard Kuiper.',
  'Beethoven': 'A large old impact basin, about 640 km across, flooded with lava.',
  'Olympus Mons': 'The tallest volcano in the Solar System, about 22 km above the surrounding plains and 600 km wide: it covers as much ground as Poland. Its slopes are so gentle you would hardly notice you are climbing.',
  'Valles Marineris': 'A canyon system about 4,000 km long and up to 7 km deep, as long as the United States is wide. It formed as the crust cracked when the Tharsis region bulged up.',
  'Gale Crater (Curiosity)': 'NASA\'s Curiosity rover landed here in 2012 and found an ancient lake bed that could once have supported life. It is still climbing the 5 km high Mount Sharp.',
  'Jezero (Perseverance)': 'An old crater lake with a river delta. NASA\'s Perseverance has been collecting rock samples here since 2021, and the small helicopter Ingenuity made 72 flights.',
  'Viking 1': 'The first successful landing on Mars by NASA, in July 1976. Viking 1 sent back pictures and weather reports for more than six years.',
  'Opportunity': 'NASA\'s Opportunity rover landed here in 2004 for a 90-day mission and kept driving for 14 years, 45 km in all, until a dust storm ended it in 2018.',
  'Zhurong': 'China\'s first Mars rover landed here, in Utopia Planitia, in May 2021.',
  'Hellas Basin': 'A giant impact basin about 2,300 km across and 7 km deep, the lowest place on Mars. Water could stay liquid for a while at its bottom.',
  'Tharsis Volcanoes': 'Three huge volcanoes in a row, Arsia, Pavonis and Ascraeus Mons, each about 15 km high, on a bulge 4,000 km wide.',
  'Elysium Mons': 'The second biggest volcanic region on Mars, about 13 km high.',
  'North Polar Cap': 'A cap of water ice up to 3 km thick and 1,000 km across, covered by a layer of frozen carbon dioxide in winter.',
  'Syrtis Major': 'A dark volcanic plain, the first surface feature ever seen on another planet, drawn by Christiaan Huygens in 1659.',
  'Lofoten Islands': 'Steep mountains rise straight from the sea north of the Arctic Circle. Thanks to the Gulf Stream it stays mild for this latitude, with midnight sun in summer and aurora in winter.',
  'Geirangerfjord': 'A 15 km arm of the sea between cliffs up to 1,400 m high, with waterfalls like the Seven Sisters. A UNESCO World Heritage site.',
  'Thingvellir': 'Here the North American and Eurasian plates pull apart about 2 cm a year; you can walk in the rift between them. Iceland\'s parliament first met here in 930.',
  'Iguazu Falls': 'About 275 separate waterfalls on the border of Argentina and Brazil, almost 3 km wide in all, with the U-shaped Devil\'s Throat at the centre.',
  'Victoria Falls': 'The Zambezi drops about 108 m into a narrow gorge, making the largest sheet of falling water in the world. Its local name, Mosi-oa-Tunya, means the smoke that thunders.',
  'Uluru': 'A huge sandstone rock, 348 m high and 9.4 km around, sacred to the Anangu people. It glows red at sunrise and sunset.',
  'Great Barrier Reef': 'The largest structure built by living things: about 2,900 reefs over 2,300 km, visible from space.',
  'Ha Long Bay': 'About 1,600 limestone islands and pillars rise from emerald water in northern Vietnam.',
  'Eiffel Tower': 'Built for the 1889 World\'s Fair and meant to stand for only 20 years. It is 330 m tall and grows about 15 cm in summer heat.',
  'Statue of Liberty': 'A gift from France in 1886. The copper statue is 93 m tall with its base and turned green as the copper weathered.',
  'Big Ben': 'Big Ben is really the name of the 13.7 tonne bell inside the Elizabeth Tower, which has kept time for Parliament since 1859.',
  'Burj Khalifa': 'The tallest building in the world since 2010, 828 m high with 163 floors. You can see its tip from 95 km away.',
  'Golden Gate Bridge': 'Opened in 1937, its 1,280 m main span was the longest in the world for 27 years. It is painted International Orange to stand out in the fog.',
  'Stockholm City Hall': 'Its 106 m tower stands on the water of Lake Malaren. The Nobel Prize banquet is held in its Blue Hall every December.',
  'Pyramids of Giza': 'The Great Pyramid was built about 4,500 years ago and was the tallest building on Earth for nearly 4,000 years. The only one of the Seven Wonders of the Ancient World still standing.',
  'Petra': 'A city carved into rose-red sandstone cliffs by the Nabataeans more than 2,000 years ago, reached through a narrow canyon, the Siq.',
  'Taj Mahal': 'A white marble tomb built by Shah Jahan for his wife Mumtaz Mahal, finished around 1653. The marble changes colour with the light during the day.',
  'Great Wall of China': 'A series of walls over 21,000 km long in all, built over 2,000 years. Contrary to the myth, it is very hard to see from orbit with the naked eye.',
  'Colosseum': 'Rome\'s great amphitheatre, opened in AD 80, held about 50,000 spectators for games and shows.',
  'Machu Picchu': 'An Inca citadel built around 1450 on a ridge 2,430 m up in the Andes, abandoned a century later and made famous in 1911.',
  'Chichen Itza': 'A great Maya city. At the spring and autumn equinoxes the sunlight makes a shadow snake crawl down the steps of the El Castillo pyramid.',
  'Christ the Redeemer': 'The 30 m statue has looked over Rio de Janeiro from the 700 m Corcovado mountain since 1931.',
  'Grand Canyon': 'The Colorado River has cut this canyon about 450 km long and up to 1.8 km deep, showing almost 2 billion years of rock layers.',
  'Mont Blanc': 'The highest mountain in the Alps and western Europe, 4,806 m, on the border of France and Italy. Its height changes by a few metres with its ice cap.',
  'Matterhorn': 'The famous pyramid peak, 4,478 m, on the Swiss-Italian border. Four of the seven men in the first climbing team died on the way down in 1865.',
  'Kebnekaise': 'Sweden\'s highest mountain, about 2,097 m, in Lapland. Its glacier-covered south top is melting, so the north top is now the highest point.',
  'Galdhopiggen': 'The highest mountain in Norway and Scandinavia, 2,469 m, in the Jotunheimen range.',
  'Ben Nevis': 'The highest mountain in the British Isles, 1,345 m. Its top is in cloud most days of the year.',
  'Etna': 'Europe\'s most active volcano, about 3,357 m, on Sicily. It erupts every few years and its height changes with each eruption.',
  'Vesuvius': 'The volcano that buried Pompeii and Herculaneum in AD 79. Around 3 million people live close to it today.',
  'Mount Olympus': 'Greece\'s highest mountain, 2,917 m, home of the gods in Greek myth.',
  'Elbrus': 'A dormant volcano in the Caucasus, 5,642 m, often counted as the highest mountain in Europe.',
  'Zugspitze': 'Germany\'s highest mountain, 2,962 m, on the Austrian border, with a cable car to the top.',
  'Grossglockner': 'Austria\'s highest mountain, 3,798 m, above the Pasterze, the country\'s longest glacier.',
  'Teide': 'A volcano on Tenerife, 3,715 m above the sea and about 7,500 m from the ocean floor. Spain\'s highest mountain.',
  'Mount Everest': 'The highest point on Earth, 8,849 m, on the border of Nepal and China. First climbed by Tenzing Norgay and Edmund Hillary in 1953.',
  'K2': 'The second highest mountain, 8,611 m, in the Karakoram. Much harder and more dangerous to climb than Everest.',
  'Kilimanjaro': 'Africa\'s highest mountain, 5,895 m, a free-standing volcano in Tanzania with glaciers just south of the equator.',
  'Denali': 'North America\'s highest peak, 6,190 m, in Alaska. From base to top it rises about 5,500 m, more than Everest.',
  'Aconcagua': 'The highest mountain outside Asia, 6,961 m, in the Argentine Andes.',
  'Mount Fuji': 'Japan\'s highest mountain, 3,776 m, a nearly perfect volcanic cone. It last erupted in 1707.',
  'Abisko': 'In Swedish Lapland, famous for clear skies under a blue hole in the clouds: one of the best places in the world to see the northern lights.',
  'La Palma Observatory': 'Roque de los Muchachos, 2,400 m up on the Canary Islands, has some of the darkest and steadiest skies in Europe and one of the world\'s largest telescopes.',
  'Mauna Kea': 'A dormant volcano in Hawaii, 4,207 m, above most of the atmosphere\'s water vapour, home to about a dozen telescopes.',
  'Atacama Desert': 'The driest non-polar desert on Earth. Its high, clear skies host the giant ALMA and VLT observatories.',
  'Lake Tekapo': 'At the heart of a dark-sky reserve in New Zealand; the Magellanic Clouds and the centre of the Milky Way pass overhead.',
  'Sahara': 'The largest hot desert, about the size of the United States. Only 6,000 years ago it was green, with lakes and grasslands.',
  'Amazon Rainforest': 'The largest rainforest, about 5.5 million km², home to roughly one in ten known species. The river carries a fifth of all the river water flowing into the oceans.',
  'Himalaya': 'The highest mountains on Earth, still rising as India pushes into Asia, with 9 of the world\'s 10 highest peaks. (K2 stands in the Karakoram, next door.)',
  'The Alps': 'Europe\'s great mountain chain, about 1,200 km long, with 82 peaks over 4,000 m.',
  'Atlantic Ocean': 'The second largest ocean, widening by about 2.5 cm a year along the Mid-Atlantic Ridge, which surfaces in Iceland.',
  'Pacific Ocean': 'The largest ocean, bigger than all the land on Earth together, and home to the deepest point, the Challenger Deep, almost 11 km down.',
  'Indian Ocean': 'The warmest ocean, driving the monsoon rains that billions of people depend on.',
  'Arctic Ocean': 'The smallest and shallowest ocean, mostly covered by sea ice that has shrunk by about 40% in summer since 1979.',
  'Southern Ocean': 'Circles Antarctica, with the strongest current on Earth, the Antarctic Circumpolar Current.',
};
export const TOURS = [
  { name: 'Capitals of Europe', desc: 'Six great cities seen from the air.', stops: [
    { p: 'Stockholm', t: 'Built on 14 islands where Lake Malaren meets the Baltic Sea.' },
    { p: 'London', t: 'Follow the River Thames: two thousand years of history along its banks.' },
    { p: 'Paris', t: 'The Seine curves through the city. The big green patch to the west is the Bois de Boulogne.' },
    { p: 'Rome', t: 'The Eternal City, on the River Tiber. The Vatican is the smallest country on Earth.' },
    { p: 'Athens', t: 'Birthplace of democracy, between the mountains and the Aegean Sea.' },
    { p: 'Istanbul', t: 'One city on two continents, split by the Bosphorus strait.' }] },
  { name: 'Roof of the World', desc: 'Famous mountains, from the Alps to the Himalaya.', stops: [
    { p: 'Mont Blanc', t: 'The highest peak of the Alps: 4,806 m of rock and ice on the French-Italian border.' },
    { p: 'Matterhorn', t: 'The most photographed mountain on Earth, first climbed in 1865.' },
    { p: 'Etna', t: 'Europe\'s most active volcano. It has been erupting on and off for half a million years.' },
    { p: 'Kilimanjaro', t: 'Africa\'s highest mountain stands alone, with snow almost on the equator.' },
    { p: 'Mount Everest', t: '8,849 m. The summit is marine limestone: this rock once lay on a sea floor.' },
    { p: 'Mount Fuji', t: 'Japan\'s sacred volcano, an almost perfect cone. It last erupted in 1707.' }] },
  { name: 'Footsteps on the Moon', desc: 'Apollo landing sites and great craters.', stops: [
    { b: 'luna', t: 'Our Moon: 384,000 km away, always showing us the same face. Its real phase today is shown.' },
    { p: 'Apollo 11', t: 'Tranquility Base. On 20 July 1969, Neil Armstrong and Buzz Aldrin walked here.' },
    { p: 'Apollo 17', t: 'The last crewed landing, December 1972. Nobody has been back since.' },
    { p: 'Copernicus', t: 'A 93 km wide crater with terraced walls and central peaks, about 800 million years old.' },
    { p: 'Tycho', t: 'A young, bright crater. Its rays of ejected rock stretch across the whole near side.' }] },
  { name: 'The Red Planet', desc: 'Giant volcanoes, a giant canyon and the rovers.', stops: [
    { b: 'mars', t: 'Mars: half the width of Earth, with a thin carbon-dioxide sky.' },
    { p: 'Olympus Mons', t: 'The tallest volcano in the Solar System: 22 km high, on a base as big as Poland.' },
    { p: 'Valles Marineris', t: 'A canyon system 4,000 km long and up to 7 km deep. It would span the United States.' },
    { p: 'Gale Crater (Curiosity)', t: 'The Curiosity rover has been exploring this old lake bed since 2012.' },
    { p: 'Jezero (Perseverance)', t: 'An ancient river delta, where Perseverance collects rock samples in search of past life.' }] },
  { name: 'Nordic Capitals', desc: 'Five capitals of the North.', stops: [
    { p: 'Stockholm', t: 'Sweden\'s capital spreads over 14 islands. The old town, Gamla Stan, dates from the 1200s.' },
    { p: 'Oslo', t: 'Norway\'s capital sits at the head of the Oslofjord, a 100 km long inlet of the sea.' },
    { p: 'Copenhagen', t: 'Denmark\'s capital on the Oresund strait. The Oresund Bridge links it to Malmo in Sweden.' },
    { p: 'Helsinki', city: 1, t: 'Finland\'s capital, on a peninsula with some 300 islands, here in real 3D from the city\'s own open model.' },
    { p: 'Reykjavik', t: 'The northernmost capital of a sovereign state, heated by water from deep under the volcanic ground.' }] },
  { name: 'Nordic Nature', desc: 'Fjords, Arctic islands and the highest peaks of the North.', stops: [
    { p: 'Geirangerfjord', t: 'A 15 km arm of the sea carved by glaciers, with waterfalls like the Seven Sisters. A UNESCO World Heritage site.' },
    { p: 'Galdhopiggen', t: 'At 2,469 m, the highest mountain in Norway and in all of northern Europe.' },
    { p: 'Lofoten Islands', t: 'Steep peaks rise straight out of the sea above the Arctic Circle. The Gulf Stream keeps the harbours free of ice.' },
    { p: 'Kebnekaise', t: 'Sweden\'s highest mountain. Its ice-capped south peak has melted down below the rocky north peak.' },
    { p: 'Thingvellir', t: 'Iceland sits on the Mid-Atlantic Ridge: here the North American and Eurasian plates drift apart about 2 cm a year.' }] },
  { name: 'Natural Wonders', desc: 'Canyons, waterfalls, reefs and sacred rock.', stops: [
    { p: 'Grand Canyon', t: 'Carved by the Colorado River: 446 km long and up to 1.8 km deep, showing almost two billion years of rock.' },
    { p: 'Iguazu Falls', t: 'About 275 waterfalls on the border of Argentina and Brazil, almost 3 km wide.' },
    { p: 'Amazon Rainforest', t: 'The largest rainforest on Earth, home to around one in ten of all known species.' },
    { p: 'Victoria Falls', t: 'The Zambezi drops about 108 m into a narrow gorge. Its local name, Mosi-oa-Tunya, means the smoke that thunders.' },
    { p: 'Uluru', t: 'A sandstone monolith rising 348 m above the Australian outback, sacred to the Anangu people.' },
    { p: 'Great Barrier Reef', t: 'The largest coral reef system on Earth, about 2,300 km long.' },
    { p: 'Ha Long Bay', t: 'Nearly 2,000 limestone islands and islets rise from the emerald water of northern Vietnam.' }] },
  { name: 'Wonders Built by People', desc: 'Pyramids, temples and walls.', stops: [
    { p: 'Pyramids of Giza', t: 'The Great Pyramid was the tallest building on Earth for about 3,800 years, and the only ancient wonder still standing.' },
    { p: 'Petra', t: 'A city carved into rose-red cliffs by the Nabataeans more than 2,000 years ago.' },
    { p: 'Colosseum', t: 'Rome\'s great amphitheatre, opened in 80 AD, held around 50,000 spectators.' },
    { p: 'Eiffel Tower', t: 'Gustave Eiffel\'s iron tower, 330 m tall, is held together by about 2.5 million rivets.' },
    { p: 'Taj Mahal', t: 'A white marble mausoleum built by the emperor Shah Jahan for his wife Mumtaz Mahal, finished around 1653.' },
    { p: 'Great Wall of China', t: 'Walls and watchtowers more than 20,000 km long in total. Despite the myth, it cannot be seen from the Moon.' },
    { p: 'Machu Picchu', t: 'An Inca citadel from the 1400s, on a ridge 2,430 m up in the Andes.' },
    { p: 'Chichen Itza', t: 'A great Maya city. At the equinoxes the sun casts a serpent of shadow down the steps of El Castillo.' },
    { p: 'Christ the Redeemer', t: 'A 30 m statue on Corcovado mountain, looking out over Rio de Janeiro since 1931.' }] },
  { name: 'Icons in 3D', desc: 'Ten famous landmarks as 3D models.', stops: [
    { p: 'Eiffel Tower', t: 'Built for the 1889 World\'s Fair, 330 m tall. It was the tallest structure in the world for 41 years.' },
    { p: 'Big Ben', t: 'Big Ben is the great bell. The 96 m clock tower beside Parliament was renamed Elizabeth Tower in 2012.' },
    { p: 'Stockholm City Hall', t: 'Finished in 1923 with eight million bricks. The Nobel Prize banquet is held here every December.' },
    { p: 'Colosseum', t: 'Opened in 80 AD for games and gladiator fights. About a third of it still stands.' },
    { p: 'Pyramids of Giza', t: 'Khufu, Khafre and Menkaure: tombs of three pharaohs, built about 4,500 years ago.' },
    { p: 'Burj Khalifa', t: 'The tallest building on Earth: 828 m, opened in 2010.' },
    { p: 'Taj Mahal', t: 'Its marble changes colour through the day, from pink at dawn to gold in the evening.' },
    { p: 'Statue of Liberty', t: 'A gift from France, dedicated in 1886. Her copper skin turned green as it weathered.' },
    { p: 'Golden Gate Bridge', t: 'Opened in 1937. Its 1,280 m main span was the longest in the world until 1964.' },
    { p: 'Christ the Redeemer', t: 'Standing on Corcovado mountain, 700 m above Rio de Janeiro, with arms 28 m wide.' }] },
  { name: 'Fire Mountains', desc: 'Volcanoes on Earth, Mars and Io.', stops: [
    { p: 'Vesuvius', t: 'In 79 AD it buried Pompeii and Herculaneum under ash. It is still active.' },
    { p: 'Etna', t: 'Europe\'s highest active volcano, about 3,350 m, erupts every few years.' },
    { p: 'Teide', t: 'Spain\'s highest peak, a volcano on Tenerife: 3,715 m above the sea and more than 7,500 m from the sea floor.' },
    { p: 'Mount Fuji', t: 'Japan\'s sacred volcano last erupted in 1707. On clear days its cone can be seen from Tokyo.' },
    { p: 'Olympus Mons', t: 'On Mars volcanoes grow huge: Olympus Mons is about 22 km high, two and a half times Everest.' },
    { b: 'io', t: 'Jupiter\'s moon Io is the most volcanic world known, with plumes up to 400 km high.' }] },
  { name: 'Moons of the Giants', desc: 'Ice, fire and hidden oceans in the outer Solar System.', stops: [
    { b: 'jupiter', t: 'The largest planet: more than twice the mass of all the other planets put together.' },
    { b: 'io', t: 'Squeezed by Jupiter\'s tides, Io has hundreds of active volcanoes.' },
    { b: 'europa', t: 'Under its ice shell lies a salty ocean holding more water than all of Earth\'s oceans.' },
    { b: 'ganymede', t: 'The largest moon in the Solar System, bigger than the planet Mercury.' },
    { b: 'titan', t: 'Saturn\'s largest moon has a thick orange sky and lakes of liquid methane.' },
    { b: 'triton', t: 'Neptune\'s moon orbits backwards, probably a captured world from the Kuiper Belt. It has nitrogen geysers.' }] },
  { name: 'Grand Tour', desc: 'From the Sun to Neptune in one trip.', stops: [
    { b: 'sun', t: 'The Sun holds 99.8% of the Solar System\'s mass. Its light takes 8 minutes to reach Earth.' },
    { b: 'earth', t: 'Home. The only world known to have life.' },
    { b: 'jupiter', t: 'The giant: 11 Earths wide. The Great Red Spot is a storm wider than Earth, at least 190 years old.' },
    { b: 'saturn', t: 'The rings are mostly water ice, 280,000 km wide but often only tens of metres thick.' },
    { b: 'neptune', t: 'The outermost planet, with the fastest winds in the Solar System: over 2,000 km/h.' }] },
];
const LMK = { c: 'City', m: 'Mountain', s: 'Region', o: 'Ocean', x: 'Landmark', l: 'Landing site', d: 'Dark-sky site', n: 'Natural wonder', h: 'World wonder' };
// Helsinki aerial photo (City of Helsinki orthophoto 2025, CC BY 4.0): Web-Mercator tiles 14..18 inside this box, keyed by local tile x/y
const HOR = { w: 24.8191, e: 25.2713, s: 60.1247, n: 60.3045, x14: 9321, y14: 4730 }; // origin = a zoom-14 tile corner, so every zoom 14..18 shares it
// ---- famous landmarks in 3D (real size in metres, x east / y north / z up; heading turns the model clockwise). Simplified shapes, built at first approach.
// clear: boxes [x0, y0, x1, y1] in the same model metres; streamed OSM buildings whose centre falls inside are left out, so nothing doubles up with the model.
const LMG = (r, n, rot = 0) => Array.from({ length: n }, (_, i) => { const a = rot + (i * 2 * Math.PI) / n; return [Math.cos(a) * (Array.isArray(r) ? r[0] : r), Math.sin(a) * (Array.isArray(r) ? r[1] : r)]; });
const LSQ = (w, d = w) => [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]];
export const LANDMARKS3D = [
  { name: 'Eiffel Tower', lat: 48.85826, lon: 2.2945, head: 43, clear: [[-70, -70, 70, 70]], build(M) { const c = [0.45, 0.36, 0.28, 254], p = [0.4, 0.32, 0.25];
    for (const [sx, sy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) M.loft(LSQ(26), [sx * 50, sy * 50], 0, LSQ(19), [sx * 31, sy * 31], 57, c, false); // four legs leaning in: the great arches
    M.prism(LSQ(76), [0, 0], 57, 64, p); M.loft(LSQ(60), [0, 0], 64, LSQ(36), [0, 0], 115, c); M.prism(LSQ(42), [0, 0], 115, 121, p);
    M.loft(LSQ(30), [0, 0], 121, LSQ(9), [0, 0], 276, c); M.prism(LSQ(13), [0, 0], 276, 283, p); M.taper(LSQ(4), [0, 0], 283, 330, 0.15, c); } },
  { name: 'Pyramids of Giza', lat: 29.97917, lon: 31.13417, clear: [[-120, -120, 120, 120], [-440, -457, -216, -233], [-625, -802, -513, -690]], build(M) { const s = [0.8, 0.68, 0.48, 247];
    M.loft(LSQ(230), [0, 0], 0, LSQ(0.4), [0, 0], 139, s); M.loft(LSQ(215), [-328, -345], 0, LSQ(0.4), [-328, -345], 136, [0.78, 0.66, 0.47, 247]); M.loft(LSQ(103), [-569, -746], 0, LSQ(0.4), [-569, -746], 65, [0.76, 0.63, 0.45, 247]); } },
  { name: 'Colosseum', lat: 41.89021, lon: 12.49223, head: -20, clear: [[-100, -84, 100, 84]], build(M) { const c = [0.78, 0.72, 0.62, 252], n = 48, O = LMG([94, 78], n), I = LMG([43, 27], n);
    for (let i = 0; i < n; i++) { const j = (i + 1) % n, o0 = O[i], o1 = O[j], i0 = I[i], i1 = I[j];
      M.quad([o0[0], o0[1], 0], [o1[0], o1[1], 0], [o1[0], o1[1], 48], [o0[0], o0[1], 48], c, [0, 0, 24]); // outer wall
      M.quad([o0[0], o0[1], 48], [o1[0], o1[1], 48], [i1[0], i1[1], 10], [i0[0], i0[1], 10], c, [(o0[0] + i0[0]) / 2, (o0[1] + i0[1]) / 2, -50]); // seating slope
      M.quad([i0[0], i0[1], 10], [i1[0], i1[1], 10], [i1[0], i1[1], 0], [i0[0], i0[1], 0], [0.7, 0.64, 0.55, 253], [i0[0] * 3, i0[1] * 3, 5]); } } }, // arena wall
  { name: 'Statue of Liberty', lat: 40.68925, lon: -74.0445, clear: [[-50, -50, 50, 50]], build(M) { const g = [0.6, 0.58, 0.55, 253], cu = [0.36, 0.58, 0.5, 248];
    M.prism(LMG(46, 11), [0, 0], 0, 10, g); M.loft(LSQ(28), [0, 0], 10, LSQ(19), [0, 0], 47, [0.7, 0.67, 0.6, 253]);
    M.stack([[47, 8], [62, 6.5], [75, 5], [80, 5.4], [81, 3], [86, 2.4], [88, 0.6]], 12, [0, 0], cu);
    M.beam([3.6, 0, 78], [5.2, 0, 93], 2.4, cu); M.prism(LSQ(3), [5.3, 0], 93, 96, [0.82, 0.66, 0.3]); M.beam([-3, 1.5, 70], [-4, 3, 76], 2.2, cu); } },
  { name: 'Big Ben', lat: 51.50073, lon: -0.12463, clear: [[-62, -282, 9, 9]], build(M) { const s = [0.74, 0.64, 0.46, 246], d = [0.36, 0.34, 0.31];
    M.prism(LSQ(12), [0, 0], 0, 55, s); M.prism(LSQ(13.5), [0, 0], 55, 70, s); M.prism(LSQ(11), [0, 0], 70, 78, s); M.taper(LSQ(11), [0, 0], 78, 96, 0.04, d);
    M.prism(LSQ(62, 265), [-28, -138], 0, 27, s); M.loft(LSQ(62, 265), [-28, -138], 27, LSQ(40, 250), [-28, -138], 33, d);
    M.prism(LSQ(23), [-14, -268], 0, 88, s); M.taper(LSQ(23), [-14, -268], 88, 98, 0.5, d); M.prism(LMG(9, 8), [-28, -128], 0, 75, s); M.taper(LMG(9, 8), [-28, -128], 75, 91, 0.05, d); } },
  { name: 'Taj Mahal', lat: 27.1751, lon: 78.04215, clear: [[-50, -50, 50, 50]], build(M) { const w = [0.93, 0.91, 0.87, 250];
    M.prism(LSQ(95), [0, 0], 0, 7, [0.72, 0.45, 0.36, 253]); M.prism(LMG(40, 8, Math.PI / 8), [0, 0], 7, 35, w); M.prism(LMG(14, 16), [0, 0], 35, 44, w);
    M.stack([[44, 17], [50, 18.5], [56, 17.5], [62, 14], [67, 9], [71, 3.5], [73, 0.6], [76, 0.2]], 16, [0, 0], w);
    for (const [x, y] of [[42, 42], [42, -42], [-42, 42], [-42, -42]]) { M.prism(LMG(2.8, 10), [x, y], 7, 47, w); M.stack([[47, 3.4], [49, 3.4], [51, 2], [52.5, 0.2]], 10, [x, y], w); } } },
  { name: 'Burj Khalifa', lat: 25.1972, lon: 55.2744, clear: [[-45, -45, 45, 45]], build(M) { M.stack([[0, 42], [150, 33], [300, 26], [450, 18], [585, 11], [640, 6.5], [700, 3], [828, 0.5]], 6, [0, 0], [0.62, 0.68, 0.75, 249], Math.PI / 6); } },
  { name: 'Golden Gate Bridge', lat: 37.81993, lon: -122.47826, head: -4, clear: [[-22, -990, 22, 990]], build(M) { const o = [0.75, 0.27, 0.13];
    for (const ty of [640, -640]) { for (const sx of [-14, 14]) M.prism(LSQ(10, 11), [sx, ty], 0, 227, o); for (const z of [150, 195, 222]) M.beam([-14, ty, z], [14, ty, z], 5, o); }
    M.prism(LSQ(27, 1960), [0, 0], 64, 70, [0.6, 0.24, 0.13]);
    const cz = (y) => (Math.abs(y) <= 640 ? 72 + (227 - 72) * (y / 640) ** 2 : 227 - (227 - 76) * (Math.abs(y) - 640) / 340);
    for (const sx of [-14, 14]) for (let y = -980; y < 980; y += 40) { M.beam([sx, y, cz(y)], [sx, y + 40, cz(y + 40)], 1.6, o); if (Math.abs(y) % 80 === 0 && cz(y) > 74) M.beam([sx, y, 70], [sx, y, cz(y)], 0.5, o); } } },
  { name: 'Christ the Redeemer', lat: -22.95192, lon: -43.21049, head: 140, clear: [[-12, -12, 12, 12]], build(M) { const c = [0.86, 0.85, 0.8, 248];
    M.prism(LSQ(9), [0, 0], 0, 8, [0.75, 0.74, 0.7]); M.loft(LSQ(7, 5), [0, 0], 8, LSQ(4.5, 3.4), [0, 0], 32, c); M.taper(LSQ(3.2), [0, 0], 32, 36, 0.6, c); M.beam([-14, 0, 29.5], [14, 0, 29.5], 2.4, c); } },
  { name: 'Stockholm City Hall', lat: 59.3275, lon: 18.0543, clear: [[-40, -60, 40, 60]], build(M) { const b = [0.55, 0.27, 0.2, 251], g = [0.35, 0.55, 0.48, 248];
    M.prism(LSQ(75, 112), [0, 0], 0, 26, b); M.prism(LSQ(15), [30, -50], 0, 86, b); M.prism(LSQ(12), [30, -50], 86, 100, g); M.taper(LSQ(4), [30, -50], 100, 106, 0.1, [0.85, 0.7, 0.3]); } },
];
/* ============================== WGSL (single module, all entry points) ============================== */
const WGSL = /*wgsl*/`
struct G{vp:mat4x4f,rt:vec4f,up:vec4f,fw:vec4f,res:vec4f,sun:vec4f,sc:vec4f,mi:vec4f,ss:vec4f,wp:vec4f,fx:vec4f,wv:vec4f,gx:vec4f,hA:vec4f,hE:vec4f,hN:vec4f,hU:vec4f,hT:vec4f,oA:vec4f,oB:vec4f,wA:vec4f,wB:vec4f,wC:vec4f,wD:vec4f,px:vec4f,vd:vec4f,nb:vec4f};// px: how loaded the real sky / Jupiter / cloud photo are; vd: camera forward etc. wA..wD: local weather (centre dir Earth-fixed, weight | cover,rain,snow,storm | up at camera, camera strength | flash)// oA/oB: eclipse casters (Earth, Moon) cam-rel + radius
struct Body{d:array<vec4f,16>};
struct Inst{a:vec4f,q:vec4f,b:vec4f};
struct Hud{a:vec4f,c:vec4f,b:vec4f};
@group(0)@binding(0) var<uniform> g:G;
@group(0)@binding(1) var<storage,read> BD:array<Body>;
@group(0)@binding(2) var<storage,read> IN:array<Inst>;
@group(0)@binding(3) var<storage,read> HD:array<Hud>;
@group(0)@binding(4) var atl:texture_2d<f32>;
@group(0)@binding(5) var smp:sampler;
@group(0)@binding(6) var<storage,read> TH:array<vec2u>;// tile hash: key -> layer
@group(0)@binding(7) var TA:texture_2d_array<f32>;// streamed map tiles (256x256)
@group(0)@binding(8) var<storage,read> TLB:array<vec4f>;
struct SHU{m:mat4x4f,p:vec4f};// sun shadow map: world (cam-rel) -> light clip; p: on, texel (light units), -, earth slot
@group(0)@binding(9) var<uniform> SHB:SHU;
@group(0)@binding(10) var<uniform> HMB:SHU;
@group(0)@binding(11) var auT:texture_2d<f32>;@group(0)@binding(12) var wxT:texture_2d<f32>;@group(0)@binding(13) var mwT:texture_2d<f32>;@group(0)@binding(14) var gaT:texture_2d<f32>;@group(0)@binding(15) var vcT:texture_2d<f32>;@group(0)@binding(16) var smr:sampler;// live clouds: EUMETSAT geostationary-ring IR 10.8um (equirectangular, cold tops bright)
// NOAA Ovation aurora probability (lon x lat, 1 deg)// top-down height map around the ship (building collision)
@group(1)@binding(4) var shT:texture_depth_2d;
@group(1)@binding(5) var shS:sampler_comparison;
@group(1)@binding(6) var phT:texture_2d<f32>;// photorealistic tile texture
@group(1)@binding(7) var phS:sampler;// city tiles: anchor (body frame), KS | anchor (cam-rel), body slot
struct PB{i:vec4f,o:vec4f};
@group(2)@binding(0) var<storage,read_write> PRB:PB;
@group(1)@binding(0) var scn:texture_2d<f32>;
@group(1)@binding(1) var dep:texture_depth_2d;
const PI=3.14159265;
// ---------- shared math ----------
fn qr(q:vec4f,v:vec3f)->vec3f{let t=2.*cross(q.xyz,v);return v+q.w*t+cross(q.xyz,t);}
fn qc(q:vec4f)->vec4f{return vec4f(-q.xyz,q.w);}
fn ry(v:vec3f,a:f32)->vec3f{let c=cos(a);let s=sin(a);return vec3f(c*v.x-s*v.z,v.y,s*v.x+c*v.z);}
// ---- galaxies: one thin-disk + bulge model (log-spiral arms, dust lanes, HII knots; irregular clumps when pitch = 0), 3 slices through the disk
fn gxDisk(ro:vec3f,rd:vec3f,c:vec3f,n:vec3f,R:f32,sp:f32)->vec3f{
 let oc=ro-c;var e=vec3f(0.);let e1=normalize(cross(n,select(vec3f(1.,0.,0.),vec3f(0.,0.,1.),abs(n.x)>.9)));let e2=cross(n,e1);
 let tc=-dot(oc,rd);let db=length(oc+rd*max(tc,0.))/R;
 if(tc>0.){e+=vec3f(1.,.8,.55)*(exp(-db*db*select(40.,170.,sp>0.))*select(.35,1.1,sp>0.)+exp(-db*7.)*.04);}
 let dn=dot(rd,n);let on=dot(oc,n);
 if(abs(dn)>1e-5){for(var k=0;k<3;k++){let t=((f32(k)-1.)*R*.015-on)/dn;if(t>0.){let p=oc+rd*t;let x=dot(p,e1)/R;let y=dot(p,e2)/R;let r=length(vec2f(x,y));
   if(r<1.3){var dens=exp(-r*3.);let cl=(vn(vec3f(x*9.,y*9.,R*1e-4)).x*.6+vn(vec3f(x*23.,y*23.,3.)).x*.4)*.5+.5;
    if(sp>0.){let ph=atan2(y,x)-log(r+.03)/sp;let arm=pow(.5+.5*cos(2.*ph),4.)+.5*pow(.5+.5*cos(2.*ph+1.7),6.);dens*=.2+1.5*arm*(.55+.7*cl);
     e+=vec3f(1.,.4,.6)*smoothstep(.78,.95,cl)*arm*exp(-r*2.)*.25;dens*=1.-.55*smoothstep(.55,.75,vn(vec3f(x*32.,y*32.,1.)).x*.5+.5)*arm;}
    else{dens*=.3+1.6*cl*cl;}
    e+=mix(vec3f(1.,.84,.6),vec3f(.6,.73,1.),smoothstep(.04,.45,r))*dens*smoothstep(1.3,.85,r)*.22;}}}}
 return e;}
${GXM_W}
${GX_WGSL}
fn ray(f:vec2f)->vec3f{let n=vec2f(f.x*g.res.z*2.-1.,1.-f.y*g.res.w*2.);return normalize(g.fw.xyz+n.x*g.rt.w*g.rt.xyz+n.y*g.up.w*g.up.xyz);}
fn zdep(t:f32,rd:vec3f)->f32{return clamp(g.fw.w/max(t*dot(rd,g.fw.xyz),1e-30),0.,1.);}// reversed-Z, infinite far
const AUK=.035;
// eclipses: sunlight left at a world point (cam-rel) after Earth and the Moon block part of the Sun's disc; Earth's umbra is lit red by sunsets all around it
fn ecl(pw:vec3f)->vec3f{if(g.oA.w<=0.){return vec3f(1.);}
 let sv=g.sun.xyz-pw;let ds=length(sv);let sd=sv/ds;let an=asin(min(g.sun.w/ds,1.));var f=vec3f(1.);
 for(var k=0;k<2;k++){let o=select(g.oB,g.oA,k==0);let cv=o.xyz-pw;let dc=length(cv);if(o.w<=0.||dc<o.w*1.06||dot(cv,sd)<=0.||dc>ds){continue;}
  let ae=asin(min(o.w/dc,1.));let th=acos(clamp(dot(cv,sd)/dc,-1.,1.));
  var vis:f32;if(ae>=an){vis=smoothstep(ae-an,ae+an,th);}else{vis=mix(1.-ae*ae/(an*an),1.,smoothstep(an-ae,an+ae,th));}
  if(k==0){f=f*vis+vec3f(.6,.12,.03)*.09*(1.-vis);}else{f*=vis;}}
 return f;}
fn isph(o:vec3f,d:vec3f,r:f32)->vec2f{let b=dot(o,d);let c=dot(o,o)-r*r;let h=b*b-c;if(h<0.){return vec2f(1e30,-1e30);}let s=sqrt(h);return vec2f(-b-s,-b+s);}
fn cube(v:u32)->vec3f{let f=v/6u;let a=f>>1u;let s=select(1.,-1.,(f&1u)==1u);var U=array(vec2f(-1,-1),vec2f(1,-1),vec2f(1,1),vec2f(-1,-1),vec2f(1,1),vec2f(-1,1));let u=U[v%6u];var p=vec3f(0.);p[a]=s;p[(a+1u)%3u]=u.x*s;p[(a+2u)%3u]=u.y;return p;}
fn vsq(v:u32)->vec4f{let p=vec2f(f32((v<<1u)&2u),f32(v&2u))*2.-1.;return vec4f(p,0.,1.);}
// ---------- noise (value noise with analytic derivatives) ----------
fn hu(p:vec3i)->u32{let h=bitcast<vec3u>(p)*vec3u(1597334673u,3812015801u,2798796415u);var n=(h.x^h.y^h.z)*1597334677u;n^=n>>16u;n*=2246822519u;n^=n>>13u;n*=3266489917u;n^=n>>16u;return n;}
fn hf(p:vec3i)->f32{return f32(hu(p)>>8u)*(1./16777216.);}
fn vn(x:vec3f)->vec4f{let l=floor(x);let i=vec3i(l);let f=x-l;
 let u=f*f*f*(f*(f*6.-15.)+10.);let du=30.*f*f*(f*(f-2.)+1.);
 let a=hf(i);let b=hf(i+vec3i(1,0,0));let c=hf(i+vec3i(0,1,0));let d=hf(i+vec3i(1,1,0));
 let e=hf(i+vec3i(0,0,1));let o=hf(i+vec3i(1,0,1));let m=hf(i+vec3i(0,1,1));let h=hf(i+vec3i(1,1,1));
 let k1=b-a;let k2=c-a;let k3=e-a;let k4=a-b-c+d;let k5=a-c-e+m;let k6=a-b-e+o;let k7=-a+b+c-d+e-o-m+h;
 return vec4f(a+k1*u.x+k2*u.y+k3*u.z+k4*u.x*u.y+k5*u.y*u.z+k6*u.z*u.x+k7*u.x*u.y*u.z,
  du*vec3f(k1+k4*u.y+k6*u.z+k7*u.y*u.z,k2+k5*u.z+k4*u.x+k7*u.z*u.x,k3+k6*u.x+k5*u.y+k7*u.x*u.y))*2.-vec4f(1.,0.,0.,0.);}
fn fbm(p:vec3f,oc:f32,ga:f32)->vec4f{var s=vec4f(0.);var a=.5;var f=1.;
 for(var i=0;i<22;i++){let k=f32(i);if(k>=oc){break;}let n=vn(p*f+vec3f(k*1.7,k*9.2,k*3.1));s+=a*min(oc-k,1.)*vec4f(n.x,n.yzw*f);a*=ga;f*=2.03;}
 return s;}
var<private> OCM:f32=16.;// octave budget (perf cap per use-site)
fn lod(fp:f32,s:f32)->f32{return clamp(log2(.5/(fp*s))+1.,1.,OCM);}
// cellular craters: height (domain units) + gradient
fn crat(p:vec3f)->vec4f{let l=floor(p);let i=vec3i(l);let f=p-l;var r=vec4f(0.);
 for(var z=-1;z<=1;z++){for(var y=-1;y<=1;y++){for(var x=-1;x<=1;x++){
  let o=vec3i(x,y,z);let h=hu(i+o);
  if((h&7u)<5u){continue;}
  let c=vec3f(o)+vec3f(f32((h>>3u)&255u),f32((h>>11u)&255u),f32((h>>19u)&255u))*(.8/255.)+.1;
  let rd=.08+.38*pow(f32(h>>27u)*(1./31.),4.);
  let d=f-c;let l2=dot(d,d);
  if(l2<rd*rd*2.6){let dl=sqrt(l2);let q=dl/rd;let e=exp(-(q-1.)*(q-1.)*14.);
   var hh=.22*e;var dh=-6.16*e*(q-1.);
   if(q<1.){hh+=(q*q-1.)*.55;dh+=1.1*q;}
   r+=vec4f(hh*rd,dh*d/max(dl,1e-6));}
 }}}return r;}
fn crats(p:vec3f,n:f32)->vec4f{var s=vec4f(0.);var f=1.;for(var i=0;i<5;i++){let k=f32(i);if(k>=n){break;}let c=crat(p*f+vec3f(k*7.3));s+=min(n-k,1.)*vec4f(c.x/f,c.yzw);f*=2.4;}return s;}
// ================= SPHERICAL BODY UBER-SHADER =================
// Body layout (16 x vec4):
// 0 center(cam-rel m),R | 1 dist,alt,light,kind(0 solid,1 gas,2 star) | 2 orientation quat
// 3 c0,ocean | 4 c1,hAmp | 5 c2(ocean col),noiseScale | 6 c3(ice),capLat | 7 c4(accent),accentAmt
// 8 craterAmt,craterScale,mixK,seed | 9 bandAmt,bandFreq,bandTurb,spotAmt | 10 spotLat,spotLon,spotSize,cityLights
// 11 atmH,mieTau,mieG,cloudCover | 12 rayleighTau.rgb,_ | 13 ringIn,ringOut,ringOpacity,boxHalf
// 14 ringCol,specular | 15 animSpeed,corona|liveWeather,cloudH,cloudDays
struct VB{@builtin(position) p:vec4f,@location(0) @interpolate(flat) id:u32};
struct FO{@location(0) c:vec4f,@builtin(frag_depth) d:f32};
struct TR{h:f32,n:vec3f,f:f32,c:f32,m:f32};
@vertex fn vsB(@builtin(vertex_index) v:u32,@builtin(instance_index) i:u32)->VB{
 let b=BD[i].d;let h=max(b[13].w*b[0].w,4.*g.mi.w*b[1].x);
 return VB(g.vp*vec4f(b[0].xyz+cube(v)*h,1.),i);}
// ---- streamed real maps (Earth: Sentinel-2 cloudless + Terrarium elevation, Moon: LRO WAC); procedural fallback ----
fn tfind(k:u32)->i32{var h=(k*2654435761u)>>20u;for(var i=0;i<16;i++){let e=TH[h&4095u];if(e.x==k){return i32(e.y);}if(e.x==0xffffffffu){return -1;}h+=1u;}return -1;}
fn tuv(n:vec3f,eq:bool)->vec2f{let lo=atan2(-n.z,n.x);
 if(eq){return vec2f((lo+PI)/PI,(PI*.5-asin(clamp(n.y,-1.,1.)))/PI);}let s=clamp(n.y,-.99627,.99627);return vec2f((lo+PI)/(2.*PI),.5-log((1.+s)/(1.-s))/(4.*PI));}
fn tsel(kind:u32,uv:vec2f,zd:f32,zm:i32,eq:bool,yo:u32)->vec4f{var z=min(i32(max(zd,0.)),zm);
 loop{if(z<0){break;}let s=f32(1u<<u32(z));let t=uv*s;let w=select(s,s*2.,eq);
  let ix=u32(clamp(floor(t.x),0.,w-1.));let iy=u32(clamp(floor(t.y),0.,s-1.));
  let L=tfind((kind<<30u)|(u32(z)<<26u)|((iy+yo)<<13u)|ix);if(L>=0){return vec4f(f32(L),(t-floor(t))*256.,f32(z));}z-=1;}
 return vec4f(-1.);}
fn dec(c:vec4f)->f32{return c.r*65280.+c.g*255.+c.b*.99609375-32768.;}// Terrarium RGB -> metres
var<private> eT:vec3f=vec3f(-1.);var<private> eZ:i32=-1;var<private> eF:vec4f=vec4f(0.);// the last height tile: corner x, y wanted and the layer found for it; its zoom; and corner x, y, tiles across of the found one
fn elev(n:vec3f,fp:f32)->vec2f{let zd=log2(6.2832/(256.*fp));let z=min(i32(max(zd,0.)),12);let uv=tuv(n,false);let k=floor(uv*f32(1u<<u32(z)));
 if(z!=eZ||any(k!=eT.xy)){let r=tsel(1u,uv,zd,12,false,0u);let sf=f32(1u<<u32(max(r.w,0.)));eT=vec3f(k,r.x);eZ=z;eF=vec4f(floor(uv*sf),sf,0.);}
 if(eT.z<0.){return vec2f(0.);}let L=i32(eT.z);let q=(uv*eF.z-eF.xy)*256.-.5;let c0=clamp(vec2i(floor(q)),vec2i(0),vec2i(254));let c1=c0+1;let f=q-vec2f(c0);
 let a=dec(textureLoad(TA,c0,L,0));let bb=dec(textureLoad(TA,vec2i(c1.x,c0.y),L,0));let c=dec(textureLoad(TA,vec2i(c0.x,c1.y),L,0));let d=dec(textureLoad(TA,c1,L,0));
 return vec2f(mix(mix(a,bb,f.x),mix(c,d,f.x),f.y),1.);}
// Helsinki photo texel at zoom 18 (origin-relative), computed from the offset to the camera's ground point: exact in f32 even at 0.3 m/px
fn hrel(pr:vec3f)->vec2f{let xe=dot(pr,g.hE.xyz);let xn=dot(pr,g.hN.xyz);let xu=dot(pr,g.hU.xyz);let sA=g.hE.w;let cA=g.hN.w;
 let r1=(1.+xu)*cA-xn*sA;let Z=(1.+xu)*sA+xn*cA;let H=sqrt(r1*r1+xe*xe);let dl=atan2(xn-sA*xe*xe/(H+r1),H*cA+Z*sA);let dlo=atan2(xe,r1);
 let K=10680707.43;let sc=g.hT.z;let tn=g.hT.w;return g.hT.xy+vec2f(K*dlo,-K*sc*dl*(1.+dl*(.5*tn+dl*(1.+2.*tn*tn)/6.)));}
fn hsel(T18:vec2f,zd:f32)->vec4f{var z=min(i32(zd),i32(g.hA.w));
 loop{if(z<14){break;}let T=T18/f32(1u<<u32(18-z));if(T.x>=0.&&T.y>=0.){let ix=u32(T.x/256.);let iy=u32(T.y/256.);
  let k=(select(0u,1u,z>=16)<<30u)|(select(u32(z),u32(z-3),z>=16)<<26u)|(iy<<13u)|ix;let L=tfind(k);if(L>=0){return vec4f(f32(L),T-vec2f(f32(ix),f32(iy))*256.,f32(z));}}z-=1;}
 return vec4f(-1.);}
// real night lights (NASA Black Marble 2016, Web-Mercator z0..8): returns 0..1 brightness, -1 if no tile yet
fn nlight(n:vec3f,fp:f32)->f32{let uv=tuv(n,false);var z=min(i32(max(log2(6.2832/(256.*fp)),0.)),8);
 loop{if(z<0){break;}let s=f32(1u<<u32(z));let tt=uv*s;let ix=u32(clamp(floor(tt.x),0.,s-1.));let iy=u32(clamp(floor(tt.y),0.,s-1.));
  let L=tfind((3u<<30u)|(select(u32(8+z),15u,z==8)<<26u)|((iy+select(0u,4096u,z==8))<<13u)|ix);
  if(L>=0){let c=textureSampleLevel(TA,smp,clamp((tt-floor(tt)),vec2f(.002),vec2f(.998)),L,0.).rgb;return smoothstep(.05,.85,c.r*.75+c.g*.25);}z-=1;}
 return -1.;}
fn albedo(mm:f32,n:vec3f,fp:f32,pr:vec3f)->vec4f{let eq=mm>1.5;
 if(!eq&&g.hA.w>0.){let zd=log2(6.2832/(256.*fp));let lo=atan2(-n.z,n.x);let la=asin(clamp(n.y,-1.,1.));
  if(zd>=13.5&&lo>${(HOR.w*Math.PI/180).toFixed(6)}&&lo<${(HOR.e*Math.PI/180).toFixed(6)}&&la>${(HOR.s*Math.PI/180).toFixed(6)}&&la<${(HOR.n*Math.PI/180).toFixed(6)}){let h=hsel(hrel(pr),zd);
   if(h.x>=0.){let o=textureSampleLevel(TA,smp,clamp(h.yz/256.,vec2f(.002),vec2f(.998)),i32(h.x),0.);if(o.a>.99){return vec4f(pow(o.rgb,vec3f(2.2)),2.);}
    let r=tsel(0u,tuv(n,false),zd,13,false,0u);var c=o.rgb;if(r.x>=0.){c=mix(textureSampleLevel(TA,smp,clamp(r.yz/256.,vec2f(.003),vec2f(.997)),i32(r.x),0.).rgb,o.rgb,o.a);}return vec4f(pow(c,vec3f(2.2)),1.+o.a);}}}
 let me=mm>3.5;let r=tsel(select(0u,select(select(2u,3u,mm>2.5),2u,me),eq),tuv(n,eq),log2(select(6.2832*sqrt(max(1.-n.y*n.y,.01)),3.1416,eq)/(256.*fp))+.5,select(13,select(8,7,mm>2.5),eq),eq,select(0u,u32(2048.5+256.*(mm-4.)),me));
 if(r.x<0.){return vec4f(0.);}var c=pow(textureSampleLevel(TA,smp,clamp(r.yz/256.,vec2f(.003),vec2f(.997)),i32(r.x),0.).rgb,vec3f(2.2));
  if(mm>1.5&&mm<3.5){let ms=mm>2.5;let zc=select(8.,7.,ms);let zw=log2(3.1416/(256.*fp))+.5;if(zw>zc){let kd=select(2u,3u,ms);let uv=tuv(n,true);let f=tsel(kd,uv,zw,select(10,12,ms),true,0u);if(f.w>zc+.5){// sharper grey photo on top (Kaguya, CTX); its colour comes from the older map
    let s=textureSampleLevel(TA,smp,clamp(f.yz/256.,vec2f(.003),vec2f(.997)),i32(f.x),0.).r;let k=clamp(zw-zc,0.,1.);
    if(ms){let lw=tsel(kd,uv,5.,5,true,0u);var bc=c;if(lw.x>=0.){bc=mix(c,pow(textureSampleLevel(TA,smp,clamp(lw.yz/256.,vec2f(.003),vec2f(.997)),i32(lw.x),0.).rgb,vec3f(2.2)),.75);}c=mix(c,bc*clamp(1.+(s-.51)*2.3,.45,1.7),k);}
    else{c=mix(c,vec3f(pow(min(s*1.28,1.),2.2)),k);}}}}
  return vec4f(c,1.);}
// colour-shaded altimetry (LOLA / MOLA): hue runs blue (low) -> cyan -> green -> yellow -> red / white (high); hillshading only changes brightness
fn d16(c:vec4f)->f32{return (c.r*65280.+c.g*255.)/65535.;}// relief tiles: height pre-decoded on the CPU
fn relief(n:vec3f,fp:f32,ms:bool)->vec2f{let r=tsel(select(2u,3u,ms),tuv(n,true),log2(3.1416/(256.*fp)),5,true,4096u);if(r.x<0.){return vec2f(0.);}
 let L=i32(r.x);let q=r.yz-.5;let c0=clamp(vec2i(floor(q)),vec2i(0),vec2i(254));let c1=c0+1;let f=q-vec2f(c0);
 let a=d16(textureLoad(TA,c0,L,0));let bb=d16(textureLoad(TA,vec2i(c1.x,c0.y),L,0));let c=d16(textureLoad(TA,vec2i(c0.x,c1.y),L,0));let d=d16(textureLoad(TA,c1,L,0));
 return vec2f(mix(mix(a,bb,f.x),mix(c,d,f.x),f.y),1.);}
fn terrMap(b:array<vec4f,16>,n:vec3f,fp:f32)->TR{
 let s=b[5].w*90.;let da=b[4].w*.04;var dt=vec4f(0.);if(b[12].w>1.5){dt=fbm(n*s+vec3f(b[8].w),max(lod(fp,s)-1.,0.),.5);}
 if(b[12].w>3.5){if(tsel(2u,tuv(n,true),0.,0,true,u32(2048.5+256.*(b[12].w-4.))).x<0.){return TR(0.,vec3f(0.),0.,0.,0.);}return TR(dt.x*da*.4,dt.yzw*s*da*.4,.5,0.,1.);}// Mercury: MESSENGER photo (shading is in the photo), fine procedural grain only
 if(b[12].w>1.5){let ms=b[12].w>2.5;if(tsel(select(2u,3u,ms),tuv(n,true),0.,0,true,0u).x<0.){return TR(0.,vec3f(0.),0.,0.,0.);}
  let e=relief(n,fp,ms);if(e.y<.5){return TR(dt.x*da,dt.yzw*s*da,1.,0.,1.);}// Moon / Mars: photo + real altimetry relief (+ fine procedural detail)
  let lo=select(-9100.,-8200.,ms);let hi=select(10700.,21200.,ms);let K=select(8.6e-7,5.9e-7,ms);// metres -> R (Moon x1.5 relief, Mars x2 like Earth)
  let a=abs(n.y)<.9;let t1=normalize(cross(n,select(vec3f(1.,0.,0.),vec3f(0.,1.,0.),a)));let t2=cross(n,t1);let ep=max(fp,select(3.8e-4,1.9e-4,ms));// gradient over >= one relief texel: smooth shading
  let h0=(lo+e.x*(hi-lo))*K;let hx=(lo+relief(normalize(n+t1*ep),fp,ms).x*(hi-lo))*K;let hy=(lo+relief(normalize(n+t2*ep),fp,ms).x*(hi-lo))*K;
  return TR(h0+dt.x*da,(t1*(hx-h0)+t2*(hy-h0))/ep+dt.yzw*s*da,e.x,0.,1.);}
 let e=elev(n,fp);if(e.y<.5){return TR(0.,vec3f(0.),0.,0.,0.);}
 let a=abs(n.y)<.9;let t1=normalize(cross(n,select(vec3f(1.,0.,0.),vec3f(0.,1.,0.),a)));let t2=cross(n,t1);let ep=max(fp,7e-6);
 let n1=normalize(n+t1*ep);let n2=normalize(n+t2*ep);let ex=elev(n1,fp).x;let ey=elev(n2,fp).x;const EK=3.1e-7;// metres -> R (x2 relief)
 let gk=smoothstep(8e-6,1e-6,fp)*smoothstep(1.,30.,e.x)*smoothstep(.004,.02,length(vec2f(ex-e.x,ey-e.x))/ep*EK);var gg=vec3f(0.);if(gk>0.){gg=fbm(n*6e4,clamp(log2(.5/(fp*6e4))+1.,1.,6.),.55).yzw*.16*gk;}// finer than the height map: a little roughness in the light only
 return TR(max(e.x,0.)*EK,(t1*(max(ex,0.)-max(e.x,0.))+t2*(max(ey,0.)-max(e.x,0.)))/ep*EK+gg,e.x*.001,0.,1.);}
fn terr(b:array<vec4f,16>,n:vec3f,fp:f32)->TR{
 if(b[12].w>.5){let r=terrMap(b,n,fp);if(r.m>.5){return r;}}
 let s=b[5].w;let sd=vec3f(b[8].w);
 let f=fbm(n*s+sd,lod(fp,s),.5);var h=f.x;var gr=f.yzw*s;
 let ol=b[3].w;if(ol>-5.){if(h<ol){h=ol;gr=vec3f(0.);}h-=ol;}
 h*=b[4].w;gr*=b[4].w;var cr=0.;
 if(b[8].x>0.){let cs=b[8].y;let c=crats(n*cs+sd*1.3,clamp(log2(.5/(fp*cs))/1.26,0.,5.));h+=b[8].x*c.x/cs;gr+=b[8].x*c.yzw;cr=c.x;}
 return TR(h,gr,f.x,cr,0.);}
// ground height only, for marching rays and for the feet of buildings (no slopes, no grain: about a third of the cost of terr)
var<private> bK:i32=-1;// is the base photo of this world there? (asked once per pixel)
fn hgt(b:array<vec4f,16>,n:vec3f,fp:f32)->f32{if(abs(b[12].w-1.)<.1){let e=elev(n,fp);if(e.y>.5){return max(e.x,0.)*3.1e-7;}}
 if(b[12].w>1.5&&b[12].w<3.5){let ms=b[12].w>2.5;if(bK<0){bK=select(0,1,tsel(select(2u,3u,ms),tuv(n,true),0.,0,true,0u).x>=0.);}if(bK>0){let e=relief(n,fp,ms);if(e.y>.5){let s=b[5].w*90.;
  return (select(-9100.,-8200.,ms)+e.x*select(19800.,29400.,ms))*select(8.6e-7,5.9e-7,ms)+fbm(n*s+vec3f(b[8].w),max(lod(fp,s)-1.,0.),.5).x*b[4].w*.04;}}}
 return terr(b,n,fp).h;}
// long shadows of mountains and crater rims when the Sun is low
fn tshad(b:array<vec4f,16>,p:vec3f,L:vec3f,fp:f32,hm:f32)->f32{var t=max(fp*5.,2e-5);var s=1.;OCM=3.;for(var i=0;i<16;i++){let q=p+L*t;let r=length(q);if(r>1.+hm){break;}let h=r-1.-hgt(b,q/r,max(fp*2.,t*.03));s=min(s,h/(t*.022));if(s<-1.){break;}t+=max(h*.6,t*.22);}OCM=16.;return smoothstep(-1.,1.,s);}
fn wxS(n:vec3f)->vec3f{// live IR: (brightness, data weight, clear-sky brightness nearby)
 let t=textureSampleLevel(wxT,smp,vec2f(atan2(-n.z,n.x)/6.2832+.5,.5-asin(clamp(n.y,-1.,1.))/3.14159),0.);let v=t.r;
 return vec3f(v,smoothstep(.03,.08,v)*smoothstep(.94,.87,abs(n.y)),t.g);}// past 60-70 deg frozen ground and ice sheets look like cloud in infrared
fn lwk(b:array<vec4f,16>,n:vec3f)->f32{if(g.wA.w<=0.||abs(b[12].w-1.)>.1){return 0.;}return smoothstep(.987,.995,dot(n,g.wA.xyz))*g.wA.w;}// the weather you picked, over one region (an overcast deck reaches the horizon)
fn vph(n:vec3f,l:f32)->vec2f{return textureSampleLevel(vcT,smr,vec2f(atan2(-n.z,n.x)/6.2832+.5,.5-asin(clamp(n.y,-1.,1.))/3.14159),l).rg;}
fn storm(b:array<vec4f,16>,n:vec3f)->f32{var s=0.;if(b[15].y>0.){let w=wxS(n);s=smoothstep(.65,.78,w.x)*w.y*b[15].y*smoothstep(.8,.7,abs(n.y));}return mix(s,g.wB.w,lwk(b,n));}// deep convection: the coldest, highest cloud tops
fn cloud(b:array<vec4f,16>,n:vec3f,fp:f32)->f32{let k0=lwk(b,n);if(k0>=1.&&g.wB.x<=0.){return 0.;}// a sky you have cleared
 if(k0<=0.&&fp>.0022&&g.px.z>=1.&&abs(b[12].w-1.)<.1){let s=vph(n,clamp(log2(fp*651.9)-.4,0.,7.));if(s.y>.999){return s.x;}}// far away the photo alone is enough
 let td=b[15].w;let p=ry(n,td*.05);let w=fbm(p*3.+vec3f(td*.11,0.,td*.07),4.,.5);// clouds drift and change with game time (days), not wall time
 let f=fbm(p*7.+w.yzw*.04+vec3f(w.x*.6)+vec3f(0.,td*.23,0.),min(lod(fp,7.),mix(8.,11.,g.fx.z)),.56).x;let th=.3-b[11].w*.55;
 let a=smoothstep(th,th+.35,f)*smoothstep(th-.15,th+.6,f);var r=a;
 if(b[15].y>0.){let s=wxS(normalize(n+vn(n*350.).yzw*.0012));let cv=max(smoothstep(.03,.11,s.x-s.z),smoothstep(.46,.62,s.x));r=mix(a,clamp(cv*1.3-.12+(a-.5)*.45,0.,1.),s.y*b[15].y);}
  if(g.px.z>0.&&abs(b[12].w-1.)<.1){let nr=smoothstep(.0022,.0002,fp);let s=vph(normalize(n+(vn(n*700.).yzw*.00026+vn(n*1900.).yzw*.0001)*nr),clamp(log2(fp*651.9)-.4,0.,7.));let v=clamp(s.x+(f*.9+.05)*nr*(.15+2.4*s.x*(1.-s.x)),0.,1.);r=mix(r,v,s.y*g.px.z);}// cloud = colder than this spot's clear sky on the last days, or simply very cold; a little warp hides the 20 km pixels
 let k=lwk(b,n);if(k>0.){r=mix(r,clamp(g.wB.x*1.4-.2+(a-.5)*.5,0.,1.),k);}return r;}// real cloud cover from the satellites; the noise only adds the fine detail
fn rln(x:f32,c:f32,w:f32,f:f32)->f32{let s=max(w,f);let q=(x-c)/(s*.6);return w/s*exp(-q*q);}// a line or gap of width w, softened when thinner than a pixel
fn ringD(b:array<vec4f,16>,r:f32,fp:f32)->f32{
 if(abs(b[13].x-1.24)<.001){let q=r*60.27;let f=fp*60.27;if(q<74.6||q>136.9){return 0.;}// Saturn, in thousand km
  let n=vn(vec3f(q*1.7,.5,.5)).x*.5*clamp(1.-1.7*f,0.,1.)+vn(vec3f(q*7.,1.5,.5)).x*.4*clamp(1.-7.*f,0.,1.)+vn(vec3f(q*31.,2.5,.5)).x*.35*clamp(1.-31.*f,0.,1.);let e=max(f,.05);
  var d=mix(.12+.07*n+.06*smoothstep(84.,91.,q),mix(.7,.95,smoothstep(97.,104.5,q))+n*mix(.24,.08,smoothstep(100.,106.,q)),smoothstep(92.-e,92.+e,q));
  d=mix(d,.13+.08*n,smoothstep(117.6-e,117.6+e,q));d=mix(d,mix(.64,.52,smoothstep(122.,130.,q))+.07*n,smoothstep(122.1-e,122.1+e,q));
  return clamp(d*(1.-rln(q,133.59,.33,f))*(1.-rln(q,117.9,.35,f))*smoothstep(74.6,75.2,q)*smoothstep(136.8+e,136.8-e,q),0.,1.);}
 if(abs(b[13].x-1.63)<.001){let f=max(fp,.0004);return clamp(rln(r,2.001,.0025,f)+.5*(rln(r,1.637,.0004,f)+rln(r,1.652,.0004,f)+rln(r,1.666,.0004,f)+rln(r,1.75,.0005,f)+rln(r,1.786,.0005,f)+rln(r,1.845,.0004,f)+rln(r,1.863,.0004,f)+rln(r,1.89,.0004,f)),0.,1.);}// Uranus: nine narrow rings
 let w=b[13].y-b[13].x;let x=(r-b[13].x)/w;if(x<0.||x>1.){return 0.;}let px=fp/w;
 var d=.55+.2*sin(x*31.+1.)*clamp(1.-31.*px,0.,1.)+.15*sin(x*87.+2.)*clamp(1.-87.*px,0.,1.)+.1*sin(x*213.)*clamp(1.-213.*px,0.,1.)+.12*vn(vec3f(x*700.,.5,.5)).x*clamp(1.-700.*px,0.,1.);
 d*=smoothstep(0.,.04,x)*smoothstep(1.,.97,x)*mix(.22,1.,smoothstep(.12,.3,x));
 d*=mix(.04,1.,smoothstep(.012,.025,abs(x-.63)))*mix(.15,1.,smoothstep(.002,.006,abs(x-.9)));
 return clamp(d,0.,1.);}
// optical depth toward the sun (rayleigh, mie) + planet shadow factor
fn ozo(h:f32,H:f32)->f32{return max(1.-abs(h-.5*H)/(.3*H),0.);}// ozone layer: swallows green and orange light, so low suns turn pink and twilight stays blue
fn ozB(b:array<vec4f,16>)->vec3f{return select(vec3f(0.),vec3f(.0145,.0425,.002)/(.3*b[11].x),b[12].z>.25);}
fn msL(b:array<vec4f,16>,m:f32)->vec3f{let s=clamp(m*.893+.107,0.,1.);return (.036+.046*sqrt(b[12].xyz+b[11].y))*select(s,s*(.25+6.25*s),s<.12);}// light that has bounced more than once, by the Sun's height (fitted to Hillaire's table)
fn odL(p:vec3f,L:vec3f,top:f32,hr:f32,hm:f32)->vec4f{
 let t=isph(p,L,top).y;let ds=t*.25;var o=vec2f(0.);var z=0.;
 for(var i=0;i<4;i++){let q=p+L*(ds*(f32(i)+.5));let h=max(length(q)-1.,0.);o+=exp(-h/vec2f(hr,hm));z+=ozo(h,top-1.);}
 let bl=dot(p,L);let sh=select(1.,smoothstep(.985,1.01,length(p-L*bl)),bl<0.);
 return vec4f(o*ds,z*ds,sh);}
fn sunT(b:array<vec4f,16>,p:vec3f,L:vec3f)->vec3f{
 let H=b[11].x;if(H<=0.){let bl=dot(p,L);return vec3f(select(1.,smoothstep(.985,1.01,length(p-L*bl)),bl<0.));}
 let hr=H*.18;let hm=H*.07;let o=odL(p,L,1.+H,hr,hm);return exp(-(b[12].xyz/hr*o.x+b[11].y/hm*1.1*o.y+ozB(b)*o.z))*o.w;}
struct AT{c:vec3f,t:vec3f};
fn atmo(b:array<vec4f,16>,ro:vec3f,rd:vec3f,t0:f32,t1:f32,L:vec3f,dt:f32,E:vec3f)->AT{
 let H=b[11].x;let hr=H*.18;let hm=H*.07;let bR=b[12].xyz/hr;let bM=b[11].y/hm;
 let N=i32(max(mix(7.,12.,g.fx.z)*clamp(.4+.6*(t1-t0)/H,.4,1.),4.)+.5);let ds=(t1-t0)/f32(N);var od=vec2f(0.);var oz=0.;var sR=vec3f(0.);var sM=vec3f(0.);var sS=vec3f(0.);let bO=ozB(b);
 let ins=t0<1e-6;for(var i=0;i<N;i++){let x=(f32(i)+dt)/f32(N);let p=ro+rd*(t0+(t1-t0)*select(x,x*x,ins));let w=ds*select(1.,2.*x,ins);let r=length(p);let h=max(r-1.,0.);let d=exp(-h/vec2f(hr,hm))*w;let z=ozo(h,H)*w*.5;od+=d*.5;oz+=z;
  let l=odL(p,L,1.+H,hr,hm);let Tv=exp(-(bR*od.x+bM*1.1*od.y+bO*oz));let T=Tv*exp(-(bR*l.x+bM*1.1*l.y+bO*l.z))*l.w;od+=d*.5;oz+=z;sR+=T*d.x;sM+=T*d.y;sS+=Tv*(bR*d.x+bM*d.y)*msL(b,dot(p,L)/r);}
 let mu=dot(rd,L);let gg=b[11].z;let du=select(0.,smoothstep(H*.2,H,length(ro)-1.),abs(b[12].w-3.)<.5);let pR=mix(.0597*(1.+mu*mu),.0597/pow(1.25-mu,1.5),du);let pM=.0796*(1.-gg*gg)/pow(1.+gg*gg-2.*gg*mu,1.5);
 return AT((sR*bR*pR+sM*bM*pM+sS*(1.-.5*du))*E*3.5,exp(-(bR*od.x+bM*1.1*od.y+bO*oz)));}
fn jet(la:f32)->f32{let a=abs(la);return exp(-la*la*60.)+.5*cos((a-.41)*26.)*smoothstep(.15,.3,a)*smoothstep(1.25,.8,a);}// Jupiter's winds: fast eastward at the equator, then alternating jets
fn gasMap(n:vec3f,fp:f32)->vec3f{let la=asin(clamp(n.y,-1.,1.));let lo=atan2(-n.z,n.x);let T=g.mi.x*.04;let f0=fract(T);let f1=fract(T+.5);let w=abs(1.-2.*f0);let v=jet(la)*.012;
 let k=smoothstep(.004,.0006,fp);var wp=vec2f(0.);var gr=0.;if(k>0.){let q=fbm(n*vec3f(38.,120.,38.)+vec3f(g.mi.x*.01,0.,0.),clamp(log2(.5/(fp*120.))+1.,1.,8.),.55);wp=vec2f(q.y,q.w)*.00002*k;gr=q.x*k;}// closer than the photo's own pixels: fine cloud detail
 let l=clamp(log2(fp*651.9)-.35,0.,8.);let a=textureSampleLevel(gaT,smr,vec2f((lo+v*(f0-.5)+wp.x)/6.2832+.5,.5-(la+wp.y)/3.14159),l).rgb;let c=textureSampleLevel(gaT,smr,vec2f((lo+v*(f1-.5)+wp.x)/6.2832+.5,.5-(la+wp.y)/3.14159),l).rgb;
 let m=pow(mix(a,c,w),vec3f(2.2));return mix(vec3f(dot(m,vec3f(.3,.55,.15))),m,1.42)*vec3f(1.1,1.,.88)*.41*(1.+gr*.35);}
fn gasCol(b:array<vec4f,16>,n:vec3f,fp:f32)->vec3f{
 if(b[12].w>19.5&&g.px.y>0.){let m=gasMap(n,fp);if(g.px.y>=1.){return m;}return mix(gasNoise(b,n,fp),m,g.px.y);}return gasNoise(b,n,fp);}
fn gasNoise(b:array<vec4f,16>,n:vec3f,fp:f32)->vec3f{
 let lat=n.y;let t=g.mi.x*b[15].x;let p=ry(n,t*(1.+.25*sin(lat*11.)));
 let w=fbm(p*vec3f(3.,9.,3.)+vec3f(0.,0.,t*.3),lod(fp,9.),.55);
 let bf=b[9].y;let bd=sin(lat*bf+b[9].z*w.x);let bd2=sin(lat*bf*2.7+1.3+b[9].z*1.6*w.x);
 var c=mix(b[3].xyz,b[4].xyz,(bd*.5+.5)*b[9].x);c=mix(c,b[6].xyz,smoothstep(.3,1.,bd2)*.55*b[9].x);
 c*=.93+.14*fbm(p*vec3f(12.,40.,12.),lod(fp,40.),.5).x*b[9].x;
 if(b[9].w>0.){let la=radians(b[10].x);let lo=radians(b[10].y)+t*(1.+.25*sin(la*11.));
  let dl=atan2(sin(atan2(n.z,n.x)-lo),cos(atan2(n.z,n.x)-lo))*cos(la);let e=length(vec2f(dl/(b[10].z*1.8),(asin(clamp(lat,-1.,1.))-la)/b[10].z));
  let sw=fbm(vec3f(dl,lat,0.)*30.+vec3f(e*e*4.-t*2.,0.,0.),5.,.5).x;
  c=mix(c,b[7].xyz*(.85+.3*sin(e*12.+sw*3.)),smoothstep(1.,.55,e)*b[9].w);
  c=mix(c,b[6].xyz,smoothstep(.25,0.,abs(e-1.05))*.4*b[9].w);}
 return c*mix(1.,.72,smoothstep(.7,.97,abs(lat)));}
fn star(b:array<vec4f,16>,ro:vec3f,rd:vec3f,rdw:vec3f,dn:f32,an:f32,pa:f32)->FO{
 let bb=dot(ro,rd);let c0=an*(dn+1.);let ds=bb*bb-c0;let t=g.mi.x;let sc=b[3].xyz*b[3].w;
 var col=vec3f(0.);var a=0.;var tS=-1.;
 if(ds>=0.&&bb<0.){tS=c0/(-bb+sqrt(ds));let n=normalize(ro+rd*tS);let mu=max(dot(n,-rd),0.);let np=ry(n,t*.004);
  let gr=vn(np*95.+vec3f(t*.25)).x*.5+fbm(np*16.+vec3f(t*.03),lod(tS*pa,16.),.55).x;
  let sp=smoothstep(.42,.55,fbm(np*3.+vec3f(5.),4.,.5).x);
  col=sc*.06*(.3+.7*sqrt(mu))*mix(vec3f(1.,.55,.3),vec3f(1.),pow(mu,.35))*(1.+.22*gr)*(1.-.8*sp);
  a=clamp(.5-(length(ro+rd*max(-bb,0.))-1.)/(max(-bb,1e-6)*pa),0.,1.);}
 let tb=isph(ro,rd,5.);let t0=max(tb.x,0.);let t1=select(tb.y,tS,tS>0.);var cr=0.;
 if(t1>t0){let st=(t1-t0)/16.;for(var i=0;i<16;i++){let p=ro+rd*(t0+st*(f32(i)+.5));let r=length(p);let dn2=p/r;
  let s=vn(dn2*vec3f(9.,9.,9.)+vec3f(t*.01)).x*.6+vn(dn2*23.+vec3f(-t*.02)).x*.4;
  cr+=(exp(-(r-1.)*3.)*(.25+pow(max(s*.5+.6,0.),4.)*1.4)+.04/(r*r*r))*st;}}
 let e=col*a+sc*.012*cr*b[15].y;
 let tD=select(t0,tS,tS>0.);if(a<.001&&cr<1e-4){discard;}
 return FO(vec4f(e,a),zdep(max(tD,1e-6)*b[0].w,rdw));}
// aurora: emission in a shell 100-250 km up (real heights, scaled with the planet); oval from NOAA, arcs + vertical rays from noise
fn aur(ro:vec3f,rd:vec3f,tmax:f32,L:vec3f,dt:f32)->vec3f{
 let o=isph(ro,rd,1.042);if(o.y<0.||o.x>o.y){return vec3f(0.);}
 var ta=max(o.x,0.);var tb=min(o.y,tmax);let ir=isph(ro,rd,1.0157);
 if(ir.x<ir.y){if(dot(ro,ro)<1.0157*1.0157){ta=max(ta,ir.y);}else if(ir.x>0.){tb=min(tb,ir.x);}}
 if(tb<=ta){return vec3f(0.);}
 let pm=normalize(ro+rd*(ta+tb)*.5);if(max(abs(pm.y),max(abs(normalize(ro+rd*ta).y),abs(normalize(ro+rd*tb).y)))<.6){return vec3f(0.);}
 let N=16;let ds=(tb-ta)/f32(N);var c=vec3f(0.);let tm=g.mi.x*.15;
 for(var i=0;i<N;i++){let p=ro+rd*(ta+ds*(f32(i)+dt));let l=length(p);let n=p/l;let hk=(l-1.)*6371.;
  let lo=atan2(-n.z,n.x);let la=asin(clamp(n.y,-1.,1.));
  let v=textureSampleLevel(auT,smp,vec2f(fract(lo/6.2832),(la/3.14159+.5)*.99448+.00276),0.).r;if(v<.004){continue;}
  let arc=smoothstep(.4,.75,vn(vec3f(lo*3.+tm*.3,la*90.+vn(vec3f(lo*2.5,la*8.,tm*.15)).x*4.,tm*.2)).x);
  let ray=.55+.45*vn(vec3f(lo*700.,la*700.,tm*2.)).x;
  let a=clamp(v*4.,0.,1.)*(.45+arc*1.3)*ray;
  let gr=exp(-pow((hk-118.)/22.,2.))+.35*exp(-(hk-118.)/45.)*step(118.,hk);let rr=exp(-pow((hk-215.)/38.,2.));
  let day=smoothstep(-.12,.06,dot(n,L));
  c+=(vec3f(.12,1.,.32)*gr+vec3f(.9,.12,.3)*rr*.45)*a*(1.-day*.92);}
 return c*ds*240.;}
override HILL:bool=false;// true in the copy of this shader that is used among hills with photo blocks
@fragment fn fsB(v:VB)->FO{
 let b=BD[v.id].d;let R=b[0].w;let q=qc(b[2]);let rdw=ray(v.p.xy);let rd=qr(q,rdw);
 let ro=qr(q,-b[0].xyz/R);let dn=b[1].x/R;let an=b[1].y/R;let pa=g.mi.w;
 if(b[1].w>1.5){return star(b,ro,rd,rdw,dn,an,pa);}
 let L=normalize(qr(q,g.sun.xyz-b[0].xyz));let E=g.sc.rgb*b[1].z*2.;let V=-rd;
 let dt=mix(.5,fract(52.98*fract(dot(v.p.xy,vec2f(.0671,.00584)))),smoothstep(.35,.03,an)*.3+.06);
 let bb=dot(ro,rd);let tc=max(-bb,0.);let bm=length(ro+rd*tc);let fpc=max(tc,1e-7)*pa;
 let gas=b[1].w>.5;
 // distant body: sub-pixel disc
 if(1./(dn*pa)<1.2){let px=bm/(dn*pa);let k=exp(-px*px*2.);if(k<.01){discard;}
  let al=mix(b[3].xyz,b[4].xyz,.4)*E*(.35+.65*max(dot(L,normalize(ro)),0.));let cv=clamp(1.6/(dn*pa),.15,1.)*k;
  return FO(vec4f(al*cv,cv),zdep(b[1].x,rdw));}
 var tS=-1.;var gE=0.;var cov=1.;let c0=an*(dn+1.);let ds=bb*bb-c0;
 if(ds>=0.&&bb<0.){tS=c0/(-bb+sqrt(ds));}
 cov=clamp(.5-(bm-1.)/fpc,0.,1.);if(tS<0.&&cov>0.){tS=tc;}
 // terrain heightfield raymarch (real silhouettes close-up)
 let hil=HILL&&SHB.p.z>.2&&SHB.p.z<.5&&v.id==u32(SHB.p.w);let sink=select(0.,3.1e-5,hil);let gap=select(0.,SHB.p.y,hil);var und=false;// photo blocks on hills: our ground stands a little lower and is only worked out beyond the distance up to which the blocks cover everything
 let hm=select(max(b[4].w+b[8].x*.3/max(b[8].y,1.),select(0.,select(.013,.0135,b[12].w>2.5),b[12].w>1.5&&b[12].w<3.5)),0.,gas||(SHB.p.z>.5&&v.id==u32(SHB.p.w)));// map relief bound (Moon / Mars altimetry); none while the photorealistic city covers the ground (our terrain is only its backdrop then)
 if(hm>0.){let ct=(an-hm)*(dn+1.+hm);let d2=bb*bb-ct;
  if(d2>0.){let sq=sqrt(d2);let te=select(ct/(-bb+sq),0.,ct<0.);let tx=-bb+sq;
   if(tx>0.&&hm/(max(te,1e-7)*pa)>.6&&gap<tx){var t=max(te,gap);var hit=true;let fm=max(te*pa,hm*.02);
    OCM=mix(5.,7.,g.fx.z);var cv=false;var dl=1.;let mapd=b[12].w>.5&&b[12].w<3.5;let lo=select(fm*4.,select(4e-5,9e-6,b[12].w<1.5),mapd);var tp=t;if(HILL&&gap>te){let p=ro+rd*t;let r=length(p);if(r-1.-hgt(b,p/r,clamp(t*pa*1.5,lo,fm*4.))+sink<0.){cv=true;und=true;var a0=te;var a1=t;for(var j=0;j<6;j++){let m=(a0+a1)*.5;let q=ro+rd*m;let s=length(q);if(s-1.-hgt(b,q/s,clamp(m*pa*1.5,lo,fm*4.))+sink<0.){a1=m;}else{a0=m;}}t=a0;}}/* under the photo: a rough spot is enough, it only shows through hairline cracks */let ns=select(select(select(56,42,gap>0.),select(96,72,gap>0.),g.fx.z>.5),0,und);for(var i=0;i<ns;i++){let p=ro+rd*t;let r=length(p);let fg=select(lo,clamp(t*pa*1.5,lo,fm*4.),mapd);let d=r-1.-hgt(b,p/r,fg)+sink;dl=d;
      if(d<t*pa*.35){cv=true;if(d<0.&&mapd){var a0=tp;var a1=t;for(var j=0;j<6;j++){let m=(a0+a1)*.5;let q=ro+rd*m;let s=length(q);if(s-1.-hgt(b,q/s,fg)+sink<0.){a1=m;}else{a0=m;}}t=a0;gE=a1-a0;}else if(d>0.){gE=min(d/max(-dot(rd,p)/r,.2),t*pa);}break;}// went under a ridge: halve back to just above its surface (a point below would lie in its own shadow); gE = the last bit to the exact ground, for the air
      tp=t;let fi=f32(i)/f32(ns);t+=max(d*mix(.55,.95,fi),t*pa*(.5+4.*fi+250.*pow(max(fi-.6,0.),2.)));if(t>tx){hit=false;break;}}
    if(hit&&!cv&&dl>t*pa*select(3.,.6,hil)&&bm>1.){hit=false;}// ran out of steps still clear of the ground: that is sky skimming the horizon, not ground (no false band above the horizon)
    tS=select(-1.,t,hit);if(hit){cov=1.;}OCM=16.;}}}
 var acc=vec4f(0.);var tD=1e30;let ringOn=b[13].y>0.;let fpS=max(tS,1e-7)*pa;
 // ---- surface ----
 if(tS>0.){let p=ro+rd*tS;let n=normalize(p);var N=n;var col:vec3f;var spec=0.;var em=vec3f(0.);var rough=.3;
  if(gas){col=gasCol(b,n,fpS);}else{
   var T=terr(b,n,fpS);let mm=b[12].w;if(mm>1.5&&mm<2.5&&fpS<4e-5){let cs=1.16e4;let c=crats(n*cs,clamp(log2(.5/(fpS*cs))/1.26,0.,5.));T.n+=c.yzw*.34*smoothstep(4e-5,1e-5,fpS);}N=normalize(n-(T.n-dot(T.n,n)*n));
   let ol=select(b[3].w,0.,T.m>.5&&mm<1.5);let hr=T.h/max(b[4].w,1e-6);
   var wat=ol>-5.&&T.f<ol;var A=vec4f(0.);if(mm>.5){A=albedo(mm,n,fpS,g.hA.xyz+rd*tS);}var m=0.;if(A.w<.5){m=fbm(n*b[5].w*1.1+vec3f(5.1),5.,.5).x;}let nite=dot(n,L)<.08;
   if(A.w>.5){if(T.m<.5){wat=A.b>A.r*1.2&&A.b>A.g*.85&&dot(A.rgb,vec3f(.3,.6,.1))<.07;N=n;}else if(mm<1.5){let land=A.g>A.b*1.2||A.r>A.b*1.15;let lake=A.b>A.g*.9&&A.b>A.r*1.15&&dot(A.rgb,vec3f(.3,.6,.1))<.03&&dot(T.n,T.n)<5e-2;wat=T.f<-.012||(T.f<=.0005&&!land)||lake;}let gs=b[5].w*3000.;let go=clamp(lod(fpS,gs),0.,7.);col=select(mix(vec3f(dot(A.rgb,vec3f(.3,.55,.15))),A.rgb,mix(1.12,.72,smoothstep(2e-5,8e-4,fpS)))*mix(.85,.8,smoothstep(2e-5,8e-4,fpS)),A.rgb*select(select(vec3f(2.5),mix(vec3f(.86,1.,.73),vec3f(1.04,.94,.6),smoothstep(5e-5,8e-4,fpS)),mm>2.5),vec3f(1.1),mm>4.5),mm>1.5)*(1.+.45*fbm(n*gs,go,.55).x*min(go*.5,1.)*select(1.,.1,A.w>1.9));// ground grain where the photo runs out of pixels
   if(wat&&mm<1.5){spec=b[14].w;}else{wat=false;}
   if(mm<1.5&&!wat){col*=mix(vec3f(1.),vec3f(.92,1.04,.9),smoothstep(5e-5,6e-4,fpS));}
   if(mm>2.5&&mm<3.5){let sl=length(T.n);let k=smoothstep(.3,1.1,sl)*smoothstep(5e-4,1e-4,fpS);if(k>.001){let g0=max(dot(col,vec3f(.3,.55,.15)),.01);let st=vn(vec3f(T.h*1.3e4,1.5,.5)).x*.5+vn(vec3f(T.h*4.1e4,2.5,.5)).x*.4*clamp(1.6-fpS*4.1e4,0.,1.);let ro2=fbm(p*2.6e4,clamp(log2(.5/(fpS*2.6e4))+1.,1.,5.),.55).x;col=mix(col,vec3f(1.32,.93,.66)*g0,k*.35)*mix(1.,clamp(.115/g0,.35,1.5),k*.85)*(1.+(st*.3+ro2*.45)*k);}}
   if(mm<1.5&&!wat&&T.m>.5){col=mix(col,pow(max(col,vec3f(0.)),vec3f(.86))*.92,smoothstep(8e-5,1e-5,fpS));let sl=length(T.n);if(sl>.45&&fpS<6e-5){let k=smoothstep(.45,1.5,sl)*smoothstep(6e-5,2e-5,fpS);let f=fbm(p*8e4,clamp(log2(.5/(fpS*8e4))+1.,1.,5.),.55).x;let g0=dot(col,vec3f(.3,.55,.15));col=mix(col,g0*vec3f(1.04,1.,.95),k*.45)*(1.+f*1.1*k);}}}
   else if(wat){col=b[5].xyz*mix(1.,.45,smoothstep(0.,.25,ol-T.f));spec=b[14].w;}
   else{col=mix(b[3].xyz,b[4].xyz,smoothstep(-.12,.12,m*b[8].z+hr*.22-.1))*(1.+T.c*1.5);
    if(ol>-5.){col=mix(col,b[6].xyz,smoothstep(.55,.75,hr)*.8);col=mix(b[4].xyz*1.1,col,smoothstep(0.,.03,T.f-ol));}}
   if(wat){let tt=g.mi.x;var wv=vn(n*6000.+vec3f(tt*.5)).yzw*.004;wv+=vn(n*1.5e5+vec3f(tt*1.3,tt*.7,0.)).yzw*.003*(1.-smoothstep(1e-6,4e-5,fpS));wv+=vn(n*6e5+vec3f(0.,tt*2.1,tt*1.6)).yzw*.002*(1.-smoothstep(3e-7,1e-5,fpS));N=normalize(n+wv-dot(wv,n)*n);rough=clamp(.07+fpS*3e3,.07,.5);}
   let cl=b[6].w;if(cl<1.5&&A.w<.5){let k=smoothstep(cl,cl+.03,abs(n.y)+m*.06);col=mix(col,b[6].xyz,k);spec*=1.-k;}
   let aa=b[7].w;
   if(aa>0.&&A.w<.5){let r1=1.-abs(vn(n*b[5].w*5.+vec3f(3.3)).x);let r2=1.-abs(vn(n*b[5].w*17.+vec3f(1.1)).x);col=mix(col,b[7].xyz,clamp(aa*(pow(r1,40.)+.6*pow(r2,70.)+.25*smoothstep(.3,.7,m)),0.,1.));}
   if(aa<0.&&A.w<.5){let f=fbm(n*b[5].w*3.+vec3f(9.),5.,.55).x;col=mix(col,b[7].xyz,smoothstep(.18,.38,f)*min(-aa,1.));em+=vec3f(1.,.32,.05)*smoothstep(.46,.56,f)*3.*-aa;}
   if(nite&&b[10].w>0.&&!wat&&mm>.5&&mm<1.5){let nl=nlight(n,fpS);if(nl>=0.){let nt=smoothstep(.08,-.18,dot(n,L));let zd=log2(6.2832/(256.*fpS));let k=smoothstep(7.5,11.,zd);let lu=dot(A.rgb,vec3f(.3,.55,.15));let sat=max(A.r,max(A.g,A.b))-min(A.r,min(A.g,A.b));let urb=smoothstep(.03,.12,lu)*smoothstep(.1,.03,sat);let LS=select(2.4e5,1.2e6,zd>15.);let pc=n*LS;let ci=floor(pc);let fr=pc-ci;let hh=hu(vec3i(ci));let lp=vec3f(f32(hh&255u),f32((hh>>8u)&255u),f32((hh>>16u)&255u))*(1./255.);let px=fpS*LS;let pt=smoothstep(.2+px*.5,0.,length(fr-lp))*step(.5,f32(hh>>24u)*(1./255.));let sp=mix(pt*2.5,.15,smoothstep(.25,.9,px));em+=vec3f(1.,.66,.33)*pow(nl,1.3)*mix(1.,(.05+2.6*urb)*(.06+1.5*sp),k*select(0.,1.,A.w>.5))*b[10].w*.17*mix(2.5,1.,smoothstep(4.,8.,zd))*nt;}}
   if(nite&&b[10].w>0.&&!wat&&!(mm>.5&&mm<1.5&&nlight(n,fpS)>=0.)){let ci=fbm(n*70.,6.,.6).x;em+=vec3f(1.,.62,.28)*smoothstep(.3,.6,ci)*smoothstep(-.05,.3,select(m,.3,A.w>.5))*b[10].w*.06*smoothstep(.08,-.18,dot(n,L))*select(smoothstep(.03,.1,T.f-ol),1.,A.w>.5);}}
  var sT=sunT(b,p+rd*gE,L)*ecl(b[0].xyz+qr(b[2],p*R));if(SHB.p.x>.5&&v.id==u32(SHB.p.w)){sT*=shad(b[0].xyz+qr(b[2],p*R+n*SHB.p.y*1.5));}
  if(g.fx.z>.5&&b[12].w>.5&&b[12].w<3.5&&fpS<4e-4&&!gas&&hm>0.){let se=dot(n,L);if(se>-.02&&se<.6){sT*=mix(tshad(b,p,L,fpS,select(hm,.0029,b[12].w<1.5)),1.,smoothstep(.45,.6,se)*.8+.2*smoothstep(2e-4,4e-4,fpS));}}
  if(ringOn&&abs(L.y)>1e-4){let tr=-p.y/L.y;if(tr>0.){let rq=p+L*tr;sT*=1.-ringD(b,length(rq.xz),.01)*b[13].z*.9;}}
  if(b[11].w>0.&&dot(n,L)>-.12){let ch=b[15].z;sT*=1.-.7*cloud(b,normalize(p+L*(ch/max(dot(n,L),.15))),.01);}
  let nv0=dot(N,V);if(hm>0.&&spec<=0.&&nv0<.08){N=normalize(N+V*(.08-nv0));}
  let ndl=dot(N,L);let gdl=dot(n,L);
  let day=smoothstep(-.12,.25,gdl);let thin=dot(b[12].xyz,vec3f(1.))<1e-4;// airless: Moon, Mercury...
  let skyC=select(normalize(b[12].xyz+vec3f(1e-4))*.75+vec3f(.25),vec3f(.62,.6,.57),thin);
  let hemi=mix(vec3f(.04,.05,.07),skyC,.5+.5*dot(N,n))*select(.09,.05,thin);// hemisphere fill: sky from above, dim bounce from below (keeps shadows readable)
  let Lr=normalize(n*.55-(L-n*gdl));let rim=max(dot(N,Lr),0.)*select(.05,.025,thin);// soft cool fill from the side away from the Sun
  var c=col*E*max(ndl,0.)*smoothstep(-.03,.08,gdl)*sT+col*E*(.0025+b[12].xyz*.3*smoothstep(-.2,.3,gdl))+col*E*(hemi+vec3f(.55,.7,1.)*rim)*day;
  if(spec>0.){let Hh=normalize(L+V);let nh=max(dot(N,Hh),0.);let a2=rough*rough*rough*rough;let dd=nh*nh*(a2-1.)+1.;
   let F=.02+.98*pow(1.-max(dot(V,Hh),0.),5.);c+=E*sT*spec*a2/(PI*dd*dd)*F*.25*max(ndl,0.)/max(dot(N,V),.15);
   let Rr=reflect(rd,N);let el=clamp(dot(Rr,n),0.,1.);let skyR=E*mix(vec3f(.30,.34,.38),vec3f(.03,.06,.12),sqrt(el))*day*mix(vec3f(1.),(sT+vec3f(.02,.012,.012))/(max(sT.r,max(sT.g,sT.b))+.02),.8*(1.-smoothstep(0.,.35,gdl)))+E*.0012;let Fw=.02+.98*pow(1.-max(dot(normalize(n+N),V),0.),5.);c=mix(c,skyR,clamp(Fw,0.,1.)*.85)+E*vec3f(.003,.011,.016)*day*sT*(1.-Fw);}// water mirrors the sky, more at grazing angles
  acc=vec4f(c+em,1.)*cov;tD=tS;}
 // ---- clouds ----
 if(b[11].w>0.){let ch=b[15].z;let cc=(an-ch)*(dn+1.+ch);let dd=bb*bb-cc;
  if(dd>0.){let sq=sqrt(dd);let t=select(select(cc/(-bb+sq),1e30,bb>0.),-bb+sq,cc<0.);
   if(t<1e29&&t>0.&&(tS<0.||t<tS)){let pc=ro+rd*t;let nc=normalize(pc);let st=storm(b,nc);let pv=select(0.,g.px.z*vph(nc,2.).y,g.px.z>0.);var a=max(cloud(b,nc,t*pa)*mix(.9,.97,pv),st*.97*(1.-pv));
    var rel=1.;if(pv>0.&&an>ch){let nl0=dot(nc,L);let tl=L-nc*nl0;let ln=length(tl);if(ln>.05){let e=.0022+.004*(1.-max(nl0,0.));let lv=clamp(log2(t*pa*651.9)-.4,.6,7.);let h0=vph(nc,lv).x;let h1=vph(normalize(nc+tl/ln*e),lv).x;rel=mix(1.,clamp(1.+(h0-h1)*1.3*ln,.45,1.35),pv);}}// tops facing the Sun are brighter, the far side falls into shade
     let dk=max(st,lwk(b,nc)*g.wB.y*.7);let thk=select(mix(1.,1.15+st*.2,a),mix(1.,.5-dk*.3,a*a),an<ch);// thick clouds: bright tops from above, grey bellies from below; storms darker still
    a=1.-pow(1.-a,1./max(abs(dot(nc,rd)),.4));let nl=dot(nc,L);
    var lt=vec3f(0.);if(st>.05&&g.wD.w<.99){let cp=nc*90.;let ci=floor(cp);let h=hu(vec3i(ci)+vec3i(0,0,i32(floor(g.mi.x*9.))*7919));let lp=vec3f(f32(h&255u),f32((h>>8u)&255u),f32((h>>16u)&255u))*(1./255.);
     let ld=length(cp-ci-.5-(lp-.5)*.12)*2.;lt=vec3f(.75,.8,1.)*(exp(-ld*ld*9.)*1.6+(1.-smoothstep(.4,1.,ld))*.25)*step(f32(h>>24u)*(1./255.),.02*st*(1.-g.wD.w));}// lightning: storm cells flicker, seen best on the night side
    lt+=vec3f(.7,.75,1.)*g.wD.x*lwk(b,nc)*select(0.,.6,an<ch);// a flash lights the cloud deck from below
    let cc2=mix(vec3f(1.),vec3f(.86,.93,1.04),pv)*E*(max(nl,0.)*.9*rel*thk+.1*smoothstep(-.2,.2,nl))*sunT(b,pc,L)*ecl(b[0].xyz+qr(b[2],pc*R))+E*(vec3f(.05,.062,.08)*smoothstep(-.15,.3,nl)+.004)+lt;
    acc=vec4f(cc2*a,a)+(1.-a)*acc;tD=min(tD,t);}}}
 // ---- rings ----
 var rC=vec4f(0.);var tR=-1.;
 if(ringOn&&abs(rd.y)>1e-6){tR=-ro.y/rd.y;
  if(tR>0.&&(tS<0.||tR<tS)){let pr=ro+rd*tR;let x=length(pr.xz);let d=ringD(b,x,tR*pa/max(abs(rd.y),.05))*b[13].z;
   if(d>.001){let bl=dot(pr,L);let sh=select(1.,smoothstep(.97,1.01,length(pr-L*bl)),bl<0.);
    let lit=L.y*ro.y>0.;let il=select((1.-d)*.6+.08,1.,lit)*(.25+.75*sqrt(abs(L.y)));
    let rc=b[14].xyz*(.92+.16*vn(vec3f(x*37.,.5,.5)).x);rC=vec4f(rc*E*il*sh*(.8+.5*pow(max(dot(rd,L),0.),6.))*d,d);}}}
 // ---- atmosphere + composition ----
 let H=b[11].x;var tA=vec2f(1e30,-1e30);if(H>0.){tA=isph(ro,rd,1.+H);}
 let atm=tA.y>0.&&tA.x<tA.y;let t0=max(tA.x,0.);let t1=select(tA.y,min(tA.y,tS+gE),tS>0.);
 if(rC.a>0.&&atm&&tR>(t0+t1)*.5){acc=rC+(1.-rC.a)*acc;rC=vec4f(0.);tD=min(tD,tR);}
 if(atm&&t1>t0){let A0=atmo(b,ro,rd,t0,t1,L,dt,E);let A=AT(A0.c*ecl(b[0].xyz+qr(b[2],(ro+rd*(t0+t1)*.5)*R)),A0.t);let veil=clamp(dot(A.c,vec3f(.3,.5,.2))*22.,0.,1.);acc=vec4f(A.c+A.t*acc.rgb,1.-(1.-acc.a)*dot(A.t,vec3f(.3333))*(1.-veil));if(t0>1e-6){tD=min(tD,t0);}}// daylit sky drowns out the stars; inside the air the depth stays at the ground, so buildings in front are not hidden
 if(b[10].w>0.&&!(an<.0157&&dot(normalize(ro),L)>.2)){acc=vec4f(acc.rgb+aur(ro,rd,select(1e9,tS,tS>0.),L,dt)*AUK,acc.a);}
 if(rC.a>0.){acc=rC+(1.-rC.a)*acc;tD=min(tD,tR);}
 if(acc.a<.002&&max(acc.r,max(acc.g,acc.b))<.0004){discard;}
 let push=select(0.,SHB.p.z,v.id==u32(SHB.p.w)&&tS>0.&&tD>=tS);let back=select(0.,min(tS*.12,3e-4),push>.2&&push<.5);return FO(acc,select(zdep(max(tD+back+select(0.,gE,tD==tS),1e-9)*R,rdw),zdep(max(isph(ro,rd,1.).y*1.01,.03)*R,rdw),push>.5));}// in hills the photo wins wherever our ground lies only a little in front of it// far away our ground gives way to the sky: Google's city fades into the horizon haze, the Moon is not cut// with the photorealistic city on, our ground is the backdrop: behind every photo block (they reach .016 radii), but in front of everything on the other side of Earth
// exact ground height under the ship for collision (same terrain function as the raymarch)
@compute @workgroup_size(1) fn csProbe(){let b=BD[u32(PRB.i.w)].d;OCM=7.;let r=terr(b,normalize(PRB.i.xyz),select(max(b[4].w,1e-4)*.08,1e-5,b[12].w>.5));PRB.o=vec4f(r.h,r.f,r.m,1.);}
// ================= 3D CITY (real buildings, rasterised; base sits on the same terrain the ground raymarch draws) =================
struct CV{@builtin(position) p:vec4f,@location(0) n:vec3f,@location(1) u:vec3f,@location(2) q:vec4f,@location(3) @interpolate(flat) c:vec4f,@location(4) @interpolate(flat) L:vec3f,@location(5) @interpolate(flat) E:vec3f,@location(6) w:vec3f,@location(7) @interpolate(flat) sl:u32};
fn cityW(o:vec3f,hr:f32,bo:vec3f,i:u32)->vec3f{let A=TLB[i*2u];let C=TLB[i*2u+1u];let b=BD[u32(C.w)].d;let R=b[0].w;let n=normalize(A.xyz+o);
 let hm=max(b[4].w+b[8].x*.3/max(b[8].y,1.),select(0.,select(.013,.0135,b[12].w>2.5),b[12].w>1.5&&b[12].w<3.5));
 OCM=mix(5.,7.,g.fx.z);let h=hgt(b,normalize(A.xyz+o+bo),select(hm*.08,9e-6,b[12].w<1.5))*R;return C.xyz+qr(b[2],o+n*(h+hr));}
@vertex fn vsCH(@location(0) o:vec3f,@location(1) hr:f32,@location(4) bo:vec4f,@builtin(instance_index) i:u32)->@builtin(position) vec4f{return HMB.m*vec4f(cityW(o,hr,bo.xyz,i),1.);}
@vertex fn vsCS(@location(0) o:vec3f,@location(1) hr:f32,@location(4) bo:vec4f,@builtin(instance_index) i:u32)->@builtin(position) vec4f{return SHB.m*vec4f(cityW(o,hr,bo.xyz,i),1.);}
fn shad(w:vec3f)->f32{if(SHB.p.x<.5||g.wC.w*g.wB.x>.98){return 1.;}let c=SHB.m*vec4f(w,1.);let uv=c.xy*vec2f(.5,-.5)+.5;let e=max(abs(c.x),abs(c.y));if(e>=1.||c.z<=0.||c.z>=1.){return 1.;}
 let tx=1./2048.;var s=0.;for(var y=-1;y<=1;y++){for(var x=-1;x<=1;x++){s+=textureSampleCompareLevel(shT,shS,uv+vec2f(f32(x),f32(y))*tx,c.z-.0004);}}
 return mix(mix(s/9.,1.,smoothstep(.85,1.,e)),1.,g.wC.w*g.wB.x);}// overcast: no hard sun shadows
fn haze(b:array<vec4f,16>,ro:vec3f,rd:vec3f,d:f32,L:vec3f,E:vec3f,c:vec3f)->vec3f{let H=b[11].x;if(H<=0.){return c;}let hr=H*.18;let hm=H*.07;let h0=max(length(ro)-1.,0.);let h1=max(length(ro+rd*d)-1.,0.);let pm=ro+rd*d*.5;let h2=max(length(pm)-1.,0.);
 let dR=(exp(-h0/hr)+4.*exp(-h2/hr)+exp(-h1/hr))/6.;let dM=(exp(-h0/hm)+4.*exp(-h2/hm)+exp(-h1/hm))/6.;let bR=b[12].xyz/hr;let bM=b[11].y/hm;let ex=bR*dR+bM*1.1*dM;let T=exp(-ex*d);
 let mu=dot(rd,L);let gg=b[11].z;let pR=.0597*(1.+mu*mu);let pM=.0796*(1.-gg*gg)/pow(1.+gg*gg-2.*gg*mu,1.5);return c*T+((bR*dR*pR+bM*dM*pM)*sunT(b,pm,L)+(bR*dR+bM*dM)*msL(b,dot(normalize(pm),L)))*E*3.5*(1.-T)/max(ex,vec3f(1e-6));}
struct PV{@builtin(position) p:vec4f,@location(0) uv:vec2f,@location(1) w:vec3f,@location(2) @interpolate(flat) sl:u32,@location(3) @interpolate(flat) fa:f32};
fn photoW(o:vec3f,i:u32)->vec3f{let A=TLB[i*2u];let C=TLB[i*2u+1u];let b=BD[u32(C.w)].d;let R=b[0].w;let n=normalize(A.xyz+o);
 let hc=max(elev(n,2.4e-4).x,0.);var h=hc;if(SHB.p.z<.9){let hf=max(elev(n,1.2e-5).x,0.);h=mix(hc,hf,smoothstep(40.,160.,abs(hf-hc)));}h*=3.1e-7*R;// our terrain doubles real relief: lift the mesh by the real ground height so its streets sit on our ground and buildings keep their height; in mountains by the exact height, or peaks end up far below our own
 return C.xyz+qr(b[2],o+n*(h*.5));}// never below sea level: our sea floor must not pull shore buildings under our water
@vertex fn vsP(@location(0) o:vec3f,@location(1) uv:vec2f,@builtin(instance_index) i:u32)->PV{let wp=photoW(o,i);return PV(g.vp*vec4f(wp,1.),uv,wp,u32(TLB[i*2u+1u].w),TLB[i*2u].w);}
@vertex fn vsPH(@location(0) o:vec3f,@location(1) uv:vec2f,@builtin(instance_index) i:u32)->@builtin(position) vec4f{return HMB.m*vec4f(photoW(o,i),1.);}
// fsP: from afar the warmer Google photo is toned toward our satellite ground so the hand-over does not flash yellow; up close it keeps its own colours
@fragment fn fsP(v:PV)->@location(0) vec4f{if(v.fa<1.){let fp=vec2u(v.p.xy)&vec2u(3u);var bt=array<f32,16>(0.,8.,2.,10.,12.,4.,14.,6.,3.,11.,1.,9.,15.,7.,13.,5.);if(bt[fp.y*4u+fp.x]/16.+.03>v.fa){discard;}}// fade in over the satellite ground (ordered dither: no blending needed)
 let b=BD[v.sl].d;let R=b[0].w;var al=textureSample(phT,phS,v.uv).rgb;al*=mix(vec3f(1.),vec3f(.8,.9,1.14),smoothstep(300.,2000.,length(v.w)));let q=qc(b[2]);
 let up=normalize(qr(q,v.w-b[0].xyz));let L=normalize(qr(q,g.sun.xyz-b[0].xyz));let gdl=dot(up,L);let E=g.sc.rgb*b[1].z*2.;let day=smoothstep(-.12,.25,gdl);
 let skyC=normalize(b[12].xyz+vec3f(1e-4))*.75+vec3f(.25);// the photo already holds its light and shade: scale it by the sunlight that reaches it
 var col=al*E*(.95*smoothstep(-.04,.22,gdl)*sunT(b,up,L)+.03*day+.002);
  let dl=length(v.w);return vec4f(haze(b,qr(q,-b[0].xyz)/R,qr(q,v.w/dl),dl/R,L,E,col),1.);}
@vertex fn vsC(@location(0) o:vec3f,@location(1) hr:f32,@location(2) nr:vec4f,@location(3) cl:vec4f,@location(4) bo:vec4f,@builtin(instance_index) i:u32)->CV{
 let A=TLB[i*2u];let C=TLB[i*2u+1u];let sl=u32(C.w);let b=BD[sl].d;let n=normalize(A.xyz+o);
 let wp=cityW(o,hr,bo.xyz,i);let L=normalize(qr(qc(b[2]),g.sun.xyz-b[0].xyz));
 return CV(g.vp*vec4f(wp,1.),nr.xyz,n,vec4f(o/A.w,hr/A.w),cl,L,g.sc.rgb*b[1].z*2.,wp,sl);}
@fragment fn fsC(v:CV)->@location(0) vec4f{
 let b=BD[v.sl].d;let R=b[0].w;let up=normalize(v.u);let N0=normalize(v.n);let N=select(N0,-N0,dot(N0,up)<-.35);let L=v.L;let E=v.E;let c=v.c;let ud=dot(N,up);
 var al=vec3f(.72,.7,.66);var em=vec3f(0.);let tw=cross(up,N);let t=tw/max(length(tw),1e-4);let x=dot(v.q.xyz,t);let y=v.q.w;
 let fd=1.-smoothstep(.2,.5,max(fwidth(x)/2.8,fwidth(y)/3.2));let fw=max(fwidth(x),fwidth(y));
 let fixed=c.w>.5;
 if(fixed){al=pow(c.rgb,vec3f(2.2));let mt=u32(round(c.w*255.));let side=abs(ud)<.5;let nt=1.-smoothstep(-.1,.05,dot(up,L));let pf=vec4f(1.)-smoothstep(vec4f(.3),vec4f(.75),vec4f(fw)/vec4f(1.4,2.6,6.8,12.));
  if(mt==254u&&side){let a=abs(fract((x+y)/7.)-.5);let b=abs(fract((x-y)/7.)-.5);let hz=abs(fract(y/14.)-.5);let st=max(max(step(.41,a),step(.41,b)),step(.45,hz));
   if(st<.5&&pf.z>.6){discard;}al*=mix(.72,mix(.5,1.,st),pf.z);}
  if(mt==247u){let rw=floor(y/1.5);al*=mix(1.,(.84+.24*hf(vec3i(i32(rw),3,7)))*(1.-.35*step(.82,fract(y/1.5))),pf.x)*(.9+.2*hf(vec3i(i32(floor(y/9.)),i32(floor(x/12.)),17)));}
  if(mt==253u||(mt==252u&&!side)){let rw=floor(y/1.2);let off=select(0.,1.3,fract(rw*.5)>.25);let jt=max(step(.88,fract(y/1.2)),step(.93,fract((x+off)/2.6)));
   al*=mix(1.,(1.-.28*jt)*(.88+.24*hf(vec3i(i32(rw),i32(floor((x+off)/2.6)),5))),pf.y)*(.92+.16*hf(vec3i(i32(floor(y/8.)),i32(floor(x/10.)),19)));if(mt==252u){al*=1.-.18*step(.7,fract(y/.9))*pf.x;}}
  if(mt==252u&&side){let tr=floor(y/10.5);let ly=y-tr*10.5;if(tr<3.){let lx=fract(x/6.8)*6.8-3.4;let sp=6.2;let hw=2.15;
    let ins=abs(lx)<hw&&ly>.7&&(ly<sp||lx*lx+(ly-sp)*(ly-sp)<hw*hw);if(ins){al*=mix(1.,.16,pf.z);}al*=1.-.3*step(.9,fract(y/10.5))*pf.z;}
   else{let wx=fract(x/14.);let wy=fract((y-33.)/15.);if(wx>.45&&wx<.55&&wy>.4&&wy<.6){al*=mix(1.,.25,pf.w);}}}
  if(mt==251u){al*=mix(1.,.86+.28*hf(vec3i(i32(floor(x/1.1)),i32(floor(y/.6)),9)),pf.x*.6);
   if(side&&y>2.){let wx=fract(x/3.6);let wy=fract(y/4.2);if(wx>.3&&wx<.7&&wy>.3&&wy<.8){al=mix(al,vec3f(.05,.06,.08),.8*pf.y);em+=vec3f(1.,.75,.45)*.35*nt*pf.y*step(.55,hf(vec3i(i32(floor(x/3.6)),i32(floor(y/4.2)),11)));}}}
  if(mt==250u){al*=.93+.09*vn(v.q.xyz*.35).x;if(side&&y>9.&&y<34.){let lx=fract(x/9.)*9.-4.5;let ly=fract((y-9.)/13.)*13.;let sp=8.5;let hw=2.3;
    if(abs(lx)<hw&&ly>1.&&(ly<sp||lx*lx+(ly-sp)*(ly-sp)<hw*hw)){al*=mix(1.,.72,pf.w);}}}
  if(mt==249u){let mu=max(step(.84,fract(y/4.2)),step(.9,fract(x/1.7)));al=mix(al,mix(vec3f(.025,.04,.065),vec3f(.42,.45,.5),mu),pf.y);em+=vec3f(1.,.85,.6)*.25*nt*(1.-mu)*pf.y*step(.7,hf(vec3i(i32(floor(x/1.7)),i32(floor(y/4.2)),13)));}
  if(mt==248u){al*=.82+.32*vn(v.q.xyz*.9+vec3f(y*.15)).x*.5+.1;}
  if(mt==246u){let rb=step(.88,fract(x/2.3));al*=1.-.3*rb*pf.y;if(side){let wx=fract(x/2.3);let wy=fract(y/9.);if(wx>.3&&wx<.62&&wy>.18&&wy<.82){al*=mix(1.,.35,pf.y);}
    if(y>55.&&y<70.&&abs(x)<6.5){let d=length(vec2f(x,y-62.5));if(d<3.6){al=mix(al,vec3f(.85,.82,.66),pf.z);em+=vec3f(1.,.9,.6)*.8*nt*pf.z;}}}}
  em+=al*vec3f(1.,.82,.58)*.07*nt;}
 else if(ud>.35){al=select(select(select(vec3f(.11,.115,.12),vec3f(.24,.24,.25),c.x>.5),vec3f(.22,.11,.08),c.x>.86),vec3f(.17,.28,.24),c.x>.97)*(.85+.3*c.y);}
 else{
  let k=c.z;al=select(select(select(select(vec3f(.7,.68,.64),vec3f(.72,.63,.47),k>.3),vec3f(.7,.54,.32),k>.5),vec3f(.52,.52,.52),k>.68),vec3f(.46,.27,.2),k>.86);
  al*=.85+.25*c.y;
  if(abs(ud)<.3&&y>1.2){
   let wx=fract(x/2.8);let wy=fract(y/3.2);let m=step(.3,wx)*step(wx,.7)*step(.35,wy)*step(wy,.82);
   al=mix(al,vec3f(.07,.08,.1),mix(.18,m,fd)*.85);
   let night=1.-smoothstep(-.1,.05,dot(up,L));let lit=step(.58,hf(vec3i(i32(floor(x/2.8)),i32(floor(y/3.2)),i32(c.z*65535.))));
   em=vec3f(1.,.74,.42)*mix(.07,m*lit,fd)*night*.5;}}
 let gdl=dot(up,L);let ndl=max(dot(N,L),0.);let sT=sunT(b,up,L)*shad(v.w+qr(b[2],N)*SHB.p.y*2.);
 let skyC=normalize(b[12].xyz+vec3f(1e-4))*.75+vec3f(.25);let hemi=mix(vec3f(.04,.05,.07),skyC,.5+.5*ud)*.09;let day=smoothstep(-.12,.25,gdl);
 var col=al*E*ndl*smoothstep(-.03,.08,gdl)*sT+al*E*(.0025*mix(.3,1.,day)+b[12].xyz*.3*smoothstep(-.2,.3,gdl))+al*E*hemi*day*1.5+em;
 let d=length(v.w);let qv=qc(b[2]);return vec4f(haze(b,qr(qv,-b[0].xyz)/R,qr(qv,v.w/d),d/R,L,E,col),1.);}
// ================= SDF UBER-SHADER (stations, asteroids, comets, ship) =================
// Inst: a=center(cam-rel m),halfSize | q=orientation | b=type(0 rock,1 station,2 comet,3 ship,4 tail),seed,light,param
struct VS{@builtin(position) p:vec4f,@location(0) @interpolate(flat) id:u32,@location(1) @interpolate(flat) im:f32};
var<private> LO:f32;
@vertex fn vsS(@builtin(vertex_index) v:u32,@builtin(instance_index) i:u32)->VS{
 let s=IN[i];let pr=s.a.w/(length(s.a.xyz)*g.mi.w);let im=select(0.,pr,pr<1.5&&s.b.x<.5);
 let k=select(1.,1.5/max(pr,1e-6),im>0.);return VS(g.vp*vec4f(s.a.xyz+qr(s.q,cube(v))*s.a.w*k,1.),i,im);}
fn sb(p:vec3f,b:vec3f)->f32{let q=abs(p)-b;return length(max(q,vec3f(0.)))+min(max(q.x,max(q.y,q.z)),0.);}
fn sb2(p:vec2f,b:vec2f)->f32{let q=abs(p)-b;return length(max(q,vec2f(0.)))+min(max(q.x,q.y),0.);}
fn rock(p:vec3f,sd:f32)->f32{let q=p*vec3f(1.,1.3+.5*fract(sd*7.1),1.1+.35*fract(sd*3.7));
 return (length(q)-.6+fbm(p*1.7+vec3f(sd*13.),LO,.5).x*.28)*.55;}
var<private> SA:f32;
fn rx2(v:vec2f,a:f32)->vec2f{let c=cos(a);let s=sin(a);return vec2f(c*v.x-s*v.y,s*v.x+c*v.y);}
fn station(p:vec3f,md:f32)->vec2f{var d:f32;var so:f32;var m=1.;
 if(md<.5){
  d=sb(p,vec3f(.98,.02,.02));
  d=min(d,max(length(p.xy-vec2f(0.,-.055))-.038,abs(p.z+.02)-.4));
  d=min(d,max(length(p.yz-vec2f(-.055,.2))-.034,abs(p.x)-.17));
  d=min(d,sb(vec3f(abs(p.x)-.36,p.y,p.z+.13),vec3f(.07,.003,.11)));
  let q0=vec3f(abs(abs(p.x)-.7)-.12,p.y,p.z);let w=rx2(q0.yz,-SA);let q=vec3f(q0.x,w);
  d=min(d,max(length(q.xy)-.005,abs(q.z)-.38));
  so=sb(vec3f(q.x,q.y,abs(q.z)-.215),vec3f(.05,.002,.165));
 }else if(md<1.5){
  d=max(length(p.xy)-.075,abs(p.z+.02)-.3);
  d=min(d,length(p-vec3f(0.,0.,.33))-.085);
  d=min(d,max(length(p.yz-vec2f(0.,.33))-.075,abs(abs(p.x)-.42)-.33));
  d=min(d,max(length(p.xy)-.05,abs(p.z+.4)-.09));
  let q0=vec3f(abs(p.x)-.68,p.y,p.z-.33);let w=rx2(q0.yz,-SA);let q=vec3f(q0.x,w);
  d=min(d,max(length(q.xy)-.006,abs(q.z)-.95));
  so=min(sb(vec3f(q.x,q.y,abs(q.z)-.5),vec3f(.06,.002,.44)),sb(vec3f(abs(p.x)-.28,p.y,p.z+.22),vec3f(.18,.002,.045)));
 }else{
  d=min(max(length(p.xy)-.26,abs(p.z)-.8),max(length(p.xy)-.3,abs(p.z+.55)-.25));
  d=max(d,-max(length(p.xy)-.22,abs(p.z-.8)-.2));
  let q0=vec3f(abs(p.x)-.47,p.y,p.z+.1);let w=rx2(q0.yz,-SA);let q=vec3f(q0.x,w);
  d=min(d,max(length(q.yz)-.012,abs(q.x)-.2));
  so=sb(q,vec3f(.16,.002,.44));
 }
 if(so<d){d=so;m=3.;}
 return vec2f(d,m);}
fn ship(p:vec3f)->vec2f{let px=vec3f(abs(p.x),p.y,p.z);
 var d=length(p/vec3f(.17,.11,.75))*.11-.11;var m=5.;
 let wq=px-vec3f(.42,-.02,.25+px.x*.45);d=min(d,sb(wq,vec3f(.3,.012,.13))-.01);
 d=min(d,sb(vec3f(p.x,p.y-.12-max(p.z-.4,0.)*.4,p.z-.55),vec3f(.008,.12,.12)));
 let en=max(length(px.xy-vec2f(.2,0.))-.07,abs(p.z-.68)-.14);d=min(d,en);
 let gl=length((p-vec3f(0.,.07,-.3))/vec3f(.09,.07,.2))*.07-.07;if(gl<d){d=gl;m=7.;}
 let ex=max(length(px.xy-vec2f(.2,0.))-.055,abs(p.z-.83)-.01);if(ex<d){d=ex;m=8.;}
 return vec2f(d,m);}
fn mp(p:vec3f,t:f32,sd:f32)->vec2f{if(t<.5){return vec2f(rock(p,sd),1.);}if(t<1.5){return station(p,sd);}if(t<2.5){return vec2f(rock(p,sd),6.);}return ship(p);}
fn snrm(p:vec3f,t:f32,sd:f32,e:f32)->vec3f{let k=vec2f(1.,-1.);
 return normalize(k.xyy*mp(p+k.xyy*e,t,sd).x+k.yyx*mp(p+k.yyx*e,t,sd).x+k.yxy*mp(p+k.yxy*e,t,sd).x+k.xxx*mp(p+k.xxx*e,t,sd).x);}
fn slab(ro:vec3f,rd:vec3f)->vec2f{let iv=1./rd;let a=(-1.-ro)*iv;let c=(1.-ro)*iv;let n=min(a,c);let f=max(a,c);return vec2f(max(max(n.x,n.y),n.z),min(min(f.x,f.y),f.z));}
@fragment fn fsS(v:VS)->FO{
 let s=IN[v.id];let rdw=ray(v.p.xy);let ty=s.b.x;let sd=s.b.y;let li=s.b.z;let E=g.sc.rgb*li*2.;
 let Lw=normalize(g.sun.xyz-s.a.xyz);
 if(v.im>0.){let px=length(cross(rdw,s.a.xyz))/length(s.a.xyz)/g.mi.w;if(px>1.){discard;}
  return FO(vec4f(vec3f(.4,.36,.32)*E*max(v.im*v.im,.012)*.6*(1.-px*px)*(.4+.6*max(dot(Lw,-normalize(s.a.xyz)),0.)),1.),zdep(length(s.a.xyz),rdw));}
 let qi=qc(s.q);let sc=s.a.w;let ro=qr(qi,-s.a.xyz)/sc;let rd=qr(qi,rdw);let L=qr(qi,Lw);
 let tb=slab(ro,rd);if(tb.y<max(tb.x,0.)){discard;}
 let pa=g.mi.w;var t=max(tb.x,0.);var hit=false;var m=0.;SA=s.b.w;LO=clamp(log2(.5/(max(t,1e-4)*pa*1.7))+1.,3.,7.);
 let sf=select(.9,1.,ty>.5&&ty<1.5);
 for(var k=0;k<128;k++){let r=mp(ro+rd*t,ty,sd);if(r.x<max(t*pa*.4,2e-5)){hit=true;m=r.y;break;}t+=r.x*sf;if(t>tb.y){break;}}
 if(!hit){discard;}
 let p=ro+rd*t;let n=snrm(p,ty,sd,max(t*pa*.5,1e-4));let V=-rd;
 var al=vec3f(.5);var em=vec3f(0.);var sp=.1;
 if(m<1.5){if(ty<.5){al=mix(vec3f(.3,.27,.24),vec3f(.46,.4,.33),fract(sd*5.3))*(.8+.35*vn(p*24.).x);sp=.03;}
  else{al=select(vec3f(.74,.74,.71),vec3f(.86,.84,.8),sd>1.5)*(.86+.14*vn(p*30.).x);sp=.4;}}
 else if(m<3.5){al=select(vec3f(.03,.05,.13),vec3f(.2,.12,.05),sd<.5);sp=1.;}
 else if(m<4.5){let bl=step(.8,fract(g.mi.x*.7+sd));em=select(vec3f(.1,2.,.3),vec3f(2.,.15,.1),p.y>0.)*bl*6.;}
 else if(m<5.5){al=vec3f(.55,.56,.6)*(1.-.5*step(abs(p.x),.03)*step(p.y,0.));sp=.4;}
 else if(m<6.5){al=vec3f(.22,.21,.21)*(.8+.4*vn(p*20.).x);sp=.05;}
 else if(m<7.5){al=vec3f(.02,.03,.05);sp=2.;}
 else{em=vec3f(.35,.65,1.)*(2.+s.b.w*30.);}
 var sh=1.;
 if(ty>.5){var st=.004;for(var k=0;k<28;k++){let h=mp(p+n*.003+L*st,ty,sd).x;sh=min(sh,14.*h/st);st+=clamp(h,.004,.08);if(sh<.01||st>1.6){break;}}sh=clamp(sh,0.,1.);}
 let nl=max(dot(n,L),0.);let hh=normalize(L+V);
 let c=al*E*nl*sh+al*E*.012*(.6+.4*n.y)+E*sh*sp*pow(max(dot(n,hh),0.),60.)*nl*.5+em;
 return FO(vec4f(c,1.),zdep(t*sc,rdw));}
struct MV{@builtin(position) p:vec4f,@location(0) uv:vec2f,@location(1) n:vec3f,@location(2) w:vec3f,@location(3) @interpolate(flat) i:u32};
@vertex fn vsM(@location(0) o:vec3f,@location(1) n:vec4f,@location(2) uv:vec2f,@builtin(instance_index) i:u32)->MV{let s=IN[i];let w=s.a.xyz+qr(s.q,o);return MV(g.vp*vec4f(w,1.),uv,qr(s.q,n.xyz),w,i);}
@fragment fn fsM(v:MV)->@location(0) vec4f{let s=IN[v.i];let al=pow(textureSample(phT,phS,v.uv).rgb,vec3f(.76));let V=-normalize(v.w);var N=normalize(v.n);if(dot(N,V)<0.){N=-N;}let L=normalize(g.sun.xyz-v.w);let E=g.sc.rgb*s.b.z*2.;let nl=max(dot(N,L),0.);let H=normalize(L+V);
 var c=al*E*nl*.92+E*(.05+.25*pow(1.-max(dot(N,V),0.),4.))*pow(max(dot(N,H),0.),70.)*nl*1.6+al*E*.01;
 if(g.oA.w>0.){let ev=g.oA.xyz-v.w;let ed=length(ev);if(ed<g.oA.w*3.){let up=-ev/ed;let k=(g.oA.w/ed)*(g.oA.w/ed);let day=smoothstep(-.15,.6,dot(up,normalize(g.sun.xyz-g.oA.xyz)));c+=al*g.sc.rgb*vec3f(.5,.66,.9)*.42*k*day*(.5-.5*dot(N,up));}}// blue-white light from the sunlit Earth below
 return vec4f(c,1.);}
// comet tail: additive volumetric in the same instanced-box framework (local +z = anti-sun)
@fragment fn fsT(v:VS)->@location(0) vec4f{
 let s=IN[v.id];let rdw=ray(v.p.xy);let qi=qc(s.q);let ro=qr(qi,-s.a.xyz)/s.a.w;let rd=qr(qi,rdw);
 let tb=slab(ro,rd);if(tb.y<max(tb.x,0.)){discard;}let t0=max(tb.x,0.);let st=(tb.y-t0)/24.;var c=vec3f(0.);
 let dt=fract(52.98*fract(dot(v.p.xy,vec2f(.0671,.00584))));
 for(var i=0;i<24;i++){let p=ro+rd*(t0+st*(f32(i)+dt));let z=clamp((p.z+1.)*.5,0.,1.);let w=.02+z*.3;
  let nz=vn(p*vec3f(6.,6.,3.)+vec3f(0.,0.,-g.mi.x*.2)).x*.5+.5;
  let io=exp(-dot(p.xy,p.xy)/(w*w*.12))*(1.-z)*(.5+nz);let dp=p.xy-vec2f(z*z*.45,0.);
  let du=exp(-dot(dp,dp)/(w*w))*pow(1.-z,1.5)*(.6+.6*nz);let co=exp(-length(p-vec3f(0.,0.,-1.))*14.)*3.;
  c+=(vec3f(.35,.6,1.)*io*1.6+vec3f(1.,.88,.7)*du+vec3f(.8,.9,1.)*co)*st;}
 return vec4f(c*s.b.z*g.sc.rgb*.6,0.);}
// ================= BACKGROUND: stars + Milky Way =================
@vertex fn vsF(@builtin(vertex_index) v:u32)->@builtin(position) vec4f{return vsq(v);}
@fragment fn fsSky(@builtin(position) f:vec4f)->@location(0) vec4f{
 var rd=ray(f.xy);var dop=1.;let be=g.wv.x;
 if(g.nb.w>0.){let nb=dot(rd,g.nb.xyz);if(nb>0.&&dot(g.nb.xyz,g.nb.xyz)-nb*nb<g.nb.w*g.nb.w){return vec4f(0.,0.,0.,1.);}}// the ground of the world you are at covers this pixel: no stars to work out
 if(be>0.){let cp=dot(rd,g.fw.xyz);let cs=(cp-be)/(1.-be*cp);let pp=rd-g.fw.xyz*cp;let pl=length(pp);// relativistic aberration: the sky crowds forward
  if(pl>1e-5){rd=g.fw.xyz*cs+pp/pl*sqrt(max(1.-cs*cs,0.));}dop=1./(inverseSqrt(1.-be*be)*(1.-be*cp));}
 let gn=GNP;let gl=dot(rd,gn);let gc=GCD;// Milky Way band along the real galactic plane
 let band=exp(-gl*gl*30.);var c=vec3f(0.);
 if(g.px.x<1.){let core=pow(max(dot(rd,gc),0.),6.);let ns=fbm(rd*3.,7.,.55);let du=fbm(rd*7.+vec3f(2.),6.,.55).x;
 c=(vec3f(.42,.45,.6)*band*(.6+ns.x*.8)+vec3f(.9,.7,.45)*core*band*1.5)*.012*(1.-smoothstep(-.05,.25,du)*band*.85);
 c+=vec3f(.5,.15,.25)*smoothstep(.15,.6,fbm(rd*2.2+vec3f(7.),5.,.5).x)*.0025+vec3f(.1,.25,.5)*smoothstep(.2,.6,fbm(rd*1.7+vec3f(3.),5.,.5).x)*.002;}
 if(g.px.x>0.){let e=vec3f(rd.x,-rd.y*.39779-rd.z*.91748,rd.y*.91748-rd.z*.39779);// game (ecliptic) -> equatorial
   let t=pow(textureSampleLevel(mwT,smr,vec2f(.5-atan2(e.y,e.x)/6.2832,.5-asin(clamp(e.z,-1.,1.))/3.14159),log2(max(g.mi.w*651.9,1.))).rgb,vec3f(2.2));c=mix(c,max(t-vec3f(.006),vec3f(0.))*.085,g.px.x);}
  let a=abs(rd);var mi=2u;var uv=rd.xy/a.z;
 if(a.x>=a.y&&a.x>=a.z){mi=0u;uv=rd.yz/a.x;}else if(a.y>=a.z){mi=1u;uv=rd.xz/a.y;}
 let fc=i32(mi)+select(0,3,rd[mi]<0.);
 let pu=g.mi.w*(1.+.7*dot(uv,uv));
 for(var k=0;k<3;k++){let s=60.*pow(2.6,f32(k));let ce=floor(uv*s);let h=hu(vec3i(vec2i(ce),fc*7+k*97));
  if(f32(h&255u)<(6.+band*24.)/(1.+f32(k)*.6)){let o=(vec2f(f32((h>>8u)&255u),f32((h>>16u)&255u))/255.)*.5+.25;let d=length(uv*s-ce-o)/(s*pu);
   let br=pow(f32(h>>24u)/255.,40.)*1.2+.0018;let tc=mix(vec3f(1.,.72,.5),vec3f(.7,.8,1.),f32((h>>4u)&15u)/15.);
   c+=tc*br*(exp(-d*d*1.4)+.03*br*exp(-d*.6))*mix(1.,.1,g.wp.x);}}
 if(be>0.){let ld=log2(dop);let sh=clamp(ld*.35,-1.,1.);// Doppler: blue ahead, red behind, brightness ~ D^1.5
  let tint=select(mix(vec3f(1.),vec3f(1.,.35,.12),-sh),mix(vec3f(1.),vec3f(.45,.6,1.4),sh),sh>0.);c*=tint*min(pow(dop,1.5),8.);}
 if(g.gx.w<.5){c+=gxAll(g.gx.xyz,GXM*rd,1.)*.05;}// other galaxies as faint smudges in the sky
 c*=1.-.97*clamp(g.wC.w*g.wB.x,0.,1.);// under your own overcast the stars are gone
 return vec4f(c,1.);}
// ================= POST: bloom-lite, sun glare, warp streaks, ACES =================
fn vpos(p:vec2i)->vec3f{let d=textureLoad(dep,p,0);let r=ray(vec2f(p)+.5);return r*(g.fw.w/max(d,1e-30))/dot(r,g.fw.xyz);}// view-space position (camera at origin) from the reversed-Z depth
fn ssao(p:vec2i,mx:vec2i)->f32{let d0=textureLoad(dep,p,0);if(d0<=0.){return 1.;}let P=vpos(p);let z=dot(P,g.fw.xyz);if(z>4000.||z<.05){return 1.;}// ambient occlusion: darker corners, alleys and folds (screen space, from depth only)
 let N0=cross(vpos(min(p+vec2i(1,0),mx))-P,vpos(min(p+vec2i(0,1),mx))-P);let nl=length(N0);if(nl<1e-12){return 1.;}let N=N0/nl*select(1.,-1.,dot(N0,P)>0.);
 let rw=clamp(z*.03,.4,6.);let rp=rw*g.res.y*.5/(z*g.up.w);if(rp<1.5){return 1.;}let ns=select(5,8,g.fx.z>.5);let rot=f32((p.x&3)*4+(p.y&3))*.3927;
 var occ=0.;for(var i=0;i<ns;i++){let a=rot+f32(i)*2.39996;let s=rp*sqrt((f32(i)+.5)/f32(ns));let q=clamp(p+vec2i(vec2f(cos(a),sin(a))*s),vec2i(0),mx);
  let v=vpos(q)-P;let l=length(v);if(l>1e-6){occ+=max(dot(v,N)/l-.15,0.)*(1.-smoothstep(rw*.6,rw*1.6,l));}}
 return 1.-clamp(occ/f32(ns)*2.6,0.,.75)*(1.-smoothstep(1500.,4000.,z));}
@fragment fn fsPost(@builtin(position) f:vec4f)->@location(0) vec4f{
 let mx=vec2i(g.res.xy)-1;let sk=g.res.y/1440.;let hu0=(f.xy-g.res.xy*.5)/g.res.y;let hr=length(hu0);let ha=atan2(hu0.y,hu0.x);let he=g.fx.x*smoothstep(.22,.85,hr);
 var ip=vec2i(f.xy);if(he>0.){let hq=f.xy*.035/max(sk,.3);let w=vec2f(vn(vec3f(hq,g.mi.x*6.)).x,vn(vec3f(hq.yx+vec2f(7.),g.mi.x*6.)).x);ip=clamp(ip+vec2i(w*he*9.*sk),vec2i(0),mx);} // heat-haze refraction
 var c=textureLoad(scn,ip,0).rgb*ssao(vec2i(f.xy),mx);
 var bl=vec3f(0.);for(var i=0;i<16;i++){let a=f32(i)*2.39996;let r=(3.+f32(i)*2.2)*sk;let s=textureLoad(scn,clamp(ip+vec2i(vec2f(cos(a),sin(a))*r),vec2i(0),mx),0).rgb;bl+=max(s-vec3f(1.),vec3f(0.))/(1.+f32(i)*.3);}
 c+=bl*.035;
 if(g.ss.w>0.){let sp=g.ss.xy*g.res.xy;var vis=0.;var tot=0.;
  for(var i=0;i<12;i++){let a=f32(i)*2.39996;let o=sp+vec2f(cos(a),sin(a))*g.ss.z*sqrt((f32(i)+.5)/12.)*.8;
   if(all(o>=vec2f(0.))&&all(o<g.res.xy)){tot+=1.;vis+=select(0.,1.,textureLoad(dep,vec2i(o),0)<=g.wp.z*1.02);}}
  vis=select(vis/max(tot,1.),.0,tot<.5);let d=(f.xy-sp)/g.res.y;let r=length(d);let k=clamp(g.ss.z/(g.res.y*.004),.3,3.)*vis*g.fx.w;
  let an=atan2(d.y,d.x);
  c+=g.sc.rgb*k*(.6*exp(-r*18.)+.05/(1.+r*r*400.)+.12*exp(-abs(d.y)*500.)*exp(-abs(d.x)*3.)+.18*pow(abs(cos(an*3.)),60.)*exp(-r*7.));}
 if(g.wp.x>0.){let u=(f.xy-g.res.xy*.5)/g.res.y;let r=length(u);let a=atan2(u.y,u.x);
  let s=pow(vn(vec3f(a*24.,r*3.-g.mi.x*14.,0.)).x*.5+.5,10.)*smoothstep(.05,.6,r)*g.wp.x;c+=vec3f(.55,.75,1.)*s*.8;}
 c+=vec3f(.75,.85,1.)*g.wp.y*3.;
 if(g.wv.y>0.||g.wv.w>0.){let t=g.mi.x;let A=ha/6.2832+.5;let lr=log(max(hr,.002));
  let ac=floor(A*720.);let rh=hf(vec3i(i32(ac),3,9));let ao=abs(fract(A*720.)-.5);// hyperspace streaks: thin radial lines rushing outward, lengthening with the jump
  let d=fract(lr*.9-t*(1.6+rh*2.2)+rh*7.);let L=.04+.9*g.wv.y;let sg=smoothstep(1.-L,1.,d)*smoothstep(1.,.985,d);
  c+=mix(vec3f(.55,.7,1.),vec3f(1.),rh)*(1.-smoothstep(.0,.16,ao))*sg*step(.45,rh)*smoothstep(.04,.35,hr)*g.wv.y*2.2;
  let tw=g.wv.w;if(tw>0.){let z=.3/max(hr,.015);let a2=ha+z*.18+t*.35;let tc=vec3f(cos(a2)*1.8,sin(a2)*1.8,z*1.4+t*9.);// flowing tunnel of light
   let n1=vn(tc).x*.5+.5;let n2=vn(tc*2.3+vec3f(3.)).x*.5+.5;let wl=pow(clamp(n1*.7+n2*.45,0.,1.3),3.);
   let tcol=mix(vec3f(.03,.1,.55),vec3f(.75,.88,1.),clamp(wl*wl,0.,1.))*wl*1.15+vec3f(.6,.8,1.)*exp(-hr*9.)*.9;c=mix(c,tcol,tw*.92);}}
 c+=vec3f(1.,.93,.85)*g.wv.z*(2.2*exp(-hr*2.5)+.6);
 if(g.gx.w>0.){let gr=ray(f.xy);let sk=pow(hf(vec3i(vec2i(f.xy*.5),17)),400.)*.6;c=mix(c,gxAll(g.gx.xyz,gr,0.)+vec3f(sk),g.gx.w);}// galaxy view
 if(g.fx.x>0.){let t=g.mi.x;let n1=vn(vec3f(cos(ha)*9.+9.,sin(ha)*9.,hr*5.-t*9.)).x*.5+.5;let n2=vn(vec3f(cos(ha)*22.,sin(ha)*22.+4.,hr*12.-t*19.)).x*.5+.5;
  let fl=pow(clamp(n1*.65+n2*.4,0.,1.2),5.)*he;let gl=pow(smoothstep(.35,1.,hr),3.)*g.fx.x;
  c=c*(1.-.25*he)+vec3f(1.,.36,.08)*fl*1.8+vec3f(1.,.3,.35)*gl*.35+vec3f(1.,.5,.2)*g.fx.y*.6;} // plasma sheath + touchdown/entry flash
 var rsA=0.;
 if(g.wC.w>0.){let k=g.wC.w;let r=ray(f.xy);let up=g.wC.xyz;let px=length(ray(f.xy+vec2f(1.,0.))-r);// local weather at the camera
  let lu=dot(c,vec3f(.3,.55,.15));let el=dot(r,up);let gy=k*(g.wB.x*g.wB.x*g.wB.x*.35+g.wB.y*.25+g.wB.z*.2);c=mix(c,vec3f(lu)*mix(1.,.85,g.wB.y),gy)*(1.-k*g.wB.y*.25)*(1.-k*g.wB.w*.25);// grey, flat light under the clouds
  c=mix(c,vec3f(lu*.9+.002),k*max(g.wB.y,g.wB.z)*.45*exp(-abs(el)*7.));// mist toward the horizon
  let pr=max(g.wB.y,g.wB.z);if(pr>0.){let e1=normalize(cross(up,select(vec3f(1.,0.,0.),vec3f(0.,0.,1.),abs(up.x)>.8)));let e2=cross(up,e1);
   let az=atan2(dot(r,e2),dot(r,e1))/6.2832;let ce=sqrt(max(1.-el*el,.02));let sn=g.wB.z>g.wB.y;var rs=0.;
   for(var l=0;l<3;l++){let fl=f32(l);let N=select(220.+fl*170.,120.+fl*90.,sn);let sc=select(5.+fl*3.,4.+fl*3.,sn);
    let y=el*sc+g.mi.x*select(3.2+fl*.9,.35+fl*.12,sn);let cy=floor(y);let x0=az*N;
    let sway=select(0.,sin(g.mi.x*1.3+cy*1.7+fl)*.25,sn);let x=x0+g.wD.y*el*sc*.15+sway;let cx=floor(x);let h=hf(vec3i(i32(cx),i32(cy),l*31+5));
    if(h<pr*select(.3,.55,sn)){let fx=fract(x)-(.2+.6*hf(vec3i(i32(cx),i32(cy),l*31+9)));let fy=fract(y)-(.15+.5*h);
     let ax=fx*6.2832/N*ce;let ay=fy/sc;// offsets as angles
     if(sn){let rd=max(.0035/(1.+fl),px*.9);rs+=smoothstep(rd,rd*.35,length(vec2f(ax,ay)))*(.55+fl*.2);}
     else{let hw=max(.0009/(1.+fl*.5),px*.6);rs+=smoothstep(hw,0.,abs(ax))*smoothstep(-.002,.01,ay)*smoothstep(.06,.015,ay)*(.3+fl*.15);}}}
   rsA=clamp(rs*k*smoothstep(.97,.75,abs(el)),0.,1.)*select(.22,.8,sn);}
  c+=vec3f(.8,.85,1.)*g.wD.x*k*.12/max(g.mi.z,1e-3);}// lightning lights up everything
 c*=g.mi.z*g.vd.rgb;c=clamp((c*(2.51*c+.03))/(c*(2.43*c+.59)+.14),vec3f(0.),vec3f(1.));
 if(rsA>0.){c=mix(c,vec3f(.62,.66,.72)*(.3+.7*g.wD.z),rsA);}// rain and snow drawn on the final image: visible by day and night
 let uv=f.xy*g.res.zw-.5;c*=1.-dot(uv,uv)*.35;
 c=pow(c,vec3f(1./2.2))+(hf(vec3i(ip,7))-.5)/255.;return vec4f(c,1.);}
@group(1)@binding(8) var ldT:texture_2d<f32>;
fn lu(c:vec3f)->f32{return dot(c,vec3f(.299,.587,.114));}
@fragment fn fsAA(@builtin(position) f:vec4f)->@location(0) vec4f{let mx=vec2i(g.res.xy)-1;let p=vec2i(f.xy);let c=textureLoad(ldT,p,0).rgb;
 let hw=max(max(textureLoad(dep,clamp(p+vec2i(1,0),vec2i(0),mx),0),textureLoad(dep,clamp(p-vec2i(1,0),vec2i(0),mx),0)),max(textureLoad(dep,clamp(p+vec2i(0,1),vec2i(0),mx),0),textureLoad(dep,clamp(p-vec2i(0,1),vec2i(0),mx),0)));if(hw<=0.&&textureLoad(dep,p,0)<=0.){return vec4f(c,1.);}// open sky: leave the stars alone
 let m=lu(c);let a=lu(textureLoad(ldT,clamp(p+vec2i(-1,-1),vec2i(0),mx),0).rgb);let b=lu(textureLoad(ldT,clamp(p+vec2i(1,-1),vec2i(0),mx),0).rgb);let d=lu(textureLoad(ldT,clamp(p+vec2i(-1,1),vec2i(0),mx),0).rgb);let e=lu(textureLoad(ldT,clamp(p+vec2i(1,1),vec2i(0),mx),0).rgb);
 let lo=min(m,min(min(a,b),min(d,e)));let hi=max(m,max(max(a,b),max(d,e)));if(hi-lo<max(.035,hi*.1)){return vec4f(c,1.);}
 var dr=vec2f(-((a+b)-(d+e)),(a+d)-(b+e));let rm=1./(min(abs(dr.x),abs(dr.y))+max((a+b+d+e)*.03,.0078));dr=clamp(dr*rm,vec2f(-6.),vec2f(6.))*g.res.zw;let uv=f.xy*g.res.zw;
 let A=.5*(textureSampleLevel(ldT,smp,uv+dr*(1./3.-.5),0.).rgb+textureSampleLevel(ldT,smp,uv+dr*(2./3.-.5),0.).rgb);let B=A*.5+.25*(textureSampleLevel(ldT,smp,uv-dr*.5,0.).rgb+textureSampleLevel(ldT,smp,uv+dr*.5,0.).rgb);let l=lu(B);return vec4f(select(B,A,l<lo||l>hi),1.);}
// ================= HUD: instanced AA segments + glyphs =================
struct VH{@builtin(position) p:vec4f,@location(0) uv:vec2f,@location(1) c:vec4f,@location(2) @interpolate(flat) k:vec3f};
@vertex fn vsH(@builtin(vertex_index) v:u32,@builtin(instance_index) i:u32)->VH{
 let h=HD[i];var Q=array(vec2f(0,0),vec2f(1,0),vec2f(1,1),vec2f(0,0),vec2f(1,1),vec2f(0,1));let q=Q[v];var px:vec2f;var uv:vec2f;
 if(h.b.x>=0.){px=h.a.xy+q*vec2f(h.a.z*.625,h.a.z);let ch=u32(h.b.x)-32u;uv=(vec2f(f32(ch%16u),f32(ch/16u))+q)/vec2f(16.,6.);}
 else if(h.b.x<-1.5){let r=h.a.z+h.b.y*.5+1.5;uv=(q*2.-1.)*r;px=h.a.xy+uv;}
 else{let d=h.a.zw-h.a.xy;let l=max(length(d),1e-3);let t=d/l;let n=vec2f(-t.y,t.x);let w=h.b.y*.5+1.;px=h.a.xy+t*(q.x*(l+2.)-1.)+n*(q.y*2.-1.)*w;uv=vec2f(0.,(q.y*2.-1.)*w);}
 return VH(vec4f(px.x*g.res.z*2.-1.,1.-px.y*g.res.w*2.,0.,1.),uv,h.c,vec3f(h.b.xy,h.a.z));}
@fragment fn fsH(v:VH)->@location(0) vec4f{
 var a:f32;
 if(v.k.x>=0.){a=textureSampleLevel(atl,smp,v.uv,0.).r;let e=vec2f(2.2/480.,2.2/288.);
  var o=0.;for(var i=0;i<8;i++){let an=f32(i)*.7854;o=max(o,textureSampleLevel(atl,smp,v.uv+vec2f(cos(an),sin(an))*e,0.).r);}
  let oa=max(a,min(o*1.6,1.)*.8);return vec4f(v.c.rgb*a/max(oa,1e-4),v.c.a*oa);} // dark outline keeps text readable on bright planets
 else if(v.k.x<-1.5){let d=length(v.uv);a=select(clamp(v.k.y*.5+.5-abs(d-v.k.z),0.,1.),clamp(v.k.z-d+.5,0.,1.),v.k.y<=0.);}
 else{a=clamp(v.k.y*.5+.5-abs(v.uv.y),0.,1.);}
 return vec4f(v.c.rgb,v.c.a*a);}
`;

/* ============================== F64 MATH (allocation-free, in-place) ============================== */
const qmul = (o, oi, a, ai, b, bi) => { // o = a*b (x,y,z,w)
  const ax = a[ai], ay = a[ai + 1], az = a[ai + 2], aw = a[ai + 3], bx = b[bi], by = b[bi + 1], bz = b[bi + 2], bw = b[bi + 3];
  o[oi] = aw * bx + ax * bw + ay * bz - az * by; o[oi + 1] = aw * by - ax * bz + ay * bw + az * bx;
  o[oi + 2] = aw * bz + ax * by - ay * bx + az * bw; o[oi + 3] = aw * bw - ax * bx - ay * by - az * bz;
};
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const qnorm = (q, i) => { const l = Math.hypot(q[i], q[i + 1], q[i + 2], q[i + 3]) || 1; q[i] /= l; q[i + 1] /= l; q[i + 2] /= l; q[i + 3] /= l; };
const qaxis = (o, oi, x, y, z, ang) => { const s = Math.sin(ang / 2); o[oi] = x * s; o[oi + 1] = y * s; o[oi + 2] = z * s; o[oi + 3] = Math.cos(ang / 2); };
const qrot = (o, oi, q, qi, x, y, z) => { // o = q * v * q^-1
  const qx = q[qi], qy = q[qi + 1], qz = q[qi + 2], qw = q[qi + 3];
  const tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x);
  o[oi] = x + qw * tx + qy * tz - qz * ty; o[oi + 1] = y + qw * ty + qz * tx - qx * tz; o[oi + 2] = z + qw * tz + qx * ty - qy * tx;
};
const qslerp = (q, qi, b, bi, t) => { // q = slerp(q,b,t) in place
  let d = q[qi] * b[bi] + q[qi + 1] * b[bi + 1] + q[qi + 2] * b[bi + 2] + q[qi + 3] * b[bi + 3], s = 1;
  if (d < 0) { d = -d; s = -1; }
  let k0 = 1 - t, k1 = t * s;
  if (d < 0.9995) { const a = Math.acos(d), sa = Math.sin(a); k0 = Math.sin((1 - t) * a) / sa; k1 = (Math.sin(t * a) / sa) * s; }
  for (let i = 0; i < 4; i++) q[qi + i] = q[qi + i] * k0 + b[bi + i] * k1;
  qnorm(q, qi);
};
const qlook = (o, oi, fx, fy, fz, ux, uy, uz) => { // camera looks down -Z: build quat from forward/up
  let l = Math.hypot(fx, fy, fz); fx /= l; fy /= l; fz /= l;
  let rx = fy * uz - fz * uy, ry = fz * ux - fx * uz, rz = fx * uy - fy * ux; l = Math.hypot(rx, ry, rz);
  if (l < 1e-6) { rx = fy * 0 - fz * 1; ry = fz * 0 - fx * 0; rz = fx * 1 - fy * 0; l = Math.hypot(rx, ry, rz) || 1; } // up ∥ forward → use +Z as hint
  rx /= l; ry /= l; rz /= l;
  const vx = ry * fz - rz * fy, vy = rz * fx - rx * fz, vz = rx * fy - ry * fx; // up
  const m00 = rx, m11 = vy, m22 = -fz, m01 = vx, m02 = -fx, m10 = ry, m12 = -fy, m20 = rz, m21 = vz; // columns: r, v, -f
  const tr = m00 + m11 + m22;
  if (tr > 0) { const s = Math.sqrt(tr + 1) * 2; o[oi + 3] = s / 4; o[oi] = (m21 - m12) / s; o[oi + 1] = (m02 - m20) / s; o[oi + 2] = (m10 - m01) / s; }
  else if (m00 > m11 && m00 > m22) { const s = Math.sqrt(1 + m00 - m11 - m22) * 2; o[oi + 3] = (m21 - m12) / s; o[oi] = s / 4; o[oi + 1] = (m01 + m10) / s; o[oi + 2] = (m02 + m20) / s; }
  else if (m11 > m22) { const s = Math.sqrt(1 + m11 - m00 - m22) * 2; o[oi + 3] = (m02 - m20) / s; o[oi] = (m01 + m10) / s; o[oi + 1] = s / 4; o[oi + 2] = (m12 + m21) / s; }
  else { const s = Math.sqrt(1 + m22 - m00 - m11) * 2; o[oi + 3] = (m10 - m01) / s; o[oi] = (m02 + m20) / s; o[oi + 1] = (m12 + m21) / s; o[oi + 2] = s / 4; }
};
const hash = (a, b, c) => { let h = Math.imul(a, 1597334673) ^ Math.imul(b, 3812015801) ^ Math.imul(c, 2798796415); h = Math.imul(h ^ (h >>> 15), 2246822519); h = Math.imul(h ^ (h >>> 13), 3266489917); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const D2R = Math.PI / 180;
const f2h = (x) => { const s = x < 0 ? 0x8000 : 0; x = Math.abs(x); if (!(x >= 6.1e-5)) return s; if (x >= 65504) return s | 0x7bff; const e = Math.floor(Math.log2(x)), m = Math.round((x / 2 ** e - 1) * 1024); return m === 1024 ? s | ((e + 16) << 10) : s | ((e + 15) << 10) | m; }; // float -> half bits

/* ============================== SYSTEM COMPILATION (runs only on switch) ============================== */
const MAXB = 64, MAXI = 4096, MAXH = 12000, BSTR = 64, ISTR = 12, HSTR = 12;
// Real satellites: CelesTrak mean elements (OMM JSON), propagated with Kepler + J2 secular drift (+ drag term) - km-level for a few days.
const TLEKEY = 'spacetrotter.tle', MU = 398600.4418, RE = 6378.137, J2 = 1.08263e-3;
function satEl(o) { const n = o.MEAN_MOTION * 2 * Math.PI / 86400, a = Math.cbrt(MU / (n * n)), e = o.ECCENTRICITY, i = o.INCLINATION * Math.PI / 180, p = a * (1 - e * e), k = 1.5 * J2 * (RE / p) ** 2 * n, si = Math.sin(i) ** 2;
  return { jd: Date.parse(o.EPOCH + (/Z$/.test(o.EPOCH) ? '' : 'Z')) / 86400000 + 2440587.5, n, a, e, i, O: o.RA_OF_ASC_NODE * Math.PI / 180, w: o.ARG_OF_PERICENTER * Math.PI / 180, M: o.MEAN_ANOMALY * Math.PI / 180,
    dO: -k * Math.cos(i), dw: k * (2 - 2.5 * si), dM: n + k * Math.sqrt(1 - e * e) * (1 - 1.5 * si), dd: (o.MEAN_MOTION_DOT || 0) * 2 * Math.PI }; }
function satECEF(s, jd, out) { // -> Earth-fixed km (x to 0 deg lon, z north)
  const dt = (jd - s.jd) * 86400, td = jd - s.jd, M = s.M + s.dM * dt + s.dd * td * td, w = s.w + s.dw * dt, O = s.O + s.dO * dt; let E = M;
  for (let k = 0; k < 6; k++) E -= (E - s.e * Math.sin(E) - M) / (1 - s.e * Math.cos(E));
  const xp = s.a * (Math.cos(E) - s.e), yp = s.a * Math.sqrt(1 - s.e * s.e) * Math.sin(E), cw = Math.cos(w), sw = Math.sin(w), cO = Math.cos(O), sO = Math.sin(O), ci = Math.cos(s.i), sI = Math.sin(s.i);
  const x = (cw * cO - sw * sO * ci) * xp + (-sw * cO - cw * sO * ci) * yp, y = (cw * sO + sw * cO * ci) * xp + (-sw * sO + cw * cO * ci) * yp, z = sw * sI * xp + cw * sI * yp;
  const th = (280.46061837 + 360.98564736629 * (jd - 2451545)) * Math.PI / 180, c = Math.cos(th), sn = Math.sin(th);
  out[0] = x * c + y * sn; out[1] = -x * sn + y * c; out[2] = z; }
const SATS = {}, SATIDS = [25544, 48274, 20580]; // NORAD ids -> parsed elements, shared by every compile of the Solar System
async function loadSats(done) { // CelesTrak asks clients to cache: refresh at most every 12 h; elements older than 10 days are not used (drag makes them drift)
  let c = null; try { c = JSON.parse(localStorage.getItem(TLEKEY)); } catch (e) { /* storage unavailable */ }
  if (!c || !c.d || Date.now() - c.t > 432e5) {
    const d = {}, own = location.protocol === 'file:' ? null : await fetch('tle.json', { cache: 'no-cache' }).then((x) => (x.ok ? x.json() : null)).catch(() => null); // optional copy on the site itself
    if (own) for (const id of SATIDS) if (own[id] && own[id].MEAN_MOTION) d[id] = own[id];
    if (Object.keys(d).length < SATIDS.length) { const r = await Promise.all(SATIDS.map((id) => (d[id] ? null : fetch('https://celestrak.org/NORAD/elements/gp.php?CATNR=' + id + '&FORMAT=json').then((x) => (x.ok ? x.json() : null)).catch(() => null))));
      r.forEach((a, k) => { if (Array.isArray(a) && a[0] && a[0].MEAN_MOTION) d[SATIDS[k]] = a[0]; }); }
    if (Object.keys(d).length) { c = { t: Date.now(), d: Object.assign({}, c && c.d, d) }; try { localStorage.setItem(TLEKEY, JSON.stringify(c)); } catch (e) { /* storage unavailable */ } }
  }
  if (!c || !c.d) return; const now = Date.now() / 86400000 + 2440587.5;
  for (const id of SATIDS) if (c.d[id]) { const el = satEl(c.d[id]); if (Math.abs(now - el.jd) < 10) SATS[id] = el; }
  done();
}
export const rateLbl = (r) => (r === 0 ? 'paused' : r === 1 ? 'real time' : r === 60 ? '1 min / s' : r === 3600 ? '1 h / s' : r === 86400 ? '1 day / s' : r + 'x');
function compileSystem(def) {
  const S = def.scale, rad = (re) => S.radius * Math.pow(re, S.radiusExp), au = (a) => S.au * Math.pow(a, S.auExp);
  const st = def.star, list = [{ id: st.id, name: st.name, type: 'star', R: rad(st.radius), parent: -1, star: st, def: { fact: st.fact }, tilt: 0, spinP: 1e9, a: 0, ecc: 0, inc: 0, node: 0 }];
  const belts = [];
  for (const b of def.bodies) {
    if (b.type === 'belt') { belts.push({ inner: au(b.inner), outer: au(b.outer), count: b.count, thick: au(b.outer) * b.thickness }); continue; }
    const p = b.parent ? list.findIndex((x) => x.id === b.parent) : 0, o = b.orbit || {};
    const R = b.type === 'station' || b.type === 'comet' ? b.size : rad(b.radius);
    list.push({ id: b.id, name: b.name, type: b.type, R, parent: p, def: b,
      a: o.au ? au(o.au) : (o.pr || 0) * list[p].R, period: o.period || 1e9, inc: (o.inc || 0) * D2R, node: (o.node || 0) * D2R, phase: o.phase || 0, ecc: o.ecc || 0,
      spinP: (b.spin && b.spin.period) || 1e9, tilt: ((b.spin && b.spin.tilt) || 0) * D2R, norad: b.norad, off: !!b.norad, jpl: def.id === 'sol' ? JPL[b.id] : undefined });
    const L = list[list.length - 1]; if (L.jpl) { L.a = au(L.jpl[0]); L.ecc = L.jpl[2]; }
    L.tq = new Float64Array(4); qaxis(L.tq, 0, 0, 0, 1, L.tilt); // axis tilt (made up for other systems; real for the Sun's planets)
    const pp = def.id === 'sol' && (POLES[b.id] || (MOONS[b.id] && POLES[b.parent]));
    if (pp) { const P = eq2game(eqDir(pp[0], pp[1])), ax = Math.hypot(P[2], P[0]); if (ax > 1e-9) qaxis(L.tq, 0, P[2] / ax, 0, -P[0] / ax, Math.acos(Math.max(-1, Math.min(1, P[1]))));
      const Pe = eqDir(pp[0], pp[1]), N = [-Pe[1], Pe[0], 0], nl = Math.hypot(N[0], N[1]); N[0] /= nl; N[1] /= nl; // node of the planet's equator on the celestial equator
      if (MOONS[b.id]) { const Q = [Pe[1] * N[2] - Pe[2] * N[1], Pe[2] * N[0] - Pe[0] * N[2], Pe[0] * N[1] - Pe[1] * N[0]]; L.mf = [eq2game(N), eq2game(Q), P]; L.me = MOONS[b.id]; }
      else if (pp.length > 2) { const c = new Float64Array(4), v = new Float64Array(3), Ng = eq2game(N); c[0] = -L.tq[0]; c[1] = -L.tq[1]; c[2] = -L.tq[2]; c[3] = L.tq[3]; qrot(v, 0, c, 0, Ng[0], Ng[1], Ng[2]); // real rotation: prime meridian W east of that node
        L.W = [Math.atan2(-v[2], v[0]) + pp[2] * D2R, pp[3] * D2R]; } }
  }
  for (const b of list) {
    b.sphere = b.type === 'star' || b.type === 'planet' || b.type === 'moon';
    const d = b.def || {}, at = d.atmosphere, ri = d.rings;
    b.box = b.type === 'star' ? 5 : Math.max(1 + (at ? at.height : 0) + 0.02, ri ? ri.outer + 0.02 : 0);
    b.soi = b.type === 'star' ? 0 : b.type === 'planet' ? 32 * b.R : b.type === 'moon' ? 7 * b.R : b.type === 'station' ? 25 * b.R : 10 * b.R;
    b.arrive = b.type === 'station' || b.type === 'comet' ? 5 * b.R : Math.max(2.6, b.box * 1.6) * b.R;
  }
  const lm = []; list.forEach((b, bi) => { const src = PLACES[b.id]; if (!src) return; for (const e of src.split(';')) { const f = e.split('|'), la = +f[1] * D2R, lo = +f[2] * D2R;
    lm.push({ name: f[0], bi, lat: +f[1], lon: +f[2], kind: f[3], rank: +f[4], elev: +f[5] || 0, ek: b.id === 'mars' ? 5.9e-7 : 3.1e-7, view: f[6] ? f[6].split(',').map((x) => x * 188.4) : null, dir: [Math.cos(la) * Math.cos(lo), Math.sin(la), -Math.cos(la) * Math.sin(lo)] }); } });
  lm.sort((a, b) => a.rank - b.rank);
  return { def, list, belts, lm, au, n: list.length, idx: Object.fromEntries(list.map((b, i) => [b.id, i])) };
}
function packStatic(F, slot, b, sys) { // writes static uber-shader parameters for one sphere body
  const o = slot * BSTR, d = b.def || {}, s = d.surface || {}, at = d.atmosphere || {}, ri = d.rings || {}, c = s.c || [];
  const set = (v, a, w) => { const k = o + v * 4; F[k] = a ? a[0] : 0; F[k + 1] = a ? a[1] : 0; F[k + 2] = a ? a[2] : 0; F[k + 3] = w; };
  if (b.type === 'star') { set(3, b.star.color, b.star.intensity); F[o + 7] = 2; F[o + 55] = 5; F[o + 61] = b.star.corona; return; }
  F[o + 7] = s.gas ? 1 : 0;
  set(3, c[0] || [0.5, 0.5, 0.5], s.ocean !== undefined ? s.ocean : -9);
  set(4, c[1] || c[0] || [0.4, 0.4, 0.4], s.gas ? 0 : s.height || 0);
  set(5, c[2] || [0, 0, 0], s.scale || 2);
  set(6, c[3] || [1, 1, 1], s.caps || 9);
  set(7, c[4] || [0, 0, 0], s.accent || 0);
  const bd = s.bands || {}, sp = s.spot || {};
  F.set([s.craters || 0, s.craterScale || 8, s.mix || 0.8, s.seed || 1, bd.amt || 0, bd.freq || 10, bd.turb || 1, sp.amt || 0,
    sp.lat || 0, sp.lon || 0, sp.size || 0.1, s.lights || 0, at.height || 0, at.mie || 0, at.g || 0.75, at.clouds || 0], o + 32);
  set(12, at.rayleigh || [0, 0, 0], s.pic || ({ earth: 1, moon: 2, mars: 3, mercury: 4, io: 5, europa: 6, ganymede: 7 })[s.maps] || 0); // streamed real maps
  F.set([ri.inner || 0, ri.outer || 0, ri.opacity || 0, b.box], o + 52);
  set(14, ri.color || [0, 0, 0], s.specular || 0);
  F.set([bd.speed || at.cloudSpeed || 0, 0, at.cloudHeight || 0.004, 0], o + 60);
}

/* ============================== ENGINE ============================== */
async function createEngine(canvas, systemId, opts = {}) {
  if (!navigator.gpu) throw new Error('WebGPU is not available in this browser.');
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) throw new Error('No WebGPU adapter found.');
  const hasTS = adapter.features.has('timestamp-query');
  const device = await adapter.requestDevice({ requiredFeatures: hasTS ? ['timestamp-query'] : [], requiredLimits: { maxTextureArrayLayers: Math.min(512, adapter.limits.maxTextureArrayLayers) } });
  const ctx = canvas.getContext('webgpu'), fmt = navigator.gpu.getPreferredCanvasFormat();
  if (!opts.offscreen) ctx.configure({ device, format: fmt, alphaMode: 'opaque', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
  let hcv = null, hctx = null; // HUD layer: its own transparent canvas at full device resolution, so text and lines stay sharp while the 3D view renders at a lower / adaptive resolution
  if (!opts.offscreen && canvas.parentElement) { hcv = document.createElement('canvas'); hcv.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none';
    canvas.after(hcv); hctx = hcv.getContext('webgpu'); hctx.configure({ device, format: fmt, alphaMode: 'premultiplied' }); }
  const hudAtt = { view: null, clearValue: { r: 0, g: 0, b: 0, a: 0 }, loadOp: 'clear', storeOp: 'store' }, hudDesc = { colorAttachments: [hudAtt] };
  device.addEventListener('uncapturederror', (e) => console.error('[SpaceTrotter] GPU error:', e.error.message));
  const mod = device.createShaderModule({ code: WGSL });
  const U = GPUBufferUsage, T = GPUTextureUsage, VF = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT;

  // ---- preallocated CPU mirrors + GPU buffers ----
  const gF = new Float32Array(120), bodyF = new Float32Array(MAXB * BSTR), instF = new Float32Array(MAXI * ISTR), hudF = new Float32Array(MAXH * HSTR);
  const buf = (size, usage) => device.createBuffer({ size, usage });
  const gBuf = buf(480, U.UNIFORM | U.COPY_DST), bBuf = buf(bodyF.byteLength, U.STORAGE | U.COPY_DST);
  const iBuf = buf(instF.byteLength, U.STORAGE | U.COPY_DST), hBuf = buf(hudF.byteLength, U.STORAGE | U.COPY_DST);

  // ---- glyph atlas (procedural: system monospace font rasterised once) ----
  const AW = 480, AH = 288, oc = new OffscreenCanvas(AW, AH), o2 = oc.getContext('2d');
  o2.fillStyle = '#fff'; o2.font = 'bold 34px ui-monospace,Consolas,monospace'; o2.textAlign = 'center'; o2.textBaseline = 'middle';
  for (let c = 32; c < 128; c++) o2.fillText(String.fromCharCode(c), ((c - 32) % 16) * 30 + 15, Math.floor((c - 32) / 16) * 48 + 25);
  const atlas = device.createTexture({ size: [AW, AH], format: 'rgba8unorm', usage: T.TEXTURE_BINDING | T.COPY_DST | T.RENDER_ATTACHMENT });
  device.queue.copyExternalImageToTexture({ source: oc }, { texture: atlas }, [AW, AH]);

  // ---- streamed map tiles: 256x256 texture array + open-addressing hash (key -> layer) ----
  const NTL = window.matchMedia && window.matchMedia('(pointer: coarse)').matches ? 256 : Math.min(512, device.limits.maxTextureArrayLayers), tileTex = device.createTexture({ size: [256, 256, NTL], format: 'rgba8unorm', usage: T.TEXTURE_BINDING | T.COPY_DST | T.RENDER_ATTACHMENT });
  const thF = new Uint32Array(8192).fill(0xffffffff), thBuf = buf(thF.byteLength, U.STORAGE | U.COPY_DST); device.queue.writeBuffer(thBuf, 0, thF);
  const probeIn = new Float32Array(8), probeBuf = buf(32, U.STORAGE | U.COPY_DST | U.COPY_SRC), probeRd = buf(32, U.MAP_READ | U.COPY_DST);
  const VFC = VF | GPUShaderStage.COMPUTE;
  const MAXDR = 2048, tlF = new Float32Array(MAXDR * 8), tlBuf = buf(tlF.byteLength, U.STORAGE | U.COPY_DST); // per-draw city tile anchors
  const HMN = 128, hmF = new Float32Array(20), hmU = buf(80, U.UNIFORM | U.COPY_DST), hmTex = device.createTexture({ size: [HMN, HMN], format: 'depth32float', usage: T.RENDER_ATTACHMENT | T.COPY_SRC }), hmRd = buf(HMN * HMN * 4, U.MAP_READ | U.COPY_DST); // building height map
  const shF = new Float32Array(20), shBuf = buf(80, U.UNIFORM | U.COPY_DST), shTex = device.createTexture({ size: [2048, 2048], format: 'depth32float', usage: T.RENDER_ATTACHMENT | T.TEXTURE_BINDING }); // sun shadow map
  const wxTex = device.createTexture({ size: [2048, 1024], format: 'rgba8unorm', usage: T.TEXTURE_BINDING | T.COPY_DST }), wx = { t: 0, busy: false, on: false, jd: 0, slot: -1, fade: 0, live: false, fail: 0, nf: 0 }; // live clouds (EUMETSAT)
  function wxProc(bm, backs) { // R: IR brightness now. G: the warmest it has been at this spot at the same hour on the last days = clear sky there. Clouds = colder than that:
    const W = 2048, H = 1024, w = 1024, h = 512, can = (a, b) => typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(a, b) : Object.assign(document.createElement('canvas'), { width: a, height: b }); // works on coasts, deserts and cold plateaus alike
    const px = (im, a, b) => { const c = can(a, b).getContext('2d', { willReadFrequently: true }); c.drawImage(im, 0, 0, a, b); return c.getImageData(0, 0, a, b).data; };
    const d = px(bm, W, H), lo = px(bm, w, h), g = new Float32Array(w * h), t = new Float32Array(w * h);
    for (let k = 0; k < w * h; k++) { const v = lo[k * 4]; g[k] = v > 14 ? v : 255; }
    for (const b of backs) { const e = px(b, w, h); for (let k = 0; k < w * h; k++) { const v = e[k * 4]; if (v > 14 && v < g[k]) g[k] = v; } }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let m = 255; for (let k = -1; k <= 1; k++) m = Math.min(m, g[y * w + ((x + k + w) % w)]); t[y * w + x] = m; } // a pixel of slack for image jitter
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let m = 255; for (let k = -1; k <= 1; k++) m = Math.min(m, t[Math.min(h - 1, Math.max(0, y + k)) * w + x]); g[y * w + x] = m; }
    const out = new Uint8Array(W * H * 4);
    for (let y = 0; y < H; y++) { const fy = Math.min(h - 1.001, Math.max(0, (y + 0.5) / 2 - 0.5)), y0 = fy | 0, ay = fy - y0;
      for (let x = 0; x < W; x++) { const fx = (x + 0.5) / 2 - 0.5, x0 = Math.floor(fx), ax = fx - x0, xa = (x0 + w) % w, xb = (x0 + 1) % w, o = (y * W + x) * 4;
        const bg = (g[y0 * w + xa] * (1 - ax) + g[y0 * w + xb] * ax) * (1 - ay) + (g[(y0 + 1) * w + xa] * (1 - ax) + g[(y0 + 1) * w + xb] * ax) * ay;
        out[o] = d[o]; out[o + 1] = bg > 254 ? 0 : bg; out[o + 3] = 255; } }
    device.queue.writeTexture({ texture: wxTex }, out, { bytesPerRow: W * 4 }, [W, H]);
  }
  function wxFetch(slot, live) { // global IR cloud map, 2048x1024 JPEG (~220 KB), every 3 h back to mid-2021; for "now" ask first which image is the newest (19 KB)
    wx.busy = true; const base = 'https://view.eumetsat.int/geoserver/wms?service=WMS&version=1.3.0';
    const when = live ? fetch(base + '&request=GetCapabilities&namespace=mumi').then((r) => (r.ok ? r.text() : '')).then((x) => { const i = x.indexOf('worldcloudmap_ir108</Name>'), m = i >= 0 && /<Dimension name="time" default="([^"]+)"/.exec(x.slice(i, i + 4000)); return m ? Date.parse(m[1]) : NaN; }).catch(() => NaN) : Promise.resolve((slot - 2440587.5) * 864e5);
    when.then((ms) => { const ok = !isNaN(ms), t = ok ? '&time=' + new Date(ms).toISOString().slice(0, 19) + 'Z' : '';
      const img = (q, sz) => fetch(base + '&request=GetMap&layers=mumi:worldcloudmap_ir108&styles=&crs=EPSG:4326&bbox=-90,-180,90,180&' + sz + '&format=image/jpeg' + q)
        .then((r) => (r.ok && /image/.test(r.headers.get('content-type') || '') ? r.blob() : null)).then((bl) => (bl ? createImageBitmap(bl) : null)).catch(() => null);
      const back = (dd) => (ok ? img('&time=' + new Date(ms - dd * 864e5).toISOString().slice(0, 19) + 'Z', 'width=1024&height=512') : Promise.resolve(null)); // same hour, 1 and 2 days before (~60 KB each)
      return Promise.all([img(t, 'width=2048&height=1024'), back(1), back(2)]).then(([bm, b1, b2]) => {
          if (!bm) { wx.fail = performance.now(); wx.nf++; return; } wx.nf = 0; wxProc(bm, [b1, b2].filter(Boolean));
          if (!wx.on) wx.fade = 0; wx.on = true; wx.slot = live ? -2 : slot; wx.live = live; wx.exact = ok; wx.jd = ok ? ms / 864e5 + 2440587.5 : Date.now() / 864e5 + 2440587.5 - 2.5 / 24;
        }); }).catch(() => { wx.fail = performance.now(); wx.nf++; }).finally(() => { wx.busy = false; wx.t = performance.now(); });
  }
  const agoTxt = (ms) => { const m = Math.max(0, Math.round(ms / 6e4)); return (m >= 60 ? Math.floor(m / 60) + ' h ' : '') + (m % 60) + ' min old'; };
  function wxTick(ei, dt) { // fetch the map for the game's date when time runs slowly; when time races ahead, real clouds fade into simulated ones
    const pn = performance.now(), jn = jdNow(), realNow = Date.now() / 864e5 + 2440587.5, live = jn > realNow - 4 / 24, slot = live ? -2 : Math.floor(jn * 8) / 8;
    if (!wx.busy && Math.abs(TS) <= 60 / 86400 && jn > 2459369.25 && dist(ei) < 60 * sys.list[ei].R && pn - wx.t > 2500 && (!wx.fail || pn - wx.fail > (wx.nf < 4 ? 8000 : 3e5)) && (slot !== wx.slot || (live && pn - wx.t > 18e5))) wxFetch(live ? realNow : slot, live);
    wx.fade = Math.min(1, wx.fade + dt / 1.5); return wx.on ? wx.fade * Math.min(1, Math.max(0, 1 - (Math.abs(jn - wx.jd) - 0.2) / 0.3)) : 0;
  }
  // ---- tropical cyclones: real names and tracks from GDACS (EC JRC / UN OCHA; tracks from JTWC/NHC), this year's storms; labels follow the 6-hourly track at the game time
  const cyc = { ev: [], t: -1e9, busy: false, geo: new Map(), nGeo: 0, fail: 0, act: [] };
  try { const c = JSON.parse(localStorage.getItem('spacetrotter.tc') || 'null'); if (c && Array.isArray(c.ev) && Date.now() - c.ms < 30 * 6e4) { cyc.ev = c.ev; cyc.t = performance.now() - (Date.now() - c.ms); } } catch (e) { /* none yet */ } // GDACS can take a while to answer: reuse a recent list
  const tcJd = (iso) => Date.parse(iso + 'Z') / 864e5 + 2440587.5;
  async function tcList() { cyc.busy = true; try { const r = await fetch('https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH?eventlist=TC'); if (!r.ok) throw new Error(r.status); const j = await r.json(); if (!Array.isArray(j.features)) throw new Error('no list');
      cyc.ev = j.features.map((f) => { const p = f.properties; return { id: p.eventid + '_' + p.episodeid, url: p.url && p.url.geometry, name: String(p.eventname || '').replace(/-\d+$/, '').toLowerCase().replace(/(^|[\s-])\S/g, (c) => c.toUpperCase()), j0: tcJd(p.fromdate), j1: tcJd(p.todate), now: p.iscurrent === 'true' || p.iscurrent === true, y: +p.fromdate.slice(0, 4), m: +p.fromdate.slice(5, 7), ll: f.geometry && f.geometry.coordinates }; }).filter((e) => e.url && isFinite(e.j0));
      cyc.fail = 0; cyc.t = performance.now(); try { localStorage.setItem('spacetrotter.tc', JSON.stringify({ ms: Date.now(), ev: cyc.ev })); } catch (er) { /* private mode */ } } catch (e) { cyc.fail++; cyc.t = performance.now() - 30 * 6e4 + Math.min(30 * 6e4, 2e4 * 2 ** cyc.fail); } finally { cyc.busy = false; } }
  async function tcGeo(e) { const G = { pts: null }; cyc.geo.set(e.id, G); cyc.nGeo++; try { const r = await fetch(e.url); if (!r.ok) throw new Error(r.status); const j = await r.json(), pts = [], cat = [];
      for (const f of j.features || []) { const c = f.properties.Class || '', lb = f.properties.polygonlabel || '';
        let m = /^Point_Polygon_Point_(\d+)$/.exec(c); if (m) { const t = /(\d+)\/(\d+) (\d+):(\d+)/.exec(lb), ring = f.geometry.coordinates[0]; if (!t || !ring) continue; let sx = 0, sy = 0; const lo0 = ring[0][0]; for (const q of ring) { sx += q[0] - lo0 > 180 ? q[0] - 360 : lo0 - q[0] > 180 ? q[0] + 360 : q[0]; sy += q[1]; }
          const mo = +t[2], yr = e.y + (mo < e.m ? 1 : 0); pts[+m[1]] = { j: Date.UTC(yr, mo - 1, +t[1], +t[3], +t[4]) / 864e5 + 2440587.5, lo: sx / ring.length, la: sy / ring.length }; continue; }
        m = /^Line_Line_(\d+)$/.exec(c); if (m) cat[+m[1]] = lb; }
      const P = pts.map((q, i) => q && { ...q, c: cat[i] || cat[i - 1] || 'TS' }).filter(Boolean).sort((a, b) => a.j - b.j); G.pts = P.length ? P : null; if (!G.pts) G.bad = true;
    } catch (er) { G.bad = true; G.retry = performance.now() + 10 * 6e4; } finally { cyc.nGeo--; } }
  function tcTick(ei) { if (ei === undefined || STARS[here].id !== 'sol') { cyc.act.length = 0; return; } const o = ei * 3, R = sys.list[ei].R; if (Math.hypot(cam[0] - pos[o], cam[1] - pos[o + 1], cam[2] - pos[o + 2]) > 60 * R) { cyc.act.length = 0; return; }
    const now = performance.now(), live = Math.abs(jdNow() - Date.now() / 864e5 - 2440587.5) < 1; if (!cyc.busy && now - cyc.t > (live ? 30 : 360) * 6e4) tcList();
    const J = jdNow(); cyc.act.length = 0;
    for (const e of cyc.ev) { if (J < e.j0 - 0.3 || J > e.j1 + 0.6) continue; let G = cyc.geo.get(e.id); if ((!G || (G.bad && G.retry && now > G.retry)) && cyc.nGeo < 2) { tcGeo(e); G = cyc.geo.get(e.id); }
      if (!G || !G.pts) continue; const P = G.pts; if (J < P[0].j - 0.3 || J > P[P.length - 1].j + 0.3) continue; let k = 0; while (k < P.length - 2 && P[k + 1].j < J) k++;
      const a = P[k], b = P[Math.min(k + 1, P.length - 1)], f = b.j > a.j ? Math.max(0, Math.min(1, (J - a.j) / (b.j - a.j))) : 0; let dl = b.lo - a.lo; if (dl > 180) dl -= 360; if (dl < -180) dl += 360;
      const la = a.la + (b.la - a.la) * f, lo = a.lo + dl * f, c = f < 0.5 ? a.c : b.c, lon = ((lo + 540) % 360) - 180;
      const kind = c === 'HU' ? (la > 0 && (lon > 100 || lon < -160) ? 'Typhoon' : la > 0 && lon < -20 ? 'Hurricane' : 'Cyclone') : c === 'TS' ? 'Tropical storm' : c === 'TD' ? 'Tropical depression' : 'Storm';
      cyc.act.push({ name: e.name, kind, la, lo: lon, hu: c === 'HU' }); } }
  // tropical cyclone labels, seen from orbit: a swirl and the storm's name
  function tcHud(s) { const ei = sys.idx.earth; if (ei === undefined || !cyc.act.length || mp.a > 0.5 || gx.a > 0.5) return; const b = sys.list[ei], o = ei * 3, cx = cam[0] - pos[o], cy = cam[1] - pos[o + 1], cz = cam[2] - pos[o + 2], d = Math.hypot(cx, cy, cz), al = (d - b.R) / b.R;
    if (al < 0.01 || al > 25) return; const fa = Math.min(1, (al - 0.01) / 0.02) * Math.min(1, (25 - al) / 8), lh = 14 * s;
    for (const T of cyc.act) { const la = T.la * D2R, lo = T.lo * D2R; qrot(t3, 0, bq, ei * 4, Math.cos(la) * Math.cos(lo), Math.sin(la), -Math.cos(la) * Math.sin(lo)); const hz = (cx * t3[0] + cy * t3[1] + cz * t3[2]) / b.R; if (hz < 1.002) continue;
      const rr = b.R * 1.002; if (!project(t3[0] * rr - cx, t3[1] * rr - cy, t3[2] * rr - cz)) continue; const x = scr[0], y = scr[1]; if (x < 0 || y < 0 || x > W || y > H) continue;
      const a = fa * Math.min(1, (hz - 1.002) * 40) * 0.95, cr = T.hu ? 1 : 1, cg = T.hu ? 0.55 : 0.8, cbb = T.hu ? 0.4 : 0.5, rot = performance.now() / 1000 * (T.la >= 0 ? 1.4 : -1.4); // spins counter-clockwise in the north
      circ(x, y, 4 * s, 1.8 * s, cr, cg, cbb, a); for (let k = 0; k < 2; k++) { let px = x, py = y; for (let i = 1; i <= 8; i++) { const th = rot + k * Math.PI + (T.la >= 0 ? -1 : 1) * i * 0.32, r = (4 + i * 1.6) * s, qx = x + Math.cos(th) * r, qy = y + Math.sin(th) * r; if (i > 1) seg(px, py, qx, qy, cr, cg, cbb, a * (1 - i / 10), 1.8 * s); px = qx; py = qy; } }
      ts((T.kind + ' ' + T.name).toUpperCase()); tout(x + 20 * s, y - 8 * s, lh, cr, cg, cbb, a, 0); } }
  // ---- local weather: the user's pick (clear/cloudy/rain/storm/snow) over one spot, or the real current weather there (Open-Meteo) ----
  const WXP = { clear: [0, 0, 0, 0], cloudy: [0.5, 0, 0, 0], rain: [1, 0.8, 0, 0], storm: [1, 1, 0, 1], snow: [1, 0, 0.85, 0] };
  const lw = { mode: 'real', dir: [0, 1, 0], on: 0, p: [0, 0, 0, 0], k: 0, up: [0, 1, 0], flash: 0, low: 0, bolt: null, next: 0, hold: -1, nf: 0, real: null, rt: 0, rbusy: false, rat: null, here: false };
  function shipEF() { // ship position over Earth: Earth-fixed unit vector, height above the sphere (game m), world-space up
    const eb = sys.idx.earth; if (eb === undefined || ship.ref !== eb) return null; const q = eb * 4, dx = ship.off[0], dy = ship.off[1], dz = ship.off[2], d = Math.hypot(dx, dy, dz); // ship.off: exact, same frame as the Earth's rotation
    tq[0] = -bq[q]; tq[1] = -bq[q + 1]; tq[2] = -bq[q + 2]; tq[3] = bq[q + 3]; qrot(t3, 0, tq, 0, dx / d, dy / d, dz / d); return { v: [t3[0], t3[1], t3[2]], alt: d - sys.list[eb].R, up: [dx / d, dy / d, dz / d] };
  }
  function realWx(c, cc) { // WMO weather code -> cover, rain, snow, storm
    let rain = 0, snow = 0, storm = 0, cover = (cc || 0) / 100;
    if ((c >= 51 && c <= 67) || (c >= 80 && c <= 82)) rain = [51, 56, 61, 80].includes(c) ? 0.35 : [53, 57, 63, 81].includes(c) ? 0.65 : 1;
    if ((c >= 71 && c <= 77) || c === 85 || c === 86) snow = c === 71 || c === 85 || c === 77 ? 0.45 : c === 73 ? 0.7 : 1;
    if (c >= 95) { rain = 1; storm = 1; } if (c === 45 || c === 48) cover = Math.max(cover, 0.85);
    if (rain || snow) cover = Math.max(cover, 0.95); return [cover, rain, snow, storm];
  }
  const sm2 = (x) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
  const PULSE = [[0, 0.07, 1], [0.13, 0.19, 0.6], [0.32, 0.4, 0.85], [0.55, 0.6, 0.3]]; // a stroke flickers: several return strokes down the same channel
  const pulseAt = (t) => { for (const [a, b, v] of PULSE) if (t >= a && t < b) return v * (1 - 0.5 * (t - a) / (b - a)); return 0; };
  function lwBolt(dt, se) { // storm lightning near you: every 5-20 s, some hit the ground as visible bolts
    const B = lw.bolt; lw.flash = 0;
    if (B) { B.t = lw.hold >= 0 ? lw.hold : B.t + dt; const v = pulseAt(B.t); lw.flash = v * B.f; if (B.t > 0.7) lw.bolt = null; }
    if (lw.k < 0.05 || lw.p[3] < 0.5 || TS === 0) { lw.next = 0; return; }
    if (!lw.next) lw.next = 3 + Math.random() * 6; lw.next -= dt; if (lw.next > 0 || lw.bolt) return; lw.next = 5 + Math.random() * 15;
    const ground = lw.hold >= 0 || Math.random() < 0.6, d = 2500 + Math.random() * 14000, az = Math.random() * 6.2832, up = se.up;
    const ax = Math.abs(up[0]) > 0.8 ? [0, 0, 1] : [1, 0, 0], e1 = [up[1] * ax[2] - up[2] * ax[1], up[2] * ax[0] - up[0] * ax[2], up[0] * ax[1] - up[1] * ax[0]], l1 = Math.hypot(...e1); for (let j = 0; j < 3; j++) e1[j] /= l1;
    const e2 = [up[1] * e1[2] - up[2] * e1[1], up[2] * e1[0] - up[0] * e1[2], up[0] * e1[1] - up[1] * e1[0]], eb = sys.idx.earth, base = [ship.off[0], ship.off[1], ship.off[2]];
    const azz = lw.hold >= 0 ? Math.atan2(fw[0] * e2[0] + fw[1] * e2[1] + fw[2] * e2[2], fw[0] * e1[0] + fw[1] * e1[1] + fw[2] * e1[2]) + (Math.random() - 0.5) * 0.6 : az; // tests: in view
    const at = (h, a, r) => { const out = []; for (let j = 0; j < 3; j++) out.push(base[j] + (e1[j] * Math.cos(a) + e2[j] * Math.sin(a)) * r + up[j] * (h - se.alt)); return out; };
    const top = 4300, pts = [], br = [], OX = []; let ox = 0, oy = 0; const N = 26;
    for (let i = 0; i <= N; i++) { const h = top * (1 - i / N); const j = i % 5 === 0 ? 900 : 380; ox += (Math.random() - 0.5) * j; oy += (Math.random() - 0.5) * j; OX.push([ox, oy]); pts.push(at(h, azz + ox / d, d + oy)); } // jagged: small kinks, now and then a big one
    if (ground) for (let nb = 0; nb < 2; nb++) { const k0 = 3 + ((Math.random() * 9) | 0), s0 = Math.random() < 0.5 ? -1 : 1, b = [pts[k0]]; let [bx, by] = OX[k0]; const n = 5 + ((Math.random() * 5) | 0);
      for (let i = 1; i <= n; i++) { bx += s0 * (120 + Math.random() * 300); by += (Math.random() - 0.5) * 400; b.push(at(top * (1 - (k0 + i * 0.8) / N), azz + bx / d, d + by)); } br.push(b); }
    lw.bolt = { t: 0, f: ground ? Math.min(0.9, 0.25 + 4000 / d) : 0.3, pts: ground ? pts : null, br: ground ? br : null, ref: eb };
    const dl = Math.min(9, d / 1800) + 0.2; setTimeout(() => whoosh(ground ? 3.4 : 2.6, ground ? 220 : 140, 30, Math.min(0.8, (ground ? 0.5 : 0.3) * 6000 / d + 0.1) * lw.k), dl * 1000);
  }
  function lwTick(dt) {
    const se = shipEF(), live = Math.abs(jdNow() - Date.now() / 864e5 - 2440587.5) < 1 / 24, pn = performance.now();
    if (se && lw.mode === 'real' && live && se.alt < 6e4 && !lw.rbusy && (!lw.real || pn - lw.rt > 9e5 || (se.v[0] - lw.real.v[0]) ** 2 + (se.v[1] - lw.real.v[1]) ** 2 + (se.v[2] - lw.real.v[2]) ** 2 > 2.5e-5) && pn - lw.rt > (lw.nf < 3 ? 1e4 : 3e5)) {
      lw.rbusy = true; lw.rt = pn; const la = Math.asin(se.v[1]) / D2R, lo = Math.atan2(-se.v[2], se.v[0]) / D2R, v = se.v.slice();
      fetch('https://api.open-meteo.com/v1/forecast?latitude=' + la.toFixed(2) + '&longitude=' + lo.toFixed(2) + '&current=weather_code,cloud_cover&timezone=UTC').then((r) => (r.ok ? r.json() : null)).then((j) => {
        if (!j || !j.current) { lw.nf++; return; } lw.nf = 0; lw.real = { v, p: realWx(j.current.weather_code, j.current.cloud_cover), code: j.current.weather_code };
      }).catch(() => { lw.nf++; }).finally(() => { lw.rbusy = false; });
    }
    let tgt = 0, P = lw.p;
    if (lw.mode !== 'real') { tgt = 1; P = WXP[lw.mode]; } else if (lw.real && live) { tgt = 1; P = lw.real.p; if (lw.on < 0.02) lw.dir = lw.real.v.slice(); }
    if (lw.mode === 'real' && lw.real && live && lw.on > 0.02 && (lw.dir[0] - lw.real.v[0]) ** 2 + (lw.dir[1] - lw.real.v[1]) ** 2 + (lw.dir[2] - lw.real.v[2]) ** 2 > 1e-8) tgt = 0; // moved on: fade out, then follow
    const a = Math.min(1, dt / 2.5); lw.on += (tgt - lw.on) * a; for (let i = 0; i < 4; i++) lw.p[i] += (P[i] - lw.p[i]) * a;
    lw.k = 0; lw.here = false; lw.day = 1;
    if (se && lw.on > 0.001) { const c = se.v[0] * lw.dir[0] + se.v[1] * lw.dir[1] + se.v[2] * lw.dir[2], sm = (x) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
      const inside = sm((c - 0.987) / 0.008); lw.here = inside > 0.5; lw.k = inside * lw.on * sm((14000 - se.alt) / 9000); lw.up = se.up;
      const si = sys.idx.sun !== undefined ? sys.idx.sun : 0, sx = pos[si * 3] - cam[0], sy = pos[si * 3 + 1] - cam[1], sz = pos[si * 3 + 2] - cam[2], sl = Math.hypot(sx, sy, sz); lw.day = sm(((sx * se.up[0] + sy * se.up[1] + sz * se.up[2]) / sl + 0.1) / 0.35); }
    lw.low = se ? sm2((25000 - se.alt) / 15000) : 0; lwBolt(dt, se);
    if (au.rg) au.rg.gain.setTargetAtTime(lw.k * lw.p[1] * 0.35 * (TS === 0 ? 0 : 1), au.ctx.currentTime, 0.5);
  }
  const auTex = device.createTexture({ size: [360, 181], format: 'r8unorm', usage: T.TEXTURE_BINDING | T.COPY_DST }), aur = { t: 0, busy: false, on: false }; // live aurora (NOAA SWPC Ovation)
  function auroraFetch() { // ~150 KB gzipped; refreshed every 20 min while near Earth
    aur.busy = true; fetch('https://services.swpc.noaa.gov/json/ovation_aurora_latest.json').then((r) => (r.ok ? r.json() : null)).then((j) => {
      if (!j || !Array.isArray(j.coordinates)) return; const a = new Uint8Array(360 * 181);
      for (const c of j.coordinates) { const x = c[0] | 0, y = (c[1] + 90) | 0; if (x >= 0 && x < 360 && y >= 0 && y < 181) a[y * 360 + x] = Math.min(255, c[2] * 2.55); }
      device.queue.writeTexture({ texture: auTex }, a, { bytesPerRow: 360 }, [360, 181]); aur.on = true; aur.when = j['Forecast Time'];
    }).catch(() => {}).finally(() => { aur.busy = false; aur.t = performance.now(); });
  }
  // ---- big real pictures: Milky Way (NASA Deep Star Maps 2020), Jupiter (Cassini PIA07782), clouds (yesterday's VIIRS photo of the whole Earth) ----
  const tiny = (f) => device.createTexture({ size: [1, 1], format: f, usage: T.TEXTURE_BINDING | T.COPY_DST }), smr = device.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', addressModeU: 'repeat' });
  const big = { sky: tiny('rgba8unorm'), jup: tiny('rgba8unorm'), vc: tiny('rg8unorm'), k: [0, 0, 0], st: [0, 0, 0], day: -1, vt: -1e9, busy: false };
  const bmp = (u) => fetch(u, { mode: 'cors' }).then((r) => { if (!r.ok) throw new Error(r.status + ' ' + u.slice(0, 80)); return r.blob(); }).then((b) => createImageBitmap(b, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }));
  const cnv = (w, h) => new OffscreenCanvas(w, h);
  function bigLoad(i, name, url, W0) { if (big.st[i]) return; big.st[i] = 1; // picture -> texture with mip levels (each level drawn at half size)
    bmp(url).then((bm) => { let w = W0, h = W0 / 2, l = 0; const n = Math.floor(Math.log2(W0)) - 3, tx = device.createTexture({ size: [w, h], format: 'rgba8unorm', mipLevelCount: n, usage: T.TEXTURE_BINDING | T.COPY_DST | T.RENDER_ATTACHMENT });
      let prev = bm; for (; l < n; l++) { const c = cnv(w, h), x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(prev, 0, 0, w, h); device.queue.copyExternalImageToTexture({ source: c }, { texture: tx, mipLevel: l }, [w, h]); prev = c; w >>= 1; h >>= 1; }
      const old = big[name]; big[name] = tx; bg0 = mkBg0(); old.destroy(); big.st[i] = 2; bm.close(); }).catch((e) => { console.warn('[SpaceTrotter] picture failed', name, e.message); big.st[i] = 3; }); }
  // clouds = what the daily photo shows on top of the cloud-free Earth. Two satellites pass 50 min apart: the Sun's glitter on the sea is in a different place in each, so the darker of the two is glint-free
  const vcUrl = (lay, w, day) => `https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi?SERVICE=WMS&REQUEST=GetMap&VERSION=1.3.0&LAYERS=${lay}&STYLES=&CRS=EPSG:4326&BBOX=-90,-180,90,180&WIDTH=${w}&HEIGHT=${w / 2}&FORMAT=image/jpeg` + (day ? '&TIME=' + new Date(day * 864e5).toISOString().slice(0, 10) : '');
  const cloudBody = () => { // runs in a worker
    onmessage = async ({ data: { U, W0 } }) => { try { const w = 1024, h = 512;
      const bmp = (u) => fetch(u, { mode: 'cors' }).then((r) => { if (!r.ok) throw new Error(r.status + ' ' + u.slice(0, 80)); return r.blob(); }).then((b) => createImageBitmap(b, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }));
      const px = (im, a, b) => { const c = new OffscreenCanvas(a, b).getContext('2d', { willReadFrequently: true }); c.drawImage(im, 0, 0, a, b); return c.getImageData(0, 0, a, b).data; };
      const [A, B, G] = await Promise.all([bmp(U[0]), bmp(U[1]).catch(() => null), bmp(U[2])]);
      const H0 = W0 / 2, a = px(A, W0, H0), al = px(A, w, h), b = B ? px(B, w, h) : al, g = px(G, w, h);
      const mn = (d, k) => Math.min(d[k], d[k + 1], d[k + 2]), N = w * h, land = new Float32Array(N), base = new Float32Array(N), ok = new Float32Array(N), fa = new Float32Array(N), fb = new Float32Array(N), tmp = new Float32Array(N);
      for (let i = 0; i < N; i++) { const q = i * 4, gm = mn(g, q) / 255, L = Math.min(1, Math.max(0, (gm - 0.045) / 0.03)); land[i] = L; base[i] = 0.06 * (1 - L) + (0.1 + 0.76 * gm) * L; ok[i] = Math.max(al[q], al[q + 1], al[q + 2]) > 7 ? 1 : 0; fa[i] = mn(al, q) / 255; fb[i] = mn(b, q) / 255; }
      const pass = (s, r, op) => { for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let v = op ? 9 : 0; for (let k = -r; k <= r; k++) { const u = s[y * w + ((x + k + w) % w)]; if (op) { if (u < v) v = u; } else v += u; } tmp[y * w + x] = op ? v : v / (2 * r + 1); }
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let v = op ? 9 : 0; for (let k = -r; k <= r; k++) { const u = tmp[Math.min(h - 1, Math.max(0, y + k)) * w + x]; if (op) { if (u < v) v = u; } else v += u; } s[y * w + x] = op ? v : v / (2 * r + 1); } };
      pass(fa, 3, 1); pass(fb, 3, 1); pass(fa, 3, 0); pass(fb, 3, 0); pass(ok, 3, 1); pass(ok, 5, 0);
      for (let i = 0; i < N; i++) fa[i] = Math.max(0, fa[i] - Math.min(fa[i], fb[i])) * 1.12 * (1 - land[i]); // smooth light only one satellite sees = glitter
      let lv = new Uint8Array(W0 * H0 * 2); const s = w / W0;
      for (let y = 0; y < H0; y++) { const fy = Math.max(0, Math.min(h - 1.001, (y + 0.5) * s - 0.5)), y0 = fy | 0, ay = fy - y0; for (let x = 0; x < W0; x++) { const fx = (x + 0.5) * s - 0.5, x0 = Math.floor(fx), ax = fx - x0, p = y0 * w + ((x0 + w) % w), q = y0 * w + ((x0 + 1) % w), c0 = (1 - ax) * (1 - ay), c1 = ax * (1 - ay), c2 = (1 - ax) * ay, c3 = ax * ay;
        const lerp = (f) => f[p] * c0 + f[q] * c1 + f[p + w] * c2 + f[q + w] * c3, o = (y * W0 + x), k = o * 4, m = Math.max(0, mn(a, k) / 255 - lerp(fa)), bs = Math.pow(lerp(base) + 0.02, 2.2), v = Math.min(1, Math.max(0, (Math.pow(m, 2.2) - bs) / (0.78 - bs)));
        lv[o * 2] = v * 255; lv[o * 2 + 1] = lerp(ok) * 255; } }
      const out = [], nm = Math.log2(W0) - 4; let cw = W0, ch = H0; for (let l = 0; l < nm; l++) { out.push(lv); const nw = cw >> 1, nh = ch >> 1, nx = new Uint8Array(nw * nh * 2); for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) for (let j = 0; j < 2; j++) { const u = (y * 2 * cw + x * 2) * 2 + j; nx[(y * nw + x) * 2 + j] = (lv[u] + lv[u + 2] + lv[u + cw * 2] + lv[u + cw * 2 + 2] + 2) >> 2; } lv = nx; cw = nw; ch = nh; }
      postMessage({ out }, out.map((x) => x.buffer)); } catch (e) { postMessage({ err: String(e.message || e) }); } }; };
  let cloudW = null;
  function cloudPhoto(day) { big.busy = true; const W0 = tc.on ? 2048 : 4096, w = 1024, t0 = performance.now(), end = () => { big.busy = false; big.vt = performance.now(); }, fail = (m) => { console.warn('[SpaceTrotter] cloud photo failed', m); big.fail = day; end(); };
    if (!cloudW) try { cloudW = new Worker(URL.createObjectURL(new Blob(['(', cloudBody.toString(), ')()'], { type: 'text/javascript' }))); } catch (e) { return fail(e.message); }
    cloudW.onerror = (e) => fail(e.message); cloudW.onmessage = ({ data }) => { if (data.err) return fail(data.err); const t1 = performance.now();
      const tx = device.createTexture({ size: [W0, W0 / 2], format: 'rg8unorm', mipLevelCount: data.out.length, usage: T.TEXTURE_BINDING | T.COPY_DST }); data.out.forEach((lv, l) => device.queue.writeTexture({ texture: tx, mipLevel: l }, lv, { bytesPerRow: (W0 >> l) * 2 }, [W0 >> l, W0 >> (l + 1)]));
      const old = big.vc; big.vc = tx; bg0 = mkBg0(); old.destroy(); big.k[2] = 0; big.day = day; big.st[2] = 2; end(); console.log('[SpaceTrotter] cloud photo', new Date(day * 864e5).toISOString().slice(0, 10), Math.round(performance.now() - t0) + ' ms, of which ' + Math.round(performance.now() - t1) + ' ms in the game thread'); };
    cloudW.postMessage({ U: [vcUrl('VIIRS_NOAA20_CorrectedReflectance_TrueColor', W0, day), vcUrl('VIIRS_NOAA21_CorrectedReflectance_TrueColor', w, day), vcUrl('BlueMarble_NextGeneration', w, 0)], W0 }); }
  function bigTick(dt) { gF[112] = gF[113] = gF[114] = 1; const Q = new URLSearchParams(location.search); if (Q.has('nopics')) return; bigLoad(0, 'sky', './sky/milkyway' + (tc.on ? '_s' : '') + '.jpg', tc.on ? 2048 : 4096);
    const j = sys.idx.jupiter; if (j !== undefined && dist(j) < 400 * sys.list[j].R) bigLoad(1, 'jup', 'https://assets.science.nasa.gov/content/dam/science/psd/photojournal/pia/pia07/pia07782/PIA07782.jpg', tc.on ? 2048 : 4096);
    const e = sys.idx.earth, d = jdNow() - 2440587.5, last = Math.floor(Date.now() / 864e5 - 1.25), day = Math.min(Math.floor(d), last), okD = d < Date.now() / 864e5 + 1.5 && day >= 17567; // photos of whole days, from Feb 2018 on
    if (e !== undefined && okD && !big.busy && day !== big.day && day !== big.fail && Math.abs(TS) <= 60 / 86400 && dist(e) < 60 * sys.list[e].R && performance.now() - big.vt > 2500) cloudPhoto(day);
    for (let i = 0; i < 3; i++) big.k[i] = Math.min(1, big.k[i] + (big.st[i] === 2 ? dt / 1.2 : 0)); gF[108] = big.k[0]; gF[109] = big.k[1]; gF[110] = okD && Math.abs(day - big.day) < 2 ? big.k[2] : 0;
    const eb = sys.idx.earth; let gr = 1, gb = 1, ex = 1; if (eb !== undefined) { const s = sunUp(), hr = dist(eb) / sys.list[eb].R - 1; ex = 1 - 0.36 * Math.max(0, Math.min(1, (hr - 0.004) / 0.04)) * Math.max(0, Math.min(1, (30 - hr) / 20)) * Math.max(0, Math.min(1, (s + 0.25) / 0.35)); const k = 0.65 * Math.max(0, Math.min(1, 1.6 - (dist(eb) / sys.list[eb].R - 1) * 80)) * Math.max(0, Math.min(1, (s - 0.08) / 0.3)); if (k > 0) { const am = 1 / Math.max(0.17, s), tr = Math.exp(-0.088 * am), tg = 0.957 * Math.exp(-0.178 * am), tb = 0.897 * Math.exp(-0.2945 * am); gr = Math.pow(tg / tr, k); gb = Math.pow(tg / tb, k); } }
    gF[112] = gr * ex; gF[113] = ex; gF[114] = gb * ex; } // daylight white balance, as eyes and cameras do: snow and clouds under a high Sun look white, not cream; low suns keep their colour
  const bgl0 = device.createBindGroupLayout({ entries: [
    { binding: 0, visibility: VFC, buffer: {} }, { binding: 1, visibility: VFC, buffer: { type: 'read-only-storage' } },
    { binding: 2, visibility: VF, buffer: { type: 'read-only-storage' } }, { binding: 3, visibility: VF, buffer: { type: 'read-only-storage' } },
    { binding: 4, visibility: VF, texture: {} }, { binding: 5, visibility: VFC, sampler: {} },
    { binding: 6, visibility: VFC, buffer: { type: 'read-only-storage' } }, { binding: 7, visibility: VFC, texture: { viewDimension: '2d-array' } }, { binding: 8, visibility: VF, buffer: { type: 'read-only-storage' } }, { binding: 9, visibility: VF, buffer: {} }, { binding: 10, visibility: VF, buffer: {} }, { binding: 11, visibility: VF, texture: {} }, { binding: 12, visibility: VF, texture: {} }, { binding: 13, visibility: VF, texture: {} }, { binding: 14, visibility: VF, texture: {} }, { binding: 15, visibility: VF, texture: {} }, { binding: 16, visibility: VF, sampler: {} }] });
  const bgl1 = device.createBindGroupLayout({ entries: [
    { binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'unfilterable-float' } },
    { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'depth' } }] });
  const mkBg0 = () => device.createBindGroup({ layout: bgl0, entries: [
    { binding: 0, resource: { buffer: gBuf } }, { binding: 1, resource: { buffer: bBuf } }, { binding: 2, resource: { buffer: iBuf } },
    { binding: 3, resource: { buffer: hBuf } }, { binding: 4, resource: atlas.createView() }, { binding: 5, resource: device.createSampler({ magFilter: 'linear', minFilter: 'linear' }) },
    { binding: 6, resource: { buffer: thBuf } }, { binding: 7, resource: tileTex.createView({ dimension: '2d-array' }) }, { binding: 8, resource: { buffer: tlBuf } }, { binding: 9, resource: { buffer: shBuf } }, { binding: 10, resource: { buffer: hmU } }, { binding: 11, resource: auTex.createView() }, { binding: 12, resource: wxTex.createView() }, { binding: 13, resource: big.sky.createView() }, { binding: 14, resource: big.jup.createView() }, { binding: 15, resource: big.vc.createView() }, { binding: 16, resource: smr }] });
  let bg0 = mkBg0();
  const bglS = device.createBindGroupLayout({ entries: [{ binding: 4, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'depth' } }, { binding: 5, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'comparison' } }] });
  const bglT = device.createBindGroupLayout({ entries: [{ binding: 6, visibility: GPUShaderStage.FRAGMENT, texture: {} }, { binding: 7, visibility: GPUShaderStage.FRAGMENT, sampler: {} }] }), phSmp = device.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });
  const bgS = device.createBindGroup({ layout: bglS, entries: [{ binding: 4, resource: shTex.createView() }, { binding: 5, resource: device.createSampler({ compare: 'less', magFilter: 'linear', minFilter: 'linear' }) }] });
  const plS = device.createPipelineLayout({ bindGroupLayouts: [bgl0, bglS] }), pl0 = device.createPipelineLayout({ bindGroupLayouts: [bgl0] }), pl1 = device.createPipelineLayout({ bindGroupLayouts: [bgl0, bgl1] });

  const PM = { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } };
  const ADD = { color: { srcFactor: 'one', dstFactor: 'one' }, alpha: { srcFactor: 'one', dstFactor: 'one' } };
  const AL = { color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } };
  const HDR = 'rgba16float', DF = 'depth32float';
  const pipe = (vs, fs, format, blend, depth, cull, layout = pl0) => device.createRenderPipeline({ layout,
    vertex: { module: mod, entryPoint: vs }, fragment: { module: mod, entryPoint: fs, targets: [{ format, blend }] },
    primitive: { topology: 'triangle-list', cullMode: cull || 'none' },
    depthStencil: depth ? { format: DF, depthWriteEnabled: depth === 2, depthCompare: depth === 3 ? 'always' : 'greater' } : undefined });
  let hillP = null, hillQ = false; const hillPrep = () => { if (hillQ) return; hillQ = true; // made in the background when photo blocks are first wanted; without it the usual copy draws the hills
    device.createRenderPipelineAsync({ layout: plS, vertex: { module: mod, entryPoint: 'vsB' }, fragment: { module: mod, entryPoint: 'fsB', constants: { HILL: 1 }, targets: [{ format: HDR, blend: PM }] }, primitive: { topology: 'triangle-list', cullMode: 'front' }, depthStencil: { format: DF, depthWriteEnabled: true, depthCompare: 'greater' } }).then((q) => { hillP = q; }).catch(() => {}); };
  const skyP = pipe('vsF', 'fsSky', HDR, undefined, 3), sdfP = pipe('vsS', 'fsS', HDR, undefined, 2, 'front'),
    bodyP = pipe('vsB', 'fsB', HDR, PM, 2, 'front', plS), tailP = pipe('vsS', 'fsT', HDR, ADD, 1, 'front'),
    postP = pipe('vsF', 'fsPost', fmt, undefined, 0, 0, pl1), hudP = pipe('vsH', 'fsH', fmt, AL, 0);
  const bglA = device.createBindGroupLayout({ entries: [{ binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'depth' } }, { binding: 8, visibility: GPUShaderStage.FRAGMENT, texture: {} }] });
  const aaP = pipe('vsF', 'fsAA', fmt, undefined, 0, 0, device.createPipelineLayout({ bindGroupLayouts: [bgl0, bglA] })); let ldrT = null, bgA = null; const ldrAtt = { view: null, clearValue: { r: 0, g: 0, b: 0, a: 1 }, loadOp: 'clear', storeOp: 'store' }, ldrDesc = { colorAttachments: [ldrAtt] };
  const cityP = device.createRenderPipeline({ layout: plS, vertex: { module: mod, entryPoint: 'vsC', buffers: [{ arrayStride: 32, attributes: [
    { shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 1, offset: 12, format: 'float32' }, { shaderLocation: 2, offset: 16, format: 'snorm8x4' }, { shaderLocation: 3, offset: 20, format: 'unorm8x4' }, { shaderLocation: 4, offset: 24, format: 'float16x4' }] }] },
    fragment: { module: mod, entryPoint: 'fsC', targets: [{ format: HDR }] }, primitive: { topology: 'triangle-list', cullMode: 'none' }, depthStencil: { format: DF, depthWriteEnabled: true, depthCompare: 'greater' } });
  const photoP = device.createRenderPipeline({ layout: device.createPipelineLayout({ bindGroupLayouts: [bgl0, bglT] }), vertex: { module: mod, entryPoint: 'vsP', buffers: [{ arrayStride: 20, attributes: [
    { shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 1, offset: 12, format: 'float32x2' }] }] },
    fragment: { module: mod, entryPoint: 'fsP', targets: [{ format: HDR }] }, primitive: { topology: 'triangle-list', cullMode: 'none' }, depthStencil: { format: DF, depthWriteEnabled: true, depthCompare: 'greater' } });
  const mdlP = device.createRenderPipeline({ layout: device.createPipelineLayout({ bindGroupLayouts: [bgl0, bglT] }), vertex: { module: mod, entryPoint: 'vsM', buffers: [{ arrayStride: 24, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 1, offset: 12, format: 'snorm8x4' }, { shaderLocation: 2, offset: 16, format: 'float32x2' }] }] },
    fragment: { module: mod, entryPoint: 'fsM', targets: [{ format: HDR }] }, primitive: { topology: 'triangle-list', cullMode: 'none' }, depthStencil: { format: DF, depthWriteEnabled: true, depthCompare: 'greater' } });
  const mdl = { iss: { url: './models/iss.glb', near: 60000, st: 0 } }, mdlS = device.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', addressModeU: 'repeat', addressModeV: 'repeat', maxAnisotropy: 4 }); let mdlQ = [];
  async function mdlLoad(m) { m.st = 1; // GLB -> one vertex buffer (position, normal, uv) + one textured part per material
    try { const ab = await fetch(m.url).then((r) => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); }), dv = new DataView(ab); if (dv.getUint32(0, true) !== 0x46546c67) throw new Error('not a GLB'); const jl = dv.getUint32(12, true), J = JSON.parse(new TextDecoder().decode(new Uint8Array(ab, 20, jl))), b0 = 28 + jl;
      const acc = (i) => { const a = J.accessors[i], bv = J.bufferViews[a.bufferView], nc = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type], cs = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 }[a.componentType]; return { o: b0 + (bv.byteOffset || 0) + (a.byteOffset || 0), s: bv.byteStride || nc * cs, n: a.count, ct: a.componentType }; };
      const M4 = (nd) => { if (nd.matrix) return nd.matrix; const [x, y, z, w] = nd.rotation || [0, 0, 0, 1], [a, b, c] = nd.scale || [1, 1, 1], t = nd.translation || [0, 0, 0]; return [(1 - 2 * (y * y + z * z)) * a, 2 * (x * y + z * w) * a, 2 * (x * z - y * w) * a, 0, 2 * (x * y - z * w) * b, (1 - 2 * (x * x + z * z)) * b, 2 * (y * z + x * w) * b, 0, 2 * (x * z + y * w) * c, 2 * (y * z - x * w) * c, (1 - 2 * (x * x + y * y)) * c, 0, t[0], t[1], t[2], 1]; };
      const prims = []; let nv = 0; const walk = (i, T) => { const nd = J.nodes[i], W = mat4mul(T, M4(nd)); if (nd.mesh !== undefined) for (const p of J.meshes[nd.mesh].primitives) { if ((p.mode ?? 4) !== 4) continue; const ix = p.indices !== undefined ? acc(p.indices) : null, c = ix ? ix.n : J.accessors[p.attributes.POSITION].count; prims.push({ p, W, ix, c }); nv += c; } for (const k of nd.children || []) walk(k, W); };
      for (const i of J.scenes[J.scene || 0].nodes) walk(i, I4);
      const out = new ArrayBuffer(nv * 24), of = new Float32Array(out), ob = new Int8Array(out), parts = [], texOf = new Map(); let w = 0;
      for (const { p, W, ix, c } of prims) { const P = acc(p.attributes.POSITION), N = p.attributes.NORMAL !== undefined ? acc(p.attributes.NORMAL) : null, V = p.attributes.TEXCOORD_0 !== undefined ? acc(p.attributes.TEXCOORD_0) : null, first = w;
        for (let k = 0; k < c; k++, w++) { const i = ix ? (ix.ct === 5125 ? dv.getUint32(ix.o + k * 4, true) : ix.ct === 5123 ? dv.getUint16(ix.o + k * 2, true) : dv.getUint8(ix.o + k)) : k, a = P.o + i * P.s, x = dv.getFloat32(a, true), y = dv.getFloat32(a + 4, true), z = dv.getFloat32(a + 8, true), o = w * 6;
          of[o] = W[0] * x + W[4] * y + W[8] * z + W[12]; of[o + 1] = W[1] * x + W[5] * y + W[9] * z + W[13]; of[o + 2] = W[2] * x + W[6] * y + W[10] * z + W[14];
          if (N) { const q = N.o + i * N.s, nx = dv.getFloat32(q, true), ny = dv.getFloat32(q + 4, true), nz = dv.getFloat32(q + 8, true), l = 127 / (Math.hypot(W[0], W[1], W[2]) || 1); ob[w * 24 + 12] = (W[0] * nx + W[4] * ny + W[8] * nz) * l; ob[w * 24 + 13] = (W[1] * nx + W[5] * ny + W[9] * nz) * l; ob[w * 24 + 14] = (W[2] * nx + W[6] * ny + W[10] * nz) * l; }
          if (V && V.ct === 5126) { of[o + 4] = dv.getFloat32(V.o + i * V.s, true); of[o + 5] = dv.getFloat32(V.o + i * V.s + 4, true); } }
        const pb = (J.materials && J.materials[p.material] && J.materials[p.material].pbrMetallicRoughness) || {}, ti = pb.baseColorTexture, key = ti ? 't' + J.textures[ti.index].source : 'c' + (pb.baseColorFactor || [0.8, 0.8, 0.8]);
        if (!texOf.has(key)) { let sz = 1, src = null; if (ti) { const im = J.images[J.textures[ti.index].source], bv = J.bufferViews[im.bufferView]; src = await createImageBitmap(new Blob([new Uint8Array(ab, b0 + (bv.byteOffset || 0), bv.byteLength)], { type: im.mimeType })); sz = Math.max(src.width, src.height); }
          const n = Math.floor(Math.log2(sz)) + 1, tx = device.createTexture({ size: [sz, sz], format: 'rgba8unorm-srgb', mipLevelCount: n, usage: T.TEXTURE_BINDING | T.COPY_DST | T.RENDER_ATTACHMENT });
          for (let l = 0, q = sz; l < n; l++, q = Math.max(1, q >> 1)) { const cv = cnv(q, q), x = cv.getContext('2d'); if (src) x.drawImage(src, 0, 0, q, q); else { const f = (pb.baseColorFactor || [0.8, 0.8, 0.8]).map((v) => Math.round(255 * Math.pow(v, 1 / 2.2))); x.fillStyle = `rgb(${f[0]},${f[1]},${f[2]})`; x.fillRect(0, 0, q, q); } device.queue.copyExternalImageToTexture({ source: cv }, { texture: tx, mipLevel: l }, [q, q]); }
          texOf.set(key, device.createBindGroup({ layout: bglT, entries: [{ binding: 6, resource: tx.createView() }, { binding: 7, resource: mdlS }] })); }
        parts.push({ first, count: c, bg: texOf.get(key) }); }
      m.buf = device.createBuffer({ size: out.byteLength, usage: U.VERTEX | U.COPY_DST }); device.queue.writeBuffer(m.buf, 0, out); m.parts = parts; m.st = 2; console.log('[SpaceTrotter] model', m.url, nv / 3 + ' triangles');
    } catch (e) { console.warn('[SpaceTrotter] model failed', m.url, e.message); m.st = 3; } }
  const shadowP = device.createRenderPipeline({ layout: pl0, vertex: { module: mod, entryPoint: 'vsCS', buffers: [{ arrayStride: 32, attributes: [
    { shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 1, offset: 12, format: 'float32' }, { shaderLocation: 4, offset: 24, format: 'float16x4' }] }] },
    primitive: { topology: 'triangle-list', cullMode: 'none' }, depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less', depthBias: 2, depthBiasSlopeScale: 2 } });
  const hmPipe = (vs, stride, attrs) => device.createRenderPipeline({ layout: pl0, vertex: { module: mod, entryPoint: vs, buffers: [{ arrayStride: stride, attributes: attrs }] }, primitive: { topology: 'triangle-list', cullMode: 'none' }, depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less' } });
  const hmCityP = hmPipe('vsCH', 32, [{ shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 1, offset: 12, format: 'float32' }, { shaderLocation: 4, offset: 24, format: 'float16x4' }]);
  const hmPhotoP = hmPipe('vsPH', 20, [{ shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 1, offset: 12, format: 'float32x2' }]);
  const hmAtt = { view: hmTex.createView(), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store' }, hmDesc = { colorAttachments: [], depthStencilAttachment: hmAtt };
  const shAtt = { view: null, depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store' }, shDesc = { colorAttachments: [], depthStencilAttachment: shAtt };
  const bglP = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } }] });
  const probeP = device.createComputePipeline({ layout: device.createPipelineLayout({ bindGroupLayouts: [bgl0, device.createBindGroupLayout({ entries: [] }), bglP] }), compute: { module: mod, entryPoint: 'csProbe' } });
  const bgP = device.createBindGroup({ layout: bglP, entries: [{ binding: 0, resource: { buffer: probeBuf } }] });

  // ---- render targets (recreated only on resize) ----
  let W = 0, H = 0, hdrT, depT, bg1, outT = null, dyn = 0, dynT = 0, dynDrop = 99, fAvg = 1 / 60; const PHONE = Math.max(1, Math.min(1.5, (window.devicePixelRatio || 1) * 0.6));
  const arrivals = () => { if (!sys) return; const k = 1 / Math.sin(0.425 * Math.min(65 * D2R, 2 * Math.atan((Math.tan(32.5 * D2R) * W) / H))); // distance in radii
    for (const b of sys.list) if (b.sphere) b.arrive = Math.max(b.type === 'star' ? 2.6 : 0, k, b.box > 1.2 ? b.box * 1.6 * Math.max(1, k / 2.6) : 0) * b.R; }; // rings and wide air need more room
  const resize = () => {
    if (!dyn) dyn = tc.on ? 1 / PHONE : 1; const dpr = opts.renderScale || (tc.on ? PHONE : Math.min(window.devicePixelRatio || 1, 2)) * dyn; // dyn = adaptive resolution
    const w = Math.max(1, Math.round(canvas.clientWidth * dpr)), h = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (hcv) { const k = Math.min(window.devicePixelRatio || 1, 3), hw = Math.max(1, Math.round(canvas.clientWidth * k)), hh = Math.max(1, Math.round(canvas.clientHeight * k)); if (hcv.width !== hw || hcv.height !== hh) { hcv.width = hw; hcv.height = hh; } }
    if (w === W && h === H) return;
    W = canvas.width = w; H = canvas.height = h; arrivals();
    if (hdrT) { hdrT.destroy(); depT.destroy(); outT && outT.destroy(); }
    if (opts.offscreen) outT = device.createTexture({ size: [W, H], format: fmt, usage: T.RENDER_ATTACHMENT | T.COPY_SRC }); // headless test path
    hdrT = device.createTexture({ size: [W, H], format: HDR, usage: T.RENDER_ATTACHMENT | T.TEXTURE_BINDING });
    depT = device.createTexture({ size: [W, H], format: DF, usage: T.RENDER_ATTACHMENT | T.TEXTURE_BINDING });
    colorAtt.view = hdrT.createView(); depthAtt.view = depT.createView();
    ldrT && ldrT.destroy(); ldrT = device.createTexture({ size: [W, H], format: fmt, usage: T.RENDER_ATTACHMENT | T.TEXTURE_BINDING }); ldrAtt.view = ldrT.createView(); bgA = device.createBindGroup({ layout: bglA, entries: [{ binding: 1, resource: depthAtt.view }, { binding: 8, resource: ldrAtt.view }] });
    bg1 = device.createBindGroup({ layout: bgl1, entries: [{ binding: 0, resource: colorAtt.view }, { binding: 1, resource: depthAtt.view }] });
  };

  // ---- GPU timestamps: per-frame slot in a big resolve buffer (benchmark) + periodic HUD readback ----
  const NSLOT = 16384;
  let qs = null, resBuf = null, rdBuf = null, rdBusy = false, gpuMs = 0;
  if (hasTS) {
    qs = device.createQuerySet({ type: 'timestamp', count: 2 });
    resBuf = buf(NSLOT * 256, U.QUERY_RESOLVE | U.COPY_SRC);
    rdBuf = buf(NSLOT * 256, U.MAP_READ | U.COPY_DST);
  }
  const colorAtt = { view: null, clearValue: { r: 0, g: 0, b: 0, a: 1 }, loadOp: 'clear', storeOp: 'store' };
  const depthAtt = { view: null, depthClearValue: 0, depthLoadOp: 'clear', depthStoreOp: 'store' };
  const finalAtt = { view: null, clearValue: { r: 0, g: 0, b: 0, a: 1 }, loadOp: 'clear', storeOp: 'store' };
  const sceneDesc = { colorAttachments: [colorAtt], depthStencilAttachment: depthAtt };
  const finalDesc = { colorAttachments: [finalAtt] };
  if (hasTS) { sceneDesc.timestampWrites = { querySet: qs, beginningOfPassWriteIndex: 0 }; finalDesc.timestampWrites = { querySet: qs, endOfPassWriteIndex: 1 }; }
  const cmdArr = [null];

  // ---- simulation state (all f64, preallocated) ----
  const pos = new Float64Array(MAXB * 3), bq = new Float64Array(MAXB * 4), tq = new Float64Array(4), t3 = new Float64Array(3);
  const ship = { ref: 0, off: new Float64Array(3), vel: new Float64Array(3), q: new Float64Array([0, 0, 0, 1]), w: new Float64Array(3), thrust: 0 };
  const cam = new Float64Array(3), camQ = new Float64Array(4), abs = new Float64Array(3), dq = new Float64Array(4), sq = new Float64Array(4);
  const rt = new Float64Array(3), up = new Float64Array(3), fw = new Float64Array(3), scr = new Float64Array(3);
  const order = new Int32Array(MAXB), odist = new Float64Array(MAXB), slotOf = new Int32Array(MAXB);
  const astr = new Float64Array(MAXI * 8);
  let sys = null, wxW = 0, nAst = 0, simT = 0, target = 1, tgtT = 9, cruise = false, cruiseV = 0, warpVis = 0, thirdPerson = false, showHelp = true, keysH = 0, lastDist = 0, closing = 0;
  let capReq = null, capBusy = false;
  // ---- tile streaming (only network use; procedural surface stays as fallback/offline) ----
  const TRK = (l, z, x, y) => `https://trek.nasa.gov/tiles/${l}/1.0.0/default/default028mm/${z}/${y}/${x}.png`;
  const TSRC = [(z, x, y) => `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2023_3857/default/g/${z}/${y}/${x}.jpg`, // Sentinel-2 cloudless (EOX), ~10 m/px
    (z, x, y) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`,
    (z, x, y) => z > 8 ? TRK('Moon/EQ/Kaguya_TCortho_Mosaic_Global_4096ppd', z, x, y) : `https://trek.nasa.gov/tiles/Moon/EQ/LRO_WAC_Mosaic_Global_303ppd_v02/1.0.0/default/default028mm/${z}/${y}/${x}.jpg`,
    (z, x, y) => z > 7 ? `https://astro.arcgis.com/arcgis/rest/services/OnMars/CTX/MapServer/tile/${z - 1}/${y >> 1}/${x >> 1}` : `https://trek.nasa.gov/tiles/Mars/EQ/Mars_Viking_MDIM21_ClrMosaic_global_232m/1.0.0/default/default028mm/${z}/${y}/${x}.jpg`,
    (z, x, y) => `https://trek.nasa.gov/tiles/Moon/EQ/LRO_LOLA_DEM_Global_128ppd_v04/1.0.0/default/default028mm/${z}/${y}/${x}.png`, // LOLA DEM, 8-bit grey: -9100..10800 m
    (z, x, y) => `https://trek.nasa.gov/tiles/Mars/EQ/mola128_mola64_merge_90Nto90S_SimpleC_clon0/1.0.0/default/default028mm/${z}/${y}/${x}.png`, // MOLA DEM, 8-bit grey: -7090..7127 m, everything higher is cut off (reliefUpload puts the volcano tops back)
    (z, x, y) => { const s = 40075016.686 / (1 << z), x0 = -20037508.343 + x * s, y1 = 20037508.343 - y * s; // Helsinki orthophoto via WMS (transparent outside the city)
      return `https://kartta.hel.fi/ws/geoserver/avoindata/wms?service=WMS&version=1.1.1&request=GetMap&layers=avoindata:Ortoilmakuva_2025_5cm&styles=&srs=EPSG:3857&bbox=${x0.toFixed(3)},${(y1 - s).toFixed(3)},${(x0 + s).toFixed(3)},${y1.toFixed(3)}&width=256&height=256&format=image/vnd.jpeg-png&transparent=true`; },
    (z, x, y) => `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_Black_Marble/default/2016-01-01/GoogleMapsCompatible_Level8/${z}/${y}/${x}.png`,
    (z, x, y) => `https://trek.nasa.gov/tiles/Mercury/EQ/Mercury_MESSENGER_MDIS_Basemap_BDR_Mosaic_Global_166m/1.0.0/default/default028mm/${z}/${y}/${x}.jpg`,
    (z, x, y) => TRK('Io/EQ/Io_GalileoSSI_Voyager_Global_Mosaic_ClrMerge_1km', z, x, y), (z, x, y) => TRK('Europa/EQ/20150218_europa_global_map_20000x10000', z, x, y), (z, x, y) => TRK('Ganymede/EQ/Ganymede_Voyager_GalileoSSI_Global_ClrMosaic_1435m', z, x, y)]; // MESSENGER MDIS global mosaic, ~230 m/px at z7
  const TZM = [13, 12, 10, 12, 5, 5, 16, 8, 7, 4, 5, 4], WK = { mercury: 8, io: 9, europa: 10, ganymede: 11 }, tKey = new Uint32Array(NTL).fill(0xffffffff), tUse = new Int32Array(NTL), tmap = new Map();
  let tRoom = 0, tFly = 0, thDirty = false, tilesSeen = false;
  const tileLoad = (k, kind, z, x, y) => {
    tFly++; tmap.set(k, -1);
    const ac = new AbortController(), to = setTimeout(() => ac.abort(), 20000); // a hung request must not hold a download slot forever
    fetch(TSRC[kind](z, x, y), { mode: 'cors', signal: ac.signal }).then((r) => { if (!r.ok) throw new Error(r.status); return r.blob(); }).finally(() => clearTimeout(to))
      .then((bl) => createImageBitmap(bl, ...(kind === 3 && z > 7 ? [(x & 1) * 256, (y & 1) * 256, 256, 256] : []), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })).then((bm) => kind === 5 && !mTop ? marsTops().then(() => bm) : bm).then((bm) => {
        tFly--; if (dead) { bm.close(); return; } let sl = -1, old = Infinity;
        for (let i = 0; i < NTL; i++) { if (tKey[i] === 0xffffffff) { sl = i; break; } if (tUse[i] < old) { old = tUse[i]; sl = i; } }
        if (sl < 0 || (tKey[sl] !== 0xffffffff && frame - tUse[sl] < 4)) { bm.close(); tmap.delete(k); return; } // cache full of visible tiles: drop this one, ask again later
        if (tKey[sl] !== 0xffffffff) { tmap.delete(tKey[sl]); tKey[sl] = 0xffffffff; hashRebuild(); } // unlink the old tile BEFORE its slot is overwritten
        tKey[sl] = k; tUse[sl] = frame; tmap.set(k, sl); tilesSeen = true;
        if (kind === 4 || kind === 5) reliefUpload(bm, sl, kind, z, x, y); else { device.queue.copyExternalImageToTexture({ source: bm }, { texture: tileTex, origin: [0, 0, sl] }, [256, 256]); if (kind === 1 && z > 6 && z < 12) eNote(bm, k, z, x, y); } bm.close(); hashRebuild(); // link the new tile only after its pixels are queued
      }).catch(() => { tFly--; if (ac.signal.aborted) tmap.delete(k); else tmap.set(k, -2); }); // timed out: asked again later; failed/offline: never retried, procedural fallback stays
  };
  // relief tiles (LOLA / MOLA colour-shaded altimetry): decode hue -> height once on the CPU, fill shadowed pixels, smooth JPEG blocks, upload as 16-bit (R,G)
  const rcv = new OffscreenCanvas(256, 256), rcx = rcv.getContext('2d', { willReadFrequently: true }), rh = new Float32Array(65536), rtmp = new Float32Array(65536), rbuf = new Uint8Array(262144);
  // the tops of the Martian volcanoes, which that map cuts off at 7,127 m: 4 x 4 degree blocks from NASA's MOLA grid (public/mars/tops.dat, 24 samples per degree, 8 m steps)
  let mTop = null, mTopP = null; const marsTops = () => mTopP || (mTopP = fetch('./mars/tops.dat').then((r) => { if (!r.ok) throw new Error('tops ' + r.status); return new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(); }).then((ab) => {
    const h = new Uint16Array(ab, 0, 4), nb = h[1], n = h[2], N = nb * n * n, id = new Uint16Array(ab, 8, nb), lo = new Uint8Array(ab, 8 + nb * 2, N), hi = new Uint8Array(ab, 8 + nb * 2 + N, N), H = new Float32Array(N), at = new Map(); if (h[0] !== 0x4d54) throw new Error('tops format');
    for (let b = 0, i = 0; b < nb; b++) { at.set(id[b], b * n * n); let row = 0; for (let y = 0; y < n; y++) { let v = 0; for (let x = 0; x < n; x++, i++) { const z = lo[i] | (hi[i] << 8), d = (z >> 1) ^ -(z & 1); v = x ? v + d : (row += d); H[i] = 5000 + v * 8; } } }
    mTop = { n, p: h[3], at, H }; }).catch(() => { setTimeout(() => { mTopP = null; }, 30000); }));
  const topAt = (la, lo) => { const c = ((lo + 180) % 360 + 360) % 360, bx = Math.floor(c / 4), by = Math.floor((90 - la) / 4), o = mTop.at.get(by * 90 + bx); if (o === undefined) return -1; // height in metres, -1 where no volcano is
    const x = (c - bx * 4) * mTop.p, y = (90 - la - by * 4) * mTop.p, x0 = Math.min(mTop.n - 2, x | 0), y0 = Math.min(mTop.n - 2, y | 0), fx = x - x0, fy = y - y0, i = o + y0 * mTop.n + x0, H = mTop.H;
    return (H[i] * (1 - fx) + H[i + 1] * fx) * (1 - fy) + (H[i + mTop.n] * (1 - fx) + H[i + mTop.n + 1] * fx) * fy; };
  const eRel = new Map(), eNote = (bm, k, z, x, y) => { // lowest and highest ground (2nd and 98th percentile, m above the sea) of a height tile of Earth
    rcx.imageSmoothingEnabled = false; rcx.clearRect(0, 0, 32, 32); rcx.drawImage(bm, 0, 0, 32, 32); const d = rcx.getImageData(0, 0, 32, 32).data, h = new Float32Array(1024); rcx.imageSmoothingEnabled = true;
    for (let i = 0; i < 1024; i++) h[i] = Math.max(0, d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768); h.sort(); const w = 1 / (1 << z);
    eRel.delete(k); eRel.set(k, [x * w, y * w, w, h[20], h[1003], z]); if (eRel.size > 3000) eRel.delete(eRel.keys().next().value); };
  const eRise = (la, lo) => { // how much the ground rises within 15 km of a place on Earth (radians)
    const u = lo / 6.2831853 + 0.5, v = 0.5 - Math.log(Math.tan(0.7853982 + la / 2)) / 6.2831853, q = 15 / (40075 * Math.max(0.05, Math.cos(la))); let a = 1e9, b = -1e9, c = null; // tiles of 20 to 40 km; smaller ones would count towers as hills
    for (const t of eRel.values()) { if (u > t[0] - q && u < t[0] + t[2] + q && v > t[1] - q && v < t[1] + t[2] + q) { if (t[5] > 9) { a = Math.min(a, t[3]); b = Math.max(b, t[4]); } else if ((!c || t[5] > c[5]) && u >= t[0] && u < t[0] + t[2] && v >= t[1] && v < t[1] + t[2]) c = t; } } return b >= a ? b - a : c ? c[4] - c[3] : 0; };
  function reliefUpload(bm, sl, kind, z, tx, ty) {
    rcx.clearRect(0, 0, 256, 256); rcx.drawImage(bm, 0, 0, 256, 256); const d = rcx.getImageData(0, 0, 256, 256).data;
    for (let i = 0; i < 65536; i++) { const r = d[i * 4] / 255, g = d[i * 4 + 1] / 255, b = d[i * 4 + 2] / 255, mx = Math.max(r, g, b), dl = mx - Math.min(r, g, b);
      rh[i] = d[i * 4 + 3] < 180 ? -1 : r; } // 8-bit grey DEM (r = height 0..1 over the body's range); masked pixels are unknown and get filled
    for (let pass = 0; pass < 12; pass++) { let left = 0; rtmp.set(rh); // fill unknown pixels from known neighbours
      for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) { const i = y * 256 + x; if (rh[i] >= 0) continue; let s = 0, n = 0;
        if (x > 0 && rh[i - 1] >= 0) { s += rh[i - 1]; n++; } if (x < 255 && rh[i + 1] >= 0) { s += rh[i + 1]; n++; } if (y > 0 && rh[i - 256] >= 0) { s += rh[i - 256]; n++; } if (y < 255 && rh[i + 256] >= 0) { s += rh[i + 256]; n++; }
        if (n) rtmp[i] = s / n; else left++; } rh.set(rtmp); if (!left) break; }
    for (let i = 0; i < 65536; i++) if (rh[i] < 0) rh[i] = 0.5;
    const at = (a, o, s, k) => k < 0 ? 2 * a[o] - a[o - k * s] : k > 255 ? 2 * a[o + 255 * s] - a[o + (510 - k) * s] : a[o + k * s]; // past the edge the slope goes on, or neighbouring tiles would end at different heights (a false cliff)
    for (let it = 0; it < 2; it++) { // separable box blur, radius 3: removes 8x8 JPEG blocking and hue jitter
      for (let y = 0; y < 256; y++) { const o = y * 256; let a = 0; for (let x = -3; x <= 3; x++) a += at(rh, o, 1, x); for (let x = 0; x < 256; x++) { rtmp[o + x] = a / 7; a += at(rh, o, 1, x + 4) - at(rh, o, 1, x - 3); } }
      for (let x = 0; x < 256; x++) { let a = 0; for (let y = -3; y <= 3; y++) a += at(rtmp, x, 256, y); for (let y = 0; y < 256; y++) { rh[y * 256 + x] = a / 7; a += at(rtmp, x, 256, y + 4) - at(rtmp, x, 256, y - 3); } } }
    if (kind === 5) { const w = 180 / (1 << z); for (let y = 0, i = 0; y < 256; y++) for (let x = 0; x < 256; x++, i++) { const g = rh[i]; let h = g * 14217.5 - 7090.7; // grey -> metres
        if (g > 0.93 && mTop) { const t = topAt(90 - (ty + (y + 0.5) / 256) * w, -180 + (tx + (x + 0.5) / 256) * w); if (t > 0) { const k = Math.min(1, (g - 0.93) / 0.04); h += (t - h) * k; } } // above about 6,130 m the map gives way to the grid
        rh[i] = (h + 8200) / 29400; } }
    for (let i = 0; i < 65536; i++) { const v = Math.round(Math.min(1, Math.max(0, rh[i])) * 65535); rbuf[i * 4] = v >> 8; rbuf[i * 4 + 1] = v & 255; rbuf[i * 4 + 2] = 0; rbuf[i * 4 + 3] = 255; }
    device.queue.writeTexture({ texture: tileTex, origin: [0, 0, sl] }, rbuf, { bytesPerRow: 1024, rowsPerImage: 256 }, [256, 256, 1]);
  }
  const want = (kind, z, x, y) => { const k = kind >= 8 ? ((2 << 30) | (z << 26) | ((y + 2048 + 256 * (kind - 8)) << 13) | x) >>> 0 : kind === 7 ? ((3 << 30) | ((z < 8 ? 8 + z : 15) << 26) | ((z < 8 ? y : y + 4096) << 13) | x) >>> 0 : (kind >= 4 ? ((kind - 2) << 30) | (z << 26) | ((y + 4096) << 13) | x : (kind << 30) | (z << 26) | (y << 13) | x) >>> 0, v = tmap.get(k); if (v === undefined) { if (tFly < 20 && tRoom > 0) { tRoom--; tileLoad(k, kind, z, x, y); } } else if (v >= 0) tUse[v] = frame; };
  const wantH = (z, x, y) => { const lx = x - (HOR.x14 << (z - 14)), ly = y - (HOR.y14 << (z - 14)); if (lx < 0 || ly < 0) return; // Helsinki photo tiles share the hash: z 14/15 -> kind 0 slots 14/15, z 16..18 -> kind 1 slots 13..15
    const k = (((z >= 16 ? 1 : 0) << 30) | ((z >= 16 ? z - 3 : z) << 26) | (ly << 13) | lx) >>> 0, v = tmap.get(k); if (v === undefined) { if (tFly < 12) tileLoad(k, 6, z, x, y); } else if (v >= 0) tUse[v] = frame; };
  const helZmax = () => tc.on ? 17 : 18;
  function helTiles(lat, lon, an) { const la = lat / D2R, lo = lon / D2R; if (la < HOR.s - 0.01 || la > HOR.n + 0.01 || lo < HOR.w - 0.02 || lo > HOR.e + 0.02) return;
    const zt = Math.min(helZmax(), Math.floor(Math.log2((2 * Math.PI) / (256 * an * gF[43] * 1.5))));
    for (let z = 14; z <= zt; z++) { const n = 1 << z, u = ((lon + Math.PI) / (2 * Math.PI)) * n, v = ((1 - Math.log(Math.tan(lat) + 1 / Math.cos(lat)) / Math.PI) / 2) * n;
      const xa = Math.floor(((HOR.w + 180) / 360) * n), xb = Math.floor(((HOR.e + 180) / 360) * n), ya = HOR.y14 << (z - 14), yb = Math.floor(((1 - Math.log(Math.tan(HOR.s * D2R) + 1 / Math.cos(HOR.s * D2R)) / Math.PI) / 2) * n);
      const r = z === zt ? 2 : 1; for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { const x = Math.floor(u) + dx, y = Math.floor(v) + dy; if (x >= xa && x <= xb && y >= ya && y <= yb) wantH(z, x, y); } } }
  function helFrame() { // camera ground point on Earth -> uniforms for the precise photo lookup (hrel in the shader)
    gF[67] = 0; const eb = sys.idx.earth; if (eb === undefined) return; const o = eb * 3, q = eb * 4, R0 = sys.list[eb].R, dc = dist(eb); if (dc - R0 > R0 * 0.02) return;
    tq[0] = -bq[q]; tq[1] = -bq[q + 1]; tq[2] = -bq[q + 2]; tq[3] = bq[q + 3]; qrot(t3, 0, tq, 0, (cam[0] - pos[o]) / dc, (cam[1] - pos[o + 1]) / dc, (cam[2] - pos[o + 2]) / dc);
    const la = Math.asin(Math.max(-1, Math.min(1, t3[1]))), lo = Math.atan2(-t3[2], t3[0]); if (la / D2R < HOR.s - 0.05 || la / D2R > HOR.n + 0.05 || lo / D2R < HOR.w - 0.1 || lo / D2R > HOR.e + 0.1) return;
    const sa = Math.sin(la), ca = Math.cos(la), so = Math.sin(lo), co = Math.cos(lo), h = dc / R0 - 1;
    gF[64] = t3[0] * h; gF[65] = t3[1] * h; gF[66] = t3[2] * h; gF[67] = helZmax(); gF[68] = -so; gF[69] = 0; gF[70] = -co; gF[71] = sa; gF[72] = -sa * co; gF[73] = ca; gF[74] = sa * so; gF[75] = ca;
    gF[76] = t3[0]; gF[77] = t3[1]; gF[78] = t3[2]; gF[79] = 0; const Z = 1 << 18;
    gF[80] = (((lo + Math.PI) / (2 * Math.PI)) * Z - (HOR.x14 << 4)) * 256; gF[81] = (((1 - Math.log(Math.tan(la) + 1 / ca) / Math.PI) / 2) * Z - (HOR.y14 << 4)) * 256; gF[82] = 1 / ca; gF[83] = sa / ca; }
  const lodQ = new Int32Array(6144), lodV = new Float64Array(3);
  function lodTiles(kind, eq, zmax, i, d, fine, budget) { // walk down from the whole globe and split every visible tile whose pixels would look bigger than screen pixels (coarse first). t3 = direction to the camera, tq = into the body's frame
    const b = sys.list[i], dn = d / b.R, an = Math.max(dn - 1, 1e-6), hor = dn > 1 ? Math.acos(1 / dn) : 0.02, half = Math.atan(Math.hypot(gF[19], gF[23])), PIx = Math.PI; let a = 0, e = 0;
    qrot(lodV, 0, tq, 0, fw[0], fw[1], fw[2]); for (let r = 0; r < (eq ? 2 : 1); r++) { lodQ[e++] = 0; lodQ[e++] = r; lodQ[e++] = 0; }
    while (a < e && budget > 0) { const z = lodQ[a++], x = lodQ[a++], y = lodQ[a++], n = 1 << z, w = (eq ? PIx : 2 * PIx) / n;
      const la1 = eq ? PIx / 2 - y * w : Math.atan(Math.sinh(PIx * (1 - (2 * y) / n))), la0 = eq ? la1 - w : Math.atan(Math.sinh(PIx * (1 - (2 * (y + 1)) / n))), la = (la0 + la1) / 2, lo = (x + 0.5) * w - PIx, cl = Math.cos(la), px = cl * Math.cos(lo), py = Math.sin(la), pz = -cl * Math.sin(lo);
      const rad = Math.hypot((la1 - la0) / 2, (w / 2) * (la0 * la1 < 0 ? 1 : Math.max(Math.cos(la0), Math.cos(la1)))), near = Math.max(0, Math.acos(Math.max(-1, Math.min(1, px * t3[0] + py * t3[1] + pz * t3[2]))) - rad); if (near > hor + 0.03) continue; // behind the horizon
      const far = Math.max(an, Math.sqrt(Math.max(0, dn * dn + 1 - 2 * dn * Math.cos(near)))), vx = px - t3[0] * dn, vy = py - t3[1] * dn, vz = pz - t3[2] * dn, vl = Math.hypot(vx, vy, vz);
      if (z > 1 && vl > rad && Math.acos(Math.max(-1, Math.min(1, (vx * lodV[0] + vy * lodV[1] + vz * lodV[2]) / vl))) - Math.asin(rad / vl) > half + 0.04) continue; // out of view
      want(kind, z, x, y); budget--; const tilt = Math.sqrt(Math.max(0.12, Math.min(1, (dn * Math.cos(near) - 1) / far)));
      if (z < zmax && ((w / 256) * (eq ? 1 : cl)) * tilt > fine * gF[43] * far && e < 6100) for (let k = 0; k < 4; k++) { lodQ[e++] = z + 1; lodQ[e++] = x * 2 + (k & 1); lodQ[e++] = y * 2 + (k >> 1); } } }
  function tiles() { // LOD request set: whole globe at low zoom + 3x3 window per level around the sub-camera point
    tRoom = -tFly; for (let i = 0; i < NTL; i++) if (tKey[i] === 0xffffffff || frame - tUse[i] > 6) tRoom++; // places not needed right now: a tile that would have nowhere to go is not even asked for
    let near = -1, nd = Infinity; for (let i = 0; i < sys.n; i++) { const b = sys.list[i]; if (b.def && b.def.surface && b.def.surface.maps && dist(i) / b.R < nd) { nd = dist(i) / b.R; near = i; } }
    for (let pass = 0; pass < 2; pass++) for (let i = 0; i < sys.n; i++) { // nearest mapped body first
      if ((pass === 0) !== (i === near)) continue;
      const b = sys.list[i], mp = b.def && b.def.surface && b.def.surface.maps; if (!mp) continue;
      const eq = mp !== 'earth', ek = mp === 'mars' ? 3 : 2, o = i * 3, d = dist(i), nk = WK[mp] ? 1 : eq ? 2 : 3;
      for (let kk = 0; kk < nk; kk++) { const kind = WK[mp] || (eq ? (kk ? ek : ek + 2) : (kk === 2 ? 7 : kk ? 0 : 1)); // elevation / relief first, Earth: night lights last; Mercury: imagery only
        const pxR = b.R / d / gF[43], zb = i === near ? (eq ? 1 : 2) : pxR < 3 ? -1 : pxR < 90 ? 0 : eq ? 1 : 2; for (let z = 0; z <= zb; z++) { const n = 1 << z; for (let y = 0; y < n; y++) for (let x = 0; x < n * (eq ? 2 : 1); x++) want(kind, z, x, y); }
        if (d > 8 * b.R) continue;
        const cx = cam[0] - pos[o], cy = cam[1] - pos[o + 1], cz = cam[2] - pos[o + 2], q = i * 4;
        tq[0] = -bq[q]; tq[1] = -bq[q + 1]; tq[2] = -bq[q + 2]; tq[3] = bq[q + 3]; qrot(t3, 0, tq, 0, cx / d, cy / d, cz / d);
        const lon = Math.atan2(-t3[2], t3[0]), lat = Math.asin(Math.max(-1, Math.min(1, t3[1]))), an = Math.max((d - b.R) / b.R, 1e-6);
        const zt = Math.min(TZM[kind], Math.floor(Math.log2((eq ? Math.PI : 2 * Math.PI) / (256 * an * gF[43] * 1.5))));
        for (let z = zb + 1; z <= zt; z++) {
          const n = 1 << z, w = eq ? 2 * n : n; let u, v;
          if (eq) { u = ((lon + Math.PI) / Math.PI) * n; v = ((Math.PI / 2 - lat) / Math.PI) * n; }
          else { const la = Math.max(-1.4844, Math.min(1.4844, lat)); u = ((lon + Math.PI) / (2 * Math.PI)) * n; v = ((1 - Math.log(Math.tan(la) + 1 / Math.cos(la)) / Math.PI) / 2) * n; }
          const rr = z === zt - (kind === 1 || kind === 4 || kind === 5 ? 0 : 1) ? 1 : 0; for (let dy = -rr; dy <= rr; dy++) for (let dx = -rr; dx <= rr; dx++) { const y = Math.floor(v) + dy; if (y >= 0 && y < n) want(kind, z, (((Math.floor(u) + dx) % w) + w) % w, y); }
        }
        const hgtK = kind === 1 || kind === 4 || kind === 5; if (kind !== 7 || sunUp() < 0.3) lodTiles(kind, eq, TZM[kind], i, d, hgtK ? 2.6 : 1.42, Math.round((i !== near ? 24 : hgtK ? 64 : kind === 7 ? 40 : 130) * Math.min(1, NTL / 460)));
        if (!eq && kind === 0) helTiles(lat, lon, an);
      }
    }
  }
  function hashRebuild() { thF.fill(0xffffffff); // GPU tile hash, rewritten in queue order with the texture uploads (no frame ever sees a stale slot)
    for (let sl = 0; sl < NTL; sl++) { const k = tKey[sl]; if (k === 0xffffffff) continue; let h = Math.imul(k, 2654435761) >>> 20;
      for (let p = 0; p < 16; p++, h++) { const e = (h & 4095) * 2; if (thF[e] === 0xffffffff) { thF[e] = k; thF[e + 1] = sl; break; } } }
    device.queue.writeBuffer(thBuf, 0, thF); }
  // ---- 3D city: real Helsinki buildings (City of Helsinki LOD2 3D Tiles, CC BY 4.0), streamed and placed on the 1/5-scale Earth ----
  // Tiles are plain glTF (positions + normals + feature ids). Each vertex: ECEF -> geodetic -> direction on the game sphere; height above its
  // building's base is kept (scaled like the planet), and the vertex shader puts the base on the same terrain the ground shader draws.
  const CITY_URL = 'https://kartta.hel.fi/3d/datasource-data/16fc3fd5-df6d-4f48-bfd5-9aeee430a02f/tileset.json';
  // real 3D buildings: on by default (menu switch, remembered; ?nocity turns them off, ?city forces them on)
  // Two 3D Tiles sources share one loader: Helsinki's own LOD2 city model and, for the rest of the world, Cesium OSM Buildings (Cesium ion).
  const city = { id: 'hel', on: (() => { if (typeof location === 'undefined' || /[?&]nocity\b/.test(location.search)) return false; if (/[?&]city\b/.test(location.search)) return true; try { return localStorage.getItem('spacetrotter.buildings') !== '0'; } catch (e) { return true; } })(),
    root: null, fly: 0, nT: 0, nV: 0, vis: false, draws: [], n: 0, use: 0, err: 0, q: '', at: null, maxD: 30000, sse: 8, vmax: 3e6,
    active: (la, lo, alt) => alt <= 40000 && Math.abs(la - 1.0503) <= 0.012 && Math.abs(lo - 0.4371) <= 0.024, rootUrl: () => Promise.resolve(CITY_URL), px: () => canvas.clientHeight || H }; // the city's coarser levels are rough simplifications: ask for the fine ones early // within ~70 km of Helsinki, below ~40 km (real)
  let shadowsOn = (() => { if (typeof location !== 'undefined' && /[?&]noshadow\b/.test(location.search)) return false; try { return localStorage.getItem('spacetrotter.shadows') !== '0'; } catch (e) { return true; } })(); // sun shadows from buildings (menu switch, remembered)
  const ION_TOKEN = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJub25jZSI6ImhFZkVzTVF5bzZGN21HQ2EiLCJqdGkiOiJmNjY2MmI2YS0xMjUyLTRjNmQtYjYxZC1lMzMwYzFhMDI3OWIiLCJpZCI6NTUyMDk3LCJzdWIiOiJLbWF0aXEiLCJpc3MiOiJodHRwczovL2FwaS5jZXNpdW0uY29tIiwiYXVkIjoiU3BhY2VUcm90dGVyIiwiaWF0IjoxNzk1MDEwMzc0fQ.qmQMiGtggHCvpO3SH1Nc0u58hRl2eLV1vrCBnoFApLI'; // public browser token, locked to kmatiq.github.io + localhost:5173, assets:read only
  const HEL_POLY = [4545,2952,4529,2975,4382,2953,4295,2978,4226,2920,4015,2880,4049,2864,3963,2820,3903,2857,3877,2799,3788,2778,3738,2783,3724,2764,3425,2698,3446,2592,3540,2566,3599,2488,3523,2459,3432,2447,3358,2372,2914,2452,2824,2497,2875,2593,2880,2713,2766,2755,2534,2760,2507,2783,2471,2777,2379,2880,2328,2850,2209,2893,2088,2878,2057,2861,2007,2865,1956,2814,1836,2796,1755,2699,1781,2677,1732,2644,1605,2682,1559,2728,1565,2762,1475,2785,928,2685,914,2664,773,2603,724,2541,679,2524,643,2539,578,2536,386,2591,347,2585,314,2541,419,2212,514,2250,479,2216,469,2037,428,1958,444,1656,357,1304,-172,1000,1423,-775,3586,-576,3768,935,3943,1469,4204,1997,4014,2182,4044,2299,4266,2394,4231,2428,4271,2451,4409,2463,4375,2563,4335,2566,4273,2611,4326,2625,4348,2720,4433,2718,4509,2735,4523,2757,4441,2783,4471,2785,4473,2830,4439,2849,4539,2896,4456,2935]; // City of Helsinki boundary (Helsinki open data, CC BY 4.0), simplified to ~100 m, as (lon - 24.8, lat - 60) x 1e4
  const inPoly = (P, x, y) => { let c = false; for (let i = 0, j = P.length - 2; i < P.length; j = i, i += 2) { const yi = P[i + 1], yj = P[j + 1]; if ((yi > y) !== (yj > y) && x < ((P[j] - P[i]) * (y - yi)) / (yj - yi) + P[i]) c = !c; } return c; };
  const segX = (ax, ay, bx, by, cx, cy, dx, dy) => { const d = (bx - ax) * (dy - cy) - (by - ay) * (dx - cx); if (!d) return false; const s = ((cx - ax) * (dy - cy) - (cy - ay) * (dx - cx)) / d, u = ((cx - ax) * (by - ay) - (cy - ay) * (bx - ax)) / d; return s >= 0 && s <= 1 && u >= 0 && u <= 1; };
  const rectInPoly = (P, x0, y0, x1, y1) => { const R = [x0, y0, x1, y0, x1, y1, x0, y1]; for (let k = 0; k < 8; k += 2) if (!inPoly(P, R[k], R[k + 1])) return false; // all corners inside, and no boundary edge crosses the rectangle
    for (let i = 0, j = P.length - 2; i < P.length; j = i, i += 2) for (let k = 0; k < 8; k += 2) { const l = (k + 2) % 8; if (segX(P[j], P[j + 1], P[i], P[i + 1], R[k], R[k + 1], R[l], R[l + 1])) return false; } return true; };
  const osm = { id: 'osm', on: typeof location !== 'undefined' && !/[?&]noosm\b/.test(location.search) && location.protocol !== 'file:', root: null, fly: 0, nT: 0, nV: 0, vis: false, use: 0, err: 0, q: '', at: null, maxD: 15000, sse: 10, vmax: 2.5e6,
    active: (la, lo, alt) => alt <= 25000, rootUrl: ionEndpoint, px: () => canvas.clientHeight || H,
    skip: (n) => n.sk ?? (n.sk = rectInPoly(HEL_POLY, (n.bv[0] / D2R - 24.8) * 1e4, (n.bv[1] / D2R - 60) * 1e4, (n.bv[2] / D2R - 24.8) * 1e4, (n.bv[3] / D2R - 60) * 1e4)), // wholly inside Helsinki
    drop: (la, lo) => { const d = la / D2R, g = lo / D2R, hx = (g - 24.8) * 1e4, hy = (d - 60) * 1e4; if (hx > -180 && hx < 4550 && hy > -780 && hy < 2980 && inPoly(HEL_POLY, hx, hy)) return true; // Helsinki has its own, better model
      for (const L of LANDMARKS3D) { const n = (d - L.lat) * 111320, e = (g - L.lon) * 111320 * Math.cos(L.lat * D2R); if (!L.clear || n * n + e * e > 1.2e6) continue; // and where our landmark models stand
        const h = (L.head || 0) * D2R, ch = Math.cos(h), sh = Math.sin(h), x = e * ch - n * sh, y = e * sh + n * ch; for (const b of L.clear) if (x > b[0] && x < b[2] && y > b[1] && y < b[3]) return true; } return false; } };
  const sunUp = () => { const eb = sys.idx.earth; if (eb === undefined) return -1; const o = eb * 3, ex = pos[o] - cam[0], ey = pos[o + 1] - cam[1], ez = pos[o + 2] - cam[2], dc = Math.hypot(ex, ey, ez);
    const sx = gF[32] - ex, sy = gF[33] - ey, sz = gF[34] - ez; return -(sx * ex + sy * ey + sz * ez) / (dc * Math.hypot(sx, sy, sz)); }; // sine of the Sun's height at the camera
  // photorealistic 3D: on by default (menu switch, remembered)
  const g3d = { id: 'g3d', on: (() => { if (typeof location === 'undefined' || location.protocol === 'file:' || /[?&]nog3d\b/.test(location.search)) return false; if (/[?&]g3d\b/.test(location.search)) return true; try { return localStorage.getItem('spacetrotter.g3d') !== '0'; } catch (e) { return true; } })(), photo: true, mf: typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0 && /Android|iPhone|iPad/.test(navigator.userAgent) ? 16 : 28, dec: 0, show: false, t0: 0, busy: false, root: null, fly: 0, nT: 0, nV: 0, texB: 0, vis: false, use: 0, err: 0, q: '', at: null, key: '', session: '', credit: '',
    maxD: 100000, sse: 12, vmax: 3e6, active: (la, lo, alt) => alt <= 12000 && sunUp() > -0.03, rootUrl: g3dEndpoint, px: () => canvas.clientHeight || H, // daylight only: at night the OSM city with lit windows looks better
    fx: (u) => { const s = /[?&]session=([^&]+)/.exec(u); if (s) g3d.session = s[1]; let r = u; if (!/[?&]key=/.test(r)) r += (r.includes('?') ? '&' : '?') + 'key=' + g3d.key; if (g3d.session && !/[?&]session=/.test(r)) r += '&session=' + g3d.session; return r; } };
  async function g3dEndpoint() { const r = await fetch('https://api.cesium.com/v1/assets/2275207/endpoint?access_token=' + ION_TOKEN); if (!r.ok) { ionLimit(g3d, r.status); ionLimit(g3d, r.status); ionLimit(g3d, r.status); throw new Error('ion ' + r.status); } const j = await r.json(); const u = j.options && j.options.url; if (!u) throw new Error('no url'); g3d.key = new URL(u).searchParams.get('key') || ''; return u; } // Google Photorealistic 3D Tiles through Cesium ion
  async function ionEndpoint() { const r = await fetch('https://api.cesium.com/v1/assets/96188/endpoint?access_token=' + ION_TOKEN); if (!r.ok) { ionLimit(osm, r.status); ionLimit(osm, r.status); ionLimit(osm, r.status); throw new Error('ion ' + r.status); } const j = await r.json(); osm.at = j.accessToken; osm.q = j.url.includes('?') ? j.url.slice(j.url.indexOf('?')) : ''; return j.url; }
  function ionLimit(S, st) { // the free Cesium ion plan has a monthly allowance: once it answers 402/403/429 a few times, stop asking (this session) and say so once
    if (st !== 402 && st !== 403 && st !== 429) return; if ((S.lim = (S.lim || 0) + 1) < 3 || S.down) return; S.down = true;
    banner(S === g3d && !osm.down ? 'PHOTOREALISTIC CITIES PAUSED (FREE MONTHLY DATA LIMIT) - SIMPLE 3D BUILDINGS INSTEAD' : '3D BUILDINGS PAUSED UNTIL NEXT MONTH (FREE DATA LIMIT) - SATELLITE VIEW', false); } // calm, not an alarm: everything else works
  const srcFetch = (S, url, again = true) => fetch(url, S.at ? { headers: { Authorization: 'Bearer ' + S.at } } : undefined).then((r) => { // ion asset tokens expire after about an hour: renew once
    if (r.status === 401 && S.at && again) return (S.renew || (S.renew = S.rootUrl().finally(() => { S.renew = null; }))).then(() => srcFetch(S, url, false)); if (!r.ok) { ionLimit(S, r.status); throw new Error(r.status); } return r; });
  const withQ = (u, q) => (q && !u.includes('?') ? u + q : u);
  const boxT = (M, b) => [M[0] * b[0] + M[4] * b[1] + M[8] * b[2] + M[12], M[1] * b[0] + M[5] * b[1] + M[9] * b[2] + M[13], M[2] * b[0] + M[6] * b[1] + M[10] * b[2] + M[14],
    ...[3, 6, 9].flatMap((k) => [M[0] * b[k] + M[4] * b[k + 1] + M[8] * b[k + 2], M[1] * b[k] + M[5] * b[k + 1] + M[9] * b[k + 2], M[2] * b[k] + M[6] * b[k + 1] + M[10] * b[k + 2]])]; // oriented box (centre, 3 half-axes) into ECEF
  const cityNode = (j, base, T, fx, pa) => { const m = j.transform ? mat4mul(T, j.transform) : T, c = j.content && (j.content.uri || j.content.url), add = j.refine ? j.refine === 'ADD' : !!pa, bvj = j.boundingVolume; // refine is inherited when a tile leaves it out
    return { bv: bvj.region || null, box: !bvj.region && bvj.box ? boxT(m, bvj.box) : null, ge: j.geometricError, add, T: m, url: c ? fx(new URL(c, base).href) : null, kind: c ? (/\.json(\?|$)/.test(c) ? 1 : 2) : 0,
      kids: (j.children || []).map((k) => cityNode(k, base, m, fx, add)), st: 0, tile: null, ctr: null }; };
  const geoOf = (X, Y, Z) => { const A = 6378137, E2 = 6.69437999014e-3, B = A * Math.sqrt(1 - E2), EP2 = (A * A - B * B) / (B * B), pp = Math.hypot(X, Y), th = Math.atan2(Z * A, pp * B), st = Math.sin(th), ct = Math.cos(th);
    const la = Math.atan2(Z + EP2 * B * st * st * st, pp - E2 * A * ct * ct * ct), sl = Math.sin(la); return [la, Math.atan2(Y, X), pp / Math.cos(la) - A / Math.sqrt(1 - E2 * sl * sl)]; }; // ECEF -> geodetic (Bowring)
  function mat4mul(a, b) { const r = new Array(16); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k]; r[i * 4 + j] = s; } return r; } // column-major
  const I4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  function srcJson(S, n, url, T) { if (S.fly >= (S.mf || 8)) return; n.st = 1; S.fly++;
    srcFetch(S, url).then((r) => r.json()).then((j) => { const r = cityNode(j.root, url, T, S.fx || ((u) => withQ(u, S.q)), n !== S && n.add); if (n === S) S.root = r; else { n.kids = [r]; n.st = 3; } })
      .catch(() => { S.err++; n.st = 4; n.rt = performance.now() + 30000; }).finally(() => { S.fly--; }); }
  const tileFree = (tl) => { tl.buf.destroy(); if (tl.parts) for (const p of tl.parts) if (p.tex) p.tex.destroy(); };
  const decQ = []; let decT = 0; const decodeSlot = () => new Promise((r) => decQ.push(r)); // tile decodes wait their turn: a few per frame, no hitches when many arrive at once
  function srcTile(S, n) { if (S.fly >= (S.mf || 8) || (S.dec || 0) >= 32) return; n.st = 1; S.fly++; let net = true, open = true; // S.fly: downloads, S.dec: photo blocks downloaded but not yet on the graphics card
    srcFetch(S, n.url).then((r) => r.arrayBuffer()).then((ab) => { net = false; if (S.photo && sys.idx.earth !== undefined) { S.fly--; open = false; S.dec = (S.dec || 0) + 1; return photoWork(ab, n.T).then((r) => (r ? new Promise((ok, no) => upQ.push(() => { try { ok(photoUpload(r)); } catch (e) { no(e); } })) : null)).finally(() => { S.dec--; }); } return decodeSlot().then(() => { const t0 = performance.now(); return cityDecode(ab, n, S).finally(() => { decT += performance.now() - t0; }); }); })
      .then((tl) => { n.tile = tl; n.st = tl ? 3 : 4; if (tl) { n.mpp = tl.mpp; S.nT++; S.nV += tl.n; S.texB = (S.texB || 0) + (tl.bytes || 0); } })
      .catch((e) => { S.err++; n.st = 4; if (net) n.rt = performance.now() + 30000; else if (S.err < 5) console.warn('3D tile skipped:', n.url, e); }) // network trouble: try again in 30 s; a tile we cannot read stays out
      .finally(() => { if (open) S.fly--; }); }
  // Draco-compressed meshes (KHR_draco_mesh_compression, used by the Helsinki model): Google's decoder (public/draco, Apache-2.0), fetched on first need, run in a worker
  let dracoW = null, dracoSeq = 0; const dracoJobs = new Map();
  function dracoBody() { let D = null; const q = []; // runs inside the worker, after the decoder script
    const run = (d) => { try { const dec = new D.Decoder(), m = new D.Mesh(), a = d.bytes, s = dec.DecodeArrayToMesh(a, a.byteLength, m);
        if (!s.ok() || m.ptr === 0) throw new Error(s.error_msg()); const ni = m.num_faces() * 3, np = m.num_points(), out = { id: d.id, attrs: {} };
        let p = D._malloc(ni * 4); dec.GetTrianglesUInt32Array(m, ni * 4, p); out.index = new Uint32Array(D.HEAPF32.buffer, p, ni).slice(); D._free(p); const tr = [out.index.buffer];
        for (const k in d.attrs) { const at = dec.GetAttributeByUniqueId(m, d.attrs[k]); if (!at || !at.ptr) continue; const nv = np * at.num_components(); p = D._malloc(nv * 4);
          dec.GetAttributeDataArrayForAllPoints(m, at, D.DT_FLOAT32, nv * 4, p); out.attrs[k] = new Float32Array(D.HEAPF32.buffer, p, nv).slice(); D._free(p); tr.push(out.attrs[k].buffer); }
        D.destroy(m); D.destroy(dec); self.postMessage(out, tr); } catch (e) { self.postMessage({ id: d.id, err: String((e && e.message) || e) }); } };
    self.onmessage = (e) => { const d = e.data; if (d.wasm) { DracoDecoderModule({ wasmBinary: d.wasm, onModuleLoaded: (m) => { D = m; q.splice(0).forEach(run); } }); return; } if (D) run(d); else q.push(d); }; }
  function dracoDecode(bytes, attrs) {
    if (!dracoW) { const get = (u, k) => fetch(u).then((r) => { if (!r.ok) throw new Error('draco ' + r.status); return r[k](); });
      dracoW = Promise.all([get('./draco/draco_wasm_wrapper_gltf.js', 'text'), get('./draco/draco_decoder_gltf.wasm', 'arrayBuffer')]).then(([js, wasm]) => {
        const w = new Worker(URL.createObjectURL(new Blob([js, '\n;(', dracoBody.toString(), ')();'], { type: 'text/javascript' }))); // own scope: no clash with the decoder's globals
        w.onmessage = (e) => { const j = dracoJobs.get(e.data.id); if (!j) return; dracoJobs.delete(e.data.id); if (e.data.err) j[1](new Error('draco: ' + e.data.err)); else j[0](e.data); };
        w.onerror = () => { for (const j of dracoJobs.values()) j[1](new Error('draco worker failed')); dracoJobs.clear(); }; w.postMessage({ wasm }, [wasm]); return w; }); }
    return dracoW.then((w) => new Promise((res, rej) => { const id = ++dracoSeq; dracoJobs.set(id, [res, rej]); w.postMessage({ id, bytes, attrs }, [bytes.buffer]); }));
  }
  const radOf = (of, st, n) => { let m = 0; for (let i = 0; i < n; i++) { const o = i * st, r = of[o] * of[o] + of[o + 1] * of[o + 1] + of[o + 2] * of[o + 2]; if (r > m) m = r; } return Math.sqrt(m); }; // reach of a tile from its anchor (game m)
  async function cityDecode(ab, n, S) { // glb or b3dm -> interleaved vertex buffer (anchor-relative sphere position f32x3, height above base f32, normal snorm8x4, colour unorm8x4)
    const dv = new DataView(ab); let g0 = 0, rtc = null, top = null;
    if (dv.getUint32(0, true) === 0x6d643362) { const ftj = dv.getUint32(12, true), ftb = dv.getUint32(16, true), btj = dv.getUint32(20, true), btb = dv.getUint32(24, true); // 'b3dm' (3D Tiles 1.0): feature + batch tables, then the glb
      if (ftj) { try { const ft = JSON.parse(new TextDecoder().decode(new Uint8Array(ab, 28, ftj))); if (Array.isArray(ft.RTC_CENTER)) rtc = ft.RTC_CENTER; } catch (e) { /* no centre */ } }
      if (btj) { try { const s = new TextDecoder().decode(new Uint8Array(ab, 28 + ftj + ftb, btj)), a = s.indexOf('"parentIds":['); // OSM batch hierarchy: geometry -> building part -> building (the root, its own parent)
        if (a > 0 && s.indexOf('"parentCounts"') < 0) { const P = JSON.parse(s.slice(a + 12, s.indexOf(']', a) + 1)); // only this array: the whole table (all the OSM tags) would be slow to parse
          top = (i) => { let k = i; for (let c = 0; c < 8 && P[k] !== undefined && P[k] !== k; c++) k = P[k]; return k; }; } } catch (e) { /* no hierarchy */ } } // parts of one building share its ground level, colour and fate
      g0 = 28 + ftj + ftb + btj + btb; }
    if (dv.getUint32(g0, true) !== 0x46546c67 || sys.idx.earth === undefined) return null; const jl = dv.getUint32(g0 + 12, true), J = JSON.parse(new TextDecoder().decode(new Uint8Array(ab, g0 + 20, jl))), b0 = g0 + 20 + jl + 8;
    const acc = (i) => { const a = J.accessors[i], bv = J.bufferViews[a.bufferView], nc = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type], cs = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 }[a.componentType]; return { o: b0 + (bv.byteOffset || 0) + (a.byteOffset || 0), s: bv.byteStride || nc * cs, n: a.count, ct: a.componentType }; };
    const rdI = (a, i) => { const o = a.o + i * a.s; return a.ct === 5126 ? Math.round(dv.getFloat32(o, true)) : a.ct === 5125 ? dv.getUint32(o, true) : a.ct === 5123 ? dv.getUint16(o, true) : dv.getUint8(o); }; // ids and indices
    const f3 = (a) => { if (a.ct !== 5126) throw new Error('unsupported vertex format'); const r = new Float32Array(a.n * 3); for (let i = 0; i < a.n; i++) { const o = a.o + i * a.s; r[i * 3] = dv.getFloat32(o, true); r[i * 3 + 1] = dv.getFloat32(o + 4, true); r[i * 3 + 2] = dv.getFloat32(o + 8, true); } return r; };
    const prims = [], jobs = [];
    for (const nd of J.nodes || []) { if (nd.mesh === undefined) continue; const NM = nd.matrix || I4; // node matrix acts in glTF y-up space, before the y-up -> z-up turn and the tile transform
      for (const p of J.meshes[nd.mesh].primitives) { if ((p.mode ?? 4) !== 4 || p.attributes.POSITION === undefined) continue;
        const fk = p.attributes._FEATURE_ID_0 !== undefined ? '_FEATURE_ID_0' : p.attributes._BATCHID !== undefined ? '_BATCHID' : null, dr = p.extensions && p.extensions.KHR_draco_mesh_compression, pr = { NM };
        if (dr) { const bv = J.bufferViews[dr.bufferView], at = {}; for (const k of ['POSITION', 'NORMAL', fk]) if (k && dr.attributes[k] !== undefined) at[k] = dr.attributes[k];
          jobs.push(dracoDecode(new Uint8Array(ab, b0 + (bv.byteOffset || 0), bv.byteLength).slice(), at).then((r) => { pr.P = r.attrs.POSITION; pr.N = r.attrs.NORMAL || null; pr.F = (fk && r.attrs[fk]) || null; pr.ix = r.index; pr.cnt = r.index.length; }));
        } else { const P = acc(p.attributes.POSITION), ix = p.indices !== undefined ? acc(p.indices) : null; pr.P = f3(P); pr.N = p.attributes.NORMAL !== undefined ? f3(acc(p.attributes.NORMAL)) : null; pr.F = null; pr.ix = null; pr.cnt = ix ? ix.n : P.n;
          if (fk) { const a = acc(p.attributes[fk]); pr.F = new Float32Array(a.n); for (let i = 0; i < a.n; i++) pr.F[i] = rdI(a, i); }
          if (ix) { pr.ix = new Uint32Array(ix.n); for (let k = 0; k < ix.n; k++) pr.ix[k] = rdI(ix, k); } }
        prims.push(pr); } }
    if (jobs.length) await Promise.all(jobs);
    const eb = sys.idx.earth; if (eb === undefined) return null; const Rg = sys.list[eb].R, KS = Rg / 6371008.8; let nv = 0; for (const p of prims) nv += p.cnt;
    if (!nv) return null;
    const lat = new Float64Array(nv), lon = new Float64Array(nv), hh = new Float64Array(nv), fid = new Int32Array(nv), nrm = new Int8Array(nv * 3), M = n.T;
    const A = 6378137, E2 = 6.69437999014e-3, B = A * Math.sqrt(1 - E2), EP2 = (A * A - B * B) / (B * B); let fmax = 0, v = 0, fbase = 0;
    const rx = rtc ? rtc[0] : 0, ry = rtc ? rtc[1] : 0, rz = rtc ? rtc[2] : 0;
    for (const p of prims) { const N3 = p.NM, P = p.P, Nn = p.N, F = p.F, ix = p.ix;
      for (let k = 0; k < p.cnt; k++, v++) { const i = ix ? ix[k] : k, px = P[i * 3], py = P[i * 3 + 1], pz = P[i * 3 + 2];
        const gx = N3[0] * px + N3[4] * py + N3[8] * pz + N3[12], gy = N3[1] * px + N3[5] * py + N3[9] * pz + N3[13], gz = N3[2] * px + N3[6] * py + N3[10] * pz + N3[14];
        const lx = gx + rx, ly = -gz + ry, lz = gy + rz; // glTF y-up -> tile z-up (+ RTC centre)
        const X = M[0] * lx + M[4] * ly + M[8] * lz + M[12], Y = M[1] * lx + M[5] * ly + M[9] * lz + M[13], Z = M[2] * lx + M[6] * ly + M[10] * lz + M[14];
        const pp = Math.hypot(X, Y), th = Math.atan2(Z * A, pp * B), st = Math.sin(th), ct = Math.cos(th), la = Math.atan2(Z + EP2 * B * st * st * st, pp - E2 * A * ct * ct * ct), sl = Math.sin(la);
        lat[v] = la; lon[v] = Math.atan2(Y, X); hh[v] = pp / Math.cos(la) - A / Math.sqrt(1 - E2 * sl * sl);
        const f = F ? fbase + (top ? top(Math.round(F[i])) : Math.round(F[i])) : fbase; fid[v] = f; if (f > fmax) fmax = f;
        if (Nn) { const ax = Nn[i * 3], ay = Nn[i * 3 + 1], az = Nn[i * 3 + 2]; // glTF y-up ECEF axes = the game's body frame
          nrm[v * 3] = Math.round((N3[0] * ax + N3[4] * ay + N3[8] * az) * 127); nrm[v * 3 + 1] = Math.round((N3[1] * ax + N3[5] * ay + N3[9] * az) * 127); nrm[v * 3 + 2] = Math.round((N3[2] * ax + N3[6] * ay + N3[10] * az) * 127); }
      } if (!g0) fbase = fmax + 1; } // a b3dm's batch ids are shared by all its primitives
    const base = new Float64Array(fmax + 1).fill(1e9), cla = new Float64Array(fmax + 1), clo = new Float64Array(fmax + 1), keep = new Uint8Array(fmax + 1).fill(1);
    for (let i = 0; i < nv; i++) { const f = fid[i]; if (hh[i] < base[f]) { base[f] = hh[i]; cla[f] = lat[i]; clo[f] = lon[i]; } }
    let nk = nv; if (S && S.drop) { const sa = new Float64Array(fmax + 1), so = new Float64Array(fmax + 1), sc = new Uint32Array(fmax + 1); // feature centres
      for (let i = 0; i < nv; i++) { const f = fid[i]; sa[f] += lat[i]; so[f] += lon[i]; sc[f]++; }
      for (let f = 0; f <= fmax; f++) if (sc[f] && S.drop(sa[f] / sc[f], so[f] / sc[f])) keep[f] = 0; nk = 0; for (let i = 0; i < nv; i++) if (keep[fid[i]]) nk++; } // whole triangles share a feature, so dropping its vertices keeps the rest intact
    if (!nk) return null;
    const out = new ArrayBuffer(nk * 32), of = new Float32Array(out), ob = new Int8Array(out), ou = new Uint8Array(out), oh = new Uint16Array(out);
    const ca = new Float64Array(fmax + 1), co = new Float64Array(fmax + 1), cc = new Uint32Array(fmax + 1); for (let i = 0; i < nv; i++) { const f = fid[i]; ca[f] += lat[i]; co[f] += lon[i]; cc[f]++; } // building centres: one ground height per building
    for (let f = 0; f <= fmax; f++) if (cc[f]) { ca[f] /= cc[f]; co[f] /= cc[f]; }
    let ax = 0, ay = 0, az = 0; for (let i = 0; i < nv; i++) if (keep[fid[i]]) { const cl = Math.cos(lat[i]); ax += cl * Math.cos(lon[i]); ay += Math.sin(lat[i]); az -= cl * Math.sin(lon[i]); } // anchor: the content's own centre
    { const s = Rg / (Math.hypot(ax, ay, az) || 1); ax *= s; ay *= s; az *= s; }
    for (let i = 0, w = 0; i < nv; i++) { const f = fid[i]; if (!keep[f]) continue; const cl = Math.cos(lat[i]), o = w * 8, k = w * 32; const hr = hh[i] - base[f];
      const px = cl * Math.cos(lon[i]) * Rg, py = Math.sin(lat[i]) * Rg, pz = -cl * Math.sin(lon[i]) * Rg, cb = Math.cos(ca[f]);
      of[o] = px - ax; of[o + 1] = py - ay; of[o + 2] = pz - az;
      oh[w * 16 + 12] = f2h(cb * Math.cos(co[f]) * Rg - px); oh[w * 16 + 13] = f2h(Math.sin(ca[f]) * Rg - py); oh[w * 16 + 14] = f2h(-cb * Math.sin(co[f]) * Rg - pz); // to the building's centre
      of[o + 3] = hr < 0.3 ? -8 * KS : hr * KS; // walls reach 8 m below grade: no gaps where the ground is a little uneven
      ob[k + 16] = nrm[i * 3]; ob[k + 17] = nrm[i * 3 + 1]; ob[k + 18] = nrm[i * 3 + 2];
      const hs = Math.imul((Math.round(cla[f] * 1e5) * 73856093) ^ (Math.round(clo[f] * 1e5) * 19349663), 2654435761) >>> 0; // stable per building (lowest corner), same in every LOD
      ou[k + 20] = hs & 255; ou[k + 21] = (hs >>> 8) & 255; ou[k + 22] = (hs >>> 16) & 255; ou[k + 23] = 0; w++; }
    const gb = device.createBuffer({ size: out.byteLength, usage: U.VERTEX | U.COPY_DST }); device.queue.writeBuffer(gb, 0, out);
    return { buf: gb, n: nk, A: [ax, ay, az], use: 0, rad: radOf(of, 8, nk) };
  }
  // EGM96 geoid height (m) on a 4 degree grid (lat -88..88, lon -180..176), from egm96-universal (MIT): Google's heights are above the ellipsoid, ours above sea level
  const GEOID = "rqrqrrqrstuuvwwyz{~~{zyyxxxy{||xttiiijijjjkmnoruvwxx{~ ¢¡ ¢££¤§¦¤¢£¤¢ |xvtqmllkkhikkjbbcca__dhlqtuyzyz~£¤¥¤¤¦¨ª«­­««ª«ª«ª©©¦¤££¢¢~zwupljfdeehdedd`_\\]^_`acfhknqtx}~¡¥¤¦¨«ª®¯­®¯³²´¸¸´¶µ³²²°«­­ª¦¢~{yvskkheeifgdbdacdeffgilnpsvyz} ¥§§§¤¥¥¥¥¤££¤¤¤¦¨©ª¬­­­®¯´¶·¸¼ÃÀ½»·²¯®«¨¨¢{yuupkikiggedklmnopqstuvwy{}¢¨¯³´¯®¯®­­«ª©¨¨¨©«¯°±³²³´µ¸º»»»»»¹¸µ´°¬¨¢ |yvuurttuuronlpqrtvy{}~¥«¯²²³°®´´¶´«³²°®­­®°´¶·¸»»¾ÀÀ¿¿¾¿½½ºº·³©¥ ~}}{wspoyyz|~£¢­¬°¯¯°¯°±³³­³³´¶·¶¶´´¸»½¾ÁÄÇÇÇÅÃÂÁÀ¿½¶±­¨£~}yy¢¥©¨«ª©¥££¤©­­°²µ·¹º¸¸¸¼¿ÂÃÃÄÉÍÍÌÉÈÄÂÁÄÂº´®©£ ¤©°ª©¨¢ ¤©®³·º¹¶µµ¸¸¼¾¿ÁÇÉÊÊËËÉÄÂÆÁ¼·²­¦ ¨§¢¦¨°®©¨¡¨®´¸·¶´³³¶¹»¾¿¿ÁÊÌÊÊÉÅÀ½¼º¶²­§¡ ¨ª³­¦£¡ ¥©³³¬¬¨ ¨®³¶µ´±¯±´¸º»¾ÀÀÀÄÉÈÅ¿»¹·³¯«¥|||~¡£¨°²®µ¶°¬§¢ ¥ª³µ°¯«¢ §¬°²°°°¯±µ·¹½ºº¼¹ºÀÀÀ»¶µ±¬©¤zwuxwz¤®§¬®´¹½ÂÊº¶¯©¤¡¥«­³·¯­¦ ¤¨«®®­°²µ¶¹½ÁÀ½µ¶±¸µ²´±­ª¦¡{vuw¨«¶»¶»½ÃÇÈÎ·¼±ª¤¡£¦¬«Á¶²©¥¢¦ª¬­¯³¶·¹¾¼½¾¶­§¦ª¥¦¥¦¢{xwxw|¦­·¾ÆÂÄÇÌÎÎÐË½²ª¦¡ ¢¦¬¯Æ¹²§¡¦ª«®±¶µ·¿¸´±ª¤ £ }zsrsw~¡¥´½ÁÍÏÌÎÐÕÓÒÐÒ»³«§£ ¦­±É¼²§¤ª«¬®°³·¸´¬¨}vpqnnpy¢©³·ÀÌÒ×ØÕ×ÚÑßÙÒË´²ª§¥£¥«ÈÇ´¯ ¤¨ª«¬¬­µ²¬¥ ~tlhchhmu}¬¹ÁÅÍÒÜÝÝÜÛÙÞÞØÉÀ¹°¬¨¥¡¢¾½»³© ¥¨ª«©©¬¯³¨yund\\ZZ]dr}¤«µÃËÔÚÜâáàááÚÛ×Ï»¶²¯­ª§¦¢ §ª¶²¨¢©­­­«§¦©¨yvzwrg_VLKOXdtª¹¿ÄËÈÑáåééãâÛÖÏÇÂ¶±°¯¯¬¬«¨¤®ª³«¥¬±°°°ª¦¡urrrf[SHA@GUg}©¶ÁÎ×ÖÙÔêëéïèÞÖÎÇÀ»³±­­®®¯¬©¤¡¬°±¥¤¨«°±±°¯¯¬¦ummi_UK?97ATi¨¸ÇÕØÕæçâæåàÙÙÏÈÂ»·¯¯¬¬­¯­ª¥¡¥¬¹¤}¢§ª®°³·³°¯°¬£shg_UG<74?Uk}¡±¿ÒÙâßæãáßÜÓÒÍÄ½·³­ª©ª­¬¨¤ }{{¢©­§ysv¥«±µ¼À¹¸·´°§jjdTF>:>BUdz¦·ÄÔåÛÞÝÝÙÙÒÌÅ½ºµ±©©©ª©¦£{vtv{¥~morx¦­±º¿½º¶²´¯ª£¢|qeXLDDAET`p«½ÏØÕÔÖÓÄÍÇÂ¾¹µ±¬¥¦¦¨¦£¡|vrpszytapt~£­µ·¼ºº»¶³³¯«©©¥¡zj`TNMKKVbo{¢²ÇÇËÌÏÑÔÂÇ½ºµ°«©¢¢¦§§¦°ztpnrxuccoqx«±µ·¿¿¹¹½º·µ´¬«ª§¥ |{sja][Z_`gny§³½ÂÅÊÏÏÂÂº´­©¦¥¢¥¥¢ ytpory|njjlr|£¬±µºÁÄ¿¹»ÀÁº¹´¬«ª§¦ }yopkgddfgmw~ ¯³»ÃÅÌ»Àº²«¥ ~xsqrszqllopw ¨¯µ¸¹½ÊÅÄÂºº»»¼·²­¬°¨~ron_im|y¨µ½¿ÄÉ¼º°©£|wutu}|skovy¦µ¼ÁÄ¿ÄÆÉÏÑÇ¾»¾»»´©¯³­sp{yw|{|£°»¸ÂÈ»´«¦}ywvw|~}vrty¬ºÇÍÏÍÇÍÍËÌÍÊÉÅ½³º®³·´«ª~|wropt|¢®¹¼ÂÄ´±¨¡|zz}}||{{|}¥±¾ÉÕÙ×ÒÏÌÖÒÑÎÌÊËÀÇÅÄ¾»´¡{wvuf^\\^fgoz¡¬¶·½Ä­²ª£zzy|¦°ºÄÎ×ÞÝÚÖÐÑÌÏÑÏÈÊËÆÁ·¯³¥zxrpmj^ddjpy§²¶¹¼½±§¨¡¡¢¢¡~{yx{ «¹ÂÈÑØßÞÜØÔÓÑÍÌÏËÌÉÄ¿·²ª}{usqkpnors|¥®±µ¶´²³ §¡¢¥¤¦©¨¥¢}ztsrw¢¯¸ÂÍÔÙÜÜÛØÚÖÔÌÊÊÉÅ¿º¶³¬¨¤yuruuvyw|¢§®°²°°²¶ ¦¤¤ ¡£«­¯ª¥§¤ |vroorw¦²½ÇÏØÛÛÜÛÜÕØÔÍÉÇÃ¾·µ²¯­ª¦£~{zyxvvz~¤ª­¬®°°³³¥¦ £¦¨ª­­§«©¨¦¡}ytomort~£¬¶¿ÊÏÔÛÞÝÛÚØÖÔÎËËÂ¹±±­®¬©©¥¢~}~{|~¢¤ª¬¬¯­¬«§¢£££¥¨¨ª­«©¦£~yssvwy|¬³ºÆÐÍÔÖÜßáßÜ×ÒÐÉÈÂ¼¶¯°®­«¨¦¢¡¤§©¨©ª©¨¦££  ¢¤¥§¦£}{|§±·¹ÂÉÎÖ×ÙÙÜÛÙÕÑÏÍÇÇ¼½·³°¯«¨¦¡¢££¤¥¦¤¤ ¥ª¯·¸¾ÃÅÉÎÐÑÓÕÔÓÓÒÑÎÊÇÄ½¶²¯¬¨¥£  ¡    £©¬®°³·¼¾ÀÄÇÊÍÆÄÅÉÊÉÉÉÈÅÃ¼¹µ±®ª¨¥£¡    ¡¡¡¡ ¢¢¡¡ £¡ ¡¤©§§­¬§¦«°µ¹»¾ÀÂÃÁ¾¾½¾ÀÀÀÁÁÁ¿¼º·µ³°®¬ª©§¥£¢¢      ¡¡ ¡¤¥¥¥¦¦¦¦¦§§¦¦§§¨¨©ª««¬­­®¯±²²³´µ¶···¸¹¹¹¸¸¹¹¹¹¹¸¸··¶µ´³²±°¯®­¬«ª©©¨¨¨¨§¨§§¨§¥¥¤¤¥§¦¥¤££££¤©©©©©©ªªªªª««««¬¬¬¬¬­­®®¯¯¯°°±±±°°°¯¯°°°°°°°°°°°¯¯¯¯¯¯¯¯®®®®­­­­¬¬¬¬««««ªª©©©ª«¬­­¬«©©©©©©";
  async function photoPrep(ab, M, GEO, Rg) { // Google photorealistic tile (glb): textured, unlit; vertices on the game's sphere at their own height. Runs in a worker, so it must not use anything from outside
    const dv = new DataView(ab); if (dv.getUint32(0, true) !== 0x46546c67) return null; const jl = dv.getUint32(12, true), J = JSON.parse(new TextDecoder().decode(new Uint8Array(ab, 20, jl))), b0 = 28 + jl, KS = Rg / 6371008.8, r2d = 180 / Math.PI;
    const acc = (i) => { const a = J.accessors[i], bv = J.bufferViews[a.bufferView], nc = { SCALAR: 1, VEC2: 2, VEC3: 3 }[a.type], cs = { 5121: 1, 5123: 2, 5125: 4, 5126: 4 }[a.componentType]; return { o: b0 + (bv.byteOffset || 0) + (a.byteOffset || 0), s: bv.byteStride || nc * cs, n: a.count, ct: a.componentType }; };
    const geoid = (la, lo) => { const fy = Math.min(44, Math.max(0, (la * r2d + 88) / 4)), fx = (lo * r2d + 180) / 4, y0 = Math.min(43, Math.floor(fy)), x0 = Math.floor(fx), ty = fy - y0, tx = fx - x0, G = (y, x) => GEO.charCodeAt(y * 90 + (((x % 90) + 90) % 90)) - 158; return (G(y0, x0) * (1 - tx) + G(y0, x0 + 1) * tx) * (1 - ty) + (G(y0 + 1, x0) * (1 - tx) + G(y0 + 1, x0 + 1) * tx) * ty; };
    const A = 6378137, E2 = 6.69437999014e-3, B = A * Math.sqrt(1 - E2), EP2 = (A * A - B * B) / (B * B), prims = [], imgs = []; let nv = 0, ax = 0, ay = 0, az = 0, nA = 0;
    for (const nd of J.nodes || []) { if (nd.mesh === undefined) continue; const N = nd.matrix || [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
      for (const p of J.meshes[nd.mesh].primitives) { if ((p.mode ?? 4) !== 4 || p.attributes.POSITION === undefined || p.attributes.TEXCOORD_0 === undefined) continue;
        const mt = J.materials && J.materials[p.material], ti = mt && mt.pbrMetallicRoughness && mt.pbrMetallicRoughness.baseColorTexture, img = ti ? J.textures[ti.index].source : undefined; if (img === undefined) continue;
        const P = acc(p.attributes.POSITION), T = acc(p.attributes.TEXCOORD_0); if (P.ct !== 5126) throw new Error('unsupported vertex format'); if (T.ct !== 5126) continue; const G = new Float64Array(P.n * 3); let gN = 0;
        for (let i = 0; i < P.n; i++) { const o = P.o + i * P.s, px = dv.getFloat32(o, true), py = dv.getFloat32(o + 4, true), pz = dv.getFloat32(o + 8, true); // each vertex: tile -> Earth-centred -> lat, lon, height -> game sphere
          const lx = N[0] * px + N[4] * py + N[8] * pz + N[12], lz = N[1] * px + N[5] * py + N[9] * pz + N[13], ly = -(N[2] * px + N[6] * py + N[10] * pz + N[14]), X = M[0] * lx + M[4] * ly + M[8] * lz + M[12], Y = M[1] * lx + M[5] * ly + M[9] * lz + M[13], Z = M[2] * lx + M[6] * ly + M[10] * lz + M[14];
          const pp = Math.hypot(X, Y), th = Math.atan2(Z * A, pp * B), st = Math.sin(th), ct = Math.cos(th), la = Math.atan2(Z + EP2 * B * st * st * st, pp - E2 * A * ct * ct * ct), sl = Math.sin(la), cl = Math.cos(la); if ((i & 63) === 0) gN = geoid(la, Math.atan2(Y, X));
          const r = Rg + (pp / cl - A / Math.sqrt(1 - E2 * sl * sl) - gN) * KS, x = (cl * X / pp) * r, y = sl * r, z = (-cl * Y / pp) * r; G[i * 3] = x; G[i * 3 + 1] = y; G[i * 3 + 2] = z; ax += x; ay += y; az += z; nA++; }
        let ix = null; if (p.indices !== undefined) { const a = acc(p.indices); ix = new Uint32Array(a.n); for (let k = 0; k < a.n; k++) ix[k] = a.ct === 5125 ? dv.getUint32(a.o + k * 4, true) : a.ct === 5123 ? dv.getUint16(a.o + k * 2, true) : dv.getUint8(a.o + k); }
        const cnt = ix ? ix.length : P.n; if (!imgs.includes(img)) imgs.push(img); prims.push({ G, T, ix, cnt, img }); nv += cnt; } }
    if (!nv) return null; ax /= nA; ay /= nA; az /= nA;
    const bms = Promise.all(imgs.map((s) => { const im = J.images[s], bv = J.bufferViews[im.bufferView]; return createImageBitmap(new Blob([new Uint8Array(ab, b0 + (bv.byteOffset || 0), bv.byteLength)], { type: im.mimeType || 'image/jpeg' })); }));
    const out = new Float32Array(nv * 5), parts = []; let w = 0, m2 = 0;
    for (const p of prims) { parts.push({ first: w, count: p.cnt, img: imgs.indexOf(p.img) }); for (let k = 0; k < p.cnt; k++) { const i = p.ix ? p.ix[k] : k, o = w++ * 5, u = p.T.o + i * p.T.s, x = p.G[i * 3] - ax, y = p.G[i * 3 + 1] - ay, z = p.G[i * 3 + 2] - az; out[o] = x; out[o + 1] = y; out[o + 2] = z; out[o + 3] = dv.getFloat32(u, true); out[o + 4] = dv.getFloat32(u + 4, true); m2 = Math.max(m2, x * x + y * y + z * z); } }
    return { out: out.buffer, nv, A: [ax, ay, az], rad: Math.sqrt(m2), parts, bm: await bms, cr: (J.asset && J.asset.copyright) || 'Google' };
  }
  function photoUpload(r) { // a prepared block -> textures and vertex buffer
    let tw = 1, bytes = 0; const tex = r.bm.map((b) => { const t = device.createTexture({ size: [b.width, b.height], format: 'rgba8unorm-srgb', usage: T.TEXTURE_BINDING | T.COPY_DST | T.RENDER_ATTACHMENT });
      device.queue.copyExternalImageToTexture({ source: b }, { texture: t }, [b.width, b.height]); bytes += b.width * b.height * 4; tw = Math.max(tw, b.width, b.height); b.close(); return { t, bg: device.createBindGroup({ layout: bglT, entries: [{ binding: 6, resource: t.createView() }, { binding: 7, resource: phSmp }] }), used: false }; });
    const parts = r.parts.filter((p) => p.count).map((p) => { const x = tex[p.img], q = { first: p.first, count: p.count, tex: x.used ? null : x.t, bg: x.bg }; x.used = true; return q; });
    const buf = device.createBuffer({ size: r.out.byteLength, usage: U.VERTEX | U.COPY_DST }); device.queue.writeBuffer(buf, 0, r.out); return { buf, n: r.nv, A: r.A, use: 0, rad: r.rad, mpp: 2 * r.rad / (sys.list[sys.idx.earth].R / 6371008.8) / tw, ph: true, parts, bytes, cr: r.cr };
  }
  let phW = null, phSeq = 0; const phJobs = new Map(), upQ = []; // background threads for photo blocks, and the finished blocks waiting for the graphics card
  function photoWork(ab, M) { const Rg = sys.list[sys.idx.earth].R;
    if (!phW) { phW = []; try { const u = URL.createObjectURL(new Blob(['const F=', photoPrep.toString(), ';let G="";self.onmessage=(e)=>{const d=e.data;if(d.G){G=d.G;return;}F(d.ab,d.M,G,d.Rg).then((r)=>self.postMessage({id:d.id,r},r?[r.out,...r.bm]:[]),(x)=>self.postMessage({id:d.id,err:String((x&&x.message)||x)}));};'], { type: 'text/javascript' }));
      for (let k = tc.on ? 2 : Math.max(2, Math.min(4, (navigator.hardwareConcurrency || 4) - 2)); k > 0; k--) { const w = new Worker(u); w.postMessage({ G: GEOID }); w.onmessage = (e) => { const j = phJobs.get(e.data.id); if (!j) return; phJobs.delete(e.data.id); if (e.data.err) j[1](new Error(e.data.err)); else j[0](e.data.r); };
        w.onerror = () => { phW = []; for (const j of phJobs.values()) j[1](new Error('photo worker failed')); phJobs.clear(); }; phW.push(w); } } catch (e) { phW = []; } }
    if (!phW.length) return photoPrep(ab, M, GEOID, Rg); // no threads here: do it on the spot
    return new Promise((ok, no) => { const id = ++phSeq; phJobs.set(id, [ok, no]); phW[id % phW.length].postMessage({ id, ab, M, Rg }, [ab]); }); }
  function cityRegionDist(bv, la, lo, alt) { const cla = Math.min(bv[3], Math.max(bv[1], la)), clo = Math.min(bv[2], Math.max(bv[0], lo)), R = 6371008.8;
    const dz = alt > bv[5] ? alt - bv[5] : alt < bv[4] ? bv[4] - alt : 0; return Math.max(1, Math.hypot((la - cla) * R, (lo - clo) * R * Math.cos(la), dz)); }
  let fdt = 1 / 60; // this frame's dt, for tile fades
  const goal = { la: 0, lo: 0, alt: 0, c: [0, 0, 0], f: [0, 0, 0] };
  function apGoal(eb, KS) { // the view at the end of the autopilot's flight, if photo blocks will be shown there
    const m = sys.lm[ap.k]; if (!m || m.bi !== eb) return null; const o = eb * 3, R0 = sys.list[eb].R; goal.alt = ap.a1 / KS; if (goal.alt > 12000) return null; qrot(t3, 0, bq, eb * 4, ap.d1[0], ap.d1[1], ap.d1[2]);
    if (-(t3[0] * pos[o] + t3[1] * pos[o + 1] + t3[2] * pos[o + 2]) / Math.hypot(pos[o], pos[o + 1], pos[o + 2]) < 0) return null; const rl = R0 * (1 + m.elev * m.ek); let l = 0; // night there: no photos
    for (let j = 0; j < 3; j++) { goal.c[j] = ap.d1[j] * (R0 + ap.a1); goal.f[j] = m.dir[j] * rl - goal.c[j]; l += goal.f[j] ** 2; } for (let j = 0; j < 3; j++) goal.f[j] /= Math.sqrt(l); goal.la = Math.asin(ap.d1[1]); goal.lo = Math.atan2(-ap.d1[2], ap.d1[0]); return goal; }
  function srcFrame(S, eb, dc) { // traverse one source's tile tree for this frame: screen-space-error refinement, frustum cull, LRU; adds to the shared city.draws
    S.vis = false; if (!S.on || S.down || !city.on || eb === undefined || gx.a > 0.5 || mp.a > 0.5 || bench.on) return;
    const o = eb * 3, q = eb * 4, R0 = sys.list[eb].R, KS = R0 / 6371008.8; tq[0] = -bq[q]; tq[1] = -bq[q + 1]; tq[2] = -bq[q + 2]; tq[3] = bq[q + 3];
    qrot(t3, 0, tq, 0, (cam[0] - pos[o]) / dc, (cam[1] - pos[o + 1]) / dc, (cam[2] - pos[o + 2]) / dc);
    let la = Math.asin(Math.max(-1, Math.min(1, t3[1]))), lo = Math.atan2(-t3[2], t3[0]), alt = (dc - R0) / KS;
    const near = S.active(la, lo, alt), dest = S.photo && ap.on ? apGoal(eb, KS) : null, now = performance.now(); // dest: where the autopilot will arrive
    if (!near || Math.hypot(la - S.la, (lo - S.lo) * Math.cos(la)) > 8e-4) { S.show = false; S.t0 = 0; } S.la = la; S.lo = lo; /* far up, or a jump of more than 5 km: start over */ S.busy = false; if (!near && !dest && !(S.photo && alt < 20000 && sunUp() > -0.03)) return; if (near && !S.t0) S.t0 = now; S.busy = !!S.photo && near && now - S.t0 < 8000 && S.st !== 4; // busy: on its way, no need for the simple grey buildings
    if (!S.root) { if (S.st === 4 && performance.now() > S.rt) S.st = 0; if (!S.st) { S.st = 1; S.rootUrl().then((u) => { S.st = 0; srcJson(S, S, u, I4); }).catch(() => { S.st = 4; S.rt = performance.now() + 30000 * Math.min(32, 2 ** (S.fails = (S.fails || 0) + 1)); S.err++; }); } return; }
    let sla = Math.sin(la), NN = 6378137 / Math.sqrt(1 - 6.69437999014e-3 * sla * sla), cE = [(NN + alt) * Math.cos(la) * Math.cos(lo), (NN + alt) * Math.cos(la) * Math.sin(lo), (NN * (1 - 6.69437999014e-3) + alt) * sla]; // camera in ECEF (real metres)
    const ndist = (n) => { if (n.bv) return cityRegionDist(n.bv, la, lo, alt); const b = n.box; if (n.hc === undefined) n.hc = geoOf(b[0], b[1], b[2])[2]; const up = S.photo ? Math.max(0, n.hc) : 0, dx = cE[0] - up * Math.cos(la) * Math.cos(lo) - b[0], dy = cE[1] - up * Math.cos(la) * Math.sin(lo) - b[1], dz = cE[2] - up * sla - b[2]; let s = 0; // photo blocks stand twice as high as in reality: a mountain is nearer than its real height says
      for (let k = 3; k < 12; k += 3) { const L = Math.hypot(b[k], b[k + 1], b[k + 2]) || 1, pr = Math.abs((dx * b[k] + dy * b[k + 1] + dz * b[k + 2]) / L) - L; if (pr > 0) s += pr * pr; } return Math.max(1, Math.sqrt(s)); };
    const mD = S === city ? S.maxD : Math.min(S.maxD, Math.max(6000, 1.15 * Math.sqrt(2 * Math.max(alt, 1) * 6371008.8) + 2000)); // no further than just past the horizon (low down that is only a few km)
    if (S.photo) hillPrep(); S.use++; const n0 = city.n, sseK = S.px() / (2 * Math.tan(fov / 2)), hd = Math.atan(Math.hypot(Math.tan(fov / 2) * W / H, Math.tan(fov / 2))), thr = S.sse * (S.k || 1) * (tc.on ? 1.6 : 1);
    const ctr = (n) => { if (!n.ctr) { if (n.box) { const b = n.box, gq = geoOf(b[0], b[1], b[2]), hx = S.photo ? Math.max(0, gq[2]) : 0, rr = R0 + (gq[2] + hx) * KS, cg = Math.cos(gq[0]); n.ctr = [cg * Math.cos(gq[1]) * rr, Math.sin(gq[0]) * rr, -cg * Math.sin(gq[1]) * rr, Math.hypot(Math.hypot(b[3], b[4], b[5]), Math.hypot(b[6], b[7], b[8]), Math.hypot(b[9], b[10], b[11])) * KS + 50 + hx * KS * 0.5]; }
        else { const bv = n.bv, a = (bv[1] + bv[3]) / 2, b = (bv[0] + bv[2]) / 2, ca = Math.cos(a); n.ctr = [ca * Math.cos(b) * R0, Math.sin(a) * R0, -ca * Math.sin(b) * R0, 0.5 * Math.hypot((bv[3] - bv[1]) * R0, (bv[2] - bv[0]) * R0 * ca, (bv[5] - bv[4]) * KS) + 50]; } } return n.ctr; };
    const visible = (n) => { ctr(n);
      qrot(t3, 0, bq, q, n.ctr[0], n.ctr[1], n.ctr[2]); const x = pos[o] + t3[0] - cam[0], y = pos[o + 1] + t3[1] - cam[1], z = pos[o + 2] + t3[2] - cam[2], d = Math.hypot(x, y, z), r = n.ctr[3];
      if (d < r) return true; return Math.acos(Math.max(-1, Math.min(1, (x * fw[0] + y * fw[1] + z * fw[2]) / d))) < hd + Math.asin(Math.min(1, r / d)); };
    const rq = S.rq || (S.rq = []); rq.length = 0; let dNow = 0, gap = mD; // gap: how far away (m, along the ground) the nearest piece of ground without a photo block is
    const miss = (n) => { if (!S.photo || !n.box) { if (S.photo) gap = 0; return; } const b = n.box, h = NN + (n.hc || 0), c = [h * Math.cos(la) * Math.cos(lo), h * Math.cos(la) * Math.sin(lo), (NN * (1 - 6.69437999014e-3) + (n.hc || 0)) * sla]; let s = 0;
      for (let k = 3; k < 12; k += 3) { const L = Math.hypot(b[k], b[k + 1], b[k + 2]) || 1, pr = Math.abs(((c[0] - b[0]) * b[k] + (c[1] - b[1]) * b[k + 1] + (c[2] - b[2]) * b[k + 2]) / L) - L; if (pr > 0) s += pr * pr; } gap = Math.min(gap, Math.sqrt(s)); };
    const blurry = (mpp, d) => mpp > 6 && mpp * sseK / d > 2.5 * (S.k || 1); // photo pixels (m) too big on screen; stretched when the memory budget is tight
    const est = (n) => n.mpp || n.ge * 0.06, poor = (n, d) => S.photo && (est(n) > 60 || blurry(est(n), d)); // a photo block that is not loaded yet: its photo is at least this coarse. Too coarse to be shown: do not even load it
    const want = (n, pri) => { if (n.rt && n.st === 4 && performance.now() > n.rt) { n.st = 0; n.rt = 0; } if (!n.st) { if (S.skip && n.kind && S.skip(n)) n.st = 4; else rq.push([pri, n]); } };
    const sharp = (n, d) => 1e6 + (1e4 * d) / Math.max(n.ge, 0.1); // order of requests for photo blocks: bare ground first (nearest first), then what looks blurriest on screen
    const all = (ks) => { let ok = true; for (const k of ks) if (!ready(k)) ok = false; return ok; }; // every child asked for at once (no short-circuit), so they load in parallel
    const ready = (n) => { if (n.tile) n.tile.use = S.use; if (n.kind === 2) { if (S.photo) { const d = ndist(n); if (!n.tile && n.kids.length && poor(n, d)) return d > mD || !visible(n) || all(n.kids); want(n, sharp(n, d)); return n.st >= 3; } want(n, 1e7 + dNow); return n.st >= 3; } if (n.kind === 1) { if (!n.st || n.st === 4) want(n, S.photo ? 0.9 * sharp(n, ndist(n)) : 5e6 + dNow); return n.st === 4 || (n.st === 3 && all(n.kids)); } return all(n.kids); };
    const pre = (n, depth, lv) => { if (lv < 0 || depth > 40) return; const d = ndist(n); if (d > mD || !visible(n)) return; dNow = d; if (n.tile) n.tile.use = S.use; // look ahead below a tile still waiting for its children: deep tiles near the camera load in parallel, not level by level
      if (n.kind === 1) { if (n.st === 3) n.kids.forEach((k) => pre(k, depth + 1, lv)); else want(n, 0.9e6 + sharp(n, d)); return; } if (n.kind === 2 && !n.st && !poor(n, d)) want(n, 1e6 + sharp(n, d)); if (n.kind !== 2 || n.st === 3 || S.photo) { if (n.kids.length && (n.kind !== 2 || (n.ge * sseK) / d > thr)) n.kids.forEach((k) => pre(k, depth + 1, lv - 1)); } };
    const draw = (n, anc) => { if (n.st === 3 && n.tile && city.n < MAXDR) { const t = n.tile; t.use = S.use;
        if (S.photo) { if (!(t.df >= frame - 1) && (t.mpp > 60 || blurry(t.mpp, dNow))) { miss(n); return false; } // blurrier on screen than the satellite ground under it (Sentinel-2, 10 m): keep the sharp ground until finer tiles arrive; far off, our hazy ground looks better than Google's coarse, haze-free tiles. But a block that is on screen stays until its children are there: no hole
          if (S.show) { if (t.df !== frame - 1) { t.fa = !anc && !(n.sf >= frame - 1) && (n.ms >= frame - 3 || S.of >= frame - 2) ? 0 : 1; } // fade in only where bare ground was on screen a moment ago (or the city has just opened); a replacement, or a block that comes into view as you turn, is there at once
            t.fa = Math.min(1, (t.fa || 0) + fdt * 1.6); t.df = frame; if (t.fa < 1) miss(n); } }
        city.draws[city.n++] = t; return true; } miss(n); n.ms = frame; if (!(S.photo && est(n) > 60)) want(n, dNow + (anc ? 8e5 : 0)); return false; };
    const visit = (n, depth, anc) => { const r = see(n, depth, anc); if (r) n.sf = frame; return r; }, each = (ks, depth, an) => { let r = false; for (const k of ks) if (visit(k, depth, an)) r = true; return r; }; // both say whether anything was drawn there
    const see = (n, depth, anc) => { if (depth > 40) return false; const d = ndist(n); if (d > mD || !visible(n)) return false; const on = !!(n.tile && n.tile.df >= frame - 1), an = anc || on; if (n.tile) n.tile.use = S.use;
      dNow = d; if (n.kind === 1) { if (n.st === 3) return each(n.kids, depth + 1, an); miss(n); want(n, d + (anc ? 2e5 : 0)); return false; }
      const refine = n.kids.length > 0 && (n.kind !== 2 || (n.ge * sseK) / d > thr || (S.photo && blurry(est(n), d))), hold = () => { if (est(n) <= 60) want(n, 8e5 + d); return each(n.kids, depth + 1, an); }, held = S.photo && n.kind === 2 && !n.tile && n.kids.length > 0 && n.sf >= frame - 1; // held: this block is not loaded but finer ones of it are on screen: they stay until it is
      if (!refine) { if (n.kind !== 2) { miss(n); return false; } return held ? hold() : draw(n, anc); }
      if (S.photo && n.kind === 2 && !on && poor(n, d)) return each(n.kids, depth + 1, an); // too coarse to show: straight on to its children, each appears as soon as it is loaded
      const rk = n.add || n.kind !== 2 || all(n.kids); dNow = d; let r = false; if (!rk && held) return hold(); if (n.kind === 2 && (n.add || !rk)) r = draw(n, anc);
      if (rk) return each(n.kids, depth + 1, an) || r; if (S.photo) n.kids.forEach((k) => pre(k, depth + 1, 6)); return r; };
    if (!S.photo || near || !dest) visit(S.root, 0, false);
    if (S.photo) { if (near && !S.show && city.n > n0 && (gap > Math.min(mD * 0.8, 1500 + 3 * alt) || now - S.t0 > 6000)) { S.show = true; S.of = frame; } } // the city opens when the ground around you is covered; until then the satellite picture stays
    { let dv = 0, db = 0; for (let i = n0; i < city.n; i++) { dv += city.draws[i].n; db += city.draws[i].bytes || 0; } const f = Math.max(dv / S.vmax, db / (tc.on ? 2e8 : 4e8)), k = S.k || 1; if (!S.photo) S.k = f > 0.85 ? Math.min(6, k * 1.04) : f < 0.6 ? Math.max(1, k / 1.01) : k; // detail follows the vertex budget
      else { let w = Infinity; for (const x of rq) if (x[0] >= 1e6 && x[0] < w) w = x[0]; const worst = (1e4 * sseK) / Math.max(w - 1e6, 1) / S.sse; S.full = f > 0.85; S.k = f > 1 || (S.full && worst > k * 1.5) ? Math.min(6, k * 1.04) : f < 0.6 ? Math.max(1, k / 1.01) : k; } } // photo blocks: what looks blurriest is loaded first, so just stop when the budget is full. Coarser everywhere only when something still looks much blurrier than the rest
    if (S.photo && near && S.show && !dest && rq.length < 4) { const aD = Math.max(1500, Math.min(6000, 6 * alt)), around = (n, depth) => { if (depth > 40) return; const d = ndist(n); if (d > aD) return; if (n.kind === 1) { if (n.st === 3) n.kids.forEach((k) => around(k, depth + 1)); else want(n, 3e6 + d); return; } // nothing urgent: the simplest blocks all around you, so that turning does not show bare ground
        if (n.kind === 2 && !poor(n, d)) { if (n.tile) n.tile.use = S.use; want(n, 3e6 + d); return; } n.kids.forEach((k) => around(k, depth + 1)); }; around(S.root, 0); }
    if (S.photo && (!S.show || !S.lit)) city.n = n0; S.lit = S.show; // the frame after opening starts the fade
    if (dest) { la = dest.la; lo = dest.lo; alt = dest.alt; sla = Math.sin(la); NN = 6378137 / Math.sqrt(1 - 6.69437999014e-3 * sla * sla); cE = [(NN + alt) * Math.cos(la) * Math.cos(lo), (NN + alt) * Math.cos(la) * Math.sin(lo), (NN * (1 - 6.69437999014e-3) + alt) * sla]; for (const r of rq) r[0] += 5e6; // the autopilot is on its way: first of all, load the view it will arrive at
      const room = (S.texB || 0) < (tc.on ? 1.8e8 : 3.6e8), seen = (n) => { const c = ctr(n), x = c[0] - dest.c[0], y = c[1] - dest.c[1], z = c[2] - dest.c[2], l = Math.hypot(x, y, z); return l < c[3] || Math.acos(Math.max(-1, Math.min(1, (x * dest.f[0] + y * dest.f[1] + z * dest.f[2]) / l))) < hd + Math.asin(Math.min(1, c[3] / l)); };
      const ahead = (n, depth) => { if (depth > 40) return; const d = ndist(n); if (d > 25000 || !seen(n)) return; if (n.kind === 1) { if (n.st === 3) n.kids.forEach((k) => ahead(k, depth + 1)); else want(n, 0.9 * sharp(n, d)); return; }
        const p = n.kind === 2 && poor(n, d); if (n.kind === 2 && !p) { if (n.tile) n.tile.use = S.use; if (room) want(n, sharp(n, d)); } if (n.kids.length && (p || n.kind !== 2 || (n.ge * sseK) / d > thr)) n.kids.forEach((k) => ahead(k, depth + 1)); }; ahead(S.root, 0); }
    S.vis = city.n > n0; S.gap = (gap * 0.95 * KS) / R0; if (S.photo && near && (S.hn = ((S.hn ?? -1) + 1) % 16) === 0) { S.rise = eRise(la, lo); S.hilly = S.rise > (S.hilly ? 300 : 350); }
    if (S.photo && S.vis) { const cc = {}; for (let i = n0; i < city.n; i++) for (const s of (city.draws[i].cr || '').split(';')) { const k = s.trim(); if (k) cc[k] = (cc[k] || 0) + 1; } S.credit = Object.keys(cc).sort((a, b) => cc[b] - cc[a]).join('; '); } // the data credits of what is on screen
    rq.sort((a, b) => a[0] - b[0]); for (let i = 0; i < rq.length && S.fly < (S.mf || 8); i++) { const n = rq[i][1]; if (n.st || (S.photo && S.full && !dest && rq[i][0] >= 1e6)) continue; if (n.kind === 1) srcJson(S, n, n.url, n.T); else srcTile(S, n); }
    const tmax = tc.on ? 2e8 : 4e8; // texture bytes (photorealistic tiles)
    const vload = S.vmax * (S.photo ? 2 : 1), keep = S.photo ? 0.9 : 0.75; if (S.nV > vload || (S.texB || 0) > tmax) { const all = []; const walk = (n) => { if (n.tile) all.push(n); if (n.kind !== 1 || n.st === 3) n.kids.forEach(walk); }; walk(S.root); all.sort((a, b) => a.tile.use - b.tile.use); // evict least recently drawn
      for (const n of all) { if ((S.nV <= vload * keep && (S.texB || 0) <= tmax * keep) || n.tile.use === S.use) break; tileFree(n.tile); S.nV -= n.tile.n; S.texB = (S.texB || 0) - (n.tile.bytes || 0); S.nT--; n.tile = null; n.st = 0; } }
  }
  const hm = { want: false, busy: false, grid: null, frame: null, next: null }, HMS = 32, HMH = 400; // half span and height range (game m)
  function hmFrame() { // top-down ortho view around the ship: the depth buffer becomes the height of whatever is highest there
    hm.want = false; const eb = sys.idx.earth; if (eb === undefined || !city.n || !prValid || prBody !== eb || altT > 120 || bench.on) { hm.grid = null; return; }
    const o = eb * 3, ex = pos[o] - cam[0], ey = pos[o + 1] - cam[1], ez = pos[o + 2] - cam[2], dc = Math.hypot(ex, ey, ez), ux = -ex / dc, uy = -ey / dc, uz = -ez / dc;
    let ax = Math.abs(uy) < 0.9 ? 0 : 1, ay = Math.abs(uy) < 0.9 ? 1 : 0, Xx = ay * uz, Xy = -ax * uz, Xz = ax * uy - ay * ux; const xl = Math.hypot(Xx, Xy, Xz); Xx /= xl; Xy /= xl; Xz /= xl;
    const Yx = uy * Xz - uz * Xy, Yy = uz * Xx - ux * Xz, Yz = ux * Xy - uy * Xx, m = hmF, k = 1 / (2 * HMH), rp = ship.ref * 3, s0 = pos[rp] + ship.off[0], s1 = pos[rp + 1] + ship.off[1], s2 = pos[rp + 2] + ship.off[2], sx = s0 - cam[0], sy = s1 - cam[1], sz = s2 - cam[2]; // centre: the ship (the chase camera can be far behind)
    m[0] = Xx / HMS; m[4] = Xy / HMS; m[8] = Xz / HMS; m[12] = -(sx * Xx + sy * Xy + sz * Xz) / HMS; m[1] = Yx / HMS; m[5] = Yy / HMS; m[9] = Yz / HMS; m[13] = -(sx * Yx + sy * Yy + sz * Yz) / HMS; m[2] = -ux * k; m[6] = -uy * k; m[10] = -uz * k; m[14] = 0.5 + (sx * ux + sy * uy + sz * uz) * k; m[3] = 0; m[7] = 0; m[11] = 0; m[15] = 1;
    device.queue.writeBuffer(hmU, 0, hmF); hm.want = true; hmB([s0, s1, s2], hb2); hm.next = { c: [hb2[0], hb2[1], hb2[2]], X: hmV([Xx, Xy, Xz], hb2), Y: hmV([Yx, Yy, Yz], hb2), U: hmV([ux, uy, uz], hb2) }; }
  const hmB = (P, out) => { const e = sys.idx.earth, o = e * 3, q = e * 4; tq[0] = -bq[q]; tq[1] = -bq[q + 1]; tq[2] = -bq[q + 2]; tq[3] = bq[q + 3]; qrot(out, 0, tq, 0, P[0] - pos[o], P[1] - pos[o + 1], P[2] - pos[o + 2]); return out; }; // absolute -> Earth body frame (follows its orbit and spin)
  const hmV = (v, out) => { const q = sys.idx.earth * 4; tq[0] = -bq[q]; tq[1] = -bq[q + 1]; tq[2] = -bq[q + 2]; tq[3] = bq[q + 3]; qrot(out, 0, tq, 0, v[0], v[1], v[2]); return [out[0], out[1], out[2]]; };
  const hb1 = new Float64Array(3), hb2 = new Float64Array(3);
  const hmTop = (P0, r) => { const P = hmB(P0, hb1); const G = hm.grid, F = hm.frame; if (!G || !F) return -Infinity; const dx = P[0] - F.c[0], dy = P[1] - F.c[1], dz = P[2] - F.c[2]; // highest geometry (along up, from the map centre) within r game m of P
    const x = (dx * F.X[0] + dy * F.X[1] + dz * F.X[2]) / HMS, y = (dx * F.Y[0] + dy * F.Y[1] + dz * F.Y[2]) / HMS, tx = Math.round((x * 0.5 + 0.5) * HMN - 0.5), ty = Math.round((0.5 - y * 0.5) * HMN - 0.5), rr = Math.ceil((r / HMS) * HMN * 0.5);
    let best = -Infinity; for (let j = -rr; j <= rr; j++) for (let i = -rr; i <= rr; i++) { const a = tx + i, b = ty + j; if (a < 0 || b < 0 || a >= HMN || b >= HMN) continue; const z = G[b * HMN + a]; if (z < 1) best = Math.max(best, (0.5 - z) * 2 * HMH); }
    return best; };
  function shadowFrame() { // sun shadow map over the city around the camera (buildings cast onto ground and each other)
    shF[16] = 0; shF[17] = g3d.gap || 0; const eb = sys.idx.earth; shF[18] = g3d.vis ? (g3d.hilly ? 0.4 : 1) : 0; /* 1: flat country, our ground is a plain backdrop; 0.4: hills, our own mountains stand just below the photo blocks and fill every gap */ shF[19] = eb === undefined ? -1 : slotOf[eb]; if (eb === undefined || !city.n || !shadowsOn || g3d.vis) { device.queue.writeBuffer(shBuf, 0, shF); return; }
    const o = eb * 3, ex = pos[o] - cam[0], ey = pos[o + 1] - cam[1], ez = pos[o + 2] - cam[2], dc = Math.hypot(ex, ey, ez), R0 = sys.list[eb].R, alt = Math.max(0, dc - R0);
    const ux = -ex / dc, uy = -ey / dc, uz = -ez / dc; let sx = gF[32] - ex, sy = gF[33] - ey, sz = gF[34] - ez; const sl = Math.hypot(sx, sy, sz); sx /= sl; sy /= sl; sz /= sl;
    if (sx * ux + sy * uy + sz * uz < 0.02 || alt > R0 * 0.003) { device.queue.writeBuffer(shBuf, 0, shF); return; } // sun down, or too high for building shadows to show
    const rs = Math.min(Math.max(alt * 2.5 + 40, 60), 360); let fx = gF[24], fy = gF[25], fz = gF[26]; const fu = fx * ux + fy * uy + fz * uz; fx -= ux * fu; fy -= uy * fu; fz -= uz * fu; const fl = Math.hypot(fx, fy, fz) || 1;
    let cx = -ux * alt + (fx / fl) * rs * 0.55, cy = -uy * alt + (fy / fl) * rs * 0.55, cz = -uz * alt + (fz / fl) * rs * 0.55;
    let ax = Math.abs(sy) < 0.9 ? 0 : 1, ay = Math.abs(sy) < 0.9 ? 1 : 0; let Xx = ay * sz - 0 * sy, Xy = 0 * sx - ax * sz, Xz = ax * sy - ay * sx; const xl = Math.hypot(Xx, Xy, Xz); Xx /= xl; Xy /= xl; Xz /= xl;
    const Yx = sy * Xz - sz * Xy, Yy = sz * Xx - sx * Xz, Yz = sx * Xy - sy * Xx, tx = (2 * rs) / 2048;
    for (const [vx, vy, vz] of [[Xx, Xy, Xz], [Yx, Yy, Yz]]) { const k = (cx - ex) * vx + (cy - ey) * vy + (cz - ez) * vz, d = k - Math.round(k / tx) * tx; cx -= vx * d; cy -= vy * d; cz -= vz * d; } // snap to texels in an Earth-fixed frame: no shimmer
    const m = shF, cX = cx * Xx + cy * Xy + cz * Xz, cY = cx * Yx + cy * Yy + cz * Yz, cS = cx * sx + cy * sy + cz * sz, k4 = 1 / (4 * rs);
    m[0] = Xx / rs; m[4] = Xy / rs; m[8] = Xz / rs; m[12] = -cX / rs; m[1] = Yx / rs; m[5] = Yy / rs; m[9] = Yz / rs; m[13] = -cY / rs;
    m[2] = -sx * k4; m[6] = -sy * k4; m[10] = -sz * k4; m[14] = 0.5 + cS * k4; m[3] = 0; m[7] = 0; m[11] = 0; m[15] = 1;
    m[16] = 1; m[17] = tx; device.queue.writeBuffer(shBuf, 0, shF);
  }
  function drawsUpload(eb) { if (!city.n || eb === undefined) return; const o = eb * 3, q = eb * 4, KS = sys.list[eb].R / 6371008.8; // per-draw anchors (city tiles + landmarks), camera-relative in f64
    for (let i = 0; i < city.n; i++) { const t = city.draws[i], e = i * 8; qrot(t3, 0, bq, q, t.A[0], t.A[1], t.A[2]);
      tlF[e] = t.A[0]; tlF[e + 1] = t.A[1]; tlF[e + 2] = t.A[2]; tlF[e + 3] = t.ph ? (t.fa ?? 1) : KS; tlF[e + 4] = pos[o] + t3[0] - cam[0]; tlF[e + 5] = pos[o + 1] + t3[1] - cam[1]; tlF[e + 6] = pos[o + 2] + t3[2] - cam[2]; tlF[e + 7] = slotOf[eb]; }
    device.queue.writeBuffer(tlBuf, 0, tlF, 0, city.n * 8); }
  // ---- famous landmarks in 3D: simple models built in code at real size (metres, x east / y north / z up), drawn through the city pipeline with their own colours
  function lmBuild(L) { const tris = [], Rg = sys.list[sys.idx.earth].R, KS = Rg / 6371008.8, RE = 6371008.8;
    const tri = (a, b, c, col, ctr) => tris.push([a, b, c, col, ctr]), quad = (a, b, c, d, col, ctr) => { tri(a, b, c, col, ctr); tri(a, c, d, col, ctr); };
    const M = {
      loft(p0, c0, z0, p1, c1, z1, col, cap = true) { const n = p0.length, ctr = [(c0[0] + c1[0]) / 2, (c0[1] + c1[1]) / 2, (z0 + z1) / 2];
        for (let i = 0; i < n; i++) { const j = (i + 1) % n; quad([c0[0] + p0[i][0], c0[1] + p0[i][1], z0], [c0[0] + p0[j][0], c0[1] + p0[j][1], z0], [c1[0] + p1[j][0], c1[1] + p1[j][1], z1], [c1[0] + p1[i][0], c1[1] + p1[i][1], z1], col, ctr); }
        if (cap) for (let i = 1; i < n - 1; i++) tri([c1[0] + p1[0][0], c1[1] + p1[0][1], z1], [c1[0] + p1[i][0], c1[1] + p1[i][1], z1], [c1[0] + p1[i + 1][0], c1[1] + p1[i + 1][1], z1], col, [c1[0], c1[1], z1 - 1]); },
      prism(p, c, z0, z1, col) { M.loft(p, c, z0, p, c, z1, col); },
      taper(p, c, z0, z1, k, col) { M.loft(p, c, z0, p.map(([x, y]) => [x * k, y * k]), c, z1, col); },
      stack(prof, n, c, col, rot = 0) { for (let i = 1; i < prof.length; i++) M.loft(LMG(prof[i - 1][1], n, rot), c, prof[i - 1][0], LMG(prof[i][1], n, rot), c, prof[i][0], col, i === prof.length - 1); }, // [z, r] profile
      beam(a, b, w, col) { const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], dl = Math.hypot(...d); let s = [d[1], -d[0], 0]; let sl = Math.hypot(...s); if (sl < 1e-6) { s = [1, 0, 0]; sl = 1; } s = s.map((v) => (v / sl) * w / 2);
        const u = [(d[1] * s[2] - d[2] * s[1]) / dl, (d[2] * s[0] - d[0] * s[2]) / dl, (d[0] * s[1] - d[1] * s[0]) / dl], P = (o, i, j) => [o[0] + i * s[0] + j * u[0], o[1] + i * s[1] + j * u[1], o[2] + i * s[2] + j * u[2]], ctr = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
        const k = [[-1, -1], [1, -1], [1, 1], [-1, 1]]; for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; quad(P(a, ...k[i]), P(a, ...k[j]), P(b, ...k[j]), P(b, ...k[i]), col, ctr); } },
      quad, tri };
    L.build(M);
    const nv = tris.length * 3, out = new ArrayBuffer(nv * 32), of = new Float32Array(out), ob = new Int8Array(out), ou = new Uint8Array(out), la0 = L.lat * D2R, lo0 = L.lon * D2R, h = (L.head || 0) * D2R, ch = Math.cos(h), sh = Math.sin(h);
    const ax = Math.cos(la0) * Math.cos(lo0) * Rg, ay = Math.sin(la0) * Rg, az = -Math.cos(la0) * Math.sin(lo0) * Rg;
    const E = [-Math.sin(lo0), 0, -Math.cos(lo0)], N = [-Math.sin(la0) * Math.cos(lo0), Math.cos(la0), Math.sin(la0) * Math.sin(lo0)], UP = [Math.cos(la0) * Math.cos(lo0), Math.sin(la0), -Math.cos(la0) * Math.sin(lo0)];
    const rot = (p) => [p[0] * ch + p[1] * sh, -p[0] * sh + p[1] * ch, p[2]]; let v = 0; // heading: clockwise from north
    for (const [a0, b0, c0, col, ctr0] of tris) { const a = rot(a0), b = rot(b0), c = rot(c0), ctr = rot(ctr0);
      let nx = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]), ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]), nz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]); const nl = Math.hypot(nx, ny, nz) || 1;
      const mx = (a[0] + b[0] + c[0]) / 3 - ctr[0], my = (a[1] + b[1] + c[1]) / 3 - ctr[1], mz = (a[2] + b[2] + c[2]) / 3 - ctr[2], sg = nx * mx + ny * my + nz * mz < 0 ? -1 : 1; nx *= sg / nl; ny *= sg / nl; nz *= sg / nl; // outward from the part
      for (const p of [a, b, c]) { const la = la0 + p[1] / RE, lo = lo0 + p[0] / (RE * Math.cos(la0)), cl = Math.cos(la), o = v * 8, k = v * 32;
        of[o] = cl * Math.cos(lo) * Rg - ax; of[o + 1] = Math.sin(la) * Rg - ay; of[o + 2] = -cl * Math.sin(lo) * Rg - az; of[o + 3] = p[2] < 0.01 ? -8 * KS : p[2] * KS;
        ob[k + 16] = Math.round((E[0] * nx + N[0] * ny + UP[0] * nz) * 127); ob[k + 17] = Math.round((E[1] * nx + N[1] * ny + UP[1] * nz) * 127); ob[k + 18] = Math.round((E[2] * nx + N[2] * ny + UP[2] * nz) * 127);
        ou[k + 20] = Math.round(col[0] * 255); ou[k + 21] = Math.round(col[1] * 255); ou[k + 22] = Math.round(col[2] * 255); ou[k + 23] = col[3] || 255; v++; } } // alpha 200..255: fixed colour + surface pattern id (255 plain), no city facade
    const gb = device.createBuffer({ size: out.byteLength, usage: U.VERTEX | U.COPY_DST }); device.queue.writeBuffer(gb, 0, out); return { buf: gb, n: nv, A: [ax, ay, az], rad: radOf(of, 8, nv) }; }
  const lmTiles = [];
  function lmFrame(eb, dc) { if (eb === undefined || gx.a > 0.5 || mp.a > 0.5 || bench.on) return; const o = eb * 3, q = eb * 4, R0 = sys.list[eb].R, KS = R0 / 6371008.8; if ((dc - R0) / KS > 40000) return;
    tq[0] = -bq[q]; tq[1] = -bq[q + 1]; tq[2] = -bq[q + 2]; tq[3] = bq[q + 3]; qrot(t3, 0, tq, 0, (cam[0] - pos[o]) / dc, (cam[1] - pos[o + 1]) / dc, (cam[2] - pos[o + 2]) / dc);
    for (let i = 0; i < LANDMARKS3D.length; i++) { const L = LANDMARKS3D[i], la = L.lat * D2R, lo = L.lon * D2R, c = t3[0] * Math.cos(la) * Math.cos(lo) + t3[1] * Math.sin(la) - t3[2] * Math.cos(la) * Math.sin(lo);
      if (c < Math.cos(90000 / 6371008.8) || city.n >= MAXDR) continue; if (!lmTiles[i]) lmTiles[i] = lmBuild(L); city.draws[city.n++] = lmTiles[i]; } } // within ~90 km (real)
  // ---- surface flight: GPU height probe + co-rotating frame ----
  let prBody = -1, prH = 0, prValid = false, prBusy = false, prSent = -1, rqRef = -1, landed = false, altT = Infinity;
  // ---- surface transition: eye clearance, atmospheric-entry heat, banners, touchdown ----
  let rTgt = -1, rLast = 0, rClose = 0; // real distance to the target and how fast it shrinks
  let photo = false, bRamp = 0, clr = 25, heat = 0, thump = 0, eflash = 0, inAtm = -1, lowB = -1, bannerS = '', bannerT = 0, bannerHot = false, hs = 1, showStats = false;
  const banner = (txt, hot) => { bannerS = txt; bannerT = 3.2; bannerHot = hot; };
  const rq = new Float64Array(4), tpr = new Float64Array(3), tv = new Float64Array(3); let tpRef = -1, tpTgt = -1; // target velocity in the ship's reference frame
  const fpr = new Float64Array(3), fv = new Float64Array(3); let fRef = -1, anc = 0; // riding along: velocity of the ship's frame (small body) relative to its parent
  // ---- fun layer: exploration log, supercruise charge, flash, FOV kick, dust, procedural audio ----
  const disc = new Uint8Array(MAXB), dust = new Float64Array(480);
  for (let i = 0; i < 480; i++) dust[i] = hash(i, 77, 3);
  let nDisc = 0, toastI = -1, toastT = 0, toastAll = false, charge = -1, flash = 0;
  const LOGKEY = 'spaceroam.log.'; // storage keys keep the old name so existing progress carries over
  const saveLog = () => { try { const ids = []; for (let i = 0; i < sys.n; i++) if (disc[i]) ids.push(sys.list[i].id); localStorage.setItem(LOGKEY + sys.def.id, ids.join(',')); } catch (e) { /* storage unavailable */ } };
  const loadLog = () => { disc.fill(0); nDisc = 0; let ids = ''; try { ids = localStorage.getItem(LOGKEY + sys.def.id) || ''; } catch (e) { /* ignore */ }
    for (const id of ids.split(',')) { const i = sys.idx[id]; if (i !== undefined && !disc[i]) { disc[i] = 1; nDisc++; } } };
  const au = { ctx: null, on: true };
  function audioInit() { // procedural WebAudio graph, built once on the first user gesture
    if (au.ctx) { if (au.ctx.state === 'suspended') au.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    const c = au.ctx = new AC(), G = (v, to) => { const g = c.createGain(); g.gain.value = v; g.connect(to); return g; };
    const F = (type, f, to) => { const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.connect(to); return b; };
    const O = (type, f, to) => { const o = c.createOscillator(); o.type = type; o.frequency.value = f; o.connect(to); o.start(); return o; };
    au.m = G(au.on ? 0.5 : 0, c.destination); au.an = c.createAnalyser(); au.an.fftSize = 1024; au.m.connect(au.an); au.ab = new Float32Array(1024); // level meter (debug/tests)
    const nb = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = nb.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const nz = c.createBufferSource(); nz.buffer = nb; nz.loop = true; nz.start();
    const bb = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), bd = bb.getChannelData(0); let lb = 0; for (let i = 0; i < bd.length; i++) { lb = (lb + 0.02 * (Math.random() * 2 - 1)) / 1.02; bd[i] = lb * 3.5; } // brown noise: deep, soft
    const bz = c.createBufferSource(); bz.buffer = bb; bz.loop = true; bz.start();
    au.eg = G(0, au.m); au.ef = F('lowpass', 300, au.eg); bz.connect(au.ef);                                                           // rocket: faint filtered brown noise
    au.hg = G(0, au.m); au.hf = F('bandpass', 700, au.hg); au.hf.Q.value = 0.8; nz.connect(au.hf);                                  // thrust hiss
    au.wg = G(0, au.m); au.wf = F('lowpass', 300, au.wg); bz.connect(au.wf);                                                         // warp roar
    au.pg = G(0, au.m); au.p1 = O('sine', 196, au.pg); au.p2 = O('triangle', 294, G(0.5, au.pg));
    au.sg = G(0, au.m); au.so = O('sine', 200, au.sg);                                                                              // charge whine
    const dg = G(0.01, au.m), df = F('lowpass', 400, dg); O('sine', 55, df); O('sine', 82.7, df); O('triangle', 110.3, G(0.3, df)); // ambient drone
    au.rg = G(0, au.m); nz.connect(F('highpass', 900, F('lowpass', 7000, au.rg))); // rain hiss
    au.nb = nb;
  }
  function blip(f0, f1, dur, type, vol, delay) { // one-shot event sound (allocates only on events)
    const c = au.ctx; if (!c || !au.on) return; const t = c.currentTime + (delay || 0), o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(au.m); o.start(t); o.stop(t + dur + 0.05);
  }
  function whoosh(dur, f0, f1, vol) { const c = au.ctx; if (!c || !au.on) return; const t = c.currentTime, n = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain();
    n.buffer = au.nb; b.type = 'bandpass'; b.Q.value = 1.2; b.frequency.setValueAtTime(f0, t); b.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); n.connect(b); b.connect(g); g.connect(au.m); n.start(t); n.stop(t + dur); }
  function swoosh(deep) { // arrival whoosh: rushing air sweeping down + a soft sub-bass swell (deep = warp arrival: darker, longer, echo)
    const c = au.ctx; if (!c || !au.on) return; const t = c.currentTime, D = deep ? 3.2 : 1.7;
    const layer = (f0, f1, q, vol, at, dur, delay) => { const n = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain(), t0 = t + delay;
      n.buffer = au.nb; n.playbackRate.value = deep ? 0.6 : 1; b.type = 'bandpass'; b.Q.value = q; b.frequency.setValueAtTime(f0, t0); b.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
      g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + at); g.gain.setTargetAtTime(0.0001, t0 + at, (dur - at) / 3.2); // long smooth tail
      n.connect(b); b.connect(g); g.connect(au.m); n.start(t0); n.stop(t0 + dur * 1.3); };
    const sub = (f0, f1, vol, dur) => { const o = c.createOscillator(), g = c.createGain(); o.type = 'sine'; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + dur * 0.12); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); o.connect(g); g.connect(au.m); o.start(t); o.stop(t + dur + 0.05); };
    if (!deep) { layer(2600, 260, 0.9, 0.16, 0.1, D, 0); layer(5200, 900, 1.6, 0.035, 0.06, D * 0.7, 0); sub(95, 42, 0.07, D * 0.8); } // high hiss reads louder than the warp's low rumble: matched by ear-weighting
    else { layer(1100, 70, 0.7, 0.4, 0.3, D, 0); layer(2400, 180, 1.1, 0.1, 0.2, D * 0.8, 0); sub(62, 26, 0.2, D); layer(900, 60, 0.7, 0.13, 0.35, D, 0.32); } // last layer = soft echo
  }
  const chime = (big) => { blip(660, 660, 0.35, 'sine', 0.1); blip(990, 990, 0.5, 'sine', 0.09, 0.12); if (big) { blip(1320, 1320, 0.8, 'sine', 0.08, 0.26); blip(1760, 1760, 1.2, 'sine', 0.06, 0.42); } };
  function audioFrame(thr, boost, chg, ht, wf) {
    const c = au.ctx; if (!c) return; const t = c.currentTime, w = warpVis;
    au.eg.gain.setTargetAtTime((0.05 + thr * 0.22 + boost * 0.18) * (1 - w * 0.6), t, 0.25); au.ef.frequency.setTargetAtTime(600 + thr * 900 + boost * 1400, t, 0.3); // soft rocket wash, kept above ~500 Hz so phone speakers can play it
    au.hg.gain.setTargetAtTime(thr * 0.03 * (1 + boost * 1.5), t, 0.2); au.hf.frequency.setTargetAtTime(1200 + boost * 1500, t, 0.3);
    au.wg.gain.setTargetAtTime(w * 0.12 + chg * 0.06 + ht * 0.22, t, 0.2); au.wf.frequency.setTargetAtTime(180 + w * 2600 + chg * 800 + ht * 700, t, 0.2);
    au.sg.gain.setTargetAtTime(chg * 0.03 + w * 0.006, t, 0.08);
    au.pg.gain.setTargetAtTime(wf * 0.025, t, 0.3); au.p1.frequency.setTargetAtTime(196 + wf * 98, t, 0.6); au.p2.frequency.setTargetAtTime(294 + wf * 147 + Math.sin(t * 0.7) * 3, t, 0.6); // warp choir: a slow rising fifth
    if (wf > 0) { au.wg.gain.setTargetAtTime(wf * 0.26, t, 0.2); au.wf.frequency.setTargetAtTime(500 + wf * 1500 + Math.sin(t * 3) * 200, t, 0.2); } // tunnel roar au.so.frequency.setTargetAtTime(160 + chg * 1100 + w * 300, t, 0.1);
  }
  function dropCruise(v) { if (ap.pend) { if (sys.lm[ap.k].bi === target && dist(target) < sys.list[target].arrive * 1.25) apStart(); else ap.pend = false; } cruise = false; flash = 0.6; for (let j = 0; j < 3; j++) ship.vel[j] = fw[j] * v; swoosh(false); }
  let tutLook = 0, tutMove = 0, mdx = 0, mdy = 0, lkx = 0, lky = 0, fov = 65 * D2R, exposure = 1.0, frame = 0, nOpaque = 0, nTail = 0;
  const keys = Object.create(null);

  function switchStarSystem(id) {
    const def = STAR_SYSTEMS[id]; if (!def) { console.warn('Unknown star system', id); return false; }
    sys = compileSystem(def); if (W) arrivals(); bodyF.fill(0);
    let slot = 0;
    for (let i = 0; i < sys.n; i++) { const b = sys.list[i]; slotOf[i] = b.sphere ? slot : -1; if (b.sphere) packStatic(bodyF, slot++, b, sys); }
    sys.nSph = slot;
    // asteroid belt: orbital elements in f64 (positions advanced on CPU each frame for jitter-free close-ups)
    nAst = 0; for (const bt of sys.belts) for (let k = 0; k < bt.count && nAst < 3000; k++, nAst++) {
      const o = nAst * 8, r = hash(k, 1, 7), a = bt.inner + (bt.outer - bt.inner) * (0.5 + 0.5 * Math.sin(r * 9.4) * 0.3 + (hash(k, 2, 7) - 0.5) * 0.85);
      astr[o] = a; astr[o + 1] = hash(k, 3, 7) * 6.283; astr[o + 2] = 0.0004 * Math.pow(4e9 / a, 1.5); astr[o + 3] = (hash(k, 4, 7) - 0.5) * 2 * bt.thick;
      astr[o + 4] = 4000 + 22000 * Math.pow(hash(k, 5, 7), 4); astr[o + 5] = hash(k, 6, 7); astr[o + 6] = (hash(k, 8, 7) - 0.5) * 0.6; astr[o + 7] = hash(k, 9, 7) * 6.283;
    }
    sys.beltIn = sys.belts.length ? sys.belts[0].inner : 0; sys.beltOut = sys.belts.length ? sys.belts[0].outer : 0; sys.beltTh = sys.belts.length ? sys.belts[0].thick : 0;
    loadLog(); toastI = -1; charge = -1; { const k = STARS.findIndex((x) => x.id === id); here = k >= 0 ? k : 0; } wsel = -1;
    const sp = def.spawn || {}; target = sys.idx[sp.near] || 1; jd0 += simT * TS; simT = 0; updateOrbits(0);
    placeNear(target, sp.dist || 4); cruise = false;
    if (def.id === 'sol' && sys.idx.earth !== undefined) { // start over the afternoon side of the real Earth right now: day, sunset line and the first city lights in one view
      const e = sys.idx.earth, ssLon = () => { updateOrbits(0); const o = e * 3, q = e * 4, l = Math.hypot(pos[o], pos[o + 1], pos[o + 2]); tq[0] = -bq[q]; tq[1] = -bq[q + 1]; tq[2] = -bq[q + 2]; tq[3] = bq[q + 3];
        qrot(t3, 0, tq, 0, -pos[o] / l, -pos[o + 1] / l, -pos[o + 2] / l); return Math.atan2(-t3[2], t3[0]); };
      const la = 30 * D2R, lo = ssLon() + 50 * D2R, q = e * 4, r = sp.dist * sys.list[e].R; qrot(t3, 0, bq, q, Math.cos(la) * Math.cos(lo), Math.sin(la), -Math.cos(la) * Math.sin(lo));
      ship.ref = e; ship.off[0] = t3[0] * r; ship.off[1] = t3[1] * r; ship.off[2] = t3[2] * r; ship.vel.fill(0); qrot(sq, 0, bq, q, 0, 1, 0); qlook(ship.q, 0, -t3[0], -t3[1], -t3[2], sq[0], sq[1], sq[2]); target = e; }
    return true;
  }
  function placeNear(i, dist, ang = 0.6, el = 0.15, pitch = 0) { // ship at dist*R from body i, az ang from the sub-solar point, looking at it (+pitch)
    const b = sys.list[i];
    ship.ref = i; let sx = -pos[i * 3], sz = -pos[i * 3 + 2]; if (Math.hypot(sx, sz) < 1) { sx = 1; sz = 0; } const l = Math.hypot(sx, sz);
    const dx = (sx / l) * Math.cos(ang) - (sz / l) * Math.sin(ang), dz = (sx / l) * Math.sin(ang) + (sz / l) * Math.cos(ang);
    const r = dist * b.R; ship.off[0] = dx * r * Math.cos(el); ship.off[1] = r * Math.sin(el); ship.off[2] = dz * r * Math.cos(el); ship.vel.fill(0); ship.w.fill(0);
    qlook(ship.q, 0, -ship.off[0], -ship.off[1], -ship.off[2], 0, 1, 0);
    if (pitch) { qaxis(dq, 0, 1, 0, 0, pitch); qmul(sq, 0, ship.q, 0, dq, 0); ship.q.set(sq); }
  }
  const TSR = 1 / 86400; let TS = TSR, jd0 = Date.now() / 86400000 + 2440587.5; // game seconds -> real days; the clock runs at real time unless you speed it up
  const RATES = [0, 1, 60, 3600, 86400]; const setRate = (r) => { const nt = r / 86400; jd0 += simT * (TS - nt); TS = nt; };
  const el6 = new Float64Array(6), kp = new Float64Array(3); let evO = null, evJ = 0; const ev3 = new Float64Array(3); const wrapA = (x) => x - 6.283185307179586 * Math.round(x / 6.283185307179586); // fast-mode Earth spin offset, set so the game opens on a sunlit Europe
  const jdNow = () => jd0 + simT * TS;
  function jplSet(b, T) { const j = b.jpl; for (let k = 0; k < 6; k++) el6[k] = j[k * 2] + j[k * 2 + 1] * T; }
  function jplPos(E, o) { // point on the real orbit at eccentric anomaly E -> game frame, distance compressed with the system's au() law
    const a = el6[0], e = el6[1], I = el6[2] * D2R, w = (el6[4] - el6[5]) * D2R, Om = el6[5] * D2R, xp = a * (Math.cos(E) - e), yp = a * Math.sqrt(1 - e * e) * Math.sin(E);
    const cw = Math.cos(w), sw = Math.sin(w), cO = Math.cos(Om), sO = Math.sin(Om), cI = Math.cos(I), sI = Math.sin(I);
    const x = (cw * cO - sw * sO * cI) * xp + (-sw * cO - cw * sO * cI) * yp, y = (cw * sO + sw * cO * cI) * xp + (-sw * sO + cw * cO * cI) * yp, z = sw * sI * xp + cw * sI * yp, r = Math.hypot(x, y, z), k = sys.au(r) / r;
    o[0] = x * k; o[1] = z * k; o[2] = -y * k; o.r = r; o.x = x; o.y = y; o.z = z; // real heliocentric AU kept for the info panel
  }
  function realAU(b) { const T = (jdNow() - 2451545) / 36525; jplSet(b, T); const M = ((el6[3] - el6[4]) * D2R) % 6.283185307179586, e = el6[1]; let E = M; for (let k = 0; k < 8; k++) E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E)); const o = []; jplPos(E, o); return [o.x, o.y, o.z]; }
  function bodyInfo(id) { // live numbers for the About panel (real units, not game units)
    const i = sys.idx[id]; if (i === undefined || sys.def.id !== 'sol') return null; const b = sys.list[i], out = {}, ea = sys.idx.earth; let h = b;
    while (h && !h.jpl && h.parent > 0) h = sys.list[h.parent];
    if (h && h.jpl) { const P = realAU(h); out.sunAU = Math.hypot(P[0], P[1], P[2]); if (h.id !== 'earth' && ea !== undefined) { const E = realAU(sys.list[ea]); out.earthAU = Math.hypot(P[0] - E[0], P[1] - E[1], P[2] - E[2]); } }
    if (b.id === 'luna') { const dd = jdNow() - 2451545; out.earthKm = 385001 - 20905 * Math.cos((134.963 + 13.064993 * dd) * D2R); }
    if (b.norad && SATS[b.norad]) { const se = SATS[b.norad]; satECEF(se, jdNow(), kp); const r = Math.hypot(kp[0], kp[1], kp[2]); out.altKm = r - 6371; out.kms = Math.sqrt(MU * (2 / r - 1 / se.a));
      out.lat = Math.asin(kp[2] / r) / D2R; out.lon = Math.atan2(kp[1], kp[0]) / D2R; }
    return out; }
  function updateOrbits(t) {
    const jd = jd0 + t * TS, T = (jd - 2451545) / 36525, dd = jd - 2451545;
    for (let i = 0; i < sys.n; i++) {
      const b = sys.list[i], o = i * 3;
      if (b.parent < 0) { pos[o] = pos[o + 1] = pos[o + 2] = 0; qaxis(bq, i * 4, 0, 1, 0, t * 0.01); continue; }
      if (b.jpl) { jplSet(b, T); const M = ((el6[3] - el6[4]) * D2R) % 6.283185307179586, e = el6[1]; let E = M; for (let k = 0; k < 8; k++) E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
        jplPos(E, kp); pos[o] = kp[0]; pos[o + 1] = kp[1]; pos[o + 2] = kp[2];
        if (b.id === 'earth') { qaxis(tq, 0, 1, 0, 0, -OBL); qaxis(sq, 0, 0, 1, 0, (280.46061837 + 360.98564736629 * dd) * D2R); } // real axis, real sidereal rotation
        else { tq.set(b.tq); qaxis(sq, 0, 0, 1, 0, b.W ? b.W[0] + b.W[1] * dd : (6.283185307179586 * t) / b.spinP); }
        qmul(bq, i * 4, tq, 0, sq, 0); continue; }
      if (b.id === 'luna') { // real lunar phase/position (low-precision mean elements), compressed distance kept
        const Lm = (218.316 + 13.176396 * dd) * D2R, Mm = (134.963 + 13.064993 * dd) * D2R, Fm = (93.272 + 13.22935 * dd) * D2R, lon = Lm + 6.289 * D2R * Math.sin(Mm), lat = 5.128 * D2R * Math.sin(Fm), p = b.parent * 3;
        pos[o] = pos[p] + b.a * Math.cos(lat) * Math.cos(lon); pos[o + 1] = pos[p + 1] + b.a * Math.sin(lat); pos[o + 2] = pos[p + 2] - b.a * Math.cos(lat) * Math.sin(lon);
        if (evO && Math.abs(jd - evJ) < 0.17) evMoon(o, b, jd); // during a chosen eclipse: the Moon follows the real eclipse track
        qaxis(tq, 0, 0, 0, 1, b.tilt); qaxis(sq, 0, 0, 1, 0, lon + Math.PI); qmul(bq, i * 4, tq, 0, sq, 0); continue; } // tidally locked: same face to Earth
      if (b.norad) { const se = SATS[b.norad]; if (!se) continue; // real satellite: Earth-fixed position on the scaled Earth; in fast mode, satellite time follows the fast Earth spin so the ground track stays right
        const pe = b.parent, pb = sys.list[pe], js = jd, ks = pb.R / 6371.0088;
        b.off = Math.abs(js - se.jd) > 10; if (b.off) { if (i === target) target = b.parent; continue; } // only near the elements' epoch (it's a real position, not a guess)
        for (let h = 0; h < 2; h++) { satECEF(se, js + h * 2 / 86400, kp); qrot(h ? t3 : sq, 0, bq, pe * 4, kp[0] * ks, kp[2] * ks, -kp[1] * ks); }
        pos[o] = pos[pe * 3] + sq[0]; pos[o + 1] = pos[pe * 3 + 1] + sq[1]; pos[o + 2] = pos[pe * 3 + 2] + sq[2];
        const ul = Math.hypot(sq[0], sq[1], sq[2]); qlook(bq, i * 4, t3[0] - sq[0], t3[1] - sq[1], t3[2] - sq[2], sq[0] / ul, sq[1] / ul, sq[2] / ul); continue; } // flies modules-first, belly to Earth
      if (b.me) { const m = b.me, u = (m[0] + 360 * dd / m[3]) * D2R, Om = m[1] * D2R, ci = Math.cos(m[2] * D2R), F = b.mf, p = b.parent * 3; // real position along the real orbit (distance compressed)
        const x = Math.cos(Om) * Math.cos(u) - Math.sin(Om) * Math.sin(u) * ci, y = Math.sin(Om) * Math.cos(u) + Math.cos(Om) * Math.sin(u) * ci, z = Math.sin(u) * Math.sin(m[2] * D2R);
        for (let j = 0; j < 3; j++) pos[o + j] = pos[p + j] + b.a * (x * F[0][j] + y * F[1][j] + z * F[2][j]);
        tq.set(b.tq); qaxis(sq, 0, 0, 1, 0, Math.atan2(y, x) + Math.PI); qmul(bq, i * 4, tq, 0, sq, 0); continue; } // tidally locked
      let M = b.phase + (6.283185307179586 * t) / b.period, x, z;
      if (b.ecc > 0) { let E = M; for (let k = 0; k < 6; k++) E -= (E - b.ecc * Math.sin(E) - M) / (1 - b.ecc * Math.cos(E)); x = b.a * (Math.cos(E) - b.ecc); z = b.a * Math.sqrt(1 - b.ecc * b.ecc) * Math.sin(E); }
      else { x = b.a * Math.cos(M); z = b.a * Math.sin(M); }
      const y = -z * Math.sin(b.inc), zi = z * Math.cos(b.inc), cn = Math.cos(b.node), sn = Math.sin(b.node), p = b.parent * 3;
      pos[o] = pos[p] + x * cn - zi * sn; pos[o + 1] = pos[p + 1] + y; pos[o + 2] = pos[p + 2] + x * sn + zi * cn;
      tq.set(b.tq); qaxis(sq, 0, 0, 1, 0, (6.283185307179586 * t) / b.spinP); qmul(bq, i * 4, tq, 0, sq, 0);
    }
  }

  // ---- input ----
  function setTgt(i) { if (i === target || i < 0 || sys.list[i].off) return; target = i; tgtT = 0; blip(880, 1320, 0.12, 'sine', 0.06); blip(1320, 1320, 0.15, 'sine', 0.05, 0.09); }
  function pick(x, y, rad) { // select a body: a tap on a visible disc picks that body (nearest one in front); else the closest marker; stars only when really visible
    let bi = -1, bd = rad * rad, di = -1, dd = Infinity;
    for (let i = 0; i < sys.n; i++) {
      const o = i * 3; if (!project(pos[o] - cam[0], pos[o + 1] - cam[1], pos[o + 2] - cam[2]) || hidden(i)) continue;
      const b = sys.list[i], pr = (b.R / scr[2]) / tanY() * H * 0.5, dx = scr[0] - x, dy = scr[1] - y, d2 = dx * dx + dy * dy;
      if (b.sphere && pr > 6 && d2 < pr * pr && dist(i) < dd) { dd = dist(i); di = i; } // on the disc itself
      const loc = ship.ref > 0 ? (sys.list[ship.ref].parent > 0 ? sys.list[ship.ref].parent : ship.ref) : -1; // same visibility rules as the HUD markers
      if (pr < 8 && ((b.type === 'station' && dist(i) > 2e8) || (b.type === 'moon' && b.parent !== loc && b.parent !== ship.ref))) continue;
      if (d2 < bd) { bd = d2; bi = i; }
    }
    if (bi >= 0 && di >= 0 && dist(bi) > dist(di)) bi = di; // a marker behind the disc you tapped does not win
    if (bi < 0) bi = di;
    if (bi >= 0) { setTgt(bi); return true; }
    if (STARS[here].gal) return false;
    if (inAtm >= 0) { const o = inAtm * 3, d = Math.hypot(cam[0] - pos[o], cam[1] - pos[o + 1], cam[2] - pos[o + 2]), c = Math.hypot(cam[0], cam[1], cam[2]) || 1; // daylit sky: no stars to tap
      if (((cam[0] - pos[o]) * -cam[0] + (cam[1] - pos[o + 1]) * -cam[1] + (cam[2] - pos[o + 2]) * -cam[2]) / (d * c) > -0.1) return false; }
    let si = -1, sd = (rad * 0.6) ** 2;
    for (let k = 0; k < STARS.length; k++) { if (k === here || STARS[k].gal) continue; const st = STARS[k], dl = starDir(k, sd3); if (!project(sd3[0] * 1e13, sd3[1] * 1e13, sd3[2] * 1e13)) continue;
      const d2 = (scr[0] - x) ** 2 + (scr[1] - y) ** 2; if (d2 >= sd) continue;
      const lum = Math.log10(st.rad * st.rad * ({ O: 30, B: 12, A: 3, F: 1.5, G: 1, K: 0.5, M: 0.15 })[st.cls] + 1e-3) - 2 * Math.log10(Math.max(dl, 1)); if (lum < -3.2) continue; // only stars you can see
      let occ = false; for (let i = 0; i < sys.n && !occ; i++) { const b = sys.list[i]; if (!b.sphere) continue; const o = i * 3, qx = pos[o] - cam[0], qy = pos[o + 1] - cam[1], qz = pos[o + 2] - cam[2], tt = qx * sd3[0] + qy * sd3[1] + qz * sd3[2];
        occ = tt > 0 && qx * qx + qy * qy + qz * qz - tt * tt < b.R * b.R * 1.1; } if (occ) continue;
      sd = d2; si = k; }
    if (si >= 0) { wsel = si; blip(660, 990, 0.12, 'sine', 0.05); } return si >= 0;
  }
  const act = (code, back) => { // discrete actions shared by keyboard and touch buttons
    switch (code) {
      case 'Tab': case 'TabBack': { const step = back || code === 'TabBack' ? sys.n - 1 : 1; let i = target; do i = (i + step) % sys.n; while (sys.list[i].off && i !== target); setTgt(i); break; } // skips satellites without data
      case 'Full': if (document.fullscreenElement) document.exitFullscreen(); else { const el = canvas.parentElement || canvas; if (el.requestFullscreen) el.requestFullscreen({ navigationUI: 'hide' }).catch(() => {}); } break; // wrapper, so the UI overlay stays visible
      case 'KeyF':
        if (cruise) dropCruise(Math.min(cruiseV, 5000)); else if (charge >= 0) { charge = -1; blip(500, 120, 0.3, 'sine', 0.07); }
        else if (dist(target) > sys.list[target].arrive * 1.2 && !bench.on) { charge = 1.2; cruiseV = 0; } else { blip(330, 260, 0.15, 'sine', 0.06); banner('YOU ARE HERE: PICK ANOTHER WORLD (T)', false); } // too close: say why
        break;
      case 'KeyM': au.on = !au.on; if (au.m) au.m.gain.setTargetAtTime(au.on ? 0.5 : 0, au.ctx.currentTime, 0.05); break;
      case 'KeyB': bench.on ? stopBench(false) : startBench(); break;
      case 'KeyH': showHelp = !showHelp; break;
      case 'KeyY': act('Time'); break;
      case 'KeyK': act('Pause'); break;
      case 'KeyG': showStats = !showStats; break;
      case 'KeyP': photo = !photo; break;
      case 'KeyC': conMode = (conMode + 1) % 3; try { localStorage.setItem('spacetrotter.constellations', conMode); } catch (e) { /* ignore */ } banner('CONSTELLATIONS: ' + ['AUTO (NIGHT SKY)', 'ALWAYS', 'OFF'][conMode], false); break;
      case 'Time': { const k = RATES.indexOf(Math.round(TS * 86400)); setRate(RATES[k >= 1 && k < RATES.length - 1 ? k + 1 : 1]); banner('TIME: ' + rateLbl(TS * 86400).toUpperCase(), false); break; } // 1x -> 1 min/s -> 1 h/s -> 1 day/s -> 1x (keeps the date)
      case 'Pause': setRate(TS === 0 ? 1 : 0); break;
      case 'BracketLeft': exposure /= 1.15; break; case 'BracketRight': exposure *= 1.15; break;
    }
  };
  const onKey = (e, d) => { if (!d) { keys[e.code] = 0; return; } if ((e.target && e.target.tagName === 'INPUT') || e.ctrlKey || e.metaKey || e.altKey) return; audioInit(); keys[e.code] = 1; if (e.code === 'Tab') e.preventDefault(); if (!e.repeat) act(e.code, e.shiftKey); };
  const letGo = () => { for (const k in keys) keys[k] = 0; tc.jid = tc.lid = tc.tid = -1; tc.jx = tc.jy = 0; mp.ptrs.clear(); mdx = mdy = 0; };
  const vis = () => { if (document.hidden) { letGo(); if (au.ctx) au.ctx.suspend(); } else if (au.ctx) au.ctx.resume(); last = 0; }; // another app or tab: no flying on, no humming on
  const kd = (e) => onKey(e, 1), ku = (e) => onKey(e, 0);
  let lockT = -1; const plc = () => { lockT = document.pointerLockElement === canvas ? performance.now() : -1; }; document.addEventListener('pointerlockchange', plc);
  const mine = { look: 1, flip: false }; try { const m = JSON.parse(localStorage.getItem('spacetrotter.controls') || '{}'); if ([0.6, 1, 1.6].includes(m.look)) mine.look = m.look; mine.flip = !!m.flip; } catch (e) { /* first visit */ }
  const mm = (e) => { if (document.pointerLockElement === canvas) { mdx += e.movementX * mine.look; mdy += e.movementY * (mine.flip ? -mine.look : mine.look); } };
  // ---- touch: floating thumbstick (left 40%), drag-to-look (right), HUD buttons. All state preallocated. ----
  const tc = { tid: -1, tx: 0, ty: 0, tt: 0, tm: 0, on: !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches), jid: -1, jox: 0, joy: 0, jx: 0, jy: 0, kx: 0, ky: 0, lid: -1, lx: 0, ly: 0, lt: 0, lv: 0 };
  const stick = (x, y) => { const R = 64 * hs; let dx = (x - tc.jox) / R, dy = (y - tc.joy) / R; const l = Math.hypot(dx, dy); if (l > 1) { dx /= l; dy /= l; if (l > 1.15) { tc.jox = x - dx * 1.15 * R; tc.joy = y - dy * 1.15 * R; } }
    const f = (v) => { const a = Math.abs(v); return a < 0.14 ? 0 : Math.sign(v) * Math.pow(Math.min(1, (a - 0.14) / 0.8), 1.4); }; tc.kx = dx; tc.ky = dy; tc.jx = f(dx); tc.jy = f(dy); };
  const lookBy = (dx, dy, t) => { // finger way in canvas pixels: the same feel on every screen shape; slow = exact (the view turns twice as far as the finger), a fast swipe turns further
    const v = Math.hypot(dx, dy) * ((canvas.clientWidth || W) / W) / Math.max(4, t - tc.lt); tc.lt = t; tc.lv += (v - tc.lv) * 0.35; const px = 2 * Math.tan(fov / 2) / H, k = Math.min(px * (2 + 2.6 * smooth(0.15, 1, tc.lv)), (0.0075 * (canvas.clientWidth || W)) / W) * mine.look / 0.0022;
    mdx += dx * k; mdy += dy * (mine.flip ? -k : k); };
  const pc = (e) => { scr[0] = (e.offsetX * W) / (canvas.clientWidth || 1); scr[1] = (e.offsetY * H) / (canvas.clientHeight || 1); };
  const pd = (e) => {
    canvas.focus(); audioInit();
    if (gx.on) { e.preventDefault(); pc(e); mp.ptrs.set(e.pointerId, [scr[0], scr[1]]); mp.moved = 0; mp.t0 = performance.now(); if (canvas.setPointerCapture) canvas.setPointerCapture(e.pointerId); if (mp.ptrs.size === 2) { const [a, b] = mp.ptrs.values(); mp.pinch = Math.hypot(a[0] - b[0], a[1] - b[1]); } return; }
    if (mp.on) { e.preventDefault(); pc(e); mp.ptrs.set(e.pointerId, [scr[0], scr[1]]); mp.moved = 0; mp.t0 = performance.now(); if (canvas.setPointerCapture) canvas.setPointerCapture(e.pointerId);
      if (mp.ptrs.size === 2) { const [a, b] = mp.ptrs.values(); mp.pinch = Math.hypot(a[0] - b[0], a[1] - b[1]); } return; }
    if (e.pointerType === 'mouse') { // click: select what's under the cursor (or under the crosshair while flying with a locked mouse)
      if (document.pointerLockElement === canvas && e.button !== 0) { document.exitPointerLock(); return; } // right/middle click frees the mouse
      if (document.pointerLockElement === canvas) pick(W / 2, H / 2, 70 * hs); else if (canvas.requestPointerLock) canvas.requestPointerLock(); else { pc(e); pick(scr[0], scr[1], 40 * hs); } // the first click only captures the mouse
      return; }
    e.preventDefault(); tc.on = true; pc(e); const x = scr[0], y = scr[1], id = e.pointerId;
    if (canvas.setPointerCapture) canvas.setPointerCapture(id); tc.tid = id; tc.tx = x; tc.ty = y; tc.tt = performance.now(); tc.tm = 0;
    if (x < W * 0.4 && tc.jid < 0) { tc.jid = id; tc.jox = x; tc.joy = y; tc.jx = tc.jy = tc.kx = tc.ky = 0; }
    else if (tc.lid < 0) { tc.lid = id; tc.lx = x; tc.ly = y; tc.lt = e.timeStamp; tc.lv = 0; }
  };
  const pmv = (e) => {
    if (gx.on) { const o = mp.ptrs.get(e.pointerId); if (!o) return; pc(e); const x = scr[0], y = scr[1];
      if (mp.ptrs.size === 1) { gx.yaw -= ((x - o[0]) * 0.006) / hs; gx.pitch = Math.max(0.05, Math.min(1.52, gx.pitch + ((y - o[1]) * 0.006) / hs)); mp.moved += Math.abs(x - o[0]) + Math.abs(y - o[1]); o[0] = x; o[1] = y; }
      else { o[0] = x; o[1] = y; const [a, b] = mp.ptrs.values(), d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (mp.pinch > 0 && d > 0) gx.dist = Math.max(60, Math.min(9e6, gx.dist * mp.pinch / d)); mp.pinch = d; mp.moved += 99; } return; }
    if (mp.on) { const o = mp.ptrs.get(e.pointerId); if (!o) return; pc(e); const x = scr[0], y = scr[1];
      if (mp.ptrs.size === 1) { mp.yaw -= ((x - o[0]) * 0.006) / hs; mp.pitch += ((y - o[1]) * 0.006) / hs; mp.moved += Math.abs(x - o[0]) + Math.abs(y - o[1]); o[0] = x; o[1] = y; }
      else { o[0] = x; o[1] = y; const [a, b] = mp.ptrs.values(), d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (mp.pinch > 0 && d > 0) mp.zoom *= mp.pinch / d; mp.pinch = d; mp.moved += 99; } return; }
    if (e.pointerType === 'mouse') return; pc(e); const id = e.pointerId;
    if (id === tc.tid) tc.tm = Math.max(tc.tm, Math.abs(scr[0] - tc.tx) + Math.abs(scr[1] - tc.ty));
    if (id === tc.jid) stick(scr[0], scr[1]);
    else if (id === tc.lid) { lookBy(scr[0] - tc.lx, scr[1] - tc.ly, e.timeStamp); tc.lx = scr[0]; tc.ly = scr[1]; }
  };
  const pu = (e) => {
    const id = e.pointerId; if (id === tc.jid) { tc.jid = -1; tc.jx = tc.jy = 0; } if (id === tc.lid) tc.lid = -1;
    if (gx.on) { const o = mp.ptrs.get(id); mp.ptrs.delete(id); if (o && mp.moved < 10 * hs && !mp.ptrs.size && performance.now() - mp.t0 < 450) gxPick(o[0], o[1]); return; }
    if (mp.on) { const o = mp.ptrs.get(id); mp.ptrs.delete(id); if (o && mp.moved < 10 * hs && !mp.ptrs.size && performance.now() - mp.t0 < 450) mp.sel = mapPick(o[0], o[1]); return; }
    if (id === tc.tid) { tc.tid = -1; if (tc.tm < 14 * hs && performance.now() - tc.tt < 320) pick(tc.tx, tc.ty, 46 * hs); } // short tap = select target
  };
  const noCtx = (e) => e.preventDefault(), whl = (e) => { if (gx.on) { e.preventDefault(); gx.dist = Math.max(60, Math.min(9e6, gx.dist * Math.exp(e.deltaY * 0.0015))); return; } if (mp.on) { e.preventDefault(); mp.zoom *= Math.exp(e.deltaY * 0.0015); } };
  window.addEventListener('keydown', kd); window.addEventListener('keyup', ku); window.addEventListener('mousemove', mm); window.addEventListener('blur', letGo); document.addEventListener('visibilitychange', vis);
  canvas.addEventListener('pointerdown', pd); canvas.addEventListener('pointermove', pmv); canvas.addEventListener('pointerup', pu); canvas.addEventListener('pointercancel', pu); canvas.addEventListener('contextmenu', noCtx); canvas.addEventListener('wheel', whl, { passive: false });

  const dist = (i) => { const o = i * 3; return Math.hypot(pos[o] - abs[0], pos[o + 1] - abs[1], pos[o + 2] - abs[2]); };
  const KR = 6371008.8 / 1.2e6, AXES = { luna: 3.844e8, io: 4.218e8, europa: 6.711e8, ganymede: 1.0704e9, titan: 1.2219e9, triton: 3.548e8 }; // real metres per game metre at a world; real distances of the moons from their planets (m)
  const unAU = (x, y, z) => { const S = sys.def.scale, r = Math.hypot(x, y, z) || 1, k = (Math.pow(r / S.au, 1 / S.auExp) * 1.495978707e11) / r; return [x * k, y * k, z * k]; }; // game place -> real place around the star (undoes the squeeze)
  function realTo(i, d = dist(i)) { // real metres from the ship to the surface of world i: exact near a world, the moons' and planets' real distances further out, smooth in between
    const b = sys.list[i], S = b.type === 'station' || b.type === 'comet'; let p = i; while (sys.list[p].parent > 0) p = sys.list[p].parent; const P = sys.list[p];
    if (!P.kn) { const M = sys.def.id === 'sol' ? sys.list.filter((m) => m.parent === p && AXES[m.id]).sort((u, v) => u.a - v.a) : [], k0 = Math.min(4 * P.R, M.length ? 0.62 * M[0].a : 1e99); P.kn = [[Math.log(k0), Math.log(k0 * KR)], ...M.map((m) => [Math.log(m.a), Math.log(AXES[m.id])])]; }
    const K = P.kn, n = K.length - 1, l = Math.log(Math.max(d, 1)); let r;
    if (l <= K[0][0]) r = l + Math.log(S ? 1 + (KR - 1) * smooth(5.5, 10.5, l) : KR); // spacecraft are built full size: true metres beside them
    else if (l <= K[n][0]) { let k = 1; while (l > K[k][0]) k++; const a = K[k - 1], c = K[k]; r = a[1] + ((c[1] - a[1]) * (l - a[0])) / (c[0] - a[0]); }
    else { const o = i * 3, A = unAU(abs[0], abs[1], abs[2]), B = unAU(pos[o], pos[o + 1], pos[o + 2]), w = smooth(0, 1.6, l - K[n][0]); r = (l - K[n][0] + K[n][1]) * (1 - w) + Math.log(Math.hypot(A[0] - B[0], A[1] - B[1], A[2] - B[2]) + 1) * w; }
    return Math.max(0, Math.exp(r) - b.R * (S ? 1 : KR)); }
  const realK = () => { const i = prValid && altT < 0.5 * sys.list[prBody].R ? prBody : ship.ref, d = dist(i), b = sys.list[i], S = b.type === 'station'; if (S && d < 3e4) return 1 + (KR - 1) * smooth(5.5, 10.5, Math.log(d + 1)); return d < 2 * b.R ? KR : (realTo(i, d) + b.R * KR) / d; }; // how many real metres one game metre stands for, here

  // ---- benchmark: 60s scripted tour (Earth → Sun → Saturn rings → Moon) ----
  const BSEG = [ // body, start s, r0,r1 (radii), az0,az1, el0,el1
    ['earth', 0, 7, 1.12, -0.2, 1.6, 0.25, 0.03], ['sun', 15, 9, 1.7, 2.0, 3.4, 0.3, 0.05],
    ['saturn', 28, 4.2, 1.55, 0.3, 1.9, 0.12, 0.012], ['luna', 45, 9, 1.4, 0.4, 2.6, 0.5, 0.12]];
  const bench = { on: false, t: 0, n: 0, seg: -1, lag: new Float64Array(3), v: new Float64Array(3), rel: new Float64Array(3), cpu: new Float32Array(NSLOT), res: null };
  function startBench() { if (!sys.idx.saturn) { switchStarSystem('sol'); } bench.on = true; bench.t = 0; bench.n = 0; bench.seg = -1; bench.res = null; cruise = false; simT = 100; console.log('[SpaceTrotter] benchmark started (60 s)'); }
  function benchCam(dt) {
    let si = 0; for (let i = 0; i < BSEG.length; i++) if (bench.t >= BSEG[i][1]) si = i;
    const s = BSEG[si], end = si + 1 < BSEG.length ? BSEG[si + 1][1] : 60, u = Math.min(1, (bench.t - s[1]) / (end - s[1])), e = u * u * (3 - 2 * u);
    const bi = sys.idx[s[0]], b = sys.list[bi], r = b.R * s[2] * Math.pow(s[3] / s[2], e), el = s[6] + (s[7] - s[6]) * e;
    const az = s[4] + (s[5] - s[4]) * e + (bi ? Math.atan2(-pos[bi * 3 + 2], -pos[bi * 3]) : 0); // relative to the sub-solar direction
    tq.set(b.tq || [0, 0, 0, 1]); qrot(t3, 0, tq, 0, Math.cos(el) * Math.cos(az) * r, Math.sin(el) * r, Math.cos(el) * Math.sin(az) * r);
    const o = bi * 3, k = Math.exp(-dt * (3 + 0.55 * Math.log10(1 + Math.hypot(bench.lag[0], bench.lag[1], bench.lag[2])))); // faster for interplanetary hand-offs
    if (si !== bench.seg) { for (let j = 0; j < 3; j++) bench.lag[j] = bench.n === 0 ? 0 : cam[j] - pos[o + j] - t3[j]; bench.seg = si; }
    for (let j = 0; j < 3; j++) { bench.lag[j] = isFinite(bench.lag[j]) ? bench.lag[j] * k : 0; const nc = pos[o + j] + t3[j] + bench.lag[j]; bench.v[j] = (t3[j] + bench.lag[j] - bench.rel[j]) / Math.max(dt, 1e-4); bench.rel[j] = t3[j] + bench.lag[j]; cam[j] = nc; } // exponential hand-off between segments, exact path inside
    qlook(dq, 0, pos[o] - cam[0], pos[o + 1] - cam[1], pos[o + 2] - cam[2], 0, 1, 0);
    if (bench.n === 0) camQ.set(dq); else qslerp(camQ, 0, dq, 0, 1 - Math.exp(-dt * 3));
    target = bi;
  }
  function stopBench(done) {
    bench.on = false; const n = bench.n; if (!done || n < 10) return;
    const cpu = Array.from(bench.cpu.subarray(1, n)).sort((a, b) => a - b), pct = (a, p) => a[Math.min(a.length - 1, Math.floor(a.length * p))];
    const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
    const res = bench.res = { frames: n, cpuAvg: avg(cpu), cpuP99: pct(cpu, 0.99), gpuAvg: NaN, gpuP50: NaN, gpuP99: NaN, gpuMax: NaN, resolution: W + 'x' + H };
    const report = () => { console.log('[SpaceTrotter] benchmark results'); console.table(res); };
    if (!hasTS) { report(); return; }
    const enc = device.createCommandEncoder(); enc.copyBufferToBuffer(resBuf, 0, rdBuf, 0, n * 256); device.queue.submit([enc.finish()]);
    rdBusy = true;
    rdBuf.mapAsync(GPUMapMode.READ, 0, n * 256).then(() => {
      const v = new BigUint64Array(rdBuf.getMappedRange(0, n * 256)), g = [];
      for (let i = 2; i < n; i++) { const d = Number(v[i * 32 + 1] - v[i * 32]) / 1e6; if (d > 0 && d < 1000) g.push(d); }
      rdBuf.unmap(); rdBusy = false; g.sort((a, b) => a - b);
      if (g.length) { res.gpuAvg = avg(g); res.gpuP50 = pct(g, 0.5); res.gpuP99 = pct(g, 0.99); res.gpuMax = g[g.length - 1]; }
      report();
    });
  }

  // ---- HUD builders (write straight into the preallocated instance array) ----
  let hn = 0; const tb = new Uint8Array(256); let tl = 0;
  const seg = (x0, y0, x1, y1, r, g, b, a, w) => { if (hn >= MAXH) return; const o = hn++ * HSTR; hudF[o] = x0; hudF[o + 1] = y0; hudF[o + 2] = x1; hudF[o + 3] = y1; hudF[o + 4] = r; hudF[o + 5] = g; hudF[o + 6] = b; hudF[o + 7] = a; hudF[o + 8] = -1; hudF[o + 9] = w; };
  const circ = (x, y, r, th, cr, cg, cb, a) => { if (hn >= MAXH) return; const o = hn++ * HSTR; hudF[o] = x; hudF[o + 1] = y; hudF[o + 2] = r; hudF[o + 3] = 0; hudF[o + 4] = cr; hudF[o + 5] = cg; hudF[o + 6] = cb; hudF[o + 7] = a; hudF[o + 8] = -2; hudF[o + 9] = th; };
  const ts = (s) => { for (let i = 0; i < s.length && tl < 255; i++) tb[tl++] = s.charCodeAt(i); };
  const tn = (v, dec) => {
    if (!isFinite(v)) { ts('--'); return; } if (v < 0) { tb[tl++] = 45; v = -v; }
    const m = Math.pow(10, dec); let iv = Math.floor(v), fv = Math.round((v - iv) * m); if (fv >= m) { iv++; fv -= m; }
    let st = tl; do { tb[tl++] = 48 + (iv % 10); iv = Math.floor(iv / 10); } while (iv > 0 && tl < 240);
    for (let a = st, b = tl - 1; a < b; a++, b--) { const t = tb[a]; tb[a] = tb[b]; tb[b] = t; }
    if (dec > 0) { tb[tl++] = 46; st = tl; for (let k = 0; k < dec; k++) { tb[tl++] = 48 + (fv % 10); fv = Math.floor(fv / 10); } for (let a = st, b = tl - 1; a < b; a++, b--) { const t = tb[a]; tb[a] = tb[b]; tb[b] = t; } }
  };
  const tspd = (v) => ts(fmtV(v));
  const tdist = (m) => ts(fmtD(m));
  const tout = (x, y, sz, r, g, b, a, align) => {
    const adv = sz * 0.6; x -= align * tl * adv;
    for (let i = 0; i < tl; i++) { const c = tb[i]; if (c !== 32 && hn < MAXH) { const o = hn++ * HSTR; hudF[o] = x + i * adv; hudF[o + 1] = y; hudF[o + 2] = sz; hudF[o + 4] = r; hudF[o + 5] = g; hudF[o + 6] = b; hudF[o + 7] = a; hudF[o + 8] = c; } }
    tl = 0;
  };
  const occ = new Int32Array(8); let nocc = 0; // bodies big enough on screen to hide HUD lines/markers behind them
  function findOcc() { nocc = 0; for (let i = 0; i < sys.n && nocc < 8; i++) { const b = sys.list[i]; if (!b.sphere) continue; const o = i * 3, x = pos[o] - cam[0], y = pos[o + 1] - cam[1], z = pos[o + 2] - cam[2], d = Math.hypot(x, y, z);
    if (d < b.R * 1.0005 || (b.R / d) / tanY() * H * 0.5 > 6 * hs) occ[nocc++] = i; } }
  const occluded = (px, py, pz, skip) => { const pl = Math.hypot(px, py, pz); if (pl < 1e-6) return false; const ux = px / pl, uy = py / pl, uz = pz / pl;
    for (let k = 0; k < nocc; k++) { const i = occ[k]; if (i === skip) continue; const o = i * 3, cx = pos[o] - cam[0], cy = pos[o + 1] - cam[1], cz = pos[o + 2] - cam[2], R = sys.list[i].R, tca = cx * ux + cy * uy + cz * uz;
      if (tca < 0) continue; const d2 = cx * cx + cy * cy + cz * cz - tca * tca; if (d2 < R * R && tca - Math.sqrt(R * R - d2) < pl) return true; } return false; };
  const hidden = (i) => { const o = i * 3; return sys.list[i].off || occluded(pos[o] - cam[0], pos[o + 1] - cam[1], pos[o + 2] - cam[2], i); };
  const lab = (t, x, y) => { ts(t); tout(x, y + 3 * hs, 15 * hs, 0.5, 0.72, 0.9, 0.85, 0); }; // dim panel label
  const strip = (x, y, a) => { // small print on a dark strip, in two lines where the screen is too narrow; returns how many lines
    const n = tl, fit = Math.floor((W - 2 * x) / (6 * hs)); let cut = n; if (n > fit) { cut = fit; while (cut > 20 && tb[cut] !== 32) cut--; }
    const rest = Array.from(tb.subarray(cut < n ? cut + 1 : n, n)), line = (yy) => { seg(x - 3 * hs, yy + 5.5 * hs, x + (tl * 6 + 3) * hs, yy + 5.5 * hs, 0.01, 0.025, 0.05, 0.5 * a, 15 * hs); tout(x, yy, 10 * hs, 0.85, 0.92, 1, a, 0); };
    tl = cut; line(y); if (!rest.length) return 1; for (const c of rest) tb[tl++] = c; line(y + 15 * hs); return 2; };
  const tanY = () => Math.tan(fov / 2);
  const project = (x, y, z) => { // camera-relative f64 point -> screen px in scr[], returns false if behind
    const vz = x * fw[0] + y * fw[1] + z * fw[2]; if (vz < 1e-3) return false;
    const ty = tanY(), tx = ty * W / H;
    scr[0] = (0.5 + 0.5 * (x * rt[0] + y * rt[1] + z * rt[2]) / (vz * tx)) * W; scr[1] = (0.5 - 0.5 * (x * up[0] + y * up[1] + z * up[2]) / (vz * ty)) * H; scr[2] = vz; return true;
  };
  function boltHud(s) { // ground strike: a jagged channel from the cloud base to the ground (also in photo mode)
    if (lw.bolt && lw.bolt.pts && !mp.on) { const B = lw.bolt, v = pulseAt(B.t); if (v > 0 && ship.ref === B.ref) { // ground strike: a jagged channel from the cloud base to the ground
      const pr = [], line = (P, wc, wg, a) => { for (let i = 0; i + 1 < P.length; i++) { const p0 = P[i], p1 = P[i + 1]; if (!project(p0[0] - ship.off[0] + (abs[0] - cam[0]), p0[1] - ship.off[1] + (abs[1] - cam[1]), p0[2] - ship.off[2] + (abs[2] - cam[2]))) continue; const x0 = scr[0], y0 = scr[1];
        if (!project(p1[0] - ship.off[0] + (abs[0] - cam[0]), p1[1] - ship.off[1] + (abs[1] - cam[1]), p1[2] - ship.off[2] + (abs[2] - cam[2]))) continue; seg(x0, y0, scr[0], scr[1], 0.6, 0.7, 1, 0.22 * a, wg); seg(x0, y0, scr[0], scr[1], 0.92, 0.95, 1, a, wc); } };
      line(B.pts, 2.6 * s, 18 * s, Math.min(1, v * 1.2)); for (const b of B.br) line(b, 1.3 * s, 8 * s, Math.min(1, v) * 0.8);
    } }
  }
  function orbitPath(i, cr, cg, cb, a, w) { // projected orbit ellipse of body i around its parent
    const b = sys.list[i], p = b.parent * 3, N = b.ecc > 0 ? 160 : 128; let px = 0, py = 0, ok = false;
    if (b.jpl) { jplSet(b, (jdNow() - 2451545) / 36525); for (let k = 0; k <= 160; k++) { jplPos((k / 160) * 6.283185307179586, kp); const v = project(kp[0] - cam[0], kp[1] - cam[1], kp[2] - cam[2]) && !occluded(kp[0] - cam[0], kp[1] - cam[1], kp[2] - cam[2], -1);
      if (v && ok && Math.abs(scr[0] - px) + Math.abs(scr[1] - py) < 4 * W) seg(px, py, scr[0], scr[1], cr, cg, cb, a, w); ok = v; px = scr[0]; py = scr[1]; } return; }
    for (let k = 0; k <= N; k++) {
      const M = (k / N) * 6.283185307179586; let x, z;
      if (b.ecc > 0) { x = b.a * (Math.cos(M) - b.ecc); z = b.a * Math.sqrt(1 - b.ecc * b.ecc) * Math.sin(M); } else { x = b.a * Math.cos(M); z = b.a * Math.sin(M); }
      const y = -z * Math.sin(b.inc), zi = z * Math.cos(b.inc), cn = Math.cos(b.node), sn = Math.sin(b.node);
      let qx = pos[p] + x * cn - zi * sn - cam[0], qy = pos[p + 1] + y - cam[1], qz = pos[p + 2] + x * sn + zi * cn - cam[2];
      if (b.me) { const m = b.me, Om = m[1] * D2R, ci = Math.cos(m[2] * D2R), F = b.mf, ox = Math.cos(Om) * Math.cos(M) - Math.sin(Om) * Math.sin(M) * ci, oy = Math.sin(Om) * Math.cos(M) + Math.cos(Om) * Math.sin(M) * ci, oz = Math.sin(M) * Math.sin(m[2] * D2R); // real orbit plane
        qx = pos[p] + b.a * (ox * F[0][0] + oy * F[1][0] + oz * F[2][0]) - cam[0]; qy = pos[p + 1] + b.a * (ox * F[0][1] + oy * F[1][1] + oz * F[2][1]) - cam[1]; qz = pos[p + 2] + b.a * (ox * F[0][2] + oy * F[1][2] + oz * F[2][2]) - cam[2]; }
      const v = project(qx, qy, qz) && !occluded(qx, qy, qz, -1);
      if (v && ok && Math.abs(scr[0] - px) + Math.abs(scr[1] - py) < 4 * W) seg(px, py, scr[0], scr[1], cr, cg, cb, a, w);
      ok = v; px = scr[0]; py = scr[1];
    }
  }
  const col3 = new Float32Array(3);
  const bodyCol = (i) => { const b = sys.list[i], c = b.type === 'star' ? b.star.color : b.type === 'station' ? null : b.def.surface && b.def.surface.c && b.def.surface.c[0];
    if (!c) { col3[0] = 0.55; col3[1] = 0.8; col3[2] = 1; } else for (let j = 0; j < 3; j++) col3[j] = Math.min(1, Math.pow(c[j], 0.6) * (b.type === 'star' ? 1.3 : 1.15)); return col3; };
  const lx = new Float32Array(MAXB), ly = new Float32Array(MAXB), lv = new Uint8Array(MAXB), lbx = new Float32Array(64 * 3);
  const inMap = (i) => !sys.list[i].off && (i === mp.focus || sys.list[i].parent === mp.focus);
  const mapR = (i, pr, s) => { const b = sys.list[i]; return Math.max(pr, (i === mp.focus && i ? 10 : b.type === 'star' ? 9 : b.type === 'planet' ? Math.max(3.5, Math.min(9, 3 + Math.log10(b.R / 2e5) * 2.5)) : b.type === 'moon' ? 4 : 3) * s); };
  function mapPick(x, y) { let bi = -1, bd = (40 * hs) ** 2;
    for (let i = 0; i < sys.n; i++) { if (!inMap(i)) continue; const o = i * 3; if (!project(pos[o] - cam[0], pos[o + 1] - cam[1], pos[o + 2] - cam[2])) continue;
      const r = mapR(i, (sys.list[i].R / scr[2]) / tanY() * H * 0.5, hs), d2 = (scr[0] - x) ** 2 + (scr[1] - y) ** 2; if (d2 < Math.max(bd, r * r)) { bd = d2; bi = i; } }
    return bi; }
  const LMAX = { c: [0, 0.5, 0.2, 0.07], m: [0, 0.25, 0.1, 0.1], s: [0, 2.2, 0.8, 0.8], o: [0, 4, 4, 4], x: [0, 1.5, 0.5, 0.5], l: [0, 0.6, 0.25, 0.25], d: [0, 0.1, 0.1, 0.1], n: [0, 0.2, 0.1, 0.1], h: [0, 0.12, 0.06, 0.06] }, LMIN = { s: 0.015, o: 0.1 };
  function lmHud(s) { // landmark labels on the body you are near: rank-gated by altitude, horizon-culled, decluttered
    let nl = 0; const lh = 15 * s;
    for (let k = 0; k < sys.lm.length; k++) {
      const m = sys.lm[k], b = sys.list[m.bi], o = m.bi * 3, cx = cam[0] - pos[o], cy = cam[1] - pos[o + 1], cz = cam[2] - pos[o + 2], d = Math.hypot(cx, cy, cz), al = (d - b.R) / b.R;
      const mx = LMAX[m.kind][m.rank], mn = LMIN[m.kind] || 0; if (al > mx || al < mn * 0.7) continue;
      qrot(t3, 0, bq, m.bi * 4, m.dir[0], m.dir[1], m.dir[2]); const hz = (cx * t3[0] + cy * t3[1] + cz * t3[2]) / b.R; if (hz < 1.0002) continue; // behind the horizon
      const r0 = b.R * (1 + m.elev * m.ek), rr = r0 + Math.min(b.R * 1e-4, Math.hypot(t3[0] * r0 - cx, t3[1] * r0 - cy, t3[2] * r0 - cz) * 0.012); if (!project(t3[0] * rr - cx, t3[1] * rr - cy, t3[2] * rr - cz)) continue;
      const x = scr[0], y = scr[1]; if (x < 0 || y < (tc.on ? (canvas.clientWidth < 560 ? 136 : 88) * s : 0) || x > W || y > H) continue;
      const a = Math.min(1, (mx - al) / (mx * 0.25)) * (mn ? smooth(mn * 0.7, mn, al) : 1) * (ap.on && ap.k === k ? 1 : 0.9), wl = m.name.length * lh * 0.6, w = m.kind === 's' || m.kind === 'o', tx = w ? Math.max(6 * s, Math.min(W - wl - 6 * s, x - wl / 2)) : x + 9 * s + wl > W - 4 * s ? x - 9 * s - wl : x + 9 * s; let hit = false;
      if (tc.on) { const c = H / (canvas.clientHeight || H), e = (H - y) / c; if (e < 246 && (tx < 196 * c || tx + wl > W - (e < 90 ? 172 : 92) * c)) continue; }
      for (let j = 0; j < nl && !hit; j++) hit = Math.abs(lbx[j * 3] + lbx[j * 3 + 2] / 2 - tx - wl / 2) < (lbx[j * 3 + 2] + wl) / 2 + 6 * s && Math.abs(lbx[j * 3 + 1] - y) < lh * 1.2;
      if (hit || nl >= 64) continue; lbx[nl * 3] = tx; lbx[nl * 3 + 1] = y; lbx[nl * 3 + 2] = wl; nl++;
      const cr = m.kind === 'm' ? 1 : w ? 0.6 : m.kind === 'l' ? 0.6 : 1, cg = m.kind === 'm' ? 0.75 : w ? 0.85 : 1, cb = m.kind === 'm' ? 0.45 : w ? 1 : m.kind === 'l' ? 0.7 : 1, tgt = ap.k === k && (ap.on || ap.pend);
      if (!w) circ(x, y, (tgt ? 6 : 3.5) * s, 1.6 * s, cr, cg, cb, a); if (tgt) circ(x, y, 12 * s, 2 * s, 1, 0.8, 0.3, a);
      ts(m.name); tout(tx, y - 8 * s, lh, cr, cg, cb, a, 0);
    }
  }
  const sd3 = new Float64Array(3);
  // ---- constellations: lines + names in the sky. Auto: inside Earth's air from dusk (sun 3-10 degrees below the horizon) to dawn; Always; Off (C / menu)
  let conMode = 0; try { conMode = +(localStorage.getItem('spacetrotter.constellations') || 0) % 3; } catch (e) { /* ignore */ }
  const cd0 = new Float64Array(3), cd1 = new Float64Array(3);
  const conOcc = (d) => { for (let i = 0; i < sys.n; i++) { const b = sys.list[i]; if (!b.sphere) continue; const o = i * 3, qx = pos[o] - cam[0], qy = pos[o + 1] - cam[1], qz = pos[o + 2] - cam[2], tt = qx * d[0] + qy * d[1] + qz * d[2];
      if (tt > 0 && qx * qx + qy * qy + qz * qz - tt * tt < b.R * b.R) return true; } return false; };
  function conHud(s) { if (conMode === 2 || STARS[here].id !== 'sol' || gx.a > 0.02 || mp.a > 0.02 || wp.on) return; let al = 1;
    if (conMode === 0) { const eb = sys.idx.earth; if (inAtm < 0 || inAtm !== eb) return; const o = eb * 3, ux = cam[0] - pos[o], uy = cam[1] - pos[o + 1], uz = cam[2] - pos[o + 2], ul = Math.hypot(ux, uy, uz),
        sx = pos[0] - cam[0], sy = pos[1] - cam[1], sz = pos[2] - cam[2], sl = Math.hypot(sx, sy, sz), se = (ux * sx + uy * sy + uz * sz) / (ul * sl); // sine of the sun's altitude
      al = Math.max(0, Math.min(1, (-se - 0.05) / 0.12)) * (1 - lw.k * lw.p[0]); if (al <= 0.02) return; } // and none under overcast
    let best = -1, bd = 0.14;
    for (let c = 0; c < CONSTELLATIONS.length; c++) { const C = CONSTELLATIONS[c];
      for (const ln of C.lines) for (let j = 1; j < ln.length; j++) { const a = ln[j - 1], b = ln[j]; cd0[0] = a[0]; cd0[1] = a[1]; cd0[2] = a[2]; cd1[0] = b[0]; cd1[1] = b[1]; cd1[2] = b[2];
        if (conOcc(cd0) || conOcc(cd1)) continue; if (!project(a[0] * 1e13, a[1] * 1e13, a[2] * 1e13)) continue; const x0 = scr[0], y0 = scr[1]; if (!project(b[0] * 1e13, b[1] * 1e13, b[2] * 1e13)) continue;
        if (Math.max(x0, scr[0]) < 0 || Math.min(x0, scr[0]) > W || Math.max(y0, scr[1]) < 0 || Math.min(y0, scr[1]) > H) continue;
        seg(x0, y0, scr[0], scr[1], 0.5, 0.7, 1, 0.32 * al, 1.3 * s); }
      const L = C.lab; cd0[0] = L[0]; cd0[1] = L[1]; cd0[2] = L[2]; if (conOcc(cd0) || !project(L[0] * 1e13, L[1] * 1e13, L[2] * 1e13)) continue; const x = scr[0], y = scr[1]; if (x < 0 || y < 0 || x > W || y > H) continue;
      ts(C.name.toUpperCase()); tout(x, y, 13 * s, 0.6, 0.78, 1, 0.55 * al, 0.5);
      const dc = Math.hypot(x / W - 0.5, (y / H - 0.5) * H / W); if (dc < bd) { bd = dc; best = c; } }
    if (best >= 0 && al >= 0.99 && (conMode === 0 || inAtm >= 0)) passStamp('con', CONSTELLATIONS[best].id, CONSTELLATIONS[best].name);
    if (best >= 0 && !photo) { const C = CONSTELLATIONS[best]; if (project(C.lab[0] * 1e13, C.lab[1] * 1e13, C.lab[2] * 1e13)) { ts(C.fact); tout(scr[0], scr[1] + 18 * s, 13 * s, 0.85, 0.9, 1, 0.8 * al, 0.5); } } }
  function starHud(s, labels) { // catalogue stars as soft glows; named near the crosshair or when selected for warp
    if (STARS[here].gal || (inAtm >= 0 && lw.k * lw.p[0] > 0.5)) return; let nl = 0; // overcast: no stars
    if (inAtm >= 0) { const o = inAtm * 3, d = Math.hypot(cam[0] - pos[o], cam[1] - pos[o + 1], cam[2] - pos[o + 2]), c = Math.hypot(cam[0], cam[1], cam[2]) || 1; // daylit sky: no star glows
      if (((cam[0] - pos[o]) * -cam[0] + (cam[1] - pos[o + 1]) * -cam[1] + (cam[2] - pos[o + 2]) * -cam[2]) / (d * c) > -0.1) return; }
    for (let k = 0; k < STARS.length; k++) { if (k === here || STARS[k].gal) continue; const st = STARS[k], dl = starDir(k, sd3);
      if (!project(sd3[0] * 1e13, sd3[1] * 1e13, sd3[2] * 1e13)) continue; const x = scr[0], y = scr[1]; if (x < 0 || y < 0 || x > W || y > H) continue;
      let occ = false; for (let i = 0; i < sys.n && !occ; i++) { const b = sys.list[i]; if (!b.sphere) continue; const o = i * 3, qx = pos[o] - cam[0], qy = pos[o + 1] - cam[1], qz = pos[o + 2] - cam[2], tt = qx * sd3[0] + qy * sd3[1] + qz * sd3[2];
        occ = tt > 0 && qx * qx + qy * qy + qz * qz - tt * tt < b.R * b.R * 1.1; } if (occ) continue;
      const c = SCOL[st.cls], lum = Math.log10(st.rad * st.rad * ({ O: 30, B: 12, A: 3, F: 1.5, G: 1, K: 0.5, M: 0.15 })[st.cls] + 1e-3) - 2 * Math.log10(Math.max(dl, 1)), sel = k === wsel; if (lum < -3.8 && !sel) continue; const r = Math.max(1.2, Math.min(7, 3.6 + lum * 1.15)) * s;
      circ(x, y, r * 2.4, 0, c[0], c[1], c[2], 0.16); circ(x, y, r, 0, Math.min(1, c[0] * 0.5 + 0.55), Math.min(1, c[1] * 0.5 + 0.55), Math.min(1, c[2] * 0.5 + 0.55), 0.95); if (labels === false) continue;
      const near = Math.abs(x - W / 2) < W * 0.12 && Math.abs(y - H / 2) < H * 0.12;
      if (sel) { circ(x, y, r + 9 * s, 2 * s, 1, 0.8, 0.3, 0.95); }
      if (sel || (near && lum > -2.6 && nl < 8)) { const lx = x + r + 10 * s, wl = (st.name.length + 9) * 15 * s * 0.6; let hit = false; // bright stars only, no overlaps
        for (let j = 0; j < nl && !hit && !sel; j++) hit = Math.abs(lbx[j * 3] + lbx[j * 3 + 2] / 2 - lx - wl / 2) < (lbx[j * 3 + 2] + wl) / 2 + 6 * s && Math.abs(lbx[j * 3 + 1] - y) < 20 * s;
        if (hit) continue; if (nl < 64) { lbx[nl * 3] = lx; lbx[nl * 3 + 1] = y; lbx[nl * 3 + 2] = wl; nl++; }
        ts(st.name); ts('  '); tn(dl, dl < 100 ? 1 : 0); ts(' ly'); tout(lx, y - 8 * s, 15 * s, sel ? 1 : c[0], sel ? 0.85 : c[1], sel ? 0.4 : c[2], sel ? 1 : 0.75, 0); } }
  }
  function mapHud(s) { // HUD while the camera is out in map view: bright orbits, coloured markers, labels, the ship
    const fa = smooth(0.25, 1, mp.a), f = mp.focus;
    for (let i = 1; i < sys.n; i++) if (sys.list[i].parent === f && !sys.list[i].norad) orbitPath(i, i === target ? 0.5 : 0.4, i === target ? 1 : 0.7, i === target ? 0.8 : 1, fa * (i === target ? 0.85 : sys.list[i].type === 'comet' ? 0.3 : 0.45), (i === target ? 2 : 1.3) * s);
    for (let i = 0; i < sys.n; i++) {
      if (!inMap(i)) continue; const o = i * 3; if (!project(pos[o] - cam[0], pos[o + 1] - cam[1], pos[o + 2] - cam[2])) continue;
      const b = sys.list[i], x = scr[0], y = scr[1], pr = (b.R / scr[2]) / tanY() * H * 0.5, r = mapR(i, pr, s), c = bodyCol(i);
      if (pr < r) circ(x, y, r, 0, c[0], c[1], c[2], fa);
      if (i === mp.sel) circ(x, y, r + 7 * s, 2.5 * s, 1, 0.8, 0.3, fa); if (i === target) circ(x, y, r + (i === mp.sel ? 13 : 7) * s, 2 * s, 0.5, 1, 0.8, fa);
      lx[i] = x + r + 8 * s; ly[i] = y; lv[i] = 1;
    }
    if (!sys.byR) sys.byR = sys.list.map((_, i) => i).sort((a, b) => sys.list[b].R - sys.list[a].R); // label priority: big bodies first
    let nl = 0; const lh = 17 * s;
    for (let pass = 0; pass < 2; pass++) for (let q = 0; q < sys.n; q++) {
      const i = sys.byR[q], imp = i === target || i === mp.sel; if (!lv[i] || (pass === 0) !== imp) continue; lv[i] = 0;
      let nk = 0; if (f === 0 && i) for (let j = 1; j < sys.n; j++) if (sys.list[j].parent === i) nk++;
      const b = sys.list[i], wl = (b.name.length + (nk ? 4 : 0)) * lh * 0.6; let hit = false;
      for (let k = 0; k < nl && !hit; k++) hit = Math.abs(lbx[k * 3] + lbx[k * 3 + 2] / 2 - lx[i] - wl / 2) < (lbx[k * 3 + 2] + wl) / 2 + 4 * s && Math.abs(lbx[k * 3 + 1] - ly[i]) < lh * 1.1;
      if (hit || nl >= 64) continue; lbx[nl * 3] = lx[i]; lbx[nl * 3 + 1] = ly[i]; lbx[nl * 3 + 2] = wl; nl++;
      ts(b.name); if (nk) { ts('  +'); tn(nk, 0); } tout(lx[i], ly[i] - 9 * s, lh, disc[i] ? 0.8 : 1, disc[i] ? 0.92 : 0.78, disc[i] ? 1 : 0.35, fa, 0);
    }
    if (project(abs[0] - cam[0], abs[1] - cam[1], abs[2] - cam[2])) { // the ship: arrow along its heading
      const x = scr[0], y = scr[1], k = Math.hypot(abs[0] - cam[0], abs[1] - cam[1], abs[2] - cam[2]) * 0.03;
      let ax = 0, ay = -1; if (project(abs[0] + fw0[0] * k - cam[0], abs[1] + fw0[1] * k - cam[1], abs[2] + fw0[2] * k - cam[2])) { const l = Math.hypot(scr[0] - x, scr[1] - y); if (l > 1e-3) { ax = (scr[0] - x) / l; ay = (scr[1] - y) / l; } }
      const L = 13 * s; seg(x + ax * L, y + ay * L, x - ax * L * 0.6 - ay * L * 0.6, y - ay * L * 0.6 + ax * L * 0.6, 1, 0.76, 0.35, fa, 3 * s); seg(x + ax * L, y + ay * L, x - ax * L * 0.6 + ay * L * 0.6, y - ay * L * 0.6 - ax * L * 0.6, 1, 0.76, 0.35, fa, 3 * s);
      seg(x - ax * L * 0.6 - ay * L * 0.6, y - ay * L * 0.6 + ax * L * 0.6, x - ax * L * 0.6 + ay * L * 0.6, y - ay * L * 0.6 - ax * L * 0.6, 1, 0.76, 0.35, fa, 3 * s);
      ts('YOU'); tout(x + 14 * s, y + 6 * s, 15 * s, 1, 0.76, 0.35, fa, 0);
    }
  }
  const crS = [{ k: null, t: 0, h: 0 }, { k: null, t: 0, h: 0 }]; // data credits on the HUD: shown for a few seconds when a source first appears (or changes), then they fade; all of them stay under Data & credits
  const crFade = (c, on, key, dt) => { if (!on) { if ((c.h += dt) > 120) c.k = null; return 0; } c.h = 0; if (key !== c.k) { c.k = key; c.t = 0; } c.t += dt; return 0.4 * Math.max(0, Math.min(1, (10 - c.t) / 2)); };
  function buildHud(dt, spd) {
    hn = 0; const ch = canvas.clientHeight || H, s = hs = (H / ch) * Math.max(0.85, Math.min(1.45, ch / 850)), cx = W / 2, cy = H / 2; // HUD scale from CSS size: readable on phones and 4K alike
    if (photo && !mp.on) { if (!wp.on && gx.a <= 0.5 && mp.a <= 0.02) { conHud(s); starHud(s, false); } boltHud(s); return; } // photo mode: only the real stars (part of the sky)
    if (wp.on) { const st = STARS[wp.dest], rem = wp.ly * (1 - smooth(0, 1, Math.min(1, Math.max(0, (wp.t - WT1) / WT2)))), a = wp.t > WT1 + WT2 ? Math.max(0, 1 - (wp.t - WT1 - WT2) / WT3 * 2) : 1;
      ts(wp.t < WT1 ? 'SPOOLING' : wp.t < WT1 + WT2 ? 'IN WARP' : 'ARRIVING'); tout(cx, H - 120 * s, 15 * s, 0.6, 0.85, 1, 0.8 * a, 0.5);
      ts(st.name); tout(cx, H - 98 * s, 28 * s, 1, 1, 1, a, 0.5); if (rem > 1e5) { tn(rem / 1e6, 2); ts(' million ly'); } else { tn(rem, rem < 10 ? 2 : 1); ts(' ly'); } tout(cx, H - 58 * s, 20 * s, 1, 0.8, 0.4, a, 0.5);
      const bw = 160 * s, pr = Math.min(1, wp.t / (WT1 + WT2)); seg(cx - bw, H - 28 * s, cx + bw, H - 28 * s, 0.3, 0.4, 0.5, 0.4 * a, 3 * s); seg(cx - bw, H - 28 * s, cx - bw + 2 * bw * pr, H - 28 * s, 1, 0.8, 0.4, a, 3 * s); return; }
    findOcc();
    if (gx.a > 0.5) { gxHud(s); return; }
    if (mp.a > 0.02) { mapHud(s); return; }
    // orbit paths: planets around the star + moons/stations of the local planet
    const loc = ship.ref > 0 ? (sys.list[ship.ref].parent > 0 ? sys.list[ship.ref].parent : ship.ref) : -1;
    for (let i = 1; i < sys.n && !prValid; i++) { const b = sys.list[i]; if (b.parent === 0 || b.parent === loc) orbitPath(i, 0.35, 0.7, 1, i === target ? 0.55 : 0.16, 1.2 * s); }
    // body markers + names
    for (let i = 0; i < sys.n; i++) {
      const o = i * 3; if (!project(pos[o] - cam[0], pos[o + 1] - cam[1], pos[o + 2] - cam[2])) continue;
      const b = sys.list[i], prad = (b.R / scr[2]) / tanY() * H * 0.5;
      if (i === target || prad > 60 || scr[0] < 0 || scr[1] < 0 || scr[0] > W || scr[1] > H) continue;
      if (b.type === 'station' && dist(i) > 2e8) continue;
      if (b.type === 'moon' && b.parent !== loc && b.parent !== ship.ref) continue;
      if (hidden(i)) continue;
      const x = scr[0], y = scr[1], C = disc[i] ? 0.55 : 1, Cg = disc[i] ? 0.9 : 0.72, Cb = disc[i] ? 1 : 0.3; // amber = uncharted
      circ(x, y, 4.5 * s, 1.6 * s, C, Cg, Cb, 0.7);
      ts(b.name); tout(x + 10 * s, y - 9 * s, 17 * s, C, Cg, Cb, 0.8, 0);
    }
    if (sys.lm.length && !bench.on) lmHud(s); if (!bench.on) tcHud(s);
    if (!bench.on) { conHud(s); starHud(s); }
    // target bracket / off-screen arrow
    const to = target * 3, tbdy = sys.list[target], td = dist(target);
    const rNow = realTo(target); if (rTgt !== target) { rTgt = target; rLast = rNow; rClose = 0; } closing += ((lastDist - td) / Math.max(dt, 1e-4) - closing) * Math.min(1, dt * 4); lastDist = td; rClose += ((rLast - rNow) / Math.max(dt, 1e-4) - rClose) * Math.min(1, dt * 4); rLast = rNow;
    const tx = pos[to] - cam[0], ty = pos[to + 1] - cam[1], tz = pos[to + 2] - cam[2];
    const vis = project(tx, ty, tz) && scr[0] > 0 && scr[1] > 0 && scr[0] < W && scr[1] < H;
    const behind = occluded(tx, ty, tz, target); // on the other side of a world: only a faint hint of the direction, no name
    if (vis && behind && !(prValid && prBody === target)) { const x = scr[0], y = scr[1], r = 16 * s, l = 6 * s; for (let k = 0; k < 4; k++) { const sx = k & 1 ? 1 : -1, sy = k & 2 ? 1 : -1; seg(x + sx * r, y + sy * r, x + sx * (r - l), y + sy * r, 0.5, 1, 0.8, 0.3, 1.6 * s); seg(x + sx * r, y + sy * r, x + sx * r, y + sy * (r - l), 0.5, 1, 0.8, 0.3, 1.6 * s); } }
    else if (vis && !(prValid && prBody === target)) {
      const e = smooth(0, 0.35, tgtT), x = scr[0], y = scr[1], r = Math.max(24 * s, (tbdy.R * (tbdy.sphere ? 1.05 : 2)) / scr[2] / tanY() * H * 0.5) * (1 + 2.5 * (1 - e)), l = Math.min(r * 0.4, 30 * s);
      if (tgtT < 1.6) { const a = 1 - smooth(0.8, 1.6, tgtT); seg(cx, cy, x, y, 0.5, 1, 0.8, 0.5 * a, 1.5 * s); circ(x, y, r * 1.15, 2 * s, 0.5, 1, 0.8, 0.6 * a * e); } // lock-on: brackets snap in, link line from the crosshair
      if (!tc.on || r <= W * 0.42) for (let k = 0; k < 4; k++) { const sx = k & 1 ? 1 : -1, sy = k & 2 ? 1 : -1; seg(x + sx * r, y + sy * r, x + sx * (r - l), y + sy * r, 0.5, 1, 0.8, 0.95, 2.2 * s); seg(x + sx * r, y + sy * r, x + sx * r, y + sy * (r - l), 0.5, 1, 0.8, 0.95, 2.2 * s); }
      const slim = canvas.clientWidth < 560, lx = Math.min(x + r + 10 * s, W - 260 * s), ly = Math.max(y - r, (slim ? 215 : 100) * s);
      if ((slim || tc.on) && r > W * 0.42) { /* no second label */ } else { if (tgtT < 2) { ts('TARGET LOCKED'); tout(lx, ly - 22 * s, 14 * s, 0.5, 1, 0.8, 1 - smooth(1.2, 2, tgtT), 0); }
      ts(tbdy.name); tout(lx, ly, 22 * s, 0.65, 1, 0.85, 1, 0);
      tdist(rNow); ts('   '); tspd(Math.abs(rClose) < 1 ? 0 : rClose); tout(lx, ly + 27 * s, 17 * s, 0.65, 1, 0.85, 0.85, 0);
      if (!disc[target]) { ts('NOT VISITED YET: fly close to stamp it'); tout(lx, ly + 50 * s, 16 * s, 1, 0.72, 0.3, 0.9, 0); } }
    } else if (!vis && !(prValid && prBody === target)) {
      let ax = tx * rt[0] + ty * rt[1] + tz * rt[2], ay = -(tx * up[0] + ty * up[1] + tz * up[2]); const l = Math.hypot(ax, ay) || 1; ax /= l; ay /= l;
      const R = Math.min(W, H) * 0.4, x = cx + ax * R, y = cy + ay * R, k = 18 * s;
      seg(x, y, x - ax * k - ay * k * 0.6, y - ay * k + ax * k * 0.6, 0.5, 1, 0.8, 0.95, 3 * s); seg(x, y, x - ax * k + ay * k * 0.6, y - ay * k - ax * k * 0.6, 0.5, 1, 0.8, 0.95, 3 * s);
      if (!behind) { ts(tbdy.name); tout(x - ax * 46 * s, y - ay * 46 * s - 9 * s, 18 * s, 0.65, 1, 0.85, 0.95, 0.5); }
    }
    // space dust: world-anchored motes in a wrapped box around the camera (reference-body frame) → speed streaks
    const dvx = ship.vel[0] + fv[0], dvy = ship.vel[1] + fv[1], dvz = ship.vel[2] + fv[2], dsp = Math.hypot(dvx, dvy, dvz); // motion relative to the dust frame
    if (!bench.on && !cruise && dsp > 3 && !prValid) {
      const D = Math.max(256, Math.pow(4, Math.ceil(Math.log(dsp * 2.5) / Math.log(4)))), h = D / 2, kv = Math.min(0.12, (0.3 * D) / dsp), fa = Math.min(1, (dsp - 3) / 30);
      const ox = cam[0] - pos[anc * 3], oy = cam[1] - pos[anc * 3 + 1], oz = cam[2] - pos[anc * 3 + 2];
      for (let i = 0; i < 160; i++) {
        let x = dust[i * 3] * D - ox, y = dust[i * 3 + 1] * D - oy, z = dust[i * 3 + 2] * D - oz;
        x -= D * Math.floor(x / D) + h; y -= D * Math.floor(y / D) + h; z -= D * Math.floor(z / D) + h; // wrap into [-h, h)
        const r = Math.hypot(x, y, z) / h; if (r > 1 || !project(x, y, z)) continue; const ax = scr[0], ay = scr[1];
        if (!project(x + dvx * kv, y + dvy * kv, z + dvz * kv)) continue;
        const a = fa * 0.85 * (1 - r) * (1 - r); seg(ax, ay, scr[0], scr[1], 0.75, 0.85, 1, a, 1.4 * s);
      }
    }
    // (no pitch ladder or centre readouts near the surface: altitude and vertical speed live in the telemetry panel)
    // supercruise charge ring
    if (charge >= 0) { const k = 1 - charge / 1.2, R = 50 * s, N = Math.max(1, Math.floor(40 * k));
      circ(cx, cy, R, 1.2 * s, 1, 0.8, 0.3, 0.25);
      for (let i = 0; i < N; i++) { const a0 = -1.5708 + (i / 40) * 6.2832, a1 = -1.5708 + ((i + 1) / 40) * 6.2832; seg(cx + Math.cos(a0) * R, cy + Math.sin(a0) * R, cx + Math.cos(a1) * R, cy + Math.sin(a1) * R, 1, 0.8, 0.3, 0.95, 4 * s); }
      ts('CHARGING SUPERCRUISE'); tout(cx, cy + 70 * s, 19 * s, 1, 0.8, 0.3, 0.95, 0.5); }
    // event banner (atmosphere entry/exit, surface approach, touchdown)
    if (bannerT > 0) { const s2 = s * (tc.on ? 0.68 : 1); const a = Math.min(1, bannerT * 1.5, (3.2 - bannerT) * 5), by = H * (tr.k >= 0 ? (canvas.clientWidth < 560 ? 0.56 : 0.34) : tc.on ? 0.41 : 0.72), bw = Math.min(W * 0.5 - 10 * s2, (bannerS.length * 15 + 60) * s);
      seg(cx - bw, by, cx + bw, by, 0.02, 0.03, 0.05, 0.5 * a, 46 * s2); seg(cx - bw, by - 23 * s2, cx + bw, by - 23 * s2, bannerHot ? 1 : 0.5, bannerHot ? 0.55 : 1, bannerHot ? 0.2 : 0.8, 0.8 * a, 2 * s2); seg(cx - bw, by + 23 * s2, cx + bw, by + 23 * s2, bannerHot ? 1 : 0.5, bannerHot ? 0.55 : 1, bannerHot ? 0.2 : 0.8, 0.8 * a, 2 * s2);
      ts(bannerS); tout(cx, by - 12 * s2, 24 * s2, bannerHot ? 1 : 0.7, bannerHot ? 0.75 : 1, bannerHot ? 0.45 : 0.85, a, 0.5); }
    // discovery toast
    if (toastT > 0 && toastI >= 0) { const s2 = s * (tc.on ? 0.68 : 1); const tb2 = sys.list[toastI], a = Math.min(1, toastT, (5 - toastT) * 4), ty0 = tr.k >= 0 && canvas.clientWidth < 560 ? H * 0.56 : Math.max(H * 0.2, 185 * s2), bw = Math.min(W * 0.5 - 10 * s2, 400 * s2);
      seg(cx - bw, ty0 + 52 * s2, cx + bw, ty0 + 52 * s2, 0.01, 0.02, 0.05, 0.6 * a, 135 * s2); seg(cx - bw, ty0 - 15 * s2, cx + bw, ty0 - 15 * s2, 1, 0.75, 0.3, 0.8 * a, 2 * s2);
      ts(toastAll ? 'SYSTEM SURVEYED - EVERY BODY LOGGED' : 'NEW DISCOVERY'); tout(cx, ty0, 18 * s2, 1, 0.75, 0.3, a, 0.5);
      ts(tb2.name); tout(cx, ty0 + 25 * s2, 40 * s2, 1, 1, 1, a, 0.5);
      if (tb2.def && tb2.def.fact) { const fz = Math.min(19 * s2, (bw * 2 - 20 * s2) / (tb2.def.fact.length * 0.6)); ts(tb2.def.fact); tout(cx, ty0 + 74 * s2, fz, 0.75, 0.9, 1, a * 0.95, 0.5); }
      ts('LOG '); tn(nDisc, 0); ts(' / '); tn(sys.n, 0); tout(cx, ty0 + 100 * s2, 16 * s2, 1, 0.75, 0.3, a * 0.85, 0.5); }
    // reticle + velocity vector
    const rr = 11 * s; seg(cx - 2.4 * rr, cy, cx - rr, cy, 0.75, 0.92, 1, 0.75, 2 * s); seg(cx + rr, cy, cx + 2.4 * rr, cy, 0.75, 0.92, 1, 0.75, 2 * s); seg(cx, cy + rr, cx, cy + 2 * rr, 0.75, 0.92, 1, 0.75, 2 * s);
    circ(cx, cy, 2 * s, 0, 0.75, 0.92, 1, 0.8);
    if (spd > 1 && !cruise && project(ship.vel[0], ship.vel[1], ship.vel[2])) { const x = scr[0], y = scr[1], k = 9 * s; circ(x, y, k * 0.6, 2 * s, 1, 0.8, 0.3, 0.85); seg(x - k * 1.6, y, x - k * 0.6, y, 1, 0.8, 0.3, 0.85, 2 * s); seg(x + k * 0.6, y, x + k * 1.6, y, 1, 0.8, 0.3, 0.85, 2 * s); seg(x, y - k * 0.6, x, y - k * 1.4, 1, 0.8, 0.3, 0.85, 2 * s); }
    // telemetry panel (top-left): dim labels, bright values, on a translucent backing
    const z = tc.on ? 0.72 : 1, L = 18 * s, T = (canvas.clientWidth < 560 ? 132 : tc.on ? 92 : 58) * s, F = 19 * s * z, LH = 27 * s * z, VX = L + (14 + 84 * z) * s, md = bench.on || cruise || charge >= 0, al = altT < 2e6 && prValid; // compact on phones
    const lab = (txt, x, y) => { ts(txt); tout(x, y + 3 * s * z, 14 * s * z, 0.5, 0.72, 0.9, 0.8, 0); };
    const ride = anc !== ship.ref && !cruise; let rows = 1 + (ride ? 1 : 0) + (md ? 1 : 0) + (al ? 1 : 0) + (al && !landed ? 1 : 0) + (cruise || bench.on ? 1 : 0) + (showStats ? (hasTS ? 3 : 2) : 0) + (bench.res ? 3.5 : 0);
    const PW = (bench.res ? 560 : tc.on ? 230 : 300) * s, PH = 18 * s * z + rows * LH + 6 * s * z; seg(L, T + PH / 2, L + PW, T + PH / 2, 0.01, 0.025, 0.05, 0.32, PH); seg(L, T, L, T + PH, 0.45, 0.85, 1, 0.7, 2 * s);
    let Y = T + 12 * s * z; const X = L + 14 * s;
    lab('SPEED', X, Y); tspd(cruise ? Math.max(rClose, 0) : spd * realK()); tout(VX, Y - 3 * s * z, 22 * s * z, 0.85, 0.95, 1, 1, 0); Y += LH + 4 * s * z;
    if (md) { lab('MODE', X, Y); ts(bench.on ? 'BENCHMARK' : cruise ? 'SUPERCRUISE' : 'CHARGING'); tout(VX, Y, F, 1, 0.8, 0.3, 1, 0); Y += LH; }
    if (cruise) { lab('ETA', X, Y); tn(Math.log(Math.max(td - tbdy.arrive, 1) / tbdy.arrive + 1) / 1.4 + 0.5, 1); ts(' s'); tout(VX, Y, F, 1, 0.8, 0.3, 1, 0); Y += LH; }
    if (al) { lab('ALTITUDE', X, Y); if (landed) ts('LANDED'); else tdist(Math.max(0, altT - clr) * KR); tout(VX, Y, F, 0.55, 1, 0.65, 1, 0); Y += LH; }
    if (al && !landed) { const o = prBody * 3, d = Math.hypot(cam[0] - pos[o], cam[1] - pos[o + 1], cam[2] - pos[o + 2]), vr = (ship.vel[0] * (cam[0] - pos[o]) + ship.vel[1] * (cam[1] - pos[o + 1]) + ship.vel[2] * (cam[2] - pos[o + 2])) / d, dn = vr < -150 && altT < 3000;
      lab('CLIMB', X, Y); if (vr > 0) ts('+'); { const v = vr * KR, a = Math.abs(v); ts(a < 995 ? Math.round(v) + ' m/s' : (v / 1e3).toFixed(1) + ' km/s'); } tout(VX, Y, F, dn ? 1 : 0.55, dn ? 0.45 : 1, dn ? 0.35 : 0.65, 1, 0); Y += LH; }
    if (ride) { lab('RIDING', X, Y); ts(sys.list[ship.ref].name); tout(VX, Y, F, 0.6, 0.85, 1, 1, 0); Y += LH; }
    if (bench.on) { lab('BENCH', X, Y); tn(60 - bench.t, 1); ts(' s left'); tout(VX, Y, F, 1, 0.8, 0.3, 1, 0); Y += LH; }
    if (showStats) {
      lab('FRAME', X, Y); ts(sys.list[ship.ref].name); tout(VX, Y, F, 0.85, 0.95, 1, 0.8, 0); Y += LH;
      lab('CPU', X, Y); tn(avgDt * 1000, 2); ts(' ms'); tout(VX, Y, F, 0.85, 0.95, 1, 0.8, 0); Y += LH;
      if (hasTS) { lab('GPU', X, Y); tn(gpuMs, 2); ts(' ms'); tout(VX, Y, F, gpuMs > 11 ? 1 : 0.85, gpuMs > 11 ? 0.5 : 0.95, gpuMs > 11 ? 0.4 : 1, 0.8, 0); Y += LH; }
    }
    if (bench.res) {
      Y += LH * 0.5; const r = bench.res;
      ts('BENCHMARK  '); tn(r.frames, 0); ts(' frames  '); tn(W, 0); ts('x'); tn(H, 0); tout(X, Y, F * 0.9, 1, 0.9, 0.5, 1, 0); Y += LH;
      ts('GPU avg '); tn(r.gpuAvg, 2); ts('  p99 '); tn(r.gpuP99, 2); ts('  max '); tn(r.gpuMax, 2); ts(' ms'); tout(X, Y, F * 0.9, 1, 0.9, 0.5, 1, 0); Y += LH;
      ts('CPU avg '); tn(r.cpuAvg, 2); ts('  p99 '); tn(r.cpuP99, 2); ts(' ms (interval)'); tout(X, Y, F * 0.9, 1, 0.9, 0.5, 1, 0); Y += LH;
    }
    let creditY = H - 12 * s;
    boltHud(s);
    if (lockT >= 0 && !tc.on) { const lt = (performance.now() - lockT) / 1000; if (lt < 9) { const hw = 71 * 0.3 * 14 * s + 14 * s, ha = Math.min(1, (9 - lt) / 2); seg(cx - hw, H * 0.5 + 90 * s, cx + hw, H * 0.5 + 90 * s, 0.01, 0.025, 0.05, 0.5 * ha, 30 * s); ts('Mouse captured for flying. ESC or RIGHT-CLICK frees it to use the buttons'); tout(cx, H * 0.5 + 90 * s, 14 * s, 0.85, 0.95, 1, 0.8 * Math.min(1, (9 - lt) / 2), 0.5); } } // the cursor is hidden while flying: say how to get it back
    if (tc.on) { // on-screen controls: translucent filled discs with outline rings
      const R = 64 * s, jx = tc.jid >= 0 ? tc.jox : 104 * s, jy = tc.jid >= 0 ? tc.joy : H - 112 * s;
      circ(jx, jy, R, 0, 0.02, 0.05, 0.1, tc.jid >= 0 ? 0.3 : 0.18); circ(jx, jy, R, 2.5 * s, 0.55, 0.85, 1, tc.jid >= 0 ? 0.7 : 0.35);
      circ(jx + (tc.jid >= 0 ? tc.kx * R : 0), jy + (tc.jid >= 0 ? tc.ky * R : 0), 30 * s, 0, 0.55, 0.85, 1, tc.jid >= 0 ? 0.5 : 0.25);
      if (showHelp && tc.jid < 0 && (tutLook < 1.5 || tutMove < 1.5)) { ts('MOVE'); tout(jx, jy - 9 * s, 16 * s, 0.85, 0.95, 1, 0.8, 0.5); seg(cx - 118 * s, H * 0.6 + 7 * s, cx + 118 * s, H * 0.6 + 7 * s, 0.01, 0.025, 0.05, 0.5, 24 * s); ts('DRAG ANYWHERE ELSE TO LOOK'); tout(cx, H * 0.6, 14 * s, 0.85, 0.95, 1, 0.95, 0.5); }
    } else if (showHelp) {
      const l1 = 'W/S thrust   A/D strafe   SPACE/X up/down   Q/E roll   MOUSE look (click)   ESC free mouse   SHIFT boost', l2 = 'CLICK or T target   TAB next   F supercruise   Y time speed   K pause   M sound   P photo   G stats   H help';
      const ll = Math.max(l1.length, l2.length), fz = Math.min(17 * s, (W - 40 * s) / (ll * 0.6)), by = H - 30 * s - fz * 2.6, bw = (ll * 0.6 * fz) / 2 + 20 * s; keysH = Math.round((H - by + fz * 0.45) / H * canvas.clientHeight) + 8;
      seg(cx - bw, by + fz * 1.15, cx + bw, by + fz * 1.15, 0.01, 0.025, 0.05, 0.4, fz * 3.2);
      ts(l1); tout(cx, by, fz, 0.8, 0.9, 1, 0.85, 0.5); ts(l2); tout(cx, by + fz * 1.45, fz, 0.8, 0.9, 1, 0.85, 0.5);
      creditY = H - 10 * s;
    }
    let yc = T + PH + 8 * s; const crI = tilesSeen && altT < 3e6, crW = wxW > 0.5 && sys.list[ship.ref].id === 'earth', aI = crFade(crS[0], crI, crI && sys.list[prBody].def.surface.maps, dt), aW = crFade(crS[1], crW, crW && wx.jd, dt);
    if (crI && aI > 0) { const mk = sys.list[prBody].def.surface.maps; ts(mk === 'mercury' ? 'Imagery: NASA/JHUAPL/CIW MESSENGER MDIS (Mercury Trek)' : mk === 'moon' ? 'Imagery: NASA/GSFC/ASU LRO WAC, JAXA/SELENE Kaguya (Moon Trek)' : mk === 'mars' ? 'Imagery: NASA/USGS Viking MDIM 2.1, NASA/JPL/MSSS/The Murray Lab CTX (Mars Trek)' : mk !== 'earth' ? 'Imagery: NASA/JPL/USGS Galileo and Voyager (NASA Trek)' : 'Sentinel-2 cloudless by EOX (Copernicus Sentinel data 2023) - Elevation: AWS Terrain Tiles');
      yc += strip(L, yc, aI) * 15 * s; }
    if (crW && aW > 0) { const d = new Date((wx.jd - 2440587.5) * 864e5); ts('Clouds: (c) EUMETSAT, satellite image ' + (wx.live && !wx.exact ? 'latest (every 3 h)' : d.toISOString().slice(0, 10) + ' ' + d.toISOString().slice(11, 16) + ' UTC' + (wx.live ? ' (' + agoTxt(Date.now() - d.getTime()) + ')' : ''))); strip(L, yc, aW); }
  }

  // ---- landmark autopilot: cruise to the body if needed, then a guided descent to a viewpoint beside the place ----
  const ap = { on: false, pend: false, k: -1, t: 0, a0: 1, a1: 1, ang: 0, d0: new Float64Array(3), d1: new Float64Array(3), ax: new Float64Array(3) };
  const VIEW = { c: [2500, 1500], m: [4500, 1300], s: [60000, 110000], o: [250000, 450000], x: [30000, 17000], l: [7000, 3500], d: [1500, 400], n: [5000, 2200], h: [300, 80] }; // [stand-off distance, height] in game metres
  function apStart() {
    const m = sys.lm[ap.k], b = sys.list[m.bi], o = m.bi * 3, q = m.bi * 4, d = dist(m.bi), sc = b.R / 1.2e6, v = m.view ? m.view.map((x) => x / Math.sqrt(sc)) : VIEW[m.kind];
    tq[0] = -bq[q]; tq[1] = -bq[q + 1]; tq[2] = -bq[q + 2]; tq[3] = bq[q + 3]; qrot(ap.d0, 0, tq, 0, (abs[0] - pos[o]) / d, (abs[1] - pos[o + 1]) / d, (abs[2] - pos[o + 2]) / d);
    const la = (m.lat + (m.lat > -60 ? -1 : 1) * (v[0] * Math.sqrt(sc) / b.R) / D2R) * D2R, lo = m.lon * D2R; ap.d1[0] = Math.cos(la) * Math.cos(lo); ap.d1[1] = Math.sin(la); ap.d1[2] = -Math.cos(la) * Math.sin(lo);
    ap.a0 = Math.max(d - b.R, 50); ap.a1 = b.R * m.elev * m.ek + v[1] * Math.sqrt(sc);
    const dt2 = Math.max(-1, Math.min(1, ap.d0[0] * ap.d1[0] + ap.d0[1] * ap.d1[1] + ap.d0[2] * ap.d1[2])); ap.ang = Math.acos(dt2);
    ap.ax[0] = ap.d0[1] * ap.d1[2] - ap.d0[2] * ap.d1[1]; ap.ax[1] = ap.d0[2] * ap.d1[0] - ap.d0[0] * ap.d1[2]; ap.ax[2] = ap.d0[0] * ap.d1[1] - ap.d0[1] * ap.d1[0];
    const l = Math.hypot(ap.ax[0], ap.ax[1], ap.ax[2]); if (l < 1e-6) { ap.ax[0] = 0; ap.ax[1] = 1; ap.ax[2] = 0; ap.ang = l < 1e-6 && dt2 < 0 ? Math.PI : 0; } else { ap.ax[0] /= l; ap.ax[1] /= l; ap.ax[2] /= l; }
    ap.on = true; ap.pend = false; ap.t = 0; ap.dur = 7 + ap.ang * 2.5; cruise = false; charge = -1; ship.ref = m.bi; ship.vel.fill(0); ship.w.fill(0); banner('AUTOPILOT - ' + m.name.toUpperCase(), false);
  }
  function apStep(dt) { // called every frame while on: position along the great circle with exponential altitude, look at the place
    const m = sys.lm[ap.k], b = sys.list[m.bi], o = m.bi * 3, q = m.bi * 4; ap.t = Math.min(1, ap.t + dt / ap.dur);
    const e = smooth(0, 1, ap.t), ea = smooth(0.15, 1, ap.t), alt2 = ap.a0 * Math.pow(ap.a1 / ap.a0, ea) + Math.sin(Math.PI * e) * ap.ang * b.R * 0.25; // arc up and over on long hops
    qaxis(dq, 0, ap.ax[0], ap.ax[1], ap.ax[2], ap.ang * e); qrot(t3, 0, dq, 0, ap.d0[0], ap.d0[1], ap.d0[2]); qrot(t3, 0, bq, q, t3[0], t3[1], t3[2]);
    const ux = t3[0], uy = t3[1], uz = t3[2], r = b.R + alt2; for (let j = 0; j < 3; j++) { abs[j] = pos[o + j] + t3[j] * r; ship.off[j] = abs[j] - pos[ship.ref * 3 + j]; } ship.vel.fill(0);
    qrot(t3, 0, bq, q, m.dir[0], m.dir[1], m.dir[2]); const rl = b.R * (1 + m.elev * m.ek);
    qlook(dq, 0, pos[o] + t3[0] * rl - abs[0], pos[o + 1] + t3[1] * rl - abs[1], pos[o + 2] + t3[2] * rl - abs[2], ux, uy, uz); qslerp(ship.q, 0, dq, 0, 1 - Math.exp(-dt * (1 + 5 * e)));
    if (ap.t >= 1) { ap.on = false; rqRef = -1; banner('ARRIVED - ' + m.name.toUpperCase(), false); chime(false); }
  }
  function goPlace(k) { const m = sys.lm[k]; if (!m || bench.on) return; audioInit(); ap.k = k; ap.on = false; setTgt(m.bi);
    if (dist(m.bi) < sys.list[m.bi].arrive * 1.25) apStart(); else { ap.pend = true; if (!cruise && charge < 0) { charge = 1.2; cruiseV = 0; } } }
  // ---- guided tours ----
  const tr = { k: -1, i: 0, orb: true, lit: 0, up: new Float64Array(3) };
  function sunOver(lon, id = 'earth') { // tours: if it's dark at a stop, move the clock to that place's early afternoon (same day; the clock chip shows it, NOW brings you back)
    const e = sys.idx[id]; if (e === undefined) return; const o = e * 3, q = e * 4, l = Math.hypot(pos[o], pos[o + 1], pos[o + 2]); tq[0] = -bq[q]; tq[1] = -bq[q + 1]; tq[2] = -bq[q + 2]; tq[3] = bq[q + 3];
    qrot(t3, 0, tq, 0, -pos[o] / l, -pos[o + 1] / l, -pos[o + 2] / l); const ss = Math.atan2(-t3[2], t3[0]), want = lon - 25 * D2R; // the Sun 25 deg west of the stop: about 13:40 solar time
    jd0 += wrapA(ss - want) / (id === 'earth' ? 6.283185307179586 : sys.list[e].W[1]); updateOrbits(simT); }
  function tourGo() {
    const st = TOURS[tr.k].stops[tr.i]; audioInit(); tr.orb = true;
    if (st.p) { const k = sys.lm.findIndex((m) => m.name === st.p); if (k < 0) return; const m = sys.lm[k], o = m.bi * 3;
      if (sys.list[m.bi].id === 'earth' || sys.list[m.bi].id === 'mars') { qrot(t3, 0, bq, m.bi * 4, m.dir[0], m.dir[1], m.dir[2]); const l = Math.hypot(pos[o], pos[o + 1], pos[o + 2]);
        if (-(t3[0] * pos[o] + t3[1] * pos[o + 1] + t3[2] * pos[o + 2]) / l < 0.35) { sunOver(m.lon * D2R, sys.list[m.bi].id); rqRef = -1; flash = 0.4; } }
      if (st.city) city.on = true; goPlace(k); }
    else { const i = sys.idx[st.b]; if (i === undefined) return; ap.on = ap.pend = false; setTgt(i); if (dist(i) > sys.list[i].arrive * 1.2 && !cruise && charge < 0) { charge = 1.2; cruiseV = 0; } }
  }
  const tourArrived = () => { const st = TOURS[tr.k].stops[tr.i]; if (cruise || charge >= 0 || ap.on || ap.pend) return false; if (st.p) return true; const i = sys.idx[st.b]; return i !== undefined && dist(i) < sys.list[i].arrive * 1.3; };
  // ---- interstellar warp: spool (turn + aberration builds) -> fold (near-c, starbow, ly pulses, system swap at mid) -> bloom (arrival flash) ----
  let here = 0, wsel = -1; const wp = { on: false, t: 0, dest: -1, ly: 0, beta: 0, fold: 0, pulse: 0, flash: 0, swapped: false, np: 0, dir: new Float64Array(3), end: new Float64Array(3), endQ: new Float64Array(4), sp: -1, st: new Float64Array(3) };
  const WT1 = 2.6, WT3 = 1.8; let WT2 = 9;
  const starDir = (k, o) => { const a = STARS[k].p, b = STARS[here].p; let x = a[0] - b[0], y = a[1] - b[1], z = a[2] - b[2]; const l = Math.hypot(x, y, z) || 1; o[0] = x / l; o[1] = y / l; o[2] = z / l; return l; };
  function warpTo(k) {
    if (k < 0 || k === here || wp.on || bench.on) return false; mp.on = false; audioInit(); mp.on = false; ap.on = ap.pend = false; cruise = false; charge = -1; wsel = -1;
    WT2 = STARS[k].gal || STARS[here].gal ? 15 : 9; gx.on = false; wp.on = true; wp.t = 0; wp.inT = false; wp.streak = 0; wp.dest = k; wp.ly = starDir(k, wp.dir); wp.swapped = false; wp.np = 0; wp.flash = 0; ship.vel.fill(0); ship.w.fill(0);
    banner('WARP - ' + STARS[k].name.toUpperCase(), true); whoosh(2.5, 120, 900, 0.14); return true;
  }
  function warpStep(dt) {
    wp.t += dt; const t = wp.t, st = STARS[wp.dest];
    if (t < WT1) { const u = t / WT1; wp.beta = 0.3 * u * u; wp.fold = 0; wp.streak = 0.35 * u * u; // spool: face the destination, stars begin to stretch
      qrot(up, 0, ship.q, 0, 0, 1, 0); qlook(dq, 0, wp.dir[0], wp.dir[1], wp.dir[2], up[0], up[1], up[2]); qslerp(ship.q, 0, dq, 0, 1 - Math.exp(-dt * 3)); }
    else if (t < WT1 + WT2) { const u = (t - WT1) / WT2; wp.beta = 0.3 + 0.35 * smooth(0, 0.1, u) * smooth(1, 0.85, u); wp.streak = 0.35 + 0.65 * smooth(0, 0.08, u); wp.fold = smooth(0.06, 0.16, u) * smooth(0.95, 0.84, u); // jump: streaks, then the tunnel
      if (u > 0.06 && !wp.inT) { wp.inT = true; wp.flash = 0.5; whoosh(2.2, 200, 3000, 0.22); } wp.flash *= Math.exp(-dt * 4);
      const np = Math.min(Math.max(4, Math.floor(wp.ly)), 24), pk = Math.floor(u * np); if (pk > wp.np) { wp.np = pk; blip(120, 60, 0.35, 'sine', 0.05); }
      if (!wp.swapped && u >= 0.5) { // mid-fold: swap to the destination system, start far out on the line towards the star
        wp.swapped = true; if (!STAR_SYSTEMS[st.id]) registerStarSystem(st.id === 'sol' ? STAR_SYSTEMS.sol : starDef(st)); switchStarSystem(st.id); here = wp.dest;
        wp.sp = ship.ref; for (let j = 0; j < 3; j++) wp.end[j] = ship.off[j]; wp.endQ.set(ship.q); // spawn pose (relative to its planet)
        let far = 0; for (let i = 1; i < sys.n; i++) far = Math.max(far, sys.list[i].a || 0); far = Math.max(far, sys.list[0].R * 40) * 6;
        for (let j = 0; j < 3; j++) wp.st[j] = -wp.dir[j] * far - pos[wp.sp * 3 + j]; // start offset relative to the spawn planet
      }
      if (!wp.swapped) { const v = 2e5 * Math.exp(19 * u); for (let j = 0; j < 3; j++) ship.off[j] += fw[j] * v * dt; } // racing away from home
      else { const w = (u - 0.5) / 0.5, rx = wp.st[0] - wp.end[0], ry = wp.st[1] - wp.end[1], rz = wp.st[2] - wp.end[2], K = Math.max(1, Math.log(Math.hypot(rx, ry, rz) / 400 + 1)), f = (Math.exp(-K * w) - Math.exp(-K)) / (1 - Math.exp(-K));
        ship.ref = wp.sp; ship.off[0] = wp.end[0] + rx * f; ship.off[1] = wp.end[1] + ry * f; ship.off[2] = wp.end[2] + rz * f; // exponential glide in
        qrot(up, 0, ship.q, 0, 0, 1, 0); qlook(dq, 0, -ship.off[0], -ship.off[1], -ship.off[2], up[0], up[1], up[2]); qslerp(ship.q, 0, smooth(0.6, 1, w) > 0 ? wp.endQ : dq, 0, 1 - Math.exp(-dt * 2)); }
    } else { const u = Math.min(1, (t - WT1 - WT2) / WT3); wp.beta = 0.3 * (1 - u) * (1 - u); wp.fold = 0; wp.streak = (1 - u) * (1 - u); wp.flash = u < 0.1 ? u / 0.1 * 0.6 : Math.max(0, 0.6 - (u - 0.1)); // exit: streaks retract to points
      if (u < 0.05 && wp.np >= 0) { wp.np = -1; swoosh(true); }
      ship.ref = wp.sp; for (let j = 0; j < 3; j++) ship.off[j] = wp.end[j]; qslerp(ship.q, 0, wp.endQ, 0, 1 - Math.exp(-dt * 4));
      if (u >= 1) { wp.on = false; wp.beta = wp.fold = wp.flash = wp.streak = 0; banner('ARRIVED - ' + st.name.toUpperCase() + (st.id === 'sol' ? '' : ' SYSTEM'), false); } }
    ship.vel.fill(0); ship.w.fill(0);
  }
  // ---- galaxy view: an orbiting camera in galaxy space (light-years); zooms from the Sun out to the Local Group ----
  const gx = { on: false, a: 0, t: 0, focus: 0, yaw: 0.6, pitch: 0.9, dist: 150000, sel: -1, cam: new Float64Array(3), tg: new Float64Array(3), obs: new Float64Array(3) };
  const gxObs = () => { const st = STARS[here]; if (st.gal) { const G = GALAXIES.find((x) => x.id === st.id); gx.obs[0] = G.p[0] + G.R * 0.45; gx.obs[1] = G.p[1]; gx.obs[2] = G.p[2]; } else { const q = toGal(st.p); gx.obs[0] = SUN_G[0] + q[0]; gx.obs[1] = SUN_G[1] + q[1]; gx.obs[2] = SUN_G[2] + q[2]; } };
  function gxCam(dt) {
    gx.a = Math.max(0, Math.min(1, gx.a + (gx.on ? dt / 0.35 : -dt / 0.3))); if (gx.a <= 0) return; gx.t += dt; gxObs();
    const intro = gx.on ? smooth(0, 1.6, gx.t) : 1, D = gx.on ? Math.exp(Math.log(40) + (Math.log(gx.dist) - Math.log(40)) * intro) : gx.dist; // fly out from the ship's star
    const G = GALAXIES[gx.focus], k = gx.focus === 0 ? smooth(1500, 60000, D) : 1;
    for (let j = 0; j < 3; j++) gx.tg[j] = gx.obs[j] + (G.p[j] - gx.obs[j]) * k;
    const n = G.n, a1 = Math.abs(n[0]) > 0.9 ? [0, 0, 1] : [1, 0, 0], e1 = gnorm([n[1] * a1[2] - n[2] * a1[1], n[2] * a1[0] - n[0] * a1[2], n[0] * a1[1] - n[1] * a1[0]]), e2 = [n[1] * e1[2] - n[2] * e1[1], n[2] * e1[0] - n[0] * e1[2], n[0] * e1[1] - n[1] * e1[0]];
    const cp = Math.cos(gx.pitch), ox = cp * Math.sin(gx.yaw), oy = Math.sin(gx.pitch), oz = cp * Math.cos(gx.yaw); // orbit relative to the galaxy's own disk
    for (let j = 0; j < 3; j++) gx.cam[j] = gx.tg[j] + D * (e1[j] * ox + n[j] * oy + e2[j] * oz);
    if (gx.a > 0.5) { qlook(camQ, 0, gx.tg[0] - gx.cam[0], gx.tg[1] - gx.cam[1], gx.tg[2] - gx.cam[2], n[0], n[1], n[2]); }
  }
  const gxProj = (p) => project(p[0] - gx.cam[0], p[1] - gx.cam[1], p[2] - gx.cam[2]);
  function gxHud(s) {
    const fa = smooth(0.4, 1, gx.a), D = Math.hypot(gx.cam[0] - gx.tg[0], gx.cam[1] - gx.tg[1], gx.cam[2] - gx.tg[2]); let nl = 0;
    const put = (x, y, wl) => { for (let j = 0; j < nl; j++) if (Math.abs(lbx[j * 3] + lbx[j * 3 + 2] / 2 - x - wl / 2) < (lbx[j * 3 + 2] + wl) / 2 + 6 * s && Math.abs(lbx[j * 3 + 1] - y) < 26 * s) return false; if (nl < 64) { lbx[nl * 3] = x; lbx[nl * 3 + 1] = y; lbx[nl * 3 + 2] = wl; nl++; } return true; };
    gxObs(); if (gxProj(gx.obs)) { const x = scr[0], y = scr[1]; circ(x, y, 4 * s, 0, 1, 0.8, 0.35, fa); circ(x, y, 9 * s, 2 * s, 1, 0.8, 0.35, fa * 0.8); put(x + 14 * s, y, 13 * 15 * s * 0.6);
      ts('YOU ARE HERE'); tout(x + 14 * s, y - 8 * s, 15 * s, 1, 0.8, 0.35, fa, 0); ts(here === 0 ? 'the Sun' : STARS[here].sn || STARS[here].name); tout(x + 14 * s, y + 10 * s, 13 * s, 1, 0.85, 0.6, fa * 0.8, 0); }
    for (const i of [0, 3, 4, 1, 2]) { const G = GALAXIES[i]; if (!gxProj(G.p)) continue; const x = scr[0], y = scr[1], pr = (G.R / scr[2]) / tanY() * H * 0.5;
      if (i === 0 && gx.focus === 0 && D < 600000) continue; if (i === gx.sel) circ(x, y, Math.max(pr * 0.35, 14 * s), 2.5 * s, 1, 0.8, 0.3, fa);
      const lx = x + Math.max(pr * 0.25, 10 * s); if (i !== gx.sel && !put(lx, y, G.name.length * 17 * s * 0.6)) continue;
      ts(G.name); tout(lx, y - 9 * s, 17 * s, 0.85, 0.92, 1, fa, 0); }
    for (let k = 0; k < STARS.length; k++) { const st = STARS[k]; if (st.gal || k === here || (!st.far && (D >= 3000 || STARS[here].gal)) || (st.far && D > 400000)) continue; // nearby catalogue stars when zoomed in on the Sun; distant arm stars at galaxy scale
      { const q = st.gp || (st.gp = toGal(st.p)); sd3[0] = SUN_G[0] + q[0]; sd3[1] = SUN_G[1] + q[1]; sd3[2] = SUN_G[2] + q[2]; } if (!gxProj(sd3)) continue; const c = SCOL[st.cls], x = scr[0], y = scr[1];
      circ(x, y, (st.far ? 2 : 2.5) * s, 0, c[0], c[1], c[2], fa); if (k === wsel) circ(x, y, 9 * s, 2 * s, 1, 0.8, 0.3, fa);
      if ((!st.far && D < 900) || k === wsel || (st.far && D < 60000 && Math.abs(x - W / 2) < W * 0.15 && Math.abs(y - H / 2) < H * 0.15)) { ts(st.name); tout(x + 7 * s, y - 7 * s, 12 * s, c[0], c[1], c[2], fa * 0.8, 0); } }
  }
  function gxPick(x, y) { let bi = -1, bd = (44 * hs) ** 2; const D = Math.hypot(gx.cam[0] - gx.tg[0], gx.cam[1] - gx.tg[1], gx.cam[2] - gx.tg[2]);
    for (let i = 0; i < GALAXIES.length; i++) { if (!gxProj(GALAXIES[i].p)) continue; const pr = (GALAXIES[i].R / scr[2]) / tanY() * H * 0.5, d2 = (scr[0] - x) ** 2 + (scr[1] - y) ** 2;
      if (d2 < Math.max(bd, i === 0 && D < 600000 ? 0 : (pr * 0.5) ** 2)) { bd = d2; bi = i; } } // a galaxy's disk counts as a hit (not the Milky Way while orbiting inside it)
    if (bi < 0) { for (let k = 0; k < STARS.length; k++) { const st = STARS[k]; if (st.gal || k === here || (!st.far && D >= 3000) || (st.far && D > 400000)) continue; { const q = st.gp || (st.gp = toGal(st.p)); sd3[0] = SUN_G[0] + q[0]; sd3[1] = SUN_G[1] + q[1]; sd3[2] = SUN_G[2] + q[2]; }
      if (!gxProj(sd3)) continue; const d2 = (scr[0] - x) ** 2 + (scr[1] - y) ** 2; if (d2 < bd) { bd = d2; bi = -2 - k; } } }
    if (bi <= -2) { gx.sel = -1; wsel = -2 - bi; } else { gx.sel = bi; wsel = -1; } }
  // ---- 3D system map: the real camera flies out of the ship to an orbiting overview and back ----
  const mp = { on: false, a: 0, b: 1, focus: 0, yaw: 0, pitch: 0.95, zoom: 1, sel: -1, ptrs: new Map(), moved: 0, pinch: 0, t0: 0 }, NK = Object.freeze({});
  const mpS = new Float64Array(3), mpSQ = new Float64Array(4), mpP = new Float64Array(3), mpQ = new Float64Array(4), fw0 = new Float64Array(3);
  const mapBase = (f) => { let r = 0; for (let i = 1; i < sys.n; i++) { const b = sys.list[i]; if (b.parent === f && b.type !== 'comet') r = Math.max(r, b.a * (1 + b.ecc)); } return Math.max(r * 2.4, sys.list[f].R * 12); };
  function blendCam(P0, Q0, P1, Q1, t, oP, oQ) { // exponential-distance path (feels like a continuous zoom across scales) + eased turn
    const e = t * t * (3 - 2 * t), d = Math.hypot(P1[0] - P0[0], P1[1] - P0[1], P1[2] - P0[2]), K = Math.max(1, Math.min(30, Math.log(d / 30 + 1)));
    const w = (Math.exp(K * e) - 1) / (Math.exp(K) - 1); for (let j = 0; j < 3; j++) oP[j] = P0[j] + (P1[j] - P0[j]) * w;
    if (oQ !== Q0) oQ.set(Q0); qslerp(oQ, 0, Q1, 0, smooth(0, 0.6, e));
  }
  function mapCam(dt) {
    mp.a = Math.max(0, Math.min(1, mp.a + (mp.on ? dt : -dt) / 0.9)); mp.b = Math.min(1, mp.b + dt / 0.8); if (mp.a <= 0) return;
    mp.pitch = Math.max(0.12, Math.min(1.5, mp.pitch)); mp.zoom = Math.max(0.02, Math.min(4, mp.zoom));
    const f = mp.focus * 3, D = mapBase(mp.focus) * mp.zoom, cp = Math.cos(mp.pitch), ox = D * cp * Math.sin(mp.yaw), oy = D * Math.sin(mp.pitch), oz = D * cp * Math.cos(mp.yaw);
    mpP[0] = pos[f] + ox; mpP[1] = pos[f + 1] + oy; mpP[2] = pos[f + 2] + oz; qlook(mpQ, 0, -ox, -oy, -oz, 0, 1, 0);
    if (mp.b < 1) blendCam(mpS, mpSQ, mpP, mpQ, mp.b, mpP, mpQ);
    if (mp.a < 1) blendCam(cam, camQ, mpP, mpQ, mp.a, cam, camQ); else { cam.set(mpP); camQ.set(mpQ); }
  }
  // ---- per-frame update ----
  let last = 0, raf = 0, avgDt = 0.016, dead = false;
  function tick(now) {
    if (dead) return; if (!opts.offscreen) raf = requestAnimationFrame(tick);
    const rawDt = last ? (now - last) / 1000 : 1 / 60; last = now; const dt = Math.min(rawDt, 0.1); fdt = dt;
    avgDt += (rawDt - avgDt) * 0.05;
    if (!opts.offscreen && !opts.renderScale && !bench.on && rawDt < 0.5) { // adaptive resolution: hold ~45+ fps by scaling the render target
      fAvg += (rawDt - fAvg) * 0.08; dynT += rawDt;
      const lo = tc.on ? 0.5 / PHONE : 0.5; if (dynT > 1 && fAvg > 1 / 40 && dyn > lo) { dyn = Math.max(lo, dyn * 0.85); dynT = 0; dynDrop = 0; }
      else if (dynT > 6 && dynDrop > 15 && fAvg < 1 / 57 && dyn < 1) { dyn = Math.min(1, dyn * (tc.on && dynDrop > 90 ? 1.23 : 1.08)); dynT = 0; } // up again only after a long calm spell: each change re-creates the frame buffers (a hitch), so no see-sawing
      dynDrop += rawDt;
    }
    resize();
    if (bench.on) { if (bench.n < NSLOT) bench.cpu[bench.n] = rawDt * 1000; }
    simT += dt; tutTime(); skyTime(); updateOrbits(simT); tutPlace(); skyPlace();
    { const ei = sys.idx.earth; wxW = ei !== undefined ? wxTick(ei, rawDt) : 0; lwTick(Math.min(rawDt, 0.25)); tcTick(ei); }
    { const ei = sys.idx.earth; if (ei !== undefined && !aur.busy && (aur.t === 0 || performance.now() - aur.t > (aur.on ? 12e5 : 3e5)) && dist(ei) < 60 * sys.list[ei].R) auroraFetch(); }
    // reference frame (sphere of influence): deepest body whose SOI contains the ship
    const ro = ship.ref * 3; abs[0] = pos[ro] + ship.off[0]; abs[1] = pos[ro + 1] + ship.off[1]; abs[2] = pos[ro + 2] + ship.off[2];
    let nr = 0, best = Infinity;
    for (let i = 1; i < sys.n; i++) { const b = sys.list[i]; if (!b.off && b.soi < best && dist(i) < b.soi) { best = b.soi; nr = i; } }
    if (nr !== ship.ref) { const o = nr * 3; ship.off[0] = abs[0] - pos[o]; ship.off[1] = abs[1] - pos[o + 1]; ship.off[2] = abs[2] - pos[o + 2]; ship.ref = nr; }
    { // co-rotate with solid bodies so the ground doesn't slide underneath (ship pos, velocity and attitude follow the spin)
      const rb = sys.list[ship.ref], q = ship.ref * 4, solid = rb.sphere && rb.type !== 'star' && !(rb.def.surface && rb.def.surface.gas);
      if (solid && rqRef === ship.ref && !bench.on) {
        tq[0] = -rq[0]; tq[1] = -rq[1]; tq[2] = -rq[2]; tq[3] = rq[3]; qmul(dq, 0, bq, q, tq, 0); // delta = now * prev^-1
        qrot(ship.off, 0, dq, 0, ship.off[0], ship.off[1], ship.off[2]); qrot(ship.vel, 0, dq, 0, ship.vel[0], ship.vel[1], ship.vel[2]);
        qmul(sq, 0, dq, 0, ship.q, 0); ship.q.set(sq); qnorm(ship.q, 0);
        abs[0] = pos[ro] + ship.off[0]; abs[1] = pos[ro + 1] + ship.off[1]; abs[2] = pos[ro + 2] + ship.off[2];
      }
      rqRef = solid ? ship.ref : -1; rq[0] = bq[q]; rq[1] = bq[q + 1]; rq[2] = bq[q + 2]; rq[3] = bq[q + 3];
    }
    { // velocity of the target relative to the current reference frame (finite difference, reset when either changes)
      const to = target * 3, ro2 = ship.ref * 3, ok = tpRef === ship.ref && tpTgt === target && dt > 0;
      for (let j = 0; j < 3; j++) { const r = pos[to + j] - pos[ro2 + j]; tv[j] = ok ? (r - tpr[j]) / dt : 0; tpr[j] = r; }
      if (!(Math.abs(tv[0]) + Math.abs(tv[1]) + Math.abs(tv[2]) < 1e9)) tv.fill(0); // time jumps
      tpRef = ship.ref; tpTgt = target;
      const rb = sys.list[ship.ref]; anc = rb.type === 'station' || rb.type === 'comet' ? Math.max(rb.parent, 0) : ship.ref;
      const ao = anc * 3, okf = fRef === ship.ref && dt > 0;
      for (let j = 0; j < 3; j++) { const r = pos[ro2 + j] - pos[ao + j]; fv[j] = okf ? (r - fpr[j]) / dt : 0; fpr[j] = r; }
      if (!(Math.abs(fv[0]) + Math.abs(fv[1]) + Math.abs(fv[2]) < 1e9)) fv.fill(0); fRef = ship.ref;
    }
    // nearest surface altitude (drives speed limits)
    let alt = Infinity; for (let i = 0; i < sys.n; i++) alt = Math.min(alt, dist(i) - sys.list[i].R * (i === prBody && prValid ? 1 + prH : 1));
    altT = prValid ? dist(prBody) - sys.list[prBody].R * (1 + prH) : Infinity;
    if (ap.on && (keys.KeyW || keys.KeyS || keys.KeyA || keys.KeyD || keys.Space || keys.KeyX || tc.jid >= 0)) { ap.on = false; rqRef = -1; banner('AUTOPILOT OFF', false); } // any thrust input takes over
    const lock = mp.on || ap.on || wp.on || gx.on; if (lock) mdx = mdy = 0; const K = lock ? NK : keys, jm = lock ? 0 : 1, inX = (K.KeyD ? 1 : 0) - (K.KeyA ? 1 : 0) + tc.jx * jm, inY = (K.Space ? 1 : 0) - (K.KeyX ? 1 : 0), inZ = (K.KeyS ? 1 : 0) - (K.KeyW ? 1 : 0) + tc.jy * jm;
    // rotation: quaternion integration of local angular velocity (no Euler angles anywhere)
    lkx -= mdy * 0.0022; lky -= mdx * 0.0022; if (lock || cruise || charge >= 0) lkx = lky = 0; const kl = 1 - Math.exp(-dt * 16), lx = (lkx * kl) / Math.max(dt, 1e-4), ly = (lky * kl) / Math.max(dt, 1e-4); lkx -= lkx * kl; lky -= lky * kl; // angle still to turn, and this frame's share of it as a speed
    const wx = ((K.ArrowUp ? 1 : 0) - (K.ArrowDown ? 1 : 0)) * 1.2, wy = ((K.ArrowLeft ? 1 : 0) - (K.ArrowRight ? 1 : 0)) * 1.2, wz = ((K.KeyQ ? 1 : 0) - (K.KeyE ? 1 : 0)) * 1.6;
    mdx = mdy = 0; const kw = 1 - Math.exp(-dt * 8); // rotational inertia
    ship.w[0] += (wx - ship.w[0]) * kw; ship.w[1] += (wy - ship.w[1]) * kw; ship.w[2] += (wz - ship.w[2]) * kw;
    const rx = ship.w[0] + lx, ry = ship.w[1] + ly, rz = ship.w[2], wl = Math.hypot(rx, ry, rz); if (!cruise && !ap.on && !wp.on) { tutLook += Math.min(wl, 3) * dt; if (inZ < -0.2) tutMove += dt; }
    let sm = 0, nx = 0, ny = 1, nz = 0; // surface-flight blend (0 = free 6DoF in space, 1 = plane-like near the ground) and local vertical
    if (prValid && !cruise && !bench.on && !ap.on) { const o = prBody * 3, d = dist(prBody); nx = (abs[0] - pos[o]) / d; ny = (abs[1] - pos[o + 1]) / d; nz = (abs[2] - pos[o + 2]) / d; sm = smooth(0.045, 0.02, altT / sys.list[prBody].R); }
    if (!cruise && !bench.on) {
      // free 6DoF everywhere; near the ground (sm -> 1) left/right turns about the local vertical so the horizon stays level, and roll eases back to level when you don't roll
      let ax = rx, ay = ry, az = rz;
      if (sm > 0) { tq[0] = -ship.q[0]; tq[1] = -ship.q[1]; tq[2] = -ship.q[2]; tq[3] = ship.q[3]; qrot(t3, 0, tq, 0, nx, ny, nz); const ux = t3[0], uy = t3[1], uz = t3[2]; // local vertical in the ship's frame
        const yx = ux * sm, yy = 1 - sm + uy * sm, yz = uz * sm, yn = Math.hypot(yx, yy, yz) || 1; ax = rx + ry * yx / yn; ay = ry * yy / yn; az = rz + ry * yz / yn;
        if (!K.KeyQ && !K.KeyE) { const lv = Math.hypot(ux, uy); az += -Math.atan2(ux, uy) * 1.4 * sm * Math.min(1, lv * 2.5); } } // roll error = sideways tilt of the vertical
      const l2 = Math.hypot(ax, ay, az);
      if (l2 > 1e-9) { qaxis(dq, 0, ax / l2, ay / l2, az / l2, l2 * dt); qmul(sq, 0, ship.q, 0, dq, 0); ship.q.set(sq); }
      qnorm(ship.q, 0);
    }
    qrot(fw, 0, ship.q, 0, 0, 0, -1);
    if (charge >= 0 && !bench.on) { // supercruise charge-up: align to target, then jump
      const to = target * 3; qrot(up, 0, ship.q, 0, 0, 1, 0); qlook(dq, 0, pos[to] - abs[0], pos[to + 1] - abs[1], pos[to + 2] - abs[2], up[0], up[1], up[2]); qslerp(ship.q, 0, dq, 0, 1 - Math.exp(-dt * 3));
      charge -= dt; if (charge <= 0) { charge = -1; cruise = true; cruiseV = 2000; flash = 1; whoosh(1.6, 150, 4000, 0.2); blip(90, 500, 0.9, 'sine', 0.08); }
    }
    if (cruise && !bench.on) { // supercruise with auto-alignment + exponential auto-deceleration
      const tbd = sys.list[target], to = target * 3, dx = pos[to] - abs[0], dy = pos[to + 1] - abs[1], dz = pos[to + 2] - abs[2], d = Math.hypot(dx, dy, dz);
      let wx = dx, wy = dy, wz = dz, wl = d, ob = -1; // aim: the target, or just past the edge of what stands in the way. Far bodies first, so the nearest one has the last word
      for (const i of sys.list.map((b, j) => j).filter((j) => j !== target && sys.list[j].sphere).sort((a, b) => dist(b) - dist(a))) { const b = sys.list[i], o = i * 3, D = dist(i), rr = b.R * Math.max(b.box, 1.05) * 1.2; // rings and air included
        const cx = (pos[o] - abs[0]) / D, cy = (pos[o + 1] - abs[1]) / D, cz = (pos[o + 2] - abs[2]) / D, vx = wx / wl, vy = wy / wl, vz = wz / wl, c = cx * vx + cy * vy + cz * vz; if (c * D >= wl) continue; // it is behind the target
        const be = D > rr ? Math.asin(rr / D) : (Math.PI / 2) * (1 + 0.6 * Math.min(1, (rr - D) / (rr - b.R))), cb = Math.cos(be), sb = Math.sin(be); if (c <= cb) continue; // angle to keep from its middle; below the safe edge: climb
        let nx = vx - cx * c, ny = vy - cy * c, nz = vz - cz * c, nl = Math.hypot(nx, ny, nz); // which way round: the shorter one
        if (nl < 1e-3) { const f = fw[0] * cx + fw[1] * cy + fw[2] * cz; nx = fw[0] - cx * f; ny = fw[1] - cy * f; nz = fw[2] - cz * f; nl = Math.hypot(nx, ny, nz); } // dead centre: where the nose points
        if (nl < 1e-3) { nx = cz; ny = 0; nz = -cx; nl = Math.hypot(nx, nz) || 1; }
        ob = i; wl = Math.max(D * cb, rr * 0.5); wx = (cx * cb + (nx / nl) * sb) * wl; wy = (cy * cb + (ny / nl) * sb) * wl; wz = (cz * cb + (nz / nl) * sb) * wl; }
      const wd = Math.hypot(wx, wy, wz);
      qrot(up, 0, ship.q, 0, 0, 1, 0); qlook(dq, 0, wx, wy, wz, up[0], up[1], up[2]); qslerp(ship.q, 0, dq, 0, 1 - Math.exp(-dt * 2.5));
      qrot(fw, 0, ship.q, 0, 0, 0, -1); const al = (fw[0] * wx + fw[1] * wy + fw[2] * wz) / wd, surf = Math.max(d - tbd.arrive, 0);
      const home = d < 200 * tbd.arrive, vdes = surf * 1.4 * Math.max(Math.pow(Math.max(0, (al - 0.85) / 0.15), 2), home ? 0.35 : 0); // final approach: guaranteed closing speed
      cruiseV = Math.min(vdes, Math.max(cruiseV, 2000) * Math.exp(dt * 2.2), Math.max(alt, 200) * 3); // never faster than 3x the nearest surface distance per second → can't skip through a planet in one frame
      const st = home || ob >= 0, ux = st ? wx / wd : fw[0], uy = st ? wy / wd : fw[1], uz = st ? wz / wd : fw[2]; // home on the aim point when close or detouring
      for (let j = 0; j < 3; j++) { ship.off[j] += ((j === 0 ? ux : j === 1 ? uy : uz) * cruiseV + tv[j]) * dt; ship.vel[j] = fw[j] * Math.min(cruiseV, 5e4); } // cruise in the target's frame: fast movers can't outrun us; inside its SOI we co-move
      if (d < tbd.arrive * 1.03 || (K.KeyS && !K.KeyW)) dropCruise(tbd.type === 'station' ? 0 : Math.min(cruiseV, Math.max(alt * 0.2, 200))); // at a spacecraft: stop dead beside it (we co-move inside its SOI)
      warpVis += (Math.min(1, Math.log10(Math.max(cruiseV, 1)) / 9) - warpVis) * Math.min(1, dt * 3);
    } else { // flight-assisted 6DoF Newtonian thrust; speed cap scales with altitude
      warpVis += (0 - warpVis) * Math.min(1, dt * 3); cruiseV = 0;
      const bon = K.ShiftLeft || K.ShiftRight; bRamp = bon ? Math.min(1, bRamp + dt / 3) : Math.max(0, bRamp - dt * 2); // afterburner builds up while held
      const vb = Math.min(Math.max(Math.min(30, 4 + alt * 0.26), alt * (0.12 + 0.23 * smooth(3e4, 3e5, alt))), 3e7), vmax = bon ? Math.max(vb * 6, 12000 * bRamp * bRamp) : vb, acc = Math.max(vmax * (1.2 + sm), 60) * dt; // 1 km up: 120 m/s; brakes never weaker than 60 m/s2
      qrot(t3, 0, ship.q, 0, inX, inY, inZ); const n = Math.max(1, Math.hypot(inX, inY, inZ)); // analog stick keeps partial throttle
      for (let j = 0; j < 3; j++) { const dv = (t3[j] / n) * vmax - ship.vel[j]; ship.vel[j] += Math.max(-acc, Math.min(acc, dv)); }
      { const sp = Math.hypot(ship.vel[0], ship.vel[1], ship.vel[2]); if (sp > vmax) { const k = Math.max(vmax / sp, Math.exp(-dt * 1.6)); ship.vel[0] *= k; ship.vel[1] *= k; ship.vel[2] *= k; } } // drag: arriving too fast for this altitude bleeds off within a second or two
      for (let j = 0; j < 3; j++) ship.off[j] += ship.vel[j] * dt;
      ship.thrust += ((inZ < 0 ? 1 : 0) - ship.thrust) * Math.min(1, dt * 5);
    }
    if (ap.on && !bench.on) apStep(dt);
    if (tr.k >= 0 && !bench.on && !wp.on && !mp.on && !gx.on && sys.def.id === 'sol') {
      const st = TOURS[tr.k].stops[tr.i], pk = st.p ? sys.lm.findIndex((m) => m.name === st.p) : -1, bi = st.p ? (pk >= 0 ? sys.lm[pk].bi : -1) : sys.idx[st.b];
      if (inX || inY || inZ || Math.abs(wx) + Math.abs(wy) + Math.abs(wz) > 0.02) tr.orb = false;
      if (bi !== undefined && bi >= 0 && tr.orb && ship.ref === bi && tourArrived()) {
        const o = bi * 3, R0 = sys.list[bi].R; let ax = 0, ay = 1, az = 0, lx = 0, ly = 0, lz = 0, rate = 0.05;
        if (pk >= 0) { const m = sys.lm[pk]; qrot(t3, 0, bq, bi * 4, m.dir[0], m.dir[1], m.dir[2]); ax = t3[0]; ay = t3[1]; az = t3[2]; const rl = R0 * (1 + m.elev * m.ek); lx = ax * rl; ly = ay * rl; lz = az * rl; rate = 0.1; }
        qaxis(dq, 0, ax, ay, az, rate * dt); qrot(ship.off, 0, dq, 0, ship.off[0], ship.off[1], ship.off[2]); ship.vel.fill(0);
        const d = Math.hypot(ship.off[0], ship.off[1], ship.off[2]);
        qlook(dq, 0, lx - ship.off[0], ly - ship.off[1], lz - ship.off[2], ship.off[0] / d, ship.off[1] / d, ship.off[2] / d); qslerp(ship.q, 0, dq, 0, 1 - Math.exp(-dt * 2.5));
      }
      // tour daylight: where the stop is on the night side, the light is moved so the stop is lit
      let want = 0;
      if (bi !== undefined && bi >= 0 && dist(bi) < sys.list[bi].arrive * 2.5) { const o = bi * 3, d = dist(bi);
        if (pk >= 0) qrot(tr.up, 0, bq, bi * 4, sys.lm[pk].dir[0], sys.lm[pk].dir[1], sys.lm[pk].dir[2]); else { tr.up[0] = (abs[0] - pos[o]) / d; tr.up[1] = (abs[1] - pos[o + 1]) / d; tr.up[2] = (abs[2] - pos[o + 2]) / d; }
        const sl = Math.hypot(pos[o], pos[o + 1], pos[o + 2]) || 1; if (-(tr.up[0] * pos[o] + tr.up[1] * pos[o + 1] + tr.up[2] * pos[o + 2]) / sl < (tr.lit > 0.5 ? 0.45 : 0.3)) want = 1; }
      tr.lit += (want - tr.lit) * Math.min(1, dt * 1.5); tr.bi = bi;
    } else tr.lit += (0 - tr.lit) * Math.min(1, dt * 1.5);
    if (wp.on) warpStep(dt);
    // collision: soft cushion + hard floor that keeps the eye a clearance above the probed ground (never inside the terrain)
    abs[0] = pos[ship.ref * 3] + ship.off[0]; abs[1] = pos[ship.ref * 3 + 1] + ship.off[1]; abs[2] = pos[ship.ref * 3 + 2] + ship.off[2];
    const v0 = Math.hypot(ship.vel[0], ship.vel[1], ship.vel[2]); const cityLow = prValid && prBody === sys.idx.earth && (g3d.vis || osm.vis || city.vis); clr += ((cityLow ? 0.45 : 25) + Math.min(v0, 12000) * 0.04 - clr) * Math.min(1, dt * 3); // more terrain clearance at speed; down to eye height (~2 m real) over a city
    for (let i = 0; i < sys.n; i++) {
      if (sys.list[i].off) continue;
      const b = sys.list[i], d = dist(i), o = i * 3, gas = b.def && b.def.surface && b.def.surface.gas;
      const mr = i === prBody && prValid ? b.R * (1 + prH) + clr : b.type === 'station' ? b.R * 0.5 : b.type === 'star' ? b.R * 1.03 : gas ? b.R * 1.004 : b.R + clr;
      if (bench.on || d > mr * 1.5 + 1e4) continue;
      const nx = (abs[0] - pos[o]) / d, ny = (abs[1] - pos[o + 1]) / d, nz = (abs[2] - pos[o + 2]) / d, vr = ship.vel[0] * nx + ship.vel[1] * ny + ship.vel[2] * nz;
      const vd = 3 + Math.max(d - mr, 0) * 1.2; // max descent rate shrinks smoothly to 3 m/s at the floor → gentle settle instead of a crash
      if (vr < -vd) { const k = -vd - vr; ship.vel[0] += nx * k; ship.vel[1] += ny * k; ship.vel[2] += nz * k; }
      if (d < mr) { const k = mr / d; for (let j = 0; j < 3; j++) { abs[j] = pos[o + j] + (abs[j] - pos[o + j]) * k; ship.off[j] = abs[j] - pos[ship.ref * 3 + j]; } }
    }
    if (hm.grid && hm.frame && prValid && prBody === sys.idx.earth && !bench.on && !cruise) { // buildings: land on roofs, walls stop you
      const F = hm.frame, U2 = F.U, hAt = (P0) => { const P = hmB(P0, hb2); return (P[0] - F.c[0]) * U2[0] + (P[1] - F.c[1]) * U2[1] + (P[2] - F.c[2]) * U2[2]; }, Uw = (() => { const q = sys.idx.earth * 4; qrot(hb2, 0, bq, q, U2[0], U2[1], U2[2]); return [hb2[0], hb2[1], hb2[2]]; })(), top = hmTop(abs, 0.6), hs2 = hAt(abs), cb = 0.45;
      if (top > -Infinity && hs2 < top + cb) { const prev = hm.prev && hm.prevRef === ship.ref ? [pos[ship.ref * 3] + hm.prev[0], pos[ship.ref * 3 + 1] + hm.prev[1], pos[ship.ref * 3 + 2] + hm.prev[2]] : null;
        const ptop = prev ? hmTop(prev, 0.6) : -Infinity;
        if (prev && hAt(prev) >= ptop + cb - 0.05 && top - hs2 > 0.6) { for (let j = 0; j < 3; j++) { abs[j] = prev[j]; ship.off[j] = abs[j] - pos[ship.ref * 3 + j]; } const vu = ship.vel[0] * Uw[0] + ship.vel[1] * Uw[1] + ship.vel[2] * Uw[2]; for (let j = 0; j < 3; j++) ship.vel[j] = Uw[j] * Math.max(vu, 0); } // a wall: stay put, keep only climbing
        else { const k = top + cb - hs2; for (let j = 0; j < 3; j++) { abs[j] += Uw[j] * k; ship.off[j] = abs[j] - pos[ship.ref * 3 + j]; } const vu = ship.vel[0] * Uw[0] + ship.vel[1] * Uw[1] + ship.vel[2] * Uw[2]; if (vu < 0) for (let j = 0; j < 3; j++) ship.vel[j] -= Uw[j] * vu; } } // a roof: rest on it
      hm.prev = [ship.off[0], ship.off[1], ship.off[2]]; hm.prevRef = ship.ref; }
    if (prValid) altT = dist(prBody) - sys.list[prBody].R * (1 + prH);
    const wasLanded = landed; landed = prValid && !cruise && !bench.on && altT < clr + (landed ? 8 : 3); // hysteresis
    if (landed && !wasLanded && v0 < 400) { thump = 1; blip(80, 32, 0.6, 'sine', 0.22); whoosh(0.7, 500, 90, 0.12); banner('TOUCHDOWN - ' + sys.list[prBody].name, false); }
    if (landed && inY <= 0 && inZ >= 0 && Math.abs(inX) < 0.1) { ship.vel.fill(0); } // resting on the ground
    // atmosphere entry / exit + low-orbit banners and re-entry heat
    let ia = -1, ial = 0;
    for (let i = 1; i < sys.n; i++) { const b = sys.list[i], at = b.def && b.def.atmosphere; if (!at || !b.sphere) continue;
      const al = dist(i) - b.R * (i === prBody && prValid ? 1 + prH : 1); if (al < b.R * Math.max(at.height * 4, 0.08)) { ia = i; ial = al; } } // entry interface well above the visible air layer
    if (!bench.on && ia !== inAtm) { if (ia >= 0) { banner('ENTERING ' + sys.list[ia].name.toUpperCase() + ' ATMOSPHERE', true); whoosh(2.4, 180, 1400, 0.16); eflash = 0.35; }
      else banner('LEAVING ' + sys.list[inAtm].name.toUpperCase() + ' ATMOSPHERE', false); }
    inAtm = ia;
    const lb = prValid && !(sys.list[prBody].def.atmosphere) ? prBody : -1; if (!bench.on && lb >= 0 && lb !== lowB) banner('SURFACE APPROACH - ' + sys.list[lb].name.toUpperCase(), false); lowB = lb;
    let heatT = 0;
    if (ia >= 0 && !bench.on && !cruise) { const b = sys.list[ia], f = 1 - ial / (b.R * Math.max(b.def.atmosphere.height * 4, 0.08)), o = ia * 3, d = dist(ia);
      const dens = smooth(0.01, 0.08, f) * (1 - smooth(0.55, 0.8, f)), vr = -(ship.vel[0] * (abs[0] - pos[o]) + ship.vel[1] * (abs[1] - pos[o + 1]) + ship.vel[2] * (abs[2] - pos[o + 2])) / d;
      heatT = dens * smooth(0.08, 0.22, (Math.max(vr, 0) + 0.3 * v0) / Math.max(ial, 1)); }
    heat += (heatT - heat) * Math.min(1, dt * (heatT > heat ? 2.5 : 1.2)); thump *= Math.exp(-dt * 5); eflash *= Math.exp(-dt * 3); bannerT -= dt;
    // camera
    if (bench.on) { bench.t += dt; benchCam(dt); if (bench.t >= 60) stopBench(true); bench.n++; abs.set(cam); } // HUD distances from the tour camera
    else {
      camQ.set(ship.q);
      if (thirdPerson) { qrot(t3, 0, ship.q, 0, 0, 9, 52); for (let j = 0; j < 3; j++) cam[j] = abs[j] + t3[j];
        if (prValid) { const o = prBody * 3, d = Math.hypot(cam[0] - pos[o], cam[1] - pos[o + 1], cam[2] - pos[o + 2]), g = sys.list[prBody].R * (1 + prH) + 10; // chase cam never dips into the ground
          if (d < g) for (let j = 0; j < 3; j++) cam[j] = pos[o + j] + (cam[j] - pos[o + j]) * (g / d); }
      } else cam.set(abs);
      const sh = heat * 0.006 + thump * 0.018 + (wp.on ? wp.fold * 0.004 + wp.flash * 0.012 : 0); // buffeting during re-entry, jolt on touchdown
      if (sh > 1e-4) { const t = now * 0.001, ax = Math.sin(t * 41) + Math.sin(t * 67 + 1), ay = Math.sin(t * 53 + 2) + Math.sin(t * 29 + 4), al = Math.hypot(ax, ay) || 1;
        qaxis(dq, 0, ax / al, ay / al, 0, sh * al * 0.5); qmul(sq, 0, camQ, 0, dq, 0); camQ.set(sq); }
    }
    qrot(fw0, 0, camQ, 0, 0, 0, -1); if (!bench.on) { mapCam(dt); gxCam(dt); } // fw0 = ship heading (map arrow)
    qrot(rt, 0, camQ, 0, 1, 0, 0); qrot(up, 0, camQ, 0, 0, 1, 0); qrot(fw, 0, camQ, 0, 0, 0, -1);
    const spd = bench.on ? Math.hypot(bench.v[0], bench.v[1], bench.v[2]) : cruise ? cruiseV : Math.hypot(ship.vel[0], ship.vel[1], ship.vel[2]);
    if (!bench.on) for (let i = 0; i < sys.n; i++) { // exploration log: get close to discover
      if (disc[i] || sys.list[i].off) continue; const b = sys.list[i];
      if (dist(i) < (b.sphere ? Math.max(b.arrive * 1.3, 4 * b.R) : 15 * b.R)) {
        disc[i] = 1; nDisc++; toastI = i; toastT = 5; toastAll = nDisc === sys.n; chime(toastAll); saveLog();
      }
    }
    toastT -= dt; tgtT += dt; flash *= Math.exp(-dt * 3.5);
    const boosting = (K.ShiftLeft || K.ShiftRight) && spd > 50 && !cruise ? 1 : 0, thr = Math.min(1, Math.hypot(inX, inY, inZ));
    const fovT = (65 + boosting * 9 + warpVis * 16 + (wp.on ? wp.streak * 12 + wp.fold * 10 : 0) - (charge >= 0 ? (1.2 - charge) * 4 : 0)) * D2R; fov += (fovT - fov) * Math.min(1, dt * 4);
    audioFrame(thr, boosting, charge >= 0 ? 1 - charge / 1.2 : 0, heat, wp.on ? wp.fold : 0);

    // ---- globals ----
    const ty = Math.tan(fov / 2), tx = (ty * W) / H, near = 0.25, f = 1 / ty;
    // reversed-Z infinite projection * rotation-only view (camera-relative → no translation)
    gF[0] = (f / (W / H)) * rt[0]; gF[1] = f * up[0]; gF[2] = 0; gF[3] = fw[0];
    gF[4] = (f / (W / H)) * rt[1]; gF[5] = f * up[1]; gF[6] = 0; gF[7] = fw[1];
    gF[8] = (f / (W / H)) * rt[2]; gF[9] = f * up[2]; gF[10] = 0; gF[11] = fw[2];
    gF[12] = 0; gF[13] = 0; gF[14] = near; gF[15] = 0;
    gF[16] = rt[0]; gF[17] = rt[1]; gF[18] = rt[2]; gF[19] = tx; gF[20] = up[0]; gF[21] = up[1]; gF[22] = up[2]; gF[23] = ty;
    gF[24] = fw[0]; gF[25] = fw[1]; gF[26] = fw[2]; gF[27] = near; gF[28] = W; gF[29] = H; gF[30] = 1 / W; gF[31] = 1 / H;
    const sx = pos[0] - cam[0], sy = pos[1] - cam[1], sz = pos[2] - cam[2], sR = sys.list[0].R, sd = Math.hypot(sx, sy, sz), st = sys.list[0].star;
    gF[32] = sx; gF[33] = sy; gF[34] = sz; gF[35] = sR; gF[36] = st.color[0]; gF[37] = st.color[1]; gF[38] = st.color[2]; gF[39] = st.intensity;
    { const ea = sys.idx.earth, mo = sys.idx.luna; gF[87] = gF[91] = 0; // eclipse casters
      if (ea !== undefined && mo !== undefined) { for (let j = 0; j < 3; j++) { gF[84 + j] = pos[ea * 3 + j] - cam[j]; gF[88 + j] = pos[mo * 3 + j] - cam[j]; } gF[87] = sys.list[ea].R; gF[91] = sys.list[mo].R; } }
    gF[92] = lw.dir[0]; gF[93] = lw.dir[1]; gF[94] = lw.dir[2]; gF[95] = lw.on; for (let j = 0; j < 4; j++) gF[96 + j] = lw.p[j]; // local weather
    gF[100] = lw.up[0]; gF[101] = lw.up[1]; gF[102] = lw.up[2]; gF[103] = lw.k; gF[104] = lw.flash; gF[105] = 0.6; gF[106] = lw.day; gF[107] = lw.low;
    gF[40] = simT % 10000; gF[41] = warpVis; gF[42] = exposure; gF[43] = (2 * ty) / H;
    if (project(sx, sy, sz)) { gF[44] = scr[0] / W; gF[45] = scr[1] / H; gF[46] = Math.max(2, (sR / scr[2]) / ty * H * 0.5); gF[47] = 1; gF[50] = (near * sd) / (Math.max(sd - sR, 1) * scr[2]); }
    else gF[47] = 0;
    if (tr.lit > 0.01 && tr.bi >= 0 && sys.list[tr.bi]) { // light direction blended towards "50 degrees above the stop", on the real Sun's side
      const o = tr.bi * 3, bx = pos[o] - cam[0], by = pos[o + 1] - cam[1], bz = pos[o + 2] - cam[2]; let rx = sx - bx, ry = sy - by, rz = sz - bz; const rl = Math.hypot(rx, ry, rz); rx /= rl; ry /= rl; rz /= rl;
      const dn = rx * tr.up[0] + ry * tr.up[1] + rz * tr.up[2]; let tx = rx - tr.up[0] * dn, ty2 = ry - tr.up[1] * dn, tz = rz - tr.up[2] * dn; const tl = Math.hypot(tx, ty2, tz);
      if (tl > 1e-3) { tx /= tl; ty2 /= tl; tz /= tl; } else { tx = tr.up[1]; ty2 = -tr.up[0]; tz = 0; }
      let wx2 = rx + (tr.up[0] * 0.77 + tx * 0.64 - rx) * tr.lit, wy2 = ry + (tr.up[1] * 0.77 + ty2 * 0.64 - ry) * tr.lit, wz2 = rz + (tr.up[2] * 0.77 + tz * 0.64 - rz) * tr.lit; const wl = Math.hypot(wx2, wy2, wz2) || 1;
      gF[32] = bx + (wx2 / wl) * rl; gF[33] = by + (wy2 / wl) * rl; gF[34] = bz + (wz2 / wl) * rl; }
    gF[48] = warpVis; gF[49] = flash; gF[52] = heat; gF[53] = eflash; gF[54] = tc.on ? 0 : 1; gF[55] = (1 - 0.85 * mp.a) * (1 - wp.fold) * (1 - lw.k * lw.p[0]); gxObs(); if (gx.a > 0) { gF[60] = gx.cam[0]; gF[61] = gx.cam[1]; gF[62] = gx.cam[2]; } else { gF[60] = gx.obs[0]; gF[61] = gx.obs[1]; gF[62] = gx.obs[2]; } gF[63] = gx.a > 0.5 ? smooth(0.5, 1, gx.a) : 0; gF[56] = wp.beta; gF[57] = wp.on ? wp.streak : 0; gF[58] = wp.flash; gF[59] = wp.fold; // sun glare dimmed in map view; warp optics

    { let bi = -1, bd = 1e30; gF[119] = 0; if (gx.a <= 0 && mp.a <= 0 && !wp.on) for (let i = 1; i < sys.n; i++) { if (slotOf[i] < 0 || sys.list[i].type === 'star') continue; const h = Math.hypot(pos[i * 3] - cam[0], pos[i * 3 + 1] - cam[1], pos[i * 3 + 2] - cam[2]) - sys.list[i].R; if (h < bd) { bd = h; bi = i; } }
      if (bi > 0 && bd < 3 * sys.list[bi].R) { const R = sys.list[bi].R; for (let j = 0; j < 3; j++) gF[116 + j] = pos[bi * 3 + j] - cam[j]; gF[119] = R * (1 - Math.max(0.01, 2 * (bd / R + 1) * gF[43])); } } // solid ball that hides the stars; a little smaller than the world, so its edge stays soft
    bigTick(dt);
    // ---- bodies: dynamic block (camera-relative centre computed in f64), sorted far → near ----
    let nb = 0; const L = sys.def.scale;
    for (let i = 0; i < sys.n; i++) {
      const sl = slotOf[i]; if (sl < 0) continue; const b = sys.list[i], o = sl * BSTR, p = i * 3;
      const x = pos[p] - cam[0], y = pos[p + 1] - cam[1], z = pos[p + 2] - cam[2], d = Math.hypot(x, y, z);
      bodyF[o] = x; bodyF[o + 1] = y; bodyF[o + 2] = z; bodyF[o + 3] = b.R; bodyF[o + 4] = d; bodyF[o + 5] = d - b.R; // altitude in f64 → exact ray-sphere
      bodyF[o + 6] = b.type === 'star' ? 1 : Math.min(2, Math.max(0.25, Math.pow(L.lightRef / Math.max(Math.hypot(pos[p], pos[p + 1], pos[p + 2]), 1e8), L.lightExp)));
      bodyF[o + 8] = bq[i * 4]; bodyF[o + 9] = bq[i * 4 + 1]; bodyF[o + 10] = bq[i * 4 + 2]; bodyF[o + 11] = bq[i * 4 + 3];
      if (b.type !== 'star') { bodyF[o + 63] = (jdNow() - 2461000) % 1000; if (b.id === 'earth') { bodyF[o + 61] = wxW; bodyF[o + 6] *= 1 - lw.k * lw.p[0] * (0.35 + 0.3 * Math.max(lw.p[1], lw.p[3])); } } // overcast: dimmer light // cloud clock (game days) + live weather weight
      let k = nb++; while (k > 0 && odist[k - 1] < d) { odist[k] = odist[k - 1]; order[k] = order[k - 1]; k--; } odist[k] = d; order[k] = sl;
    }
    // ---- SDF instances: stations, comet, ship, asteroid belt (far orbiting set + local procedural field) ----
    let ni = 0;
    const inst = (x, y, z, s, q, qi, type, seed, light, param) => { if (ni >= MAXI) return; const o = ni++ * ISTR; instF[o] = x; instF[o + 1] = y; instF[o + 2] = z; instF[o + 3] = s; instF[o + 4] = q[qi]; instF[o + 5] = q[qi + 1]; instF[o + 6] = q[qi + 2]; instF[o + 7] = q[qi + 3]; instF[o + 8] = type; instF[o + 9] = seed; instF[o + 10] = light; instF[o + 11] = param; };
    const lightAt = (x, y, z, par) => { // sun light incl. playable falloff + parent-planet shadow (CPU, f64)
      const r = Math.hypot(x, y, z); let li = Math.min(2, Math.max(0.25, Math.pow(L.lightRef / Math.max(r, 1e8), L.lightExp)));
      if (par > 0) { const o = par * 3, px = pos[o] - x, py = pos[o + 1] - y, pz = pos[o + 2] - z, lx = -x / r, ly = -y / r, lz = -z / r, tt = px * lx + py * ly + pz * lz;
        if (tt > 0) { const cd = Math.hypot(px - lx * tt, py - ly * tt, pz - lz * tt), R = sys.list[par].R; li *= Math.min(1, Math.max(0, (cd - R * 0.98) / (R * 0.04))); } }
      return li;
    };
    for (let i = 1; i < sys.n; i++) {
      const b = sys.list[i], p = i * 3; if (b.sphere || b.off) continue;
      const x = pos[p] - cam[0], y = pos[p + 1] - cam[1], z = pos[p + 2] - cam[2];
      if (b.type === 'station') { const q = i * 4; tq[0] = -bq[q]; tq[1] = -bq[q + 1]; tq[2] = -bq[q + 2]; tq[3] = bq[q + 3]; qrot(t3, 0, tq, 0, -pos[p], -pos[p + 1], -pos[p + 2]); // solar wings turn about the truss (local x) to face the Sun
        const M = mdl[b.id]; if (M && M.st === 0 && Math.hypot(x, y, z) < M.near) mdlLoad(M); if (M && M.st === 2) { mdlQ.push({ M, x, y, z, R: b.R, q, li: lightAt(pos[p], pos[p + 1], pos[p + 2], b.parent) }); continue; }
        inst(x, y, z, b.R, bq, q, 1, b.def.model || 0, lightAt(pos[p], pos[p + 1], pos[p + 2], b.parent), Math.atan2(t3[2], t3[1])); }
      else { qaxis(tq, 0, 0.3, 0.9, 0.3, simT * 0.05); qnorm(tq, 0); inst(x, y, z, b.R, tq, 0, 2, 0.71, lightAt(pos[p], pos[p + 1], pos[p + 2], 0), 0); }
    }
    if (thirdPerson && !bench.on) inst(abs[0] - cam[0], abs[1] - cam[1], abs[2] - cam[2], 22, ship.q, 0, 3, 0.5, lightAt(abs[0], abs[1], abs[2], ship.ref), ship.thrust);
    let dayAir = false; if (prValid && sys.list[prBody].def.atmosphere) { const o = prBody * 3, ux = cam[0] - pos[o], uy = cam[1] - pos[o + 1], uz = cam[2] - pos[o + 2], ul = Math.hypot(ux, uy, uz); dayAir = ul < sys.list[prBody].R * (1 + sys.list[prBody].def.atmosphere.height) && -(ux * cam[0] + uy * cam[1] + uz * cam[2]) / (ul * Math.hypot(cam[0], cam[1], cam[2])) > -0.12; }
    if (!dayAir) for (let k = 0; k < nAst; k++) { // far belt: elements in f64 → camera-relative
      const o = k * 8, a = astr[o], M = astr[o + 1] + simT * astr[o + 2], x = a * Math.cos(M), z = a * Math.sin(M), y = astr[o + 3] + z * astr[o + 6] * 0.05;
      const rx = x - cam[0], ry = y - cam[1], rz = z - cam[2]; if (astr[o + 4] < Math.hypot(rx, ry, rz) * gF[43] * 0.75) continue; // smaller than a pixel: nothing to see
      qaxis(tq, 0, 0.57735, 0.57735, 0.57735, astr[o + 7] + simT * 0.1 * astr[o + 5]); inst(rx, ry, rz, astr[o + 4], tq, 0, 0, astr[o + 5], lightAt(x, y, z, 0), 0);
    }
    if (sys.beltOut > 0) { // local field: deterministic rocks in a cell grid around the camera when inside the belt
      const CS = 26000, cx0 = Math.floor(cam[0] / CS), cy0 = Math.floor(cam[1] / CS), cz0 = Math.floor(cam[2] / CS);
      const rc = Math.hypot(cam[0], cam[2]);
      if (rc > sys.beltIn - 4 * CS && rc < sys.beltOut + 4 * CS && Math.abs(cam[1]) < sys.beltTh + 4 * CS)
        for (let ix = -5; ix <= 5; ix++) for (let iy = -2; iy <= 2; iy++) for (let iz = -5; iz <= 5; iz++) {
          const gx = cx0 + ix, gy = cy0 + iy, gz = cz0 + iz;
          for (let r = 0; r < 3; r++) {
            if (hash(gx, gy * 7 + r, gz) > 0.7) continue;
            const x = (gx + hash(gx, gy, gz * 3 + r)) * CS, y = (gy + hash(gx * 5 + r, gy, gz)) * CS, z = (gz + hash(gx, gy * 3 + r, gz * 2)) * CS, rr = Math.hypot(x, z);
            if (rr < sys.beltIn || rr > sys.beltOut || Math.abs(y) > sys.beltTh) continue;
            const sd = hash(gz, gx + r, gy); qaxis(tq, 0, 0.6, 0.64, 0.48, sd * 6.283 + simT * 0.15 * (sd - 0.5)); qnorm(tq, 0);
            inst(x - cam[0], y - cam[1], z - cam[2], 150 + 2400 * Math.pow(hash(gy, gz + r, gx), 3), tq, 0, 0, sd, lightAt(x, y, z, 0), 0);
          }
        }
    }
    nOpaque = ni; nTail = 0; const mdlN = mdlQ; mdlQ = [];
    for (let i = 1; i < sys.n; i++) { // comet tails (additive volumes; local +z points away from the star)
      const b = sys.list[i]; if (b.type !== 'comet') continue; const p = i * 3, r = Math.hypot(pos[p], pos[p + 1], pos[p + 2]);
      const len = Math.min(3e8, 4e17 / Math.max(r, 1e8)), act = Math.min(1.5, 0.15 + Math.pow(6e9 / r, 2));
      qlook(dq, 0, -pos[p], -pos[p + 1], -pos[p + 2], 0, 1, 0); // local -Z → star, so +Z = anti-sun
      inst(pos[p] + (pos[p] / r) * len - cam[0], pos[p + 1] + (pos[p + 1] / r) * len - cam[1], pos[p + 2] + (pos[p + 2] / r) * len - cam[2], len, dq, 0, 4, 0, act, 0); nTail++;
    }

    for (const e of mdlN) { e.slot = ni; inst(e.x, e.y, e.z, e.R, bq, e.q, 9, 0, e.li, 0); }
    buildHud(dt, spd);
    const Q = device.queue;
    helFrame(); shadowFrame(); hmFrame(); Q.writeBuffer(gBuf, 0, gF); Q.writeBuffer(bBuf, 0, bodyF, 0, sys.nSph * BSTR);
    if (ni) Q.writeBuffer(iBuf, 0, instF, 0, ni * ISTR); if (hn) Q.writeBuffer(hBuf, 0, hudF, 0, hn * HSTR);
    // ---- encode ----
    if (frame % 2 === 0) tiles();
    const enc = device.createCommandEncoder();
    { const eb = sys.idx.earth, dE = eb === undefined ? 1 : dist(eb); decT = Math.max(0, decT - 6); { const u0 = performance.now(); while (upQ.length && (opts.offscreen || performance.now() - u0 < Math.max(tc.on ? 3 : 4, fdt * 120))) upQ.shift()(); } for (let k = 0; k < (opts.offscreen ? 999 : 24) && decQ.length && (k === 0 || decT < 6 || opts.offscreen); k++) decQ.shift()(); city.n = 0; srcFrame(g3d, eb, dE); if (g3d.vis) { g3d.seen = performance.now(); if (!g3d.noted) { g3d.noted = true; try { if (!localStorage.getItem('spacetrotter.datanote')) { localStorage.setItem('spacetrotter.datanote', '1'); banner('3D CITIES STREAM A LOT OF DATA - WI-FI RECOMMENDED (MENU TO TURN OFF)', false); } } catch (e) { /* private mode */ } } } if (g3d.vis || (g3d.on && !g3d.down && g3d.busy) || (g3d.on && performance.now() - (g3d.seen || -1e9) < 4000 && g3d.active && g3d.root)) { city.vis = osm.vis = false; } else { srcFrame(city, eb, dE); srcFrame(osm, eb, dE); lmFrame(eb, dE); } drawsUpload(eb); }
    passTick();
    // ground probe: nearest solid body, direction in its local (spin) frame
    let doProbe = false;
    if (!prBusy) {
      let bi = -1, bd = Infinity; for (let i = 1; i < sys.n; i++) { const b = sys.list[i]; if (!b.sphere || (b.def.surface && b.def.surface.gas)) continue; const d = (dist(i) - b.R) / b.R; if (d < bd) { bd = d; bi = i; } }
      if (bi > 0 && bd < 0.05) {
        const o = bi * 3, q = bi * 4, d = dist(bi); tq[0] = -bq[q]; tq[1] = -bq[q + 1]; tq[2] = -bq[q + 2]; tq[3] = bq[q + 3];
        qrot(t3, 0, tq, 0, (abs[0] - pos[o]) / d, (abs[1] - pos[o + 1]) / d, (abs[2] - pos[o + 2]) / d);
        probeIn[0] = t3[0]; probeIn[1] = t3[1]; probeIn[2] = t3[2]; probeIn[3] = slotOf[bi]; Q.writeBuffer(probeBuf, 0, probeIn);
        const cp = enc.beginComputePass(); cp.setPipeline(probeP); cp.setBindGroup(0, bg0); cp.setBindGroup(2, bgP); cp.dispatchWorkgroups(1); cp.end();
        enc.copyBufferToBuffer(probeBuf, 16, probeRd, 0, 16); doProbe = true; prSent = bi;
      } else if (bd >= 0.05) { prValid = false; prBody = -1; }
    }
    if (shF[16] > 0.5 && city.n) { shAtt.view = shAtt.view || shTex.createView(); const sp = enc.beginRenderPass(shDesc); sp.setBindGroup(0, bg0); sp.setPipeline(shadowP); // sun's view of the buildings
      for (let k = 0; k < city.n; k++) { if (city.draws[k].ph) continue; sp.setVertexBuffer(0, city.draws[k].buf); sp.draw(city.draws[k].n, 1, 0, k); } sp.end(); }
    const hmDo = hm.want && !hm.busy && city.n && (frame & 1) === 0; if (hmDo) { const hp = enc.beginRenderPass(hmDesc); hp.setBindGroup(0, bg0); // buildings seen from straight above the ship: only the tiles that reach it
      const rp = ship.ref * 3, sx = pos[rp] + ship.off[0] - cam[0], sy = pos[rp + 1] + ship.off[1] - cam[1], sz = pos[rp + 2] + ship.off[2] - cam[2];
      for (const ph of [false, true]) { let set = false; for (let k = 0; k < city.n; k++) { const d = city.draws[k]; if (!!d.ph !== ph) continue; const e = k * 8; if (d.rad !== undefined && Math.hypot(tlF[e + 4] - sx, tlF[e + 5] - sy, tlF[e + 6] - sz) > d.rad + HMS * 1.5) continue; if (!set) { hp.setPipeline(ph ? hmPhotoP : hmCityP); set = true; } hp.setVertexBuffer(0, d.buf); hp.draw(d.n, 1, 0, k); } }
      hp.end(); enc.copyTextureToBuffer({ texture: hmTex, aspect: 'depth-only' }, { buffer: hmRd, bytesPerRow: HMN * 4 }, [HMN, HMN]); }
    let p = enc.beginRenderPass(sceneDesc);
    p.setBindGroup(0, bg0); p.setBindGroup(1, bgS);
    p.setPipeline(skyP); p.draw(3);
    if (gx.a < 1) { if (nOpaque) { p.setPipeline(sdfP); p.draw(36, nOpaque, 0, 0); }
    if (city.n) { let ph = false; p.setPipeline(cityP); for (let k = 0; k < city.n; k++) { const d = city.draws[k]; if (d.ph) { ph = true; continue; } p.setVertexBuffer(0, d.buf); p.draw(d.n, 1, 0, k); }
      if (ph) { p.setPipeline(photoP); for (let k = 0; k < city.n; k++) { const d = city.draws[k]; if (!d.ph) continue; p.setVertexBuffer(0, d.buf); for (const pt of d.parts) { p.setBindGroup(1, pt.bg); p.draw(pt.count, 1, pt.first, k); } } p.setBindGroup(1, bgS); } }
    if (mdlN.length) { p.setPipeline(mdlP); for (const e of mdlN) { p.setVertexBuffer(0, e.M.buf); for (const pt of e.M.parts) { p.setBindGroup(1, pt.bg); p.draw(pt.count, 1, pt.first, e.slot); } } p.setBindGroup(1, bgS); }
    p.setPipeline((g3d.vis && g3d.hilly && hillP) || bodyP); for (let k = 0; k < nb; k++) p.draw(36, 1, 0, order[k]); }
    if (nTail) { p.setPipeline(tailP); p.draw(36, nTail, 0, nOpaque); }
    p.end();
    const sc = outT || ctx.getCurrentTexture(); finalAtt.view = sc.createView();
    p = enc.beginRenderPass(ldrDesc); p.setBindGroup(0, bg0); p.setBindGroup(1, bg1); p.setPipeline(postP); p.draw(3); p.end();
    p = enc.beginRenderPass(finalDesc); p.setBindGroup(0, bg0); p.setBindGroup(1, bgA); p.setPipeline(aaP); p.draw(3);
    if (hn && !hctx) { p.setPipeline(hudP); p.draw(6, hn, 0, 0); }
    p.end();
    if (hctx) { hudAtt.view = hctx.getCurrentTexture().createView(); p = enc.beginRenderPass(hudDesc); if (hn) { p.setBindGroup(0, bg0); p.setPipeline(hudP); p.draw(6, hn, 0, 0); } p.end(); } // HUD in NDC from W×H coords: same layout, sharper raster
    let cap = null; if (capReq && !capBusy) { cap = capReq; capReq = null; capBusy = true; const bpr = Math.ceil(W * 4 / 256) * 256; cap.bpr = bpr; cap.w = W; cap.h = H;
      cap.buf = buf(bpr * H, U.MAP_READ | U.COPY_DST); enc.copyTextureToBuffer({ texture: sc }, { buffer: cap.buf, bytesPerRow: bpr }, [W, H]); }
    const slot = bench.on ? Math.min(bench.n, NSLOT - 1) : 0;
    if (hasTS) enc.resolveQuerySet(qs, 0, 2, resBuf, slot * 256);
    const doRead = hasTS && !bench.on && !rdBusy && (frame % 30 === 0);
    if (doRead) enc.copyBufferToBuffer(resBuf, 0, rdBuf, 0, 16);
    cmdArr[0] = enc.finish(); Q.submit(cmdArr); frame++;
    if (hmDo) { hm.busy = true; const fr = hm.next; hmRd.mapAsync(GPUMapMode.READ).then(() => { hm.grid = new Float32Array(hmRd.getMappedRange()).slice(); hmRd.unmap(); hm.frame = fr; hm.busy = false; }).catch(() => { hm.busy = false; }); }
    if (opts.offscreen) Q.onSubmittedWorkDone().then(nextOff); // headless: no swapchain back-pressure
    if (cap) cap.buf.mapAsync(GPUMapMode.READ).then(() => { // screenshot readback (debug / user capture; allocates by design)
      const src = new Uint8Array(cap.buf.getMappedRange()), px = new Uint8ClampedArray(cap.w * cap.h * 4), bgra = fmt === 'bgra8unorm';
      for (let y = 0; y < cap.h; y++) for (let x = 0; x < cap.w; x++) { const i = y * cap.bpr + x * 4, o = (y * cap.w + x) * 4; px[o] = src[i + (bgra ? 2 : 0)]; px[o + 1] = src[i + 1]; px[o + 2] = src[i + (bgra ? 0 : 2)]; px[o + 3] = 255; }
      cap.buf.destroy(); capBusy = false; const c = new OffscreenCanvas(cap.w, cap.h); c.getContext('2d').putImageData(new ImageData(px, cap.w, cap.h), 0, 0);
      c.convertToBlob({ type: 'image/png' }).then((b) => { const r = new FileReader(); r.onload = () => cap.res(r.result); r.readAsDataURL(b); }); });
    if (doProbe) { prBusy = true; probeRd.mapAsync(GPUMapMode.READ, 0, 16).then(onProbe, onProbeErr); }
    if (doRead) { rdBusy = true; rdBuf.mapAsync(GPUMapMode.READ, 0, 16).then(onRead, onReadErr); }
  }
  const onProbe = () => { const v = new Float32Array(probeRd.getMappedRange(0, 16)); prH = v[0]; prBody = prSent; prValid = v[3] > 0.5; probeRd.unmap(); prBusy = false; };
  const onProbeErr = () => { prBusy = false; };
  const nextOff = () => { raf = requestAnimationFrame(tick); };
  const onRead = () => { const v = new BigUint64Array(rdBuf.getMappedRange(0, 16)); const d = Number(v[1] - v[0]) / 1e6; if (d > 0 && d < 1000) gpuMs += (d - gpuMs) * 0.3; rdBuf.unmap(); rdBusy = false; };
  const onReadErr = () => { rdBusy = false; };

  switchStarSystem(STAR_SYSTEMS[systemId] ? systemId : 'sol');
  loadSats(() => updateOrbits(simT));
  resize(); raf = requestAnimationFrame(tick);

  function placeAt(id, lat, lon, altM, pitchDeg, headDeg) { // ship above a real location, looking along a compass heading, pitched up/down
    const i = sys.idx[id]; if (i === undefined) return; const b = sys.list[i], la = lat * D2R, lo = lon * D2R, q = i * 4, r = b.R + altM, h = (headDeg || 0) * D2R;
    qrot(t3, 0, bq, q, Math.cos(la) * Math.cos(lo), Math.sin(la), -Math.cos(la) * Math.sin(lo)); const ux = t3[0], uy = t3[1], uz = t3[2];
    qrot(t3, 0, bq, q, -Math.sin(la) * Math.cos(lo), Math.cos(la), Math.sin(la) * Math.sin(lo)); const nx = t3[0], ny = t3[1], nz = t3[2];
    qrot(t3, 0, bq, q, -Math.sin(lo), 0, -Math.cos(lo)); const hx = nx * Math.cos(h) + t3[0] * Math.sin(h), hy = ny * Math.cos(h) + t3[1] * Math.sin(h), hz = nz * Math.cos(h) + t3[2] * Math.sin(h);
    const p = pitchDeg * D2R, fx = hx * Math.cos(p) + ux * Math.sin(p), fy = hy * Math.cos(p) + uy * Math.sin(p), fz = hz * Math.cos(p) + uz * Math.sin(p);
    target = i; cruise = false; charge = -1; ship.ref = i; rqRef = -1; prValid = false; ship.off[0] = ux * r; ship.off[1] = uy * r; ship.off[2] = uz * r; ship.vel.fill(0); ship.w.fill(0);
    qlook(ship.q, 0, fx, fy, fz, ux, uy, uz);
  }
  // tutorial finale: a day flyover of Helsinki in 3D, then a sped-up sunset while the view turns up to the constellations
  const tutS = { phase: '', saved: null, t: 0, j0: 0, j1: 0, pitch: -12, alt: 70 };
  const TUT_LAT = 60.153, TUT_LON = 24.951, TUT_DAY = '2026-09-15T08:30:00Z', TUT_NIGHT = '2026-09-15T17:50:00Z';
  function tutHel(ph) {
    if (ph === 'day') { if (!tutS.saved) tutS.saved = { city: city.on, rate: TS, con: conMode }; city.on = true; setRate(1);
      jd0 = Date.parse(TUT_DAY) / 86400000 + 2440587.5 - simT * TS; tutS.phase = 'day'; tutS.place = 2; }
    else if (ph === 'dusk') { if (!tutS.saved) tutHel('day'); if (conMode === 2) conMode = 0; tutS.phase = 'dusk'; tutS.t = 0; tutS.w0 = performance.now(); tutS.j0 = jdNow(); tutS.j1 = Date.parse(TUT_NIGHT) / 86400000 + 2440587.5; }
    else if (ph === 'end' && tutS.saved) { city.on = tutS.saved.city; conMode = tutS.saved.con; setRate(tutS.saved.rate * 86400); jd0 = Date.now() / 86400000 + 2440587.5 - simT * TS; tutS.saved = null; tutS.phase = ''; }
  }
  function tutTime() { if (tutS.phase !== 'dusk') return; tutS.t = (performance.now() - tutS.w0) / 1000; const k = Math.min(1, tutS.t / 10), e = k * k * (3 - 2 * k); jd0 = tutS.j0 + (tutS.j1 - tutS.j0) * e - simT * TS; } // sped-up sunset (wall clock: same speed on slow devices), before the orbits update
  function tutPlace() { // after the orbits update: keep the ship over Helsinki while time runs, ease the view from the city up to the southern sky
    if (tutS.place > 0) { tutS.place--; if (!tutS.place) placeAt('earth', TUT_LAT, TUT_LON, tutS.alt, tutS.pitch, 0); } // a frame later, so Earth's spin matches the new date
    if (tutS.phase !== 'dusk' || tutS.t > 10.5) return; const v = Math.min(1, tutS.t / 6), ev = v * v * (3 - 2 * v); placeAt('earth', TUT_LAT, TUT_LON, tutS.alt, -12 + 47 * ev, 180 * ev);
  }
  // ---- night-sky trips: a famous dark-sky site and the night (next 12 months, sun below -15 degrees) when a constellation stands highest; the camera faces it
  const SKY_SITES = [['Abisko, Sweden', 68.35, 18.82, 400], ['La Palma, Canary Islands', 28.76, -17.89, 2400], ['Mauna Kea, Hawaii', 19.82, -155.47, 4207], ['Atacama Desert, Chile', -24.63, -70.4, 2600], ['Lake Tekapo, New Zealand', -44, 170.48, 710]]; // name, lat, lon, ground (m)
  const skyT = { saved: null, phase: '', ci: -1, site: null, when: '', jd: 0, lmk: -1 };
  function skyBest(ra, dec) { const K = D2R, j0 = Math.floor(Date.now() / 86400000 + 2440587.5) + 0.5; let best = null;
    for (let d = 0; d < 366; d++) for (let h = 0; h < 48; h++) { const jd = j0 + d + h / 48, n = jd - 2451545, gm = 280.46061837 + 360.98564736629 * n;
      const L = (280.46 + 0.9856474 * n) * K, g = (357.528 + 0.9856003 * n) * K, lam = L + (1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * K, eps = 23.439 * K;
      const sra = Math.atan2(Math.cos(eps) * Math.sin(lam), Math.cos(lam)) / K, sde = Math.asin(Math.sin(eps) * Math.sin(lam));
      for (let s = 0; s < SKY_SITES.length; s++) { const la = SKY_SITES[s][1] * K, lst = gm + SKY_SITES[s][2];
        const sun = Math.asin(Math.sin(la) * Math.sin(sde) + Math.cos(la) * Math.cos(sde) * Math.cos((lst - sra) * K)); if (sun > -15 * K) continue;
        const a = Math.asin(Math.sin(la) * Math.sin(dec * K) + Math.cos(la) * Math.cos(dec * K) * Math.cos((lst - ra) * K)), sc = Math.min(a, 62 * K) - d * 2e-5; // high enough is enough: then the soonest night
        if (!best || sc > best.sc) best = { sc, jd, s, alt: a / K }; } }
    return best; }
  const SKY_LM = ['Abisko', 'La Palma Observatory', 'Mauna Kea', 'Atacama Desert', 'Lake Tekapo']; // the landmark the autopilot flies to, per site
  function skyTrip(ci) { const C = CONSTELLATIONS[ci]; if (!C) return; const b = skyBest(C.ra, C.dec); if (!b) return; audioInit();
    if (!skyT.saved) skyT.saved = { rate: TS, con: conMode, photo }; setRate(1); if (conMode === 2) conMode = 0;
    skyT.ci = ci; skyT.site = SKY_SITES[b.s]; skyT.jd = b.jd; skyT.phase = 'fly'; photo = false; tr.k = -1;
    jd0 = b.jd - 3 / 24 - simT * TS; // arrive in the evening; the last hours run fast once there
    const lt = new Date((b.jd - 2440587.5) * 86400000 + skyT.site[2] / 15 * 3600000); skyT.when = lt.toISOString().slice(0, 10) + ' ' + lt.toISOString().slice(11, 16) + ' local';
    skyT.lmk = sys.lm.findIndex((m) => m.name === SKY_LM[b.s]); if (skyT.lmk >= 0) goPlace(skyT.lmk); else { skyT.phase = 'dusk0'; } }
  function evSite(e) { const eb = sys.idx.earth, o = eb * 3, R = sys.list[eb].R, la = e[4] * D2R, lo = e[5] * D2R; // site position (world) for an event
    qrot(t3, 0, bq, eb * 4, Math.cos(la) * Math.cos(lo), Math.sin(la), -Math.cos(la) * Math.sin(lo)); return [pos[o] + t3[0] * R, pos[o + 1] + t3[1] * R, pos[o + 2] + t3[2] * R]; }
  function evMoon(o, b, jd) { // our Sun looks ~7x wider than the real one, so the track is sped up to match: contacts and totality keep their real length
    const ea = sys.idx.earth, eo = ea * 3, sun = sys.list[0], dtH = (jd - evJ) * 24, wgt = Math.min(1, Math.max(0, (4 - Math.abs(dtH)) / 1.5)); let x, y, z;
    if (evO[2] === 'sun') { const S = evSite(evO), dS = Math.hypot(S[0], S[1], S[2]), as = Math.asin(sun.R / dS), w = 0.45 * D2R * as / (0.267 * D2R), k = 1 + (evO[7] * 0.45 / 3600 * D2R) / (2 * 0.267 * D2R);
      qaxis(tq, 0, 0, 1, 0, w * dtH); qrot(ev3, 0, tq, 0, -S[0] / dS, -S[1] / dS, -S[2] / dS); const D = b.R / Math.tan(as * k);
      x = S[0] + ev3[0] * D; y = S[1] + ev3[1] * D; z = S[2] + ev3[2] * D; }
    else { const l = Math.hypot(pos[eo], pos[eo + 1], pos[eo + 2]), w = 0.508 * D2R * 3.1; qaxis(tq, 0, 0, 1, 0, w * dtH); qrot(ev3, 0, tq, 0, pos[eo] / l, pos[eo + 1] / l, pos[eo + 2] / l);
      x = pos[eo] + ev3[0] * b.a; y = pos[eo + 1] + ev3[1] * b.a; z = pos[eo + 2] + ev3[2] * b.a; }
    pos[o] += (x - pos[o]) * wgt; pos[o + 1] += (y - pos[o + 1]) * wgt; pos[o + 2] += (z - pos[o + 2]) * wgt; }
  function skyEvent(i) { const e = SKY_EVENTS[i]; if (!e || sys.def.id !== 'sol') return; audioInit(); skyEnd(); tr.k = -1; cruise = false; charge = -1; ap.on = false; ap.pend = false;
    setRate(1);
    const jdE = Date.parse(e[3]) / 86400000 + 2440587.5, bi = e[2] === 'sun' ? sys.idx.sun : e[2] === 'moon' ? sys.idx.luna : sys.idx[e[2]];
    evO = e[2] === 'sun' || e[2] === 'moon' ? e : null; evJ = jdE; jd0 = jdE - (e[2] === 'sun' ? (e[7] / 2 + 70) / 86400 : 0) - simT * TS; updateOrbits(simT); // solar: arrive a minute before totality
    const S = evSite(e), vx = pos[bi * 3] - S[0], vy = pos[bi * 3 + 1] - S[1], vz = pos[bi * 3 + 2] - S[2], vl = Math.hypot(vx, vy, vz), hp = skyHP(vx / vl, vy / vl, vz / vl, e[4] * D2R, e[5] * D2R);
    placeAt('earth', e[4], e[5], e[6] * 0.4 + 120, Math.max(hp[1], 4), hp[0]); target = bi;
    banner(e[0].toUpperCase() + ' - ' + e[1].split(' - ')[0].toUpperCase() + ', ' + e[3].slice(11, 16) + ' UTC', false); }
  const skyHP = (dx, dy, dz, la, lo) => { // world direction -> [heading, pitch] (degrees) at lat/lon on Earth
    const q = sys.idx.earth * 4; tq[0] = -bq[q]; tq[1] = -bq[q + 1]; tq[2] = -bq[q + 2]; tq[3] = bq[q + 3]; qrot(t3, 0, tq, 0, dx, dy, dz);
    const de = -t3[0] * Math.sin(lo) - t3[2] * Math.cos(lo), dn = -t3[0] * Math.sin(la) * Math.cos(lo) + t3[1] * Math.cos(la) + t3[2] * Math.sin(la) * Math.sin(lo), du = t3[0] * Math.cos(la) * Math.cos(lo) + t3[1] * Math.sin(la) - t3[2] * Math.cos(la) * Math.sin(lo);
    return [Math.atan2(de, dn) / D2R, Math.asin(Math.max(-1, Math.min(1, du))) / D2R]; };
  function skyPlace() { // per frame: wait for the autopilot to arrive, then run the clock to the best moment while the view eases up to the constellation
    if (!skyT.saved) return; const eb = sys.idx.earth;
    if (skyT.phase === 'fly' && ((ap.k === skyT.lmk && !ap.on && !ap.pend && ap.t >= 1 && ship.ref === eb) || skyT.lmk < 0)) skyT.phase = 'dusk0';
    if (skyT.phase === 'dusk0') { const o = eb * 3, q = eb * 4, d = dist(eb); tq[0] = -bq[q]; tq[1] = -bq[q + 1]; tq[2] = -bq[q + 2]; tq[3] = bq[q + 3];
      qrot(t3, 0, tq, 0, (abs[0] - pos[o]) / d, (abs[1] - pos[o + 1]) / d, (abs[2] - pos[o + 2]) / d); skyT.la = Math.asin(Math.max(-1, Math.min(1, t3[1]))); skyT.lo = Math.atan2(-t3[2], t3[0]);
      skyT.alt = Math.max(d - sys.list[eb].R, skyT.site[3] * 3.1e-7 * sys.list[eb].R + 150); qrot(t3, 0, ship.q, 0, 0, 0, -1); skyT.hp0 = skyHP(t3[0], t3[1], t3[2], skyT.la, skyT.lo);
      skyT.w0 = performance.now(); skyT.j0 = jdNow(); skyT.phase = 'dusk'; banner('NIGHT FALLS - ' + CONSTELLATIONS[skyT.ci].name.toUpperCase(), false); }
    if (skyT.phase !== 'dusk') return; const C = CONSTELLATIONS[skyT.ci], s = (performance.now() - skyT.w0) / 1000, k = Math.min(1, s / 10), e = k * k * (3 - 2 * k), v = Math.min(1, s / 7), ev = v * v * (3 - 2 * v);
    const hp = skyHP(C.lab[0], C.lab[1], C.lab[2], skyT.la, skyT.lo), dh = ((hp[0] - skyT.hp0[0] + 540) % 360) - 180, pt = Math.max(8, Math.min(70, hp[1]));
    placeAt('earth', skyT.la / D2R, skyT.lo / D2R, skyT.alt, skyT.hp0[1] + (pt - skyT.hp0[1]) * ev, skyT.hp0[0] + dh * ev);
    if (k >= 1) { skyT.phase = 'view'; photo = true; passStamp('con', C.id, C.name); } }
  function skyTime() { if (skyT.phase !== 'dusk') return; const s = (performance.now() - skyT.w0) / 1000, k = Math.min(1, s / 10), e = k * k * (3 - 2 * k); jd0 = skyT.j0 + (skyT.jd - skyT.j0) * e - simT * TS; }
  function skyEnd() { if (!skyT.saved) return; conMode = skyT.saved.con; photo = skyT.saved.photo; skyT.phase = ''; setRate(skyT.saved.rate * 86400); jd0 = Date.now() / 86400000 + 2440587.5 - simT * TS; skyT.saved = null; }
  // ---- explorer passport: stamps (places, constellations, bodies, tours), ranks and badges; saved in the browser
  const PASSKEY = 'spacetrotter.passport', NORDIC_SET = ['Stockholm', 'Oslo', 'Copenhagen', 'Helsinki', 'Reykjavik', 'Geirangerfjord', 'Lofoten Islands', 'Kebnekaise', 'Galdhopiggen', 'Thingvellir', 'Abisko'];
  const ZODIAC = ['Ari', 'Tau', 'Gem', 'Cnc', 'Leo', 'Vir', 'Lib', 'Sco', 'Sgr', 'Cap', 'Aqr', 'Psc'];
  const RANKS = [[0, 'Cadet'], [0.04, 'Pilot'], [0.12, 'Navigator'], [0.25, 'Explorer'], [0.45, 'Voyager'], [0.75, 'Legend']];
  let pass = { lm: {}, con: {}, tours: {}, badges: {}, stars: {}, kinds: {}, totals: {} }; try { const j = JSON.parse(localStorage.getItem(PASSKEY) || 'null'); if (j) pass = Object.assign(pass, j); } catch (e) { /* ignore */ }
  const passSave = () => { try { localStorage.setItem(PASSKEY, JSON.stringify(pass)); } catch (e) { /* ignore */ } };
  const solDisc = () => { if (sys.def.id === 'sol') return sys.list.filter((b, i) => disc[i]).map((b) => b.id); try { return (localStorage.getItem(LOGKEY + 'sol') || '').split(',').filter(Boolean); } catch (e) { return []; } };
  const cnt = (f) => Object.keys(pass.lm).filter((n) => f(pass.kinds[n] || '')).length; // kinds: 'kind|body'
  const BADGES = [
    ['touchdown', 'First Touchdown', 'Land on any world', () => !!pass.landed],
    ['moonwalker', 'Moonwalker', 'Visit all six Apollo landing sites', () => Object.keys(pass.lm).filter((n) => n.startsWith('Apollo')).length >= 6],
    ['rover', 'Red Rover', 'Visit three landing sites on Mars', () => cnt((k) => k === 'l|mars') >= 3],
    ['wonders', 'Wonder Seeker', 'Visit eight world wonders', () => cnt((k) => k.startsWith('h|')) >= 8],
    ['nature', 'Nature Lover', 'Visit six natural wonders', () => cnt((k) => k.startsWith('n|')) >= 6],
    ['globetrotter', 'Globetrotter', 'Visit twenty cities', () => cnt((k) => k === 'c|earth') >= 20],
    ['summits', 'Summit Hunter', 'Visit eight mountains', () => cnt((k) => k === 'm|earth') >= 8],
    ['nordic', 'Nordic Explorer', 'Visit eight Nordic places', () => NORDIC_SET.filter((n) => pass.lm[n]).length >= 8],
    ['realcity', 'Real City', 'Fly over Helsinki in 3D', () => !!pass.realcity],
    ['stargazer', 'Stargazer', 'Spot ten constellations at night', () => Object.keys(pass.con).length >= 10],
    ['zodiac', 'Zodiac', 'Spot all twelve signs of the zodiac', () => ZODIAC.every((z) => pass.con[z])],
    ['guide', 'Tour Guide', 'Finish three guided tours', () => Object.keys(pass.tours).length >= 3],
    ['giants', 'Gas Giants', 'Log Jupiter, Saturn, Uranus and Neptune', () => { const d = solDisc(); return ['jupiter', 'saturn', 'uranus', 'neptune'].every((x) => d.includes(x)); }],
    ['interstellar', 'Interstellar', 'Warp to another star', () => Object.keys(pass.stars).some((s) => s !== 'sol' && s !== 'm31')],
    ['andromeda', 'Intergalactic', 'Reach the Andromeda Galaxy', () => !!pass.stars.m31],
  ];
  function passBadges() { const got = []; for (const [id, name, , ok] of BADGES) if (!pass.badges[id] && ok()) { pass.badges[id] = Date.now(); got.push(name); } // every badge you qualify for, at once
    if (got.length) { passSave(); banner((got.length > 1 ? 'BADGES EARNED - ' : 'BADGE EARNED - ') + got.join(', ').toUpperCase(), false); chime(true); passNew = { t: 'badge', name: got.join(', ') }; } }
  let passNew = null, passTk = 0, passBc = 0, passNear = -1, passDwell = 0, passLast = 0; const STAMP_K = 'cmxldnh'; // seas, oceans and regions give no stamp
  function passStamp(kind, key, label) { const m = pass[kind]; if (m[key]) return false; m[key] = Date.now(); passSave(); banner('PASSPORT STAMP - ' + (label || key).toUpperCase(), false); chime(false); passNew = { t: kind, name: label || key }; passBadges(); return true; }
  function passTick() { // ~3 times a second: nearby landmarks, landings, stars visited
    if (bench.on || !sys) return; const tn = performance.now(); if (tn - passTk < 300) return; passTk = tn;
    if (sys.def.id === 'sol') { for (const m of sys.lm) if (STAMP_K.includes(m.kind)) pass.kinds[m.name] = m.kind + '|' + sys.list[m.bi].id; else delete pass.kinds[m.name]; pass.totals = { lm: sys.lm.filter((m) => STAMP_K.includes(m.kind)).length, bodies: sys.n, con: CONSTELLATIONS.length, tours: TOURS.length }; }
    if (STARS[here] && !pass.stars[STARS[here].id]) { pass.stars[STARS[here].id] = Date.now(); passSave(); passBadges(); }
    if (landed && !pass.landed) { pass.landed = 1; passSave(); passBadges(); }
    if (++passBc % 10 === 0) passBadges(); // every few seconds: badges that come from the log (gas giants) or anything else
    if (!prValid || cruise || wp.on) return; const b = sys.list[prBody], o = prBody * 3, q = prBody * 4, d = dist(prBody), alt = altT;
    tq[0] = -bq[q]; tq[1] = -bq[q + 1]; tq[2] = -bq[q + 2]; tq[3] = bq[q + 3]; qrot(t3, 0, tq, 0, (cam[0] - pos[o]) / d, (cam[1] - pos[o + 1]) / d, (cam[2] - pos[o + 2]) / d);
    let near = -1; for (let k = 0; k < sys.lm.length; k++) { const m = sys.lm[k]; if (m.bi !== prBody || pass.lm[m.name] || !STAMP_K.includes(m.kind)) continue; // close, low, and a few seconds there
      const gd = Math.acos(Math.max(-1, Math.min(1, t3[0] * m.dir[0] + t3[1] * m.dir[1] + t3[2] * m.dir[2]))) * b.R; const v = m.view || VIEW[m.kind] || [0, 0]; if (gd < Math.max(0.0011 * b.R, v[0] * 1.4) && alt < Math.max(0.004 * b.R, v[1] * 1.6 + m.elev * m.ek * b.R)) { near = k; break; } }
    if (near !== passNear) { passNear = near; passDwell = 0; } else if (near >= 0) { passDwell += Math.min(0.5, (tn - passLast) / 1000); if (passDwell > 3) { const m = sys.lm[near]; passStamp('lm', m.name); passNear = -1; if (m.name === 'Helsinki' && city.on && city.vis) { pass.realcity = 1; passSave(); passBadges(); } } }
    passLast = tn;
    if (!pass.realcity && city.on && city.vis && alt < 0.002 * b.R) { pass.realcity = 1; passSave(); passBadges(); }
  }
  function passport() { const d = solDisc(), T = pass.totals.lm ? pass.totals : { lm: sys.lm.length, bodies: sys.n, con: CONSTELLATIONS.length, tours: TOURS.length };
    const lmGot = Object.keys(pass.lm).filter((n) => pass.kinds[n]).length; const got = lmGot + Object.keys(pass.con).length + d.length + Object.keys(pass.tours).length, tot = T.lm + T.con + T.bodies + T.tours, f = tot ? got / tot : 0;
    let r = 0; for (let i = 0; i < RANKS.length; i++) if (f >= RANKS[i][0]) r = i;
    const byBody = {}; for (const n in pass.kinds) { const [k, bid] = pass.kinds[n].split('|'); const e = byBody[bid] || (byBody[bid] = { got: 0, tot: 0 }); e.tot++; if (pass.lm[n]) e.got++; }
    return { got, tot, frac: f, rank: RANKS[r][1], next: RANKS[r + 1] ? { name: RANKS[r + 1][1], need: Math.ceil(RANKS[r + 1][0] * tot) - got } : null, places: { got: lmGot, tot: T.lm }, byBody,
      con: { got: Object.keys(pass.con).length, tot: T.con }, bodies: { got: d.length, tot: T.bodies }, tours: { got: Object.keys(pass.tours).length, tot: T.tours },
      badges: BADGES.map(([id, name, desc]) => ({ id, name, desc, got: !!pass.badges[id] })), recent: Object.entries(pass.lm).filter(([n]) => pass.kinds[n]).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([n]) => n) }; }
  const api = {
    switchStarSystem, startBenchmark: startBench,
    get benchmark() { return bench.res; }, get busy() { return big.busy || big.st.includes(1); }, get frame() { return frame; }, get stats() { return { benchT: bench.on ? bench.t : -1, instances: nOpaque, tails: nTail, hud: hn, cam: Array.from(cam), att: (() => { const o = ship.ref * 3, d = dist(ship.ref) || 1, nx = (abs[0] - pos[o]) / d, ny = (abs[1] - pos[o + 1]) / d, nz = (abs[2] - pos[o + 2]) / d; qrot(t3, 0, ship.q, 0, 1, 0, 0); const r = Math.asin(Math.max(-1, Math.min(1, t3[0] * nx + t3[1] * ny + t3[2] * nz))) / D2R; qrot(t3, 0, ship.q, 0, 0, 0, -1); const pt = Math.round(Math.asin(Math.max(-1, Math.min(1, t3[0] * nx + t3[1] * ny + t3[2] * nz))) / D2R); qrot(t3, 0, ship.q, 0, 0, 1, 0); return [Math.round(r), pt, +(t3[0] * nx + t3[1] * ny + t3[2] * nz).toFixed(2)]; })(), hdg: (() => { qrot(t3, 0, ship.q, 0, 0, 0, -1); return Math.round(Math.atan2(t3[2], t3[0]) / D2R); })(), ref: sys.list[ship.ref].id, cruiseV, tv: Math.hypot(tv[0], tv[1], tv[2]), al: (fw[0] * (pos[target * 3] - abs[0]) + fw[1] * (pos[target * 3 + 1] - abs[1]) + fw[2] * (pos[target * 3 + 2] - abs[2])) / dist(target), altT, clr, landed, heat, prValid, vel: Array.from(ship.vel) }; },
    capture: () => new Promise((res) => { capReq = { res }; }),
    get shadow() { return { on: shadowsOn, p: Array.from(shF.slice(16)) }; }, timeNow: () => { const eb = sys.idx.earth; let lat = null, lon = null; if (eb !== undefined) { const o = eb * 3, q = eb * 4, dc = dist(eb); tq[0] = -bq[q]; tq[1] = -bq[q + 1]; tq[2] = -bq[q + 2]; tq[3] = bq[q + 3];
      qrot(t3, 0, tq, 0, (cam[0] - pos[o]) / dc, (cam[1] - pos[o + 1]) / dc, (cam[2] - pos[o + 2]) / dc); lat = Math.asin(Math.max(-1, Math.min(1, t3[1]))) / D2R; lon = Math.atan2(-t3[2], t3[0]) / D2R; }
      return { ms: (jdNow() - 2440587.5) * 86400000, real: TS === TSR, rate: Math.round(TS * 86400), live: TS === TSR && Math.abs(jdNow() - Date.now() / 86400000 - 2440587.5) < 60 / 86400, lat, lon }; },
    setWhen: (ms) => { jd0 = ms / 86400000 + 2440587.5 - simT * TS; }, // a chosen moment; time keeps flowing at the chosen speed
    setRate: (r) => setRate(r), now: () => { setRate(1); jd0 = Date.now() / 86400000 + 2440587.5 - simT * TS; skyEnd(); evO = null; },
    g3dToggle: () => { g3d.on = !g3d.on; try { localStorage.setItem('spacetrotter.g3d', g3d.on ? '1' : '0'); } catch (e) { /* private mode */ } }, shadowToggle: () => { shadowsOn = !shadowsOn; try { localStorage.setItem('spacetrotter.shadows', shadowsOn ? '1' : '0'); } catch (e) { /* private mode */ } }, get city() { return { on: city.on, root: !!city.root, tiles: city.nT, verts: city.nV, drawn: city.n, fly: city.fly, err: city.err }; }, get g3d() { return { on: g3d.on, root: !!g3d.root, tiles: g3d.nT, verts: g3d.nV, tex: g3d.texB, vis: g3d.vis, fly: g3d.fly + g3d.dec, err: g3d.err, credit: g3d.credit, hilly: !!g3d.hilly, rise: Math.round(g3d.rise || 0), gap: g3d.gap, drawn: city.draws.slice(0, city.n).filter((d) => d.ph).map((d) => [+d.mpp.toFixed(2), +(d.fa ?? 1).toFixed(2)]) }; }, get banner() { return bannerT > 0 ? bannerS : ''; }, get osm() { return { on: osm.on, root: !!osm.root, tiles: osm.nT, verts: osm.nV, vis: osm.vis, fly: osm.fly, err: osm.err, st: osm.st }; }, cityOn: (v) => { city.on = !!v; }, cityToggle: () => { city.on = !city.on; try { localStorage.setItem('spacetrotter.buildings', city.on ? '1' : '0'); } catch (e) { /* ignore */ } },
    get tileCache() { const o = {}; tmap.forEach((v, k) => { const kd = k >>> 30, z = (k >>> 26) & 15; o[kd + "/" + z] = (o[kd + "/" + z] || 0) + (v >= 0 ? 1 : 0); }); return o; }, // PNG data URL of the next frame
    setTarget: (id) => { if (sys.idx[id] !== undefined) setTgt(sys.idx[id]); },
    act: (code) => { audioInit(); act(code); }, hold: (code, on, t) => { audioInit(); keys[code] = on ? 1 : 0; tc.lt = t || 0; tc.lv = 0; }, slide: (dx, dy, t) => { const k = W / (canvas.clientWidth || W); lookBy(dx * k, dy * k, t); },
    get mine() { return mine; }, setMine: (o) => { Object.assign(mine, o); try { localStorage.setItem('spacetrotter.controls', JSON.stringify(mine)); } catch (e) { /* private mode */ } },
    realTo: (id) => realTo(sys.idx[id]), get realK() { return realK(); },
    get ui() { const t = sys.list[target]; return { target: t.id, name: t.name, type: t.type, dist: realTo(target), cruise, charging: charge >= 0, canCruise: dist(target) > t.arrive * 1.2 && !bench.on,
      tut: { look: tutLook, move: tutMove }, keysH: showHelp && !tc.on ? keysH : 0,
      tour: tr.k >= 0 && sys.def.id === 'sol' ? { name: TOURS[tr.k].name, i: tr.i, n: TOURS[tr.k].stops.length, title: TOURS[tr.k].stops[tr.i].p || sys.list[sys.idx[TOURS[tr.k].stops[tr.i].b]].name, text: TOURS[tr.k].stops[tr.i].t, arrived: tourArrived() } : null, inSol: sys.def.id === 'sol',
      date: new Date((jdNow() - 2440587.5) * 86400000).toISOString().slice(0, 16).replace('T', ' ') + ' UTC', narrow: canvas.clientWidth < 560, realTime: TS === TSR, rate: Math.round(TS * 86400), live: TS === TSR && Math.abs(jdNow() - Date.now() / 86400000 - 2440587.5) < 60 / 86400, clock: jdNow(), photo, con: conMode, buildings: city.on, shadows: shadowsOn, photo3d: g3d.on, ionDown: !!g3d.down, osm: osm.vis, g3d: g3d.vis ? g3d.credit || 'Google' : '', world3d: osm.on, sky: skyT.saved ? { name: CONSTELLATIONS[skyT.ci].name, site: skyT.site[0], when: skyT.when, phase: skyT.phase } : null, city: city.vis || (gF[67] > 0 && gF[43] > 0 && (dist(sys.idx.earth) - sys.list[sys.idx.earth].R) < sys.list[sys.idx.earth].R * 0.004), galaxy: gx.on ? { focus: gx.focus, sel: gx.sel < 0 ? null : { i: gx.sel, name: GALAXIES[gx.sel].name, fact: GALAXIES[gx.sel].fact, ly: GALAXIES[gx.sel].ly, R: GALAXIES[gx.sel].R, pitch: GALAXIES[gx.sel].pitch, home: gx.sel === 0 ? !STARS[here].gal : STARS[here].id === GALAXIES[gx.sel].id }, far: gx.dist > 600000 } : null, warp: wp.on, wsel: wsel < 0 ? null : { k: wsel, name: STARS[wsel].name, fact: STARS[wsel].fact, ly: starDir(wsel, sd3), known: !!STARS[wsel].planets, cls: STARS[wsel].cls, rad: STARS[wsel].rad, gal: !!STARS[wsel].gal }, auto: ap.on || ap.pend ? sys.lm[ap.k].name : null, third: thirdPerson, sound: au.on, touch: tc.on, help: showHelp, stats: showStats, bench: bench.on, system: sys.def.name, landed,
      map: { on: mp.on, a: mp.a, focus: sys.list[mp.focus].id, focusName: sys.list[mp.focus].name, sel: mp.sel < 0 ? null : (() => { const b = sys.list[mp.sel];
        return { id: b.id, name: b.name, type: b.type, dist: realTo(mp.sel), fact: b.def && b.def.fact, found: !!disc[mp.sel], kids: sys.list.some((x) => x.parent === mp.sel) && mp.sel !== mp.focus }; })() } }; },
    bodyInfo, bodies: () => sys.list.map((b, i) => b.off ? null : ({ id: b.id, name: b.name, type: b.type, parent: b.parent >= 0 ? sys.list[b.parent].id : null, dist: realTo(i), found: !!disc[i], fact: (b.def && b.def.fact) || '',
      color: b.type === 'star' ? b.star.color : (b.def.surface && b.def.surface.c && b.def.surface.c[0]) || null })).filter(Boolean),
    cruiseTo: (id) => { const i = sys.idx[id]; if (i === undefined || bench.on || sys.list[i].off) return false; audioInit(); setTgt(i); // from the map: lock + charge (or retarget an active cruise)
      if (cruise || charge >= 0) return true; if (dist(i) > sys.list[i].arrive * 1.2) { charge = 1.2; cruiseV = 0; return true; } return false; },
    mapOpen: () => { if (mp.on || bench.on) return; mp.on = true; mp.sel = -1; mp.focus = 0; mp.zoom = Math.max(0.6, 0.72 * H / W); mp.b = 1; mp.pitch = 1.05; mp.yaw = Math.atan2(-fw0[0], -fw0[2]); mp.ptrs.clear(); tc.jid = tc.lid = -1; tc.jx = tc.jy = 0; },
    mapClose: () => { mp.on = false; mp.ptrs.clear(); },
    mapFocus: (id) => { const i = sys.idx[id]; if (i === undefined || i === mp.focus) return; mpS.set(cam); mpSQ.set(camQ); mp.b = 0; mp.focus = i; mp.zoom = Math.max(1, 0.72 * H / W); mp.sel = -1; },
    mapSelect: (id) => { mp.sel = id == null ? -1 : sys.idx[id]; },
    screenPos: (id) => { const i = sys.idx[id], o = i * 3; if (!project(pos[o] - cam[0], pos[o + 1] - cam[1], pos[o + 2] - cam[2])) return null; const k = canvas.clientWidth / W; return [scr[0] * k, scr[1] * k]; },
    get audioLevel() { if (!au.an) return -1; au.an.getFloatTimeDomainData(au.ab); let e = 0; for (let i = 0; i < 1024; i++) e += au.ab[i] * au.ab[i]; return Math.sqrt(e / 1024); },
    tours: () => TOURS.map((T, k) => ({ k, name: T.name, desc: T.desc, n: T.stops.length })),
    passport: () => passport(), get passNew() { const p = passNew; passNew = null; return p; },
    tourStart: (k) => { if (sys.def.id !== 'sol' || bench.on || wp.on || !TOURS[k]) return false; skyEnd(); mp.on = false; gx.on = false; tr.k = k; tr.i = 0; tourGo(); return true; },
    tourStep: (d) => { if (tr.k < 0) return; const n = TOURS[tr.k].stops.length, i = tr.i + d; if (i >= n) { passStamp('tours', TOURS[tr.k].name, 'Tour: ' + TOURS[tr.k].name); tr.k = -1; ap.on = ap.pend = false; chime(true); return; } tr.i = Math.max(0, i); tourGo(); },
    tourStop: () => { tr.k = -1; ap.on = ap.pend = false; },
    places: () => sys.lm.map((m, k) => ({ k, name: m.name, kind: LMK[m.kind], kc: m.kind, body: sys.list[m.bi].name, bid: sys.list[m.bi].id, lat: m.lat, lon: m.lon, elev: m.elev })), goPlace,
    constellations: () => CONSTELLATIONS.map((c, i) => ({ i, id: c.id, name: c.name, ra: c.ra, dec: c.dec })), skyTrip: (i) => skyTrip(i), skyEvent: (i) => skyEvent(i), skyEvents: () => SKY_EVENTS.map((e, i) => ({ i, name: e[0], sub: e[1], when: e[3] })), skyEnd: () => skyEnd(),
    stars: () => STARS.map((st, k) => ({ sk: k, name: st.name, ly: st.ly, planets: !!st.planets, gen: String(st.id).startsWith('gx'), kind: st.gal ? 'Galaxy' : 'Star', body: k === here ? 'you are here' : starDir(k, sd3).toFixed(1) + ' ly', here: k === here })),
    warpTo: (k) => warpTo(k),
    galaxyOpen: () => { if (bench.on || wp.on) return; mp.on = false; gx.on = true; gx.t = 0; gx.focus = 0; gx.dist = 150000; gx.sel = -1; mp.ptrs.clear(); tc.jid = tc.lid = -1; tc.jx = tc.jy = 0; },
    galaxyClose: () => { gx.on = false; mp.ptrs.clear(); }, galaxyFocus: (i) => { gx.focus = i; gx.dist = i ? GALAXIES[i].R * 4 : 150000; gx.sel = -1; },
    galaxyZoom: (k) => { gx.dist = Math.max(60, Math.min(9e6, gx.dist * k)); }, galaxyJump: (i) => warpTo(i === 0 ? 0 : STARS.findIndex((x) => x.id === GALAXIES[i].id)), clearWarpSel: () => { wsel = -1; },
    debugSky: () => { const e = sys.idx.earth, m = sys.idx.luna; if (e === undefined) return null; const o = e * 3, ex = pos[o], ey = pos[o + 1], ez = pos[o + 2], q = e * 4;
      tq[0] = -bq[q]; tq[1] = -bq[q + 1]; tq[2] = -bq[q + 2]; tq[3] = bq[q + 3]; const l = Math.hypot(ex, ey, ez); qrot(t3, 0, tq, 0, -ex / l, -ey / l, -ez / l); // sun direction in Earth's body frame
      const mo = m * 3, mx = pos[mo] - ex, my = pos[mo + 1] - ey, mz = pos[mo + 2] - ez, ml = Math.hypot(mx, my, mz), el = Math.acos((-ex * mx - ey * my - ez * mz) / (l * ml)) / D2R;
      return { date: new Date((jdNow() - 2440587.5) * 86400000).toISOString(), earthHelioLon: ((Math.atan2(-ez, ex) / D2R) + 360) % 360, subsolarLat: Math.asin(t3[1]) / D2R, subsolarLon: Math.atan2(-t3[2], t3[0]) / D2R, moonElongation: el,
        marsHelioLon: ((Math.atan2(-pos[sys.idx.mars * 3 + 2], pos[sys.idx.mars * 3]) / D2R) + 360) % 360, jupiterHelioLon: ((Math.atan2(-pos[sys.idx.jupiter * 3 + 2], pos[sys.idx.jupiter * 3]) / D2R) + 360) % 360 }; },
    bodyPos: (id) => { const i = sys.idx[id]; return i === undefined ? null : [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2], sys.list[i].R]; }, // debug / screenshots
    testSound: (deep) => { audioInit(); swoosh(!!deep); }, // debug
    get systemStar() { return sys.list[0].id; },
    unlockMouse: () => { if (document.pointerLockElement === canvas) document.exitPointerLock(); },
    teleport: (id, distRadii = 3, az, el, pitch) => { const i = sys.idx[id]; if (i !== undefined) { target = i; placeNear(i, distRadii, az, el, pitch); cruise = false; } },
    debugView: (id, dx, dy, dz, lx, ly, lz) => { const i = sys.idx[id]; if (i === undefined) return; const R = sys.list[i].R; ship.ref = i; ship.off[0] = dx * R; ship.off[1] = dy * R; ship.off[2] = dz * R; ship.vel.fill(0); ship.w.fill(0); cruise = false; qlook(ship.q, 0, lx === undefined ? -dx : lx, ly === undefined ? -dy : ly, lz === undefined ? -dz : lz, 0, 1, 0); },
    wxDbg: () => ({ wxW, ...wx }),
    wxBoltTest: (hold) => { lw.next = 0.001; lw.hold = hold === undefined ? -1 : hold; }, // tests: strike now (and freeze the flash)
    weather: () => ({ sat: wx.on && wxW > 0.3 ? { ms: (wx.jd - 2440587.5) * 864e5, live: wx.live, exact: wx.exact } : null, earth: !!shipEF(), mode: lw.mode, here: lw.here, k: lw.k, on: lw.on, alt: shipEF() && Math.round(shipEF().alt), real: lw.real ? lw.real.code : null, near: !!(shipEF() && shipEF().alt < 6e4), storms: cyc.act.map((t) => ({ name: t.name, kind: t.kind, lat: t.la, lon: t.lo })) }),
    setWeather: (m, now) => { const se = shipEF(); if (m !== 'real' && se) { if (lw.on > 0.05 && !lw.here) lw.on = 0; lw.dir = se.v; } if (m === 'real') lw.real = lw.mode === 'real' ? lw.real : null; lw.mode = m; if (now && WXP[m]) { lw.on = 1; lw.p = WXP[m].slice(); } },
    view: () => { const i = ship.ref, b = sys.list[i], q = i * 4; tq[0] = -bq[q]; tq[1] = -bq[q + 1]; tq[2] = -bq[q + 2]; tq[3] = bq[q + 3]; // where the ship is: body, lat, lon (deg), height above the sphere (game m), heading, pitch (deg)
      const r = Math.hypot(ship.off[0], ship.off[1], ship.off[2]); qrot(t3, 0, tq, 0, ship.off[0] / r, ship.off[1] / r, ship.off[2] / r); const ux = t3[0], uy = t3[1], uz = t3[2], la = Math.asin(Math.max(-1, Math.min(1, uy))), lo = Math.atan2(-uz, ux);
      qrot(t3, 0, ship.q, 0, 0, 0, -1); qrot(t3, 0, tq, 0, t3[0], t3[1], t3[2]); const fx = t3[0], fy = t3[1], fz = t3[2], E2 = [-Math.sin(lo), 0, -Math.cos(lo)], N2 = [-Math.sin(la) * Math.cos(lo), Math.cos(la), Math.sin(la) * Math.sin(lo)];
      const pitch = Math.asin(Math.max(-1, Math.min(1, fx * ux + fy * uy + fz * uz))), head = Math.atan2(fx * E2[0] + fy * E2[1] + fz * E2[2], fx * N2[0] + fy * N2[1] + fz * N2[2]);
      return { id: b.id, lat: la / D2R, lon: lo / D2R, alt: r - b.R, head: ((head / D2R) + 360) % 360, pitch: pitch / D2R, ms: (jdNow() - 2440587.5) * 86400000, real: TS === TSR }; },
    flyTo: (id, lat, lon, altM = 5000, pitchDeg = -25, headDeg = 0) => placeAt(id, lat, lon, altM, pitchDeg, headDeg), // place the ship above a real location (lat/lon in degrees); heading 0 = north
    tutHelsinki: (ph) => tutHel(ph),
    setTime: (t) => { simT = t; }, setDate: (iso) => { jd0 = Date.parse(iso) / 86400000 + 2440587.5 - simT * TS; }, setExposure: (e) => { exposure = e; }, toggleThirdPerson: () => {},
    destroy() {
      dead = true; if (cloudW) cloudW.terminate(); cancelAnimationFrame(raf);
      window.removeEventListener('keydown', kd); window.removeEventListener('keyup', ku); window.removeEventListener('mousemove', mm); window.removeEventListener('blur', letGo); document.removeEventListener('visibilitychange', vis);
      canvas.removeEventListener('pointerdown', pd); canvas.removeEventListener('pointermove', pmv); canvas.removeEventListener('pointerup', pu); canvas.removeEventListener('pointercancel', pu); canvas.removeEventListener('contextmenu', noCtx); canvas.removeEventListener('wheel', whl);
      if (document.pointerLockElement === canvas) document.exitPointerLock(); document.removeEventListener('pointerlockchange', plc);
      if (au.ctx) au.ctx.close(); if (hcv) hcv.remove();
      device.destroy();
    },
  };
  device.lost.then((i) => { if (!dead) console.error('[SpaceTrotter] device lost:', i.reason, i.message); });
  return api;
}

/* ============================== REACT COMPONENT ============================== */
/* ============================== UI OVERLAY (DOM: target chip + list, menu, touch action buttons) ============================== */
const sep = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
const fmtD = (m) => { const a = Math.abs(m); return a < 9995 ? Math.round(m) + ' m' : a < 99950 ? (m / 1e3).toFixed(1) + ' km' : a < 9.995e8 ? sep(m / 1e3) + ' km' : a < 9.995e9 ? (m / 1e9).toFixed(1) + ' million km' : a < 9.995e11 ? Math.round(m / 1e9) + ' million km' : (m / 1e12).toFixed(2) + ' billion km'; };
const fmtV = (v) => { const a = Math.abs(v), c = a / 299792458; return c >= 0.1 ? (c < 10 ? c.toFixed(1) : sep(c)) + ' x light speed' : a * 3.6 < 9.995e5 ? sep(v * 3.6) + ' km/h' : (a * 3.6e-6).toFixed(1) + ' million km/h'; };
const ICON = { // 24x24 stroke icons
  clock: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M12 7v5l3 2', wx: 'M7 17h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 10.5A3.4 3.4 0 0 0 7 17M9 20l-1 2M13 20l-1 2M17 20l-1 2',
  pass: 'M6 3h10a3 3 0 0 1 3 3v15H9a3 3 0 0 1-3-3zM6 18a3 3 0 0 1 3-3h10M10 7.5h5M10 10.5h5',
  cruise: 'M4 6l7 6-7 6M12 6l7 6-7 6', stop: 'M7 7h10v10H7z', boost: 'M13 3L5 14h6l-1 7 8-11h-6z', up: 'M6 15l6-6 6 6', down: 'M6 9l6 6 6-6',
  rl: 'M4 12a8 8 0 1 0 3-6.2M4 4v4h4', rr: 'M20 12a8 8 0 1 1-3-6.2M20 4v4h-4', menu: 'M4 7h16M4 12h16M4 17h16', close: 'M6 6l12 12M18 6L6 18',
  share: 'M12 15V4M8 7.5L12 3.5l4 4M7 11H5v9h14v-9h-2', city: 'M3 21h18M5 21V10l5-3v14M10 21V4l5 3v14M15 21V11l4 2v8', photo3: 'M3 21h18M5 21V8h6v13M11 21V3h7v18M7.5 11v.1M7.5 14.5v.1M14.5 7v.1M14.5 10.5v.1M14.5 14v.1', sun: 'M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M5 5l1.7 1.7M17.3 17.3L19 19M5 19l1.7-1.7M17.3 6.7L19 5', con: 'M4 8l6-3 4 6 6-1M14 11l-3 8-6 1M4 8v.1M10 5v.1M20 10v.1M11 19v.1', info: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M12 11v5.5M12 7.6v.2', look: 'M3 12c2.5-4 5.5-6 9-6s6.5 2 9 6c-2.5 4-5.5 6-9 6s-6.5-2-9-6M12 9.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5', flip: 'M8 20V4M4.5 7.5L8 4l3.5 3.5M16 4v16M12.5 16.5L16 20l3.5-3.5', stick: 'M12 14V7M12 3a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5M5 20h14v-3a3 3 0 0 0-3-3H8a3 3 0 0 0-3 3z', again: 'M4 12a8 8 0 1 0 2.6-5.9M4 4v4.5h4.5',
  snd: 'M4 9h4l5-4v14l-5-4H4zM16 9a4 4 0 0 1 0 6', mute: 'M4 9h4l5-4v14l-5-4H4zM16 9l5 6M21 9l-5 6', cam: 'M4 8h4l2-3h4l2 3h4v11H4zM12 11a3 3 0 1 0 0 .1',
  full: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5', help: 'M9 9a3 3 0 1 1 4 2.8c-1 .4-1 1.2-1 2.2M12 17v.5', stats: 'M5 19V11M10 19V5M15 19v-6M20 19V9',
  sys: 'M12 12m-3 0a3 3 0 1 0 6 0a3 3 0 1 0-6 0M3 12c0-3 4-5 9-5s9 2 9 5-4 5-9 5-9-2-9-5', bench: 'M12 13l4-4M4 18a8 8 0 1 1 16 0', tour: 'M5 21V4M5 4h11l-2 4 2 4H5', save: 'M12 4v11M7 11l5 5 5-5M5 20h14', map: 'M9 4L3 6v14l6-2 6 2 6-2V4l-6 2zM9 4v14M15 6v14', find: 'M10.5 10.5m-6.5 0a6.5 6.5 0 1 0 13 0a6.5 6.5 0 1 0-13 0M15.5 15.5L21 21', back: 'M15 5l-7 7 7 7', tgt: 'M12 3v4M12 17v4M3 12h4M17 12h4M12 12m-5 0a5 5 0 1 0 10 0a5 5 0 1 0-10 0' };
const Ico = ({ n, s = 24 }) => <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ flex: "none" }}><path d={ICON[n]} /></svg>;
const C = { fg: '#bfe8ff', dim: '#7fa8c4', acc: '#7dffc8', warn: '#ffc35a', bg: 'rgba(4,10,18,.62)', line: 'rgba(120,200,255,.45)' };
const lowScr = () => typeof window !== 'undefined' && window.innerHeight < 440, ptop = () => (lowScr() ? 8 : 82), chipTop = (ui) => (lowScr() ? 8 : ui.narrow ? 134 : 66), pmax = (t) => 'calc(100% - ' + (t + 12) + 'px)';
const panel = { boxSizing: 'border-box', background: 'rgba(4,10,18,.86)', borderWidth: 1, borderStyle: 'solid', borderColor: C.line, borderRadius: 14, backdropFilter: 'blur(6px)', WebkitBackdropFilter: 'blur(6px)', color: C.fg };
// ---- FIND: browse by category (empty box) or search everything (typing)
const NORDIC = ['Stockholm', 'Gothenburg', 'Malmo', 'Oslo', 'Bergen', 'Copenhagen', 'Aarhus', 'Helsinki', 'Tampere', 'Reykjavik'];
const DARK = ['Abisko', 'La Palma Observatory', 'Mauna Kea', 'Atacama Desert', 'Lake Tekapo'];
const FAMOUS = ['Sirius', 'Canopus', 'Arcturus', 'Rigil Kentaurus', 'Vega', 'Capella', 'Rigel', 'Procyon', 'Betelgeuse', 'Achernar', 'Altair', 'Aldebaran', 'Antares', 'Spica', 'Pollux', 'Fomalhaut', 'Deneb', 'Regulus', 'Polaris', 'Proxima Centauri', 'TRAPPIST-1', "Barnard's Star"];
const SEAS = /Sea|Ocean|Channel|Bay|Gulf/;
const REGIONS = ['Nordics', 'Europe', 'North America', 'South America', 'Africa & Middle East', 'Asia', 'Oceania'];
const region = (p) => (NORDIC.includes(p.name) ? 'Nordics' : p.lon < -30 ? (p.lat >= 12 ? 'North America' : 'South America') : p.lat >= 34 && p.lon < 45 ? 'Europe' : p.lon < 60 ? 'Africa & Middle East' : p.lat < -10 && p.lon > 110 ? 'Oceania' : 'Asia');
const SKY_SEASONS = [['Winter sky', 'Orion, Taurus, Gemini: northern winter evenings', (c) => c.ra >= 52 && c.ra < 128], ['Spring sky', 'Leo, Virgo, the Big Dipper', (c) => c.ra >= 128 && c.ra < 210],
  ['Summer sky', 'the Summer Triangle, Scorpius', (c) => c.ra >= 210 && c.ra < 300], ['Autumn sky', 'Pegasus, Andromeda, Cassiopeia', (c) => c.ra >= 300 || c.ra < 52], ['Southern sky', 'the Southern Cross and friends', () => true]];
function findTree(eng, ui) {
  const P = eng.places(), B = eng.bodies(), S = eng.stars(), CS = eng.constellations();
  const pl = (p) => ({ name: p.name, sub: p.kind + ' · ' + p.body, go: () => eng.goPlace(p.k), info: { p: p.k } });
  const bo = (b, ind) => ({ name: b.name, sub: TYPE_LBL[b.type] || b.type, ind, go: () => { if (!eng.cruiseTo(b.id)) eng.setTarget(b.id); }, info: b.id });
  const st = (x) => ({ name: x.name, sub: x.kind + ' · ' + x.body, go: () => eng.warpTo(x.sk) });
  const node = (label, sub, x) => { const k = (x || []).filter(Boolean); if (!k.length) return null; return 'label' in k[0] ? { label, sub, children: k } : { label, sub, items: k }; }; // items have a name, sub-categories a label
  const on = (bid, f) => P.filter((p) => p.bid === bid && f(p)).map(pl);
  const planets = []; B.filter((b) => b.type === 'planet').forEach((p) => { planets.push(bo(p, 0)); B.filter((m) => m.parent === p.id && (m.type === 'moon' || m.type === 'station')).forEach((m) => planets.push(bo(m, 1))); });
  const hel = P.find((p) => p.name === 'Helsinki' && p.bid === 'earth'), south = (c) => c.dec < -40;
  return [
    node(ui.inSol ? 'Solar System' : ui.system + ' system', 'the star, planets, moons, comets', [
      node(ui.inSol ? 'The Sun' : 'The star', null, B.filter((b) => b.type === 'star').map((b) => bo(b, 0))), node('Planets, moons & space stations', null, planets),
      node('Comets', null, B.filter((b) => b.type === 'comet').map((b) => bo(b, 0)))]),
    node('Earth', 'cities, wonders, mountains, seas, dark-sky sites', [
      node('Cities', 'by region', REGIONS.map((r) => node(r, null, on('earth', (p) => p.kc === 'c' && region(p) === r)))),
      hel ? node('3D cities', 'real buildings', [{ name: 'Helsinki', sub: 'Real 3D buildings and aerial photo', go: () => { eng.cityOn(true); eng.goPlace(hel.k); } }]) : null,
      node('Mountains', null, on('earth', (p) => p.kc === 'm' && !DARK.includes(p.name))), node('Oceans & seas', null, on('earth', (p) => p.kc === 'o' || (p.kc === 's' && SEAS.test(p.name)))),
      node('Natural wonders', null, on('earth', (p) => p.kc === 'n' || (p.kc === 'x' && !DARK.includes(p.name)))), node('Wonders built by people', null, on('earth', (p) => p.kc === 'h')),
      node('Landscapes', null, on('earth', (p) => p.kc === 's' && !SEAS.test(p.name))), node('Dark-sky sites', 'stargazing spots', on('earth', (p) => DARK.includes(p.name)))]),
    node('The Moon', 'Apollo sites, craters, seas', [node('Apollo landing sites', null, on('luna', (p) => p.kc === 'l')), node('Craters & mountains', null, on('luna', (p) => p.kc === 'x' || p.kc === 'm')), node('Seas (maria)', null, on('luna', (p) => p.kc === 's'))]),
    node('Mercury', 'basins and craters (MESSENGER)', on('mercury', () => true)),
    node('Mars', 'volcanoes, canyons, rovers', [node('Volcanoes & canyons', null, on('mars', (p) => p.kc === 'x' || p.kc === 'm')), node('Regions', null, on('mars', (p) => p.kc === 's')), node('Rover & lander sites', null, on('mars', (p) => p.kc === 'l'))]),
    node('Stars', 'warp to another star', [node('Famous stars', null, FAMOUS.map((n) => S.find((x) => x.name === n && !x.here)).filter(Boolean).map(st)),
      node('Nearest stars', 'within 20 light-years', S.filter((x) => !x.here && x.kind === 'Star' && !x.gen && x.ly < 20).sort((a, b) => a.ly - b.ly).map(st)),
      node('Stars with planets', null, S.filter((x) => !x.here && x.kind === 'Star' && x.planets).sort((a, b) => a.ly - b.ly).map(st))]),
    node('Galaxies', 'the Milky Way and its neighbours', S.filter((x) => x.kind === 'Galaxy' && !x.here).map(st)),
    ui.inSol ? node('Sky events', 'eclipses and a conjunction, at the right place and minute', eng.skyEvents().map((e) => ({ name: e.name, sub: e.sub, go: () => eng.skyEvent(e.i) }))) : null,
    ui.inSol ? node('Night sky', 'a constellation, seen from a dark site at night', SKY_SEASONS.map(([l, s, f]) => node(l, s, CS.filter((c) => (l === 'Southern sky' ? south(c) : !south(c) && f(c))).map((c) => ({ name: c.name, sub: 'Constellation · night-sky trip', go: () => eng.skyTrip(c.i), info: { c: c.i } }))))) : null,
  ].filter(Boolean);
}
const sunEl = (ms, lat, lon) => { const d = ms / 86400000 + 2440587.5 - 2451545, g = (357.529 + 0.98560028 * d) * D2R, L = (280.459 + 0.98564736 * d + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * D2R, e = (23.439 - 3.6e-7 * d) * D2R; // Sun's height (deg)
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)), dec = Math.asin(Math.sin(e) * Math.sin(L)), ha = (((18.697374558 + 24.06570982441908 * d) % 24) * 15 + lon) * D2R - ra;
  return Math.asin(Math.sin(lat * D2R) * Math.sin(dec) + Math.cos(lat * D2R) * Math.cos(dec) * Math.cos(ha)) / D2R; };
function sunMoment(kind, ms, lat, lon) { // on the local (solar) day around ms: sunrise / noon / sunset / midnight at the camera
  const day0 = Math.floor((ms + (lon / 15) * 3600e3) / 864e5) * 864e5 - (lon / 15) * 3600e3, st = 5 * 60e3; let best = day0 + 12 * 3600e3, bv = kind === 'night' ? 1e9 : -1e9, prev = sunEl(day0, lat, lon);
  for (let t = day0 + st; t <= day0 + 864e5; t += st) { const v = sunEl(t, lat, lon);
    if (kind === 'day' && v > bv) { bv = v; best = t; } if (kind === 'night' && v < bv) { bv = v; best = t + (t < day0 + 12 * 3600e3 ? 0 : 0); }
    if (kind === 'rise' && prev < 3 && v >= 3 && bv === -1e9) { bv = 1; best = t; } if (kind === 'set' && prev > 3 && v <= 3) { bv = 1; best = t; } prev = v; }
  if ((kind === 'rise' || kind === 'set') && bv === -1e9) return sunMoment(kind === 'rise' ? 'night' : 'day', ms, lat, lon); // polar day or night: nearest sensible moment
  return best; }
const SPEEDS = [[0, '❚❚'], [1, '1×'], [60, '1 min/s'], [3600, '1 h/s'], [86400, '1 day/s']];
const clockOf = (T) => { const lat = T.lat ?? 60.17, lon = T.lon ?? 24.94, tz = Math.round(lon / 15); return { lat, lon, tz, loc: new Date(T.ms + tz * 3600e3), tzs: 'UTC' + (tz >= 0 ? '+' : '−') + Math.abs(tz) }; };
function TimeChip({ eng, open, onTap, ui }) { // always-visible clock: local time where you are + the time speed; tap for the time panel
  const T = eng.timeNow(), c = clockOf(T), hm = c.loc.toISOString().slice(11, 16), today = new Date(Date.now() + c.tz * 3600e3).toISOString().slice(0, 10), day = c.loc.toISOString().slice(0, 10);
  const sp = T.rate === 1 ? (T.live ? 'LIVE' : '1×') : T.rate === 0 ? '❚❚' : (SPEEDS.find((x) => x[0] === T.rate) || [0, T.rate + '×'])[1];
  return <div data-tut="clock" onClick={(e) => { e.stopPropagation(); onTap(); }} title="Date, time and time speed (Y: speed, K: pause)" style={{ ...panel, pointerEvents: 'auto', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 8, padding: '6px 10px', minHeight: 32, userSelect: 'none', borderColor: open ? C.acc : undefined }}>
    <Ico n="clock" s={16} /><span style={{ display: 'flex', flexDirection: 'column', lineHeight: 1.1 }}><span style={{ fontSize: 15, color: C.fg, letterSpacing: 1 }}>{hm}</span>{day !== today && <span style={{ fontSize: 11, color: C.dim }}>{day}</span>}</span>
    <span style={{ fontSize: 11, padding: '2px 6px', borderRadius: 8, letterSpacing: 1, color: T.live ? '#04140c' : T.rate === 1 ? C.fg : C.warn, background: T.live ? C.acc : 'transparent', border: '1px solid ' + (T.live ? C.acc : T.rate === 1 ? C.line : C.warn) }}>{T.live && <span style={{ display: 'inline-block', width: 5, height: 5, borderRadius: 3, background: '#04140c', marginRight: 4, verticalAlign: 1 }} />}{sp}</span></div>;
}
const WXN = (c) => c == null ? '' : c === 0 ? 'clear sky' : c <= 2 ? 'partly cloudy' : c === 3 ? 'overcast' : c <= 48 ? 'fog' : c <= 57 ? 'drizzle' : c <= 67 ? 'rain' : c <= 77 ? 'snow' : c <= 82 ? 'rain showers' : c <= 86 ? 'snow showers' : 'thunderstorm';
const WXMODES = [['real', 'REAL'], ['clear', 'CLEAR'], ['cloudy', 'CLOUDY'], ['rain', 'RAIN'], ['storm', 'STORM'], ['snow', 'SNOW']];
function WxChip({ eng, open, onTap }) { // weather button beside the clock (only over Earth)
  const W = eng.weather(); if (!W.earth) return null; const l = W.mode === 'real' ? (W.real != null && W.near ? WXN(W.real).toUpperCase() : 'WEATHER') : W.mode.toUpperCase();
  return <div data-tut="weather" onClick={(e) => { e.stopPropagation(); onTap(); }} title="Weather where you are" style={{ ...panel, pointerEvents: 'auto', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 7, padding: '6px 10px', minHeight: 32, userSelect: 'none', borderColor: open ? C.acc : undefined, color: W.mode === 'real' ? C.fg : C.acc }}>
    <Ico n="wx" s={17} /><span style={{ fontSize: 11, letterSpacing: 1, maxWidth: 110, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{l}</span></div>;
}
function WxPanel({ eng, onClose, ui }) {
  const [, setM] = useState(''); const W = eng.weather(), T = eng.timeNow(), tp = (fn) => ({ onClick: (e) => { e.stopPropagation(); fn(); } });
  const btn = (m, l, sub) => { const on = W.mode === m; return <div key={m} {...tp(() => { eng.setWeather(m); setM(m); })} style={{ flex: '1 1 30%', padding: '10px 4px', textAlign: 'center', border: '1px solid ' + (on ? C.acc : C.line), borderRadius: 10, cursor: 'pointer', color: on ? C.acc : C.fg, background: on ? 'rgba(80,255,190,.08)' : 'transparent' }}><div style={{ fontSize: 12, letterSpacing: 1 }}>{l}</div><div style={{ fontSize: 11, color: C.dim, marginTop: 2 }}>{sub}</div></div>; };
  const msg = W.mode === 'real' ? (!W.near ? 'Fly down close to the ground to see the real weather there right now.' : W.real != null && T.live ? 'Real weather here right now: ' + WXN(W.real) + ' (Open-Meteo).' : T.live ? 'Checking the real weather here…' : 'Real local weather is shown only at the live time (Clock: Back to now).')
    : W.here ? 'Your weather covers the sky around this spot. Fly away and it stays here; pick again to move it.' : 'Your weather stays where you picked it. Pick again to bring it here.';
  return (<div style={{ ...panel, pointerEvents: 'auto', position: 'absolute', zIndex: 6, top: chipTop(ui), left: 12, width: 'min(360px, calc(100% - 24px))', maxHeight: pmax(chipTop(ui)), overflowY: 'auto' }}>
    <div style={{ display: 'flex', alignItems: 'center', padding: '12px 14px 8px' }}><span style={{ flex: 1, fontSize: 16, color: C.acc, letterSpacing: 2 }}>WEATHER HERE</span><span {...tp(onClose)} className="hit" style={{ cursor: 'pointer', padding: 4 }}><Ico n="close" s={18} /></span></div>
    <div style={{ padding: '0 14px 14px', display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>{btn('real', 'REAL', 'live data')}{btn('clear', 'CLEAR', 'no clouds')}{btn('cloudy', 'CLOUDY', 'broken cloud')}{btn('rain', 'RAIN', 'grey and wet')}{btn('storm', 'STORM', 'thunder, lightning')}{btn('snow', 'SNOW', 'falling snow')}</div>
      <div style={{ fontSize: 11, color: C.dim, lineHeight: 1.45 }}>{msg}</div>
      {W.storms && W.storms.length > 0 && <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}><div style={{ fontSize: 11, color: C.dim, letterSpacing: 2 }}>TROPICAL STORMS {T.live ? 'NOW' : 'AT THIS TIME'}</div>
        {W.storms.map((t) => <div key={t.name} {...tp(() => { eng.flyTo('earth', t.lat, t.lon, 900000, -89, 0); onClose(); })} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '7px 10px', border: '1px solid ' + C.line, borderRadius: 10, cursor: 'pointer', fontSize: 12 }}><span style={{ flex: 1, color: C.fg }}>{t.kind} {t.name}</span><span style={{ fontSize: 11, color: C.acc, letterSpacing: 1 }}>FLY OVER</span></div>)}</div>}
      <div style={{ fontSize: 11, color: C.dim, lineHeight: 1.4, opacity: 0.85 }}>{W.sat ? <>Clouds seen from space: EUMETSAT satellite image from <span style={{ color: C.fg }}>{W.sat.exact || !W.sat.live ? new Date(W.sat.ms).toISOString().slice(0, 16).replace('T', ' ') + ' UTC' : 'the last 3 hours'}</span>{W.sat.live && W.sat.exact ? ' (' + Math.round((Date.now() - W.sat.ms) / 6e4 / 6) / 10 + ' h ago)' : ''}. A new image comes every 3 hours.</> : 'Clouds seen from space are real satellite images (EUMETSAT, every 3 h; from mid-2021 when you pick a date).'}</div>
    </div></div>);
}
function TimePanel({ eng, onClose, ui }) {
  const [more, setMore] = useState(false);
  const T = eng.timeNow(), { lat, lon, tz, loc, tzs } = clockOf(T), tp = (fn) => ({ onClick: (e) => { e.stopPropagation(); fn(); } });
  const d = new Date(T.ms), hm = (x) => x.toISOString().slice(11, 16), el = sunEl(T.ms, lat, lon), noon = sunMoment('day', T.ms, lat, lon), mx = sunEl(noon, lat, lon);
  const go = (k) => eng.setWhen(sunMoment(k, T.ms, lat, lon)), btn = (label, fn, on, x) => <div {...tp(fn)} style={{ flex: 1, minWidth: 0, padding: '13px 2px', textAlign: 'center', border: '1px solid ' + (on ? C.acc : C.line), borderRadius: 10, cursor: 'pointer', fontSize: 11, letterSpacing: 0.5, whiteSpace: 'nowrap', color: on ? C.acc : C.fg, background: on ? 'rgba(80,255,190,.08)' : 'transparent', ...x }}>{label}</div>;
  const iso = loc.toISOString().slice(0, 16), cap = (t) => <div style={{ fontSize: 11, color: C.dim, letterSpacing: 2, marginTop: 4 }}>{t}</div>;
  return (<div style={{ ...panel, pointerEvents: 'auto', position: 'absolute', zIndex: 6, top: chipTop(ui), left: 12, width: 'min(360px, calc(100% - 24px))', maxHeight: pmax(chipTop(ui)), overflowY: 'auto' }}>
    <div style={{ display: 'flex', alignItems: 'flex-start', padding: '12px 14px 8px' }}>
      <div style={{ flex: 1 }}><div style={{ fontSize: 28, color: C.acc, letterSpacing: 2, lineHeight: 1 }}>{hm(loc)}</div>
        <div style={{ fontSize: 11, color: C.dim, marginTop: 4 }}>{loc.toISOString().slice(0, 10)} · local time here ({tzs}) · {hm(d)} UTC</div>
        <div style={{ fontSize: 11, color: C.dim }}>Sun {el >= 0 ? Math.round(el) + '° up' : Math.round(-el) + '° below the horizon'} · highest today {Math.round(mx)}°</div></div>
      <span {...tp(onClose)} className="hit" style={{ cursor: 'pointer', padding: 4 }}><Ico n="close" s={18} /></span></div>
    <div style={{ padding: '0 14px 14px', display: 'flex', flexDirection: 'column', gap: 8 }}>
      {cap('TIME SPEED')}
      <div style={{ display: 'flex', gap: 5 }}>{SPEEDS.map(([r, l]) => btn(l, () => eng.setRate(r), T.rate === r, r === 0 ? { flex: 0.6 } : null))}</div>
      {!T.live && btn(T.rate === 1 ? 'BACK TO NOW (LIVE)' : 'BACK TO NOW, REAL TIME', () => eng.now(), false, { color: C.acc, borderColor: 'rgba(125,255,200,.55)' })}
      <div {...tp(() => setMore(!more))} style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: 12, color: C.fg, letterSpacing: 1, padding: '12px 0' }}>{more ? '▾' : '▸'} CHANGE DATE & TIME</div>
      {more && <>
        <div style={{ display: 'flex', gap: 5 }}>{btn('SUNRISE', () => go('rise'))}{btn('DAY', () => go('day'))}{btn('SUNSET', () => go('set'))}{btn('NIGHT', () => go('night'))}</div>
        <div style={{ display: 'flex', gap: 5 }}>{btn('−1 H', () => eng.setWhen(T.ms - 3600e3))}{btn('+1 H', () => eng.setWhen(T.ms + 3600e3))}{btn('−1 DAY', () => eng.setWhen(T.ms - 864e5))}{btn('+1 DAY', () => eng.setWhen(T.ms + 864e5))}</div>
        <label style={{ fontSize: 11, color: C.dim, letterSpacing: 1 }}>EXACT DATE & TIME (LOCAL HERE, {tzs})
          <input type="datetime-local" value={iso} onChange={(e) => { const v = Date.parse(e.target.value + 'Z'); if (!isNaN(v)) eng.setWhen(v - tz * 3600e3); }} onClick={(e) => e.stopPropagation()} style={{ display: 'block', width: '100%', boxSizing: 'border-box', marginTop: 4, padding: '8px', background: 'rgba(0,0,0,.35)', color: C.fg, border: '1px solid ' + C.line, borderRadius: 8, font: 'inherit', colorScheme: 'dark' }} /></label>
        <div style={{ fontSize: 11, color: C.dim, lineHeight: 1.4 }}>Time keeps running from the moment you pick, at the speed above. Planets, Moon, satellites, aurora and daylight all follow.</div>
      </>}
    </div></div>);
}
const SURF = { real: ['REAL NASA / ESA IMAGERY', '#7dffc8'], generated: ['SURFACE GENERATED (ARTIST\'S IMPRESSION)', '#ffc35a'], live: ['LIVE POSITION', '#7dffc8'] };
function sightsOf(eng, id) { const P = eng.places().filter((p) => p.bid === id); // the places worth a trip, best first
  const pick = id === 'earth' ? P.filter((p) => (p.kc === 'h' || p.kc === 'n') ).slice(0, 14) : P; return pick.slice(0, 16); }
function InfoPanel({ eng, id, onClose, onFind, onPlace }) {
  const [, tick] = useState(0); useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 1000); return () => clearInterval(t); }, []);
  const B = eng.bodies().find((b) => b.id === id); if (!B) return null;
  const I = INFO[id], L = eng.bodyInfo(id) || {}, tp = (fn) => ({ onClick: (e) => { e.stopPropagation(); fn(); } }), S = sightsOf(eng, id);
  const row = (k, v) => v ? <div key={k} style={{ display: 'flex', gap: 10, padding: '5px 0', borderBottom: '1px solid rgba(120,200,255,.08)', fontSize: 12 }}><span style={{ width: 96, flex: 'none', color: C.dim }}>{k}</span><span style={{ color: C.fg }}>{v}</span></div> : null;
  const lt = (au) => { const m = au * 499.005 / 60; return m < 60 ? m.toFixed(1) + ' light-minutes' : (m / 60).toFixed(1) + ' light-hours'; };
  const sv = I && SURF[I[7]];
  return (<div style={{ ...panel, pointerEvents: 'auto', position: 'absolute', zIndex: 6, top: ptop(), right: 12, maxHeight: pmax(ptop()), width: 'min(380px, calc(100% - 24px))', display: 'flex', flexDirection: 'column' }}>
    <div style={{ display: 'flex', alignItems: 'center', padding: '12px 14px', borderBottom: '1px solid ' + C.line }}>
      <span style={{ flex: 1 }}><span style={{ fontSize: 20, color: C.acc, letterSpacing: 1 }}>{B.name}</span><span style={{ fontSize: 11, color: C.dim, marginLeft: 8 }}>{TYPE_LBL[B.type] || B.type}{B.parent && B.type !== 'planet' ? ' of ' + (eng.bodies().find((x) => x.id === B.parent) || {}).name : ''}</span></span>
      <span {...tp(onClose)} className="hit" style={{ cursor: 'pointer', display: 'flex' }}><Ico n="close" s={22} /></span></div>
    <div style={{ overflowY: 'auto', padding: '12px 14px 16px', WebkitOverflowScrolling: 'touch' }}>
      {sv && <div style={{ display: 'inline-block', fontSize: 11, letterSpacing: 1.5, padding: '3px 7px', borderRadius: 8, border: '1px solid ' + sv[1], color: sv[1], marginBottom: 10 }}>{sv[0]}</div>}
      <div style={{ fontSize: 13, lineHeight: 1.5, color: C.fg, opacity: 0.92, marginBottom: 12 }}>{I ? I[8] : B.fact}</div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
        <div {...tp(() => { onClose(); if (!eng.cruiseTo(id)) eng.setTarget(id); })} style={{ flex: 1, textAlign: 'center', padding: '13px 6px', borderRadius: 10, border: '1px solid ' + C.warn, color: C.warn, cursor: 'pointer', fontSize: 12, letterSpacing: 1 }}>FLY HERE</div>
        {S.length > 0 && <div {...tp(() => document.getElementById('info-sights') && document.getElementById('info-sights').scrollIntoView({ behavior: 'smooth' }))} style={{ flex: 1, textAlign: 'center', padding: '13px 6px', borderRadius: 10, border: '1px solid ' + C.line, cursor: 'pointer', fontSize: 12, letterSpacing: 1 }}>SIGHTS ({S.length})</div>}</div>
      {(L.altKm || L.sunAU || L.earthKm) && <div style={{ fontSize: 11, color: C.dim, letterSpacing: 2, margin: '4px 0 2px' }}>RIGHT NOW</div>}
      {row('Altitude', L.altKm && Math.round(L.altKm) + ' km')}{row('Speed', L.kms && (L.kms * 3600).toFixed(0).replace(/\B(?=(\d{3})+(?!\d))/g, ',') + ' km/h')}
      {row('Over', L.lat !== undefined && Math.abs(L.lat).toFixed(1) + '°' + (L.lat >= 0 ? 'N ' : 'S ') + Math.abs(L.lon).toFixed(1) + '°' + (L.lon >= 0 ? 'E' : 'W'))}
      {row('From Earth', L.earthKm ? Math.round(L.earthKm).toLocaleString('en-US') + ' km' : L.earthAU && (L.earthAU * 149.598).toFixed(0) + ' million km (' + lt(L.earthAU) + ')')}
      {id !== 'sun' && B.type !== 'station' && row('From the Sun', L.sunAU && (L.sunAU * 149.598).toFixed(0) + ' million km (' + L.sunAU.toFixed(2) + ' AU)')}
      {I && <><div style={{ fontSize: 11, color: C.dim, letterSpacing: 2, margin: '12px 0 2px' }}>FACTS</div>
        {row(B.type === 'station' ? 'Size' : 'Diameter', I[0])}{row('Gravity', I[1])}{row('Day', I[2])}{row(B.type === 'planet' ? 'Year' : 'Orbit', I[3])}{row('Temperature', I[4])}{row('Moons', I[5])}{row('Atmosphere', I[6])}</>}
      {S.length > 0 && <><div id="info-sights" style={{ fontSize: 11, color: C.dim, letterSpacing: 2, margin: '14px 0 6px' }}>SIGHTS · TAP FOR MORE, GO TO FLY</div>
        {S.map((p) => <div key={p.k} {...tp(() => onPlace(p.k))} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 10px', borderRadius: 10, cursor: 'pointer', border: '1px solid rgba(120,200,255,.12)', marginBottom: 6 }}>
          <span style={{ flex: 1, display: 'flex', flexDirection: 'column', lineHeight: 1.2 }}><span style={{ fontSize: 13 }}>{p.name}</span><span style={{ fontSize: 11, color: C.dim }}>{p.kind}{SIGHT[p.name] ? ' · ' + SIGHT[p.name].split('. ')[0].slice(0, 60) + (SIGHT[p.name].split('. ')[0].length > 60 ? '…' : '') : ''}</span></span>
          <span {...tp(() => { onClose(); eng.goPlace(p.k); })} title="Fly there" className="hit" style={{ color: C.warn, border: '1px solid ' + C.warn, borderRadius: 8, padding: '5px 8px', display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, letterSpacing: 1 }}><Ico n="cruise" s={12} />GO</span></div>)}
        {id === 'earth' && <div {...tp(() => { onClose(); onFind(); })} style={{ fontSize: 12, color: C.acc, cursor: 'pointer', padding: '6px 2px' }}>All cities, mountains and wonders: open FIND ›</div>}</>}
    </div></div>);
}
function PlaceInfo({ eng, k, onClose }) { // About card for a sight: what it is, where, live sun and local time on Earth, fly there
  const [, tick] = useState(0); useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 1000); return () => clearInterval(t); }, []);
  const P = eng.places()[k]; if (!P) return null; const tp = (fn) => ({ onClick: (e) => { e.stopPropagation(); fn(); } });
  const tour = TOURS.flatMap((t) => t.stops).find((x) => x.p === P.name), txt = SIGHT[P.name] || (tour && tour.t) || (P.kc === 'c' ? 'A city on Earth. Fly down low over it: by day you see real satellite imagery and 3D buildings, at night its real city lights.' : '');
  const ll = Math.abs(P.lat).toFixed(2) + '°' + (P.lat >= 0 ? 'N' : 'S') + ' ' + Math.abs(P.lon).toFixed(2) + '°' + (P.lon >= 0 ? 'E' : 'W');
  const row = (a, v) => v ? <div key={a} style={{ display: 'flex', gap: 10, padding: '5px 0', borderBottom: '1px solid rgba(120,200,255,.08)', fontSize: 12 }}><span style={{ width: 96, flex: 'none', color: C.dim }}>{a}</span><span>{v}</span></div> : null;
  let sun = null; if (P.bid === 'earth') { const T = eng.timeNow(), tz = Math.round(P.lon / 15), hm = (ms) => new Date(ms + tz * 3600e3).toISOString().slice(11, 16), el = sunEl(T.ms, P.lat, P.lon);
    sun = { local: hm(T.ms) + ' (UTC' + (tz >= 0 ? '+' : '−') + Math.abs(tz) + ')', el: el >= 0 ? Math.round(el) + '° up' : Math.round(-el) + '° below the horizon' + (el < -18 ? ' (dark night)' : ''), rise: hm(sunMoment('rise', T.ms, P.lat, P.lon)), set: hm(sunMoment('set', T.ms, P.lat, P.lon)) }; }
  return (<div style={{ ...panel, pointerEvents: 'auto', position: 'absolute', zIndex: 6, top: ptop(), right: 12, maxHeight: pmax(ptop()), width: 'min(380px, calc(100% - 24px))', display: 'flex', flexDirection: 'column' }}>
    <div style={{ display: 'flex', alignItems: 'center', padding: '12px 14px', borderBottom: '1px solid ' + C.line }}>
      <span style={{ flex: 1 }}><span style={{ fontSize: 19, color: C.acc }}>{P.name}</span><span style={{ fontSize: 11, color: C.dim, marginLeft: 8 }}>{P.kind} · {P.body}</span></span>
      <span {...tp(onClose)} className="hit" style={{ cursor: 'pointer', display: 'flex' }}><Ico n="close" s={22} /></span></div>
    <div style={{ overflowY: 'auto', padding: '12px 14px 16px' }}>
      {txt && <div style={{ fontSize: 13, lineHeight: 1.5, opacity: 0.92, marginBottom: 12 }}>{txt}</div>}
      <div {...tp(() => { onClose(); eng.goPlace(k); })} style={{ textAlign: 'center', padding: '10px 6px', borderRadius: 10, border: '1px solid ' + C.warn, color: C.warn, cursor: 'pointer', fontSize: 12, letterSpacing: 1, marginBottom: 14 }}>FLY THERE</div>
      {row('Where', ll)}{row('Height', !P.elev || (P.bid !== 'earth' && P.kc === 's') ? '' : Math.abs(P.elev).toLocaleString('en-US') + ' m ' + (P.elev < 0 ? 'below' : 'above') + (P.bid === 'earth' ? ' sea level' : ' average ground'))}
      {sun && <>{row('Solar time', sun.local)}{row('Sun now', sun.el)}{row('Sunrise', sun.rise)}{row('Sunset', sun.set)}</>}
      {P.kc === 'd' && <div style={{ fontSize: 11, color: C.dim, marginTop: 10, lineHeight: 1.5 }}>Tip: set the clock to night (tap the clock) and look up; constellations show up automatically.</div>}
    </div></div>);
}
function ConInfo({ eng, i, onClose }) { // About card for a constellation
  const c = CONSTELLATIONS[i]; if (!c) return null; const tp = (fn) => ({ onClick: (e) => { e.stopPropagation(); fn(); } });
  const sea = c.dec < -40 ? 'all year from the southern hemisphere' : (SKY_SEASONS.find(([, , f]) => f(c)) || ['', ''])[0].replace(' sky', '').toLowerCase() + ' evenings' + (c.dec > 40 ? ', all year from the far north' : '');
  const from = c.dec > 50 ? 'Northern hemisphere only' : c.dec < -50 ? 'Southern hemisphere only' : c.dec > 20 ? 'Best from the north' : c.dec < -20 ? 'Best from the south' : 'Everywhere on Earth';
  const row = (a, v) => <div key={a} style={{ display: 'flex', gap: 10, padding: '5px 0', borderBottom: '1px solid rgba(120,200,255,.08)', fontSize: 12 }}><span style={{ width: 96, flex: 'none', color: C.dim }}>{a}</span><span>{v}</span></div>;
  return (<div style={{ ...panel, pointerEvents: 'auto', position: 'absolute', zIndex: 6, top: ptop(), right: 12, width: 'min(380px, calc(100% - 24px))', maxHeight: pmax(ptop()), overflowY: 'auto' }}>
    <div style={{ display: 'flex', alignItems: 'center', padding: '12px 14px', borderBottom: '1px solid ' + C.line }}>
      <span style={{ flex: 1 }}><span style={{ fontSize: 19, color: C.acc }}>{c.name}</span><span style={{ fontSize: 11, color: C.dim, marginLeft: 8 }}>Constellation</span></span>
      <span {...tp(onClose)} className="hit" style={{ cursor: 'pointer', display: 'flex' }}><Ico n="close" s={22} /></span></div>
    <div style={{ padding: '12px 14px 16px' }}>
      <div style={{ fontSize: 13, lineHeight: 1.5, opacity: 0.92, marginBottom: 12 }}>{c.fact}</div>
      <div {...tp(() => { onClose(); eng.skyTrip(i); })} style={{ textAlign: 'center', padding: '10px 6px', borderRadius: 10, border: '1px solid ' + C.warn, color: C.warn, cursor: 'pointer', fontSize: 12, letterSpacing: 1, marginBottom: 14 }}>SEE IT TONIGHT FROM A DARK SITE</div>
      {row('Visible', from)}{row('Best seen', sea)}{row('Position', 'RA ' + (c.ra / 15).toFixed(1) + ' h, Dec ' + (c.dec >= 0 ? '+' : '') + Math.round(c.dec) + '°')}
      <div style={{ fontSize: 11, color: C.dim, marginTop: 10, lineHeight: 1.5 }}>The stars in a constellation only look close together; most are hundreds of light-years apart.</div>
    </div></div>);
}
function Peek({ eng, id, onAbout, onClose, ui }) { // short card when a new world is targeted or reached: name, one line, About / Sights
  const B = eng.bodies().find((b) => b.id === id); if (!B) return null; const n = sightsOf(eng, id).length, tp = (fn) => ({ onClick: (e) => { e.stopPropagation(); fn(); } });
  const bt = { padding: '13px 12px', borderRadius: 9, border: '1px solid ' + C.line, cursor: 'pointer', fontSize: 12, letterSpacing: 1, whiteSpace: 'nowrap' };
  return <div style={{ ...panel, pointerEvents: 'auto', position: 'absolute', zIndex: 4, left: '50%', bottom: ui.narrow ? 250 : lowScr() ? 12 : ui.touch ? 104 : ui.keysH || 16, transform: 'translateX(-50%)', width: 'min(440px, calc(100% - 24px))', padding: '10px 12px', display: 'flex', alignItems: 'center', gap: 10 }}>
    <span style={{ flex: 1, minWidth: 0, lineHeight: 1.25 }}><span style={{ color: C.acc, fontSize: 15 }}>{B.name}</span><span style={{ color: C.dim, fontSize: 11 }}> · {TYPE_LBL[B.type] || B.type}</span><br /><span style={{ fontSize: 12, lineHeight: 1.35, opacity: 0.85, display: 'block', marginTop: 2 }}>{[INFO[id] && INFO[id][0] && INFO[id][0].replace(/ km$/, ' km across'), B.fact].filter(Boolean).join(' · ')}</span></span>
    <span {...tp(onAbout)} style={{ ...bt, color: C.acc, borderColor: 'rgba(125,255,200,.55)', ...(ui.narrow && n ? { padding: '6px 12px', lineHeight: 1.35, textAlign: 'center' } : {}) }}>ABOUT{n ? (ui.narrow ? <br /> : ' · ') : ''}{n ? n + ' SIGHTS' : ''}</span>
    <span {...tp(onClose)} className="hit" style={{ cursor: 'pointer', display: 'flex', opacity: 0.8 }}><Ico n="close" s={22} /></span></div>;
}
function PassportPanel({ eng, onClose }) {
  const P = eng.passport(), tp = (fn) => ({ onClick: (e) => { e.stopPropagation(); fn(); } }), pct = (x) => Math.round(x * 100);
  const box = (label, v) => <div style={{ flex: 1, minWidth: 70, padding: '8px 6px', border: '1px solid ' + C.line, borderRadius: 10, textAlign: 'center' }}><div style={{ fontSize: 18, color: C.acc }}>{v.got}<span style={{ fontSize: 11, color: C.dim }}> / {v.tot}</span></div><div style={{ fontSize: 11, color: C.dim, letterSpacing: 1 }}>{label}</div></div>;
  const W = { mercury: 'Mercury', earth: 'Earth', luna: 'Moon', mars: 'Mars' };
  return (<div style={{ ...panel, pointerEvents: 'auto', position: 'absolute', zIndex: 6, top: ptop(), right: 12, maxHeight: pmax(ptop()), width: 'min(380px, calc(100% - 24px))', display: 'flex', flexDirection: 'column' }}>
    <div style={{ display: 'flex', alignItems: 'center', padding: '12px 14px', borderBottom: '1px solid ' + C.line }}><Ico n="pass" s={20} /><span style={{ flex: 1, letterSpacing: 2, marginLeft: 10 }}>EXPLORER PASSPORT</span><span {...tp(onClose)} className="hit" style={{ cursor: 'pointer', display: 'flex' }}><Ico n="close" s={22} /></span></div>
    <div style={{ overflowY: 'auto', padding: '14px', WebkitOverflowScrolling: 'touch' }}>
      <div style={{ fontSize: 11, color: C.dim, letterSpacing: 2 }}>RANK</div>
      <div style={{ fontSize: 26, color: C.warn, letterSpacing: 2 }}>{P.rank.toUpperCase()}</div>
      <div style={{ height: 8, borderRadius: 4, background: 'rgba(120,200,255,.15)', margin: '8px 0 4px' }}><div style={{ width: Math.max(2, pct(P.frac)) + '%', height: '100%', borderRadius: 4, background: 'linear-gradient(90deg,#7dffc8,#ffc35a)' }} /></div>
      <div style={{ fontSize: 11, color: C.dim }}>{P.got} of {P.tot} stamps ({pct(P.frac)} %){P.next ? ' · ' + P.next.name + ' in ' + P.next.need + ' more' : ' · the highest rank!'}</div>
      <div style={{ display: 'flex', gap: 6, margin: '14px 0', flexWrap: 'wrap' }}>{box('PLACES', P.places)}{box('SKY', P.con)}{box('WORLDS', P.bodies)}{box('TOURS', P.tours)}</div>
      <div style={{ fontSize: 11, color: C.dim, letterSpacing: 2, marginBottom: 6 }}>PLACES BY WORLD</div>
      {Object.entries(P.byBody).map(([b, v]) => <div key={b} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, margin: '4px 0' }}><span style={{ width: 64 }}>{W[b] || b}</span>
        <div style={{ flex: 1, height: 5, borderRadius: 3, background: 'rgba(120,200,255,.15)' }}><div style={{ width: (v.tot ? pct(v.got / v.tot) : 0) + '%', height: '100%', borderRadius: 3, background: C.acc }} /></div><span style={{ color: C.dim, fontSize: 11, width: 52, textAlign: 'right' }}>{v.got} / {v.tot}</span></div>)}
      <div style={{ fontSize: 11, color: C.dim, letterSpacing: 2, margin: '16px 0 6px' }}>BADGES · {P.badges.filter((b) => b.got).length} / {P.badges.length}</div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>{P.badges.map((b) => <div key={b.id} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: 8, borderRadius: 10, border: '1px solid ' + (b.got ? 'rgba(255,195,90,.6)' : 'rgba(120,200,255,.18)'), opacity: b.got ? 1 : 0.55 }}>
        <span style={{ width: 26, height: 26, flex: 'none', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: b.got ? 'radial-gradient(#ffe2a0,#c8862a)' : 'rgba(120,200,255,.12)', color: b.got ? '#3a2400' : C.dim, fontSize: 13 }}>{b.got ? '★' : '?'}</span>
        <span style={{ lineHeight: 1.2 }}><span style={{ fontSize: 12, color: b.got ? C.warn : C.fg }}>{b.name}</span><br /><span style={{ fontSize: 11, color: C.dim }}>{b.desc}</span></span></div>)}</div>
      {P.recent.length > 0 && <><div style={{ fontSize: 11, color: C.dim, letterSpacing: 2, margin: '16px 0 6px' }}>LATEST STAMPS</div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>{P.recent.map((n) => <span key={n} style={{ fontSize: 11, padding: '4px 8px', borderRadius: 12, border: '1px solid ' + C.line }}>{n}</span>)}</div></>}
      <div style={{ fontSize: 11, color: C.dim, marginTop: 16, lineHeight: 1.5 }}>Fly low over a place to stamp it, look at a constellation at night, log worlds by flying close, and finish tours.</div>
    </div></div>);
}
function FindPanel({ eng, ui, q, setQ, onClose, cache, onInfo }) {
  const [path, setPath] = useState([]), tp = (fn) => ({ onClick: (e) => { e.stopPropagation(); fn(); } });
  const root = cache.current || (cache.current = findTree(eng, ui)), qq = q.trim().toLowerCase();
  let cur = { label: 'Find', children: root }; const crumbs = []; for (const i of path) { const n = cur.children && cur.children[i]; if (!n) break; cur = n; crumbs.push(n.label); }
  const all = []; const walk = (n) => { if (n.items) n.items.forEach((it) => { if (!all.some((a) => a.name === it.name && a.sub === it.sub)) all.push(it); }); (n.children || []).forEach(walk); }; root.forEach(walk);
  const res = qq ? all.filter((p) => p.name.toLowerCase().includes(qq)).sort((a, b) => (a.name.toLowerCase().startsWith(qq) ? 0 : 1) - (b.name.toLowerCase().startsWith(qq) ? 0 : 1)).slice(0, 40) : null;
  const go = (p) => { p.go(); onClose(); };
  const count = (n) => (n.items ? n.items.length : n.children.reduce((s, c) => s + count(c), 0));
  const row = { display: 'flex', alignItems: 'center', gap: 10, padding: '10px', borderRadius: 10, cursor: 'pointer' };
  const itemRow = (p, i, hi) => <div key={i} {...tp(() => go(p))} style={{ ...row, paddingLeft: 10 + (p.ind ? 18 : 0), background: hi ? 'rgba(80,255,190,.1)' : 'transparent' }}>
    <span style={{ flex: 1, display: 'flex', flexDirection: 'column', lineHeight: 1.2 }}><span style={{ fontSize: p.ind ? 14 : 15 }}>{p.ind ? '· ' : ''}{p.name}</span><span style={{ color: C.dim, fontSize: 11 }}>{p.sub}</span></span>
    {p.info !== undefined && <span {...tp(() => { onClose(); onInfo(p.info); })} title="About" className="hit" style={{ width: 26, height: 26, flex: 'none', borderRadius: 13, border: '1px solid ' + C.line, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13, color: C.acc, fontStyle: 'italic', fontFamily: 'Georgia,serif', marginRight: 6 }}>i</span>}
    <span style={{ color: C.warn, fontSize: 11, letterSpacing: 1 }}>GO ›</span></div>;
  return (<div data-tut="find-panel" style={{ ...panel, pointerEvents: 'auto', position: 'absolute', zIndex: 5, top: ptop(), right: 12, bottom: 12, width: 'min(360px, calc(100% - 24px))', display: 'flex', flexDirection: 'column' }}>
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 12px', borderBottom: '1px solid ' + C.line }}>
      <Ico n="find" s={20} />
      <input data-tut="find-input" autoFocus value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && res && res[0]) go(res[0]); if (e.key === 'Backspace' && !q && path.length) setPath(path.slice(0, -1)); }} placeholder={ui.narrow ? 'Search, or browse below' : 'Search everything, or browse below'}
        style={{ flex: 1, minWidth: 0, background: 'transparent', border: 0, outline: 'none', color: C.fg, font: '16px ui-monospace,Consolas,monospace' }} />
      <span {...tp(onClose)} className="hit" style={{ cursor: 'pointer', display: 'flex' }}><Ico n="close" s={22} /></span></div>
    {!res && path.length > 0 && <div {...tp(() => setPath(path.slice(0, -1)))} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '9px 14px', cursor: 'pointer', borderBottom: '1px solid ' + C.line, fontSize: 12, color: C.dim }}>
      <span style={{ color: C.acc, fontSize: 16 }}>‹</span><span style={{ color: C.acc, letterSpacing: 1 }}>BACK</span><span style={{ flex: 1, textAlign: 'right', overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}>{crumbs.join(' › ')}</span></div>}
    <div style={{ overflowY: 'auto', padding: 6, WebkitOverflowScrolling: 'touch', flex: 1 }}>
      {res ? (res.length ? res.map((p, i) => itemRow(p, i, i === 0)) : <div style={{ padding: 14, color: C.dim }}>No match</div>)
        : cur.items ? cur.items.map((p, i) => itemRow(p, i, false))
          : cur.children.map((n, i) => <div key={i} {...tp(() => setPath(path.concat(i)))} style={row}>
            <span style={{ flex: 1, display: 'flex', flexDirection: 'column', lineHeight: 1.2 }}><span style={{ fontSize: 15, color: path.length ? C.fg : C.acc }}>{n.label}</span>{n.sub && <span style={{ color: C.dim, fontSize: 11 }}>{n.sub}</span>}</span>
            <span style={{ color: C.dim, fontSize: 12 }}>{count(n)}</span><span style={{ color: C.acc, fontSize: 18 }}>›</span></div>)}
    </div>
    <div style={{ padding: '8px 14px', fontSize: 11, color: C.dim, borderTop: '1px solid ' + C.line }}>{res ? 'GO flies you there: cruise to the planet, then an automatic descent' : 'Pick a category, or type to search everything'}</div>
  </div>);
}
const TYPE_LBL = { star: 'Star', planet: 'Planet', moon: 'Moon', station: 'Spacecraft', comet: 'Comet' };
function GalaxyUI({ eng, gv, wsel }) { // DOM chrome for the galaxy view
  const selT = useRef(0), last = useRef(null), key = (gv.sel && gv.sel.name) || (wsel && wsel.name) || null;
  if (key !== last.current) { last.current = key; selT.current = performance.now(); }
  const ok = (fn) => () => { if (performance.now() - selT.current > 400) fn(); };
  const bt = (extra) => ({ ...panel, pointerEvents: 'auto', cursor: 'pointer', padding: '10px 14px', display: 'flex', alignItems: 'center', gap: 8, font: '600 13px ui-monospace,Consolas,monospace', letterSpacing: 1, ...extra });
  const card = (title, sub, dist, fact, btns) => <div style={{ ...panel, pointerEvents: 'auto', position: 'absolute', left: '50%', bottom: 16, transform: 'translateX(-50%)', width: 'min(460px, calc(100% - 24px))', padding: '14px 16px' }}>
    <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}><span style={{ fontSize: 20, color: C.warn }}>{title}</span><span style={{ color: C.dim, fontSize: 12 }}>{sub}</span><span style={{ flex: 1 }} /><span style={{ color: C.dim, fontSize: 13 }}>{dist}</span></div>
    <div style={{ fontSize: 13, margin: '8px 0 12px', opacity: 0.85 }}>{fact}</div><div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>{btns}</div></div>;
  const ly = (v) => (v >= 1e6 ? (v / 1e6).toFixed(2) + ' million ly' : Math.round(v).toLocaleString('en') + ' ly');
  const yrs = (v) => (v >= 1e6 ? (v / 1e6).toFixed(1) + ' million years ago' : v >= 1e4 ? Math.round(v).toLocaleString('en') + ' years ago' : 'in ' + Math.round(new Date().getFullYear() - v));
  const rows = (r) => <div style={{ margin: '-4px 0 12px', fontSize: 12, lineHeight: 1.6 }}>{r.filter((x) => x[1]).map(([k, v]) => <div key={k}><span style={{ color: C.dim, display: 'inline-block', width: 92 }}>{k}</span>{v}</div>)}</div>;
  const CLS = { O: 'O: blue, the hottest and rarest', B: 'B: blue-white, very hot', A: 'A: white, like Sirius and Vega', F: 'F: yellow-white', G: 'G: yellow, like our Sun', K: 'K: orange, cooler than the Sun', M: 'M: red, cool; most stars are red dwarfs' };
  return (
    <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 6 }}>
      <div style={{ position: 'absolute', top: 12, left: 12, right: 12, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
        {gv.focus !== 0 && <div onClick={() => eng.galaxyFocus(0)} style={bt()}><Ico n="back" s={18} />MILKY WAY</div>}
        <div style={{ ...panel, padding: '10px 14px', letterSpacing: 1 }}>{gv.far ? 'LOCAL GROUP' : 'MILKY WAY'}</div>
        <span style={{ flex: 1 }} />
        <div onClick={() => eng.galaxyZoom(4)} style={bt({ padding: '10px 0', minWidth: 42, minHeight: 42, boxSizing: 'border-box', justifyContent: 'center' })} title="Zoom out">−</div><div onClick={() => eng.galaxyZoom(0.25)} style={bt({ padding: '10px 0', minWidth: 42, minHeight: 42, boxSizing: 'border-box', justifyContent: 'center' })} title="Zoom in">+</div>
        <div onClick={() => eng.galaxyClose()} style={bt()}><Ico n="close" s={18} />CLOSE</div>
      </div>
      {gv.sel && card(gv.sel.name, 'Galaxy', ly(gv.sel.ly), <>{gv.sel.fact + (gv.sel.home ? ' You are here.' : ' The star systems you visit there are generated.')}<div style={{ height: 10 }} />{rows([['Type', gv.sel.i === 0 ? 'Barred spiral' : gv.sel.pitch > 0 ? 'Spiral' : 'Irregular'], ['Diameter', ly(gv.sel.R * 2)], ['Its light', gv.sel.ly > 0 && 'left it ' + yrs(gv.sel.ly)]])}</>, <>
        {!gv.sel.home && <div onClick={ok(() => eng.galaxyJump(gv.sel.i))} style={bt({ borderColor: C.warn, color: C.warn })}><Ico n="cruise" s={18} />{gv.sel.i === 0 ? 'JUMP HOME' : 'JUMP'}</div>}
        <div onClick={ok(() => eng.galaxyFocus(gv.sel.i))} style={bt()}><Ico n="find" s={18} />ZOOM IN</div></>)}
      {!gv.sel && wsel && card(wsel.name, 'Star', wsel.ly.toFixed(1) + ' ly', <>{wsel.fact}<div style={{ height: 10 }} />{rows([['Type', !wsel.gal && CLS[wsel.cls]], ['Size', !wsel.gal && wsel.rad && (wsel.rad >= 1.5 || wsel.rad <= 0.7 ? wsel.rad + 'x the Sun' : 'about the Sun\'s size')], ['Its light', 'left it ' + yrs(wsel.ly)], ['Planets', wsel.known ? 'known planets, modelled from real data' : 'generated']])}</>, <div onClick={ok(() => eng.warpTo(wsel.k))} style={bt({ borderColor: C.warn, color: C.warn })}><Ico n="cruise" s={18} />WARP</div>)}
      {!gv.sel && !wsel && <div style={{ position: 'absolute', bottom: 16, left: 0, right: 0, textAlign: 'center', color: C.dim, fontSize: 12, textShadow: '0 1px 3px #000' }}>Drag to rotate · pinch / scroll / − + to zoom · tap a galaxy (or a star near the Sun)</div>}
    </div>);
}
function MapUI({ eng, m, sysName, date, onInfo }) { // DOM chrome for the 3D map: header, close, selected-body card (the map itself is the real 3D scene)
  const selT = useRef(0), last = useRef(null), sel = m.sel;
  if ((sel && sel.id) !== last.current) { last.current = sel && sel.id; selT.current = performance.now(); }
  const ok = (fn) => () => { if (performance.now() - selT.current > 400) fn(); }; // swallow the ghost click of the tap that selected
  const bt = (extra) => ({ ...panel, pointerEvents: 'auto', cursor: 'pointer', padding: '10px 14px', display: 'flex', alignItems: 'center', gap: 8, font: '600 13px ui-monospace,Consolas,monospace', letterSpacing: 1, ...extra });
  return (
    <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 6 }}>
      <div style={{ position: 'absolute', top: 12, left: 12, right: 12, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
        {m.focus !== eng.systemStar && <div onClick={() => eng.mapFocus(eng.systemStar)} style={bt()}><Ico n="back" s={18} />SYSTEM</div>}
        <div style={{ ...panel, padding: '10px 14px', letterSpacing: 1 }}>{(m.focus !== eng.systemStar ? m.focusName : sysName === 'Sol' ? 'Solar' : sysName).toUpperCase()} SYSTEM<span style={{ color: C.dim, fontSize: 11, display: 'block', whiteSpace: 'nowrap' }}>{window.innerWidth < 560 ? date.slice(0, 10) : date}</span></div>
        <span style={{ flex: 1 }} />
        <div data-tut="galaxy" onClick={() => eng.galaxyOpen()} style={bt()} title="Galaxy view"><Ico n="sys" s={18} />GALAXY</div>
        <div onClick={() => eng.mapClose()} style={bt()} title="Close map (N)"><Ico n="close" s={18} />{window.innerWidth >= 400 && 'CLOSE'}</div>
      </div>
      {sel && <div style={{ ...panel, pointerEvents: 'auto', position: 'absolute', left: '50%', bottom: 16, transform: 'translateX(-50%)', width: 'min(460px, calc(100% - 24px))', padding: '14px 16px' }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}><span style={{ fontSize: 20, color: C.acc }}>{sel.name}</span><span style={{ color: C.dim, fontSize: 12 }}>{TYPE_LBL[sel.type]}</span>
          {sel.found && <span style={{ color: C.acc, fontSize: 12 }}>visited</span>}<span style={{ flex: 1 }} /><span style={{ color: C.dim, fontSize: 13, whiteSpace: 'nowrap' }}>{fmtD(sel.dist)}</span></div>
        {sel.fact && <div style={{ color: C.fg, fontSize: 13, margin: '8px 0 12px', opacity: 0.85 }}>{sel.fact}</div>}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <div onClick={ok(() => { eng.mapClose(); if (!eng.cruiseTo(sel.id)) eng.setTarget(sel.id); })} style={bt({ borderColor: C.warn, color: C.warn })}><Ico n="cruise" s={18} />CRUISE HERE</div>
          <div onClick={ok(() => eng.setTarget(sel.id))} style={bt()}><Ico n="tgt" s={18} />TARGET</div>
          <div onClick={ok(() => { eng.mapClose(); onInfo(sel.id); })} style={bt()}>ABOUT</div>
          {sel.kids && <div onClick={ok(() => eng.mapFocus(sel.id))} style={bt()}><Ico n="map" s={18} />MOONS</div>}
          <span style={{ flex: 1 }} /><div onClick={() => eng.mapSelect(null)} style={bt({ padding: '11px 12px' })}><Ico n="close" s={16} /></div>
        </div></div>}
      {!sel && <div style={{ position: 'absolute', bottom: 16, left: 0, right: 0, textAlign: 'center', color: C.dim, fontSize: 12, textShadow: '0 1px 3px #000' }}>Tap a planet · drag to rotate · pinch / scroll to zoom</div>}
    </div>);
}
/* ---- first-run tutorial: a dimmed screen with one spotlighted control; each step waits until the player actually does it ---- */
const TUT_KEY = 'spaceroam.tutorial.v1';
function Tutorial({ ui, st, eng, onClose, setTours, setMenu }) {
  const [i, setI] = useState(() => +(new URLSearchParams(location.search).get('tutstep') || 0)), base = useRef(null), was = useRef(false), [, force] = useState(0);
  const T = ui.touch, S = [
    { welcome: true },
    { t: 'Look around', b: T ? 'Drag in the marked area to turn the ship.' : 'Click the screen to capture the mouse, then move it to turn. (Esc releases the mouse.)', area: T ? 'right' : null, done: () => ui.tut.look - base.current.look > 1.2 },
    { t: 'Fly forward', b: T ? 'Put your left thumb anywhere in the marked area and push up.' : 'Hold W to thrust forward. S brakes, A / D strafe, Space / X go up and down.', area: T ? 'left' : null, done: () => ui.tut.move - base.current.move > 1.2 },
    { t: 'Choose a target', b: 'This shows where you are heading. Tap it to see every planet and moon.', sel: 'target', done: () => st.list },
    { t: 'Pick Mars', b: T ? 'Tap Mars in the list. You can also tap any planet directly on screen.' : 'Click Mars in the list. While you fly you can also aim at a planet and click.', sel: 'body-mars', done: () => ui.target === 'mars' },
    { t: 'Cruise there', b: T ? 'Tap CRUISE. The ship turns, charges and jumps toward Mars at incredible speed.' : 'Press F to cruise. The ship turns, charges and jumps toward Mars at incredible speed.', sel: T ? 'cruise' : null, done: () => { if (ui.cruise || ui.charging) was.current = true; return was.current; } },
    { t: 'Arriving', b: 'Cruise slows down by itself and drops you out near the target. Tap CRUISE again (or press F) to stop early.', sel: T ? 'cruise' : null, done: () => !ui.cruise && !ui.charging },
    { t: 'Find any place', b: 'FIND searches cities, mountains, seas, craters, planets and stars. GO flies you there by autopilot.', sel: 'find', done: () => st.find },
    { t: 'Try a search', b: 'Type Valles Marineris and press GO (or Enter). The autopilot flies you down into the biggest canyon in the Solar System.', sel: 'find-panel', pos: 'left', low: true,
      done: () => !!ui.auto || !st.find, after: () => { if (!ui.auto) { const v = eng.places().find((x) => x.name === 'Valles Marineris'); if (v) eng.goPlace(v.k); } } },
    { t: 'Valles Marineris', b: 'A canyon 4,000 km long and up to 7 km deep, in real 3D from NASA height data. The ship flies itself there; touch the controls any time to take over.', ok: 'Got it', pos: 'left' },
    { t: 'The live map', b: 'MAP lifts the camera out to a live 3D map of the Solar System, with the planets where they really are today.', sel: 'map', done: () => ui.map.on },
    { t: 'Zoom out to the galaxy', b: 'Drag to rotate the map, then tap GALAXY to fly out to the whole Milky Way.', sel: 'galaxy', done: () => !!ui.galaxy },
    { t: 'The Milky Way', b: 'This is our galaxy, with the Andromeda galaxy and others further out. Tap a star or galaxy to warp there. Tap CLOSE to come back.', done: () => !ui.galaxy && !ui.map.on },
    { t: 'Guided tours', b: 'TOURS takes you on guided trips: the capitals of Europe, famous mountains, the Moon landings, Mars...', sel: 'tours', done: () => st.tours },
    { t: 'Pick one any time', b: 'The ship flies itself from stop to stop and tells you about each place.', ok: 'Got it', pos: 'left', low: true, after: () => setTours(false) },
    { t: 'The clock', b: 'Everything runs on the real clock: LIVE means you see the Earth, Moon, planets and the ISS as they are right now. Tap the clock to speed time up, pause it, or jump to any date, sunrise or sunset.', sel: 'clock', ok: 'Got it' },
    { t: 'The menu', b: 'Share this view, photo mode, sound, 3D settings and this tutorial live here.', sel: 'menu', done: () => st.menu },
    { t: 'Photo mode', b: 'Photo mode hides everything so you can take clean pictures. Replay tutorial is under Help.', ok: 'Got it', pos: 'left', low: true, after: () => setMenu(false) },
    { t: 'Real cities in 3D', b: 'Welcome to Helsinki on a sunny day. By day more than 2,500 cities appear in photorealistic 3D, everywhere else real buildings from OpenStreetMap (they take a few seconds to load). You can fly right down to street level. ' + (T ? 'Fly over the rooftops with the left stick' : 'Fly over the rooftops with W and the mouse (Esc frees the mouse)') + ', then tap NEXT.', ok: 'Next', pos: 'left', enter: () => eng.tutHelsinki('day') },
    { t: 'When the sun goes down', b: 'Time speeds up to the evening. The city switches to its night look with lit windows, the ship looks up to the sky and the constellations appear: real star patterns with their names. Aim at one to read about it. ' + (T ? 'The menu shows them always or turns them off.' : 'Press C (or use the menu) to show them always or turn them off.'), ok: 'Got it', pos: 'left', enter: () => eng.tutHelsinki('dusk') },
    { end: true },
  ];
  const s = S[i], t0 = useRef(performance.now()), next = () => { if (s.after) s.after(); was.current = false; base.current = { ...ui.tut }; t0.current = performance.now(); setI(i + 1); };
  const stuck = !s.ok && !s.welcome && !s.end && performance.now() - t0.current > 20000; // safety net: never leave the player stuck on a step
  if (!base.current) base.current = { ...ui.tut };
  useEffect(() => { if (s.done && s.done()) next(); }); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (s.enter) s.enter(); if (s.sel || s.ok || s.end) eng.unlockMouse(); }, [i]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const id = setInterval(() => force((x) => x + 1), 250); return () => clearInterval(id); }, []);
  const finish = () => { try { localStorage.setItem(TUT_KEY, '1'); } catch (e) { /* storage unavailable */ } eng.tutHelsinki('end'); onClose(); }; // back to today's date and the player's settings
  const el = s.sel ? document.querySelector('[data-tut="' + s.sel + '"]') : null;
  if (el && el.dataset.tutSeen !== String(i)) { el.dataset.tutSeen = String(i); el.scrollIntoView({ block: 'nearest' }); } // e.g. Mars further down the target list
  const r = el ? el.getBoundingClientRect() : null;
  const box = { ...panel, boxSizing: 'border-box', ...(s.pos === 'left' && window.innerWidth >= 700 ? { maxWidth: 'calc(100% - 420px)', minWidth: 240 } : {}), pointerEvents: 'auto', position: 'absolute', zIndex: 21, padding: '16px 18px', lineHeight: 1.45, fontSize: 14, width: 'min(420px, calc(100% - 32px))', borderColor: 'rgba(255,195,90,.6)', boxShadow: '0 8px 40px rgba(0,0,0,.6)' };
  const btnS = (hi) => ({ ...panel, cursor: 'pointer', padding: '10px 16px', fontSize: 13, letterSpacing: 1, ...(hi ? { borderColor: C.warn, color: C.warn } : {}) });
  const skip = <span onClick={finish} style={{ cursor: 'pointer', color: C.dim, fontSize: 12, textDecoration: 'underline' }}>Skip tutorial</span>;
  if (s.welcome || s.end) return (
    <div style={{ position: 'absolute', inset: 0, zIndex: 20, background: 'rgba(2,6,14,.72)', display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'auto' }}>
      <div style={{ ...box, position: 'relative', width: 'min(520px, calc(100% - 32px))', maxHeight: 'calc(100% - 24px)', overflowY: 'auto', padding: 'clamp(14px, 3vh, 26px) 22px clamp(12px, 2.5vh, 20px)', textAlign: 'center' }}>
        {s.welcome ? <>
          <div style={{ fontSize: 'clamp(22px, 5vh, 30px)', letterSpacing: 4, color: C.acc, marginBottom: 4 }}>SPACETROTTER</div>
          <div style={{ fontSize: 12, letterSpacing: 2, color: C.warn, marginBottom: 'clamp(8px, 2vh, 16px)' }}>EXPLORE THE REAL SOLAR SYSTEM</div>
          <div style={{ textAlign: 'left', fontSize: 'clamp(12px, 3.3vh, 14px)', lineHeight: 1.5 }}>
            Fly your own ship through space, from orbit down to the ground.<br /><br />
            Everything here is <b style={{ color: C.acc }}>real</b>: the planets are where they are today, Earth, the Moon and Mars use real satellite
            photos and heights, and the stars and galaxies sit at their true positions.<br /><br />
            Visit cities, mountains and the Apollo landing sites, take a guided tour, or warp to another star.
            Learn as you go, and take beautiful pictures along the way.
          </div>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'center', marginTop: 'clamp(10px, 3vh, 20px)', flexWrap: 'wrap' }}>
            <div onClick={next} style={btnS(true)}>SHOW ME HOW (3 MIN)</div><div onClick={finish} style={btnS(false)}>SKIP</div></div>
        </> : <>
          <div style={{ fontSize: 24, letterSpacing: 2, color: C.acc, marginBottom: 10 }}>You're ready!</div>
          <div style={{ fontSize: 14, lineHeight: 1.55, marginBottom: 18 }}>Have a good trip. A nice first flight: the <b>Capitals of Europe</b> tour.<br />You can replay this tutorial from the menu.</div>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'center' }}>
            <div onClick={() => { finish(); eng.tourStart(0); }} style={btnS(true)}>START THE TOUR</div><div onClick={finish} style={btnS(false)}>FLY FREELY</div></div>
        </>}
      </div></div>);
  const pad = 8, hole = r ? { l: r.left - pad, t: r.top - pad, w: r.width + pad * 2, h: r.height + pad * 2 } : null;
  const dim = { position: 'absolute', background: 'rgba(2,6,14,.62)', pointerEvents: 'auto', zIndex: 20 };
  const VW = window.innerWidth, VH = window.innerHeight, BW = Math.min(420, VW - 32), side = hole && VH < 620 && VW > 700 && hole.t + hole.h > 150; // short landscape screens: bubble beside the control
  const left = s.pos === 'left', bubbleTop = left ? (s.low && VW < 700 ? { bottom: 12 } : { top: VH < 420 ? 12 : 84 }) : !hole ? { top: 84 } : side ? { top: Math.max(12, Math.min(VH - 220, hole.t + hole.h / 2 - 90)) } : hole.t + hole.h / 2 > VH / 2 ? { bottom: VH - hole.t + 12 } : { top: hole.t + hole.h + 12 };
  const beside = !hole && s.area && VW > 700, bubbleLeft = left ? 16 : beside ? (s.area === 'left' ? Math.round(VW * 0.4) + 6 : 14) : !hole ? null : side ? (hole.l + hole.w / 2 > VW / 2 ? Math.max(16, hole.l - BW - 16) : Math.min(VW - BW - 16, hole.l + hole.w + 16)) : Math.max(16, Math.min(VW - BW - 16, hole.l + hole.w / 2 - BW / 2));
  return (<>
    {hole && <> {/* four panels around the spotlight: only the highlighted control can be pressed */}
      <div style={{ ...dim, left: 0, top: 0, right: 0, height: Math.max(0, hole.t) }} /><div style={{ ...dim, left: 0, top: hole.t + hole.h, right: 0, bottom: 0 }} />
      <div style={{ ...dim, left: 0, top: hole.t, width: Math.max(0, hole.l), height: hole.h }} /><div style={{ ...dim, left: hole.l + hole.w, top: hole.t, right: 0, height: hole.h }} />
      <div style={{ position: 'absolute', zIndex: 20, left: hole.l, top: hole.t, width: hole.w, height: hole.h, borderRadius: 14, border: '2px solid ' + C.warn, boxShadow: '0 0 18px rgba(255,195,90,.7)', pointerEvents: 'none', animation: 'tutpulse 1.2s ease-in-out infinite' }} /></>}
    {!hole && s.area && <div style={{ position: 'absolute', zIndex: 19, top: 0, bottom: 0, width: s.area === 'left' ? '40%' : '60%', [s.area === 'left' ? 'left' : 'right']: 0, border: '2px dashed rgba(255,195,90,.55)', background: 'rgba(255,195,90,.05)', pointerEvents: 'none' }} />}
    <div style={{ ...box, ...bubbleTop, ...(beside && s.area !== 'left' ? { width: Math.min(420, Math.round(VW * 0.4) - 28) } : {}), ...(bubbleLeft !== null ? { left: bubbleLeft } : { left: '50%', transform: 'translateX(-50%)' }) }}>
      <div style={{ display: 'flex', alignItems: 'baseline', marginBottom: 6 }}><span style={{ fontSize: 17, color: C.acc, flex: 1 }}>{s.t}</span><span style={{ fontSize: 11, color: C.dim }}>{i} / {S.length - 2}</span></div>
      <div>{T ? s.b : s.b.replace(/\bTap\b/g, 'Click').replace(/\btap\b/g, 'click')}</div>
      <div style={{ display: 'flex', alignItems: 'center', marginTop: 12, gap: 10 }}>{skip}<span style={{ flex: 1 }} />
        {s.ok ? <div onClick={next} style={btnS(true)}>{s.ok.toUpperCase()}</div> : stuck ? <div onClick={next} style={btnS(true)}>CONTINUE</div> : <span style={{ fontSize: 11, color: C.warn, letterSpacing: 1 }}>{hole && s.sel !== 'find-panel' ? (T ? 'TAP' : 'CLICK') + ' THE HIGHLIGHTED BUTTON' : 'DO IT TO CONTINUE'}</span>}</div>
    </div>
    <style>{'@keyframes tutpulse{0%,100%{opacity:1}50%{opacity:.45}}'}</style>
  </>);
}
function viewLink(eng) { const v = eng.view(), f = (x, d) => (+x).toFixed(d); // a link that opens the game exactly here, now
  const at = [v.id, f(v.lat, 5), f(v.lon, 5), f(v.alt, 1), f(v.head, 0), f(v.pitch, 0)].join(','), u = new URL(location.href); u.search = '?at=' + at + '&t=' + new Date(v.ms).toISOString().slice(0, 16) + 'Z'; u.hash = ''; return u.toString(); }
function openShared(eng) { if (typeof location === 'undefined') return; const p = new URLSearchParams(location.search), at = p.get('at'); if (!at) return; const a = at.split(','); if (a.length < 3) return;
  const id = isNaN(+a[0]) ? a.shift() : 'earth', [lat, lon, alt = 600, head = 0, pitch = -10] = a.map(Number); if (!isFinite(lat) || !isFinite(lon)) return;
  const go = () => { const tt = Date.parse(p.get('t') || ''); if (isFinite(tt)) eng.setWhen(tt); const f0 = eng.frame, place = () => { if (eng.frame < f0 + 2) return setTimeout(place, 50); eng.flyTo(id, lat, lon, alt, pitch, head); }; place(); }; // time first, then place once the Earth has turned to that moment
  setTimeout(go, 400); }
function Credits({ ui, onMore }) { // only what Cesium ion marks as must-stay-visible (its logo, the commercial-use note, Google's logo) plus Google's data line; the rest is under Data & credits
  if (!ui.city && !ui.osm && !ui.g3d) return null;
  const a = { color: 'inherit', textDecoration: 'none' }, h = 10;
  return <div style={{ position: 'absolute', left: '50%', bottom: 2, transform: 'translateX(-50%)', display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap', fontSize: 9, opacity: 0.6, pointerEvents: 'auto', textShadow: '0 0 3px #000', zIndex: 1, maxWidth: 'calc(100% - 8px)', overflow: 'hidden' }}>
    {(ui.osm || ui.g3d) && <a href="https://cesium.com" target="_blank" rel="noreferrer" style={a}><img src="https://assets.ion.cesium.com/ion-credit.png" alt="Cesium ion" style={{ height: h, display: 'block' }} /></a>}
    {ui.g3d && <img src="https://assets.ion.cesium.com/google-credit.png" alt="Google" style={{ height: h, display: 'block' }} />}
    {ui.g3d && <span style={{ maxWidth: ui.touch ? 120 : 260, overflow: 'hidden', textOverflow: 'ellipsis' }}>{ui.g3d}</span>}
    {(ui.osm || ui.g3d) && <a href="https://cesium.com/pricing/" target="_blank" rel="noreferrer" style={a}>Upgrade for commercial use.</a>}
    <span onClick={(e) => { e.stopPropagation(); onMore(); }} style={{ cursor: 'pointer', textDecoration: 'underline' }}>Data & credits</span>
  </div>;
}
const DATA = [ // shown under Menu > Data & credits
  ['Earth imagery', 'Sentinel-2 cloudless by EOX (Copernicus Sentinel data 2023)', 'CC BY-NC-SA 4.0'], ['Earth terrain', 'AWS Terrain Tiles (Mapzen Terrarium)', 'open data'],
  ['Night lights', 'NASA Black Marble (GIBS)', 'public'], ['Moon, Mars, Mercury', 'NASA Moon / Mars / Mercury Trek (LRO, Viking, MOLA, MESSENGER)', 'public'],
  ['Buildings worldwide', 'Cesium OSM Buildings via Cesium ion, © OpenStreetMap contributors', 'ODbL'], ['Photorealistic 3D cities', 'Google Photorealistic 3D Tiles via Cesium ion, © Google and data providers', 'Google terms'],
  ['Helsinki 3D model and aerial photo', 'City of Helsinki', 'CC BY 4.0'], ['Clouds and storms (live)', '© EUMETSAT, geostationary-ring IR 10.8 µm image', 'EUMETSAT data policy'], ['Clouds (daily photo)', 'NASA GIBS / Worldview, VIIRS on NOAA-20 and NOAA-21', 'public'], ['Milky Way', 'NASA/Goddard Space Flight Center Scientific Visualization Studio, Deep Star Maps 2020; Gaia DR2: ESA/Gaia/DPAC', 'public'], ['Jupiter', 'NASA/JPL/Space Science Institute, Cassini map PIA07782', 'public'], ['Io, Europa, Ganymede', 'NASA Trek (Galileo, Voyager; USGS)', 'public'], ['Moon and Mars close up', 'JAXA/SELENE Kaguya; NASA/JPL/MSSS/Murray Lab CTX mosaic', 'public, credit asked'], ['Space station 3D model', 'NASA 3D Resources', 'public'], ['Tropical storm names and tracks', 'GDACS (European Commission JRC and UN OCHA), tracks from JTWC and NOAA NHC', 'GDACS terms of use'],
  ['Weather on the ground (live)', 'Open-Meteo', 'CC BY 4.0'], ['Aurora (live)', 'NOAA SWPC OVATION', 'public'], ['ISS, Tiangong, Hubble (live)', 'CelesTrak', 'free to use'],
  ['Planets, moons, axis tilts', 'NASA/JPL (Standish; satellite mean elements), IAU WGCCRE', 'public'], ['Stars', 'HYG database v4.1', 'CC BY-SA'], ['Constellation lines', 'd3-celestial', 'BSD-3-Clause'],
];
function Overlay({ eng }) {
  const [data, setData] = useState(false), [shared, setShared] = useState(false), [info, setInfo] = useState(null), [peek, setPeek] = useState(null), [more, setMore] = useState(false), [timeOpen, setTimeOpen] = useState(false), [wxOpen, setWxOpen] = useState(false), [passOpen, setPassOpen] = useState(false), [ui, setUi] = useState(null), [list, setList] = useState(null), [menu, setMenu] = useState(false), [help, setHelp] = useState(false), [tours, setTours] = useState(false), [tut, setTut] = useState(() => { try { return /tutorial/.test(location.search) || (!localStorage.getItem(TUT_KEY) && !/headless|[?&]at=/.test(location.search)); } catch (e) { return false; } }), [find, setFind] = useState(null);
  useEffect(() => { const id = setInterval(() => { setUi(eng.ui); if (list) setList(eng.bodies()); }, 120); return () => clearInterval(id); }, [eng, list]);
  useEffect(() => { const k = (e) => { if (e.target && e.target.tagName === 'INPUT') { if (e.code === 'Escape') setFind(null); return; } if (e.code === 'Slash' || e.key === '/') { e.preventDefault(); openFind(); } else if (e.code === 'KeyT') { e.preventDefault(); openList(); } else if (e.code === 'KeyI') { eng.unlockMouse(); setList(null); setFind(null); setMenu(false); setInfo((x) => (x ? null : eng.ui.target)); } else if (e.code === 'KeyN') { eng.unlockMouse(); setList(null); setMenu(false); if (eng.ui.map.on) eng.mapClose(); else eng.mapOpen(); } else if (e.code === 'Escape') nav.current.shut(); };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); });
  const slide = useRef(null), placesRef = useRef(null), sysRef = useRef(null), pk = useRef({ t: null, c: false, h: 0 });
  useEffect(() => { if (!ui) return; const P = pk.current, show = (id) => { setPeek(id); clearTimeout(P.h); P.h = setTimeout(() => setPeek(null), 9000); };
    if (P.t !== null && ui.target !== P.t && !ui.bench && !ui.tour) show(ui.target); // a new target: what is it?
    else if (P.c && !ui.cruise && !ui.bench && !ui.tour) show(ui.target); // arrived
    P.t = ui.target; P.c = !!ui.cruise; }, [ui && ui.target, ui && ui.cruise]);
  const [leave, setLeave] = useState(false), nav = useRef({}), auto = !!(ui && ui.touch && (ui.tour || ui.auto || ui.cruise || ui.sky || ui.photo || ui.rate > 1));
  nav.current = { open: !!(list || menu || help || tours || data || info || passOpen || timeOpen || wxOpen || find !== null || (ui && (ui.map.on || ui.galaxy || ui.photo))), shut: () => { setList(null); setMenu(false); setHelp(false); setTours(false); setData(false); setInfo(null); setPassOpen(false); setTimeOpen(false); setWxOpen(false); setFind(null); if (ui.galaxy) eng.galaxyClose(); if (ui.map.on) eng.mapClose(); if (ui.photo) eng.act('KeyP'); } };
  useEffect(() => { const arm = () => { if (eng.ui.touch && !(history.state && history.state.game)) history.pushState({ game: 1 }, ''); }, pop = () => { if (!eng.ui.touch) return; if (nav.current.open) nav.current.shut(); else { setLeave(true); setTimeout(() => setLeave(false), 3000); } };
    window.addEventListener('pointerup', arm); window.addEventListener('popstate', pop); return () => { window.removeEventListener('pointerup', arm); window.removeEventListener('popstate', pop); }; }, [eng]);
  useEffect(() => { if (!auto || !navigator.wakeLock) return; let o = null, off = false; const get = () => { if (!document.hidden) navigator.wakeLock.request('screen').then((x) => { if (off) x.release(); else o = x; }).catch(() => {}); }; get(); document.addEventListener('visibilitychange', get); return () => { off = true; document.removeEventListener('visibilitychange', get); if (o) o.release(); }; }, [auto]);
  if (!ui) return null;
  if (sysRef.current !== ui.system) { sysRef.current = ui.system; placesRef.current = null; }
  function openFind() { eng.unlockMouse(); setMenu(false); setList(null); setInfo(null); setFind((f) => (f === null ? '' : null)); }
  function openList() { eng.unlockMouse(); setMenu(false); setFind(null); setList((l) => (l ? null : eng.bodies())); }
  const btn = (extra) => ({ ...panel, boxSizing: 'content-box', pointerEvents: 'auto', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 2, cursor: 'pointer',
    font: '600 11px ui-monospace,Consolas,monospace', letterSpacing: 1, userSelect: 'none', WebkitUserSelect: 'none', touchAction: 'none', ...extra });
  const hold = (code) => ({ onPointerDown: (e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); slide.current = [e.clientX, e.clientY, e.pointerId]; eng.hold(code, 1, e.timeStamp); },
    onPointerMove: (e) => { const p = slide.current; if (!p || p[2] !== e.pointerId) return; eng.slide(e.clientX - p[0], e.clientY - p[1], e.timeStamp); p[0] = e.clientX; p[1] = e.clientY; }, // the finger that pressed last steers
    onPointerUp: () => { slide.current = null; eng.hold(code, 0); }, onPointerCancel: () => { slide.current = null; eng.hold(code, 0); }, onContextMenu: (e) => e.preventDefault() });
  const tap = (fn) => ({ onClick: (e) => { e.stopPropagation(); fn(); } });
  const round = (d, on, x) => btn({ width: d, height: d, borderRadius: '50%', ...(on ? { borderColor: C.warn, color: C.warn, background: 'rgba(60,40,5,.7)' } : {}), ...x });
  const mapOut = ui.map.on || ui.map.a > 0.02 || ui.warp || !!ui.galaxy;
  if (ui.photo && !mapOut) { // photo mode: clean view, two faint buttons only
    const pb = (x) => ({ ...panel, pointerEvents: 'auto', cursor: 'pointer', width: 44, height: 44, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', opacity: 0.35, ...x });
    const snap = () => eng.capture().then((u) => { const a = document.createElement('a'); a.href = u; a.download = 'spacetrotter-' + Date.now() + '.png'; a.click(); });
    return (<div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', color: C.fg }}><Credits ui={ui} onMore={() => setData(true)} />
      <div style={{ position: 'absolute', top: 12, right: 12, display: 'flex', gap: 8 }}>
        <div {...tap(snap)} style={pb()} title="Save picture"><Ico n="save" s={20} /></div>
        <div {...tap(() => eng.act('KeyP'))} style={pb()} title="Exit photo mode (P)"><Ico n="close" s={20} /></div>
      </div>
      {ui.sky && <div style={{ ...panel, pointerEvents: 'auto', position: 'absolute', left: '50%', bottom: ui.touch ? 22 : 16, transform: 'translateX(-50%)', display: 'flex', alignItems: 'center', gap: 10, padding: '6px 8px 6px 14px', opacity: 0.8, whiteSpace: 'nowrap', maxWidth: 'calc(100% - 24px)' }}>
        <span style={{ fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis' }}><span style={{ color: C.acc }}>{ui.sky.name}</span><span style={{ color: C.dim }}> · {ui.sky.site.split(',')[0]}</span></span>
        <div {...tap(() => eng.skyEnd())} style={{ ...panel, cursor: 'pointer', padding: '11px 10px', fontSize: 11, letterSpacing: 1 }}>BACK TO TODAY</div></div>}</div>); }
  const cruiseLbl = ui.cruise ? 'STOP' : ui.charging ? 'CANCEL' : ui.canCruise ? 'CRUISE' : 'GO TO…', canGo = ui.cruise || ui.charging || ui.canCruise; // at the target: the big button offers the next one (it said CLOSE and only beeped)
  const rows = list ? list.filter((b) => b.type !== 'star' || true) : null;
  const depth = (b) => (b.type === 'star' ? 0 : b.parent && list.find((x) => x.id === b.parent).type !== 'star' ? 2 : 1);
  const order = rows ? (() => { const out = [], kids = (pid) => rows.filter((b) => b.parent === pid); const walk = (b) => { out.push(b); kids(b.id).forEach(walk); }; rows.filter((b) => !b.parent).forEach(walk); return out; })() : null;
  const dot = (b) => { const c = b.color ? 'rgb(' + b.color.map((v) => Math.round(Math.min(1, Math.pow(v, 0.6)) * 255)).join(',') + ')' : b.type === 'station' ? '#8cf' : '#ddd';
    return <span style={{ width: b.type === 'station' ? 10 : 14 - depth(b) * 2, height: b.type === 'station' ? 10 : 14 - depth(b) * 2, borderRadius: b.type === 'station' ? 2 : '50%', background: c, boxShadow: '0 0 6px ' + c, flex: 'none' }} />; };
  const sec = (t) => <div style={{ padding: '10px 14px 2px', fontSize: 11, color: C.dim, letterSpacing: 2 }}>{t}</div>;
  const item = (icon, label, on, fn) => <div {...tap(fn)} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '11px 14px', borderRadius: 10, cursor: 'pointer', color: on ? C.acc : C.fg, background: on ? 'rgba(80,255,190,.08)' : 'transparent' }}><Ico n={icon} s={20} /><span>{label}</span></div>;
  return (
    <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', font: '14px ui-monospace,Consolas,monospace', color: C.fg }}>
      <style>{'.hit{position:relative}.hit::after{content:"";position:absolute;inset:-10px}'}</style>
      <Credits ui={ui} onMore={() => setData(true)} />
      {/* target chip + menu (top right) */}
      <div style={{ position: 'absolute', top: 12, right: 12, display: mapOut ? 'none' : 'flex', gap: ui.narrow ? 6 : 8, alignItems: 'stretch' }}>
        <div data-tut="target" {...tap(openList)} style={btn({ flexDirection: 'row', gap: 10, padding: ui.narrow ? '8px' : '8px 14px', minHeight: 48, alignItems: 'center', borderColor: 'rgba(125,255,200,.55)' })} title="Choose target (T)">
          {!ui.narrow && <span style={{ color: C.acc }}><Ico n="tgt" s={22} /></span>}
          <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', lineHeight: 1.15 }}>
            <span style={{ fontSize: 11, color: C.dim }}>TARGET  ▾</span>
            <span style={{ fontSize: 16, color: C.acc, letterSpacing: 0.5, ...(ui.narrow ? { maxWidth: 'calc(100vw - 270px)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } : {}) }}>{ui.name}</span>
            <span style={{ fontSize: 11, color: C.dim, letterSpacing: 0, whiteSpace: 'nowrap' }}>{fmtD(ui.dist)}</span>
          </span>
        </div>
        <div data-tut="tours" {...tap(() => { eng.unlockMouse(); setMenu(false); setList(null); setFind(null); setTours(!tours); })} style={btn({ width: ui.narrow ? 50 : 56, minHeight: 48, fontSize: 11, ...(ui.tour ? { borderColor: C.warn, color: C.warn } : {}) })} title="Guided tours"><Ico n="tour" s={22} />TOURS</div>
        <div data-tut="find" {...tap(openFind)} style={btn({ width: ui.narrow ? 50 : 56, minHeight: 48, fontSize: 11 })} title="Search places (/)"><Ico n="find" s={22} />FIND</div>
        <div data-tut="map" {...tap(() => { eng.unlockMouse(); setList(null); setMenu(false); setFind(null); eng.mapOpen(); })} style={btn({ width: ui.narrow ? 50 : 56, minHeight: 48, fontSize: 11 })} title="System map (N)"><Ico n="map" s={22} />MAP</div>
        <div data-tut="menu" {...tap(() => { eng.unlockMouse(); setList(null); setFind(null); setMenu(!menu); })} style={btn({ width: ui.narrow ? 46 : 52, minHeight: 48 })} title="Menu"><Ico n={menu ? 'close' : 'menu'} /></div>
      </div>
      {/* menu */}
      {menu && <div style={{ ...panel, pointerEvents: 'auto', position: 'absolute', zIndex: 5, top: ptop(), right: lowScr() ? 76 : 12, width: 250, padding: 6, maxHeight: pmax(ptop()), overflowY: 'auto' }}>
        {ui.touch && document.fullscreenEnabled && item('full', document.fullscreenElement ? 'Leave full screen' : 'Full screen', !!document.fullscreenElement, () => { eng.act('Full'); setMenu(false); })}
        {item('share', shared ? 'Link copied!' : 'Share this view', !!shared, () => { const u = viewLink(eng); const done = () => { setShared(true); setTimeout(() => setShared(false), 2500); }; if (navigator.share && ui.touch) navigator.share({ title: 'SpaceTrotter', url: u }).then(done, () => {}); else navigator.clipboard.writeText(u).then(done, () => prompt('Copy this link', u)); })}
        {item('cam', 'Photo mode', false, () => { eng.act('KeyP'); setMenu(false); })}
        {item('pass', 'Explorer passport', passOpen, () => { setPassOpen(true); setMenu(false); })}
        {sec('FLYING')}
        {item('stick', 'Controls: how to fly', help, () => { setHelp(!help); setMenu(false); })}
        {item('look', 'Look speed: ' + { 0.6: 'slow', 1: 'normal', 1.6: 'fast' }[eng.mine.look], false, () => eng.setMine({ look: { 0.6: 1, 1: 1.6, 1.6: 0.6 }[eng.mine.look] }))}
        {item('flip', 'Up and down: ' + (eng.mine.flip ? 'flipped' : 'normal'), eng.mine.flip, () => eng.setMine({ flip: !eng.mine.flip }))}
        {item(ui.sound ? 'snd' : 'mute', ui.sound ? 'Sound: on' : 'Sound: off', ui.sound, () => eng.act('KeyM'))}
        {sec('PICTURE')}
        {item('city', (ui.world3d ? '3D buildings: ' : '3D buildings (Helsinki): ') + (ui.buildings ? 'on' : 'off'), ui.buildings, () => eng.cityToggle())}
        {item('photo3', 'Photo cities: ' + (ui.ionDown ? 'paused (monthly data limit)' : ui.photo3d ? 'on' : 'off'), ui.photo3d && !ui.ionDown, () => eng.g3dToggle())}
        {item('sun', 'Shadows: ' + (ui.shadows ? 'on' : 'off'), ui.shadows, () => eng.shadowToggle())}
        {item('con', 'Constellations: ' + ['auto (night sky)', 'always', 'off'][ui.con || 0], ui.con !== 2, () => eng.act('KeyC'))}
        {!ui.touch && item('full', document.fullscreenElement ? 'Leave full screen' : 'Full screen', !!document.fullscreenElement, () => { eng.act('Full'); setMenu(false); })}
        {sec('HELP')}
        {item('again', 'Replay tutorial', false, () => { setMenu(false); setTut(true); })}
        {item('info', 'Data & credits', data, () => { setMenu(false); setData(true); })}
        <div {...tap(() => setMore(!more))} style={{ padding: '14px 14px 12px', fontSize: 12, color: C.dim, letterSpacing: 2, cursor: 'pointer' }}>{more ? '▾' : '▸'} MORE</div>
        {more && <>
        {location.protocol !== 'file:' && item('save', 'Download game file (play offline / share)', false, () => { const a = document.createElement('a'); a.href = 'spacetrotter.html'; a.download = 'spacetrotter.html'; document.body.appendChild(a); a.click(); a.remove(); setMenu(false); })}
        {item('stats', 'Performance stats', ui.stats, () => eng.act('KeyG'))}
        {item('bench', ui.bench ? 'Stop benchmark' : 'Run benchmark', ui.bench, () => { eng.act('KeyB'); setMenu(false); })}
        </>}
        <div style={{ padding: '6px 14px 4px', fontSize: 11, color: C.dim }}>Version {typeof __BUILD__ !== 'undefined' ? __BUILD__ : 'dev'}</div>
      </div>}
      {/* target list */}
      {list && <div style={{ ...panel, pointerEvents: 'auto', position: 'absolute', zIndex: 5, top: ptop(), right: 12, bottom: 12, width: 'min(340px, calc(100% - 24px))', display: 'flex', flexDirection: 'column' }}>
        <div style={{ display: 'flex', alignItems: 'center', padding: '12px 14px', borderBottom: '1px solid ' + C.line }}>
          <span style={{ flex: 1, letterSpacing: 1 }}>CHOOSE TARGET</span><span {...tap(() => setList(null))} className="hit" style={{ cursor: 'pointer', display: 'flex' }}><Ico n="close" s={22} /></span></div>
        <div style={{ overflowY: 'auto', padding: 6, WebkitOverflowScrolling: 'touch' }}>
          {order.map((b) => { const on = b.id === ui.target; return (
            <div key={b.id} data-tut={'body-' + b.id} {...tap(() => { eng.setTarget(b.id); setList(null); })} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 10px 10px ' + (10 + depth(b) * 18) + 'px', borderRadius: 10, cursor: 'pointer', background: on ? 'rgba(80,255,190,.12)' : 'transparent', border: on ? '1px solid rgba(125,255,200,.5)' : '1px solid transparent' }}>
              {dot(b)}
              <span style={{ flex: 1, display: 'flex', flexDirection: 'column', lineHeight: 1.2 }}>
                <span style={{ color: on ? C.acc : C.fg, fontSize: depth(b) > 1 ? 13 : 15 }}>{b.name}</span>
                <span style={{ color: C.dim, fontSize: 11, whiteSpace: 'nowrap' }}>{TYPE_LBL[b.type]}{b.found && <span style={{ color: C.acc }}> · visited</span>}</span></span>
              <span style={{ color: C.dim, fontSize: 12, whiteSpace: 'nowrap' }}>{fmtD(b.dist)}</span>
              <span {...tap(() => { setList(null); setInfo(b.id); })} title="About" className="hit" style={{ marginLeft: 4, width: 26, height: 26, flex: 'none', borderRadius: 13, border: '1px solid ' + C.line, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13, color: C.acc, fontStyle: 'italic', fontFamily: 'Georgia,serif' }}>i</span></div>); })}
        </div>
        <div style={{ padding: '8px 14px', fontSize: 11, color: C.dim, borderTop: '1px solid ' + C.line }}>Tip: you can also tap / click a planet on screen</div>
      </div>}
      {/* place search */}
      {ui.sky && !mapOut && <div style={{ ...panel, pointerEvents: 'auto', position: 'absolute', zIndex: 4, left: '50%', top: ui.narrow ? 134 : 84, transform: 'translateX(-50%)', width: 'min(460px, calc(100% - 24px))', padding: '10px 14px', display: 'flex', alignItems: 'center', gap: 12, borderColor: 'rgba(160,190,255,.6)' }}>
        <span style={{ flex: 1, lineHeight: 1.35 }}><span style={{ color: C.acc, fontSize: 14 }}>{ui.sky.name}</span><br /><span style={{ fontSize: 11, color: C.dim }}>{ui.sky.phase === 'fly' ? 'Flying to ' + ui.sky.site + ' for the night of ' + ui.sky.when : 'Night sky over ' + ui.sky.site + ' · ' + ui.sky.when}</span></span>
        <div {...tap(() => eng.skyEnd())} style={{ ...panel, cursor: 'pointer', padding: '12px', fontSize: 12, letterSpacing: 1, whiteSpace: 'nowrap' }}>BACK TO TODAY</div></div>}
      {passOpen && !mapOut && <PassportPanel eng={eng} onClose={() => setPassOpen(false)} />}
      {!mapOut && <div style={{ position: 'absolute', left: 12, top: ui.narrow ? 80 : 12, display: 'flex', gap: 8, pointerEvents: 'none' }}>
        <TimeChip eng={eng} ui={ui} open={timeOpen} onTap={() => { eng.unlockMouse(); setMenu(false); setWxOpen(false); setTimeOpen(!timeOpen); }} />
        <WxChip eng={eng} open={wxOpen} onTap={() => { eng.unlockMouse(); setMenu(false); setTimeOpen(false); setWxOpen(!wxOpen); }} /></div>}
      {timeOpen && !mapOut && <TimePanel eng={eng} ui={ui} onClose={() => setTimeOpen(false)} />}
      {wxOpen && !mapOut && <WxPanel eng={eng} ui={ui} onClose={() => setWxOpen(false)} />}
      {info && !mapOut && (typeof info === 'string' ? <InfoPanel eng={eng} id={info} onClose={() => setInfo(null)} onFind={openFind} onPlace={(k) => setInfo({ p: k })} />
        : info.p !== undefined ? <PlaceInfo eng={eng} k={info.p} onClose={() => setInfo(null)} /> : <ConInfo eng={eng} i={info.c} onClose={() => setInfo(null)} />)}
      {peek && !info && !list && !find && !mapOut && !ui.tour && !ui.wsel && !timeOpen && !wxOpen && <Peek eng={eng} ui={ui} id={peek} onAbout={() => { eng.unlockMouse(); setInfo(peek); setPeek(null); }} onClose={() => setPeek(null)} />}
      {find !== null && <FindPanel eng={eng} ui={ui} q={find} setQ={setFind} onClose={() => setFind(null)} cache={placesRef} onInfo={(x) => { eng.unlockMouse(); setInfo(x); }} />}
      {tours && !mapOut && <div style={{ ...panel, pointerEvents: 'auto', position: 'absolute', zIndex: 5, top: ptop(), right: 12, width: 'min(360px, calc(100% - 24px))', maxHeight: pmax(ptop()), display: 'flex', flexDirection: 'column' }}>
        <div style={{ display: 'flex', alignItems: 'center', padding: '12px 14px', borderBottom: '1px solid ' + C.line }}><span style={{ flex: 1, letterSpacing: 1 }}>GUIDED TOURS</span><span {...tap(() => setTours(false))} className="hit" style={{ cursor: 'pointer', display: 'flex' }}><Ico n="close" s={22} /></span></div>
        <div style={{ overflowY: 'auto', padding: 6 }}>
          {!ui.inSol && <div style={{ padding: 12, color: C.warn, fontSize: 13 }}>Tours start in the Solar System. Warp to Sol first (FIND, then type Sol).</div>}
          {ui.inSol && eng.tours().map((T) => <div key={T.k} {...tap(() => { eng.tourStart(T.k); setTours(false); })} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: 10, borderRadius: 10, cursor: 'pointer' }}>
            <span style={{ flex: 1, display: 'flex', flexDirection: 'column', lineHeight: 1.25 }}><span style={{ fontSize: 15 }}>{T.name}</span><span style={{ color: C.dim, fontSize: 12 }}>{T.desc} {T.n} stops.</span></span>
            <span style={{ color: C.warn, fontSize: 11, letterSpacing: 1 }}>START</span></div>)}
        </div>
        <div style={{ padding: '8px 14px', fontSize: 11, color: C.dim, borderTop: '1px solid ' + C.line }}>The ship flies itself between stops. Touch thrust any time to look around on your own.</div>
      </div>}
      {ui.tour && !mapOut && !ui.photo && <div style={{ ...panel, pointerEvents: 'auto', position: 'absolute', zIndex: 4, left: '50%', ...(ui.narrow ? { top: 134 } : { bottom: lowScr() ? 12 : ui.touch ? 104 : ui.keysH || 16 }), transform: 'translateX(-50%)', width: ui.touch && window.innerWidth >= 600 ? 'max(300px, min(500px, calc(100% - 420px)))' : 'min(500px, calc(100% - 24px))', padding: '12px 14px', borderColor: 'rgba(255,195,90,.6)' }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}><span style={{ fontSize: 11, color: C.warn, letterSpacing: 1 }}>{ui.tour.name.toUpperCase()}</span><span style={{ flex: 1 }} /><span style={{ fontSize: 11, color: C.dim }}>{ui.tour.i + 1} / {ui.tour.n}</span></div>
        <div style={{ fontSize: 19, color: C.acc, margin: '2px 0 4px' }}>{ui.tour.title}</div>
        <div style={{ fontSize: 13, lineHeight: 1.4, opacity: 0.9, minHeight: 36 }}>{ui.tour.arrived ? ui.tour.text : 'On the way...' + (ui.narrow && ui.touch && ui.auto ? ' Push the stick to take over.' : '')}</div>
        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
          {ui.tour.i > 0 && <div {...tap(() => eng.tourStep(-1))} style={{ ...panel, cursor: 'pointer', padding: '12px', fontSize: 12, letterSpacing: 1 }}>BACK</div>}
          <div {...tap(() => eng.tourStep(1))} style={{ ...panel, cursor: 'pointer', padding: '12px 14px', fontSize: 12, letterSpacing: 1, borderColor: C.warn, color: C.warn }}>{ui.tour.i + 1 < ui.tour.n ? 'NEXT STOP' : 'FINISH'}</div>
          <span style={{ flex: 1 }} /><div {...tap(() => eng.tourStop())} style={{ ...panel, cursor: 'pointer', padding: '12px', fontSize: 12, letterSpacing: 1 }}>EXIT TOUR</div>
        </div></div>}
      {tut && <Tutorial ui={ui} st={{ list: !!list, find: find !== null, tours, menu }} eng={eng} onClose={() => setTut(false)} setTours={setTours} setMenu={setMenu} />}
      {ui.auto && !mapOut && !(ui.narrow && ui.tour) && <div style={{ ...panel, position: 'absolute', left: '50%', top: ui.narrow ? (ui.sky ? 244 : 212) : 84, transform: 'translateX(-50%)', padding: '8px 14px', fontSize: 12, lineHeight: 1.4, color: C.warn, borderColor: C.warn, width: 'max-content', maxWidth: 'calc(100% - 24px)', textAlign: 'center' }}>AUTOPILOT › {ui.auto}<span style={{ color: C.fg }}> · {ui.touch ? 'push the stick' : 'press W, A, S or D'} to take over</span></div>}
      {ui.wsel && !mapOut && <div style={{ ...panel, pointerEvents: 'auto', position: 'absolute', zIndex: 4, left: '50%', bottom: lowScr() ? 12 : ui.touch ? 130 : ui.keysH || 16, transform: 'translateX(-50%)', width: 'min(440px, calc(100% - 24px))', padding: '14px 16px' }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}><span style={{ fontSize: 20, color: C.warn }}>{ui.wsel.name}</span><span style={{ color: C.dim, fontSize: 12 }}>Star</span><span style={{ flex: 1 }} /><span style={{ color: C.dim, fontSize: 13 }}>{ui.wsel.ly.toFixed(1)} light-years</span></div>
        <div style={{ fontSize: 13, margin: '8px 0 12px', opacity: 0.85 }}>{ui.wsel.fact} {ui.wsel.known ? 'Its known planets are modelled from real data.' : 'Its planets are generated.'}</div>
        <div style={{ display: 'flex', gap: 8 }}>
          <div {...tap(() => eng.warpTo(ui.wsel.k))} style={{ ...panel, cursor: 'pointer', padding: '10px 16px', borderColor: C.warn, color: C.warn, display: 'flex', alignItems: 'center', gap: 8, font: '600 13px ui-monospace,Consolas,monospace', letterSpacing: 1 }}><Ico n="cruise" s={18} />WARP</div>
          <span style={{ flex: 1 }} /><div {...tap(() => eng.clearWarpSel())} style={{ ...panel, cursor: 'pointer', padding: 10, display: 'flex' }}><Ico n="close" s={16} /></div></div></div>}
      {leave && <div style={{ ...panel, position: 'absolute', zIndex: 8, left: '50%', bottom: '46%', transform: 'translateX(-50%)', padding: '12px 18px', fontSize: 14, whiteSpace: 'nowrap' }}>Press back again to leave</div>}
      {/* controls help */}
      {data && <div {...tap(() => setData(false))} style={{ ...panel, pointerEvents: 'auto', position: 'absolute', zIndex: 7, left: '50%', top: '50%', transform: 'translate(-50%,-50%)', width: 'min(560px, calc(100% - 24px))', maxHeight: 'calc(100% - 40px)', overflowY: 'auto', padding: '14px 18px', fontSize: 12, lineHeight: 1.45 }}>
        <div style={{ display: 'flex', alignItems: 'center', marginBottom: 8 }}><span style={{ flex: 1, color: C.acc, letterSpacing: 2, fontSize: 15 }}>DATA & CREDITS</span><Ico n="close" s={18} /></div>
        <div style={{ marginBottom: 12, padding: '9px 11px', borderRadius: 10, border: '1px solid rgba(120,200,255,.25)' }}><span style={{ color: C.warn }}>Real numbers, smaller model.</span> Heights, speeds and distances on the screen are the real ones. The model is smaller: every world 5.3 times, and the space between them even more, so a trip takes seconds and not months. Mountains are drawn 2 times higher than they are on Earth and Mars and 1.5 times on the Moon, so you can see them from above.</div>
        <div style={{ color: C.dim, marginBottom: 8 }}>Everything you see is open or public data, streamed while you fly. Thank you to all of these:</div>
        {DATA.map(([w, src, lic]) => <div key={w} style={{ display: 'flex', gap: 10, padding: '5px 0', borderBottom: '1px solid rgba(120,200,255,.08)' }}><span style={{ width: ui.narrow ? 100 : 150, flex: 'none', color: C.dim }}>{w}</span><span style={{ flex: 1 }}>{src}</span><span style={{ color: C.dim, fontSize: 11, flex: 'none', maxWidth: 80, textAlign: 'right' }}>{lic}</span></div>)}
        <div style={{ color: C.dim, marginTop: 10, fontSize: 11 }}>3D tiles are streamed through Cesium ion (community plan). <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer" style={{ color: C.acc }}>OpenStreetMap copyright</a> · <a href="https://github.com/Kmatiq/SpaceTrotter" target="_blank" rel="noreferrer" style={{ color: C.acc }}>Source and full list on GitHub</a></div>
      </div>}
      {help && <div {...tap(() => setHelp(false))} style={{ ...panel, boxSizing: 'border-box', pointerEvents: 'auto', position: 'absolute', zIndex: 7, left: '50%', top: '50%', transform: 'translate(-50%,-50%)', padding: '14px 18px', width: 'min(520px, calc(100% - 24px))', maxHeight: 'calc(100% - 16px)', overflowY: 'auto', lineHeight: 1.45, fontSize: 13 }}>
        <div style={{ display: 'flex', alignItems: 'center', marginBottom: 6 }}><b style={{ flex: 1, color: C.acc, letterSpacing: 1 }}>HOW TO FLY</b><Ico n="close" s={20} /></div>
        {(ui.touch ? [['Left thumb', 'fly: push the stick, anywhere on the left side'], ['Right thumb', 'look: drag, slowly to aim, quickly to turn round'], ['BOOST, UP, DOWN', 'hold, and slide the same thumb to steer'], ['Round arrows', 'hold to roll'], ['Tap a world or star', 'make it your target'], ['GO TO… / CRUISE', 'pick a world, then fly there by itself; STOP to drop out'], ['FIND', 'any city, mountain, crater or star, flown for you'], ['MAP, TOURS', 'the live map; guided trips'], ['Menu', 'look speed, up/down flipped, sound, full screen']]
          : [['W S, A D', 'forward and back, left and right'], ['Mouse', 'look (click first; Esc frees the mouse)'], ['Space, X', 'up, down'], ['Q, E', 'roll'], ['Shift', 'boost, builds up while you hold it'], ['T, Tab', 'choose a target, next target'], ['F', 'cruise to the target, again to stop'], ['/ and N', 'find a place, map'], ['Y, K', 'time speed, stop time'], ['P, C, M', 'photo mode, constellations, sound'], ['I, G, B, H', 'about the target, stats, benchmark, hint bar']]).map(([k, t]) => <div key={k} style={{ display: 'flex', gap: 10, padding: '4px 0', borderBottom: '1px solid rgba(120,200,255,.08)' }}><span style={{ width: 128, flex: 'none', color: C.warn }}>{k}</span><span>{t}</span></div>)}
        <div style={{ color: C.dim, fontSize: 11, marginTop: 8 }}>{ui.touch ? 'Tap' : 'Click'} to close</div></div>}
      {ui.map.on && <MapUI eng={eng} m={ui.map} sysName={ui.system} date={ui.date} onInfo={(id) => setInfo(id)} />}
      {ui.galaxy && <GalaxyUI eng={eng} gv={ui.galaxy} wsel={ui.wsel} />}
      {/* touch action cluster */}
      {ui.touch && !mapOut && <>
        <div data-tut="cruise" {...tap(() => (canGo ? eng.act('KeyF') : openList()))} style={round(80, ui.cruise || ui.charging, { position: 'absolute', right: 16, bottom: 20, fontSize: 11 })}>
          <Ico n={ui.cruise || ui.charging ? 'stop' : canGo ? 'cruise' : 'tgt'} s={26} />{cruiseLbl}</div>
        <div {...hold('ShiftLeft')} style={round(58, false, { position: 'absolute', right: 108, bottom: 22, fontSize: 11 })}><Ico n="boost" s={22} />BOOST</div>
        <div {...hold('Space')} style={round(52, false, { position: 'absolute', right: 30, bottom: 178, fontSize: 11 })}><Ico n="up" s={22} />UP</div>
        <div {...hold('KeyX')} style={round(52, false, { position: 'absolute', right: 30, bottom: 116, fontSize: 11 })}><Ico n="down" s={22} />DOWN</div>
        <div {...hold('KeyQ')} style={round(44, false, { position: 'absolute', ...(lowScr() ? { right: 98, bottom: 182 } : { left: 18, bottom: 196 }), fontSize: 11 })}><Ico n="rl" s={20} /></div>
        <div {...hold('KeyE')} style={round(44, false, { position: 'absolute', ...(lowScr() ? { right: 98, bottom: 120 } : { left: 146, bottom: 196 }), fontSize: 11 })}><Ico n="rr" s={20} /></div>
      </>}
    </div>);
}

export default function SpaceTrotter({ systemId = 'sol', onReady, style, offscreen = false, renderScale = 0 }) {
  const ref = useRef(null), eng = useRef(null), [err, setErr] = useState(null), [api, setApi] = useState(null);
  useEffect(() => {
    let dead = false, e = null;
    createEngine(ref.current, systemId, { offscreen, renderScale }).then((x) => { if (dead) return x.destroy(); eng.current = e = x; setApi(x); onReady && onReady(x); openShared(x); }).catch((x) => setErr(String((x && x.message) || x)));
    return () => { dead = true; eng.current = null; e && e.destroy(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { eng.current && eng.current.switchStarSystem(systemId); }, [systemId]); // V2 interstellar hook
  if (err) { const noGpu = /WebGPU/i.test(err); // a friendly page instead of a raw error
    return <div style={{ color: '#cfe', font: '15px/1.55 ui-monospace, monospace', background: 'radial-gradient(ellipse at 50% 30%, #12202e, #000 70%)', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, boxSizing: 'border-box' }}>
      <div style={{ maxWidth: 520, border: '1px solid rgba(120,220,200,.35)', borderRadius: 14, padding: '22px 24px', background: 'rgba(5,12,20,.85)' }}>
        <div style={{ fontSize: 26, letterSpacing: 4, color: '#6fe0c0' }}>SPACETROTTER</div>
        <div style={{ fontSize: 12, letterSpacing: 2, color: '#f2b45a', margin: '4px 0 16px' }}>EXPLORE THE REAL SOLAR SYSTEM</div>
        {noGpu ? <>
          <p style={{ margin: '0 0 10px' }}>This browser can't run SpaceTrotter yet: it needs <b>WebGPU</b> for its 3D graphics.</p>
          <p style={{ margin: '0 0 6px' }}>It works in:</p>
          <ul style={{ margin: '0 0 12px', paddingLeft: 20 }}><li>Chrome or Edge (Windows, Mac, Linux, ChromeOS)</li><li>Chrome on Android (recent phones and tablets)</li><li>Safari 26 or newer (Mac, iPhone, iPad)</li></ul>
          <p style={{ margin: 0, opacity: 0.75, fontSize: 13 }}>Firefox is rolling out WebGPU (Windows first): if yours can't run it yet, please open this page in one of the browsers above.</p></>
          : <><p style={{ margin: '0 0 10px' }}>Something went wrong while starting the 3D engine.</p><p style={{ margin: 0, opacity: 0.7, fontSize: 13 }}>{err}</p><p style={{ margin: '10px 0 0', fontSize: 13 }}>Reloading the page often helps.</p></>}
      </div></div>; }
  return (<div style={{ position: 'relative', width: '100%', height: '100%', overflow: 'hidden', background: '#000', ...style }}>
    <canvas ref={ref} tabIndex={0} style={{ width: '100%', height: '100%', display: 'block', outline: 'none', cursor: 'crosshair', touchAction: 'none', userSelect: 'none', WebkitUserSelect: 'none' }} />
    {api && <Overlay eng={api} />}</div>);
}

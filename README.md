# Ride a bike through Kendall Square

Fly over Cambridge, land on a bike and ride anywhere around Kendall Square. Modelled on
[Ride a bike through New York](https://bikenyc.netlify.app); the code and art here are new, the map is Kendall's own.

    npm install
    npm run dev      # play
    npm run build    # makes dist/, ready for any static host

## The map

`public/data/kendall.json` is made from open data and is checked in. To make it again:

    npm run fetch    # downloads into data/raw (not checked in)
    python3 -m venv data/raw/venv && data/raw/venv/bin/pip install shapely numpy fiona pyproj
    data/raw/venv/bin/python tools/models.py       # the surveyed 3D buildings near the T
    data/raw/venv/bin/python tools/build_map.py

It covers Mass Ave to Charles Circle and the Boston shore to O'Brien Highway. The box and the list of places
to fly to are near the top and the end of `tools/build_map.py`.

- Streets, building parts, trees, signals, docks: © OpenStreetMap contributors, ODbL 1.0. The map file is offered under the same licence.
- Bridge and underpass heights are judged from clearances, not surveyed; they are set in `tools/build_map.py` under "bridges and underpasses".
- Building shapes within 260 m of the T: the city's [3D model](https://www.cambridgema.gov/GIS/3D/3ddata) (CyberCity 3D, from 2010 to 2021 flights), published "as is" with no licence named. `REACH` in `tools/models.py` sets how far they go.
- Kerbs, sidewalks, building heights, street trees: City of Cambridge GIS, PDDL 1.0.

## Code

| File | What it does |
| --- | --- |
| `src/map.js` | reads the map; walls, streets and floor for everything else |
| `src/city.js` | ground, water, buildings, paint |
| `src/surface.js` | brick, concrete and asphalt pictures, soft shade, window reflections |
| `src/bridges.js` | bridges, viaducts, underpasses, stations, trains |
| `src/landmarks.js` | MIT buildings modelled by hand |
| `src/street.js` | trees, lamps, signals, parked cars, docks |
| `src/traffic.js` | moving cars and people |
| `src/bike.js` | riding, collisions, the view |
| `src/sky.js`, `src/sound.js`, `src/shapes.js` | light, sound, models |
| `src/main.js` | the overview, controls and main loop |

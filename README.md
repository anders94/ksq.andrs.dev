# Ride a bike through Kendall / MIT

Fly over Cambridge, land on a bike and ride anywhere around Kendall Square and the whole MIT campus. Modelled on
[Ride a bike through New York](https://bikenyc.netlify.app); the code and art here are new, the map is Cambridge's own.

    npm install
    npm run dev      # play
    npm run build    # makes dist/, ready for any static host

## The map

`public/data/kendall.json` is made from open data and is checked in. To make it again:

    npm run fetch    # downloads into data/raw (not checked in)
    python3 -m venv data/raw/venv && data/raw/venv/bin/pip install shapely numpy fiona pyproj
    data/raw/venv/bin/python tools/models.py       # the surveyed 3D buildings
    data/raw/venv/bin/python tools/build_map.py

It covers the BU Bridge to Charles Circle and the Boston shore to Central Square and O'Brien Highway, about 3.6 by 2.3 km: all of MIT and a little beyond. Streets that go on past the edge are cut there. The box and the list of places
to fly to are near the top and the end of `tools/build_map.py`.

- Streets, building parts, trees, signals, docks: © OpenStreetMap contributors, ODbL 1.0. The map file is offered under the same licence.
- Bridge and underpass heights are judged from clearances, not surveyed; they are set in `tools/build_map.py` under "bridges and underpasses".
- What buildings along the main streets are made of, their colours and their floors were judged by eye from street photos; they are listed in `tools/looks.json`. Buildings that nobody has looked at get the same mix, by size. An `edge` there sets how far a cornice stands out, and a `base` gives the ground floor another material.
- Most building shapes in Cambridge: the city's [3D model](https://www.cambridgema.gov/GIS/3D/3ddata) (CyberCity 3D, from 2010 to 2021 flights), published "as is" with no licence named.
- Streets are drawn level, so `tools/models.py` brings down buildings the survey starts above them (MIT Sloan stands 3.3 m up), and turns round walls that face into their own building. Openings over 2.6 m, such as skybridges and passages, are left.
- Shops and mapped entrances: OpenStreetMap, so the names are real but the look of each front is made up. Most house doors are guessed: one each, facing the nearest street.
- West of Mass Ave the shops and the small things OpenStreetMap knows are still missing: its server could not be reached when the map was widened. `npm run fetch`, then `build_map.py`, `things.py` and `photos_bake.py join`, fills them in.
- Kerbs, sidewalks, building heights, street trees: City of Cambridge GIS, PDDL 1.0.

## Street photos

Many walls on Main, Third, First, Binney, Ames, Vassar and Cambridge Streets, Broadway and Massachusetts Avenue, and on the streets of the MIT campus, show real photos from [Mapillary](https://www.mapillary.com), CC BY-SA 4.0. The finished pictures are checked in.
To make them again, put a Mapillary client token in `data/raw/mapillary.token` (never checked in) and run, with the part of the map as x0 z0 x1 z1 in metres:

    data/raw/venv/bin/pip install opencv-python-headless
    data/raw/venv/bin/python tools/photos_fetch.py survey
    data/raw/venv/bin/python tools/photos_fetch.py photos -1130 -150 560 90 480 "Main Street" 5   # at most 480 MB, 5 a spot
    data/raw/venv/bin/python tools/photos_fetch.py previews 160 -1080 580 -20 170 "Third Street" 8   # or small copies first,
    data/raw/venv/bin/python tools/photos_fetch.py picked 100              # then full-size ones of those chosen (add mid for 2048 wide)
    data/raw/venv/bin/python tools/photos_bake.py views west1 views.jpg    # the photos to choose from, for one part
    data/raw/venv/bin/python tools/photos_bake.py part west1 sheet.jpg     # flattens them; look at the sheet
    data/raw/venv/bin/python tools/photos_bake.py join                     # puts all parts in the game

- The parts of the map are listed in `tools/photos_walls.json`. `join` replaces all the pictures, from every part baked so far.
- `tools/photos_walls.json` has what was settled by eye: walls to keep drawn, the best photos of a wall, where to trim. Where a wall has its `windows` marked, `join` takes the light of the day out of the photo, and each window is lit by itself at night.
- `tools/photos_fit.py` moves the cameras until all photos of a wall agree. That takes over a minute; the result is kept in `data/raw/mapillary/fit_*.json`.
- `public/photos/LICENSE.txt` has the licence. The logo and link on screen are a condition of using the photos.
- Without `public/data/photos.json` every wall is drawn, as before.

## Things in the street

`public/data/things.json` says where manholes, drains, hydrants, bins, benches, signs, poles and so on are. It is checked in. To make it again (needs the Mapillary token):

    npm run fetch                                             # with it, what OpenStreetMap has
    data/raw/venv/bin/python tools/photos_fetch.py things     # what Mapillary made out in street photos, about 15 MB
    data/raw/venv/bin/python tools/things.py

- The places are real to a metre or two; each thing is then moved to where it can stand, by the kerb and clear of walls, doors and the lines people walk on. What finds no room is left out. The models and signs are drawn here, and each kind looks the same everywhere.
- Street lamps are of the kind seen nearest on the same street in our photos (`LOOKS` in `tools/things.py`). Where none was seen for 24 m along a street, `src/lamps.js` adds one by rule.
- Mends in the asphalt, stains and leaves are made up. So are the studded pads: one goes wherever a crossing meets a kerb, and `src/ramps.js` lowers the sidewalk and the kerb there.
- Wires are guessed: they hang where at least three poles stand in a row.
- The parts of the file keep their sources' licences: Mapillary CC BY-SA 4.0, OpenStreetMap ODbL 1.0. Without the file the streets are bare, as before.

## Code

| File | What it does |
| --- | --- |
| `src/map.js` | reads the map; walls, streets and floor for everything else |
| `src/city.js` | ground, water, buildings, paint |
| `src/shops.js` | shopfronts, awnings, tables, doors |
| `src/photos.js` | street photos on the walls |
| `src/surface.js` | brick, concrete and asphalt pictures, soft shade, window reflections |
| `src/bridges.js` | bridges, viaducts, underpasses, the freight track, how trains run |
| `src/landmarks.js` | MIT buildings modelled by hand |
| `src/things.js` | manholes, mends, leaves, hydrants, bins, benches, signs, poles and wires |
| `src/shadows.js` | the shadows street lamps cast after dark |
| `src/ramps.js` | lowered kerbs at the crossings |
| `src/lamps.js` | street lamps of five kinds, and their light on everything after dark |
| `src/street.js` | trees, signals, parked cars, docks |
| `src/traffic.js` | how cars and people move |
| `src/cars.js` | car bodies, wheels, paint and lamps |
| `src/people.js` | people: walking, riding, and the player |
| `src/cyclists.js` | others on bikes, in the lanes |
| `src/trains.js` | Red and Green Line cars |
| `src/stations.js` | Charles/MGH and Lechmere, and their passengers |
| `src/bike.js` | riding, collisions, the view |
| `src/sky.js`, `src/sound.js`, `src/shapes.js` | light, sound, models |
| `src/main.js` | the overview, controls and main loop |

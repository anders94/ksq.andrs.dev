#!/usr/bin/env bash
# Downloads the open data the map is made from into data/raw, all at once.
# Files already there are kept: delete one to fetch it again.
set -u
cd "$(dirname "$0")/.." && mkdir -p data/raw && cd data/raw
UA="city-map-build/1.0"
CITY=https://raw.githubusercontent.com/cambridgegis/cambridgegis_data/main/Basemap
BOX="42.3535,-71.1000,42.3720,-71.0690"

get() { [ -s "$1" ] || { curl -fsS --retry 3 --max-time 110 -A "$UA" "$2" -o "$1.part" && mv "$1.part" "$1"; }; }
osm() { # name, query body; the public server is often busy, so wait and try again
  [ -s "$1" ] && return
  local wait=5
  for _ in 1 2 3 4 5; do
    curl -fsS --max-time 100 -A "$UA" --data-urlencode "data=[out:json][timeout:90];($2);out body geom;" \
      https://overpass-api.de/api/interpreter -o "$1.part" && mv "$1.part" "$1" && return
    sleep $wait; wait=$((wait * 2))
  done
  echo "could not fetch $1" >&2; return 1
}
for n in Buildings Roads Sidewalks Parking_Lots Plazas Public_Footpaths; do
  get "$n.geojson" "$CITY/$n/BASEMAP_${n/_/}.geojson" &
done
# Two at a time is what the public Overpass server allows one address.
osm osm_built.json "way[building]($BOX);relation[building]($BOX);way[\"building:part\"]($BOX);" &
osm osm_ground.json "way[highway]($BOX);way[railway]($BOX);way[natural=water]($BOX);relation[natural=water]($BOX);way[leisure]($BOX);way[landuse]($BOX);node[natural=tree]($BOX);node[highway=traffic_signals]($BOX);node[railway]($BOX);node[amenity=bicycle_rental]($BOX);" &
# Shops, places to eat and doors, for the ground floors.
osm osm_shops.json "nwr[shop][name]($BOX);nwr[amenity~\"^(restaurant|cafe|fast_food|bar|pub|bank|pharmacy|ice_cream|cinema|theatre|library|post_office|clinic|dentist|childcare)\$\"][name]($BOX);nwr[tourism~\"^(hotel|museum|gallery)\$\"][name]($BOX);nwr[leisure=fitness_centre][name]($BOX);node[entrance]($BOX);" &
# What stands on the pavement.
osm osm_things.json "node[amenity~\"^(bench|waste_basket|recycling|post_box|bicycle_parking|drinking_water|parking_meter|vending_machine|clock|fountain|shelter|telephone)\$\"]($BOX);node[emergency]($BOX);node[man_made]($BOX);node[power]($BOX);node[highway~\"^(street_lamp|bus_stop|stop|give_way|crossing)\$\"]($BOX);node[barrier]($BOX);node[tourism~\"^(information|artwork)\$\"]($BOX);way[power]($BOX);way[amenity=bicycle_parking]($BOX);node[utility]($BOX);node[traffic_sign]($BOX);node[advertising]($BOX);" &
# The towers of Boston, for the skyline across the river.
osm osm_far.json 'way[building][height](42.3380,-71.0950,42.3640,-71.0480)(if:number(t["height"])>=75);way["building:part"][height](42.3380,-71.0950,42.3640,-71.0480)(if:number(t["height"])>=90);' &
# The city's surveyed 3D buildings (tools/models.py picks out the ones on the map).
mkdir -p city3d && get city3d/Camb3D.gdb.zip https://cambmagisdata.blob.core.windows.net/camb3d/Camb3D_Active_20220810.gdb.zip &
wait
ls -la

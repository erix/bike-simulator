# Dolomites Bike Day ride

A 3D ride in the browser over the passes of the Dolomites Bike Day in Alta Badia: Campolongo, Falzarego and Valparola. It reads power from a smart bike over Bluetooth and sets the resistance to match the road.

This is a personal training project. It is not affiliated with the event or its organisers.

## Rides

| Ride | Distance | Climbing |
|---|---|---|
| Full loop | 53.5 km | 1,433 m |
| Passo Campolongo | 9.9 km | 347 m |
| Falzarego and Valparola | 25.7 km | 933 m |
| Descent home | 18.0 km | 153 m |

Figures come from the elevation data, smoothed and limited to a 12% gradient, so short ramps on the real road may be steeper.

## Run it

```bash
python3 -m http.server 8765 --bind 127.0.0.1 --directory site
```

Open http://localhost:8765 in Chrome or Edge and press **Connect bike**. The 3D library (three.js) loads from cdn.jsdelivr.net, so the first load needs internet.

On an iPad, Safari and Chrome have no Web Bluetooth. The [Bluefy](https://apps.apple.com/app/bluefy-web-ble-browser/id1492822055) browser does, and needs an HTTPS address, for example from `tailscale serve --bg 8765`.

## Bikes

Built for bikes and trainers with the Bluetooth Fitness Machine Service (FTMS), with Cycling Power as a read-only fallback. Tried with a Wahoo KICKR BIKE: connecting and power work; tilt has not been confirmed.

## Rebuilding the data

The scripts in `build/` take a working folder with `osm/area.json` (Overpass result of `build/loop_query.txt`):

```bash
python3 build/loop_route.py WORK
python3 build/loop_fetch.py WORK
python3 build/loop_pack.py WORK site
```

Create `WORK/dem`, `WORK/img` and `WORK/tmp` first.

## Licence

The code is under the [MIT licence](LICENSE). The map data, aerial photos, elevation data and textures keep their own terms, listed below.

## Data and credits

- Aerial photos: © Autonomous Province of Bolzano, South Tyrol, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Cropped into squares. They stop at the provincial border; the ground beyond is drawn from map data.
- Map data in `site/data/*.json`: © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), [ODbL](https://opendatacommons.org/licenses/odbl/).
- Elevation: [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) (Mapzen / AWS Open Data), with EU-DEM data produced using Copernicus data funded by the European Union. See the [full attribution list](https://github.com/tilezen/joerd/blob/master/docs/attribution.md).
- Surface textures: [Poly Haven](https://polyhaven.com), CC0.

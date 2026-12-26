# Dolomites Bike Day ride

**Train for the passes of Alta Badia from your basement.** A 3D ride in the browser over Campolongo, Falzarego and Valparola, built from real map and elevation data. Your smart bike supplies the power, and the ride sets the resistance to match the road.

![The view from the saddle on the Campolongo climb](docs/rider.jpg)

<table>
  <tr>
    <td width="50%"><img src="docs/chase.jpg" alt="Chase view of the rider on an open stretch"><br><sub><b>Chase view</b></sub></td>
    <td width="50%"><img src="docs/village.jpg" alt="Drone view of a village with the road through it"><br><sub><b>Villages from the drone view</b></sub></td>
  </tr>
  <tr>
    <td><img src="docs/summit.jpg" alt="Approaching a pass sign from the saddle"><br><sub><b>Arriving at a pass</b></sub></td>
    <td><img src="docs/hairpin.jpg" alt="Rider at a hairpin below a stone retaining wall"><br><sub><b>Hairpins and retaining walls</b></sub></td>
  </tr>
</table>

![Drone view of the road through the high, rocky ground](docs/falzarego.jpg)

## Features

- **The real roads:** route, gradients, villages, forests and peaks from map and elevation data, with aerial photos on the South Tyrol side.
- **Smart bike support:** live power over Bluetooth, resistance that follows the gradient, and an adjustable gradient feel.
- **Three views:** from the saddle, chase and drone. Swipe or drag to look around.
- **Pick up where you left off:** the ride remembers your position.
- **Runs in a browser:** nothing to install or build.

## Rides

| Ride | Distance | Climbing |
|---|---|---|
| Full loop | 53.5 km | 1,433 m |
| Passo Campolongo | 9.9 km | 347 m |
| Falzarego and Valparola | 25.7 km | 933 m |
| Descent home | 18.0 km | 153 m |

Figures come from the elevation data, smoothed and limited to a 12% gradient, so short ramps on the real road may be steeper.

## Quick start

```bash
git clone https://github.com/erix/bike-simulator.git
cd bike-simulator
python3 -m http.server 8765 --bind 127.0.0.1 --directory site
```

Open http://localhost:8765 in Chrome or Edge, choose a ride and press **Connect bike**. Without a bike, a demo rider pedals at the power you set. The 3D library (three.js) loads from cdn.jsdelivr.net, so the first load needs internet.

### On an iPad

Safari and Chrome on iPad have no Web Bluetooth. The [Bluefy](https://apps.apple.com/app/bluefy-web-ble-browser/id1492822055) browser does, and needs an HTTPS address. With [Tailscale](https://tailscale.com) on both devices:

```bash
tailscale serve --bg 8765
```

Then open the address it prints in Bluefy.

## Bikes

Built for bikes and trainers with the Bluetooth Fitness Machine Service (FTMS), with Cycling Power as a read-only fallback. Tried with a Wahoo KICKR BIKE: connecting and power work; tilt has not been confirmed.

## Rebuilding the data

The data is included, so this is only needed if you change the route. The scripts in `build/` take a working folder `WORK` containing `osm/area.json`, the Overpass result of `build/loop_query.txt`:

```bash
mkdir -p WORK/dem WORK/img WORK/tmp
python3 build/loop_route.py WORK
python3 build/loop_fetch.py WORK
python3 build/loop_pack.py WORK site
```

## Licence

The code is under the [MIT licence](LICENSE). The map data, aerial photos, elevation data and textures keep their own terms, listed below.

## Data and credits

- Aerial photos: © Autonomous Province of Bolzano, South Tyrol, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Cropped into squares. They stop at the provincial border; the ground beyond is drawn from map data.
- Map data in `site/data/*.json`: © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), [ODbL](https://opendatacommons.org/licenses/odbl/).
- Elevation: [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) (Mapzen / AWS Open Data), with EU-DEM data produced using Copernicus data funded by the European Union. See the [full attribution list](https://github.com/tilezen/joerd/blob/master/docs/attribution.md).
- Looks of the buildings in the villages and at the pass summits (`site/js/streetstyles.js`): noted by eye from [Mapillary](https://www.mapillary.com) street photos, mostly by doriel (2025), also masterofnoroad (2022), joostjakob (2021) and other contributors, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). No photo is copied into the project.
- Surface textures: [Poly Haven](https://polyhaven.com), CC0.

The screenshots show the same data, under the same terms.

This is a personal training project. It is not affiliated with the Dolomites Bike Day or its organisers.

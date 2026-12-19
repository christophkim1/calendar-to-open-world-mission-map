# Map data licences

The code in this repository is MIT-licensed (see `LICENSE`). The **map data** is not: it comes from the
sources below and keeps their licences. The credits are shown on the map (bottom right) and must stay there.

| Data | Source | Licence | Used for |
|---|---|---|---|
| Roads, street names, parks, beaches, coastlines, lakes, suburb names, named places, addresses outside New Zealand | © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) | [ODbL 1.0](https://opendatacommons.org/licenses/odbl/) | every city |
| New Zealand street addresses; the example Auckland coastline | [LINZ](https://data.linz.govt.nz/) (Toitū Te Whenua Land Information New Zealand) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | Auckland, and NZ cities built with `--linz-addresses` |

**`web/cities/auckland/`** (the example city included in this repo) is a database derived from OpenStreetMap and
LINZ data. The OpenStreetMap-derived parts are available under the ODbL; if you share a modified copy of a city's
data, share it under the ODbL too and keep the attribution.

Cities you build yourself are made on your own computer from the same public sources, under the same licences.

Other parts loaded by the page:
- [MapLibre GL JS](https://maplibre.org/) (BSD-3-Clause), loaded from the jsDelivr CDN.
- [Barlow and Barlow Condensed](https://fonts.google.com/specimen/Barlow) fonts (SIL Open Font License), loaded from Google Fonts.

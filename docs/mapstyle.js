// The look of the trip map: soft land, blue sea, yellow main roads. Data: OpenStreetMap through OpenFreeMap.
const FONT = ['Noto Sans Regular'], BOLD = ['Noto Sans Bold'];
const zoom = (...stops) => ['interpolate', ['exponential', 1.4], ['zoom'], ...stops];
const cls = (...names) => ['match', ['get', 'class'], names, true, false];
export function mapStyle(lang) {
  // Japanese names match the road signs, and Chinese readers can follow the characters.
  const name = lang === 'en' ? ['coalesce', ['get', 'name:en'], ['get', 'name:latin'], ['get', 'name']] : ['coalesce', ['get', 'name:ja'], ['get', 'name']];
  const layer = (id, type, from, rest) => ({ id, type, source: 'osm', 'source-layer': from, ...rest });
  const road = (id, filter, color, width, casing, min = 5) => [
    ...(casing ? [layer(id + '-edge', 'line', 'transportation', { minzoom: min, filter, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': casing, 'line-width': zoom(...width.map((v, i) => (i % 2 ? v + 1.6 : v))) } })] : []),
    layer(id, 'line', 'transportation', { minzoom: min, filter, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': color, 'line-width': zoom(...width) } })];
  const label = (id, from, filter, size, color, o = {}) => layer(id, 'symbol', from, { minzoom: o.min || 0, maxzoom: o.max || 24, filter,
    layout: { 'text-field': o.field || name, 'text-font': o.bold ? BOLD : FONT, 'text-size': size, 'text-max-width': 8, 'text-padding': 4, 'symbol-sort-key': ['coalesce', ['get', 'rank'], 99], ...o.layout },
    paint: { 'text-color': color, 'text-halo-color': '#fff', 'text-halo-width': 1.6 } });
  return {
    version: 8, glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    sources: { osm: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' } },
    layers: [
      { id: 'land', type: 'background', paint: { 'background-color': '#f4f3ee' } },
      layer('wood', 'fill', 'landcover', { filter: cls('wood', 'grass'), paint: { 'fill-color': '#cdebcf', 'fill-opacity': 0.75, 'fill-antialias': false } }),
      layer('sand', 'fill', 'landcover', { filter: cls('sand'), paint: { 'fill-color': '#f5ecc8' } }),
      layer('town', 'fill', 'landuse', { filter: cls('residential', 'commercial', 'retail', 'industrial'), paint: { 'fill-color': '#e9e8e4', 'fill-opacity': 0.8 } }),
      layer('park', 'fill', 'park', { minzoom: 9, paint: { 'fill-color': '#bfe6c4', 'fill-opacity': 0.45 } }),
      layer('water', 'fill', 'water', { paint: { 'fill-color': '#8fd3ea' } }),
      layer('river', 'line', 'waterway', { minzoom: 9, paint: { 'line-color': '#8fd3ea', 'line-width': zoom(9, 0.6, 16, 5) } }),
      layer('runway', 'line', 'aeroway', { minzoom: 10, paint: { 'line-color': '#d5d9e2', 'line-width': zoom(10, 1, 16, 24) } }),
      layer('building', 'fill', 'building', { minzoom: 14, paint: { 'fill-color': '#e2e0da', 'fill-outline-color': '#d2cfc7' } }),
      layer('pref', 'line', 'boundary', { filter: ['all', ['==', ['get', 'admin_level'], 4], ['!=', ['get', 'maritime'], 1]], paint: { 'line-color': '#9aa3ad', 'line-width': 1, 'line-dasharray': [4, 3] } }),
      layer('ferry', 'line', 'transportation', { minzoom: 8, filter: cls('ferry'), paint: { 'line-color': '#5aa9c9', 'line-width': 1.2, 'line-dasharray': [4, 3] } }),
      ...road('path', cls('path', 'pedestrian'), '#dcd8cd', [15, 1, 18, 4], null, 15),
      ...road('minor', cls('minor', 'service'), '#fff', [12, 0.6, 14, 2.4, 18, 14], '#dcdad4', 12.5),
      ...road('third', cls('tertiary'), '#fff', [10, 0.6, 14, 4, 18, 18], '#d5d3cc', 10),
      ...road('second', cls('secondary'), '#fff', [8, 0.6, 12, 2.4, 18, 20], '#cfccc4', 8.5),
      ...road('main', cls('primary', 'trunk'), '#ffe9a6', [7, 0.8, 12, 3.4, 18, 24], '#e8c766', 7),
      ...road('motorway', cls('motorway'), '#ffc95c', [6, 1, 12, 4, 18, 26], '#e0a030', 6),
      layer('rail', 'line', 'transportation', { minzoom: 8, filter: cls('rail'), paint: { 'line-color': '#9aa0a8', 'line-width': zoom(8, 0.7, 16, 2.4) } }),
      { id: 'trip-edge', type: 'line', source: 'trip', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#fff', 'line-width': 9 } },
      { id: 'trip', type: 'line', source: 'trip', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#1a5fd6', 'line-width': 5 } },
      label('road-name', 'transportation_name', cls('motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor'), 13, '#5d6570', { min: 13, layout: { 'symbol-placement': 'line', 'symbol-spacing': 350 } }),
      label('sea', 'water_name', ['==', ['geometry-type'], 'Point'], 13, '#2f7f9e', { min: 7 }),
      label('spot', 'poi', ['all', ['<=', ['get', 'rank'], 12], cls('attraction', 'museum', 'park', 'castle', 'shop', 'hospital', 'harbor', 'ferry_terminal', 'place_of_worship', 'stadium', 'zoo', 'aquarium', 'art_gallery', 'fuel', 'grocery')], 13, '#3f6f63', { min: 14.5 }),
      label('station', 'poi', ['all', cls('railway'), ['==', ['get', 'subclass'], 'station']], 13, '#4a5fb0', { min: 12 }),
      label('airport', 'aerodrome_label', ['has', 'iata'], 14, '#4a5fb0', { min: 8 }),
      label('village', 'place', cls('village', 'suburb', 'quarter', 'neighbourhood', 'island'), 13, '#5d6570', { min: 11 }),
      label('town-name', 'place', cls('town'), zoom(8, 13, 13, 17), '#3c434c', { min: 8, max: 15 }),
      label('city', 'place', cls('city'), zoom(5, 14, 9, 18, 13, 22), '#1d2127', { bold: true, max: 14 }),
    ],
  };
}

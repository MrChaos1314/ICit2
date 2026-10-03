// Read-only geometry preview for KiCad 6+ S-expressions. No scripts, URLs, or model paths are evaluated.
export function parseSExpression(text) {
  if (text.length > 8 * 1024 * 1024)
    throw new Error('KiCad preview is limited to 8 MB. Download this file to open it in KiCad.');
  const root = [],
    stack = [root];
  let count = 0;
  const tokens = /\s+|;[^\n]*|\(|\)|"(?:\\.|[^"\\])*"|[^\s()"]+/gy;
  let i = 0;
  while (i < text.length) {
    tokens.lastIndex = i;
    const match = tokens.exec(text);
    if (!match) throw new Error('Invalid KiCad string.');
    const token = match[0];
    i = tokens.lastIndex;
    if (/^\s|^;/.test(token)) continue;
    if (++count > 1000000) throw new Error('This KiCad file is too complex to preview.');
    if (token === '(') {
      const node = [];
      stack.at(-1).push(node);
      stack.push(node);
      if (stack.length > 80) throw new Error('KiCad nesting limit exceeded.');
    } else if (token === ')') {
      if (stack.length === 1) throw new Error('Unbalanced KiCad parentheses.');
      stack.pop();
    } else
      stack
        .at(-1)
        .push(
          token.startsWith('"')
            ? token
                .slice(1, -1)
                .replace(/\\(["\\nrt])/g, (_, c) => ({ n: '\n', r: '\r', t: '\t' })[c] || c)
            : token,
        );
  }
  if (stack.length !== 1 || root.length !== 1 || !Array.isArray(root[0]))
    throw new Error('Incomplete KiCad file.');
  return root[0];
}
const children = (node, name) => node.filter((v) => Array.isArray(v) && v[0] === name);
const child = (node, name) => children(node, name)[0];
const value = (node, name, fallback = '') => child(node, name)?.[1] ?? fallback;
const num = (n, fallback = 0) => {
  if (n == null) return fallback;
  const x = Number(n);
  if (!Number.isFinite(x) || Math.abs(x) > 1e6)
    throw new Error('Invalid or out-of-range KiCad coordinate.');
  return x;
};
const point = (node, name) => (child(node, name)?.slice(1, 3) || [0, 0]).map((x) => num(x));
const identity = (p) => p;
function transform(x, y, angle = 0, flipY = false, mirror = '') {
  const a = (angle * Math.PI) / 180,
    cos = Math.cos(a),
    sin = Math.sin(a);
  return ([u, v]) => {
    if (mirror === 'x') v = -v;
    if (mirror === 'y') u = -u;
    const px = u * cos - v * sin,
      py = u * sin + v * cos;
    return [x + px, y + (flipY ? -py : py)];
  };
}
function arcPoints(a, b, c) {
  const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]));
  if (Math.abs(d) < 1e-10) return [a, b, c];
  const sq = ([x, y]) => x * x + y * y;
  const x = (sq(a) * (b[1] - c[1]) + sq(b) * (c[1] - a[1]) + sq(c) * (a[1] - b[1])) / d;
  const y = (sq(a) * (c[0] - b[0]) + sq(b) * (a[0] - c[0]) + sq(c) * (b[0] - a[0])) / d;
  const start = Math.atan2(a[1] - y, a[0] - x),
    middle = Math.atan2(b[1] - y, b[0] - x),
    end = Math.atan2(c[1] - y, c[0] - x);
  const norm = (t) => (t + Math.PI * 4) % (Math.PI * 2);
  let sweep = norm(end - start);
  if (norm(middle - start) > sweep) sweep -= Math.PI * 2;
  const r = Math.hypot(a[0] - x, a[1] - y);
  return Array.from({ length: 49 }, (_, i) => [
    x + r * Math.cos(start + (sweep * i) / 48),
    y + r * Math.sin(start + (sweep * i) / 48),
  ]);
}

export function kicadPreview(text, { symbol, unit = 1 } = {}) {
  const root = parseSExpression(text),
    shapes = [],
    warnings = new Set();
  const bounds = [Infinity, Infinity, -Infinity, -Infinity];
  const include = ([x, y]) => {
    num(x);
    num(y);
    bounds[0] = Math.min(bounds[0], x);
    bounds[1] = Math.min(bounds[1], y);
    bounds[2] = Math.max(bounds[2], x);
    bounds[3] = Math.max(bounds[3], y);
  };
  const path = (
    points,
    { color = '#236d56', fill = 'none', width = 0.2, close = false, map = identity } = {},
  ) => {
    if (!points.length) return;
    if (shapes.length > 20000) throw new Error('Too many objects for a KiCad preview.');
    points = points.map(map);
    points.forEach(include);
    shapes.push({
      type: 'path',
      d: points.map((p, i) => `${i ? 'L' : 'M'}${p[0]} ${p[1]}`).join(' ') + (close ? ' Z' : ''),
      color,
      fill,
      width,
    });
  };
  const label = (text, at, size = 1, map = identity, color = '#263d36') => {
    if (!text) return;
    if (shapes.length > 20000) throw new Error('Too many objects for a KiCad preview.');
    const p = map(at),
      h = Math.max(0.3, size),
      w = Math.max(h, String(text).length * h * 0.6);
    include([p[0] - w / 2, p[1] - h]);
    include([p[0] + w / 2, p[1] + h]);
    shapes.push({
      type: 'text',
      x: p[0],
      y: p[1],
      size: h,
      text: String(text).slice(0, 500),
      color,
    });
  };
  const circle = (center, radius, opts) =>
    path(
      Array.from({ length: 49 }, (_, i) => [
        center[0] + radius * Math.cos((i * Math.PI) / 24),
        center[1] + radius * Math.sin((i * Math.PI) / 24),
      ]),
      { ...opts, close: true },
    );
  const hidden = (node) =>
    node.includes('hide') ||
    child(node, 'effects')?.includes('hide') ||
    value(child(node, 'effects') || [], 'hide') === 'yes' ||
    value(node, 'hide') === 'yes';
  const textSize = (node) =>
    num(child(child(child(node, 'effects') || [], 'font') || [], 'size')?.[1], 1);
  const draw = (node, map = identity, footprint = false) => {
    const tag = node[0],
      layer = value(node, 'layer');
    const color = footprint
      ? /CrtYd/.test(layer)
        ? '#b07d30'
        : /Fab/.test(layer)
          ? '#687b85'
          : '#236d56'
      : '#7f3030';
    const width =
      num(value(child(node, 'stroke') || [], 'width', value(node, 'width', 0.18))) || 0.18;
    const opts = {
      map,
      color,
      width,
      fill: ['background', 'outline'].includes(value(child(node, 'fill') || [], 'type'))
        ? '#f3e6b5'
        : 'none',
    };
    if (['fp_line', 'line'].includes(tag)) path([point(node, 'start'), point(node, 'end')], opts);
    else if (['fp_rect', 'rectangle'].includes(tag)) {
      const [x, y] = point(node, 'start'),
        [u, v] = point(node, 'end');
      path(
        [
          [x, y],
          [u, y],
          [u, v],
          [x, v],
        ],
        { ...opts, close: true },
      );
    } else if (['fp_poly', 'polyline', 'wire', 'bus'].includes(tag)) {
      const points = children(child(node, 'pts') || [], 'xy').map((n) =>
        n.slice(1, 3).map((x) => num(x)),
      );
      path(points, {
        ...opts,
        color: ['wire', 'bus'].includes(tag) ? '#23704b' : color,
        close: tag === 'fp_poly',
      });
    } else if (['fp_circle', 'circle'].includes(tag)) {
      const center = point(node, 'center'),
        end = point(node, 'end');
      circle(
        center,
        child(node, 'radius')
          ? num(value(node, 'radius'))
          : Math.hypot(center[0] - end[0], center[1] - end[1]),
        opts,
      );
    } else if (['fp_arc', 'arc'].includes(tag)) {
      if (child(node, 'mid'))
        path(arcPoints(point(node, 'start'), point(node, 'mid'), point(node, 'end')), opts);
      else
        warnings.add(
          'Legacy arcs are omitted. Re-save the footprint with a current KiCad version.',
        );
    } else if (tag === 'pad') {
      const [x, y] = point(node, 'at'),
        [w, h] = point(node, 'size'),
        angle = num(child(node, 'at')?.[3]);
      const padMap = transform(x, y, -angle),
        combined = (p) => map(padMap(p));
      const pad = { ...opts, map: combined, color: '#af7c28', fill: '#ddad50', width: 0.08 };
      if (node[3] === 'circle' || node[3] === 'oval') {
        const r = Math.min(w, h) / 2,
          dx = Math.max(0, (w - h) / 2),
          dy = Math.max(0, (h - w) / 2);
        const points = Array.from({ length: 49 }, (_, i) => {
          const a = (i * Math.PI) / 24;
          return [
            r * Math.cos(a) + Math.sign(Math.cos(a)) * dx,
            r * Math.sin(a) + Math.sign(Math.sin(a)) * dy,
          ];
        });
        path(points, { ...pad, close: true });
      } else {
        path(
          [
            [-w / 2, -h / 2],
            [w / 2, -h / 2],
            [w / 2, h / 2],
            [-w / 2, h / 2],
          ],
          { ...pad, close: true },
        );
        if (!['rect', 'roundrect'].includes(node[3]))
          warnings.add('Custom/trapezoid pads are shown by their bounding rectangles.');
      }
      const drill = child(node, 'drill');
      if (drill) {
        if (drill[1] === 'oval') warnings.add('Slotted drill holes are approximated as round.');
        circle([0, 0], num(drill[drill[1] === 'oval' ? 2 : 1]) / 2, {
          ...pad,
          fill: '#ffffff',
          color: '#ffffff',
        });
      }
      label(node[1], [x, y], Math.max(0.45, Math.min(w, h) * 0.5), map);
    } else if (
      ['fp_text', 'text', 'property', 'label', 'global_label', 'hierarchical_label'].includes(tag)
    ) {
      if (!hidden(node))
        label(
          node[tag === 'fp_text' || tag === 'property' ? 2 : 1],
          point(node, 'at'),
          textSize(node),
          map,
        );
    } else if (tag === 'pin') {
      const [x, y] = point(node, 'at'),
        angle = (num(child(node, 'at')?.[3]) * Math.PI) / 180,
        len = num(value(node, 'length', 2.54));
      const end = [x + len * Math.cos(angle), y + len * Math.sin(angle)];
      path([[x, y], end], opts);
      const name = value(node, 'name'),
        number = value(node, 'number');
      if (name && name !== '~')
        label(name, [end[0] + Math.cos(angle) * 1, end[1] + Math.sin(angle) * 1], 0.85, map);
      label(number, [x + (end[0] - x) * 0.5, y + (end[1] - y) * 0.5 + 0.6], 0.7, map);
    } else if (tag === 'junction')
      circle(point(node, 'at'), Math.max(0.25, num(value(node, 'diameter')) / 2), {
        ...opts,
        fill: '#23704b',
        color: '#23704b',
      });
    else if (tag === 'no_connect') {
      const [x, y] = point(node, 'at');
      path(
        [
          [x - 0.5, y - 0.5],
          [x + 0.5, y + 0.5],
        ],
        opts,
      );
      path(
        [
          [x - 0.5, y + 0.5],
          [x + 0.5, y - 0.5],
        ],
        opts,
      );
    } else if (
      [
        'image',
        'bezier',
        'fp_curve',
        'text_box',
        'table',
        'rule_area',
        'sheet',
        'bus_entry',
      ].includes(tag)
    )
      warnings.add(
        `This quick preview omits ${tag.replaceAll('_', ' ')} objects. Use a PDF/SVG export for the full drawing.`,
      );
  };
  let choices = [],
    chosen = '',
    units = [1];
  const renderSymbol = (definition, library, map, chosenUnit, visited = new Set()) => {
    if (visited.has(definition[1])) throw new Error('Cyclic KiCad symbol inheritance.');
    visited.add(definition[1]);
    const parent = value(definition, 'extends');
    if (parent) {
      const base = library.find((s) => s[1] === parent);
      if (base) renderSymbol(base, library, map, chosenUnit, visited);
      else warnings.add(`Missing base symbol: ${parent}.`);
    }
    for (const n of definition.filter(Array.isArray)) {
      if (n[0] === 'symbol') {
        const match = String(n[1]).match(/_(\d+)_(\d+)$/);
        if (match && ![0, chosenUnit].includes(Number(match[1]))) continue;
        if (match && Number(match[2]) > 1) continue;
        n.filter(Array.isArray).forEach((g) => draw(g, map));
      } else if (n[0] !== 'property') draw(n, map);
    }
  };
  if (['footprint', 'module'].includes(root[0]))
    root.filter(Array.isArray).forEach((n) => draw(n, identity, true));
  else if (root[0] === 'kicad_symbol_lib') {
    const library = children(root, 'symbol');
    choices = library.map((s) => s[1]);
    chosen = choices.includes(symbol)
      ? symbol
      : choices.includes(symbol?.split(':').pop())
        ? symbol.split(':').pop()
        : choices[0];
    const definition = library.find((s) => s[1] === chosen);
    if (!definition) throw new Error('No symbols in this library.');
    const unitNames = [],
      collect = (d, seen = new Set()) => {
        if (!d || seen.has(d[1])) return;
        seen.add(d[1]);
        unitNames.push(
          ...children(d, 'symbol')
            .map((s) => Number(String(s[1]).match(/_(\d+)_\d+$/)?.[1] || 0))
            .filter(Boolean),
        );
        collect(
          library.find((s) => s[1] === value(d, 'extends')),
          seen,
        );
      };
    collect(definition);
    units = [...new Set(unitNames)].sort((a, b) => a - b);
    if (!units.length) units = [1];
    renderSymbol(
      definition,
      library,
      transform(0, 0, 0, true),
      units.includes(unit) ? unit : units[0],
    );
  } else if (root[0] === 'kicad_sch') {
    const library = children(child(root, 'lib_symbols') || [], 'symbol');
    for (const n of root.filter(Array.isArray)) {
      if (n[0] !== 'symbol') {
        draw(n);
        continue;
      }
      const id = value(n, 'lib_id'),
        definition = library.find((s) => s[1] === id),
        [x, y] = point(n, 'at');
      if (definition)
        renderSymbol(
          definition,
          library,
          transform(x, y, num(child(n, 'at')?.[3]), true, value(n, 'mirror')),
          num(value(n, 'unit', 1)),
        );
      else {
        label(`Missing: ${id}`, [x, y], 1.2);
        warnings.add('Some placed symbols have no embedded definition.');
      }
      children(n, 'property').forEach((p) => draw(p));
    }
  } else throw new Error('Preview supports KiCad .kicad_mod, .kicad_sym and .kicad_sch files.');
  if (!shapes.length) throw new Error('No supported drawing objects found in this file.');
  const margin = Math.max(1, Math.max(bounds[2] - bounds[0], bounds[3] - bounds[1]) * 0.08);
  return {
    shapes,
    viewBox: [
      bounds[0] - margin,
      bounds[1] - margin,
      bounds[2] - bounds[0] + 2 * margin,
      bounds[3] - bounds[1] + 2 * margin,
    ],
    warnings: [...warnings],
    symbols: choices,
    symbol: chosen,
    units,
  };
}

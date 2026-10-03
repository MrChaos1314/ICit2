import { newComponent, safeUrl, ATTRIBUTE_HELP } from './model';
export function supplierFor(url) {
  try {
    const host = new URL(url).hostname.toLowerCase();
    if (/(^|\.)lcsc\.com$/.test(host)) return 'LCSC';
    if (/(^|\.)mouser\.(com|de|co\.uk|fr|it|es|cn|jp|in|ca)$/.test(host)) return 'Mouser';
    if (/(^|\.)digikey\.(com|de|co\.uk|fr|it|es|ca|cn|jp|at|ch|nl)$/.test(host)) return 'DigiKey';
  } catch {
    /* handled by caller */
  }
  return '';
}
const clean = (s) =>
  String(s ?? '')
    .replace(/\s+/g, ' ')
    .trim();
export function parseSupplierHTML(html, url) {
  const supplier = supplierFor(url);
  if (!supplier || !safeUrl(url))
    throw new Error('Use a product link from LCSC, Mouser, or DigiKey.');
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const c = newComponent();
  c.supplier = supplier;
  c.links = [{ id: crypto.randomUUID(), kind: 'Product', label: supplier, url }];
  const meta = (name) =>
    doc.querySelector(`meta[property="${name}"],meta[name="${name}"]`)?.content || '';
  const nodes = [];
  const visit = (value) => {
    if (Array.isArray(value)) value.forEach(visit);
    else if (value && typeof value === 'object') {
      nodes.push(value);
      if (value['@graph']) visit(value['@graph']);
      if (value.mainEntity) visit(value.mainEntity);
      if (value.itemListElement) visit(value.itemListElement);
      if (value.item) visit(value.item);
    }
  };
  for (const script of doc.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      visit(JSON.parse(script.textContent));
    } catch {
      /* malformed supplier metadata */
    }
  }
  const product =
    nodes.find((p) => [p['@type']].flat().some((t) => /(^|\/)Product$/.test(t))) || {};
  c.name = clean(
    product.name || meta('og:title') || doc.querySelector('h1')?.textContent || doc.title,
  ).replace(/\s*[|–]\s*(LCSC|Mouser|DigiKey).*$/i, '');
  c.mpn = clean(product.mpn || product.model || meta('product:mpn'));
  c.supplierPart = clean(product.sku || product.productID);
  c.manufacturer = clean(
    typeof product.brand === 'string'
      ? product.brand
      : product.brand?.name || product.manufacturer?.name,
  );
  c.description = clean(product.description || meta('og:description') || meta('description'));
  let image = Array.isArray(product.image) ? product.image[0] : product.image;
  image = typeof image === 'object' ? image.url : image || meta('og:image');
  const absolute = (value) => {
    try {
      return safeUrl(new URL(value, url).href);
    } catch {
      return '';
    }
  };
  if (image && absolute(image))
    c.links.push({
      id: crypto.randomUUID(),
      kind: 'Image',
      label: 'Product image',
      url: absolute(image),
    });
  const properties = [];
  for (const prop of [product.additionalProperty || []].flat())
    if (prop.name && prop.value != null)
      properties.push([
        clean(prop.name),
        clean(prop.value) + (prop.unitText ? ` ${prop.unitText}` : ''),
      ]);
  for (const row of doc.querySelectorAll('tr')) {
    const cells = row.querySelectorAll('td,th');
    if (cells.length === 2)
      properties.push([clean(cells[0].textContent), clean(cells[1].textContent)]);
  }
  for (const dt of doc.querySelectorAll('dt'))
    if (dt.nextElementSibling?.tagName === 'DD')
      properties.push([clean(dt.textContent), clean(dt.nextElementSibling.textContent)]);
  for (const [name, value] of properties) {
    if (!name || !value || name.length > 100 || value.length > 500) continue;
    if (/^(manufacturer|mfr|brand)$/i.test(name)) c.manufacturer ||= value;
    else if (/^(manufacturer part number|mfr.*part.*|mpn|part number)$/i.test(name))
      c.mpn ||= value;
    else if (/^(lcsc.*part.*|digikey.*part.*|mouser.*part.*)$/i.test(name))
      c.supplierPart ||= value;
    else if (/^(package|package\s*\/\s*case|supplier device package|packaging)$/i.test(name))
      c.package ||= value;
    else if (
      !/^(price|stock|quantity available|quantity|availability)$/i.test(name) &&
      !c.attributes.some((a) => a.name === name)
    )
      c.attributes.push({ name, value, help: ATTRIBUTE_HELP[name] || '' });
  }
  for (const a of doc.querySelectorAll('a[href]')) {
    const href = absolute(a.getAttribute('href')),
      label = clean(a.textContent);
    if (!href) continue;
    if (
      a.closest('footer,nav,[role="contentinfo"]') ||
      /certificate|certification|iso9001|\/PCI\.pdf|quality assurance/i.test(`${href} ${label}`)
    )
      continue;
    let kind = '';
    if (/datasheet/i.test(label) || /\.pdf(?:[?#]|$)/i.test(href)) kind = 'Datasheet';
    else if (/\.kicad_mod(?:[?#]|$)/i.test(href)) kind = 'Footprint';
    else if (/\.kicad_sym(?:[?#]|$)/i.test(href)) kind = 'Symbol';
    else if (/\.(step|stp|stl|wrl)(?:[?#]|$)/i.test(href)) kind = '3D model';
    else if (/\.kicad_sch(?:[?#]|$)/i.test(href)) kind = 'Schematic';
    else if (/\b(ECAD|CAD model|EDA model|EasyEDA|SnapEDA|Ultra Librarian|SamacSys)\b/i.test(label))
      kind = 'CAD resources';
    if (kind && c.links.length < 30 && !c.links.some((l) => l.url === href))
      c.links.push({
        id: crypto.randomUUID(),
        kind,
        label: label.slice(0, 100) || kind,
        url: href,
      });
  }
  if (supplier === 'LCSC')
    c.supplierPart ||= url.match(/(?:_|\/)(C\d+)(?:\.html|\/|[?#]|$)/i)?.[1] || '';
  if (!c.mpn && !c.name && !c.supplierPart)
    throw new Error(
      'No product information found. Save the product page as HTML in your browser, then import that file.',
    );
  if (
    /access denied|just a moment|verify you are|robot|attention required|captcha/i.test(c.name) &&
    !c.mpn
  )
    throw new Error(
      `${supplier} returned a verification page. Open the link in your browser, save the product page as HTML, and import it here.`,
    );
  c.name ||= c.mpn || c.supplierPart;
  return {
    component: c,
    warnings: [
      'Review extracted fields against the datasheet before saving.',
      ...(!c.mpn ? ['The manufacturer part number was not found.'] : []),
      'Supplier stock is never used as your owned quantity.',
    ],
  };
}
export async function fetchSupplier(url) {
  if (!supplierFor(url)) throw new Error('Use an LCSC, Mouser, or DigiKey product link.');
  if (window.icitDesktop) return parseSupplierHTML(await window.icitDesktop.fetchProduct(url), url);
  try {
    const response = await fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(20000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return parseSupplierHTML(await response.text(), url);
  } catch (e) {
    throw new Error(
      `The browser could not fetch this supplier (${e.message}). Use the desktop app, or save the product page as HTML and import it below.`,
    );
  }
}
export async function fetchAsset(url) {
  if (!safeUrl(url) || !url.startsWith('https:'))
    throw new Error('Downloading requires a public HTTPS link.');
  if (window.icitDesktop) {
    const r = await window.icitDesktop.fetchAsset(url);
    return { ...r, data: new Uint8Array(r.data) };
  }
  let response;
  try {
    response = await fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(20000) });
  } catch {
    throw new Error(
      'This site blocks browser downloads. Use the desktop app, or download the file and attach it locally.',
    );
  }
  if (!response.ok) throw new Error(`Download failed (HTTP ${response.status}).`);
  if (Number(response.headers.get('content-length')) > 20 * 1024 * 1024)
    throw new Error('Attachment exceeds 20 MB.');
  const reader = response.body.getReader(),
    chunks = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > 20 * 1024 * 1024) {
      await reader.cancel();
      throw new Error('Attachment exceeds 20 MB.');
    }
    chunks.push(value);
  }
  const data = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    data.set(chunk, offset);
    offset += chunk.length;
  }
  return {
    data,
    mime: response.headers.get('content-type')?.split(';')[0] || 'application/octet-stream',
    name: decodeURIComponent(new URL(url).pathname.split('/').pop()) || 'attachment',
  };
}
export function kicadResources(kicad) {
  const resources = [];
  const split = (value) => {
    const m = /^([A-Za-z0-9_+.-]+):([A-Za-z0-9_+.() -]+)$/.exec(value || '');
    if (!m) return null;
    return m.slice(1);
  };
  const fp = split(kicad.footprint),
    sym = split(kicad.symbol);
  if (fp) {
    resources.push({
      kind: 'Footprint',
      name: `${fp[1]}.kicad_mod`,
      url: `https://raw.githubusercontent.com/KiCad/kicad-footprints/master/${encodeURIComponent(fp[0])}.pretty/${encodeURIComponent(fp[1])}.kicad_mod`,
    });
    resources.push({
      kind: '3D model',
      name: `${fp[1]}.step`,
      url: `https://raw.githubusercontent.com/KiCad/kicad-packages3D/master/${encodeURIComponent(fp[0])}.3dshapes/${encodeURIComponent(fp[1])}.step`,
    });
  }
  if (sym)
    resources.push({
      kind: 'Symbol',
      name: `${sym[0]}.kicad_sym`,
      symbol: sym[1],
      url: `https://raw.githubusercontent.com/KiCad/kicad-symbols/master/${encodeURIComponent(sym[0])}.kicad_sym`,
    });
  return resources;
}

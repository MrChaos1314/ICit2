import { newComponent, safeUrl, ATTRIBUTE_HELP } from './model';
import { inferCategory, supplierCategoryOrigin } from './categories';
import { extractSupplierStock } from './supplier-stock';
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
function categoryText(value) {
  if (Array.isArray(value)) return value.map(categoryText).filter(Boolean).join(' > ');
  if (value && typeof value === 'object') return categoryText(value.name || value.value || '');
  const text = clean(value);
  return /^https?:\/\//i.test(text) ? '' : text;
}
function supplierCategory(doc, product, nodes, properties, meta) {
  const explicit =
    categoryText(product.category) ||
    properties.find(([name]) =>
      /^(?:categor(?:y|ies)|product category|product classification)$/i.test(name),
    )?.[1] ||
    categoryText(meta('product:category')) ||
    categoryText(
      doc.querySelector('[itemprop="category"]')?.getAttribute('content') ||
        doc.querySelector('[itemprop="category"]')?.textContent,
    );
  if (explicit) return { value: explicit.slice(0, 1000), source: 'supplier category' };
  const useful = (name) =>
    name &&
    !/^(?:home|products?|electronic components?|all products|lcsc|mouser|digikey)$/i.test(name) &&
    ![clean(product.name), clean(product.mpn), clean(product.sku)].includes(name);
  const breadcrumb = nodes.find((n) =>
    [n['@type']].flat().some((t) => /(?:^|\/)BreadcrumbList$/.test(t)),
  );
  const entries = Array.isArray(breadcrumb?.itemListElement) ? breadcrumb.itemListElement : [];
  const structured = [...entries]
    .sort((a, b) => Number(a.position || 0) - Number(b.position || 0))
    .map((e) => categoryText(e.name || e.item?.name))
    .filter(useful);
  if (structured.length)
    return { value: structured.join(' > ').slice(0, 1000), source: 'supplier breadcrumbs' };
  for (const nav of doc.querySelectorAll(
    '[aria-label*="breadcrumb" i], [itemtype$="/BreadcrumbList"], [class*="breadcrumb" i], [id*="breadcrumb" i]',
  )) {
    const labels = [...nav.querySelectorAll('a, [itemprop="name"]')]
      .filter((el) => !el.parentElement?.closest('a'))
      .map((el) => clean(el.textContent))
      .filter(useful);
    if (labels.length)
      return {
        value: [...new Set(labels)].join(' > ').slice(0, 1000),
        source: 'supplier breadcrumbs',
      };
  }
  const type = properties.find(([name]) => /^product (?:type|class)$/i.test(name))?.[1];
  return type ? { value: type, source: 'supplier product type' } : null;
}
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
  const absolute = (value) => {
    try {
      return safeUrl(new URL(value, url).href);
    } catch {
      return '';
    }
  };
  const microImage = doc.querySelector('[itemprop="image"]');
  const image = [
    ...[product.image || []]
      .flat()
      .map((value) => (typeof value === 'object' ? value?.contentUrl || value?.url : value)),
    microImage?.getAttribute('content'),
    microImage?.getAttribute('src'),
    microImage?.getAttribute('href'),
    meta('og:image:secure_url'),
    meta('og:image'),
    meta('twitter:image'),
  ]
    .filter((value) => typeof value === 'string' && value.trim())
    .map(absolute)
    .find(
      (value) =>
        value &&
        !/(?:^|\/)(?:no_goods_pic\d*|no[-_]?(?:image|photo|picture)(?:[-_]available)?|image[-_]not[-_]available|placeholder)(?:[._-]|$)/i.test(
          new URL(value).pathname,
        ),
    );
  if (image)
    c.links.push({
      id: crypto.randomUUID(),
      kind: 'Image',
      label: 'Product image',
      url: image,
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
    if (cells.length >= 2 && [...cells].slice(2).every((cell) => !clean(cell.textContent))) {
      const name = clean(cells[0].textContent).replace(/:$/, '').trim();
      const paths = /^(?:categor(?:y|ies)|product category|product classification)$/i.test(name)
        ? [...cells[1].querySelectorAll('a')].map((a) => clean(a.textContent)).filter(Boolean)
        : [];
      properties.push([name, paths.length ? paths.join(' > ') : clean(cells[1].textContent)]);
    }
  }
  for (const dt of doc.querySelectorAll('dt'))
    if (dt.nextElementSibling?.tagName === 'DD')
      properties.push([
        clean(dt.textContent).replace(/:$/, '').trim(),
        clean(dt.nextElementSibling.textContent),
      ]);
  const category = supplierCategory(doc, product, nodes, properties, meta);
  c.category = inferCategory(category?.value);
  if (category) c.categoryOrigin = supplierCategoryOrigin(c.category, supplier);
  for (const [name, value] of properties) {
    if (!name || !value || name.length > 100 || value.length > 500) continue;
    if (/^(manufacturer|mfr|brand)$/i.test(name)) c.manufacturer ||= value;
    else if (/^(manufacturer part number|mfr.*part.*|mpn|part number)$/i.test(name))
      c.mpn ||= value;
    else if (/^(lcsc.*part.*|digikey.*part.*|mouser.*part.*)$/i.test(name))
      c.supplierPart ||= value;
    else if (/^(package|package\s*\/\s*case|supplier device package|packaging)$/i.test(name))
      c.package ||= value;
    else if (/^(?:categor(?:y|ies)|product category|product classification)$/i.test(name)) continue;
    else if (
      !/^(price|stock|quantity available|quantity|availability)$/i.test(name) &&
      !c.attributes.some((a) => a.name === name)
    )
      c.attributes.push({ name, value, help: ATTRIBUTE_HELP[name] || '' });
  }
  if (category)
    c.attributes.push({
      name: 'Supplier category',
      value: category.value,
      help: `Original ${supplier} taxonomy, extracted from ${category.source}. The library category is a suggestion and can be changed independently.`,
    });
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
  const stock = extractSupplierStock(product, properties, doc);
  const checkedAt = new Date().toISOString();
  c.supplierData = {
    [supplier]: {
      provider: supplier,
      url,
      partNumber: c.supplierPart,
      ...stock,
      checkedAt,
      attemptedAt: checkedAt,
      error: '',
      product: Object.fromEntries(
        [
          'name',
          'mpn',
          'manufacturer',
          'supplierPart',
          'category',
          'package',
          'description',
          'attributes',
          'links',
        ].map((key) => [key, c[key]]),
      ),
    },
  };
  return {
    component: c,
    warnings: [
      'Review extracted fields against the datasheet before saving.',
      ...(!c.mpn ? ['The manufacturer part number was not found.'] : []),
      ...(category
        ? [
            c.category === 'Other'
              ? `Supplier category “${category.value}” has no matching library category; choose one or keep Other.`
              : `Suggested category: ${c.category}, from ${supplier}. Review it before saving.`,
          ]
        : ['No supplier category was found. Choose a category; the draft starts in Other.']),
      'Supplier stock is never used as your owned quantity.',
    ],
  };
}
export async function fetchSupplier(url, { signal } = {}) {
  if (!supplierFor(url)) throw new Error('Use an LCSC, Mouser, or DigiKey product link.');
  signal?.throwIfAborted();
  if (window.icitDesktop) {
    const html = await window.icitDesktop.fetchProduct(url);
    signal?.throwIfAborted();
    return parseSupplierHTML(html, url);
  }
  try {
    const timeout = AbortSignal.timeout(20000);
    const response = await fetch(url, {
      credentials: 'omit',
      cache: 'no-store',
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return parseSupplierHTML(await response.text(), url);
  } catch (e) {
    throw new Error(
      `The browser could not fetch this supplier (${e.message}). Use the desktop app, or save the product page as HTML and import it below.`,
    );
  }
}
export async function fetchCategoryFor(component, fetchProduct = fetchSupplier) {
  const url =
    component.supplier === 'LCSC' && /^C\d+$/i.test(component.supplierPart)
      ? `https://www.lcsc.com/product-detail/${component.supplierPart.toUpperCase()}.html`
      : component.links.find((link) => link.kind === 'Product' && supplierFor(link.url))?.url;
  if (!url)
    throw new Error(
      'No supported supplier product URL. Set a category manually or import the product link.',
    );
  const { component: fetched } = await fetchProduct(url);
  const key = (value) =>
    String(value || '')
      .trim()
      .toUpperCase()
      .replace(/\s+/g, '');
  const identifiers = ['mpn', 'supplierPart'].filter((field) => component[field] && fetched[field]);
  if (
    !identifiers.length ||
    identifiers.some((field) => key(component[field]) !== key(fetched[field]))
  )
    throw new Error(
      'The fetched part number could not be verified against this row. Category was left unchanged.',
    );
  const attribute = fetched.attributes.find((a) => a.name === 'Supplier category');
  if (!attribute)
    throw new Error('No category was found on the supplier page. Choose one manually.');
  return { category: fetched.category, categoryOrigin: fetched.categoryOrigin, attribute };
}
export async function fetchAsset(url, { signal } = {}) {
  signal?.throwIfAborted();
  if (!safeUrl(url) || !url.startsWith('https:'))
    throw new Error('Downloading requires a public HTTPS link.');
  if (window.icitDesktop) {
    const r = await window.icitDesktop.fetchAsset(url);
    signal?.throwIfAborted();
    return { ...r, data: new Uint8Array(r.data) };
  }
  let response;
  try {
    response = await fetch(url, {
      credentials: 'omit',
      cache: 'no-store',
      signal: signal
        ? AbortSignal.any([signal, AbortSignal.timeout(20000)])
        : AbortSignal.timeout(20000),
    });
  } catch {
    signal?.throwIfAborted();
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

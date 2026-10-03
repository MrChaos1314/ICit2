const https = require('node:https');
const dns = require('node:dns');
const net = require('node:net');

function publicAddress(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return !(
      a === 0 ||
      a === 10 ||
      a === 127 ||
      a >= 224 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 198 && [18, 19].includes(b))
    );
  }
  if (net.isIPv6(ip)) {
    const s = ip.toLowerCase();
    // Permit only global unicast IPv6. This excludes mapped IPv4, loopback,
    // link-local, unique-local, multicast and transition address ranges.
    return (
      /^[23][0-9a-f]{3}:/.test(s) &&
      !s.startsWith('2001:db8:') &&
      !s.startsWith('2002:') &&
      !s.startsWith('2001:0:')
    );
  }
  return false;
}
function supplierHost(host) {
  return /(^|\.)(lcsc\.com|mouser\.(com|de|co\.uk|fr|it|es|cn|jp|in|ca)|digikey\.(com|de|co\.uk|fr|it|es|ca|cn|jp|at|ch|nl))$/.test(
    host,
  );
}
function fetchPublic(value, { supplier = false, limit = 20 * 1024 * 1024, redirects = 0 } = {}) {
  return new Promise((resolve, reject) => {
    let url;
    try {
      url = new URL(value);
      if (
        url.protocol !== 'https:' ||
        url.username ||
        url.password ||
        (url.port && url.port !== '443') ||
        (supplier && !supplierHost(url.hostname))
      )
        throw new Error('Only public HTTPS URLs are allowed for this download.');
      if (redirects > 5) throw new Error('Too many download redirects.');
      const literal = url.hostname.replace(/^\[|\]$/g, '');
      if (net.isIP(literal) && !publicAddress(literal))
        throw new Error('Private network addresses are not allowed.');
    } catch (e) {
      reject(e);
      return;
    }
    const request = https.get(
      url,
      {
        headers: {
          'User-Agent': 'ICit2/0.11.1 (component inventory)',
          Accept: supplier ? 'text/html,application/xhtml+xml' : '*/*',
          'Accept-Encoding': 'identity',
        },
        // Resolve and validate the exact address used by the socket, including redirects.
        lookup(host, options, cb) {
          dns.lookup(host, { all: true }, (error, addresses) => {
            if (error) return cb(error);
            if (!addresses.length || addresses.some((a) => !publicAddress(a.address)))
              return cb(new Error('Private network addresses are not allowed.'));
            if (options.all) cb(null, addresses);
            else cb(null, addresses[0].address, addresses[0].family);
          });
        },
      },
      (response) => {
        if ([301, 302, 303, 307, 308].includes(response.statusCode)) {
          response.resume();
          if (!response.headers.location) {
            reject(new Error('Invalid download redirect.'));
            return;
          }
          fetchPublic(new URL(response.headers.location, url).href, {
            supplier,
            limit,
            redirects: redirects + 1,
          }).then(resolve, reject);
          return;
        }
        if (response.statusCode !== 200) {
          response.resume();
          reject(
            new Error(
              `Download returned HTTP ${response.statusCode}. The supplier may require you to save the page in your browser and import its HTML.`,
            ),
          );
          return;
        }
        let size = 0;
        const chunks = [];
        response.on('data', (chunk) => {
          size += chunk.length;
          if (size > limit) {
            request.destroy(new Error('Download exceeds the size limit.'));
            return;
          }
          chunks.push(chunk);
        });
        response.on('error', reject);
        response.on('end', () =>
          resolve({
            data: Buffer.concat(chunks),
            mime: (response.headers['content-type'] || 'application/octet-stream').split(';')[0],
            name: decodeURIComponent(url.pathname.split('/').pop()) || 'attachment',
          }),
        );
      },
    );
    const timer = setTimeout(
      () => request.destroy(new Error('Download timed out after 25 seconds.')),
      25000,
    );
    request.on('close', () => clearTimeout(timer));
    request.on('error', reject);
  });
}
module.exports = { fetchPublic, publicAddress, supplierHost };

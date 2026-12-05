// family.belpire.com: a small private-ish hub for the owner's family (the Christmas page and its wheel).
// Same Worker and static files as belpire.com; the hostname decides what is served.
//   family.belpire.com/<path>  → site/family/<path>  (shared fonts pass through; the icons are its own)
//   belpire.com/family/...     → 301 to family.belpire.com
//   family.belpire.com/api/*   → the normal API (the Secret Santa wheel, worker/family-santa.js)
// Other hosts (local dev, preview URLs) serve /family/ as a normal folder.

const MAIN_HOSTS = new Set(['belpire.com', 'www.belpire.com']);
// The family site has its own icons (a Christmas tree) in site/family/, so only the fonts are shared.
const SHARED = [/^\/fonts\//, /^\/fonts\.css$/];

export const isFamilyHost = (hostname) => hostname === 'family.belpire.com' || hostname.startsWith('family.localhost');

// Returns null (not ours), { path } (serve this static path) or { redirect, status }.
export function familyRoute(url) {
  const { hostname, pathname, search } = url;
  if (isFamilyHost(hostname)) {
    if (SHARED.some((re) => re.test(pathname))) return { path: pathname };
    if (pathname.startsWith('/api/')) return null;
    return { path: `/family${pathname}` };
  }
  if (MAIN_HOSTS.has(hostname) && (pathname === '/family' || pathname.startsWith('/family/'))) {
    return { redirect: `https://family.belpire.com${pathname.slice('/family'.length) || '/'}${search}`, status: 301 };
  }
  return null;
}

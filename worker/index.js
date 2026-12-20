// belpire-site Worker — belpire.com
//
// Almost everything is static files from site/. The Worker sees every request first (run_worker_first in
// wrangler.jsonc) so it can serve bureau.belpire.com from site/bureau/; /api/* and /auth/* are code, the
// rest goes straight to the static files. It also runs the Cron Trigger.

import { syncCoinRoles } from './coin-roles.js';
import { handleSnapshot, refresh } from './star-citizen.js';
import { handleMarket, handleShip, refreshMarket } from './sc-market.js';
import { handleScan } from './sc-scan.js';
import { handleBuilder, refreshBuilder } from './sc-builder.js';
import { handleImg, handleItem, handlePartImg } from './sc-img.js';
import { handleShop } from './sc-shop.js';
import { handleArmor } from './sc-armor.js';
import { handleWeapons } from './sc-weapons.js';
import { handleBlueprints, handleBlueprint } from './sc-blueprints.js';
import { hasGameBlueprints, handleGameList, handleGameOne } from './sc-bpdata.js';
import { handleZones } from './sc-zones.js';
import { handleLocations } from './sc-locations.js';
import { handleMiningGear } from './sc-mining-gear.js';
import { handleGunRates } from './sc-gun-rates.js';
import { handleLogin, handleCallback, handleLogout, inviteFor } from './auth.js';
import { handlePolls, purgeOldBallots } from './polls.js';
import { handleOddities, purgeStaleUploads } from './oddities.js';
import { liveStatus } from './live.js';
import { readSession } from './auth.js';
import { memberInfo } from './polls.js';
import { handlePasses, syncPendingPasses, passStatus } from './passes.js';
import { handleStaffChat, purgeStaffMessages } from './staff-chat.js';
import { handleTickets, payAttendance, weeklyHighScores } from './tickets.js';
import { handleMidway, purgeOldPlays } from './midway.js';
import { handleInteraction } from './interactions.js';
import { handleMe } from './me.js';
import { bureauRoute, isBureauHost } from './bureau.js';
import { familyRoute } from './family.js';
import { handleFamilySanta } from './family-santa.js';
import { handleFamilyBingo } from './family-bingo.js';
import { handleCompanionAuth, handleProfile } from './companion.js';
import { handleDevices } from './companion-devices.js';
import { handleCompanionData } from './companion-data.js';

const API_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'"
};

function json(body, status = 200, extra = {}) {
  return new Response(JSON.stringify(body), { status, headers: { ...API_HEADERS, ...extra } });
}

// The family page embeds Spotify's player for its soundtrack, so its pages (only) may frame open.spotify.com.
export const FAMILY_FRAME_SRC = 'https://open.spotify.com';
function familyHeaders(res) {
  const csp = res.headers.get('Content-Security-Policy');
  if (!csp || !/text\/html/.test(res.headers.get('Content-Type') || '')) return res;
  const out = new Response(res.body, res);
  out.headers.set('Content-Security-Policy', `${csp.replace(/;?\s*$/, '')}; frame-src ${FAMILY_FRAME_SRC}`);
  return out;
}

const methodNotAllowed = (allow) => json({ error: 'method not allowed' }, 405, { Allow: allow });

// A subdomain served from a folder of the static site (bureau.belpire.com from site/bureau/, family.belpire.com
// from site/family/): the page and its own files come from that folder; anything missing goes to its front page.
async function serveFolder(request, env, path, folder) {
  const target = new URL(request.url);
  target.pathname = path;
  const res = await env.ASSETS.fetch(new Request(target, request));
  // The static server tidies URLs (adds a trailing slash, drops index.html); keep those redirects on this host.
  const loc = res.headers.get('Location');
  if (res.status >= 300 && res.status < 400 && loc) {
    const next = new URL(loc, target);
    if (next.origin === target.origin && next.pathname.startsWith(`${folder}/`)) return Response.redirect(`${target.origin}${next.pathname.slice(folder.length)}${next.search}`, res.status);
  }
  if (res.status === 404 && (request.method === 'GET' || request.method === 'HEAD')) return Response.redirect(`${new URL(request.url).origin}/`, 302);
  if (folder === '/family') return familyHeaders(res);
  return res;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const { pathname } = url;
    const isGet = request.method === 'GET' || request.method === 'HEAD';

    const bureau = bureauRoute(url);
    if (bureau) return bureau.redirect ? Response.redirect(bureau.redirect, bureau.status) : serveFolder(request, env, bureau.path, '/bureau');
    const family = familyRoute(url);
    if (family) return family.redirect ? Response.redirect(family.redirect, family.status) : serveFolder(request, env, family.path, '/family');

    if (pathname.startsWith('/auth/')) {
      if (isBureauHost(url.hostname)) return handleCompanionAuth(request, env, ctx);
      if (pathname === '/auth/login') return isGet ? handleLogin(request, env) : methodNotAllowed('GET, HEAD');
      if (pathname === '/auth/callback') return isGet ? handleCallback(request, env, ctx) : methodNotAllowed('GET, HEAD');
      if (pathname === '/auth/logout') return request.method === 'POST' ? handleLogout(request) : methodNotAllowed('POST');
      return json({ error: 'not found' }, 404);
    }

    if (!pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    if (pathname === '/api/family/santa' || pathname.startsWith('/api/family/santa/')) return handleFamilySanta(request, env);
    if (pathname.startsWith('/api/family/bingo/')) return handleFamilyBingo(request, env);
    if (pathname === '/api/polls' || pathname.startsWith('/api/polls/')) return handlePolls(request, env, ctx);
    if (pathname === '/api/oddities' || pathname.startsWith('/api/oddities/')) return handleOddities(request, env, ctx);
    if (pathname === '/api/passes' || pathname.startsWith('/api/passes/')) return handlePasses(request, env);
    if (pathname === '/api/backstage/messages' || pathname.startsWith('/api/backstage/messages/')) return handleStaffChat(request, env);
    if (pathname === '/api/tickets' || pathname.startsWith('/api/tickets/')) return handleTickets(request, env);
    if (pathname.startsWith('/api/midway/')) return handleMidway(request, env);
    if (pathname === '/api/discord/interactions') return handleInteraction(request, env, ctx);
    if (pathname === '/api/companion/profile' && isBureauHost(url.hostname)) return handleProfile(request, env);
    if ((pathname === '/api/companion/pair' || pathname === '/api/companion/pair/new' || pathname === '/api/companion/devices' || pathname === '/api/companion/inbox' || pathname === '/api/companion/inbox/ack' || pathname === '/api/companion/wishlist' || pathname === '/api/companion/state') && isBureauHost(url.hostname)) return handleDevices(request, env);
    if (pathname === '/api/companion/data' && isBureauHost(url.hostname)) return handleCompanionData(request);
    if (pathname === '/api/me') return isGet ? handleMe(request, env) : methodNotAllowed('GET, HEAD');
    if (pathname === '/api/sc-scan') {
      if (request.method !== 'POST') return methodNotAllowed('POST');
      const { status, body } = await handleScan(request, env);
      return json(body, status, { 'Cache-Control': 'no-store' });
    }
    if (!isGet) return methodNotAllowed('GET, HEAD');

    if (pathname === '/api/live') {
      const status = await liveStatus(env).catch((err) => {
        console.warn(`Live status failed: ${err.message}`);
        return { live: false, streamers: [], onStage: [], event: null, joinUrl: null };
      });
      // Everyone sees who is live; only signed-in members of the server get the link into The Main Stage.
      let access = 'signin';
      if (status.live) {
        const session = await readSession(request, env);
        if (session) {
          const who = await memberInfo(env, session).catch(() => ({ member: false }));
          if (!who.member) access = 'not_member';
          else {
            const pass = passStatus(env, who);
            access = pass === 'has_pass' || pass === 'not_required' ? 'member' : pass === 'pending' ? 'pass_pending' : 'no_pass';
          }
        }
      }
      const body = { ...status, access, joinUrl: access === 'member' ? status.joinUrl : null };
      return json(body, 200, { 'Cache-Control': 'private, no-store', Vary: 'Cookie' });
    }
    if (pathname === '/api/star-citizen') {
      const snapshot = await handleSnapshot(env, ctx);
      return json(snapshot, 200, { 'Cache-Control': 'public, max-age=60' });
    }
    if (pathname === '/api/sc-market') {
      const market = await handleMarket(env, ctx);
      return json(market, 200, { 'Cache-Control': 'public, max-age=300' });
    }
    if (pathname === '/api/sc-ship') {
      const { status, body } = await handleShip(url, ctx);
      return json(body, status, { 'Cache-Control': status === 200 ? 'public, max-age=3600' : 'no-store' });
    }
    if (pathname === '/api/sc-img') return handleImg(url, ctx);
    if (pathname === '/api/sc-item') {
      const { status, body } = await handleItem(url, env, ctx);
      return json(body, status, { 'Cache-Control': status === 200 ? 'public, max-age=3600' : 'no-store' });
    }
    if (pathname === '/api/sc-armor') {
      const { status, body } = await handleArmor(env, ctx);
      return json(body, status, { 'Cache-Control': status === 200 ? 'public, max-age=3600' : 'no-store' });
    }
    if (pathname === '/api/sc-weapons') {
      const { status, body } = await handleWeapons(env, ctx);
      return json(body, status, { 'Cache-Control': status === 200 ? 'public, max-age=3600' : 'no-store' });
    }
    if (pathname === '/api/sc-blueprints') {
      const { status, body } = hasGameBlueprints() ? handleGameList() : await handleBlueprints(env, ctx);
      return json(body, status === 206 ? 200 : status, { 'Cache-Control': status === 200 ? 'public, max-age=3600' : 'no-store' });
    }
    if (pathname === '/api/sc-blueprint') {
      const { status, body } = hasGameBlueprints() ? handleGameOne(url) : await handleBlueprint(url, env, ctx);
      return json(body, status, { 'Cache-Control': status === 200 ? 'public, max-age=3600' : 'no-store' });
    }
    if (pathname === '/api/sc-partimg') {
      const { status, body } = await handlePartImg(url, env);
      return json(body, status, { 'Cache-Control': status === 200 ? 'public, max-age=3600' : 'no-store' });
    }
    if (pathname === '/api/sc-gun-rates') {
      const { status, body } = handleGunRates();
      return json(body, status, { 'Cache-Control': 'public, max-age=3600' });
    }
    if (pathname === '/api/sc-mining-gear') {
      const { status, body } = handleMiningGear();
      return json(body, status, { 'Cache-Control': 'public, max-age=3600' });
    }
    if (pathname === '/api/sc-locations') {
      const { status, body } = handleLocations();
      return json(body, status, { 'Cache-Control': 'public, max-age=3600' });
    }
    if (pathname === '/api/sc-zones') {
      const { status, body } = await handleZones(url, env);
      return json(body, status, { 'Cache-Control': status === 200 && !body.fresh ? 'public, max-age=3600' : 'no-store' });
    }
    if (pathname === '/api/sc-shop') {
      const { status, body } = await handleShop(ctx);
      return json(body, status, { 'Cache-Control': status === 200 ? 'public, max-age=3600' : 'no-store' });
    }
    if (pathname === '/api/sc-builder') {
      const body = await handleBuilder(env);
      return json(body, 200, { 'Cache-Control': body.ready ? 'public, max-age=900' : 'no-store' });
    }
    if (pathname === '/api/invite') {
      const { status, body } = await inviteFor(request, env);
      return json(body, status, { 'Cache-Control': 'private, no-store', Vary: 'Cookie' });
    }
    return json({ error: 'not found' }, 404);
  },

  async scheduled(controller, env, ctx) {
    ctx.waitUntil(refresh(env, { notify: true }));
    ctx.waitUntil(refreshMarket(env).catch((err) => console.warn(`Market refresh failed: ${err.message}`)));
    ctx.waitUntil(refreshBuilder(env, { lock: true }).catch((err) => console.warn(`Ship builder refresh failed: ${err.message}`)));
    ctx.waitUntil(purgeOldBallots(env).catch((err) => console.warn(`Ballot purge failed: ${err.message}`)));
    ctx.waitUntil(syncPendingPasses(env).catch((err) => console.warn(`Pass sync failed: ${err.message}`)));
    ctx.waitUntil(weeklyHighScores(env).catch((err) => console.warn(`Weekly High Scores failed: ${err.message}`)));
    ctx.waitUntil(payAttendance(env).catch((err) => console.warn(`Attendance pay failed: ${err.message}`)));
    ctx.waitUntil(purgeStaffMessages(env).catch((err) => console.warn(`Staff message purge failed: ${err.message}`)));
    ctx.waitUntil(purgeOldPlays(env).catch((err) => console.warn(`Midway play purge failed: ${err.message}`)));
    ctx.waitUntil(purgeStaleUploads(env).catch((err) => console.warn(`Oddity upload cleanup failed: ${err.message}`)));
    ctx.waitUntil(syncCoinRoles(env).catch((err) => console.warn(`Coin role sync failed: ${err.message}`)));
  }
};

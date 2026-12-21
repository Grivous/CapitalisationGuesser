// Classement de CapitalisationGuesser : Cloudflare Worker + base D1 liée sous le nom DB.
// GET  /?challenge=france  -> classement du défi (« global » par défaut)
// POST /         -> enregistre la partie d'un joueur connecté, puis renvoie le classement avec sa place
// GET  /login    -> envoie le joueur chez Google ; /callback reçoit la réponse et le ramène au jeu avec un code
// POST /session  -> échange ce code contre une session ; /name choisit le pseudo ; /logout ; /delete
// Réglages à créer sur Cloudflare : GOOGLE_CLIENT_ID (variable) et GOOGLE_CLIENT_SECRET (secret).
const SITE = 'https://capitalisationguesser.grivous.com/';
const ORIGINS = ['https://capitalisationguesser.grivous.com', 'https://grivous.github.io'];
const ROUNDS = 5, MAX = 1000, TOP = 10, PER_MINUTE = 6;
const CHALLENGE = /^[a-z0-9-]{1,30}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const HEX = /^[0-9a-f]{64}$/;
const DAY = 86400000, SESSION = 180 * DAY, TICKET = 60000;

let ready;
const recent = new Map();

async function prepare(db) {
  await db.prepare('CREATE TABLE IF NOT EXISTS scores (game TEXT PRIMARY KEY, player TEXT NOT NULL, name TEXT NOT NULL, score INTEGER NOT NULL, day TEXT NOT NULL, at INTEGER NOT NULL)').run();
  // Les scores enregistrés avant les défis par pays restent dans le défi global.
  try { await db.prepare("ALTER TABLE scores ADD COLUMN challenge TEXT NOT NULL DEFAULT 'global'").run(); }
  catch (e) { if (!/duplicate column/i.test(String(e))) throw e; }
  await db.prepare('CREATE INDEX IF NOT EXISTS scores_challenge ON scores (challenge, day)').run();
  // `id` vient de Google, `player` est l'identifiant interne placé sur les scores. Codes et sessions : empreintes seulement.
  await db.prepare('CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, player TEXT NOT NULL UNIQUE, name TEXT, key TEXT UNIQUE, at INTEGER NOT NULL, blocked INTEGER NOT NULL DEFAULT 0)').run();
  await db.prepare('CREATE TABLE IF NOT EXISTS tickets (hash TEXT PRIMARY KEY, user TEXT NOT NULL, proof TEXT NOT NULL, until INTEGER NOT NULL)').run();
  await db.prepare('CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, user TEXT NOT NULL, until INTEGER NOT NULL)').run();
}
function setup(db) {
  return ready ??= prepare(db).catch(e => { ready = undefined; throw e; });
}

// Limite d'envois par adresse, gardée en mémoire seulement : aucune adresse n'est enregistrée.
function tooMany(ip, now) {
  if (recent.size > 5000) recent.clear();
  const times = (recent.get(ip) || []).filter(t => now - t < 60000);
  times.push(now);
  recent.set(ip, times);
  return times.length > PER_MINUTE;
}

const hex = bytes => [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, '0')).join('');
const secret = () => hex(crypto.getRandomValues(new Uint8Array(32)));
const sha = async text => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));

function readName(v) {
  if (typeof v !== 'string') return null;
  const name = v.normalize('NFC').replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '').replace(/\s+/g, ' ').trim();
  return name && [...name].length <= 16 ? name : null;
}
function readGame(b) {
  if (!b || typeof b !== 'object') return null;
  if (typeof b.challenge !== 'string' || !CHALLENGE.test(b.challenge) || !UUID.test(b.game)) return null;
  if (!Array.isArray(b.points) || b.points.length !== ROUNDS) return null;
  if (!b.points.every(p => Number.isInteger(p) && p >= 0 && p <= MAX)) return null;
  return {challenge: b.challenge, game: b.game, score: b.points.reduce((a, p) => a + p, 0)};
}

// Départ chez Google. `state` protège l'aller-retour, `proof` réserve le code final au navigateur qui a cliqué.
function login(url, env) {
  const proof = url.searchParams.get('proof') || '';
  if (!HEX.test(proof)) return new Response('Lien de connexion invalide', {status: 400});
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) return goBack('erreur');
  const state = secret();
  const to = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  to.search = new URLSearchParams({client_id: env.GOOGLE_CLIENT_ID, redirect_uri: url.origin + '/callback', response_type: 'code', scope: 'openid', state, nonce: state, prompt: 'select_account'});
  return new Response(null, {status: 302, headers: {'Location': to.href, 'Cache-Control': 'no-store', 'Set-Cookie': `__Host-login=${state}.${proof}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=600`}});
}
function goBack(code) {
  return new Response(null, {status: 302, headers: {'Location': `${SITE}#connexion=${code}`, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'Set-Cookie': '__Host-login=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0'}});
}
async function callback(url, request, env, now) {
  const [, state, proof] = (request.headers.get('Cookie') || '').match(/(?:^|;\s*)__Host-login=([0-9a-f]{64})\.([0-9a-f]{64})(?:;|$)/) || [];
  const code = url.searchParams.get('code');
  if (!state || url.searchParams.get('state') !== state || !code) return goBack('erreur');
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', signal: AbortSignal.timeout(10000),
    body: new URLSearchParams({code, client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, redirect_uri: url.origin + '/callback', grant_type: 'authorization_code'})
  });
  if (!r.ok) { console.error('Google', r.status); return goBack('erreur'); }
  // Le jeton arrive directement de Google en HTTPS : on vérifie son contenu, sa signature n'apporterait rien de plus.
  const part = String((await r.json()).id_token).split('.')[1] || '';
  const id = JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/')));
  if (!['https://accounts.google.com', 'accounts.google.com'].includes(id.iss) || id.aud !== env.GOOGLE_CLIENT_ID || id.nonce !== state || !(id.exp * 1000 > now) || typeof id.sub !== 'string' || !id.sub) return goBack('erreur');
  const user = 'google:' + id.sub, ticket = secret();
  await setup(env.DB);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM tickets WHERE until < ?1').bind(now),
    env.DB.prepare('DELETE FROM sessions WHERE until < ?1').bind(now),
    env.DB.prepare('INSERT OR IGNORE INTO users (id, player, at) VALUES (?1, ?2, ?3)').bind(user, crypto.randomUUID(), now),
    env.DB.prepare('INSERT INTO tickets (hash, user, proof, until) VALUES (?1, ?2, ?3, ?4)').bind(await sha(ticket), user, proof, now + TICKET)
  ]);
  return goBack(ticket);
}

const userById = async (db, id) => (await db.prepare('SELECT id, player, name, blocked FROM users WHERE id = ?1').bind(id).all()).results[0] || null;
async function sessionOf(request, db, now) {
  const token = (request.headers.get('Authorization') || '').replace(/^Bearer /, '');
  if (!HEX.test(token)) return null;
  const hash = await sha(token);
  const s = (await db.prepare('SELECT user FROM sessions WHERE hash = ?1 AND until > ?2').bind(hash, now).all()).results[0];
  const user = s && await userById(db, s.user);
  return user ? {...user, hash} : null;
}

// Les demandes sur le compte. Renvoie [réponse, statut].
async function account(path, body, request, db, now) {
  if (path === '/session') {
    if (!HEX.test(body?.code) || typeof body.verifier !== 'string') return [{error: 'Connexion invalide'}, 400];
    const t = (await db.prepare('DELETE FROM tickets WHERE hash = ?1 RETURNING user, proof, until').bind(await sha(body.code)).all()).results[0];
    if (!t || t.until < now || t.proof !== await sha(body.verifier)) return [{error: 'Connexion expirée, réessayez'}, 400];
    const token = secret();
    await db.prepare('INSERT INTO sessions (hash, user, until) VALUES (?1, ?2, ?3)').bind(await sha(token), t.user, now + SESSION).run();
    return [{token, name: (await userById(db, t.user))?.name ?? null}, 200];
  }
  const me = await sessionOf(request, db, now);
  if (!me) return [{error: 'Connectez-vous à nouveau'}, 401];
  if (path === '/logout') {
    await db.prepare('DELETE FROM sessions WHERE hash = ?1').bind(me.hash).run();
    return [{ok: true}, 200];
  }
  if (path === '/delete') {
    // Un compte bloqué garde son identifiant : sinon il suffirait de le supprimer pour revenir.
    await db.batch([
      db.prepare('DELETE FROM scores WHERE player = ?1').bind(me.player),
      db.prepare('DELETE FROM sessions WHERE user = ?1').bind(me.id),
      db.prepare('DELETE FROM tickets WHERE user = ?1').bind(me.id),
      db.prepare('UPDATE users SET name = NULL, key = NULL WHERE id = ?1').bind(me.id),
      db.prepare('DELETE FROM users WHERE id = ?1 AND blocked = 0').bind(me.id)
    ]);
    return [{ok: true}, 200];
  }
  if (path === '/name') {
    const name = readName(body?.name);
    if (!name) return [{error: 'Pseudo invalide : 1 à 16 caractères'}, 400];
    if (me.name) return [{name: me.name}, 200];
    try { await db.prepare('UPDATE users SET name = ?1, key = ?2 WHERE id = ?3 AND name IS NULL').bind(name, name.normalize('NFKC').toLowerCase(), me.id).run(); }
    catch (e) { if (/unique/i.test(String(e))) return [{error: 'Ce pseudo est déjà pris'}, 409]; throw e; }
    return [{name: (await userById(db, me.id))?.name ?? null}, 200];
  }
  return [{error: 'Adresse inconnue'}, 404];
}

// Un joueur n'apparaît qu'une fois, avec son meilleur score.
async function board(db, player, challenge, day) {
  const {results} = await db.prepare(`
    WITH best AS (SELECT player, name, MAX(score) AS score, at FROM scores WHERE challenge = ?2 AND player NOT IN (SELECT player FROM users WHERE blocked = 1) ${day ? 'AND day = ?3' : ''} GROUP BY player),
    ranked AS (SELECT *, ROW_NUMBER() OVER (ORDER BY score DESC, at) AS rank, COUNT(*) OVER () AS total FROM best)
    SELECT player, name, score, rank, total FROM ranked WHERE rank <= ${TOP} OR player = ?1 ORDER BY rank`)
    .bind(...(day ? [player, challenge, day] : [player, challenge])).all();
  return {
    total: results[0]?.total ?? 0,
    rows: results.map(r => ({rank: r.rank, name: r.name, score: r.score, me: r.player === player}))
  };
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin');
    const headers = {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Vary': 'Origin'};
    if (ORIGINS.includes(origin)) headers['Access-Control-Allow-Origin'] = origin;
    const reply = (data, status = 200) => new Response(JSON.stringify(data), {status, headers});

    if (request.method === 'OPTIONS') {
      return new Response(null, {status: 204, headers: {...headers, 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Access-Control-Max-Age': '86400'}});
    }
    if (request.method !== 'GET' && request.method !== 'POST') return reply({error: 'Méthode refusée'}, 405);

    try {
      const now = Date.now();
      const today = new Date(now).toLocaleDateString('sv-SE', {timeZone: 'Europe/Paris'});
      const url = new URL(request.url), path = url.pathname, db = env.DB;
      if (request.method === 'GET' && path === '/login') return login(url, env);
      if (request.method === 'GET' && path === '/callback') return await callback(url, request, env, now).catch(e => { console.error(e); return goBack('erreur'); });

      let challenge = url.searchParams.get('challenge') || 'global', body = null;
      if (!CHALLENGE.test(challenge)) return reply({error: 'Défi inconnu'}, 400);
      if (request.method === 'POST') {
        if (!ORIGINS.includes(origin)) return reply({error: 'Origine refusée'}, 403);
        if (tooMany(path + ' ' + (request.headers.get('CF-Connecting-IP') || ''), now)) return reply({error: 'Trop d\'envois, réessayez dans une minute'}, 429);
        const text = await request.text();
        if (text.length <= 1000) try { body = JSON.parse(text); } catch {}
      }
      await setup(db);
      if (request.method === 'POST' && path !== '/') return reply(...await account(path, body, request, db, now));
      if (path !== '/') return reply({error: 'Adresse inconnue'}, 404);

      const me = await sessionOf(request, db, now), player = me?.player || '';
      if (request.method === 'POST') {
        if (!me) return reply({error: 'Connectez-vous pour enregistrer votre score'}, 401);
        if (me.blocked) return reply({error: 'Ce compte ne peut plus enregistrer de score'}, 403);
        if (!me.name) return reply({error: 'Choisissez d\'abord un pseudo'}, 409);
        const g = readGame(body);
        if (!g) return reply({error: 'Partie invalide'}, 400);
        challenge = g.challenge;
        await db.prepare('INSERT OR IGNORE INTO scores (game, player, name, score, day, at, challenge) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)')
          .bind(g.game, player, me.name, g.score, today, now, challenge).run();
      }
      const [day, all] = await Promise.all([board(db, player, challenge, today), board(db, player, challenge, null)]);
      return reply({challenge, account: me && {name: me.name}, today: day, all});
    } catch (e) {
      console.error(e);
      return reply({error: 'Classement indisponible'}, 500);
    }
  }
};

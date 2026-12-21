// Classement de CapitalisationGuesser : Cloudflare Worker + base D1 liée sous le nom DB.
// GET  /?challenge=france  -> classement du défi (« global » par défaut)
// POST /  -> enregistre une partie, puis renvoie le classement avec la place du joueur
const ORIGINS = ['https://grivous.github.io'];
const ROUNDS = 5, MAX = 1000, TOP = 10, PER_MINUTE = 6;
const CHALLENGE = /^[a-z0-9-]{1,30}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

let ready;
const recent = new Map();

async function prepare(db) {
  await db.prepare('CREATE TABLE IF NOT EXISTS scores (game TEXT PRIMARY KEY, player TEXT NOT NULL, name TEXT NOT NULL, score INTEGER NOT NULL, day TEXT NOT NULL, at INTEGER NOT NULL)').run();
  // Les scores enregistrés avant les défis par pays restent dans le défi global.
  try { await db.prepare("ALTER TABLE scores ADD COLUMN challenge TEXT NOT NULL DEFAULT 'global'").run(); }
  catch (e) { if (!/duplicate column/i.test(String(e))) throw e; }
  await db.prepare('CREATE INDEX IF NOT EXISTS scores_challenge ON scores (challenge, day)').run();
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

function readGame(b) {
  if (!b || typeof b !== 'object' || typeof b.name !== 'string') return null;
  const name = b.name.normalize('NFC').replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '').replace(/\s+/g, ' ').trim();
  if (!name || [...name].length > 16) return null;
  const challenge = b.challenge ?? 'global';
  if (typeof challenge !== 'string' || !CHALLENGE.test(challenge)) return null;
  if (!UUID.test(b.game) || !UUID.test(b.player)) return null;
  if (!Array.isArray(b.points) || b.points.length !== ROUNDS) return null;
  if (!b.points.every(p => Number.isInteger(p) && p >= 0 && p <= MAX)) return null;
  return {name, challenge, game: b.game, player: b.player, score: b.points.reduce((a, p) => a + p, 0)};
}

// Un joueur n'apparaît qu'une fois, avec son meilleur score.
async function board(db, player, challenge, day) {
  const {results} = await db.prepare(`
    WITH best AS (SELECT player, name, MAX(score) AS score, at FROM scores WHERE challenge = ?2 ${day ? 'AND day = ?3' : ''} GROUP BY player),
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
      return new Response(null, {status: 204, headers: {...headers, 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400'}});
    }
    if (request.method !== 'GET' && request.method !== 'POST') return reply({error: 'Méthode refusée'}, 405);

    try {
      const now = Date.now();
      const today = new Date(now).toLocaleDateString('sv-SE', {timeZone: 'Europe/Paris'});
      let player = '', challenge = new URL(request.url).searchParams.get('challenge') || 'global';
      if (!CHALLENGE.test(challenge)) return reply({error: 'Défi inconnu'}, 400);
      if (request.method === 'POST') {
        if (!ORIGINS.includes(origin)) return reply({error: 'Origine refusée'}, 403);
        if (tooMany(request.headers.get('CF-Connecting-IP') || '', now)) return reply({error: 'Trop d\'envois, réessayez dans une minute'}, 429);
        const text = await request.text();
        let body = null;
        if (text.length <= 1000) try { body = JSON.parse(text); } catch {}
        const g = readGame(body);
        if (!g) return reply({error: 'Partie invalide'}, 400);
        player = g.player; challenge = g.challenge;
        await setup(env.DB);
        await env.DB.prepare('INSERT OR IGNORE INTO scores (game, player, name, score, day, at, challenge) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)')
          .bind(g.game, g.player, g.name, g.score, today, now, g.challenge).run();
      } else await setup(env.DB);
      const [day, all] = await Promise.all([board(env.DB, player, challenge, today), board(env.DB, player, challenge, null)]);
      return reply({challenge, today: day, all});
    } catch (e) {
      console.error(e);
      return reply({error: 'Classement indisponible'}, 500);
    }
  }
};

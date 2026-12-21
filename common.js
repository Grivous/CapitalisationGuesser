// Partagé par le jeu (index.html) et la liste des entreprises (liste.html). À charger après data.js.
const byId = Object.fromEntries(COMPANIES.map(c => [c.id, c]));
const sorted = [...COMPANIES].sort((a, b) => a.cap - b.cap);
const fr = n => n.toLocaleString('fr-FR', {maximumSignificantDigits: 3});
const pts = n => n.toLocaleString('fr-FR');
const fmt = v => v < 1e9 ? fr(v / 1e6) + ' M$' : fr(v / 1e9) + ' Md$';

// Les quatre indices d'une entreprise. La comparaison nomme deux entreprises, la fourchette donne leurs valeurs :
// au plus 3 fois moins et 3 fois plus que la réponse, ou la plus proche s'il n'y en a pas. Elles sont tirées au
// hasard dans tout le jeu, même pour un défi par pays, sauf parmi `excluded` (la partie en cours).
function makeHints(c, excluded = []) {
  const free = sorted.filter(x => !excluded.includes(x.id)), pick = l => l[Math.floor(Math.random() * l.length)];
  const below = free.filter(x => x.cap < c.cap), above = free.filter(x => x.cap > c.cap);
  const under = pick(below.filter(x => x.cap >= c.cap / 3 && x.cap <= c.cap / 1.15)) || below.at(-1);
  const over = pick(above.filter(x => x.cap <= c.cap * 3 && x.cap >= c.cap * 1.15)) || above[0];
  return {
    does: {text: c.does},
    rank: {text: `${pts(c.rank)}${c.rank === 1 ? 're' : 'e'} capitalisation mondiale`},
    peers: {text: 'Vaut ' + [under && `plus que ${under.name}`, over && `moins que ${over.name}`].filter(Boolean).join(', ')},
    range: {
      text: !under ? `Moins de ${fmt(over.cap)}` : !over ? `Plus de ${fmt(under.cap)}` : `Entre ${fmt(under.cap)} et ${fmt(over.cap)}`,
      under: under?.id, over: over?.id
    }
  };
}

// Secteurs : [identifiant de la colonne `sector` de companies.csv, nom affiché]. Une entreprise a un seul secteur.
const SECTORS = [
  ['automobile', 'Automobile et motos'], ['aeronautique', 'Aéronautique, espace et défense'], ['football', 'Clubs de foot'],
  ['luxe-mode', 'Luxe et mode'], ['tech', 'Tech et télécoms'], ['jeux-video', 'Jeux vidéo'],
  ['medias-loisirs', 'Médias et loisirs'], ['alimentation', 'Alimentation et boissons'], ['restauration', 'Restauration'],
  ['commerce', 'Commerce et maison'], ['banque-assurance', 'Banque et assurance'], ['sante-beaute', 'Santé et beauté'],
  ['transport-voyage', 'Transport et voyage'], ['energie-industrie', 'Énergie et industrie']
];

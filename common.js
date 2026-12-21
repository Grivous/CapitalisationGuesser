// Partagé par le jeu (index.html) et la liste des entreprises (liste.html). À charger après data.js.
const byId = Object.fromEntries(COMPANIES.map(c => [c.id, c]));
const sorted = [...COMPANIES].sort((a, b) => a.revenue - b.revenue);
const fr = n => n.toLocaleString('fr-FR', {maximumSignificantDigits: 3});
const pts = n => n.toLocaleString('fr-FR');
const fmt = v => v < 1e9 ? fr(v / 1e6) + ' M$' : fr(v / 1e9) + ' Md$';

// Les quatre indices d'une entreprise. La comparaison nomme deux entreprises, la fourchette donne leurs chiffres d'affaires :
// au plus 3 fois moins et 3 fois plus que la réponse, ou la plus proche s'il n'y en a pas. Elles sont tirées au
// hasard dans tout le jeu, même pour un défi par pays, sauf parmi `excluded` (la partie en cours), et parmi les plus
// connues possible : 1 étoile, sinon 2, sinon 3.
function makeHints(c, excluded = []) {
  const free = sorted.filter(x => !excluded.includes(x.id)), pick = l => l[Math.floor(Math.random() * l.length)];
  const known = l => pick([1, 2, 3].map(n => l.filter(x => x.stars === n)).find(m => m.length) || []);
  const below = free.filter(x => x.revenue < c.revenue), above = free.filter(x => x.revenue > c.revenue);
  const under = known(below.filter(x => x.revenue >= c.revenue / 3 && x.revenue <= c.revenue / 1.15)) || below.at(-1);
  const over = known(above.filter(x => x.revenue <= c.revenue * 3 && x.revenue >= c.revenue * 1.15)) || above[0];
  return {
    does: {text: c.does},
    rank: {text: `${pts(c.rank)}${c.rank === 1 ? 'er' : 'e'} chiffre d'affaires mondial`},
    peers: {text: [under && `plus que ${under.name}`, over && `moins que ${over.name}`].filter(Boolean).join(', ').replace(/^./, l => l.toUpperCase())},
    range: {
      text: !under ? `Moins de ${fmt(over.revenue)}` : !over ? `Plus de ${fmt(under.revenue)}` : `Entre ${fmt(under.revenue)} et ${fmt(over.revenue)}`,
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

# CapitalisationGuesser

Jeu de navigateur : devinez le chiffre d'affaires de 5 entreprises, dans un défi global, par pays ou par secteur.

## Règles

- Une réponse exacte vaut 200 points, multipliés selon le temps de réponse : ×5 en moins de 7 s, puis ×4, ×3, ×2, et ×1 après 28 s.
- Un indice se révèle toutes les 7 secondes : activité, rang mondial, comparaison, fourchette.
- Le gain suit le rapport entre l'estimation et la vraie valeur : deux fois trop haut ou trop bas, c'est 50 % des points.

## Défis

Chaque défi a son adresse (`#global`, `#france`, `#automobile`…), son record et son classement. Pour ajouter un pays, ajouter une ligne dans `COUNTRIES` dans `index.html` : le nom doit être celui de la colonne `country` de `companies.csv`. Un secteur s'ajoute dans `SECTORS` (`common.js`), avec son logo dans `EMBLEMS` (`index.html`).

## Lancer le jeu

Ouvrir `index.html` dans un navigateur. Il n'y a rien à installer ni à compiler.

## Fichiers

| Fichier | Rôle |
|---|---|
| `index.html` | Le jeu |
| `liste.html` | La liste des entreprises avec logos, pour relire les notes de difficulté |
| `companies.csv` | La liste des entreprises, à modifier à la main |
| `confidentialite.html` | Les données enregistrées et comment les supprimer |
| `common.js` | Le calcul des indices, partagé par le jeu et la liste |
| `data.js` | Chiffres d'affaires (12 derniers mois publiés) et rangs, généré |
| `logos.png` | Planche de logos, générée |
| `update.ps1` | Régénère `data.js` et `logos.png` (Windows, avec Edge ou Chrome) |
| `CNAME` | L'adresse du site pour GitHub Pages, à garder identique à `SITE` dans le Worker |
| `cloudflare/worker.js` | Le serveur du classement et des comptes |

## Mettre à jour les données

```powershell
powershell -ExecutionPolicy Bypass -File update.ps1
```

Pour ajouter une entreprise, ajouter une ligne dans `companies.csv` avec son symbole sur companiesmarketcap.com, puis relancer le script.

## Classement

Les scores sont enregistrés par un Worker Cloudflare relié à une base D1 sous le nom `DB`. Le code est dans `cloudflare/worker.js` : après une modification, il faut le redéployer sur Cloudflare. L'adresse du Worker est dans `SCORES_URL`, au début du classement dans `index.html`. Laissée vide, elle désactive le classement.

## Connexion

On peut jouer en invité, mais seuls les joueurs connectés avec Google enregistrent leurs scores. Le Worker demande uniquement `openid` : il reçoit un identifiant, sans nom ni e-mail. Les tables `users`, `sessions` et `tickets` se créent toutes seules.

1. Dans la console Google Cloud, créer un identifiant OAuth de type « Application Web », avec l'URI de redirection `https://grandcap-scores.grivousgames.workers.dev/callback`, puis publier l'application.
2. Dans les réglages du Worker, ajouter la variable `GOOGLE_CLIENT_ID` et le secret `GOOGLE_CLIENT_SECRET`. Ne jamais mettre le secret dans ce dépôt.
3. Redéployer `cloudflare/worker.js`, puis publier le site.

Pour bloquer un tricheur, dans la console D1 : `UPDATE users SET blocked = 1 WHERE name = '…'`. Ses scores disparaissent du classement.

## Difficulté

La colonne `stars` de `companies.csv` note la notoriété de chaque entreprise : 1 facile, 2 moyen, 3 difficile. Une partie compte 3 faciles et 2 moyennes dans le défi global, et 2 faciles, 2 moyennes et 1 difficile dans tous les autres (réglage `MIX` dans `index.html`). S'il en manque dans une catégorie, le jeu complète avec les autres.

## Secteurs

La colonne `sector` de `companies.csv` donne le secteur de chaque entreprise, parmi ceux de `SECTORS` dans `common.js`. Elle sert de filtre dans `liste.html` et définit les défis par secteur.

## Chiffres d'affaires

Chaque chiffre couvre 12 mois consécutifs : les quatre derniers trimestres publiés. Quand la source additionne des trimestres qui ne se suivent pas, `update.ps1` prend à la place le dernier chiffre sur 12 mois de la page de l'entreprise.

## Sources

Chiffres d'affaires et logos : [companiesmarketcap.com](https://companiesmarketcap.com/). Les logos appartiennent à leurs propriétaires.

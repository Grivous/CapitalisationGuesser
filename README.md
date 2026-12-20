# Le Grand Cap

Jeu de navigateur : devinez la capitalisation boursière de 5 entreprises, tirées parmi 379.

## Règles

- Une réponse exacte vaut 200 points, multipliés selon le temps de réponse : ×5 en moins de 7 s, puis ×4, ×3, ×2, et ×1 après 28 s.
- Un indice se révèle toutes les 7 secondes : activité, rang mondial, comparaison, fourchette.
- Le gain suit le rapport entre l'estimation et la vraie valeur : deux fois trop haut ou trop bas, c'est 50 % des points.

## Lancer le jeu

Ouvrir `index.html` dans un navigateur. Il n'y a rien à installer ni à compiler.

## Fichiers

| Fichier | Rôle |
|---|---|
| `index.html` | Le jeu |
| `companies.csv` | La liste des entreprises, à modifier à la main |
| `data.js` | Capitalisations et rangs, généré |
| `logos.png` | Planche de logos, générée |
| `update.ps1` | Régénère `data.js` et `logos.png` (Windows, avec Edge ou Chrome) |
| `cloudflare/worker.js` | Le serveur du classement |

## Mettre à jour les données

```powershell
powershell -ExecutionPolicy Bypass -File update.ps1
```

Pour ajouter une entreprise, ajouter une ligne dans `companies.csv` avec son symbole sur companiesmarketcap.com, puis relancer le script.

## Classement

Les scores sont enregistrés par un Worker Cloudflare relié à une base D1 sous le nom `DB`. Le code est dans `cloudflare/worker.js` : après une modification, il faut le redéployer sur Cloudflare. L'adresse du Worker est dans `SCORES_URL`, au début du classement dans `index.html`. Laissée vide, elle désactive le classement.

## Sources

Capitalisations et logos : [companiesmarketcap.com](https://companiesmarketcap.com/). Les logos appartiennent à leurs propriétaires.

# crepuscule
C'est celui là, Vibe code.

## CRÉPUSCULE — un jeu de survie

Un jeu de survie façon *Don't Starve*, en HTML5/Canvas, sans dépendance ni asset externe.
Survis **7 jours** dans une contrée procédurale peuplée d'ombres la nuit.

### Jouer

Ouvre **`index.html`** dans un navigateur (double-clic suffit, aucun serveur requis).

### Contrôles

| Action | Contrôles |
| --- | --- |
| Se déplacer | `ZQSD`, `WASD` ou flèches |
| Frapper / récolter | Clic souris |
| Manger des baies | `F` |
| Allumer/éteindre la torche | `T` |
| Poser un feu de camp | `C` |
| Couper le son | `M` |

### Règles

- **Faim** : baisse en continu. À zéro, tu perds des PV. Mange des baies (`F`).
- **Sanity** : se régénère le jour, fond la nuit — surtout dans le noir et près des monstres.
  À zéro, tu perds des PV. Une torche allumée et un feu de camp la protègent.
- **Nuit** : des ombres t'attaquent. Frappe-les au clic ; une lance fait de gros dégâts.
  Tuer une ombre rend de la sanity. Au lever du jour, elles se dissipent.
- **Ressources** : arbres → bois, rochers → pierre, buissons → baies (repoussent), herbes → fibres.
- **Forge** : hache (bois plus vite), pic (rochers en un coup), lance, torche, feu de camp.
- **Victoire** : survivre jusqu'au dernier lever de soleil. **Défaite** : PV à zéro.

### Technique

- `engine.js` : règles pures (faim, sanity, horloge, crafts, combats), sans DOM.
- `game.js` : rendu Canvas, entités, IA des monstres, luminosité nocturne, particules, sons WebAudio.
- `style.css` / `index.html` : interface, en français.

### Tests

```bash
npm install
npm test
```

- `tests/engine.test.mjs` : tests des règles + simulations d'équilibrage.
- `tests/game.smoke.test.mjs` : tests du jeu complet dans un DOM jsdom
  (démarrage, contrôles, récolte, nuit, combat, crafts, mort, victoire, partie simulée).

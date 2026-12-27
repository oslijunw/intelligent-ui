# Intelligent UI

[English](README.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Español](README.es.md) · **Français** · [Deutsch](README.de.md)

**Interagissez avec la réponse de l’IA pendant sa génération.**

Intelligent UI est un SDK pour les applications de discussion dans le navigateur. Le modèle envoie du Markdown et des composants interactifs dans un même flux de texte. Le lecteur peut modifier une valeur, explorer un graphique ou comparer des scénarios au fil de la lecture.

[Télécharger la v0.2.2 avec les exemples](https://github.com/oslijunw/intelligent-ui/releases/download/v0.2.2/intelligent-ui-0.2.2.zip) · [Notes de version](https://github.com/oslijunw/intelligent-ui/releases/tag/v0.2.2) · TypeScript · ES Modules · [License](LICENSE)

[Démarrage rapide](#quick-start) · [Chronologie](#timeline) · [Expériences de physique](#physics) · [Flux de texte](#stream) · [Exemples](#gallery) · [Composants](#components) · [Intégration](#integration)

<table>
  <tr>
    <td width="50%" valign="top">
      <strong><a href="examples/en/district.dil">Îlots urbains en gradins</a></strong><br>
      Ajoutez un étage et observez le coefficient d’occupation des sols.<br>
      <a href=".github/screenshots/en/district.png"><img src=".github/screenshots/en/district.png" alt="Îlots urbains en gradins" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/en/transit.dil">Transits d’exoplanètes</a></strong><br>
      Déplacez le curseur temporel pour voir la position de la planète et le résidu de l’ajustement.<br>
      <a href=".github/screenshots/en/transit.png"><img src=".github/screenshots/en/transit.png" alt="Transits d’exoplanètes" width="100%"></a>
    </td>
  </tr>
</table>

Ces deux exemples utilisent du DIL natif. Cliquez sur un titre pour lire le code ou sur une image pour l’agrandir.

## Quand utiliser Intelligent UI ?

Une personne demande le prix d’un voyage pour huit personnes. Que se passe-t-il si le groupe passe à dix ?

| Format | Action du lecteur | Rôle de l’application |
| --- | --- | --- |
| Markdown | Consulter un tableau de prix. | Afficher le texte et le tableau. |
| HTML et JS générés | Modifier le nombre de voyageurs si la page le permet. | Isoler le code, gérer son cycle de vie et transmettre l’état à la discussion. |
| Intelligent UI | Déplacer un curseur et obtenir le nouveau total sans rappeler le modèle. | Monter une vue par message et choisir les états à enregistrer et les actions à autoriser. |

<a name="quick-start"></a>

## Essai sans modèle

Utilisez le répertoire `dist/` fourni dans le ZIP. Pour le générer à partir des sources, exécutez `npm ci` puis `npm run build` avec Node.js 20 ou une version ultérieure. Servez les fichiers sous le chemin `/dist/` de votre site. Cet exemple calcule le total à raison de 29 ¥ par personne.

Enregistrez ce code dans `index.html` à côté de `dist/` et servez le dossier en HTTP. Passez de 8 à 10 personnes pour voir le total passer de 232 ¥ à 290 ¥.

```html
<!doctype html>
<meta charset="utf-8">
<div id="answer"></div>
<script src="/dist/intelligent-ui.js"></script>
<script>
  const view = IntelligentUI.mount(document.getElementById('answer'));
  view.update({
    messageId: 'budget-1',
    text: `{@body const [n,setN]=DIL.useState(8)}
<card>
  <slider min={1} max={20} value={n} onChange={setN} label="Personnes"/>
  <title>Total ¥{n * 29}</title>
</card>`,
    streaming: false
  });
</script>
```

## Fonctionnement

DIL décrit les composants, les états nommés et les expressions dans le message. Le texte entre accents graves correspond à la sortie du modèle. Le JavaScript qui l’entoure appartient à votre application.

```mermaid
flowchart LR
  A["Texte du modèle"] --> B["Compilation incrémentale"]
  B --> C["Contenu statique"] --> E["Vue du message"]
  B --> D["Worker isolé"] --> E
  E --> F["Interaction"] --> D
```

<a name="stream"></a>

## Connecter le modèle et afficher le flux

Ajoutez le [prompt DIL](prompts/intelligent-ui.md) aux instructions du modèle et demandez un calculateur de prix avec un nombre de voyageurs variable. Passez au module ES un itérable asynchrone de fragments de texte décodés. Conservez la clé API sur le serveur.

```js
import { mount } from '/dist/intelligent-ui.esm.js';

export async function showReply(element, id, chunks) {
  const view = mount(element);
  let text = '';
  for await (const chunk of chunks) {
    text += chunk;
    view.update({ messageId: id, text, streaming: true });
  }
  view.update({ messageId: id, text, streaming: false });
  return view;
}
```

À chaque appel à `update`, transmettez la totalité du texte déjà reçu. Conservez la même instance et le même identifiant de message pour toute la réponse. À la fin du flux, appelez une dernière fois `update` avec `streaming: false`. Appelez `view.destroy()` lorsque vous retirez le message.

| Contenu reçu | Affichage |
| --- | --- |
| Paragraphe complet | La lecture peut commencer. |
| Composant incomplet | Les balises incomplètes restent masquées. |
| Curseur et état complets | Le lecteur peut agir pendant la réception des paragraphes suivants. |

<a name="timeline"></a>

## Un embouteillage fantôme en DIL natif

[Embouteillage fantôme](examples/en/phantom-traffic.dil) · Observez les secondes 15 à 20. Les voitures roulent vers la droite et la zone rouge se déplace en sens inverse. Passez de 22 à 12 voitures et comparez le même instant.

[![Embouteillage fantôme](.github/screenshots/en/phantom-traffic.gif)](examples/en/phantom-traffic.dil)

Décompressez le ZIP, exécutez `node scripts/playground.mjs` avec Node.js 20 ou ultérieur et ouvrez la [démo locale](http://127.0.0.1:4173/#phantom-traffic).

Un seul `<timeline>` par message synchronise le SVG et le texte. `DIL.useTimeline()` renvoie la position en secondes. Avec `autoplay`, la lecture démarre à la fin du flux. Vous pouvez déplacer le curseur même si AppBlock est désactivé. La position de lecture ne figure pas dans l’état enregistré.

```text
{@body const t = DIL.useTimeline()}
<svg viewBox="0 0 320 60">
  <circle cx={160-140*Math.cos(t*Math.PI/2)} cy={30} r={12} fill="#c97634"/>
</svg>
<timeline duration={4} fps={24} autoplay loop/>
```

<a name="physics"></a>

## Expériences de physique

Sélectionnez une expérience pour ouvrir le code DIL. Collez-le dans le Playground et déplacez le curseur pour comparer la trajectoire, les courbes et les équations.

### [Spectromètre de masse](examples/en/mass-spectrometer.dil)

Observez la séparation des deux faisceaux de néon, puis inversez uniquement le champ électrique. La vue agrandie indique les deux positions et efface les valeurs lorsque les deux faisceaux sont bloqués. [Ouvrir le spectromètre local](http://127.0.0.1:4173/#mass-spectrometer)

[![Spectromètre de masse](.github/screenshots/en/mass-spectrometer.gif)](examples/en/mass-spectrometer.dil)

### Électromagnétisme

Dans le sélecteur de vitesse, inversez séparément le champ électrique, le champ magnétique et la charge. Annulez les deux champs pour observer le mouvement rectiligne uniforme.

<table>
<tr>
    <td width="50%" valign="top">
      <strong><a href="examples/en/electric-field.dil">Inversion du champ entre deux plaques</a></strong><br>
      <a href=".github/screenshots/en/electric-field.gif"><img src=".github/screenshots/en/electric-field.gif" alt="Inversion du champ entre deux plaques" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/en/velocity-selector.dil">Sélecteur de vitesse</a></strong><br>
      <a href=".github/screenshots/en/velocity-selector.gif"><img src=".github/screenshots/en/velocity-selector.gif" alt="Sélecteur de vitesse" width="100%"></a>
    </td>
</tr>
<tr>
    <td width="50%" valign="top">
      <strong><a href="examples/en/lorentz.dil">Force de Lorentz</a></strong><br>
      <a href=".github/screenshots/en/lorentz.gif"><img src=".github/screenshots/en/lorentz.gif" alt="Force de Lorentz" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/en/induction.dil">Aimant et bobine</a></strong><br>
      <a href=".github/screenshots/en/induction.gif"><img src=".github/screenshots/en/induction.gif" alt="Aimant et bobine" width="100%"></a>
    </td>
</tr>
<tr>
    <td width="50%" valign="top">
      <strong><a href="examples/en/generator.dil">Alternateur</a></strong><br>
      <a href=".github/screenshots/en/generator.gif"><img src=".github/screenshots/en/generator.gif" alt="Alternateur" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/en/lc.dil">Oscillations LC</a></strong><br>
      <a href=".github/screenshots/en/lc.gif"><img src=".github/screenshots/en/lc.gif" alt="Oscillations LC" width="100%"></a>
    </td>
</tr>
</table>

### Mécanique

<table>
<tr>
    <td width="50%" valign="top">
      <strong><a href="examples/en/projectile.dil">Tir parabolique</a></strong><br>
      <a href=".github/screenshots/en/projectile.gif"><img src=".github/screenshots/en/projectile.gif" alt="Tir parabolique" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/en/incline.dil">Plan incliné et frottement</a></strong><br>
      <a href=".github/screenshots/en/incline.gif"><img src=".github/screenshots/en/incline.gif" alt="Plan incliné et frottement" width="100%"></a>
    </td>
</tr>
<tr>
    <td width="50%" valign="top">
      <strong><a href="examples/en/collision.dil">Collision de chariots</a></strong><br>
      <a href=".github/screenshots/en/collision.gif"><img src=".github/screenshots/en/collision.gif" alt="Collision de chariots" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/en/pendulum.dil">Pendule simple et double</a></strong><br>
      <a href=".github/screenshots/en/pendulum.gif"><img src=".github/screenshots/en/pendulum.gif" alt="Pendule simple et double" width="100%"></a>
    </td>
</tr>
<tr>
    <td width="50%" valign="top">
      <strong><a href="examples/en/resonance.dil">Oscillations forcées et résonance</a></strong><br>
      <a href=".github/screenshots/en/resonance.gif"><img src=".github/screenshots/en/resonance.gif" alt="Oscillations forcées et résonance" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/en/orbit.dil">Orbites et évasion</a></strong><br>
      <a href=".github/screenshots/en/orbit.gif"><img src=".github/screenshots/en/orbit.gif" alt="Orbites et évasion" width="100%"></a>
    </td>
</tr>
</table>

<a name="gallery"></a>

## Autres exemples interactifs

Le ZIP contient 22 exemples avec des données simulées en [anglais](examples/en) et en [chinois](examples).

<table>
  <tr>
    <td width="50%" valign="top">
      <strong><a href="examples/en/waves.dil">Interférence de deux ondes</a></strong><br>
      Déplacer la sonde et régler le déphasage<br>
      <a href=".github/screenshots/en/waves.png"><img src=".github/screenshots/en/waves.png" alt="Interférence de deux ondes" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/en/microgrid.dil">Microréseau insulaire</a></strong><br>
      Comparer les stratégies de stockage sur 24 heures<br>
      <a href=".github/screenshots/en/microgrid.png"><img src=".github/screenshots/en/microgrid.png" alt="Microréseau insulaire" width="100%"></a>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong><a href="examples/en/delivery.dil">Livraisons urbaines</a></strong><br>
      Fermer un entrepôt et réaffecter les commandes<br>
      <a href=".github/screenshots/en/delivery.png"><img src=".github/screenshots/en/delivery.png" alt="Livraisons urbaines" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/en/arm.dil">Bras robotisé à deux segments</a></strong><br>
      Détecter les collisions et tester un détour<br>
      <a href=".github/screenshots/en/arm.png"><img src=".github/screenshots/en/arm.png" alt="Bras robotisé à deux segments" width="100%"></a>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong><a href="examples/en/metro.dil">Horaires du métro</a></strong><br>
      Comparer les stratégies de rattrapage des retards<br>
      <a href=".github/screenshots/en/metro.png"><img src=".github/screenshots/en/metro.png" alt="Horaires du métro" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/en/factory.dil">Chaîne de production</a></strong><br>
      Planifier la production en 12 tours<br>
      <a href=".github/screenshots/en/factory.png"><img src=".github/screenshots/en/factory.png" alt="Chaîne de production" width="100%"></a>
    </td>
  </tr>
</table>

<a name="components"></a>

## Composants natifs

Le [catalogue](src/catalog.ts) contient 73 noms enregistrés, dont des primitives SVG et des balises HTML compatibles.

- **Disposition**  `box` `column` `row` `grid` `grid-item` `card` `divider` `spacer` `text` `caption` `label` `bold` `code` `pre` `title` `icon` `badge` `link` `spinner`
- **Saisie**  `button` `input` `textarea` `checkbox` `switch` `select` `segmented-control` `radio-group` `radio` `slider` `timeline` `form`
- **Données**  `table` `table-row` `table-cell` `list` `list-item` `progress` `chart` `pie-chart`
- **Graphiques**  `svg` `g` `rect` `circle` `ellipse` `line` `path` `polyline` `polygon` `svg-text` `tspan`
- **Médias et formules**  `image` `math` `audio` `video`
- **Extensions**  `app` `AppBlock`
- **HTML**  `div` `span` `p` `b` `strong` `i` `em` `small` `sub` `sup` `br` `hr` `img` `a` `ul` `ol` `li`

<a name="integration"></a>

## Enregistrer et restaurer l’état

Cet exemple conserve les instantanés en mémoire entre deux montages. Pour les retrouver après rechargement, enregistrez-les par utilisateur, conversation et message et lisez-les avant le montage.

```js
import { mount } from '/dist/intelligent-ui.esm.js';

const snapshots = new Map();

export function restoreMessage(element, messageId, text) {
  const view = mount(element, {
    initialState: snapshots.get(messageId),
    onStateChange({ state, signal }) {
      if (!signal.aborted) snapshots.set(messageId, state);
    }
  });
  view.update({ messageId, text, streaming: false });
  return view;
}
```

Seul l’état nommé est restauré. La limite initiale est de 32 KiB. Pour annuler des actions, enregistrez explicitement leur historique.

## Choix des extensions

Utilisez DIL natif pour les commandes, graphiques et calculs. Enregistrez des `renderers` ou des `apps` de confiance pour vos composants. `AppBlock` exécute du HTML, du CSS et du JavaScript dans un iframe isolé. Désactivez-le avec `appBlocks: false`.

## Chargement et isolation

| Fichier du navigateur | Octets bruts | Octets avec gzip -9 |
| --- | --- | --- |
| `intelligent-ui-loader.js` | 4,878 | 2,499 |
| `intelligent-ui.js` | 1,082,889 | 479,069 |

Mesures locales de la v0.2.2. Passez le texte cumulé à `inspectSource`. Conservez votre moteur Markdown et chargez le SDK complet dès que des formules ou du DIL apparaissent.

```js
import { createLoader, inspectSource } from '/dist/intelligent-ui-loader.esm.js';

const runtime = createLoader(() => import('/dist/intelligent-ui.esm.js'));

export async function sdkFor(text) {
  if (inspectSource(text).kind === 'markdown') return null;
  return runtime.load();
}
```

Considérez la sortie du modèle comme une entrée non fiable. Vérifiez les autorisations dans `onAction` avant d’ouvrir un lien ou de modifier des données. Testez votre CSP avec les iframes et les Workers. Si l’isolation échoue, utilisez `mode: 'fallback'`.

## Questions fréquentes

**Faut-il un modèle précis ?**<br>
Le SDK reçoit du texte. Testez vos demandes avec un modèle qui suit les consignes DIL.

**Faut-il un framework ?**<br>
Le script se monte sur un élément DOM. Avec un framework, appelez `destroy()` au démontage.

**Puis-je utiliser npm ?**<br>
Utilisez le ZIP de la version ou créez un paquet local à partir du dépôt.

## Paquet local et API

Cette version est disponible sur GitHub Releases et n’a pas encore été publiée sur npm. Exécutez `npm pack` dans le dépôt du SDK, puis installez l’archive générée depuis le répertoire de votre application.

```sh
npm install /path/to/nousagent-intelligent-ui-0.2.2.tgz
```

| Point d’entrée | Utilisation |
| --- | --- |
| `@nousagent/intelligent-ui` | Module ES principal et déclarations de types TypeScript |
| `@nousagent/intelligent-ui/loader` | Détection légère du contenu, réutilisation du Markdown et chargement différé |
| `dist/intelligent-ui.js` | Objet global du navigateur `IntelligentUI` |
| `dist/intelligent-ui-loader.js` | Objet global allégé du navigateur `IntelligentUILoader` |
| `dist/manifest.json` | Catalogue des composants, versions et noms de fichiers avec empreinte générés à la compilation |

**Documentation en chinois simplifié**

[DIL et API du navigateur](docs/reference.md) · [État et pièces jointes](docs/host.md) · [Isolation et sécurité](docs/security.md)

<details>
<summary>Afficher les commandes de compilation et de vérification</summary>

```sh
npm ci
npm run typecheck
npm test
npm pack --dry-run
```

La commande de test compile d’abord le SDK. Vitest, jsdom et un environnement de test pour les Workers vérifient l’affichage progressif, les interactions, la restauration de l’état, les médias et les échanges avec le bac à sable. La compilation écrit dans `.cache/` et `dist/` dans le dépôt.

</details>

## Crédits et licences

Ce projet communautaire indépendant n’est pas affilié à OpenAI. L’implémentation de DIL étend [Disdjj/intelligent-ui-demo](https://github.com/Disdjj/intelligent-ui-demo), distribué sous licence MIT. Consultez l’[historique de l’implémentation](vendor/dil/README.md), la [licence d’origine](vendor/dil/LICENSE) et les [mentions relatives aux polices KaTeX](licenses/KaTeX-fonts.txt). La compilation regroupe les mentions des tiers dans `dist/LICENSES.txt`.

Le projet n’a pas encore choisi de licence de redistribution publique pour ses propres contributions. Consultez [LICENSE](LICENSE).

# Intelligent UI

[English](README.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Español](README.es.md) · **Français** · [Deutsch](README.de.md)

Intelligent UI est un SDK pour navigateur qui affiche dans une même réponse du modèle du Markdown, des formules, des tableaux, des illustrations SVG et des commandes interactives. Vous pouvez déplacer un curseur pendant que la réponse arrive. Chaque message conserve son propre état. Le SDK comprend un compilateur DIL, 72 composants, un environnement d’exécution isolé dans un Worker et un bac à sable pour AppBlock.

[Télécharger la v0.1.0 avec les exemples](https://github.com/oslijunw/intelligent-ui/releases/download/v0.1.0/intelligent-ui-0.1.0.zip) · [Notes de version](https://github.com/oslijunw/intelligent-ui/releases/tag/v0.1.0)

## Exemples interactifs

Les huit exemples utilisent du DIL natif et des données simulées. Les captures montrent l’interface en chinois simplifié. Cliquez sur un titre pour consulter le code DIL ou sur une image pour l’agrandir.

<table>
  <tr>
    <td width="50%" valign="top">
      <strong><a href="examples/district.dil">Îlots urbains en gradins</a></strong><br>
      Modifier les bâtiments et comparer les projets<br>
      <a href=".github/screenshots/district.png"><img src=".github/screenshots/district.png" alt="Îlots urbains en gradins" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/transit.dil">Transits d’exoplanètes</a></strong><br>
      Ajuster une courbe de lumière aux observations<br>
      <a href=".github/screenshots/transit.png"><img src=".github/screenshots/transit.png" alt="Transits d’exoplanètes" width="100%"></a>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong><a href="examples/waves.dil">Interférence de deux ondes</a></strong><br>
      Déplacer la sonde et régler le déphasage<br>
      <a href=".github/screenshots/waves.png"><img src=".github/screenshots/waves.png" alt="Interférence de deux ondes" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/microgrid.dil">Microréseau insulaire</a></strong><br>
      Comparer les stratégies de stockage sur 24 heures<br>
      <a href=".github/screenshots/microgrid.png"><img src=".github/screenshots/microgrid.png" alt="Microréseau insulaire" width="100%"></a>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong><a href="examples/delivery.dil">Livraisons urbaines</a></strong><br>
      Fermer un entrepôt et réaffecter les commandes<br>
      <a href=".github/screenshots/delivery.png"><img src=".github/screenshots/delivery.png" alt="Livraisons urbaines" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/arm.dil">Bras robotisé à deux segments</a></strong><br>
      Détecter les collisions et tester un détour<br>
      <a href=".github/screenshots/arm.png"><img src=".github/screenshots/arm.png" alt="Bras robotisé à deux segments" width="100%"></a>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong><a href="examples/metro.dil">Horaires du métro</a></strong><br>
      Comparer les stratégies de rattrapage des retards<br>
      <a href=".github/screenshots/metro.png"><img src=".github/screenshots/metro.png" alt="Horaires du métro" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/factory.dil">Chaîne de production</a></strong><br>
      Planifier la production en 12 tours<br>
      <a href=".github/screenshots/factory.png"><img src=".github/screenshots/factory.png" alt="Chaîne de production" width="100%"></a>
    </td>
  </tr>
</table>

## Utilisation dans le navigateur

Utilisez le répertoire `dist/` fourni dans le ZIP. Pour le générer à partir des sources, exécutez `npm ci` puis `npm run build` avec Node.js 20 ou une version ultérieure. Servez les fichiers sous le chemin `/dist/` de votre site. Cet exemple calcule le total à raison de 29 ¥ par personne.

```html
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

## Afficher une réponse en continu avec les modules ES

Cette version est disponible sur GitHub Releases et n’a pas encore été publiée sur npm. Exécutez `npm pack` dans le dépôt du SDK, puis installez l’archive générée depuis le répertoire de votre application.

```sh
npm install /path/to/nousagent-intelligent-ui-0.1.0.tgz
```

```js
import { mount } from '@nousagent/intelligent-ui';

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

Ajoutez le [prompt DIL](prompts/intelligent-ui.md) aux instructions du modèle. L’application choisit le modèle et le mode de transport. Pour rétablir les interactions après un rechargement, enregistrez l’état nommé via `onStateChange` et passez-le à `initialState` lors du montage.

## Points d’entrée et documentation

| Point d’entrée | Utilisation |
| --- | --- |
| `@nousagent/intelligent-ui` | Module ES principal et déclarations de types TypeScript |
| `@nousagent/intelligent-ui/loader` | Détection légère du contenu, réutilisation du Markdown et chargement différé |
| `dist/intelligent-ui.js` | Objet global du navigateur `IntelligentUI` |
| `dist/intelligent-ui-loader.js` | Objet global allégé du navigateur `IntelligentUILoader` |
| `dist/manifest.json` | Catalogue des composants, versions et noms de fichiers avec empreinte générés à la compilation |

**Documentation en chinois simplifié**

[DIL et API du navigateur](docs/reference.md) · [État et pièces jointes](docs/host.md) · [Isolation et sécurité](docs/security.md)

## Développement et tests

```sh
npm run typecheck
npm test
npm pack --dry-run
```

La commande de test compile d’abord le SDK. Vitest, jsdom et un environnement de test pour les Workers vérifient l’affichage progressif, les interactions, la restauration de l’état, les médias et les échanges avec le bac à sable. La compilation écrit dans `.cache/` et `dist/` dans le dépôt.

## Crédits et licences

Ce projet communautaire indépendant n’est pas affilié à OpenAI. L’implémentation de DIL étend [Disdjj/intelligent-ui-demo](https://github.com/Disdjj/intelligent-ui-demo), distribué sous licence MIT. Consultez l’[historique de l’implémentation](vendor/dil/README.md), la [licence d’origine](vendor/dil/LICENSE) et les [mentions relatives aux polices KaTeX](licenses/KaTeX-fonts.txt). La compilation regroupe les mentions des tiers dans `dist/LICENSES.txt`.

Le projet n’a pas encore choisi de licence de redistribution publique pour ses propres contributions. Consultez [LICENSE](LICENSE).

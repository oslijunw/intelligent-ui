# Intelligent UI

[English](README.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · **Español** · [Français](README.fr.md) · [Deutsch](README.de.md)

Intelligent UI es un SDK para navegadores que muestra respuestas de modelos con Markdown, fórmulas, tablas, SVG y controles interactivos. Puedes mover un deslizador mientras sigues recibiendo la respuesta. Cada mensaje conserva su propio estado. El SDK incluye un compilador de DIL, 72 componentes, un entorno de ejecución aislado en un Worker y un entorno aislado para AppBlock.

[Descargar v0.1.0 con ejemplos](https://github.com/oslijunw/intelligent-ui/releases/download/v0.1.0/intelligent-ui-0.1.0.zip) · [Notas de la versión](https://github.com/oslijunw/intelligent-ui/releases/tag/v0.1.0)

## Ejemplos interactivos

Los ocho ejemplos usan DIL nativo y datos simulados. Las capturas muestran la interfaz en chino simplificado. Selecciona un título para ver el código DIL o una imagen para ampliarla.

<table>
  <tr>
    <td width="50%" valign="top">
      <strong><a href="examples/district.dil">Manzanas escalonadas</a></strong><br>
      Modifica los edificios y compara propuestas<br>
      <a href=".github/screenshots/district.png"><img src=".github/screenshots/district.png" alt="Manzanas escalonadas" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/transit.dil">Tránsitos de exoplanetas</a></strong><br>
      Ajusta una curva de luz a las observaciones<br>
      <a href=".github/screenshots/transit.png"><img src=".github/screenshots/transit.png" alt="Tránsitos de exoplanetas" width="100%"></a>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong><a href="examples/waves.dil">Interferencia de dos ondas</a></strong><br>
      Mueve la sonda y ajusta la diferencia de fase<br>
      <a href=".github/screenshots/waves.png"><img src=".github/screenshots/waves.png" alt="Interferencia de dos ondas" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/microgrid.dil">Microrred de una isla</a></strong><br>
      Compara estrategias de almacenamiento durante 24 horas<br>
      <a href=".github/screenshots/microgrid.png"><img src=".github/screenshots/microgrid.png" alt="Microrred de una isla" width="100%"></a>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong><a href="examples/delivery.dil">Reparto urbano</a></strong><br>
      Cierra un almacén y reasigna los pedidos<br>
      <a href=".github/screenshots/delivery.png"><img src=".github/screenshots/delivery.png" alt="Reparto urbano" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/arm.dil">Brazo robótico de dos eslabones</a></strong><br>
      Detecta colisiones y prueba un desvío<br>
      <a href=".github/screenshots/arm.png"><img src=".github/screenshots/arm.png" alt="Brazo robótico de dos eslabones" width="100%"></a>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong><a href="examples/metro.dil">Horario del metro</a></strong><br>
      Compara estrategias para recuperar el tiempo perdido<br>
      <a href=".github/screenshots/metro.png"><img src=".github/screenshots/metro.png" alt="Horario del metro" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/factory.dil">Línea de producción</a></strong><br>
      Planifica la producción en 12 rondas<br>
      <a href=".github/screenshots/factory.png"><img src=".github/screenshots/factory.png" alt="Línea de producción" width="100%"></a>
    </td>
  </tr>
</table>

## Uso en el navegador

Usa la carpeta `dist/` incluida en el ZIP. Para compilar desde el código fuente, ejecuta `npm ci` y después `npm run build` con Node.js 20 o posterior. Sirve los archivos desde la ruta `/dist/` de tu sitio. El ejemplo calcula el total a razón de ¥29 por persona.

```html
<div id="answer"></div>
<script src="/dist/intelligent-ui.js"></script>
<script>
  const view = IntelligentUI.mount(document.getElementById('answer'));
  view.update({
    messageId: 'budget-1',
    text: `{@body const [n,setN]=DIL.useState(8)}
<card>
  <slider min={1} max={20} value={n} onChange={setN} label="Personas"/>
  <title>Total ¥{n * 29}</title>
</card>`,
    streaming: false
  });
</script>
```

## Mostrar una respuesta en tiempo real con módulos ES

Esta versión está disponible en GitHub Releases y aún no se ha publicado en npm. Ejecuta `npm pack` en el repositorio del SDK e instala el archivo generado desde el directorio de tu aplicación.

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

En cada llamada a `update`, pasa todo el texto recibido hasta ese momento. Usa la misma instancia y el mismo ID de mensaje para toda la respuesta. Al terminar, llama a `update` una última vez con `streaming: false`. Cuando retires el mensaje, llama a `view.destroy()`.

Añade el [prompt de DIL](prompts/intelligent-ui.md) a las instrucciones del modelo. Tu aplicación elige el modelo y el transporte. Para recuperar las interacciones al recargar la página, guarda el estado con nombre mediante `onStateChange` y pásalo como `initialState` al montar la vista.

## Puntos de entrada y documentación

| Punto de entrada | Uso |
| --- | --- |
| `@nousagent/intelligent-ui` | Módulo ES principal y declaraciones de tipos de TypeScript |
| `@nousagent/intelligent-ui/loader` | Detección ligera de contenido, reutilización de Markdown y carga diferida |
| `dist/intelligent-ui.js` | Objeto global del navegador `IntelligentUI` |
| `dist/intelligent-ui-loader.js` | Objeto global ligero del navegador `IntelligentUILoader` |
| `dist/manifest.json` | Catálogo de componentes, versiones y nombres de archivo con hash generados al compilar |

**Documentación en chino simplificado**

[DIL y API del navegador](docs/reference.md) · [Estado y archivos adjuntos](docs/host.md) · [Aislamiento y seguridad](docs/security.md)

## Desarrollo y pruebas

```sh
npm run typecheck
npm test
npm pack --dry-run
```

El comando de pruebas compila primero el SDK. Vitest, jsdom y un entorno de pruebas para Workers verifican la recepción progresiva de texto, las interacciones, la recuperación del estado, los recursos multimedia y la comunicación con el entorno aislado. La compilación escribe en `.cache/` y `dist/` dentro del repositorio.

## Créditos y licencias

Este proyecto comunitario es independiente y no está afiliado a OpenAI. La implementación de DIL amplía [Disdjj/intelligent-ui-demo](https://github.com/Disdjj/intelligent-ui-demo), distribuido bajo la licencia MIT. Consulta el [historial de implementación](vendor/dil/README.md), la [licencia original](vendor/dil/LICENSE) y los [avisos de las fuentes de KaTeX](licenses/KaTeX-fonts.txt). La compilación reúne los avisos de terceros en `dist/LICENSES.txt`.

El proyecto aún no ha elegido una licencia de redistribución pública para sus contribuciones originales. Consulta [LICENSE](LICENSE).

# Intelligent UI

[English](README.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · **Español** · [Français](README.fr.md) · [Deutsch](README.de.md)

**Permite que el lector interactúe con la respuesta mientras la IA la genera.**

Intelligent UI es un SDK para aplicaciones de chat en el navegador. El modelo envía Markdown y componentes interactivos en un mismo flujo de texto. El lector puede cambiar valores, explorar gráficos y comparar escenarios mientras lee.

[Descargar v0.2.2 con ejemplos](https://github.com/oslijunw/intelligent-ui/releases/download/v0.2.2/intelligent-ui-0.2.2.zip) · [Notas de la versión](https://github.com/oslijunw/intelligent-ui/releases/tag/v0.2.2) · TypeScript · ES Modules · [License](LICENSE)

[Inicio rápido](#quick-start) · [Línea de tiempo](#timeline) · [Experimentos de física](#physics) · [Flujo de texto](#stream) · [Ejemplos](#gallery) · [Componentes](#components) · [Integración](#integration)

<table>
  <tr>
    <td width="50%" valign="top">
      <strong><a href="examples/en/district.dil">Manzanas escalonadas</a></strong><br>
      Añade una planta y observa cómo cambia la edificabilidad.<br>
      <a href=".github/screenshots/en/district.png"><img src=".github/screenshots/en/district.png" alt="Manzanas escalonadas" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/en/transit.dil">Tránsitos de exoplanetas</a></strong><br>
      Mueve el control de tiempo para ver la posición del planeta y el residuo del ajuste.<br>
      <a href=".github/screenshots/en/transit.png"><img src=".github/screenshots/en/transit.png" alt="Tránsitos de exoplanetas" width="100%"></a>
    </td>
  </tr>
</table>

Ambos ejemplos usan DIL nativo. Selecciona el título para ver el código o la imagen para ampliarla.

## ¿Cuándo usar Intelligent UI?

Alguien pide un presupuesto de viaje para ocho personas. ¿Qué ocurre si el grupo crece a diez?

| Formato | Qué puede hacer el lector | Qué implementa la aplicación |
| --- | --- | --- |
| Markdown | Consultar una tabla de costes. | Mostrar el texto y la tabla. |
| HTML y JS generados | Cambiar el número de viajeros si la página lo permite. | Aislar el código, gestionar su ciclo de vida y devolver el estado al chat. |
| Intelligent UI | Mover el deslizador y ver el nuevo total sin otra llamada al modelo. | Montar una vista por mensaje y decidir qué estados guardar y qué acciones permitir. |

<a name="quick-start"></a>

## Prueba sin modelo

Usa la carpeta `dist/` incluida en el ZIP. Para compilar desde el código fuente, ejecuta `npm ci` y después `npm run build` con Node.js 20 o posterior. Sirve los archivos desde la ruta `/dist/` de tu sitio. El ejemplo calcula el total a razón de ¥29 por persona.

Guarda este código como `index.html` junto a `dist/` y sirve la carpeta por HTTP. Al pasar de 8 a 10 personas, el total cambia de ¥232 a ¥290.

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
  <slider min={1} max={20} value={n} onChange={setN} label="Personas"/>
  <title>Total ¥{n * 29}</title>
</card>`,
    streaming: false
  });
</script>
```

## Cómo funciona

DIL describe componentes, estados con nombre y expresiones dentro del mensaje. El texto entre acentos graves es la salida del modelo. El JavaScript que lo rodea pertenece a tu aplicación.

```mermaid
flowchart LR
  A["Texto del modelo"] --> B["Compilador incremental"]
  B --> C["Contenido estático"] --> E["Vista del mensaje"]
  B --> D["Worker aislado"] --> E
  E --> F["Acción del usuario"] --> D
```

<a name="stream"></a>

## Conecta el modelo y recibe la respuesta

Añade el [prompt de DIL](prompts/intelligent-ui.md) a las instrucciones del modelo y pide una calculadora de costes con número de viajeros variable. Pasa al módulo ES un iterable asíncrono con fragmentos de texto decodificados. Guarda la clave de API en el servidor.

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

En cada llamada a `update`, pasa todo el texto recibido hasta ese momento. Usa la misma instancia y el mismo ID de mensaje para toda la respuesta. Al terminar, llama a `update` una última vez con `streaming: false`. Cuando retires el mensaje, llama a `view.destroy()`.

| Contenido recibido | Resultado |
| --- | --- |
| Párrafo completo | El lector ya puede leerlo. |
| Componente incompleto | Se ocultan las etiquetas pendientes. |
| Deslizador y declaración de estado completos | Se puede ajustar el valor mientras llegan los párrafos siguientes. |

<a name="timeline"></a>

## Un atasco fantasma con DIL nativo

[Atasco fantasma](examples/en/phantom-traffic.dil) · Observa los segundos 15 a 20. Los coches circulan hacia la derecha y la zona roja se desplaza en sentido contrario. Reduce el número de coches de 22 a 12 y compara el mismo instante.

[![Atasco fantasma](.github/screenshots/en/phantom-traffic.gif)](examples/en/phantom-traffic.dil)

Descomprime el ZIP, ejecuta `node scripts/playground.mjs` con Node.js 20 o posterior y abre la [demo local](http://127.0.0.1:4173/#phantom-traffic).

Cada mensaje admite un `<timeline>` que sincroniza el SVG y el texto. `DIL.useTimeline()` devuelve el tiempo en segundos. Con `autoplay`, la reproducción comienza al terminar la transmisión. Puedes desplazarte por la animación con AppBlock desactivado. El estado guardado no incluye el tiempo de reproducción.

```text
{@body const t = DIL.useTimeline()}
<svg viewBox="0 0 320 60">
  <circle cx={160-140*Math.cos(t*Math.PI/2)} cy={30} r={12} fill="#c97634"/>
</svg>
<timeline duration={4} fps={24} autoplay loop/>
```

<a name="physics"></a>

## Experimentos de física

Elige un experimento para ver el código DIL. Pégalo en el Playground y mueve la línea de tiempo para comparar la trayectoria, las curvas y las ecuaciones.

### [Espectrómetro de masas](examples/en/mass-spectrometer.dil)

Observa cómo se separan los dos haces de neón e invierte solo el campo eléctrico. La ampliación muestra las posiciones de llegada y borra las lecturas cuando ambos haces quedan bloqueados. [Abrir el espectrómetro local](http://127.0.0.1:4173/#mass-spectrometer)

[![Espectrómetro de masas](.github/screenshots/en/mass-spectrometer.gif)](examples/en/mass-spectrometer.dil)

### Electromagnetismo

En el selector de velocidades, invierte por separado el campo eléctrico, el campo magnético y la carga. Anula ambos campos para observar el movimiento rectilíneo uniforme.

<table>
<tr>
    <td width="50%" valign="top">
      <strong><a href="examples/en/electric-field.dil">Inversión del campo entre placas</a></strong><br>
      <a href=".github/screenshots/en/electric-field.gif"><img src=".github/screenshots/en/electric-field.gif" alt="Inversión del campo entre placas" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/en/velocity-selector.dil">Selector de velocidades</a></strong><br>
      <a href=".github/screenshots/en/velocity-selector.gif"><img src=".github/screenshots/en/velocity-selector.gif" alt="Selector de velocidades" width="100%"></a>
    </td>
</tr>
<tr>
    <td width="50%" valign="top">
      <strong><a href="examples/en/lorentz.dil">Fuerza de Lorentz</a></strong><br>
      <a href=".github/screenshots/en/lorentz.gif"><img src=".github/screenshots/en/lorentz.gif" alt="Fuerza de Lorentz" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/en/induction.dil">Imán y bobina</a></strong><br>
      <a href=".github/screenshots/en/induction.gif"><img src=".github/screenshots/en/induction.gif" alt="Imán y bobina" width="100%"></a>
    </td>
</tr>
<tr>
    <td width="50%" valign="top">
      <strong><a href="examples/en/generator.dil">Generador de CA</a></strong><br>
      <a href=".github/screenshots/en/generator.gif"><img src=".github/screenshots/en/generator.gif" alt="Generador de CA" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/en/lc.dil">Oscilaciones LC</a></strong><br>
      <a href=".github/screenshots/en/lc.gif"><img src=".github/screenshots/en/lc.gif" alt="Oscilaciones LC" width="100%"></a>
    </td>
</tr>
</table>

### Mecánica

<table>
<tr>
    <td width="50%" valign="top">
      <strong><a href="examples/en/projectile.dil">Tiro parabólico</a></strong><br>
      <a href=".github/screenshots/en/projectile.gif"><img src=".github/screenshots/en/projectile.gif" alt="Tiro parabólico" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/en/incline.dil">Plano inclinado y fricción</a></strong><br>
      <a href=".github/screenshots/en/incline.gif"><img src=".github/screenshots/en/incline.gif" alt="Plano inclinado y fricción" width="100%"></a>
    </td>
</tr>
<tr>
    <td width="50%" valign="top">
      <strong><a href="examples/en/collision.dil">Choque de carros</a></strong><br>
      <a href=".github/screenshots/en/collision.gif"><img src=".github/screenshots/en/collision.gif" alt="Choque de carros" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/en/pendulum.dil">Péndulo simple y doble</a></strong><br>
      <a href=".github/screenshots/en/pendulum.gif"><img src=".github/screenshots/en/pendulum.gif" alt="Péndulo simple y doble" width="100%"></a>
    </td>
</tr>
<tr>
    <td width="50%" valign="top">
      <strong><a href="examples/en/resonance.dil">Oscilación forzada y resonancia</a></strong><br>
      <a href=".github/screenshots/en/resonance.gif"><img src=".github/screenshots/en/resonance.gif" alt="Oscilación forzada y resonancia" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/en/orbit.dil">Órbitas y escape</a></strong><br>
      <a href=".github/screenshots/en/orbit.gif"><img src=".github/screenshots/en/orbit.gif" alt="Órbitas y escape" width="100%"></a>
    </td>
</tr>
</table>

<a name="gallery"></a>

## Más ejemplos interactivos

El ZIP incluye 22 ejemplos con datos simulados en [inglés](examples/en) y [chino](examples).

<table>
  <tr>
    <td width="50%" valign="top">
      <strong><a href="examples/en/waves.dil">Interferencia de dos ondas</a></strong><br>
      Mueve la sonda y ajusta la diferencia de fase<br>
      <a href=".github/screenshots/en/waves.png"><img src=".github/screenshots/en/waves.png" alt="Interferencia de dos ondas" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/en/microgrid.dil">Microrred de una isla</a></strong><br>
      Compara estrategias de almacenamiento durante 24 horas<br>
      <a href=".github/screenshots/en/microgrid.png"><img src=".github/screenshots/en/microgrid.png" alt="Microrred de una isla" width="100%"></a>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong><a href="examples/en/delivery.dil">Reparto urbano</a></strong><br>
      Cierra un almacén y reasigna los pedidos<br>
      <a href=".github/screenshots/en/delivery.png"><img src=".github/screenshots/en/delivery.png" alt="Reparto urbano" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/en/arm.dil">Brazo robótico de dos eslabones</a></strong><br>
      Detecta colisiones y prueba un desvío<br>
      <a href=".github/screenshots/en/arm.png"><img src=".github/screenshots/en/arm.png" alt="Brazo robótico de dos eslabones" width="100%"></a>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong><a href="examples/en/metro.dil">Horario del metro</a></strong><br>
      Compara estrategias para recuperar el tiempo perdido<br>
      <a href=".github/screenshots/en/metro.png"><img src=".github/screenshots/en/metro.png" alt="Horario del metro" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/en/factory.dil">Línea de producción</a></strong><br>
      Planifica la producción en 12 rondas<br>
      <a href=".github/screenshots/en/factory.png"><img src=".github/screenshots/en/factory.png" alt="Línea de producción" width="100%"></a>
    </td>
  </tr>
</table>

<a name="components"></a>

## Componentes nativos

Hay 73 nombres registrados, incluidas las primitivas SVG y las etiquetas HTML compatibles. Consulta el [catálogo](src/catalog.ts).

- **Diseño**  `box` `column` `row` `grid` `grid-item` `card` `divider` `spacer` `text` `caption` `label` `bold` `code` `pre` `title` `icon` `badge` `link` `spinner`
- **Entradas**  `button` `input` `textarea` `checkbox` `switch` `select` `segmented-control` `radio-group` `radio` `slider` `timeline` `form`
- **Datos**  `table` `table-row` `table-cell` `list` `list-item` `progress` `chart` `pie-chart`
- **Gráficos**  `svg` `g` `rect` `circle` `ellipse` `line` `path` `polyline` `polygon` `svg-text` `tspan`
- **Medios y fórmulas**  `image` `math` `audio` `video`
- **Extensiones**  `app` `AppBlock`
- **HTML**  `div` `span` `p` `b` `strong` `i` `em` `small` `sub` `sup` `br` `hr` `img` `a` `ul` `ol` `li`

<a name="integration"></a>

## Guardar y restaurar el estado

Este ejemplo guarda instantáneas en memoria entre montajes. Para recuperarlas al recargar, guárdalas por usuario, conversación y mensaje y léelas antes de montar la vista.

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

Solo se restaura el estado con nombre. El límite inicial es de 32 KiB. Guarda el historial explícitamente para poder deshacer cambios.

## Opciones de extensión

Usa DIL nativo para controles, gráficos y cálculos. Registra `renderers` o `apps` de confianza para tus componentes. `AppBlock` ejecuta HTML, CSS y JavaScript en un iframe aislado. Desactívalo con `appBlocks: false`.

## Carga y aislamiento

| Archivo del navegador | Bytes originales | Bytes con gzip -9 |
| --- | --- | --- |
| `intelligent-ui-loader.js` | 4,878 | 2,499 |
| `intelligent-ui.js` | 1,082,889 | 479,069 |

Mediciones locales de la versión v0.2.2. Usa `inspectSource` con el texto acumulado. Conserva tu renderizador para Markdown y carga el SDK completo cuando aparezcan fórmulas o DIL.

```js
import { createLoader, inspectSource } from '/dist/intelligent-ui-loader.esm.js';

const runtime = createLoader(() => import('/dist/intelligent-ui.esm.js'));

export async function sdkFor(text) {
  if (inspectSource(text).kind === 'markdown') return null;
  return runtime.load();
}
```

Trata la salida del modelo como datos no fiables. Comprueba los permisos en `onAction` antes de abrir enlaces o modificar datos. Prueba los iframe y Workers con tu CSP. Si el aislamiento falla, usa `mode: 'fallback'`.

## Preguntas frecuentes

**¿Necesito un modelo concreto?**<br>
El SDK recibe texto. Prueba tus propias solicitudes con un modelo que siga las instrucciones DIL.

**¿Necesito un framework?**<br>
Puedes montar la vista en un elemento DOM. Si usas un framework, llama a `destroy()` al desmontar.

**¿Puedo instalarlo desde npm?**<br>
Usa el ZIP de la versión o genera un paquete local desde el repositorio.

## Paquete local y API

Esta versión está disponible en GitHub Releases y aún no se ha publicado en npm. Ejecuta `npm pack` en el repositorio del SDK e instala el archivo generado desde el directorio de tu aplicación.

```sh
npm install /path/to/nousagent-intelligent-ui-0.2.2.tgz
```

| Punto de entrada | Uso |
| --- | --- |
| `@nousagent/intelligent-ui` | Módulo ES principal y declaraciones de tipos de TypeScript |
| `@nousagent/intelligent-ui/loader` | Detección ligera de contenido, reutilización de Markdown y carga diferida |
| `dist/intelligent-ui.js` | Objeto global del navegador `IntelligentUI` |
| `dist/intelligent-ui-loader.js` | Objeto global ligero del navegador `IntelligentUILoader` |
| `dist/manifest.json` | Catálogo de componentes, versiones y nombres de archivo con hash generados al compilar |

**Documentación en chino simplificado**

[DIL y API del navegador](docs/reference.md) · [Estado y archivos adjuntos](docs/host.md) · [Aislamiento y seguridad](docs/security.md)

<details>
<summary>Ver comandos de compilación y verificación</summary>

```sh
npm ci
npm run typecheck
npm test
npm pack --dry-run
```

El comando de pruebas compila primero el SDK. Vitest, jsdom y un entorno de pruebas para Workers verifican la recepción progresiva de texto, las interacciones, la recuperación del estado, los recursos multimedia y la comunicación con el entorno aislado. La compilación escribe en `.cache/` y `dist/` dentro del repositorio.

</details>

## Créditos y licencias

Este proyecto comunitario es independiente y no está afiliado a OpenAI. La implementación de DIL amplía [Disdjj/intelligent-ui-demo](https://github.com/Disdjj/intelligent-ui-demo), distribuido bajo la licencia MIT. Consulta el [historial de implementación](vendor/dil/README.md), la [licencia original](vendor/dil/LICENSE) y los [avisos de las fuentes de KaTeX](licenses/KaTeX-fonts.txt). La compilación reúne los avisos de terceros en `dist/LICENSES.txt`.

El proyecto aún no ha elegido una licencia de redistribución pública para sus contribuciones originales. Consulta [LICENSE](LICENSE).

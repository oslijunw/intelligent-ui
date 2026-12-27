# Intelligent UI

[English](README.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · **한국어** · [Español](README.es.md) · [Français](README.fr.md) · [Deutsch](README.de.md)

**AI가 응답을 생성하는 동안 메시지 안에서 바로 조작할 수 있습니다.**

Intelligent UI는 채팅 앱용 브라우저 SDK입니다. 모델은 하나의 텍스트 스트림으로 Markdown과 대화형 컴포넌트를 출력합니다. 사용자는 답변을 읽으면서 값을 바꾸거나 차트를 살펴보고 여러 조건을 비교할 수 있습니다.

[예제가 포함된 v0.2.2 다운로드](https://github.com/oslijunw/intelligent-ui/releases/download/v0.2.2/intelligent-ui-0.2.2.zip) · [릴리스 노트](https://github.com/oslijunw/intelligent-ui/releases/tag/v0.2.2) · TypeScript · ES Modules · [License](LICENSE)

[빠른 시작](#quick-start) · [타임라인](#timeline) · [물리 실험](#physics) · [스트리밍](#stream) · [예제](#gallery) · [컴포넌트](#components) · [연동 안내](#integration)

<table>
  <tr>
    <td width="50%" valign="top">
      <strong><a href="examples/en/district.dil">계단식 도시 블록</a></strong><br>
      건물에 한 층을 추가하고 용적률 변화를 확인하세요.<br>
      <a href=".github/screenshots/en/district.png"><img src=".github/screenshots/en/district.png" alt="계단식 도시 블록" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/en/transit.dil">외계 행성의 통과</a></strong><br>
      시간 슬라이더로 행성의 위치와 잔차를 확인하세요.<br>
      <a href=".github/screenshots/en/transit.png"><img src=".github/screenshots/en/transit.png" alt="외계 행성의 통과" width="100%"></a>
    </td>
  </tr>
</table>

두 예제 모두 네이티브 DIL을 사용합니다. 제목을 누르면 소스가 열리고 이미지를 누르면 확대됩니다.

## Intelligent UI는 언제 유용할까요?

단체 여행 비용을 물어본 뒤 인원이 8명에서 10명으로 늘어나면 어떻게 될까요?

| 형식 | 사용자가 할 수 있는 일 | 앱이 처리할 일 |
| --- | --- | --- |
| Markdown | 예상 비용 표를 읽습니다. | 본문과 표를 표시합니다. |
| 생성된 HTML + JS | 페이지에 입력란이 있으면 인원을 바꿉니다. | 코드를 격리하고 수명 주기를 관리하며 상태를 채팅에 전달합니다. |
| Intelligent UI | 슬라이더를 움직이면 추가 모델 호출 없이 총액을 계산합니다. | 메시지마다 뷰를 연결하고 저장할 상태와 허용할 동작을 정합니다. |

<a name="quick-start"></a>

## 모델 없이 사용해 보기

ZIP 파일에 포함된 `dist/` 디렉터리를 그대로 사용할 수 있습니다. 소스에서 빌드하려면 Node.js 20 이상에서 `npm ci`와 `npm run build`를 차례로 실행하세요. 사이트의 `/dist/` 경로에서 파일을 제공하세요. 아래 예제는 1인당 ¥29로 총액을 계산합니다.

아래 코드를 `dist/`와 같은 위치에 `index.html`로 저장하고 HTTP로 제공하세요. 인원을 8명에서 10명으로 바꾸면 총액이 ¥232에서 ¥290으로 바뀝니다.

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
  <slider min={1} max={20} value={n} onChange={setN} label="인원"/>
  <title>합계 ¥{n * 29}</title>
</card>`,
    streaming: false
  });
</script>
```

## 작동 방식

DIL은 메시지 안에 컴포넌트, 이름이 있는 상태, 표현식을 정의합니다. 위 코드에서 백틱 안의 텍스트는 모델 출력이고 바깥쪽 JavaScript는 앱 코드입니다.

```mermaid
flowchart LR
  A["모델 텍스트"] --> B["증분 컴파일"]
  B --> C["정적 콘텐츠"] --> E["메시지 뷰"]
  B --> D["격리된 Worker"] --> E
  E --> F["사용자 입력"] --> D
```

<a name="stream"></a>

## 모델 연동과 스트리밍

모델 지침에 [DIL 프롬프트](prompts/intelligent-ui.md)를 추가하고 인원 조절이 가능한 비용 계산기를 요청하세요. 아래 ES 모듈에는 디코딩된 텍스트 조각을 반환하는 비동기 이터러블을 전달하세요. API 키는 서버에 보관하세요.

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

`update`를 호출할 때마다 지금까지 받은 전체 텍스트를 전달하세요. 같은 응답에는 동일한 인스턴스와 메시지 ID를 사용합니다. 스트림이 끝나면 `streaming: false`로 한 번 더 업데이트하세요. 메시지를 제거할 때는 `view.destroy()`를 호출하세요.

| 수신 내용 | 화면 동작 |
| --- | --- |
| 완성된 문단 | 먼저 본문을 읽을 수 있습니다. |
| 미완성 컴포넌트 | 완성되지 않은 태그는 표시하지 않습니다. |
| 슬라이더와 상태 선언 | 다음 문단을 받는 동안 조작할 수 있습니다. |

<a name="timeline"></a>

## 기본 DIL로 보는 유령 정체

[유령 정체](examples/en/phantom-traffic.dil) · 15초부터 20초까지 살펴보세요. 차는 오른쪽으로 달리지만 빨간 저속 구간은 반대 방향으로 이동합니다. 차량 수를 22대에서 12대로 줄이고 같은 시점을 비교해 보세요.

[![유령 정체](.github/screenshots/en/phantom-traffic.gif)](examples/en/phantom-traffic.dil)

ZIP을 풀고 Node.js 20 이상에서 `node scripts/playground.mjs`를 실행한 뒤 [로컬 데모](http://127.0.0.1:4173/#phantom-traffic)를 여세요.

메시지마다 `<timeline>` 하나로 SVG와 설명을 동기화합니다. `DIL.useTimeline()`은 재생 위치를 초 단위로 반환합니다. `autoplay`를 지정하면 스트리밍이 끝난 뒤 재생합니다. AppBlock을 꺼도 재생 위치를 이동할 수 있으며 재생 시간은 저장하지 않습니다.

```text
{@body const t = DIL.useTimeline()}
<svg viewBox="0 0 320 60">
  <circle cx={160-140*Math.cos(t*Math.PI/2)} cy={30} r={12} fill="#c97634"/>
</svg>
<timeline duration={4} fps={24} autoplay loop/>
```

<a name="physics"></a>

## 물리 실험

실험 이름을 누르면 DIL 소스가 열립니다. Playground에 붙여넣고 시간축을 움직이며 궤적과 그래프, 공식을 비교해 보세요.

### [질량 분석기](examples/en/mass-spectrometer.dil)

두 네온 이온 빔이 분리되는 모습을 보고 전기장만 반전해 보세요. 아래 확대도에 두 빔의 도달 위치가 표시되며, 둘 다 차단되면 측정값이 사라집니다. [로컬 질량 분석기 열기](http://127.0.0.1:4173/#mass-spectrometer)

[![질량 분석기](.github/screenshots/en/mass-spectrometer.gif)](examples/en/mass-spectrometer.dil)

### 전자기학

속도 선택기에서 전기장, 자기장, 전하의 부호를 하나씩 바꿔 보세요. 두 장을 모두 0으로 설정하고 등속 직선 운동을 확인하세요.

<table>
<tr>
    <td width="50%" valign="top">
      <strong><a href="examples/en/electric-field.dil">평행판 전기장 반전</a></strong><br>
      <a href=".github/screenshots/en/electric-field.gif"><img src=".github/screenshots/en/electric-field.gif" alt="평행판 전기장 반전" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/en/velocity-selector.dil">속도 선택기</a></strong><br>
      <a href=".github/screenshots/en/velocity-selector.gif"><img src=".github/screenshots/en/velocity-selector.gif" alt="속도 선택기" width="100%"></a>
    </td>
</tr>
<tr>
    <td width="50%" valign="top">
      <strong><a href="examples/en/lorentz.dil">로런츠 힘</a></strong><br>
      <a href=".github/screenshots/en/lorentz.gif"><img src=".github/screenshots/en/lorentz.gif" alt="로런츠 힘" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/en/induction.dil">자석과 코일</a></strong><br>
      <a href=".github/screenshots/en/induction.gif"><img src=".github/screenshots/en/induction.gif" alt="자석과 코일" width="100%"></a>
    </td>
</tr>
<tr>
    <td width="50%" valign="top">
      <strong><a href="examples/en/generator.dil">교류 발전기</a></strong><br>
      <a href=".github/screenshots/en/generator.gif"><img src=".github/screenshots/en/generator.gif" alt="교류 발전기" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/en/lc.dil">LC 진동</a></strong><br>
      <a href=".github/screenshots/en/lc.gif"><img src=".github/screenshots/en/lc.gif" alt="LC 진동" width="100%"></a>
    </td>
</tr>
</table>

### 역학

<table>
<tr>
    <td width="50%" valign="top">
      <strong><a href="examples/en/projectile.dil">포물선 운동</a></strong><br>
      <a href=".github/screenshots/en/projectile.gif"><img src=".github/screenshots/en/projectile.gif" alt="포물선 운동" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/en/incline.dil">경사면과 마찰</a></strong><br>
      <a href=".github/screenshots/en/incline.gif"><img src=".github/screenshots/en/incline.gif" alt="경사면과 마찰" width="100%"></a>
    </td>
</tr>
<tr>
    <td width="50%" valign="top">
      <strong><a href="examples/en/collision.dil">수레 충돌</a></strong><br>
      <a href=".github/screenshots/en/collision.gif"><img src=".github/screenshots/en/collision.gif" alt="수레 충돌" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/en/pendulum.dil">단진자와 이중 진자</a></strong><br>
      <a href=".github/screenshots/en/pendulum.gif"><img src=".github/screenshots/en/pendulum.gif" alt="단진자와 이중 진자" width="100%"></a>
    </td>
</tr>
<tr>
    <td width="50%" valign="top">
      <strong><a href="examples/en/resonance.dil">강제 진동과 공명</a></strong><br>
      <a href=".github/screenshots/en/resonance.gif"><img src=".github/screenshots/en/resonance.gif" alt="강제 진동과 공명" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/en/orbit.dil">궤도와 탈출</a></strong><br>
      <a href=".github/screenshots/en/orbit.gif"><img src=".github/screenshots/en/orbit.gif" alt="궤도와 탈출" width="100%"></a>
    </td>
</tr>
</table>

<a name="gallery"></a>

## 더 많은 대화형 예제

ZIP에는 모의 데이터를 사용한 예제 22개의 [영어판](examples/en)과 [중국어판](examples)이 들어 있습니다.

<table>
  <tr>
    <td width="50%" valign="top">
      <strong><a href="examples/en/waves.dil">두 파원의 간섭</a></strong><br>
      관측점을 옮기고 두 파원의 위상차 조절<br>
      <a href=".github/screenshots/en/waves.png"><img src=".github/screenshots/en/waves.png" alt="두 파원의 간섭" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/en/microgrid.dil">섬의 마이크로그리드</a></strong><br>
      24시간 동안의 배터리 운용 전략 비교<br>
      <a href=".github/screenshots/en/microgrid.png"><img src=".github/screenshots/en/microgrid.png" alt="섬의 마이크로그리드" width="100%"></a>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong><a href="examples/en/delivery.dil">도심 배송</a></strong><br>
      창고 운영을 중단하고 주문 재배정<br>
      <a href=".github/screenshots/en/delivery.png"><img src=".github/screenshots/en/delivery.png" alt="도심 배송" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/en/arm.dil">2링크 로봇 팔</a></strong><br>
      충돌을 확인하고 우회 경로 시험<br>
      <a href=".github/screenshots/en/arm.png"><img src=".github/screenshots/en/arm.png" alt="2링크 로봇 팔" width="100%"></a>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong><a href="examples/en/metro.dil">지하철 운행 시간표</a></strong><br>
      운행 전략별 지연 회복 과정 비교<br>
      <a href=".github/screenshots/en/metro.png"><img src=".github/screenshots/en/metro.png" alt="지하철 운행 시간표" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/en/factory.dil">생산 라인</a></strong><br>
      12라운드에 걸쳐 생산 일정 조정<br>
      <a href=".github/screenshots/en/factory.png"><img src=".github/screenshots/en/factory.png" alt="생산 라인" width="100%"></a>
    </td>
  </tr>
</table>

<a name="components"></a>

## 네이티브 컴포넌트

SVG 기본 도형과 HTML 호환 태그를 포함해 73개 이름을 등록합니다. [전체 목록](src/catalog.ts)을 참고하세요.

- **레이아웃**  `box` `column` `row` `grid` `grid-item` `card` `divider` `spacer` `text` `caption` `label` `bold` `code` `pre` `title` `icon` `badge` `link` `spinner`
- **입력**  `button` `input` `textarea` `checkbox` `switch` `select` `segmented-control` `radio-group` `radio` `slider` `timeline` `form`
- **데이터**  `table` `table-row` `table-cell` `list` `list-item` `progress` `chart` `pie-chart`
- **그래픽**  `svg` `g` `rect` `circle` `ellipse` `line` `path` `polyline` `polygon` `svg-text` `tspan`
- **미디어와 수식**  `image` `math` `audio` `video`
- **확장**  `app` `AppBlock`
- **HTML**  `div` `span` `p` `b` `strong` `i` `em` `small` `sub` `sup` `br` `hr` `img` `a` `ul` `ol` `li`

<a name="integration"></a>

## 상태 저장과 복원

이 예제는 메모리에 상태를 저장합니다. 새로고침 후 복원하려면 사용자, 대화, 메시지별로 저장하고 마운트하기 전에 읽으세요.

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

이름이 있는 상태만 복원됩니다. 초기 스냅샷은 최대 32 KiB입니다. 실행 취소가 필요하면 기록을 직접 저장하세요.

## 확장 방법

컨트롤, 차트, 계산에는 네이티브 DIL을 사용하세요. 기존 컴포넌트는 신뢰할 수 있는 `renderers` 또는 `apps`로 등록하세요. `AppBlock`은 별도 샌드박스 iframe에서 HTML, CSS, JavaScript를 실행합니다. `appBlocks: false`로 끌 수 있습니다.

## 지연 로딩과 격리

| 브라우저 빌드 | 원본 바이트 | gzip -9 바이트 |
| --- | --- | --- |
| `intelligent-ui-loader.js` | 4,878 | 2,499 |
| `intelligent-ui.js` | 1,082,889 | 479,069 |

로컬 v0.2.2 빌드에서 측정했습니다. 누적 텍스트를 `inspectSource`로 확인하고 일반 Markdown은 기존 렌더러를 사용하세요. 수식이나 DIL이 처음 나타날 때 전체 SDK를 로드하세요.

```js
import { createLoader, inspectSource } from '/dist/intelligent-ui-loader.esm.js';

const runtime = createLoader(() => import('/dist/intelligent-ui.esm.js'));

export async function sdkFor(text) {
  if (inspectSource(text).kind === 'markdown') return null;
  return runtime.load();
}
```

모델 출력을 신뢰하지 말고 링크를 열거나 데이터를 변경하기 전에 `onAction`에서 권한을 확인하세요. CSP에서 iframe과 Worker가 동작하는지 테스트하세요. 격리가 불가능하면 `mode: 'fallback'`을 사용하세요.

## 자주 묻는 질문

**특정 모델이 필요한가요?**<br>
SDK는 텍스트를 받습니다. DIL 지침을 따를 수 있는 모델을 실제 요청으로 테스트하세요.

**프레임워크가 필요한가요?**<br>
DOM 요소에 직접 마운트할 수 있습니다. 프레임워크를 사용한다면 마운트 해제 시 `destroy()`를 호출하세요.

**npm에서 설치할 수 있나요?**<br>
릴리스 ZIP 또는 저장소에서 만든 로컬 패키지를 사용하세요.

## 로컬 패키지와 API

이 버전은 GitHub Releases에서 받을 수 있으며 아직 npm에는 게시되지 않았습니다. SDK 저장소에서 `npm pack`을 실행한 후 애플리케이션 디렉터리에서 생성된 패키지를 설치하세요.

```sh
npm install /path/to/nousagent-intelligent-ui-0.2.2.tgz
```

| 진입점 | 용도 |
| --- | --- |
| `@nousagent/intelligent-ui` | 기본 ES 모듈과 TypeScript 타입 선언 |
| `@nousagent/intelligent-ui/loader` | 가벼운 콘텐츠 감지, Markdown 재사용 및 지연 로딩 |
| `dist/intelligent-ui.js` | 브라우저 전역 객체 `IntelligentUI` |
| `dist/intelligent-ui-loader.js` | 경량 브라우저 전역 객체 `IntelligentUILoader` |
| `dist/manifest.json` | 빌드 시 생성되는 컴포넌트 목록, 버전 및 해시가 포함된 파일 이름 |

**중국어 간체 문서**

[DIL 및 브라우저 API](docs/reference.md) · [상태 및 첨부 파일](docs/host.md) · [샌드박스 및 보안](docs/security.md)

<details>
<summary>빌드 및 검증 명령 보기</summary>

```sh
npm ci
npm run typecheck
npm test
npm pack --dry-run
```

테스트 명령은 먼저 SDK를 빌드합니다. 그런 다음 Vitest, jsdom과 Worker 테스트 환경에서 스트리밍, 상호작용, 상태 복원, 미디어 및 샌드박스 통신을 확인합니다. 빌드 결과는 저장소의 `.cache/`와 `dist/`에 기록됩니다.

</details>

## 출처와 라이선스

이 프로젝트는 커뮤니티에서 독립적으로 개발했으며 OpenAI와 공식적인 관계가 없습니다. DIL은 MIT 라이선스로 배포된 [Disdjj/intelligent-ui-demo](https://github.com/Disdjj/intelligent-ui-demo)를 확장했습니다. [구현 배경](vendor/dil/README.md), [원본 라이선스](vendor/dil/LICENSE), [KaTeX 글꼴 고지](licenses/KaTeX-fonts.txt)를 참고하세요. 빌드 시 제삼자 고지 사항을 `dist/LICENSES.txt`에 모읍니다.

프로젝트의 자체 기여분에 대한 공개 재배포 라이선스는 아직 정해지지 않았습니다. [LICENSE](LICENSE)를 참고하세요.

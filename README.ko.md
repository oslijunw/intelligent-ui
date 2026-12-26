# Intelligent UI

[English](README.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · **한국어** · [Español](README.es.md) · [Français](README.fr.md) · [Deutsch](README.de.md)

Intelligent UI는 모델 응답에 포함된 Markdown, 수식, 표, SVG, 대화형 컨트롤을 표시하는 브라우저 SDK입니다. 응답이 생성되는 동안에도 슬라이더를 움직일 수 있습니다. 각 메시지는 별도의 상태를 유지합니다. SDK에는 DIL 컴파일러, 컴포넌트 72개, 격리된 Worker 실행 환경과 AppBlock 샌드박스가 포함됩니다.

[예제가 포함된 v0.1.0 다운로드](https://github.com/oslijunw/intelligent-ui/releases/download/v0.1.0/intelligent-ui-0.1.0.zip) · [릴리스 노트](https://github.com/oslijunw/intelligent-ui/releases/tag/v0.1.0)

## 대화형 예제

여덟 가지 예제 모두 네이티브 DIL과 모의 데이터를 사용합니다. 화면은 중국어 간체로 표시됩니다. 제목을 누르면 DIL 소스가 열리고 이미지를 누르면 크게 볼 수 있습니다.

<table>
  <tr>
    <td width="50%" valign="top">
      <strong><a href="examples/district.dil">계단식 도시 블록</a></strong><br>
      건물 형태를 편집하고 설계안 비교<br>
      <a href=".github/screenshots/district.png"><img src=".github/screenshots/district.png" alt="계단식 도시 블록" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/transit.dil">외계 행성의 통과</a></strong><br>
      관측 데이터에 광도 곡선 맞추기<br>
      <a href=".github/screenshots/transit.png"><img src=".github/screenshots/transit.png" alt="외계 행성의 통과" width="100%"></a>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong><a href="examples/waves.dil">두 파원의 간섭</a></strong><br>
      관측점을 옮기고 두 파원의 위상차 조절<br>
      <a href=".github/screenshots/waves.png"><img src=".github/screenshots/waves.png" alt="두 파원의 간섭" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/microgrid.dil">섬의 마이크로그리드</a></strong><br>
      24시간 동안의 배터리 운용 전략 비교<br>
      <a href=".github/screenshots/microgrid.png"><img src=".github/screenshots/microgrid.png" alt="섬의 마이크로그리드" width="100%"></a>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong><a href="examples/delivery.dil">도심 배송</a></strong><br>
      창고 운영을 중단하고 주문 재배정<br>
      <a href=".github/screenshots/delivery.png"><img src=".github/screenshots/delivery.png" alt="도심 배송" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/arm.dil">2링크 로봇 팔</a></strong><br>
      충돌을 확인하고 우회 경로 시험<br>
      <a href=".github/screenshots/arm.png"><img src=".github/screenshots/arm.png" alt="2링크 로봇 팔" width="100%"></a>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong><a href="examples/metro.dil">지하철 운행 시간표</a></strong><br>
      운행 전략별 지연 회복 과정 비교<br>
      <a href=".github/screenshots/metro.png"><img src=".github/screenshots/metro.png" alt="지하철 운행 시간표" width="100%"></a>
    </td>
    <td width="50%" valign="top">
      <strong><a href="examples/factory.dil">생산 라인</a></strong><br>
      12라운드에 걸쳐 생산 일정 조정<br>
      <a href=".github/screenshots/factory.png"><img src=".github/screenshots/factory.png" alt="생산 라인" width="100%"></a>
    </td>
  </tr>
</table>

## 브라우저에서 사용하기

ZIP 파일에 포함된 `dist/` 디렉터리를 그대로 사용할 수 있습니다. 소스에서 빌드하려면 Node.js 20 이상에서 `npm ci`와 `npm run build`를 차례로 실행하세요. 사이트의 `/dist/` 경로에서 파일을 제공하세요. 아래 예제는 1인당 ¥29로 총액을 계산합니다.

```html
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

## ES 모듈로 스트리밍 응답 표시하기

이 버전은 GitHub Releases에서 받을 수 있으며 아직 npm에는 게시되지 않았습니다. SDK 저장소에서 `npm pack`을 실행한 후 애플리케이션 디렉터리에서 생성된 패키지를 설치하세요.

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

`update`를 호출할 때마다 지금까지 받은 전체 텍스트를 전달하세요. 같은 응답에는 동일한 인스턴스와 메시지 ID를 사용합니다. 스트림이 끝나면 `streaming: false`로 한 번 더 업데이트하세요. 메시지를 제거할 때는 `view.destroy()`를 호출하세요.

모델 지침에 [DIL 프롬프트](prompts/intelligent-ui.md)를 추가하세요. 모델과 전송 방식은 애플리케이션에서 선택합니다. 새로고침 후에도 상호작용 상태를 복원하려면 `onStateChange`로 이름이 있는 상태를 저장하고 마운트할 때 `initialState`로 전달하세요.

## 진입점과 문서

| 진입점 | 용도 |
| --- | --- |
| `@nousagent/intelligent-ui` | 기본 ES 모듈과 TypeScript 타입 선언 |
| `@nousagent/intelligent-ui/loader` | 가벼운 콘텐츠 감지, Markdown 재사용 및 지연 로딩 |
| `dist/intelligent-ui.js` | 브라우저 전역 객체 `IntelligentUI` |
| `dist/intelligent-ui-loader.js` | 경량 브라우저 전역 객체 `IntelligentUILoader` |
| `dist/manifest.json` | 빌드 시 생성되는 컴포넌트 목록, 버전 및 해시가 포함된 파일 이름 |

**중국어 간체 문서**

[DIL 및 브라우저 API](docs/reference.md) · [상태 및 첨부 파일](docs/host.md) · [샌드박스 및 보안](docs/security.md)

## 개발과 검증

```sh
npm run typecheck
npm test
npm pack --dry-run
```

테스트 명령은 먼저 SDK를 빌드합니다. 그런 다음 Vitest, jsdom과 Worker 테스트 환경에서 스트리밍, 상호작용, 상태 복원, 미디어 및 샌드박스 통신을 확인합니다. 빌드 결과는 저장소의 `.cache/`와 `dist/`에 기록됩니다.

## 출처와 라이선스

이 프로젝트는 커뮤니티에서 독립적으로 개발했으며 OpenAI와 공식적인 관계가 없습니다. DIL은 MIT 라이선스로 배포된 [Disdjj/intelligent-ui-demo](https://github.com/Disdjj/intelligent-ui-demo)를 확장했습니다. [구현 배경](vendor/dil/README.md), [원본 라이선스](vendor/dil/LICENSE), [KaTeX 글꼴 고지](licenses/KaTeX-fonts.txt)를 참고하세요. 빌드 시 제삼자 고지 사항을 `dist/LICENSES.txt`에 모읍니다.

프로젝트의 자체 기여분에 대한 공개 재배포 라이선스는 아직 정해지지 않았습니다. [LICENSE](LICENSE)를 참고하세요.

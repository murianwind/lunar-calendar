# lunar-calendar

음력 날짜를 해마다 양력으로 바꿔 구글 캘린더에 등록하거나 `.ics` 파일로 저장하는 웹 페이지입니다. 서버 없이 브라우저에서만 동작합니다.

## 사용법

1. [사용 가이드](https://murianwind.github.io/lunar-calendar/guide.html)를 따라 Google Cloud에서 API 키와 OAuth 클라이언트 ID를 발급합니다.
2. [https://murianwind.github.io/lunar-calendar/](https://murianwind.github.io/lunar-calendar/)를 열고 Client ID와 API 키를 넣은 뒤 **인증정보 저장**을 누릅니다. 처음에는 이 탭에만 두어 탭을 닫으면 지워지고, **이 브라우저에 기억**을 켜고 저장하면 다음에 열어도 남습니다.
3. 일정 제목, 음력 월·일(윤달이면 체크), 반복 횟수를 넣고 **양력 변환 및 미리보기**를 누릅니다. 시작 연도를 비우면 올해부터 만들고, 양력 1월처럼 음력 설 전이면 아직 오지 않은 음력 지난해 날짜(음력 연말 등)부터 만듭니다. 반복 횟수는 1~100년이고 비우면 10년입니다.
4. **구글 캘린더 등록**으로 올리거나, **파일로 저장 (.ics)** 으로 받아 애플·네이버·카카오 캘린더에서 가져옵니다.
5. 등록한 일정은 아래 **일정 일괄 삭제**에서 키워드로 찾아 한꺼번에 지울 수 있습니다. 처음에는 이 도구로 등록한 일정만 찾으며, **이 도구로 만든 일정만**을 끄면 예전에 등록했거나 .ics로 가져온 일정도 찾습니다. 처음에는 오늘 이후 일정만 찾으며, **지난 일정 포함**을 켜면 지난 날짜로 등록한 일정도 찾습니다. 지우기 전에 확인창에서 목록을 보여 줍니다.

## 보안

- 구글 로그인(`accounts.google.com/gsi/client`)과 API(`apis.google.com/js/api.js`) 스크립트는 구글이 버전 고정 없이 바꿔 배포하므로 SRI(integrity)를 붙여 고정할 수 없습니다. 구글이 안내하는 방식대로 이 주소에서 직접 불러옵니다.
- 대신 `index.html`의 콘텐츠 보안 정책(CSP)으로 기본값을 이 사이트로 닫고, 스크립트는 구글 로그인·API 주소, 통신은 `www.googleapis.com`·`content.googleapis.com`·로그인 주소, 프레임은 로그인·API 프록시 주소만 더 허용합니다. 폼 전송은 막습니다. 구글 스크립트가 바뀌거나 변조됐을 때 인증정보를 내보낼 수 있는 경로를 줄이려는 것이며, 페이지 이동(`location`, `window.open`)으로 내보내는 것까지 막지는 못합니다.
- 인라인 스크립트와 `onload` 같은 이벤트 속성은 CSP가 막으므로 쓰지 않습니다. 구글 스크립트는 `js/google-loader.js`가 붙입니다.
- Client ID와 API 키는 브라우저 저장소에 평문으로 둡니다. **이 브라우저에 기억**은 기본으로 꺼져 있어 이 탭(sessionStorage)에만 두고 탭을 닫으면 지워지며, 켜면 이 브라우저(localStorage)에 남습니다. 어느 쪽이든 같은 페이지에서 도는 스크립트는 읽을 수 있으므로, 공용 PC에서는 기억하기를 끄고 쓰세요.
- 구글 API 키는 원래 브라우저에 드러나는 값이라 위험은 낮지만, 남이 가져가 쓰기 어렵게 Google Cloud 콘솔에서 키를 제한해 두세요. [사용 가이드](https://murianwind.github.io/lunar-calendar/guide.html)(guide.html) 4단계처럼 **API 제한사항**은 Google Calendar API만, **웹사이트 제한사항**은 HTTP 리퍼러로 `https://murianwind.github.io/*`만 허용합니다. 리퍼러 제한은 브라우저 밖에서 우회할 수 있으므로, 키가 새어 나간 것 같으면 콘솔에서 키를 다시 발급하세요.

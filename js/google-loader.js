/* google-loader.js: 구글 API(gapi)와 로그인(GIS) 스크립트를 붙이고, 다 받으면 auth.js의 준비 함수를 부른다.
   콘텐츠 보안 정책이 인라인 onload 속성을 막으므로 이벤트를 여기서 연결한다. auth.js 다음에 불러야 한다.
   구글은 이 두 스크립트를 버전 고정 없이 바꿔 배포하므로 SRI(integrity)를 붙일 수 없다. 대신 index.html의 CSP로
   스크립트·통신 등을 이 사이트와 필요한 구글 주소로 제한한다. */
(function () {
    function loadScript(src, onLoad) {
        const script = document.createElement('script');
        script.src = src;
        script.async = true;
        script.addEventListener('load', onLoad);
        document.head.appendChild(script);
    }

    loadScript('https://apis.google.com/js/api.js', () => gapiLoaded());
    loadScript('https://accounts.google.com/gsi/client', () => gisLoaded());
})();

// jsdom으로 index.html을 띄우고 화면 스크립트를 페이지처럼 차례로 실행하는 테스트 도우미
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM, VirtualConsole } = require('jsdom');

const ROOT = path.join(__dirname, '..', '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const SCRIPTS = [
    'vendor/korean-lunar-calendar-0.4.0/korean-lunar-calendar.min.js',
    'js/calendar.js',
    'js/view.js',
    'js/credentials.js',
    'js/main.js',
];

// 구글 스크립트와 auth.js 없이 띄운다. auth.js가 주는 함수가 필요하면 globals로 가짜를 넣는다.
// confirmAnswer: confirm 창에 돌려줄 답. 물어본 글은 confirms에 쌓인다.
// localStorage: 페이지를 열기 전에 이 브라우저에 저장돼 있던 값
function openPage({ globals = {}, confirmAnswer = false, localStorage = {} } = {}) {
    // jsdom은 페이지 이동(새로고침 포함)을 하지 않고 알림만 낸다. 그 알림을 모아 이동을 시도했는지 본다.
    const navigations = [];
    const virtualConsole = new VirtualConsole();
    virtualConsole.on('jsdomError', (error) => {
        if (/Not implemented: navigation/.test(error.message)) navigations.push(error.message);
        else console.error(error);
    });
    const dom = new JSDOM(read('index.html'), {
        runScripts: 'outside-only',
        virtualConsole,
        // 페이지가 여는 localStorage는 주소가 있어야 쓸 수 있다
        url: 'https://example.test/',
    });
    const { window } = dom;
    const alerts = [];
    const confirms = [];
    window.alert = (message) => alerts.push(message);
    window.confirm = (message) => { confirms.push(message); return confirmAnswer; };
    Object.assign(window, globals);
    for (const [key, value] of Object.entries(localStorage)) window.localStorage.setItem(key, value);
    // DOMContentLoaded에서 하는 일(저장된 인증정보 채우기 등)이 끝난 뒤를 기다릴 때 쓴다
    const loaded = new Promise((resolve) => window.addEventListener('load', resolve));
    const context = dom.getInternalVMContext();
    // 클래식 스크립트처럼 전역 선언(const 포함)을 다음 스크립트와 나눈다
    for (const file of SCRIPTS) new vm.Script(read(file), { filename: file }).runInContext(context);
    const doc = window.document;
    const evaluate = (code) => new vm.Script(code).runInContext(context);
    const listTexts = (id) => [...doc.getElementById(id).childNodes]
        .filter((node) => node.nodeName !== 'BR')
        .map((node) => node.textContent);
    return {
        window,
        doc,
        loaded,
        alerts,
        confirms,
        navigations,
        listTexts,
        cachedDates: () => JSON.parse(evaluate('JSON.stringify(cachedDates)')),
        fill(values) {
            for (const [id, value] of Object.entries(values)) doc.getElementById(id).value = value;
        },
        preview() {
            doc.getElementById('previewBtn').click();
            return listTexts('previewList');
        },
    };
}

module.exports = { openPage };

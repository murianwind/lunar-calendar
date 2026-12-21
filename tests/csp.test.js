// 페이지의 콘텐츠 보안 정책(CSP)과 구글 스크립트를 불러오는 방식의 동작 명세 (BDD)
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..');
const INDEX_HTML = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const LOADER_SOURCE = fs.readFileSync(path.join(ROOT, 'js/google-loader.js'), 'utf8');
const GOOGLE_SCRIPTS = ['https://apis.google.com/js/api.js', 'https://accounts.google.com/gsi/client'];

// index.html의 CSP meta를 { 지시어: [값…] }로 읽는다
function readPolicy(html) {
    const { document } = new JSDOM(html).window;
    const meta = document.querySelector('meta[http-equiv="Content-Security-Policy"]');
    assert.ok(meta, 'CSP meta가 있어야 한다');
    const policy = {};
    for (const part of meta.getAttribute('content').split(';')) {
        const [name, ...values] = part.trim().split(/\s+/);
        if (name) policy[name] = values;
    }
    return { policy, meta, document };
}

// CSP 출처 목록이 주소를 허용하는지 본다('self'는 페이지 출처, 호스트 와일드카드와 경로 접두 지원)
function allows(sources, url, self = 'https://murianwind.github.io') {
    const target = new URL(url, self);
    return sources.some((source) => {
        if (source === "'self'") return target.origin === self;
        if (!/^https:\/\//.test(source)) return false;
        const allowed = new URL(source.replace('*.', 'wildcard.'));
        const hostOk = source.includes('*.')
            ? target.hostname.endsWith(allowed.hostname.replace('wildcard', ''))
            : target.hostname === allowed.hostname;
        const pathOk = allowed.pathname === '/' || (allowed.pathname.endsWith('/')
            ? target.pathname.startsWith(allowed.pathname)
            : target.pathname === allowed.pathname);
        return target.protocol === 'https:' && hostOk && pathOk;
    });
}

// 지시어가 없으면 브라우저처럼 default-src를 쓴다
const effective = (policy, directive) => policy[directive] || policy['default-src'] || [];

describe('콘텐츠 보안 정책', () => {
    const { policy, meta, document } = readPolicy(INDEX_HTML);

    it('기본값을 이 사이트로 닫아, 따로 적지 않은 이미지·프레임·글꼴 요청도 다른 곳으로 가지 않는다', () => {
        assert.deepEqual(policy['default-src'], ["'self'"]);
        for (const directive of ['img-src', 'frame-src', 'font-src', 'media-src', 'style-src']) {
            assert.ok(!allows(effective(policy, directive), 'https://evil.example/?k=key'), `${directive}가 evil.example을 막아야 한다`);
        }
    });

    it('프레임은 구글 로그인과 API 프록시만 허용한다', () => {
        assert.deepEqual(policy['frame-src'], ['https://accounts.google.com', 'https://content.googleapis.com']);
    });

    it('스타일은 이 사이트와 인라인(페이지의 style 속성), 구글 로그인 스타일만 허용한다', () => {
        assert.deepEqual(policy['style-src'], ["'self'", "'unsafe-inline'", 'https://accounts.google.com/gsi/style']);
    });

    it('폼은 어디로도 보내지 않는다', () => {
        assert.deepEqual(policy['form-action'], ["'none'"]);
    });

    it('다른 요소보다 먼저 head 맨 앞쪽에 둔다', () => {
        // 정책은 meta 뒤에 나오는 요소에만 적용되므로 charset 다음에 바로 둔다
        assert.equal(meta.previousElementSibling?.getAttribute('charset'), 'UTF-8');
    });

    it('스크립트는 이 사이트와 구글 로그인·API에서만 받고, 인라인과 eval은 허용하지 않는다', () => {
        assert.deepEqual(policy['script-src'], ["'self'", 'https://apis.google.com', 'https://accounts.google.com']);
    });

    it('통신은 이 사이트와 구글 API·로그인 주소로만 한다', () => {
        assert.deepEqual(policy['connect-src'], ["'self'", 'https://www.googleapis.com', 'https://content.googleapis.com', 'https://accounts.google.com']);
        // 캘린더 API(discovery, 일정 요청)는 허용되고, 다른 곳으로 보내는 요청은 막힌다
        assert.ok(allows(policy['connect-src'], 'https://www.googleapis.com/discovery/v1/apis/calendar/v3/rest'));
        assert.ok(allows(policy['connect-src'], 'https://content.googleapis.com/calendar/v3/calendars/primary/events'));
        assert.ok(!allows(policy['connect-src'], 'https://evil.example/steal'));
        assert.ok(!allows(policy['connect-src'], 'https://googleapis.com.evil.example/x'));
        // 누구나 버킷을 만들 수 있는 구글 저장소 주소도 막힌다
        assert.ok(!allows(policy['connect-src'], 'https://storage.googleapis.com/bucket/x'));
        assert.ok(!allows(policy['connect-src'], 'https://firebasestorage.googleapis.com/v0/b/x'));
    });

    it('플러그인 객체와 base 주소 바꾸기는 막는다', () => {
        assert.deepEqual(policy['object-src'], ["'none'"]);
        assert.deepEqual(policy['base-uri'], ["'self'"]);
    });

    it('페이지가 불러오는 스크립트는 모두 정책이 허용한다', () => {
        const pageScripts = [...document.querySelectorAll('script[src]')].map((s) => s.getAttribute('src'));
        for (const src of [...pageScripts, ...GOOGLE_SCRIPTS]) {
            assert.ok(allows(policy['script-src'], src), `${src}가 허용돼야 한다`);
        }
    });

    it('인라인 스크립트와 on… 이벤트 속성이 없다(정책이 막으므로)', () => {
        const inline = [...document.querySelectorAll('script:not([src])')];
        assert.deepEqual(inline.map((s) => s.textContent.trim()), []);
        const handlers = [...document.querySelectorAll('*')]
            .flatMap((el) => [...el.attributes].filter((a) => /^on/i.test(a.name)).map((a) => `${el.tagName} ${a.name}`));
        assert.deepEqual(handlers, []);
    });
});

describe('구글 스크립트 불러오기', () => {
    // 가짜 document에 붙인 script 요소를 기록하고, 로드 완료를 흉내 낼 수 있게 한다
    function runLoader() {
        const appended = [];
        const calls = [];
        const makeScript = () => {
            const listeners = {};
            return {
                addEventListener: (type, fn) => { listeners[type] = fn; },
                fire: (type) => listeners[type] && listeners[type](),
            };
        };
        const context = vm.createContext({
            document: {
                createElement: (tag) => { assert.equal(tag, 'script'); return makeScript(); },
                head: { appendChild: (el) => appended.push(el) },
            },
            gapiLoaded: () => calls.push('gapi'),
            gisLoaded: () => calls.push('gis'),
        });
        vm.runInContext(LOADER_SOURCE, context);
        return { appended, calls };
    }

    it('구글 API와 로그인 스크립트를 비동기로 붙인다', () => {
        const { appended } = runLoader();
        assert.deepEqual(appended.map((s) => s.src), GOOGLE_SCRIPTS);
        assert.ok(appended.every((s) => s.async === true));
    });

    it('각 스크립트를 다 받으면 그에 맞는 준비 함수를 부른다', () => {
        // Given 두 스크립트를 붙인 상태
        const { appended, calls } = runLoader();
        assert.deepEqual(calls, []);
        // When 로그인 스크립트, API 스크립트 순으로 받아지면
        appended[1].fire('load');
        appended[0].fire('load');
        // Then 받아진 순서대로 준비한다
        assert.deepEqual(calls, ['gis', 'gapi']);
    });

    it('index.html은 로더를 auth.js 다음에 불러온다(준비 함수가 먼저 있어야 하므로)', () => {
        const order = [...readPolicy(INDEX_HTML).document.querySelectorAll('script[src]')].map((s) => s.getAttribute('src'));
        assert.ok(order.indexOf('./js/google-loader.js') > order.indexOf('./js/auth.js'));
    });
});

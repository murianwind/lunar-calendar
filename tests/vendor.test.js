// 외부 스크립트와 저장소에 넣은 라이브러리의 동작 명세 (BDD)
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const LIBRARY_DIR = path.join(ROOT, 'vendor/korean-lunar-calendar-0.4.0');
const LIBRARY_FILE = path.join(LIBRARY_DIR, 'korean-lunar-calendar.min.js');
// npm 레지스트리의 korean-lunar-calendar 0.4.0 묶음(무결성 sha512 확인)에 든 dist/korean-lunar-calendar.min.js의 SHA-384
const LIBRARY_SHA384 = 'J28JVzvU3zvws/FJIBo0zQNoX7H9uqtTTBn7d5RU/UVsVkkzas7c/aEpMNxbxWGa';
// 구글이 버전 고정 없이 배포하는 로그인·API 스크립트만 외부에서 불러온다
const ALLOWED_EXTERNAL_SCRIPTS = [
    'https://apis.google.com/js/api.js',
    'https://accounts.google.com/gsi/client',
];

// src="…", src='…', 따옴표 없는 src=… 를 모두 잡는다
const scriptSources = (html) => [...html.matchAll(/<script\b[^>]*?\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)]
    .map((m) => m[1] ?? m[2] ?? m[3]);

describe('페이지가 불러오는 스크립트', () => {
    for (const page of ['index.html', 'guide.html']) {
        it(`${page}는 구글 로그인·API 말고는 외부 스크립트를 불러오지 않는다`, () => {
            // Given 페이지의 script 태그들
            const sources = scriptSources(fs.readFileSync(path.join(ROOT, page), 'utf8'));
            // When 외부 주소만 고르면
            const external = sources.filter((src) => /^(https?:)?\/\//.test(src));
            // Then 허용한 구글 스크립트뿐이다
            assert.deepEqual(external.filter((src) => !ALLOWED_EXTERNAL_SCRIPTS.includes(src)), []);
        });
    }

    it('script 태그 src는 따옴표 종류와 상관없이 모두 읽는다', () => {
        const html = `<script src="a.js"></script><script src='https://evil.example/b.js'></script><script defer src=//evil.example/c.js></script>`;
        assert.deepEqual(scriptSources(html), ['a.js', 'https://evil.example/b.js', '//evil.example/c.js']);
    });

    for (const page of ['index.html', 'guide.html']) {
        it(`${page}가 불러오는 저장소 안 스크립트 파일은 모두 실제로 있다`, () => {
            const sources = scriptSources(fs.readFileSync(path.join(ROOT, page), 'utf8'));
            const local = sources.filter((src) => !/^(https?:)?\/\//.test(src));
            const missing = local.filter((src) => !fs.existsSync(path.join(ROOT, src)));
            assert.deepEqual(missing, []);
        });
    }

    it('index.html은 음력 라이브러리를 저장소 안의 파일로, calendar.js보다 먼저 불러온다', () => {
        const sources = scriptSources(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'));
        const library = sources.indexOf('./vendor/korean-lunar-calendar-0.4.0/korean-lunar-calendar.min.js');
        assert.notEqual(library, -1);
        assert.ok(library < sources.indexOf('./js/calendar.js'));
    });
});

describe('저장소에 넣은 korean-lunar-calendar 0.4.0', () => {
    // 고정한 해시는 npm 레지스트리 0.4.0 묶음의 sha512 무결성을 확인한 뒤 계산했다 (출처는 vendor 폴더 README)
    it('커밋한 파일이 고정한 해시와 같아, 이후 바뀌지 않았다', () => {
        const digest = crypto.createHash('sha384').update(fs.readFileSync(LIBRARY_FILE)).digest('base64');
        assert.equal(digest, LIBRARY_SHA384);
    });

    it('MIT 라이선스 원문이 함께 있다', () => {
        const license = fs.readFileSync(path.join(LIBRARY_DIR, 'LICENSE'), 'utf8');
        assert.match(license, /^MIT License/);
        assert.match(license, /Copyright \(c\) 2022 Jinil Lee/);
    });

    it('브라우저처럼 불러오면 음력 2026년 1월 1일을 양력 2026년 2월 17일로 바꾼다', () => {
        // Given 라이브러리를 클래식 스크립트로 띄운 전역 환경
        const context = vm.createContext({});
        vm.runInContext(fs.readFileSync(LIBRARY_FILE, 'utf8'), context);
        // When 설날을 양력으로 바꾸면
        const converted = vm.runInContext(`
            const calendar = new KoreanLunarCalendar();
            const ok = calendar.setLunarDate(2026, 1, 1, false);
            JSON.stringify({ ok, solar: calendar.getSolarCalendar() });
        `, context);
        // Then 2026-02-17이다
        assert.deepEqual(JSON.parse(converted), { ok: true, solar: { year: 2026, month: 2, day: 17 } });
    });

    it('윤달을 구분해 음력 2025년 6월 1일은 6월 25일, 윤6월 1일은 7월 25일로 바꾼다', () => {
        const context = vm.createContext({});
        vm.runInContext(fs.readFileSync(LIBRARY_FILE, 'utf8'), context);
        const converted = vm.runInContext(`
            const calendar = new KoreanLunarCalendar();
            [false, true].map((leap) => {
                calendar.setLunarDate(2025, 6, 1, leap);
                return calendar.getSolarCalendar();
            });
        `, context);
        assert.deepEqual(JSON.parse(JSON.stringify(converted)), [
            { year: 2025, month: 6, day: 25 },
            { year: 2025, month: 7, day: 25 },
        ]);
    });
});

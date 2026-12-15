// 화면에서 미리보기를 누를 때의 동작 명세 (BDD, jsdom)
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');

// index.html을 띄우고, 구글 스크립트 없이 화면 스크립트만 차례로 실행한다
function openPage() {
    const dom = new JSDOM(read('index.html'), { runScripts: 'outside-only' });
    const { window } = dom;
    const alerts = [];
    window.alert = (message) => alerts.push(message);
    for (const file of [
        'vendor/korean-lunar-calendar-0.4.0/korean-lunar-calendar.min.js',
        'js/calendar.js',
        'js/view.js',
        'js/main.js',
    ]) {
        // 클래식 스크립트처럼 전역 선언(const 포함)을 다음 스크립트와 나눈다
        new vm.Script(read(file), { filename: file }).runInContext(dom.getInternalVMContext());
    }
    const doc = window.document;
    return {
        doc,
        alerts,
        cachedDates() {
            return JSON.parse(new vm.Script('JSON.stringify(cachedDates)').runInContext(dom.getInternalVMContext()));
        },
        fill(values) {
            for (const [id, value] of Object.entries(values)) doc.getElementById(id).value = value;
        },
        preview() {
            doc.getElementById('previewBtn').click();
            return [...doc.getElementById('previewList').childNodes]
                .filter((node) => node.nodeName !== 'BR')
                .map((node) => node.textContent);
        },
    };
}

describe('시작 연도 입력칸', () => {
    it('"시작 연도(선택)"로 보이고, 라이브러리 지원 범위(1000~2050)만 받는다', () => {
        const input = openPage().doc.getElementById('lunarYear');
        assert.equal(input.getAttribute('placeholder'), '시작 연도(선택)');
        assert.equal(input.getAttribute('min'), '1000');
        assert.equal(input.getAttribute('max'), '2050');
        // 폼 제출이 없어 min/max가 막아 주지 않으므로 도움말에 범위를 적는다
        assert.equal(input.getAttribute('title'), '1000~2050년. 비워 두면 올해부터 만듭니다.');
    });
});

describe('미리보기', () => {
    it('시작 연도를 넣으면 그 해부터 반복 횟수만큼 바꾼다', () => {
        // Given 시작 연도 2025, 음력 6월 1일, 2년
        const page = openPage();
        page.fill({ lunarYear: '2025', lunarMonth: '6', lunarDay: '1', repeatYears: '2' });
        // When 미리보기를 누르면
        const lines = page.preview();
        // Then 2025년부터 두 해가 보인다
        assert.deepEqual(lines, ['변환 결과:', '2025-06-25', '2026-07-14']);
    });

    it('시작 연도가 비어 있으면 올해부터 바꾼다', () => {
        const page = openPage();
        const thisYear = new Date().getFullYear();
        page.fill({ lunarYear: '', lunarMonth: '1', lunarDay: '1', repeatYears: '1' });
        const lines = page.preview();
        assert.equal(lines.length, 2);
        assert.ok(lines[1].startsWith(`${thisYear}-`), lines[1]);
    });

    it('시작 연도가 1000보다 작으면 안내하고, 앞서 본 목록도 지워 등록할 날짜가 없게 한다', () => {
        // Given 앞서 2025년부터 미리보기를 한 화면
        const page = openPage();
        page.fill({ lunarYear: '2025', lunarMonth: '6', lunarDay: '1', repeatYears: '2' });
        page.preview();
        // When 시작 연도를 999로 바꿔 다시 누르면
        page.fill({ lunarYear: '999' });
        const lines = page.preview();
        // Then 안내가 뜨고, 화면 목록과 등록할 날짜가 함께 비워진다
        assert.deepEqual(page.alerts, ['시작 연도는 1000 이상의 정수로 입력하세요.']);
        assert.deepEqual(lines, ['등록될 날짜가 여기에 표시됩니다.']);
        assert.deepEqual(page.cachedDates(), []);
    });

    it('시작 연도 1000(하한)은 안내 없이 바꾼다', () => {
        // Given 지원 범위의 첫해인 1000년, 음력 1월 1일, 1년
        const page = openPage();
        page.fill({ lunarYear: '1000', lunarMonth: '1', lunarDay: '1', repeatYears: '1' });
        // When 미리보기를 누르면
        const lines = page.preview();
        // Then 안내 없이 1000년 날짜가 보이고 등록할 날짜로 남는다
        assert.deepEqual(page.alerts, []);
        assert.deepEqual(lines, ['변환 결과:', '1000-02-13']);
        assert.equal(page.cachedDates().length, 1);
    });

    it('시작 연도가 소수이면 안내한다', () => {
        const page = openPage();
        page.fill({ lunarYear: '2025.5', lunarMonth: '1', lunarDay: '1', repeatYears: '1' });
        page.preview();
        assert.deepEqual(page.alerts, ['시작 연도는 1000 이상의 정수로 입력하세요.']);
    });

    it('시작 연도에 공백만 있으면 올해부터 바꾼다', () => {
        const page = openPage();
        const thisYear = new Date().getFullYear();
        page.fill({ lunarYear: '   ', lunarMonth: '1', lunarDay: '1', repeatYears: '1' });
        const lines = page.preview();
        assert.deepEqual(page.alerts, []);
        assert.ok(lines[1].startsWith(`${thisYear}-`), lines[1]);
    });

    it('시작 연도 2050부터 3년이면 2050년 날짜와 2051·2052년 범위 넘음 안내가 함께 보인다', () => {
        const page = openPage();
        page.fill({ lunarYear: '2050', lunarMonth: '1', lunarDay: '1', repeatYears: '3' });
        const lines = page.preview();
        assert.equal(lines.length, 3);
        assert.match(lines[1], /^2050-/);
        assert.equal(lines[2], '변환하지 못한 해(지원 범위인 음력 2050년 11월 18일을 넘음): 2051, 2052. 이 해들은 등록되지 않습니다.');
        assert.equal(page.cachedDates().length, 1);
    });
});

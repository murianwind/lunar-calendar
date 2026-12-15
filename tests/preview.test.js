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

    it('시작 연도가 1000보다 작으면 안내하고 목록을 바꾸지 않는다', () => {
        const page = openPage();
        page.fill({ lunarYear: '999', lunarMonth: '1', lunarDay: '1', repeatYears: '1' });
        const lines = page.preview();
        assert.deepEqual(page.alerts, ['시작 연도는 1000 이상의 정수로 입력하세요.']);
        assert.deepEqual(lines, ['등록될 날짜가 여기에 표시됩니다.']);
    });
});

// 화면에서 미리보기를 누를 때의 동작 명세 (BDD, jsdom)
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { openPage } = require('./helpers/page.js');
const KoreanLunarCalendar = require('../vendor/korean-lunar-calendar-0.4.0/korean-lunar-calendar.min.js');

// 양력 올해의 설날(YYYY-MM-DD). 시작 연도를 비웠을 때 음력 1월 1일의 첫 줄로 나와야 하는 값이다.
// (음력 설 전에도 음력 지난해 1월 1일은 이미 지났으므로 올해 설날이 나온다)
function lunarNewYearOfThisYear() {
    const newYear = new KoreanLunarCalendar();
    newYear.setLunarDate(new Date().getFullYear(), 1, 1, false);
    const { year, month, day } = newYear.getSolarCalendar();
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

describe('시작 연도 입력칸', () => {
    it('"시작 연도(선택)"로 보이고, 라이브러리 지원 범위(1000~2050)만 받는다', () => {
        const input = openPage().doc.getElementById('lunarYear');
        assert.equal(input.getAttribute('placeholder'), '시작 연도(선택)');
        assert.equal(input.getAttribute('min'), '1000');
        assert.equal(input.getAttribute('max'), '2050');
        // 폼 제출이 없어 min/max가 막아 주지 않으므로 도움말에 범위를 적는다
        assert.equal(input.getAttribute('title'), '1000~2050년. 비워 두면 올해부터 만들고, 음력 설 전이면 곧 다가오는 음력 연말 날짜부터 만듭니다.');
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
        page.fill({ lunarYear: '', lunarMonth: '1', lunarDay: '1', repeatYears: '1' });
        const lines = page.preview();
        assert.deepEqual(lines, ['변환 결과:', lunarNewYearOfThisYear()]);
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
        page.fill({ lunarYear: '   ', lunarMonth: '1', lunarDay: '1', repeatYears: '1' });
        const lines = page.preview();
        assert.deepEqual(page.alerts, []);
        assert.deepEqual(lines, ['변환 결과:', lunarNewYearOfThisYear()]);
    });

    it('시작 연도가 숫자로 읽을 수 없는 값(badInput)이면 빈 칸으로 보지 않고 안내하며, 등록할 날짜를 남기지 않는다', () => {
        // Given 앞서 2025년부터 미리 본 화면에서, 시작 연도 칸에 "20-26"처럼 읽을 수 없는 값을 넣어
        // 브라우저가 value를 비우고 badInput을 켠 상태
        const page = openPage();
        page.fill({ lunarYear: '2025', lunarMonth: '6', lunarDay: '1', repeatYears: '2' });
        page.preview();
        page.fill({ lunarYear: '' });
        Object.defineProperty(page.doc.getElementById('lunarYear'), 'validity', { value: { badInput: true } });
        // When 미리보기를 누르면
        const lines = page.preview();
        // Then 올해부터로 바꾸지 않고 안내하며, 목록과 등록할 날짜를 비운다
        assert.deepEqual(page.alerts, ['시작 연도는 1000 이상의 정수로 입력하세요.']);
        assert.deepEqual(lines, ['등록될 날짜가 여기에 표시됩니다.']);
        assert.deepEqual(page.cachedDates(), []);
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

describe('반복 횟수 입력칸', () => {
    const COUNT_MESSAGE = '반복 연수는 1~100 사이의 정수로 입력하세요.';

    for (const [label, value] of [['0', '0'], ['소수(1.5)', '1.5'], ['101', '101']]) {
        it(`${label}이면 다른 값으로 바꾸지 않고 안내하며, 등록할 날짜를 남기지 않는다`, () => {
            // Given 앞서 2년을 미리 본 화면
            const page = openPage();
            page.fill({ lunarYear: '2025', lunarMonth: '6', lunarDay: '1', repeatYears: '2' });
            page.preview();
            // When 반복 횟수를 바꿔 다시 누르면
            page.fill({ repeatYears: value });
            const lines = page.preview();
            // Then 안내가 뜨고 목록과 등록할 날짜가 비워진다
            assert.deepEqual(page.alerts, [COUNT_MESSAGE]);
            assert.deepEqual(lines, ['등록될 날짜가 여기에 표시됩니다.']);
            assert.deepEqual(page.cachedDates(), []);
        });
    }

    it('숫자로 읽을 수 없는 값(badInput)이면 빈 칸으로 보지 않고 안내한다', () => {
        // Given 반복 횟수 칸에 "e"처럼 숫자가 아닌 값을 넣어 브라우저가 value를 비우고 badInput을 켠 상태
        const page = openPage();
        page.fill({ lunarYear: '2025', lunarMonth: '6', lunarDay: '1', repeatYears: '' });
        Object.defineProperty(page.doc.getElementById('repeatYears'), 'validity', { value: { badInput: true } });
        // When 미리보기를 누르면
        const lines = page.preview();
        // Then 10년으로 바꾸지 않고 안내하며 등록할 날짜를 남기지 않는다
        assert.deepEqual(page.alerts, [COUNT_MESSAGE]);
        assert.deepEqual(lines, ['등록될 날짜가 여기에 표시됩니다.']);
        assert.deepEqual(page.cachedDates(), []);
    });

    it('비어 있으면 기본값 10년으로 바꾼다', () => {
        const page = openPage();
        page.fill({ lunarYear: '2025', lunarMonth: '6', lunarDay: '1', repeatYears: '' });
        page.preview();
        assert.deepEqual(page.alerts, []);
        assert.equal(page.cachedDates().length, 10);
    });
});

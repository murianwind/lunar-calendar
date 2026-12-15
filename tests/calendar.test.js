// 음력 날짜를 해마다 양력으로 바꾸는 동작 명세 (BDD)
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const LIBRARY_FILE = path.join(ROOT, 'vendor/korean-lunar-calendar-0.4.0/korean-lunar-calendar.min.js');
const CALENDAR_FILE = path.join(ROOT, 'js/calendar.js');

// 브라우저처럼 라이브러리와 calendar.js를 클래식 스크립트로 차례로 띄운다
function loadPage({ withLibrary = true } = {}) {
    const context = vm.createContext({});
    if (withLibrary) vm.runInContext(fs.readFileSync(LIBRARY_FILE, 'utf8'), context);
    vm.runInContext(fs.readFileSync(CALENDAR_FILE, 'utf8'), context);
    return {
        convert(request) {
            context.request = request;
            return JSON.parse(vm.runInContext('JSON.stringify(LunarCalendar.getSolarDates(request))', context));
        },
        describeFailures(years) {
            context.years = years;
            return vm.runInContext('LunarCalendar.describeFailures(years)', context);
        },
        run(code) {
            return vm.runInContext(code, context);
        },
    };
}

describe('음력 날짜를 해마다 양력으로 바꾸기', () => {
    it('시작 연도부터 요청한 해 수만큼 양력 날짜를 돌려준다', () => {
        // Given 음력 6월 1일, 2025년부터 2년
        const page = loadPage();
        // When 바꾸면
        const result = page.convert({ month: 6, day: 1, isLeap: false, count: 2, startYear: 2025 });
        // Then 두 해 모두 바뀌고 실패한 해는 없다
        assert.deepEqual(result, { dates: ['2025-06-25', '2026-07-14'], failedYears: [] });
    });

    it('입력칸에서 온 글자 숫자도 숫자로 바꿔 처리한다', () => {
        const page = loadPage();
        const result = page.convert({ month: '6', day: '1', isLeap: false, count: '1', startYear: '2025' });
        assert.deepEqual(result, { dates: ['2025-06-25'], failedYears: [] });
    });

    it('윤달이 없는 해는 건너뛰고, 앞 해의 날짜를 다시 넣지 않는다', () => {
        // Given 음력 윤6월 1일 (2025년에만 윤6월이 있음)
        const page = loadPage();
        // When 2025년부터 3년을 바꾸면
        const result = page.convert({ month: 6, day: 1, isLeap: true, count: 3, startYear: 2025 });
        // Then 2025년 날짜만 한 번 들어가고, 나머지 해는 실패 목록에 남는다
        assert.deepEqual(result, { dates: ['2025-07-25'], failedYears: [2026, 2027] });
    });

    it('그 해 음력에 없는 30일은 건너뛰고 실패 목록에 남긴다', () => {
        // Given 음력 2월 30일 (2026년 2월은 29일까지)
        const page = loadPage();
        const result = page.convert({ month: 2, day: 30, isLeap: false, count: 3, startYear: 2026 });
        assert.deepEqual(result, { dates: ['2027-04-06', '2028-03-25'], failedYears: [2026] });
    });

    it('라이브러리 지원 범위(음력 2050년 11월 18일)를 넘는 해는 목록에서 빠진다', () => {
        // Given 음력 12월 1일, 2049년부터 3년
        const page = loadPage();
        const result = page.convert({ month: 12, day: 1, isLeap: false, count: 3, startYear: 2049 });
        // Then 2049년만 바뀌고 2050, 2051년은 실패한다
        assert.deepEqual(result, { dates: ['2049-12-25'], failedYears: [2050, 2051] });
    });

    it('시작 연도를 주지 않으면 올해부터 바꾼다', () => {
        // Given 해마다 있는 음력 1월 1일 (설날은 양력으로도 같은 해 1~2월)
        const page = loadPage();
        const thisYear = page.run('new Date().getFullYear()');
        // When 시작 연도 없이 1년을 바꾸면
        const result = page.convert({ month: 1, day: 1, isLeap: false, count: 1 });
        // Then 올해 날짜 하나가 나온다
        assert.equal(result.dates.length, 1);
        assert.ok(result.dates[0].startsWith(`${thisYear}-`));
    });

    it('라이브러리를 불러오지 못했으면 안내 문구가 담긴 오류를 낸다', () => {
        // Given 라이브러리 없이 calendar.js만 띄운 페이지
        const page = loadPage({ withLibrary: false });
        // When 바꾸려 하면 Then 오류가 난다
        assert.throws(
            () => page.convert({ month: 1, day: 1, isLeap: false, count: 1, startYear: 2026 }),
            /음력 변환 라이브러리를 불러오지 못했습니다/,
        );
    });
});

describe('Node에서 불러오기', () => {
    it('require로 불러와도 저장소 안 라이브러리로 바꾼다', () => {
        const { LunarCalendar } = require('../js/calendar.js');
        const result = LunarCalendar.getSolarDates({ month: 1, day: 1, isLeap: false, count: 1, startYear: 2026 });
        assert.deepEqual(result, { dates: ['2026-02-17'], failedYears: [] });
    });
});

describe('변환하지 못한 해 안내', () => {
    it('실패한 해가 없으면 빈 문자열이다', () => {
        assert.equal(loadPage().describeFailures([]), '');
    });

    it('실패한 해를 모두 적고 이유를 알려 준다', () => {
        assert.equal(
            loadPage().describeFailures([2026, 2027]),
            '변환하지 못한 해: 2026, 2027 (그 해 음력에 이 날짜가 없거나, 지원 범위인 음력 2050년 11월 18일을 넘었습니다. 이 해들은 등록되지 않습니다.)',
        );
    });
});

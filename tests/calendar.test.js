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
        describeFailures(request, years) {
            context.request = request;
            context.years = years;
            return vm.runInContext('LunarCalendar.describeFailures(request, years)', context);
        },
        previewLines(request) {
            context.request = request;
            return JSON.parse(vm.runInContext('JSON.stringify(LunarCalendar.previewLines(request, LunarCalendar.getSolarDates(request)))', context));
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

    for (const [label, startYear] of [['주지 않으면', undefined], ['null이면', null], ['빈 칸이면', '']]) {
        it(`시작 연도를 ${label} 올해부터 바꾼다`, () => {
            // Given 오늘이 양력 2026년 6월 1일이고, 해마다 있는 음력 1월 1일
            const page = loadPage();
            // When 시작 연도 없이 1년을 바꾸면
            const result = page.convert({ month: 1, day: 1, isLeap: false, count: 1, startYear, today: new Date(2026, 5, 1) });
            // Then 음력 2026년 설날이 나온다
            assert.deepEqual(result.dates, ['2026-02-17']);
        });
    }

    it('양력 연초(음력 설 전)에 시작 연도를 비우면 곧 다가오는 음력 연말 날짜부터 바꾼다', () => {
        // Given 오늘이 양력 2030년 1월 10일(아직 음력 2029년 12월)이고, 음력 12월 20일
        const page = loadPage();
        // When 시작 연도 없이 2년을 바꾸면
        const result = page.convert({ month: 12, day: 20, isLeap: false, count: 2, startYear: '', today: new Date(2030, 0, 10) });
        // Then 1년 뒤가 아니라 이번 달 하순인 음력 2029년 12월 20일부터 나온다
        assert.deepEqual(result.dates, ['2030-01-23', '2031-01-13']);
    });

    for (const [label, today, expected] of [
        ['그 날짜가 오늘이면 오늘을 포함해', new Date(2030, 0, 23), '2030-01-23'],
        ['그 날짜가 어제였으면 다음 해부터', new Date(2030, 0, 24), '2031-01-13'],
    ]) {
        it(`음력 설 전에 시작 연도를 비우면, ${label} 바꾼다`, () => {
            // Given 음력 2029년 12월 20일은 양력 2030-01-23
            const page = loadPage();
            const result = page.convert({ month: 12, day: 20, isLeap: false, count: 1, startYear: '', today });
            assert.deepEqual(result.dates, [expected]);
        });
    }

    it('양력 연초(음력 설 전)라도 음력 지난해의 그 날짜가 이미 지났으면 양력 올해부터 바꾼다', () => {
        // Given 오늘이 양력 2030년 1월 10일(음력 2029년 12월)이고, 음력 8월 15일(음력 2029년분은 2029-09-22로 이미 지남)
        const page = loadPage();
        // When 시작 연도 없이 1년을 바꾸면
        const result = page.convert({ month: 8, day: 15, isLeap: false, count: 1, startYear: '', today: new Date(2030, 0, 10) });
        // Then 지난 날짜가 아니라 다가오는 2030년 추석이 나온다
        assert.deepEqual(result.dates, ['2030-09-12']);
    });

    it('양력 연초(음력 설 전)에 음력 지난해에 없는 날짜(윤달)이면 양력 올해부터 바꾼다', () => {
        // Given 오늘이 양력 2030년 1월 10일이고, 음력 2029년에는 없는 윤12월 1일
        const page = loadPage();
        const result = page.convert({ month: 12, day: 1, isLeap: true, count: 1, startYear: '', today: new Date(2030, 0, 10) });
        // Then 2029년이 아니라 2030년부터 시도한다
        assert.deepEqual(result.failedYears, [2030]);
    });

    it('오늘이 지원 범위 밖이라 음력으로 바꿀 수 없으면 시작 연도를 양력 연도로 둔다', () => {
        const page = loadPage();
        const result = page.convert({ month: 1, day: 1, isLeap: false, count: 1, startYear: '', today: new Date(2051, 5, 1) });
        assert.deepEqual(result.failedYears, [2051]);
    });

    it('반복 연수가 1~100 사이의 정수가 아니면 안내 문구가 담긴 오류를 낸다', () => {
        const page = loadPage();
        for (const count of [0, -1, 'abc', 1.5, 101, 10000]) {
            assert.throws(
                () => page.convert({ month: 1, day: 1, isLeap: false, count, startYear: 2026 }),
                /반복 연수는 1~100 사이의 정수로 입력하세요/,
                `count=${count}`,
            );
        }
    });

    it('시작 연도가 1000 이상의 정수가 아니면 안내 문구가 담긴 오류를 낸다', () => {
        const page = loadPage();
        for (const startYear of ['abc', 2026.5, 0, 999]) {
            assert.throws(
                () => page.convert({ month: 1, day: 1, isLeap: false, count: 1, startYear }),
                /시작 연도는 1000 이상의 정수로 입력하세요/,
                `startYear=${startYear}`,
            );
        }
    });

    it('반복 연수는 100년까지 받는다', () => {
        const result = loadPage().convert({ month: 1, day: 1, isLeap: false, count: 100, startYear: 1951 });
        assert.equal(result.dates.length, 100);
        assert.deepEqual(result.failedYears, []);
    });

    it('100년 요청이 지원 범위를 넘으면 2051년부터는 실패 목록에 들어가고 오류 없이 끝난다', () => {
        // Given 음력 1월 1일, 2000년부터 100년
        const result = loadPage().convert({ month: 1, day: 1, isLeap: false, count: 100, startYear: 2000 });
        // Then 2000~2050년 51개는 바뀌고, 2051~2099년 49개는 실패한다
        assert.equal(result.dates.length, 51);
        assert.equal(result.failedYears.length, 49);
        assert.equal(result.failedYears[0], 2051);
        assert.equal(result.failedYears.at(-1), 2099);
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
        assert.equal(loadPage().describeFailures({ month: 1, day: 1 }, []), '');
    });

    it('그 해 음력에 날짜가 없는 해를 이유와 함께 알린다', () => {
        assert.equal(
            loadPage().describeFailures({ month: 6, day: 1 }, [2026, 2027]),
            '변환하지 못한 해(그 해 음력에 이 날짜가 없음): 2026, 2027. 이 해들은 등록되지 않습니다.',
        );
    });

    it('지원 범위(음력 2050년 11월 18일)를 넘는 해는 따로 알린다', () => {
        assert.equal(
            loadPage().describeFailures({ month: 12, day: 1 }, [2050, 2051]),
            '변환하지 못한 해(지원 범위인 음력 2050년 11월 18일을 넘음): 2050, 2051. 이 해들은 등록되지 않습니다.',
        );
    });

    it('2050년이라도 11월 18일까지의 날짜는 범위 안으로 보고, 두 이유를 함께 알린다', () => {
        // Given 윤6월 1일: 2026년은 윤6월이 없고, 2050년은 범위 안이지만 윤6월이 없다
        assert.equal(
            loadPage().describeFailures({ month: 6, day: 1 }, [2026, 2050, 2051]),
            '변환하지 못한 해(그 해 음력에 이 날짜가 없음): 2026, 2050. '
            + '변환하지 못한 해(지원 범위인 음력 2050년 11월 18일을 넘음): 2051. 이 해들은 등록되지 않습니다.',
        );
    });
});

describe('2050년 윤달의 실패 이유', () => {
    it('윤11월은 평11월 뒤라서 2050년이면 지원 범위를 넘은 것으로 본다', () => {
        assert.equal(
            loadPage().describeFailures({ month: 11, day: 1, isLeap: true }, [2050]),
            '변환하지 못한 해(지원 범위인 음력 2050년 11월 18일을 넘음): 2050. 이 해들은 등록되지 않습니다.',
        );
    });

    it('평11월 1일은 2050년에도 범위 안이다 (실제 라이브러리로 확인)', () => {
        const result = loadPage().convert({ month: 11, day: 1, isLeap: false, count: 1, startYear: 2050 });
        assert.deepEqual(result.failedYears, []);
    });

    it('2050년 윤11월은 실제로도 변환에 실패한다', () => {
        const result = loadPage().convert({ month: 11, day: 1, isLeap: true, count: 1, startYear: 2050 });
        assert.deepEqual(result, { dates: [], failedYears: [2050] });
    });
});

describe('미리보기에 보일 줄', () => {
    it('모두 바뀌면 날짜만 보인다', () => {
        const lines = loadPage().previewLines({ month: 6, day: 1, isLeap: false, count: 2, startYear: 2025 });
        assert.deepEqual(lines, ['2025-06-25', '2026-07-14']);
    });

    it('일부만 바뀌면 날짜 뒤에 실패 안내가 붙는다', () => {
        const lines = loadPage().previewLines({ month: 2, day: 30, isLeap: false, count: 2, startYear: 2026 });
        assert.deepEqual(lines, [
            '2027-04-06',
            '변환하지 못한 해(그 해 음력에 이 날짜가 없음): 2026. 이 해들은 등록되지 않습니다.',
        ]);
    });

    it('하나도 바뀌지 않으면 등록할 날짜가 없다고 먼저 알린다', () => {
        // Given 윤6월 1일, 윤6월이 없는 2026년부터 2년
        const lines = loadPage().previewLines({ month: 6, day: 1, isLeap: true, count: 2, startYear: 2026 });
        assert.deepEqual(lines, [
            '등록할 수 있는 날짜가 없습니다.',
            '변환하지 못한 해(그 해 음력에 이 날짜가 없음): 2026, 2027. 이 해들은 등록되지 않습니다.',
        ]);
    });
});

describe('음력 월·일 입력칸 보정', () => {
    function clamp(kind, value) {
        const page = loadPage();
        page.run(`globalThis.value = ${JSON.stringify(value)}`);
        return page.run(`LunarCalendar.${kind}(value)`);
    }

    it('월은 1보다 작으면 1, 12보다 크면 12로 맞춘다', () => {
        assert.equal(clamp('clampMonth', '0'), 1);
        assert.equal(clamp('clampMonth', '-3'), 1);
        assert.equal(clamp('clampMonth', '13'), 12);
        assert.equal(clamp('clampMonth', '7'), 7);
    });

    it('일은 음력 한 달이 최대 30일이므로 31 이상이면 30으로 맞춘다', () => {
        assert.equal(clamp('clampDay', '31'), 30);
        assert.equal(clamp('clampDay', '99'), 30);
        assert.equal(clamp('clampDay', '30'), 30);
        assert.equal(clamp('clampDay', '0'), 1);
        assert.equal(clamp('clampDay', '15'), 15);
    });

    it('소수는 소수점 아래를 버린다', () => {
        assert.equal(clamp('clampDay', '15.7'), 15);
        assert.equal(clamp('clampMonth', '12.9'), 12);
    });

    it('비어 있거나 숫자가 아니면 빈 칸으로 둔다', () => {
        assert.equal(clamp('clampMonth', ''), '');
        assert.equal(clamp('clampDay', 'abc'), '');
    });
});

describe('음력 월·일 범위 검사', () => {
    it('일이 31이면 변환하지 않고 안내 문구가 담긴 오류를 낸다', () => {
        const page = loadPage();
        assert.throws(
            () => page.convert({ month: 1, day: 31, isLeap: false, count: 1, startYear: 2026 }),
            /음력 일은 1~30 사이의 정수로 입력하세요/,
        );
    });

    it('일이 소수이면 안내 문구가 담긴 오류를 낸다', () => {
        const page = loadPage();
        for (const day of [1.5, '1.5']) {
            assert.throws(
                () => page.convert({ month: 1, day, isLeap: false, count: 1, startYear: 2026 }),
                /음력 일은 1~30 사이의 정수로 입력하세요/,
                `day=${day}`,
            );
        }
    });

    it('일 30은 범위 검사를 통과하고, 30일이 없는 해만 실패 목록에 들어간다', () => {
        // Given 음력 1월 30일: 2026년 1월은 큰달, 2027년 1월은 작은달
        const result = loadPage().convert({ month: 1, day: 30, isLeap: false, count: 2, startYear: 2026 });
        assert.deepEqual(result, { dates: ['2026-03-18'], failedYears: [2027] });
    });

    it('월이 1~12 밖이거나 비어 있으면 안내 문구가 담긴 오류를 낸다', () => {
        const page = loadPage();
        for (const month of [0, 13, 'abc', '', null]) {
            assert.throws(
                () => page.convert({ month, day: 1, isLeap: false, count: 1, startYear: 2026 }),
                /음력 월은 1~12 사이의 정수로 입력하세요/,
                `month=${month}`,
            );
        }
    });
});

describe('index.html 음력 일 입력칸', () => {
    it('최댓값이 30이다', () => {
        const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
        assert.match(html, /<input[^>]*id="lunarDay"[^>]*max="30"/);
    });
});

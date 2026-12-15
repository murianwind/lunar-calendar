// 날짜 계산의 동작 명세 (BDD)
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { LunarDates } = require('../js/dates.js');

describe('다음 날 구하기', () => {
    const cases = [
        ['평범한 날', '2026-03-12', '2026-03-13'],
        ['달의 마지막 날', '2026-01-31', '2026-02-01'],
        ['평년 2월 마지막 날', '2027-02-28', '2027-03-01'],
        ['윤년 2월 28일', '2028-02-28', '2028-02-29'],
        ['윤년 2월 29일', '2028-02-29', '2028-03-01'],
        ['한 해의 마지막 날', '2026-12-31', '2027-01-01'],
        ['0으로 채우지 않은 입력', '2026-1-5', '2026-01-06'],
    ];
    for (const [label, date, expected] of cases) {
        it(`${label}(${date})의 다음 날은 ${expected}이다`, () => {
            assert.equal(LunarDates.nextDay(date), expected);
        });
    }
});

describe('dates.js 공개 범위', () => {
    it('브라우저 전역에는 LunarDates 하나만 생긴다', () => {
        const vm = require('node:vm');
        const fs = require('node:fs');
        const path = require('node:path');
        const context = vm.createContext({});
        vm.runInContext(fs.readFileSync(path.join(__dirname, '../js/dates.js'), 'utf8'), context);
        assert.equal(vm.runInContext('typeof LunarDates.nextDay', context), 'function');
        assert.equal(vm.runInContext('typeof nextDay', context), 'undefined');
    });
});

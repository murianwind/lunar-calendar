// 화면에서 구글 캘린더에 등록할 때의 동작 명세 (BDD, jsdom)
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { openPage } = require('./helpers/page.js');

// 페이지 쪽 realm에서 만든 값을 deepEqual 전에 평범한 값으로 바꾼다
const plain = (value) => JSON.parse(JSON.stringify(value));

// auth.js 대신 등록 호출을 기록하는 가짜를 넣는다
// registerFailures: 차례로 등록이 던질 오류(없으면 성공). 오류에 registeredCount를 담아 중간 실패를 흉내 낸다.
function openRegisterPage({ registerFailures = [] } = {}) {
    const calls = { register: [] };
    const page = openPage({
        globals: {
            addEventsToCalendar: async (title, description, dates) => {
                calls.register.push(dates);
                const failure = registerFailures.shift();
                if (failure) throw failure;
            },
            describeError: (err, fallback) => fallback,
        },
    });
    const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
    return {
        ...page,
        calls,
        async register() {
            page.doc.getElementById('syncBtn').click();
            await settle();
        },
    };
}

const partialFailure = (registeredCount) => Object.assign(new Error('500'), { status: 500, registeredCount });

describe('등록이 중간에 실패했을 때', () => {
    it('이미 등록한 날짜는 빼고, 다시 누르면 남은 날짜만 등록한다', async () => {
        // Given 세 해를 미리 본 뒤, 첫 등록 시도는 1건을 등록하고 실패하는 상태
        const page = openRegisterPage({ registerFailures: [partialFailure(1)] });
        page.fill({ eventTitle: '제사', lunarYear: '2026', lunarMonth: '1', lunarDay: '24', repeatYears: '3' });
        const previewed = page.preview().slice(1);
        // When 등록을 누르면
        await page.register();
        // Then 이미 등록한 건수와 다시 누르면 남은 날짜만 등록한다는 안내를 보이고, 화면에 남은 날짜만 둔다
        assert.match(page.alerts[0], /1건은 이미 등록됨/);
        assert.match(page.alerts[0], /남은 2건/);
        assert.deepEqual(page.cachedDates(), previewed.slice(1));
        assert.deepEqual(page.listTexts('previewList').slice(1), previewed.slice(1));
        // When 다시 등록을 누르면
        await page.register();
        // Then 남은 날짜만 등록하도록 요청한다
        assert.deepEqual(plain(page.calls.register), [previewed, previewed.slice(1)]);
    });

    it('하나도 등록하지 못했으면 날짜를 그대로 둔다', async () => {
        const page = openRegisterPage({ registerFailures: [partialFailure(0)] });
        page.fill({ eventTitle: '제사', lunarYear: '2026', lunarMonth: '1', lunarDay: '24', repeatYears: '2' });
        const previewed = page.preview().slice(1);
        await page.register();
        assert.deepEqual(page.cachedDates(), previewed);
        assert.doesNotMatch(page.alerts[0], /남은/);
    });
});

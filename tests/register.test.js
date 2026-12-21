// 화면에서 구글 캘린더에 등록할 때의 동작 명세 (BDD, jsdom)
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { openPage } = require('./helpers/page.js');

// 페이지 쪽 realm에서 만든 값을 deepEqual 전에 평범한 값으로 바꾼다
const plain = (value) => JSON.parse(JSON.stringify(value));

// auth.js 대신 등록 호출을 기록하는 가짜를 넣는다
// registerFailures: 차례로 등록이 던질 오류(없으면 성공). 오류에 registeredCount를 담아 중간 실패를 흉내 낸다.
// registerGate: 주면 첫 등록이 이 Promise가 끝날 때까지 기다린다(등록 중에 화면을 조작하는 경우)
function openRegisterPage({ registerFailures = [], registerGate = null } = {}) {
    const calls = { register: [], ics: [] };
    let gate = registerGate;
    const page = openPage({
        globals: {
            addEventsToCalendar: async (title, description, dates) => {
                calls.register.push([...dates]);
                if (gate) { const waiting = gate; gate = null; await waiting; }
                const failure = registerFailures.shift();
                if (failure) throw failure;
            },
            describeError: (err, fallback) => fallback,
            // .ics 파일에 넣으려는 날짜만 기록한다
            LunarIcs: {
                buildContent: (title, description, dates) => { calls.ics.push([...dates]); return ''; },
                fileName: () => 'test.ics',
            },
        },
    });
    page.window.URL.createObjectURL = () => 'blob:test';
    page.window.URL.revokeObjectURL = () => {};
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
        assert.deepEqual(page.listTexts('previewList').slice(1), previewed.slice(1));
        // When 다시 등록을 누르면
        await page.register();
        // Then 남은 날짜만 등록하도록 요청한다
        assert.deepEqual(plain(page.calls.register), [previewed, previewed.slice(1)]);
    });

    it('남은 날짜를 다시 눌러 모두 등록하면, 남은 날짜 표시를 거두고 한 번 더 눌러도 다시 등록하지 않는다', async () => {
        // Given 1건 등록 후 실패한 상태
        const page = openRegisterPage({ registerFailures: [partialFailure(1)] });
        page.fill({ eventTitle: '제사', lunarYear: '2026', lunarMonth: '1', lunarDay: '24', repeatYears: '3' });
        const previewed = page.preview().slice(1);
        await page.register();
        // When 다시 눌러 남은 날짜가 모두 등록되고, 한 번 더 누르면
        await page.register();
        await page.register();
        // Then 등록을 마친 날짜로 보이고, 추가 등록 요청은 없다
        assert.deepEqual(page.listTexts('previewList'), ['등록을 마친 날짜:', ...previewed]);
        assert.deepEqual(plain(page.calls.register), [previewed, previewed.slice(1)]);
    });

    it('다시 눌렀을 때도 중간에 실패하면 또 남은 날짜만 두고, 마지막에 모두 마치면 전체 날짜를 보인다', async () => {
        // Given 3건 중 1건 등록 후 실패하고, 다시 눌러 1건 더 등록한 뒤 또 실패한 상태
        const page = openRegisterPage({ registerFailures: [partialFailure(1), partialFailure(1)] });
        page.fill({ eventTitle: '제사', lunarYear: '2026', lunarMonth: '1', lunarDay: '24', repeatYears: '3' });
        const previewed = page.preview().slice(1);
        await page.register();
        await page.register();
        // When 한 번 더 누르면
        await page.register();
        // Then 마지막 1건만 요청하고, 등록을 마친 날짜로 3건이 모두 보인다
        assert.deepEqual(plain(page.calls.register), [previewed, previewed.slice(1), previewed.slice(2)]);
        assert.deepEqual(page.listTexts('previewList'), ['등록을 마친 날짜:', ...previewed]);
    });

    it('등록 중에 다른 날짜를 미리 봤으면, 실패해도 새 날짜는 그대로 둔다', async () => {
        // Given 세 해를 등록하는 중(1건 처리 후 실패 예정)
        let release;
        const page = openRegisterPage({ registerFailures: [partialFailure(1)], registerGate: new Promise((r) => { release = r; }) });
        page.fill({ eventTitle: '제사', lunarYear: '2026', lunarMonth: '1', lunarDay: '24', repeatYears: '3' });
        page.preview();
        page.doc.getElementById('syncBtn').click();
        // When 등록이 끝나기 전에 다른 날짜를 미리 보고, 그 뒤 등록이 실패하면
        page.fill({ lunarMonth: '8', lunarDay: '15', repeatYears: '2' });
        const newDates = page.preview().slice(1);
        release();
        await new Promise((resolve) => setTimeout(resolve, 0));
        // Then 새로 미리 본 날짜와 화면은 잘리지 않는다
        assert.deepEqual(page.cachedDates(), newDates);
        assert.deepEqual(page.listTexts('previewList').slice(1), newDates);
    });

    it('일부만 등록된 뒤에도 .ics 파일에는 미리 본 날짜가 모두 들어간다', async () => {
        const page = openRegisterPage({ registerFailures: [partialFailure(1)] });
        page.fill({ eventTitle: '제사', lunarYear: '2026', lunarMonth: '1', lunarDay: '24', repeatYears: '3' });
        const previewed = page.preview().slice(1);
        await page.register();
        page.doc.getElementById('downloadIcsBtn').click();
        assert.deepEqual(plain(page.calls.ics), [previewed]);
    });

    it('하나도 등록하지 못했으면 날짜를 그대로 둔다', async () => {
        const page = openRegisterPage({ registerFailures: [partialFailure(0)] });
        page.fill({ eventTitle: '제사', lunarYear: '2026', lunarMonth: '1', lunarDay: '24', repeatYears: '2' });
        const previewed = page.preview().slice(1);
        await page.register();
        assert.deepEqual(page.listTexts('previewList').slice(1), previewed);
        assert.doesNotMatch(page.alerts[0], /남은/);
        await page.register();
        assert.deepEqual(plain(page.calls.register), [previewed, previewed]);
    });
});

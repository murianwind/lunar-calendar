// 화면에서 일정을 찾아 한꺼번에 지울 때의 동작 명세 (BDD, jsdom)
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { openPage } = require('./helpers/page.js');

// 페이지 쪽 realm에서 만든 값을 deepEqual 전에 평범한 값으로 바꾼다
const plain = (value) => JSON.parse(JSON.stringify(value));

const EVENTS = [
    { id: 'e1', start: { date: '2026-03-12' }, summary: '제사' },
    { id: 'e2', start: { date: '2027-03-31' }, summary: '제사' },
];

// auth.js 대신 검색·삭제 호출을 기록하는 가짜를 넣는다
// searchFailures: 차례로 검색이 던질 오류(없으면 EVENTS를 돌려줌)
// deleteFailures: 차례로 삭제가 던질 오류(없으면 성공). 오류에 deletedCount를 담아 중간 실패를 흉내 낸다.
// deleteGate: 주면 첫 삭제가 이 Promise가 끝날 때까지 기다린다(삭제 중에 화면을 조작하는 경우)
function openDeletePage({ confirmAnswer = false, searchFailures = [], deleteFailures = [], deleteGate = null } = {}) {
    const calls = { search: [], delete: [] };
    let gate = deleteGate;
    const page = openPage({
        confirmAnswer,
        globals: {
            searchEvents: async (keyword, options) => {
                calls.search.push({ keyword, options });
                const failure = searchFailures.shift();
                if (failure) throw failure;
                return [...EVENTS];
            },
            deleteEvents: async (ids) => {
                calls.delete.push(ids);
                if (gate) { const waiting = gate; gate = null; await waiting; }
                const failure = deleteFailures.shift();
                if (failure) throw failure;
            },
            describeError: (err, fallback) => fallback,
        },
    });
    const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
    return {
        ...page,
        calls,
        async search(keyword) {
            page.fill({ deleteKeyword: keyword });
            page.doc.getElementById('searchBtn').click();
            await settle();
        },
        async bulkDelete() {
            page.doc.getElementById('bulkDeleteBtn').click();
            await settle();
        },
    };
}

describe('일정 찾기', () => {
    it('"이 도구로 만든 일정만"은 처음에 켜져 있고, 끄면 예전 일정도 찾는다는 안내가 있다', () => {
        const page = openDeletePage();
        const box = page.doc.getElementById('onlyAppEvents');
        assert.equal(box.checked, true);
        assert.match(box.closest('label').textContent, /이 도구로 만든 일정만/);
        assert.match(page.doc.querySelector('.delete-section').textContent, /끄면/);
    });

    it('켜 둔 채 찾으면 이 도구로 만든 일정만 찾도록 요청한다', async () => {
        const page = openDeletePage();
        await page.search('제사');
        assert.deepEqual(plain(page.calls.search), [{ keyword: '제사', options: { onlyAppEvents: true, includePast: false } }]);
    });

    it('끄고 찾으면 검색어로만 찾도록 요청한다', async () => {
        const page = openDeletePage();
        page.doc.getElementById('onlyAppEvents').checked = false;
        await page.search('제사');
        assert.deepEqual(plain(page.calls.search[0].options), { onlyAppEvents: false, includePast: false });
    });
});

describe('빈 검색어', () => {
    for (const [label, keyword] of [['비어 있으면', ''], ['공백만 있으면', '   '], ['탭과 전각 공백만 있으면', '\t\u3000']]) {
        it(`${label} 안내하고 검색을 요청하지 않는다`, async () => {
            const page = openDeletePage();
            await page.search(keyword);
            assert.deepEqual(page.alerts, ['검색어를 입력하세요.']);
            assert.deepEqual(plain(page.calls.search), []);
            assert.equal(page.doc.getElementById('bulkDeleteBtn').style.display, 'none');
        });
    }

    it('앞뒤 공백은 떼고 검색한다', async () => {
        const page = openDeletePage();
        await page.search('  제사 ');
        assert.equal(page.calls.search[0].keyword, '제사');
    });
});

describe('지난 일정 포함', () => {
    it('처음에는 꺼져 있고, 끄면 오늘 이후 일정만 찾는다는 안내가 있다', () => {
        const page = openDeletePage();
        const box = page.doc.getElementById('includePast');
        assert.equal(box.checked, false);
        assert.match(box.closest('label').textContent, /지난 일정 포함/);
        assert.match(page.doc.querySelector('.delete-section').textContent, /오늘 이후/);
    });

    it('켜고 찾으면 지난 일정까지 찾도록 요청한다', async () => {
        // Given 지난 일정 포함을 켠 화면
        const page = openDeletePage();
        page.doc.getElementById('includePast').checked = true;
        // When 찾으면
        await page.search('제사');
        // Then 지난 일정까지, 이 도구로 만든 일정만 찾도록 요청한다
        assert.deepEqual(plain(page.calls.search[0].options), { onlyAppEvents: true, includePast: true });
    });
});

describe('검색 결과 모두 삭제', () => {
    it('확인창에 지울 일정 목록을 보여 주고, 취소하면 지우지 않는다', async () => {
        // Given 두 건을 찾은 상태에서 확인창에 취소로 답하면
        const page = openDeletePage({ confirmAnswer: false });
        await page.search('제사');
        // When 삭제를 누르면
        await page.bulkDelete();
        // Then 확인창에 목록이 보이고 아무것도 지우지 않는다
        assert.equal(page.confirms.length, 1);
        assert.match(page.confirms[0], /아래 2건을 삭제할까요\?/);
        assert.match(page.confirms[0], /\[2026-03-12\] 제사\n\[2027-03-31\] 제사/);
        assert.deepEqual(page.calls.delete, []);
    });

    it('검색어로만 찾았으면 확인창에 다른 일정이 섞일 수 있다는 경고가 있다', async () => {
        const page = openDeletePage();
        page.doc.getElementById('onlyAppEvents').checked = false;
        await page.search('제사');
        await page.bulkDelete();
        assert.match(page.confirms[0], /이 도구로 만들지 않은 일정도 들어 있을 수 있습니다/);
    });

    it('찾은 뒤 체크박스만 바꿔도 경고는 실제로 찾은 방식을 따른다', async () => {
        // Given 켜 둔 채 찾고 나서 체크박스를 끈 상태
        const page = openDeletePage();
        await page.search('제사');
        page.doc.getElementById('onlyAppEvents').checked = false;
        // When 삭제를 누르면
        await page.bulkDelete();
        // Then 이 도구로 만든 일정만 찾았으므로 경고가 없다
        assert.doesNotMatch(page.confirms[0], /이 도구로 만들지 않은/);
    });

    it('지난 일정 포함으로 찾았으면 확인창에 지난 일정도 지워진다는 안내가 있다', async () => {
        const page = openDeletePage();
        page.doc.getElementById('includePast').checked = true;
        await page.search('제사');
        await page.bulkDelete();
        assert.match(page.confirms[0], /이미 지난 날짜의 일정도 함께 지워집니다/);
    });

    it('끄고 찾은 뒤 지난 일정 포함만 켜면 안내는 실제로 찾은 조건을 따라 없다', async () => {
        // Given 지난 일정 포함을 끈 채 찾고 나서 체크박스를 켠 상태
        const page = openDeletePage();
        await page.search('제사');
        page.doc.getElementById('includePast').checked = true;
        // When 삭제를 누르면
        await page.bulkDelete();
        // Then 오늘 이후만 찾았으므로 안내가 없다
        assert.doesNotMatch(page.confirms[0], /지난 날짜/);
    });

    it('다시 찾다가 실패하면 화면의 이전 목록과 같은 일정으로 확인창을 띄운다', async () => {
        // Given 첫 검색은 두 건을 찾고, 두 번째 검색은 오류가 나는 상태
        const page = openDeletePage({ searchFailures: [null, new Error('500')] });
        await page.search('제사');
        await page.search('제사');
        // When 삭제를 누르면
        await page.bulkDelete();
        // Then 오류를 알리고, 확인창의 목록은 화면에 남은 목록과 같다
        assert.equal(page.alerts.length, 1);
        assert.deepEqual(page.listTexts('searchResultList').slice(1), ['[2026-03-12] 제사', '[2027-03-31] 제사']);
        assert.match(page.confirms[0], /^아래 2건을 삭제할까요\?.*\n\n\[2026-03-12\] 제사\n\[2027-03-31\] 제사$/);
    });

    it('확인하면 찾은 일정을 지우고 목록을 비운다', async () => {
        const page = openDeletePage({ confirmAnswer: true });
        await page.search('제사');
        await page.bulkDelete();
        assert.deepEqual(plain(page.calls.delete), [['e1', 'e2']]);
        assert.deepEqual(page.listTexts('searchResultList'), []);
        assert.equal(page.doc.getElementById('bulkDeleteBtn').style.display, 'none');
    });
});

describe('삭제가 중간에 실패했을 때', () => {
    const partialFailure = (deletedCount) => Object.assign(new Error('500'), { status: 500, deletedCount });

    it('이미 지운 일정은 목록에서 빼고, 다시 누르면 남은 일정만 지운다', async () => {
        // Given 두 건을 찾았고, 첫 삭제 시도는 1건을 지운 뒤 실패하는 상태
        const page = openDeletePage({ confirmAnswer: true, deleteFailures: [partialFailure(1)] });
        await page.search('제사');
        // When 삭제를 누르면
        await page.bulkDelete();
        // Then 이미 지운 건수를 알리고, 화면에는 남은 1건만 보이며 삭제 버튼은 남아 있다
        assert.match(page.alerts[0], /1건은 이미 삭제됨/);
        assert.deepEqual(page.listTexts('searchResultList'), ['검색된 일정 (1건):', '[2027-03-31] 제사']);
        assert.notEqual(page.doc.getElementById('bulkDeleteBtn').style.display, 'none');
        // When 다시 삭제를 누르면
        await page.bulkDelete();
        // Then 남은 일정만 지우도록 요청하고, 확인창도 남은 1건만 묻는다
        assert.deepEqual(plain(page.calls.delete), [['e1', 'e2'], ['e2']]);
        assert.match(page.confirms[1], /아래 1건을 삭제할까요\?/);
        assert.deepEqual(page.listTexts('searchResultList'), []);
    });

    it('삭제 중에 다시 찾았으면, 실패해도 새 검색 결과는 그대로 둔다', async () => {
        // Given 두 건을 지우는 중(1건 처리 후 실패 예정)
        let release;
        const page = openDeletePage({ confirmAnswer: true, deleteFailures: [partialFailure(1)], deleteGate: new Promise((r) => { release = r; }) });
        await page.search('제사');
        page.doc.getElementById('bulkDeleteBtn').click();
        // When 삭제가 끝나기 전에 다시 찾고, 그 뒤 삭제가 실패하면
        await page.search('제사');
        release();
        await new Promise((resolve) => setTimeout(resolve, 0));
        // Then 새로 찾은 두 건은 목록에서 빠지지 않는다
        assert.deepEqual(page.listTexts('searchResultList'), ['검색된 일정 (2건):', '[2026-03-12] 제사', '[2027-03-31] 제사']);
    });

    it('하나도 못 지웠으면 목록을 그대로 둔다', async () => {
        const page = openDeletePage({ confirmAnswer: true, deleteFailures: [partialFailure(0)] });
        await page.search('제사');
        await page.bulkDelete();
        assert.deepEqual(page.listTexts('searchResultList'), ['검색된 일정 (2건):', '[2026-03-12] 제사', '[2027-03-31] 제사']);
    });
});

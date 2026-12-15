// 구글 인증과 캘린더 API 호출의 동작 명세 (BDD)
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

const AUTH_SOURCE = fs.readFileSync(path.join(__dirname, '../js/auth.js'), 'utf8');
const PENDING = Symbol('pending');

// Promise가 짧은 시간 안에 끝나지 않으면 PENDING을 돌려준다
function settleOrPending(promise, ms = 200) {
    return Promise.race([
        promise.then((value) => ({ value }), (error) => ({ error })),
        new Promise((resolve) => setTimeout(() => resolve(PENDING), ms)),
    ]);
}

// 브라우저처럼 auth.js를 클래식 스크립트로 띄우고, 구글 라이브러리는 가짜로 넣는다
async function loadAuth({ saved = true, token = null } = {}) {
    const store = saved ? { google_api_key: 'key', google_client_id: 'client' } : {};
    const calls = { insert: [], list: [], delete: [], tokenRequests: 0 };
    const fake = { tokenConfig: null, tokenClient: null, listError: null };
    // 실제 GIS처럼 팝업 결과는 initTokenClient에 넘긴 callback·error_callback으로 온다
    fake.tokenClient = {
        requestAccessToken() { calls.tokenRequests += 1; },
    };
    const context = vm.createContext({
        console,
        localStorage: { getItem: (k) => (k in store ? store[k] : null) },
        gapi: {
            load: (name, cb) => cb(),
            client: {
                init: async () => {},
                getToken: () => token,
                calendar: {
                    events: {
                        insert: async (req) => { calls.insert.push(req); },
                        list: async (req) => {
                            calls.list.push(req);
                            if (fake.listError) throw fake.listError;
                            return { result: { items: [{ id: 'e1' }] } };
                        },
                        delete: async (req) => { calls.delete.push(req); },
                    },
                },
            },
        },
        google: {
            accounts: {
                oauth2: {
                    initTokenClient: (config) => { fake.tokenConfig = config; return fake.tokenClient; },
                },
            },
        },
    });
    vm.runInContext(AUTH_SOURCE, context);
    context.gapiLoaded();
    context.gisLoaded();
    await new Promise((resolve) => setImmediate(resolve));
    // 사용자가 구글 팝업에서 한 일을 흉내 낸다
    const user = {
        grants: () => fake.tokenConfig.callback({ access_token: 'tok' }),
        denies: () => fake.tokenConfig.callback({ error: 'access_denied' }),
        closesPopup: () => fake.tokenConfig.error_callback({ type: 'popup_closed' }),
    };
    return { context, calls, fake, user };
}

const API_CALLS = {
    addEventsToCalendar: (ctx) => ctx.addEventsToCalendar('제사', '', ['2026-03-12']),
    searchEvents: (ctx) => ctx.searchEvents('제사'),
    deleteEvents: (ctx) => ctx.deleteEvents(['e1']),
};

describe('인증정보를 저장하지 않았을 때', () => {
    for (const [name, call] of Object.entries(API_CALLS)) {
        it(`${name}는 TypeError 대신 인증정보 저장 안내로 실패한다`, async () => {
            // Given 키를 저장하지 않아 구글 라이브러리가 초기화되지 않은 상태
            const { context, calls } = await loadAuth({ saved: false });
            // When 호출하면
            const result = await settleOrPending(call(context));
            // Then 안내 문구가 담긴 인증 오류로 끝나고, 팝업도 띄우지 않는다
            assert.notEqual(result, PENDING);
            assert.equal(result.error.name, 'AuthError');
            assert.match(result.error.message, /인증정보/);
            assert.equal(calls.tokenRequests, 0);
        });
    }
});

describe('구글 로그인 팝업에서 사용자가 진행하지 않았을 때', () => {
    for (const [name, call] of Object.entries(API_CALLS)) {
        it(`${name}는 팝업을 닫으면 멈추지 않고 실패로 끝난다`, async () => {
            // Given 아직 토큰이 없는 상태
            const { context, user } = await loadAuth();
            const pending = call(context);
            // When 사용자가 팝업을 닫으면
            user.closesPopup();
            // Then 인증 오류로 끝난다
            const result = await settleOrPending(pending);
            assert.notEqual(result, PENDING);
            assert.equal(result.error.name, 'AuthError');
        });

        it(`${name}는 권한을 거부하면 멈추지 않고 실패로 끝난다`, async () => {
            // Given 아직 토큰이 없는 상태
            const { context, user } = await loadAuth();
            const pending = call(context);
            // When 사용자가 권한을 거부하면
            user.denies();
            // Then 인증 오류로 끝난다
            const result = await settleOrPending(pending);
            assert.notEqual(result, PENDING);
            assert.equal(result.error.name, 'AuthError');
        });
    }

    it('취소한 뒤 다시 시도해서 허용하면 정상으로 진행된다', async () => {
        // Given 한 번 팝업을 닫아 실패한 상태
        const { context, calls, user } = await loadAuth();
        const first = context.addEventsToCalendar('제사', '', ['2026-03-12']);
        user.closesPopup();
        await settleOrPending(first);
        // When 다시 등록하고 이번엔 허용하면
        const second = context.addEventsToCalendar('제사', '', ['2026-03-12']);
        user.grants();
        // Then 등록이 끝난다
        const result = await settleOrPending(second);
        assert.deepEqual(result, { value: undefined });
        assert.equal(calls.insert.length, 1);
    });
});

describe('인증에 성공했을 때', () => {
    it('허용하면 날짜마다 일정을 하나씩 등록한다', async () => {
        // Given 토큰이 없는 상태
        const { context, calls, user } = await loadAuth();
        // When 두 날짜를 등록하고 사용자가 허용하면
        const pending = context.addEventsToCalendar('제사', '', ['2026-03-12', '2027-03-31']);
        user.grants();
        // Then 두 번 등록하고 끝난다
        const result = await settleOrPending(pending);
        assert.deepEqual(result, { value: undefined });
        assert.deepEqual(calls.insert.map((r) => r.resource.start.date), ['2026-03-12', '2027-03-31']);
    });

    it('이미 토큰이 있으면 팝업 없이 바로 진행한다', async () => {
        // Given 토큰이 이미 있는 상태
        const { context, calls } = await loadAuth({ token: { access_token: 'tok' } });
        // When 검색하면
        const result = await settleOrPending(context.searchEvents('제사'));
        // Then 팝업 요청 없이 결과를 돌려준다
        assert.deepEqual(result, { value: [{ id: 'e1' }] });
        assert.equal(calls.tokenRequests, 0);
    });
});

describe('캘린더 API가 실패했을 때', () => {
    it('검색은 빈 결과로 숨기지 않고 실패로 알린다', async () => {
        // Given 토큰은 있지만 API가 오류를 내는 상태
        const { context, fake } = await loadAuth({ token: { access_token: 'tok' } });
        fake.listError = new Error('403');
        // When 검색하면
        const result = await settleOrPending(context.searchEvents('제사'));
        // Then "검색 결과 없음"과 구분되도록 실패로 끝난다
        assert.notEqual(result, PENDING);
        assert.equal(result.error.message, '403');
    });
});

describe('화면에 보일 오류 문구', () => {
    it('인증 오류는 그 안내 문구를 보여 준다', async () => {
        // Given 인증정보를 저장하지 않아 생긴 인증 오류
        const { context } = await loadAuth({ saved: false });
        const result = await settleOrPending(context.searchEvents('제사'));
        // When 문구를 고르면 Then 안내 문구가 나온다
        assert.equal(context.describeError(result.error, '기본 문구'), result.error.message);
    });

    it('그 밖의 오류는 기본 문구를 보여 준다', async () => {
        // Given 인증과 관계없는 오류
        const { context } = await loadAuth();
        // When 문구를 고르면 Then 기본 문구가 나온다
        assert.equal(context.describeError(new Error('403'), '기본 문구'), '기본 문구');
        assert.equal(context.describeError(undefined, '기본 문구'), '기본 문구');
    });
});

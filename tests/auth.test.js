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
    // insertFailures: 차례로 insert가 던질 오류(없으면 성공). 401이면 토큰 만료를 흉내 낸다.
    const fake = { tokenConfig: null, tokenClient: null, listError: null, insertFailures: [], listBehaviors: [], deleteFailures: [], token };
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
                getToken: () => fake.token,
                setToken: (value) => { fake.token = value; },
                calendar: {
                    events: {
                        insert: async (req) => {
                            const failure = fake.insertFailures.shift();
                            if (failure) throw failure;
                            calls.insert.push(req);
                        },
                        list: async (req) => {
                            calls.list.push(req);
                            const behavior = fake.listBehaviors.shift();
                            if (behavior) await behavior();
                            if (fake.listError) throw fake.listError;
                            return { result: { items: [{ id: 'e1' }] } };
                        },
                        delete: async (req) => {
                            const failure = fake.deleteFailures.shift();
                            if (failure) throw failure;
                            calls.delete.push(req);
                        },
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
        grants: () => { fake.token = { access_token: 'tok' }; fake.tokenConfig.callback({ access_token: 'tok' }); },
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

describe('로그인 요청이 겹칠 때', () => {
    it('팝업이 열린 동안 들어온 두 번째 호출은 같은 로그인을 기다렸다가 함께 끝난다', async () => {
        // Given 등록이 로그인 팝업을 기다리는 중
        const { context, calls, user } = await loadAuth();
        const register = context.addEventsToCalendar('제사', '', ['2026-03-12']);
        // When 그 사이 검색을 누르고, 사용자가 허용하면
        const search = context.searchEvents('제사');
        user.grants();
        // Then 팝업은 한 번만 열렸고 둘 다 정상으로 끝난다
        assert.equal(calls.tokenRequests, 1);
        assert.deepEqual(await settleOrPending(register), { value: undefined });
        assert.deepEqual(await settleOrPending(search), { value: [{ id: 'e1' }] });
    });

    it('이미 끝난 로그인에 GIS가 콜백을 또 불러도 예외 없이 무시한다', async () => {
        // Given 로그인이 끝난 상태
        const { context, user } = await loadAuth();
        const pending = context.searchEvents('제사');
        user.grants();
        await settleOrPending(pending);
        // When 콜백이 다시 오면 Then 아무 일도 일어나지 않는다
        assert.doesNotThrow(() => user.grants());
        assert.doesNotThrow(() => user.closesPopup());
    });
});

describe('토큰이 만료됐을 때', () => {
    it('API가 401이면 토큰을 비우고 다시 로그인한 뒤 그 요청만 한 번 다시 보낸다', async () => {
        // Given 토큰은 있지만 만료돼 첫 등록이 401로 실패하는 상태
        const { context, calls, fake, user } = await loadAuth({ token: { access_token: 'old' } });
        fake.insertFailures = [{ status: 401 }];
        // When 등록하면
        const pending = context.addEventsToCalendar('제사', '', ['2026-03-12']);
        await new Promise((resolve) => setImmediate(resolve));
        // Then 토큰을 비우고 로그인을 다시 요청한다
        assert.equal(fake.token, null);
        assert.equal(calls.tokenRequests, 1);
        // And 사용자가 허용하면 같은 날짜를 한 번만 등록하고 끝난다
        user.grants();
        assert.deepEqual(await settleOrPending(pending), { value: undefined });
        assert.deepEqual(calls.insert.map((r) => r.resource.start.date), ['2026-03-12']);
    });

    it('다시 로그인한 뒤에도 401이면 더 반복하지 않고 실패로 끝난다', async () => {
        // Given 다시 로그인해도 계속 401인 상태
        const { context, calls, fake, user } = await loadAuth({ token: { access_token: 'old' } });
        fake.insertFailures = [{ status: 401 }, { status: 401 }];
        const pending = context.addEventsToCalendar('제사', '', ['2026-03-12']);
        await new Promise((resolve) => setImmediate(resolve));
        // When 사용자가 허용하면
        user.grants();
        // Then 로그인은 한 번만 다시 요청하고 401 오류로 끝난다
        const result = await settleOrPending(pending);
        assert.equal(result.error.status, 401);
        assert.equal(calls.tokenRequests, 1);
    });
});

describe('등록이 중간에 실패했을 때', () => {
    it('이미 등록한 건수를 오류에 담아 알린다', async () => {
        // Given 두 번째 날짜 등록이 서버 오류로 실패하는 상태
        const { context, fake } = await loadAuth({ token: { access_token: 'tok' } });
        fake.insertFailures = [null, { status: 500 }];
        // When 세 날짜를 등록하면
        const result = await settleOrPending(context.addEventsToCalendar('제사', '', ['2026-03-12', '2027-03-31', '2028-03-19']));
        // Then 1건은 이미 등록됐다고 알린다
        assert.equal(result.error.status, 500);
        assert.equal(result.error.registeredCount, 1);
    });
});

describe('토큰 만료가 겹치거나 재로그인을 취소했을 때', () => {
    it('다른 호출이 이미 새 토큰을 받은 뒤 늦게 온 401은 새 토큰을 지우지 않는다', async () => {
        // Given 만료 토큰으로 검색 A, B를 보냈고, B의 401 응답만 늦게 오는 상태
        const { context, calls, fake, user } = await loadAuth({ token: { access_token: 'old' } });
        let releaseB;
        const gateB = new Promise((resolve) => { releaseB = resolve; });
        fake.listBehaviors = [
            async () => { throw { status: 401 }; },
            async () => { await gateB; throw { status: 401 }; },
        ];
        const searchA = context.searchEvents('제사');
        const searchB = context.searchEvents('제사');
        await new Promise((resolve) => setImmediate(resolve));
        // When A가 다시 로그인을 마친 뒤 B의 401이 도착하면
        user.grants();
        assert.deepEqual(await settleOrPending(searchA), { value: [{ id: 'e1' }] });
        releaseB();
        // Then B는 새 토큰으로 다시 보내 끝나고, 팝업은 한 번만 열렸다
        assert.deepEqual(await settleOrPending(searchB), { value: [{ id: 'e1' }] });
        assert.equal(calls.tokenRequests, 1);
        assert.deepEqual(fake.token, { access_token: 'tok' });
    });

    it('401 뒤 다시 뜬 로그인 팝업을 닫으면 인증 오류로 끝나고 등록 건수는 남는다', async () => {
        // Given 첫 날짜는 등록됐고 두 번째 날짜에서 토큰이 만료된 상태
        const { context, fake, user } = await loadAuth({ token: { access_token: 'old' } });
        fake.insertFailures = [null, { status: 401 }];
        const pending = context.addEventsToCalendar('제사', '', ['2026-03-12', '2027-03-31']);
        await new Promise((resolve) => setImmediate(resolve));
        // When 다시 뜬 팝업을 닫으면
        user.closesPopup();
        // Then 인증 오류로 끝나고 1건은 이미 등록됐다고 알린다
        const result = await settleOrPending(pending);
        assert.equal(result.error.name, 'AuthError');
        assert.equal(result.error.registeredCount, 1);
    });
});

describe('삭제가 중간에 실패했을 때', () => {
    it('이미 삭제한 건수를 오류에 담아 알린다', async () => {
        // Given 두 번째 일정 삭제가 서버 오류로 실패하는 상태
        const { context, fake } = await loadAuth({ token: { access_token: 'tok' } });
        fake.deleteFailures = [null, { status: 500 }];
        // When 세 일정을 지우면
        const result = await settleOrPending(context.deleteEvents(['e1', 'e2', 'e3']));
        // Then 1건은 이미 삭제됐다고 알린다
        assert.equal(result.error.status, 500);
        assert.equal(result.error.deletedCount, 1);
    });
});

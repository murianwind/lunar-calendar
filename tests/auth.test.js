// 구글 인증과 캘린더 API 호출의 동작 명세 (BDD)
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

const AUTH_SOURCE = fs.readFileSync(path.join(__dirname, '../js/auth.js'), 'utf8');
// 브라우저에서처럼 dates.js를 auth.js보다 먼저 띄운다
const DATES_SOURCE = fs.readFileSync(path.join(__dirname, '../js/dates.js'), 'utf8');
const CREDENTIALS_SOURCE = fs.readFileSync(path.join(__dirname, '../js/credentials.js'), 'utf8');
const PENDING = Symbol('pending');
// auth.js가 만든 배열·객체는 다른 realm이라 deepEqual 전에 평범한 값으로 바꾼다
const plain = (value) => JSON.parse(JSON.stringify(value));

// Promise가 짧은 시간 안에 끝나지 않으면 PENDING을 돌려준다
function settleOrPending(promise, ms = 200) {
    return Promise.race([
        promise.then((value) => ({ value }), (error) => ({ error })),
        new Promise((resolve) => setTimeout(() => resolve(PENDING), ms)),
    ]);
}

// 브라우저처럼 auth.js를 클래식 스크립트로 띄우고, 구글 라이브러리는 가짜로 넣는다
// librariesLoaded가 false면 구글 스크립트가 아직 내려받아지지 않은 상태를 흉내 낸다
// googleLoaded만 false면 gapi는 있고 GIS(google)는 아직 없는 상태다
// savedIn: 인증정보를 둔 곳. 'local'은 이 브라우저에 기억, 'session'은 이 탭에만 둔 경우다.
async function loadAuth({ savedIn = 'local', saved = true, token = null, librariesLoaded = true, googleLoaded = librariesLoaded } = {}) {
    const store = saved ? { google_api_key: 'key', google_client_id: 'client' } : {};
    const emptyStore = {};
    const storageOf = (data) => ({ getItem: (k) => (k in data ? data[k] : null) });
    const calls = { insert: [], list: [], delete: [], tokenRequests: 0, init: [], setApiKey: [], initTokenClient: [] };
    // insertFailures: 차례로 insert가 던질 오류(없으면 성공). 401이면 토큰 만료를 흉내 낸다.
    // initError: gapi.client.init이 던질 오류(잘못된 API 키 등)
    // listPages: 검색 결과 페이지들 [{ items, nextPageToken }]. 오류를 넣으면 그 페이지에서 실패한다.
    const fake = { listPages: null, tokenConfig: null, tokenClient: null, listError: null, insertFailures: [], listBehaviors: [], deleteFailures: [], token, initError: null, initGate: null };
    // 실제 GIS처럼 팝업 결과는 initTokenClient에 넘긴 callback·error_callback으로 온다
    fake.tokenClient = {
        requestAccessToken() { calls.tokenRequests += 1; },
    };
    // discovery 문서를 읽은 뒤에야 gapi.client.calendar가 생긴다
    const calendarApi = {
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
                // listPages가 있으면 pageToken에 맞는 페이지를 돌려준다(첫 페이지는 토큰 없음)
                if (fake.listPages) {
                    const index = req.pageToken ? Number(req.pageToken.replace('page', '')) : 0;
                    const page = fake.listPages[index];
                    if (page instanceof Error) throw page;
                    return { result: page };
                }
                return { result: { items: [{ id: 'e1' }] } };
            },
            delete: async (req) => {
                const failure = fake.deleteFailures.shift();
                if (failure) throw failure;
                calls.delete.push(req);
            },
        },
    };
    const gapiClient = {
        init: async (config) => {
            calls.init.push(config);
            if (fake.initGate) await fake.initGate;
            if (fake.initError) throw fake.initError;
            gapiClient.calendar = calendarApi;
        },
        setApiKey: (key) => { calls.setApiKey.push(key); },
        getToken: () => fake.token,
        setToken: (value) => { fake.token = value; },
    };
    const globals = {
        console,
        localStorage: storageOf(savedIn === 'local' ? store : emptyStore),
        sessionStorage: storageOf(savedIn === 'session' ? store : emptyStore),
    };
    if (librariesLoaded) {
        globals.gapi = { load: (name, cb) => cb(), client: gapiClient };
    }
    if (googleLoaded) {
        globals.google = {
            accounts: {
                oauth2: {
                    initTokenClient: (config) => {
                        calls.initTokenClient.push(config);
                        fake.tokenConfig = config;
                        return fake.tokenClient;
                    },
                },
            },
        };
    }
    const context = vm.createContext(globals);
    vm.runInContext(DATES_SOURCE, context);
    vm.runInContext(CREDENTIALS_SOURCE, context);
    vm.runInContext(AUTH_SOURCE, context);
    if (librariesLoaded) context.gapiLoaded();
    if (googleLoaded) context.gisLoaded();
    await new Promise((resolve) => setImmediate(resolve));
    // 사용자가 구글 팝업에서 한 일을 흉내 낸다
    const user = {
        grants: () => { fake.token = { access_token: 'tok' }; fake.tokenConfig.callback({ access_token: 'tok' }); },
        denies: () => fake.tokenConfig.callback({ error: 'access_denied' }),
        closesPopup: () => fake.tokenConfig.error_callback({ type: 'popup_closed' }),
        saves: (clientId, apiKey) => { store.google_client_id = clientId; store.google_api_key = apiKey; },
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
        assert.deepEqual(plain(result), { value: [{ id: 'e1' }] });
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
        assert.deepEqual(plain(await settleOrPending(search)), { value: [{ id: 'e1' }] });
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
        assert.deepEqual(plain(await settleOrPending(searchA)), { value: [{ id: 'e1' }] });
        releaseB();
        // Then B는 새 토큰으로 다시 보내 끝나고, 팝업은 한 번만 열렸다
        assert.deepEqual(plain(await settleOrPending(searchB)), { value: [{ id: 'e1' }] });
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

    it('이미 지워진 일정이라 410이 와도 성공으로 보고 나머지를 지운다', async () => {
        // Given 첫 일정은 이전 시도에서 이미 지워져 410을 돌려주는 상태
        const { context, calls, fake } = await loadAuth({ token: { access_token: 'tok' } });
        fake.deleteFailures = [{ status: 410 }];
        // When 두 일정을 다시 지우면
        const result = await settleOrPending(context.deleteEvents(['e1', 'e2']));
        // Then 실패 없이 끝나고 나머지 일정도 지운다
        assert.equal(result.error, undefined);
        assert.deepEqual(plain(calls.delete.map((req) => req.eventId)), ['e2']);
    });

    for (const status of [404, 403]) {
        it(`${status}은 그대로 실패로 알린다(다른 계정으로 로그인해 일정을 못 찾는 경우 등)`, async () => {
            const { context, fake } = await loadAuth({ token: { access_token: 'tok' } });
            fake.deleteFailures = [{ status }];
            const result = await settleOrPending(context.deleteEvents(['e1', 'e2']));
            assert.equal(result.error.status, status);
            assert.equal(result.error.deletedCount, 0);
        });
    }
});

describe('인증정보를 저장한 뒤 다시 초기화할 때', () => {
    it('처음 저장하면 새로고침 없이 바로 등록할 수 있다', async () => {
        // Given 키 없이 페이지를 연 상태
        const { context, calls, user } = await loadAuth({ saved: false });
        // When 키를 저장하고 다시 초기화하면
        user.saves('client', 'key');
        const ready = await context.reinitializeGoogleAuth();
        // Then 준비됐다고 알리고, 등록이 로그인 팝업을 거쳐 끝난다
        assert.equal(ready, true);
        const pending = context.addEventsToCalendar('제사', '', ['2026-03-12']);
        user.grants();
        assert.deepEqual(await settleOrPending(pending), { value: undefined });
        assert.equal(calls.insert.length, 1);
    });

    it('Client ID를 바꾸면 새 ID로 로그인 준비를 다시 하고 이전 토큰은 버린다', async () => {
        // Given 이전 Client ID로 토큰까지 받은 상태
        const { context, calls, fake, user } = await loadAuth({ token: { access_token: 'old' } });
        // When 다른 Client ID를 저장하고 다시 초기화하면
        user.saves('client-2', 'key');
        await context.reinitializeGoogleAuth();
        // Then 새 ID로 토큰 클라이언트를 만들고, 다음 호출은 새로 로그인한다
        assert.equal(calls.initTokenClient.at(-1).client_id, 'client-2');
        assert.equal(fake.token, null);
        context.searchEvents('제사');
        assert.equal(calls.tokenRequests, 1);
    });

    it('API 키를 바꾸면 discovery는 다시 읽지 않고 키만 바꾼다', async () => {
        // Given 이미 초기화가 끝난 상태
        const { context, calls, user } = await loadAuth();
        // When 다른 API 키를 저장하고 다시 초기화하면
        user.saves('client', 'key-2');
        const ready = await context.reinitializeGoogleAuth();
        // Then init은 처음 한 번뿐이고 새 키로 바뀐다
        assert.equal(ready, true);
        assert.equal(calls.init.length, 1);
        assert.deepEqual(calls.setApiKey, ['key-2']);
    });

    it('잘못된 키로 초기화에 실패하면 false를 돌려주고 호출은 안내로 실패한다', async () => {
        // Given 키 없이 연 페이지에서 초기화가 실패하는 키를 저장한 상태
        const { context, fake, user } = await loadAuth({ saved: false });
        fake.initError = new Error('API key not valid');
        user.saves('client', 'bad');
        // When 다시 초기화하면
        const ready = await context.reinitializeGoogleAuth();
        // Then 준비되지 않았다고 알리고, 등록은 인증정보 안내로 끝난다
        assert.equal(ready, false);
        const result = await settleOrPending(context.addEventsToCalendar('제사', '', ['2026-03-12']));
        assert.equal(result.error.name, 'AuthError');
    });

    it('구글 스크립트가 아직 안 내려받아졌으면 예외 없이 false를 돌려준다', async () => {
        // Given 구글 스크립트가 아직 없는 상태
        const { context, user } = await loadAuth({ saved: false, librariesLoaded: false });
        user.saves('client', 'key');
        // When 다시 초기화하면 Then false로 끝난다
        assert.equal(await context.reinitializeGoogleAuth(), false);
    });

    it('로그인 팝업을 기다리던 요청은 다시 초기화하면 취소로 끝난다', async () => {
        // Given 등록이 로그인 팝업을 기다리는 중
        const { context, user } = await loadAuth();
        const pending = context.addEventsToCalendar('제사', '', ['2026-03-12']);
        // When 인증정보를 다시 저장해 초기화하면
        user.saves('client-2', 'key');
        await context.reinitializeGoogleAuth();
        // Then 기다리던 요청은 인증 오류로 끝난다
        const result = await settleOrPending(pending);
        assert.notEqual(result, PENDING);
        assert.equal(result.error.name, 'AuthError');
    });
});

describe('페이지를 열 때 초기화가 실패하면', () => {
    it('gapi 로드 콜백이 예외를 던지지 않고 준비 안 됨으로 둔다', async () => {
        // Given 저장된 API 키가 잘못돼 init이 실패하는 상태
        const { context, fake, user } = await loadAuth({ saved: false });
        fake.initError = new Error('API key not valid');
        user.saves('client', 'bad');
        // When gapi 로드 콜백이 초기화를 시도하면 Then 예외 없이 끝난다
        await assert.doesNotReject(context.initializeGapiClient());
        // And 호출은 인증정보 안내로 실패한다
        context.gisLoaded();
        const result = await settleOrPending(context.searchEvents('제사'));
        assert.equal(result.error.name, 'AuthError');
    });
});

describe('다시 초기화가 겹치거나 일부만 준비됐을 때', () => {
    it('init이 끝나기 전에 두 번 저장해도 init은 한 번이고 마지막 키가 적용된다', async () => {
        // Given 키 없이 연 페이지에서 init 응답이 늦는 상태
        const { context, calls, fake, user } = await loadAuth({ saved: false });
        let releaseInit;
        fake.initGate = new Promise((resolve) => { releaseInit = resolve; });
        // When 연달아 두 번 저장하면
        user.saves('client', 'key-1');
        const first = context.reinitializeGoogleAuth();
        user.saves('client', 'key-2');
        const second = context.reinitializeGoogleAuth();
        releaseInit();
        // Then 둘 다 준비됐다고 끝나고, init은 한 번, 마지막 키로 바뀐다
        assert.deepEqual([await first, await second], [true, true]);
        assert.equal(calls.init.length, 1);
        assert.deepEqual(calls.setApiKey, ['key-2']);
    });

    it('이전 Client ID 팝업의 늦은 결과는 새 로그인 요청을 끝내지 않는다', async () => {
        // Given 이전 클라이언트의 콜백을 잡아 둔 채 다시 초기화하고 새 요청을 시작한 상태
        const { context, fake, user } = await loadAuth();
        const oldConfig = fake.tokenConfig;
        user.saves('client-2', 'key');
        await context.reinitializeGoogleAuth();
        const pending = context.searchEvents('제사');
        // When 이전 팝업에서 승인이나 닫기 결과가 오면
        oldConfig.callback({ access_token: 'old-client' });
        oldConfig.error_callback({ type: 'popup_closed' });
        // Then 새 요청은 그대로 기다린다
        assert.equal(await settleOrPending(pending), PENDING);
        // And 새 팝업에서 허용하면 끝난다
        user.grants();
        assert.deepEqual(plain(await settleOrPending(pending)), { value: [{ id: 'e1' }] });
    });

    it('gapi만 있고 GIS가 아직 없으면 새 키는 적용하고 준비 안 됨으로 둔다', async () => {
        // Given gapi는 초기화됐지만 GIS 스크립트는 아직 없는 상태
        const { context, calls, user } = await loadAuth({ googleLoaded: false });
        // When API 키를 바꿔 다시 초기화하면
        user.saves('client', 'key-2');
        const ready = await context.reinitializeGoogleAuth();
        // Then 새 키는 적용되고, 준비 안 됨이며, 호출은 안내로 실패한다
        assert.equal(ready, false);
        assert.deepEqual(calls.setApiKey, ['key-2']);
        const result = await settleOrPending(context.searchEvents('제사'));
        assert.equal(result.error.name, 'AuthError');
    });

    it('페이지를 열 때 gapiLoaded를 거쳐 init이 실패해도 처리되지 않은 오류가 없다', async () => {
        // Given 처리되지 않은 Promise 거부를 모으는 상태
        const unhandled = [];
        const onUnhandled = (reason) => unhandled.push(reason);
        process.on('unhandledRejection', onUnhandled);
        try {
            const { context, fake, user } = await loadAuth({ saved: false });
            fake.initError = new Error('API key not valid');
            user.saves('client', 'bad');
            // When gapi 로드 콜백으로 초기화가 시작되면
            context.gapiLoaded();
            await new Promise((resolve) => setTimeout(resolve, 20));
            // Then 처리되지 않은 거부가 없다
            assert.deepEqual(unhandled, []);
        } finally {
            process.off('unhandledRejection', onUnhandled);
        }
    });
});

describe('다시 초기화가 끝나기 전에 호출이 들어올 때', () => {
    it('옛 로그인 클라이언트로 팝업을 열지 않고 멈추지 않고 끝난다', async () => {
        // Given 이미 초기화된 상태에서 API 키만 바꿔 저장한 상태
        const { context, calls, user } = await loadAuth();
        user.saves('client', 'key-2');
        // When 다시 초기화가 끝나기 전에 검색하면
        const reinit = context.reinitializeGoogleAuth();
        const search = context.searchEvents('제사');
        // Then 검색은 팝업 없이 준비 안 됨 안내로 끝나고, 다시 초기화는 준비됨으로 끝난다
        const result = await settleOrPending(search);
        assert.notEqual(result, PENDING);
        assert.equal(result.error.name, 'AuthError');
        assert.equal(calls.tokenRequests, 0);
        assert.equal(await reinit, true);
    });
});

describe('종일 일정 등록', () => {
    it('끝 날짜는 시작일의 다음 날로 보낸다 (구글 캘린더의 끝 날짜는 그날을 포함하지 않음)', async () => {
        // Given 토큰이 있는 상태
        const { context, calls } = await loadAuth({ token: { access_token: 'tok' } });
        // When 한 해의 마지막 날을 등록하면
        await context.addEventsToCalendar('제사', '', ['2026-12-31']);
        // Then 시작은 그날, 끝은 다음 날이다
        assert.equal(calls.insert[0].resource.start.date, '2026-12-31');
        assert.equal(calls.insert[0].resource.end.date, '2027-01-01');
    });
});

describe('이 도구로 등록한 일정의 표시', () => {
    it('등록하는 일정마다 이 도구가 만들었다는 표시를 비공개 속성으로 붙인다', async () => {
        // Given 로그인된 상태
        const { context, calls } = await loadAuth({ token: { access_token: 'tok' } });
        // When 일정을 등록하면
        await context.addEventsToCalendar('제사', '', ['2026-03-12']);
        // Then 일괄 삭제에서 고를 수 있도록 표시가 붙는다
        const props = calls.insert[0].resource.extendedProperties;
        assert.equal(props.private.createdBy, 'lunar-calendar');
    });
});

describe('일괄 삭제할 일정 검색', () => {
    const itemsOf = (prefix, count) => Array.from({ length: count }, (_, i) => ({ id: `${prefix}${i}` }));

    it('다음 페이지가 있으면 끝까지 따라가 모든 일정을 모은다', async () => {
        // Given 결과가 세 페이지로 나뉜 검색
        const { context, calls, fake } = await loadAuth({ token: { access_token: 'tok' } });
        fake.listPages = [
            { items: itemsOf('a', 2), nextPageToken: 'page1' },
            { items: itemsOf('b', 2), nextPageToken: 'page2' },
            { items: itemsOf('c', 1) },
        ];
        // When 검색하면
        const found = await context.searchEvents('제사');
        // Then 세 페이지의 일정이 모두 모이고, 페이지마다 다음 토큰으로 요청했다
        assert.deepEqual(plain(found.map((e) => e.id)), ['a0', 'a1', 'b0', 'b1', 'c0']);
        assert.deepEqual(calls.list.map((r) => r.pageToken), [undefined, 'page1', 'page2']);
        assert.ok(calls.list.every((r) => r.maxResults === 2500));
    });

    it('중간 페이지에서 실패하면 일부만 돌려주지 않고 실패로 끝난다', async () => {
        // Given 두 번째 페이지에서 오류가 나는 검색
        const { context, fake } = await loadAuth({ token: { access_token: 'tok' } });
        fake.listPages = [{ items: itemsOf('a', 2), nextPageToken: 'page1' }, new Error('500')];
        // When 검색하면
        const result = await settleOrPending(context.searchEvents('제사'));
        // Then 일부 결과로 지우지 않도록 실패로 알린다
        assert.equal(result.error.message, '500');
    });

    it('따로 정하지 않으면 이 도구로 만든 일정만 찾는다', async () => {
        const { context, calls } = await loadAuth({ token: { access_token: 'tok' } });
        await context.searchEvents('제사');
        assert.equal(calls.list[0].privateExtendedProperty, 'createdBy=lunar-calendar');
    });

    it('이 도구로 만든 일정만 찾기를 끄면 표시 조건 없이 검색어로만 찾는다', async () => {
        const { context, calls } = await loadAuth({ token: { access_token: 'tok' } });
        await context.searchEvents('제사', { onlyAppEvents: false });
        assert.equal(calls.list[0].privateExtendedProperty, undefined);
        assert.equal(calls.list[0].q, '제사');
    });

    it('따로 정하지 않으면 오늘 이후의 일정만 찾는다', async () => {
        const { context, calls } = await loadAuth({ token: { access_token: 'tok' } });
        const before = Date.now();
        await context.searchEvents('제사');
        const timeMin = Date.parse(calls.list[0].timeMin);
        assert.ok(timeMin >= before - 1000 && timeMin <= Date.now(), calls.list[0].timeMin);
    });

    it('지난 일정 포함을 켜면 날짜 하한 없이 지난 날짜로 등록한 일정도 찾는다', async () => {
        // Given 다음 페이지가 있는 검색
        const { context, calls, fake } = await loadAuth({ token: { access_token: 'tok' } });
        fake.listPages = [{ items: [{ id: 'a' }], nextPageToken: 'page1' }, { items: [{ id: 'b' }] }];
        // When 지난 일정 포함으로 찾으면
        await context.searchEvents('제사', { includePast: true });
        // Then 어느 페이지 요청에도 timeMin이 없고, 이 도구로 만든 일정만 찾는 조건은 그대로다
        assert.ok(calls.list.every((r) => !('timeMin' in r)));
        assert.equal(calls.list[0].privateExtendedProperty, 'createdBy=lunar-calendar');
    });
});

describe('이 탭에만 저장한 인증정보', () => {
    it('기억하지 않고 저장한 Client ID와 API 키로도 로그인 준비를 마치고 등록한다', async () => {
        // Given 인증정보가 sessionStorage에만 있는 상태
        const { context, calls, user } = await loadAuth({ savedIn: 'session' });
        // When 등록하고 팝업에서 허용하면
        const pending = context.addEventsToCalendar('제사', '', ['2026-03-12']);
        await new Promise((resolve) => setImmediate(resolve));
        user.grants();
        await pending;
        // Then 그 값으로 준비하고 등록한다
        assert.equal(calls.init[0].apiKey, 'key');
        assert.equal(calls.initTokenClient[0].client_id, 'client');
        assert.equal(calls.insert.length, 1);
    });
});

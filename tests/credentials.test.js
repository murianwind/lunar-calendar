// 구글 인증정보를 어디에 두는지의 동작 명세 (BDD)
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { LunarCredentials } = require('../js/credentials.js');

// 브라우저 Storage처럼 동작하는 가짜. entries로 현재 들어 있는 값을 본다.
// failOnSet이면 setItem이 저장소가 가득 찼을 때처럼 예외를 던진다. 숫자면 그 번째(1부터) 호출만 던진다.
function fakeStorage(initial = {}, { failOnSet = false } = {}) {
    const data = new Map(Object.entries(initial));
    let setCount = 0;
    return {
        getItem: (key) => (data.has(key) ? data.get(key) : null),
        setItem: (key, value) => {
            setCount += 1;
            if (failOnSet === true || failOnSet === setCount) throw new Error(`QuotaExceededError #${setCount}`);
            data.set(key, String(value));
        },
        removeItem: (key) => { data.delete(key); },
        entries: () => Object.fromEntries(data),
    };
}
const SAVED = { google_client_id: 'client', google_api_key: 'key' };

describe('인증정보 저장', () => {
    it('이 브라우저에 기억하면 localStorage에 두고, 탭에 남은 값은 지운다', () => {
        const stores = { local: fakeStorage(), session: fakeStorage(SAVED) };
        LunarCredentials.save({ clientId: 'new-client', apiKey: 'new-key' }, true, stores);
        assert.deepEqual(stores.local.entries(), { google_client_id: 'new-client', google_api_key: 'new-key' });
        assert.deepEqual(stores.session.entries(), {});
    });

    it('기억하지 않으면 이 탭(sessionStorage)에만 두고, 전에 기억해 둔 값은 지운다', () => {
        // Given 예전처럼 localStorage에 남아 있는 인증정보
        const stores = { local: fakeStorage(SAVED), session: fakeStorage() };
        // When 기억하지 않고 저장하면
        LunarCredentials.save({ clientId: 'new-client', apiKey: 'new-key' }, false, stores);
        // Then 탭을 닫으면 사라지는 곳에만 남는다
        assert.deepEqual(stores.local.entries(), {});
        assert.deepEqual(stores.session.entries(), { google_client_id: 'new-client', google_api_key: 'new-key' });
    });
});

describe('인증정보 저장이 실패할 때', () => {
    it('고른 곳에 쓰다가 실패하면 다른 곳에 있던 값을 지우지 않고 실패를 알린다', () => {
        // Given 이 탭에 값이 있고, 이 브라우저 저장소는 쓰기가 막힌 상태
        const stores = { local: fakeStorage({}, { failOnSet: true }), session: fakeStorage(SAVED) };
        // When 기억하도록 저장하면
        assert.throws(() => LunarCredentials.save({ clientId: 'new-client', apiKey: 'new-key' }, true, stores), /QuotaExceededError/);
        // Then 이 탭의 기존 값은 그대로다
        assert.deepEqual(stores.session.entries(), SAVED);
    });
});

describe('두 값을 쓰는 도중 실패할 때', () => {
    it('첫 값만 쓰고 두 번째에서 실패하면 고른 곳을 쓰기 전 값으로 되돌린다', () => {
        // Given 이 탭에 옛 값이 있고, 두 번째 쓰기에서 막히는 상태
        const stores = { local: fakeStorage(), session: fakeStorage(SAVED, { failOnSet: 2 }) };
        // When 기억하지 않고 새 값을 저장하면
        assert.throws(() => LunarCredentials.save({ clientId: 'new-client', apiKey: 'new-key' }, false, stores), /QuotaExceededError/);
        // Then 새 Client ID와 옛 API 키가 섞이지 않고 옛 값이 그대로다
        assert.deepEqual(stores.session.entries(), SAVED);
    });

    it('되돌리기마저 실패해도 처음 쓰기 오류를 알리고 다른 곳의 값은 지우지 않는다', () => {
        // Given 이 브라우저 저장소가 모든 쓰기를 막는 상태
        const stores = { local: fakeStorage(SAVED, { failOnSet: true }), session: fakeStorage(SAVED) };
        // When 기억하도록 저장하면
        // Then 첫 번째 쓰기의 오류가 전해지고, 이 탭의 값은 남는다
        assert.throws(() => LunarCredentials.save({ clientId: 'new-client', apiKey: 'new-key' }, true, stores), /QuotaExceededError #1$/);
        assert.deepEqual(stores.session.entries(), SAVED);
    });

    it('쓰기 전에 비어 있던 곳이면 실패 뒤에도 비어 있다', () => {
        const stores = { local: fakeStorage({}, { failOnSet: 2 }), session: fakeStorage(SAVED) };
        assert.throws(() => LunarCredentials.save({ clientId: 'new-client', apiKey: 'new-key' }, true, stores), /QuotaExceededError/);
        assert.deepEqual(stores.local.entries(), {});
        assert.deepEqual(stores.session.entries(), SAVED);
    });
});

describe('인증정보 읽기', () => {
    it('이 브라우저에 기억해 둔 값이면 기억함으로 읽는다', () => {
        const stores = { local: fakeStorage(SAVED), session: fakeStorage() };
        assert.deepEqual({ ...LunarCredentials.load(stores) }, { clientId: 'client', apiKey: 'key', remembered: true });
    });

    it('이 탭에만 둔 값이면 기억 안 함으로 읽는다', () => {
        const stores = { local: fakeStorage(), session: fakeStorage(SAVED) };
        assert.deepEqual({ ...LunarCredentials.load(stores) }, { clientId: 'client', apiKey: 'key', remembered: false });
    });

    it('아무 데도 없으면 빈 값과 기억 안 함으로 읽는다', () => {
        const stores = { local: fakeStorage(), session: fakeStorage() };
        assert.deepEqual({ ...LunarCredentials.load(stores) }, { clientId: null, apiKey: null, remembered: false });
    });
});

describe('한쪽에 값이 일부만 남아 있을 때', () => {
    it('이 브라우저에 하나만 있고 이 탭에 둘 다 있으면 이 탭의 값을 읽는다', () => {
        const stores = { local: fakeStorage({ google_client_id: 'stray' }), session: fakeStorage(SAVED) };
        assert.deepEqual({ ...LunarCredentials.load(stores) }, { clientId: 'client', apiKey: 'key', remembered: false });
    });

    it('어느 쪽도 둘 다 갖추지 못했으면 이 브라우저에 남은 값이라도 읽는다', () => {
        const stores = { local: fakeStorage({ google_client_id: 'stray' }), session: fakeStorage() };
        assert.deepEqual({ ...LunarCredentials.load(stores) }, { clientId: 'stray', apiKey: null, remembered: true });
    });
});

describe('인증정보 삭제', () => {
    it('이 브라우저와 이 탭 양쪽에서 모두 지운다', () => {
        const stores = { local: fakeStorage(SAVED), session: fakeStorage(SAVED) };
        LunarCredentials.clear(stores);
        assert.deepEqual(stores.local.entries(), {});
        assert.deepEqual(stores.session.entries(), {});
    });
});

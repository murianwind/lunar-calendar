// 구글 인증정보를 어디에 두는지의 동작 명세 (BDD)
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { LunarCredentials } = require('../js/credentials.js');

// 브라우저 Storage처럼 동작하는 가짜. entries로 현재 들어 있는 값을 본다.
function fakeStorage(initial = {}) {
    const data = new Map(Object.entries(initial));
    return {
        getItem: (key) => (data.has(key) ? data.get(key) : null),
        setItem: (key, value) => { data.set(key, String(value)); },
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

describe('인증정보 삭제', () => {
    it('이 브라우저와 이 탭 양쪽에서 모두 지운다', () => {
        const stores = { local: fakeStorage(SAVED), session: fakeStorage(SAVED) };
        LunarCredentials.clear(stores);
        assert.deepEqual(stores.local.entries(), {});
        assert.deepEqual(stores.session.entries(), {});
    });
});

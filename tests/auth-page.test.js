// 화면에서 인증정보를 저장하고 다시 불러올 때의 동작 명세 (BDD, jsdom)
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { openPage } = require('./helpers/page.js');

const KEYS = ['google_client_id', 'google_api_key'];
const storedIn = (storage) => KEYS.map((key) => storage.getItem(key));

// auth.js 대신 재초기화를 성공으로 돌려주는 가짜를 넣는다
function openAuthPage(options = {}) {
    return openPage({ ...options, globals: { reinitializeGoogleAuth: async () => true, ...options.globals } });
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('인증정보 입력', () => {
    it('"이 브라우저에 기억"은 처음에 꺼져 있고, 끄면 탭을 닫을 때 지워진다는 안내가 있다', async () => {
        const page = openAuthPage();
        await page.loaded;
        const box = page.doc.getElementById('rememberAuth');
        assert.equal(box.checked, false);
        assert.match(box.closest('label').textContent, /이 브라우저에 기억/);
        assert.match(page.doc.body.textContent, /탭을 닫으면 지워집니다/);
    });

    it('기억하지 않고 저장하면 이 탭에만 두고 이 브라우저에는 남기지 않는다', async () => {
        const page = openAuthPage();
        await page.loaded;
        page.fill({ clientId: 'client', apiKey: 'key' });
        page.doc.getElementById('saveAuthBtn').click();
        await settle();
        assert.deepEqual(storedIn(page.window.sessionStorage), ['client', 'key']);
        assert.deepEqual(storedIn(page.window.localStorage), [null, null]);
        assert.match(page.alerts[0], /탭을 닫으면 지워집니다/);
    });

    it('기억하고 저장하면 이 브라우저에 남긴다', async () => {
        const page = openAuthPage();
        await page.loaded;
        page.fill({ clientId: 'client', apiKey: 'key' });
        page.doc.getElementById('rememberAuth').checked = true;
        page.doc.getElementById('saveAuthBtn').click();
        await settle();
        assert.deepEqual(storedIn(page.window.localStorage), ['client', 'key']);
        assert.deepEqual(storedIn(page.window.sessionStorage), [null, null]);
    });

    it('예전에 이 브라우저에 저장해 둔 값이 있으면 입력칸을 채우고 기억을 켠 상태로 연다', async () => {
        const page = openAuthPage({ localStorage: { google_client_id: 'old-client', google_api_key: 'old-key' } });
        await page.loaded;
        assert.equal(page.doc.getElementById('clientId').value, 'old-client');
        assert.equal(page.doc.getElementById('apiKey').value, 'old-key');
        assert.equal(page.doc.getElementById('rememberAuth').checked, true);
    });
});

describe('인증정보 저장 실패와 삭제', () => {
    it('저장소에 쓰지 못하면 안내하고, 전에 기억해 둔 값은 그대로 둔다', async () => {
        // Given 이 브라우저에 기억해 둔 값이 있고, 이 탭 저장소는 쓰기가 막힌 상태
        const page = openAuthPage({ localStorage: { google_client_id: 'old-client', google_api_key: 'old-key' } });
        await page.loaded;
        // Storage는 속성 대입을 값 저장으로 받으므로, 프로토타입에서 이 탭 저장소의 쓰기만 막는다
        const { Storage, sessionStorage } = page.window;
        const originalSetItem = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key, value) {
            if (this === sessionStorage) throw new Error('QuotaExceededError');
            return originalSetItem.call(this, key, value);
        };
        page.fill({ clientId: 'client', apiKey: 'key' });
        page.doc.getElementById('rememberAuth').checked = false;
        // When 기억하지 않고 저장하면
        page.doc.getElementById('saveAuthBtn').click();
        await settle();
        // Then 저장하지 못했다고 알리고 기존 값은 남는다
        assert.match(page.alerts[0], /저장하지 못했습니다/);
        assert.deepEqual(storedIn(page.window.localStorage), ['old-client', 'old-key']);
    });

    it('삭제를 누르면 이 탭과 이 브라우저 양쪽에서 지우고 새로고침한다', async () => {
        // Given 기억하지 않고 저장한 상태
        const page = openAuthPage();
        await page.loaded;
        page.fill({ clientId: 'client', apiKey: 'key' });
        page.doc.getElementById('saveAuthBtn').click();
        await settle();
        // When 삭제를 누르면
        page.doc.getElementById('clearAuthBtn').click();
        // Then 양쪽이 비고 페이지를 다시 연다
        assert.deepEqual(storedIn(page.window.sessionStorage), [null, null]);
        assert.deepEqual(storedIn(page.window.localStorage), [null, null]);
        assert.equal(page.navigations.length, 1);
    });
});

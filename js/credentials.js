/* credentials.js: 구글 Client ID와 API 키를 어디에 둘지 정한다.
   기억하면 이 브라우저(localStorage)에, 기억하지 않으면 이 탭(sessionStorage)에만 두어 탭을 닫으면 지워진다. */
const LunarCredentials = (function () {
    const KEYS = { clientId: 'google_client_id', apiKey: 'google_api_key' };

    // 브라우저에서는 페이지의 두 저장소를 쓴다. 테스트는 가짜 저장소를 넘긴다.
    function browserStores() {
        return { local: localStorage, session: sessionStorage };
    }

    function read(storage) {
        return { clientId: storage.getItem(KEYS.clientId), apiKey: storage.getItem(KEYS.apiKey) };
    }

    function remove(storage) {
        storage.removeItem(KEYS.clientId);
        storage.removeItem(KEYS.apiKey);
    }

    // 이 브라우저에 기억해 둔 값이 있으면 그것을, 없으면 이 탭의 값을 읽는다
    function load(stores = browserStores()) {
        const remembered = read(stores.local);
        if (remembered.clientId || remembered.apiKey) return { ...remembered, remembered: true };
        return { ...read(stores.session), remembered: false };
    }

    // 고른 곳에만 두고 다른 곳의 값은 지워, 두 곳에 서로 다른 값이 남지 않게 한다
    function save({ clientId, apiKey }, remember, stores = browserStores()) {
        const target = remember ? stores.local : stores.session;
        remove(remember ? stores.session : stores.local);
        target.setItem(KEYS.clientId, clientId);
        target.setItem(KEYS.apiKey, apiKey);
    }

    function clear(stores = browserStores()) {
        remove(stores.local);
        remove(stores.session);
    }

    return { load, save, clear };
})();

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { LunarCredentials };
}

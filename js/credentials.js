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

    const isComplete = (values) => Boolean(values.clientId && values.apiKey);
    const hasAny = (values) => Boolean(values.clientId || values.apiKey);

    // 두 값이 다 있는 쪽을 먼저 읽는다(이 브라우저 → 이 탭). 어느 쪽도 다 갖추지 못했으면
    // 남은 값이라도 보여 주도록 일부만 있는 쪽을 같은 순서로 읽는다.
    function load(stores = browserStores()) {
        const local = read(stores.local);
        const session = read(stores.session);
        if (isComplete(local)) return { ...local, remembered: true };
        if (isComplete(session)) return { ...session, remembered: false };
        if (hasAny(local)) return { ...local, remembered: true };
        return { ...session, remembered: false };
    }

    // 저장소에 values를 쓴다. 값이 null이면 그 키를 지운다.
    function write(storage, values) {
        for (const [field, key] of Object.entries(KEYS)) {
            if (values[field] === null) storage.removeItem(key);
            else storage.setItem(key, values[field]);
        }
    }

    // 고른 곳에 먼저 쓰고, 성공한 뒤에 다른 곳의 값을 지운다.
    // 쓰다가 저장소가 막히거나 가득 차 예외가 나면 고른 곳을 쓰기 전 값으로 되돌리고 예외를 호출한 쪽으로 넘긴다.
    function save({ clientId, apiKey }, remember, stores = browserStores()) {
        const target = remember ? stores.local : stores.session;
        const previous = read(target);
        try {
            write(target, { clientId, apiKey });
        } catch (err) {
            try {
                write(target, previous);
            } catch (rollbackError) {
                // 되돌리기마저 막히면 더 할 수 있는 일이 없다. 원인이 된 첫 오류를 알리는 편이 낫다.
            }
            throw err;
        }
        remove(remember ? stores.session : stores.local);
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

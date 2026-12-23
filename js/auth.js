/* auth.js: 구글 로그인(토큰)과 캘린더 API 호출 */
let tokenClient;
let gapiInited = false;
let gisInited = false;
// 진행 중인 토큰 요청 { promise, resolve, reject }. 팝업 결과(성공·거부·닫기)가 오면 여기로 끝낸다.
let pendingTokenRequest = null;
const HTTP_UNAUTHORIZED = 401;
// 이미 지운 일정을 다시 지우려 할 때 캘린더 API가 돌려주는 상태 코드(Gone). 삭제 성공으로 본다.
// 404는 그 캘린더에 일정이 없다는 뜻이라(다른 계정으로 로그인한 경우 등) 실패로 둔다.
const HTTP_GONE = 410;
// 이 도구로 등록한 일정에 붙이는 비공개 표시. 일괄 삭제에서 이 도구가 만든 일정만 고를 때 쓴다.
const APP_EVENT_MARK = { key: 'createdBy', value: 'lunar-calendar' };
// events.list 한 번에 받을 수 있는 최대 건수
const EVENTS_PAGE_SIZE = 2500;
// gisLoaded가 토큰 클라이언트를 만들 때마다 1씩 늘린다. 이전 클라이언트의 늦은 콜백을 무시하는 데 쓴다.
let tokenClientGeneration = 0;
// gapi 초기화를 하나씩 차례로 돌리는 줄. 겹쳐 불러도 init이 두 번 돌지 않는다.
let gapiInitQueue = Promise.resolve();

const AUTH_MESSAGES = {
    notReady: '구글 인증정보가 준비되지 않았습니다. Client ID와 API 키를 저장한 뒤 다시 시도해 주세요.',
    cancelled: '구글 로그인이 취소되었거나 실패했습니다. 다시 시도해 주세요.',
};

function createAuthError(message, cause) {
    const error = new Error(message);
    error.name = 'AuthError';
    error.cause = cause;
    return error;
}

function gapiLoaded() {
    gapi.load('client', initializeGapiClient);
}

// 저장된 API 키로 gapi를 준비한다. 이미 discovery를 읽었으면 키만 바꾼다. 실패하면 준비 안 됨으로 둔다.
// 겹쳐 불러도 앞선 초기화가 끝난 뒤 차례로 돈다.
function initializeGapiClient() {
    gapiInitQueue = gapiInitQueue.then(runGapiInit);
    return gapiInitQueue;
}

async function runGapiInit() {
    gapiInited = false;
    const { apiKey } = LunarCredentials.load();
    if (!apiKey) return;
    try {
        if (gapi.client.calendar) {
            gapi.client.setApiKey(apiKey);
        } else {
            await gapi.client.init({
                apiKey: apiKey,
                discoveryDocs: ['https://www.googleapis.com/discovery/v1/apis/calendar/v3/rest'],
            });
        }
        gapiInited = true;
    } catch (err) {
        console.error('gapi 초기화 실패', err);
    }
}

// 저장된 Client ID로 로그인(토큰) 클라이언트를 만든다. 이전에 만든 클라이언트의 콜백은 무시한다.
function gisLoaded() {
    gisInited = false;
    const generation = ++tokenClientGeneration;
    const { clientId } = LunarCredentials.load();
    if (!clientId) return;
    const isCurrent = () => generation === tokenClientGeneration;
    tokenClient = google.accounts.oauth2.initTokenClient({
        client_id: clientId,
        scope: 'https://www.googleapis.com/auth/calendar',
        callback: (resp) => { if (isCurrent()) settleTokenRequest(resp.error ? resp : null); },
        // 팝업을 닫거나 열지 못했을 때 GIS가 부르는 콜백
        error_callback: (err) => { if (isCurrent()) settleTokenRequest(err); },
    });
    gisInited = true;
}

// 인증정보를 저장한 뒤 새로고침 없이 다시 준비한다. 둘 다 준비되면 true를 돌려준다.
// 아직 받아지지 않은 구글 스크립트는 준비 안 됨으로 두고, 스크립트가 받아지면 google-loader.js가 부르는 준비 함수에서 저장된 값으로 준비된다.
async function reinitializeGoogleAuth() {
    settleTokenRequest({ type: 'reinitialized' });
    // gapi 준비가 끝날 때까지 들어오는 호출은 준비 안 됨으로 끝난다. 로그인 클라이언트는 먼저 새로 만든다.
    gapiInited = false;
    if (typeof google !== 'undefined') {
        gisLoaded();
    } else {
        gisInited = false;
        tokenClientGeneration += 1;
    }
    if (typeof gapi !== 'undefined' && gapi.client) {
        // 다른 Client ID로 받은 토큰일 수 있으니 버린다
        gapi.client.setToken(null);
        await initializeGapiClient();
    }
    return gapiInited && gisInited;
}

function settleTokenRequest(failure) {
    const request = pendingTokenRequest;
    pendingTokenRequest = null;
    if (!request) return;
    if (failure) {
        request.reject(createAuthError(AUTH_MESSAGES.cancelled, failure));
    } else {
        request.resolve();
    }
}

// 토큰이 있으면 바로, 없으면 팝업 결과를 기다려 끝나는 Promise. 팝업이 열린 동안의 호출은 같은 결과를 기다린다.
function ensureAccessToken() {
    if (!gapiInited || !gisInited) {
        return Promise.reject(createAuthError(AUTH_MESSAGES.notReady));
    }
    const token = gapi.client.getToken();
    if (token && token.access_token) {
        return Promise.resolve();
    }
    if (pendingTokenRequest) {
        return pendingTokenRequest.promise;
    }
    const request = {};
    request.promise = new Promise((resolve, reject) => {
        request.resolve = resolve;
        request.reject = reject;
    });
    pendingTokenRequest = request;
    tokenClient.requestAccessToken({ prompt: '' });
    return request.promise;
}

// 캘린더 API를 부른다. 토큰이 만료돼 401이면 토큰을 비우고 다시 로그인한 뒤 한 번만 다시 보낸다.
async function callCalendar(send) {
    await ensureAccessToken();
    const usedToken = gapi.client.getToken();
    try {
        return await send();
    } catch (err) {
        if (!err || err.status !== HTTP_UNAUTHORIZED) throw err;
        // 그 사이 다른 호출이 새 토큰을 받았으면 그 토큰은 지우지 않는다
        if (gapi.client.getToken() === usedToken) gapi.client.setToken(null);
        await ensureAccessToken();
        return send();
    }
}

// 항목마다 차례로 요청한다. 중간에 실패하면 끝난 건수를 오류의 countKey 속성에 담아 다시 던진다.
async function callCalendarForEach(items, send, countKey) {
    let doneCount = 0;
    try {
        for (const item of items) {
            await callCalendar(() => send(item));
            doneCount += 1;
        }
    } catch (err) {
        if (err && typeof err === 'object') err[countKey] = doneCount;
        throw err;
    }
}

// 날짜마다 일정을 등록한다. 중간에 실패하면 이미 등록한 건수를 오류의 registeredCount에 담는다.
async function addEventsToCalendar(title, description, dates) {
    await callCalendarForEach(dates, (date) => gapi.client.calendar.events.insert({
        'calendarId': 'primary',
        'resource': {
            'summary': title,
            'description': description,
            'start': { 'date': date },
            // 종일 일정의 끝 날짜는 그날을 포함하지 않으므로 다음 날을 넣는다
            'end': { 'date': LunarDates.nextDay(date) },
            'extendedProperties': { 'private': { [APP_EVENT_MARK.key]: APP_EVENT_MARK.value } }
        }
    }), 'registeredCount');
}

// 일정을 검색어로 찾는다. 다음 페이지가 있으면 끝까지 모으고, 한 페이지라도 실패하면 실패로 끝난다.
// onlyAppEvents가 켜져 있으면(기본) 이 도구가 등록한 표시가 있는 일정만 찾는다.
// includePast가 꺼져 있으면(기본) 오늘 이후의 일정만, 켜져 있으면 지난 날짜로 등록한 일정도 찾는다.
async function searchEvents(keyword, { onlyAppEvents = true, includePast = false } = {}) {
    const request = {
        'calendarId': 'primary',
        'q': keyword,
        'showDeleted': false,
        'singleEvents': true,
        'maxResults': EVENTS_PAGE_SIZE
    };
    if (!includePast) request.timeMin = (new Date()).toISOString();
    if (onlyAppEvents) request.privateExtendedProperty = `${APP_EVENT_MARK.key}=${APP_EVENT_MARK.value}`;
    const found = [];
    let pageToken;
    do {
        const pageRequest = pageToken ? { ...request, pageToken } : request;
        const response = await callCalendar(() => gapi.client.calendar.events.list(pageRequest));
        found.push(...(response.result.items || []));
        pageToken = response.result.nextPageToken;
    } while (pageToken);
    return found;
}

// 일정을 하나씩 지운다. 이미 지운 일정(410)은 지운 것으로 본다.
// 중간에 실패하면 이미 삭제한 건수를 오류의 deletedCount에 담는다.
async function deleteEvents(eventIds) {
    await callCalendarForEach(eventIds, async (id) => {
        try {
            await gapi.client.calendar.events.delete({ 'calendarId': 'primary', 'eventId': id });
        } catch (err) {
            if (!err || err.status !== HTTP_GONE) throw err;
        }
    }, 'deletedCount');
}

// 화면에 보일 오류 문구: 인증 오류는 그 안내를, 그 밖의 오류는 기본 문구를 쓴다
function describeError(error, fallback) {
    return error && error.name === 'AuthError' ? error.message : fallback;
}

/* auth.js: 구글 로그인(토큰)과 캘린더 API 호출 */
let tokenClient;
let gapiInited = false;
let gisInited = false;
// 진행 중인 토큰 요청의 resolve/reject. 팝업 결과(성공·거부·닫기)가 오면 여기로 끝낸다.
let pendingTokenRequest = null;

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

async function initializeGapiClient() {
    const apiKey = localStorage.getItem('google_api_key');
    if (!apiKey) return;
    await gapi.client.init({
        apiKey: apiKey,
        discoveryDocs: ['https://www.googleapis.com/discovery/v1/apis/calendar/v3/rest'],
    });
    gapiInited = true;
}

function gisLoaded() {
    const clientId = localStorage.getItem('google_client_id');
    if (!clientId) return;
    tokenClient = google.accounts.oauth2.initTokenClient({
        client_id: clientId,
        scope: 'https://www.googleapis.com/auth/calendar',
        callback: (resp) => settleTokenRequest(resp.error ? resp : null),
        // 팝업을 닫거나 열지 못했을 때 GIS가 부르는 콜백
        error_callback: (err) => settleTokenRequest(err),
    });
    gisInited = true;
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

// 토큰이 있으면 바로, 없으면 팝업 결과를 기다려 끝나는 Promise
function ensureAccessToken() {
    if (!gapiInited || !gisInited) {
        return Promise.reject(createAuthError(AUTH_MESSAGES.notReady));
    }
    const token = gapi.client.getToken();
    if (token && token.access_token) {
        return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
        // 앞선 요청이 결과 없이 남아 있으면 취소로 끝내고 새 요청으로 바꾼다
        settleTokenRequest({ type: 'superseded' });
        pendingTokenRequest = { resolve, reject };
        tokenClient.requestAccessToken({ prompt: '' });
    });
}

async function addEventsToCalendar(title, description, dates) {
    await ensureAccessToken();
    for (const date of dates) {
        await gapi.client.calendar.events.insert({
            'calendarId': 'primary',
            'resource': {
                'summary': title,
                'description': description,
                'start': { 'date': date },
                'end': { 'date': date }
            }
        });
    }
}

async function searchEvents(keyword) {
    await ensureAccessToken();
    const response = await gapi.client.calendar.events.list({
        'calendarId': 'primary',
        'q': keyword,
        'timeMin': (new Date()).toISOString(),
        'showDeleted': false,
        'singleEvents': true
    });
    return response.result.items || [];
}

async function deleteEvents(eventIds) {
    await ensureAccessToken();
    for (const id of eventIds) {
        await gapi.client.calendar.events.delete({
            'calendarId': 'primary',
            'eventId': id
        });
    }
}

// 화면에 보일 오류 문구: 인증 오류는 그 안내를, 그 밖의 오류는 기본 문구를 쓴다
function describeError(error, fallback) {
    return error && error.name === 'AuthError' ? error.message : fallback;
}

/* main.js */
// 미리 본 날짜 전체(.ics 저장에 쓴다)
let cachedDates = [];
// 구글 캘린더에 아직 등록하지 않은 날짜. 미리 보면 cachedDates와 같고, 등록이 중간에 실패하면 남은 날짜만 둔다.
let datesToRegister = [];
const PREVIEW_PLACEHOLDER = '등록될 날짜가 여기에 표시됩니다.';
// 반복 횟수 칸이 비어 있을 때 쓰는 해 수
const DEFAULT_REPEAT_YEARS = 10;
let foundEvents = [];
// foundEvents를 찾을 때 "이 도구로 만든 일정만"이 켜져 있었는지. 삭제 확인창의 경고에 쓴다.
let foundOnlyAppEvents = true;
// foundEvents를 찾을 때 "지난 일정 포함"이 켜져 있었는지. 삭제 확인창의 안내에 쓴다.
let foundIncludePast = false;

document.addEventListener('DOMContentLoaded', () => {
    const saved = LunarCredentials.load();
    if (saved.clientId) document.getElementById('clientId').value = saved.clientId;
    if (saved.apiKey) document.getElementById('apiKey').value = saved.apiKey;
    document.getElementById('rememberAuth').checked = saved.remembered;
});

// 입력 범위 자동 보정
document.getElementById('lunarMonth').addEventListener('blur', function() {
    this.value = LunarCalendar.clampMonth(this.value);
});
document.getElementById('lunarDay').addEventListener('blur', function() {
    this.value = LunarCalendar.clampDay(this.value);
});

// 인증정보 저장/삭제
document.getElementById('saveAuthBtn').addEventListener('click', async () => {
    const clientId = document.getElementById('clientId').value.trim();
    const apiKey = document.getElementById('apiKey').value.trim();
    if (!clientId || !apiKey) return alert("Client ID와 API 키를 모두 입력해 주세요.");
    const remember = document.getElementById('rememberAuth').checked;
    try {
        LunarCredentials.save({ clientId, apiKey }, remember);
    } catch (err) {
        console.error('인증정보 저장 실패', err);
        return alert("인증 정보를 저장하지 못했습니다. 브라우저 저장소가 막혀 있거나 가득 찼는지 확인해 주세요.");
    }
    const ready = await reinitializeGoogleAuth();
    const where = remember ? "이 브라우저에 기억합니다." : "이 탭을 닫으면 지워집니다.";
    alert(ready
        ? `인증 정보가 저장되었습니다. ${where}`
        : `인증 정보는 저장했지만 구글 연결을 준비하지 못했습니다. 키가 맞는지 확인하거나 페이지를 새로고침해 주세요. ${where}`);
});
document.getElementById('clearAuthBtn').addEventListener('click', () => {
    LunarCredentials.clear();
    location.reload();
});

// 미리보기
document.getElementById('previewBtn').addEventListener('click', () => {
    // 입력칸을 벗어나지 않고 바로 눌러도 blur와 같은 보정을 거친다
    const monthInput = document.getElementById('lunarMonth');
    const dayInput = document.getElementById('lunarDay');
    monthInput.value = LunarCalendar.clampMonth(monthInput.value);
    dayInput.value = LunarCalendar.clampDay(dayInput.value);
    const month = monthInput.value;
    const day = dayInput.value;
    // 시작 연도도 읽을 수 없는 값이면 빈 칸(기본 시작 연도)으로 보지 않고, NaN으로 넘겨 검사에서 안내받는다.
    const yearInput = document.getElementById('lunarYear');
    const isBadYear = Boolean(yearInput.validity && yearInput.validity.badInput);
    const startYear = isBadYear ? NaN : yearInput.value.trim();
    const isLeap = document.getElementById('isLeap').checked;
    // 빈 칸일 때만 기본값을 쓰고, 그 밖의 값(0, 소수 등)은 그대로 넘겨 범위와 정수 여부를 검사받는다.
    // 숫자로 읽을 수 없는 값(예: "e")은 브라우저가 value를 비우고 badInput을 켜므로 빈 칸으로 보지 않는다.
    const repeatInput = document.getElementById('repeatYears');
    const isEmptyRepeat = repeatInput.value === '' && !(repeatInput.validity && repeatInput.validity.badInput);
    const count = isEmptyRepeat ? DEFAULT_REPEAT_YEARS : repeatInput.value;
    if (!month || !day) return alert("월과 일을 입력하세요.");
    const request = { month, day, isLeap, count, startYear };
    const previewList = document.getElementById('previewList');
    let result;
    try {
        result = LunarCalendar.getSolarDates(request);
    } catch (err) {
        // 앞서 본 목록이 남아 등록할 수 있는 것처럼 보이지 않게, 화면과 등록할 날짜를 함께 비운다
        cachedDates = [];
        datesToRegister = [];
        previewList.textContent = PREVIEW_PLACEHOLDER;
        return alert(err.message);
    }
    cachedDates = result.dates;
    datesToRegister = cachedDates;
    const lines = LunarCalendar.previewLines(request, result);
    LunarView.renderTextList(previewList, '변환 결과:', lines);
});

// 구글 캘린더 등록 버튼
document.getElementById('syncBtn').addEventListener('click', async () => {
    const title = document.getElementById('eventTitle').value;
    const desc = document.getElementById('eventDescription').value;
    const btn = document.getElementById('syncBtn');
    const status = document.getElementById('syncStatus');
    if (!title || datesToRegister.length === 0) return alert("제목을 입력하고, 미리보기에서 등록할 날짜가 있는지 확인해 주세요.");
    // 등록하는 동안 다시 미리 봐도 이번 요청의 날짜로 남은 날짜를 계산하도록 잡아 둔다
    const dates = datesToRegister;

    btn.disabled = true;
    status.innerText = "⏳ 등록 중...";
    try {
        await addEventsToCalendar(title, desc, dates);
        alert("모든 일정이 등록되었습니다.");
        // 중간 실패 뒤 남은 날짜를 마저 등록했으면, 한 번 더 눌러 중복 등록되지 않게 대기 목록을 비운다
        if (datesToRegister === dates && dates !== cachedDates) {
            datesToRegister = [];
            LunarView.renderTextList(document.getElementById('previewList'), '등록을 마친 날짜:', cachedDates);
        }
    } catch (err) {
        const registered = (err && err.registeredCount) || 0;
        let done = '';
        if (registered > 0) {
            done = ` (${registered}건은 이미 등록됨)`;
            // 다시 눌러도 같은 날짜가 두 번 등록되지 않게, 이미 등록한 날짜는 빼고 남은 날짜만 둔다.
            // 그 사이 다른 날짜를 미리 봤으면 새 날짜는 건드리지 않는다.
            if (datesToRegister === dates) {
                datesToRegister = dates.slice(registered);
                LunarView.renderTextList(document.getElementById('previewList'), '등록하지 못한 날짜:', datesToRegister);
                done = ` (${registered}건은 이미 등록됨. 다시 누르면 남은 ${datesToRegister.length}건만 등록합니다.)`;
            }
        }
        alert(describeError(err, "등록 중 오류가 발생했습니다.") + done);
    } finally {
        status.innerText = "";
        btn.disabled = false;
    }
});

// 파일로 저장 (.ics)
document.getElementById('downloadIcsBtn').addEventListener('click', () => {
    const title = document.getElementById('eventTitle').value;
    const desc = document.getElementById('eventDescription').value;

    if (!title || cachedDates.length === 0) {
        return alert("일정 제목을 입력하고, 미리보기에서 등록할 날짜가 있는지 확인해 주세요.");
    }

    const icsContent = LunarIcs.buildContent(title, desc, cachedDates);
    const blob = new Blob([icsContent], { type: "text/calendar;charset=utf-8" });
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = LunarIcs.fileName(title);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.URL.revokeObjectURL(url);
    
    alert("파일이 생성되었습니다. 설명(태그)이 포함되었습니다.");
});

// 검색 버튼
document.getElementById('searchBtn').addEventListener('click', async () => {
    // 공백만 있는 검색어는 조건 없는 검색이 될 수 있어, 앞뒤 공백을 떼고 비었는지 본다
    const kw = document.getElementById('deleteKeyword').value.trim();
    if (!kw) return alert("검색어를 입력하세요.");
    try {
        const onlyAppEvents = document.getElementById('onlyAppEvents').checked;
        const includePast = document.getElementById('includePast').checked;
        foundEvents = await searchEvents(kw, { onlyAppEvents, includePast });
        foundOnlyAppEvents = onlyAppEvents;
        foundIncludePast = includePast;
    } catch (err) {
        return alert(describeError(err, "검색 중 오류가 발생했습니다."));
    }
    if (foundEvents.length === 0) {
        LunarView.renderTextList(document.getElementById('searchResultList'), '', ['검색 결과가 없습니다.']);
        document.getElementById('bulkDeleteBtn').style.display = 'none';
    } else {
        renderFoundEvents();
    }
});

// 찾은 일정(foundEvents)을 목록에 그리고 삭제 버튼을 보인다
function renderFoundEvents() {
    const res = document.getElementById('searchResultList');
    LunarView.renderTextList(res, `검색된 일정 (${foundEvents.length}건):`, foundEvents.map(LunarView.formatEventLine));
    document.getElementById('bulkDeleteBtn').style.display = 'block';
}

// 삭제 버튼
document.getElementById('bulkDeleteBtn').addEventListener('click', async () => {
    if (!confirm(LunarView.deleteConfirmMessage(foundEvents, { onlyAppEvents: foundOnlyAppEvents, includePast: foundIncludePast }))) return;
    const btn = document.getElementById('bulkDeleteBtn');
    const status = document.getElementById('deleteStatus');
    // 지우는 동안 다시 찾아도 이번 요청의 일정으로 목록을 고치도록 잡아 둔다
    const events = foundEvents;
    btn.disabled = true;
    status.innerText = "⏳ 삭제 중...";
    try {
        await deleteEvents(events.map(e => e.id));
        alert("삭제가 완료되었습니다.");
        if (foundEvents === events) {
            document.getElementById('searchResultList').textContent = '';
            btn.style.display = 'none';
            foundEvents = [];
        }
    } catch (err) {
        const deleted = (err && err.deletedCount) || 0;
        if (deleted > 0 && foundEvents === events) {
            // 다시 누르면 이미 지운 일정부터 요청하지 않도록 남은 일정만 둔다
            foundEvents = events.slice(deleted);
            renderFoundEvents();
        }
        const done = deleted > 0 ? ` (${deleted}건은 이미 삭제됨)` : '';
        alert(describeError(err, "삭제 중 오류가 발생했습니다.") + done);
    } finally {
        status.innerText = "";
        btn.disabled = false;
    }
});

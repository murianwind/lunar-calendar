/* calendar.js: 음력 날짜를 해마다 양력 날짜로 바꾼다 */
const LunarCalendar = (function () {
    const LIBRARY_MISSING = '음력 변환 라이브러리를 불러오지 못했습니다. 새로고침 후 다시 시도하세요.';
    const SUPPORTED_UNTIL = '음력 2050년 11월 18일';
    // korean-lunar-calendar 0.4.0 README "Supported range": 음력 1000-01-01 ~ 2050-11-18
    const LAST_SUPPORTED = { year: 2050, month: 11, day: 18 };
    const NO_DATES = '등록할 수 있는 날짜가 없습니다.';

    // 브라우저에서는 vendor 스크립트가 만든 전역을, Node에서는 같은 파일을 require로 쓴다
    function libraryClass() {
        if (typeof KoreanLunarCalendar !== 'undefined') return KoreanLunarCalendar;
        if (typeof require === 'function') {
            return require('../vendor/korean-lunar-calendar-0.4.0/korean-lunar-calendar.min.js');
        }
        return null;
    }

    function formatSolar(solar) {
        const m = String(solar.month).padStart(2, '0');
        const d = String(solar.day).padStart(2, '0');
        return `${solar.year}-${m}-${d}`;
    }

    // 시작 연도부터 count년 동안 같은 음력 날짜를 양력으로 바꾼다.
    // 그 해에 없는 날짜(작은달 30일, 없는 윤달)나 지원 범위 밖은 failedYears에 모은다.
    function toInteger(value, message) {
        const number = Number(value);
        if (!Number.isInteger(number)) throw new RangeError(message);
        return number;
    }

    // 시작 연도부터 count년 동안 같은 음력 날짜를 양력으로 바꾼다.
    // 그 해에 없는 날짜(작은달 30일, 없는 윤달)나 지원 범위 밖은 failedYears에 모은다.
    function getSolarDates({ month, day, isLeap, count, startYear }) {
        const LunarClass = libraryClass();
        if (!LunarClass) throw new Error(LIBRARY_MISSING);

        const years = toInteger(count, '반복 연수는 1 이상의 정수로 입력하세요.');
        if (years < 1) throw new RangeError('반복 연수는 1 이상의 정수로 입력하세요.');
        const firstYear = startYear ? toInteger(startYear, '시작 연도는 정수로 입력하세요.') : new Date().getFullYear();

        const dates = [];
        const failedYears = [];
        for (let i = 0; i < years; i++) {
            const year = firstYear + i;
            // 실패하면 라이브러리가 앞 해의 양력 값을 그대로 두므로, 해마다 새로 만들고 반환값을 확인한다
            const lunar = new LunarClass();
            if (lunar.setLunarDate(year, Number(month), Number(day), Boolean(isLeap))) {
                dates.push(formatSolar(lunar.getSolarCalendar()));
            } else {
                failedYears.push(year);
            }
        }
        return { dates, failedYears };
    }

    function isPastSupportedRange(year, month, day) {
        const last = LAST_SUPPORTED;
        if (year !== last.year) return year > last.year;
        return month > last.month || (month === last.month && day > last.day);
    }

    // 실패한 해를 "그 해에 날짜가 없음"과 "지원 범위를 넘음"으로 나눠 알린다
    function describeFailures({ month, day }, failedYears) {
        if (failedYears.length === 0) return '';
        const past = failedYears.filter((year) => isPastSupportedRange(year, Number(month), Number(day)));
        const missing = failedYears.filter((year) => !past.includes(year));
        const parts = [];
        if (missing.length) parts.push(`변환하지 못한 해(그 해 음력에 이 날짜가 없음): ${missing.join(', ')}.`);
        if (past.length) parts.push(`변환하지 못한 해(지원 범위인 ${SUPPORTED_UNTIL}을 넘음): ${past.join(', ')}.`);
        return `${parts.join(' ')} 이 해들은 등록되지 않습니다.`;
    }

    // 미리보기 목록: 날짜(없으면 그 사실)를 먼저, 실패 안내를 마지막 줄에 둔다
    function previewLines(request, { dates, failedYears }) {
        const lines = dates.length ? [...dates] : [NO_DATES];
        const warning = describeFailures(request, failedYears);
        return warning ? [...lines, warning] : lines;
    }

    return { getSolarDates, describeFailures, previewLines };
})();

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { LunarCalendar };
}

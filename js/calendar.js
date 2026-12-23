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

    const FIRST_SUPPORTED_YEAR = 1000;
    // 음력은 큰달이 30일, 작은달이 29일이다
    const MONTH_RANGE = { min: 1, max: 12, message: '음력 월은 1~12 사이의 정수로 입력하세요.' };
    const DAY_RANGE = { min: 1, max: 30, message: '음력 일은 1~30 사이의 정수로 입력하세요.' };
    // 큰 값을 잘못 넣어 탭이 오래 멈추지 않게 막는다
    const MAX_YEARS = 100;
    const COUNT_MESSAGE = `반복 연수는 1~${MAX_YEARS} 사이의 정수로 입력하세요.`;

    function isBlank(value) {
        return value === undefined || value === null || value === '';
    }

    function toInteger(value, message) {
        const number = Number(value);
        if (!Number.isInteger(number)) throw new RangeError(message);
        return number;
    }

    function toRanged(value, range) {
        const number = toInteger(value, range.message);
        if (number < range.min || number > range.max) throw new RangeError(range.message);
        return number;
    }

    // 입력칸을 벗어날 때와 미리보기 직전에 범위 안 정수로 맞춘다(소수점 아래는 버림).
    // 비어 있거나 숫자가 아니면 빈 칸으로 둔다.
    function clampTo(value, range) {
        const number = parseInt(value, 10);
        if (Number.isNaN(number)) return '';
        return Math.min(range.max, Math.max(range.min, number));
    }

    function clampMonth(value) {
        return clampTo(value, MONTH_RANGE);
    }

    function clampDay(value) {
        return clampTo(value, DAY_RANGE);
    }

    function toStartYear(value) {
        const message = `시작 연도는 ${FIRST_SUPPORTED_YEAR} 이상의 정수로 입력하세요.`;
        const year = toInteger(value, message);
        if (year < FIRST_SUPPORTED_YEAR) throw new RangeError(message);
        return year;
    }

    // 오늘이 속한 음력 연도. 양력 연초(음력 설 전)에는 양력보다 한 해 앞선다.
    // 지원 범위 밖이라 바꿀 수 없으면 양력 연도를 쓴다.
    function lunarYearOf(LunarClass, date) {
        const lunar = new LunarClass();
        if (!lunar.setSolarDate(date.getFullYear(), date.getMonth() + 1, date.getDate())) return date.getFullYear();
        return lunar.getLunarCalendar().year;
    }

    // 시작 연도를 비웠을 때의 첫해는 양력 올해다. 다만 음력 설 전(오늘의 음력 연도가 양력보다 한 해 앞섬)에
    // 음력 지난해의 그 날짜가 아직 오지 않았으면(예: 음력 연말) 그 해부터 만들어 곧 다가오는 날짜를 빠뜨리지 않는다.
    function defaultFirstYear(LunarClass, today, lunarDate) {
        const solarYear = today.getFullYear();
        const lunarYear = lunarYearOf(LunarClass, today);
        if (lunarYear >= solarYear) return solarYear;
        const lunar = new LunarClass();
        if (!lunar.setLunarDate(lunarYear, lunarDate.month, lunarDate.day, lunarDate.isLeap)) return solarYear;
        const todayText = formatSolar({ year: solarYear, month: today.getMonth() + 1, day: today.getDate() });
        return formatSolar(lunar.getSolarCalendar()) >= todayText ? lunarYear : solarYear;
    }

    // 시작 연도부터 count년 동안 같은 음력 날짜를 양력으로 바꾼다.
    // 시작 연도가 비어 있으면 오늘(today) 기준으로 defaultFirstYear가 정한 해부터 바꾼다.
    // 그 해에 없는 날짜(작은달 30일, 없는 윤달)나 지원 범위 밖은 failedYears에 모은다.
    function getSolarDates({ month, day, isLeap, count, startYear, today = new Date() }) {
        const LunarClass = libraryClass();
        if (!LunarClass) throw new Error(LIBRARY_MISSING);

        const years = toInteger(count, COUNT_MESSAGE);
        if (years < 1 || years > MAX_YEARS) throw new RangeError(COUNT_MESSAGE);
        const lunarMonth = toRanged(month, MONTH_RANGE);
        const lunarDay = toRanged(day, DAY_RANGE);
        const firstYear = isBlank(startYear)
            ? defaultFirstYear(LunarClass, today, { month: lunarMonth, day: lunarDay, isLeap: Boolean(isLeap) })
            : toStartYear(startYear);

        const dates = [];
        const failedYears = [];
        for (let i = 0; i < years; i++) {
            const year = firstYear + i;
            // 실패하면 라이브러리가 앞 해의 양력 값을 그대로 두므로, 해마다 새로 만들고 반환값을 확인한다
            const lunar = new LunarClass();
            if (lunar.setLunarDate(year, lunarMonth, lunarDay, Boolean(isLeap))) {
                dates.push(formatSolar(lunar.getSolarCalendar()));
            } else {
                failedYears.push(year);
            }
        }
        return { dates, failedYears };
    }

    // 윤달은 같은 번호의 평달 뒤에 오므로, 마지막 지원 달의 윤달은 범위를 넘은 것으로 본다
    function isPastSupportedRange(year, month, day, isLeap) {
        const last = LAST_SUPPORTED;
        if (year !== last.year) return year > last.year;
        if (month !== last.month) return month > last.month;
        return isLeap || day > last.day;
    }

    // 실패한 해를 "그 해에 날짜가 없음"과 "지원 범위를 넘음"으로 나눠 알린다
    function describeFailures({ month, day, isLeap }, failedYears) {
        if (failedYears.length === 0) return '';
        const past = failedYears.filter((year) => isPastSupportedRange(year, Number(month), Number(day), Boolean(isLeap)));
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

    return { getSolarDates, describeFailures, previewLines, clampMonth, clampDay };
})();

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { LunarCalendar };
}

/* calendar.js: 음력 날짜를 해마다 양력 날짜로 바꾼다 */
const LunarCalendar = (function () {
    const LIBRARY_MISSING = '음력 변환 라이브러리를 불러오지 못했습니다. 새로고침 후 다시 시도하세요.';
    const SUPPORTED_UNTIL = '음력 2050년 11월 18일';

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
    function getSolarDates({ month, day, isLeap, count, startYear }) {
        const LunarClass = libraryClass();
        if (!LunarClass) throw new Error(LIBRARY_MISSING);

        const firstYear = startYear ? Number(startYear) : new Date().getFullYear();
        const dates = [];
        const failedYears = [];
        for (let i = 0; i < Number(count); i++) {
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

    function describeFailures(failedYears) {
        if (failedYears.length === 0) return '';
        return `변환하지 못한 해: ${failedYears.join(', ')} `
            + `(그 해 음력에 이 날짜가 없거나, 지원 범위인 ${SUPPORTED_UNTIL}을 넘었습니다. 이 해들은 등록되지 않습니다.)`;
    }

    return { getSolarDates, describeFailures };
})();

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { LunarCalendar };
}

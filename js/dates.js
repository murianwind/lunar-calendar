/* dates.js: YYYY-MM-DD 문자열 날짜 계산 */
const LunarDates = (function () {
    // 다음 날을 YYYY-MM-DD로 돌려준다. 시간대 영향을 받지 않도록 UTC로 계산한다.
    function nextDay(date) {
        const [year, month, day] = date.split('-').map(Number);
        return new Date(Date.UTC(year, month - 1, day + 1)).toISOString().slice(0, 10);
    }
    return { nextDay };
})();

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { LunarDates };
}

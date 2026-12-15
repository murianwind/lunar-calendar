/* ics.js: 양력 날짜 목록으로 .ics(iCalendar) 파일 내용을 만든다 */
const buildIcsContent = (function () {
    const LINE_BREAK = '\r\n';
    // 브라우저에서는 먼저 띄운 dates.js의 전역을, Node(테스트)에서는 require로 가져온다
    function dateTools() {
        return typeof LunarDates !== 'undefined' ? LunarDates : require('./dates.js').LunarDates;
    }
    const toIcsDate = (date) => date.replace(/-/g, ''); // 2026-03-12 → 20260312

    function buildEvent(title, description, date) {
        const event = ['BEGIN:VEVENT', `SUMMARY:${title}`];
        if (description) {
            event.push(`DESCRIPTION:${description}`);
        }
        event.push(
            `DTSTART;VALUE=DATE:${toIcsDate(date)}`,
            // 종일 일정의 DTEND는 그날을 포함하지 않으므로 다음 날을 넣는다
            `DTEND;VALUE=DATE:${toIcsDate(dateTools().nextDay(date))}`,
            'TRANSP:TRANSPARENT',
            'END:VEVENT'
        );
        return event;
    }

    return function buildIcsContent(title, description, dates) {
        const lines = [
            'BEGIN:VCALENDAR',
            'VERSION:2.0',
            'PRODID:-//LunarCalendar//KR',
            'CALSCALE:GREGORIAN',
            'METHOD:PUBLISH',
        ];
        dates.forEach((date) => lines.push(...buildEvent(title, description, date)));
        lines.push('END:VCALENDAR');
        return lines.join(LINE_BREAK);
    };
})();

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { buildIcsContent };
}

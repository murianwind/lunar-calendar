/* ics.js: 양력 날짜 목록으로 .ics(iCalendar) 파일 내용을 만든다 */
const buildIcsContent = (function () {
    const LINE_BREAK = '\r\n';

    function buildEvent(title, description, date) {
        const dateStr = date.replace(/-/g, ''); // 2026-03-12 → 20260312
        const event = ['BEGIN:VEVENT', `SUMMARY:${title}`];
        if (description) {
            event.push(`DESCRIPTION:${description}`);
        }
        event.push(
            `DTSTART;VALUE=DATE:${dateStr}`,
            `DTEND;VALUE=DATE:${dateStr}`,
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

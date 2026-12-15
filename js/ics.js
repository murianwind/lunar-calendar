/* ics.js: 양력 날짜 목록으로 .ics(iCalendar, RFC 5545) 파일 내용과 파일 이름을 만든다 */
const LunarIcs = (function () {
    const LINE_BREAK = '\r\n';
    const MAX_LINE_OCTETS = 75;
    const MAX_FILE_TITLE_LENGTH = 50;
    const FILE_SUFFIX = '음력일정.ics';
    const UID_DOMAIN = 'lunar-calendar.murianwind.github.io';

    // 브라우저에서는 먼저 띄운 dates.js의 전역을, Node(테스트)에서는 require로 가져온다
    function dateTools() {
        return typeof LunarDates !== 'undefined' ? LunarDates : require('./dates.js').LunarDates;
    }

    const toIcsDate = (date) => date.replace(/-/g, ''); // 2026-03-12 → 20260312

    // 2026-12-15T04:05:06.789Z → 20261215T040506Z
    const toIcsUtcDateTime = (now) => now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

    // RFC 5545 TEXT 값: 역슬래시·세미콜론·쉼표는 앞에 \를 붙이고, 줄바꿈은 \n으로 쓴다
    function escapeText(text) {
        return text
            .replace(/\\/g, '\\\\')
            .replace(/;/g, '\\;')
            .replace(/,/g, '\\,')
            .replace(/\r\n|\r|\n/g, '\\n');
    }

    function utf8Length(char) {
        const codePoint = char.codePointAt(0);
        if (codePoint < 0x80) return 1;
        if (codePoint < 0x800) return 2;
        if (codePoint < 0x10000) return 3;
        return 4;
    }

    // 한 줄이 75옥텟을 넘으면 글자 단위로 나눠 CRLF + 공백으로 잇는다 (이어지는 줄의 공백도 75옥텟에 든다)
    function foldLine(line) {
        const parts = [];
        let current = '';
        let currentOctets = 0;
        for (const char of line) {
            const size = utf8Length(char);
            const limit = parts.length === 0 ? MAX_LINE_OCTETS : MAX_LINE_OCTETS - 1;
            if (currentOctets + size > limit) {
                parts.push(current);
                current = '';
                currentOctets = 0;
            }
            current += char;
            currentOctets += size;
        }
        parts.push(current);
        return parts.join(`${LINE_BREAK} `);
    }

    // 제목이 같으면 같은 값이 나오는 해시(FNV-1a 32비트를 시작값 둘로 돌려 16자리). 같은 제목·날짜는 같은 UID가 된다.
    function fnv1a(text, offsetBasis) {
        let hash = offsetBasis;
        for (let i = 0; i < text.length; i += 1) {
            hash ^= text.charCodeAt(i);
            hash = Math.imul(hash, 0x01000193) >>> 0;
        }
        return hash.toString(16).padStart(8, '0');
    }

    function hashText(text) {
        return fnv1a(text, 0x811c9dc5) + fnv1a(text, 0x050c5d1f);
    }

    function buildEvent(title, description, date, stamp) {
        const event = [
            'BEGIN:VEVENT',
            `UID:${toIcsDate(date)}-${hashText(title)}@${UID_DOMAIN}`,
            `DTSTAMP:${stamp}`,
            `SUMMARY:${escapeText(title)}`,
        ];
        if (description) {
            event.push(`DESCRIPTION:${escapeText(description)}`);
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

    // now는 DTSTAMP(파일을 만든 시각)로 쓴다
    function buildContent(title, description, dates, now = new Date()) {
        const stamp = toIcsUtcDateTime(now);
        const lines = [
            'BEGIN:VCALENDAR',
            'VERSION:2.0',
            'PRODID:-//LunarCalendar//KR',
            'CALSCALE:GREGORIAN',
            'METHOD:PUBLISH',
        ];
        // 같은 날짜는 같은 일정(같은 UID)이므로 한 번만 넣는다
        [...new Set(dates)].forEach((date) => lines.push(...buildEvent(title, description, date, stamp)));
        lines.push('END:VCALENDAR');
        return lines.map(foldLine).join(LINE_BREAK);
    }

    // 파일 이름에 못 쓰는 문자와 제어 문자를 지우고, 앞뒤 공백·점을 정리해 길이를 줄인다
    function fileName(title) {
        const cleaned = title
            .replace(/[\\/:*?"<>|]/g, '')
            .replace(/[\u0000-\u001f\u007f]/g, '')
            .replace(/^[\s.]+|[\s.]+$/g, '');
        const shortened = Array.from(cleaned).slice(0, MAX_FILE_TITLE_LENGTH).join('').replace(/[\s.]+$/, '');
        return shortened ? `${shortened}_${FILE_SUFFIX}` : FILE_SUFFIX;
    }

    return { buildContent, fileName };
})();

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { LunarIcs };
}

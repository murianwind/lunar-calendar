/* view.js: 외부에서 온 글자를 HTML로 해석하지 않고 화면 목록에 그린다 */
const LunarView = (function () {
    const UNTITLED = '(제목 없음)';
    // 확인창이 화면을 넘지 않도록 보여 줄 일정 수
    const CONFIRM_LIST_LIMIT = 20;
    const MIXED_EVENTS_WARNING = '검색어로만 찾았으므로 이 도구로 만들지 않은 일정도 들어 있을 수 있습니다.';
    const PAST_EVENTS_WARNING = '지난 일정까지 찾았으므로 이미 지난 날짜의 일정도 함께 지워집니다.';

    // 굵은 머리글(있으면)과 항목들을 차례로 놓고, 그 사이에 <br>을 넣는다. 모든 글자는 텍스트 노드로 넣는다.
    function renderTextList(container, heading, items) {
        const doc = container.ownerDocument;
        const parts = [];
        if (heading) {
            const strong = doc.createElement('strong');
            strong.textContent = heading;
            parts.push(strong);
        }
        items.forEach((item) => parts.push(doc.createTextNode(item)));

        container.textContent = '';
        parts.forEach((node, index) => {
            if (index > 0) container.appendChild(doc.createElement('br'));
            container.appendChild(node);
        });
    }

    function formatEventLine(event) {
        return `[${event.start.date || event.start.dateTime}] ${event.summary || UNTITLED}`;
    }

    // 일괄 삭제 전에 보여 줄 확인 문구: 건수, (검색어로만 찾았으면) 경고, (지난 일정까지 찾았으면) 안내,
    // 빈 줄, 앞의 일정들, 넘치면 나머지 건수
    function deleteConfirmMessage(events, { onlyAppEvents = true, includePast = false } = {}) {
        const header = [`아래 ${events.length}건을 삭제할까요? 되돌릴 수 없습니다.`];
        if (!onlyAppEvents) header.push(MIXED_EVENTS_WARNING);
        if (includePast) header.push(PAST_EVENTS_WARNING);
        const lines = events.slice(0, CONFIRM_LIST_LIMIT).map(formatEventLine);
        const rest = events.length - lines.length;
        if (rest > 0) lines.push(`…외 ${rest}건`);
        return [...header, '', ...lines].join('\n');
    }

    return { renderTextList, formatEventLine, deleteConfirmMessage };
})();

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { LunarView };
}

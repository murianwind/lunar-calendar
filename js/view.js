/* view.js: 외부에서 온 글자를 HTML로 해석하지 않고 화면 목록에 그린다 */
const LunarView = (function () {
    const UNTITLED = '(제목 없음)';

    // 굵은 머리글(있으면)과 항목들을 <br>로 나눠 그린다. 모든 글자는 텍스트 노드로 넣는다.
    function renderTextList(container, heading, items) {
        const doc = container.ownerDocument;
        container.textContent = '';
        if (heading) {
            const strong = doc.createElement('strong');
            strong.textContent = heading;
            container.appendChild(strong);
        }
        items.forEach((item, index) => {
            if (heading || index > 0) container.appendChild(doc.createElement('br'));
            container.appendChild(doc.createTextNode(item));
        });
    }

    function formatEventLine(event) {
        return `[${event.start.date || event.start.dateTime}] ${event.summary || UNTITLED}`;
    }

    return { renderTextList, formatEventLine };
})();

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { LunarView };
}

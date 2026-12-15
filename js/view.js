/* view.js: 외부에서 온 글자를 HTML로 해석하지 않고 화면 목록에 그린다 */
const { renderTextList, formatEventLine } = (function () {
    // 굵은 머리글(있으면)과 항목들을 <br>로 나눠 그린다. 모든 글자는 텍스트 노드로 넣는다.
    function renderTextList(container, heading, items) {
        const doc = container.ownerDocument;
        const nodes = [];
        if (heading) {
            const strong = doc.createElement('strong');
            strong.textContent = heading;
            nodes.push(strong);
        }
        items.forEach((item) => {
            if (nodes.length > 0) nodes.push(doc.createElement('br'));
            nodes.push(doc.createTextNode(item));
        });
        container.replaceChildren(...nodes);
    }

    function formatEventLine(event) {
        return `[${event.start.date || event.start.dateTime}] ${event.summary}`;
    }

    return { renderTextList, formatEventLine };
})();

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { renderTextList, formatEventLine };
}

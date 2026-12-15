// 화면에 목록을 그리는 기능의 동작 명세 (BDD)
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { renderTextList, formatEventLine } = require('../js/view.js');

// innerHTML을 쓰면 바로 실패하는 작은 가짜 DOM
function createFakeContainer() {
    const doc = {
        createElement: (tagName) => ({ nodeType: 1, tagName: tagName.toUpperCase(), textContent: '' }),
        createTextNode: (text) => ({ nodeType: 3, textContent: text }),
    };
    const container = {
        ownerDocument: doc,
        childNodes: [],
        appendChild(node) { this.childNodes.push(node); return node; },
        replaceChildren(...nodes) { this.childNodes = [...nodes]; },
    };
    Object.defineProperty(container, 'innerHTML', {
        set() { throw new Error('innerHTML을 쓰면 안 됩니다'); },
        get() { throw new Error('innerHTML을 쓰면 안 됩니다'); },
    });
    return container;
}

const elementTags = (container) => container.childNodes.filter((n) => n.nodeType === 1).map((n) => n.tagName);
const texts = (container) => container.childNodes.filter((n) => n.nodeType === 3).map((n) => n.textContent);

describe('검색된 일정 목록 그리기', () => {
    it('일정 제목에 HTML이 들어 있어도 태그가 아니라 글자로 그린다', () => {
        // Given 다른 사람이 정한 위험한 제목의 일정
        const container = createFakeContainer();
        const event = { start: { date: '2026-03-12' }, summary: '<img src=x onerror=alert(1)>' };
        // When 목록을 그리면
        renderTextList(container, '검색된 일정 (1건):', [formatEventLine(event)]);
        // Then img 요소는 생기지 않고 제목은 글자 그대로 보인다
        assert.deepEqual(elementTags(container), ['STRONG', 'BR']);
        assert.deepEqual(texts(container), ['[2026-03-12] <img src=x onerror=alert(1)>']);
    });

    it('머리글은 굵게, 항목은 줄바꿈으로 나눠 그린다', () => {
        // Given 머리글과 항목 두 개
        const container = createFakeContainer();
        // When 그리면
        renderTextList(container, '변환 결과:', ['2026-03-12', '2027-03-31']);
        // Then 이전 화면과 같은 모양(굵은 머리글, 줄바꿈, 항목)이다
        assert.deepEqual(container.childNodes.map((n) => n.tagName || n.textContent),
            ['STRONG', 'BR', '2026-03-12', 'BR', '2027-03-31']);
        assert.equal(container.childNodes[0].textContent, '변환 결과:');
    });

    it('다시 그리면 이전 내용을 지우고 새로 그린다', () => {
        // Given 이미 내용이 있는 목록
        const container = createFakeContainer();
        renderTextList(container, '변환 결과:', ['2026-03-12']);
        // When 머리글 없이 안내 문구 하나로 다시 그리면
        renderTextList(container, '', ['검색 결과가 없습니다.']);
        // Then 안내 문구만 남는다
        assert.deepEqual(container.childNodes.map((n) => n.tagName || n.textContent), ['검색 결과가 없습니다.']);
    });
});

describe('일정 한 줄 만들기', () => {
    it('종일 일정은 날짜와 제목으로 만든다', () => {
        assert.equal(formatEventLine({ start: { date: '2026-03-12' }, summary: '제사' }), '[2026-03-12] 제사');
    });

    it('시간이 있는 일정은 시작 시각과 제목으로 만든다', () => {
        assert.equal(
            formatEventLine({ start: { dateTime: '2026-03-12T10:00:00+09:00' }, summary: '모임' }),
            '[2026-03-12T10:00:00+09:00] 모임'
        );
    });
});

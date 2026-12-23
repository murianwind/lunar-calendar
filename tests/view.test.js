// 화면에 목록을 그리는 기능의 동작 명세 (BDD)
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { LunarView } = require('../js/view.js');
const { renderTextList, formatEventLine, deleteConfirmMessage } = LunarView;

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
    };
    Object.defineProperty(container, 'textContent', {
        set(value) { this.childNodes = value ? [doc.createTextNode(value)] : []; },
    });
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

describe('지원 범위가 넓은 DOM 기능만 쓰기', () => {
    it('replaceChildren 없이도 목록을 그린다', () => {
        // Given replaceChildren이 없는 오래된 브라우저 같은 컨테이너
        const container = createFakeContainer();
        assert.equal(container.replaceChildren, undefined);
        // When 그리면 / Then 오류 없이 그려진다
        renderTextList(container, '변환 결과:', ['2026-03-12']);
        assert.equal(container.childNodes.length, 3);
    });

    it('머리글만 있고 항목이 없으면 굵은 머리글만 남는다', () => {
        // Given 빈 항목 목록
        const container = createFakeContainer();
        // When 그리면
        renderTextList(container, '변환 결과:', []);
        // Then STRONG 하나만 있다
        assert.deepEqual(container.childNodes.map((n) => n.tagName), ['STRONG']);
    });
});

describe('목록 그리기 경계값', () => {
    it('머리글도 항목도 없으면 아무것도 그리지 않는다', () => {
        // Given 빈 목록 칸
        const container = createFakeContainer();
        // When 머리글 없이 빈 항목으로 그리면
        renderTextList(container, '', []);
        // Then 자식 노드가 없다
        assert.equal(container.childNodes.length, 0);
    });

    it('머리글 없이 항목 3개면 줄바꿈은 항목 사이 2개다', () => {
        // Given 빈 목록 칸
        const container = createFakeContainer();
        // When 머리글 없이 항목 3개를 그리면
        renderTextList(container, '', ['가', '나', '다']);
        // Then BR은 항목 사이에만 2개 있다
        assert.deepEqual(
            container.childNodes.map((n) => n.tagName || n.textContent),
            ['가', 'BR', '나', 'BR', '다']
        );
    });
});

describe('view.js 공개 범위', () => {
    it('브라우저 전역에는 LunarView 하나만 생긴다', () => {
        // Given 브라우저처럼 module이 없는 빈 전역 환경
        const vm = require('node:vm');
        const fs = require('node:fs');
        const path = require('node:path');
        const context = vm.createContext({});
        // When view.js를 클래식 스크립트로 실행하면
        vm.runInContext(fs.readFileSync(path.join(__dirname, '../js/view.js'), 'utf8'), context);
        // Then LunarView만 있고 개별 함수 이름은 전역에 없다
        assert.equal(vm.runInContext('typeof LunarView.renderTextList', context), 'function');
        assert.equal(vm.runInContext('typeof renderTextList', context), 'undefined');
        assert.equal(vm.runInContext('typeof formatEventLine', context), 'undefined');
    });
});

describe('일정 한 줄 만들기', () => {
    it('제목이 없는 일정은 undefined 대신 (제목 없음)으로 만든다', () => {
        assert.equal(formatEventLine({ start: { date: '2026-03-12' } }), '[2026-03-12] (제목 없음)');
    });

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

describe('실제 브라우저 DOM(jsdom)에서 그리기', () => {
    const { JSDOM } = require('jsdom');

    it('HTML 태그가 든 제목은 요소가 아니라 글자로 남는다', () => {
        // Given 실제 DOM 문서와 목록 칸, 태그가 든 일정 제목
        const { document } = new JSDOM('<!DOCTYPE html><div id="list"></div>').window;
        const container = document.getElementById('list');
        const title = '<img src=x onerror=alert(1)>';
        // When 목록을 그리면
        renderTextList(container, '검색 결과:', [title]);
        // Then img 요소는 생기지 않고, 제목 글자는 그대로 보인다
        assert.equal(container.querySelector('img'), null);
        assert.ok(container.textContent.includes(title));
        assert.equal(container.querySelectorAll('strong').length, 1);
        assert.equal(container.querySelectorAll('br').length, 1);
    });
});

describe('일괄 삭제 확인 문구', () => {
    const eventOn = (date, summary) => ({ start: { date }, summary });

    it('지울 일정의 건수와 각 일정을 보여 준다', () => {
        // Given 검색된 일정 두 건
        const events = [eventOn('2026-03-12', '제사'), eventOn('2027-03-31', '제사')];
        // When 확인 문구를 만들면
        const message = deleteConfirmMessage(events);
        // Then 건수와 날짜·제목이 줄마다 보인다
        assert.equal(message, '아래 2건을 삭제할까요? 되돌릴 수 없습니다.\n\n[2026-03-12] 제사\n[2027-03-31] 제사');
    });

    it('검색어로만 찾은 목록이면 이 도구로 만들지 않은 일정이 섞일 수 있다고 알린다', () => {
        // Given "이 도구로 만든 일정만"을 끄고 찾은 일정 한 건
        const events = [eventOn('2026-03-12', '제사')];
        // When 확인 문구를 만들면
        const lines = deleteConfirmMessage(events, { onlyAppEvents: false }).split('\n');
        // Then 머리말 다음 줄에 경고가 있다
        assert.equal(lines[1], '검색어로만 찾았으므로 이 도구로 만들지 않은 일정도 들어 있을 수 있습니다.');
        assert.equal(lines[3], '[2026-03-12] 제사');
    });

    it('지난 일정까지 찾은 목록이면 지난 일정도 지워진다고 알린다', () => {
        // Given 지난 일정 포함으로 찾은 일정 한 건
        const events = [eventOn('2020-03-12', '제사')];
        // When 확인 문구를 만들면
        const lines = deleteConfirmMessage(events, { includePast: true }).split('\n');
        // Then 머리말 다음 줄에 안내가 있다
        assert.equal(lines[1], '지난 일정까지 찾았으므로 이미 지난 날짜의 일정도 함께 지워집니다.');
        assert.equal(lines[3], '[2020-03-12] 제사');
    });

    it('검색어로만, 지난 일정까지 찾았으면 두 안내가 차례로 보인다', () => {
        const events = [eventOn('2020-03-12', '제사')];
        const lines = deleteConfirmMessage(events, { onlyAppEvents: false, includePast: true }).split('\n');
        assert.equal(lines[1], '검색어로만 찾았으므로 이 도구로 만들지 않은 일정도 들어 있을 수 있습니다.');
        assert.equal(lines[2], '지난 일정까지 찾았으므로 이미 지난 날짜의 일정도 함께 지워집니다.');
        assert.equal(lines[4], '[2020-03-12] 제사');
    });

    it('20건이 넘으면 앞의 20건만 보이고 나머지 건수를 알린다', () => {
        // Given 검색된 일정 23건
        const events = Array.from({ length: 23 }, (_, i) => eventOn(`2026-01-${String(i + 1).padStart(2, '0')}`, `일정${i + 1}`));
        // When 확인 문구를 만들면
        const lines = deleteConfirmMessage(events).split('\n');
        // Then 머리말, 빈 줄, 20건, 나머지 안내 순서다
        assert.equal(lines[0], '아래 23건을 삭제할까요? 되돌릴 수 없습니다.');
        assert.equal(lines.length, 2 + 20 + 1);
        assert.equal(lines[21], '[2026-01-20] 일정20');
        assert.equal(lines[22], '…외 3건');
    });
});

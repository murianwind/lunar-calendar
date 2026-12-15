// ICS 파일 만들기 기능의 동작 명세 (BDD)
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { LunarIcs } = require('../js/ics.js');
const { buildContent, fileName } = LunarIcs;

const NOW = new Date(Date.UTC(2026, 11, 15, 4, 5, 6)); // 2026-12-15 04:05:06 UTC
const build = (title, description, dates) => buildContent(title, description, dates, NOW);
const lines = (content) => content.split('\r\n');
// 접힌 줄(CRLF + 공백)을 다시 이어 붙인다
const unfold = (content) => content.replace(/\r\n /g, '');
const octets = (text) => Buffer.byteLength(text, 'utf8');

describe('ics.js 공개 범위', () => {
    it('LunarIcs 하나만 내보낸다', () => {
        // Given / When ics.js를 불러오면
        const api = require('../js/ics.js');
        // Then 내보낸 이름은 LunarIcs뿐이고, 내용 만들기와 파일 이름 만들기를 담는다
        assert.deepEqual(Object.keys(api), ['LunarIcs']);
        assert.deepEqual(Object.keys(LunarIcs).sort(), ['buildContent', 'fileName']);
    });

    it('브라우저에서 불러와도 전역에는 LunarIcs만 생긴다', () => {
        // Given 브라우저처럼 module이 없는 빈 전역 환경
        const vm = require('node:vm');
        const fs = require('node:fs');
        const path = require('node:path');
        const context = vm.createContext({});
        // When ics.js를 클래식 스크립트로 실행하면
        vm.runInContext(fs.readFileSync(path.join(__dirname, '../js/ics.js'), 'utf8'), context);
        // Then LunarIcs는 쓸 수 있고 도우미 이름은 전역에 없다
        assert.equal(vm.runInContext('typeof LunarIcs.buildContent', context), 'function');
        assert.equal(vm.runInContext('typeof buildEvent', context), 'undefined');
        assert.equal(vm.runInContext('typeof escapeText', context), 'undefined');
        assert.equal(vm.runInContext('typeof foldLine', context), 'undefined');
    });
});

describe('ICS 파일 만들기', () => {
    it('제목과 날짜 두 개가 주어지면 VCALENDAR 안에 일정 두 개를 만든다', () => {
        // Given 제목과 양력 날짜 두 개
        const dates = ['2026-03-12', '2027-03-31'];
        // When ICS 내용을 만들면
        const out = lines(build('아버지 생신', '', dates));
        // Then 달력 머리와 꼬리 사이에 VEVENT가 두 개 있다
        assert.equal(out[0], 'BEGIN:VCALENDAR');
        assert.equal(out[out.length - 1], 'END:VCALENDAR');
        assert.equal(out.filter((l) => l === 'BEGIN:VEVENT').length, 2);
        assert.ok(out.includes('SUMMARY:아버지 생신'));
        assert.ok(out.includes('DTSTART;VALUE=DATE:20260312'));
        assert.ok(out.includes('DTSTART;VALUE=DATE:20270331'));
    });

    it('줄 끝은 CRLF로 구분한다', () => {
        // Given / When 줄바꿈이 든 설명으로 만들면
        const content = build('제사', '첫 줄\n둘째 줄', ['2026-01-01']);
        // Then 모든 줄 바꿈이 CRLF다
        assert.equal(content.replace(/\r\n/g, '').includes('\n'), false);
    });

    it('설명이 있으면 DESCRIPTION을 넣고, 비어 있으면 넣지 않는다', () => {
        assert.ok(lines(build('제사', '#가족행사', ['2026-01-01'])).includes('DESCRIPTION:#가족행사'));
        assert.equal(lines(build('제사', '', ['2026-01-01'])).some((l) => l.startsWith('DESCRIPTION')), false);
    });

    it('날짜가 없으면 일정 없이 달력 머리와 꼬리만 만든다', () => {
        // Given 빈 날짜 목록 / When 만들면
        const out = lines(build('제사', '', []));
        // Then VEVENT가 없다
        assert.equal(out.includes('BEGIN:VEVENT'), false);
        assert.equal(out[out.length - 1], 'END:VCALENDAR');
    });
});

describe('종일 일정의 끝 날짜', () => {
    it('DTEND는 시작일의 다음 날이다 (iCalendar의 끝 날짜는 그날을 포함하지 않음)', () => {
        // Given 달의 마지막 날과 한 해의 마지막 날
        // When .ics 내용을 만들면
        const ics = build('제사', '', ['2026-01-31', '2026-12-31']);
        // Then 각 DTEND는 다음 날이다
        assert.deepEqual(ics.match(/DTEND;VALUE=DATE:\d+/g), ['DTEND;VALUE=DATE:20260201', 'DTEND;VALUE=DATE:20270101']);
        assert.deepEqual(ics.match(/DTSTART;VALUE=DATE:\d+/g), ['DTSTART;VALUE=DATE:20260131', 'DTSTART;VALUE=DATE:20261231']);
    });
});

describe('RFC 5545 필수 속성', () => {
    it('일정마다 UID와 DTSTAMP(만든 시각, UTC)가 있다', () => {
        // Given / When 일정 두 개를 만들면
        const out = lines(build('제사', '', ['2026-03-12', '2027-03-31']));
        // Then UID 두 개는 서로 다르고, DTSTAMP는 만든 시각이다
        const uids = out.filter((l) => l.startsWith('UID:'));
        assert.equal(uids.length, 2);
        assert.notEqual(uids[0], uids[1]);
        assert.deepEqual(out.filter((l) => l.startsWith('DTSTAMP:')), ['DTSTAMP:20261215T040506Z', 'DTSTAMP:20261215T040506Z']);
    });

    it('같은 제목과 날짜로 다시 만들면 UID가 같아, 다시 가져와도 중복 대신 같은 일정으로 처리된다', () => {
        // Given 같은 제목·날짜로 다른 시각에 두 번 만들 때
        const first = buildContent('제사', '', ['2026-03-12'], NOW);
        const second = buildContent('제사', '', ['2026-03-12'], new Date(Date.UTC(2027, 0, 1)));
        const uid = (content) => lines(content).find((l) => l.startsWith('UID:'));
        // Then UID는 같고, 제목이 다르면 UID도 다르다
        assert.equal(uid(first), uid(second));
        assert.notEqual(uid(first), uid(buildContent('성묘', '', ['2026-03-12'], NOW)));
    });
});

describe('같은 날짜가 두 번 들어올 때', () => {
    it('일정은 하나만 만들어 UID가 겹치지 않는다', () => {
        const out = lines(build('제사', '', ['2026-03-12', '2026-03-12', '2027-03-31']));
        assert.equal(out.filter((l) => l === 'BEGIN:VEVENT').length, 2);
        const uids = out.filter((l) => l.startsWith('UID:'));
        assert.equal(new Set(uids).size, uids.length);
    });
});

describe('텍스트 값 이스케이프', () => {
    it('제목과 설명의 역슬래시·세미콜론·쉼표·줄바꿈을 이스케이프한다', () => {
        // Given 특수문자가 든 제목과 설명
        // When 만들면
        const content = unfold(build('제사, 성묘; 준비\\끝', '첫 줄\r\n둘째 줄\n셋째', ['2026-01-01']));
        // Then RFC 5545 TEXT 규칙대로 바뀐다
        assert.ok(lines(content).includes('SUMMARY:제사\\, 성묘\\; 준비\\\\끝'));
        assert.ok(lines(content).includes('DESCRIPTION:첫 줄\\n둘째 줄\\n셋째'));
    });
});

describe('세미콜론과 쉼표 이스케이프', () => {
    it('세미콜론은 \\;로 쓴다', () => {
        assert.ok(lines(build('a;b', '', ['2026-01-01'])).includes('SUMMARY:a\\;b'));
    });

    it('쉼표는 \\,로 쓴다', () => {
        assert.ok(lines(build('a,b', '', ['2026-01-01'])).includes('SUMMARY:a\\,b'));
    });
});

describe('75옥텟 줄 접기', () => {
    it('이스케이프한 글자가 접기 경계에 걸려도 이어 붙이면 그대로다', () => {
        // Given 쉼표와 줄바꿈이 75옥텟 경계 근처에 오는 제목과 설명
        const title = 'a'.repeat(64) + ',' + 'b'.repeat(20);
        const description = 'c'.repeat(59) + '\n' + 'd'.repeat(20);
        // When 만들면
        const content = build(title, description, ['2026-01-01']);
        // Then 줄은 75옥텟 이하이고, 이어 붙이면 이스케이프된 값 그대로다
        for (const line of lines(content)) assert.ok(octets(line) <= 75);
        assert.ok(lines(unfold(content)).includes(`SUMMARY:${'a'.repeat(64)}\\,${'b'.repeat(20)}`));
        assert.ok(lines(unfold(content)).includes(`DESCRIPTION:${'c'.repeat(59)}\\n${'d'.repeat(20)}`));
    });

    it('이모지(4바이트 글자)를 쪼개지 않고 줄마다 75옥텟 이하로 접는다', () => {
        // Given 이모지가 많이 든 제목
        const title = '제사🙏'.repeat(15);
        // When 만들면
        const content = build(title, '', ['2026-01-01']);
        // Then 줄마다 75옥텟 이하, 짝 잃은 서로게이트가 없고, 이어 붙이면 원래 제목이다
        for (const line of lines(content)) {
            assert.ok(octets(line) <= 75);
            assert.equal(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(line), false);
        }
        assert.ok(lines(unfold(content)).includes(`SUMMARY:${title}`));
    });

    it('긴 한글 제목은 75옥텟 이하 줄로 접히고, 이어 붙이면 원래 값이 된다', () => {
        // Given 아주 긴 한글 제목
        const title = '할아버지 할머니 제사 준비와 가족 모임 장소 예약 '.repeat(4).trim();
        // When 만들면
        const content = build(title, '', ['2026-01-01']);
        // Then 모든 줄이 75옥텟 이하이고, 접힌 줄은 공백으로 시작한다
        for (const line of lines(content)) {
            assert.ok(octets(line) <= 75, `${octets(line)}옥텟: ${line}`);
        }
        assert.ok(content.includes('\r\n '));
        // And 접힌 줄을 이어 붙이면 원래 제목이다
        assert.ok(lines(unfold(content)).includes(`SUMMARY:${title}`));
    });

    it('한글 글자를 바이트 중간에서 자르지 않는다', () => {
        // Given 접기 경계에 3바이트 글자가 걸리는 제목
        const title = 'a'.repeat(66) + '가나다라';
        // When 만들면
        const content = build(title, '', ['2026-01-01']);
        // Then 깨진 문자(U+FFFD)가 없고 이어 붙이면 원래 제목이다
        assert.equal(content.includes('�'), false);
        assert.ok(lines(unfold(content)).includes(`SUMMARY:${title}`));
    });

    it('75옥텟 이하인 줄은 접지 않는다', () => {
        assert.equal(build('제사', '', ['2026-01-01']).includes('\r\n '), false);
    });
});

describe('파일 이름 만들기', () => {
    it('제목 뒤에 _음력일정.ics를 붙인다', () => {
        assert.equal(fileName('아버지 생신'), '아버지 생신_음력일정.ics');
    });

    it('경로 구분 문자와 파일 이름에 못 쓰는 문자는 지우고, 앞뒤 점도 지운다', () => {
        assert.equal(fileName('../제사/성묘\\준비:*?"<>|'), '제사성묘준비_음력일정.ics');
    });

    it('제어 문자를 지우고 앞뒤 공백·점을 정리한다', () => {
        assert.equal(fileName('  제사\t\n준비. '), '제사준비_음력일정.ics');
    });

    it('남는 글자가 없으면 음력일정.ics로 만든다', () => {
        assert.equal(fileName('/\\:*'), '음력일정.ics');
        assert.equal(fileName(''), '음력일정.ics');
    });

    it('아주 긴 제목은 50자로 줄인다', () => {
        const name = fileName('가'.repeat(80));
        assert.equal(name, `${'가'.repeat(50)}_음력일정.ics`);
    });
});

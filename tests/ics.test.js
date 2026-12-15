// ICS 파일 만들기 기능의 동작 명세 (BDD)
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { buildIcsContent } = require('../js/ics.js');

const lines = (content) => content.split('\r\n');

describe('ics.js 공개 범위', () => {
    it('buildIcsContent 하나만 내보낸다', () => {
        // Given / When ics.js를 불러오면
        const api = require('../js/ics.js');
        // Then 내보낸 이름은 buildIcsContent뿐이다
        assert.deepEqual(Object.keys(api), ['buildIcsContent']);
    });

    it('브라우저에서 불러와도 전역에는 buildIcsContent만 생긴다', () => {
        // Given 브라우저처럼 module이 없는 빈 전역 환경
        const vm = require('node:vm');
        const fs = require('node:fs');
        const path = require('node:path');
        const context = vm.createContext({});
        // When ics.js를 클래식 스크립트로 실행하면
        vm.runInContext(fs.readFileSync(path.join(__dirname, '../js/ics.js'), 'utf8'), context);
        // Then buildIcsContent는 쓸 수 있고 도우미 이름은 전역에 없다
        assert.equal(vm.runInContext('typeof buildIcsContent', context), 'function');
        assert.equal(vm.runInContext('typeof buildEvent', context), 'undefined');
        assert.equal(vm.runInContext('typeof LINE_BREAK', context), 'undefined');
    });
});

describe('ICS 파일 만들기', () => {
    it('제목과 날짜 두 개가 주어지면 VCALENDAR 안에 일정 두 개를 만든다', () => {
        // Given 제목과 양력 날짜 두 개
        const dates = ['2026-03-12', '2027-03-31'];
        // When ICS 내용을 만들면
        const content = buildIcsContent('아버지 생신', '', dates);
        // Then 달력 머리와 꼬리 사이에 VEVENT가 두 개 있다
        const out = lines(content);
        assert.equal(out[0], 'BEGIN:VCALENDAR');
        assert.equal(out[out.length - 1], 'END:VCALENDAR');
        assert.equal(out.filter((l) => l === 'BEGIN:VEVENT').length, 2);
        assert.ok(out.includes('SUMMARY:아버지 생신'));
        assert.ok(out.includes('DTSTART;VALUE=DATE:20260312'));
        assert.ok(out.includes('DTSTART;VALUE=DATE:20270331'));
    });

    it('줄 끝은 CRLF로 구분한다', () => {
        // Given / When 일정 하나로 만들면
        const content = buildIcsContent('제사', '', ['2026-01-01']);
        // Then 모든 줄 바꿈이 CRLF다
        assert.equal(content.replace(/\r\n/g, '').includes('\n'), false);
    });

    it('설명이 있으면 DESCRIPTION을 넣는다', () => {
        // Given 설명(태그)
        // When 만들면
        const out = lines(buildIcsContent('제사', '#가족행사', ['2026-01-01']));
        // Then DESCRIPTION 줄이 있다
        assert.ok(out.includes('DESCRIPTION:#가족행사'));
    });

    it('설명이 비어 있으면 DESCRIPTION을 넣지 않는다', () => {
        // Given 빈 설명
        // When 만들면
        const out = lines(buildIcsContent('제사', '', ['2026-01-01']));
        // Then DESCRIPTION 줄이 없다
        assert.equal(out.some((l) => l.startsWith('DESCRIPTION')), false);
    });

    it('제목과 설명의 쉼표·세미콜론·줄바꿈은 지금은 그대로 넣는다 (이스케이프는 #4에서 다룸)', () => {
        // Given 특수문자가 든 제목과 설명
        // When 만들면
        const content = buildIcsContent('제사, 성묘; 준비', '첫 줄\n둘째 줄', ['2026-01-01']);
        // Then 값이 바뀌지 않고 들어간다
        assert.ok(content.includes('SUMMARY:제사, 성묘; 준비'));
        assert.ok(content.includes('DESCRIPTION:첫 줄\n둘째 줄'));
    });

    it('날짜가 없으면 일정 없이 달력 머리와 꼬리만 만든다', () => {
        // Given 빈 날짜 목록 / When 만들면
        const out = lines(buildIcsContent('제사', '', []));
        // Then VEVENT가 없다
        assert.equal(out.includes('BEGIN:VEVENT'), false);
        assert.equal(out[out.length - 1], 'END:VCALENDAR');
    });
});

describe('종일 일정의 끝 날짜', () => {
    it('DTEND는 시작일의 다음 날이다 (iCalendar의 끝 날짜는 그날을 포함하지 않음)', () => {
        // Given 달의 마지막 날과 한 해의 마지막 날
        // When .ics 내용을 만들면
        const ics = buildIcsContent('제사', '', ['2026-01-31', '2026-12-31']);
        // Then 각 DTEND는 다음 날이다
        assert.deepEqual(ics.match(/DTEND;VALUE=DATE:\d+/g), ['DTEND;VALUE=DATE:20260201', 'DTEND;VALUE=DATE:20270101']);
        assert.deepEqual(ics.match(/DTSTART;VALUE=DATE:\d+/g), ['DTSTART;VALUE=DATE:20260131', 'DTSTART;VALUE=DATE:20261231']);
    });
});

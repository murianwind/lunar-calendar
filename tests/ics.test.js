// ICS 파일 만들기 기능의 동작 명세 (BDD)
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { buildIcsContent } = require('../js/ics.js');

const lines = (content) => content.split('\r\n');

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

    it('날짜가 없으면 일정 없이 달력 머리와 꼬리만 만든다', () => {
        // Given 빈 날짜 목록 / When 만들면
        const out = lines(buildIcsContent('제사', '', []));
        // Then VEVENT가 없다
        assert.equal(out.includes('BEGIN:VEVENT'), false);
        assert.equal(out[out.length - 1], 'END:VCALENDAR');
    });
});

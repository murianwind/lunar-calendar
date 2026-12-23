// 사용자에게 보안 위험과 대응을 알리는 문서의 동작 명세 (BDD)
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
// 보안 절만 잘라 읽는다(다음 ## 제목 전까지)
const securitySection = (markdown) => {
    const start = markdown.indexOf('## 보안');
    assert.notEqual(start, -1, 'README에 보안 절이 있어야 한다');
    const next = markdown.indexOf('\n## ', start + 1);
    return markdown.slice(start, next === -1 ? undefined : next);
};

describe('인증정보 저장 위험 안내', () => {
    const section = securitySection(read('README.md'));

    it('README는 기억하기를 켜면 키가 이 브라우저에 평문으로 남는다는 위험을 알린다', () => {
        assert.match(section, /localStorage/);
        assert.match(section, /평문/);
        assert.match(section, /기본으로 꺼져/);
    });

    it('README는 API 키를 HTTP 리퍼러와 Calendar API로 제한하라고 안내한다', () => {
        assert.match(section, /HTTP 리퍼러/);
        assert.match(section, /Google Calendar API/);
        assert.match(section, /guide\.html/);
        assert.ok(section.includes('https://murianwind.github.io/*'));
    });

    it('README는 키 제한이 완전한 방어가 아니므로 유출이 의심되면 다시 발급하라고 안내한다', () => {
        assert.match(section, /어렵게/);
        assert.match(section, /다시 발급/);
    });

    it('사용 가이드에도 같은 키 제한 방법이 있다', () => {
        const guide = read('guide.html');
        assert.match(guide, /HTTP 리퍼러/);
        assert.match(guide, /Google Calendar API/);
        assert.ok(guide.includes('https://murianwind.github.io/*'));
    });
});

describe('일괄 삭제 안내', () => {
    it('README는 처음에 오늘 이후 일정만 찾고, 지난 일정 포함을 켜면 지난 일정도 찾는다고 알린다', () => {
        const readme = read('README.md');
        assert.match(readme, /오늘 이후/);
        assert.match(readme, /\*\*지난 일정 포함\*\*/);
    });
});

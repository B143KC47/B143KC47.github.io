import test from 'node:test';
import assert from 'node:assert/strict';

import {
  login,
  mergeOrcid,
  filterPublicAcceptedNotes,
  publicationsEqual,
} from '../scripts/fetch-publications.mjs';
import {
  findPendingPublications,
  resolvePdfCandidates,
} from '../scripts/fetch-paper-figures.mjs';
import {
  clean,
  parseBlogSearchJson,
  parseBlogArchivesHtml,
} from '../scripts/fetch-writings.mjs';
import {
  normalizeMedal,
  isExplicitNoMedal,
  isFinalizedEndedCompetition,
} from '../scripts/fetch-kaggle.mjs';

test('fetch-publications: login surfaces detailed OpenReview JSON error', async () => {
  const fakeFetch = async () => ({
    ok: false,
    status: 400,
    json: async () => ({ name: 'Error', message: 'Invalid username or password' }),
  });
  await assert.rejects(
    () => login('user@example.com', 'bad', fakeFetch),
    /HTTP 400 \(Error: Invalid username or password\)/,
  );
});

test('fetch-publications: mergeOrcid enriches new works and dedupes existing titles', async () => {
  const merged = [{ id: 'd97Q8r7ZKZ', title: 'AlphaBench: Benchmarking LLMs' }];
  const orcidWorks = [
    { putCode: 1, title: 'AlphaBench: Benchmarking LLMs!', venue: 'ICLR 2026', year: 2026, url: '' },
    { putCode: 2, title: 'New Paper on Agents', venue: 'NeurIPS 2026', year: 2026, url: 'https://arxiv.org/abs/2601.00001' },
  ];
  const added = await mergeOrcid(merged, orcidWorks, async (putCode) => ({
    authors: ['Ho Tin Ko', 'Co Author'],
    abstract: `Detail for ${putCode}`,
    url: 'https://arxiv.org/abs/2601.00001',
  }));
  assert.equal(added, 1);
  assert.equal(merged.length, 2);
  assert.deepEqual(merged[1].authors, ['Ho Tin Ko', 'Co Author']);
  assert.equal(merged[1].abstract, 'Detail for 2');
});

test('fetch-publications: filterPublicAcceptedNotes blocks private and under-review submissions', () => {
  const notes = [
    { id: 'pub1', readers: ['everyone'], content: { venue: { value: 'ICLR 2026 Poster' }, venueid: { value: 'ICLR.cc/2026/Conference' } } },
    { id: 'rev1', readers: ['everyone'], content: { venue: { value: 'ICLR 2027 Conference Submission' }, venueid: { value: 'ICLR.cc/2027/Conference/Submission' } } },
    { id: 'priv1', readers: ['~Ho_Tin_Ko2'], content: { venue: { value: 'ICLR 2026 Poster' } } },
  ];
  const kept = filterPublicAcceptedNotes(notes, () => {});
  assert.deepEqual(kept.map((n) => n.id), ['pub1']);
});

test('fetch-publications: publicationsEqual ignores fetchedAt timestamp churn', () => {
  const a = [{ id: '1', title: 'A', fetchedAt: '2026-08-02T00:00:00.000Z' }];
  const b = [{ id: '1', title: 'A', fetchedAt: '2026-12-15T00:00:00.000Z' }];
  assert.equal(publicationsEqual(a, b), true);
});

test('fetch-paper-figures: skips existing and manual figures and resolves ORCID/arXiv/ACL PDFs', () => {
  const pubs = [
    { id: 'm1', openreviewUrl: 'https://aclanthology.org/2026.acl-demo.7/' },
    { id: 'a1', openreviewUrl: 'https://openreview.net/forum?id=a1' },
    { id: 'orcid-99', openreviewUrl: 'https://arxiv.org/abs/2601.12345' },
  ];
  const figuresMap = {
    m1: { source: 'manual', src: 'assets/papers/m1.png' },
    a1: { source: 'auto', src: 'assets/papers/a1.png' },
  };
  const pending = findPendingPublications(pubs, figuresMap, (p) => p === 'assets/papers/a1.png');
  assert.deepEqual(pending.map((p) => p.id), ['orcid-99']);

  const arxivCandidates = resolvePdfCandidates(pubs[2], null);
  assert.equal(arxivCandidates[0].url, 'https://arxiv.org/pdf/2601.12345.pdf');
  assert.equal(arxivCandidates[0].auth, false);

  const orcidOpenReview = resolvePdfCandidates({ id: 'orcid-42', openreviewUrl: 'https://openreview.net/forum?id=HAsDJJgLxR' }, null);
  assert.equal(orcidOpenReview[0].url, 'https://api2.openreview.net/pdf?id=HAsDJJgLxR');
  assert.equal(orcidOpenReview[0].auth, true);
});

test('fetch-writings: parses redesigned blog search.json and archives HTML cleanly', () => {
  assert.equal(clean('O(n^2) &#x3D; O(n^2) &amp; AI &#x2F; Quant'), 'O(n^2) = O(n^2) & AI / Quant');

  const jsonEntries = parseBlogSearchJson([
    {
      title: 'From Zero to Hero Quant and Trade',
      url: '/blog/2026/12/03/Trade and quant/From Zero to Hero Quant and Trade/',
      date: '2026-12-03',
      excerpt: 'From Zero to Hero Quant and Trade 从零到一 &amp; 量化交易',
    },
    {
      title: '',
      url: '/blog/2026/11/26/Leetcode/learning-state/phase0-foundations/',
      date: '2026-11-26',
      excerpt: 'Learning State checkpoint',
    },
  ]);
  assert.equal(jsonEntries.length, 1);
  assert.equal(jsonEntries[0].url, 'https://b143kc47.github.io/blog/2026/12/03/Trade%20and%20quant/From%20Zero%20to%20Hero%20Quant%20and%20Trade/');
  assert.equal(jsonEntries[0].desc, '从零到一 & 量化交易');

  const html = `
    <a class="row" href="/blog/2026/11/26/Leetcode/ROADMAP/">
      <span class="row-title">LeetCode 核心算法（AI &amp; Quant）</span>
      <span class="row-meta"><span>Leetcode</span><time>2026-11-26</time><span class="row-arrow">›</span></span>
    </a>
    <a class="row" href="/blog/2026/11/26/Leetcode/learning-state/phase0-foundations/">
      <span class="row-title">Untitled</span>
    </a>
    <a href="../2025/08/17/Notes/Legacy/">08-17 Legacy Post</a>
  `;
  const htmlEntries = parseBlogArchivesHtml(html);
  assert.equal(htmlEntries.length, 2);
  assert.equal(htmlEntries[0].title, 'LeetCode 核心算法（AI & Quant）');
  assert.equal(htmlEntries[0].date, '2026-11-26');
  assert.equal(htmlEntries[1].title, 'Legacy Post');
  assert.equal(htmlEntries[1].url, 'https://b143kc47.github.io/blog/2025/08/17/Notes/Legacy/');
});

test('fetch-kaggle: handles MEDAL_UNSPECIFIED and caches finalized ended competitions', () => {
  assert.equal(normalizeMedal('SILVER'), 'silver');
  assert.equal(normalizeMedal('MEDAL_UNSPECIFIED'), null);
  assert.equal(isExplicitNoMedal('MEDAL_UNSPECIFIED'), true);
  assert.equal(isExplicitNoMedal('MEDAL_TYPE_UNSPECIFIED'), true);
  assert.equal(isExplicitNoMedal('NONE'), true);
  assert.equal(isExplicitNoMedal(''), true);
  assert.equal(isExplicitNoMedal('PLATINUM'), false);

  const now = Date.parse('2026-12-15T00:00:00Z');
  const oldEnded = { deadline: '2026-09-01T00:00:00Z' };
  const recentEnded = { deadline: '2026-12-10T00:00:00Z' };
  const ongoing = { deadline: '2027-01-20T00:00:00Z' };
  const saved = { status: 'Ended', submissions: 10, rank: 100, privateRank: 50 };

  assert.equal(isFinalizedEndedCompetition(oldEnded, saved, now), true);
  assert.equal(isFinalizedEndedCompetition(oldEnded, saved, now, true), false);
  assert.equal(isFinalizedEndedCompetition(recentEnded, saved, now), false);
  assert.equal(isFinalizedEndedCompetition(ongoing, saved, now), false);
});

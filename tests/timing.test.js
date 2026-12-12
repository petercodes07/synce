import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseLyrics, subtitles, toSrt } from '../timing.js';

test('exports across minute rollover and caps an open end at track duration', () => {
  const cues = parseLyrics('Hello again', 'word', true);
  cues[0].start = 59_999;
  cues[1].start = 60_000;
  assert.equal(toSrt(subtitles(cues, 'cue', 60_200)),
    '1\n00:00:59,999 --> 00:01:00,000\nHello\n\n2\n00:01:00,000 --> 00:01:00,200\nagain\n');
});

test('line export keeps an explicit instrumental gap between words', () => {
  const cues = parseLyrics('One two three', 'word', true);
  Object.assign(cues[0], { start: 0, end: 200 });
  Object.assign(cues[1], { start: 200, end: 400 });
  Object.assign(cues[2], { start: 800, end: 1200 });
  assert.deepEqual(subtitles(cues, 'line', 2000).map(({ text, start, end }) => [text, start, end]),
    [['One two', 0, 400], ['three', 800, 1200]]);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseLyrics, remapTimings, subtitles, toSrt } from '../timing.js';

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

test('word corrections and appended lyrics retain every recorded timestamp', () => {
  const before = parseLyrics('Sha\nVidole vya miguu', 'word', true);
  const timings = before.map((cue, i) => ({ start: i * 200, end: (i + 1) * 200 }));
  const corrected = parseLyrics('SHAA\nVidole za miguu', 'word', true);
  assert.strictEqual(remapTimings(before, corrected, timings), timings);
  assert.strictEqual(remapTimings(corrected, parseLyrics('SHAA\nVidole za miguu tena', 'word', true), timings), timings);
});

test('insertion preserves the timed prefix and deletion preserves the surviving cues', () => {
  const before = parseLyrics('A B C', 'word', true);
  const timings = [{ start: 0, end: 200 }, { start: 200, end: 400 }, { start: 400, end: 600 }];
  assert.deepEqual(remapTimings(before, parseLyrics('A New B C', 'word', true), timings), timings.slice(0, 1));
  assert.deepEqual(remapTimings(before, parseLyrics('A C', 'word', true), timings), [timings[0], timings[2]]);
});

export function parseLyrics(lyrics, mode, punctuation) {
  return lyrics.split(/\r?\n/).flatMap((source, line) => {
    const text = (punctuation ? source : source.replace(/\p{P}/gu, '')).trim();
    if (!text) return [];
    const words = mode === 'line' ? [text] : text.split(/\s+/);
    return words.map(text => ({ text, line, start: null, end: null }));
  });
}

// Equal-length edits keep each cue's slot. With added cues, sync resumes at
// the first new slot because timings are stored as a continuous prefix.
export function remapTimings(previous, next, timings) {
  if (previous.length === next.length) return timings;
  let prefix = 0;
  while (prefix < Math.min(previous.length, next.length) &&
         previous[prefix].text === next[prefix].text) prefix++;
  if (prefix >= timings.length) return timings;

  let oldSuffix = previous.length;
  let newSuffix = next.length;
  while (oldSuffix > prefix && newSuffix > prefix &&
         previous[oldSuffix - 1].text === next[newSuffix - 1].text) {
    oldSuffix--;
    newSuffix--;
  }
  if (newSuffix === prefix) {
    return [...timings.slice(0, prefix), ...timings.slice(oldSuffix)];
  }
  return timings.slice(0, prefix);
}

export function cueEnd(cues, index, limit = Infinity) {
  const cue = cues[index];
  const next = cues[index + 1]?.start ?? Infinity;
  return Math.min(cue.end ?? (Number.isFinite(next) ? next : cue.start + 1200), next, limit);
}

export function timestamp(ms) {
  const parts = [Math.floor(ms / 3600000), Math.floor(ms / 60000) % 60, Math.floor(ms / 1000) % 60];
  return parts.map(value => String(value).padStart(2, '0')).join(':') + ',' + String(ms % 1000).padStart(3, '0');
}

export function subtitles(cues, grouping, limit) {
  const result = [];
  for (const [index, cue] of cues.entries()) {
    if (cue.start === null) break;
    const end = cueEnd(cues, index, limit);
    if (end <= cue.start) continue;
    const last = result.at(-1);
    if (grouping === 'line' && last?.line === cue.line && last.end === cue.start) {
      last.text += ' ' + cue.text;
      last.end = end;
    } else {
      result.push({ ...cue, end });
    }
  }
  return result;
}

export function toSrt(cues) {
  return cues.map((cue, index) =>
    `${index + 1}\n${timestamp(cue.start)} --> ${timestamp(cue.end)}\n${cue.text}\n`
  ).join('\n');
}

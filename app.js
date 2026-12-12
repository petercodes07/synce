import { parseLyrics, remapTimings, subtitles, toSrt, cueEnd, timestamp } from './timing.js';

const $ = id => document.getElementById(id);
const audio = $('audio');
const desktop = window.webkit?.messageHandlers?.synceDesktop;
const key = 'synce-project-v1';
const ratioSelect = $('preview-ratio');
const defaultRatio = ratioSelect.value;
const previewRatios = new Set(Array.from(ratioSelect.options, option => option.value));
const blank = () => ({ version: 1, lyrics: '', mode: 'word', punctuation: true, timings: [], track: '', demo: false, style: 'clean', ratio: defaultRatio });
function projectFrom(raw) {
  if (raw?.version !== 1 || typeof raw.lyrics !== 'string' || !Array.isArray(raw.timings)) throw Error('Invalid project');
  const mode = raw.mode === 'line' ? 'line' : 'word';
  const punctuation = raw.punctuation !== false;
  const count = parseLyrics(raw.lyrics, mode, punctuation).length;
  let previous = -1;
  for (const { start, end } of raw.timings) {
    if (!Number.isSafeInteger(start) || start <= previous || (end !== null && (!Number.isSafeInteger(end) || end <= start))) throw Error('Invalid cue');
    previous = start;
  }
  if (raw.timings.length > count || raw.timings.some((cue, i) => cue.end > (raw.timings[i + 1]?.start ?? Infinity))) throw Error('Overlapping cues');
  const ratio = previewRatios.has(raw.ratio) ? raw.ratio : defaultRatio;
  const draftLyrics = typeof raw.draftLyrics === 'string' ? raw.draftLyrics : undefined;
  return { version: 1, lyrics: raw.lyrics, draftLyrics, mode, punctuation, timings: raw.timings, track: typeof raw.track === 'string' ? raw.track : '', demo: raw.demo === true, style: ['clean','bold','serif'].includes(raw.style) ? raw.style : 'clean', ratio };
}

let project = blank();
try {
  const saved = localStorage.getItem(key);
  if (saved) project = projectFrom(JSON.parse(saved));
} catch {
  $('save-status').textContent = 'Local project unavailable';
}

let view = 'edit';
let cues = [];
let history = [];
let audioURL;
let peaks;
let audioJob = 0;
let toastTimer;
let confirmAction;
let lastCaption;
let frame;

function toast(message) {
  $('toast').textContent = message;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 3400);
}

function save() {
  try {
    localStorage.setItem(key, JSON.stringify(project));
    $('save-status').textContent = 'Saved on this device';
  } catch {
    $('save-status').textContent = 'Autosave unavailable';
  }
}

function confirmChange(title, message, action) {
  $('confirm-title').textContent = title;
  $('confirm-message').textContent = message;
  confirmAction = action;
  $('confirm-dialog').showModal();
}

$('confirm-cancel').onclick = () => $('confirm-dialog').close();
$('confirm-ok').onclick = () => {
  $('confirm-dialog').close();
  confirmAction?.();
};
$('confirm-dialog').addEventListener('close', () => { confirmAction = undefined; });

function render() {
  cues = parseLyrics(project.lyrics, project.mode, project.punctuation);
  project.timings.forEach((timing, i) => Object.assign(cues[i], timing));
  const size = project.timings.length;
  const noun = project.mode === 'word' ? 'word' : 'line';
  renderLyricsControls();
  $('progress').textContent = `${size} / ${cues.length}`;
  $('progress-fill').style.width = (cues.length ? 100 * size / cues.length : 0) + '%';
  $('sync-instruction').textContent = cues.length && size === cues.length
    ? 'All lyrics marked. Review or export your timings.'
    : `Play your track. Tap as you hear each ${noun}.`;
  $('tap-label').textContent = !cues.length || size < cues.length ? `Tap next ${noun}` : openCue() ? 'Finish last cue' : 'All lyrics synced';
  $('tap').disabled = !cues.length || !ready() || (size === cues.length && !openCue());
  $('end-cue').disabled = !ready() || !openCue();
  $('undo').disabled = !history.length && !size;
  $('reset').disabled = !size;
  for (const mode of ['word', 'line']) $('mode-' + mode).setAttribute('aria-pressed', mode === project.mode);
  if (view === 'sync') renderPrompter();
  if (view === 'timing') renderTimings();
  lastCaption = undefined;
  updatePlayer();
}

function currentLyrics() { return project.draftLyrics ?? project.lyrics; }

function renderLyricsControls() {
  const count = view === 'edit' && project.draftLyrics !== undefined
    ? parseLyrics(currentLyrics(), project.mode, project.punctuation).length
    : cues.length;
  const noun = project.mode === 'word' ? 'word' : 'line';
  $('cue-count').textContent = `${count} ${noun}${count === 1 ? '' : 's'}`;
  $('start').disabled = !count;
  $('start').textContent = project.timings.length ? 'Resume syncing' : 'Start syncing';
  $('clear-lyrics').disabled = !currentLyrics();
}

function showView(next, focus = false) {
  view = next;
  for (const name of ['edit', 'sync', 'timing']) {
    $('tab-' + name).setAttribute('aria-selected', name === view);
    $('tab-' + name).tabIndex = name === view ? 0 : -1;
    $(name + '-view').hidden = name !== view;
  }
  render();
  if (focus) (view === 'sync' && !$('tap').disabled ? $('tap') : $('tab-' + view)).focus();
}

function renderPrompter() {
  const box = $('teleprompter');
  const focusedIndex = box.contains(document.activeElement) ? document.activeElement.dataset.index : undefined;
  const fragment = document.createDocumentFragment();
  let group;
  let previousLine;
  let active;
  for (const [index, cue] of cues.entries()) {
    if (previousLine !== cue.line) {
      group = document.createElement('div');
      group.className = 'lyric-line';
      fragment.append(group);
      previousLine = cue.line;
    }
    const button = document.createElement('button');
    button.textContent = cue.text;
    button.dataset.index = index;
    if (cue.start !== null) {
      button.className = 'timed';
      button.title = 'Seek to ' + clock(cue.start);
      button.onclick = () => seekTo(cue.start / 1000);
    } else if (index === project.timings.length) {
      button.className = 'next';
      button.setAttribute('aria-current', 'step');
      active = button;
      button.onclick = tap;
    } else {
      button.disabled = true;
    }
    group.append(button);
  }
  box.replaceChildren(fragment);
  if (!cues.length) box.textContent = 'Add your lyrics in the Lyrics tab.';
  if (active) {
    const item = active.getBoundingClientRect();
    const viewport = box.getBoundingClientRect();
    if (item.bottom > viewport.bottom || item.top < viewport.top) {
      box.scrollTop += item.top - viewport.top - box.clientHeight / 3;
    }
  }
  if (focusedIndex !== undefined) box.querySelector(`[data-index="${focusedIndex}"]`)?.focus({ preventScroll: true });
}

function renderTimings() {
  const rows = document.createDocumentFragment();
  for (const [index, cue] of cues.entries()) {
    if (cue.start === null) break;
    const tr = document.createElement('tr');
    const lyric = tr.insertCell();
    lyric.textContent = cue.text;
    for (const field of ['start', 'end']) {
      const input = document.createElement('input');
      input.type = 'number';
      input.min = '0';
      input.step = '0.001';
      input.setAttribute('aria-label', `Cue ${index + 1} ${field} in seconds`);
      input.value = ((field === 'end' ? cueEnd(cues, index, durationMs()) : cue.start) / 1000).toFixed(3);
      input.onchange = () => {
        const time = Math.round(input.valueAsNumber * 1000);
        const lower = field === 'start' ? Math.max(0, (cues[index - 1]?.start ?? -1) + 1, cues[index - 1]?.end ?? 0) : cue.start + 1;
        const next = cues[index + 1]?.start ?? Infinity;
        const upper = field === 'start'
          ? Math.min(next - 1, (cue.end ?? Infinity) - 1, durationMs() - 1)
          : Math.min(next, durationMs());
        if (!Number.isSafeInteger(time) || time < lower || time > upper) {
          toast('This time must fit between the neighboring cues and within the track.');
          input.value = ((field === 'end' ? cueEnd(cues, index, durationMs()) : cue.start) / 1000).toFixed(3);
          return;
        }
        remember();
        project.timings[index][field] = time;
        save();
        render();
        $('timing-rows').rows[index]?.cells[field === 'start' ? 1 : 2].firstElementChild.focus();
      };
      tr.insertCell().append(input);
    }
    rows.append(tr);
  }
  $('timing-rows').replaceChildren(rows);
  $('timing-empty').hidden = project.timings.length > 0;
}

function remember(playhead = audio.currentTime) {
  history.push({ timings: project.timings.map(cue => ({ ...cue })), playhead });
  if (history.length > 100) history.shift();
}
function openCue() { return project.timings.at(-1)?.end === null; }
function ready() { return Boolean(audioURL && Number.isFinite(audio.duration) && audio.duration > 0 && audio.readyState >= 1 && !audio.error); }
function durationMs() { return ready() ? Math.floor(audio.duration * 1000) : Infinity; }
function tap() {
  if (!ready()) return toast('Upload a track before syncing.');
  if (!cues.length) return toast('Add lyrics first.');
  if (project.timings.length === cues.length) {
    if (openCue()) finishCue();
    return;
  }
  const time = Math.floor(audio.currentTime * 1000);
  const previous = project.timings.at(-1);
  if (time >= durationMs()) return toast('Move the playhead before the end of the track.');
  if (previous && (time <= previous.start || time < previous.end)) return toast('Move the playhead past the previous cue before tapping.');
  remember(Math.max(0, time / 1000 - 0.5));
  if (openCue()) previous.end = time;
  project.timings.push({ start: time, end: null });
  save();
  render();
}
function finishCue() {
  if (!ready() || !openCue()) return;
  const cue = project.timings.at(-1);
  const end = Math.min(durationMs(), Math.floor(audio.currentTime * 1000));
  if (end <= cue.start) return toast('Play or seek past the start of this cue.');
  remember(Math.max(0, end / 1000 - 0.5));
  cue.end = end;
  save();
  render();
}
$('tap').onclick = tap;
$('end-cue').onclick = finishCue;
$('undo').onclick = () => {
  const step = history.pop();
  let playhead;
  if (step) {
    project.timings = step.timings;
    playhead = step.playhead;
  } else {
    const last = project.timings.pop();
    if (!last) return;
    const prev = project.timings.at(-1);
    if (prev?.end === last.start) prev.end = null;
    playhead = Math.max(0, last.start / 1000 - 0.5);
  }
  seekTo(playhead);
  save();
  render();
  if (!$('tap').disabled) $('tap').focus({ preventScroll: true });
};
$('reset').onclick = () => confirmChange('Reset timings?', 'This clears all cue times and keeps your lyrics and audio.', () => {
  remember();
  project.timings = [];
  seekTo(0);
  save();
  render();
});

function editProject(field, value) {
  if (project[field] === value) return;
  const apply = () => {
    project[field] = value;
    history = [];
    project.timings = [];
    fillInputs();
    save();
    render();
  };
  if (project.timings.length) {
    fillInputs();
    confirmChange('Edit lyrics setup?', 'This change clears the current timings. Save a project copy first if you want to keep them.', apply);
  } else {
    apply();
  }
}

function applyLyrics(then) {
  if (project.draftLyrics === undefined) return then();
  const lyrics = project.draftLyrics;
  const next = parseLyrics(lyrics, project.mode, project.punctuation);
  const timings = remapTimings(cues, next, project.timings);
  const lost = project.timings.length - timings.length;
  const apply = () => {
    if (timings !== project.timings || next.length < cues.length) history = [];
    project.lyrics = lyrics;
    delete project.draftLyrics;
    project.timings = timings;
    save();
    render();
    then();
  };
  if (lost) {
    confirmChange('Apply lyric changes?', `This edit removes ${lost} ${lost === 1 ? 'cue timing' : 'cue timings'}. ${timings.length} will be kept.`, apply);
  } else {
    apply();
  }
}

function fillInputs() {
  if ($('lyrics').value !== currentLyrics()) $('lyrics').value = currentLyrics();
  $('punctuation').checked = project.punctuation;
  $('caption-style').value = project.style;
  $('caption').dataset.style = project.style;
  ratioSelect.value = project.ratio;
  $('preview-frame').dataset.ratio = project.ratio;
}
$('lyrics').addEventListener('input', event => {
  project.draftLyrics = event.target.value === project.lyrics ? undefined : event.target.value;
  save();
  renderLyricsControls();
});
$('clear-lyrics').onclick = () => {
  const clear = () => {
    delete project.draftLyrics;
    project.lyrics = '';
    project.timings = [];
    history = [];
    fillInputs();
    save();
    render();
  };
  if (project.timings.length) confirmChange('Clear lyrics?', 'This also clears their timings.', clear);
  else clear();
};
$('punctuation').onchange = event => editProject('punctuation', event.target.checked);
for (const mode of ['word', 'line']) $('mode-' + mode).onclick = () => editProject('mode', mode);
const tabs = ['edit', 'sync', 'timing'];
function switchView(next, focus = false) {
  const open = () => showView(next, focus);
  if (next === 'edit') open();
  else applyLyrics(open);
}
for (const name of tabs) {
  const tab = $('tab-' + name);
  tab.onclick = () => switchView(name);
  tab.onkeydown = event => {
    let index = tabs.indexOf(name);
    if (event.key === 'ArrowRight') index++;
    else if (event.key === 'ArrowLeft') index--;
    else if (event.key === 'Home') index = 0;
    else if (event.key === 'End') index = tabs.length - 1;
    else return;
    event.preventDefault();
    const next = tabs[(index + tabs.length) % tabs.length];
    if (next === 'edit') showView(next, true);
    else applyLyrics(() => {
      showView(next);
      $('tab-' + next).focus();
    });
  };
}
$('start').onclick = () => {
  applyLyrics(() => {
    showView('sync', true);
    if (!ready()) toast('Upload audio to start tapping.');
  });
};
$('caption-style').onchange = event => {
  project.style = event.target.value;
  fillInputs();
  save();
};
ratioSelect.onchange = () => {
  project.ratio = ratioSelect.value;
  fillInputs();
  save();
};

function clock(ms) { return timestamp(Math.max(0, Math.floor(ms))).replace(/^00:/, '').replace(',', '.').slice(0, -1); }
function seekTo(seconds) {
  if (ready()) audio.currentTime = Math.max(0, Math.min(audio.duration, seconds));
  updatePlayer();
}
async function togglePlayback() {
  if (!ready()) return toast('Upload or reconnect an audio file first.');
  if (!audio.paused) audio.pause();
  else {
    try { await audio.play(); }
    catch { toast('Playback could not start. Try loading the audio again.'); }
  }
}
$('play').onclick = () => {
  const starting = audio.paused;
  togglePlayback();
  if (starting && view === 'sync' && !$('tap').disabled) {
    $('tap').focus({ preventScroll: true });
  }
};
$('rewind').onclick = () => seekTo(audio.currentTime - 3);
$('forward').onclick = () => seekTo(audio.currentTime + 3);
$('seek').oninput = event => seekTo(audio.duration * Number(event.target.value) / 1000);
$('speed').onchange = event => { audio.playbackRate = Number(event.target.value); };
document.addEventListener('keydown', event => {
  if (event.repeat || event.ctrlKey || event.metaKey || event.altKey || document.querySelector('dialog[open]') ||
      event.target.closest('input, textarea, select, [contenteditable]')) return;
  if (event.code === 'KeyP') {
    event.preventDefault();
    togglePlayback();
  } else if (event.code === 'KeyE' && view === 'sync') {
    event.preventDefault();
    finishCue();
  } else if (event.code === 'Space' && view === 'sync' && !event.target.closest('button:not(#tap), a, summary')) {
    event.preventDefault();
    tap();
  }
});

function updatePlayer() {
  const ms = Math.floor(audio.currentTime * 1000);
  const duration = durationMs();
  const fraction = Number.isFinite(duration) && duration > 0 ? Math.min(1, ms / duration) : 0;
  $('current-time').textContent = clock(ms);
  $('preview-time').textContent = clock(ms).split('.')[0];
  $('seek').value = Math.round(fraction * 1000);
  $('playhead').style.left = (fraction * 100) + '%';
  if (peaks) drawWave(fraction);
  const placeholder = !project.timings.length && !(cues.length && view === 'sync');
  let caption = 'Your lyrics here';
  if (!placeholder) {
    const index = cues.findIndex((cue, i) => cue.start !== null && ms >= cue.start && ms < cueEnd(cues, i, duration));
    caption = index < 0 ? '' : cues[index].text;
  }
  if (caption !== lastCaption) {
    $('caption').textContent = caption;
    lastCaption = caption;
  }
  $('caption').classList.toggle('is-placeholder', placeholder);
}

function drawWave(fraction = 0) {
  const canvas = $('waveform');
  const scale = window.devicePixelRatio || 1;
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (canvas.width !== Math.round(width * scale) || canvas.height !== Math.round(height * scale)) {
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.clearRect(0, 0, width, height);
  if (!peaks) return;
  for (let x = 0; x < width; x += 4) {
    const peak = peaks[Math.floor(x / width * peaks.length)];
    const amplitude = Math.max(2, peak * (height - 10));
    ctx.fillStyle = x < width * fraction ? '#f2a9ce' : '#9d7abf';
    ctx.fillRect(x, (height - amplitude) / 2, 2, amplitude);
  }
}
new ResizeObserver(updatePlayer).observe($('waveform'));
function animate() {
  updatePlayer();
  if (!audio.paused) frame = requestAnimationFrame(animate);
}
audio.onplay = () => {
  $('play').textContent = 'Ⅱ';
  $('play').setAttribute('aria-label', 'Pause audio');
  cancelAnimationFrame(frame);
  animate();
};
audio.onpause = () => {
  cancelAnimationFrame(frame);
  $('play').textContent = '▶';
  $('play').setAttribute('aria-label', 'Play audio');
  updatePlayer();
};
audio.ontimeupdate = updatePlayer;
audio.onended = () => {
  if (openCue() && project.timings.length === cues.length) finishCue();
};
audio.onloadedmetadata = () => {
  if (!ready()) return;
  $('seek').disabled = false;
  $('duration').textContent = clock(durationMs());
  $('ruler-mid').textContent = clock(durationMs() / 2).split('.')[0];
  $('ruler-end').textContent = clock(durationMs()).split('.')[0];
  audio.playbackRate = Number($('speed').value);
  render();
};
audio.onerror = () => {
  $('track-detail').textContent = 'Try an MP3, WAV, M4A, or another supported audio file.';
  $('wave-empty').textContent = 'Audio could not be opened';
  $('wave-empty').hidden = false;
  $('seek').disabled = true;
  render();
};

function setTrack(file) {
  const job = ++audioJob;
  audio.pause();
  audio.removeAttribute('src');
  audio.load();
  if (audioURL) URL.revokeObjectURL(audioURL);
  audioURL = undefined;
  peaks = undefined;
  $('seek').disabled = true;
  $('duration').textContent = '00:00.00';
  $('ruler-mid').textContent = $('ruler-end').textContent = '—';
  $('track-name').textContent = project.track || 'Audio';
  $('track-detail').textContent = file ? (project.demo ? '120 BPM' : '') :
    project.track ? 'Reconnect this file to continue syncing' : 'Drop audio anywhere';
  $('upload-label').textContent = file ? 'Replace audio' : project.track ? 'Reconnect audio' : 'Add audio';
  $('track-controls').hidden = !file;
  $('wave-empty').textContent = file ? 'Reading waveform…' : 'Your waveform will appear here';
  $('wave-empty').hidden = false;
  drawWave();
  if (file) {
    audioURL = URL.createObjectURL(file);
    audio.src = audioURL;
    decodeWave(file, job);
  }
  render();
}

async function decodeWave(file, job) {
  let context;
  try {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    context = new AudioContext();
    const buffer = await context.decodeAudioData(await file.arrayBuffer());
    if (job !== audioJob) return;
    const values = new Float32Array(900);
    for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
      const samples = buffer.getChannelData(channel);
      for (let index = 0; index < samples.length; index++) {
        const bucket = Math.floor(index / samples.length * values.length);
        values[bucket] = Math.max(values[bucket], Math.abs(samples[index]));
      }
    }
    const maximum = Math.max(0.15, ...values);
    peaks = values.map(value => value / maximum);
    $('wave-empty').hidden = true;
    updatePlayer();
  } catch {
    if (job === audioJob && !audio.error) $('wave-empty').textContent = 'Waveform unavailable · use the timeline to seek';
  } finally {
    if (context) await context.close().catch(() => {});
  }
}

function upload(file) {
  if (!file) return;
  const reconnecting = !audioURL && file.name === project.track && !project.demo;
  const apply = () => {
    if (!reconnecting) {
      project.timings = [];
      history = [];
    }
    project.track = file.name;
    project.demo = false;
    setTrack(file);
    save();
  };
  if (project.timings.length && !reconnecting) {
    confirmChange('Replace audio?', 'Replacing this track clears its timings and keeps the lyrics.', apply);
  } else {
    apply();
  }
}
$('audio-file').onchange = event => {
  const file = event.target.files[0];
  event.target.value = '';
  upload(file);
};
let dragTimeout;
function clearFileDrop() {
  clearTimeout(dragTimeout);
  $('file-drop').hidden = true;
}

function showFileDrop(event) {
  if (!event.dataTransfer?.types.includes('Files')) return;
  event.preventDefault();
  const canDrop = !$('confirm-dialog').open;
  event.dataTransfer.dropEffect = canDrop ? 'copy' : 'none';
  $('file-drop').hidden = !canDrop;
  clearTimeout(dragTimeout);
  dragTimeout = setTimeout(clearFileDrop, 450);
}

window.addEventListener('dragenter', showFileDrop);
window.addEventListener('dragover', showFileDrop);
window.addEventListener('dragleave', event => {
  if (!event.relatedTarget && (event.clientX <= 0 || event.clientY <= 0 ||
      event.clientX >= innerWidth || event.clientY >= innerHeight)) clearFileDrop();
});
window.addEventListener('blur', clearFileDrop);
window.addEventListener('drop', event => {
  if (!event.dataTransfer?.types.includes('Files')) return;
  event.preventDefault();
  clearFileDrop();
  if ($('confirm-dialog').open) return;
  const [file, extra] = event.dataTransfer.files;
  if (!file) return;
  if (extra) return toast('Drop one audio file at a time.');
  if (!file.type.startsWith('audio/') && !/\.(mp3|m4a|aac|wav|wave|flac|ogg|oga|opus|aif|aiff|caf|webm|mp4|wma|m4b|mid|midi|amr)$/i.test(file.name)) {
    return toast('Drop an audio file such as an MP3, WAV, or M4A.');
  }
  if ($('export-dialog').open) $('export-dialog').close();
  upload(file);
});

function demoBeat() {
  const rate = 22050;
  const duration = 12;
  const samples = rate * duration;
  const data = new DataView(new ArrayBuffer(44 + samples * 2));
  const write = (offset, value) => [...value].forEach((char, i) => data.setUint8(offset + i, char.charCodeAt(0)));
  write(0, 'RIFF');
  data.setUint32(4, data.byteLength - 8, true);
  write(8, 'WAVE');
  write(12, 'fmt ');
  data.setUint32(16, 16, true);
  data.setUint16(20, 1, true);
  data.setUint16(22, 1, true);
  data.setUint32(24, rate, true);
  data.setUint32(28, rate * 2, true);
  data.setUint16(32, 2, true);
  data.setUint16(34, 16, true);
  write(36, 'data');
  data.setUint32(40, samples * 2, true);
  for (let index = 0; index < samples; index++) {
    const t = index / rate;
    const beat = t % 0.5;
    const kick = Math.sin(2 * Math.PI * 74 * beat) * Math.exp(-beat * 33) * 0.48;
    const click = Math.sin(2 * Math.PI * 1100 * beat) * Math.exp(-beat * 210) * 0.13;
    const pad = Math.sin(2 * Math.PI * 110 * t) * 0.095 * (1 - Math.exp(-beat * 12));
    data.setInt16(44 + index * 2, (kick + click + pad) * 32767, true);
  }
  return new Blob([data.buffer], { type: 'audio/wav' });
}

function replaceProject(next, tab) {
  project = next;
  history = [];
  fillInputs();
  setTrack(project.demo ? demoBeat() : null);
  showView(tab);
  save();
}
$('demo').onclick = () => {
  const apply = () => {
    const next = { ...blank(), mode: project.mode, demo: true, track: 'Practice beat', lyrics: 'A little rhythm\nA lot of feeling\nTake it slow\nThen let it go' };
    replaceProject(next, 'sync');
    toast('Play the beat and tap each lyric in time.');
  };
  if (currentLyrics() || project.lyrics || project.track) confirmChange('Open the demo?', 'The practice project replaces the current workspace. Save a project copy first to keep it.', apply);
  else apply();
};

function download(name, value, type) {
  const url = URL.createObjectURL(new Blob([value], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}
async function saveFile(name, value, type) {
  if (!desktop) {
    download(name, value, type);
    return true;
  }
  try {
    return await desktop.postMessage({ action: 'save', name, value });
  } catch {
    toast('Could not save the file. Choose another location and try again.');
    return false;
  }
}
function filename(value, fallback) {
  return value.trim().replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').replace(/^[.]+|[. ]+$/g, '') || fallback;
}
$('save-project').onclick = async () => {
  const stem = filename(project.track.replace(/\.[^.]+$/, ''), 'synce');
  if (await saveFile(stem + '.synce.json', JSON.stringify(project, null, 2), 'application/json')) {
    toast('Project file saved. Keep your original audio nearby.');
  }
};
$('open-project').onclick = () => $('project-file').click();
$('project-file').onchange = async event => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  try {
    const next = projectFrom(JSON.parse(await file.text()));
    const apply = () => replaceProject(next, next.draftLyrics === undefined && next.timings.length ? 'sync' : 'edit');
    if (currentLyrics() || project.lyrics || project.track) confirmChange('Open another project?', 'This replaces the project in your current workspace.', apply);
    else apply();
  } catch {
    toast('Choose a valid Synce project file.');
  }
};

function renderExport() {
  const output = subtitles(cues, $('export-group').value, durationMs());
  $('srt-preview').value = toSrt(output);
  const total = project.timings.length;
  $('export-status').textContent = output.length
    ? `${output.length} subtitle ${output.length === 1 ? 'cue' : 'cues'} · ${total} of ${cues.length} ${project.mode === 'word' ? 'words' : 'lines'} marked`
    : 'Sync at least one lyric to export subtitles.';
  $('download-srt').disabled = $('copy-srt').disabled = !output.length;
  $('export-group').disabled = project.mode === 'line';
}
$('export-open').onclick = () => applyLyrics(() => {
  const stem = filename(project.track.replace(/\.[^.]+$/, ''), 'synce-lyrics');
  $('export-name').value = stem;
  if (project.mode === 'line') $('export-group').value = 'cue';
  renderExport();
  $('export-dialog').showModal();
});
$('export-group').onchange = renderExport;
$('download-srt').onclick = async () => {
  const name = filename($('export-name').value.replace(/\.srt$/i, ''), 'synce-lyrics');
  await saveFile(name + '.srt', $('srt-preview').value, 'text/plain;charset=utf-8');
};
$('copy-srt').onclick = async () => {
  try {
    const value = $('srt-preview').value;
    if (desktop) {
      if (!await desktop.postMessage({ action: 'copy', value })) throw Error('Copy failed');
    } else {
      await navigator.clipboard.writeText(value);
    }
    toast('SRT copied.');
  } catch {
    $('srt-preview').focus();
    $('srt-preview').select();
    $('export-status').textContent = 'Press your copy shortcut to copy the selected SRT.';
  }
};
for (const button of document.querySelectorAll('[data-close]')) button.onclick = () => $(button.dataset.close).close();

const projectMenu = $('project-menu');
const projectSummary = projectMenu.querySelector('summary');
projectMenu.addEventListener('click', event => {
  if (event.target.closest('button')) {
    projectMenu.open = false;
    projectSummary.focus();
  }
}, true);
document.addEventListener('click', event => {
  if (!projectMenu.contains(event.target)) projectMenu.open = false;
});
projectMenu.addEventListener('keydown', event => {
  if (event.key === 'Escape' && projectMenu.open) {
    projectMenu.open = false;
    projectSummary.focus();
  }
});

if (desktop) $('download-srt').textContent = 'Save .srt';
fillInputs();
setTrack(project.demo ? demoBeat() : null);
showView(project.draftLyrics === undefined && project.timings.length ? 'sync' : 'edit');

let subtitleData = [
  { id: 1, text: "This is a clean replication draft line one.", start: null, end: null },
  { id: 2, text: "This is a secondary sentence blocks representation line two.", start: null, end: null },
  { id: 3, text: "Type whatever your project demands right inside this structural pane.", start: null, end: null }
];

let activeSyncPointer = 0;
let currentDashMode = 'type'; 
let activeZone = 'bottom';

const PIXELS_PER_SECOND = 120; 
const CPS_CONSTANT = 15; 
const AUTO_BREAK_LIMIT = 42; 
const MAX_CHARS = 60;
const MIN_BLOCK_DURATION = 1.0;
const MAX_BLOCK_DURATION = 5.0;

let videoElement = null;
let mediaTimelineDuration = 90;
let playbackSpeed = 1.0;
let movingStrip, globalHiddenInput;
let wavesurferInstance = null;
let isWaveformVisible = false;
let seekBar, volumeBar, muteBtn, currentTimeDisplay, timeLeftDisplay;
let activeDrag = null; 

let historyStack = [];
const MAX_HISTORY = 50;
let lastSaveTime = 0;
let lastScrolledPointer = -1; 

// EXPORT MENU LOGIC
function toggleExportMenu() { document.getElementById("export-menu").classList.toggle("show"); }
window.onclick = function(event) {
    if (!event.target.matches('.export-btn')) {
        const dropdowns = document.getElementsByClassName("dropdown-content");
        for (let i = 0; i < dropdowns.length; i++) {
            if (dropdowns[i].classList.contains('show')) dropdowns[i].classList.remove('show');
        }
    }
}
function triggerToast(message) {
    const toast = document.getElementById('system-toast');
    toast.innerText = message;
    toast.classList.remove('hidden');
    setTimeout(() => { toast.classList.add('hidden'); }, 3000);
}

function saveState(force = true) {
  const now = Date.now();
  if (!force && now - lastSaveTime < 400) return;
  historyStack.push(JSON.parse(JSON.stringify(subtitleData)));
  if (historyStack.length > MAX_HISTORY) historyStack.shift();
  lastSaveTime = now;
}

function performUndo() {
  if (historyStack.length > 0) {
    subtitleData = historyStack.pop();
    const masterTa = document.getElementById('master-textarea');
    if (masterTa) masterTa.value = subtitleData.map(b => b.text).join('\n');
    renderMasterLayoutDecks();
    if (videoElement) updateGlobalUIComponents(videoElement.currentTime);
  }
}

function centerCardInDeck(targetIndex) {
    const deck = document.getElementById(`${currentDashMode}-cards-container`);
    if (!deck) return;
    const engine = document.getElementById('master-editor-engine');
    const cards = engine ? engine.querySelectorAll('.subtitle-card-wrapper') : [];
    const safeIndex = Math.max(0, Math.min(targetIndex, subtitleData.length - 1));
    
    if (cards[safeIndex]) {
        const card = cards[safeIndex];
        let targetTop = card.offsetTop - (deck.clientHeight / 2) + (card.clientHeight / 2);
        if (currentDashMode === 'sync') targetTop += card.clientHeight;
        deck.scrollTo({ top: targetTop, behavior: 'smooth' });
    }
}

function initializeWorkspace() {
  const shield = document.getElementById('import-screen');
  if (shield) shield.classList.add('hidden');

  movingStrip = document.getElementById('moving-strip-rail');
  globalHiddenInput = document.getElementById('hidden-media-input');
  videoElement = document.getElementById('type-core-video');
  const redundantVideo = document.getElementById('sync-core-video');
  if (redundantVideo) redundantVideo.remove();

  seekBar = document.getElementById('seek-bar');
  volumeBar = document.getElementById('volume-bar');
  muteBtn = document.getElementById('mute-btn');
  currentTimeDisplay = document.getElementById('current-time-display');
  timeLeftDisplay = document.getElementById('time-left-display');

  document.querySelectorAll('.cards-scroll-deck').forEach(deck => {
      deck.style.overflowY = 'scroll';
      deck.style.scrollBehavior = 'smooth';
  });

  const masterTa = document.getElementById('master-textarea');
  if (masterTa) {
      // Map Shift+Enter character separator
      masterTa.value = subtitleData.map(b => b.text).join('\n');
      
      // RESTORED: Shift+Enter inserts the visual line break separator ' / '
      masterTa.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' && e.shiftKey) {
              e.preventDefault();
              saveState();
              const start = masterTa.selectionStart;
              const end = masterTa.selectionEnd;
              const val = masterTa.value;
              masterTa.value = val.substring(0, start) + '\u2028' + val.substring(end);
              masterTa.selectionStart = masterTa.selectionEnd = start + 1;
              masterTa.dispatchEvent(new Event('input')); 
          }
      });

      masterTa.addEventListener('input', (e) => {
          saveState(false);
          const lines = e.target.value.split('\n');
          subtitleData = lines.map((text, idx) => {
              const existing = subtitleData[idx] || { start: null, end: null };
              return { id: idx + 1, text: text, start: existing.start, end: existing.end };
          });
          renderMasterLayoutDecks();
      });
  }

  generateTimelineStaticTicks();
  renderMasterLayoutDecks();
  
  document.addEventListener('mousedown', (e) => {
    activeZone = (e.target.closest('.adjustable-video-panel') || e.target.closest('.top-nav')) ? 'top' : 'bottom';
  });

  window.addEventListener('mousemove', handleGlobalMouseDrag);
  window.addEventListener('mouseup', () => { activeDrag = null; });

  requestAnimationFrame(function loop() {
    if (videoElement) updateGlobalUIComponents(videoElement.currentTime);
    requestAnimationFrame(loop);
  });
}

function triggerNativeBrowserPicker() { if (globalHiddenInput) globalHiddenInput.click(); }

function handleIncomingMediaStream(inputNode) {
  const targetFile = inputNode.files[0];
  if (!targetFile) return;
  const continuousURL = URL.createObjectURL(targetFile);
  
  if (videoElement) {
      videoElement.src = continuousURL;
      videoElement.muted = false; 
      videoElement.volume = 1.0;
      videoElement.onloadedmetadata = () => { 
        mediaTimelineDuration = videoElement.duration; 
        if (seekBar) seekBar.max = mediaTimelineDuration;
        generateTimelineStaticTicks(); 
        
        const waveContainer = document.getElementById('waveform-container');
        if (waveContainer) waveContainer.style.width = `${mediaTimelineDuration * PIXELS_PER_SECOND}px`;
        
        if (!wavesurferInstance) {
          wavesurferInstance = WaveSurfer.create({
            container: '#waveform-container',
            waveColor: 'rgba(0, 255, 204, 0.9)', 
            progressColor: 'transparent',
            cursorWidth: 0,
            barWidth: 2,
            height: 140,
            interact: false 
          });
        }
        wavesurferInstance.load(continuousURL);
      };
  }
  const typeHud = document.getElementById('type-upload-hud');
  const syncHud = document.getElementById('sync-upload-hud');
  if (typeHud) typeHud.classList.add('hidden');
  if (syncHud) syncHud.classList.add('hidden');
}

function formatPlayerTime(seconds) {
    if (isNaN(seconds)) return "00:00";
    const m = Math.floor(seconds / 60).toString().padStart(2, '0');
    const s = Math.floor(seconds % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
}
function toggleMute() {
    if (!videoElement) return;
    videoElement.muted = !videoElement.muted;
    updateMuteIcon();
}
function updateMuteIcon() {
    if (!videoElement || !muteBtn) return;
    if (videoElement.muted || videoElement.volume === 0) muteBtn.innerText = '🔇';
    else if (videoElement.volume < 0.5) muteBtn.innerText = '🔉';
    else muteBtn.innerText = '🔊';
}
function toggleWaveform() {
  const waveContainer = document.getElementById('waveform-container');
  if (!waveContainer) return;
  isWaveformVisible = !isWaveformVisible;
  isWaveformVisible ? waveContainer.classList.remove('hidden') : waveContainer.classList.add('hidden');
}
function togglePlayback() {
  if (!videoElement || !videoElement.src) return;
  videoElement.paused ? videoElement.play().catch(err => console.log(err)) : videoElement.pause();
}
function setSpeed(newSpeed) {
  playbackSpeed = newSpeed;
  if (videoElement) videoElement.playbackRate = playbackSpeed;
  const indicator = document.getElementById('speed-indicator');
  if (indicator) indicator.value = playbackSpeed;
}
function adjustPlaybackSpeed(delta) { setSpeed(Math.max(0.5, Math.min(2.0, playbackSpeed + delta))); }

function initDragResize(e, mode) {
  e.preventDefault();
  const panel = document.getElementById(`${mode}-panel-media`);
  if (!panel) return;
  const startHeight = panel.offsetHeight;
  const startY = e.clientY;
  function doDrag(moveEvent) {
    const calcHeight = mode === 'type' ? startHeight - (moveEvent.clientY - startY) : startHeight + (moveEvent.clientY - startY);
    panel.style.height = `${Math.max(80, calcHeight)}px`;
  }
  function stopDrag() { window.removeEventListener('mousemove', doDrag); window.removeEventListener('mouseup', stopDrag); }
  window.addEventListener('mousemove', doDrag); window.addEventListener('mouseup', stopDrag);
}

function generateTimelineStaticTicks() {
  if (!movingStrip) return;
  const waveContainer = document.getElementById('waveform-container');
  movingStrip.innerHTML = '';
  if (waveContainer) movingStrip.appendChild(waveContainer);

  for (let i = 0; i <= mediaTimelineDuration; i++) {
    const tick = document.createElement('div');
    tick.className = 'timeline-second-tick';
    tick.style.left = `${i * PIXELS_PER_SECOND}px`;
    tick.innerText = `${i}s`;
    movingStrip.appendChild(tick);
  }
  renderMovingTimelineBlockNodes();
}

function formatSubtitleDisplay(text) {
    if (!text) return "";
    if (text.includes(' / ')) return text.split(' / ').join('\n');
    if (text.length > AUTO_BREAK_LIMIT) {
        const mid = Math.floor(text.length / 2);
        let split = text.lastIndexOf(' ', mid);
        if (split === -1) split = mid;
        return text.substring(0, split).trim() + '\n' + text.substring(split + 1).trim();
    }
    return text;
}

function renderMasterLayoutDecks() {
  const bg = document.getElementById('cards-bg-layer');
  const hl = document.getElementById('text-highlighter');
  if (!bg || !hl) return;

  bg.innerHTML = subtitleData.map((b, i) => `
    <div class="subtitle-card-wrapper"><div class="subtitle-card">
      <div class="card-meta"><span>LINE #${b.id}</span><span class="card-stamp">${b.start !== null ? b.start.toFixed(1)+'s' : '--'}</span></div>
      <div class="card-body-placeholder"></div>
    </div></div>`).join('');
  
  hl.innerHTML = subtitleData.map(b => `<div class="highlighter-line ${b.text.length > MAX_CHARS ? 'limit-exceeded' : ''}">${(b.text || '').replace(/[<>&]/g, s => ({'<':'&lt;','>':'&gt;','&':'&amp;'}[s])).replace(/\u2028/g, '\n') || '&#8203;'}</div>`).join('');
  
  const engine = document.getElementById('master-editor-engine');
  if (engine) engine.style.height = `${subtitleData.length * 102}px`;
  
  renderMovingTimelineBlockNodes();
}

function renderMovingTimelineBlockNodes() {
  if (currentDashMode !== 'sync' || !movingStrip) return;
  document.querySelectorAll('.timeline-block-card-node').forEach(node => node.remove());

  subtitleData.forEach((block, index) => {
    if (block.start === null) return;
    const node = document.createElement('div');
    node.className = 'timeline-block-card-node'; 
    node.id = `timeline-node-${block.id}`;
    node.style.left = `${block.start * PIXELS_PER_SECOND}px`;
    node.style.width = `${(block.end - block.start) * PIXELS_PER_SECOND}px`;
    node.onmousedown = (e) => { if (!e.target.classList.contains('block-handle')) startMouseDrag(e, index, 'center'); };
    
    node.innerHTML = `<span class="node-text">${block.text}</span>
        <div class="block-handle handle-left" onmousedown="startMouseDrag(event, ${index}, 'left')"></div>
        <div class="block-handle handle-right" onmousedown="startMouseDrag(event, ${index}, 'right')"></div>`;
    movingStrip.appendChild(node);
  });
}

function startMouseDrag(e, blockIndex, edge) {
    e.stopPropagation(); e.preventDefault(); saveState(true);
    activeDrag = { blockIndex, block: subtitleData[blockIndex], edge, startX: e.clientX, origStart: subtitleData[blockIndex].start, origEnd: subtitleData[blockIndex].end };
}

function handleGlobalMouseDrag(e) {
    if (!activeDrag) return;
    const deltaTime = (e.clientX - activeDrag.startX) / PIXELS_PER_SECOND;
    const b = activeDrag.block;
    const prev = activeDrag.blockIndex > 0 ? subtitleData[activeDrag.blockIndex - 1] : null;
    const next = activeDrag.blockIndex < subtitleData.length - 1 ? subtitleData[activeDrag.blockIndex + 1] : null;

    if (activeDrag.edge === 'left') b.start = Math.max(prev && prev.start !== null ? prev.end : 0, Math.min(activeDrag.origStart + deltaTime, activeDrag.origEnd - MIN_BLOCK_DURATION));
    else if (activeDrag.edge === 'right') b.end = Math.max(b.start + MIN_BLOCK_DURATION, Math.min(activeDrag.origEnd + deltaTime, next && next.start !== null ? next.start : activeDrag.origStart + MAX_BLOCK_DURATION));
    else if (activeDrag.edge === 'center') {
        const dur = activeDrag.origEnd - activeDrag.origStart;
        b.start = Math.max(prev && prev.start !== null ? prev.end : 0, Math.min(activeDrag.origStart + deltaTime, next && next.start !== null ? next.start - dur : Infinity));
        b.end = b.start + dur;
    }
    
    const node = document.getElementById(`timeline-node-${b.id}`);
    if (node) {
        node.style.left = `${b.start * PIXELS_PER_SECOND}px`;
        node.style.width = `${(b.end - b.start) * PIXELS_PER_SECOND}px`;
    }
}

function executeTimelineStamp() {
  if (activeSyncPointer >= subtitleData.length || !videoElement) return;
  saveState(true);
  
  const b = subtitleData[activeSyncPointer];
  b.start = videoElement.currentTime;
  b.end = b.start + Math.max(MIN_BLOCK_DURATION, Math.min(MAX_BLOCK_DURATION, b.text.length / CPS_CONSTANT));
  
  if (subtitleData[activeSyncPointer+1] && subtitleData[activeSyncPointer+1].start !== null && b.end > subtitleData[activeSyncPointer+1].start) {
      b.end = subtitleData[activeSyncPointer+1].start;
  }
  
  if (activeSyncPointer > 0) {
    const prev = subtitleData[activeSyncPointer - 1];
    if (prev.start !== null && prev.end > b.start) {
        let proposed = b.start;
        if (proposed - prev.start < MIN_BLOCK_DURATION) {
            proposed = prev.start + MIN_BLOCK_DURATION;
            b.start = proposed;
            b.end = Math.max(b.start + 0.1, b.start + Math.max(MIN_BLOCK_DURATION, Math.min(MAX_BLOCK_DURATION, b.text.length / CPS_CONSTANT)));
        }
        prev.end = proposed;
    }
  }

  activeSyncPointer++;
  renderMasterLayoutDecks();
  
  centerCardInDeck(activeSyncPointer - 1);
  lastScrolledPointer = activeSyncPointer - 1;
}

function updateGlobalUIComponents(currentTime) {
  if (movingStrip) movingStrip.style.transform = `translate3d(${-(currentTime * PIXELS_PER_SECOND)}px, 0, 0)`;
  if (seekBar && videoElement) { 
      seekBar.value = currentTime; 
      if (currentTimeDisplay) currentTimeDisplay.innerText = formatPlayerTime(currentTime); 
      if (timeLeftDisplay) timeLeftDisplay.innerText = "-" + formatPlayerTime(videoElement.duration - currentTime); 
  }

  if (currentDashMode === 'sync') {
      let newSyncPointer = subtitleData.findIndex(b => b.start === null || b.start > currentTime);
      activeSyncPointer = newSyncPointer !== -1 ? newSyncPointer : subtitleData.length;

      let activePlayingIndex = subtitleData.findIndex(b => b.start !== null && currentTime >= b.start && currentTime <= b.end);
      let targetFocusIndex = activePlayingIndex !== -1 ? activePlayingIndex : Math.max(0, activeSyncPointer - 1);

      if (targetFocusIndex !== lastScrolledPointer && videoElement && !videoElement.paused) {
          centerCardInDeck(targetFocusIndex);
          lastScrolledPointer = targetFocusIndex;
      }
  }

  let outputOverlayString = "";
  subtitleData.forEach((block, idx) => {
    const active = (block.start !== null && currentTime >= block.start && currentTime <= block.end);
    if (active) outputOverlayString = formatSubtitleDisplay(block.text);
    
    document.querySelectorAll('.subtitle-card')[idx]?.classList.toggle('playback-active', active);
    document.getElementById(`timeline-node-${block.id}`)?.classList.toggle('active-block', active);
  });

  ['type-caption-overlay', 'sync-caption-overlay'].forEach(id => {
    const overlay = document.getElementById(id);
    if (overlay) overlay.innerText = outputOverlayString;
  });
}

function switchDashView(targetMode) {
  currentDashMode = targetMode;
  const typeView = document.getElementById('page-type-view');
  const syncView = document.getElementById('page-sync-view');
  const modeType = document.getElementById('mode-type');
  const modeSync = document.getElementById('mode-sync');

  if (typeView) typeView.classList.toggle('hidden', targetMode !== 'type');
  if (syncView) syncView.classList.toggle('hidden', targetMode !== 'sync');
  if (modeType) modeType.classList.toggle('active', targetMode === 'type');
  if (modeSync) modeSync.classList.toggle('active', targetMode === 'sync');
  
  const engine = document.getElementById('master-editor-engine');
  const targetContainer = document.getElementById(`${targetMode}-cards-container`);
  if (engine && targetContainer) targetContainer.appendChild(engine);

  if (videoElement) {
    const targetHolder = document.querySelector(`#${targetMode}-panel-media .video-holder-box`);
    const overlayId = targetMode === 'type' ? 'type-caption-overlay' : 'sync-caption-overlay';
    if (targetHolder) {
        const overlay = document.getElementById(overlayId);
        if (overlay) targetHolder.insertBefore(videoElement, overlay);
        const playerControls = document.getElementById('player-controls');
        if (playerControls) targetHolder.appendChild(playerControls);
    }
  }
  
  renderMasterLayoutDecks();
  if (videoElement) updateGlobalUIComponents(videoElement.currentTime);
}

function nudgeActiveBlock(delta) {
  if (!videoElement) return;
  saveState(false); 

  const curTime = videoElement.currentTime;
  let targetIndex = subtitleData.findIndex(b => b.start !== null && curTime >= b.start && curTime <= b.end);

  if (targetIndex !== -1) {
    const block = subtitleData[targetIndex];
    if (curTime > block.start + ((block.end - block.start) * 0.75) && subtitleData[targetIndex + 1]?.start !== null) targetIndex++; 
  } else {
    targetIndex = subtitleData.findIndex(b => b.start !== null && b.start > curTime);
    if (targetIndex === -1) {
        for (let i = subtitleData.length - 1; i >= 0; i--) { if (subtitleData[i].start !== null) { targetIndex = i; break; } }
    }
  }

  if (targetIndex === -1) return;

  const block = subtitleData[targetIndex];
  const duration = block.end - block.start;

  const prevBlock = targetIndex > 0 ? subtitleData[targetIndex - 1] : null;
  const nextBlock = targetIndex < subtitleData.length - 1 ? subtitleData[targetIndex + 1] : null;

  let minStart = prevBlock && prevBlock.start !== null ? prevBlock.end : 0;
  let maxStart = nextBlock && nextBlock.start !== null ? nextBlock.start - duration : Infinity;
  let proposedStart = block.start + delta;
  
  block.start = Math.max(minStart, Math.min(proposedStart, maxStart));
  block.end = block.start + duration;

  renderMasterLayoutDecks();
  updateGlobalUIComponents(videoElement.currentTime);
}

window.addEventListener('keydown', (e) => {
  const isTyping = document.activeElement && document.activeElement.tagName === 'TEXTAREA';

  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      if (!isTyping) { e.preventDefault(); performUndo(); }
      return;
  }

  if (e.key === 'F8') {
      e.preventDefault();
      if (videoElement) videoElement.currentTime = Math.min(videoElement.duration || mediaTimelineDuration, videoElement.currentTime + 3.0);
      return;
  }

  if (e.altKey && e.key === 'ArrowUp') { e.preventDefault(); adjustPlaybackSpeed(0.25); return; }
  if (e.altKey && e.key === 'ArrowDown') { e.preventDefault(); adjustPlaybackSpeed(-0.25); return; }
  if (e.key === 'Tab') {
    e.preventDefault(); e.stopPropagation();
    if (!e.shiftKey) togglePlayback();
    else if (videoElement) videoElement.currentTime = Math.max(0, videoElement.currentTime - 3);
    return false;
  }
  
  if (!isTyping) {
    if (e.key === 'ArrowLeft') { e.preventDefault(); nudgeActiveBlock(-0.1); }
    if (e.key === 'ArrowRight') { e.preventDefault(); nudgeActiveBlock(0.1); }
    if (e.key === 'ArrowUp' && (currentDashMode === 'sync' || activeZone === 'top')) {
      e.preventDefault(); executeTimelineStamp();
    }
  }
}, true);

document.addEventListener('DOMContentLoaded', () => {
    const scrubWindow = document.getElementById('timeline-scrub-window');
    if (scrubWindow) {
        scrubWindow.addEventListener('click', (e) => {
            if (!videoElement || activeDrag) return; 
            if (e.target.classList.contains('block-handle') || e.target.classList.contains('node-text')) return;

            const rect = e.currentTarget.getBoundingClientRect();
            const centerPoint = rect.width / 2;
            const offsetFromCenter = e.clientX - rect.left - centerPoint;
            const timeDelta = offsetFromCenter / PIXELS_PER_SECOND;
            videoElement.currentTime = Math.min(videoElement.duration || mediaTimelineDuration, Math.max(0, videoElement.currentTime + timeDelta));
        });
    }
});

// EXPORT ENCODERS
function exportFile(format) {
    let output = ""; 
    let filename = `captions.${format}`;
    
    if (format === 'srt') {
        let tracker = 1;
        subtitleData.forEach(block => {
            if (block.start === null) return;
            output += `${tracker++}\n${formatTimeMetric(block.start, 'srt')} --> ${formatTimeMetric(block.end, 'srt')}\n${formatSubtitleDisplay(block.text)}\n\n`;
        });
    } 
    else if (format === 'vtt') {
        output = "WEBVTT\n\n";
        subtitleData.forEach(block => {
            if (block.start === null) return;
            output += `${formatTimeMetric(block.start, 'vtt')} --> ${formatTimeMetric(block.end, 'vtt')}\n${formatSubtitleDisplay(block.text)}\n\n`;
        });
    }
    else if (format === 'txt') {
        subtitleData.forEach(block => {
            if (block.text) output += `${block.text.replace(/\n/g, ' ')}\n`;
        });
    }

    const downloader = document.createElement('a');
    downloader.href = URL.createObjectURL(new Blob([output], { type: 'text/plain' }));
    downloader.download = filename; 
    downloader.click();
}

function formatTimeMetric(sec, format) {
  const d = new Date(null); d.setSeconds(sec);
  const ms = Math.floor((sec % 1) * 1000).toString().padStart(3, '0');
  const sep = format === 'vtt' ? '.' : ',';
  return d.toISOString().substr(11, 8) + sep + ms;
}
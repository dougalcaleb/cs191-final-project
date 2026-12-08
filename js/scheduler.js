// Transport clock using the lookahead pattern ("A Tale of Two Clocks"):
// a JS timer wakes up often and books any steps that fall inside the next
// short window on the precise AudioContext clock. The UI playhead is drawn
// separately with requestAnimationFrame, matched to what is actually heard.
(function (DAW) {
  const TICK_MS = 25;
  const LOOKAHEAD_VISIBLE = 0.1;   // seconds booked ahead normally
  const LOOKAHEAD_HIDDEN = 1.5;    // background tabs throttle timers to ~1s

  let timerId = null;
  let rafId = null;
  let nextStepTime = 0;
  let currentStep = 0;
  let drawQueue = [];
  let lastDrawnStep = -1;

  const stepListeners = [];  // (step, time, stepDur) -> schedule sounds
  const drawListeners = [];  // (step) -> update UI; -1 means stopped

  const scheduler = {
    isPlaying: false,
    onStep(fn) { stepListeners.push(fn); },
    onDraw(fn) { drawListeners.push(fn); },
  };

  function lookahead() {
    return document.hidden ? LOOKAHEAD_HIDDEN : LOOKAHEAD_VISIBLE;
  }

  function advance() {
    nextStepTime += DAW.stepDuration();
    currentStep = (currentStep + 1) % DAW.project.loopSteps;
  }

  function scheduleStep(step, time) {
    const stepDur = DAW.stepDuration();
    for (const fn of stepListeners) fn(step, time, stepDur);
    drawQueue.push({ step, time });
  }

  function tick() {
    const ctx = DAW.audio.ctx;

    // If the timer was starved (e.g. the machine slept), skip the missed
    // steps silently instead of firing them all at once, staying on the grid.
    while (nextStepTime < ctx.currentTime) advance();

    const horizon = ctx.currentTime + lookahead();
    while (nextStepTime < horizon) {
      scheduleStep(currentStep, nextStepTime);
      advance();
    }
    timerId = setTimeout(tick, TICK_MS);
  }

  function notifyDraw(step) {
    for (const fn of drawListeners) fn(step);
  }

  function draw() {
    const now = DAW.audio.ctx.currentTime;
    let step = lastDrawnStep;
    while (drawQueue.length && drawQueue[0].time <= now) {
      step = drawQueue.shift().step;
    }
    if (step !== lastDrawnStep) {
      lastDrawnStep = step;
      notifyDraw(step);
    }
    rafId = requestAnimationFrame(draw);
  }

  scheduler.start = function () {
    if (scheduler.isPlaying) return;
    const ctx = DAW.audio.ensureContext();
    scheduler.isPlaying = true;
    currentStep = 0;
    nextStepTime = ctx.currentTime + 0.05; // tiny offset so step 0 isn't late
    drawQueue = [];
    lastDrawnStep = -1;
    tick();
    rafId = requestAnimationFrame(draw);
  };

  scheduler.stop = function () {
    if (!scheduler.isPlaying) return;
    scheduler.isPlaying = false;
    clearTimeout(timerId);
    cancelAnimationFrame(rafId);
    drawQueue = [];
    lastDrawnStep = -1;
    notifyDraw(-1);
  };

  scheduler.toggle = function () {
    if (scheduler.isPlaying) scheduler.stop();
    else scheduler.start();
  };

  DAW.scheduler = scheduler;
})(window.DAW);

/* Recorded read-aloud for the embedded library pages (Sermons, Heresy,
   Fathers, Heaven and Hell, and the Confessions library), shared so every
   library resolves recordings exactly the way the main page does.

   The recordings are Piper MP3s, one file per content unit per voice.
   They are not committed to the Pages site: every recording lives on
   the audio branch of the repo CalebWickert/learning-christian-doctrine
   and streams through jsDelivr, which serves the files as audio
   (GitHub release downloads are served as attachments, which phone
   browsers refuse to play in the page, so the releases are retired).
   LCD_AUDIO_CDN is the constant naming that base. These are the same
   constants the main page defines; change them in both places. Every
   recording resolves as LCD_AUDIO_CDN + the path
   the manifest (assets/audio/recorded.js, loaded before this file) gives
   for the unit and voice: window.LCD_RECORDED is
   { unitId: { voiceKey: "<voice>/<unit-id>.mp3" } }, with voice keys
   samuel, micah, spurgeon, miriam, ruth, esther.

   The reader's chosen voice governs here too: it is the voice the main
   page persists in localStorage under lcd-reader-v1 (the You, Profile
   picker), read fresh at every play, first from this page's own store
   and then, because the libraries run inside the main page's frame,
   from the parent page's store. Samuel is the default when no choice
   has been saved. A library page's own voice picker keeps shaping its
   device speech engine, which is the fallback, and nothing else.

   LCDRec.start(unitIds, rate, { onEnd, onFallback }) plays the units'
   MP3s in order when a recording exists for every unit in the chosen
   voice; it returns false (and plays nothing) when any unit or the
   voice has no recording yet, so the caller falls back silently to its
   device speech engine. A file that fails mid playback calls
   onFallback once, and the caller falls back the same way. Only one
   playback runs at a time in the page: start() while a session for the
   same units is paused resumes it where it stopped; pause() and
   resume() keep the place; stop() tears the session down. */
(function () {
  "use strict";
  var LCD_AUDIO_CDN = "https://cdn.jsdelivr.net/gh/CalebWickert/learning-christian-doctrine@audio/";
  window.LCD_AUDIO_CDN = LCD_AUDIO_CDN;
  window.LCD_AUDIO_BASE = LCD_AUDIO_CDN;
  /* Four sermons were too large for jsDelivr to serve from
     the audio branch (it refuses GitHub files over 20 MB), so
     each was split into two halves on the branch; the queue
     for one of them plays part 1 then part 2 as one
     continuous unit. Every other recording is a single file
     at LCD_AUDIO_CDN + its manifest path. */
  var LCD_AUDIO_OVERSIZE = {
    "sermon-edwards-farewell-sermon": true,
    "sermon-tennent-danger-of-unconverted-ministry": true,
    "sermon-moody-overcoming-life": true,
    "sermon-drummond-greatest-thing-in-the-world": true
  };
  function lcdAudioUrlsFor(rel) {
    var unit = rel.slice(rel.indexOf("/") + 1).replace(/\.mp3$/, "");
    if (LCD_AUDIO_OVERSIZE[unit]) {
      var stem = LCD_AUDIO_CDN + rel.replace(/\.mp3$/, "");
      return [stem + "-part1.mp3", stem + "-part2.mp3"];
    }
    return [LCD_AUDIO_CDN + rel];
  }
  var VOICE_KEYS = ["samuel", "micah", "spurgeon", "miriam", "ruth", "esther"];

  function savedVoice() {
    var raw = null;
    try { raw = window.localStorage.getItem("lcd-reader-v1"); } catch (e) {}
    if (!raw) {
      try {
        if (window.parent && window.parent !== window) {
          raw = window.parent.localStorage.getItem("lcd-reader-v1");
        }
      } catch (e) {}
    }
    if (raw) {
      try {
        var v = JSON.parse(raw).voice;
        if (v) {
          var k = String(v).toLowerCase();
          if (VOICE_KEYS.indexOf(k) !== -1) return k;
        }
      } catch (e) {}
    }
    return "samuel";
  }
  function voiceName() {
    var k = savedVoice();
    return k.charAt(0).toUpperCase() + k.slice(1);
  }
  function pathsFor(unitIds) {
    var rec = window.LCD_RECORDED || {};
    var key = savedVoice();
    var paths = [];
    for (var i = 0; i < unitIds.length; i++) {
      var entry = rec[unitIds[i]];
      var rel = entry && entry[key];
      if (!rel) return null;
      var urls = lcdAudioUrlsFor(rel);
      for (var ui = 0; ui < urls.length; ui++) paths.push(urls[ui]);
    }
    return paths;
  }

  var session = null;
  function teardown() {
    if (!session) return;
    var s = session;
    session = null;
    if (s.audio) {
      s.audio.onended = null;
      s.audio.onerror = null;
      try { s.audio.pause(); } catch (e) {}
    }
  }
  function playAt(idx) {
    var s = session;
    if (!s) return;
    s.idx = idx;
    var a = new Audio();
    s.audio = a;
    a.preload = "auto";
    a.src = s.paths[idx];
    try { a.playbackRate = s.rate || 1; } catch (e) {}
    a.onended = function () {
      if (session !== s) return;
      if (s.idx + 1 < s.paths.length) { playAt(s.idx + 1); return; }
      var onEnd = s.onEnd;
      teardown();
      if (onEnd) onEnd();
    };
    a.onerror = function () {
      if (session !== s || s.fellBack) return;
      s.fellBack = true;
      var onFallback = s.onFallback;
      teardown();
      if (onFallback) onFallback();
    };
    var pr = a.play();
    if (pr && pr.catch) pr.catch(function () { if (a.onerror) a.onerror(); });
  }

  window.LCDRec = {
    base: LCD_AUDIO_CDN,
    voiceKey: savedVoice,
    voiceName: voiceName,
    has: function (unitIds) {
      return !!(unitIds && unitIds.length && pathsFor(unitIds));
    },
    active: function () { return !!session; },
    paused: function () { return !!(session && session.paused); },
    start: function (unitIds, rate, opts) {
      opts = opts || {};
      if (!unitIds || !unitIds.length) return false;
      var sig = unitIds.join("|");
      if (session && session.paused && session.sig === sig
          && session.voiceKey === savedVoice()) {
        session.paused = false;
        session.rate = rate || 1;
        if (opts.onEnd) session.onEnd = opts.onEnd;
        if (opts.onFallback) session.onFallback = opts.onFallback;
        if (session.audio) {
          try { session.audio.playbackRate = session.rate; } catch (e) {}
          var pr = session.audio.play();
          if (pr && pr.catch) pr.catch(function () {});
        } else {
          playAt(session.idx || 0);
        }
        return true;
      }
      var paths = pathsFor(unitIds);
      if (!paths) return false;
      teardown();
      session = {
        sig: sig, voiceKey: savedVoice(), paths: paths,
        rate: rate || 1, idx: 0, paused: false, fellBack: false,
        audio: null, onEnd: opts.onEnd || null,
        onFallback: opts.onFallback || null
      };
      playAt(0);
      return true;
    },
    pause: function () {
      if (!session || session.paused) return;
      if (session.audio) { try { session.audio.pause(); } catch (e) {} }
      session.paused = true;
    },
    resume: function () {
      if (!session || !session.paused) return;
      session.paused = false;
      if (session.audio) {
        var pr = session.audio.play();
        if (pr && pr.catch) pr.catch(function () {});
      } else {
        playAt(session.idx || 0);
      }
    },
    stop: teardown,
    setRate: function (rate) {
      if (!session) return;
      session.rate = rate || 1;
      if (session.audio) {
        try { session.audio.playbackRate = session.rate; } catch (e) {}
      }
    }
  };
})();

/* Testriq for Windows: the speech bridge.

   On Android the live examiner hears the candidate through the phone's own speech recogniser
   (window.TestriqSpeech, see android/.../SpeechBridge.java). The browser engine inside the Windows
   app has no recogniser, so this file gives the app the same bridge:

   - it listens to the microphone and notices when the candidate speaks and pauses,
   - it sends each stretch of speech (16 kHz mono WAV, at most about 25 seconds) to the Testriq
     server, whose "transcribe" action writes it down word for word,
   - it hands the words back to the app in the order they were spoken, through the same events
     Android uses (window.testriqListenEvent: rms, voice, final, end, error),
   - and it keeps each IELTS answer as a WAV, so voice marking works as it does on the phone.

   It loads before the app's own scripts (main.js puts it first in <head>), because the app looks
   for window.TestriqSpeech as it starts. Everything here is plain web code: no Node, no Electron. */
(function () {
  "use strict";
  var RATE = 16000;
  var BLOCK = 640; // 40 ms at 16 kHz
  var BLOCK_MS = (BLOCK / RATE) * 1000;

  var S = {
    stream: null,
    ctx: null,
    src: null,
    node: null,
    starting: null,
    mic: null, // null: not asked yet, true: allowed, false: denied
    listening: false,
    // resampling to 16 kHz
    pos: 0,
    buf: new Float32Array(BLOCK),
    fill: 0,
    // voice activity
    floor: -58,
    onset: 0,
    voiced: false,
    quiet: 0,
    voiceInSeg: 0,
    pre: [],
    seg: [],
    segStart: 0,
    lastRms: 0,
    lastVoice: 0,
    // transcription
    chain: Promise.resolve(),
    inflight: 0,
    said: "",
    fails: 0,
    session: 0,
    // recordings for voice marking
    rec: null,
    urls: {},
    idle: 0,
  };

  function emit(type, text, conf) {
    try {
      if (typeof window.testriqListenEvent === "function") window.testriqListenEvent(type, text == null ? "" : String(text), conf);
    } catch (e) {}
  }

  function endpoint() {
    try {
      if (typeof window.aiEndpoint === "function") return window.aiEndpoint() || "";
    } catch (e) {}
    return (window.TESTRIQ_CONFIG && window.TESTRIQ_CONFIG.aiUrl) || "";
  }

  // The server says whether it can write speech down (Worker 1.0.5 and later). Until the app has
  // asked it, assume yes; an older server, no address or no internet means typed answers.
  function serverCanListen() {
    if (!endpoint() || navigator.onLine === false) return false;
    var s = window.TQ && window.TQ.server;
    return !s || !!s.transcribe;
  }

  /* ---------------------------------------------------------------- microphone */
  var WORKLET =
    "class TQTap extends AudioWorkletProcessor{process(i){var c=i[0]&&i[0][0];if(c)this.port.postMessage(c.slice(0));return true}}registerProcessor('tq-tap',TQTap);";

  function openMic() {
    if (S.stream) return Promise.resolve(true);
    if (S.starting) return S.starting;
    S.starting = navigator.mediaDevices
      .getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } })
      .then(function (stream) {
        S.stream = stream;
        S.mic = true;
        var AC = window.AudioContext || window.webkitAudioContext;
        S.ctx = new AC();
        S.src = S.ctx.createMediaStreamSource(stream);
        S.pos = 0;
        S.fill = 0;
        var tap = function (data) {
          take(data);
        };
        var useScript = function () {
          var sp = S.ctx.createScriptProcessor(2048, 1, 1);
          sp.onaudioprocess = function (e) {
            tap(e.inputBuffer.getChannelData(0));
          };
          S.src.connect(sp);
          sp.connect(S.ctx.destination);
          S.node = sp;
        };
        var p;
        if (S.ctx.audioWorklet && window.AudioWorkletNode) {
          var url = URL.createObjectURL(new Blob([WORKLET], { type: "application/javascript" }));
          p = S.ctx.audioWorklet
            .addModule(url)
            .then(function () {
              var n = new AudioWorkletNode(S.ctx, "tq-tap", { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1 });
              n.port.onmessage = function (e) {
                tap(e.data);
              };
              S.src.connect(n);
              // a silent output keeps the graph running
              var mute = S.ctx.createGain();
              mute.gain.value = 0;
              n.connect(mute);
              mute.connect(S.ctx.destination);
              S.node = n;
            })
            .catch(useScript)
            .then(function () {
              URL.revokeObjectURL(url);
            });
        } else {
          useScript();
          p = Promise.resolve();
        }
        return p.then(function () {
          if (S.ctx.state === "suspended") return S.ctx.resume().catch(function () {});
        }).then(function () {
          return true;
        });
      })
      .catch(function (e) {
        S.mic = e && (e.name === "NotAllowedError" || e.name === "SecurityError") ? false : S.mic === true ? true : false;
        closeMic();
        return false;
      })
      .then(function (ok) {
        S.starting = null;
        return ok;
      });
    return S.starting;
  }

  function closeMic() {
    try {
      if (S.node) S.node.disconnect();
      if (S.src) S.src.disconnect();
    } catch (e) {}
    if (S.stream) S.stream.getTracks().forEach(function (t) {
      t.stop();
    });
    if (S.ctx) S.ctx.close().catch(function () {});
    S.stream = S.ctx = S.src = S.node = null;
  }

  // The microphone light goes off when nothing has listened or recorded for a while.
  function idleLater() {
    clearTimeout(S.idle);
    S.idle = setTimeout(function () {
      if (!S.listening && !S.rec) closeMic();
    }, 45000);
  }

  /* ---------------------------------------------------------------- 16 kHz blocks */
  function take(input) {
    var ratio = S.ctx ? S.ctx.sampleRate / RATE : 3;
    var pos = S.pos;
    var n = input.length;
    while (pos < n) {
      var a = Math.floor(pos);
      var b = Math.max(a + 1, Math.min(n, Math.floor(pos + ratio)));
      var sum = 0;
      for (var k = a; k < b; k++) sum += input[k];
      S.buf[S.fill++] = sum / (b - a);
      if (S.fill === BLOCK) {
        block(S.buf.slice(0));
        S.fill = 0;
      }
      pos += ratio;
    }
    S.pos = pos - n;
  }

  function block(b) {
    if (S.rec && S.rec.len < RATE * 130) {
      S.rec.parts.push(b);
      S.rec.len += b.length;
    }
    if (!S.listening) return;
    var sum = 0;
    for (var i = 0; i < b.length; i++) sum += b[i] * b[i];
    var db = 20 * Math.log10(Math.sqrt(sum / b.length) + 1e-9);
    var now = Date.now();
    // the level, on the scale Android's recogniser uses (about -2 to 10)
    if (now - S.lastRms > 90) {
      S.lastRms = now;
      emit("rms", (((Math.max(-60, Math.min(-20, db)) + 60) / 40) * 12 - 2).toFixed(2));
    }
    // the room's noise floor follows quiet moments quickly and loud ones very slowly
    if (!S.voiced || db < S.floor + 6) S.floor = db < S.floor ? S.floor * 0.8 + db * 0.2 : S.floor + (db - S.floor) * 0.01;
    S.floor = Math.max(-80, Math.min(-35, S.floor));
    var speech = db > Math.max(S.floor + 11, -54);

    if (!S.voiced) {
      S.pre.push(b);
      if (S.pre.length > 8) S.pre.shift(); // 320 ms before the first word
      S.onset = speech ? S.onset + 1 : 0;
      if (S.onset >= 3) {
        S.voiced = true;
        S.seg = S.pre.slice();
        S.pre = [];
        S.segStart = now;
        S.quiet = 0;
        S.voiceInSeg = S.onset * BLOCK_MS;
        voice(now);
      }
      return;
    }
    S.seg.push(b);
    if (speech) {
      S.quiet = 0;
      S.voiceInSeg += BLOCK_MS;
      voice(now);
    } else S.quiet += BLOCK_MS;
    var len = (S.seg.length * BLOCK) / RATE;
    // a long pause, a breath after 12 seconds, or 25 seconds of speech: send what we have
    if (S.quiet >= 1100 || (len >= 12 && S.quiet >= 360) || len >= 25) cut();
  }

  function voice(now) {
    if (now - S.lastVoice > 240) {
      S.lastVoice = now;
      emit("voice", "");
    }
  }

  function cut() {
    var seg = S.seg;
    var voiced = S.voiceInSeg;
    S.seg = [];
    S.voiced = false;
    S.onset = 0;
    S.voiceInSeg = 0;
    S.pre = [];
    // trailing quiet beyond a quarter of a second is not needed
    var drop = Math.max(0, Math.floor((S.quiet - 250) / BLOCK_MS));
    if (drop) seg = seg.slice(0, Math.max(1, seg.length - drop));
    S.quiet = 0;
    if (voiced < 280 || !seg.length) return; // a cough or a click
    send(seg);
  }

  /* ---------------------------------------------------------------- WAV */
  function join(parts) {
    var n = 0;
    parts.forEach(function (p) {
      n += p.length;
    });
    var out = new Float32Array(n);
    var at = 0;
    parts.forEach(function (p) {
      out.set(p, at);
      at += p.length;
    });
    return out;
  }

  function wav(f32) {
    var n = f32.length;
    var buf = new ArrayBuffer(44 + n * 2);
    var v = new DataView(buf);
    var w = function (o, s) {
      for (var k = 0; k < s.length; k++) v.setUint8(o + k, s.charCodeAt(k));
    };
    // a gentle gain so quiet microphones are still heard clearly
    var peak = 0;
    for (var i = 0; i < n; i++) peak = Math.max(peak, Math.abs(f32[i]));
    var g = peak > 0 && peak < 0.5 ? Math.min(4, 0.7 / peak) : 1;
    w(0, "RIFF");
    v.setUint32(4, 36 + n * 2, true);
    w(8, "WAVE");
    w(12, "fmt ");
    v.setUint32(16, 16, true);
    v.setUint16(20, 1, true);
    v.setUint16(22, 1, true);
    v.setUint32(24, RATE, true);
    v.setUint32(28, RATE * 2, true);
    v.setUint16(32, 2, true);
    v.setUint16(34, 16, true);
    w(36, "data");
    v.setUint32(40, n * 2, true);
    for (var j = 0; j < n; j++) v.setInt16(44 + j * 2, Math.max(-1, Math.min(1, f32[j] * g)) * 0x7fff, true);
    return new Blob([buf], { type: "audio/wav" });
  }

  /* ---------------------------------------------------------------- transcription */
  function ask(blob, context, tries) {
    var ep = endpoint();
    if (!ep) return Promise.reject({ fatal: true });
    var fd = new FormData();
    fd.append("action", "transcribe");
    fd.append("context", context);
    fd.append("audio", blob, "answer.wav");
    return fetch(ep, { method: "POST", body: fd, credentials: "omit" }).then(
      function (r) {
        return r.json().catch(function () {
          return {};
        }).then(function (d) {
          if (r.ok) return String(d.text || "");
          // an older server, a missing key, a refused address or today's limit: type instead
          if (r.status === 400 || r.status === 403 || r.status === 413 || r.status === 429 || r.status === 503) throw { fatal: true, status: r.status };
          throw { status: r.status };
        });
      },
      function () {
        throw { network: true };
      },
    ).catch(function (e) {
      if (e && e.fatal) throw e;
      if (tries > 0) {
        return new Promise(function (res) {
          setTimeout(res, tries === 2 ? 700 : 1800);
        }).then(function () {
          return ask(blob, context, tries - 1);
        });
      }
      throw e;
    });
  }

  function send(seg) {
    var blob = wav(join(seg));
    var session = S.session;
    var context = S.said.slice(-300);
    S.inflight++;
    var job = ask(blob, context, 2);
    // words go back to the app in the order they were spoken
    S.chain = S.chain
      .then(function () {
        return job;
      })
      .then(
        function (text) {
          S.fails = 0;
          text = text.trim();
          if (text && session === S.session && S.listening) {
            S.said = (S.said + " " + text).trim();
            emit("final", text);
          }
        },
        function (e) {
          S.fails++;
          if (session !== S.session || !S.listening) return;
          if ((e && e.fatal) || S.fails >= 2 || navigator.onLine === false) emit("error", "unavailable");
        },
      )
      .then(function () {
        S.inflight--;
      });
  }

  /* ---------------------------------------------------------------- the bridge */
  var bridge = {
    // Live speaking: start (or keep) listening for the candidate's answer.
    listen: function () {
      if (S.listening) return;
      S.listening = true;
      S.session++;
      S.said = "";
      S.voiced = false;
      S.onset = 0;
      S.seg = [];
      S.pre = [];
      clearTimeout(S.idle);
      openMic().then(function (ok) {
        if (!ok && S.listening) emit("error", S.mic === false ? "9" : "unavailable");
      });
    },
    stopListening: function () {
      S.listening = false;
      S.seg = [];
      S.voiced = false;
      idleLater();
    },
    // Send the words not yet written down and wait for them (at most `ms`), so an answer the
    // candidate finishes with a tap still keeps its last sentence.
    flush: function (ms) {
      if (S.listening && S.voiced && S.voiceInSeg >= 280) cut();
      var done = S.chain;
      return new Promise(function (res) {
        var t = setTimeout(res, ms || 6000);
        done.then(function () {
          clearTimeout(t);
          res();
        });
      });
    },
    busy: function () {
      return S.inflight > 0 || (S.listening && S.voiced);
    },
    canListen: serverCanListen,
    hasMic: function () {
      return S.mic === true;
    },
    micDenied: function () {
      return S.mic === false;
    },
    requestPermissions: function () {
      if (S.mic !== true) openMic().then(idleLater);
    },
    // Voice marking: keep each IELTS answer as a WAV, like the Android app does.
    audioCaptureSupported: function () {
      return true;
    },
    clearRecordings: function () {
      Object.keys(S.urls).forEach(function (k) {
        URL.revokeObjectURL(S.urls[k]);
      });
      S.urls = {};
    },
    recordTurn: function (id) {
      S.rec = { id: String(id), parts: [], len: 0, t0: Date.now() };
      clearTimeout(S.idle);
      openMic();
    },
    finishTurn: function () {
      var r = S.rec;
      S.rec = null;
      idleLater();
      if (!r || !r.len) return "";
      S.urls[r.id] = URL.createObjectURL(wav(join(r.parts)));
      return JSON.stringify({ id: r.id, ms: Math.round((r.len / RATE) * 1000) });
    },
    recordingURL: function (id) {
      return S.urls[id] || "";
    },
    // The examiner's voice is played by the app itself (cloud voice or the Windows voices).
    stop: function () {},
  };

  window.TestriqSpeech = bridge;
  // Chromium's own recogniser needs Google's servers and keys the app does not have; hide it so
  // nothing tries it and fails.
  try {
    window.SpeechRecognition = undefined;
    window.webkitSpeechRecognition = undefined;
  } catch (e) {}
  document.documentElement.classList.add("desktop-app");

  // The window's title bar follows the app's light or dark look.
  var root = document.documentElement;
  var lastTheme = "";
  var tellTheme = function () {
    var t = root.getAttribute("data-theme") === "dark" ? "dark" : "light";
    if (t === lastTheme || !window.TestriqDesktop) return;
    lastTheme = t;
    window.TestriqDesktop.setTheme(t);
  };
  new MutationObserver(tellTheme).observe(root, { attributes: true, attributeFilter: ["data-theme"] });
  tellTheme();
})();

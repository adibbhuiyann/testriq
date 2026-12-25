package com.symetree.testriq;

import android.content.Intent;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.ParcelFileDescriptor;
import android.os.SystemClock;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import android.util.Log;
import android.webkit.JavascriptInterface;

import org.json.JSONObject;

import java.io.File;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * window.TestriqSpeech — the examiner's voice (text-to-speech) and the candidate's
 * microphone (speech recognition) for the web app.
 *
 * Voice: "sajid" = Sajid Shahriar (male, Indian English voices preferred), "jishad" = Zara Ahmed (female).
 * When the AI examiner's server has an ElevenLabs voice, the page plays that instead and this is the fallback.
 * Events go back to the page through window.testriqSpeechEvent(id, type, start, end)
 * and window.testriqListenEvent(type, text, confidence).
 */
public class SpeechBridge implements TextToSpeech.OnInitListener {
    private static final String TAG = "TestriqSpeech";
    private static final String GOOGLE_TTS = "com.google.android.tts";

    // Google text-to-speech voice codes, by gender.
    private static final String[] MALE_CODES = {"gbb", "gbd", "rjs", "iol", "iom", "tpd", "aub", "aud", "end"};
    private static final String[] FEMALE_CODES = {"gba", "gbc", "gbg", "iob", "iog", "sfg", "tpc", "tpf", "aua", "auc", "ahp", "cxx", "ene", "enc"};

    private final MainActivity act;
    private final Handler main = new Handler(Looper.getMainLooper());
    private TextToSpeech tts;
    private volatile boolean ttsReady;
    private volatile boolean ttsFailed;

    private Job current;
    private Job pending;
    private float userRate = 1.0f;
    private String accent = "en-GB";
    private Voice maleVoice, femaleVoice;          // best voices, online (higher quality) ones allowed
    private Voice maleLocal, femaleLocal;          // best voices that work offline
    private boolean maleExact, femaleExact, maleLocalExact, femaleLocalExact;
    private boolean networkVoiceFailed;

    private SpeechRecognizer recognizer;
    private String recognitionLang = "en-GB";
    private boolean listening;
    private boolean quietBeeps = true;
    private boolean beepsMuted;
    private long lastRms;

    // the candidate's recorded answers (pronunciation marking)
    final VoiceRecorder recorder;
    private boolean sessionPipe, sessionReady, sessionHeard;
    private long sessionVoicedStart;
    private volatile int turnHeard;

    private static final class Job {
        final String text, id, examinerId;
        final float volume;
        int[] offsets = new int[0];
        int chunks;
        boolean started;
        boolean offline;
        boolean usedNetwork;

        Job(String text, String id, float volume, String examinerId) {
            this.text = text;
            this.id = id;
            this.volume = volume;
            this.examinerId = examinerId;
        }
    }

    SpeechBridge(MainActivity activity) {
        act = activity;
        recorder = new VoiceRecorder(activity);
        recorder.setLevelListener(db -> listenEvent("rms", String.format(Locale.US, "%.2f", db), -1));
        initTts();
    }

    private void initTts() {
        ttsReady = false;
        ttsFailed = false;
        try {
            tts = new TextToSpeech(act.getApplicationContext(), this, GOOGLE_TTS);
        } catch (Exception e) {
            Log.w(TAG, "TTS init failed", e);
            ttsFailed = true;
        }
    }

    @Override
    public void onInit(int status) {
        main.post(() -> {
            if (status != TextToSpeech.SUCCESS || tts == null) {
                ttsFailed = true;
                if (pending != null) {
                    emit(pending.id, "error", 0, 0);
                    pending = null;
                }
                return;
            }
            ttsReady = true;
            tts.setOnUtteranceProgressListener(progress);
            chooseVoices();
            if (pending != null) {
                Job j = pending;
                pending = null;
                startJob(j);
            }
        });
    }

    // ------------------------------------------------------------ voices

    private static int genderOf(String name) {
        String n = name.toLowerCase(Locale.ROOT);
        if (n.contains("female") || n.contains("smtf") || n.contains("woman")) return -1;
        if (n.contains("male") || n.contains("smtm")) return 1;
        for (String c : MALE_CODES) if (n.contains("-x-" + c)) return 1;
        for (String c : FEMALE_CODES) if (n.contains("-x-" + c)) return -1;
        return 0;
    }

    private int localeScore(Locale l) {
        String c = l.getCountry();
        String want = accent.length() >= 5 ? accent.substring(3).toUpperCase(Locale.ROOT) : "GB";
        if (want.equals(c)) return 40;
        if ("GB".equals(c)) return 25;
        if ("US".equals(c)) return 20;
        if ("AU".equals(c)) return 15;
        if ("IN".equals(c)) return 8;
        return 0;
    }

    private boolean online() {
        try {
            ConnectivityManager cm = (ConnectivityManager) act.getSystemService(android.content.Context.CONNECTIVITY_SERVICE);
            if (cm == null) return false;
            Network n = cm.getActiveNetwork();
            NetworkCapabilities c = n == null ? null : cm.getNetworkCapabilities(n);
            return c != null && c.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED);
        } catch (Exception e) {
            return false;
        }
    }

    /**
     * Picks the most natural-sounding voice for each examiner. A real voice of the right gender
     * always beats a pitch-shifted one; higher quality beats lower; Google's online (neural) voices
     * are preferred while the phone is connected, with the best offline voice kept as a fallback.
     */
    private void chooseVoices() {
        maleVoice = femaleVoice = maleLocal = femaleLocal = null;
        maleExact = femaleExact = maleLocalExact = femaleLocalExact = false;
        Set<Voice> voices;
        try {
            voices = tts.getVoices();
        } catch (Exception e) {
            voices = null;
        }
        if (voices == null) return;
        boolean net = online() && !networkVoiceFailed;
        int bestMale = Integer.MIN_VALUE, bestFemale = Integer.MIN_VALUE, bestMaleL = Integer.MIN_VALUE, bestFemaleL = Integer.MIN_VALUE;
        for (Voice v : voices) {
            Locale l = v.getLocale();
            if (l == null || !"en".equals(l.getLanguage())) continue;
            Set<String> f = v.getFeatures();
            boolean needsNet = v.isNetworkConnectionRequired();
            if (f != null && f.contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED) && !needsNet) continue;
            int g = genderOf(v.getName());
            // quality: VERY_HIGH 500 → 25, HIGH 400 → 20, NORMAL 300 → 15
            int base = localeScore(l) + v.getQuality() / 20 - (v.getLatency() >= Voice.LATENCY_HIGH ? 4 : 0);
            // Sajid Shahriar is a young Bangladeshi examiner: an Indian English male voice comes first
            int m = base + (g > 0 ? 200 : g < 0 ? -200 : 0) + ("IN".equals(l.getCountry()) ? 60 : 0);
            int fe = base + (g < 0 ? 200 : g > 0 ? -200 : 0);
            if (!needsNet) {
                if (m > bestMaleL) { bestMaleL = m; maleLocal = v; maleLocalExact = g > 0; }
                if (fe > bestFemaleL) { bestFemaleL = fe; femaleLocal = v; femaleLocalExact = g < 0; }
            }
            if (needsNet && !net) continue;
            int bonus = needsNet ? 12 : 0;
            if (m + bonus > bestMale) { bestMale = m + bonus; maleVoice = v; maleExact = g > 0; }
            if (fe + bonus > bestFemale) { bestFemale = fe + bonus; femaleVoice = v; femaleExact = g < 0; }
        }
        Log.i(TAG, "Voices: male=" + (maleVoice == null ? "-" : maleVoice.getName())
                + " female=" + (femaleVoice == null ? "-" : femaleVoice.getName())
                + " offline male=" + (maleLocal == null ? "-" : maleLocal.getName())
                + " offline female=" + (femaleLocal == null ? "-" : femaleLocal.getName()));
    }

    private void applyVoice(String examinerId, boolean offlineOnly) {
        boolean female = "jishad".equals(examinerId);
        Voice v = offlineOnly ? (female ? femaleLocal : maleLocal) : (female ? femaleVoice : maleVoice);
        boolean exact = offlineOnly ? (female ? femaleLocalExact : maleLocalExact) : (female ? femaleExact : maleExact);
        try {
            if (v != null) tts.setVoice(v);
            else tts.setLanguage(Locale.forLanguageTag(accent));
        } catch (Exception e) {
            tts.setLanguage(Locale.UK);
        }
        // A real voice of the right gender keeps close to its natural pitch. Sajid is in his mid-twenties,
        // so his voice is lifted a touch and he talks a little quicker. When the phone has no male voice
        // the pitch is shaped, gently, because strong shifting sounds robotic.
        float pitch = exact ? (female ? 1.0f : 1.04f) : (female ? 1.1f : 0.9f);
        tts.setPitch(pitch);
        // each examiner has a slightly different, natural pace
        tts.setSpeechRate(userRate * (female ? 1.0f : 1.04f));
    }

    // ------------------------------------------------------------ speaking

    @JavascriptInterface
    public void speak(String text, String id, double volume, String examinerId) {
        final Job job = new Job(text == null ? "" : text, id == null ? "0" : id,
                (float) Math.max(0, Math.min(1, volume)), examinerId == null ? "sajid" : examinerId);
        main.post(() -> {
            if (ttsFailed) {
                emit(job.id, "error", 0, 0);
                return;
            }
            if (!ttsReady) {
                pending = job;
                return;
            }
            startJob(job);
        });
    }

    @JavascriptInterface
    public void speak(String text, String id, double volume) {
        speak(text, id, volume, "sajid");
    }

    @JavascriptInterface
    public void speak(String text, String id) {
        speak(text, id, 1.0, "sajid");
    }

    private List<String> chunk(String text, Job job) {
        int max = 3500;
        try {
            max = Math.min(max, TextToSpeech.getMaxSpeechInputLength() - 50);
        } catch (Exception ignored) {
        }
        List<String> parts = new ArrayList<>();
        List<Integer> offs = new ArrayList<>();
        int start = 0;
        while (start < text.length()) {
            int end = Math.min(text.length(), start + max);
            if (end < text.length()) {
                int cut = Math.max(text.lastIndexOf(". ", end), Math.max(text.lastIndexOf("? ", end), text.lastIndexOf("! ", end)));
                if (cut > start + 200) end = cut + 1;
                else {
                    int sp = text.lastIndexOf(' ', end);
                    if (sp > start + 50) end = sp;
                }
            }
            parts.add(text.substring(start, end));
            offs.add(start);
            start = end;
        }
        if (parts.isEmpty()) {
            parts.add(" ");
            offs.add(0);
        }
        job.offsets = new int[offs.size()];
        for (int i = 0; i < offs.size(); i++) job.offsets[i] = offs.get(i);
        job.chunks = parts.size();
        return parts;
    }

    private void startJob(Job job) {
        current = job;
        tts.stop();
        applyVoice(job.examinerId, job.offline);
        Voice using = null;
        try {
            using = tts.getVoice();
        } catch (Exception ignored) {
        }
        job.usedNetwork = using != null && using.isNetworkConnectionRequired();
        List<String> parts = chunk(job.text, job);
        Bundle params = new Bundle();
        params.putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, job.volume);
        params.putInt(TextToSpeech.Engine.KEY_PARAM_STREAM, AudioManager.STREAM_MUSIC);
        for (int i = 0; i < parts.size(); i++) {
            int r = tts.speak(parts.get(i), i == 0 ? TextToSpeech.QUEUE_FLUSH : TextToSpeech.QUEUE_ADD,
                    params, job.id + "#" + i);
            if (r != TextToSpeech.SUCCESS) {
                current = null;
                emit(job.id, "error", 0, 0);
                return;
            }
        }
    }

    private Job jobFor(String utteranceId, int[] index) {
        if (utteranceId == null) return null;
        int hash = utteranceId.lastIndexOf('#');
        if (hash < 0) return null;
        String id = utteranceId.substring(0, hash);
        try {
            index[0] = Integer.parseInt(utteranceId.substring(hash + 1));
        } catch (NumberFormatException e) {
            return null;
        }
        Job j = current;
        return j != null && j.id.equals(id) ? j : null;
    }

    private final UtteranceProgressListener progress = new UtteranceProgressListener() {
        @Override
        public void onStart(String utteranceId) {
            int[] i = new int[1];
            Job j = jobFor(utteranceId, i);
            if (j != null && !j.started) {
                j.started = true;
                emit(j.id, "start", 0, 0);
            }
        }

        @Override
        public void onRangeStart(String utteranceId, int start, int end, int frame) {
            int[] i = new int[1];
            Job j = jobFor(utteranceId, i);
            if (j == null || i[0] >= j.offsets.length) return;
            int off = j.offsets[i[0]];
            emit(j.id, "word", start + off, end + off);
        }

        @Override
        public void onDone(String utteranceId) {
            int[] i = new int[1];
            Job j = jobFor(utteranceId, i);
            if (j != null && i[0] >= j.chunks - 1) {
                if (current == j) current = null;
                emit(j.id, "end", 0, 0);
            }
        }

        @Override
        @SuppressWarnings("deprecation")
        public void onError(String utteranceId) {
            fail(utteranceId);
        }

        @Override
        public void onError(String utteranceId, int errorCode) {
            fail(utteranceId);
        }

        private void fail(String utteranceId) {
            int[] i = new int[1];
            Job j = jobFor(utteranceId, i);
            if (j == null) return;
            if (j.usedNetwork && !j.offline && !j.started) {
                // The online voice could not be reached: say it again with the best offline voice.
                networkVoiceFailed = true;
                final Job retry = new Job(j.text, j.id, j.volume, j.examinerId);
                retry.offline = true;
                main.post(() -> {
                    chooseVoices();
                    if (current == j) startJob(retry);
                });
                return;
            }
            if (current == j) current = null;
            emit(j.id, "error", 0, 0);
        }
    };

    private void emit(String id, String type, int start, int end) {
        act.js("window.testriqSpeechEvent&&window.testriqSpeechEvent(" + JSONObject.quote(id) + ","
                + JSONObject.quote(type) + "," + start + "," + end + ")");
    }

    @JavascriptInterface
    public void stop() {
        main.post(() -> {
            current = null;
            pending = null;
            if (tts != null && ttsReady) tts.stop();
        });
    }

    @JavascriptInterface
    public boolean isSpeaking() {
        return tts != null && ttsReady && tts.isSpeaking();
    }

    /** rate: 0.6 – 1.4 (1 = normal). */
    @JavascriptInterface
    public void setRate(double rate) {
        userRate = (float) Math.max(0.6, Math.min(1.4, rate));
    }

    /** Re-checks the voices, e.g. after the phone goes online or new voices are installed. */
    @JavascriptInterface
    public void refreshVoices() {
        main.post(() -> {
            networkVoiceFailed = false;
            if (ttsReady) chooseVoices();
        });
    }

    /** "en-GB", "en-US", "en-AU" or "en-IN": examiner accent preference. */
    @JavascriptInterface
    public void setAccent(String tag) {
        if (tag == null || !tag.startsWith("en")) return;
        main.post(() -> {
            accent = tag;
            if (ttsReady) chooseVoices();
        });
    }

    /** Language used to recognise the candidate's speech, e.g. "en-GB", "en-US", "en-IN". */
    @JavascriptInterface
    public void setRecognitionLanguage(String tag) {
        if (tag != null && tag.startsWith("en")) recognitionLang = tag;
    }

    @JavascriptInterface
    public void setQuietBeeps(boolean quiet) {
        quietBeeps = quiet;
    }

    @JavascriptInterface
    public String voiceInfo() {
        try {
            JSONObject o = new JSONObject();
            o.put("ready", ttsReady);
            o.put("failed", ttsFailed);
            o.put("engine", tts != null && ttsReady ? tts.getDefaultEngine() : "");
            o.put("male", maleVoice == null ? "" : maleVoice.getName());
            o.put("maleExact", maleExact);
            o.put("female", femaleVoice == null ? "" : femaleVoice.getName());
            o.put("femaleExact", femaleExact);
            o.put("recognition", SpeechRecognizer.isRecognitionAvailable(act));
            return o.toString();
        } catch (Exception e) {
            return "{}";
        }
    }

    @JavascriptInterface
    public void openVoiceSettings() {
        act.runOnUiThread(() -> {
            try {
                Intent i = new Intent("com.android.settings.TTS_SETTINGS");
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                act.startActivity(i);
            } catch (Exception e) {
                try {
                    Intent i = new Intent(TextToSpeech.Engine.ACTION_INSTALL_TTS_DATA);
                    i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    act.startActivity(i);
                } catch (Exception ignored) {
                }
            }
        });
    }

    // ------------------------------------------------------------ listening

    @JavascriptInterface
    public boolean hasMic() {
        return act.hasMicPermission();
    }

    @JavascriptInterface
    public void requestPermissions() {
        act.runOnUiThread(act::requestMic);
    }

    @JavascriptInterface
    public boolean recognitionAvailable() {
        return SpeechRecognizer.isRecognitionAvailable(act);
    }

    @JavascriptInterface
    public void listen() {
        main.post(this::startListening);
    }

    // ------------------------------------------------------------ recorded answers

    @JavascriptInterface
    public boolean audioCaptureSupported() {
        return recorder.supported() && act.hasMicPermission();
    }

    /** Starts recording one answer. Call it just before listen(). */
    @JavascriptInterface
    public boolean recordTurn(String id) {
        turnHeard = 0;
        return act.hasMicPermission() && recorder.start(id);
    }

    /** Stops the answer; returns {"id","ms","voiced"} or {} when nothing usable was recorded. */
    @JavascriptInterface
    public String finishTurn() {
        long voiced = recorder.voicedMs();
        int heard = turnHeard;
        String r = recorder.finish();
        // the recogniser heard plenty but our recording is silent: this phone gives the microphone to only one
        if (heard >= 3 && voiced < 300 && recorder.supported()) recorder.markBroken("recording silent while recognition worked");
        return r;
    }

    @JavascriptInterface
    public void clearRecordings() {
        recorder.clearAll();
    }

    File recordingFile(String name) {
        return recorder.file(name);
    }

    @JavascriptInterface
    public void stopListening() {
        main.post(this::stopListeningNow);
    }

    private void startListening() {
        if (!act.hasMicPermission()) {
            listenEvent("error", "9", -1);
            return;
        }
        if (!SpeechRecognizer.isRecognitionAvailable(act)) {
            listenEvent("error", "unavailable", -1);
            return;
        }
        try {
            if (recognizer == null) {
                recognizer = SpeechRecognizer.createSpeechRecognizer(act);
                recognizer.setRecognitionListener(listener);
            } else {
                recognizer.cancel();
            }
        } catch (Exception e) {
            listenEvent("error", "unavailable", -1);
            return;
        }
        muteBeeps(quietBeeps);
        Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE, recognitionLang);
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, recognitionLang);
        i.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
        i.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
        i.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, act.getPackageName());
        i.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 3000L);
        i.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 2500L);
        i.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_MINIMUM_LENGTH_MILLIS, 8000L);
        // while an answer is being recorded, the recogniser listens to the same audio through a pipe
        sessionPipe = false;
        sessionReady = false;
        sessionHeard = false;
        if (Build.VERSION.SDK_INT >= 33 && recorder.isRunning()) {
            ParcelFileDescriptor rd = recorder.newPipe();
            if (rd != null) {
                i.putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE, rd);
                i.putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_CHANNEL_COUNT, 1);
                i.putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_ENCODING, AudioFormat.ENCODING_PCM_16BIT);
                i.putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_SAMPLING_RATE, VoiceRecorder.RATE);
                sessionPipe = true;
                sessionVoicedStart = recorder.voicedMs();
            }
        }
        listening = true;
        try {
            recognizer.startListening(i);
        } catch (Exception e) {
            listening = false;
            listenEvent("error", "5", -1);
        }
    }

    /** Lets go of the recogniser; the next startListening() makes a new one. */
    private void dropRecognizer() {
        SpeechRecognizer old = recognizer;
        recognizer = null;
        if (old == null) return;
        try {
            old.destroy();
        } catch (Exception ignored) {
        }
    }

    private void stopListeningNow() {
        listening = false;
        recorder.closePipe();
        if (recognizer != null) {
            try {
                recognizer.cancel();
            } catch (Exception ignored) {
            }
        }
        muteBeeps(false);
    }

    private final RecognitionListener listener = new RecognitionListener() {
        @Override
        public void onReadyForSpeech(Bundle params) {
            sessionReady = true;
            listenEvent("ready", "", -1);
        }

        @Override
        public void onBeginningOfSpeech() {
            listenEvent("speech", "", -1);
        }

        @Override
        public void onRmsChanged(float rmsdB) {
            long now = SystemClock.uptimeMillis();
            if (recorder.isRunning() || now - lastRms < 90) return;
            lastRms = now;
            listenEvent("rms", String.valueOf(rmsdB), -1);
        }

        @Override
        public void onBufferReceived(byte[] buffer) {
        }

        @Override
        public void onEndOfSpeech() {
        }

        @Override
        public void onError(int error) {
            if (!listening) return;
            if (sessionPipe && !sessionHeard && recorder.isRunning()) {
                boolean refused = !sessionReady && (error == SpeechRecognizer.ERROR_AUDIO || error == SpeechRecognizer.ERROR_CLIENT);
                boolean deaf = (error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT || error == SpeechRecognizer.ERROR_NO_MATCH)
                        && turnHeard == 0 && recorder.voicedMs() - sessionVoicedStart > 2500;
                // the recogniser can't use our audio: stop recording on this phone and let it use the microphone
                if (refused || deaf) recorder.markBroken(refused ? "recogniser refused the audio pipe (" + error + ")" : "recogniser heard nothing through the pipe");
            }
            // 11 = ERROR_SERVER_DISCONNECTED (Android 12+). A recogniser that lost its service, or stays busy, doesn't recover: use a new one.
            if (error == 11 || error == SpeechRecognizer.ERROR_RECOGNIZER_BUSY || error == SpeechRecognizer.ERROR_CLIENT) dropRecognizer();
            listenEvent("error", String.valueOf(error), -1);
        }

        @Override
        public void onResults(Bundle results) {
            if (!listening) return;
            ArrayList<String> texts = results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
            float[] conf = results.getFloatArray(SpeechRecognizer.CONFIDENCE_SCORES);
            String t = texts != null && !texts.isEmpty() ? texts.get(0) : "";
            float c = conf != null && conf.length > 0 ? conf[0] : -1f;
            if (!t.isEmpty()) {
                sessionHeard = true;
                turnHeard++;
                listenEvent("final", t, c);
            }
            listenEvent("end", "", -1);
        }

        @Override
        public void onPartialResults(Bundle partial) {
            if (!listening) return;
            ArrayList<String> texts = partial.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
            if (texts != null && !texts.isEmpty() && !texts.get(0).isEmpty()) {
                sessionHeard = true;
                turnHeard++;
                listenEvent("partial", texts.get(0), -1);
            }
        }

        @Override
        public void onEvent(int eventType, Bundle params) {
        }
    };

    private void listenEvent(String type, String text, float conf) {
        String c = conf >= 0 ? String.format(Locale.US, "%.3f", conf) : "null";
        act.js("window.testriqListenEvent&&window.testriqListenEvent(" + JSONObject.quote(type) + ","
                + JSONObject.quote(text) + "," + c + ")");
    }

    /** Silences the recogniser's start/stop chime while a speaking answer is being captured. */
    private void muteBeeps(boolean mute) {
        if (mute == beepsMuted) return;
        AudioManager am = (AudioManager) act.getSystemService(android.content.Context.AUDIO_SERVICE);
        if (am == null) return;
        int[] streams = {AudioManager.STREAM_NOTIFICATION, AudioManager.STREAM_SYSTEM, AudioManager.STREAM_MUSIC};
        for (int s : streams) {
            try {
                am.adjustStreamVolume(s, mute ? AudioManager.ADJUST_MUTE : AudioManager.ADJUST_UNMUTE, 0);
            } catch (Exception ignored) {
            }
        }
        beepsMuted = mute;
    }

    // ------------------------------------------------------------ lifecycle

    void pauseAll() {
        main.post(() -> {
            current = null;
            pending = null;
            if (tts != null && ttsReady) tts.stop();
            stopListeningNow();
            recorder.stopAndDiscard();
        });
    }

    void shutdown() {
        muteBeeps(false);
        recorder.clearAll();
        if (recognizer != null) {
            try {
                recognizer.destroy();
            } catch (Exception ignored) {
            }
            recognizer = null;
        }
        if (tts != null) {
            try {
                tts.shutdown();
            } catch (Exception ignored) {
            }
            tts = null;
        }
    }
}

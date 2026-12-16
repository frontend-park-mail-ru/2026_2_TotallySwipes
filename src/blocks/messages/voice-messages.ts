import { showToast } from '../toast/toast.js';

const MAX_VOICE_DURATION_SECONDS = 5 * 60;
const MAX_VOICE_SIZE = 5 * 1024 * 1024;
const RECORDING_CHUNK_MS = 1000;

type OnVoiceReady = (file: Blob, durationSeconds: number) => void;

interface VoiceRecording {
    stream: MediaStream;
    recorder: MediaRecorder;
    chunks: Blob[];
    size: number;
    startTime: number;
    stopTimer: number;
    stopNotice?: string;
    durationSeconds?: number;
    onReady?: OnVoiceReady;
}

export function createVoiceRecording(onChange: () => void, isActive: () => boolean) {
    let recording: VoiceRecording | undefined;
    let draft: { file: Blob; durationSeconds: number } | undefined;
    let pendingRequest: { cancelled: boolean } | undefined;

    function startRecording(stream: MediaStream) {
        const recorder = new MediaRecorder(stream, { audioBitsPerSecond: 96_000 });
        recorder.ondataavailable = collectChunk;
        recorder.onerror = () => {
            if (recording) recording.stopNotice = 'Запись прервалась';
        };
        recorder.onstop = finalizeRecording;

        recorder.start(RECORDING_CHUNK_MS);
        recording = {
            stream,
            recorder,
            chunks: [],
            size: 0,
            startTime: performance.now(),
            stopTimer: window.setTimeout(
                () => {
                    if (recorder.state !== 'inactive') stopRecording('Лимит записи 5 минут');
                },
                (MAX_VOICE_DURATION_SECONDS - 1) * 1000,
            ),
        };
    }

    function collectChunk({ data }: BlobEvent) {
        if (!recording || data.size === 0) return;

        recording.size += data.size;
        if (recording.size > MAX_VOICE_SIZE) stopRecording();
        else recording.chunks.push(data);
    }

    function finalizeRecording() {
        if (!recording) return;

        const { recorder, chunks, size, stopNotice, onReady } = recording;
        const durationSeconds = elapsedSeconds();
        clearRecording();
        if (!isActive()) return;

        if (size > MAX_VOICE_SIZE) {
            showToast('Запись больше 5 МБ. Запишите сообщение заново покороче');
        } else if (size === 0) {
            showToast(
                stopNotice
                    ? `${stopNotice}. Запишите сообщение заново`
                    : 'Голосовое сообщение пустое',
            );
        } else if (durationSeconds > MAX_VOICE_DURATION_SECONDS) {
            showToast('Запись дольше 5 минут. Запишите сообщение заново');
        } else {
            const file = new Blob(chunks, { type: recorder.mimeType || chunks[0].type });
            if (onReady) onReady(file, durationSeconds);
            else draft = { file, durationSeconds };
            if (stopNotice) showToast(stopNotice);
        }
        onChange();
    }

    async function start() {
        if (hasVoiceMessage() || pendingRequest || !isActive()) return;

        const request = { cancelled: false };
        pendingRequest = request;
        onChange();
        let stream: MediaStream | undefined;
        try {
            stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            if (request.cancelled || !isActive()) {
                stream.getTracks().forEach((track) => track.stop());
                return;
            }

            startRecording(stream);
        } catch {
            stream?.getTracks().forEach((track) => track.stop());
            if (!request.cancelled && isActive()) {
                showToast('Не удалось включить микрофон');
            }
        } finally {
            pendingRequest = undefined;
            if (isActive()) onChange();
        }
    }

    function clearRecording() {
        if (!recording) return;

        const { recorder, stream, stopTimer } = recording;
        recording = undefined;
        window.clearTimeout(stopTimer);
        recorder.ondataavailable = null;
        recorder.onerror = null;
        recorder.onstop = null;
        try {
            if (recorder.state !== 'inactive') recorder.stop();
        } finally {
            stream.getTracks().forEach((track) => track.stop());
        }
    }

    function cancel() {
        if (pendingRequest) pendingRequest.cancelled = true;
        if (!hasVoiceMessage()) return;

        draft = undefined;
        clearRecording();
        if (isActive()) onChange();
    }

    function stopRecording(stopNotice?: string) {
        if (!recording || isFinishing()) return;

        if (stopNotice) recording.stopNotice = stopNotice;
        recording.durationSeconds = elapsedSeconds();
        window.clearTimeout(recording.stopTimer);
        if (recording.recorder.state !== 'inactive') recording.recorder.stop();
        if (isActive()) onChange();
    }

    function finish(onReady: OnVoiceReady) {
        if (draft) {
            const { file, durationSeconds } = draft;
            draft = undefined;
            onChange();
            onReady(file, durationSeconds);
        } else if (recording && !isFinishing()) {
            recording.onReady = onReady;
            stopRecording();
        }
    }

    function hasVoiceMessage() {
        return Boolean(recording || draft);
    }

    function isRequestingMicrophone() {
        return Boolean(pendingRequest);
    }

    function isFinishing() {
        return recording?.durationSeconds !== undefined;
    }

    function isReady() {
        return Boolean(draft);
    }

    function elapsedSeconds() {
        if (!recording) return draft?.durationSeconds ?? 0;

        return recording.durationSeconds ?? (performance.now() - recording.startTime) / 1000;
    }

    return {
        start,
        cancel,
        finish,
        hasVoiceMessage,
        isRequestingMicrophone,
        isFinishing,
        isReady,
        elapsedSeconds,
    };
}

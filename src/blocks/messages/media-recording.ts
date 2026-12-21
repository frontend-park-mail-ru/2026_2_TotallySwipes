import { showToast } from '../toast/toast.js';

const RECORDING_CHUNK_MS = 1000;
const BYTES_PER_MB = 1024 * 1024;

type MediaType = 'voice' | 'video_note';
type OnMediaReady = (type: MediaType, file: Blob, durationSeconds: number) => void;

const limits = {
    voice: { duration: 300, durationLabel: '5 минут', sizeMB: 5, stopReserveBytes: 64 * 1024 },
    video_note: {
        duration: 60,
        durationLabel: '60 секунд',
        sizeMB: 10,
        stopReserveBytes: 512 * 1024,
    },
};

interface MediaRecording {
    type: MediaType;
    stream: MediaStream;
    recorder: MediaRecorder;
    chunks: Blob[];
    size: number;
    startTime: number;
    stopTimer: number;
    stopNotice?: string;
    durationSeconds?: number;
    onReady?: OnMediaReady;
}

export function createMediaRecording(onChange: () => void, isActive: () => boolean) {
    let recording: MediaRecording | undefined;
    let draft: { type: MediaType; file: Blob; durationSeconds: number } | undefined;
    let pendingRequest: { cancelled: boolean } | undefined;

    function startRecording(type: MediaType, stream: MediaStream) {
        const options: MediaRecorderOptions = { audioBitsPerSecond: 96_000 };
        if (type === 'video_note') options.videoBitsPerSecond = 1_000_000;
        const recorder = new MediaRecorder(stream, options);
        const limit = limits[type];
        recorder.ondataavailable = collectChunk;
        recorder.onerror = () => {
            if (recording) recording.stopNotice = 'Запись прервалась';
        };
        recorder.onstop = finalizeRecording;

        recorder.start(RECORDING_CHUNK_MS);
        recording = {
            type,
            stream,
            recorder,
            chunks: [],
            size: 0,
            startTime: performance.now(),
            stopTimer: window.setTimeout(
                () => {
                    if (recorder.state !== 'inactive') {
                        stopRecording(`Лимит записи ${limit.durationLabel}`);
                    }
                },
                (limit.duration - 1) * 1000,
            ),
        };
    }

    function collectChunk({ data }: BlobEvent) {
        if (!recording || data.size === 0) return;

        const limit = limits[recording.type];
        const maxBytes = limit.sizeMB * BYTES_PER_MB;
        recording.size += data.size;
        if (recording.size <= maxBytes) recording.chunks.push(data);
        if (recording.size >= maxBytes - limit.stopReserveBytes) stopRecording();
    }

    function finalizeRecording() {
        if (!recording) return;

        const { type, recorder, chunks, size, stopNotice, onReady } = recording;
        const limit = limits[type];
        const durationSeconds = elapsedSeconds();
        clearRecording();
        if (!isActive()) return;

        if (size > limit.sizeMB * BYTES_PER_MB) {
            showToast(`Запись больше ${limit.sizeMB} МБ. Запишите сообщение заново покороче`);
        } else if (size === 0) {
            showToast(
                stopNotice
                    ? `${stopNotice}. Запишите сообщение заново`
                    : type === 'voice'
                      ? 'Голосовое сообщение пустое'
                      : 'Кружочек пустой',
            );
        } else if (durationSeconds > limit.duration) {
            showToast(`Запись дольше ${limit.durationLabel}. Запишите сообщение заново`);
        } else {
            const file = new Blob(chunks, { type: recorder.mimeType || chunks[0].type });
            if (onReady) onReady(type, file, durationSeconds);
            else draft = { type, file, durationSeconds };
            if (stopNotice) showToast(stopNotice);
        }
        onChange();
    }

    async function start(type: MediaType) {
        if (hasRecording() || pendingRequest || !isActive()) return;

        const request = { cancelled: false };
        pendingRequest = request;
        onChange();
        let stream: MediaStream | undefined;
        try {
            stream = await navigator.mediaDevices.getUserMedia({
                audio: true,
                video:
                    type === 'video_note'
                        ? { facingMode: 'user', width: { ideal: 480 }, height: { ideal: 480 } }
                        : false,
            });
            if (request.cancelled || !isActive()) {
                stream.getTracks().forEach((track) => track.stop());
                return;
            }

            startRecording(type, stream);
        } catch {
            stream?.getTracks().forEach((track) => track.stop());
            if (!request.cancelled && isActive()) {
                showToast(
                    type === 'voice'
                        ? 'Не удалось включить микрофон'
                        : 'Не удалось включить камеру и микрофон',
                );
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
        if (!hasRecording()) return;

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

    function finish(onReady: OnMediaReady) {
        if (draft) {
            const { type, file, durationSeconds } = draft;
            draft = undefined;
            onChange();
            onReady(type, file, durationSeconds);
        } else if (recording && !isFinishing()) {
            recording.onReady = onReady;
            stopRecording();
        }
    }

    function hasRecording() {
        return Boolean(recording || draft);
    }

    function getVideoStream() {
        return recording?.type === 'video_note' ? recording.stream : null;
    }

    function isRequestingPermission() {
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
        hasRecording,
        getVideoStream,
        isRequestingPermission,
        isFinishing,
        isReady,
        elapsedSeconds,
    };
}

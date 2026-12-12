import { showToast } from '../toast/toast.js';

interface VoiceMessageState {
    stream: MediaStream;
    recorder: MediaRecorder;
    chunks: Blob[];
    startTime: number;
}

async function startVoiceMessage(): Promise<VoiceMessageState> {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    try {
        const recorder = new MediaRecorder(stream);

        const chunks: Blob[] = [];
        recorder.addEventListener('dataavailable', ({ data }) => {
            if (data.size > 0) chunks.push(data);
        });
        recorder.start();

        return { stream, recorder, chunks, startTime: performance.now() };
    } catch (error) {
        stream.getTracks().forEach((track) => track.stop());
        throw error;
    }
}

function stopVoiceMessage({ recorder, stream }: VoiceMessageState) {
    try {
        if (recorder.state !== 'inactive') recorder.stop();
    } finally {
        stream.getTracks().forEach((track) => track.stop());
    }
}

export function createVoiceRecording(onChange: () => void, isActive: () => boolean) {
    let recording: VoiceMessageState | undefined;
    let pendingRequest: { cancelled: boolean } | undefined;
    let finishing = false;

    async function start() {
        if (recording || pendingRequest || !isActive()) return;

        const request = { cancelled: false };
        pendingRequest = request;
        onChange();
        try {
            const nextRecording = await startVoiceMessage();
            if (request.cancelled || !isActive()) {
                stopVoiceMessage(nextRecording);
                return;
            }

            recording = nextRecording;
        } catch {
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

        const currentRecording = recording;
        recording = undefined;
        finishing = false;
        currentRecording.recorder.onstop = null;
        stopVoiceMessage(currentRecording);
        if (isActive()) onChange();
    }

    function cancel() {
        if (pendingRequest) pendingRequest.cancelled = true;
        clearRecording();
    }

    function finish(onReady: (file: Blob, durationSeconds: number) => void) {
        if (!recording || finishing) return;

        const { recorder, chunks } = recording;
        if (recorder.state === 'inactive') {
            clearRecording();
            showToast('Запись уже остановилась');
            return;
        }

        const durationSeconds = elapsedSeconds();
        finishing = true;
        recorder.onstop = () => {
            const file = new Blob(chunks, { type: recorder.mimeType });
            clearRecording();
            if (!isActive()) return;

            if (file.size === 0) {
                showToast('Голосовое сообщение пустое');
                return;
            }

            onReady(file, durationSeconds);
        };
        recorder.stop();
        onChange();
    }

    function isRecording() {
        return Boolean(recording);
    }

    function isRequestingMicrophone() {
        return Boolean(pendingRequest);
    }

    function isFinishing() {
        return finishing;
    }

    function elapsedSeconds() {
        return recording ? (performance.now() - recording.startTime) / 1000 : 0;
    }

    return {
        start,
        cancel,
        finish,
        isRecording,
        isRequestingMicrophone,
        isFinishing,
        elapsedSeconds,
    };
}

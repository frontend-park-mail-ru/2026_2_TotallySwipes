import { resolveChatMediaUrl } from '../../api/api.js';
import type { ChatCard, ChatDetails, ChatMessage } from '../../api/api.types.js';
import type { AccentColor } from '../../colors.js';
import { isPlaceSearchEnabled } from '../../feature-flags.js';
import { interestColor, interestIconUrl, interestLabel } from '../../interests.js';
import { subscribeToRuntimeConfig } from '../../runtime-config.js';
import { getElement } from '../../utils/dom.js';
import { formatAudioDuration } from '../../utils/format.js';
import chatComposerHbs from '../chat-composer/chat-composer.hbs';
import chatMessageHbs from '../chat-message/chat-message.hbs';
import { pillTemplate } from '../pill/pill.js';
import chatBodyHbs from './__body/chat__body.hbs';
import chatHbs from './chat.hbs';

const interestColors = new Map<string, AccentColor>([
    ['hiking', 'sun'],
    ['coffee', 'lilac'],
]);

const timeFormat = new Intl.DateTimeFormat('ru', { hour: '2-digit', minute: '2-digit' });

export type MessagePayload =
    | { type: 'text'; text: string }
    | { type: 'voice' | 'video_note'; file: Blob; durationSeconds: number };

interface ChatViewState {
    details?: ChatDetails;
    preview?: ChatCard;
    notice?: string;
    canRetryLoad?: boolean;
    messages?: ChatMessage[];
    hasOlderMessages?: boolean;
}

interface OutgoingMessageView {
    text?: string;
    audioUrl?: string;
    durationSeconds?: number;
    createdAt: Date;
    isFailed: boolean;
}

function chatMessageTemplate(
    message: ChatMessage,
    userId: number,
    peerLastReadSeq: number,
): string {
    if (message.sender_id === null) {
        return chatMessageHbs({
            text: message.text,
            seq: message.seq,
            isSystem: true,
            mix: 'chat-history__message chat-history__message_direction_center',
        });
    }

    const isOutgoing = message.sender_id === userId;
    const isIncoming = !isOutgoing;
    const isRead = message.seq <= peerLastReadSeq;
    const direction = isOutgoing ? 'out' : 'in';
    const attachment = message.deleted_at ? null : message.attachment;
    const mediaUrl = attachment?.url ? resolveChatMediaUrl(attachment.url) : undefined;
    const audioUrl = message.type === 'voice' ? mediaUrl : undefined;
    const videoUrl = message.type === 'video_note' ? mediaUrl : undefined;
    const durationSeconds = attachment?.duration_seconds;
    let text = message.text ?? 'Сообщение недоступно';
    if (message.type === 'voice' && !audioUrl) {
        text = message.deleted_at ? 'Сообщение удалено' : 'Голосовое сообщение недоступно';
    }
    if (message.type === 'video_note' && !videoUrl) {
        text = message.deleted_at ? 'Сообщение удалено' : 'Кружочек недоступен';
    }

    return chatMessageHbs({
        text,
        timestamp: message.created_at,
        time: timeFormat.format(new Date(message.created_at)),
        seq: message.seq,
        isOutgoing,
        isIncoming,
        isRead,
        audioUrl,
        videoUrl,
        durationSeconds,
        duration: durationSeconds === undefined ? '–:––' : formatAudioDuration(durationSeconds),
        statusLabel: isRead ? 'Прочитано' : 'Отправлено',
        mix: `chat-history__message chat-history__message_direction_${direction}`,
    });
}

function chatBodyTemplate(
    { details, notice, canRetryLoad, messages }: ChatViewState,
    userId: number,
): string {
    if (!details) return chatBodyHbs({ notice, canRetryLoad });

    const interests = details.is_empty
        ? details.common_tags
              .map((tag) =>
                  pillTemplate({
                      color: interestColors.get(tag) ?? interestColor(tag),
                      icon: interestIconUrl(tag),
                      text: interestLabel(tag),
                      size: 'l',
                      mix: 'chat__interest',
                  }),
              )
              .join('')
        : '';

    const bubbles = (messages ?? []).map((message) =>
        chatMessageTemplate(message, userId, details.peer_last_read_seq),
    );

    return chatBodyHbs({
        hasDetails: true,
        isEmpty: details.is_empty,
        interests,
        bubbles,
    });
}

function initChatHeader(header: HTMLElement, signal: AbortSignal) {
    const profileLink = getElement<HTMLAnchorElement>(header, '.chat__peer');
    const actions = getElement(header, '.chat__actions');
    const meetingLink = getElement<HTMLAnchorElement>(header, '.chat__meeting');
    const photo = getElement<HTMLImageElement>(header, '.chat__photo');
    const initial = getElement(header, '.chat__initial');
    const nameText = getElement(header, '.chat__name-text');
    const ageText = getElement(header, '.chat__age');
    let canMeetup = false;

    function syncMeetup() {
        const hidden = !canMeetup || !isPlaceSearchEnabled();
        actions.hidden = hidden;
        meetingLink.hidden = hidden;
    }

    function setCanMeetup(available: boolean) {
        canMeetup = available;
        syncMeetup();
    }

    signal.addEventListener('abort', subscribeToRuntimeConfig(syncMeetup), { once: true });

    function updateHeader(chat: ChatCard | undefined) {
        header.classList.toggle('chat__header_empty', !chat);
        profileLink.hidden = !chat;
        if (!chat) return;

        const { peer, match_id: matchId } = chat;
        const name = peer.name ?? 'Собеседник';
        profileLink.href = `/profile/${peer.user_id}`;
        meetingLink.href = `/matches/${matchId}/places`;
        nameText.textContent = name;
        ageText.textContent = peer.age === null ? '' : `,\u00a0${peer.age}`;
        ageText.hidden = peer.age === null;
        initial.textContent = name.charAt(0);
        initial.hidden = Boolean(peer.avatar_url);
        photo.hidden = !peer.avatar_url;
        if (peer.avatar_url && photo.getAttribute('src') !== peer.avatar_url) {
            photo.src = peer.avatar_url;
        }
    }

    return { updateHeader, setCanMeetup };
}

export function chatTemplate(): string {
    return chatHbs({ body: chatBodyHbs({}), composer: chatComposerHbs() });
}

export function initChatPanel(
    panel: HTMLElement,
    userId: number,
    onVisibleRead: (chatId: string, seq: number) => void,
    onLoadOlderMessages: () => void,
    onRetry: (messageId: string) => void,
    onRetryLoad: () => void,
) {
    const listeners = new AbortController();
    const header = getElement(panel, '.chat__header');
    const { updateHeader, setCanMeetup } = initChatHeader(header, listeners.signal);
    const body = getElement(panel, '.chat__body');
    const historyButton = getElement<HTMLButtonElement>(panel, '.chat__load-more');
    const composer = getElement(panel, '.chat__composer');
    const input = getElement<HTMLInputElement>(composer, '.chat-composer__input');
    const defaultPlaceholder = input.placeholder;
    const defaultInputLabel = input.ariaLabel;
    const viewport = window.visualViewport;
    let currentChatId: string | undefined;
    let currentDetails: ChatDetails | undefined;
    let hasOlderMessages = false;
    let renderedMessageIds = new Set<string>();
    let playingMedia: HTMLMediaElement | undefined;

    function checkVisibleRead() {
        if (!currentDetails || !panel.isConnected || document.hidden || listeners.signal.aborted)
            return;

        const historyBounds = body.getBoundingClientRect();
        const visibleViewport =
            viewport && (viewport.scale !== 1 || document.activeElement === input)
                ? viewport
                : undefined;
        const viewportTop = visibleViewport?.offsetTop ?? 0;
        const viewportHeight = visibleViewport?.height ?? window.innerHeight;
        const top = Math.max(historyBounds.top, viewportTop);
        const bottom = Math.min(historyBounds.bottom, viewportTop + viewportHeight);
        let seq = 0;
        for (const message of body.querySelectorAll<HTMLElement>('[data-incoming][data-seq]')) {
            const bounds = message.getBoundingClientRect();
            if (bounds.width > 0 && bounds.bottom > top && bounds.bottom <= bottom) {
                seq = Math.max(seq, Number(message.dataset.seq));
            }
        }
        if (seq > 0) onVisibleRead(currentDetails.chat.chat_id, seq);
    }

    function updateHistoryButtonVisibility() {
        historyButton.hidden = !hasOlderMessages || body.scrollTop > 1;
    }

    function updateViewport() {
        updateHistoryButtonVisibility();
        checkVisibleRead();
    }

    const readListenerOptions = { passive: true, signal: listeners.signal };
    if (viewport) {
        let viewportFrame: number | undefined;
        const syncChatViewport = () => {
            const wasAtEnd = body.scrollHeight - body.scrollTop - body.clientHeight <= 1;
            if (
                document.activeElement === input &&
                viewport.scale === 1 &&
                viewport.height < window.innerHeight
            ) {
                panel.style.setProperty('--chat-viewport-top', `${viewport.offsetTop}px`);
                panel.style.setProperty('--chat-viewport-height', `${viewport.height}px`);
            } else {
                panel.style.removeProperty('--chat-viewport-top');
                panel.style.removeProperty('--chat-viewport-height');
            }
            if (wasAtEnd) body.scrollTop = body.scrollHeight;
            updateViewport();
        };
        const scheduleViewportSync = () => {
            if (viewportFrame !== undefined) return;

            viewportFrame = window.requestAnimationFrame(() => {
                viewportFrame = undefined;
                syncChatViewport();
            });
        };
        viewport.addEventListener('resize', scheduleViewportSync, readListenerOptions);
        viewport.addEventListener('scroll', scheduleViewportSync, readListenerOptions);
        input.addEventListener('focus', syncChatViewport, readListenerOptions);
        input.addEventListener('blur', syncChatViewport, readListenerOptions);
        listeners.signal.addEventListener(
            'abort',
            () => {
                if (viewportFrame !== undefined) window.cancelAnimationFrame(viewportFrame);
            },
            { once: true },
        );
        syncChatViewport();
    }
    body.addEventListener('scroll', updateViewport, readListenerOptions);
    historyButton.addEventListener('click', onLoadOlderMessages, { signal: listeners.signal });
    window.addEventListener('scroll', checkVisibleRead, readListenerOptions);
    window.addEventListener('resize', updateViewport, readListenerOptions);
    document.addEventListener('visibilitychange', checkVisibleRead, readListenerOptions);

    body.addEventListener(
        'click',
        (event) => {
            if (!(event.target instanceof Element)) return;

            if (event.target.closest('.chat__retry-load')) {
                onRetryLoad();
                return;
            }

            const play = event.target.closest('.chat-message__play');
            const mediaBubble = play?.closest('.chat-message');
            if (mediaBubble) {
                const media = getElement<HTMLMediaElement>(
                    mediaBubble,
                    '.chat-message__audio, .chat-message__video',
                );
                if (media.paused) {
                    if (playingMedia !== media) playingMedia?.pause();
                    playingMedia = media;
                    const errorLabel = getElement(
                        mediaBubble,
                        '.chat-message__audio-error, .chat-message__video-error',
                    );
                    errorLabel.hidden = true;
                    media.play().catch((error: DOMException) => {
                        if (error.name !== 'AbortError') errorLabel.hidden = false;
                    });
                } else {
                    media.pause();
                }
                return;
            }

            const button = event.target.closest('.chat-message__retry');
            const bubble = button?.closest<HTMLElement>('.chat-message');
            const messageId = bubble?.dataset.messageId;
            if (messageId) onRetry(messageId);
        },
        { signal: listeners.signal },
    );

    function updateMediaPlayer(event: Event) {
        const media = event.target;
        if (!(media instanceof HTMLMediaElement)) return;

        const bubble = media.closest('.chat-message');
        if (!bubble) return;

        if (event.type === 'timeupdate') {
            if (!(media instanceof HTMLAudioElement)) return;
            const duration = Number.isFinite(media.duration)
                ? media.duration
                : Number(media.dataset.duration);
            if (duration > 0) {
                getElement<HTMLProgressElement>(bubble, '.chat-message__progress').value =
                    media.currentTime / duration;
            }
            return;
        }

        const playing = !media.paused && !media.ended && !media.error;
        const button = getElement<HTMLButtonElement>(bubble, '.chat-message__play');
        button.classList.toggle('chat-message__play_playing', playing);
        if (media instanceof HTMLVideoElement) {
            button.ariaLabel = playing ? 'Приостановить кружочек' : 'Воспроизвести кружочек';
            if (event.type === 'error')
                getElement(bubble, '.chat-message__video-error').hidden = false;
        }
        if (event.type === 'playing') {
            const marker = bubble.querySelector<HTMLElement>('.chat-message__unplayed');
            if (marker) marker.hidden = true;
        }
    }
    // события аудио и медиа не всплывают слушаем их на ленте в фазе капчур
    for (const type of ['play', 'playing', 'pause', 'ended', 'timeupdate', 'error']) {
        body.addEventListener(type, updateMediaPlayer, { capture: true, signal: listeners.signal });
    }

    function pausePlayback() {
        playingMedia?.pause();
        playingMedia = undefined;
    }

    function dispose() {
        pausePlayback();
        listeners.abort();
    }

    function updatePeerReadPosition(peerId: number, seq: number) {
        if (!currentDetails || currentDetails.chat.peer.user_id !== peerId) return;
        if (seq <= currentDetails.peer_last_read_seq) return;

        currentDetails = { ...currentDetails, peer_last_read_seq: seq };
        for (const message of body.querySelectorAll<HTMLElement>('.chat-message[data-seq]')) {
            if (Number(message.dataset.seq) > seq) continue;

            const status = message.querySelector(
                '.chat-message__status:not(.chat-message__status_read)',
            );
            if (!status) continue;

            status.classList.add('chat-message__status_read');
            status.setAttribute('aria-label', 'Прочитано');
        }
    }

    function updateChat(state: ChatViewState = {}) {
        const { details, preview, messages = [] } = state;
        currentDetails = details;
        const chat = details?.chat ?? preview;
        const messagingBlocked = details?.messaging.can_send === false;
        if (currentChatId !== chat?.chat_id || messagingBlocked) {
            currentChatId = chat?.chat_id;
            input.value = '';
        }

        updateHeader(chat);
        composer.hidden = !chat;
        input.readOnly = !details;
        input.disabled = messagingBlocked;
        input.placeholder = messagingBlocked ? 'Пользователь заблокирован' : defaultPlaceholder;
        input.ariaLabel = messagingBlocked ? input.placeholder : defaultInputLabel;
        hasOlderMessages = state.hasOlderMessages === true;
        updateHistoryButton('ready');

        const messageIds = new Set<string>();
        const uniqueMessages = messages.filter(({ message_id }) => {
            if (messageIds.has(message_id)) return false;

            messageIds.add(message_id);
            return true;
        });
        pausePlayback();
        body.innerHTML = chatBodyTemplate({ ...state, messages: uniqueMessages }, userId);
        renderedMessageIds = messageIds;
        body.scrollTop = details ? body.scrollHeight : 0;
        updateHistoryButtonVisibility();
    }

    function updateHistoryButton(state: 'loading' | 'ready' | 'retry') {
        historyButton.disabled = state === 'loading';
        historyButton.textContent = {
            loading: 'Загрузка истории…',
            ready: 'Загрузить ещё',
            retry: 'Повторить загрузку истории',
        }[state];
    }

    function prependMessages(messages: ChatMessage[], hasMore: boolean) {
        const history = body.querySelector('.chat-history');
        if (!currentDetails || !history) return;

        const bubbles: string[] = [];
        for (const message of messages) {
            if (renderedMessageIds.has(message.message_id)) continue;

            bubbles.push(chatMessageTemplate(message, userId, currentDetails.peer_last_read_seq));
            renderedMessageIds.add(message.message_id);
        }

        if (bubbles.length > 0) {
            const firstMessage = history.firstElementChild;
            const previousTop = firstMessage?.getBoundingClientRect().top;
            history.insertAdjacentHTML('afterbegin', bubbles.join(''));
            historyButton.hidden = true;

            if (firstMessage && previousTop !== undefined) {
                body.scrollTop += firstMessage.getBoundingClientRect().top - previousTop;
            }
        }

        hasOlderMessages = hasMore;
        updateHistoryButton('ready');
        updateViewport();
    }

    function findOutgoingMessage(messageId: string) {
        return body.querySelector(`.chat-message[data-message-id="${CSS.escape(messageId)}"]`);
    }

    function updateOutgoingMessage(
        chatId: string,
        messageId: string,
        { text, audioUrl, durationSeconds, createdAt, isFailed }: OutgoingMessageView,
    ) {
        if (!currentDetails || currentDetails.chat.chat_id !== chatId) return;

        const bubble = chatMessageHbs({
            text,
            audioUrl,
            durationSeconds,
            duration: durationSeconds === undefined ? '–:––' : formatAudioDuration(durationSeconds),
            timestamp: createdAt.toISOString(),
            time: timeFormat.format(createdAt),
            isOutgoing: true,
            isPending: !isFailed,
            isFailed,
            messageId,
            mix: 'chat-history__message chat-history__message_direction_out',
        });

        const current = findOutgoingMessage(messageId);
        if (current) {
            current.outerHTML = bubble;
            updateHistoryButtonVisibility();
            return;
        }

        const history = body.querySelector('.chat-history');
        if (history) {
            history.insertAdjacentHTML('beforeend', bubble);
        } else {
            body.innerHTML = chatBodyHbs({ bubbles: [bubble] });
        }

        body.scrollTop = body.scrollHeight;
        updateHistoryButtonVisibility();
    }

    function appendMessage(chatId: string, message: ChatMessage, messageId?: string) {
        if (!panel.isConnected || !currentDetails || currentDetails.chat.chat_id !== chatId) return;
        if (messageId) findOutgoingMessage(messageId)?.remove();
        if (renderedMessageIds.has(message.message_id)) return;

        const scrollToEnd =
            message.sender_id === userId ||
            body.scrollHeight - body.scrollTop - body.clientHeight <= 1;
        const history = body.querySelector('.chat-history');

        if (history) {
            const bubble = chatMessageTemplate(message, userId, currentDetails.peer_last_read_seq);
            const firstOutgoing = history.querySelector('.chat-message[data-message-id]');
            if (firstOutgoing) firstOutgoing.insertAdjacentHTML('beforebegin', bubble);
            else history.insertAdjacentHTML('beforeend', bubble);
            renderedMessageIds.add(message.message_id);
        } else {
            updateChat({ details: { ...currentDetails, is_empty: false }, messages: [message] });
        }

        if (scrollToEnd) body.scrollTop = body.scrollHeight;
        updateViewport();
    }

    return {
        updateChat,
        setCanMeetup,
        appendMessage,
        updateOutgoingMessage,
        prependMessages,
        updateHistoryButton,
        updatePeerReadPosition,
        checkVisibleRead,
        pausePlayback,
        dispose,
    };
}

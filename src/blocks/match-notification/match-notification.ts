import type { MatchCreatedData } from '../../api/api.types.js';
import { getElement } from '../../utils/dom.js';
import matchNotificationHbs from './match-notification.hbs';

const MATCH_MESSAGE = 'Это взаимно! У вас новый метч!';
const SUPERLIKE_MESSAGE = 'У вас новый метч благодаря суперлайку!';
const VISIBLE_CLASS = 'match-notification-overlay_visible';
const IMMEDIATE_CLASS = 'match-notification-overlay_immediate';
const READING_TIME = 4000;

let notification: { overlay: HTMLDivElement; text: HTMLElement; status: HTMLElement } | undefined;
let visibilityTimer: number | undefined;
const overlayObserver = new MutationObserver(() => {
    if (notification && !notification.overlay.isConnected) clearMatchNotification();
});

export function initMatchNotification() {
    if (notification && notification.overlay.isConnected) return notification;
    clearMatchNotification();

    const overlay = document.createElement('div');
    overlay.className = 'match-notification-overlay';
    overlay.innerHTML = matchNotificationHbs({ message: MATCH_MESSAGE });
    document.body.append(overlay);

    const text = getElement(overlay, '.match-notification__text');
    const status = getElement(overlay, '.match-notification-overlay__status');
    notification = { overlay, text, status };
    return notification;
}

export function showMatchNotification(reason?: MatchCreatedData['creation_reason']): void {
    if (document.hidden) return;
    const { overlay, text, status } = initMatchNotification();
    if (visibilityTimer !== undefined) return;

    const message = reason === 'super_like' ? SUPERLIKE_MESSAGE : MATCH_MESSAGE;
    text.textContent = message;
    overlay.classList.remove(IMMEDIATE_CLASS);

    void overlay.offsetWidth;
    overlay.classList.add(VISIBLE_CLASS);
    status.textContent = message;

    document.addEventListener('visibilitychange', hideInBackground);
    overlayObserver.observe(document.body, { childList: true });
    visibilityTimer = window.setTimeout(() => hideMatchNotification(false), READING_TIME);
}

export function clearMatchNotification(): void {
    hideMatchNotification(true);
}

function hideInBackground(): void {
    if (document.hidden) clearMatchNotification();
}

function hideMatchNotification(immediate: boolean): void {
    window.clearTimeout(visibilityTimer);
    visibilityTimer = undefined;
    overlayObserver.disconnect();
    document.removeEventListener('visibilitychange', hideInBackground);

    if (!notification) return;
    const { overlay, status } = notification;
    overlay.classList.toggle(IMMEDIATE_CLASS, immediate);
    overlay.classList.remove(VISIBLE_CLASS);
    status.textContent = '';
}

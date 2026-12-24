import { getElement } from '../../utils/dom.js';
import matchNotificationHbs from './match-notification.hbs';

const MESSAGE = 'Это взаимно! У вас новый метч!';
const VISIBLE_CLASS = 'match-notification-overlay_visible';
const IMMEDIATE_CLASS = 'match-notification-overlay_immediate';
const READING_TIME = 4000;

let notification: { overlay: HTMLDivElement; status: HTMLElement } | undefined;
let visibilityTimer: number | undefined;
const overlayObserver = new MutationObserver(() => {
    if (notification && !notification.overlay.isConnected) clearMatchNotification();
});

export function initMatchNotification() {
    if (notification && notification.overlay.isConnected) return notification;
    clearMatchNotification();

    const overlay = document.createElement('div');
    overlay.className = 'match-notification-overlay';
    overlay.innerHTML = matchNotificationHbs({ message: MESSAGE });
    document.body.append(overlay);

    const status = getElement(overlay, '.match-notification-overlay__status');
    notification = { overlay, status };
    return notification;
}

export function showMatchNotification(): void {
    if (document.hidden) return;
    const { overlay, status } = initMatchNotification();
    if (visibilityTimer !== undefined) return;

    overlay.classList.remove(IMMEDIATE_CLASS);

    void overlay.offsetWidth;
    overlay.classList.add(VISIBLE_CLASS);
    status.textContent = MESSAGE;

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

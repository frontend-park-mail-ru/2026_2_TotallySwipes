import matchNotificationHbs from './match-notification.hbs';

export function showMatchNotification(): void {
    let overlay = document.querySelector('.match-notification-overlay');
    if (!overlay) {
        overlay = document.createElement('div');
        overlay.className = 'match-notification-overlay';
        overlay.innerHTML = matchNotificationHbs();
        document.body.append(overlay);
    }

    const visibleClass = 'match-notification-overlay_visible';
    if (overlay.classList.contains(visibleClass)) return;

    overlay.classList.add(visibleClass);
    window.setTimeout(() => {
        overlay.classList.remove(visibleClass);
    }, 2000);
}

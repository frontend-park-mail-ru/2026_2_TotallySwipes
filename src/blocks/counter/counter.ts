export function animateUnreadIncrease(badge: HTMLElement): void {
    badge.animate([{ scale: '1' }, { scale: '1.12' }, { scale: '1' }], {
        duration: 200,
        easing: 'ease-out',
    });
}

import { getElement } from '../../../utils/dom.js';

export function initFlagRollout(root: HTMLElement) {
    const toggle = getElement<HTMLInputElement>(root, '.flag-rollout__switch');
    const range = getElement<HTMLInputElement>(root, '.flag-rollout__range');
    const percent = getElement<HTMLOutputElement>(root, '.flag-rollout__percent');
    const hint = getElement(root, '.flag-rollout__hint');
    const policy = getElement(root, '.flag-rollout__policy');

    function sync(): void {
        percent.value = `${range.value}%`;
        if (!toggle.checked) {
            hint.textContent =
                'Флаг выключен для всех. Персональные включения тоже приостановлены.';
        } else if (range.value === '0') {
            hint.textContent =
                'При 0% флаг доступен только пользователям с персональным включением.';
        } else {
            hint.textContent = 'Процент применяется к пользователям без персонального правила.';
        }
    }

    toggle.addEventListener('change', sync);
    range.addEventListener('input', sync);

    return {
        sync,
        setPolicy(name: string) {
            policy.textContent = name
                ? `Регламент «${name}». Повышение процента идёт по ступеням.`
                : '';
            policy.hidden = !name;
        },
    };
}

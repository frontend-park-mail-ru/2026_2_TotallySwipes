import { type SwipeAction } from '../../api/api.types.js';

const SWIPE_THRESHOLD = 120;
const TAP_THRESHOLD = 5;
const ROTATION_COEF = 0.05;
const STAMP_REARM_RATIO = 0.8;
const TRANSITION_GRACE_MS = 50;
const TEAR_BEFORE_RELEASE = 0.85;
const ALL_DIRECTIONS: SwipeAction[] = ['like', 'dislike', 'super'];

interface DragInfo {
    pointerId: number;
    threshold: number;
    startX: number;
    startY: number;
    card: HTMLElement;
    dx: number;
    dy: number;
    stamp: HTMLElement | null;
}

interface StackOptions {
    onSwipe: (
        card: HTMLElement,
        direction: SwipeAction,
        animationFinished: Promise<boolean>,
    ) => void;
    onTap?: (card: HTMLElement, clientX: number, clientY: number) => void;
    canSwipe?: (direction: SwipeAction) => boolean;
    directions?: SwipeAction[];
    previewNextCard?: boolean;
    trackLikeProgress?: boolean;
}

interface StackOperation {
    card: HTMLElement;
    finish: (completed: boolean) => void;
}

function clamp01(value: number): number {
    return Math.min(Math.max(value, 0), 1);
}

function getDirection(dx: number, dy: number, directions: SwipeAction[]): SwipeAction | null {
    if (Math.abs(dx) > Math.abs(dy)) {
        const direction = dx > 0 ? 'like' : 'dislike';
        return directions.includes(direction) ? direction : null;
    }

    return dy < 0 && directions.includes('super') ? 'super' : null;
}

function toMilliseconds(value: string) {
    const time = Number.parseFloat(value);
    return value.trim().endsWith('ms') ? time : time * 1000;
}

function getTransformTransitionMs(card: HTMLElement) {
    const style = getComputedStyle(card);
    const properties = style.transitionProperty.split(',').map((property) => property.trim());
    const durations = style.transitionDuration.split(',').map(toMilliseconds);
    const delays = style.transitionDelay.split(',').map(toMilliseconds);

    for (let index = properties.length - 1; index >= 0; index--) {
        if (properties[index] === 'all' || properties[index] === 'transform') {
            return Math.max(0, durations[index % durations.length] + delays[index % delays.length]);
        }
    }

    return 0;
}

/**
 * Расставляет модификаторы слоёв: у верхней карточки layer_1.
 *
 * @param {HTMLElement} stackElement
 */
export function updateLayers(stackElement: HTMLElement) {
    const cards = [...stackElement.children].reverse();

    cards.forEach((card, index) => {
        card.classList.remove(
            'swipe-stack__card_layer_1',
            'swipe-stack__card_layer_2',
            'swipe-stack__card_layer_3',
        );
        card.classList.add(`swipe-stack__card_layer_${index + 1}`);
        card.toggleAttribute('inert', index !== 0);
    });
}

/**
 * Выставляет прозрачность штампов лайка, дизлайка и суперлайка по смещению карточки.
 *
 * @param {HTMLElement} card
 * @param {number} dx
 * @param {number} dy
 */
function setStamps(card: HTMLElement, dx: number, dy: number, threshold: number) {
    if (threshold === 0) return;
    card.style.setProperty('--swipe-like', String(clamp01(dx / threshold)));
    card.style.setProperty('--swipe-dislike', String(clamp01(-dx / threshold)));
    card.style.setProperty('--swipe-super', String(clamp01(-dy / threshold)));
}

/**
 * Возвращает карточку на место и прячет штампы.
 *
 * @param {HTMLElement} card
 */
function resetCard(card: HTMLElement) {
    card.style.transform = '';
    card.style.removeProperty('--swipe-tear');
    for (const direction of ALL_DIRECTIONS) {
        card.style.removeProperty(`--swipe-${direction}`);
    }
}

/**
 * Включает перетаскивание верхней карточки стопки.
 *
 * @param {HTMLElement} stackElement - Контейнер карточек, верхняя - последняя.
 * @param {Object} params
 * @param {function} params.onSwipe - Вызывается при принятии свайпа.
 *     animationFinished сообщает, была ли карточка удалена после вылета.
 * @param {string[]} [params.directions] - Направления, доступные для свайпа жестом.
 *     По умолчанию все.
 * Возвращает действия с карточками и очистку стека при уходе со страницы.
 */
export function initStack(
    stackElement: HTMLElement,
    {
        onSwipe,
        onTap,
        canSwipe,
        directions = ALL_DIRECTIONS,
        previewNextCard,
        trackLikeProgress,
    }: StackOptions,
) {
    const listeners = new AbortController();
    const options = { signal: listeners.signal };
    let operation: StackOperation | null = null;
    let drag: DragInfo | null = null;

    stackElement.addEventListener('pointerdown', startDrag, options);
    stackElement.addEventListener('pointermove', moveDrag, options);
    stackElement.addEventListener('pointerup', finishDrag, options);
    stackElement.addEventListener('pointercancel', abortDrag, options);
    stackElement.addEventListener('lostpointercapture', abortDrag, options);

    function startDrag(event: PointerEvent) {
        if (
            isStackAnimating() ||
            !event.isPrimary ||
            event.button !== 0 ||
            !(event.target instanceof Element)
        ) {
            return;
        }

        const top = stackElement.lastElementChild;

        if (!(top instanceof HTMLElement)) return;
        if (drag) return;

        if (event.target.closest('.swipe-stack__card') !== top) return;

        if (event.target.closest('a, button')) return;

        let threshold = SWIPE_THRESHOLD;
        if (event.pointerType === 'touch') {
            threshold = Math.min(SWIPE_THRESHOLD, Math.ceil(top.clientWidth / 3));
        }

        drag = {
            pointerId: event.pointerId,
            threshold,
            startX: event.clientX,
            startY: event.clientY,
            card: top,
            dx: 0,
            dy: 0,
            stamp: null,
        };

        drag.card.setPointerCapture(event.pointerId);
        drag.card.classList.add('swipe-stack__card_dragging');
        if (previewNextCard) stackElement.classList.add('swipe-stack_previewing');
    }

    function moveDrag(event: PointerEvent) {
        const gesture = getDrag(event);
        if (!gesture) return;
        const { card, startX, startY, threshold } = gesture;
        const dx = event.clientX - startX;
        const dy = event.clientY - startY;
        gesture.dx = dx;
        gesture.dy = dy;

        positionDraggedCard(gesture);

        const superAvailable = directions.includes('super') && (!canSwipe || canSwipe('super'));
        setStamps(card, dx, superAvailable ? dy : 0, threshold);
        if (previewNextCard) updatePreview(gesture);
    }

    function finishDrag(event: PointerEvent) {
        const gesture = getDrag(event);
        if (!gesture) return;
        const { card, dx, dy, threshold, stamp } = gesture;

        const isTap = Math.abs(dx) < TAP_THRESHOLD && Math.abs(dy) < TAP_THRESHOLD;
        const direction = getDirection(dx, dy, directions);
        if (!isTap && direction && Math.max(Math.abs(dx), Math.abs(dy)) > threshold) {
            endDrag(gesture);
            swipe(card, direction, stamp);
            return;
        }

        if (isTap && onTap) onTap(card, event.clientX, event.clientY);
        cancelDrag(gesture);
    }

    function abortDrag(event: PointerEvent) {
        if (drag && drag.pointerId === event.pointerId) cancelDrag(drag);
    }

    function positionDraggedCard({ card, dx, dy, threshold }: DragInfo) {
        let x = dx;
        if (trackLikeProgress && threshold > 0) {
            const progress = clamp01((dx - Math.abs(dy)) / threshold);
            card.style.setProperty('--swipe-tear', String(progress * TEAR_BEFORE_RELEASE));

            x = dx / (1 + 2.5 * progress);
        }
        const rotation = x * ROTATION_COEF;
        card.style.transform = `translate(${x}px, calc(${dy}px + var(--swipe-stack-rest-y))) rotate(${rotation}deg)`;
    }

    function accentStamp(card: HTMLElement, direction: SwipeAction) {
        const stamp = card.querySelector<HTMLElement>(`[data-swipe-stamp="${direction}"]`);
        stamp?.setAttribute('data-swipe-threshold', '');
        return stamp;
    }

    function updatePreview(gesture: DragInfo) {
        const { card, dx, dy, threshold } = gesture;
        const direction = getDirection(dx, dy, directions);
        const allowed = direction && (!canSwipe || canSwipe(direction));
        const distance = Math.max(Math.abs(dx), Math.abs(dy));
        if (
            gesture.stamp &&
            (!allowed ||
                gesture.stamp.dataset.swipeStamp !== direction ||
                distance < threshold * STAMP_REARM_RATIO)
        ) {
            gesture.stamp.removeAttribute('data-swipe-threshold');
            gesture.stamp = null;
        }

        const progress =
            allowed && threshold > 0 && distance > TAP_THRESHOLD ? distance / threshold : 0;
        stackElement.style.setProperty('--swipe-stack-preview', String(clamp01(progress)));

        if (direction && allowed && distance > threshold && !gesture.stamp)
            gesture.stamp = accentStamp(card, direction);
    }

    function clearPreview() {
        if (!previewNextCard) return;
        stackElement.classList.remove('swipe-stack_previewing');
        stackElement.style.removeProperty('--swipe-stack-preview');
    }

    function endDrag({ card, pointerId }: DragInfo) {
        drag = null;
        card.classList.remove('swipe-stack__card_dragging');
        if (card.hasPointerCapture(pointerId)) card.releasePointerCapture(pointerId);
    }

    function cancelDrag(gesture: DragInfo) {
        endDrag(gesture);
        gesture.stamp?.removeAttribute('data-swipe-threshold');
        clearPreview();
        resetCard(gesture.card);
    }

    function getDrag(event: PointerEvent) {
        if (!drag || drag.pointerId !== event.pointerId) return null;
        if (drag.card !== stackElement.lastElementChild) {
            cancelDrag(drag);
            return null;
        }
        return drag;
    }

    function ownsCard(card: HTMLElement) {
        return stackElement.isConnected && card.parentElement === stackElement;
    }

    /**
     * @returns {boolean} Идёт ли сейчас анимация карточки.
     */
    function isStackAnimating() {
        if (operation && !ownsCard(operation.card)) operation.finish(false);
        if (drag && (!ownsCard(drag.card) || drag.card !== stackElement.lastElementChild)) {
            cancelDrag(drag);
        }

        return operation !== null;
    }

    function animateCard(
        card: HTMLElement,
        direction: SwipeAction,
        returning: boolean,
        stamp?: HTMLElement | null,
    ) {
        const leavingClass = `swipe-stack__card_leaving_${direction}`;
        const current: StackOperation = { card, finish };
        let resolveAnimation: ((removed: boolean) => void) | undefined;
        operation = current;

        function finish(completed: boolean) {
            if (operation !== current) return;
            operation = null;
            card.removeEventListener('transitionend', onTransition);
            card.removeEventListener('transitioncancel', onTransition);
            window.clearTimeout(timer);

            const shouldRemove = completed && !returning && ownsCard(card);
            if (shouldRemove) card.remove();
            card.classList.remove(leavingClass);
            stamp?.removeAttribute('data-swipe-threshold');
            clearPreview();
            resetCard(card);

            if (resolveAnimation) resolveAnimation(shouldRemove);
        }

        function onTransition(event: TransitionEvent) {
            if (
                event.target !== card ||
                event.propertyName !== 'transform' ||
                event.pseudoElement
            ) {
                return;
            }
            if (transition?.playState !== 'running') finish(true);
        }

        card.addEventListener('transitionend', onTransition);
        card.addEventListener('transitioncancel', onTransition);
        if (returning) {
            card.classList.add(leavingClass, 'swipe-stack__card_return-start');
            //
            void card.offsetWidth;
            card.classList.remove(leavingClass, 'swipe-stack__card_return-start');
        } else {
            resetCard(card);
            card.style.setProperty(`--swipe-${direction}`, '1');
            card.classList.add(leavingClass);
        }
        const duration = getTransformTransitionMs(card);
        const transition =
            duration > 0
                ? card
                      .getAnimations()
                      .find(
                          (animation) =>
                              animation instanceof CSSTransition &&
                              animation.transitionProperty === 'transform',
                      )
                : undefined;
        const timer = transition
            ? window.setTimeout(() => finish(true), duration + TRANSITION_GRACE_MS)
            : undefined;
        if (!returning) {
            const animationFinished = new Promise<boolean>((resolve) => {
                resolveAnimation = resolve;
            });
            onSwipe(card, direction, animationFinished);
        }
        if (!transition) finish(true);
    }

    /**
     * Анимирует уход верхней карточки и удаляет её.
     *
     * @param {'like'|'dislike'|'super'} direction
     */
    function swipe(card: HTMLElement, direction: SwipeAction, stamp?: HTMLElement | null) {
        if (
            listeners.signal.aborted ||
            isStackAnimating() ||
            !ownsCard(card) ||
            card !== stackElement.lastElementChild
        )
            return;
        if (drag && drag.card === card) return;
        if (canSwipe && !canSwipe(direction)) {
            stamp?.removeAttribute('data-swipe-threshold');
            clearPreview();
            resetCard(card);
            return;
        }

        if (previewNextCard) {
            stackElement.classList.remove('swipe-stack_previewing');
            stackElement.style.setProperty('--swipe-stack-preview', '1');
            stamp ??= accentStamp(card, direction);
        }

        animateCard(card, direction, false, stamp);
    }

    /**
     * Анимирует возврат уже вставленной карточки оттуда, куда она улетела.
     *
     * @param {HTMLElement} card - Карточка, только что вставленная наверх стопки.
     * @param {'like'|'dislike'|'super'} direction - Куда карточка улетала.
     */
    function unswipe(card: HTMLElement, direction: SwipeAction) {
        if (
            listeners.signal.aborted ||
            isStackAnimating() ||
            !ownsCard(card) ||
            card !== stackElement.lastElementChild
        )
            return;
        if (drag) cancelDrag(drag);
        if (getTransformTransitionMs(card) === 0) return;

        animateCard(card, direction, true);
    }

    function dispose() {
        listeners.abort();
        if (drag) cancelDrag(drag);
        operation?.finish(false);
    }

    return { swipe, unswipe, isStackAnimating, dispose };
}

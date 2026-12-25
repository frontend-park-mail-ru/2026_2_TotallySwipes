import { pillTemplate } from '../pill/pill.js';
import type { AccentColor } from '../../colors.js';
import { stepsTemplate } from '../steps/steps.js';
import type { StepState } from '../steps/steps.js';
import { scaleTemplate } from '../scale/scale';
import type { ScaleCaption } from '../scale/scale';
import { showModal } from '../modal/modal.js';
import {
    ApiError,
    getCurrentUser,
    getCurrentTest,
    getMyTestResult,
    sendTestResults,
} from '../../api/api.js';
import type {
    AnswerOption,
    CompatibilityTest,
    ProfileShort,
    TestQuestion,
    TestResult,
} from '../../api/api.types.js';
import { saveDraft, loadDraft, clearDraft, saveResult } from '../../storage/test-storage.js';
import type { TestDraft } from '../../storage/test-storage.js';
import type { Router } from '../../router.js';
import { isNetworkError, showOfflineToast } from '../../network.js';
import testHbs from './test.hbs';

const COLORS: readonly AccentColor[] = ['sun', 'pink', 'sky', 'mint', 'lilac'];

const STICKERS: Record<AccentColor, string> = {
    sun: '/icons/sun.svg',
    pink: '/icons/star-pink.svg',
    sky: '/icons/star-sky.svg',
    mint: '/icons/cloud.svg',
    lilac: '/icons/star-lilac.svg',
};

const ERROR_MODAL = {
    image: '/icons/mascot-error.svg',
    title: 'Произошла ошибка',
    text: 'Похоже, что пропала связь. Попробуйте ещё раз.',
    buttonText: 'Повторить',
};

type UserId = ProfileShort['user_id'];

interface TestView {
    id: CompatibilityTest['test_id'];
    questions: TestQuestion[];
    options: AnswerOption[];
    values: AnswerOption['value'][];
    captions: ScaleCaption[];
}

interface TestState {
    current: number;
    answers: TestDraft['answers'];
    isSubmitting: boolean;
}

/**
 * @param {number} index - Индекс вопроса.
 * @returns {string} Цвет из палитры по кругу.
 */
function colorOf(index: number): AccentColor {
    return COLORS[index % COLORS.length];
}

/**
 * @param {{label: string}[]} options
 * @returns {{text: string, align: string}[]} Подписи начала, середины и конца шкалы.
 */
function toCaptions(options: AnswerOption[]): ScaleCaption[] {
    return [
        { text: options[0].label, align: 'start' },
        { text: options[Math.floor(options.length / 2)].label, align: 'center' },
        { text: options[options.length - 1].label, align: 'end' },
    ];
}

/**
 * @param {Object} data - Тест из API.
 * @returns {Object} Тест в удобном для страницы виде.
 */
function toTest(data: CompatibilityTest): TestView {
    return {
        id: data.test_id,
        questions: data.questions,
        options: data.answer_options,
        values: data.answer_options.map((option) => option.value),
        captions: toCaptions(data.answer_options),
    };
}

function isAnswered(state: TestState, question: TestQuestion): boolean {
    return state.answers[question.id] !== undefined;
}

/**
 * @param {number} index
 * @param {Object} question
 * @param {Object} state
 * @returns {'current'|'done'|'todo'}
 */
function stepState(index: number, question: TestQuestion, state: TestState): StepState {
    if (index === state.current) {
        return 'current';
    }

    if (isAnswered(state, question)) {
        return 'done';
    }

    return 'todo';
}

/**
 * @returns {Promise<Object|null>} Результат теста или null, если тест не пройден.
 */
async function fetchMyResult(): Promise<TestResult | null> {
    try {
        return await getMyTestResult();
    } catch (error) {
        if (error instanceof ApiError && error.status === 404) {
            return null;
        }

        throw error;
    }
}

/**
 * Восстанавливает состояние из черновика, отбрасывая ответы, которых нет в тесте.
 *
 * @param {Object|null} draft
 * @param {Object} test
 * @returns {{current: number, answers: Object<number, number>, isSubmitting: boolean}}
 */
function restoreState(draft: TestDraft | null, test: TestView): TestState {
    const state: TestState = { current: 0, answers: {}, isSubmitting: false };

    if (!draft || draft.testId !== test.id) {
        return state;
    }

    for (const question of test.questions) {
        const value = draft.answers?.[question.id];

        if (test.values.includes(value)) {
            state.answers[question.id] = value;
        }
    }

    if (
        draft.current !== undefined &&
        Number.isInteger(draft.current) &&
        draft.current >= 0 &&
        draft.current < test.questions.length
    ) {
        state.current = draft.current;
    }

    return state;
}

/**
 * Рендерит тест. Если тест уже пройден, переходит на результат.
 *
 * @param {HTMLElement} root
 * @param {Router} router
 */
export function renderTestPage(root: HTMLElement, router: Router): void {
    const page = document.createElement('section');
    page.className = 'test';
    root.append(page);

    /**
     * Загружает пользователя, черновик и тест. При ошибке предлагает повторить.
     */
    async function load(): Promise<void> {
        try {
            const user = await getCurrentUser();
            const userId = user.user_id;

            const draft = loadDraft(userId);
            const result = draft ? null : await fetchMyResult();

            if (!page.isConnected) {
                return;
            }

            if (result) {
                saveResult(userId, result);
                router.go('/test/result', { replace: true });
                return;
            }

            const data = await getCurrentTest();

            if (!page.isConnected) {
                return;
            }

            const test = toTest(data);
            start(userId, test, restoreState(draft, test));
        } catch (error) {
            // console.error('Не удалось загрузить тест:', error);
            if (!page.isConnected) return;

            if (isNetworkError(error)) {
                showOfflineToast();
            } else {
                showModal({ ...ERROR_MODAL, onClose: load });
            }
        }
    }

    /**
     * Запускает тест, когда пользователь и вопросы уже загружены.
     *
     * @param {number} userId
     * @param {Object} test
     * @param {Object} state
     */
    function start(userId: UserId, test: TestView, state: TestState): void {
        function total(): number {
            return test.questions.length;
        }

        function answeredCount(): number {
            return test.questions.filter((question) => isAnswered(state, question)).length;
        }

        function persist(): void {
            saveDraft(userId, { testId: test.id, current: state.current, answers: state.answers });
        }

        function render({ answerChanged = false } = {}): void {
            const color = colorOf(state.current);
            const question = test.questions[state.current];
            const answer = state.answers[question.id];
            const remaining = total() - answeredCount();

            const markup = testHbs({
                statement: question.body,
                sticker: STICKERS[color],
                total: total(),
                allAnswered: remaining === 0,
                canNext: answer !== undefined,
                isSubmitting: state.isSubmitting,
                counter: pillTemplate({
                    text: `Вопрос ${state.current + 1} из ${total()}`,
                    color,
                    icon: '/icons/sparkles.svg',
                    size: 's',
                    mix: 'test__counter',
                }),
                steps: stepsTemplate({
                    items: test.questions.map((item, index) => ({
                        number: index + 1,
                        color: colorOf(index),
                        state: stepState(index, item, state),
                    })),
                    mix: 'test__steps',
                    isInteractive: true,
                }),
                scale: scaleTemplate(
                    {
                        name: 'answer',
                        legend: `Я воспринимаю себя как ${question.body}`,
                        color,
                        options: test.options.map((option) => ({
                            ...option,
                            checked: option.value === answer,
                        })),
                        captions: test.captions,
                        disabled: state.isSubmitting,
                    },
                    'test__scale',
                ),
            });

            if (!answerChanged) {
                page.innerHTML = markup;
                return;
            }

            const template = document.createElement('template');
            template.innerHTML = markup;

            for (const selector of ['.test__steps', '.test__nav', '.test__footer']) {
                const current = page.querySelector(selector);
                const next = template.content.querySelector(selector);

                if (current && next) {
                    current.replaceWith(next);
                }
            }
        }

        /**
         * @param {number} index - Индекс вопроса. Вне диапазона ничего не делает.
         */
        function goTo(index: number): void {
            if (index < 0 || index >= total()) {
                return;
            }

            state.current = index;
            persist();
            render();
        }

        /**
         * Переходит к следующему вопросу, а с последнего - к первому неотвеченному.
         */
        function goNext(): void {
            if (state.current < total() - 1) {
                goTo(state.current + 1);
                return;
            }

            goTo(test.questions.findIndex((question) => !isAnswered(state, question)));
        }

        /**
         * Отправляет ответы, когда отвечены все вопросы.
         */
        async function submit(): Promise<void> {
            if (state.isSubmitting || answeredCount() < total()) {
                return;
            }

            state.isSubmitting = true;
            render();

            try {
                const result = await sendTestResults(
                    test.id,
                    test.questions.map((question) => ({
                        question_id: question.id,
                        value: state.answers[question.id],
                    })),
                );

                saveResult(userId, result);
                clearDraft(userId);

                if (page.isConnected) {
                    router.go('/test/result');
                }
            } catch (error) {
                // console.error('Не удалось отправить ответы теста:', error);
                state.isSubmitting = false;

                if (page.isConnected) {
                    render();
                    if (isNetworkError(error)) {
                        showOfflineToast();
                        return;
                    }

                    showModal({
                        ...ERROR_MODAL,
                        onClose: (returnValue) => {
                            if (returnValue === 'confirm') {
                                submit();
                            }
                        },
                    });
                }
            }
        }

        function confirmSkip(): void {
            showModal({
                image: '/icons/skip-test-mascot.svg',
                title: 'Пропустить тест?',
                text: 'С тестом подбор анкет станет точнее: мы покажем, с кем у вас совпадают характер и ритм жизни.',
                buttonText: 'Вернуться к тесту',
                cancelText: 'Пропустить',
                onClose: (returnValue) => {
                    if (returnValue === 'cancel') {
                        router.go('/');
                    }
                },
            });
        }

        page.addEventListener('change', (event) => {
            const input = event.target;

            if (
                input instanceof HTMLInputElement &&
                input.classList.contains('scale__input') &&
                !state.isSubmitting
            ) {
                const question = test.questions[state.current];
                state.answers[question.id] = Number(input.value);
                persist();
                render({ answerChanged: true });
            }
        });

        page.addEventListener('click', (event) => {
            if (!(event.target instanceof Element)) return;

            if (event.target.closest('.test__skip')) {
                confirmSkip();
                return;
            }

            if (event.target.closest('.test__submit')) {
                submit();
                return;
            }

            if (event.target.closest('.test__next')) {
                goNext();
                return;
            }

            if (event.target.closest('.test__prev')) {
                goTo(state.current - 1);
                return;
            }

            const step = event.target.closest<HTMLElement>('.steps__item');
            if (step) {
                goTo(Number(step.dataset.index));
            }
        });

        render();
    }

    load();
}

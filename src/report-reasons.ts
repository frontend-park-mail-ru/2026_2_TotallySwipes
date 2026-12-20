export const REPORT_REASON_LABELS = {
    spam: 'Спам или реклама',
    scam: 'Мошенничество',
    fake_profile: 'Поддельная анкета или чужие фотографии',
    harassment: 'Оскорбления или преследование',
    threats: 'Угрозы',
    inappropriate_content: 'Неприемлемый контент',
    other: 'Другая причина',
} as const;

export type ReportReason = keyof typeof REPORT_REASON_LABELS;

export function isReportReason(value: unknown): value is ReportReason {
    return typeof value === 'string' && Object.hasOwn(REPORT_REASON_LABELS, value);
}

import type { ReportReason } from '../report-reasons.js';

export interface ApiErrorBody {
    error: {
        code: string;
        message: string;
        fields?: Record<string, string>;
        details?: TestAnswerError[];
    };
}

export type Sex = 'male' | 'female';

export type SearchSex = Sex | 'all';

export type DatingGoal = 'relationship' | 'friendship' | 'casual';

export type Education = 'secondary' | 'vocational' | 'incomplete_higher' | 'higher' | 'degree';

export type Attitude = 'negative' | 'neutral' | 'positive';

export type uuid = string;

export type TagKey =
    | 'coffee'
    | 'books'
    | 'music'
    | 'hiking'
    | 'bicycle'
    | 'travel'
    | 'photo'
    | 'board_games'
    | 'cooking'
    | 'running'
    | 'painting'
    | 'movies'
    | 'concerts'
    | 'animals';

export type MissingField =
    'name' | 'birth_date' | 'sex' | 'dating_goal' | 'search_filter' | 'photos';

export interface Credentials {
    email: string;
    password: string;
}

export interface CsrfResponse {
    csrf_token: string;
}

export interface AuthResponse {
    user_id: number;
    missing: MissingField[];
}

export interface Photo {
    id: number;
    url: string;
}

export interface PhotosResponse {
    photos: Photo[];
}

export interface ReorderPhotosRequest {
    photo_ids: Photo['id'][];
}

/** Ответ GET /config: настройки OnlineConf для текущего пользователя. */
export interface ClientConfig {
    /** Номер версии настроек. Растёт при любом изменении в админке. */
    revision: number;
    /** Флаги, уже рассчитанные для пользователя из cookie: ключ scope.name -> true или false. */
    flags: Record<string, boolean>;
    /** Значения конфигов как есть: ключ scope.name -> число, строка, массив или объект. */
    config: Record<string, unknown>;
}

export interface ProfileShort {
    user_id: number;
    name: string | null;
    age: number | null;
    city: string | null;
    photo_url: Photo['url'] | null;
    missing: MissingField[];
}

export interface Profile extends Omit<UserFacts, 'dating_goal'> {
    user_id: number;
    name: string | null;
    birth_date: string | null;
    age: number | null;
    sex: Sex | null;
    dating_goal: DatingGoal | null;
    about_me: string | null;
    education: Education | null;
    tags: TagKey[];
    photos: Photo[];
    city: string | null;
    missing: MissingField[];
}

export interface UpdateProfileRequest {
    name?: string;
    birth_date?: string;
    sex?: Sex;
    dating_goal?: DatingGoal;
    about_me?: string | null;
    education?: Education | null;
    work?: string | null;
    smoking?: Attitude | null;
    alcohol?: Attitude | null;
    height?: number | null;
    tags?: TagKey[];
}

export interface SearchFilter {
    sex: SearchSex;
    age_from: number;
    age_to: number;
}

export type Cursor = number;

export interface FeedParams {
    limit?: number;
    cursor?: Cursor;
}

export interface UserFacts {
    education: Education | null;
    work: string | null;
    smoking: Attitude | null;
    alcohol: Attitude | null;
    height: number | null;
    dating_goal: DatingGoal;
}

export interface FeedItem extends UserFacts {
    user_id: number;
    name: string;
    age: number;
    city: string | null;
    about_me: string | null;
    compatibility: number | null;
    tags: TagKey[];
    photos: Photo[];
    liked_me: boolean;
}

export interface MatchedProfile extends FeedItem {
    match_id: number;
}

export interface SendReportRequest {
    reason: ReportReason;
    target_user_id: FeedItem['user_id'];
    text: string;
}

export interface FeedPage {
    items: FeedItem[];
    next_cursor: Cursor | null;
}

export interface SuperlikesBalance {
    balance: number;
    version: number;
}

export interface Money {
    value: string;
    currency: 'RUB';
}

export interface SuperlikesPrice {
    quantity: number;
    unit_price: string;
    amount: Money;
}

export interface SuperlikesPayment {
    payment_id: number;
    status: 'creating' | 'pending' | 'succeeded' | 'canceled';
    quantity: number;
    amount: Money;
    confirmation_url: string | null;
    credited: boolean;
    balance: number;
    balance_version: number;
}

export type SwipeAction = 'like' | 'dislike' | 'super';

export interface SwipeResult {
    target_user_id: FeedItem['user_id'];
    action: 'like' | 'dislike' | 'super_like';
    superlikes: SuperlikesBalance;
    match: {
        match_id: number;
        created: boolean;
        reason: 'mutial_like' | 'super_like';
    } | null;
}

export interface AnswerOption {
    value: number;
    label: string;
}

export interface TestQuestion {
    id: string;
    body: string;
}

export interface CompatibilityTest {
    test_id: '1';
    title: string;
    instructions: string;
    answer_options: AnswerOption[];
    questions: TestQuestion[];
}

export interface TestAnswer {
    question_id: TestQuestion['id'];
    value: AnswerOption['value'];
}

export interface SendTestResultsRequest {
    answers: TestAnswer[];
}

export interface TestAnswerError {
    question_id: TestQuestion['id'];
    code: 'MISSING_ANSWER' | 'DUPLICATE_QUESTION' | 'QUESTION_NOT_IN_TEST' | 'VALUE_OUT_OF_RANGE';
}

export interface BigFive {
    openness: number;
    conscientiousness: number;
    extraversion: number;
    agreeableness: number;
    neuroticism: number;
}

export type PersonalityType =
    | 'EXPLORER'
    | 'VISIONARY'
    | 'STRATEGIST'
    | 'INVENTOR'
    | 'DREAMER'
    | 'CURATOR'
    | 'INSPIRER'
    | 'DEBATER'
    | 'ORGANIZER'
    | 'CONNECTOR'
    | 'COMPANION'
    | 'DRIVER'
    | 'ANCHOR'
    | 'CRAFTSPERSON'
    | 'OBSERVER'
    | 'KEEPER';

export interface TestResult {
    result_id: string;
    test_id: CompatibilityTest['test_id'];
    revision: number;
    completed_at: string;
    big_five: BigFive;
    personality_type: PersonalityType;
    about_personality_type: string;
}

export interface Match {
    match_id: number;
    chat_id: string;
    user_id: number;
    name: string;
    age: number;
    photo_url: string | null;
    compatibility: number | null;
    is_new: boolean;
    created_at: string;
    can_meetup?: boolean;
    partner_finished?: boolean;
}

export interface MatchesPage {
    total: number;
    items: Match[];
    next_cursor: Cursor | null;
}

export interface MatchesParams {
    limit?: number;
    cursor?: Cursor;
    name?: string;
    sex?: SearchSex;
    age_from?: number;
    age_to?: number;
}

export interface ChatSummary {
    new_chats_count: number;
    unread_chats_count: number;
    unread_messages_count: number;
    version: number;
}

export interface ChatPeer {
    user_id: number;
    name: string | null;
    age: number | null;
    avatar_url: string | null;
}

export type ChatMessageType = 'text' | 'voice' | 'video_note' | 'system';

export interface ChatLastMessage {
    message_id: string;
    seq: number;
    sender_id: number | null;
    type: ChatMessageType;
    text_preview: string | null;
    duration_seconds: number | null;
    created_at: string;
    is_read_by_peer: boolean | null;
}

export interface ChatCard {
    chat_id: string;
    match_id: number;
    peer: ChatPeer;
    is_new: boolean;
    unread_count: number;
    last_message: ChatLastMessage | null;
    created_at: string;
    last_activity_at: string;
    version: number;
}

export interface ChatsResponse {
    items: ChatCard[];
}

export interface ChatDetails {
    chat: ChatCard;
    is_empty: boolean;
    common_tags: string[];
    last_read_seq: number;
    peer_last_read_seq: number;
    messaging: {
        can_send: boolean;
        restriction: string | null;
    };
}

export interface ChatReadPosition {
    chat_id: string;
    user_id: number;
    last_read_seq: number;
}

export interface ChatAttachment {
    url: string;
    duration_seconds: number;
}

export interface ChatMessage {
    message_id: string;
    seq: number;
    sender_id: number | null;
    type: ChatMessageType;
    text: string | null;
    attachment: ChatAttachment | null;
    created_at: string;
    edited_at: string | null;
    deleted_at: string | null;
    version: number;
}

export interface ChatMessagesPage {
    items: ChatMessage[];
    direction: 'older' | 'newer';
    next_cursor: number | null;
    has_more: boolean;
}

export interface ChatMessagesParams {
    limit?: number;
    before_seq?: number;
    after_seq?: number;
}

export interface Location {
    city: string;
    address: string | null;
}

export interface Coordinates {
    latitude: number;
    longitude: number;
}

export interface UserLocation {
    city: string;
    district: string | null;
    coordinates: Coordinates;
}

export interface LocationResponse {
    location: UserLocation | null;
}

/**
 * Результат предварительного определения места по координатам. Не сохраняется.
 * Чтобы сохранить, preview_id отправляют в PUT /location/me.
 */
export interface LocationPreview {
    preview_id: string;
    city: string;
    district: string | null;
}

/**
 * Город из подсказок поиска по названию.
 */
export interface CitySuggestion {
    /** Название города, например "Казань". */
    name: string;
    /** Регион, например "Республика Татарстан". null у городов федерального значения. */
    region: string | null;
    /** Центр города: по нему карта переносится к городу и определяется место. */
    coordinates: Coordinates;
}

/**
 * Ответ поиска городов.
 */
export interface CitySearchResponse {
    /** Подходящие города, самые вероятные первыми. Пустой, если ничего не нашлось. */
    cities: CitySuggestion[];
}

export type EventSearchStatus = 'voting' | 'waiting_partner' | 'completed' | 'cancelled';

export interface Categories {
    id: number;
    name: string;
}

export interface PlaceEvent {
    id: number;
    name: string;
    starts_at: string;
    image_url: Photo['url'] | null;
    location: Location;
    categories: Categories[];
    url: string;
}

export interface EventsPage {
    search_id: uuid;
    expires_at: string;
    city: Location['city'];
    status: EventSearchStatus;
    events: PlaceEvent[];
    current_user_liked_event_ids: number[] | null; // null до отправки результата, [] без лайков
    current_user_finished: boolean;
    partner_finished: boolean;
    matches: PlaceEvent[];
}

export interface PlaceSearchParams {
    matchId: number;
    city: Location['city'];
}

export interface PlaceSearchStateParams {
    matchId: number;
    searchId: uuid;
}

export interface PlaceSearchResultParams {
    matchId: number;
    searchId: uuid;
    likedEventIds: number[];
}

export interface MatchCreatedData {
    match_id: number;
    creation_reason: 'mutial_like' | 'super_like';
}

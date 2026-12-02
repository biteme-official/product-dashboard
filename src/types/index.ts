export type Category = '식품' | '용품' | '잡화' | '의류' | '장난감';
export type SkuType = '시즈널' | '스테디' | '미해당';
export type Month = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12;

export const CATEGORIES: Category[] = ['식품', '용품', '잡화', '의류', '장난감'];
export const SKU_TYPES: SkuType[] = ['시즈널', '스테디', '미해당'];
export const BRANDS = ['바잇미', 'SSFW', '그외'] as const;
export type Brand = typeof BRANDS[number];
// 2026-10: '사입및페어' → '사입'(B2B) · '팝업/페어'(B2C) 분리 (예전 이름은 utils/legacyChannel.ts에서 읽을 때 변환)
export const CHANNELS = ['자사몰', '스스', '위탁', '팝업/페어', '쿠팡', 'B2B', '사입', '글로벌', '일본'] as const;
export type Channel = typeof CHANNELS[number];
export const B2C_CHANNELS: readonly Channel[] = ['자사몰', '스스', '위탁', '팝업/페어'];
export const B2B_CHANNELS: readonly Channel[] = ['쿠팡', 'B2B', '사입', '글로벌', '일본'];
/** 기본 활성이지만 관리 탭에서 SKU별로 끌 수 있는 채널 (쿠팡과 반대 방향) */
export const OPTOUT_CHANNELS = ['글로벌', '일본'] as const;
export type OptOutChannel = typeof OPTOUT_CHANNELS[number];

/**
 * SKU별 비활성 채널 목록 (채널 구조는 유지하되 수량 0 고정).
 * 쿠팡은 기본 비활성 — SkuData.coupangEnabled가 true인 SKU만 예외적으로 활성화됨.
 * 글로벌/일본은 기본 활성 — SkuData.disabledChannels에 들어있는 SKU만 비활성.
 */
export function getDisabledChannels(sku: { coupangEnabled?: boolean; disabledChannels?: OptOutChannel[] }): readonly Channel[] {
  const optOut = (sku.disabledChannels ?? []).filter((ch) => (OPTOUT_CHANNELS as readonly string[]).includes(ch));
  return sku.coupangEnabled ? optOut : ['쿠팡', ...optOut];
}

/**
 * 시즌 한정(리오더 없음) 여부. 수량 분배 판정에 쓴다 — 시즌 한정이면 판매 목표 > 발주량을 품절 위험,
 * 아니면(기본) 리오더 계획으로 본다. SKU 구분(skuType)과는 별개 값이고, 관리 탭에서 지정한 적 없으면
 * 카테고리가 의류이거나 SKU 구분이 시즈널인 SKU를 시즌 한정으로 간주한다.
 */
export function isSeasonOnly(sku: { seasonOnly?: boolean; skuType?: SkuType; category?: string }): boolean {
  return sku.seasonOnly ?? (sku.category === '의류' || sku.skuType === '시즈널');
}

/**
 * 글로벌/일본 채널 on/off를 잠글지 — 발주량 확정 또는 글로벌 확정 상태면 목표량이 확정된 것으로 보고
 * 관리 탭에서 채널 설정을 바꾸지 못하게 한다 (확정값이 조용히 0/재분배되는 것 방지).
 */
export function isChannelToggleLocked(sku: { finalOrderConfirmedAt?: string | null; step2GlobalConfirmed?: boolean }): boolean {
  return !!sku.finalOrderConfirmedAt || !!sku.step2GlobalConfirmed;
}

/** channelQtyDerivedFromCompareSkus에 넣으면 다음 STEP2 진입 때 무조건 재계산되게 하는 표식 (대응SKU 이름과 겹치지 않음) */
export const STEP2_FORCE_RECALC_MARK = '__recalc__';

export type ChannelConfirmField = 'step2PlatformConfirmed' | 'step2BrandConfirmed' | 'step2GlobalConfirmed';
/**
 * 채널 → 채널별 목표량 확정 그룹 (플랫폼/브랜드/글로벌). 담당 MD와 같은 묶음(2026-10-05) —
 * 쿠팡·사입·팝업/페어는 브랜드MD 담당이라 브랜드 확정에 포함. 마케팅은 채널이 아니라 isMarketingLocked로 플랫폼 확정을 따른다.
 */
export const CHANNEL_CONFIRM_GROUP: Record<Channel, { field: ChannelConfirmField; label: string }> = {
  '자사몰':    { field: 'step2PlatformConfirmed', label: '플랫폼' },
  '스스':      { field: 'step2BrandConfirmed',    label: '브랜드' },
  '위탁':      { field: 'step2BrandConfirmed',    label: '브랜드' },
  'B2B':       { field: 'step2BrandConfirmed',    label: '브랜드' },
  '쿠팡':      { field: 'step2BrandConfirmed',    label: '브랜드' },
  '사입':      { field: 'step2BrandConfirmed',    label: '브랜드' },
  '팝업/페어': { field: 'step2BrandConfirmed',    label: '브랜드' },
  '일본':      { field: 'step2GlobalConfirmed',   label: '글로벌' },
  '글로벌':    { field: 'step2GlobalConfirmed',   label: '글로벌' },
};

/** 마케팅 수량은 플랫폼MD 담당 — 플랫폼 확정이면 잠금 */
export function isMarketingLocked(sku: { step2PlatformConfirmed?: boolean }): boolean {
  return !!sku.step2PlatformConfirmed;
}

/** 확정 그룹에 속해 수량 조정에서 제외되는 채널 */
export function getConfirmedChannels(sku: Partial<Record<ChannelConfirmField, boolean>>): Channel[] {
  return CHANNELS.filter((ch) => {
    return !!sku[CHANNEL_CONFIRM_GROUP[ch].field];
  });
}

/**
 * 대응SKU 채널 실적 분포를 SKU의 비활성 채널 기준으로 보정.
 * 태블로 "해외" 출고는 글로벌 40% / 일본 60%로 임의 분할돼 들어오므로, 둘 중 한쪽만 꺼진 SKU는
 * 꺼진 쪽 몫을 남은 해외 채널로 전부 옮긴다 (국내 채널로 퍼지지 않게).
 */
export function adjustDistForDisabled(
  dist: Record<string, number>,
  disabled: readonly string[],
): Record<string, number> {
  const gOff = disabled.includes('글로벌');
  const jOff = disabled.includes('일본');
  if (gOff === jOff) return dist;
  const [from, to] = gOff ? ['글로벌', '일본'] : ['일본', '글로벌'];
  return { ...dist, [to]: (dist[to] ?? 0) + (dist[from] ?? 0), [from]: 0 };
}

export interface ChannelRatio {
  channel: Channel;
  ratio: number;
}

export const DEFAULT_CHANNEL_RATIOS: Record<Channel, number> = {
  '자사몰': 20,
  '스스': 25,
  '위탁': 10,
  '쿠팡': 0,
  'B2B': 15,
  '사입': 0,
  '팝업/페어': 0,
  '글로벌': 15,
  '일본': 15,
};
/** 기본 시즌 8개월 (7월 출시 기준 — 하위 호환용). 컴포넌트에서는 getSkuMonths() 사용 권장 */
export const MONTHS: Month[] = [7, 8, 9, 10, 11, 12, 1, 2];

/** SKU 출시일 기준 8개월 윈도우를 반환. releaseDate 없으면 7월 시작 기본값 */
export function getSkuMonths(releaseDate: string | undefined | null): Month[] {
  const rm = getReleaseMonth(releaseDate ?? '');
  const start: number = rm ?? 7;
  const result: Month[] = [];
  for (let i = 0; i < 8; i++) {
    result.push(((start - 1 + i) % 12 + 1) as Month);
  }
  return result;
}

/** 비운영 채널에 남아 있는 수량 합계 (0이어야 정상) */
export function disabledChannelQty(sku: { channelMonthQty: ChannelMonthQtyEntry[]; coupangEnabled?: boolean; disabledChannels?: OptOutChannel[] }): number {
  const off = getDisabledChannels(sku) as readonly string[];
  return sku.channelMonthQty.reduce((a, e) => a + (off.includes(e.channel) ? e.qty : 0), 0);
}

/** 해당 월이 출시연도 기준 익년인지 여부 (출시월보다 숫자가 작으면 익년으로 wrap된 것) */
export function isNextYearMonth(month: Month, releaseDate: string | undefined | null): boolean {
  const rm = getReleaseMonth(releaseDate ?? '') ?? 7;
  return month < rm;
}

export const SIZE_LABELS: Record<number, string[]> = {
  1: ['OS'],
  2: ['S', 'M'],
  3: ['S', 'M', 'L'],
  4: ['S', 'M', 'L', 'XL'],
  5: ['S', 'M', 'L', 'XL', '2XL'],
  6: ['S', 'M', 'L', 'XL', '2XL', '3XL'],
  7: ['S', 'M', 'L', 'XL', '2XL', '3XL', '4XL'],
  8: ['S', 'M', 'L', 'XL', '2XL', '3XL', '4XL', '5XL'],
};
export const MAX_SIZES = 8;

export interface ColorEntry {
  id: string;
  name: string;
  quantity: number;
  archived?: boolean;    // CPO에서 삭제된 컬러 — 목록엔 남기되(수량 데이터 보존) 계산에서는 제외
}

export interface SizeRatio {
  label: string;
  ratio: number;
  quantity: number;
  isActive: boolean;
}

export interface ComparisonSku {
  name: string;              // 표시용 (단일이면 SKU명, 복수이면 "A, B, ...")
  compareSkuNames?: string[]; // 다중 선택된 개별 SKU명 목록 (재수화용)
  baseYears?: Record<string, number>; // 대응SKU명 → 동기간 기준연도 직접 지정 (없으면 SKU명 _YY · 출시연도−1 자동)
  compareMode?: 'rolling12' | 'samePeriod'; // 비교 기간 직접 지정 (없으면 의류·잡화 동기간, 나머지 직전 12개월)
  price: number;
  cost: number;
  monthlyShipment: number;
  annualShipment: number;
}

export interface ChannelMonthQtyEntry {
  channel: Channel;
  month: Month;
  qty: number;
}

export interface ChannelPricing {
  channel: Channel;
  price: number;          // 채널별 판매가 (기본: sku.price)
  commissionRate: number; // 수수료% (0~100)
}

/** 프라이싱 모달 수동 모드에서 시나리오명·실제가격을 직접 입력하는 행 (할인율/원가율은 계속 자동 계산) */
export interface ManualScenarioEntry {
  id: string;             // 자동모드 시나리오 id 그대로 유지(프로모션 버튼 연동용) 또는 신규 추가 시 crypto.randomUUID()
  section: 'B2C' | 'B2B';
  label: string;
  price: number;
  isCustom?: boolean;     // "+ 시나리오 항목 추가"로 만든 행인지 (true면 삭제 가능)
}

export const DEFAULT_CHANNEL_COMMISSION: Record<Channel, number> = {
  '자사몰': 3,
  '스스': 5.5,
  '위탁': 25,
  '쿠팡': 35,
  'B2B': 0,
  '사입': 0,
  '팝업/페어': 0,
  '글로벌': 0,
  '일본': 0,
};

/** 발주량 검토에서 보관하는 안 하나 (수량 · 판매가만, 옵션 비율과 대응SKU는 안과 무관) */
export interface OrderPlanSnapshot {
  totalOrderQty: number;
  channelMonthQty: ChannelMonthQtyEntry[];
  marketingMonthQty: { [month: number]: number };
  pricingOpts: Record<string, string>;
  /** 이 안의 옵션 수기 수량 — 저장 시 병합으로 옛 키가 남지 않도록 맵 대신 배열로 보관 */
  optionQty?: { key: string; qty: number }[];
  /** 이 안의 MOQ (2026-11-12~ 안마다 따로) — 없으면 지금 MOQ와 같다고 봄 */
  moq?: number;
}

export interface OrderPlans {
  /** 지금 수량 필드에 들어 있는 안 */
  active: 1 | 2;
  /** 고르지 않은 안 (아직 없으면 null) */
  other: OrderPlanSnapshot | null;
  /** 1안·2안 버튼을 한 번이라도 눌러 저장했는지 */
  decided: boolean;
}

export interface MonthlySplit {
  month: Month;
  ratio: number;
  quantity: number;
}

export interface SkuData {
  id: string;
  category: Category;
  skuName: string;
  skuType: SkuType;
  releaseDate: string;              // 'YYYY-MM-DD'
  /**
   * Product에서 고쳐 CPO로 보낸(productSync) 값과 보낸 시각 — 다른 탭이 "아직 CPO 병합 전" 옛 값으로
   * 되돌려 쓰지 않도록 sku 문서에 함께 남긴다(useCpoFieldSync 참고). 병합 후에도 지우지 않음(무해).
   */
  cpoEditPending?: Partial<Record<'releaseDate', { value: string; at: string }>>;
  arrivalDate?: string;             // 입고예정일
  shootingDate?: string;            // 촬영예정일
  price: number;
  cost: number;
  regularPrice: number;
  contributionMarginRate: number;
  totalOrderQty: number;
  sizeCount: number;
  /** 최소 주문 수량 — 지금 고른 안의 값 · 발주량 검토 안 카드에서 MASTER · PM만 입력(2026-11-12) · 0 = 미입력 */
  moq: number;
  sizes: SizeRatio[];               // 길이 항상 8
  sizeLabelsFromCpo?: boolean;      // 사이즈 라벨이 CPO 선택값으로 맞춰졌는지 — 없으면 예전 프리셋(S부터 연속) 라벨이라 첫 동기화 때 칸 위치 기준으로 옮김(#44)
  brand: Brand;                     // 브랜드
  hasColors: boolean;               // 컬러 옵션 사용 여부
  colors: ColorEntry[];             // 컬러별 수량 목록
  channelRatios: ChannelRatio[];    // 채널별 판매 비중 (PM 탭용)
  channelMonthQty: ChannelMonthQtyEntry[]; // 채널×월 직접 수량 (Product Dashboard용)
  channelPricing: ChannelPricing[];        // 채널별 판매가·수수료 (프라이싱 탭용)
  memo: string;                     // 자유 메모 (HTML)
  imageUrl?: string;                // Firebase Storage 이미지 URL
  pricingOpts: Record<string, string>; // STEP3 채널×월 판매가 시나리오 (key: "채널-월")
  comparisonSku: ComparisonSku;
  monthlySplit: MonthlySplit[];     // 출시월 기준 8개월분 (getSkuMonths 윈도우)
  step2OptionQty?: Record<string, number>;
  marketingBrief?: MarketingBrief;
  marketingMonthQty?: { [month: number]: number }; // 마케팅 채널 월별 수량 (원가×수량 = 비용)
  isPriceConfirmed?: boolean;                       // 가격 확정 여부 (master만 변경 가능)
  specialMaxRate?: 20 | 15 | 10;                    // 특가 최대할인율(%), 기본 20 (master만 변경 가능)
  regularMaxRate?: 15 | 10 | 5;                     // 상시 최대할인율(%), 기본 15 (master만 변경 가능)
  seasonOffRate?: 25 | 30;                          // 시즌오프(의류전용) 할인율(%), 기본 25 (master만 변경 가능)
  pricingMemo?: string;                             // 프라이싱 모달 B2C 시나리오 메모 (master/platform_md/brand_md만 변경 가능)
  pricingPromoOpenSpecial?: boolean;                // 프라이싱 모달 B2C 오픈특가 프로모션 on/off, 기본 true
  pricingPromoNewWeek?: boolean;                    // 프라이싱 모달 B2C 신상위크 프로모션 on/off, 기본 false
  pricingPromoLive?: boolean;                       // 프라이싱 모달 B2C 라이브 프로모션 on/off, 기본 false
  pricingPromoExclusive?: boolean;                  // 프라이싱 모달 B2C 선단독 프로모션 on/off, 기본 false
  pricingMode?: 'auto' | 'manual';                  // 프라이싱 모달 자동/수동 모드, 기본 auto
  // ── 프라이싱 개편(프로젝션 › 프라이싱 신규 탭) ── 기존 필드는 그대로 두고 추가만
  /** 칸별 수동값 (금액 또는 판매가 대비 할인율) — key: PriceKey(open · pre · live · reg · spec · b2bOpen · b2b · buy · popup · jp) */
  pricingOverrides?: Record<string, number | { pct: number }>;
  /** 가격 확정 시점의 전체 가격 — 확정 SKU는 이 값만 표시(정책 · 판매가가 바뀌어도 유지) */
  pricingSnapshot?: Record<string, number | null> | null;
  /** 주력 SKU — 선오픈 최저가 계산 대상, 상세 프로모션은 별도 페이지 */
  coreSku?: boolean;
  coreMainChannel?: '자사몰' | '스스' | '기타';
  coreMainChannelEtc?: string;
  /** 할인가능시점 주 수 상품별 예외 (null/없음 = 카테고리 기본값) */
  discountWeeksOverride?: number | null;
  manualScenarios?: ManualScenarioEntry[];          // 수동 모드 시나리오명·실제가격 (최초 전환 시 자동계산값 스냅샷, 이후 독립)
  channelOpenSchedule?: ChannelOpenScheduleEntry; // 채널별 오픈일정
  step2InitBaselineQty?: ChannelMonthQtyEntry[]; // 초기화 시 계산된 수량 (비교 기준값, 영구 보존)
  channelQtyDerivedFromCompareSkus?: string[]; // channelMonthQty를 마지막으로 자동세팅한 대응SKU 목록 (재선택 감지용)
  coupangEnabled?: boolean; // true면 이 SKU만 쿠팡 채널 활성화 (관리자 탭에서 설정, 기본 false)
  seasonOnly?: boolean; // 시즌 한정(리오더 없음) — 관리 탭에서 지정. 미지정이면 의류 · SKU 구분 시즈널일 때 true로 본다(isSeasonOnly)
  disabledChannels?: OptOutChannel[]; // 이 SKU에서 운영하지 않는 채널 (관리자 탭에서 설정, 기본 빈 배열 = 전부 활성)
  /** 채널을 끌 때 백업해둔 채널×월 목표량 — 다시 켤 때 복원용. 복원/소진 후엔 빈 배열(merge 저장이라 키 삭제 대신 비움) */
  disabledChannelBackup?: Partial<Record<OptOutChannel, ChannelMonthQtyEntry[]>>;
  orderPlans?: OrderPlans; // 발주량 검토 1안 · 2안
  finalOrderQty?: Record<string, number>;
  finalOrderConfirmedAt?: string | null;
  finalOrderConfirmedOrderQty?: number;      // 발주 확정 시점의 총 발주량 — '발주량 변경됨' 경고 기준
  step2PlatformConfirmed?: boolean;
  step2BrandConfirmed?: boolean;
  step2GlobalConfirmed?: boolean;
  scheduleConfirmed?: boolean;               // 채널 오픈일정 확정 여부 (master/PM 변경 가능)
  ownMallSetup?: boolean;                    // 자사몰 세팅 완료 여부 (master/PM만 변경)
  isExpanded: boolean;
  _initialSnapshot: Omit<SkuData, 'isExpanded' | '_initialSnapshot'>;
}

export interface ChannelOpenScheduleEntry {
  플랫폼?: string | null;   // YYYY-MM-DD | 'NONE' | null(=SKU 오픈일 기본값)
  스스?: string | null;
  위탁?: string | null;
  B2B?: string | null;
  글로벌?: string | null;
  기타Label?: string;       // 기타 채널명 (직접 입력)
  기타?: string | null;
  memo?: string;            // HTML (bold/italic 지원)
}

export interface MarketingBriefTargetProduct {
  id: string;
  productName: string;
  price: number;
  weeklyEstimatedSales: number;
}

export interface MarketingBrief {
  targetProducts: MarketingBriefTargetProduct[];
  targetCustomer: string;
  marketingProposal: string;
  psp: string;
  ksp: string;
  usp: string;
  note: string;
}

export interface TrashItem {
  trashId: string;   // Firestore 'trash' 컬렉션 doc ID
  skuId: string;
  skuName: string;
  category: Category;
  brand: string;
  deletedAt: string;  // ISO string
  deletedBy: string;  // role
  expiresAt: string;  // ISO string (deletedAt + 15일)
}

export interface LogChange {
  field: string;
  label: string;
  from: string;
  to: string;
}

export interface ActivityLog {
  id: string;
  skuId: string;
  skuName: string;
  role: string;
  changedAt: string; // ISO string
  changes: LogChange[];
}

export interface AppState {
  activeCategory: Category;
  activeBrand: Brand | '전체';
  isListView: boolean;
  excludeOpenCompletePm: boolean;
  skus: SkuData[];
}

/** releaseDate(YYYY-MM-DD)에서 출시 월(1~12) 추출 */
export function getReleaseMonth(releaseDate: string): number | null {
  if (!releaseDate) return null;
  const m = parseInt(releaseDate.split('-')[1], 10);
  return isNaN(m) ? null : m;
}

/** 연도+월 쌍 (채널별 요약 탭 동적 월 범위용) */
export type YearMonth = { year: number; month: Month };

/** 포맷: "26.06" */
export function fmtYearMonth(ym: YearMonth): string {
  return `${String(ym.year).slice(2)}.${String(ym.month).padStart(2, '0')}`;
}

/**
 * 전달된 SKU 목록의 출시일 기준 8개월 윈도우를 union하여
 * 연도 포함 정렬된 YearMonth 배열로 반환
 */
export function getYearMonthRange(skus: SkuData[]): YearMonth[] {
  const seen = new Set<string>();
  const result: YearMonth[] = [];
  for (const sku of skus) {
    const releaseYear = sku.releaseDate ? parseInt(sku.releaseDate.split('-')[0], 10) : 2026;
    const skuMonths = getSkuMonths(sku.releaseDate);
    for (const month of skuMonths) {
      const year = isNextYearMonth(month, sku.releaseDate) ? releaseYear + 1 : releaseYear;
      const key = `${year}-${month}`;
      if (!seen.has(key)) {
        seen.add(key);
        result.push({ year, month });
      }
    }
  }
  result.sort((a, b) => a.year !== b.year ? a.year - b.year : a.month - b.month);
  return result;
}

/**
 * 특정 YearMonth가 해당 SKU의 8개월 윈도우 안에 있는지 확인
 * (year까지 체크 — 같은 month 번호라도 연도가 다르면 false)
 */
export function isSkuActiveForYearMonth(sku: SkuData, ym: YearMonth): boolean {
  const releaseYear = sku.releaseDate ? parseInt(sku.releaseDate.split('-')[0], 10) : 2026;
  const skuMonths = getSkuMonths(sku.releaseDate);
  if (!skuMonths.includes(ym.month)) return false;
  const expectedYear = isNextYearMonth(ym.month, sku.releaseDate) ? releaseYear + 1 : releaseYear;
  return expectedYear === ym.year;
}

/** MOQ 비교용 값 — 미입력(0 · 빈값 · 음수 · 숫자 아님)은 0으로 보고 MOQ 미달 판정에서 뺀다 */
export function moqOf(sku: { moq?: number | null }): number {
  const v = Number(sku.moq);
  return Number.isFinite(v) && v > 0 ? v : 0;
}

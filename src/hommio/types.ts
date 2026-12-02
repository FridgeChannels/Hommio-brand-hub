export type IntegrationState = "connected" | "disconnected";

export type CardRecord = {
  sn: string;
  boxCode: string;
  orderId: string;
  customerId: number;
};

export type BoxRecord = {
  code: string;
  orderId: string;
  customerId: number;
  capacity: 500 | 1000;
};

export type CampaignContent = {
  heroTitle: string;
  heroBody: string;
  productName: string;
  productUrl: string;
  offerText: string;
};

export type CampaignRecord = {
  id: string;
  customerId: number;
  name: string;
  boxCodes: string[];
  startsAt: string;
  endsAt: string;
  published: boolean;
  content: CampaignContent;
  /** 按人群投放。空则只按箱子。 */
  dimension: { key: string; value: string } | null;
};

export type ShoppingItem = { sn: string; label: string };
export type DimensionRow = {
  sn: string;
  key: string;
  value: string;
  source: string;
  filterable: boolean;
};
export type CommunityPost = {
  origin: "official" | "unofficial";
  author: string;
  body: string;
  imageUrl: string | null;
  productName: string;
  productUrl: string;
  postedAt: string;
  sourceUrl: string;
};
export type QuikrPage = { purpose: string; title: string; url: string };
export type SurveyQuestion = { id: string; prompt: string; required: boolean };
export type SurveyAnswer = { sn: string; questionId: string; answer: string };
export type CouponRecord = {
  id: string;
  title: string;
  stock: number;
  useUrl: string;
  claimedBy: string[];
};
export type PointsRule = { action: string; points: number; cap: number };
export type PointsAccount = { sn: string; mode: "hommio" | "brand"; balance: number; earned: Record<string, number> };
export type CardEvent = { sn: string; boxCode: string; type: "open" | "purchase_click"; at: string; cents?: number };
export type BrandProfile = {
  name: string;
  logoText: string;
  color: string;
  font: string;
  website: string;
  memberUrl: string;
  shopDomain?: string | null;
  membershipDesignId?: string | null;
};
export type Integrations = {
  shopify: IntegrationState;
  klaviyo: IntegrationState;
  toki: IntegrationState;
  recharge: IntegrationState;
};

export type HommioState = {
  fixtureNote: string;
  customerId: number;
  brand: BrandProfile;
  integrations: Integrations;
  boxes: BoxRecord[];
  cards: CardRecord[];
  defaultContent: CampaignContent;
  campaigns: CampaignRecord[];
  shopping: ShoppingItem[];
  dimensions: DimensionRow[];
  posts: CommunityPost[];
  pages: QuikrPage[];
  questions: SurveyQuestion[];
  answers: SurveyAnswer[];
  coupons: CouponRecord[];
  pointsRules: PointsRule[];
  points: PointsAccount[];
  events: CardEvent[];
  /** 已发布快照。未发布的修改不改变这里。 */
  publishedContent: Record<string, { campaignId: string; content: CampaignContent } | null>;
};

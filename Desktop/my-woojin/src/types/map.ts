export type Reviewer = '우진' | '밍지';

export type PlaceTag = '음식점' | '카페' | '돈까스' | '술집' | '가봐야할 곳';

export interface KakaoPlaceResult {
  id: string;
  place_name: string;
  address_name: string;
  road_address_name: string;
  category_name: string;
  phone: string;
  place_url: string;
  x: string; // lng
  y: string; // lat
}

export interface ReviewRecord {
  id: string;
  place_id: string;
  author: Reviewer;
  rating: number;
  comment: string;
  visited_at: string;
  created_at: string;
}

export interface SavedPlaceWithReviews {
  id: string;
  kakao_place_id: string;
  name: string;
  address: string;
  category: string;
  tag: PlaceTag;
  lat: number;
  lng: number;
  place_url: string;
  created_at: string;
  reviews: ReviewRecord[];
}

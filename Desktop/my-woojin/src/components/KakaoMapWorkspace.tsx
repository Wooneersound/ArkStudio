'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Script from 'next/script';
import {
  Search,
  Star,
  MapPin,
  ExternalLink,
  X,
  Check,
  Navigation,
  Trash2,
  Map as MapIcon,
  Heart,
  BookmarkPlus,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import type {
  KakaoPlaceResult,
  PlaceTag,
  Reviewer,
  ReviewRecord,
  SavedPlaceWithReviews,
} from '@/types/map';

interface KakaoLatLng {
  getLat: () => number;
  getLng: () => number;
}

interface KakaoMapInstance {
  setCenter: (latlng: KakaoLatLng) => void;
  setLevel: (level: number, options?: { anchor?: KakaoLatLng }) => void;
  getCenter: () => KakaoLatLng;
}

interface KakaoMarkerInstance {
  setMap: (map: KakaoMapInstance | null) => void;
}

interface KakaoCustomOverlayInstance {
  setMap: (map: KakaoMapInstance | null) => void;
}

interface KakaoNamespace {
  maps: {
    load: (callback: () => void) => void;
    LatLng: new (lat: number, lng: number) => KakaoLatLng;
    Map: new (
      container: HTMLElement,
      options: { center: KakaoLatLng; level: number }
    ) => KakaoMapInstance;
    Marker: new (options: {
      map?: KakaoMapInstance;
      position: KakaoLatLng;
      title?: string;
    }) => KakaoMarkerInstance;
    CustomOverlay: new (options: {
      map?: KakaoMapInstance;
      position: KakaoLatLng;
      content: HTMLElement | string;
      yAnchor?: number;
    }) => KakaoCustomOverlayInstance;
    event: {
      addListener: (
        target: unknown,
        type: string,
        handler: (mouseEvent?: { latLng?: KakaoLatLng }) => void
      ) => void;
    };
    services: {
      Status: { OK: string };
      Places: new () => {
        keywordSearch: (
          keyword: string,
          callback: (result: KakaoPlaceResult[], status: string) => void
        ) => void;
        categorySearch: (
          categoryCode: string,
          callback: (result: KakaoPlaceResult[], status: string) => void,
          options?: { location?: KakaoLatLng; radius?: number; sort?: number }
        ) => void;
      };
    };
  };
}

declare global {
  interface Window {
    kakao?: KakaoNamespace;
  }
}

const KOREA_CENTER = { lat: 36.35, lng: 127.85 };
const KOREA_LEVEL = 13;

const PLACE_TAGS: {
  key: PlaceTag;
  label: string;
  emoji: string;
  pinBorder: string;
  pinSelectedBg: string;
  chipActive: string;
}[] = [
  {
    key: '음식점',
    label: '음식점',
    emoji: '🍽️',
    pinBorder: 'border-amber-200 hover:border-amber-400',
    pinSelectedBg: 'bg-amber-500 border-white text-white',
    chipActive: 'bg-amber-500 text-white border-amber-500',
  },
  {
    key: '카페',
    label: '카페',
    emoji: '☕',
    pinBorder: 'border-stone-300 hover:border-stone-500',
    pinSelectedBg: 'bg-stone-700 border-white text-white',
    chipActive: 'bg-stone-700 text-white border-stone-700',
  },
  {
    key: '돈까스',
    label: '돈까스',
    emoji: '🥩',
    pinBorder: 'border-rose-300 hover:border-rose-500',
    pinSelectedBg: 'bg-rose-500 border-white text-white',
    chipActive: 'bg-rose-500 text-white border-rose-500',
  },
  {
    key: '술집',
    label: '술집',
    emoji: '🍺',
    pinBorder: 'border-indigo-200 hover:border-indigo-400',
    pinSelectedBg: 'bg-indigo-500 border-white text-white',
    chipActive: 'bg-indigo-500 text-white border-indigo-500',
  },
  {
    key: '가봐야할 곳',
    label: '가봐야할 곳',
    emoji: '✨',
    pinBorder: 'border-emerald-300 hover:border-emerald-500',
    pinSelectedBg: 'bg-emerald-500 border-white text-white',
    chipActive: 'bg-emerald-500 text-white border-emerald-500',
  },
];

function getTagMeta(tag?: string | null) {
  return PLACE_TAGS.find((t) => t.key === tag) ?? PLACE_TAGS[0];
}

function guessTagFromKakao(place: KakaoPlaceResult): PlaceTag {
  const text = `${place.place_name} ${place.category_name}`.toLowerCase();
  if (
    text.includes('돈까스') ||
    text.includes('돈가스') ||
    text.includes('카츠') ||
    text.includes('가스')
  ) {
    return '돈까스';
  }
  if (text.includes('카페') || text.includes('커피') || text.includes('베이커리')) {
    return '카페';
  }
  if (
    text.includes('술집') ||
    text.includes('호프') ||
    text.includes('이자카야') ||
    text.includes('포차') ||
    text.includes('바') ||
    text.includes('와인') ||
    text.includes('맥주')
  ) {
    return '술집';
  }
  return '음식점';
}

export default function KakaoMapWorkspace() {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<KakaoMapInstance | null>(null);
  const savedOverlaysRef = useRef<KakaoCustomOverlayInstance[]>([]);
  const draftMarkerRef = useRef<KakaoMarkerInstance | null>(null);

  const [sdkReady, setSdkReady] = useState(false);
  const [mapReady, setMapReady] = useState(false);
  const [mapError, setMapError] = useState<string | null>(null);
  const [savedPlaces, setSavedPlaces] = useState<SavedPlaceWithReviews[]>([]);
  const [isLoadingPlaces, setIsLoadingPlaces] = useState(true);

  const [activeFilter, setActiveFilter] = useState<'ALL' | PlaceTag>('ALL');

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<KakaoPlaceResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);

  const [selectedKakaoPlace, setSelectedKakaoPlace] = useState<KakaoPlaceResult | null>(null);
  const [selectedSavedId, setSelectedSavedId] = useState<string | null>(null);

  const [selectedTag, setSelectedTag] = useState<PlaceTag>('음식점');
  const [author, setAuthor] = useState<Reviewer>('우진');
  const [rating, setRating] = useState<number>(4.5);
  const [visitedAt, setVisitedAt] = useState<string>('');
  const [comment, setComment] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const kakaoKey = (process.env.NEXT_PUBLIC_KAKAO_MAP_KEY ?? '').trim();

  useEffect(() => {
    setVisitedAt(new Date().toISOString().slice(0, 10));
  }, []);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    window.setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 2600);
  }, []);

  const fetchSavedPlaces = useCallback(async () => {
    setIsLoadingPlaces(true);
    try {
      const { data: placesData, error: placesError } = await supabase
        .from('places')
        .select('*')
        .order('created_at', { ascending: false });

      if (placesError) throw placesError;

      const { data: reviewsData, error: reviewsError } = await supabase
        .from('reviews')
        .select('*')
        .order('visited_at', { ascending: false });

      if (reviewsError) throw reviewsError;

      const reviewsByPlace = new Map<string, ReviewRecord[]>();
      for (const rev of (reviewsData ?? []) as ReviewRecord[]) {
        const list = reviewsByPlace.get(rev.place_id) ?? [];
        list.push(rev);
        reviewsByPlace.set(rev.place_id, list);
      }

      const merged: SavedPlaceWithReviews[] = (placesData ?? []).map((p) => ({
        ...(p as Omit<SavedPlaceWithReviews, 'reviews' | 'tag'>),
        tag: (p.tag as PlaceTag) || '음식점',
        reviews: reviewsByPlace.get(p.id) ?? [],
      }));

      setSavedPlaces(merged);
    } catch (err) {
      console.error('Supabase fetch error:', err);
      showToast('저장된 장소를 불러오지 못했어요.');
    } finally {
      setIsLoadingPlaces(false);
    }
  }, [showToast]);

  useEffect(() => {
    fetchSavedPlaces();
  }, [fetchSavedPlaces]);

  const filteredPlaces = useMemo(() => {
    if (activeFilter === 'ALL') return savedPlaces;
    return savedPlaces.filter((p) => p.tag === activeFilter);
  }, [savedPlaces, activeFilter]);

  const activeSavedPlace = useMemo(
    () => savedPlaces.find((p) => p.id === selectedSavedId) ?? null,
    [savedPlaces, selectedSavedId]
  );

  useEffect(() => {
    if (activeSavedPlace) {
      setSelectedTag(activeSavedPlace.tag || '음식점');
    }
  }, [activeSavedPlace]);

  const avgRating = useMemo(() => {
    if (!activeSavedPlace || activeSavedPlace.reviews.length === 0) return null;
    const sum = activeSavedPlace.reviews.reduce((acc, r) => acc + Number(r.rating), 0);
    return (sum / activeSavedPlace.reviews.length).toFixed(1);
  }, [activeSavedPlace]);

  const focusKakaoPlace = useCallback((place: KakaoPlaceResult) => {
    const lat = Number(place.y);
    const lng = Number(place.x);
    setSelectedSavedId(null);
    setSelectedKakaoPlace(place);
    setSelectedTag(guessTagFromKakao(place));
    setSearchResults([]);

    const kakao = window.kakao;
    const map = mapInstanceRef.current;
    if (!kakao || !map) return;

    const position = new kakao.maps.LatLng(lat, lng);
    map.setCenter(position);
    map.setLevel(4);

    if (draftMarkerRef.current) {
      draftMarkerRef.current.setMap(null);
    }
    draftMarkerRef.current = new kakao.maps.Marker({
      map,
      position,
      title: place.place_name,
    });
  }, []);

  const initMap = useCallback(() => {
    if (!window.kakao?.maps || !mapContainerRef.current || mapInstanceRef.current) return;

    try {
      window.kakao.maps.load(() => {
        const kakao = window.kakao;
        if (!kakao || !mapContainerRef.current) return;

        const center = new kakao.maps.LatLng(KOREA_CENTER.lat, KOREA_CENTER.lng);
        const map = new kakao.maps.Map(mapContainerRef.current, {
          center,
          level: KOREA_LEVEL,
        });

        mapInstanceRef.current = map;
        setMapError(null);
        setMapReady(true);

        kakao.maps.event.addListener(map, 'click', (mouseEvent) => {
          if (!mouseEvent?.latLng) return;
          const lat = mouseEvent.latLng.getLat();
          const lng = mouseEvent.latLng.getLng();

          const placesService = new kakao.maps.services.Places();
          const location = new kakao.maps.LatLng(lat, lng);
          placesService.categorySearch(
            'FD6',
            (result, status) => {
              if (status === kakao.maps.services.Status.OK && result.length > 0) {
                focusKakaoPlace(result[0]);
              } else {
                placesService.categorySearch(
                  'CE7',
                  (cafeResult, cafeStatus) => {
                    if (cafeStatus === kakao.maps.services.Status.OK && cafeResult.length > 0) {
                      focusKakaoPlace(cafeResult[0]);
                    } else {
                      showToast('근처에 등록된 식당/카페가 없어요. 검색창에서 찾아볼까?');
                    }
                  },
                  { location, radius: 100, sort: 1 }
                );
              }
            },
            { location, radius: 100, sort: 1 }
          );
        });
      });
    } catch (e) {
      console.error('Kakao map init error:', e);
      setMapError('카카오맵 초기화 중 오류가 발생했어요.');
    }
  }, [focusKakaoPlace, showToast]);

  useEffect(() => {
    if (sdkReady) {
      initMap();
    }
  }, [sdkReady, initMap]);

  useEffect(() => {
    if (!kakaoKey || mapReady) return;
    const timer = window.setTimeout(() => {
      if (window.kakao?.maps) {
        setSdkReady(true);
        initMap();
      } else if (!mapError) {
        setMapError(
          '카카오맵 SDK가 응답하지 않아요. (1) Web 플랫폼에 http://localhost:3000 등록 (2) 카카오맵 활성화 ON (3) 콘솔 에러 확인'
        );
      }
    }, 2500);
    return () => window.clearTimeout(timer);
  }, [kakaoKey, mapReady, mapError, initMap]);

  useEffect(() => {
    const kakao = window.kakao;
    const map = mapInstanceRef.current;
    if (!mapReady || !kakao || !map) return;

    savedOverlaysRef.current.forEach((ov) => ov.setMap(null));
    savedOverlaysRef.current = [];

    filteredPlaces.forEach((place) => {
      const meta = getTagMeta(place.tag);
      const badgeText =
        place.reviews.length > 0
          ? `★${(
              place.reviews.reduce((sum, r) => sum + Number(r.rating), 0) /
              place.reviews.length
            ).toFixed(1)}`
          : place.tag === '가봐야할 곳'
          ? 'WISH'
          : 'NEW';

      const isSelected = place.id === selectedSavedId;

      const el = document.createElement('button');
      el.type = 'button';
      el.className = `group flex flex-col items-center cursor-pointer transition-transform ${
        isSelected ? 'scale-110 z-50' : 'hover:scale-105'
      }`;
      el.innerHTML = `
        <div class="flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold shadow-md border-2 transition-colors ${
          isSelected
            ? meta.pinSelectedBg
            : `bg-white text-stone-800 ${meta.pinBorder}`
        }">
          <span class="text-[12px]">${meta.emoji}</span>
          <span class="max-w-[100px] truncate">${place.name}</span>
          <span class="rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
            isSelected ? 'bg-white/25 text-white' : 'bg-amber-100 text-amber-700'
          }">${badgeText}</span>
        </div>
        <div class="w-2.5 h-2.5 -mt-1.5 rotate-45 border-r-2 border-b-2 ${
          isSelected ? meta.pinSelectedBg : `bg-white ${meta.pinBorder}`
        }"></div>
      `;
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        if (draftMarkerRef.current) {
          draftMarkerRef.current.setMap(null);
          draftMarkerRef.current = null;
        }
        setSelectedKakaoPlace(null);
        setSelectedSavedId(place.id);
        map.setCenter(new kakao.maps.LatLng(place.lat, place.lng));
      });

      const overlay = new kakao.maps.CustomOverlay({
        map,
        position: new kakao.maps.LatLng(place.lat, place.lng),
        content: el,
        yAnchor: 1.05,
      });

      savedOverlaysRef.current.push(overlay);
    });
  }, [mapReady, filteredPlaces, selectedSavedId]);

  const handleResetToKorea = () => {
    const kakao = window.kakao;
    const map = mapInstanceRef.current;
    if (!kakao || !map) return;
    map.setLevel(KOREA_LEVEL);
    map.setCenter(new kakao.maps.LatLng(KOREA_CENTER.lat, KOREA_CENTER.lng));
  };

  const handleMoveToMyLocation = () => {
    if (!navigator.geolocation || !mapInstanceRef.current || !window.kakao) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const loc = new window.kakao!.maps.LatLng(
          pos.coords.latitude,
          pos.coords.longitude
        );
        mapInstanceRef.current?.setCenter(loc);
        mapInstanceRef.current?.setLevel(4);
      },
      () => showToast('위치 권한을 확인할 수 없어요.')
    );
  };

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const keyword = searchQuery.trim();
    if (!keyword || !window.kakao || !mapReady) return;

    setIsSearching(true);
    const ps = new window.kakao.maps.services.Places();
    ps.keywordSearch(keyword, (data, status) => {
      setIsSearching(false);
      if (status === window.kakao?.maps.services.Status.OK) {
        setSearchResults(data.slice(0, 8));
      } else {
        setSearchResults([]);
        showToast('검색 결과가 없어요.');
      }
    });
  };

  const handleChangeSavedTag = async (tag: PlaceTag) => {
    setSelectedTag(tag);
    if (!activeSavedPlace) return;

    try {
      const { error } = await supabase
        .from('places')
        .update({ tag })
        .eq('id', activeSavedPlace.id);
      if (error) throw error;
      await fetchSavedPlaces();
      showToast(`카테고리를 ${getTagMeta(tag).emoji} ${tag}(으)로 바꿨어!`);
    } catch (err) {
      console.error('Update tag error:', err);
      showToast('카테고리 변경에 실패했어.');
    }
  };

  // 후기 없이 '가봐야할 곳' 핀만 먼저 저장
  const handleSaveWishlistOnly = async () => {
    if (!selectedKakaoPlace) return;
    setIsSaving(true);
    try {
      const { data: existing, error: existingErr } = await supabase
        .from('places')
        .select('id')
        .eq('kakao_place_id', selectedKakaoPlace.id)
        .maybeSingle();

      if (existingErr) throw existingErr;

      let placeId = existing?.id;

      if (placeId) {
        const { error: updateErr } = await supabase
          .from('places')
          .update({ tag: '가봐야할 곳' })
          .eq('id', placeId);
        if (updateErr) throw updateErr;
      } else {
        const { data: insertedPlace, error: insertErr } = await supabase
          .from('places')
          .insert({
            kakao_place_id: selectedKakaoPlace.id,
            name: selectedKakaoPlace.place_name,
            address:
              selectedKakaoPlace.road_address_name ||
              selectedKakaoPlace.address_name,
            category: selectedKakaoPlace.category_name,
            tag: '가봐야할 곳',
            lat: Number(selectedKakaoPlace.y),
            lng: Number(selectedKakaoPlace.x),
            place_url: selectedKakaoPlace.place_url,
          })
          .select('id')
          .single();

        if (insertErr) throw insertErr;
        placeId = insertedPlace.id;
      }

      setSelectedKakaoPlace(null);
      setSelectedSavedId(placeId);
      if (draftMarkerRef.current) {
        draftMarkerRef.current.setMap(null);
        draftMarkerRef.current = null;
      }

      await fetchSavedPlaces();
      showToast('✨ 가봐야할 곳에 찜해뒀어!');
    } catch (err) {
      console.error('Wishlist save error:', err);
      showToast('찜 저장에 실패했어.');
    } finally {
      setIsSaving(false);
    }
  };

  // 저장된 '가봐야할 곳' 핀 자체 삭제
  const handleDeletePlace = async (placeId: string) => {
    try {
      const { error } = await supabase.from('places').delete().eq('id', placeId);
      if (error) throw error;
      setSelectedSavedId(null);
      await fetchSavedPlaces();
      showToast('장소 핀을 삭제했어.');
    } catch (err) {
      console.error('Delete place error:', err);
      showToast('삭제 중 오류가 발생했어.');
    }
  };

  const handleSaveReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!comment.trim()) {
      showToast('한줄 후기를 입력해줘.');
      return;
    }

    setIsSaving(true);
    try {
      let placeId = activeSavedPlace?.id;
      const effectiveTag: PlaceTag =
        selectedTag === '가봐야할 곳' ? '음식점' : selectedTag;

      if (!placeId && selectedKakaoPlace) {
        const { data: existing, error: existingErr } = await supabase
          .from('places')
          .select('id')
          .eq('kakao_place_id', selectedKakaoPlace.id)
          .maybeSingle();

        if (existingErr) throw existingErr;

        if (existing) {
          placeId = existing.id;
          await supabase
            .from('places')
            .update({ tag: effectiveTag })
            .eq('id', placeId);
        } else {
          const { data: insertedPlace, error: insertErr } = await supabase
            .from('places')
            .insert({
              kakao_place_id: selectedKakaoPlace.id,
              name: selectedKakaoPlace.place_name,
              address:
                selectedKakaoPlace.road_address_name ||
                selectedKakaoPlace.address_name,
              category: selectedKakaoPlace.category_name,
              tag: effectiveTag,
              lat: Number(selectedKakaoPlace.y),
              lng: Number(selectedKakaoPlace.x),
              place_url: selectedKakaoPlace.place_url,
            })
            .select('id')
            .single();

          if (insertErr) throw insertErr;
          placeId = insertedPlace.id;
        }
      } else if (placeId && activeSavedPlace?.tag === '가봐야할 곳') {
        await supabase
          .from('places')
          .update({ tag: effectiveTag })
          .eq('id', placeId);
      }

      if (!placeId) return;

      const { error: reviewErr } = await supabase.from('reviews').insert({
        place_id: placeId,
        author,
        rating,
        comment: comment.trim(),
        visited_at: visitedAt || new Date().toISOString().slice(0, 10),
      });

      if (reviewErr) throw reviewErr;

      setComment('');
      setSelectedKakaoPlace(null);
      setSelectedSavedId(placeId);
      if (draftMarkerRef.current) {
        draftMarkerRef.current.setMap(null);
        draftMarkerRef.current = null;
      }

      await fetchSavedPlaces();
      showToast(`${getTagMeta(effectiveTag).emoji} 우리 여행지도에 콕 저장됐어!`);
    } catch (err) {
      console.error('Save review error:', err);
      showToast('저장에 실패했어. Supabase SQL을 실행했는지 확인해줘.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteReview = async (reviewId: string, placeId: string) => {
    try {
      const { error: deleteReviewError } = await supabase
        .from('reviews')
        .delete()
        .eq('id', reviewId);
      if (deleteReviewError) throw deleteReviewError;

      const { count, error: countError } = await supabase
        .from('reviews')
        .select('id', { count: 'exact', head: true })
        .eq('place_id', placeId);
      if (countError) throw countError;

      if ((count ?? 0) === 0) {
        const { error: deletePlaceError } = await supabase
          .from('places')
          .delete()
          .eq('id', placeId);
        if (deletePlaceError) throw deletePlaceError;

        setSelectedSavedId(null);
        showToast('마지막 후기와 장소 핀을 삭제했어.');
      } else {
        showToast('후기를 삭제했어.');
      }

      await fetchSavedPlaces();
    } catch (err) {
      console.error('Delete review error:', err);
      showToast('삭제 중 오류가 발생했어.');
    }
  };

  const closeSheet = () => {
    setSelectedKakaoPlace(null);
    setSelectedSavedId(null);
    if (draftMarkerRef.current) {
      draftMarkerRef.current.setMap(null);
      draftMarkerRef.current = null;
    }
  };

  const sheetOpen = Boolean(selectedKakaoPlace || activeSavedPlace);

  return (
    <div className="relative w-full h-dvh overflow-hidden bg-amber-50/40 select-none">
      {kakaoKey ? (
        <Script
          src={`https://dapi.kakao.com/v2/maps/sdk.js?appkey=${kakaoKey}&libraries=services&autoload=false`}
          strategy="afterInteractive"
          onLoad={() => {
            setMapError(null);
            setSdkReady(true);
          }}
          onError={() => {
            console.error('Kakao SDK script load failed');
            setMapError('카카오맵 스크립트 로딩에 실패했어요. 네트워크나 차단기를 확인해줘.');
          }}
        />
      ) : (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-amber-50/50 p-6 text-center">
          <div className="max-w-sm rounded-3xl border border-rose-200 bg-white p-6 shadow-sm">
            <p className="text-sm font-semibold text-stone-900">
              카카오맵 API 키가 필요해
            </p>
            <p className="mt-2 text-xs text-stone-500 leading-relaxed">
              <code>.env.local</code>에 <code>NEXT_PUBLIC_KAKAO_MAP_KEY</code>를 입력하고 개발 서버를 다시 실행해줘.
            </p>
          </div>
        </div>
      )}

      <div ref={mapContainerRef} className="w-full h-full" />

      {!mapReady && mapError && (
        <div className="pointer-events-none fixed inset-x-0 bottom-8 z-20 flex justify-center px-4">
          <div className="pointer-events-auto max-w-md rounded-2xl border border-rose-200 bg-white/95 px-4 py-3 text-xs text-stone-700 shadow-md">
            {mapError}
          </div>
        </div>
      )}

      <header className="pointer-events-none fixed top-0 left-0 right-0 z-20 p-4">
        <div className="mx-auto max-w-xl flex flex-col gap-2">
          <div className="pointer-events-auto flex items-center justify-between rounded-3xl border border-rose-100 bg-white/95 backdrop-blur px-4 py-2.5 shadow-sm">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-rose-100 text-rose-500">
                <Heart className="w-3.5 h-3.5 fill-rose-500" />
              </span>
              <span className="text-sm font-bold tracking-tight text-stone-800">
                my woojin
              </span>
              <span className="rounded-full bg-rose-50 border border-rose-100 px-2.5 py-0.5 text-[11px] font-semibold text-rose-500">
                {isLoadingPlaces ? '...' : `${filteredPlaces.length}곳 여행`}
              </span>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handleResetToKorea}
                className="flex items-center gap-1 rounded-full px-2.5 py-1.5 text-xs font-medium text-stone-700 hover:bg-rose-50 hover:text-rose-600 transition cursor-pointer"
                title="대한민국 전체 보기"
              >
                <MapIcon className="w-3.5 h-3.5" />
                전체지도
              </button>
              <button
                type="button"
                onClick={handleMoveToMyLocation}
                className="flex items-center gap-1 rounded-full px-2.5 py-1.5 text-xs font-medium text-stone-700 hover:bg-rose-50 hover:text-rose-600 transition cursor-pointer"
                title="내 위치로 이동"
              >
                <Navigation className="w-3.5 h-3.5" />
                내 위치
              </button>
            </div>
          </div>

          <form onSubmit={handleSearch} className="pointer-events-auto relative">
            <div className="flex items-center gap-2 rounded-3xl border border-rose-100 bg-white/95 backdrop-blur px-4 py-2.5 shadow-sm focus-within:border-rose-300 transition">
              <Search className="w-4 h-4 text-rose-400 shrink-0" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="함께 다녀온 곳·돈까스·카페·술집 검색"
                className="w-full bg-transparent text-sm text-stone-800 placeholder:text-stone-400 focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setSearchResults([]);
                  }}
                  className="text-stone-400 hover:text-stone-700 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
              <button
                type="submit"
                disabled={isSearching}
                className="rounded-full bg-rose-500 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-600 disabled:opacity-50 cursor-pointer shrink-0 transition"
              >
                {isSearching ? '검색중' : '검색'}
              </button>
            </div>

            {searchResults.length > 0 && (
              <ul className="mt-1.5 max-h-72 overflow-y-auto rounded-3xl border border-rose-100 bg-white shadow-lg divide-y divide-stone-100">
                {searchResults.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => focusKakaoPlace(item)}
                      className="w-full text-left px-4 py-3 hover:bg-rose-50/60 transition cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-stone-800 truncate">
                          {item.place_name}
                        </span>
                        <span className="text-[11px] text-rose-400 font-medium shrink-0">
                          {item.category_name.split('>').pop()?.trim()}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-stone-500 truncate">
                        {item.road_address_name || item.address_name}
                      </p>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </form>

          <div className="pointer-events-auto flex items-center gap-1.5 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => setActiveFilter('ALL')}
              className={`shrink-0 rounded-full border px-3 py-1.5 text-xs font-semibold shadow-sm transition cursor-pointer ${
                activeFilter === 'ALL'
                  ? 'bg-stone-800 text-white border-stone-800'
                  : 'bg-white/95 text-stone-700 border-stone-200 hover:bg-white'
              }`}
            >
              전체
            </button>
            {PLACE_TAGS.map((t) => {
              const isActive = activeFilter === t.key;
              return (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setActiveFilter(t.key)}
                  className={`shrink-0 rounded-full border px-3 py-1.5 text-xs font-semibold shadow-sm transition cursor-pointer ${
                    isActive
                      ? t.chipActive
                      : 'bg-white/95 text-stone-700 border-stone-200 hover:bg-white'
                  }`}
                >
                  {t.emoji} {t.label}
                </button>
              );
            })}
          </div>
        </div>
      </header>

      {toastMessage && (
        <div className="fixed top-44 left-1/2 -translate-x-1/2 z-40 rounded-full bg-stone-800 px-4 py-2 text-xs font-medium text-white shadow-md">
          {toastMessage}
        </div>
      )}

      {sheetOpen && (
        <section className="fixed bottom-0 left-0 right-0 z-30 mx-auto max-w-xl rounded-t-3xl border-t border-rose-100 bg-white shadow-2xl max-h-[75dvh] flex flex-col">
          <div className="flex items-start justify-between gap-3 px-5 pt-4 pb-3 border-b border-stone-100">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-base">{getTagMeta(selectedTag).emoji}</span>
                <h2 className="text-base font-bold text-stone-800 truncate">
                  {activeSavedPlace ? activeSavedPlace.name : selectedKakaoPlace?.place_name}
                </h2>
                {avgRating && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 border border-amber-200 px-2 py-0.5 text-xs font-bold text-amber-600">
                    <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                    {avgRating}
                  </span>
                )}
              </div>
              <p className="mt-1 flex items-center gap-1 text-xs text-stone-500 truncate">
                <MapPin className="w-3.5 h-3.5 shrink-0 text-rose-400" />
                {activeSavedPlace
                  ? activeSavedPlace.address
                  : selectedKakaoPlace?.road_address_name || selectedKakaoPlace?.address_name}
              </p>
              {(activeSavedPlace?.place_url || selectedKakaoPlace?.place_url) && (
                <a
                  href={activeSavedPlace?.place_url || selectedKakaoPlace?.place_url}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-medium text-rose-500 hover:text-rose-600"
                >
                  카카오맵에서 보기 <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
            <div className="flex items-center gap-1">
              {activeSavedPlace && activeSavedPlace.reviews.length === 0 && (
                <button
                  type="button"
                  onClick={() => handleDeletePlace(activeSavedPlace.id)}
                  className="rounded-full p-1.5 text-stone-400 hover:bg-rose-50 hover:text-rose-500 cursor-pointer"
                  title="핀 삭제"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onClick={closeSheet}
                className="rounded-full p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="overflow-y-auto px-5 py-4 space-y-5">
            <div className="space-y-2">
              <h3 className="text-xs font-bold text-stone-500">
                장소 카테고리
              </h3>
              <div className="flex flex-wrap gap-1.5">
                {PLACE_TAGS.map((t) => {
                  const isSelected = selectedTag === t.key;
                  return (
                    <button
                      key={t.key}
                      type="button"
                      onClick={() => handleChangeSavedTag(t.key)}
                      className={`rounded-2xl border px-3 py-2 text-xs font-semibold transition cursor-pointer ${
                        isSelected
                          ? t.chipActive
                          : 'bg-stone-50 text-stone-600 border-stone-200 hover:bg-stone-100'
                      }`}
                    >
                      {t.emoji} {t.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {selectedKakaoPlace && (
              <button
                type="button"
                disabled={isSaving}
                onClick={handleSaveWishlistOnly}
                className="w-full flex items-center justify-center gap-1.5 rounded-2xl border border-emerald-300 bg-emerald-50 py-2.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50 transition cursor-pointer"
              >
                <BookmarkPlus className="w-4 h-4" />
                후기 없이 ✨ 가봐야할 곳으로 먼저 찜하기
              </button>
            )}

            {activeSavedPlace && activeSavedPlace.reviews.length > 0 && (
              <div className="space-y-2.5">
                <h3 className="text-xs font-bold text-stone-500">
                  우리의 여행 기록 ({activeSavedPlace.reviews.length})
                </h3>
                <div className="space-y-2">
                  {activeSavedPlace.reviews.map((rev) => (
                    <div
                      key={rev.id}
                      className="rounded-2xl border border-rose-100 bg-rose-50/40 px-3.5 py-3"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-stone-800">
                            {rev.author}
                          </span>
                          <span className="inline-flex items-center gap-0.5 font-mono font-semibold text-amber-600">
                            <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                            {Number(rev.rating).toFixed(1)}
                          </span>
                          <span className="text-stone-400">{rev.visited_at}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteReview(rev.id, rev.place_id)}
                          className="text-stone-400 hover:text-rose-500 cursor-pointer"
                          title="삭제"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <p className="mt-1.5 text-sm text-stone-700 whitespace-pre-wrap">
                        {rev.comment}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <form onSubmit={handleSaveReview} className="space-y-3">
              <h3 className="text-xs font-bold text-stone-500">
                평점 &amp; 추억 남기기
              </h3>

              <div className="grid grid-cols-3 gap-2">
                <div className="flex rounded-2xl border border-stone-200 p-0.5 bg-stone-50">
                  {(['우진', '밍지'] as Reviewer[]).map((person) => (
                    <button
                      key={person}
                      type="button"
                      onClick={() => setAuthor(person)}
                      className={`flex-1 rounded-xl py-1.5 text-xs font-semibold transition cursor-pointer ${
                        author === person
                          ? 'bg-rose-500 text-white'
                          : 'text-stone-600 hover:text-stone-900'
                      }`}
                    >
                      {person}
                    </button>
                  ))}
                </div>

                <select
                  value={rating}
                  onChange={(e) => setRating(Number(e.target.value))}
                  className="rounded-2xl border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-stone-800 focus:outline-none focus:border-rose-400"
                >
                  {[5.0, 4.5, 4.0, 3.5, 3.0, 2.5, 2.0, 1.5, 1.0, 0.5].map((val) => (
                    <option key={val} value={val}>
                      ★ {val.toFixed(1)}
                    </option>
                  ))}
                </select>

                <input
                  type="date"
                  value={visitedAt}
                  onChange={(e) => setVisitedAt(e.target.value)}
                  className="rounded-2xl border border-stone-200 bg-white px-2.5 py-1.5 text-xs text-stone-800 focus:outline-none focus:border-rose-400"
                />
              </div>

              <textarea
                rows={3}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="메뉴 추천, 분위기, 이때의 추억을 남겨줘!"
                className="w-full rounded-2xl border border-stone-200 bg-stone-50 px-3.5 py-2.5 text-sm text-stone-800 placeholder:text-stone-400 focus:bg-white focus:outline-none focus:border-rose-400 resize-none"
              />

              <button
                type="submit"
                disabled={isSaving}
                className="w-full flex items-center justify-center gap-1.5 rounded-2xl bg-rose-500 py-3 text-sm font-semibold text-white hover:bg-rose-600 disabled:opacity-50 transition cursor-pointer"
              >
                <Check className="w-4 h-4" />
                {isSaving ? '저장 중...' : '우리 여행지도에 콕 저장하기'}
              </button>
            </form>
          </div>
        </section>
      )}
    </div>
  );
}

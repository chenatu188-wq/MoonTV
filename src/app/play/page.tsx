/* eslint-disable @typescript-eslint/ban-ts-comment, @typescript-eslint/no-explicit-any, react-hooks/exhaustive-deps, no-console, @next/next/no-img-element */

'use client';

import Artplayer from 'artplayer';
import Hls from 'hls.js';
import { Heart, Shuffle } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useRef, useState } from 'react';

import {
  addPick,
  loadPicks,
  pickKey,
  removePick,
  savePicks,
} from '@/lib/adult-picks';
import {
  deleteFavorite,
  deletePlayRecord,
  generateStorageKey,
  getAllPlayRecords,
  isFavorited,
  saveFavorite,
  savePlayRecord,
  subscribeToDataUpdates,
} from '@/lib/db.client';
import { iosPlayMode } from '@/lib/hls-disguise';
import { diagMark, diagStart } from '@/lib/play-diag';
import { SearchResult } from '@/lib/types';
import { getVideoResolutionFromM3u8, processImageUrl } from '@/lib/utils';
import { ensureVideoSource } from '@/lib/video-source';

import EpisodeSelector from '@/components/EpisodeSelector';
import MobilePlayerFrame from '@/components/MobilePlayerFrame';
import PageLayout from '@/components/PageLayout';
import SourceRankStrip, { RankItem } from '@/components/SourceRankStrip';
import StarLaterButton from '@/components/StarLaterButton';
import VideoCard from '@/components/VideoCard';

// 相關影片（同片商）資料結構，跟 /api/browse 回傳一致
interface ProviderItem {
  id: string;
  title: string;
  poster: string;
  year: string;
  remarks: string;
  score?: number;
  source: string;
  source_name: string;
  episodes: string[];
}

// 扩展 HTMLVideoElement 类型以支持 hls 属性
declare global {
  interface HTMLVideoElement {
    hls?: any;
  }
}

function PlayPageClient() {
  const router = useRouter();
  const searchParams = useSearchParams();

  // -----------------------------------------------------------------------------
  // 状态变量（State）
  // -----------------------------------------------------------------------------
  const [loading, setLoading] = useState(true);
  const [loadingStage, setLoadingStage] = useState<
    'searching' | 'preferring' | 'fetching' | 'ready'
  >('searching');
  const [loadingMessage, setLoadingMessage] = useState('正在搜索播放源...');
  const [error, setError] = useState<string | null>(null);
  const [detail, setDetail] = useState<SearchResult | null>(null);

  // 收藏状态
  const [favorited, setFavorited] = useState(false);

  // 去广告开关（从 localStorage 继承，默认 true）
  const [blockAdEnabled, setBlockAdEnabled] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      const v = localStorage.getItem('enable_blockad');
      if (v !== null) return v === 'true';
    }
    return true;
  });
  const blockAdEnabledRef = useRef(blockAdEnabled);
  useEffect(() => {
    blockAdEnabledRef.current = blockAdEnabled;
  }, [blockAdEnabled]);

  // 视频基本信息
  const [videoTitle, setVideoTitle] = useState(searchParams.get('title') || '');
  const [videoYear, setVideoYear] = useState(searchParams.get('year') || '');
  const [videoCover, setVideoCover] = useState('');
  // 当前源和ID
  const [currentSource, setCurrentSource] = useState(
    searchParams.get('source') || ''
  );
  const [currentId, setCurrentId] = useState(searchParams.get('id') || '');

  // 搜索所需信息
  const [searchTitle] = useState(searchParams.get('stitle') || '');
  const [searchType] = useState(searchParams.get('stype') || '');

  // 是否需要优选
  const [needPrefer, setNeedPrefer] = useState(
    searchParams.get('prefer') === 'true'
  );
  const needPreferRef = useRef(needPrefer);
  useEffect(() => {
    needPreferRef.current = needPrefer;
  }, [needPrefer]);
  // 集数相关
  const [currentEpisodeIndex, setCurrentEpisodeIndex] = useState(0);

  const currentSourceRef = useRef(currentSource);
  const currentIdRef = useRef(currentId);
  const videoTitleRef = useRef(videoTitle);
  const videoYearRef = useRef(videoYear);
  const detailRef = useRef<SearchResult | null>(detail);
  const currentEpisodeIndexRef = useRef(currentEpisodeIndex);

  // 同步最新值到 refs
  useEffect(() => {
    currentSourceRef.current = currentSource;
    currentIdRef.current = currentId;
    detailRef.current = detail;
    currentEpisodeIndexRef.current = currentEpisodeIndex;
    videoTitleRef.current = videoTitle;
    videoYearRef.current = videoYear;
  }, [
    currentSource,
    currentId,
    detail,
    currentEpisodeIndex,
    videoTitle,
    videoYear,
  ]);

  // 视频播放地址
  const [videoUrl, setVideoUrl] = useState('');

  // 致命播放错误（用于展示重试浮层）
  const [fatalError, setFatalError] = useState<string | null>(null);
  // 重试计数，变化时强制重建播放器
  const [retryNonce, setRetryNonce] = useState(0);
  // 自动换源：記錄已失敗過的 source key（同一播放會話中不重試）
  const failedSourcesRef = useRef<Set<string>>(new Set());
  // 載入逾時偵測：player 8 秒沒進度自動跳下一源
  const stallTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // 換源進度顯示給 user
  const [fallbackProgress, setFallbackProgress] = useState<{
    tried: number;
    total: number;
    sourceName: string;
  } | null>(null);

  // 总集数
  const totalEpisodes = detail?.episodes?.length || 0;

  // 用于记录是否需要在播放器 ready 后跳转到指定进度
  const resumeTimeRef = useRef<number | null>(null);
  // 上次使用的音量，默认 0.7
  const lastVolumeRef = useRef<number>(0.7);

  // 相關影片（同片商）狀態
  const [providerVideos, setProviderVideos] = useState<ProviderItem[]>([]);
  const [providerLoading, setProviderLoading] = useState(false);
  const [providerPage, setProviderPage] = useState(1);
  const [providerPagecount, setProviderPagecount] = useState(1);
  const [providerTotal, setProviderTotal] = useState(0);
  const providerVideosRef = useRef<ProviderItem[]>([]);
  useEffect(() => {
    providerVideosRef.current = providerVideos;
  }, [providerVideos]);

  // 抓同片商的其他影片（adult 走全片庫，一般走電視劇），給「相關影片」區塊用
  useEffect(() => {
    if (!currentSource) {
      setProviderVideos([]);
      return;
    }
    const cat = searchParams.get('adult') === '1' ? 'adult' : 'tv';
    setProviderLoading(true);
    fetch(
      `/api/browse?source=${encodeURIComponent(
        currentSource
      )}&category=${cat}&page=${providerPage}`
    )
      .then((r) => r.json())
      .then((data) => {
        setProviderVideos(data.results || []);
        setProviderTotal(data.total || 0);
        setProviderPagecount(data.pagecount || 1);
      })
      .catch(() => setProviderVideos([]))
      .finally(() => setProviderLoading(false));
  }, [currentSource, providerPage, searchParams]);

  // 换源相关状态
  const [availableSources, setAvailableSources] = useState<SearchResult[]>([]);
  const [sourceSearchLoading, setSourceSearchLoading] = useState(false);
  const [sourceSearchError, setSourceSearchError] = useState<string | null>(
    null
  );

  // 优选和测速开关
  const [optimizationEnabled] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('enableOptimization');
      if (saved !== null) {
        try {
          return JSON.parse(saved);
        } catch {
          /* ignore */
        }
      }
    }
    return true;
  });

  // 保存优选时的测速结果，避免EpisodeSelector重复测速
  const [precomputedVideoInfo, setPrecomputedVideoInfo] = useState<
    Map<string, { quality: string; loadSpeed: string; pingTime: number }>
  >(new Map());

  // 折叠状态（仅在 lg 及以上屏幕有效）
  const [isEpisodeSelectorCollapsed, setIsEpisodeSelectorCollapsed] =
    useState(false);

  // 「其他搜尋結果」列：顯示同一搜尋詞的其他影片，可直接切換不用回搜尋頁
  const [relatedResults, setRelatedResults] = useState<SearchResult[]>([]);

  // 用 searchTitle 拉同搜尋詞的其他結果（一次性、結果不變）
  // 依賴改成字串值，避免 useSearchParams() 物件 reference 不穩定造成重複 fetch
  const stitleKey = (searchParams.get('stitle') || '').trim();
  const isAdultSearch = searchParams.get('adult') === '1';
  // 从彩虹频道的排行榜点进来的：下方再列同一个榜，看完一支直接点下一支
  const rankQuery = isAdultSearch ? searchParams.get('rank') || '' : '';
  const rankTab = searchParams.get('rtab') === 'hot' ? 'hot' : 'latest';
  const rankPlayHref = (it: RankItem) =>
    `/play?source=${encodeURIComponent(it.source)}&id=${encodeURIComponent(
      it.id
    )}&title=${encodeURIComponent(it.title)}&stitle=${encodeURIComponent(
      it.title
    )}&adult=1`;
  useEffect(() => {
    if (!stitleKey) return;
    let cancelled = false;
    const searchApi = isAdultSearch ? '/api/adult/search' : '/api/search';
    fetch(`${searchApi}?q=${encodeURIComponent(stitleKey)}`)
      .then((r) => r.json())
      .then((data) => {
        if (cancelled) return;
        const list: SearchResult[] = data?.results || [];
        // 過濾：採集站 fuzzy match 標籤/描述，會回傳跟搜尋詞無關的片
        // 只保留標題真的含搜尋詞（case-insensitive）的結果
        const qLower = stitleKey.toLowerCase();
        const titleMatched = list.filter((r) =>
          (r.title || '').toLowerCase().includes(qLower)
        );
        // 聚合同一影片（標題+年份）只留一筆
        const seen = new Set<string>();
        const deduped: SearchResult[] = [];
        for (const r of titleMatched) {
          const key = `${r.title.replaceAll(' ', '')}-${r.year || 'unknown'}`;
          if (seen.has(key)) continue;
          seen.add(key);
          deduped.push(r);
        }
        // Fisher-Yates 洗牌：每次重載/換片都不一樣的順序
        for (let i = deduped.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [deduped[i], deduped[j]] = [deduped[j], deduped[i]];
        }
        setRelatedResults(deduped);
      })
      .catch(() => {
        // ignore — 拉不到就不顯示這條
      });
    return () => {
      cancelled = true;
    };
  }, [stitleKey]);

  // 「其他搜尋結果」分頁
  const [relatedPage, setRelatedPage] = useState(1);
  const RELATED_PAGE_SIZE = 30; // 5 排 × 6 行
  // 只在搜尋詞字串變化時 reset page，不要看 relatedResults reference
  // （之前看 reference 導致每次 fetch 結果即使內容一樣也會把翻到的頁面打回 1）
  useEffect(() => {
    setRelatedPage(1);
  }, [stitleKey]);
  const relatedPaged = useMemo(() => {
    const tp = Math.max(
      1,
      Math.ceil(relatedResults.length / RELATED_PAGE_SIZE)
    );
    const safePage = Math.min(Math.max(1, relatedPage), tp);
    const start = (safePage - 1) * RELATED_PAGE_SIZE;
    return {
      items: relatedResults.slice(start, start + RELATED_PAGE_SIZE),
      page: safePage,
      totalPages: tp,
    };
  }, [relatedResults, relatedPage]);

  // 换源加载状态
  const [isVideoLoading, setIsVideoLoading] = useState(true);
  const [videoLoadingStage, setVideoLoadingStage] = useState<
    'initing' | 'sourceChanging'
  >('initing');

  // 播放进度保存相关
  const saveIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const lastSaveTimeRef = useRef<number>(0);

  const artPlayerRef = useRef<any>(null);
  const artRef = useRef<HTMLDivElement | null>(null);

  // -----------------------------------------------------------------------------
  // 工具函数（Utils）
  // -----------------------------------------------------------------------------

  // 播放源优选函数
  const preferBestSource = async (
    sources: SearchResult[]
  ): Promise<SearchResult> => {
    if (sources.length === 1) return sources[0];

    // 将播放源均分为两批，并发测速各批，避免一次性过多请求
    const batchSize = Math.ceil(sources.length / 2);
    const allResults: Array<{
      source: SearchResult;
      testResult: { quality: string; loadSpeed: string; pingTime: number };
    } | null> = [];

    for (let start = 0; start < sources.length; start += batchSize) {
      const batchSources = sources.slice(start, start + batchSize);
      const batchResults = await Promise.all(
        batchSources.map(async (source) => {
          try {
            // 检查是否有第一集的播放地址
            if (!source.episodes || source.episodes.length === 0) {
              console.warn(`播放源 ${source.source_name} 没有可用的播放地址`);
              return null;
            }

            const episodeUrl =
              source.episodes.length > 1
                ? source.episodes[1]
                : source.episodes[0];
            const testResult = await getVideoResolutionFromM3u8(episodeUrl);

            return {
              source,
              testResult,
            };
          } catch (error) {
            return null;
          }
        })
      );
      allResults.push(...batchResults);
    }

    // 等待所有测速完成，包含成功和失败的结果
    // 保存所有测速结果到 precomputedVideoInfo，供 EpisodeSelector 使用（包含错误结果）
    const newVideoInfoMap = new Map<
      string,
      {
        quality: string;
        loadSpeed: string;
        pingTime: number;
        hasError?: boolean;
      }
    >();
    allResults.forEach((result, index) => {
      const source = sources[index];
      const sourceKey = `${source.source}-${source.id}`;

      if (result) {
        // 成功的结果
        newVideoInfoMap.set(sourceKey, result.testResult);
      }
    });

    // 过滤出成功的结果用于优选计算
    const successfulResults = allResults.filter(Boolean) as Array<{
      source: SearchResult;
      testResult: { quality: string; loadSpeed: string; pingTime: number };
    }>;

    setPrecomputedVideoInfo(newVideoInfoMap);

    if (successfulResults.length === 0) {
      console.warn('所有播放源测速都失败，使用第一个播放源');
      return sources[0];
    }

    // 找出所有有效速度的最大值，用于线性映射
    const validSpeeds = successfulResults
      .map((result) => {
        const speedStr = result.testResult.loadSpeed;
        if (speedStr === '未知' || speedStr === '测量中...') return 0;

        const match = speedStr.match(/^([\d.]+)\s*(KB\/s|MB\/s)$/);
        if (!match) return 0;

        const value = parseFloat(match[1]);
        const unit = match[2];
        return unit === 'MB/s' ? value * 1024 : value; // 统一转换为 KB/s
      })
      .filter((speed) => speed > 0);

    const maxSpeed = validSpeeds.length > 0 ? Math.max(...validSpeeds) : 1024; // 默认1MB/s作为基准

    // 找出所有有效延迟的最小值和最大值，用于线性映射
    const validPings = successfulResults
      .map((result) => result.testResult.pingTime)
      .filter((ping) => ping > 0);

    const minPing = validPings.length > 0 ? Math.min(...validPings) : 50;
    const maxPing = validPings.length > 0 ? Math.max(...validPings) : 1000;

    // 计算每个结果的评分
    const resultsWithScore = successfulResults.map((result) => ({
      ...result,
      score: calculateSourceScore(
        result.testResult,
        maxSpeed,
        minPing,
        maxPing
      ),
    }));

    // 按综合评分排序，选择最佳播放源
    resultsWithScore.sort((a, b) => b.score - a.score);

    console.log('播放源评分排序结果:');
    resultsWithScore.forEach((result, index) => {
      console.log(
        `${index + 1}. ${
          result.source.source_name
        } - 评分: ${result.score.toFixed(2)} (${result.testResult.quality}, ${
          result.testResult.loadSpeed
        }, ${result.testResult.pingTime}ms)`
      );
    });

    return resultsWithScore[0].source;
  };

  // 计算播放源综合评分
  const calculateSourceScore = (
    testResult: {
      quality: string;
      loadSpeed: string;
      pingTime: number;
    },
    maxSpeed: number,
    minPing: number,
    maxPing: number
  ): number => {
    let score = 0;

    // 分辨率评分 (40% 权重)
    const qualityScore = (() => {
      switch (testResult.quality) {
        case '4K':
          return 100;
        case '2K':
          return 85;
        case '1080p':
          return 75;
        case '720p':
          return 60;
        case '480p':
          return 40;
        case 'SD':
          return 20;
        default:
          return 0;
      }
    })();
    score += qualityScore * 0.4;

    // 下载速度评分 (40% 权重) - 基于最大速度线性映射
    const speedScore = (() => {
      const speedStr = testResult.loadSpeed;
      if (speedStr === '未知' || speedStr === '测量中...') return 30;

      // 解析速度值
      const match = speedStr.match(/^([\d.]+)\s*(KB\/s|MB\/s)$/);
      if (!match) return 30;

      const value = parseFloat(match[1]);
      const unit = match[2];
      const speedKBps = unit === 'MB/s' ? value * 1024 : value;

      // 基于最大速度线性映射，最高100分
      const speedRatio = speedKBps / maxSpeed;
      return Math.min(100, Math.max(0, speedRatio * 100));
    })();
    score += speedScore * 0.4;

    // 网络延迟评分 (20% 权重) - 基于延迟范围线性映射
    const pingScore = (() => {
      const ping = testResult.pingTime;
      if (ping <= 0) return 0; // 无效延迟给默认分

      // 如果所有延迟都相同，给满分
      if (maxPing === minPing) return 100;

      // 线性映射：最低延迟=100分，最高延迟=0分
      const pingRatio = (maxPing - ping) / (maxPing - minPing);
      return Math.min(100, Math.max(0, pingRatio * 100));
    })();
    score += pingScore * 0.2;

    return Math.round(score * 100) / 100; // 保留两位小数
  };

  // 更新视频地址
  const updateVideoUrl = (
    detailData: SearchResult | null,
    episodeIndex: number
  ) => {
    if (
      !detailData ||
      !detailData.episodes ||
      episodeIndex >= detailData.episodes.length
    ) {
      setVideoUrl('');
      return;
    }
    const newUrl = detailData?.episodes[episodeIndex] || '';
    if (newUrl !== videoUrl) {
      setVideoUrl(newUrl);
    }
  };

  // 将秒数格式化为 mm:ss
  const formatTime = (sec: number) => {
    const s = Math.max(0, Math.floor(sec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${m}:${r.toString().padStart(2, '0')}`;
  };

  // 片头/片尾跳过标记（按源+ID隔离）
  const skipMarksKey = () => `moontv_skip_${currentSource}_${currentId}`;
  const getSkipMarks = (): { intro?: number; outro?: number } => {
    if (typeof window === 'undefined') return {};
    try {
      const raw = localStorage.getItem(skipMarksKey());
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  };
  const setSkipMarks = (marks: { intro?: number; outro?: number }) => {
    if (typeof window === 'undefined') return;
    try {
      if (!marks.intro && !marks.outro) {
        localStorage.removeItem(skipMarksKey());
      } else {
        localStorage.setItem(skipMarksKey(), JSON.stringify(marks));
      }
    } catch {
      /* ignore */
    }
  };
  const skipMarksRef = useRef<{ intro?: number; outro?: number }>({});
  const skippedIntroRef = useRef(false);

  // 去广告：辨識「短廣告 + DISCONTINUITY + 長主片」的 pre-roll 結構，整段廣告連 DISCONTINUITY 一起刪。
  // 安全機制：只有當 DISC 前的 segment 數 ≤ 30（典型廣告長度）且後段顯著更長時才剪。
  // 其他結構（無 DISC / 主片在前 / 雙方都長）只移除 DISC 行，避免誤刪主片。
  // 同時去掉「#EXT-X-KEY:METHOD=NONE 緊接 AES-128 key」這種冗餘 KEY，避免 hls.js 偶發解析錯亂。
  function filterAdsFromM3U8(m3u8Content: string): string {
    if (!m3u8Content) return '';
    // 加密分段可能依賴原本的序號、金鑰與切換點，不能套用廣告剪輯規則。
    if (/^#EXT-X-KEY:.*\bMETHOD=(?!NONE(?:,|\s|$))[^,\s]+/m.test(m3u8Content)) {
      return m3u8Content;
    }
    const lines = m3u8Content.split('\n');

    const discIdx = lines.findIndex((l) =>
      l.startsWith('#EXT-X-DISCONTINUITY')
    );
    if (discIdx === -1) return cleanupRedundantKey(m3u8Content);

    const bodyIdx = lines.findIndex(
      (l) => l.startsWith('#EXTINF:') || (l.trim() && !l.startsWith('#'))
    );
    const fallback = () =>
      cleanupRedundantKey(
        lines.filter((l) => !l.startsWith('#EXT-X-DISCONTINUITY')).join('\n')
      );

    if (bodyIdx === -1 || bodyIdx >= discIdx) return fallback();

    // 計算 DISC 前後的 segment 數（以 .ts URL 行計）
    const isSeg = (l: string) =>
      l.trim().length > 0 && !l.startsWith('#') && l.includes('.ts');
    let segsBefore = 0;
    for (let i = bodyIdx; i < discIdx; i++) if (isSeg(lines[i])) segsBefore++;
    let segsAfter = 0;
    for (let i = discIdx + 1; i < lines.length; i++)
      if (isSeg(lines[i])) segsAfter++;

    // 廣告判定：前段 ≤ 30（典型廣告 ≈ 20 秒）且後段顯著更長（≥ 前段 × 3）
    const isPreRollAd =
      segsBefore > 0 && segsBefore <= 30 && segsAfter >= segsBefore * 3;
    if (!isPreRollAd) return fallback();

    const merged = [
      ...lines.slice(0, bodyIdx),
      ...lines.slice(discIdx + 1),
    ].join('\n');
    return cleanupRedundantKey(merged);
  }

  // 移除冗餘的 #EXT-X-KEY:METHOD=NONE（後面緊跟另一個 KEY 標籤時）
  function cleanupRedundantKey(m3u8: string): string {
    const lines = m3u8.split('\n');
    const out: string[] = [];
    for (let i = 0; i < lines.length; i++) {
      const cur = lines[i];
      if (cur.startsWith('#EXT-X-KEY:METHOD=NONE')) {
        // 找下一個 non-empty 非註解之前的下一個 KEY 行
        let j = i + 1;
        while (j < lines.length && lines[j].trim() === '') j++;
        if (j < lines.length && lines[j].startsWith('#EXT-X-KEY:')) {
          continue; // 跳過冗餘 NONE
        }
      }
      out.push(cur);
    }
    return out.join('\n');
  }

  class CustomHlsJsLoader extends Hls.DefaultConfig.loader {
    constructor(config: any) {
      super(config);
      const load = this.load.bind(this);
      this.load = function (context: any, config: any, callbacks: any) {
        // 拦截manifest和level请求
        if (
          (context as any).type === 'manifest' ||
          (context as any).type === 'level'
        ) {
          const onSuccess = callbacks.onSuccess;
          callbacks.onSuccess = function (
            response: any,
            stats: any,
            context: any
          ) {
            // 如果是m3u8文件，处理内容以移除广告分段
            if (response.data && typeof response.data === 'string') {
              // 过滤掉广告段 - 实现更精确的广告过滤逻辑
              response.data = filterAdsFromM3U8(response.data);
            }
            return onSuccess(response, stats, context, null);
          };
        }
        // 执行原始load方法
        load(context, config, callbacks);
      };
    }
  }

  // 当集数索引变化时自动更新视频地址
  useEffect(() => {
    updateVideoUrl(detail, currentEpisodeIndex);
  }, [detail, currentEpisodeIndex]);

  // 切换源或集数时，重新加载跳过标记
  useEffect(() => {
    skipMarksRef.current = getSkipMarks();
    skippedIntroRef.current = false;
  }, [currentSource, currentId, currentEpisodeIndex]);

  // 进入页面时直接获取全部源信息
  useEffect(() => {
    const fetchSourceDetail = async (
      source: string,
      id: string
    ): Promise<SearchResult[]> => {
      try {
        const detailResponse = await fetch(
          `/api/detail?source=${source}&id=${id}`
        );
        if (!detailResponse.ok) {
          throw new Error('获取视频详情失败');
        }
        const detailData = (await detailResponse.json()) as SearchResult;
        setAvailableSources([detailData]);
        return [detailData];
      } catch (err) {
        console.error('获取视频详情失败:', err);
        return [];
      } finally {
        setSourceSearchLoading(false);
      }
    };
    const fetchSourcesData = async (query: string): Promise<SearchResult[]> => {
      // 根据搜索词获取全部源信息
      try {
        const searchApi = isAdultSearch ? '/api/adult/search' : '/api/search';
        const response = await fetch(
          `${searchApi}?q=${encodeURIComponent(query.trim())}`
        );
        if (!response.ok) {
          throw new Error('搜索失败');
        }
        const data = await response.json();

        // 处理搜索结果，根据规则过滤
        const results = data.results.filter(
          (result: SearchResult) =>
            result.title.replaceAll(' ', '').toLowerCase() ===
              videoTitleRef.current.replaceAll(' ', '').toLowerCase() &&
            (videoYearRef.current
              ? result.year.toLowerCase() === videoYearRef.current.toLowerCase()
              : true) &&
            (searchType
              ? (searchType === 'tv' && result.episodes.length > 1) ||
                (searchType === 'movie' && result.episodes.length === 1)
              : true)
        );
        setAvailableSources(results);
        return results;
      } catch (err) {
        setSourceSearchError(err instanceof Error ? err.message : '搜索失败');
        setAvailableSources([]);
        return [];
      } finally {
        setSourceSearchLoading(false);
      }
    };

    const initAll = async () => {
      if (!currentSource && !currentId && !videoTitle && !searchTitle) {
        setError('缺少必要参数');
        setLoading(false);
        return;
      }
      setLoading(true);
      setLoadingStage(currentSource && currentId ? 'fetching' : 'searching');
      setLoadingMessage(
        currentSource && currentId
          ? '🎬 正在获取视频详情...'
          : '🔍 正在搜索播放源...'
      );

      let sourcesInfo = await fetchSourcesData(searchTitle || videoTitle);
      if (
        currentSource &&
        currentId &&
        !sourcesInfo.some(
          (source) => source.source === currentSource && source.id === currentId
        )
      ) {
        sourcesInfo = await fetchSourceDetail(currentSource, currentId);
      }
      if (sourcesInfo.length === 0) {
        setError('未找到匹配结果');
        setLoading(false);
        return;
      }

      let detailData: SearchResult = sourcesInfo[0];
      // 指定源和id且无需优选
      if (currentSource && currentId && !needPreferRef.current) {
        const target = sourcesInfo.find(
          (source) => source.source === currentSource && source.id === currentId
        );
        if (target) {
          detailData = target;
        } else {
          setError('未找到匹配结果');
          setLoading(false);
          return;
        }
      }

      // 未指定源和 id 或需要优选，且开启优选开关
      if (
        (!currentSource || !currentId || needPreferRef.current) &&
        optimizationEnabled
      ) {
        setLoadingStage('preferring');
        setLoadingMessage('⚡ 正在优选最佳播放源...');

        detailData = await preferBestSource(sourcesInfo);
      }

      console.log(detailData.source, detailData.id);

      setNeedPrefer(false);
      setCurrentSource(detailData.source);
      setCurrentId(detailData.id);
      setVideoYear(detailData.year);
      setVideoTitle(detailData.title || videoTitleRef.current);
      setVideoCover(detailData.poster);
      setDetail(detailData);
      if (currentEpisodeIndex >= detailData.episodes.length) {
        setCurrentEpisodeIndex(0);
      }

      // 规范URL参数
      const newUrl = new URL(window.location.href);
      newUrl.searchParams.set('source', detailData.source);
      newUrl.searchParams.set('id', detailData.id);
      newUrl.searchParams.set('year', detailData.year);
      newUrl.searchParams.set('title', detailData.title);
      newUrl.searchParams.delete('prefer');
      window.history.replaceState({}, '', newUrl.toString());

      setLoadingStage('ready');
      setLoadingMessage('✨ 准备就绪，即将开始播放...');

      // 短暂延迟让用户看到完成状态
      setTimeout(() => {
        setLoading(false);
      }, 1000);
    };

    initAll();
  }, []);

  // 播放记录处理
  useEffect(() => {
    // 仅在初次挂载时检查播放记录
    const initFromHistory = async () => {
      if (!currentSource || !currentId) return;

      try {
        const allRecords = await getAllPlayRecords();
        const key = generateStorageKey(currentSource, currentId);
        const record = allRecords[key];

        if (record) {
          const targetIndex = record.index - 1;
          const targetTime = record.play_time;

          // 更新当前选集索引
          if (targetIndex !== currentEpisodeIndex) {
            setCurrentEpisodeIndex(targetIndex);
          }

          // 保存待恢复的播放进度，待播放器就绪后跳转
          resumeTimeRef.current = targetTime;
        }
      } catch (err) {
        console.error('读取播放记录失败:', err);
      }
    };

    initFromHistory();
  }, []);

  // 处理换源
  const handleSourceChange = async (
    newSource: string,
    newId: string,
    newTitle: string
  ) => {
    try {
      // 显示换源加载状态
      setVideoLoadingStage('sourceChanging');
      setIsVideoLoading(true);

      // 记录当前播放进度（仅在同一集数切换时恢复）
      const currentPlayTime = artPlayerRef.current?.currentTime || 0;
      console.log('换源前当前播放时间:', currentPlayTime);

      // 清除前一个历史记录
      if (currentSourceRef.current && currentIdRef.current) {
        try {
          await deletePlayRecord(
            currentSourceRef.current,
            currentIdRef.current
          );
          console.log('已清除前一个播放记录');
        } catch (err) {
          console.error('清除播放记录失败:', err);
        }
      }

      const newDetail = availableSources.find(
        (source) => source.source === newSource && source.id === newId
      );
      if (!newDetail) {
        setError('未找到匹配结果');
        return;
      }

      // 尝试跳转到当前正在播放的集数
      let targetIndex = currentEpisodeIndex;

      // 如果当前集数超出新源的范围，则跳转到第一集
      if (!newDetail.episodes || targetIndex >= newDetail.episodes.length) {
        targetIndex = 0;
      }

      // 如果仍然是同一集数且播放进度有效，则在播放器就绪后恢复到原始进度
      if (targetIndex !== currentEpisodeIndex) {
        resumeTimeRef.current = 0;
      } else if (
        (!resumeTimeRef.current || resumeTimeRef.current === 0) &&
        currentPlayTime > 1
      ) {
        resumeTimeRef.current = currentPlayTime;
      }

      // 更新URL参数（不刷新页面）
      const newUrl = new URL(window.location.href);
      newUrl.searchParams.set('source', newSource);
      newUrl.searchParams.set('id', newId);
      newUrl.searchParams.set('year', newDetail.year);
      window.history.replaceState({}, '', newUrl.toString());

      setVideoTitle(newDetail.title || newTitle);
      setVideoYear(newDetail.year);
      setVideoCover(newDetail.poster);
      setCurrentSource(newSource);
      setCurrentId(newId);
      setDetail(newDetail);
      setCurrentEpisodeIndex(targetIndex);
    } catch (err) {
      // 隐藏换源加载状态
      setIsVideoLoading(false);
      setError(err instanceof Error ? err.message : '换源失败');
    }
  };

  // 紀錄各源的健康度到 localStorage（成功 +1 / 失敗 +1，下次優先排成功率高的）
  // key: moontv_source_health
  const SOURCE_HEALTH_KEY = 'moontv_source_health_v1';
  const recordSourceHealth = (source: string, success: boolean) => {
    try {
      const raw = localStorage.getItem(SOURCE_HEALTH_KEY);
      const data: Record<string, { ok: number; fail: number }> = raw
        ? JSON.parse(raw)
        : {};
      const stat = data[source] || { ok: 0, fail: 0 };
      if (success) stat.ok += 1;
      else stat.fail += 1;
      data[source] = stat;
      localStorage.setItem(SOURCE_HEALTH_KEY, JSON.stringify(data));
    } catch (e) {
      console.warn('source health record failed', e);
    }
  };

  // 取得源的健康分數（success rate，新源預設 0.5）
  const getSourceScore = (source: string): number => {
    try {
      const raw = localStorage.getItem(SOURCE_HEALTH_KEY);
      if (!raw) return 0.5;
      const data: Record<string, { ok: number; fail: number }> =
        JSON.parse(raw);
      const stat = data[source];
      if (!stat || stat.ok + stat.fail < 2) return 0.5;
      return stat.ok / (stat.ok + stat.fail);
    } catch {
      return 0.5;
    }
  };

  // 自動切換到下一個可用源（跳過已失敗的，優先選歷史健康度高的）
  // 回傳：成功找到並切換 = true；無可用源 = false
  const tryNextAvailableSource = (reason: string): boolean => {
    const failed = failedSourcesRef.current;
    // 把當前正在播的標為失敗
    if (currentSourceRef.current && currentIdRef.current) {
      failed.add(`${currentSourceRef.current}|${currentIdRef.current}`);
      recordSourceHealth(currentSourceRef.current, false);
    }
    // 在可用源裡找未失敗的，依健康度排序
    const candidates = availableSources
      .filter((s) => !failed.has(`${s.source}|${s.id}`))
      .sort((a, b) => getSourceScore(b.source) - getSourceScore(a.source));
    const next = candidates[0];
    if (!next) {
      console.warn(`[autoFallback] 所有源都試過了 (${reason})`);
      setFallbackProgress(null);
      return false;
    }
    // 顯示換源進度給 user
    setFallbackProgress({
      tried: failed.size,
      total: availableSources.length,
      sourceName: next.source_name || next.source,
    });
    console.log(
      `[autoFallback] 自動跳下一源 (${reason}, 第 ${failed.size + 1}/${
        availableSources.length
      } 試): ${next.source_name || next.source}`
    );
    handleSourceChange(next.source, next.id, next.title);
    return true;
  };

  useEffect(() => {
    document.addEventListener('keydown', handleKeyboardShortcuts);
    return () => {
      document.removeEventListener('keydown', handleKeyboardShortcuts);
    };
  }, []);

  // ---------------------------------------------------------------------------
  // 集数切换
  // ---------------------------------------------------------------------------
  // 处理集数切换
  const handleEpisodeChange = (episodeNumber: number) => {
    if (episodeNumber >= 0 && episodeNumber < totalEpisodes) {
      // 在更换集数前保存当前播放进度
      if (artPlayerRef.current && artPlayerRef.current.paused) {
        saveCurrentPlayProgress();
      }
      setCurrentEpisodeIndex(episodeNumber);
    }
  };

  const handlePreviousEpisode = () => {
    const d = detailRef.current;
    const idx = currentEpisodeIndexRef.current;
    if (d && d.episodes && idx > 0) {
      if (artPlayerRef.current && !artPlayerRef.current.paused) {
        saveCurrentPlayProgress();
      }
      setCurrentEpisodeIndex(idx - 1);
    }
  };

  const handleNextEpisode = () => {
    const d = detailRef.current;
    const idx = currentEpisodeIndexRef.current;
    if (d && d.episodes && idx < d.episodes.length - 1) {
      if (artPlayerRef.current && !artPlayerRef.current.paused) {
        saveCurrentPlayProgress();
      }
      setCurrentEpisodeIndex(idx + 1);
    }
  };

  // ---------------------------------------------------------------------------
  // 键盘快捷键
  // ---------------------------------------------------------------------------
  // 处理全局快捷键
  const handleKeyboardShortcuts = (e: KeyboardEvent) => {
    // 忽略输入框中的按键事件
    if (
      (e.target as HTMLElement).tagName === 'INPUT' ||
      (e.target as HTMLElement).tagName === 'TEXTAREA'
    )
      return;

    // Alt + 左箭头 = 上一集
    if (e.altKey && e.key === 'ArrowLeft') {
      if (detailRef.current && currentEpisodeIndexRef.current > 0) {
        handlePreviousEpisode();
        e.preventDefault();
      }
    }

    // Alt + 右箭头 = 下一集
    if (e.altKey && e.key === 'ArrowRight') {
      const d = detailRef.current;
      const idx = currentEpisodeIndexRef.current;
      if (d && idx < d.episodes.length - 1) {
        handleNextEpisode();
        e.preventDefault();
      }
    }

    // 左箭头 = 快退
    if (!e.altKey && e.key === 'ArrowLeft') {
      if (artPlayerRef.current && artPlayerRef.current.currentTime > 5) {
        artPlayerRef.current.currentTime -= 10;
        e.preventDefault();
      }
    }

    // 右箭头 = 快进
    if (!e.altKey && e.key === 'ArrowRight') {
      if (
        artPlayerRef.current &&
        artPlayerRef.current.currentTime < artPlayerRef.current.duration - 5
      ) {
        artPlayerRef.current.currentTime += 10;
        e.preventDefault();
      }
    }

    // 上箭头 = 音量+
    if (e.key === 'ArrowUp') {
      if (artPlayerRef.current && artPlayerRef.current.volume < 1) {
        artPlayerRef.current.volume =
          Math.round((artPlayerRef.current.volume + 0.1) * 10) / 10;
        artPlayerRef.current.notice.show = `音量: ${Math.round(
          artPlayerRef.current.volume * 100
        )}`;
        e.preventDefault();
      }
    }

    // 下箭头 = 音量-
    if (e.key === 'ArrowDown') {
      if (artPlayerRef.current && artPlayerRef.current.volume > 0) {
        artPlayerRef.current.volume =
          Math.round((artPlayerRef.current.volume - 0.1) * 10) / 10;
        artPlayerRef.current.notice.show = `音量: ${Math.round(
          artPlayerRef.current.volume * 100
        )}`;
        e.preventDefault();
      }
    }

    // 空格 = 播放/暂停
    if (e.key === ' ') {
      if (artPlayerRef.current) {
        artPlayerRef.current.toggle();
        e.preventDefault();
      }
    }

    // f 键 = 切换全屏
    if (e.key === 'f' || e.key === 'F') {
      if (artPlayerRef.current) {
        artPlayerRef.current.fullscreen = !artPlayerRef.current.fullscreen;
        e.preventDefault();
      }
    }
  };

  // ---------------------------------------------------------------------------
  // 播放记录相关
  // ---------------------------------------------------------------------------
  // 保存播放进度
  const saveCurrentPlayProgress = async () => {
    if (
      !artPlayerRef.current ||
      !currentSourceRef.current ||
      !currentIdRef.current ||
      !videoTitleRef.current ||
      !detailRef.current?.source_name
    ) {
      return;
    }

    const player = artPlayerRef.current;
    const currentTime = player.currentTime || 0;
    const duration = player.duration || 0;

    // 如果播放时间太短（少于5秒）或者视频时长无效，不保存
    if (currentTime < 1 || !duration) {
      return;
    }

    try {
      await savePlayRecord(currentSourceRef.current, currentIdRef.current, {
        title: videoTitleRef.current,
        source_name: detailRef.current?.source_name || '',
        year: detailRef.current?.year,
        cover: detailRef.current?.poster || '',
        index: currentEpisodeIndexRef.current + 1, // 转换为1基索引
        total_episodes: detailRef.current?.episodes.length || 1,
        play_time: Math.floor(currentTime),
        total_time: Math.floor(duration),
        save_time: Date.now(),
        search_title: searchTitle,
      });

      lastSaveTimeRef.current = Date.now();
      console.log('播放进度已保存:', {
        title: videoTitleRef.current,
        episode: currentEpisodeIndexRef.current + 1,
        year: detailRef.current?.year,
        progress: `${Math.floor(currentTime)}/${Math.floor(duration)}`,
      });
    } catch (err) {
      console.error('保存播放进度失败:', err);
    }
  };

  useEffect(() => {
    // 页面即将卸载时保存播放进度
    const handleBeforeUnload = () => {
      saveCurrentPlayProgress();
    };

    // 页面可见性变化时保存播放进度
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        saveCurrentPlayProgress();
      }
    };

    // 添加事件监听器
    window.addEventListener('beforeunload', handleBeforeUnload);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      // 清理事件监听器
      window.removeEventListener('beforeunload', handleBeforeUnload);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [currentEpisodeIndex, detail, artPlayerRef.current]);

  // 清理定时器
  useEffect(() => {
    return () => {
      if (saveIntervalRef.current) {
        clearInterval(saveIntervalRef.current);
      }
    };
  }, []);

  // ---------------------------------------------------------------------------
  // 收藏相关
  // ---------------------------------------------------------------------------
  // 每当 source 或 id 变化时检查收藏状态
  useEffect(() => {
    if (!currentSource || !currentId) return;
    (async () => {
      try {
        const fav = await isFavorited(currentSource, currentId);
        setFavorited(fav);
      } catch (err) {
        console.error('检查收藏状态失败:', err);
      }
    })();
  }, [currentSource, currentId]);

  // 监听收藏数据更新事件
  useEffect(() => {
    if (!currentSource || !currentId) return;

    const unsubscribe = subscribeToDataUpdates(
      'favoritesUpdated',
      (favorites: Record<string, any>) => {
        const key = generateStorageKey(currentSource, currentId);
        const isFav = !!favorites[key];
        setFavorited(isFav);
      }
    );

    return unsubscribe;
  }, [currentSource, currentId]);

  // 彩虹頻道的「精選影片」：存在這台裝置的 localStorage
  const [picked, setPicked] = useState(false);
  useEffect(() => {
    if (!currentSource || !currentId) return;
    const key = pickKey({ source: currentSource, id: currentId });
    setPicked(loadPicks().some((p) => pickKey(p) === key));
  }, [currentSource, currentId]);

  const togglePick = () => {
    if (!currentSourceRef.current || !currentIdRef.current) return;
    const target = {
      source: currentSourceRef.current,
      id: currentIdRef.current,
    };
    if (picked) {
      savePicks(removePick(loadPicks(), target));
      setPicked(false);
      return;
    }
    savePicks(
      addPick(loadPicks(), {
        ...target,
        title: videoTitleRef.current || '',
        poster: detailRef.current?.poster || '',
        sourceName: detailRef.current?.source_name || '',
        at: Date.now(),
      })
    );
    setPicked(true);
  };

  // 切换收藏
  const handleToggleFavorite = async () => {
    if (
      !videoTitleRef.current ||
      !detailRef.current ||
      !currentSourceRef.current ||
      !currentIdRef.current
    )
      return;

    try {
      if (favorited) {
        // 如果已收藏，删除收藏
        await deleteFavorite(currentSourceRef.current, currentIdRef.current);
        setFavorited(false);
      } else {
        // 如果未收藏，添加收藏
        await saveFavorite(currentSourceRef.current, currentIdRef.current, {
          title: videoTitleRef.current,
          source_name: detailRef.current?.source_name || '',
          year: detailRef.current?.year,
          cover: detailRef.current?.poster || '',
          total_episodes: detailRef.current?.episodes.length || 1,
          save_time: Date.now(),
          search_title: searchTitle,
        });
        setFavorited(true);
      }
    } catch (err) {
      console.error('切换收藏失败:', err);
    }
  };

  useEffect(() => {
    if (
      !Artplayer ||
      !Hls ||
      !videoUrl ||
      loading ||
      currentEpisodeIndex === null ||
      !artRef.current
    ) {
      return;
    }

    // 确保选集索引有效
    if (
      !detail ||
      !detail.episodes ||
      currentEpisodeIndex >= detail.episodes.length ||
      currentEpisodeIndex < 0
    ) {
      setError(`选集索引无效，当前共 ${totalEpisodes} 集`);
      return;
    }

    if (!videoUrl) {
      setError('视频地址无效');
      return;
    }
    console.log(videoUrl);

    // 检测是否为WebKit浏览器
    const isWebkit =
      typeof window !== 'undefined' &&
      typeof (window as any).webkitConvertPointFromNodeToPage === 'function';

    // 非WebKit浏览器且播放器已存在，使用switch方法切换
    if (!isWebkit && artPlayerRef.current) {
      artPlayerRef.current.switch = videoUrl;
      artPlayerRef.current.title = `${videoTitle} - 第${
        currentEpisodeIndex + 1
      }集`;
      artPlayerRef.current.poster = videoCover;
      if (artPlayerRef.current?.video) {
        ensureVideoSource(
          artPlayerRef.current.video as HTMLVideoElement,
          videoUrl
        );
      }
      return;
    }

    // WebKit浏览器或首次创建：销毁之前的播放器实例并创建新的
    if (artPlayerRef.current) {
      if (artPlayerRef.current.video && artPlayerRef.current.video.hls) {
        artPlayerRef.current.video.hls.destroy();
      }
      // 销毁播放器实例
      artPlayerRef.current.destroy();
      artPlayerRef.current = null;
    }

    // 每次重新创建播放器都清空致命错误浮层
    setFatalError(null);

    try {
      // 创建新的播放器实例
      Artplayer.PLAYBACK_RATE = [0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3];
      Artplayer.USE_RAF = true;

      artPlayerRef.current = new Artplayer({
        container: artRef.current,
        url: videoUrl,
        poster: videoCover,
        volume: 0.7,
        isLive: false,
        muted: false,
        autoplay: true,
        pip: true,
        autoSize: false,
        autoMini: false,
        screenshot: true,
        setting: true,
        loop: false,
        flip: false,
        playbackRate: true,
        aspectRatio: false,
        fullscreen: true,
        fullscreenWeb: true,
        subtitleOffset: false,
        miniProgressBar: false,
        mutex: true,
        playsInline: true,
        autoPlayback: false,
        airplay: true,
        theme: '#22c55e',
        lang: 'zh-cn',
        hotkey: false,
        fastForward: true,
        autoOrientation: !window.matchMedia('(pointer: coarse)').matches,
        cssVar: window.matchMedia('(max-width: 767px)').matches
          ? { '--art-progress-height': '16px' }
          : {},
        lock: true,
        moreVideoAttr: {
          crossOrigin: 'anonymous',
        },
        // HLS 支持配置
        customType: {
          m3u8: function (video: HTMLVideoElement, url: string) {
            if (video.hls) {
              video.hls.destroy();
              video.hls = undefined;
            }

            // iPhone Safari 沒有 video 用的 MediaSource，hls.js 物件建得起來、
            // loadSource 也不報錯，但永遠餵不到資料 → 畫面卡在「視頻加載中」。
            // 這種瀏覽器要改走 Safari 內建的原生 HLS。
            // （Android Chrome 有 MSE，走下面 hls.js 那條，行為不變。）
            const canNativeHls =
              video.canPlayType('application/vnd.apple.mpegurl') !== '';
            // 新版 iPhone（iOS 17.1+）有 ManagedMediaSource，Hls.isSupported() 会是
            // true，但那条路在 iPhone 上不稳；只要没有一般的 MediaSource 就走原生。
            const onlyManagedMse =
              typeof window !== 'undefined' && !('MediaSource' in window);
            // 原生播放出错时的下一招（只认这一次的尝试，换集换源后不再触发）
            let nativeTry = 0;
            const startNative = (src = url, onFail?: () => void) => {
              diagMark(src === url ? 'path:native' : 'path:native-fixed');
              const myTry = ++nativeTry;
              if (onFail) {
                video.addEventListener(
                  'error',
                  () => {
                    if (video.dataset.hlsUrl !== url || myTry !== nativeTry)
                      return;
                    diagMark(`native-fail code=${video.error?.code}`);
                    onFail();
                  },
                  { once: true }
                );
              }
              // crossOrigin='anonymous' 會讓原生播放以 CORS 模式請求分片，
              // 多數片源 CDN 不回 ACAO 標頭，留著就直接播不出來。
              video.removeAttribute('crossorigin');
              video.crossOrigin = null;
              video.src = src;
              video.load();

              // 原生路徑同樣要 watchdog：卡住就跳下一源（跟 hls.js 那條同規格）
              if (stallTimerRef.current) clearTimeout(stallTimerRef.current);
              stallTimerRef.current = setTimeout(() => {
                // iOS 一律擋未靜音 autoplay：資料到了但 user 還沒按播放時
                // paused=true、currentTime=0，這不是源掛掉，不能跳源
                // （否則 5 秒一輪把全部源燒光，最後噴「所有來源都連線超時」）
                if (
                  video.readyState < 2 ||
                  (video.currentTime === 0 && !video.paused)
                ) {
                  console.warn('[stallWatchdog] 原生 HLS 5 秒沒進度，視為卡死');
                  if (!tryNextAvailableSource('STALL_TIMEOUT')) {
                    setFatalError('所有來源都連線超時，請稍後再試');
                  }
                }
              }, 5000);
              const cancelNativeWatchdog = () => {
                if (stallTimerRef.current) {
                  clearTimeout(stallTimerRef.current);
                  stallTimerRef.current = null;
                }
              };
              video.addEventListener('playing', cancelNativeWatchdog, {
                once: true,
              });
              video.addEventListener('timeupdate', cancelNativeWatchdog, {
                once: true,
              });
              // iOS 原生 HLS 在 user 按播放前 readyState 可能停在 1（只有
              // metadata）——manifest 抓得到就代表源活著，直接取消 watchdog
              video.addEventListener('loadedmetadata', cancelNativeWatchdog, {
                once: true,
              });
            };

            const startHlsJs = (src = url) => {
              diagMark(src === url ? 'path:hlsjs' : 'path:hlsjs-fixed');
              const hls = new Hls({
                debug: false, // 关闭日志
                enableWorker: true, // WebWorker 解码，降低主线程压力
                lowLatencyMode: false, // 對跨境慢連線改用一般模式（LL-HLS 對慢源反而會更頓）

                /* 缓冲/内存相关 */
                maxBufferLength: 30, // 前向缓冲最大 30s，过大容易导致高延迟
                backBufferLength: 30, // 仅保留 30s 已播放内容，避免内存占用
                maxBufferSize: 60 * 1000 * 1000, // 约 60MB，超出后触发清理

                /* 自定义loader */
                loader: blockAdEnabledRef.current
                  ? CustomHlsJsLoader
                  : Hls.DefaultConfig.loader,
              });

              hls.loadSource(src);
              hls.attachMedia(video);
              video.hls = hls;
              // 诊断：hls.js 前几个阶段有没有走到
              let fragLogs = 0;
              hls.on(Hls.Events.MEDIA_ATTACHED, () => diagMark('hls:attached'));
              hls.on(Hls.Events.MANIFEST_PARSED, () =>
                diagMark('hls:manifest')
              );
              hls.on(Hls.Events.FRAG_LOADED, () => {
                if (fragLogs++ < 3) diagMark('hls:frag-loaded');
              });
              hls.on(Hls.Events.FRAG_BUFFERED, () => {
                if (fragLogs++ < 6) diagMark('hls:frag-buffered');
              });

              ensureVideoSource(video, url);

              // 載入逾時偵測：5 秒內 video 沒有 timeupdate / playing 事件 → 視為卡死、自動跳下一源
              // 這個案例（黑屏轉圈不動）HLS 不會丟 fatal error，所以要靠 watchdog
              if (stallTimerRef.current) clearTimeout(stallTimerRef.current);
              stallTimerRef.current = setTimeout(() => {
                const v = video as HTMLVideoElement;
                // paused 守衛同原生路徑：行動裝置擋 autoplay 時 currentTime=0
                // 是「還沒按播放」不是卡死（Android Chrome 走這條）
                if (v.readyState < 2 || (v.currentTime === 0 && !v.paused)) {
                  console.warn('[stallWatchdog] 5 秒沒進度，視為卡死');
                  try {
                    hls.destroy();
                  } catch {
                    // ignore
                  }
                  if (!tryNextAvailableSource('STALL_TIMEOUT')) {
                    setFatalError('所有來源都連線超時，請稍後再試');
                  }
                }
              }, 5000);

              const cancelStallWatchdog = () => {
                if (stallTimerRef.current) {
                  clearTimeout(stallTimerRef.current);
                  stallTimerRef.current = null;
                }
              };
              video.addEventListener('playing', cancelStallWatchdog, {
                once: true,
              });
              video.addEventListener('timeupdate', cancelStallWatchdog, {
                once: true,
              });
              // 播放開始 = 此源可用，記錄健康度 + 清掉換源進度
              video.addEventListener(
                'playing',
                () => {
                  if (currentSourceRef.current) {
                    recordSourceHealth(currentSourceRef.current, true);
                  }
                  setFallbackProgress(null);
                },
                { once: true }
              );

              // 解析到 manifest 后注入画质切换菜单 + 偵測編碼是否瀏覽器支援
              hls.on(Hls.Events.MANIFEST_PARSED, function () {
                try {
                  const levels = hls.levels || [];

                  // 預檢編碼：HEVC / H.265 不是所有瀏覽器都支援，瀏覽器不支援就直接跳下一源
                  const firstLevel = levels[0];
                  const codecs =
                    (firstLevel?.attrs as any)?.CODECS ||
                    (firstLevel as any)?.codecs ||
                    '';
                  const isHevc = /hev1|hvc1/i.test(codecs);
                  if (isHevc && typeof MediaSource !== 'undefined') {
                    const mime = `video/mp4; codecs="${codecs}"`;
                    if (!MediaSource.isTypeSupported(mime)) {
                      console.warn(
                        `[codec] 此瀏覽器不支援 HEVC (${codecs})，自動跳下一源`
                      );
                      hls.destroy();
                      if (!tryNextAvailableSource('HEVC_UNSUPPORTED')) {
                        setFatalError(
                          '影片是 H.265 編碼但瀏覽器不支援。請改用 Safari 或 Edge，或等下次更新'
                        );
                      }
                      return;
                    }
                  }

                  if (!artPlayerRef.current || levels.length <= 1) return;
                  const selector = [
                    { html: '自动', default: true, value: -1 },
                    ...levels.map((lvl: any, idx: number) => ({
                      html: lvl.height ? `${lvl.height}p` : `码率 ${idx + 1}`,
                      value: idx,
                    })),
                  ];
                  artPlayerRef.current.setting.add({
                    html: '画质',
                    tooltip: '自动',
                    selector,
                    onSelect: function (item: any) {
                      hls.currentLevel = item.value;
                      return item.html;
                    },
                  });
                } catch (e) {
                  console.warn('添加画质菜单失败:', e);
                }
              });

              // 自动恢复失败次数，避免死循环
              let networkRetries = 0;
              let mediaRetries = 0;
              hls.on(Hls.Events.ERROR, function (event: any, data: any) {
                diagMark(
                  `hls:${data?.type}/${data?.details}${
                    data?.fatal ? ' FATAL' : ''
                  }`
                );
                console.error('HLS Error:', event, data);
                if (!data.fatal) return;
                switch (data.type) {
                  case Hls.ErrorTypes.NETWORK_ERROR:
                    if (networkRetries++ < 3) {
                      console.log(`网络错误，自动恢复 (${networkRetries}/3)`);
                      hls.startLoad();
                    } else {
                      hls.destroy();
                      if (!tryNextAvailableSource('NETWORK_ERROR')) {
                        setFatalError('所有來源都連線失敗，請稍後再試');
                      }
                    }
                    break;
                  case Hls.ErrorTypes.MEDIA_ERROR:
                    if (mediaRetries++ < 2) {
                      console.log(`媒体错误，自动恢复 (${mediaRetries}/2)`);
                      hls.recoverMediaError();
                    } else {
                      hls.destroy();
                      if (!tryNextAvailableSource('MEDIA_ERROR')) {
                        setFatalError(
                          '所有來源解碼都失敗，可能是影片編碼瀏覽器不支援（如 H.265）'
                        );
                      }
                    }
                    break;
                  default:
                    hls.destroy();
                    if (!tryNextAvailableSource('OTHER_ERROR')) {
                      setFatalError('所有來源播放都失敗，請稍後再試');
                    }
                    break;
                }
              });
            };

            // 记下这次要播的网址：iPhone 要先查清单（非同步），查完若已换集就不播
            video.dataset.hlsUrl = url;
            diagStart(video, url);
            diagMark(
              `start mse=${'MediaSource' in window} hlsOK=${
                !!Hls && Hls.isSupported()
              } native=${canNativeHls}`
            );
            if (!Hls || !Hls.isSupported()) {
              if (!canNativeHls) {
                console.error('[hls] 無 MSE 也無原生 HLS，此瀏覽器播不了');
                setFatalError(
                  '此瀏覽器不支援 HLS 播放，請改用 Safari 或 Chrome'
                );
                return;
              }
              console.warn('[hls] 無 MSE，改用原生 HLS 播放');
              startNative();
              return;
            }
            if (canNativeHls && onlyManagedMse) {
              // iPhone 平常用内建播放器；片段伪装成图片的片源内建播不了，改用 hls.js
              // 不合规格的清单改播伺服器修过的版本
              // 原生播不了就退到修过的清单，再播不了就改用 hls.js
              const fixedUrl = `/api/hls-fix?url=${encodeURIComponent(url)}`;
              const tryHlsJs = () => {
                nativeTry++;
                video.removeAttribute('src');
                // 用伺服器代抓的清单：iPhone 可能连不到片源的清单网域
                startHlsJs(fixedUrl);
              };
              const tryFixed = () => startNative(fixedUrl, tryHlsJs);
              iosPlayMode(url).then(({ mode, why }) => {
                diagMark(`mode=${mode} ${why}`);
                if (video.dataset.hlsUrl !== url) return;
                if (mode === 'hlsjs') startHlsJs();
                else if (mode === 'fix') tryFixed();
                else startNative(url, tryFixed);
              });
              return;
            }
            startHlsJs();
          },
        },
        icons: {
          loading:
            '<img src="data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI1MCIgaGVpZ2h0PSI1MCIgdmlld0JveD0iMCAwIDUwIDUwIj48cGF0aCBkPSJNMjUuMjUxIDYuNDYxYy0xMC4zMTggMC0xOC42ODMgOC4zNjUtMTguNjgzIDE4LjY4M2g0LjA2OGMwLTguMDcgNi41NDUtMTQuNjE1IDE0LjYxNS0xNC42MTVWNi40NjF6IiBmaWxsPSIjMDA5Njg4Ij48YW5pbWF0ZVRyYW5zZm9ybSBhdHRyaWJ1dGVOYW1lPSJ0cmFuc2Zvcm0iIGF0dHJpYnV0ZVR5cGU9IlhNTCIgZHVyPSIxcyIgZnJvbT0iMCAyNSAyNSIgcmVwZWF0Q291bnQ9ImluZGVmaW5pdGUiIHRvPSIzNjAgMjUgMjUiIHR5cGU9InJvdGF0ZSIvPjwvcGF0aD48L3N2Zz4=">',
        },
        settings: [
          {
            html: '去广告',
            icon: '<text x="50%" y="50%" font-size="20" font-weight="bold" text-anchor="middle" dominant-baseline="middle" fill="#ffffff">AD</text>',
            tooltip: blockAdEnabled ? '已开启' : '已关闭',
            onClick() {
              const newVal = !blockAdEnabled;
              try {
                localStorage.setItem('enable_blockad', String(newVal));
                if (artPlayerRef.current) {
                  resumeTimeRef.current = artPlayerRef.current.currentTime;
                  if (
                    artPlayerRef.current.video &&
                    artPlayerRef.current.video.hls
                  ) {
                    artPlayerRef.current.video.hls.destroy();
                  }
                  artPlayerRef.current.destroy();
                  artPlayerRef.current = null;
                }
                setBlockAdEnabled(newVal);
              } catch (_) {
                // ignore
              }
              return newVal ? '当前开启' : '当前关闭';
            },
          },
          {
            html: '标记片头',
            tooltip: '标记当前时间为片头结束',
            icon: '<text x="50%" y="50%" font-size="14" font-weight="bold" text-anchor="middle" dominant-baseline="middle" fill="#ffffff">头</text>',
            onClick() {
              if (!artPlayerRef.current) return '';
              const t = Math.floor(artPlayerRef.current.currentTime || 0);
              const marks = { ...skipMarksRef.current, intro: t };
              skipMarksRef.current = marks;
              skippedIntroRef.current = false;
              setSkipMarks(marks);
              artPlayerRef.current.notice.show = `片头已标记: ${formatTime(t)}`;
              return `片头 ${formatTime(t)}`;
            },
          },
          {
            html: '标记片尾',
            tooltip: '标记当前时间为片尾开始',
            icon: '<text x="50%" y="50%" font-size="14" font-weight="bold" text-anchor="middle" dominant-baseline="middle" fill="#ffffff">尾</text>',
            onClick() {
              if (!artPlayerRef.current) return '';
              const t = Math.floor(artPlayerRef.current.currentTime || 0);
              const marks = { ...skipMarksRef.current, outro: t };
              skipMarksRef.current = marks;
              setSkipMarks(marks);
              artPlayerRef.current.notice.show = `片尾已标记: ${formatTime(t)}`;
              return `片尾 ${formatTime(t)}`;
            },
          },
          {
            html: '清除跳过',
            tooltip: '清除片头/片尾标记',
            icon: '<text x="50%" y="50%" font-size="14" font-weight="bold" text-anchor="middle" dominant-baseline="middle" fill="#ffffff">×</text>',
            onClick() {
              skipMarksRef.current = {};
              skippedIntroRef.current = false;
              setSkipMarks({});
              if (artPlayerRef.current) {
                artPlayerRef.current.notice.show = '已清除片头/片尾标记';
              }
              return '已清除';
            },
          },
        ],
        // 控制栏配置
        controls: [
          {
            position: 'left',
            index: 11,
            html: '<span class="art-icon" style="padding: 0 6px; font-size: 13px; font-weight: 600;">⏪ 10s</span>',
            tooltip: '快退 10 秒',
            click: function () {
              if (artPlayerRef.current) {
                artPlayerRef.current.currentTime = Math.max(
                  0,
                  artPlayerRef.current.currentTime - 10
                );
                artPlayerRef.current.notice.show = '快退 10 秒';
              }
            },
          },
          {
            position: 'left',
            index: 12,
            html: '<span class="art-icon" style="padding: 0 6px; font-size: 13px; font-weight: 600;">10s ⏩</span>',
            tooltip: '快進 10 秒',
            click: function () {
              if (artPlayerRef.current) {
                const dur = artPlayerRef.current.duration || 0;
                artPlayerRef.current.currentTime = Math.min(
                  dur - 1,
                  artPlayerRef.current.currentTime + 10
                );
                artPlayerRef.current.notice.show = '快進 10 秒';
              }
            },
          },
          {
            position: 'left',
            index: 13,
            html: '<i class="art-icon flex"><svg width="22" height="22" viewBox="0 0 22 22" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z" fill="currentColor"/></svg></i>',
            tooltip: '播放下一集',
            click: function () {
              handleNextEpisode();
            },
          },
          {
            name: 'speedToggle',
            position: 'right',
            index: 10,
            html: '<span class="art-icon speed-toggle-text" style="padding: 0 8px; font-size: 13px; font-weight: 600;">1x</span>',
            tooltip: '播放速度（點擊切換 1x → 1.25x → 1.5x → 2x → 2.5x → 3x）',
            click: function () {
              const rates = [1, 1.25, 1.5, 2, 2.5, 3];
              const current = artPlayerRef.current?.playbackRate || 1;
              // 用 Math.abs 比對浮點數，避免 1.5 != 1.5 之類的坑
              const idx = rates.findIndex((r) => Math.abs(r - current) < 0.01);
              const next = rates[(idx + 1) % rates.length];
              if (artPlayerRef.current) {
                artPlayerRef.current.playbackRate = next;
                artPlayerRef.current.notice.show = `播放速度 ${next}x`;
              }
              // 顯示更新交給下方 video:ratechange listener，這裡不直接操作 DOM
            },
          },
          {
            name: 'skip20s',
            position: 'right',
            index: 11,
            html: '<span class="art-icon" style="padding: 0 8px; font-size: 13px; font-weight: 600;">跳過 20s</span>',
            tooltip: '跳過 20 秒（片頭/廣告）',
            click: function () {
              if (artPlayerRef.current) {
                const dur = artPlayerRef.current.duration || 0;
                artPlayerRef.current.currentTime = Math.min(
                  dur - 1,
                  artPlayerRef.current.currentTime + 20
                );
                artPlayerRef.current.notice.show = '跳過 20 秒';
              }
            },
          },
        ],
      });

      // 监听播放器事件
      artPlayerRef.current.on('ready', () => {
        setError(null);
      });

      // 監聽倍速變化，同步右下角倍速按鈕顯示（不管是按鈕按的還是設定選單改的）
      artPlayerRef.current.on('video:ratechange', () => {
        const rate = artPlayerRef.current?.playbackRate || 1;
        const text = rate === 1 ? '1x' : `${rate}x`;
        const root = artPlayerRef.current?.template?.$player || document;
        const el = root.querySelector('.speed-toggle-text');
        if (el) el.textContent = text;
      });

      artPlayerRef.current.on('video:volumechange', () => {
        lastVolumeRef.current = artPlayerRef.current.volume;
      });

      // 监听视频可播放事件，这时恢复播放进度更可靠
      artPlayerRef.current.on('video:canplay', () => {
        // 若存在需要恢复的播放进度，则跳转
        if (resumeTimeRef.current && resumeTimeRef.current > 0) {
          try {
            const duration = artPlayerRef.current.duration || 0;
            let target = resumeTimeRef.current;
            if (duration && target >= duration - 2) {
              target = Math.max(0, duration - 5);
            }
            artPlayerRef.current.currentTime = target;
            console.log('成功恢复播放进度到:', resumeTimeRef.current);
          } catch (err) {
            console.warn('恢复播放进度失败:', err);
          }
        }
        resumeTimeRef.current = null;

        setTimeout(() => {
          if (
            Math.abs(artPlayerRef.current.volume - lastVolumeRef.current) > 0.01
          ) {
            artPlayerRef.current.volume = lastVolumeRef.current;
          }
          artPlayerRef.current.notice.show = '';
        }, 0);

        // 隐藏换源加载状态
        setIsVideoLoading(false);
      });

      artPlayerRef.current.on('error', (err: any) => {
        console.error('播放器错误:', err);
        if (artPlayerRef.current.currentTime > 0) {
          return;
        }
      });

      // 监听视频播放结束事件，自动播放下一集；本片播完則跳下一支相關影片
      artPlayerRef.current.on('video:ended', () => {
        const d = detailRef.current;
        const idx = currentEpisodeIndexRef.current;
        if (d && d.episodes && idx < d.episodes.length - 1) {
          setTimeout(() => {
            setCurrentEpisodeIndex(idx + 1);
          }, 1000);
          return;
        }
        // 本片完，跳下一支相關影片
        const list = providerVideosRef.current;
        const curId = currentIdRef.current;
        const i = list.findIndex((r) => r.id === curId);
        if (i >= 0 && i < list.length - 1) {
          const next = list[i + 1];
          setTimeout(() => {
            router.push(
              `/play?source=${encodeURIComponent(
                next.source
              )}&id=${encodeURIComponent(next.id)}&title=${encodeURIComponent(
                next.title
              )}&year=${encodeURIComponent(next.year || '')}`
            );
          }, 2000);
        }
      });

      artPlayerRef.current.on('video:timeupdate', () => {
        const now = Date.now();
        if (
          now - lastSaveTimeRef.current >
          (process.env.NEXT_PUBLIC_STORAGE_TYPE === 'd1' ? 10000 : 5000)
        ) {
          saveCurrentPlayProgress();
          lastSaveTimeRef.current = now;
        }

        // 片头/片尾自动跳过
        const marks = skipMarksRef.current;
        const cur = artPlayerRef.current?.currentTime || 0;
        if (
          !skippedIntroRef.current &&
          marks.intro &&
          cur > 0 &&
          cur < marks.intro
        ) {
          skippedIntroRef.current = true;
          try {
            artPlayerRef.current.currentTime = marks.intro;
            artPlayerRef.current.notice.show = `已跳过片头至 ${formatTime(
              marks.intro
            )}`;
          } catch {
            /* ignore */
          }
        }
        if (marks.outro && cur >= marks.outro) {
          const d = detailRef.current;
          const idx = currentEpisodeIndexRef.current;
          if (d && d.episodes && idx < d.episodes.length - 1) {
            // 立即切下一集，避免重复触发
            skipMarksRef.current = {
              ...skipMarksRef.current,
              outro: undefined,
            };
            setCurrentEpisodeIndex(idx + 1);
          }
        }
      });

      artPlayerRef.current.on('pause', () => {
        saveCurrentPlayProgress();
      });

      if (artPlayerRef.current?.video) {
        ensureVideoSource(
          artPlayerRef.current.video as HTMLVideoElement,
          videoUrl
        );
      }
    } catch (err) {
      console.error('创建播放器失败:', err);
      setError('播放器初始化失败');
    }
  }, [Artplayer, Hls, videoUrl, loading, blockAdEnabled, retryNonce]);

  // 当组件卸载时清理定时器
  useEffect(() => {
    return () => {
      if (saveIntervalRef.current) {
        clearInterval(saveIntervalRef.current);
      }
    };
  }, []);

  if (loading) {
    return (
      <PageLayout activePath='/play'>
        <div className='flex items-center justify-center min-h-screen bg-transparent'>
          <div className='text-center max-w-md mx-auto px-6'>
            {/* 动画影院图标 */}
            <div className='relative mb-8'>
              <div className='relative mx-auto w-24 h-24 bg-gradient-to-r from-green-500 to-emerald-600 rounded-2xl shadow-2xl flex items-center justify-center transform hover:scale-105 transition-transform duration-300'>
                <div className='text-white text-4xl'>
                  {loadingStage === 'searching' && '🔍'}
                  {loadingStage === 'preferring' && '⚡'}
                  {loadingStage === 'fetching' && '🎬'}
                  {loadingStage === 'ready' && '✨'}
                </div>
                {/* 旋转光环 */}
                <div className='absolute -inset-2 bg-gradient-to-r from-green-500 to-emerald-600 rounded-2xl opacity-20 animate-spin'></div>
              </div>

              {/* 浮动粒子效果 */}
              <div className='absolute top-0 left-0 w-full h-full pointer-events-none'>
                <div className='absolute top-2 left-2 w-2 h-2 bg-green-400 rounded-full animate-bounce'></div>
                <div
                  className='absolute top-4 right-4 w-1.5 h-1.5 bg-emerald-400 rounded-full animate-bounce'
                  style={{ animationDelay: '0.5s' }}
                ></div>
                <div
                  className='absolute bottom-3 left-6 w-1 h-1 bg-lime-400 rounded-full animate-bounce'
                  style={{ animationDelay: '1s' }}
                ></div>
              </div>
            </div>

            {/* 进度指示器 */}
            <div className='mb-6 w-80 mx-auto'>
              <div className='flex justify-center space-x-2 mb-4'>
                <div
                  className={`w-3 h-3 rounded-full transition-all duration-500 ${
                    loadingStage === 'searching' || loadingStage === 'fetching'
                      ? 'bg-green-500 scale-125'
                      : loadingStage === 'preferring' ||
                        loadingStage === 'ready'
                      ? 'bg-green-500'
                      : 'bg-gray-300'
                  }`}
                ></div>
                <div
                  className={`w-3 h-3 rounded-full transition-all duration-500 ${
                    loadingStage === 'preferring'
                      ? 'bg-green-500 scale-125'
                      : loadingStage === 'ready'
                      ? 'bg-green-500'
                      : 'bg-gray-300'
                  }`}
                ></div>
                <div
                  className={`w-3 h-3 rounded-full transition-all duration-500 ${
                    loadingStage === 'ready'
                      ? 'bg-green-500 scale-125'
                      : 'bg-gray-300'
                  }`}
                ></div>
              </div>

              {/* 进度条 */}
              <div className='w-full bg-gray-200 dark:bg-gray-700 rounded-full h-2 overflow-hidden'>
                <div
                  className='h-full bg-gradient-to-r from-green-500 to-emerald-600 rounded-full transition-all duration-1000 ease-out'
                  style={{
                    width:
                      loadingStage === 'searching' ||
                      loadingStage === 'fetching'
                        ? '33%'
                        : loadingStage === 'preferring'
                        ? '66%'
                        : '100%',
                  }}
                ></div>
              </div>
            </div>

            {/* 加载消息 */}
            <div className='space-y-2'>
              <p className='text-xl font-semibold text-gray-800 dark:text-gray-200 animate-pulse'>
                {loadingMessage}
              </p>
            </div>
          </div>
        </div>
      </PageLayout>
    );
  }

  if (error) {
    return (
      <PageLayout activePath='/play'>
        <div className='flex items-center justify-center min-h-screen bg-transparent'>
          <div className='text-center max-w-md mx-auto px-6'>
            {/* 错误图标 */}
            <div className='relative mb-8'>
              <div className='relative mx-auto w-24 h-24 bg-gradient-to-r from-red-500 to-orange-500 rounded-2xl shadow-2xl flex items-center justify-center transform hover:scale-105 transition-transform duration-300'>
                <div className='text-white text-4xl'>😵</div>
                {/* 脉冲效果 */}
                <div className='absolute -inset-2 bg-gradient-to-r from-red-500 to-orange-500 rounded-2xl opacity-20 animate-pulse'></div>
              </div>

              {/* 浮动错误粒子 */}
              <div className='absolute top-0 left-0 w-full h-full pointer-events-none'>
                <div className='absolute top-2 left-2 w-2 h-2 bg-red-400 rounded-full animate-bounce'></div>
                <div
                  className='absolute top-4 right-4 w-1.5 h-1.5 bg-orange-400 rounded-full animate-bounce'
                  style={{ animationDelay: '0.5s' }}
                ></div>
                <div
                  className='absolute bottom-3 left-6 w-1 h-1 bg-yellow-400 rounded-full animate-bounce'
                  style={{ animationDelay: '1s' }}
                ></div>
              </div>
            </div>

            {/* 错误信息 */}
            <div className='space-y-4 mb-8'>
              <h2 className='text-2xl font-bold text-gray-800 dark:text-gray-200'>
                哎呀，出现了一些问题
              </h2>
              <div className='bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-4'>
                <p className='text-red-600 dark:text-red-400 font-medium'>
                  {error}
                </p>
              </div>
              <p className='text-sm text-gray-500 dark:text-gray-400'>
                请检查网络连接或尝试刷新页面
              </p>
            </div>

            {/* 操作按钮 */}
            <div className='space-y-3'>
              <button
                onClick={() =>
                  videoTitle
                    ? router.push(`/search?q=${encodeURIComponent(videoTitle)}`)
                    : router.back()
                }
                className='w-full px-6 py-3 bg-gradient-to-r from-green-500 to-emerald-600 text-white rounded-xl font-medium hover:from-green-600 hover:to-emerald-700 transform hover:scale-105 transition-all duration-200 shadow-lg hover:shadow-xl'
              >
                {videoTitle ? '🔍 返回搜索' : '← 返回上页'}
              </button>

              <button
                onClick={() => window.location.reload()}
                className='w-full px-6 py-3 bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 rounded-xl font-medium hover:bg-gray-200 dark:hover:bg-gray-600 transition-colors duration-200'
              >
                🔄 重新尝试
              </button>
            </div>
          </div>
        </div>
      </PageLayout>
    );
  }

  return (
    <PageLayout activePath='/play'>
      <div className='flex flex-col gap-3 py-3 px-3 md:px-5 lg:px-[3rem] 2xl:px-20'>
        {/* 第一行：影片标题 */}
        <div className='py-1'>
          <h1 className='line-clamp-2 text-base font-semibold text-gray-900 dark:text-gray-100 md:line-clamp-none md:text-xl'>
            {videoTitle || '影片标题'}
            {totalEpisodes > 1 && (
              <span className='text-gray-500 dark:text-gray-400'>
                {` > 第 ${currentEpisodeIndex + 1} 集`}
              </span>
            )}
          </h1>
        </div>
        {/* 第二行：播放器和选集 */}
        <div className='space-y-2'>
          {/* 折叠控制 - 仅在 lg 及以上屏幕显示 */}
          <div className='hidden lg:flex justify-end'>
            <button
              onClick={() =>
                setIsEpisodeSelectorCollapsed(!isEpisodeSelectorCollapsed)
              }
              className='group relative flex items-center space-x-1.5 px-3 py-1.5 rounded-full bg-white/80 hover:bg-white dark:bg-gray-800/80 dark:hover:bg-gray-800 backdrop-blur-sm border border-gray-200/50 dark:border-gray-700/50 shadow-sm hover:shadow-md transition-all duration-200'
              title={
                isEpisodeSelectorCollapsed ? '显示选集面板' : '隐藏选集面板'
              }
            >
              <svg
                className={`w-3.5 h-3.5 text-gray-500 dark:text-gray-400 transition-transform duration-200 ${
                  isEpisodeSelectorCollapsed ? 'rotate-180' : 'rotate-0'
                }`}
                fill='none'
                stroke='currentColor'
                viewBox='0 0 24 24'
              >
                <path
                  strokeLinecap='round'
                  strokeLinejoin='round'
                  strokeWidth='2'
                  d='M9 5l7 7-7 7'
                />
              </svg>
              <span className='text-xs font-medium text-gray-600 dark:text-gray-300'>
                {isEpisodeSelectorCollapsed ? '显示' : '隐藏'}
              </span>

              {/* 精致的状态指示点 */}
              <div
                className={`absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full transition-all duration-200 ${
                  isEpisodeSelectorCollapsed
                    ? 'bg-orange-400 animate-pulse'
                    : 'bg-green-400'
                }`}
              ></div>
            </button>
          </div>

          <div
            className={`grid gap-4 lg:h-[500px] xl:h-[650px] 2xl:h-[750px] transition-all duration-300 ease-in-out ${
              isEpisodeSelectorCollapsed
                ? 'grid-cols-1'
                : 'grid-cols-1 md:grid-cols-4'
            }`}
          >
            {/* 播放器 */}
            <div
              className={`h-full transition-all duration-300 ease-in-out rounded-xl border border-white/0 dark:border-white/30 ${
                isEpisodeSelectorCollapsed ? 'col-span-1' : 'md:col-span-3'
              }`}
            >
              <MobilePlayerFrame
                playerRef={artPlayerRef}
                streamKey={videoUrl}
                blocked={!!fatalError}
                loading={isVideoLoading}
              >
                <div
                  ref={artRef}
                  className='bg-black w-full h-full rounded-t-xl md:rounded-xl overflow-hidden shadow-lg'
                ></div>

                {/* 自動換源進度提示（fallbackProgress 有值時顯示） */}
                {fallbackProgress && !fatalError && (
                  <div className='absolute top-3 left-1/2 -translate-x-1/2 z-[550] px-4 py-2 rounded-full bg-black/80 backdrop-blur-sm text-white text-sm flex items-center gap-2 shadow-lg'>
                    <span className='inline-block w-2 h-2 rounded-full bg-green-400 animate-pulse'></span>
                    <span>
                      正在切換來源 {fallbackProgress.tried + 1}/
                      {fallbackProgress.total} ·{' '}
                      <span className='font-medium'>
                        {fallbackProgress.sourceName}
                      </span>
                    </span>
                  </div>
                )}

                {/* 致命错误重试蒙层 */}
                {fatalError && (
                  <div className='absolute inset-0 bg-black/85 backdrop-blur-sm rounded-xl flex items-center justify-center z-[600]'>
                    <div className='text-center max-w-md mx-auto px-6'>
                      <div className='mx-auto mb-5 w-16 h-16 rounded-2xl bg-gradient-to-r from-red-500 to-orange-500 flex items-center justify-center shadow-lg'>
                        <span className='text-3xl'>⚠️</span>
                      </div>
                      <p className='text-white text-base font-medium mb-5'>
                        {fatalError}
                      </p>
                      <div className='flex gap-2 justify-center'>
                        <button
                          onClick={() => {
                            setFatalError(null);
                            // 清掉失敗紀錄，讓換源從下一個可用源重新開始
                            failedSourcesRef.current = new Set();
                            if (!tryNextAvailableSource('USER_RETRY')) {
                              // 沒有其他源，才 fallback 到重試同一源
                              setRetryNonce((n) => n + 1);
                            }
                          }}
                          className='px-5 py-2 rounded-lg bg-green-500 hover:bg-green-600 text-white text-sm font-medium transition-colors'
                        >
                          🔄 換源播放
                        </button>
                        <button
                          onClick={() => router.back()}
                          className='px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium transition-colors'
                        >
                          ← 返回
                        </button>
                        <button
                          onClick={() => setFatalError(null)}
                          className='px-5 py-2 rounded-lg bg-gray-600 hover:bg-gray-700 text-white text-sm font-medium transition-colors'
                        >
                          关闭
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* 换源加载蒙层 */}
                {isVideoLoading && !fatalError && (
                  <div className='absolute inset-0 bg-black/85 backdrop-blur-sm rounded-xl flex items-center justify-center z-[500] transition-all duration-300'>
                    <div className='text-center max-w-md mx-auto px-6'>
                      {/* 动画影院图标 */}
                      <div className='relative mb-8 hidden sm:block'>
                        <div className='relative mx-auto w-24 h-24 bg-gradient-to-r from-green-500 to-emerald-600 rounded-2xl shadow-2xl flex items-center justify-center transform hover:scale-105 transition-transform duration-300'>
                          <div className='text-white text-4xl'>🎬</div>
                          {/* 旋转光环 */}
                          <div className='absolute -inset-2 bg-gradient-to-r from-green-500 to-emerald-600 rounded-2xl opacity-20 animate-spin'></div>
                        </div>

                        {/* 浮动粒子效果 */}
                        <div className='absolute top-0 left-0 w-full h-full pointer-events-none'>
                          <div className='absolute top-2 left-2 w-2 h-2 bg-green-400 rounded-full animate-bounce'></div>
                          <div
                            className='absolute top-4 right-4 w-1.5 h-1.5 bg-emerald-400 rounded-full animate-bounce'
                            style={{ animationDelay: '0.5s' }}
                          ></div>
                          <div
                            className='absolute bottom-3 left-6 w-1 h-1 bg-lime-400 rounded-full animate-bounce'
                            style={{ animationDelay: '1s' }}
                          ></div>
                        </div>
                      </div>

                      {/* 换源消息 */}
                      <div className='space-y-2'>
                        <p className='text-xl font-semibold text-white animate-pulse'>
                          {videoLoadingStage === 'sourceChanging'
                            ? '🔄 切换播放源...'
                            : '🔄 视频加载中...'}
                        </p>
                        <p className='text-sm text-gray-300'>
                          5 秒沒動就會自動換源，等不及的話按下面
                        </p>
                      </div>

                      {/* 手動立即換源 */}
                      <button
                        onClick={() => {
                          if (stallTimerRef.current) {
                            clearTimeout(stallTimerRef.current);
                            stallTimerRef.current = null;
                          }
                          if (!tryNextAvailableSource('USER_MANUAL')) {
                            setFatalError('沒有其他來源可以試了');
                          }
                        }}
                        className='mt-6 px-6 py-3 rounded-xl bg-gradient-to-r from-orange-500 to-red-500 hover:from-orange-600 hover:to-red-600 text-white font-semibold shadow-lg transition-all duration-200 flex items-center gap-2 mx-auto'
                      >
                        <span>⚡</span>
                        <span>立即換源</span>
                      </button>
                    </div>
                  </div>
                )}
              </MobilePlayerFrame>
            </div>

            {/* 选集和换源 - 在移动端始终显示，在 lg 及以上可折叠 */}
            <div
              className={`h-[300px] lg:h-full md:overflow-hidden transition-all duration-300 ease-in-out ${
                isEpisodeSelectorCollapsed
                  ? 'md:col-span-1 lg:hidden lg:opacity-0 lg:scale-95'
                  : 'md:col-span-1 lg:opacity-100 lg:scale-100'
              }`}
            >
              <EpisodeSelector
                totalEpisodes={totalEpisodes}
                value={currentEpisodeIndex + 1}
                onChange={handleEpisodeChange}
                onSourceChange={handleSourceChange}
                currentSource={currentSource}
                currentId={currentId}
                videoTitle={searchTitle || videoTitle}
                availableSources={availableSources}
                sourceSearchLoading={sourceSearchLoading}
                sourceSearchError={sourceSearchError}
                precomputedVideoInfo={precomputedVideoInfo}
              />
            </div>
          </div>
        </div>

        {/* 從排行榜點進來的：同一個榜的其他影片 */}
        {rankQuery && (
          <div className='mt-6 mb-2'>
            <SourceRankStrip
              title='排行榜'
              query={rankQuery}
              enabled
              latestHint='同一個榜的其他影片，點了直接播'
              playHref={rankPlayHref}
              starLater
              carryToPlay
              initialTab={rankTab}
              currentKey={`${currentSource}-${currentId}`}
            />
          </div>
        )}

        {/* 其他搜尋結果 — 同一搜尋詞的其他影片，免回搜尋頁 */}
        {relatedResults.length > 1 && (
          <div className='mt-6 mb-2'>
            <div className='flex items-center justify-between mb-3 gap-3'>
              <h3 className='text-base sm:text-lg font-semibold text-gray-700 dark:text-gray-200'>
                其他搜尋結果
                <span className='ml-2 text-xs font-normal text-gray-500 dark:text-gray-400'>
                  「{searchParams.get('stitle')}」共 {relatedResults.length} 筆
                  {relatedPaged.totalPages > 1 && (
                    <span>
                      {' '}
                      · 第 {relatedPaged.page}/{relatedPaged.totalPages} 頁
                    </span>
                  )}
                </span>
              </h3>
              <button
                onClick={() => {
                  setRelatedResults((prev) => {
                    const arr = [...prev];
                    for (let i = arr.length - 1; i > 0; i--) {
                      const j = Math.floor(Math.random() * (i + 1));
                      [arr[i], arr[j]] = [arr[j], arr[i]];
                    }
                    return arr;
                  });
                  setRelatedPage(1);
                }}
                className='shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs bg-gray-100 hover:bg-gray-200 text-gray-700 dark:bg-gray-700 dark:hover:bg-gray-600 dark:text-gray-200 transition-colors'
                title='隨機重排這份清單'
              >
                <Shuffle className='w-3.5 h-3.5' />
                換一批
              </button>
            </div>
            <div className='grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-3'>
              {relatedPaged.items.map((r) => {
                const isCurrent =
                  r.source === currentSource && r.id === currentId;
                return (
                  <button
                    key={`${r.source}-${r.id}`}
                    onClick={() => {
                      if (isCurrent) return;
                      const q = searchParams.get('stitle') || '';
                      const url = `/play?source=${r.source}&id=${
                        r.id
                      }&title=${encodeURIComponent(r.title)}${
                        r.year ? `&year=${r.year}` : ''
                      }${q ? `&stitle=${encodeURIComponent(q)}` : ''}${
                        isAdultSearch ? '&adult=1' : ''
                      }`;
                      // 用 full page reload 確保播放器重建（router.push 不 unmount，
                      // 舊的 currentSource/Id useState 不會更新、影片不會重載）
                      window.location.href = url;
                    }}
                    className={`rounded-lg overflow-hidden text-left bg-white dark:bg-gray-800 border transition-all ${
                      isCurrent
                        ? 'border-green-500 ring-2 ring-green-400 cursor-default'
                        : 'border-gray-200 dark:border-gray-700 hover:border-green-400 hover:shadow-md'
                    }`}
                  >
                    <div className='relative aspect-[4/3] bg-gray-100 dark:bg-gray-700'>
                      {r.poster ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={r.poster}
                          alt={r.title}
                          loading='lazy'
                          className='w-full h-full object-contain'
                        />
                      ) : null}
                      {isCurrent && (
                        <div className='absolute top-1 left-1 bg-green-500 text-white text-[10px] px-1.5 py-0.5 rounded'>
                          播放中
                        </div>
                      )}
                      {isAdultSearch && (
                        <StarLaterButton
                          source={r.source}
                          id={r.id}
                          title={r.title}
                          poster={r.poster}
                          sourceName={r.source_name}
                          year={r.year}
                          episodes={r.episodes.length || 1}
                          query={searchParams.get('stitle') || r.title}
                          className='right-1 top-1'
                        />
                      )}
                      {r.episodes.length > 1 && (
                        <div className='absolute bottom-1 right-1 bg-black/70 text-white text-[10px] px-1.5 py-0.5 rounded'>
                          {r.episodes.length} 集
                        </div>
                      )}
                    </div>
                    <div className='p-2'>
                      <div className='text-xs font-medium text-gray-900 dark:text-gray-100 line-clamp-2 leading-tight'>
                        {r.title}
                      </div>
                      <div className='mt-1 text-[10px] text-gray-500 dark:text-gray-400 truncate'>
                        {r.source_name} {r.year ? `· ${r.year}` : ''}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
            {/* 分頁 */}
            {relatedPaged.totalPages > 1 && (
              <div className='mt-4 flex items-center justify-center gap-2'>
                <button
                  onClick={() =>
                    setRelatedPage(Math.max(1, relatedPaged.page - 1))
                  }
                  disabled={relatedPaged.page === 1}
                  className='px-3 py-1.5 rounded-md text-sm bg-gray-100 hover:bg-gray-200 text-gray-700 disabled:opacity-30 dark:bg-gray-700 dark:hover:bg-gray-600 dark:text-gray-200 transition-colors'
                >
                  上一頁
                </button>
                <span className='text-sm text-gray-500 dark:text-gray-400 px-2'>
                  {relatedPaged.page} / {relatedPaged.totalPages}
                </span>
                <button
                  onClick={() =>
                    setRelatedPage(
                      Math.min(relatedPaged.totalPages, relatedPaged.page + 1)
                    )
                  }
                  disabled={relatedPaged.page === relatedPaged.totalPages}
                  className='px-3 py-1.5 rounded-md text-sm bg-gray-100 hover:bg-gray-200 text-gray-700 disabled:opacity-30 dark:bg-gray-700 dark:hover:bg-gray-600 dark:text-gray-200 transition-colors'
                >
                  下一頁
                </button>
              </div>
            )}
          </div>
        )}

        {/* 详情展示 */}
        <div className='grid grid-cols-1 md:grid-cols-4 gap-4'>
          {/* 文字区 */}
          <div className='md:col-span-3'>
            <div className='p-6 flex flex-col min-h-0'>
              {/* 标题 */}
              <h1 className='text-3xl font-bold mb-2 tracking-wide flex items-center flex-shrink-0 text-center md:text-left w-full'>
                {videoTitle || '影片标题'}
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    handleToggleFavorite();
                  }}
                  className='ml-3 flex-shrink-0 hover:opacity-80 transition-opacity'
                >
                  <FavoriteIcon filled={favorited} />
                </button>
                {/* 彩虹頻道的片：加到「精選影片」分頁（存在這台裝置） */}
                {isAdultSearch && currentSource && currentId && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      togglePick();
                    }}
                    className={`ml-3 flex-shrink-0 rounded-full px-3 py-1 text-sm font-normal tracking-normal transition-colors ${
                      picked
                        ? 'bg-rose-500 text-white hover:bg-rose-400'
                        : 'bg-gray-200 text-gray-700 hover:bg-gray-300 dark:bg-gray-700 dark:text-gray-200 dark:hover:bg-gray-600'
                    }`}
                    data-pick-toggle
                  >
                    {picked ? '★ 已在精選影片' : '☆ 加到精選影片'}
                  </button>
                )}
              </h1>

              {/* 关键信息行 */}
              <div className='flex flex-wrap items-center gap-3 text-base mb-4 opacity-80 flex-shrink-0'>
                {detail?.class && (
                  <span className='text-green-600 font-semibold'>
                    {detail.class}
                  </span>
                )}
                {(detail?.year || videoYear) && (
                  <span>{detail?.year || videoYear}</span>
                )}
                {detail?.source_name && (
                  <span className='border border-gray-500/60 px-2 py-[1px] rounded'>
                    {detail.source_name}
                  </span>
                )}
                {detail?.type_name && <span>{detail.type_name}</span>}
              </div>
              {/* 剧情简介 */}
              {detail?.desc && (
                <div
                  className='mt-0 text-base leading-relaxed opacity-90 overflow-y-auto pr-2 flex-1 min-h-0 scrollbar-hide'
                  style={{ whiteSpace: 'pre-line' }}
                >
                  {detail.desc}
                </div>
              )}
            </div>
          </div>

          {/* 封面展示 */}
          <div className='hidden md:block md:col-span-1 md:order-first'>
            <div className='pl-0 py-4 pr-6'>
              <div className='bg-gray-300 dark:bg-gray-700 aspect-[2/3] flex items-center justify-center rounded-xl overflow-hidden'>
                {videoCover ? (
                  <img
                    src={processImageUrl(videoCover)}
                    alt={videoTitle}
                    className='w-full h-full object-cover'
                  />
                ) : (
                  <span className='text-gray-600 dark:text-gray-400'>
                    封面图片
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* 相關影片（同片商）— 看完接續播下一支不用返回 */}
        {currentSource && (
          <div className='py-4 space-y-3 border-t border-gray-200 dark:border-gray-700 mt-4'>
            <div className='flex items-center justify-between flex-wrap gap-2'>
              <h2 className='text-lg font-semibold text-gray-800 dark:text-gray-100'>
                相關影片
                {providerTotal > 0 && (
                  <span className='ml-2 text-sm text-gray-500 dark:text-gray-400 font-normal'>
                    （同片商共 {providerTotal} 部 ・ 本片完自動播下一支）
                  </span>
                )}
              </h2>
            </div>
            {providerLoading ? (
              <div className='text-center py-8 text-gray-500 dark:text-gray-400 text-sm'>
                載入中…
              </div>
            ) : providerVideos.length === 0 ? (
              <div className='text-center py-8 text-gray-500 dark:text-gray-400 text-sm'>
                此片商暫無其他影片
              </div>
            ) : (
              <>
                <div className='grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3'>
                  {providerVideos.map((item) => (
                    <div key={`${item.source}-${item.id}`} className='w-full'>
                      <VideoCard
                        from='search'
                        adultSearch={isAdultSearch}
                        starLater={isAdultSearch}
                        reloadOnNavigate
                        items={[
                          {
                            id: item.id,
                            title: item.title,
                            poster: item.poster,
                            year: item.year,
                            episodes: item.episodes,
                            source: item.source,
                            source_name: item.source_name,
                            score: item.score,
                            desc: item.remarks,
                          } as SearchResult,
                        ]}
                      />
                    </div>
                  ))}
                </div>
                {providerPagecount > 1 && (
                  <div className='flex flex-wrap items-center justify-center gap-2 mt-4'>
                    <button
                      disabled={providerPage <= 1}
                      onClick={() => {
                        setProviderPage((p) => p - 1);
                        window.scrollTo({
                          top: document.body.scrollHeight,
                          behavior: 'smooth',
                        });
                      }}
                      className='px-3 py-1 rounded text-sm bg-gray-200 hover:bg-green-500/30 disabled:opacity-40 dark:bg-gray-700'
                    >
                      ← 上一頁
                    </button>
                    <span className='text-sm text-gray-500 dark:text-gray-400'>
                      {providerPage} / {providerPagecount}
                    </span>
                    <button
                      disabled={providerPage >= providerPagecount}
                      onClick={() => {
                        setProviderPage((p) => p + 1);
                        window.scrollTo({
                          top: document.body.scrollHeight,
                          behavior: 'smooth',
                        });
                      }}
                      className='px-3 py-1 rounded text-sm bg-gray-200 hover:bg-green-500/30 disabled:opacity-40 dark:bg-gray-700'
                    >
                      下一頁 →
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </PageLayout>
  );
}

// FavoriteIcon 组件
const FavoriteIcon = ({ filled }: { filled: boolean }) => {
  if (filled) {
    return (
      <svg
        className='h-7 w-7'
        viewBox='0 0 24 24'
        xmlns='http://www.w3.org/2000/svg'
      >
        <path
          d='M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z'
          fill='#ef4444' /* Tailwind red-500 */
          stroke='#ef4444'
          strokeWidth='2'
          strokeLinecap='round'
          strokeLinejoin='round'
        />
      </svg>
    );
  }
  return (
    <Heart className='h-7 w-7 stroke-[1] text-gray-600 dark:text-gray-300' />
  );
};

export default function PlayPage() {
  return (
    <Suspense fallback={<div>Loading...</div>}>
      <PlayPageClient />
    </Suspense>
  );
}

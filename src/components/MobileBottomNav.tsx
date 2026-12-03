'use client';

import {
  ChevronRight,
  Clapperboard,
  Clover,
  Facebook,
  Film,
  Headphones,
  Home,
  Music2,
  Newspaper,
  PersonStanding,
  Search,
  Sparkles,
  Tv,
  Wand2,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

import { elderCanSee, isElderClient } from '@/lib/elder';

interface MobileBottomNavProps {
  /**
   * 主动指定当前激活的路径。当未提供时，自动使用 usePathname() 获取的路径。
   */
  activePath?: string;
}

const MobileBottomNav = ({ activePath }: MobileBottomNavProps) => {
  const pathname = usePathname();
  const navRef = useRef<HTMLElement>(null);
  const [canScrollRight, setCanScrollRight] = useState(false);

  // 当前激活路径：优先使用传入的 activePath，否则回退到浏览器地址
  const currentActive = activePath ?? pathname;

  // 长辈密码登入：大陆片源和 FB 的入口不显示
  const [elder, setElder] = useState(false);
  useEffect(() => setElder(isElderClient()), []);

  const allNavItems = [
    { icon: Home, label: '首页', href: '/' },
    { icon: Search, label: '搜索', href: '/search' },
    { icon: Newspaper, label: '新闻台', href: '/news' },
    { icon: Wand2, label: 'AI 漫剧', href: '/ai-manju' },
    { icon: Music2, label: 'TikTok', href: '/tiktok-manju' },
    { icon: Facebook, label: 'FB', href: '/facebook' },
    { icon: Headphones, label: '音乐', href: '/music' },
    { icon: PersonStanding, label: '舞蹈', href: '/dance' },
    { icon: Film, label: '电影', href: '/browse?category=movie' },
    { icon: Tv, label: '剧集', href: '/browse?category=tv' },
    { icon: Clover, label: '综艺', href: '/browse?category=variety' },
    { icon: Clapperboard, label: '短剧', href: '/browse?category=duanju' },
    { icon: Sparkles, label: '动漫', href: '/browse?category=anime3d' },
  ];

  const navItems = elder
    ? allNavItems.filter((it) => elderCanSee(it.href))
    : allNavItems;

  const isActive = (href: string) => {
    const typeMatch = href.match(/type=([^&]+)/)?.[1];

    // 解码URL以进行正确的比较
    const decodedActive = decodeURIComponent(currentActive);
    const decodedItemHref = decodeURIComponent(href);

    return (
      decodedActive === decodedItemHref ||
      (decodedActive.startsWith('/douban') &&
        decodedActive.includes(`type=${typeMatch}`))
    );
  };

  useEffect(() => {
    const nav = navRef.current;
    if (!nav) return;

    const updateScrollHint = () => {
      setCanScrollRight(nav.scrollLeft + nav.clientWidth < nav.scrollWidth - 4);
    };
    const activeItem = nav.querySelector('[data-active="true"]');
    activeItem?.scrollIntoView({
      behavior: 'smooth',
      block: 'nearest',
      inline: 'center',
    });

    updateScrollHint();
    nav.addEventListener('scroll', updateScrollHint, { passive: true });
    const observer = new ResizeObserver(updateScrollHint);
    observer.observe(nav);
    return () => {
      nav.removeEventListener('scroll', updateScrollHint);
      observer.disconnect();
    };
  }, [currentActive]);

  return (
    <nav
      ref={navRef}
      aria-label='主要分類，可左右滑動'
      className='md:hidden fixed left-0 right-0 z-[600] bg-white/90 backdrop-blur-xl border-t border-gray-200/50 overflow-x-auto overflow-y-hidden dark:bg-gray-900/80 dark:border-gray-700/50 scrollbar-hide'
      style={{
        /* 紧贴视口底部，同时在内部留出安全区高度 */
        bottom: 0,
        paddingBottom: 'env(safe-area-inset-bottom)',
      }}
    >
      <ul className='flex items-center flex-nowrap snap-x snap-mandatory'>
        {navItems.map((item) => {
          const active = isActive(item.href);
          return (
            <li
              key={item.href}
              className='flex-shrink-0 w-[20vw] min-w-[72px] snap-start'
            >
              <Link
                href={item.href}
                data-active={active}
                className='flex flex-col items-center justify-center w-full h-14 gap-0.5 text-[11px]'
              >
                <item.icon
                  className={`h-6 w-6 ${
                    active
                      ? 'text-green-600 dark:text-green-400'
                      : 'text-gray-500 dark:text-gray-400'
                  }`}
                />
                <span
                  className={
                    active
                      ? 'text-green-600 dark:text-green-400'
                      : 'text-gray-600 dark:text-gray-300'
                  }
                >
                  {item.label}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      {canScrollRight && (
        <div className='pointer-events-none absolute inset-y-0 right-0 flex items-center pl-6 pr-1 bg-gradient-to-l from-white/95 via-white/70 to-transparent dark:from-gray-900/95 dark:via-gray-900/70'>
          <span className='flex items-center gap-0.5 rounded-full bg-green-600 px-1.5 py-1 text-[10px] font-medium text-white shadow-sm'>
            滑動
            <ChevronRight className='h-3 w-3' aria-hidden='true' />
          </span>
        </div>
      )}
    </nav>
  );
};

export default MobileBottomNav;

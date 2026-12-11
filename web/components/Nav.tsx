'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ComponentType, SVGProps } from 'react';
import { logout } from '@/lib/actions';
import { ClosetIcon, HangerIcon, InsightsIcon, LaundryIcon, LockIcon, PlusIcon, SlidersIcon } from './icons';

type Tab = { href: string; label: string; Icon: ComponentType<SVGProps<SVGSVGElement>> };

const TODAY: Tab = { href: '/', label: 'Today', Icon: HangerIcon };
const CLOSET: Tab = { href: '/closet', label: 'Closet', Icon: ClosetIcon };
const SCAN: Tab = { href: '/scan', label: 'Scan', Icon: PlusIcon };
const LAUNDRY: Tab = { href: '/laundry', label: 'Laundry', Icon: LaundryIcon };
const INSIGHTS: Tab = { href: '/insights', label: 'Insights', Icon: InsightsIcon };

const isActive = (path: string, href: string) => (href === '/' ? path === '/' : path === href || path.startsWith(`${href}/`));

export function Nav({ dirty, canLock }: { dirty: number; canLock: boolean }) {
  const path = usePathname();
  const current = (href: string) => (isActive(path, href) ? ('page' as const) : undefined);
  const count = dirty > 0 && (
    <span className="count" aria-label={`${dirty} waiting`}>
      {dirty}
    </span>
  );

  return (
    <>
      <header className="masthead">
        <Link href="/" className="wordmark">
          ootd
        </Link>
        <Link href="/settings" className="icon-link" aria-label="Settings" aria-current={current('/settings')}>
          <SlidersIcon />
        </Link>
      </header>

      <aside className="sidebar">
        <Link href="/" className="wordmark">
          ootd
        </Link>
        <nav aria-label="Main">
          {[TODAY, CLOSET, SCAN, LAUNDRY, INSIGHTS].map(({ href, label, Icon }) => (
            <Link key={href} href={href} className="side-link" aria-current={current(href)}>
              <Icon />
              {label}
              {href === '/laundry' && count}
            </Link>
          ))}
        </nav>
        <div className="sidebar-foot">
          <Link href="/settings" className="side-link" aria-current={current('/settings')}>
            <SlidersIcon />
            Settings
          </Link>
          {canLock && (
            <form action={logout}>
              <button type="submit" className="side-link">
                <LockIcon />
                Lock
              </button>
            </form>
          )}
        </div>
      </aside>

      <nav className="tabbar" aria-label="Main">
        {[TODAY, CLOSET].map(({ href, label, Icon }) => (
          <Link key={href} href={href} className="tab" aria-current={current(href)}>
            <Icon />
            {label}
          </Link>
        ))}
        <Link href="/scan" className="tab tab-scan" aria-current={current('/scan')}>
          <span className="scan-disc">
            <PlusIcon />
          </span>
          Scan
        </Link>
        {[LAUNDRY, INSIGHTS].map(({ href, label, Icon }) => (
          <Link key={href} href={href} className="tab" aria-current={current(href)}>
            <Icon />
            {label}
            {href === '/laundry' && count}
          </Link>
        ))}
      </nav>
    </>
  );
}

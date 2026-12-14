'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useTheme } from 'next-themes';
import { Sun, Moon, Menu } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { LogoutButton } from '@/features/auth/logout-button';

export function AppShell({
  children,
  name,
}: {
  children: React.ReactNode;
  name: string;
}) {
  const common = useTranslations('common');
  const auth = useTranslations('auth');
  const brand = useTranslations('brand');
  const { setTheme } = useTheme();
  return (
    <div className="app-layout">
      <aside className="sidebar" aria-label={common('home')}>
        <Image
          src="/brand/kaaryasthan-logo-horizontal-colour.svg"
          alt="MyDear Kaaryasthan"
          width={245}
          height={48}
          priority
        />
        <p className="brand-descriptor">{brand('descriptor')}</p>
        <nav aria-label={common('home')}>
          <Link href="/" aria-current="page">
            {common('home')}
          </Link>
        </nav>
      </aside>
      <div className="app-content">
        <header className="topbar">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="outline"
                size="icon"
                aria-label={common('home')}
                className="mobile-menu"
              >
                <Menu />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem asChild>
                <Link href="/">{common('home')}</Link>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <div className="org-placeholder" aria-label={auth('orgPlaceholder')}>
            {auth('orgPlaceholder')}
          </div>
          <div className="top-actions">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  size="icon"
                  aria-label={common('theme')}
                >
                  <Sun className="dark:hidden" />
                  <Moon className="hidden dark:block" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                <DropdownMenuItem onSelect={() => setTheme('light')}>
                  {common('light')}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setTheme('dark')}>
                  {common('dark')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <span className="account-name">{name}</span>
            <LogoutButton />
          </div>
        </header>
        <main id="main-content" className="app-main">
          {children}
        </main>
      </div>
    </div>
  );
}

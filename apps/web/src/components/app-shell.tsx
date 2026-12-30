'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useTheme } from 'next-themes';
import { Sun, Moon, Menu } from 'lucide-react';
import { BrandLogo } from '@/components/brand-logo';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { LogoutButton } from '@/features/auth/logout-button';
import { OrganizationSwitcher } from '@/features/organizations/organization-switcher';
import type { Organization } from '@/lib/api/organizations';

const links = [
  { href: '/', label: 'home' },
  { href: '/settings/security', label: 'security' },
] as const;

export function AppShell({
  children,
  name,
  organizations,
  activeOrganizationId,
}: {
  children: React.ReactNode;
  name: string;
  organizations: Organization[];
  activeOrganizationId: string | null;
}) {
  const path = usePathname();
  const common = useTranslations('common');
  const brand = useTranslations('brand');
  const { setTheme } = useTheme();
  return (
    <div className="app-layout">
      <aside className="sidebar">
        <BrandLogo alt={brand('name')} width={245} height={48} />
        <p className="brand-descriptor">{brand('descriptor')}</p>
        <nav aria-label={common('navigation')}>
          {links.map(({ href, label }) => (
            <Link
              key={href}
              href={href}
              aria-current={path === href ? 'page' : undefined}
            >
              {common(label)}
            </Link>
          ))}
        </nav>
      </aside>
      <div className="app-content">
        <header className="topbar">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="outline"
                size="icon"
                aria-label={common('navigation')}
                className="mobile-menu"
              >
                <Menu />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              {links.map(({ href, label }) => (
                <DropdownMenuItem key={href} asChild>
                  <Link href={href}>{common(label)}</Link>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <OrganizationSwitcher
            organizations={organizations}
            activeOrganizationId={activeOrganizationId}
          />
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

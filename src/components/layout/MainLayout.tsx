
"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { useTheme } from "@/contexts/ThemeProvider";
import WorkspaceSelector from "@/components/workspaces/WorkspaceSelector";
import styles from "./MainLayout.module.scss";
import Button from "@/components/ui/Button";

interface MainLayoutProps {
  children: React.ReactNode;
}

export default function MainLayout({ children }: MainLayoutProps) {
  const pathname = usePathname();
  const { theme, toggleTheme } = useTheme();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  const closeMobileMenu = () => setMobileOpen(false);

  const isActive = (path: string) =>
    pathname === path || pathname.startsWith(`${path}/`);

  return (
    <div
      className={`${styles.layout} ${
        collapsed ? styles.collapsed : ""
      }`}
    >
      {mobileOpen && (
        <button
          type="button"
          className={styles.overlay}
          aria-label="Cerrar menú"
          onClick={closeMobileMenu}
        />
      )}

      <aside
        id="main-sidebar"
        className={`${styles.sidebar} ${
          mobileOpen ? styles.sidebarOpen : ""
        }`}
        aria-label="Menú principal"
      >
        <div className={styles.brand}>
          <span className={styles.brandName}>Finance Manager</span>

          <Button
            type="button"
            className={styles.collapseButton}
            onClick={() => {
              if (mobileOpen) {
                closeMobileMenu();
                return;
              }

              setCollapsed((value) => !value);
            }}
            aria-label={
              mobileOpen
                ? "Cerrar menú"
                : collapsed
                  ? "Expandir menú"
                  : "Contraer menú"
            }
            aria-expanded={mobileOpen || !collapsed}
            title={
              mobileOpen
                ? "Cerrar menú"
                : collapsed
                  ? "Expandir menú"
                  : "Contraer menú"
            }
          >
            {mobileOpen ? "×" : collapsed ? "»" : "«"}
          </Button>
        </div>

        <nav className={styles.navigation}>
          <span className={styles.sectionLabel}>GENERAL</span>

          <Link
            href="/"
            onClick={closeMobileMenu}
            className={`${styles.navItem} ${
              isActive("/") ? styles.active : ""
            }`}
            title="Inicio"
            aria-current={isActive("/") ? "page" : undefined}
          >
            <span className={styles.navIcon} aria-hidden="true">⌂</span>
            <span className={styles.navLabel}>Inicio</span>
          </Link>

          <Link
            href="/dashboard"
            onClick={closeMobileMenu}
            className={`${styles.navItem} ${
              isActive("/dashboard") ? styles.active : ""
            }`}
            title="Dashboard"
            aria-current={isActive("/dashboard") ? "page" : undefined}
          >
            <span className={styles.navIcon} aria-hidden="true">▦</span>
            <span className={styles.navLabel}>Dashboard</span>
          </Link>

          <Link
            href="/workspaces"
            onClick={closeMobileMenu}
            className={`${styles.navItem} ${
              isActive("/workspaces") ? styles.active : ""
            }`}
            title="Workspaces"
            aria-current={isActive("/workspaces") ? "page" : undefined}
          >
            <span className={styles.navIcon} aria-hidden="true">
              ◫
            </span>
            <span className={styles.navLabel}>Workspaces</span>
          </Link>

          <span className={styles.sectionLabel}>GESTIÓN</span>

          <Link
            href="/accounts"
            onClick={closeMobileMenu}
            className={`${styles.navItem} ${
              isActive("/accounts") ? styles.active : ""
            }`}
            title="Cuentas"
            aria-current={isActive("/accounts") ? "page" : undefined}
          >
            <span className={styles.navIcon} aria-hidden="true">▣</span>
            <span className={styles.navLabel}>Cuentas</span>
          </Link>

          <Link
            href="/transactions"
            onClick={closeMobileMenu}
            className={`${styles.navItem} ${
              isActive("/transactions") ? styles.active : ""
            }`}
            title="Movimientos"
            aria-current={isActive("/transactions") ? "page" : undefined}
          >
            <span className={styles.navIcon} aria-hidden="true">⇄</span>
            <span className={styles.navLabel}>Movimientos</span>
          </Link>

          <Link
            href="/categories"
            onClick={closeMobileMenu}
            className={`${styles.navItem} ${
              isActive("/categories") ? styles.active : ""
            }`}
            title="Categorías"
            aria-current={isActive("/categories") ? "page" : undefined}
          >
            <span className={styles.navIcon} aria-hidden="true">▤</span>
            <span className={styles.navLabel}>Categorías</span>
          </Link>

          <span className={styles.sectionLabel}>PLANIFICACIÓN</span>

          <Link
            href="/budgets"
            onClick={closeMobileMenu}
            className={`${styles.navItem} ${
              isActive("/budgets") ? styles.active : ""
            }`}
            title="Presupuestos"
            aria-current={isActive("/budgets") ? "page" : undefined}
          >
            <span className={styles.navIcon} aria-hidden="true">◷</span>
            <span className={styles.navLabel}>Presupuestos</span>
          </Link>

          <div className={styles.navItemDisabled} title="Reportes">
            <span className={styles.navIcon} aria-hidden="true">▥</span>
            <span className={styles.navLabel}>Reportes</span>
            <span className={styles.comingSoon}>Próximo</span>
          </div>
        </nav>

        <div className={styles.sidebarFooter}>
          <span className={styles.footerInitial} aria-hidden="true">
            FM
          </span>

          <div className={styles.footerInfo}>
            <strong>Finance Manager</strong>
            <span>Gestión financiera</span>
          </div>
        </div>
      </aside>

      <div className={styles.main}>
        <header className={styles.header}>
          <div className={styles.headerLeft}>
            <Button
              type="button"
              className={styles.mobileMenuButton}
              onClick={() => setMobileOpen(true)}
              aria-label="Abrir menú"
              aria-expanded={mobileOpen}
              aria-controls="main-sidebar"
            >
              ☰
            </Button>

            <div>
              <span className={styles.headerEyebrow}>
                FINANCE MANAGER
              </span>
              <h1 className={styles.headerTitle}>Mi espacio</h1>
            </div>
          </div>

          <div className={styles.headerActions}>
            <WorkspaceSelector />

            <Button
              type="button"
              className={styles.themeButton}
              onClick={toggleTheme}
              aria-label={
                theme === "light"
                  ? "Activar tema oscuro"
                  : "Activar tema claro"
              }
              title={theme === "light" ? "Tema oscuro" : "Tema claro"}
            >
              {theme === "light" ? "☾" : "☀"}
            </Button>
          </div>
        </header>

        <main className={styles.content}>{children}</main>
      </div>
    </div>
  );
}

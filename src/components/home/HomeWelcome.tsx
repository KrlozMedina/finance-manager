
import Link from "next/link";
import {
  ArrowLeftRight,
  ChartNoAxesCombined,
  CreditCard,
  PiggyBank,
  ReceiptText,
  ShieldCheck,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";

import styles from "./HomeWelcome.module.scss";

interface HomeWelcomeProps {
  user: {
    name: string;
    email: string;
    image: string | null;
  };
}

interface QuickAccessItem {
  title: string;
  description: string;
  href: string;
  icon: LucideIcon;
}

interface FinancialTip {
  category: string;
  title: string;
  description: string;
  icon: LucideIcon;
}

const QUICK_ACCESS: QuickAccessItem[] = [
  {
    title: "Mis cuentas",
    description: "Administra tus cuentas y saldos.",
    href: "/accounts",
    icon: Wallet,
  },
  {
    title: "Movimientos",
    description: "Registra y consulta tus ingresos y gastos.",
    href: "/transactions",
    icon: ArrowLeftRight,
  },
  {
    title: "Dashboard",
    description: "Analiza el estado de tus finanzas.",
    href: "/dashboard",
    icon: ChartNoAxesCombined,
  },
  {
    title: "Workspaces",
    description: "Gestiona tus espacios financieros.",
    href: "/workspaces",
    icon: Users,
  },
];

const FINANCIAL_TIPS: FinancialTip[] = [
  {
    category: "AHORRO Y PLANIFICACIÓN",
    title: "Págate primero a ti mismo",
    description:
      "Aparta una parte de tus ingresos para el ahorro antes de comenzar a gastar. Convierte el ahorro en una prioridad.",
    icon: PiggyBank,
  },
  {
    category: "CONTROL DE GASTOS",
    title: "Identifica tus gastos hormiga",
    description:
      "Registra incluso los gastos pequeños. Al acumularse, pueden representar una parte importante de tu presupuesto.",
    icon: ReceiptText,
  },
  {
    category: "USO DEL CRÉDITO",
    title: "Utiliza responsablemente tus tarjetas",
    description:
      "Procura pagar el total de tus obligaciones a tiempo y evita utilizar el crédito como una extensión de tus ingresos.",
    icon: CreditCard,
  },
  {
    category: "PRESUPUESTOS",
    title: "Establece límites de gasto",
    description:
      "Define cuánto puedes gastar en cada categoría y revisa periódicamente si estás respetando tus límites.",
    icon: ChartNoAxesCombined,
  },
  {
    category: "SEGURIDAD FINANCIERA",
    title: "Construye un fondo de emergencia",
    description:
      "Reserva dinero para imprevistos. Comienza con una meta pequeña y aumenta progresivamente tu ahorro.",
    icon: ShieldCheck,
  },
];

function getDailyTip(): FinancialTip {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Bogota",
    year: "numeric",
    month: "numeric",
    day: "numeric",
  }).formatToParts(new Date());

  const getPart = (type: string) =>
    Number(parts.find((part) => part.type === type)?.value);

  const year = getPart("year");
  const month = getPart("month");
  const day = getPart("day");

  const dayOfYear = Math.floor(
    (Date.UTC(year, month - 1, day) - Date.UTC(year, 0, 1)) /
      86_400_000
  );

  return FINANCIAL_TIPS[dayOfYear % FINANCIAL_TIPS.length];
}

export default function HomeWelcome({ user }: HomeWelcomeProps) {
  const firstName = user.name.trim().split(/\s+/)[0] || "Usuario";

  const initials = user.name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");

  const dailyTip = getDailyTip();
  const TipIcon = dailyTip.icon;

  return (
    <section className={styles.home}>
      <header className={styles.welcome}>
        <div className={styles.welcomeContent}>
          <span className={styles.eyebrow}>
            TU ESPACIO FINANCIERO
          </span>

          <h2>¡Hola, {firstName}! 👋</h2>

          <p>
            Bienvenido a Finance Manager. Organiza tu dinero,
            controla tus movimientos y toma mejores decisiones financieras.
          </p>
        </div>

        <div className={styles.user}>
          {user.image ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={user.image}
              alt={`Foto de perfil de ${user.name}`}
              className={styles.avatar}
              referrerPolicy="no-referrer"
            />
          ) : (
            <div className={styles.avatarFallback}>
              {initials || "U"}
            </div>
          )}

          <div className={styles.userInfo}>
            <strong>{user.name}</strong>
            <span>{user.email}</span>
          </div>
        </div>
      </header>

      <section className={styles.quickAccess}>
        <div className={styles.sectionHeading}>
          <h3>Accesos rápidos</h3>
          <p>Continúa administrando tus finanzas.</p>
        </div>

        <div className={styles.accessGrid}>
          {QUICK_ACCESS.map((item) => {
            const Icon = item.icon;

            return (
              <Link
                key={item.href}
                href={item.href}
                className={styles.accessCard}
              >
                <span className={styles.accessIcon}>
                  <Icon size={21} strokeWidth={1.8} />
                </span>

                <div className={styles.accessInfo}>
                  <strong>{item.title}</strong>
                  <span>{item.description}</span>
                </div>

                <span className={styles.accessArrow} aria-hidden="true">
                  →
                </span>
              </Link>
            );
          })}
        </div>
      </section>

      <section className={styles.tip}>
        <div className={styles.tipIcon}>
          <TipIcon size={22} strokeWidth={1.8} />
        </div>

        <div className={styles.tipContent}>
          <span className={styles.eyebrow}>
            CONSEJO FINANCIERO DEL DÍA
          </span>

          <h3>{dailyTip.title}</h3>

          <p>{dailyTip.description}</p>

          <span className={styles.tipCategory}>
            {dailyTip.category}
          </span>
        </div>
      </section>
    </section>
  );
}

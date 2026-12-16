# Finance Manager

**Aplicación web para la gestión financiera personal y compartida.**

Finance Manager permite organizar cuentas, registrar ingresos y gastos, controlar transferencias y consultar movimientos financieros desde un espacio centralizado. Admite espacios de trabajo personales y compartidos, permisos por rol, múltiples monedas y aislamiento de la información financiera por espacio de trabajo.

> **Estado:** proyecto en desarrollo activo.

## Características principales

### Gestión de espacios de trabajo

- Espacios de trabajo personales y compartidos.
- Administración de espacios de trabajo.
- Roles `OWNER`, `ADMIN`, `EDITOR` y `VIEWER`.
- Control de permisos según el rol del usuario.
- Administración de miembros y actualización de roles.
- Suspensión de miembros sin eliminar sus cuentas.
- Invitaciones mediante enlaces compartidos manualmente.
- Revocación y regeneración de invitaciones.
- Transferencia de propiedad del workspace.
- Configuración de moneda, zona horaria y permisos de invitación.

### Gestión financiera

- Administración de cuentas bancarias, ahorros, efectivo, billeteras digitales, tarjetas de crédito y obligaciones.
- Registro de ingresos, gastos, transferencias y movimientos de tarjetas de crédito.
- Categorías, subcategorías y distribución de movimientos entre categorías.
- Registro de movimientos pendientes y confirmación posterior.
- Reversión de movimientos financieros confirmados mediante registros compensatorios, conservando el historial original.
- Libro mayor (*ledger*) como fuente de verdad de los saldos.
- Soporte para cuentas en distintas monedas y tasas de cambio manuales.
- Resúmenes financieros y consulta del historial de movimientos.

### Gestión de presupuestos

- Creación de presupuestos mensuales asociados a categorías de ingresos o gastos.
- Consulta de ejecución presupuestaria por periodo, categoría y moneda.
- Seguimiento separado de importes ejecutados y compromisos programados, además del saldo disponible o excedido.
- Presupuestos automáticos asociados a los cronogramas de préstamos por pagar y por cobrar.
- Sincronización de los compromisos presupuestarios cuando se crean, modifican o cancelan préstamos.
- Protección de los presupuestos administrados automáticamente frente a modificaciones manuales.
- Edición, archivo y reactivación de presupuestos manuales.
- Duplicación de presupuestos existentes para reutilizar su configuración en otro periodo.
- Generación de presupuestos recurrentes para varios meses, con vista previa de periodos y detección de registros existentes antes de confirmar.
- Prevención de duplicados mediante validaciones de aplicación y restricciones de base de datos.
- API de presupuestos bajo `/api/v1/budgets` y `/api/v1/budgets/[budgetId]`.

### Gestión de préstamos

- Registro de préstamos recibidos y préstamos otorgados.
- Administración de capital, tasas de interés, fechas y condiciones del préstamo.
- Generación de cronogramas de amortización mediante cuota fija (método francés) o capital variable.
- Consulta de cuotas, vencimientos, importes pagados y saldos pendientes.
- Registro de pagos con distribución entre capital, intereses y otros cargos.
- Configuración de otros cargos contractuales por cuota, tanto al crear como al editar un préstamo.
- Actualización de cargos contractuales en cuotas pendientes o parcialmente pagadas, conservando los importes ya pagados y el historial.
- Registro de abonos extraordinarios a capital.
- Cancelación de préstamos elegibles mediante movimientos contables de reversión, conservando el historial original.
- Integración con cuentas, transacciones y libro mayor para mantener la consistencia de los saldos.

Consulta el [estado del proyecto](docs/ESTADO-DEL-PROYECTO.md) para distinguir las funcionalidades implementadas de las planificadas.

## Tecnologías

| Capa | Tecnología |
|---|---|
| Framework | Next.js 16 |
| Interfaz | React 19 |
| Lenguaje | TypeScript |
| API | Route Handlers de Next.js |
| Base de datos | MongoDB Atlas |
| ODM | Mongoose |
| Autenticación | Auth.js (NextAuth.js v5) |
| Formularios | React Hook Form |
| Validación | Zod |
| Estado | Zustand |
| Estilos | SCSS Modules |
| Iconos | Lucide React |
| Gráficas | Recharts |
| Gestor de paquetes | pnpm 10 |
| Calidad de código | ESLint y Prettier |
| Pruebas | Vitest |

## Requisitos

- Node.js compatible con la versión de Next.js utilizada por el proyecto.
- pnpm 10 (el entorno de desarrollo se ha utilizado con pnpm 10.28.2).
- Una instancia de MongoDB, por ejemplo MongoDB Atlas.
- Credenciales OAuth de Google para la autenticación.

Verifica las versiones exactas y los requisitos de ejecución en `package.json` antes de configurar un entorno nuevo.

## Instalación

```bash
git clone https://github.com/KrlozMedina/finance-manager.git
cd finance-manager
pnpm install
```

Crea el archivo `.env.local` en la raíz del proyecto y configura las variables que consume la aplicación. Los nombres exactos deben corresponder a los utilizados por la configuración de MongoDB y Auth.js; no incluyas credenciales reales en el repositorio.

Inicia el servidor de desarrollo:

```bash
pnpm dev
```

Abre [http://localhost:3000](http://localhost:3000).

## Comandos disponibles

| Comando | Descripción |
|---|---|
| `pnpm dev` | Inicia el servidor de desarrollo. |
| `pnpm lint` | Ejecuta ESLint. |
| `pnpm exec vitest run` | Ejecuta las pruebas automatizadas una sola vez. |
| `pnpm build` | Genera la compilación de producción. |
| `pnpm start` | Inicia el servidor de producción. |

Antes de enviar cambios, ejecuta:

```bash
pnpm exec vitest run
pnpm lint
pnpm build
```

Todos los comandos deben finalizar correctamente.

## Documentación

| Documento | Contenido |
|---|---|
| [Guía de usuario](docs/GUIA-DE-USUARIO.md) | Flujos principales de uso de la aplicación. |
| [Reglas financieras](docs/REGLAS-FINANCIERAS.md) | Reglas de saldos, movimientos, transferencias y libro mayor. |
| [Arquitectura](docs/ARQUITECTURA.md) | Responsabilidades de las capas y dominios principales. |
| [Referencia de API](docs/API.md) | Endpoints y parámetros documentados. |
| [Desarrollo](docs/DESARROLLO.md) | Configuración, validaciones y flujo de trabajo. |
| [Estado del proyecto](docs/ESTADO-DEL-PROYECTO.md) | Funcionalidades implementadas y planificadas. |
| [Seguridad](docs/SEGURIDAD.md) | Consideraciones de autenticación, autorización y datos. |
| [Contribución](docs/CONTRIBUCION.md) | Convenciones para proponer cambios. |

## Flujo de ramas y versiones

El proyecto utiliza dos ramas principales:

- `dev`: integración de cambios y versiones preliminares beta.
- `main`: versiones estables.

Los mensajes de commit siguen la convención [Conventional Commits](https://www.conventionalcommits.org/). Release Please utiliza esos mensajes para preparar las versiones y actualizar el changelog.

Ejemplos:

```bash
feat(accounts): agregar detalle de cuenta
fix(workspaces): sincronizar datos al cambiar de espacio
docs(readme): actualizar funcionalidades de workspaces
refactor(transactions): mejorar servicios de transacciones
```

Los cambios documentales deben utilizar el tipo `docs:`; por sí solos no representan una nueva funcionalidad ni deberían incrementar la versión semántica.

## Seguridad

No publiques archivos `.env`, secretos, tokens ni credenciales. Los reportes de vulnerabilidades deben enviarse de forma privada al responsable del repositorio y no mediante una incidencia pública con detalles sensibles.

Consulta la [política de seguridad](docs/SEGURIDAD.md).

## Licencia

Este proyecto utiliza **PolyForm Noncommercial License 1.0.0**. El uso comercial no está permitido sin autorización independiente del titular de los derechos.

Consulta el archivo [LICENSE](LICENSE) para conocer los términos completos.

## Autor

**Carlos Medina**  
Desarrollador Full Stack | Ingeniero en Control y Automatización

- GitHub: [@KrlozMedina](https://github.com/KrlozMedina)
- Repositorio: [Finance Manager](https://github.com/KrlozMedina/finance-manager)

---

*Finance Manager — Organiza tus finanzas. Comprende tu dinero. Toma mejores decisiones.*
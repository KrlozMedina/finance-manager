# Desarrollo

Esta guía reúne las instrucciones conocidas para preparar el entorno y validar cambios.

## 1. Requisitos

- Node.js compatible con la versión de Next.js del proyecto.
- pnpm 10; el entorno de desarrollo se ha utilizado con pnpm 10.28.2.
- MongoDB Atlas o una instancia compatible de MongoDB.
- Proyecto de Google Cloud con credenciales OAuth para el inicio de sesión.

Consulta `package.json` para verificar las versiones exactas y los requisitos declarados por el repositorio.

## 2. Preparar el proyecto

```bash
git clone https://github.com/KrlozMedina/finance-manager.git
cd finance-manager
pnpm install
```

## 3. Variables de entorno

Crea `.env.local` en la raíz del proyecto. Configura allí los valores requeridos por la conexión a MongoDB, Auth.js, Google OAuth, los secretos de autenticación y la URL de la aplicación, según corresponda.

Los nombres exactos deben obtenerse de los archivos de configuración del proyecto. No inventes nombres de variables ni publiques valores secretos. Nunca subas `.env.local` al repositorio.

## 4. Ejecutar localmente

```bash
pnpm dev
```

Abre `http://localhost:3000`.

## 5. Scripts

| Comando | Uso |
|---|---|
| `pnpm dev` | Servidor de desarrollo. |
| `pnpm lint` | Validación con ESLint. |
| `pnpm build` | Compilación de producción. |
| `pnpm start` | Servidor de producción. |

## 6. Validación antes de integrar cambios

Ejecuta:

```bash
pnpm lint
pnpm build
```

Ambos comandos deben finalizar correctamente antes de proponer la integración de cambios.

## 7. Convenciones de desarrollo

- Utilizar TypeScript.
- Seguir las convenciones de Next.js App Router.
- Organizar componentes según su responsabilidad.
- Mantener la lógica de dominio en módulos y servicios correspondientes.
- Aplicar validaciones en el backend.
- Verificar permisos de espacio de trabajo en operaciones protegidas.
- Mantener los cálculos financieros en unidades monetarias menores enteras, según las convenciones del proyecto.

## 8. Ramas y versionado

El flujo configurado utiliza:

- `dev` para integración y versiones beta.
- `main` para versiones estables.

Release Please prepara solicitudes de cambio de versión y changelog a partir de los commits convencionales. La publicación debe seguir el flujo de revisión e integración configurado en GitHub.

## 9. Conventional Commits

Formato recomendado:

```text
tipo(ámbito): descripción breve
```

Ejemplos:

```bash
feat(accounts): agregar detalle de cuenta
fix(workspaces): sincronizar datos al cambiar de espacio
docs(readme): reorganizar la documentación
refactor(transactions): mejorar servicios de transacciones
```

Los cambios exclusivamente documentales utilizan `docs:`. No se debe usar `feat:` para cambios que no incorporan una funcionalidad nueva.

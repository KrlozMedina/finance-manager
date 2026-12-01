# Arquitectura

Finance Manager está construido sobre Next.js App Router y utiliza una estructura modular para separar las responsabilidades de la aplicación.

## 1. Tecnologías principales

| Capa | Tecnología |
|---|---|
| Framework | Next.js 16 |
| Interfaz | React 19 |
| Lenguaje | TypeScript |
| API | Route Handlers de Next.js |
| Persistencia | MongoDB Atlas |
| ODM | Mongoose |
| Autenticación | Auth.js (NextAuth.js v5) |
| Estado de cliente | Zustand |
| Formularios | React Hook Form |
| Validación | Zod |
| Estilos | SCSS Modules |

## 2. Responsabilidades

| Área | Responsabilidad |
|---|---|
| App Router | Páginas, layouts y rutas de API. |
| Componentes | Elementos reutilizables de interfaz. |
| Contexto | Estado compartido del cliente, incluida la selección del espacio de trabajo. |
| Módulos | Modelos de dominio y lógica de negocio. |
| Lib | Infraestructura compartida, autenticación, base de datos y utilidades. |
| Tipos | Interfaces y tipos compartidos de TypeScript. |

> La tabla describe las responsabilidades lógicas documentadas. Para conocer las rutas y carpetas exactas, consulta el árbol real del código fuente; no se incluye aquí una estructura de directorios inferida.

## 3. Módulos de dominio

Los dominios principales identificados son:

- Autenticación.
- Espacios de trabajo.
- Cuentas.
- Categorías.
- Transacciones.
- Movimientos de tarjetas de crédito.
- Libro mayor financiero.

## 4. Aislamiento por espacio de trabajo

Los recursos financieros están asociados a un espacio de trabajo. Las operaciones protegidas deben validar en el backend la pertenencia del usuario y los permisos correspondientes antes de acceder a esos recursos.

## 5. Registro financiero

El libro mayor centraliza el impacto de los movimientos confirmados. Las operaciones financieras documentadas contemplan registros relacionados, operaciones atómicas, protección contra duplicados y conservación del historial.

# Contribuir

Las sugerencias, reportes de errores y contribuciones son bienvenidos, siempre que respeten los términos de la licencia del proyecto.

## Flujo de contribución

1. Crea una rama a partir de la rama de trabajo correspondiente.
2. Implementa el cambio manteniendo el alcance acotado.
3. Ejecuta `pnpm lint`.
4. Ejecuta `pnpm build`.
5. Crea commits descriptivos siguiendo Conventional Commits.
6. Publica la rama en GitHub.
7. Abre un Pull Request que explique el objetivo y los cambios realizados.

## Convención de nombres de ramas

Ejemplos:

- `feat/nombre-funcionalidad`
- `fix/descripcion-error`
- `refactor/nombre-modulo`
- `docs/actualizacion-documentacion`

## Conventional Commits

Formato:

```text
tipo(ámbito): descripción breve
```

Ejemplos:

```text
feat(accounts): agregar detalle de cuenta
fix(workspaces): corregir sincronización al cambiar de espacio
docs(readme): actualizar instrucciones de instalación
refactor(transactions): simplificar servicio de movimientos
```

Tipos habituales:

| Tipo | Uso |
|---|---|
| `feat` | Nueva funcionalidad. |
| `fix` | Corrección de un error. |
| `docs` | Cambios de documentación. |
| `refactor` | Reestructuración sin cambiar el comportamiento esperado. |
| `test` | Incorporación o modificación de pruebas. |
| `chore` | Tareas de mantenimiento y configuración. |

## Antes de abrir un Pull Request

Comprueba que:

- El cambio tiene un alcance claro.
- No se incluyen secretos ni archivos locales.
- La documentación relacionada está actualizada.
- `pnpm lint` finaliza correctamente.
- `pnpm build` finaliza correctamente.
- El mensaje de commit describe fielmente el cambio.
